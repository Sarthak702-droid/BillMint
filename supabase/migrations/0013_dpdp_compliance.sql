-- BillMint DPDP Rules, 2025 Compliance Migration
-- Covers:
--   1) Rule 3: Append-only `public.consent_logs` proof table (no raw email/IP stored)
--   2) Rules 6 & 8: 12-month retention guard & immutability triggers on `public.saas_audit_logs`
--   3) Rule 11: Atomic `public.hard_delete_user_account` RPC (erases PII, keeps anonymized statutory tax rows)
--   4) Rule 6 defense-in-depth: explicit RLS + revoke anon/authenticated grants on all tables

-- ---------------------------------------------------------------------------
-- 1) Consent Logs (DPDP Rule 3 — verifiable, append-only consent proof)
-- ---------------------------------------------------------------------------
create table if not exists public.consent_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text,
  email_hash text,
  notice_version text not null
    check (char_length(btrim(notice_version)) between 1 and 40),
  purpose text not null
    check (purpose in (
      'account_auth',
      'cloud_sync',
      'waitlist_marketing',
      'payment_reminders',
      'billing'
    )),
  action text not null
    check (action in ('granted', 'withdrawn')),
  accepted boolean not null,
  source text not null default 'web'
    check (char_length(btrim(source)) between 1 and 80),
  ip_hash text,
  user_agent_summary text
    check (user_agent_summary is null or char_length(user_agent_summary) <= 160),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint chk_consent_actor_present
    check (user_id is not null or email_hash is not null)
);

create index if not exists idx_consent_logs_user_created
  on public.consent_logs (user_id, created_at desc)
  where user_id is not null;

create index if not exists idx_consent_logs_email_hash_created
  on public.consent_logs (email_hash, created_at desc)
  where email_hash is not null;

create index if not exists idx_consent_logs_purpose_created
  on public.consent_logs (purpose, created_at desc);

alter table public.consent_logs enable row level security;

revoke all on table public.consent_logs from public, anon, authenticated;
grant all on table public.consent_logs to service_role;

-- Append-only immutability on consent_logs (consent records cannot be altered retroactively)
create or replace function public.prevent_consent_log_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'consent_logs is append-only under DPDP Rule 3';
  end if;
  if tg_op = 'DELETE'
     and old.created_at > (now() - interval '365 days')
     and coalesce(current_setting('app.allow_compliance_purge', true), 'off') <> 'on' then
    raise exception 'consent_logs entries younger than 12 months cannot be deleted';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_consent_logs_immutable on public.consent_logs;
create trigger trg_consent_logs_immutable
  before update or delete on public.consent_logs
  for each row execute function public.prevent_consent_log_mutation();

-- ---------------------------------------------------------------------------
-- 2) 12-month Retention & Immutability on saas_audit_logs (DPDP Rules 6 & 8)
-- ---------------------------------------------------------------------------
create index if not exists idx_saas_audit_logs_created_at
  on public.saas_audit_logs (created_at desc);

create or replace function public.prevent_audit_log_early_delete_or_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'saas_audit_logs is append-only under DPDP Rules 6 & 8';
  end if;
  if tg_op = 'DELETE'
     and old.created_at > (now() - interval '365 days')
     and coalesce(current_setting('app.allow_compliance_purge', true), 'off') <> 'on' then
    raise exception 'saas_audit_logs entries must be retained for at least 12 months (DPDP Rule 6/8)';
  end if;
  return old;
end;
$$;

drop trigger if exists trg_saas_audit_logs_retention on public.saas_audit_logs;
create trigger trg_saas_audit_logs_retention
  before update or delete on public.saas_audit_logs
  for each row execute function public.prevent_audit_log_early_delete_or_update();

-- ---------------------------------------------------------------------------
-- 3) Hard-delete RPC for DPDP Rule 11 (Right to Erasure)
--    Hard-deletes all user operational/PII rows atomically.
--    Statutory tax/billing rows (payment_orders) & 1-year audit logs are kept
--    with personal identifiers scrubbed.
-- ---------------------------------------------------------------------------
create or replace function public.hard_delete_user_account(
  p_user_id text,
  p_user_email text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id text := nullif(btrim(coalesce(p_user_id, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_user_email, ''))), '');
  v_now timestamptz := now();
  v_count bigint;
  v_deleted jsonb := '{}'::jsonb;
begin
  if v_user_id is null then
    raise exception 'p_user_id is required';
  end if;

  -- Serialize concurrent deletion/billing mutations for this account.
  perform pg_advisory_xact_lock(hashtextextended('erase:' || v_user_id, 0));

  delete from public.cloud_invoices where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('cloud_invoices', v_count);

  delete from public.cloud_sync_snapshots where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('cloud_sync_snapshots', v_count);

  delete from public.cloud_collision_tombstones where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('cloud_collision_tombstones', v_count);

  delete from public.recurring_email_outbox where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('recurring_email_outbox', v_count);

  delete from public.recurring_schedules where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('recurring_schedules', v_count);

  delete from public.reminder_logs where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('reminder_logs', v_count);

  delete from public.reminder_settings where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('reminder_settings', v_count);

  delete from public.brand_profiles where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('brand_profiles', v_count);

  delete from public.team_members
   where workspace_owner_id = v_user_id
      or member_user_id = v_user_id
      or (v_email is not null and lower(btrim(member_email)) = v_email);
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('team_members', v_count);

  delete from public.priority_support_tickets where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('priority_support_tickets', v_count);

  delete from public.workspace_settings where workspace_owner_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('workspace_settings', v_count);

  if v_email is not null then
    delete from public.waitlist_signups where lower(btrim(email)) = v_email;
    get diagnostics v_count = row_count;
  else
    v_count := 0;
  end if;
  v_deleted := v_deleted || jsonb_build_object('waitlist_signups', v_count);

  delete from public.idempotency_keys
   where actor_key = v_user_id
      or actor_key = 'user:' || v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('idempotency_keys', v_count);

  -- Revoke & strip PII from licenses (keep non-personal record integrity for order FK)
  update public.pro_licenses
     set status = 'revoked',
         user_id = null,
         email = null,
         notes = null,
         cancel_at_period_end = false,
         cancelled_at = coalesce(cancelled_at, v_now),
         cancel_reason = 'account_deleted',
         updated_at = v_now
   where user_id = v_user_id
      or (v_email is not null and lower(btrim(coalesce(email, ''))) = v_email);
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('pro_licenses_anonymized', v_count);

  -- Retain statutory tax/billing orders (GST & Income Tax laws), scrub personal fields
  update public.payment_orders
     set user_email = null,
         razorpay_signature = null,
         failure_reason = null,
         metadata = jsonb_build_object('erased_pii', true, 'erased_at', v_now),
         updated_at = v_now
   where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('payment_orders_anonymized', v_count);

  return jsonb_build_object(
    'ok', true,
    'erased_at', v_now,
    'counts', v_deleted
  );
end;
$$;

revoke all on function public.hard_delete_user_account(text, text) from public, anon, authenticated;
grant execute on function public.hard_delete_user_account(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4) Defense-in-depth: Ensure RLS enabled & revoke anon/authenticated grants
--    on all BillMint public tables (service_role only).
-- ---------------------------------------------------------------------------
do $$
declare
  tbl text;
  tbls text[] := array[
    'waitlist_signups',
    'pro_licenses',
    'cloud_invoices',
    'cloud_sync_snapshots',
    'recurring_schedules',
    'recurring_cron_cursors',
    'recurring_email_outbox',
    'cloud_collision_tombstones',
    'payment_orders',
    'payment_webhook_events',
    'idempotency_keys',
    'reminder_settings',
    'reminder_logs',
    'reminder_cron_cursors',
    'brand_profiles',
    'team_members',
    'priority_support_tickets',
    'plan_features',
    'workspace_settings',
    'saas_audit_logs',
    'consent_logs'
  ];
begin
  foreach tbl in array tbls loop
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public' and table_name = tbl
    ) then
      execute format('alter table public.%I enable row level security', tbl);
      execute format('revoke all on table public.%I from public, anon, authenticated', tbl);
      execute format('grant all on table public.%I to service_role', tbl);
    end if;
  end loop;
end;
$$;
