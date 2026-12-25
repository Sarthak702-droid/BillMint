-- BillMint Step 3: Plan Tier Enforcement & BetterAuth User License Binding
-- Extends pro_licenses with account-binding columns while keeping RLS enabled
-- with no public policies (service-role access only).

alter table public.pro_licenses
  add column if not exists user_id text,
  add column if not exists user_email text;

create index if not exists idx_pro_licenses_user_id
  on public.pro_licenses (user_id)
  where user_id is not null;

create index if not exists idx_pro_licenses_user_email
  on public.pro_licenses (lower(user_email))
  where user_email is not null;
