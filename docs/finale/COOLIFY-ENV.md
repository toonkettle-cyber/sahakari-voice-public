# Coolify environment for the finale (VPS) — placeholders only

Resource: `docker-compose.coolify.yml`, branch `feat/windows-installer-ledger`, Auto Deploy **off**.
Paste in Coolify → the resource → Environment Variables. All values are **runtime** (untick "Available during
build"; the image build needs none). **Secret** = tick "Is Secret" / "Locked" so Coolify hides it in the UI and logs.
Never put real values in git, a chat or a screenshot.

> **Duplicates trap (hit on 13 Dec):** Coolify auto-creates a row for every `${VAR:-default}` in the compose file
> (e.g. `STT_PROVIDER=browser`, `STT_API_KEY=` empty). **Edit those rows; don't add new ones.** A second row with the
> same name can lose to the auto-created one, and the app then shows "Speech: browser (key not set)" / "AI: keywords
> only (key not set)". Check in Developer view that each name appears once, values without quotes, then **Redeploy**
> (Restart keeps the old env).

| Variable | Finale value | Secret | Notes |
|---|---|---|---|
| `PUBLIC_BASE_URL` | `https://<your-domain>` | no | required; no trailing slash |
| `CACHE_KEY` | `<long random string>` | **yes** | required; encrypts the resilient cache |
| `ADMIN_PASSWORD_HASH` | `scrypt:…` (from `node scripts/hash-password.mjs`) | **yes** | required; /admin login |
| `OPERATOR_PASSWORD_HASH` | `scrypt:…` (a **different** password) | **yes** | /operator is locked without it |
| `SOCIETY_A_PAIRING_TOKEN` | `<long random string>` | **yes** | required |
| `SOCIETY_B_PAIRING_TOKEN` | `<long random string>` | **yes** | required; replaced when the VM pairs |
| `SOCIETY_C_PAIRING_TOKEN` | `<long random string>` | **yes** | required |
| `DEMO_PUBLIC` | `0` | no | admin behind the password, pairing codes on |
| `DEMO_MODE` | `finale` | no | 60/120 per hour, PIN lock 2 min, idle 3 min |
| `SESSION_IDLE_MS` | *(empty)* | no | leave empty so DEMO_MODE's 3 min applies |
| `DEMO_SOCIETIES` | `true` (`A,C,D` once the VM is Society B; D = the English society) | no | simulated bridges in the container |
| `STT_PROVIDER` | `sarvam` | no | |
| `STT_API_KEY` | `<Sarvam key>` | **yes** | the one Sarvam key: also used for TTS and AI intent |
| `TTS_PROVIDER` | `sarvam` | no | `TTS_API_KEY` empty = reuse `STT_API_KEY` |
| `GUARD_TTS` | `deidentified` | no | default; member names never go to Sarvam |
| `SUBQ_API_KEY` | `<SubQ key>` (optional) | **yes** | AI-intent backup when Sarvam times out |

Leave unset (defaults are right):
- `LLM_PROVIDER`, `LLM_API_KEY` — with `STT_PROVIDER=sarvam` the AI intent reuses `STT_API_KEY`.
- `SARVAM_LLM_MODEL` — **not needed**; the default is `sarvam-105b` with thinking off (sarvam-m is retired).
- `SARVAM_STT_MODEL`, `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER`, `TTS_API_KEY`, `IVR_PROVIDER_KEY`, `DEMO_DECK_URL`.
- `SOCIETY_*_MODE`, `AUDIT_RETENTION_DAYS=90`, `BRIDGE_MAX_OLD_SPACE_MB=96`.
- Fixed in the compose file, do not set: `PORT`, `NODE_ENV`, `TRUST_PROXY`, `CLOUD_DATA_DIR`.

Random strings: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` (run it yourself,
once per value). Password hashes: `node scripts/hash-password.mjs` — type the password at the prompt, never as an
argument (it would land in shell history).

After deploy the cloud log should show `AI: Sarvam (guarded)` (plus `· backup SubQ` if set) and
`Speech: sarvam`, and must **not** show the `ADMIN_PASSWORD(_HASH) not set` warning.
