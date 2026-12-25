-- BillMint Step 6: Razorpay Payments Workflow, Webhook Deduplication & Durable Idempotency
-- All tables have Row-Level Security enabled with NO public policies.
-- Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  user_email text,
  plan text not null
    check (plan in ('pro_monthly', 'pro_yearly', 'agency', 'founding_lifetime')),
  billing_cycle text not null default 'one_time'
    check (billing_cycle in ('monthly', 'yearly', 'one_time')),
  amount_paise integer not null check (amount_paise > 0),
  currency text not null default 'INR' check (currency = 'INR'),
  duration_days integer check (duration_days is null or duration_days > 0),
  idempotency_key text not null,
  request_fingerprint text not null,
  receipt text not null unique,
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  razorpay_signature text,
  status text not null default 'creating'
    check (status in ('creating', 'created', 'paid', 'failed', 'refunded')),
  license_id uuid references public.pro_licenses(id) on delete set null,
  license_key text,
  failure_code text,
  failure_reason text,
  metadata jsonb not null default '{}'::jsonb,
  expires_at timestamptz,
  paid_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index if not exists idx_payment_orders_user_created
  on public.payment_orders (user_id, created_at desc);

create index if not exists idx_payment_orders_status
  on public.payment_orders (status, created_at desc);

alter table public.payment_orders enable row level security;

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique,
  event_type text not null,
  razorpay_order_id text,
  razorpay_payment_id text,
  payload_hash text not null,
  status text not null default 'processing'
    check (status in ('processing', 'processed', 'ignored', 'failed')),
  error_message text,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists idx_payment_webhook_events_order
  on public.payment_webhook_events (razorpay_order_id)
  where razorpay_order_id is not null;

create index if not exists idx_payment_webhook_events_received
  on public.payment_webhook_events (received_at desc);

alter table public.payment_webhook_events enable row level security;

create table if not exists public.idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  scope text not null,
  actor_key text not null,
  idempotency_key text not null,
  request_hash text not null,
  status text not null default 'processing'
    check (status in ('processing', 'completed')),
  response_status integer,
  response_body jsonb,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scope, actor_key, idempotency_key)
);

create index if not exists idx_idempotency_keys_expires_at
  on public.idempotency_keys (expires_at);

alter table public.idempotency_keys enable row level security;

-- Atomic fulfillment RPC: locks the order row FOR UPDATE so concurrent browser
-- verification and Razorpay webhooks never mint duplicate licenses.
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

  update public.payment_orders po
  set
    status = 'paid',
    razorpay_payment_id = coalesce(po.razorpay_payment_id, p_razorpay_payment_id),
    razorpay_signature = coalesce(po.razorpay_signature, p_razorpay_signature),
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

-- Atomic refund revocation RPC: marks order refunded and revokes linked license.
create or replace function public.revoke_payment_order_on_refund(
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_reason text default null
)
returns table (
  result_status text,
  order_id uuid,
  license_key text,
  already_refunded boolean
)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_order public.payment_orders%rowtype;
begin
  select *
  into v_order
  from public.payment_orders po
  where (p_razorpay_payment_id is not null and po.razorpay_payment_id = p_razorpay_payment_id)
     or (p_razorpay_order_id is not null and po.razorpay_order_id = p_razorpay_order_id)
  order by case when po.razorpay_payment_id = p_razorpay_payment_id then 0 else 1 end
  limit 1
  for update;

  if not found then
    return query select 'not_found'::text, null::uuid, null::text, false;
    return;
  end if;

  if v_order.status = 'refunded' then
    return query select 'refunded'::text, v_order.id, v_order.license_key, true;
    return;
  end if;

  update public.payment_orders po
  set
    status = 'refunded',
    failure_reason = coalesce(p_reason, po.failure_reason),
    refunded_at = coalesce(po.refunded_at, now()),
    updated_at = now()
  where po.id = v_order.id;

  if v_order.license_id is not null then
    update public.pro_licenses pl
    set
      status = 'revoked',
      updated_at = now()
    where pl.id = v_order.license_id
      and pl.status <> 'revoked';
  end if;

  return query select 'refunded'::text, v_order.id, v_order.license_key, false;
end;
$$;

revoke all on function public.revoke_payment_order_on_refund(text, text, text) from public, anon, authenticated;
grant execute on function public.revoke_payment_order_on_refund(text, text, text) to service_role;
