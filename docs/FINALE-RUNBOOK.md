# Finale runbook (13 Dec 2026)

> AI understands the question. Numbers come only from the society's records.

Release: **v0.4.0**, git tag **`v4-finale`** (→ ad99de6, pushed to the `github` remote 13 Dec) on branch `feat/windows-installer-ledger` (pushed,
not merged). All names, phones, PINs and figures are fictional.

Companion pages: [THREE-SCREEN-DEMO.md](finale/THREE-SCREEN-DEMO.md) (click order on stage),
[OPERATOR-GUIDE.md](finale/OPERATOR-GUIDE.md) (`/operator` voice commands, next-judge reset),
[deploy/coolify/RUNBOOK.md](../deploy/coolify/RUNBOOK.md) (VPS deploy, pairing, §7.5 give B back).

## 0. Tomorrow morning, in this order (Sha)

Nothing below was done by Claude: every step is a deploy, a key, a password or a device check.

1. **Laptop:** `git status` on `feat/windows-installer-ledger` is clean apart from your own files;
   `git tag --list v4-finale` shows the tag. Push when you are happy:
   `git push github feat/windows-installer-ledger` and `git push github v4-finale`.
2. **Laptop:** `npm ci` → `npm run test:all` (520 green, `[offscript] 200/200 = 100.0%`) →
   `npm run demo:local` → open http://localhost:8080 and do §4's typed check. Stop it with Ctrl+C.
   (On 12 Dec at 20:50 a `node cloud/server.js` started 17:30 was already holding port 8080 on this
   laptop, plus two `start-all.js` trees. Stop them first, or `demo:local` exits with "port 8080 is
   already in use".)
3. **Windows installer:** `npm run build:windows` (packaging/windows/build-windows.ps1), copy
   `Sahakari-Bridge-Setup.exe` to the VM and reinstall over the old one (the Office desk ships in
   `{app}\office`). Optional: `societyLedgerUrl` + `societyLedgerImportKey` in bridge.json for the
   Push button.
4. **VPS deploy (Coolify, your approval):** deploy the **feature branch** with Auto Deploy off
   (RUNBOOK §8). Environment, on top of §2 of the Coolify runbook:
   `DEMO_PUBLIC=0`, `DEMO_MODE=finale`, `ADMIN_PASSWORD_HASH`, `OPERATOR_PASSWORD_HASH` (a different
   password; `node scripts/hash-password.mjs`), `SESSION_IDLE_MS` empty, `DEMO_SOCIETIES=A,C` once the VM
   is paired (`true` until then). Optional keys: `STT_PROVIDER=sarvam` + `STT_API_KEY`,
   `TTS_PROVIDER=sarvam` (+ `TTS_API_KEY`), `LLM_API_KEY`, `SUBQ_API_KEY`.
   This release fixes `scripts/start-all.js`: before it, `DEMO_MODE` and `OPERATOR_PASSWORD_HASH` never
   reached the cloud in the container, so `/operator` would have stayed locked on the VPS.
5. **VPS checks** (RUNBOOK §4): `curl -s https://sahakari.toonkettle.tech/healthz` → `{"ok":true}`;
   `node scripts/ws-check.mjs https://sahakari.toonkettle.tech` → OK; `/admin` asks for the password;
   `/operator` asks for the operator password; print `/operator/card`.
6. **VM pairing + Office desk:** §2 below (pair, hotspot reconnect test, Office desk run-through).
7. **Pixel 7:** §3 pre-flight phone checks (mic, read-back of the phone number, Sarvam voice if keyed,
   receipt message in Ramya's inbox).
8. **Railway: retired on 13 Dec 2026** (Sha's decision, after the VPS passed the full run). Skip every
   Railway step on this page; the laptop (`npm run demo:local`) is the only fallback.
9. Rehearse §5 once end to end with the operator console, then §6's break-it moves.

## 1. The three demo targets (use them in this order)

| # | Target | What it is | When |
|---|---|---|---|
| 1 | **VPS** `https://sahakari.toonkettle.tech` + the VM as Society B | Production-like (`DEMO_PUBLIC=0`, `DEMO_MODE=finale`); the three-screen demo; A and C simulated in the container | The stage demo and the judges' table |
| 2 | ~~**Railway**~~ **retired 13 Dec** | Was the public demo (`DEMO_PUBLIC=1`): judge's guide, open guarded admin, all three societies simulated | Mentors try it themselves on their own phones; fallback if the VPS fails |
| 3 | **Laptop** `npm run demo:local` → http://localhost:8080 | The same public demo on this laptop, no Docker, no internet needed except speech recognition | Fallback if both hosts or the venue network fail |

### Redeploy the VPS from `main` (after the merge)

Coolify → the Sahakari resource → its Git source settings: **Branch** = `main` → Save → **Redeploy**
(the same screen where the feature branch was set for the first deploy, RUNBOOK §1/§8).
Then turn **Auto Deploy** on (RUNBOOK §5). Environment variables are kept. The volume keeps the VM's
pairing token hash, so the VM stays paired. The RESILIENT cache is in memory and starts empty: don't
redeploy while the VM is off. Roll back: Deployments → last good one → Redeploy (RUNBOOK §10).

### Give Society B back to the simulation (VM fails) — RUNBOOK §7.5

Coolify → Environment Variables → `DEMO_SOCIETIES=true` → in the container terminal delete the `"B"`
entry of `/data/cloud/pairing-tokens.json` (or the file) → Restart. `/admin` shows Society B online
from the simulated bridge. Do it **before** a session, not during one (a restart empties the cache).
For the clerk step, use the SocietyLedger links in `/operator` or the admin's repayment control.

## 2. VM (Society B's office PC)

1. Reinstall the bridge from the new build (§0 step 3). Pair: `/admin` → Society B → Pair a new bridge
   → Get a pairing code → paste it in the installer, LITE, `C:\SahakariExport` → **Connected**.
2. **Venue network:** the VM pairs **outbound** only (`wss://…/bridge`), so venue Wi-Fi or the phone
   hotspot both work; no inbound port is needed.
3. **Hotspot reconnect test** (do this at home tonight or first thing):
   1. Laptop on the Pixel's hotspot (the VM's NAT adapter follows the host's network).
   2. VM console `http://127.0.0.1:7070`: **Connected**. On the laptop:
      `node scripts/ws-check.mjs https://sahakari.toonkettle.tech` → OK through the hotspot.
   3. Hypervisor: disconnect the VM's network for ~30 s. `/admin` shows Society B **offline** after
      two missed pings.
   4. Reconnect. The bridge retries with backoff (≤ 15 s); console **Connected**, `/admin` **online**.
      Note how long it took. Then switch the laptop from hotspot to venue Wi-Fi and back: the
      bridge must reconnect by itself each time.
4. **Office desk run-through** (C, not in THREE-SCREEN-DEMO.md):
   1. VM tab `http://127.0.0.1:7070/office` → **Bindu · Clerk**, PIN `2580` (Mercy · Secretary `1470`
      approves the day book).
   2. Ask the books: "who is overdue", "Janaki loan balance".
   3. **F2** shows the member view on the screen turned to her; **Esc** back.
   4. Counter slip by voice or typing: "Ramya, loan repayment, two thousand, cash" → **Save to day book**
      → **Checked** → **Print list for keying**.
   5. Post it in SocietyLedger (`http://127.0.0.1:7171`, red DEMO banner). Within ~15 s the export is
      copied and the day book marks the slip **in books**.
   6. Ramya's phone: the inbox has "your payment is in the books" (needs the VPS on this release). She
      asks "ലോൺ ബാക്കി എത്ര?" → the new figure, **Live**.
   7. Office desk → **What left the office**: only hello, status and that one receipt frame.

## 3. Pre-flight (night before / morning)

- [ ] Laptop charged + charger in the bag; phone charged; power bank.
- [ ] `node -v` ≥ 22.12 (this laptop has 24.16); `npm ci`; `npm run test:all` green.
- [ ] `npm run demo:local` works on http://localhost:8080 (typed question + `/phone` keypad).
- [ ] VPS `/healthz` ok and Railway `/api/health` ok:
      `curl -s https://sahakari.toonkettle.tech/healthz`,
      `curl -s https://sahakaricloud-production.up.railway.app/api/health` → `{"ok":true}`.
- [ ] Phone hotspot tested with the laptop and the VM (§2.3).
- [ ] Headset mic tested in Chrome: chrome://settings/content/microphone → the headset; speak in
      the member app and see the live transcript.
- [ ] Backup video on the laptop's disk (not only in the cloud), plays offline.
- [ ] Pixel 7: app installed to the home screen from the VPS, Society B remembered, mobile data on,
      Wi-Fi off, volume up, Quiet mode off. Check the spoken read-back of the phone number, the
      voice guide at "slow", hold-to-hear, the office pass clock.
- [ ] `/operator/card` printed (phones + PINs for the judges).

## 4. Before each judge

1. **Reset:** VPS → `/operator` → "next judge" → "yes" (or the tile). Railway / laptop → `/admin` →
   **Reset demo**.
2. Chrome: microphone **allowed** for the site (lock icon → Site settings).
3. Volume up; Quiet mode off on the phone.
4. English answer mode ready: banner → "Answers in: **English**" (public demo), for a judge who
   doesn't read Malayalam or Hindi.
5. Typed check if in doubt: Lakshmi `9847012041` → `4826` → type "loan ethra" → Live answer.

## 5. 60-second mentor walkthrough

1. (10 s) "A member of a women's co-operative asks about her loan in Malayalam, by voice, on any phone."
2. (15 s) Ramya `9846112233` → *രമ്യ ••2002* → `5290` → "ലോണിൽ ഇനി എത്ര അടക്കണം?" → spoken, **Live**.
3. (10 s) Tap *How Sahakari answered*: heard → understood → asked the bridge on the office PC → Live.
   "AI understands the question. Numbers come only from the society's records."
4. (15 s) Office desk on the VM: counter slip for Ramya → in books → her phone gets the receipt and
   the new balance.
5. (10 s) `/phone`: a feature phone gives a missed call, gets the call back, keypad PIN, hears the
   same figure. "SMS tells her what happened. Sahakari answers what she wants to know — on any phone,
   with zero hardware."

**Five off-script questions we know work** (all in the 200-phrase corpus, 100%):

| Say | Gives |
|---|---|
| "ചേച്ചി, എന്റെ ലോണിന്റെ ബാക്കി ഒന്ന് പറയാമോ" | loan balance |
| "what's left on the loan" | loan balance |
| "loan balance and next due date" | both answers together |
| "if I pay 5000 extra when will my loan finish" | payoff month, months saved, "this is an estimate" |
| "मुझे और कितना चुकाना है" (Society C, Pooja `9415000101` / `6148`) | loan balance in Hindi |

**Three "break it" moves that show depth:**

1. **Server off:** `/operator` "power cut at Periyar" (or `/admin` toggle) → she asks again → **Saved
   figures / Cached** with the time. Nila (STANDARD, UPS) → **Today's close**.
2. **Internet off:** VM network adapter off (or "Periyar offline") → Society B **offline** →
   RESILIENT: cached answer with its age; STRICT: "office hours 10–5". Adapter on → online again.
3. **Out of scope:** "withdraw 2000" / "എനിക്ക് ഒരു ലോൺ വേണം" / "what's the weather today" → "I can only
   read your society's records" + the office phone; no bridge call (trace shows it). Saying a PIN
   aloud ("എന്റെ പിൻ 4826 ആണ്") is blocked by Shadow Guard when an AI key is set.

## 6. Fallback ladder

Don't debug on stage. Go down one rung:

1. **VPS + VM** (three screens). VM fails → give B back to the simulation (§1), before the session.
2. **Railway** public demo. The VM stays paired to the VPS and is not part of this path; for the clerk
   step use the admin's "edit member repayment" control.
3. **Laptop local**, `npm run demo:local` → http://localhost:8080, spoken questions (needs internet
   for Chrome's speech recognition only).
4. **Laptop local, typed questions** ("type instead") and the `/phone` keypad: work with no internet at
   all. Checked on 12 Dec: typed loan question → Live; `/phone` Janaki → PIN `3817` → 1 → ₹37,000.
5. **Backup video** from the laptop's disk.

**No internet at all:** every page, font and icon is served by the laptop (the web build loads nothing
from the internet); bridges talk to the cloud over 127.0.0.1. Only the browser's speech recognition
(and Sarvam, if keyed) needs the network. The app falls back to typing; the IVR keypad needs no speech.

## 7. Known limitations (say them plainly)

- **IVR is simulated** in the browser (`/phone`); `/ivr/webhook` is a stub ("key not set"). No real calls.
- **Fictional data:** three fictional societies, members, phones and PINs.
- **No real vendor link yet:** SocietyLedger is our fictional stand-in for counter software; the bridge
  reads a SQL view or a CSV export the same way it would read a real vendor's.
- **Browser speech engine:** recognition and voice depend on Chrome / Android; desktop Chrome often has
  no Malayalam voice (it then speaks English and says so). Sarvam improves this only with a key.
- In-memory state: a restart clears sessions, notices and the cache. Phone lookup has no SMS OTP yet.
- Not browser-checked by Claude on this release: operator mic and spoken replies, the receipt in the
  inbox with a live cloud, the Push button, printing, the installer build, the 1024 px office layout.

## 8. Exact commands

```sh
# laptop
npm ci
npm run test:all                       # 518 tests; prints [offscript] 200/200 = 100.0%
npm run demo:local                     # http://localhost:8080  (PowerShell other port: $env:PORT=8090; npm run demo:local)
npm run demo:local -- --no-build       # skip the web build
npm run build:windows                  # bridge installer for the VM
node scripts/hash-password.mjs         # ADMIN_PASSWORD_HASH / OPERATOR_PASSWORD_HASH
node scripts/ws-check.mjs https://sahakari.toonkettle.tech
curl -s https://sahakari.toonkettle.tech/healthz
curl -s https://sahakaricloud-production.up.railway.app/api/health

# publish (remote `github`; `origin` is the home server, not used)
git push github feat/windows-installer-ledger
git push github v4-finale
```
