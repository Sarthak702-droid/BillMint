-- BillMint Option 1: Minimal Backend (Waitlist + Pro Licenses)
-- All tables have Row-Level Security enabled with NO public policies.
-- Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.waitlist_signups (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  plan text,
  feature text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_waitlist_signups_created_at
  on public.waitlist_signups (created_at desc);

alter table public.waitlist_signups enable row level security;

create table if not exists public.pro_licenses (
  id uuid primary key default gen_random_uuid(),
  license_key text not null unique,
  plan text not null default 'founding_lifetime'
    check (plan in ('pro_monthly', 'pro_yearly', 'agency', 'founding_lifetime')),
  email text,
  status text not null default 'active'
    check (status in ('active', 'revoked', 'expired')),
  expires_at timestamptz,
  activated_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_pro_licenses_status
  on public.pro_licenses (status);

alter table public.pro_licenses enable row level security;
