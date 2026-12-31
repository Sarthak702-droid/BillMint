-- BillMint: Opt-in Telegram client payment reminders (0018)
-- Allows clients viewing `/i/[slug]` to opt in via `t.me/<bot>?start=inv_<slug>`.
-- Strict RLS enabled with NO public policies. Access is exclusively server-side
-- via `SUPABASE_SERVICE_ROLE_KEY` (DPDP Rules, 2025 Rule 6).

-- 1) Expand reminder_logs.channel CHECK constraint to allow 'telegram'
alter table public.reminder_logs
  drop constraint if exists reminder_logs_channel_check;

alter table public.reminder_logs
  add constraint reminder_logs_channel_check
  check (channel in ('email', 'whatsapp', 'telegram'));

-- 2) Opt-in Telegram subscriptions tied to invoice_payment_links
--    ON DELETE CASCADE ensures workspace erasure automatically removes rows.
create table if not exists public.telegram_subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_owner_id text not null,
  link_id uuid not null references public.invoice_payment_links(id) on delete cascade,
  invoice_number text not null,
  chat_id text not null check (chat_id ~ '^-?[0-9]{4,20}$'),
  username text,
  first_name text,
  is_active boolean not null default true,
  subscribed_at timestamptz not null default now(),
  unsubscribed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint uq_telegram_sub_workspace_invoice_chat
    unique (workspace_owner_id, invoice_number, chat_id)
);

create index if not exists idx_telegram_subs_workspace_active
  on public.telegram_subscriptions (workspace_owner_id, invoice_number)
  where is_active = true;

create index if not exists idx_telegram_subs_chat_active
  on public.telegram_subscriptions (chat_id)
  where is_active = true;

alter table public.telegram_subscriptions enable row level security;

revoke all on table public.telegram_subscriptions from public, anon, authenticated;
grant all on table public.telegram_subscriptions to service_role;

-- 3) Guard against inserting/reactivating subscriptions for erased workspaces
create or replace function public.guard_telegram_sub_not_erased()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('erase:' || new.workspace_owner_id, 0));
  if to_regclass('public.erased_workspace_ids') is not null and exists (
    select 1
    from public.erased_workspace_ids e
    where e.workspace_owner_id = new.workspace_owner_id
  ) then
    raise exception 'workspace_erased' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_telegram_sub_not_erased on public.telegram_subscriptions;
create trigger trg_guard_telegram_sub_not_erased
  before insert or update on public.telegram_subscriptions
  for each row execute function public.guard_telegram_sub_not_erased();
