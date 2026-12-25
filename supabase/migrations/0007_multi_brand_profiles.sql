-- BillMint Step 7: Multi-brand seller profiles & logos (Agency)
-- RLS enabled with NO public policies. Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.brand_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  is_default boolean not null default false,
  logo_data_url text
    check (
      logo_data_url is null
      or logo_data_url like 'data:image/png;base64,%'
      or logo_data_url like 'data:image/jpeg;base64,%'
      or logo_data_url like 'data:image/webp;base64,%'
    ),
  sender jsonb not null default '{}'::jsonb,
  payment_information jsonb not null default '{}'::jsonb,
  default_document_type text not null default 'tax_invoice'
    check (default_document_type in ('tax_invoice', 'bill_of_supply')),
  invoice_prefix text not null default 'INV'
    check (char_length(btrim(invoice_prefix)) between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_brand_profiles_user_created
  on public.brand_profiles (user_id, created_at asc);

create unique index if not exists idx_brand_profiles_single_default
  on public.brand_profiles (user_id)
  where is_default = true;

alter table public.brand_profiles enable row level security;

create or replace function public.set_default_brand_profile(
  p_user_id text,
  p_brand_id uuid
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_exists boolean;
begin
  perform pg_advisory_xact_lock(hashtext('brands:' || p_user_id));

  select exists (
    select 1
    from public.brand_profiles bp
    where bp.user_id = p_user_id
      and bp.id = p_brand_id
  ) into v_exists;

  if not v_exists then
    return false;
  end if;

  update public.brand_profiles
  set is_default = false, updated_at = now()
  where user_id = p_user_id
    and is_default = true
    and id <> p_brand_id;

  update public.brand_profiles
  set is_default = true, updated_at = now()
  where user_id = p_user_id
    and id = p_brand_id;

  return true;
end;
$$;

revoke all on function public.set_default_brand_profile(text, uuid) from public, anon, authenticated;
grant execute on function public.set_default_brand_profile(text, uuid) to service_role;
