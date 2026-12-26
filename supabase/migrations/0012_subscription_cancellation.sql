-- BillMint: Self-serve Subscription Cancellation & Resume Support
-- Adds period-end / immediate cancellation tracking columns to public.pro_licenses.
-- All updates remain strictly server-side via SUPABASE_SERVICE_ROLE_KEY (no public RLS policies).

alter table public.pro_licenses
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancel_reason text;

create index if not exists idx_pro_licenses_user_status
  on public.pro_licenses (user_id, status)
  where user_id is not null;

-- Keep fulfill_payment_order aligned with renewal/re-subscribe UX:
-- When a user buys/renews a paid plan, the newly inserted license starts fresh
-- (cancel_at_period_end = false, cancelled_at = null, cancel_reason = null)
-- and any earlier active same-plan licenses clear stale cancellation flags.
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

revoke all on function public.fulfill_payment_order(text, text, text, integer, text, text) from public, anon, authenticated;
grant execute on function public.fulfill_payment_order(text, text, text, integer, text, text) to service_role;

-- Atomic per-owner subscription cancellation and resumption.
-- Serializes reads and updates across owned and verified email-reserved rows
-- under a per-owner advisory transaction lock so concurrent binds/cancels/resumes
-- cannot leave a mixed or missed license state.
create or replace function public.cancel_user_subscription(
  p_user_id text,
  p_user_email text,
  p_email_verified boolean,
  p_mode text,
  p_reason text default null,
  p_grace_days integer default 7
)
returns table (
  result_status text,
  already_changed boolean,
  plan text,
  expires_at timestamptz,
  cancelled_at timestamptz,
  affected_count integer,
  affected_keys text[]
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_grace_cutoff timestamptz := v_now - make_interval(days => greatest(coalesce(p_grace_days, 7), 0));
  v_normalized_email text := nullif(lower(btrim(coalesce(p_user_email, ''))), '');
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 300), '');
  v_best record;
  v_is_lifetime boolean := false;
  v_is_grace boolean := false;
  v_has_pending_time_bound boolean := false;
  v_affected_keys text[] := '{}'::text[];
  v_affected_count integer := 0;
begin
  if p_mode not in ('period_end', 'immediate') then
    return query select 'invalid_mode'::text, false, null::text, null::timestamptz, null::timestamptz, 0, '{}'::text[];
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sub:' || p_user_id, 0));

  -- Select the highest-priority readable license across owned + verified email-reserved rows.
  select pl.plan, pl.expires_at, pl.cancel_at_period_end, pl.cancelled_at
  into v_best
  from public.pro_licenses pl
  where pl.status = 'active'
    and (
      pl.user_id = p_user_id
      or (
        p_email_verified is true
        and v_normalized_email is not null
        and pl.user_id is null
        and lower(btrim(coalesce(pl.email, ''))) = v_normalized_email
      )
    )
    and (
      pl.plan = 'founding_lifetime'
      or pl.expires_at is null
      or pl.expires_at > v_grace_cutoff
    )
  order by
    case pl.plan
      when 'agency' then 3
      when 'founding_lifetime' then 2
      when 'pro_yearly' then 2
      when 'pro_monthly' then 2
      else 1
    end desc,
    (pl.plan = 'founding_lifetime' or pl.expires_at is null) desc,
    pl.expires_at desc nulls first,
    pl.cancel_at_period_end asc
  limit 1;

  if not found then
    return query select 'not_found'::text, false, null::text, null::timestamptz, null::timestamptz, 0, '{}'::text[];
    return;
  end if;

  v_is_lifetime := (v_best.plan = 'founding_lifetime' or v_best.expires_at is null);
  v_is_grace := (not v_is_lifetime and v_best.expires_at <= v_now);

  if p_mode = 'period_end' then
    if v_is_lifetime then
      return query select 'lifetime_blocked'::text, false, v_best.plan, v_best.expires_at, null::timestamptz, 0, '{}'::text[];
      return;
    end if;
    if v_is_grace then
      return query select 'grace_blocked'::text, false, v_best.plan, v_best.expires_at, null::timestamptz, 0, '{}'::text[];
      return;
    end if;

    select exists (
      select 1
      from public.pro_licenses pl
      where pl.status = 'active'
        and pl.plan <> 'founding_lifetime'
        and pl.expires_at is not null
        and pl.expires_at > v_now
        and pl.cancel_at_period_end is false
        and (
          pl.user_id = p_user_id
          or (
            p_email_verified is true
            and v_normalized_email is not null
            and pl.user_id is null
            and lower(btrim(coalesce(pl.email, ''))) = v_normalized_email
          )
        )
    ) into v_has_pending_time_bound;

    if not v_has_pending_time_bound then
      return query select
        'ok'::text,
        true,
        v_best.plan,
        v_best.expires_at,
        coalesce(v_best.cancelled_at, v_now),
        0,
        '{}'::text[];
      return;
    end if;

    with updated as (
      update public.pro_licenses pl
      set
        cancel_at_period_end = true,
        cancelled_at = v_now,
        cancel_reason = v_reason,
        updated_at = v_now
      where pl.status = 'active'
        and pl.plan <> 'founding_lifetime'
        and pl.expires_at is not null
        and pl.expires_at > v_now
        and (
          pl.user_id = p_user_id
          or (
            p_email_verified is true
            and v_normalized_email is not null
            and pl.user_id is null
            and lower(btrim(coalesce(pl.email, ''))) = v_normalized_email
          )
        )
      returning pl.license_key
    )
    select count(*)::integer, coalesce(array_agg(u.license_key), '{}'::text[])
    into v_affected_count, v_affected_keys
    from updated u;

    return query select
      'ok'::text,
      false,
      v_best.plan,
      v_best.expires_at,
      v_now,
      v_affected_count,
      v_affected_keys;
    return;
  end if;

  -- mode = immediate: revoke all readable owned and verified email-reserved rows (including grace).
  with updated as (
    update public.pro_licenses pl
    set
      status = 'revoked',
      cancel_at_period_end = false,
      cancelled_at = v_now,
      cancel_reason = v_reason,
      updated_at = v_now
    where pl.status = 'active'
      and (
        pl.user_id = p_user_id
        or (
          p_email_verified is true
          and v_normalized_email is not null
          and pl.user_id is null
          and lower(btrim(coalesce(pl.email, ''))) = v_normalized_email
        )
      )
      and (
        pl.plan = 'founding_lifetime'
        or pl.expires_at is null
        or pl.expires_at > v_grace_cutoff
      )
    returning pl.license_key
  )
  select count(*)::integer, coalesce(array_agg(u.license_key), '{}'::text[])
  into v_affected_count, v_affected_keys
  from updated u;

  return query select
    'ok'::text,
    false,
    v_best.plan,
    null::timestamptz,
    v_now,
    v_affected_count,
    v_affected_keys;
end;
$$;

create or replace function public.resume_user_subscription(
  p_user_id text,
  p_user_email text,
  p_email_verified boolean
)
returns table (
  result_status text,
  already_changed boolean,
  plan text,
  expires_at timestamptz,
  affected_count integer,
  affected_keys text[]
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_normalized_email text := nullif(lower(btrim(coalesce(p_user_email, ''))), '');
  v_best record;
  v_affected_keys text[] := '{}'::text[];
  v_affected_count integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('sub:' || p_user_id, 0));

  select pl.plan, pl.expires_at
  into v_best
  from public.pro_licenses pl
  where pl.status = 'active'
    and (
      pl.user_id = p_user_id
      or (
        p_email_verified is true
        and v_normalized_email is not null
        and pl.user_id is null
        and lower(btrim(coalesce(pl.email, ''))) = v_normalized_email
      )
    )
    and (
      pl.plan = 'founding_lifetime'
      or pl.expires_at is null
      or pl.expires_at > v_now
    )
  order by
    case pl.plan
      when 'agency' then 3
      when 'founding_lifetime' then 2
      when 'pro_yearly' then 2
      when 'pro_monthly' then 2
      else 1
    end desc,
    (pl.plan = 'founding_lifetime' or pl.expires_at is null) desc,
    pl.expires_at desc nulls first,
    pl.cancel_at_period_end asc
  limit 1;

  if not found then
    return query select 'not_found'::text, false, null::text, null::timestamptz, 0, '{}'::text[];
    return;
  end if;

  with updated as (
    update public.pro_licenses pl
    set
      cancel_at_period_end = false,
      cancelled_at = null,
      cancel_reason = null,
      updated_at = v_now
    where pl.status = 'active'
      and pl.cancel_at_period_end is true
      and (
        pl.user_id = p_user_id
        or (
          p_email_verified is true
          and v_normalized_email is not null
          and pl.user_id is null
          and lower(btrim(coalesce(pl.email, ''))) = v_normalized_email
        )
      )
      and (
        pl.plan = 'founding_lifetime'
        or pl.expires_at is null
        or pl.expires_at > v_now
      )
    returning pl.license_key
  )
  select count(*)::integer, coalesce(array_agg(u.license_key), '{}'::text[])
  into v_affected_count, v_affected_keys
  from updated u;

  return query select
    'ok'::text,
    (v_affected_count = 0),
    v_best.plan,
    v_best.expires_at,
    v_affected_count,
    v_affected_keys;
end;
$$;

revoke all on function public.cancel_user_subscription(text, text, boolean, text, text, integer) from public, anon, authenticated;
grant execute on function public.cancel_user_subscription(text, text, boolean, text, text, integer) to service_role;

revoke all on function public.resume_user_subscription(text, text, boolean) from public, anon, authenticated;
grant execute on function public.resume_user_subscription(text, text, boolean) to service_role;
