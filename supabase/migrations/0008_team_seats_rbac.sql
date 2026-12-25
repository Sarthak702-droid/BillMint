-- BillMint Step 8: Team seats & role permissions RBAC (Agency)
-- RLS enabled with NO public policies. Access is exclusively server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  workspace_owner_id text not null,
  member_email text not null check (member_email = lower(btrim(member_email)) and char_length(member_email) between 3 and 254),
  member_user_id text,
  display_name text not null default '' check (char_length(display_name) <= 120),
  role text not null check (role in ('owner', 'admin', 'editor', 'viewer')),
  status text not null default 'invited' check (status in ('invited', 'active', 'revoked')),
  invite_token_hash text,
  invite_expires_at timestamptz,
  invited_by_user_id text not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_team_member_email unique (workspace_owner_id, member_email)
);

create index if not exists idx_team_members_owner_status
  on public.team_members (workspace_owner_id, status, created_at asc);

create index if not exists idx_team_members_user_status
  on public.team_members (member_user_id, status)
  where member_user_id is not null;

alter table public.team_members enable row level security;
