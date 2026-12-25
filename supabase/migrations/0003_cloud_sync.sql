-- BillMint Step 4: Cloud Sync across laptop & phone (Pro / Agency)
-- All tables have Row-Level Security enabled with NO public policies.
-- Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.cloud_invoices (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  invoice_number text not null,
  invoice_data jsonb not null,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'partial', 'paid', 'draft')),
  paid_amount numeric not null default 0,
  client_updated_at_ms bigint not null default 0,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, invoice_number)
);

create index if not exists idx_cloud_invoices_user_updated
  on public.cloud_invoices (user_id, updated_at desc);

create index if not exists idx_cloud_invoices_user_id_pk
  on public.cloud_invoices (user_id, id);

alter table public.cloud_invoices enable row level security;

create table if not exists public.cloud_sync_snapshots (
  user_id text primary key,
  business_profile jsonb,
  business_profile_updated_at_ms bigint not null default 0,
  senders jsonb not null default '[]'::jsonb,
  senders_updated_at_ms bigint not null default 0,
  receivers jsonb not null default '[]'::jsonb,
  receivers_updated_at_ms bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.cloud_sync_snapshots enable row level security;

create or replace function public.merge_cloud_invoices_lww(
  p_user_id text,
  p_rows jsonb
)
returns table (
  uploaded_count integer,
  deleted_count integer
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row jsonb;
  v_invoice_number text;
  v_kind text;
  v_ts bigint;
  v_deleted_at timestamptz;
  v_status text;
  v_paid_amount numeric;
  v_affected integer;
  v_uploaded integer := 0;
  v_deleted integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return query select 0, 0;
    return;
  end if;

  for v_row in
    select elem
    from jsonb_array_elements(p_rows) as elem
    order by coalesce(elem->>'invoice_number', '') asc
  loop
    v_invoice_number := coalesce(v_row->>'invoice_number', '');
    if btrim(v_invoice_number) = '' then
      continue;
    end if;

    v_kind := coalesce(v_row->>'kind', 'active');
    v_ts := greatest(0, coalesce((v_row->>'client_updated_at_ms')::bigint, 0));

    if v_kind = 'deleted' then
      v_deleted_at := coalesce((v_row->>'deleted_at')::timestamptz, now());
      insert into public.cloud_invoices (
        user_id,
        invoice_number,
        invoice_data,
        payment_status,
        paid_amount,
        client_updated_at_ms,
        deleted_at,
        updated_at
      ) values (
        p_user_id,
        v_invoice_number,
        coalesce(v_row->'invoice_data', '{}'::jsonb),
        'draft',
        0,
        v_ts,
        v_deleted_at,
        now()
      )
      on conflict (user_id, invoice_number) do update
      set
        invoice_data = case
          when cloud_invoices.deleted_at is null then cloud_invoices.invoice_data
          else excluded.invoice_data
        end,
        payment_status = 'draft',
        paid_amount = 0,
        client_updated_at_ms = excluded.client_updated_at_ms,
        deleted_at = excluded.deleted_at,
        updated_at = now()
      where
        (cloud_invoices.deleted_at is null and excluded.client_updated_at_ms >= cloud_invoices.client_updated_at_ms)
        or (cloud_invoices.deleted_at is not null and excluded.client_updated_at_ms > cloud_invoices.client_updated_at_ms);

      get diagnostics v_affected = row_count;
      v_deleted := v_deleted + v_affected;
    else
      v_status := case
        when (v_row->>'payment_status') in ('unpaid', 'partial', 'paid', 'draft')
          then v_row->>'payment_status'
        else 'unpaid'
      end;
      v_paid_amount := coalesce((v_row->>'paid_amount')::numeric, 0);

      insert into public.cloud_invoices (
        user_id,
        invoice_number,
        invoice_data,
        payment_status,
        paid_amount,
        client_updated_at_ms,
        deleted_at,
        updated_at
      ) values (
        p_user_id,
        v_invoice_number,
        coalesce(v_row->'invoice_data', '{}'::jsonb),
        v_status,
        v_paid_amount,
        v_ts,
        null,
        now()
      )
      on conflict (user_id, invoice_number) do update
      set
        invoice_data = excluded.invoice_data,
        payment_status = excluded.payment_status,
        paid_amount = excluded.paid_amount,
        client_updated_at_ms = excluded.client_updated_at_ms,
        deleted_at = null,
        updated_at = now()
      where excluded.client_updated_at_ms > cloud_invoices.client_updated_at_ms;

      get diagnostics v_affected = row_count;
      v_uploaded := v_uploaded + v_affected;
    end if;
  end loop;

  return query select v_uploaded, v_deleted;
end;
$$;

revoke all on function public.merge_cloud_invoices_lww(text, jsonb) from public, anon, authenticated;
grant execute on function public.merge_cloud_invoices_lww(text, jsonb) to service_role;

create or replace function public.merge_cloud_sync_snapshot_lww(
  p_user_id text,
  p_has_business_profile boolean,
  p_business_profile jsonb,
  p_business_profile_updated_at_ms bigint,
  p_has_senders boolean,
  p_senders jsonb,
  p_senders_updated_at_ms bigint,
  p_has_receivers boolean,
  p_receivers jsonb,
  p_receivers_updated_at_ms bigint
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_bp_ts bigint := greatest(0, coalesce(p_business_profile_updated_at_ms, 0));
  v_senders_ts bigint := greatest(0, coalesce(p_senders_updated_at_ms, 0));
  v_receivers_ts bigint := greatest(0, coalesce(p_receivers_updated_at_ms, 0));
begin
  insert into public.cloud_sync_snapshots (
    user_id,
    business_profile,
    business_profile_updated_at_ms,
    senders,
    senders_updated_at_ms,
    receivers,
    receivers_updated_at_ms,
    updated_at
  ) values (
    p_user_id,
    case when p_has_business_profile then p_business_profile else null end,
    case when p_has_business_profile then v_bp_ts else 0 end,
    case when p_has_senders then coalesce(p_senders, '[]'::jsonb) else '[]'::jsonb end,
    case when p_has_senders then v_senders_ts else 0 end,
    case when p_has_receivers then coalesce(p_receivers, '[]'::jsonb) else '[]'::jsonb end,
    case when p_has_receivers then v_receivers_ts else 0 end,
    now()
  )
  on conflict (user_id) do update
  set
    business_profile = case
      when p_has_business_profile and (
        v_bp_ts > cloud_sync_snapshots.business_profile_updated_at_ms
        or (
          cloud_sync_snapshots.business_profile is null
          and cloud_sync_snapshots.business_profile_updated_at_ms = 0
          and p_business_profile is not null
        )
      ) then p_business_profile
      else cloud_sync_snapshots.business_profile
    end,
    business_profile_updated_at_ms = greatest(
      cloud_sync_snapshots.business_profile_updated_at_ms,
      case when p_has_business_profile then v_bp_ts else 0 end
    ),
    senders = case
      when p_has_senders and (
        v_senders_ts > cloud_sync_snapshots.senders_updated_at_ms
        or (
          jsonb_array_length(coalesce(cloud_sync_snapshots.senders, '[]'::jsonb)) = 0
          and cloud_sync_snapshots.senders_updated_at_ms = 0
          and p_senders is not null
          and jsonb_typeof(p_senders) = 'array'
          and jsonb_array_length(p_senders) > 0
        )
      ) then coalesce(p_senders, '[]'::jsonb)
      else cloud_sync_snapshots.senders
    end,
    senders_updated_at_ms = greatest(
      cloud_sync_snapshots.senders_updated_at_ms,
      case when p_has_senders then v_senders_ts else 0 end
    ),
    receivers = case
      when p_has_receivers and (
        v_receivers_ts > cloud_sync_snapshots.receivers_updated_at_ms
        or (
          jsonb_array_length(coalesce(cloud_sync_snapshots.receivers, '[]'::jsonb)) = 0
          and cloud_sync_snapshots.receivers_updated_at_ms = 0
          and p_receivers is not null
          and jsonb_typeof(p_receivers) = 'array'
          and jsonb_array_length(p_receivers) > 0
        )
      ) then coalesce(p_receivers, '[]'::jsonb)
      else cloud_sync_snapshots.receivers
    end,
    receivers_updated_at_ms = greatest(
      cloud_sync_snapshots.receivers_updated_at_ms,
      case when p_has_receivers then v_receivers_ts else 0 end
    ),
    updated_at = now();
end;
$$;

revoke all on function public.merge_cloud_sync_snapshot_lww(text, boolean, jsonb, bigint, boolean, jsonb, bigint, boolean, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.merge_cloud_sync_snapshot_lww(text, boolean, jsonb, bigint, boolean, jsonb, bigint, boolean, jsonb, bigint) to service_role;
