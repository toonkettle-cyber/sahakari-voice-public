# Sahakari cloud on the Hostinger VPS with Coolify: runbook

What runs on the VPS: **only the Sahakari cloud** (API, member app, `/admin`, `/phone`, the bridge
WebSocket hub), optionally with the simulated bridges of the three fictional demo societies, in
**one container** built from this repo (`docker-compose.coolify.yml` → `Dockerfile.cloud` →
`scripts/start-all.js`). Real society bridges (the Windows installer on an office PC) connect **in**
over `wss://`; the VPS never connects out to a society. The cloud keeps no ledgers and no balances.

Coolify's Traefik does HTTPS (Let's Encrypt). Do not add Caddy or nginx.
Railway was retired on 13 Dec 2026; the VPS is the one live site.

Placeholders below: `<domain>` = the cloud's domain (planned: `sahakari.toonkettle.tech`).
Never put the VPS IP, the Coolify URL, tokens or passwords in this repo.

---

## 0. Before the first deploy

1. **DNS:** an `A` record `<domain>` → the VPS IP, **DNS only (grey cloud)** in Cloudflare. Traefik
   then gets its Let's Encrypt certificate over port 80, and Cloudflare's ~100 s idle timeout can't
   drop the bridges' WebSockets. (If the orange cloud is ever wanted: SSL mode **Full (strict)** with a
   Cloudflare Origin Certificate in Traefik. Never plain "Full".)
   Check: `nslookup <domain>` returns the VPS IP, not Cloudflare's.
2. **Hostinger panel firewall:** inbound 22, 80, 443 only, and keep it on. Docker-published ports
   bypass ufw, so this firewall is the real lock.
3. **Code on GitHub:** the branch to deploy must be pushed. Coolify reads
   it through its GitHub App source (§1), not as a public repository.

## 1. Create the resource

Coolify reads it through the GitHub App
source **`sahakari-coolify-toonkettle`**, which is installed on `sahakari-voice` only. "Public
Repository" does not work for a private repo.

Coolify → Projects → (project for Sahakari) → environment `production` → **+ New** → **Private
Repository (with GitHub App)** → source `sahakari-coolify-toonkettle`:

| Field | Value |
|---|---|
| Repository | `toonkettle-cyber/sahakari-voice` (the only one the App can see) |
| Branch | first deploy: the feature branch (see §8); afterwards `main` |
| Build pack | **Docker Compose** |
| Docker Compose location | `/docker-compose.coolify.yml` |

Coolify reads the compose file and shows one service, `cloud`, and the volume
`sahakari-cloud-data` (Persistent Storage).

## 2. Environment variables

Coolify → the resource → **Environment Variables**. Every `${VAR:?}` in the compose file is
required: Coolify blocks the deploy until it has a value. The list with placeholders is
`deploy/coolify/.env.example`.

- All are **runtime** values. Untick "Available during build" (nothing is needed to build the image,
  and secrets then never reach the build log).
- Fixed in the compose file, don't set: `PORT`, `NODE_ENV`, `TRUST_PROXY`, `CLOUD_DATA_DIR`.

| Variable | How to make it |
|---|---|
| `PUBLIC_BASE_URL` | `https://<domain>` (no trailing slash) |
| `CACHE_KEY` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `ADMIN_PASSWORD_HASH` | on your laptop in the repo: `node scripts/hash-password.mjs`, type the password (12+ characters), Enter; paste the `scrypt:…` line. Keep the password in your password manager. |
| `SOCIETY_A/B/C_PAIRING_TOKEN` | three different values made like `CACHE_KEY` |
| `DEMO_PUBLIC` | `0` on the VPS (admin behind the password, pairing codes on). `1` is the open judge's demo with pairing codes off: that is Railway's job. |
| `STT_PROVIDER`, `STT_API_KEY` | optional. Leave `browser` / empty for the phone's own speech recognition. `sarvam` + the Sarvam API subscription key: members' voice clips are transcribed by Sarvam (not stored). |
| `LLM_PROVIDER`, `LLM_API_KEY`, `SUBQ_API_KEY` | optional, runtime. AI intent **fallback** (keywords always first), every call through Shadow Guard. Empty `LLM_PROVIDER` = `sarvam` when a Sarvam key exists (`LLM_API_KEY`, or `STT_API_KEY` with `STT_PROVIDER=sarvam`), else `none`. `SUBQ_API_KEY` = backup when Sarvam errors or times out. Admin header: "AI: Sarvam (guarded) · backup SubQ" or "AI: keywords only (key not set)". `SARVAM_LLM_MODEL` optional (default `sarvam-105b`; `sarvam-m` is retired). |
| `GUARD_TTS` | optional, runtime. `deidentified` (default): her name, the society name and account digits are removed before answer text goes to Sarvam TTS; amounts and dates stay. `browser`: answers with figures are spoken by the phone, fixed prompts by Sarvam. `full`: as written (still checked). |
| `TTS_PROVIDER`, `TTS_API_KEY` | optional. `browser` (default) = the phone's own voice. `sarvam` = answers and prompts spoken by Sarvam; `TTS_API_KEY` may stay empty to reuse `STT_API_KEY`. The admin header then shows "Speech: Sarvam" (otherwise "Speech: browser (key not set)"). |
| `DEMO_SOCIETIES` | `true` at first. For the finale, after the VM is paired as Society B: `A,C` (so the simulated B bridge stops competing with the real one). |

## 3. Domain

Coolify → the resource → service `cloud` → **Domains**: `https://<domain>:8080`.
The `:8080` only tells Traefik which **container** port to use; visitors use 443 as usual.
Do not add host `ports:` to the compose file: a published port would bypass the proxy.

## 4. Deploy and check

1. **Deploy.** Watch the build log; the container log should show
   `[start-all] PORT 8080, … simulated bridges: A, B, C` and
   `[cloud] admin: password required (ADMIN_PASSWORD_HASH)`.
2. **Health:** `curl -s https://<domain>/healthz` → `{"ok":true}`. The compose healthcheck calls the
   same path inside the container.
3. **Certificate:** the browser shows a valid Let's Encrypt certificate for `<domain>`.
4. **WebSockets through Traefik** (the bridges need `wss://`):
   `node scripts/ws-check.mjs https://<domain>` → `OK: WebSocket upgrade reached the cloud …`.
   It sends a made-up token, so nothing is paired or changed.
5. **Admin:** `https://<domain>/admin` asks for the password (any user name). The three demo
   societies show **online**.
6. **Member app:** `https://<domain>/` on a phone, Society A, Lakshmi (phone `9847012041`, PIN `4826`),
   ask "ലോണിൽ ഇനി എത്ര അടക്കണം?" → Live answer. The microphone works because the page is HTTPS.
7. **Memory:** about 8 s after start the log prints `[start-all] memory RSS: … total N MB`
   (budget ~600 MB; the container limit is 1 GB).

## 5. Auto-deploy

Coolify → the resource → **General / Advanced** → enable **Auto Deploy** (webhook on push) only once
the branch is `main`. Feature branches don't deploy. Note that a push to `main` also redeploys
Railway (its own auto-deploy) while Railway is still the fallback.

## 6. Backups

The cloud's only persistent state is in the volume `sahakari-cloud-data` (`/data/cloud`): the
**hashes** of pairing tokens that were replaced through pairing codes (`pairing-tokens.json`).
No ledgers, no balances, no member data. Coolify's database backups don't cover it.

1. Coolify → the resource → **Scheduled Tasks** → **+ Add**:
   - Name `nightly-backup`, command `node scripts/backup-data.mjs`, frequency `30 2 * * *`
     (server time is UTC: 08:00 IST), container `cloud`, timeout 60 s.
   - It copies the volume into `/data/cloud/backups/<YYYY-MM-DD>/` and keeps the last 7 days.
2. **Off the VPS:** the same disk is not a backup. Weekly (or before risky changes), copy the newest
   backup to your laptop, e.g. `docker cp <cloud container>:/data/cloud/backups ./sahakari-backups`
   on the VPS and then `scp` it down. Losing this file only means bridges paired by code have to be
   paired again with a new code.
3. **Restore:** copy `pairing-tokens.json` back into `/data/cloud/` of the running container and
   restart the resource.

(Check after the first run: the docs describe Scheduled Tasks for Coolify "Services"; if the task
can't find the container for this Git-based compose app, run it from the host's crontab instead:
`docker exec $(docker ps -qf "name=cloud-") node scripts/backup-data.mjs`.)

## 7. Pair the demo VM (Society B's office PC)

1. On the VM: run `SocietyLedger-Demo-Setup.exe` (export folder `C:\SahakariExport`), then
   `Sahakari-Bridge-Setup.exe`.
2. In `https://<domain>/admin` → Society B → **Pair a new bridge** → **Get a pairing code**.
3. In the bridge installer: paste the code, leave the cloud address (`https://<domain>`, the build
   default), choose **LITE**, folder `C:\SahakariExport` → Install. The status page opens:
   **Connected**. Society B in `/admin` shows **online** within seconds.
4. The code replaced Society B's token: the simulated B bridge in the container is now refused and
   keeps retrying. Set `DEMO_SOCIETIES=A,C` and redeploy so it stops (the new token's hash is in the
   volume, so the VM stays paired across the redeploy).
5. To give Society B back to the simulation: set `DEMO_SOCIETIES=true`, delete
   `/data/cloud/pairing-tokens.json` (or its `"B"` entry) and restart.

The installer's default cloud address comes from `SAHAKARI_CLOUD_URL` when it is built
(`npm run build:windows`, default `https://sahakari.toonkettle.tech`); its "Advanced: cloud address"
field overrides it. The build refuses a Railway URL.

## 8. First deploy from the feature branch (recommended)

Deploy `feat/windows-installer-ledger` with Auto Deploy **off**, run §4 and §7 end to end, and only
then merge to `main` and switch the resource's branch to `main`. That way Railway (which
auto-deploys `main`) is untouched until the VPS has proven itself. Railway is unaffected by the
new code anyway: it sets none of the new variables, so it keeps all three simulated bridges and has
pairing codes off (`DEMO_PUBLIC=1`).

## 9. Update

Push to the deployed branch (with Auto Deploy) or press **Redeploy**. The container is rebuilt and
replaced; the volume stays. Bridges reconnect on their own (backoff up to 15 s). The RESILIENT
cloud cache is in memory, so it starts empty after every redeploy and fills again from live
answers: don't redeploy while a society's office PC is off.

## 10. Roll back

Coolify → the resource → **Deployments** → pick the last good deployment → **Redeploy** (Coolify
keeps the images of previous deployments). Or revert the commit on the branch and push.
The volume is not rolled back; it only holds token hashes, which every version reads the same way.

## 11. Fall back to Railway

> **Retired on 13 Dec 2026.** The VPS passed the full run and Sha switched Railway off. The fallback is
> now the laptop (`npm run demo:local`). The text below is kept for history.

Railway (`DEMO_PUBLIC=1`, all three simulated societies) stays deployed until the VPS has passed a
full demo run. If the VPS has a problem during the finale:

- the member app, `/phone` and `/admin` all work on the Railway URL with the simulated societies;
- the VM's bridge is paired to the VPS, so for a Railway demo show Society B from the simulation
  (no installer step), or re-pair the VM's bridge against a cloud that allows pairing codes;
- switch Railway off only after the VPS has passed the full run (§4 + §7).

## 12. VPS hardening

Keep the provider firewall at 22/80/443, keep Coolify's dashboard off the internet (SSH tunnel only),
turn on 2FA, run fail2ban and unattended upgrades. The operator keeps the detailed checklist privately.

## Troubleshooting

| Symptom | Check |
|---|---|
| Deploy blocked: "set …" | a required variable is empty (§2) |
| 404 / Traefik default certificate | Domains field missing or without `:8080`; DNS not pointing at the VPS yet |
| HTTPS 526 | Cloudflare orange cloud with plain origin cert: switch to DNS only (§0) |
| Bridges flap online/offline | idle timeout in front of Traefik (orange cloud); run `scripts/ws-check.mjs` |
| `/admin` returns 401 with the right password | `ADMIN_PASSWORD_HASH` pasted incompletely (one line, starts with `scrypt:`) |
| Container exits at start: "ADMIN_PASSWORD_HASH is malformed" | regenerate it with `scripts/hash-password.mjs` |
| Pairing code "unknown or used" | codes work once and for 24 h; `DEMO_PUBLIC=1` turns them off |
| VM paired, but Society B flips between VM and simulation | the simulated B bridge still has the old token? It should be refused; set `DEMO_SOCIETIES=A,C` (§7) |
