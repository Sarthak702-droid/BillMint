-- BillMint Step 10: Priority reminder delivery & Agency support tickets
-- RLS enabled with NO public policies. Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

alter table public.reminder_logs
  add column if not exists is_priority boolean not null default false;

create index if not exists idx_reminder_logs_priority_retry
  on public.reminder_logs (is_priority desc, next_attempt_at asc)
  where channel = 'email' and status in ('pending', 'failed');

create table if not exists public.priority_support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  subject text not null check (char_length(subject) between 3 and 160),
  category text not null default 'other'
    check (category in ('billing', 'reminders', 'gst_compliance', 'brands_team', 'technical', 'other')),
  message text not null check (char_length(message) between 10 and 3000),
  priority text not null default 'high'
    check (priority in ('high', 'urgent')),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'resolved')),
  sla_target_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_priority_support_user_created
  on public.priority_support_tickets (user_id, created_at desc);

alter table public.priority_support_tickets enable row level security;
