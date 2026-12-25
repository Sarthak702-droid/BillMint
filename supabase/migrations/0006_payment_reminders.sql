-- BillMint Step 6: Auto WhatsApp & email payment reminders (Pro / Agency)
-- RLS enabled with NO public policies. Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.reminder_settings (
  user_id text primary key,
  enabled boolean not null default false,
  email_enabled boolean not null default true,
  whatsapp_enabled boolean not null default true,
  remind_before_days integer not null default 3
    check (remind_before_days >= 0 and remind_before_days <= 30),
  remind_on_due_date boolean not null default true,
  overdue_interval_days integer not null default 3
    check (overdue_interval_days >= 1 and overdue_interval_days <= 30),
  max_reminders_per_invoice integer not null default 5
    check (max_reminders_per_invoice >= 1 and max_reminders_per_invoice <= 20),
  custom_note text not null default ''
    check (char_length(custom_note) <= 400),
  updated_at timestamptz not null default now()
);

alter table public.reminder_settings enable row level security;

create table if not exists public.reminder_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  invoice_number text not null,
  client_name text not null default '',
  recipient_email text,
  recipient_phone text,
  channel text not null check (channel in ('email', 'whatsapp')),
  trigger_kind text not null check (trigger_kind in ('before_due', 'due_today', 'overdue', 'manual')),
  days_delta integer not null default 0,
  amount_due numeric not null default 0 check (amount_due >= 0),
  currency text not null default 'INR',
  sent_date_ist date not null,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'queued_whatsapp', 'failed', 'dismissed')),
  message_text text not null,
  whatsapp_url text
    check (whatsapp_url is null or whatsapp_url like 'https://wa.me/%'),
  error_message text,
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_reminder_logs_daily
    unique (user_id, invoice_number, channel, sent_date_ist)
);

create index if not exists idx_reminder_logs_user_created
  on public.reminder_logs (user_id, created_at desc);

create index if not exists idx_reminder_logs_user_status_date
  on public.reminder_logs (user_id, status, sent_date_ist desc);

create index if not exists idx_reminder_logs_retry
  on public.reminder_logs (status, next_attempt_at)
  where channel = 'email' and status in ('pending', 'failed');

alter table public.reminder_logs enable row level security;

-- Durable keyset cursor for reminder cron scans so skipped non-Pro accounts
-- cannot permanently starve later users across runs.
create table if not exists public.reminder_cron_cursors (
  job_name text primary key,
  cursor_user_id text,
  pro_limited_runs integer not null default 0 check (pro_limited_runs >= 0),
  updated_at timestamptz not null default now()
);

alter table public.reminder_cron_cursors enable row level security;

-- Atomic per-user settings lookup cursor page for /api/cron/reminders.
create index if not exists idx_reminder_settings_enabled_user
  on public.reminder_settings (enabled, user_id);
