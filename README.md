# CUBE³

Host and organiser for in-person Magic: The Gathering Cube events (4–10 friends).
Magic is played with real cards; the app coordinates the draft, the timers, the pairings,
the results and the standings — and never knows which cards were picked.

**Live:** https://ricardomarquescardoso.github.io/cube3/

## How it works

```
phones ──intentions──▶ Edge Function cube3-act ──validates with src/shared/engine──▶ Postgres (cube3_events)
   ▲                                                                                        │
   └──────────────────────────── Realtime (or polling) ◀────────────────────────────────────┘
```

- **One open protocol at a time.** The first friend to lock in becomes the operator (host).
- **Identity per device.** Each phone keeps a random device token; the server stores only its hash.
  The same profile on another phone is refused until the operator releases it.
- **Server-authoritative.** Every action is re-validated on the server with the same pure engine the
  phones use to display state. Writes use optimistic concurrency (version check) and retry.
- **Time.** Deadlines are absolute server times; each phone measures its clock offset on every call.
  Timed transitions (booster rotation, runoff, “the Cube decides”) are committed lazily by any phone.
- **Sealed votes.** Ballots live in `cube3_secrets`, never readable by clients.
- **Group code.** When the server has the secret `CUBE3_GROUP_CODE`, a phone needs it once to take an identity.
- **Operator.** If the operator cannot act, another player asks for the role and a second one confirms.
- **Telemetry** is append-only (`cube3_telemetry`, update/delete blocked by trigger).
- **Life counter** is synchronised (`cube3_lives`); taps are sent in batches that count once even if re-sent.
  A match result comes from the games played on it.
- **Installable.** The published site can be added to the home screen; a phone is told when its table is free
  (while the app is open or recently in the background: there is no push server).

## Layout

| Path | What |
|---|---|
| `src/domain/` | Pure rules: draft, league, Swiss, groups, brackets, re-opening results, votes, event sizes, life, roster |
| `src/shared/engine.ts` | Event state, reducer (`apply`) and time transitions (`advance`) — runs on server and client |
| `server/handler.ts` | Request handling, identity, concurrency (platform-neutral) + in-memory store |
| `server/edge.ts` | Supabase Edge Function entry (Deno) |
| `src/client/net.ts` | Calls, Realtime/polling, clock offset, device token, session |
| `src/ui/` | Phone screens (`Screens.tsx`, life console in `LifeCounter.tsx`, operator console in `Operator.tsx`) |
| `src/ui/tv/` | TV screens, one file per phase, shared pieces in `kit.tsx`; `src/ui/Central.tsx` connects them to the event |
| `src/shared/narrator.ts` | THE CUBE's voice: which recordings play at each moment, variants, player names, queue |
| `src/shared/voice.ts` + `public/voice/` | The 140 recordings (70 originals, 20 + 40 event lines, 10 names) |
| `public/x3-*.js` | Extra portraits and player phrases (DOM overlays) |
| `public/portraits/` | Profile photos and wound portraits (mapped in `src/ui/photos.ts`) |
| `public/sw.js`, `manifest.webmanifest` | Installable app |
| `scripts/backup.mjs` | Backup / export of the data |
| `.github/workflows/` | `ci` (tests, types, build check) and a weekly `backup` of the public data |
| `supabase/` | SQL migration and the generated function bundle |
| `docs/` | Built site served by GitHub Pages |

## Commands

```
npm test          # engine/server tests (full events with 4, 5, 8, 10 players, cheating, concurrency)
npm run build     # docs/ + supabase/functions/cube3-act/index.ts
npm run dev       # local server emulating Supabase: http://localhost:8787/?api=http://localhost:8787&dev=a
python3 tests/e2e.py   # 4 browsers play a full event through the UI (needs `npm run dev` running)
npm run preview   # .preview/index.html: every TV screen from sample states
npm run shots     # capture them all at 1920×1080 (--compare DIR for a pixel diff)
npm run typecheck # the whole app and the server
npm run backup    # backups/<date>/; with CUBE3_SERVICE_KEY also telemetry (JSON + CSV) and secrets
```

`?dev=NAME` gives a browser tab its own device identity, to play several subjects on one computer.

Working notes (architecture map, reusable components, rules): `CLAUDE.md`.
