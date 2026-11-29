-- LAST ZONE online services v1. Additive only; does not alter marketplace tables.
create table if not exists public.game_servers (
 server_id text primary key check(char_length(server_id) between 3 and 80),
 region text not null check(char_length(region) between 2 and 32),
 host text not null check(char_length(host) between 3 and 255),
 port integer not null check(port between 1 and 65535),
 queue_mode text not null check(queue_mode in ('CASUAL','RANKED')),
 game_mode text not null check(game_mode in ('Solo','Duo','Squad')),
 map_id text not null check(map_id in ('ZONE_ISLAND','DUST_LAND','FROST_PEAK','NEON_CITY','DARK_JUNGLE','WILD_JUNGLE')),
 current_players integer not null default 0 check(current_players>=0),
 max_players integer not null default 50 check(max_players between 2 and 50),
 status text not null default 'online' check(status in ('online','maintenance','offline')),
 last_heartbeat timestamptz not null default now(), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists game_servers_discovery_idx on public.game_servers(region,queue_mode,game_mode,map_id,last_heartbeat desc) where status='online';

create table if not exists public.game_parties (
 id uuid primary key default gen_random_uuid(), leader_id uuid not null references auth.users(id) on delete cascade,
 queue_mode text not null default 'CASUAL' check(queue_mode in ('CASUAL','RANKED')),
 game_mode text not null default 'Squad' check(game_mode in ('Solo','Duo','Squad')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.game_party_members (
 party_id uuid not null references public.game_parties(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 member_role text not null default 'member' check(member_role in ('leader','member')),
 joined_at timestamptz not null default now(), primary key(party_id,user_id), unique(user_id)
);
create index if not exists game_party_members_user_idx on public.game_party_members(user_id);
create table if not exists public.game_party_invites (
 id uuid primary key default gen_random_uuid(), party_id uuid not null references public.game_parties(id) on delete cascade,
 inviter_id uuid not null references auth.users(id) on delete cascade, invitee_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted','declined','expired')),
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '10 minutes',
 unique(party_id,invitee_id,status)
);
create index if not exists game_party_invites_inbox_idx on public.game_party_invites(invitee_id,status,expires_at);

create table if not exists public.game_matchmaking_tickets (
 id uuid primary key default gen_random_uuid(), leader_id uuid not null references auth.users(id) on delete cascade,
 party_id uuid references public.game_parties(id) on delete set null,
 region text not null default 'ap-southeast-2',
 queue_mode text not null check(queue_mode in ('CASUAL','RANKED')),
 game_mode text not null check(game_mode in ('Solo','Duo','Squad')),
 map_id text not null check(map_id in ('ZONE_ISLAND','DUST_LAND','FROST_PEAK','NEON_CITY','DARK_JUNGLE','WILD_JUNGLE')),
 status text not null default 'waiting' check(status in ('waiting','matched','cancelled','expired')),
 server_id text references public.game_servers(server_id) on delete set null,
 created_at timestamptz not null default now(), matched_at timestamptz
);
create unique index if not exists game_matchmaking_one_open_ticket_idx on public.game_matchmaking_tickets(leader_id) where status in ('waiting','matched');
create index if not exists game_matchmaking_waiting_idx on public.game_matchmaking_tickets(region,queue_mode,game_mode,map_id,created_at) where status='waiting';

create table if not exists public.game_wallets (
 user_id uuid primary key references auth.users(id) on delete cascade,
 coins bigint not null default 0 check(coins>=0), diamonds bigint not null default 0 check(diamonds>=0),
 xp bigint not null default 0 check(xp>=0), level integer not null default 1 check(level>=1),
 updated_at timestamptz not null default now()
);
create table if not exists public.game_wallet_ledger (
 id bigint generated always as identity primary key, user_id uuid not null references auth.users(id) on delete cascade,
 coins_delta bigint not null default 0, diamonds_delta bigint not null default 0, xp_delta bigint not null default 0,
 reason text not null check(char_length(reason) between 2 and 80),
 idempotency_key text not null check(char_length(idempotency_key) between 8 and 120),
 created_at timestamptz not null default now(), unique(user_id,idempotency_key)
);
create index if not exists game_wallet_ledger_user_idx on public.game_wallet_ledger(user_id,created_at desc);

alter table public.game_servers enable row level security;
alter table public.game_parties enable row level security;
alter table public.game_party_members enable row level security;
alter table public.game_party_invites enable row level security;
alter table public.game_matchmaking_tickets enable row level security;
alter table public.game_wallets enable row level security;
alter table public.game_wallet_ledger enable row level security;

drop policy if exists game_servers_authenticated_read on public.game_servers;
create policy game_servers_authenticated_read on public.game_servers for select to authenticated using(status='online' and last_heartbeat>now()-interval '90 seconds');
drop policy if exists game_party_members_self_read on public.game_party_members;
create policy game_party_members_self_read on public.game_party_members for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists game_parties_member_read on public.game_parties;
create policy game_parties_member_read on public.game_parties for select to authenticated using(exists(select 1 from public.game_party_members m where m.party_id=id and m.user_id=(select auth.uid())));
drop policy if exists game_party_invites_recipient_read on public.game_party_invites;
create policy game_party_invites_recipient_read on public.game_party_invites for select to authenticated using(invitee_id=(select auth.uid()) or inviter_id=(select auth.uid()));
drop policy if exists game_matchmaking_ticket_owner_read on public.game_matchmaking_tickets;
create policy game_matchmaking_ticket_owner_read on public.game_matchmaking_tickets for select to authenticated using(leader_id=(select auth.uid()));
drop policy if exists game_wallet_owner_read on public.game_wallets;
create policy game_wallet_owner_read on public.game_wallets for select to authenticated using(user_id=(select auth.uid()));
drop policy if exists game_wallet_ledger_owner_read on public.game_wallet_ledger;
create policy game_wallet_ledger_owner_read on public.game_wallet_ledger for select to authenticated using(user_id=(select auth.uid()));

revoke all on public.game_servers,public.game_parties,public.game_party_members,public.game_party_invites,public.game_matchmaking_tickets,public.game_wallets,public.game_wallet_ledger from anon,authenticated;
grant select on public.game_servers,public.game_parties,public.game_party_members,public.game_party_invites,public.game_matchmaking_tickets,public.game_wallets,public.game_wallet_ledger to authenticated;
grant all on public.game_servers,public.game_parties,public.game_party_members,public.game_party_invites,public.game_matchmaking_tickets,public.game_wallets,public.game_wallet_ledger to service_role;

create or replace function public.game_apply_wallet_delta(p_user_id uuid,p_coins_delta bigint,p_diamonds_delta bigint,p_xp_delta bigint,p_reason text,p_idempotency_key text)
returns public.game_wallets language plpgsql security definer set search_path='' as $$
declare v_wallet public.game_wallets; v_ledger_id bigint;
begin
 if p_user_id is null or p_idempotency_key is null or char_length(p_idempotency_key)<8 or p_reason is null or char_length(p_reason)<2
 or p_coins_delta not between -1000000 and 1000000 or p_diamonds_delta not between -1000000 and 1000000
 or p_xp_delta not between -10000000 and 10000000 then raise exception 'wallet_delta_out_of_range'; end if;
 insert into public.game_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
 insert into public.game_wallet_ledger(user_id,coins_delta,diamonds_delta,xp_delta,reason,idempotency_key)
 values(p_user_id,p_coins_delta,p_diamonds_delta,p_xp_delta,p_reason,p_idempotency_key)
 on conflict(user_id,idempotency_key) do nothing returning id into v_ledger_id;
 if v_ledger_id is null then select * into v_wallet from public.game_wallets where user_id=p_user_id; return v_wallet; end if;
 update public.game_wallets set coins=coins+p_coins_delta,diamonds=diamonds+p_diamonds_delta,xp=xp+p_xp_delta,
 level=greatest(1,1+floor((xp+p_xp_delta)::numeric/500)::integer),updated_at=now()
 where user_id=p_user_id and coins+p_coins_delta>=0 and diamonds+p_diamonds_delta>=0 and xp+p_xp_delta>=0 returning * into v_wallet;
 if not found then raise exception 'insufficient_funds_or_invalid_balance'; end if; return v_wallet;
end; $$;
revoke all on function public.game_apply_wallet_delta(uuid,bigint,bigint,bigint,text,text) from public,anon,authenticated;
grant execute on function public.game_apply_wallet_delta(uuid,bigint,bigint,bigint,text,text) to service_role;

create or replace function public.game_claim_next_matchmaking_ticket(p_server_id text)
returns setof public.game_matchmaking_tickets language plpgsql security definer set search_path='' as $
declare v_server public.game_servers;
begin
 select * into v_server from public.game_servers where server_id=p_server_id and status='online'
  and last_heartbeat>now()-interval '90 seconds' and current_players<max_players for update;
 if not found then raise exception 'server_not_online_or_full'; end if;
 return query with picked as (
  select id from public.game_matchmaking_tickets where status='waiting' and region=v_server.region
   and queue_mode=v_server.queue_mode and game_mode=v_server.game_mode and map_id=v_server.map_id
  order by created_at for update skip locked limit 1
 ), updated as (
  update public.game_matchmaking_tickets t set status='matched',server_id=p_server_id,matched_at=now()
  from picked where t.id=picked.id returning t.*
 ), reserved as (
  update public.game_servers set current_players=current_players+1,updated_at=now()
  where server_id=p_server_id and exists(select 1 from updated) returning server_id
 ) select updated.* from updated join reserved on true;
end; $;
revoke all on function public.game_claim_next_matchmaking_ticket(text) from public,anon,authenticated;
grant execute on function public.game_claim_next_matchmaking_ticket(text) to service_role;
