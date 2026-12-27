-- BillMint Masterstroke: 1-Click Live Payment Links (/i/[slug]) + View Tracking
-- Enables "Get Paid Faster" shareable invoice links with 1-tap UPI (GPay/PhonePe/Paytm/BHIM),
-- bot-filtered view tracking ("Client viewed 2m ago"), and UPI tap intent telemetry.
-- All tables have Row-Level Security enabled with NO public policies.
-- Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

-- 1) Seed plan_features flag (Pro/Agency enabled, Free locked — flippable in SQL with 0 deploys)
insert into public.plan_features (plan_tier, feature_key, enabled, description)
values
  ('free', 'live_payment_links', false, '1-Click Live Payment Links (/i/[slug]) with UPI & view tracking'),
  ('pro', 'live_payment_links', true, '1-Click Live Payment Links (/i/[slug]) with UPI & view tracking'),
  ('agency', 'live_payment_links', true, '1-Click Live Payment Links (/i/[slug]) with UPI & view tracking')
on conflict (plan_tier, feature_key) do update
set
  enabled = excluded.enabled,
  description = excluded.description,
  updated_at = now();

-- 2) Live shareable invoice links
create table if not exists public.invoice_payment_links (
  id uuid primary key default gen_random_uuid(),
  workspace_owner_id text not null,
  created_by_user_id text not null,
  slug text not null unique
    check (slug ~ '^[A-Za-z0-9]{8,24}$'),
  invoice_number text not null,
  client_invoice_id text,
  invoice_snapshot jsonb not null,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'partial', 'paid', 'draft')),
  paid_amount numeric not null default 0 check (paid_amount >= 0),
  total_amount numeric not null default 0 check (total_amount >= 0),
  currency text not null default 'INR',
  upi_id text,
  due_date text,
  hide_branding boolean not null default false,
  is_active boolean not null default true,
  revoked_at timestamptz,
  view_count integer not null default 0 check (view_count >= 0),
  unique_viewer_count integer not null default 0 check (unique_viewer_count >= 0),
  upi_click_count integer not null default 0 check (upi_click_count >= 0),
  first_viewed_at timestamptz,
  last_viewed_at timestamptz,
  last_upi_click_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_invoice_payment_links_active_invoice
  on public.invoice_payment_links (workspace_owner_id, invoice_number)
  where revoked_at is null;

create index if not exists idx_invoice_payment_links_workspace
  on public.invoice_payment_links (workspace_owner_id, updated_at desc);

create index if not exists idx_invoice_payment_links_active_slug
  on public.invoice_payment_links (slug)
  where is_active = true and revoked_at is null;

alter table public.invoice_payment_links enable row level security;

-- 3) Deduplicated view & intent event log (DPDP-safe: stores salted SHA-256 hash only, never raw IP)
create table if not exists public.invoice_link_views (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.invoice_payment_links(id) on delete cascade,
  viewer_hash text not null,
  user_agent_family text,
  event_type text not null default 'view'
    check (event_type in ('view', 'upi_click', 'pdf_print')),
  viewed_at timestamptz not null default now()
);

create index if not exists idx_invoice_link_views_dedupe
  on public.invoice_link_views (link_id, viewer_hash, event_type, viewed_at desc);

create index if not exists idx_invoice_link_views_link_time
  on public.invoice_link_views (link_id, viewed_at desc);

alter table public.invoice_link_views enable row level security;

-- 4) Atomic, deduped view / UPI click / PDF print tracking RPC
create or replace function public.record_invoice_link_view(
  p_slug text,
  p_viewer_hash text,
  p_event_type text default 'view',
  p_user_agent_family text default null,
  p_dedupe_seconds integer default 300
)
returns table (
  recorded boolean,
  view_count integer,
  unique_viewer_count integer,
  upi_click_count integer,
  last_viewed_at timestamptz,
  last_upi_click_at timestamptz
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_link public.invoice_payment_links%rowtype;
  v_recent_exists boolean := false;
  v_seen_before boolean := false;
  v_safe_event text;
  v_safe_dedupe integer;
  v_now timestamptz;
begin
  v_safe_event := case
    when p_event_type in ('view', 'upi_click', 'pdf_print') then p_event_type
    else 'view'
  end;

  v_safe_dedupe := greatest(
    0,
    least(
      coalesce(p_dedupe_seconds, case when v_safe_event = 'view' then 300 else 30 end),
      86400
    )
  );

  select *
  into v_link
  from public.invoice_payment_links as l
  where l.slug = p_slug
    and l.is_active = true
    and l.revoked_at is null
  for update;

  if not found then
    return query select false, 0, 0, 0, null::timestamptz, null::timestamptz;
    return;
  end if;

  -- Capture clock_timestamp() after acquiring the row lock so concurrent views
  -- never move last_viewed_at backwards.
  v_now := clock_timestamp();

  if v_safe_dedupe > 0 then
    select exists (
      select 1
      from public.invoice_link_views lv
      where lv.link_id = v_link.id
        and lv.viewer_hash = p_viewer_hash
        and lv.event_type = v_safe_event
        and lv.viewed_at >= v_now - make_interval(secs => v_safe_dedupe)
    )
    into v_recent_exists;
  end if;

  if v_recent_exists then
    return query
      select
        false,
        v_link.view_count,
        v_link.unique_viewer_count,
        v_link.upi_click_count,
        v_link.last_viewed_at,
        v_link.last_upi_click_at;
    return;
  end if;

  if v_safe_event = 'view' then
    select exists (
      select 1
      from public.invoice_link_views lv
      where lv.link_id = v_link.id
        and lv.viewer_hash = p_viewer_hash
        and lv.event_type = 'view'
    )
    into v_seen_before;
  end if;

  insert into public.invoice_link_views (
    link_id,
    viewer_hash,
    user_agent_family,
    event_type,
    viewed_at
  ) values (
    v_link.id,
    p_viewer_hash,
    nullif(left(btrim(coalesce(p_user_agent_family, '')), 64), ''),
    v_safe_event,
    v_now
  );

  if v_safe_event = 'view' then
    update public.invoice_payment_links as l
    set
      view_count = l.view_count + 1,
      unique_viewer_count = l.unique_viewer_count + case when v_seen_before then 0 else 1 end,
      first_viewed_at = coalesce(l.first_viewed_at, v_now),
      last_viewed_at = v_now,
      updated_at = v_now
    where l.id = v_link.id
    returning l.* into v_link;
  elsif v_safe_event = 'upi_click' then
    update public.invoice_payment_links as l
    set
      upi_click_count = l.upi_click_count + 1,
      last_upi_click_at = v_now,
      last_viewed_at = coalesce(l.last_viewed_at, v_now),
      first_viewed_at = coalesce(l.first_viewed_at, v_now),
      updated_at = v_now
    where l.id = v_link.id
    returning l.* into v_link;
  else
    update public.invoice_payment_links as l
    set
      last_viewed_at = v_now,
      first_viewed_at = coalesce(l.first_viewed_at, v_now),
      updated_at = v_now
    where l.id = v_link.id
    returning l.* into v_link;
  end if;

  return query
    select
      true,
      v_link.view_count,
      v_link.unique_viewer_count,
      v_link.upi_click_count,
      v_link.last_viewed_at,
      v_link.last_upi_click_at;
end;
$$;

revoke all on function public.record_invoice_link_view(text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.record_invoice_link_view(text, text, text, text, integer)
  to service_role;

-- 5) Short-lived erasure markers to prevent in-flight link creation from
-- recreating public invoices immediately after DPDP Rule 11 account erasure.
-- Stores only internal opaque workspace_owner_id + timestamp (no PII).
create table if not exists public.erased_workspace_ids (
  workspace_owner_id text primary key,
  erased_at timestamptz not null default now()
);

alter table public.erased_workspace_ids enable row level security;

create or replace function public.guard_payment_link_not_erased()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('erase:' || new.workspace_owner_id, 0));
  if exists (
    select 1
    from public.erased_workspace_ids e
    where e.workspace_owner_id = new.workspace_owner_id
      and e.erased_at >= now() - interval '15 minutes'
  ) then
    raise exception 'workspace_erased' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_payment_link_not_erased on public.invoice_payment_links;
create trigger trg_guard_payment_link_not_erased
  before insert on public.invoice_payment_links
  for each row
  execute function public.guard_payment_link_not_erased();

create or replace function public.erase_workspace_payment_links(
  p_workspace_owner_id text
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_owner_id text := nullif(btrim(p_workspace_owner_id), '');
  v_count integer := 0;
begin
  if v_owner_id is null then
    raise exception 'p_workspace_owner_id is required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('erase:' || v_owner_id, 0));

  insert into public.erased_workspace_ids (workspace_owner_id, erased_at)
  values (v_owner_id, now())
  on conflict (workspace_owner_id) do update
  set erased_at = excluded.erased_at;

  delete from public.invoice_payment_links
  where workspace_owner_id = v_owner_id;
  get diagnostics v_count = row_count;

  return v_count;
end;
$$;

revoke all on function public.erase_workspace_payment_links(text)
  from public, anon, authenticated;
grant execute on function public.erase_workspace_payment_links(text)
  to service_role;
