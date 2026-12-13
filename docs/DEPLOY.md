# Deploying the public demo

> **Dec 2026:** production target is the Hostinger VPS with Coolify: see
> [`deploy/coolify/RUNBOOK.md`](../deploy/coolify/RUNBOOK.md) and `docker-compose.coolify.yml`.
> This page still describes the single-container image that Railway (the public judge's demo) runs.

The host is **not chosen yet** (most likely Google Cloud Run or Railway). Nothing in this repo is
host-specific: the app is ready for any single-container host. `docker-compose.yml` stays the
source of truth for local runs.

## What the host must provide

- **Exactly one always-on instance.** All state (sessions, the RESILIENT cache, notices, rate
  counters, the bridge links) lives in that one process tree. Do not scale out, and do not scale to
  zero: keep **CPU allocated between requests**, because the three bridges hold WebSocket links and
  heartbeats to the cloud inside the container.
- **HTTPS.** The browser microphone only works on a secure origin.
- About **1 GiB of memory.** `scripts/start-all.js` logs each process's RSS about 8 seconds after
  start; the target is a total under ~600 MB. If it is over, lower `BRIDGE_MAX_OLD_SPACE_MB`.
- **No persistent disk.** The bridges re-seed their fictional legacy stores on start (in
  `$DATA_DIR/a`, `/b`, `/c`). A restart means a fresh demo.

Never expose the developer's home server instead (no tunnels, no `tailscale funnel`).

## Image and start command

```sh
docker build -f Dockerfile.cloud -t sahakari-voice:cloud .
docker run -p 8080:8080 -e DEMO_PUBLIC=1 -e CACHE_KEY=... sahakari-voice:cloud
```

- Start command: `node scripts/start-all.js` (the image's `CMD`).
- It listens on **`$PORT`** (default 8080) on 0.0.0.0.
- It starts the cloud, waits for `/api/health`, then starts bridge-a (STANDARD, SQLite),
  bridge-b (LITE, CSV) and bridge-c (LITE, CSV, Hindi vendor profile). They connect to
  `ws://127.0.0.1:$PORT/bridge`.
- A bridge that crashes is restarted with backoff. If the cloud dies, the script exits non-zero so
  the platform restarts the container.
- Logs are prefixed `[cloud]`, `[a]`, `[b]`, `[c]`, `[start-all]`.

## Environment variables (set as platform secrets, never in the repo)

| Variable | Value on the hosted demo |
|---|---|
| `PORT` | set by the platform |
| `DEMO_PUBLIC` | `1` — judge's guide at `/`, "DEMO · fictional data" banner, admin toggles auto-revert after 5 minutes, **Reset demo**, enrollment off, clerk edit capped at ₹1,00,000, rate limits 60/hour per member and 120/hour per phone |
| `CACHE_KEY` | a long random string (AES-256-GCM key for the RESILIENT cache) |
| `SOCIETY_A_PAIRING_TOKEN`, `SOCIETY_B_PAIRING_TOKEN`, `SOCIETY_C_PAIRING_TOKEN` | three long random strings (the script passes each to its bridge) |
| `ADMIN_PASSWORD` | ignored while `DEMO_PUBLIC=1` (admin open on purpose); set it if the hosted copy ever runs without `DEMO_PUBLIC` |
| `DEMO_MODE` | `finale` on the finale VPS only (with `DEMO_PUBLIC=0`): no banner or guide, demo values safe for strangers — 60 questions/hour per member, 120 per phone, PIN lock 2 minutes after 3 wrong tries, idle logout 3 minutes. Empty = production values (10 / 20, 15 min, 5 min). Railway leaves it empty |
| `OPERATOR_PASSWORD_HASH` | scrypt hash (`node scripts/hash-password.mjs`) for the operator console `/operator` (scenes, voice commands, Next judge, printable test-members card at `/operator/card`). The society admin password never opens it; it also opens `/admin`. Without it `/operator` is locked unless the admin is open too (local dev, `DEMO_PUBLIC=1`) |
| `SESSION_IDLE_MS`, `AUDIT_RETENTION_DAYS` | optional, defaults 300000 (5 min) and 90 |
| `LLM_API_KEY`, `IVR_PROVIDER_KEY` | optional; without them the app shows "key not set" and falls back |
| `LLM_PROVIDER`, `SUBQ_API_KEY`, `SARVAM_LLM_MODEL`, `GUARD_TTS` | optional; AI intent fallback (sarvam / subq / none) and what answer text may go to speech (deidentified / browser / full). Every AI call passes Shadow Guard (ADR-11) |
| `BRIDGE_MAX_OLD_SPACE_MB` | optional, default `96` |
| `DATA_DIR` | optional, default `/data` in the image |

See `.env.example` for every variable.

## Health check

`GET /api/health` → `{"ok":true}`. Use it as the platform's liveness/readiness check.
To see that all three societies are connected: `GET /api/societies` (each entry has `bridge.online`).

## After deploying

1. Open the URL on Chrome for Android: the judge's guide should appear with three persona cards.
2. Use Lakshmi (Society A), type her PIN, ask "ലോണിൽ ഇനി എത്ര അടക്കണം?" → Live answer.
3. `/admin` → **Reset demo** → all three societies say "re-seeded".
4. `/phone` → Society C shared phone → Hindi menu.
