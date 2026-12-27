-- BillMint Production Readiness & Security Audit Follow-ups (0017)
-- Separates new SQL hardening from already-applied migration 0016:
-- 1. Add atomic `reserve_founding_lifetime_order` RPC guarded by
--    `pg_advisory_xact_lock('founding_lifetime_cap')` (counts deduplicated
--    claimed seats + active unexpired pending reservations).
-- 2. Make `guard_payment_link_not_erased()` permanent (removes 15-minute window).
-- 3. Align `fulfill_payment_order()` with `hard_delete_user_account()` by
--    acquiring `pg_advisory_xact_lock('erase:' || user_id)` FIRST and refusing
--    to insert licenses for erased accounts (`erased_workspace_ids`).

-- ---------------------------------------------------------------------------
-- 1) Atomic Founding Lifetime seat reservation RPC
-- ---------------------------------------------------------------------------
create or replace function public.reserve_founding_lifetime_order(
  p_user_id text,
  p_user_email text,
  p_billing_cycle text,
  p_amount_paise integer,
  p_currency text,
  p_duration_days integer,
  p_idempotency_key text,
  p_request_fingerprint text,
  p_receipt text,
  p_metadata jsonb,
  p_expires_at timestamptz,
  p_cap integer
)
returns table (
  result_status text,
  order_row jsonb
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_cap integer := greatest(coalesce(p_cap, 100), 1);
  v_claimed integer := 0;
  v_pending integer := 0;
  v_inserted public.payment_orders%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('founding_lifetime_cap', 0));

  v_claimed := public.count_founding_lifetime_seats();

  select count(*)::integer
  into v_pending
  from public.payment_orders po
  where po.plan = 'founding_lifetime'
    and po.status in ('creating', 'created')
    and (po.expires_at is null or po.expires_at > now());

  if (v_claimed + v_pending) >= v_cap then
    return query select 'sold_out'::text, null::jsonb;
    return;
  end if;

  insert into public.payment_orders (
    user_id,
    user_email,
    plan,
    billing_cycle,
    amount_paise,
    currency,
    duration_days,
    idempotency_key,
    request_fingerprint,
    receipt,
    status,
    metadata,
    expires_at,
    created_at,
    updated_at
  ) values (
    p_user_id,
    p_user_email,
    'founding_lifetime',
    p_billing_cycle,
    p_amount_paise,
    p_currency,
    p_duration_days,
    p_idempotency_key,
    p_request_fingerprint,
    p_receipt,
    'creating',
    coalesce(p_metadata, '{}'::jsonb),
    p_expires_at,
    now(),
    now()
  )
  returning * into v_inserted;

  return query select 'reserved'::text, to_jsonb(v_inserted);
end;
$$;

revoke all on function public.reserve_founding_lifetime_order(
  text, text, text, integer, text, integer, text, text, text, jsonb, timestamptz, integer
) from public, anon, authenticated;
grant execute on function public.reserve_founding_lifetime_order(
  text, text, text, integer, text, integer, text, text, text, jsonb, timestamptz, integer
) to service_role;

-- ---------------------------------------------------------------------------
-- 2) Permanent erasure guard on invoice_payment_links (was 15-minute window)
-- ---------------------------------------------------------------------------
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
  ) then
    raise exception 'workspace_erased' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) Align fulfill_payment_order with DPDP erasure lock & erased_workspace_ids
-- ---------------------------------------------------------------------------
create or replace function public.fulfill_payment_order(
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_razorpay_signature text,
  p_verified_amount_paise integer,
  p_verified_currency text,
  p_generated_license_key text
)
returns table (
  result_status text,
  order_id uuid,
  user_id text,
  plan text,
  billing_cycle text,
  license_id uuid,
  license_key text,
  license_expires_at timestamptz,
  already_fulfilled boolean
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_order public.payment_orders%rowtype;
  v_base_expiry timestamptz;
  v_new_expiry timestamptz;
  v_license_id uuid;
  v_existing_max_expiry timestamptz;
  v_notes text;
  v_existing_payment_order_id uuid;
begin
  select *
  into v_order
  from public.payment_orders po
  where po.razorpay_order_id = p_razorpay_order_id
  for update;

  if not found then
    return query select
      'not_found'::text, null::uuid, null::text, null::text, null::text,
      null::uuid, null::text, null::timestamptz, false;
    return;
  end if;

  if p_verified_currency is distinct from v_order.currency
     or p_verified_amount_paise is distinct from v_order.amount_paise then
    return query select
      'amount_mismatch'::text, v_order.id, v_order.user_id, v_order.plan, v_order.billing_cycle,
      null::uuid, null::text, null::timestamptz, false;
    return;
  end if;

  if v_order.status = 'refunded' then
    return query select
      'refunded'::text, v_order.id, v_order.user_id, v_order.plan, v_order.billing_cycle,
      v_order.license_id, v_order.license_key, null::timestamptz, false;
    return;
  end if;

  if v_order.status = 'paid' then
    if v_order.razorpay_payment_id is not null
       and p_razorpay_payment_id is not null
       and v_order.razorpay_payment_id <> p_razorpay_payment_id then
      return query select
        'payment_conflict'::text, v_order.id, v_order.user_id, v_order.plan, v_order.billing_cycle,
        v_order.license_id, v_order.license_key, null::timestamptz, false;
      return;
    end if;

    select pl.expires_at
    into v_new_expiry
    from public.pro_licenses pl
    where pl.id = v_order.license_id;

    return query select
      'paid'::text, v_order.id, v_order.user_id, v_order.plan, v_order.billing_cycle,
      v_order.license_id, v_order.license_key, v_new_expiry, true;
    return;
  end if;

  select po.id
  into v_existing_payment_order_id
  from public.payment_orders po
  where po.razorpay_payment_id = p_razorpay_payment_id
    and po.id <> v_order.id
  limit 1;

  if found then
    return query select
      'payment_conflict'::text, v_order.id, v_order.user_id, v_order.plan, v_order.billing_cycle,
      null::uuid, null::text, null::timestamptz, false;
    return;
  end if;

  -- Acquire erasure lock FIRST (same canonical order as hard_delete_user_account)
  -- so an in-flight webhook can never insert a new license after account erasure.
  perform pg_advisory_xact_lock(
    hashtextextended('erase:' || v_order.user_id, 0)
  );

  if to_regclass('public.erased_workspace_ids') is not null and exists (
    select 1
    from public.erased_workspace_ids e
    where e.workspace_owner_id = v_order.user_id
  ) then
    return query select
      'account_erased'::text, v_order.id, v_order.user_id, v_order.plan, v_order.billing_cycle,
      null::uuid, null::text, null::timestamptz, false;
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_order.user_id || ':' || v_order.plan, 0)
  );

  if v_order.duration_days is null then
    v_new_expiry := null;
  else
    select max(pl.expires_at)
    into v_existing_max_expiry
    from public.pro_licenses pl
    where pl.user_id = v_order.user_id
      and pl.plan = v_order.plan
      and pl.status = 'active'
      and pl.expires_at is not null
      and pl.expires_at > now();

    v_base_expiry := greatest(coalesce(v_existing_max_expiry, now()), now());
    v_new_expiry := v_base_expiry + make_interval(days => v_order.duration_days);
  end if;

  v_notes := 'razorpay:' || p_razorpay_order_id || ':' || p_razorpay_payment_id;

  -- Clear any pending period-end cancellation on active same-plan licenses when renewing.
  update public.pro_licenses pl
  set
    cancel_at_period_end = false,
    cancelled_at = null,
    cancel_reason = null,
    updated_at = now()
  where pl.user_id = v_order.user_id
    and pl.plan = v_order.plan
    and pl.status = 'active'
    and pl.cancel_at_period_end = true;

  insert into public.pro_licenses (
    license_key,
    plan,
    email,
    user_id,
    user_email,
    status,
    expires_at,
    activated_at,
    cancel_at_period_end,
    cancelled_at,
    cancel_reason,
    notes,
    created_at,
    updated_at
  ) values (
    p_generated_license_key,
    v_order.plan,
    v_order.user_email,
    v_order.user_id,
    v_order.user_email,
    'active',
    v_new_expiry,
    now(),
    false,
    null,
    null,
    v_notes,
    now(),
    now()
  )
  returning id into v_license_id;

  update public.payment_orders po
  set
    status = 'paid',
    razorpay_payment_id = p_razorpay_payment_id,
    razorpay_signature = coalesce(p_razorpay_signature, po.razorpay_signature),
    license_id = v_license_id,
    license_key = p_generated_license_key,
    failure_code = null,
    failure_reason = null,
    paid_at = coalesce(po.paid_at, now()),
    updated_at = now()
  where po.id = v_order.id;

  return query select
    'paid'::text, v_order.id, v_order.user_id, v_order.plan, v_order.billing_cycle,
    v_license_id, p_generated_license_key, v_new_expiry, false;
end;
$$;

revoke all on function public.fulfill_payment_order(text, text, text, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.fulfill_payment_order(text, text, text, integer, text, text)
  to service_role;
