-- BillMint Step 5: Recurring invoices for retainer clients (Pro / Agency)
-- RLS enabled with NO public policies. Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.recurring_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  client_name text not null,
  client_email text,
  frequency text not null
    check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  invoice_prefix text not null default 'RET',
  next_sequence integer not null default 1 check (next_sequence >= 1),
  due_days_after_issue integer not null default 15
    check (due_days_after_issue >= 0 and due_days_after_issue <= 365),
  next_run_date date not null,
  last_run_date date,
  end_date date,
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed')),
  auto_email boolean not null default false,
  template_invoice jsonb not null,
  generated_count integer not null default 0 check (generated_count >= 0),
  last_generated_invoice_number text,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_recurring_schedule_dates
    check (status = 'completed' or end_date is null or next_run_date <= end_date)
);

create index if not exists idx_recurring_schedules_user_next_run
  on public.recurring_schedules (user_id, status, next_run_date);

create index if not exists idx_recurring_schedules_due
  on public.recurring_schedules (status, next_run_date, id);

alter table public.recurring_schedules enable row level security;

-- Durable keyset cursor for recurring cron jobs so skipped non-Pro rows cannot
-- permanently starve later due schedules across runs.
create table if not exists public.recurring_cron_cursors (
  job_name text primary key,
  cursor_next_run_date date,
  cursor_id uuid,
  pro_limited_runs integer not null default 0 check (pro_limited_runs >= 0),
  updated_at timestamptz not null default now()
);

alter table public.recurring_cron_cursors enable row level security;

-- Durable email delivery outbox for auto-emailed recurring invoices so transient
-- SMTP/Resend failures can be retried on subsequent cron runs without re-generating invoices.
create table if not exists public.recurring_email_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  schedule_id uuid references public.recurring_schedules(id) on delete set null,
  invoice_number text not null,
  recipient_email text not null,
  invoice_data jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, invoice_number)
);

create index if not exists idx_recurring_email_outbox_due
  on public.recurring_email_outbox (status, next_attempt_at)
  where status = 'pending';

create index if not exists idx_cloud_invoices_sync_collision_key
  on public.cloud_invoices (user_id, ((invoice_data->'details'->>'syncCollisionKey')))
  where (invoice_data->'details'->>'syncCollisionKey') is not null;

alter table public.recurring_email_outbox enable row level security;

create or replace function public.format_invoice_display_date(p_date date)
returns text
language sql
immutable
as $$
  select case extract(month from p_date)::integer
    when 1 then 'January'
    when 2 then 'February'
    when 3 then 'March'
    when 4 then 'April'
    when 5 then 'May'
    when 6 then 'June'
    when 7 then 'July'
    when 8 then 'August'
    when 9 then 'September'
    when 10 then 'October'
    when 11 then 'November'
    when 12 then 'December'
  end || ' ' || extract(day from p_date)::integer || ', ' || extract(year from p_date)::integer;
$$;

revoke all on function public.format_invoice_display_date(date) from public, anon, authenticated;
grant execute on function public.format_invoice_display_date(date) to service_role;

-- Atomically checks per-user schedule limit and creates a new schedule under
-- a per-user transaction advisory lock.
create or replace function public.create_recurring_schedule_safe(
  p_user_id text,
  p_client_name text,
  p_client_email text,
  p_frequency text,
  p_invoice_prefix text,
  p_next_sequence integer,
  p_due_days_after_issue integer,
  p_next_run_date date,
  p_end_date date,
  p_auto_email boolean,
  p_template_invoice jsonb,
  p_max_per_user integer default 100
)
returns table (
  created boolean,
  error_code text,
  schedule_row jsonb
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_count integer;
  v_max_sched_seq integer;
  v_initial_seq integer;
  v_sched public.recurring_schedules%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('recurring:' || p_user_id));

  if p_end_date is not null and p_end_date < p_next_run_date then
    return query select false, 'invalid_dates'::text, null::jsonb;
    return;
  end if;

  select count(*)
  into v_count
  from public.recurring_schedules
  where user_id = p_user_id;

  if v_count >= greatest(1, coalesce(p_max_per_user, 100)) then
    return query select false, 'limit_exceeded'::text, null::jsonb;
    return;
  end if;

  select coalesce(max(rs.next_sequence), 0)
  into v_max_sched_seq
  from public.recurring_schedules rs
  where rs.user_id = p_user_id
    and rs.invoice_prefix = p_invoice_prefix;

  v_initial_seq := greatest(
    1,
    coalesce(p_next_sequence, 1),
    v_max_sched_seq + 1
  );

  insert into public.recurring_schedules (
    user_id,
    client_name,
    client_email,
    frequency,
    invoice_prefix,
    next_sequence,
    due_days_after_issue,
    next_run_date,
    end_date,
    status,
    auto_email,
    template_invoice
  ) values (
    p_user_id,
    p_client_name,
    p_client_email,
    p_frequency,
    p_invoice_prefix,
    v_initial_seq,
    p_due_days_after_issue,
    p_next_run_date,
    p_end_date,
    'active',
    coalesce(p_auto_email, false),
    coalesce(p_template_invoice, '{}'::jsonb)
  )
  returning * into v_sched;

  return query select true, null::text, to_jsonb(v_sched);
end;
$$;

revoke all on function public.create_recurring_schedule_safe(text, text, text, text, text, integer, integer, date, date, boolean, jsonb, integer) from public, anon, authenticated;
grant execute on function public.create_recurring_schedule_safe(text, text, text, text, text, integer, integer, date, date, boolean, jsonb, integer) to service_role;

-- Atomically locks, validates merged dates, and updates a recurring schedule
-- under the shared per-user advisory lock so concurrent edits and invoice
-- generation are strictly serialized.
create or replace function public.update_recurring_schedule_safe(
  p_schedule_id uuid,
  p_user_id text,
  p_frequency text default null,
  p_invoice_prefix text default null,
  p_next_sequence integer default null,
  p_due_days_after_issue integer default null,
  p_next_run_date date default null,
  p_set_end_date boolean default false,
  p_end_date date default null,
  p_status text default null,
  p_auto_email boolean default null,
  p_template_invoice jsonb default null,
  p_client_name text default null,
  p_set_client_email boolean default false,
  p_client_email text default null
)
returns table (
  updated boolean,
  error_code text,
  schedule_row jsonb
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_sched public.recurring_schedules%rowtype;
  v_next_run_date date;
  v_end_date date;
  v_status text;
begin
  perform pg_advisory_xact_lock(hashtext('recurring:' || p_user_id));

  select *
  into v_sched
  from public.recurring_schedules
  where id = p_schedule_id
    and user_id = p_user_id
  for update;

  if not found then
    return query select false, 'not_found'::text, null::jsonb;
    return;
  end if;

  v_next_run_date := coalesce(p_next_run_date, v_sched.next_run_date);
  v_end_date := case when p_set_end_date then p_end_date else v_sched.end_date end;
  v_status := coalesce(p_status, v_sched.status);

  if v_status <> 'completed' and v_end_date is not null and v_end_date < v_next_run_date then
    return query select false, 'invalid_dates'::text, to_jsonb(v_sched);
    return;
  end if;

  update public.recurring_schedules
  set
    frequency = coalesce(p_frequency, v_sched.frequency),
    invoice_prefix = coalesce(p_invoice_prefix, v_sched.invoice_prefix),
    next_sequence = coalesce(p_next_sequence, v_sched.next_sequence),
    due_days_after_issue = coalesce(p_due_days_after_issue, v_sched.due_days_after_issue),
    next_run_date = v_next_run_date,
    end_date = v_end_date,
    status = v_status,
    auto_email = coalesce(p_auto_email, v_sched.auto_email),
    template_invoice = coalesce(p_template_invoice, v_sched.template_invoice),
    client_name = coalesce(p_client_name, v_sched.client_name),
    client_email = case when p_set_client_email then p_client_email else v_sched.client_email end,
    version = v_sched.version + 1,
    updated_at = now()
  where id = v_sched.id
  returning * into v_sched;

  return query select true, null::text, to_jsonb(v_sched);
end;
$$;

revoke all on function public.update_recurring_schedule_safe(uuid, text, text, text, integer, integer, date, boolean, date, text, boolean, jsonb, text, boolean, text) from public, anon, authenticated;
grant execute on function public.update_recurring_schedule_safe(uuid, text, text, text, integer, integer, date, boolean, date, text, boolean, jsonb, text, boolean, text) to service_role;

-- Atomically claims a due (or manually triggered) recurring schedule row under
-- a per-user advisory lock + FOR UPDATE row lock, allocates a unique invoice
-- number across all user schedules/invoices, builds the invoice payload directly
-- from the locked row's template_invoice, inserts into cloud_invoices, and
-- advances next_run_date and version.
drop function if exists public.claim_and_generate_recurring_invoice(uuid, text, date, integer, boolean, bigint, date);

create or replace function public.claim_and_generate_recurring_invoice(
  p_schedule_id uuid,
  p_user_id text,
  p_expected_run_date date,
  p_expected_version integer,
  p_allow_manual boolean,
  p_client_updated_at_ms bigint,
  p_issue_date date
)
returns table (
  claimed boolean,
  schedule_row jsonb,
  generated_invoice_number text,
  generated_invoice_data jsonb,
  outbox_id uuid
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_sched public.recurring_schedules%rowtype;
  v_issue_date date;
  v_due_date date;
  v_base_next date;
  v_next_run_date date;
  v_next_status text;
  v_clean_prefix text;
  v_year text;
  v_seq integer;
  v_seq_str text;
  v_final_number text;
  v_saved_ms bigint;
  v_issue_display text;
  v_due_display text;
  v_details jsonb;
  v_final_data jsonb;
  v_recipient_email text;
  v_outbox_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('recurring:' || p_user_id));

  select *
  into v_sched
  from public.recurring_schedules
  where id = p_schedule_id
    and user_id = p_user_id
  for update;

  if not found then
    return query select false, null::jsonb, null::text, null::jsonb, null::uuid;
    return;
  end if;

  if v_sched.status <> 'active' then
    return query select false, to_jsonb(v_sched), null::text, null::jsonb, null::uuid;
    return;
  end if;

  if p_expected_version is not null and v_sched.version <> p_expected_version then
    return query select false, to_jsonb(v_sched), null::text, null::jsonb, null::uuid;
    return;
  end if;

  if not p_allow_manual and v_sched.next_run_date <> p_expected_run_date then
    return query select false, to_jsonb(v_sched), null::text, null::jsonb, null::uuid;
    return;
  end if;

  v_issue_date := case
    when p_allow_manual then p_issue_date
    else v_sched.next_run_date
  end;

  if v_sched.end_date is not null and v_issue_date > v_sched.end_date then
    return query select false, to_jsonb(v_sched), null::text, null::jsonb, null::uuid;
    return;
  end if;

  v_due_date := v_issue_date + greatest(0, coalesce(v_sched.due_days_after_issue, 15));
  v_base_next := greatest(v_sched.next_run_date, v_issue_date);
  v_next_run_date := case v_sched.frequency
    when 'weekly' then v_base_next + 7
    when 'monthly' then (v_base_next + interval '1 month')::date
    when 'quarterly' then (v_base_next + interval '3 months')::date
    when 'yearly' then (v_base_next + interval '1 year')::date
    else (v_base_next + interval '1 month')::date
  end;

  v_clean_prefix := left(
    nullif(regexp_replace(trim(coalesce(v_sched.invoice_prefix, 'RET')), '[^A-Za-z0-9_-]', '', 'g'), ''),
    24
  );
  if v_clean_prefix is null then
    v_clean_prefix := 'RET';
  end if;

  v_seq := greatest(1, coalesce(v_sched.next_sequence, 1));
  v_year := to_char(v_issue_date, 'YYYY');

  -- Ensure invoice_number uniqueness per user across all schedules and synced invoices
  loop
    v_seq_str := case
      when length(v_seq::text) >= 4 then v_seq::text
      else lpad(v_seq::text, 4, '0')
    end;
    v_final_number := v_clean_prefix || '-' || v_year || '-' || v_seq_str;
    exit when not exists (
      select 1
      from public.cloud_invoices ci
      where ci.user_id = v_sched.user_id
        and ci.invoice_number = v_final_number
    );
    v_seq := v_seq + 1;
  end loop;

  v_saved_ms := greatest(1, coalesce(p_client_updated_at_ms, 1));
  v_issue_display := public.format_invoice_display_date(v_issue_date);
  v_due_display := public.format_invoice_display_date(v_due_date);

  v_details := (
    coalesce(v_sched.template_invoice->'details', '{}'::jsonb)
    - 'syncCollisionKey'
    - 'clientInvoiceId'
  ) || jsonb_build_object(
    'invoiceNumber', v_final_number,
    'invoiceDate', v_issue_display,
    'dueDate', v_due_display,
    'paymentStatus', 'unpaid',
    'paidAmount', 0,
    'paidAt', '',
    'updatedAt', v_issue_display,
    'savedAtMs', v_saved_ms,
    'recurringScheduleId', v_sched.id::text
  );

  v_final_data := jsonb_set(
    coalesce(v_sched.template_invoice, '{}'::jsonb),
    '{details}',
    v_details,
    true
  );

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
    v_sched.user_id,
    v_final_number,
    v_final_data,
    'unpaid',
    0,
    v_saved_ms,
    null,
    now()
  );

  v_next_status := case
    when v_sched.end_date is not null and v_next_run_date > v_sched.end_date then 'completed'
    else 'active'
  end;

  v_recipient_email := coalesce(
    nullif(trim(coalesce(v_final_data->'receiver'->>'email', '')), ''),
    nullif(trim(coalesce(v_sched.client_email, '')), '')
  );
  if v_sched.auto_email and v_recipient_email is not null then
    insert into public.recurring_email_outbox (
      user_id,
      schedule_id,
      invoice_number,
      recipient_email,
      invoice_data,
      status,
      attempts,
      next_attempt_at
    ) values (
      v_sched.user_id,
      v_sched.id,
      v_final_number,
      v_recipient_email,
      v_final_data,
      'pending',
      0,
      now() - interval '5 seconds'
    )
    on conflict (user_id, invoice_number) do nothing
    returning id into v_outbox_id;
  end if;

  update public.recurring_schedules
  set
    next_sequence = v_seq + 1,
    last_run_date = v_issue_date,
    next_run_date = v_next_run_date,
    status = v_next_status,
    generated_count = v_sched.generated_count + 1,
    last_generated_invoice_number = v_final_number,
    version = v_sched.version + 1,
    updated_at = now()
  where id = v_sched.id
  returning * into v_sched;

  return query select true, to_jsonb(v_sched), v_final_number, v_final_data, v_outbox_id;
end;
$$;

revoke all on function public.claim_and_generate_recurring_invoice(uuid, text, date, integer, boolean, bigint, date) from public, anon, authenticated;
grant execute on function public.claim_and_generate_recurring_invoice(uuid, text, date, integer, boolean, bigint, date) to service_role;

-- Durable standalone tombstones keyed by manual invoice collision identity so
-- deletions that arrive before a colliding -SYNC-N alias still prevent stale
-- offline uploads from recreating the deleted manual invoice.
create table if not exists public.cloud_collision_tombstones (
  user_id text not null,
  collision_key text not null,
  invoice_number text not null default '',
  deleted_at_ms bigint not null default 0,
  deleted_at timestamptz not null default now(),
  primary key (user_id, collision_key)
);

alter table public.cloud_collision_tombstones enable row level security;

-- Protects recurring-generated invoices from being overwritten if an offline
-- client syncs a manual invoice that happened to allocate the same number.
-- Colliding offline invoices are preserved under a -SYNC-N suffix instead.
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
  v_target_number text;
  v_target_data jsonb;
  v_kind text;
  v_ts bigint;
  v_deleted_at timestamptz;
  v_status text;
  v_paid_amount numeric;
  v_existing_recurring_id text;
  v_incoming_recurring_id text;
  v_incoming_col_key text;
  v_collision_key text;
  v_remapped_number text;
  v_suffix integer;
  v_affected integer;
  v_uploaded integer := 0;
  v_deleted integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return query select 0, 0;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('recurring:' || p_user_id));

  for v_row in
    select elem
    from jsonb_array_elements(p_rows) as elem
    order by
      case coalesce(elem->>'kind', 'active')
        when 'deleted_collision' then 0
        when 'deleted_recurring' then 1
        when 'deleted' then 2
        else 3
      end asc,
      coalesce(elem->>'invoice_number', '') asc
  loop
    v_invoice_number := coalesce(v_row->>'invoice_number', '');
    if btrim(v_invoice_number) = '' then
      continue;
    end if;

    v_kind := coalesce(v_row->>'kind', 'active');
    v_ts := greatest(0, coalesce((v_row->>'client_updated_at_ms')::bigint, 0));

    if v_kind = 'deleted_collision' then
      v_deleted_at := coalesce((v_row->>'deleted_at')::timestamptz, now());
      v_collision_key := nullif(
        btrim(
          coalesce(
            v_row->>'sync_collision_key',
            v_row->'invoice_data'->'details'->>'syncCollisionKey',
            ''
          )
        ),
        ''
      );
      if v_collision_key is null then
        continue;
      end if;

      insert into public.cloud_collision_tombstones (
        user_id,
        collision_key,
        invoice_number,
        deleted_at_ms,
        deleted_at
      ) values (
        p_user_id,
        v_collision_key,
        v_invoice_number,
        v_ts,
        v_deleted_at
      )
      on conflict (user_id, collision_key) do update
      set
        invoice_number = case
          when excluded.deleted_at_ms >= cloud_collision_tombstones.deleted_at_ms
            then excluded.invoice_number
          else cloud_collision_tombstones.invoice_number
        end,
        deleted_at_ms = greatest(cloud_collision_tombstones.deleted_at_ms, excluded.deleted_at_ms),
        deleted_at = case
          when excluded.deleted_at_ms >= cloud_collision_tombstones.deleted_at_ms
            then excluded.deleted_at
          else cloud_collision_tombstones.deleted_at
        end;

      update public.cloud_invoices ci
      set
        payment_status = 'draft',
        paid_amount = 0,
        client_updated_at_ms = v_ts,
        deleted_at = coalesce(ci.deleted_at, v_deleted_at),
        updated_at = now()
      where ci.user_id = p_user_id
        and coalesce(ci.invoice_data->'details'->>'recurringScheduleId', '') = ''
        and (
          ci.invoice_data->'details'->>'syncCollisionKey' = v_collision_key
          or (
            nullif(btrim(coalesce(ci.invoice_data->'details'->>'clientInvoiceId', '')), '') is not null
            and 'cid:' || nullif(btrim(coalesce(ci.invoice_data->'details'->>'clientInvoiceId', '')), '') = v_collision_key
          )
        )
        and (
          (ci.deleted_at is null and v_ts >= ci.client_updated_at_ms)
          or (ci.deleted_at is not null and v_ts > ci.client_updated_at_ms)
        );
      get diagnostics v_affected = row_count;
      v_deleted := v_deleted + v_affected;
    elsif v_kind in ('deleted', 'deleted_recurring') then
      v_deleted_at := coalesce((v_row->>'deleted_at')::timestamptz, now());
      v_incoming_recurring_id := coalesce(
        nullif(btrim(coalesce(v_row->>'recurring_schedule_id', '')), ''),
        nullif(btrim(coalesce(v_row->'invoice_data'->'details'->>'recurringScheduleId', '')), ''),
        ''
      );
      v_collision_key := nullif(
        btrim(
          coalesce(
            v_row->>'sync_collision_key',
            v_row->'invoice_data'->'details'->>'syncCollisionKey',
            ''
          )
        ),
        ''
      );
      if v_collision_key is null and nullif(btrim(coalesce(v_row->'invoice_data'->'details'->>'clientInvoiceId', '')), '') is not null then
        v_collision_key := 'cid:' || nullif(btrim(coalesce(v_row->'invoice_data'->'details'->>'clientInvoiceId', '')), '');
      end if;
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
          when coalesce(cloud_invoices.invoice_data->'details'->>'recurringScheduleId', '') <> '' then cloud_invoices.invoice_data
          else excluded.invoice_data
        end,
        payment_status = 'draft',
        paid_amount = 0,
        client_updated_at_ms = excluded.client_updated_at_ms,
        deleted_at = excluded.deleted_at,
        updated_at = now()
      where
        (
          (
            v_kind = 'deleted_recurring'
            and v_incoming_recurring_id <> ''
            and coalesce(cloud_invoices.invoice_data->'details'->>'recurringScheduleId', '') = v_incoming_recurring_id
          )
          or (
            v_kind = 'deleted'
            and (
              coalesce(cloud_invoices.invoice_data->'details'->>'recurringScheduleId', '') = ''
              or coalesce(cloud_invoices.invoice_data->'details'->>'recurringScheduleId', '') = v_incoming_recurring_id
            )
            and (
              v_collision_key is null
              or cloud_invoices.invoice_data->'details'->>'syncCollisionKey' = v_collision_key
              or (
                nullif(btrim(coalesce(cloud_invoices.invoice_data->'details'->>'clientInvoiceId', '')), '') is not null
                and 'cid:' || nullif(btrim(coalesce(cloud_invoices.invoice_data->'details'->>'clientInvoiceId', '')), '') = v_collision_key
              )
            )
          )
        )
        and (
          (
            cloud_invoices.deleted_at is null
            and excluded.client_updated_at_ms >= cloud_invoices.client_updated_at_ms
          )
          or (
            cloud_invoices.deleted_at is not null
            and excluded.client_updated_at_ms > cloud_invoices.client_updated_at_ms
          )
        );

      get diagnostics v_affected = row_count;
      v_deleted := v_deleted + v_affected;

      v_collision_key := nullif(
        btrim(
          coalesce(
            v_row->>'sync_collision_key',
            v_row->'invoice_data'->'details'->>'syncCollisionKey',
            ''
          )
        ),
        ''
      );
      if v_kind = 'deleted_recurring' and v_incoming_recurring_id <> '' and v_affected = 0 and exists (
        select 1
        from public.cloud_invoices ci
        where ci.user_id = p_user_id
          and ci.invoice_number = v_invoice_number
          and coalesce(ci.invoice_data->'details'->>'recurringScheduleId', '') <> v_incoming_recurring_id
      ) then
        -- Another invoice occupies v_invoice_number; persist an identity-scoped
        -- recurring tombstone so other devices still learn about this deletion.
        v_collision_key := 'rec:' || v_incoming_recurring_id || ':' || v_invoice_number;
        insert into public.cloud_collision_tombstones (
          user_id,
          collision_key,
          invoice_number,
          deleted_at_ms,
          deleted_at
        ) values (
          p_user_id,
          v_collision_key,
          v_invoice_number,
          v_ts,
          v_deleted_at
        )
        on conflict (user_id, collision_key) do update
        set
          deleted_at_ms = greatest(cloud_collision_tombstones.deleted_at_ms, excluded.deleted_at_ms),
          deleted_at = case
            when excluded.deleted_at_ms >= cloud_collision_tombstones.deleted_at_ms
              then excluded.deleted_at
            else cloud_collision_tombstones.deleted_at
          end;
      end if;

      if v_kind = 'deleted' and v_collision_key is not null then
        insert into public.cloud_collision_tombstones (
          user_id,
          collision_key,
          invoice_number,
          deleted_at_ms,
          deleted_at
        ) values (
          p_user_id,
          v_collision_key,
          v_invoice_number,
          v_ts,
          v_deleted_at
        )
        on conflict (user_id, collision_key) do update
        set
          invoice_number = case
            when excluded.deleted_at_ms >= cloud_collision_tombstones.deleted_at_ms
              then excluded.invoice_number
            else cloud_collision_tombstones.invoice_number
          end,
          deleted_at_ms = greatest(cloud_collision_tombstones.deleted_at_ms, excluded.deleted_at_ms),
          deleted_at = case
            when excluded.deleted_at_ms >= cloud_collision_tombstones.deleted_at_ms
              then excluded.deleted_at
            else cloud_collision_tombstones.deleted_at
          end;

        update public.cloud_invoices ci
        set
          payment_status = 'draft',
          paid_amount = 0,
          client_updated_at_ms = v_ts,
          deleted_at = coalesce(ci.deleted_at, v_deleted_at),
          updated_at = now()
        where ci.user_id = p_user_id
          and coalesce(ci.invoice_data->'details'->>'recurringScheduleId', '') = ''
          and (
            ci.invoice_data->'details'->>'syncCollisionKey' = v_collision_key
            or (
              nullif(btrim(coalesce(ci.invoice_data->'details'->>'clientInvoiceId', '')), '') is not null
              and 'cid:' || nullif(btrim(coalesce(ci.invoice_data->'details'->>'clientInvoiceId', '')), '') = v_collision_key
            )
          )
          and (
            (ci.deleted_at is null and v_ts >= ci.client_updated_at_ms)
            or (ci.deleted_at is not null and v_ts > ci.client_updated_at_ms)
          );
        get diagnostics v_affected = row_count;
        v_deleted := v_deleted + v_affected;
      end if;
    else
      v_status := case
        when (v_row->>'payment_status') in ('unpaid', 'partial', 'paid', 'draft')
          then v_row->>'payment_status'
        else 'unpaid'
      end;
      v_paid_amount := coalesce((v_row->>'paid_amount')::numeric, 0);
      v_target_number := v_invoice_number;
      v_target_data := coalesce(v_row->'invoice_data', '{}'::jsonb);
      v_incoming_recurring_id := coalesce(v_target_data->'details'->>'recurringScheduleId', '');
      v_incoming_col_key := nullif(
        coalesce(
          nullif(btrim(coalesce(v_target_data->'details'->>'syncCollisionKey', '')), ''),
          case
            when nullif(btrim(coalesce(v_target_data->'details'->>'clientInvoiceId', '')), '') is not null
              then 'cid:' || nullif(btrim(coalesce(v_target_data->'details'->>'clientInvoiceId', '')), '')
            else null
          end
        ),
        ''
      );

      if v_incoming_recurring_id = '' then
        v_incoming_col_key := coalesce(
          v_incoming_col_key,
          'pay:' || md5((
            v_target_data
            #- '{details,savedAtMs}'
            #- '{details,updatedAt}'
            #- '{details,paymentStatus}'
            #- '{details,paidAmount}'
            #- '{details,paidAt}'
          )::text)
        );
        if exists (
          select 1
          from public.cloud_collision_tombstones ct
          where ct.user_id = p_user_id
            and ct.collision_key = v_incoming_col_key
            and ct.deleted_at_ms >= v_ts
        ) then
          continue;
        end if;
      end if;

      if v_incoming_recurring_id <> '' then
        if exists (
          select 1
          from public.cloud_collision_tombstones ct
          where ct.user_id = p_user_id
            and ct.collision_key = 'rec:' || v_incoming_recurring_id || ':' || v_target_number
            and ct.deleted_at_ms >= v_ts
        ) then
          continue;
        end if;
      end if;

      select coalesce(ci.invoice_data->'details'->>'recurringScheduleId', '')
      into v_existing_recurring_id
      from public.cloud_invoices ci
      where ci.user_id = p_user_id
        and ci.invoice_number = v_target_number;

      if found and v_existing_recurring_id <> '' and v_incoming_recurring_id <> v_existing_recurring_id then
        v_collision_key := coalesce(
          nullif(btrim(coalesce(v_target_data->'details'->>'syncCollisionKey', '')), ''),
          'cid:' || nullif(btrim(coalesce(v_target_data->'details'->>'clientInvoiceId', '')), ''),
          'pay:' || md5((
            v_target_data
            #- '{details,savedAtMs}'
            #- '{details,updatedAt}'
            #- '{details,paymentStatus}'
            #- '{details,paidAmount}'
            #- '{details,paidAt}'
          )::text)
        );

        select ci.invoice_number
        into v_remapped_number
        from public.cloud_invoices ci
        where ci.user_id = p_user_id
          and coalesce(ci.invoice_data->'details'->>'recurringScheduleId', '') = ''
          and (
            ci.invoice_data->'details'->>'syncCollisionKey' = v_collision_key
            or (
              nullif(btrim(coalesce(ci.invoice_data->'details'->>'clientInvoiceId', '')), '') is not null
              and 'cid:' || nullif(btrim(coalesce(ci.invoice_data->'details'->>'clientInvoiceId', '')), '') = v_collision_key
            )
          )
        limit 1;

        if found and v_remapped_number is not null then
          v_target_number := v_remapped_number;
        else
          v_suffix := 1;
          loop
            v_target_number := left(v_invoice_number, 100) || '-SYNC-' || v_suffix::text;
            exit when not exists (
              select 1
              from public.cloud_invoices ci2
              where ci2.user_id = p_user_id
                and ci2.invoice_number = v_target_number
            )
            and not exists (
              select 1
              from jsonb_array_elements(p_rows) as elem2
              where coalesce(elem2->>'kind', 'active') = 'active'
                and coalesce(elem2->>'invoice_number', '') = v_target_number
            );
            v_suffix := v_suffix + 1;
          end loop;
        end if;

        v_target_data := jsonb_set(
          jsonb_set(
            v_target_data,
            '{details,invoiceNumber}',
            to_jsonb(v_target_number),
            true
          ),
          '{details,syncCollisionKey}',
          to_jsonb(v_collision_key),
          true
        );
      end if;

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
        v_target_number,
        v_target_data,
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
