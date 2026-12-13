# Known issues

Last updated 13 Dec 2026 (finale day). Source: an automated code check run on the 520-test code,
plus what we saw while deploying the finale build. Items marked **fixed** shipped in the
commit that added this file; their tests are in `test/codecheck.test.js`.

## Fixed on 13 Dec

| # | Finding | Fix |
|---|---|---|
| 1 | PIN lockout could be raced: parallel guesses all passed the 3-try lock while scrypt ran | `checkPin` runs one check at a time per member; `/api/login/pin` limited to 30 tries per client address per 10 min |
| 2 | Office desk: after lock or sign-out the next staff member saw the previous member on screen | Sign-out clears the hand-off state and returns to Today (ships with the next bridge installer build) |
| 3 | `/api/ivr/sim` and the call voice (paid Sarvam TTS) were open with no limit | New simulated calls limited to 30 and call voice to 120 per client address per 10 min |
| 4 | A malformed WebSocket upgrade URL crashed the cloud | The URL is parsed in a try/catch and the socket dropped |
| 5 | Member app: "Use Lakshmi" in the Guide crashed before societies loaded; on a shared phone only the first member got the onboarding guide | `societies?.find`; login now returns the member's own `memberId` so onboarding is per member |

## Still open (deferred until after the finale)

These are tracked and will be fixed before a pilot with a real society.

### Security and robustness
- **IVR simulator names**: a simulated call speaks members' full names for any caller ID typed in. On a real IVR the caller ID is the phone itself; in the simulator it is not proof. Mask names or gate the simulator to demo mode before a real pilot.
- **Call voice text**: `/api/tts` for a call does not check that the text matches the call's prompt (now rate-limited, not closed).
- **Basic auth** on `/admin` and `/operator` uses synchronous scrypt with no backoff; a burst of bad passwords can stall the server. Move to async scrypt plus per-address backoff.
- **timingSafeEqual on string length** (bridge console, ledger app): non-ASCII input returns HTTP 500. Compare byte buffers.
- Rate limiter maps grow without a cap; staff sessions are not revoked on PIN change; `/api/stt` reads 1 MB before checking auth; a few prototype-key lookups (TTS_LANGS, SCENES); secret redaction gaps (import key).
- Office desk crashes if the browser blocks sessionStorage.

### Data correctness
- **Ledger `/api/import`** de-duplicates in memory only, so a retry after a restart can post twice. Store imported refs in SQLite.
- **Day-book match**: two same-day savings deposits for one member can both show "in books" when only one is posted; two same-amount, same-day repayments can get the same receipt number.
- `parseSlip` can read "upi 2000" as a member ID; daybook check can half-apply a failing batch; CSV read/write races.

### Bridge and Windows packaging
- Re-running the bridge installer with a new pairing code keeps the old `state\pairing.json` (revoked token, WS 4001). Workaround: delete that file before re-pairing, or leave the code empty to keep the current pairing.
- `/api/repair/confirm` saves pairing without validation; a bad response makes every boot exit with code 2.
- Ledger installer: silent install skips folder checks; special characters in the export folder break the service XML; a drive root like `D:\` breaks quoting in both installers.
- `npm run demo:local` on Windows leaves processes on port 8080 after Ctrl+C.
- Plain `docker compose up` on a fresh machine tries to pull `sahakari-voice:dev` for the ledgers.
- Compose drops `SOCIETY_*_OFFICE_PHONE` and `DEMO_CLERK`; Society D's pairing token is not passed through compose (it uses the built-in dev token, which is fine for the in-container simulated bridge only).
- `.dockerignore` misses `dist/` and `.env.*`; `.env.example` lacks `SARVAM_*`.

### Web
- Server speech-to-text can't be cancelled (stale results can arrive late); recorder leaks; mic disabled on Firefox; AskScreen submit race; the office sign-in assumes 4-digit PINs.

## Demo notes

- Society B is a real Windows office PC (a VM) running the bridge; it shows offline when that PC is off.
- WhatsApp is roadmap only; no WhatsApp code ships in 0.4.0.
