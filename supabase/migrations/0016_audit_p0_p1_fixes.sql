-- BillMint Production Readiness & Security Audit Fixes (0016)
-- 1. Fix Founding Lifetime seat double-counting (UUID vs razorpay_order_id mismatch)
--    and explicitly revoke execute from public/anon/authenticated.
-- 2. Harden DPDP Rule 11 erasure (`hard_delete_user_account`):
--    - Scrub `pro_licenses.user_email` (previously left in plaintext).
--    - Require `p_email_verified = true` and `user_id/member_user_id is null`
--      for email-fallback matches (prevents cross-account erasure).
--    - Delete/scrub `razorpay_subscriptions`.
--    - Atomically record `erased_workspace_ids` and delete `invoice_payment_links`
--      inside the same transaction/advisory lock.
-- 3. Restore explicit table privilege revokes (service_role only) on tables
--    added in migrations 0014 and 0015.

-- ---------------------------------------------------------------------------
-- 1) Fix Founding Lifetime seat counter RPC
-- ---------------------------------------------------------------------------
create or replace function public.count_founding_lifetime_seats()
returns integer
language sql
security invoker
set search_path = public
as $$
  select count(*)::integer
  from (
    select id::text as seat_id
    from public.pro_licenses
    where plan = 'founding_lifetime'
      and status in ('active', 'revoked')
    union
    select coalesce(po.license_id::text, po.razorpay_order_id) as seat_id
    from public.payment_orders po
    where po.plan = 'founding_lifetime'
      and po.status = 'paid'
      and (po.license_id is not null or po.razorpay_order_id is not null)
  ) s;
$$;

revoke all on function public.count_founding_lifetime_seats()
  from public, anon, authenticated;
grant execute on function public.count_founding_lifetime_seats()
  to service_role;

-- ---------------------------------------------------------------------------
-- 2) Hardened DPDP Rule 11 hard_delete_user_account RPC
--    Drop the legacy 2-arg overload so PostgREST/RPC resolves unambiguously.
-- ---------------------------------------------------------------------------
drop function if exists public.hard_delete_user_account(text, text);

create or replace function public.hard_delete_user_account(
  p_user_id text,
  p_user_email text default null,
  p_email_verified boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id text := nullif(btrim(coalesce(p_user_id, '')), '');
  v_email text := nullif(lower(btrim(coalesce(p_user_email, ''))), '');
  v_email_verified boolean := coalesce(p_email_verified, false);
  v_now timestamptz := now();
  v_count bigint;
  v_deleted jsonb := '{}'::jsonb;
begin
  if v_user_id is null then
    raise exception 'p_user_id is required';
  end if;

  -- Serialize concurrent deletion / link creation for this account.
  perform pg_advisory_xact_lock(hashtextextended('erase:' || v_user_id, 0));

  -- Record permanent erasure marker & remove live payment links atomically
  -- (invoice_link_views cascades from invoice_payment_links FK).
  if to_regclass('public.erased_workspace_ids') is not null then
    insert into public.erased_workspace_ids (workspace_owner_id, erased_at)
    values (v_user_id, v_now)
    on conflict (workspace_owner_id)
    do update set erased_at = excluded.erased_at;
  end if;

  if to_regclass('public.invoice_payment_links') is not null then
    delete from public.invoice_payment_links where workspace_owner_id = v_user_id;
    get diagnostics v_count = row_count;
  else
    v_count := 0;
  end if;
  v_deleted := v_deleted || jsonb_build_object('invoice_payment_links', v_count);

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

  -- Only match team_members by email when email is verified and unclaimed.
  delete from public.team_members
   where workspace_owner_id = v_user_id
      or member_user_id = v_user_id
      or (
        v_email_verified
        and v_email is not null
        and member_user_id is null
        and lower(btrim(member_email)) = v_email
      );
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('team_members', v_count);

  delete from public.priority_support_tickets where user_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('priority_support_tickets', v_count);

  delete from public.workspace_settings where workspace_owner_id = v_user_id;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('workspace_settings', v_count);

  if v_email_verified and v_email is not null then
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

  -- Scrub PII from razorpay_subscriptions (added in migration 0014).
  if to_regclass('public.razorpay_subscriptions') is not null then
    update public.razorpay_subscriptions
       set user_email = null,
           short_url = null,
           license_key = null,
           status = case
             when status in ('created', 'authenticated', 'active', 'pending', 'halted') then 'cancelled'
             else status
           end,
           cancel_at_cycle_end = true,
           cancelled_at = coalesce(cancelled_at, v_now),
           metadata = jsonb_build_object('erased_pii', true, 'erased_at', v_now),
           updated_at = v_now
     where user_id = v_user_id;
    get diagnostics v_count = row_count;
  else
    v_count := 0;
  end if;
  v_deleted := v_deleted || jsonb_build_object('razorpay_subscriptions_anonymized', v_count);

  -- Revoke & strip ALL email/identity PII from licenses (including user_email!).
  -- Email fallback only matches unclaimed rows (user_id is null) for verified emails.
  update public.pro_licenses
     set status = 'revoked',
         user_id = null,
         email = null,
         user_email = null,
         notes = null,
         cancel_at_period_end = false,
         cancelled_at = coalesce(cancelled_at, v_now),
         cancel_reason = 'account_deleted',
         updated_at = v_now
   where user_id = v_user_id
      or (
        v_email_verified
        and v_email is not null
        and user_id is null
        and (
          lower(btrim(coalesce(email, ''))) = v_email
          or lower(btrim(coalesce(user_email, ''))) = v_email
        )
      );
  get diagnostics v_count = row_count;
  v_deleted := v_deleted || jsonb_build_object('pro_licenses_anonymized', v_count);

  -- Retain statutory tax/billing orders (GST & Income Tax laws), scrub personal fields.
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

revoke all on function public.hard_delete_user_account(text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.hard_delete_user_account(text, text, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- 3) Restore explicit service_role-only grants on 0014/0015 tables
-- ---------------------------------------------------------------------------
do $$
declare
  tbl text;
  tbls text[] := array[
    'razorpay_subscriptions',
    'invoice_payment_links',
    'invoice_link_views',
    'erased_workspace_ids'
  ];
begin
  foreach tbl in array tbls loop
    if to_regclass('public.' || tbl) is not null then
      execute format('alter table public.%I enable row level security', tbl);
      execute format('revoke all on table public.%I from public, anon, authenticated', tbl);
      execute format('grant all on table public.%I to service_role', tbl);
    end if;
  end loop;
end;
$$;
