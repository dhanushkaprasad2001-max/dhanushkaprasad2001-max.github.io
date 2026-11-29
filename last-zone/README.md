# LAST ZONE — Android Battle Royale Prototype

Godot 4.4.1 third-person mobile battle-royale prototype.

## Current prototype systems

- Procedural island terrain, ocean, roads, buildings, trees and landmarks
- Third-person character, touch camera and mobile movement controls
- Solo, Duo and Squad lobby modes with team assignment
- Lobby field for saving a dedicated-server IP/hostname locally, then direct ENet connection on UDP 27015
- Separate server-locked CASUAL and RANKED Battle Royale queues (queue and team mode must match)
- Human-only online combat: no AI enemies or AI filler players are spawned in online matches
- ENet multiplayer server/client connection on UDP port 27015
- CI-tested ENet admission of 50 automated test clients with the 51st rejected; this is a connection-capacity test, not a real-human load test
- Ready-up lobby and 15-second countdown after all players are ready and at least two full teams are present (Solo: 2, Duo: 4, Squad: 8)
- Server-relayed player positions with movement-rate and teleport checks
- Weapon prototypes, server-validated damage, armor, elimination and kill feed
- Team-aware victory checks: Duo/Squad matches end when only one team remains alive, and all members of the winning team receive the win reward
- Live online team roster with per-mode team-capacity validation, teammate counts, green ally / red opponent world markers, and server-enforced friendly-fire protection for weapons and vehicle impacts
- Shared loot, inventory, safe-zone damage, spectator camera and match results
- Vehicles with server-authoritative online driving physics, server-checked single-driver entry/exit, 10 Hz state replication, weapon-based damage and replicated destruction
- CI integration test for online vehicle entry, server-side movement replication and exit using two ENet clients
- Local career progression, match history, daily missions and achievements
- Android debug APK and Linux dedicated-server export workflows

## Important limitations

This is a playable-development prototype, not a finished Free Fire-scale game. The server cap is 50 connected peers. CI has admitted 50 automated ENet test clients and rejected the 51st, but 50 concurrent real human players have not been load-tested. Global matchmaking queue, heartbeat-based server directory, party invitations and server-owned wallet APIs are deployed in Supabase; live matchmaking still requires the Godot client and a real dedicated server to be configured and hosted. Email/password account creation and sign-in, Google/Facebook OAuth entry points, password recovery, encrypted Android session storage, and a per-account Supabase cloud-save prototype are implemented in the client. OAuth providers and redirect URLs must be configured in Supabase, and account/cloud-save flows still require real-device and recovery testing. Cloud saves are protected by per-user Row Level Security; the client uses only a publishable key. The lobby accepts a manually supplied server address; it does not discover servers or automatically match players. Casual and Ranked queue separation currently happens inside one dedicated server; it is not yet a global matchmaking pool. Character models, animations, vehicles, weapons, map art and effects are still prototype quality. Online play requires a reachable server; a successful APK build does not mean a public server is deployed.

## Run locally

Install Godot 4.4.1 and its export templates, open this folder, and run `Main.tscn`.

Start a local headless server:

```sh
godot --headless --path . -- --server
```

The server listens on UDP port 27015 by default. Set the `LAST_ZONE_PORT` environment variable to use a different valid UDP port (1–65535). Clients enter the server IP in the game's connection field. For internet hosting, deploy the Linux dedicated-server artifact to a Linux host, allow inbound UDP on the configured port in its firewall/security group, and use that host's public IP. Do not expose a personal computer directly to the internet.

## Build artifacts

GitHub Actions exports:
- `last-zone-debug-apk`: Android ARM64 debug APK for device testing
- `last-zone-linux-dedicated-server`: Linux x86_64 dedicated-server executable

The Linux server artifact still needs to be deployed and configured on a host. No hosting provider or public IP is configured by this repository.

A Play Store release requires a private release-signing setup, release export configuration, privacy policy and store compliance.

## App identity

- Name: LAST ZONE
- Package: `com.lastzone.battleroyale`
- Engine: Godot 4.4.1


## Client connection reliability

The online client now applies a 15-second connection timeout, reports failed or lost connections clearly, closes stale ENet peers, and allows the player to press CONNECT again. It prevents duplicate connection attempts while a connection is already active or in progress. This improves direct-server connection handling; it does not provide global matchmaking or a hosted public server.


## Lobby roster and countdown reliability

The lobby roster groups connected human clients by assigned team and displays each team's current occupancy. The server broadcasts countdown changes once per second, validates the minimum player count and ready state again at countdown expiry, and cancels the countdown if those conditions are no longer true. Client lobby status rejects malformed roster/ready arrays. These are lobby reliability improvements for a directly addressed dedicated server, not global matchmaking.


## Vehicle gameplay improvements

The vehicle prototype supports server-checked single-driver entry/exit, remote driver visibility synchronization, server-authoritative online driving physics, client input-only control requests, 10 Hz server state replication, movement bounds, server-checked vehicle impact damage, driver cleanup on disconnect, and weapon-based vehicle damage with a 300-point durability pool and replicated destruction. The dedicated server simulates online vehicle acceleration, braking, steering, gravity and collision response; clients do not submit vehicle positions. Fast vehicle impacts can damage opposing players, with friendly-team impact damage disabled in Duo/Squad. On mobile, use the on-screen direction buttons to accelerate/steer and the BRAKE touch button to slow down; the vehicle interaction button handles entry/exit. Local training play retains local vehicle physics. Passenger seats, repair interactions and production-grade lag compensation remain future work. The multiplayer CI suite verifies vehicle entry, server-side movement, replicated state and exit, then checks that the fleet is restored after the final connected peer leaves. This automated coverage is not a substitute for a physical Android/iPhone play test or a real-human internet test.


## Account and cloud-save implementation status

The client includes email/password sign-up and sign-in, Google and Facebook OAuth entry points using PKCE, password-recovery callback handling, Android Keystore-backed session encryption where the Android bridge is available, refresh-token renewal, and a private `player_cloud_saves` row per authenticated user. Row-level policies restrict SELECT, INSERT and UPDATE to `auth.uid() = user_id`. If a local save changes while a cloud download is in progress, the newer local edit is preserved rather than overwritten by that download. Cloud uploads are throttled and queued for retry after transient failures so a final save is not silently discarded by the rate limit. This is a prototype sync system, not a server-authoritative profile or anti-cheat economy; currency and competitive progression must move to trusted server-side validation before public launch.


## Optional signed Google Play App Bundle

The Android workflow can also export a signed AAB once release signing secrets are configured in GitHub repository Settings → Secrets and variables → Actions:

- `LAST_ZONE_RELEASE_KEYSTORE_BASE64`: Base64-encoded upload keystore file.
- `LAST_ZONE_RELEASE_KEYSTORE_PASSWORD`: keystore password (Godot 4.4 requires the release key password to match).
- `LAST_ZONE_RELEASE_KEY_ALIAS`: alias stored in that keystore.

Generate a dedicated upload keystore and keep a secure offline backup. Never commit the keystore or its password to Git. On Windows PowerShell, encode it with `[Convert]::ToBase64String([IO.File]::ReadAllBytes("last-zone-upload.keystore"))`; on Linux/macOS use `base64 -w0 last-zone-upload.keystore`. Until all three secrets are present, the workflow continues to build the debug APK and dedicated server and safely skips the signed AAB. A signed AAB still needs Play Console review, app signing setup, store assets, privacy/data-safety disclosures and release testing.


## Online backend

See [ONLINE_SERVICES_SETUP.md](ONLINE_SERVICES_SETUP.md) for the deployed Supabase matchmaking, server discovery, party and server-authoritative economy API, security boundaries and remaining live-server setup.


## Global matchmaking and parties

The lobby now includes **FIND MATCH**, **CANCEL**, **CREATE PARTY**, **PARTY STATUS**, **ACCEPT INVITE**, **LEAVE PARTY**, and friend account UUID invitation controls. Authenticated players join the Supabase queue and poll for a real dedicated server match. When a server claims the ticket, the client receives its host/port and starts the existing ENet connection. No simulated servers or AI players are created.

Dedicated server builds can register a heartbeat and claim queued tickets when these environment variables are configured on the server host:
- `LAST_ZONE_SERVER_SECRET`: private 32+ character secret matching the Supabase Edge Function secret; never place this in the Android app.
- `LAST_ZONE_SERVER_ID`: unique ID, e.g. `sydney-squad-casual-01`.
- `LAST_ZONE_PUBLIC_HOST`: public DNS name or IP reachable by clients.
- `LAST_ZONE_PORT`: optional UDP port (default 27015).
- `LAST_ZONE_REGION`: optional region (default `ap-southeast-2`).
- `LAST_ZONE_QUEUE_MODE`: `CASUAL` or `RANKED`.
- `LAST_ZONE_GAME_MODE`: `Solo`, `Duo`, or `Squad`.
- `LAST_ZONE_MAP`: one of the six supported map IDs.

One dedicated-server process advertises one queue/mode/map combination. Deploy separate server processes for other combinations. Open the advertised UDP port in the host firewall. The server heartbeats every 30 seconds and checks for tickets. The match server must still validate ENet admission and player/team capacity. The economy wallet shown in the lobby is server-owned; existing local prototype currency is not automatically converted.
