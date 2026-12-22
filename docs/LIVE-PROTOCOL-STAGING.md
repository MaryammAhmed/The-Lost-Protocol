# LIVE PROTOCOL - staging, deployment and verification package

## Current status

- The only Supabase project available is the production project `gkycmrivyqxknvkgdffr`.
- The Supabase CLI token on this machine cannot list organisations (`403 organizations_read`), so I cannot confirm the organisation's plan or whether a second project would be free.
- No staging project was created, and the migration in
  `supabase/migrations/20261222000000_live_protocol_staged.sql` has **not** been applied anywhere.
- No production schema, data or credential was changed.

## 1. Creating a free staging project (needs dashboard access)

1. Open the Supabase dashboard for the organisation and check the plan and project limit.
2. Create a new project named `the-lost-protocol-staging` in the same region (EU West) if the plan allows a second project at no cost.
3. In this repository run `supabase link --project-ref <staging-ref>`.
4. Take a **read-only** schema dump from production:
   `supabase db dump --linked -f staging-base.sql` (schema only; never dump secrets).
5. Load `staging-base.sql` into staging with the dashboard SQL editor (the repo's historical migrations do not describe the current schema).
6. Apply `supabase/migrations/20261222000000_live_protocol_staged.sql` in the staging SQL editor.
7. Deploy the controller: `supabase functions deploy live-control --project-ref <staging-ref>`.
8. Set the Edge Function secrets listed below.
9. Run the tests in section 4.

## 2. Required environment variables

Edge Function secrets (server only - never in browser code):

```
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
```

Browser code needs only the existing publishable key in `js/config.js`.
No new paid service is required.

## 3. Edge Function `live-control` - required design

All mutations go through this function. It validates the caller before using the service role.

Actions and checks:

| Action | Who | Validation |
| --- | --- | --- |
| `create` | admin (`is_admin()`) | unique room code, valid mode and rules |
| `join` | signed-in learner | match lobby, capacity, one player per learner |
| `leave` | member | removes the player and its program |
| `ready` | member | toggles own ready flag |
| `start` | match admin | all teams ready, at least one player per team |
| `event` | match admin | valid event kind, valid target cells, no impossible trap, writes `live_events` with the next `seq` |
| `pause` / `resume` / `restart` / `end` | match admin | status transitions only |
| `save-program` | member | own program only, block allow-list, size limit |
| `run-program` | member | server simulates the program against the authoritative arena, writes robot state |
| `finish` | server | only the simulation can mark a team finished |

Fairness rules: both teams receive the same event sequence, events are ordered by `seq`, scores are written only by the server, and every admin action is stored in `live_events` with the actor id.

## 4. Cross-device test procedure (for you to run)

Prepare two devices (for example a laptop and a phone), both signed in to the same V2 site.

1. Device A: open the game, Multiplayer, create a match as an administrator. Note the room code.
2. Device B: open the same URL, join with the room code as a second player.
3. Confirm both devices list each other in the lobby, with ready states.
4. Start the match from device A. Confirm both devices show the same countdown.
5. On device B, join Live Comms with the same room code. Confirm the speaking indicator lights on both devices when B talks.
6. On device A, place one obstacle and activate it. Confirm device B receives the same event at the same sequence number.
7. Submit a program from each device and confirm the robot positions match on both screens.
8. Disconnect device B (turn off Wi-Fi), then reconnect. Confirm it rejoins and catches up.
9. End the match and confirm the result screen matches on both devices.
10. Try to open the Game Master controls on device B as a normal player - they must be refused by the server, not just hidden.

Record the results before claiming cross-device verification. It has **not** been verified yet.

## 5. Voice chat - free alternatives

The current implementation uses WebRTC with free Google STUN and Supabase Realtime signalling. It was tested with 2 and 3 clients on one machine.

Strict NATs or symmetric routers may block a direct connection without a relay.

- A TURN relay is the reliable fix, but running one needs a server (a small VPS is typically about 5 USD per month, plus bandwidth).
- Free public TURN services are unreliable, rate limited and not appropriate for private student audio.
- Self-hosted `coturn` is free software but still needs a host.

Decision recorded: no VPS, TURN service or metered relay will be purchased. The code already accepts an ICE server list, so a relay can be added later without rewriting the feature. Until then, some networks will not connect.

## 6. Historical media

Edition illustrations are original SVG engravings. For real photographs or recordings, use only public-domain or licensed sources and keep the provenance with each file:

- Library of Congress (many items marked public domain)
- Wikimedia Commons (check each file's licence)
- Internet Archive (check the item licence)
- NASA (public domain for most US government works)
- Musopen and other public-domain music archives for recordings of public-domain works

Do not copy album artwork or commercial recordings. The Archives keep their newspaper identity either way.

## 7. What remains before production release

1. A staging project (or approved production migration) plus the `live-control` Edge Function.
2. Cross-device verification using section 4.
3. Optional TURN relay for networks that cannot connect peer-to-peer.
4. Licensed media, if wanted.
