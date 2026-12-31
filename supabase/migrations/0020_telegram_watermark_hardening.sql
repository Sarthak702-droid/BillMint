-- BillMint: Telegram update watermark hardening (0020)
-- 1. Telegram may reset update_id to a lower random value after >= 1 week idle;
--    only reject lower update_ids when the stored update is < 6 days old.
-- 2. Advance last_update_id on inactive rows during /stop so delayed /start
--    cannot overtake a newer /stop.

create or replace function public.upsert_telegram_subscription_ordered(
  p_workspace_owner_id text,
  p_link_id uuid,
  p_invoice_number text,
  p_chat_id text,
  p_username text,
  p_first_name text,
  p_update_id bigint
)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_existing_update_id bigint;
  v_existing_updated_at timestamptz;
begin
  select last_update_id, updated_at
  into v_existing_update_id, v_existing_updated_at
  from public.telegram_subscriptions
  where workspace_owner_id = p_workspace_owner_id
    and invoice_number = p_invoice_number
    and chat_id = p_chat_id
  for update;

  if not found then
    insert into public.telegram_subscriptions (
      workspace_owner_id,
      link_id,
      invoice_number,
      chat_id,
      username,
      first_name,
      is_active,
      subscribed_at,
      unsubscribed_at,
      last_update_id,
      updated_at
    ) values (
      p_workspace_owner_id,
      p_link_id,
      p_invoice_number,
      p_chat_id,
      p_username,
      p_first_name,
      true,
      now(),
      null,
      coalesce(p_update_id, 0),
      now()
    );
    return 'subscribed';
  end if;

  if coalesce(p_update_id, 0) > 0
     and coalesce(p_update_id, 0) <= v_existing_update_id
     and v_existing_updated_at > now() - interval '6 days' then
    return 'stale_update_ignored';
  end if;

  update public.telegram_subscriptions
  set
    link_id = p_link_id,
    username = coalesce(p_username, username),
    first_name = coalesce(p_first_name, first_name),
    is_active = true,
    unsubscribed_at = null,
    last_update_id = case
      when v_existing_updated_at <= now() - interval '6 days'
        then coalesce(p_update_id, 0)
      else greatest(last_update_id, coalesce(p_update_id, 0))
    end,
    updated_at = now()
  where workspace_owner_id = p_workspace_owner_id
    and invoice_number = p_invoice_number
    and chat_id = p_chat_id;

  return 'subscribed';
end;
$$;

create or replace function public.deactivate_telegram_subscriptions_ordered(
  p_chat_id text,
  p_link_id uuid default null,
  p_update_id bigint default 0
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  -- Update inactive rows too so newer /stop commands advance last_update_id.
  update public.telegram_subscriptions
  set
    is_active = false,
    unsubscribed_at = coalesce(unsubscribed_at, now()),
    last_update_id = case
      when updated_at <= now() - interval '6 days'
        then coalesce(p_update_id, 0)
      else greatest(last_update_id, coalesce(p_update_id, 0))
    end,
    updated_at = now()
  where chat_id = p_chat_id
    and (p_link_id is null or link_id = p_link_id)
    and (
      coalesce(p_update_id, 0) = 0
      or coalesce(p_update_id, 0) > last_update_id
      or updated_at <= now() - interval '6 days'
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
