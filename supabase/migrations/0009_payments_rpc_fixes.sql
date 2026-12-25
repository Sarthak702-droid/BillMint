-- BillMint: Harden fulfill_payment_order RPC (advisory lock for concurrent renewals + exact successful payment_id)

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

  -- Serialize concurrent renewals for the same user + plan so two distinct orders
  -- cannot both read the same max(expires_at) under READ COMMITTED isolation.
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

  insert into public.pro_licenses (
    license_key,
    plan,
    email,
    user_id,
    user_email,
    status,
    expires_at,
    activated_at,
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
    v_notes,
    now(),
    now()
  )
  returning id into v_license_id;

  -- Always record the winning/captured payment ID (replacing any earlier failed attempt ID).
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

revoke all on function public.fulfill_payment_order(text, text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.fulfill_payment_order(text, text, text, integer, text, text) to service_role;
