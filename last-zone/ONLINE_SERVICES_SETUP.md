# LAST ZONE online services — deployment and integration

## Live Supabase backend

Project: `xvaapuylppufhwqizdpc` (Asia-Pacific Southeast, Sydney).
Function: `https://xvaapuylppufhwqizdpc.supabase.co/functions/v1/last-zone-online`

The additive migration creates:
- `game_servers`: heartbeat-based public server directory. Discovery only returns servers whose heartbeat is newer than 90 seconds.
- `game_matchmaking_tickets`: authenticated Solo/Duo/Squad and Casual/Ranked queue tickets. A trusted dedicated server claims tickets atomically using `FOR UPDATE SKIP LOCKED`.
- `game_parties`, `game_party_members`, `game_party_invites`: leader/member roles, one party per user, expiring invites, party-size checks.
- `game_wallets`, `game_wallet_ledger`: server-owned coins/diamonds/XP, append-only idempotent ledger.
All seven public tables have RLS enabled. Clients receive SELECT only; mutations go through the Edge Function. Wallet award RPCs are executable by `service_role` only, and the award ledger insert is idempotent before balance changes.

## Edge Function actions

Send JSON POST requests with `Authorization: Bearer <Supabase access token>` for player actions:
`discover_servers`, `queue_join`, `queue_status`, `queue_leave`,
`party_create`, `party_invite`, `party_accept`, `party_leave`, `party_status`, `wallet`.

Dedicated-server-only actions:
`server_heartbeat`, `server_claim`, `economy_reward`.
These require the `x-game-server-key` header. Set a random secret of at least 32 characters in Supabase Edge Function secrets under the name `LAST_ZONE_SERVER_SECRET`. Do not put this key in the Android client, GitHub source, or a public workflow log. The Supabase service-role key is only used inside the Edge Function runtime and is never shipped to clients.

Example player queue request:
```json
{"action":"queue_join","region":"ap-southeast-2","queue_mode":"CASUAL","game_mode":"Squad","map_id":"ZONE_ISLAND"}
```
Example server heartbeat:
```json
{"action":"server_heartbeat","server_id":"sydney-squad-casual-01","host":"YOUR_PUBLIC_SERVER_HOST","port":27015,"region":"ap-southeast-2","queue_mode":"CASUAL","game_mode":"Squad","map_id":"ZONE_ISLAND","current_players":0,"max_players":50}
```
A server should heartbeat every 30 seconds and poll `server_claim` while it has capacity. A claimed ticket contains the user/party leader and selected queue; the dedicated server must still validate the actual ENet player identities and team capacity before admitting players.

Example server-authoritative reward:
```json
{"action":"economy_reward","user_id":"AUTH_USER_UUID","coins_delta":35,"diamonds_delta":0,"xp_delta":50,"reason":"match_result","idempotency_key":"match-UUID-player-UUID"}
```
Only a trusted match server may issue rewards after validating a completed match. Never accept client-reported kills, wins, diamonds, or currency deltas.

## Current boundary — do not mistake backend deployment for live matchmaking

The schema and Edge Function are deployed. The repository still needs the Godot client calls and dedicated-server heartbeat/claim/reward integration, and the trusted server secret must be set before server-only endpoints can work. No production dedicated server is currently registered; server discovery therefore correctly returns an empty list until a real server sends heartbeats. This backend does not create or simulate servers, players, or AI bots. Human players only.

## Verification

- SQL migration applied successfully; all seven new tables are visible and RLS-enabled.
- Wallet award function privilege check: authenticated role = false; service_role = true.
- Supabase security advisor still reports the pre-existing Auth leaked-password protection warning. Enable leaked-password protection in Supabase Auth settings before public launch.
