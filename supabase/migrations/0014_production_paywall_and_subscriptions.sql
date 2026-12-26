-- BillMint Production Readiness Migration (0014)
-- 1. Tighten paywall: Monthly CA GST Zip Pack is strictly Pro / Agency (was free in 0011).
-- 2. Add Razorpay Subscriptions (UPI AutoPay / recurring mandates) table & columns.
-- 3. Add Founding Lifetime seat counter RPC for capped lifetime offer enforcement.
-- All new tables have Row-Level Security enabled with NO public policies.

-- 1) Lock ca_pack to Pro / Agency tiers
insert into public.plan_features (plan_tier, feature_key, enabled, description)
values
  ('free', 'ca_pack', false, 'Monthly CA Zip Pack export (Pro/Agency)'),
  ('pro', 'ca_pack', true, 'Monthly CA Zip Pack export'),
  ('agency', 'ca_pack', true, 'Monthly CA Zip Pack export')
on conflict (plan_tier, feature_key) do update
set
  enabled = excluded.enabled,
  description = excluded.description,
  updated_at = now();

-- 2) Razorpay Subscriptions (UPI AutoPay / eMandate recurring billing)
create table if not exists public.razorpay_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  user_email text,
  plan text not null
    check (plan in ('pro_monthly', 'pro_yearly', 'agency')),
  billing_cycle text not null
    check (billing_cycle in ('monthly', 'yearly')),
  razorpay_plan_id text not null,
  razorpay_subscription_id text not null unique,
  idempotency_key text not null,
  status text not null default 'created'
    check (status in ('created', 'authenticated', 'active', 'pending', 'halted', 'cancelled', 'completed', 'expired')),
  current_start timestamptz,
  current_end timestamptz,
  charge_at timestamptz,
  paid_count integer not null default 0,
  total_count integer not null default 0,
  short_url text,
  license_id uuid references public.pro_licenses(id) on delete set null,
  license_key text,
  cancel_at_cycle_end boolean not null default false,
  cancelled_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create index if not exists idx_razorpay_subscriptions_user
  on public.razorpay_subscriptions (user_id, created_at desc);

create index if not exists idx_razorpay_subscriptions_status
  on public.razorpay_subscriptions (status, updated_at desc);

alter table public.razorpay_subscriptions enable row level security;

-- Track optional subscription linkage on payment_orders for unified history
alter table public.payment_orders
  add column if not exists razorpay_subscription_id text;

create index if not exists idx_payment_orders_subscription
  on public.payment_orders (razorpay_subscription_id)
  where razorpay_subscription_id is not null;

-- 3) Founding Lifetime seat counter RPC (single source of truth for capped offer)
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
    select po.razorpay_order_id as seat_id
    from public.payment_orders po
    where po.plan = 'founding_lifetime'
      and po.status = 'paid'
      and po.razorpay_order_id is not null
  ) s;
$$;
