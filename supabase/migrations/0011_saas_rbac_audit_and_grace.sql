-- BillMint SaaS Upgrade: DB-backed Plan Entitlements, Workspace Settings, RBAC Audit Logs & Grace Period Support
-- All tables have Row-Level Security enabled with NO public policies.
-- Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

-- 1) Entitlement Catalog: single source of truth for Free / Pro / Agency feature isolation
create table if not exists public.plan_features (
  plan_tier text not null check (plan_tier in ('free', 'pro', 'agency')),
  feature_key text not null check (char_length(btrim(feature_key)) between 2 and 64),
  enabled boolean not null default false,
  description text not null default '',
  updated_at timestamptz not null default now(),
  primary key (plan_tier, feature_key)
);

alter table public.plan_features enable row level security;

insert into public.plan_features (plan_tier, feature_key, enabled, description)
values
  ('free', 'remove_watermark', false, 'Remove BillMint Free watermark from PDFs'),
  ('free', 'payment_tracker', true, 'Local Paid / Unpaid / Overdue invoice tracker'),
  ('free', 'ca_pack', true, 'Monthly CA Zip Pack export'),
  ('free', 'cloud_sync', false, 'Encrypted cross-device Cloud Sync'),
  ('free', 'recurring_invoices', false, 'Automated recurring retainer invoices'),
  ('free', 'auto_reminders', false, 'Automated WhatsApp & email payment reminders'),
  ('free', 'multi_brand', false, 'Multi-brand seller profiles & logos'),
  ('free', 'team_seats', false, 'Team seats & role-based access control'),
  ('free', 'bulk_ca_pack', false, 'Bulk Monthly CA packs across brands'),
  ('free', 'priority_reminders', false, 'Priority reminder queue & Agency support SLA'),

  ('pro', 'remove_watermark', true, 'Remove BillMint Free watermark from PDFs'),
  ('pro', 'payment_tracker', true, 'Local & cloud Paid / Unpaid / Overdue invoice tracker'),
  ('pro', 'ca_pack', true, 'Monthly CA Zip Pack export'),
  ('pro', 'cloud_sync', true, 'Encrypted cross-device Cloud Sync'),
  ('pro', 'recurring_invoices', true, 'Automated recurring retainer invoices'),
  ('pro', 'auto_reminders', true, 'Automated WhatsApp & email payment reminders'),
  ('pro', 'multi_brand', false, 'Multi-brand seller profiles & logos'),
  ('pro', 'team_seats', false, 'Team seats & role-based access control'),
  ('pro', 'bulk_ca_pack', false, 'Bulk Monthly CA packs across brands'),
  ('pro', 'priority_reminders', false, 'Priority reminder queue & Agency support SLA'),

  ('agency', 'remove_watermark', true, 'Remove BillMint Free watermark from PDFs'),
  ('agency', 'payment_tracker', true, 'Local & cloud Paid / Unpaid / Overdue invoice tracker'),
  ('agency', 'ca_pack', true, 'Monthly CA Zip Pack export'),
  ('agency', 'cloud_sync', true, 'Encrypted cross-device Cloud Sync'),
  ('agency', 'recurring_invoices', true, 'Automated recurring retainer invoices'),
  ('agency', 'auto_reminders', true, 'Automated WhatsApp & email payment reminders'),
  ('agency', 'multi_brand', true, 'Multi-brand seller profiles & logos'),
  ('agency', 'team_seats', true, 'Team seats & role-based access control'),
  ('agency', 'bulk_ca_pack', true, 'Bulk Monthly CA packs across brands'),
  ('agency', 'priority_reminders', true, 'Priority reminder queue & Agency support SLA')
on conflict (plan_tier, feature_key) do update
set
  enabled = excluded.enabled,
  description = excluded.description,
  updated_at = now();

-- 2) Workspace Settings: Admin configures product defaults; invited Users inherit read-only
create table if not exists public.workspace_settings (
  workspace_owner_id text primary key,
  workspace_name text not null default 'My Workspace'
    check (char_length(btrim(workspace_name)) between 1 and 120),
  default_currency text not null default 'INR'
    check (char_length(btrim(default_currency)) between 3 and 8),
  default_document_type text not null default 'tax_invoice'
    check (default_document_type in ('tax_invoice', 'bill_of_supply')),
  default_payment_terms text not null default 'Net 15'
    check (char_length(default_payment_terms) <= 200),
  invoice_prefix text not null default 'INV'
    check (char_length(btrim(invoice_prefix)) between 1 and 20),
  hide_pricing_from_users boolean not null default true,
  allow_user_exports boolean not null default true,
  allow_user_reminders boolean not null default true,
  expiry_banner_enabled boolean not null default true,
  updated_by_user_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.workspace_settings enable row level security;

-- 3) Security & Billing Audit Trail
create table if not exists public.saas_audit_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_owner_id text not null,
  actor_user_id text,
  actor_role text not null default 'unknown'
    check (actor_role in ('owner', 'admin', 'editor', 'viewer', 'user', 'system', 'anonymous', 'unknown')),
  action text not null check (char_length(btrim(action)) between 2 and 120),
  resource text not null default 'workspace' check (char_length(btrim(resource)) between 1 and 120),
  status text not null default 'allowed'
    check (status in ('allowed', 'denied', 'failed', 'info')),
  ip_hash text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_saas_audit_logs_workspace_created
  on public.saas_audit_logs (workspace_owner_id, created_at desc);

create index if not exists idx_saas_audit_logs_action_created
  on public.saas_audit_logs (action, created_at desc);

alter table public.saas_audit_logs enable row level security;

-- 4) Helper index for fast active team membership lookup by member_user_id
create index if not exists idx_team_members_active_lookup
  on public.team_members (member_user_id, workspace_owner_id, role)
  where status = 'active' and member_user_id is not null;

-- 5) Helper index for fast user entitlement lookup ordered by expiry
create index if not exists idx_pro_licenses_user_status_expiry
  on public.pro_licenses (user_id, status, expires_at desc nulls first)
  where user_id is not null;
