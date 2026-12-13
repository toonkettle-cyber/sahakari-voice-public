# Sahakari Voice

**Ask your co-operative society about your money, by voice, on any phone.** A member asks *"How much
is left on my loan?"* in English, Malayalam or Hindi and hears the answer in seconds, read live from
her society's own records through a read-only Bridge on the office PC.

**AI understands the question. Numbers come only from the society's records. Shadow Guard decides
what may leave.**

Build for Bharat, Round 2 · Scaler × Wispr Flow, "India Runs on Voice" · finale, 13 Dec 2026 ·
v0.4.0 · 584 tests.

| | |
|---|---|
| **Live** | https://sahakari.toonkettle.tech (Society B is a real Windows 10 office PC paired to it) |
| **Member app** | opens with *Talk to me in…*: **English**, മലയാളം, हिन्दी |
| **Feature phones** | `/phone`: missed call → callback → keypad PIN → spoken answer |
| **Office desk** | on the office PC only (`127.0.0.1:7070/office`); office data never leaves the office |

### Try it in English (2 minutes)

1. Open the live site, tap **English** on the opening screen.
2. Pick **Periyar Mahila Co-operative Society** (Society B, the real office PC). Phone `9846112233` → **Ramya** → PIN `5290`.
3. Tap the mic: *"How much is left on my loan?"*, then *"When is my next payment due?"*,
   *"If I pay 5,000 extra, when will my loan finish?"*. Turn on account menu (your initial, top right) → **Show how each answer was found** to see every step under each answer.
4. English-only society: **Cauvery, Bengaluru** (Society D): `9845000401` → **Priya** → `6083`.
   On `/phone`: the same number → press 1 for **Mary** → PIN `4127` → 1.
5. Same answer in her own language: account menu (your initial, top right) → Language, or Society A (Malayalam, `9847012041` →
   Lakshmi → `4826`) and Society C (Hindi, `9415000101` → Kamla Devi → `2719`).

All names, phone numbers, PINs and figures are fictional. More logins: [Test members](#test-members).
The stage run: [docs/finale/THREE-SCREEN-DEMO.md](docs/finale/THREE-SCREEN-DEMO.md).

### Licence

**Proprietary — all rights reserved.** Judges and organisers may view, clone and run this repository
to evaluate it for the hackathon; any other use, copying or redistribution needs written permission.
See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Why this is more than an API wrapper

No AI model and no API key is needed for any answer. Everything below runs in this repo, offline.

- **A read-only Bridge in the society office.** It dials *out* to the cloud over a WebSocket with
  a per-society pairing token; the cloud never connects in. Adapters map each vendor's data to one
  `MemberSummary`: a SQL view on a read-only connection (Society A), a copy of the nightly CSV
  export (Society B), and another vendor's Hindi CSV layout (Society C, `CSV_PROFILE=gomti`). It
  answers only five allowlisted queries (`QUERY_TYPES`), with no free-form SQL anywhere, and that
  list has not grown since November.
- **Tier behaviour when the office loses power.** STANDARD (Bridge Box on its own UPS) keeps
  answering from the closing snapshot ("Today's close 5 pm"). LITE (a service on the office PC)
  pushes a final closing snapshot to the cloud *before* it goes down.
- **Cache rules.** The cloud cache is RESILIENT-only, holds 3 fields per member (savings, loan
  outstanding, next due) encrypted with AES-256-GCM, and expires after 24 h. Answers say how old
  they are. STRICT societies keep nothing in the cloud: offline means "office hours 10–5".
- **Intent without AI.** `shared/intent.js` holds keyword tables for Malayalam script, Manglish,
  Hindi, Hinglish and Indian English. It normalises chillu forms, Malayalam digits and spoken
  numbers ("randayiram", "paanch sau"), splits compound questions ("loan and next due"), and
  resolves follow-ups from context ("ethra?" after a loan answer). An off-script corpus of 200
  utterances (`test/fixtures/offscript.json`) scores 100% (82% on the tables before finale prompt A),
  including 36 that must never give a balance. Money movement, new loans, weather and gold rate get
  a calm "I can only read your society's records" plus the office number. An AI model is only a
  **fallback** for what the keywords cannot place, and sees the transcript only, after Shadow Guard.
- **Derived intents, not new queries.** "Why did my loan go down?" is computed from
  `GET_RECENT_TXNS`. "If I pay ₹1,000 extra?" is computed from `GET_LOAN` with
  `n = ceil(-ln(1 - rP/E) / ln(1 + r))`, `r = rate / 1200`, with guards (never clears, > ₹10 lakh,
  no loan) and always "this is an estimate".
- **Shared-phone identity.** Phone number = household, PIN = member (scrypt-hashed, keypad only,
  never spoken). Two to five members can share one phone. Each member has her own 3-strike lock,
  rate limits apply per member and per phone, and the picker shows masked labels until the PIN is
  entered.
- **Privacy rules in code.** Audit rows hold no balances (90-day retention). Reminders carry first
  name + date only. Quiet mode shows answers without speaking them. "മതി" or 3 minutes idle logs
  out.
- **You can watch it work.** Each answer can show *How Sahakari answered*: heard → understood
  (method, confidence) → checked (questions left) → asked (which query, which source, e.g.
  "SocietyLedger on the office PC, via Bridge (LITE)", bridge and internet state) → source (live /
  today's close / saved copy / offline) → composed → total ms. The missed-call simulator shows the
  same steps in *Behind the call*. The trace holds no figures beyond the answer and is never
  logged. In the public demo, `/admin` → **Resilience drill** steps Live → server off → snapshot /
  cache → STRICT → back, and shows the source of each answer.

## Run

```sh
docker compose up --build      # no .env needed; starts cloud, ledger-a, ledger-b, bridge-a, bridge-b, bridge-c
open http://localhost:8080      # member app
open http://localhost:8080/admin # admin: toggles, counts, links to SocietyLedger, audit log
open http://localhost:8080/phone # IVR simulator: feature phone, missed call, keypad PIN
open http://localhost:7171      # SocietyLedger (demo counter software), Society A, sql mode
open http://localhost:7172      # SocietyLedger (demo counter software), Society B, csv mode
```

Without Docker (Windows or any OS, Node ≥ 22.12): `npm ci`, `npm run build:web`, then in separate
terminals `npm run start:cloud`, `npm run ledger:a`, `npm run ledger:b`, and the bridges (`npm run
start:bridge` with `SOCIETY_ID`, `BRIDGE_TIER`, `BRIDGE_ADAPTER` set as in `docker-compose.yml`).

**One command, no Docker (finale laptop fallback):** `npm ci`, then `npm run demo:local`. It builds the
web app and runs `scripts/start-all.js` (cloud + simulated bridges A, B and C) with `DEMO_PUBLIC=1` on
**http://localhost:8080** — the judge's guide, `/admin`, `/phone`. The microphone works because
`localhost` is a secure origin. Data goes to `data/demo-local/` (git-ignored); **Reset demo** in
`/admin` re-seeds it. `npm run demo:local -- --no-build` skips the build; `PORT=8090 npm run
demo:local` uses another port (it stops with a message if the port is taken). Works on Windows with
Node ≥ 22.12 (checked on Windows 11; in PowerShell set the port with `$env:PORT=8090`). Without internet, typing and the `/phone` keypad still work end to end; only the browser's
speech recognition needs the network. SocietyLedger is not started by this command (`npm run ledger:a`
/ `ledger:b` if you want it); the admin's clerk control edits the legacy data instead.

**Public demo mode** (for the hosted demo only): `DEMO_PUBLIC=1 docker compose up --build` adds the
judge's guide at `/` ("Try Sahakari in 2 minutes", persona cards with the fictional phones and
PINs), a "DEMO · fictional data" banner, and a guarded `/admin` (toggles revert after 5 minutes,
**Reset demo**, enrollment off, clerk edits capped at ₹1,00,000, rate limits 60/120 per hour).

**Public link:** not deployed yet — the host is chosen after the build. The app is ready for any
single-container host: `Dockerfile.cloud` + `node scripts/start-all.js` (cloud and all three
bridges in one container, on `$PORT`). See [docs/DEPLOY.md](docs/DEPLOY.md).

`/test` (the build step 1 dev page) is hidden in the demo build and returns 404. To turn it on, run
`DEMO_TEST=1 docker compose up`.

**Port 8080 is published on `127.0.0.1` only** (`docker-compose.yml`: `"127.0.0.1:8080:8080"`).
The cloud listens on `0.0.0.0:8080` inside its container, but on the host only local clients
(and an SSH tunnel: `ssh -L 8080:localhost:8080 <server>`) can reach it. That is deliberate:
`/admin` has no login unless `ADMIN_PASSWORD` is set. To open it to your LAN, set `ADMIN_PASSWORD` and change the mapping to `"8080:8080"` — only on a
trusted network.

### Member app (demo flow)

1. Pick a society: **Society A** or **Society B**. The choice is remembered on this device, so
   the home-screen icon opens straight to login. Use "change society" to switch.
2. Enter the **phone number** on the keypad (tables below), e.g. **9847023310** (Saraswathi).
3. If the phone is **shared** (e.g. **9847012041**), pick who you are. Before the PIN the cards show
   only a **masked label** — first letter + ••last 4 of the membership number, e.g. *"ല… ••1001 /
   L… ••1001"* — so typing a number never reveals who is in the household. The full name appears
   after a successful PIN. A phone with one member goes straight to the PIN.
4. Enter **that member's** 4-digit PIN (A1001 = 4826). It is shown as ••••. Three wrong PINs lock
   **that member only** for 15 minutes — in the app *and* on the IVR; the other member on the same
   phone is not affected.
5. Tap **സംസാരിക്കൂ** and ask *"ലോണിൽ ഇനി എത്ര അടക്കണം?"* — the answer is shown in large
   Malayalam text with English beneath, spoken aloud, and badged **Live**. "Type instead" opens a
   text box.
6. **Conversation mode** ("Talk continuously", on by default): after the answer it asks
   *"വേറെ എന്തെങ്കിലും അറിയണോ?"* and listens again by itself. Follow-ups keep the topic
   (*"അത് എന്നാണ് അടക്കേണ്ടത്?"* → due date; *"palisha?"* → interest), two questions at once are
   answered together (*"loan balance-um adutha adavum"*), *"എന്തൊക്കെ ചോദിക്കാം?"* lists what she can
   ask, and *"മതി"* / *"that's all"* / *"बस"* ends it **and logs her out** ("For your safety, logged
   out"), back to the PIN step for that phone. So does **3 minutes with no question**. Two silences in a row, or a tap on the mic,
   also stop it; tapping the mic while it speaks interrupts (barge-in). The screen is a chat thread.

## What's new for the finale (v4, 0.4.0, 12 Dec)

- **Answer trace.** Every answer can show *How Sahakari answered*: heard → understood (keywords or the
  guarded AI fallback, confidence) → checked → asked (which allowlisted query, which source and bridge
  state) → source → composed → total ms. On `/phone` the same steps show as *Behind the call*. The trace
  holds no figures beyond the answer and is never logged.
- **Off-script coverage.** 200 utterances in Malayalam, Manglish, Hindi, Hinglish, Indian English and
  speech-recognition noise (`test/fixtures/offscript.json`): **200/200 = 100%** on keywords alone (target
  ≥ 95%), including the ones that must never give a balance. Three misses in a row escalate: retry +
  examples → what she can ask + type instead + office phone → pause the mic and offer the other language.
- **Boundaries.** Money movement, new loans, weather and gold rate get "I can only read your society's
  records" + the office phone, with no bridge call. Every call to an AI provider leaves through one gate,
  `cloud/outbound.js`, after Shadow Guard (a spoken PIN is blocked). Two products, one bridge: the
  Office desk's queries (`OFFICE_QUERY_TYPES`) are served only on the office PC; the member allowlist
  `QUERY_TYPES` did not grow.
- **Member app UX (v5, native Android look).** Loan journey (paid so far / left), "pay extra" with a
  ±₹500 stepper (an estimate, no money moves), the office pass with a running clock, hold-to-hear, a
  one-time voice guide, Quiet mode in the account sheet; checked at 360 px, 412 px and 200 % zoom.
- **Voice login.** Society, phone number and (on a shared phone) her name can be said; every match is
  read back and confirmed (yes / ശരി / हाँ or tap). The PIN stays on the keypad, with "never say your
  PIN aloud" written and spoken.
- **Voice admin.** `/admin` is now the society's clean client view (Overview, Notices, Members & phones,
  Settings; `DEMO_PUBLIC=1` keeps the old demo admin). A separate operator console `/operator`
  (`OPERATOR_PASSWORD_HASH`, own password) runs the demo scenes by voice or typing: "normal day",
  "power cut at Periyar", "Periyar on 4G", "status", "undo", "next judge" → "yes". `DEMO_MODE=finale`
  sets the finale defaults (60/120 questions per hour, 2-min PIN lock, 3-min idle logout).
- **Office desk on the office PC** (`http://127.0.0.1:7070/office`): ask the books, voice counter slip →
  day book → post in the accounts software → "in books" → a receipt message in that member's inbox;
  F2 turns the screen to the member; *What left the office* lists every frame that went to the cloud.
- **Speech (optional, key-gated).** Sarvam speech-to-text and text-to-speech behind `STT_PROVIDER` /
  `TTS_PROVIDER`; without a key the phone's own speech is used ("key not set").
- **Run anywhere.** `npm run demo:local` runs the whole public demo on a laptop without Docker.

## What's new in v3

- **AI intent fallback behind Shadow Guard (finale prompt L, optional, key-gated).** Keywords run
  first, always; only when they give no intent or a confidence below the "high" notch (0.67) does
  the cloud ask a model — Sarvam (`sarvam-105b`, thinking off, 1.5 s), then SubQ (`subq-savant-1.4`) if Sarvam errors
  or times out, 2.5 s in all, then the usual "say it again" flow. Never for END / "what can I ask",
  never for follow-ups or two-part questions. The model gets the **guarded transcript only** and must
  answer JSON `{intent, amount, confidence}`, validated hard (closed intent list, amount ≤ ₹10 lakh,
  never END); anything else is thrown away. Every byte for any AI provider (speech in, speech out,
  intent) leaves through one module, `cloud/outbound.js`, after **Shadow Guard**
  (`shared/shadowGuard.js`) — fixed rules, no AI decides, ported from Sha's Sentinel project with its
  test cases: her name and the society name, phone numbers, emails and UPI ids are masked; a spoken
  PIN, card, Aadhaar, account number, password or member number is **blocked** and nothing is sent
  ("Please don't say your PIN or card number out loud. I haven't sent it anywhere."). It fails
  closed. Spoken answers are de-identified before Sarvam TTS (`GUARD_TTS`). Admin shows "AI: Sarvam
  (guarded) · backup SubQ" or "AI: keywords only (key not set)"; `/api/admin/outbound` lists every
  call (kind, provider, size, what was masked by count, blocked rule, latency — never content). The
  answer trace shows the provider, its latency, the redaction count and "fell back to: …". Tests mock
  every provider.
- **Explanations and what-if, deterministic.** *"എന്റെ ലോൺ ബാക്കി എന്തുകൊണ്ട് കുറഞ്ഞു?"* → *"On
  30 November you paid ₹2,500, so your loan went from ₹50,000 to ₹47,500."* *"ആയിരം രൂപ കൂടുതൽ
  അടച്ചാൽ ലോൺ എപ്പോ തീരും?"* → the closing month with and without the extra, months saved and
  interest saved (rounded to ₹10), *"This is an estimate"*. Once-now or *"every month"*; guards for
  a payment that never clears the loan, amounts over ₹10 lakh, and no loan. These are **derived
  intents** (`EXPLAIN_CHANGE` ← `GET_RECENT_TXNS`, `WHAT_IF_EXTRA` ← `GET_LOAN`) computed in the
  cloud from an existing allowlisted query: the bridge allowlist did not grow, nothing changes, no
  money moves. The payoff maths is `n = ceil(-ln(1 - rP/E) / ln(1 + r))`, `r = rate / 1200`.
- **The society speaks first.** `/admin` → *Message members*: **Send due-date reminders** (the
  cloud asks each member's bridge `GET_NEXT_DUE`; members due within 10 days get *"{first name},
  your next instalment is due on {date}."* — first name and date only, never a balance) and
  **Notice to all members** (a plain textarea labelled *"Dictate with Wispr Flow, or type"*, 300
  characters). In the app a voice card *"📣 Message from your society"* plays it on tap; she can
  reply *"എത്ര?"* / *"कितना?"* and hears the instalment amount, fetched live. On the IVR, after the
  PIN: *"You have 1 message from your society. Press 1 to hear it."* Audit: channel `notice`,
  `SENT` (with a count) and `HEARD`, never the text.
- **Beyond Kerala: Society C, Uttar Pradesh, Hindi.** *Gomti Mahila Bachat Sahkari Samiti*
  (fictional), LITE, on the **same bridge code** as B with a different vendor's CSV export (Hindi
  column names, DD.MM.YYYY dates: `CSV_PROFILE=gomti`). Language is per society: answers carry
  `lang` + `textLocal` (`textMl` stays for Malayalam societies), `lang/hi.json` has the same
  keys as `ml.json`, recognition uses `hi-IN`, the IVR speaks Hindi, and `/admin` shows
  "Uttar Pradesh · हिन्दी".
- **Public-demo readiness** (`DEMO_PUBLIC=1`, `scripts/start-all.js`, `Dockerfile.cloud`,
  [docs/DEPLOY.md](docs/DEPLOY.md)). The live site, https://sahakari.toonkettle.tech, runs on a VPS with
  Coolify ([deploy/coolify/RUNBOOK.md](deploy/coolify/RUNBOOK.md)).
- **Sarvam speech in + out (optional, key-gated).** `STT_PROVIDER=sarvam` + `STT_API_KEY`: after
  login the app records a short clip (≤ 15 s, stops on 1.5 s of silence) and `POST /api/stt` sends it
  to Sarvam Saaras (8 s timeout, 1 MB cap, member session required). `TTS_PROVIDER=sarvam` (+
  `TTS_API_KEY`, or the same key): answers, app prompts and the `/phone` call are spoken by Sarvam
  Bulbul in the society's language through `POST /api/tts`; only fixed prompts are cached, never
  text with numbers. Speaking speed: slow (0.85) by default for Malayalam societies, normal
  otherwise; the member can change it. Without a key, or on any error or timeout, the phone's own
  speech recognition and voice are used, as before ("key not set"). Admin shows "Speech: Sarvam" or
  "Speech: browser (key not set)". `wispr` / `bhashini` remain slots only. Tests mock Sarvam.

### Identity and limits (both channels)

- **Phone = household, PIN = member.** `POST /api/login/phone` returns the members linked to a
  phone (`memberId`, name, `acctLast4`). An unknown number gets the same `200 { members: [] }`, and
  lookups are throttled (20 per 10 min per client). `POST /api/login/pin` checks the PIN against
  **that member only**, and only if she is linked to that phone.
- **Session.** Success sets an opaque random token (256 bits) in an `HttpOnly; SameSite=Strict`
  cookie (`Secure` behind HTTPS), held in a server-side map with a **5-minute idle expiry**
  (`SESSION_IDLE_MS`; short on purpose for shared family phones).
  `/api/ask` and `/api/query` return `401` without it, and take `societyId` / `memberId` **only
  from the session**; a `memberId` in the body is ignored. `POST /api/logout` ends it; a PIN lock
  or a re-enrollment ends all that member's sessions.
- **IVR.** No answer is reachable before a verified PIN: keys while ringing do nothing, on the
  picker they pick a member, during the PIN they are PIN digits.
- **Rate limits**, at one choke point (`answerQuery`), so app and IVR count together: **10/hour per
  member** and **20/hour per phone** (sliding window, in memory). Over the limit she hears
  *"ഈ മണിക്കൂറിൽ ചോദിക്കാവുന്ന ചോദ്യങ്ങളുടെ എണ്ണം കഴിഞ്ഞു…"* and the audit row has outcome
  `RATE_LIMITED`.
- **Masking.** Members are shown as name + `••last4` of the membership number (app, picker, admin);
  phones as `••last4` in the admin audit and events. Legacy SB / loan account numbers never leave
  the bridge. Audit rows hold `memberId` and `phone` as separate fields and no balances.
- **Enrollment** (`/admin` → *Enroll*, standing in for the office clerk): pick a member, enter a
  phone and her PIN. Refused if that PIN is already used by another member on that phone, or the
  phone already has 5 members. PINs are stored as scrypt hashes.

### IVR simulator (`/phone`) — feature phones, no app, no data

Works with no keys. Pick *"This phone belongs to…"*: the feature-phone members of both societies
(including each society's **shared family phone**) and one unregistered number.

1. Press **green** → *"Missed call sent… call cut"* (the member pays nothing).
2. ~2 s later the phone **rings** (the society calls back). Press green to answer.
3. Unregistered caller ID → *"ഈ നമ്പർ രജിസ്റ്റർ ചെയ്തിട്ടില്ല"* and the call ends.
4. Shared phone → *"ലക്ഷ്മി ആണെങ്കിൽ 1 അമർത്തുക. അമ്മിണി ആണെങ്കിൽ 2 അമർത്തുക."* Then the PIN of
   **that member** on the keypad (shown as ••••, never spoken). 3 wrong PINs lock her in both channels.
5. Menu: *"ലോൺ ബാക്കിക്ക് 1. സമ്പാദ്യത്തിന് 2. അടുത്ത അടവിന് 3. പലിശക്ക് 4. അവസാന ഇടപാടുകൾക്ക് 5."*
6. The answer is spoken (ml-IN speechSynthesis) and captioned on the phone screen; snapshot / cache
   answers include the freshness phrase (*"ഇന്ന് 5 മണിക്ക് അടച്ചപ്പോഴുള്ള കണക്ക്."*). STRICT society
   offline → office-hours message, then the menu again.
7. *"വീണ്ടും കേൾക്കാൻ 9. മെനുവിന് 0."* **Red** ends the call at any point.

The call is a server-side state machine (`cloud/ivr/session.js`, events `MISSED_CALL / ANSWER /
DTMF / HANGUP`); the page only draws the phone and speaks. Answers come only from `answerQuery(…,
channel: "ivr")`, so the IVR and the app always say the same figure. `POST /ivr/webhook` is a stub
for an Exotel-style provider: without `IVR_PROVIDER_KEY` it returns *"key not set"* and `/admin`
shows **IVR: simulator mode**.

Questions it understands (Malayalam script, Manglish or English): loan balance, savings,
next due date, interest rate, last transactions — e.g. *"എന്റെ സമ്പാദ്യം എത്ര"*, *"palisha ethra"*,
*"last date to pay"*. Anything unclear gets *"ഒന്നുകൂടി പറയാമോ?"* plus 3 tappable examples.
*"500 രൂപ അടക്കണം"* is recognised as a deposit but only acknowledged — no money moves.

**Voice notes.** The mic needs a secure context: `http://localhost` (e.g. through an SSH tunnel)
or HTTPS. Chrome on Android has the best Malayalam support (speech recognition `ml-IN`, and a
Malayalam text-to-speech voice). If the device has no Malayalam voice, the app speaks the English
line instead and says so; the Malayalam text is always on screen.

**Install to the home screen (PWA).** After the first answer the app shows a one-time hint.
Android Chrome: tap **Add** (or ⋮ → *Add to Home screen*). iPhone Safari: Share → *Add to Home
Screen*. The icon opens straight to login for the remembered society. The service worker caches
only the app shell — never `/api` answers, member data or WebSocket traffic.

For frontend work: `npm run dev:web` (Vite on :5173, proxies `/api` to the cloud on :8080).

## SocietyLedger (demo counter software)

`apps/ledger/` is **SocietyLedger**, a small, clearly fictional "core banking" app that the clerk uses
at the counter. It stands in for whatever vendor software a society already runs. It is our own
design, it does not copy any real product, and every screen carries a red banner: *DEMO — fictional
software, fictional society, fictional data*. Sahakari never writes to it. The bridge reads its
records read-only, the same way it would read a real vendor's database or export.

Screens: **Members** (search by member no., name or the last 4 digits of the phone; phones masked),
**Member page** (details and the last 10 transactions), **Counter entry** (a loan repayment or a
savings deposit dated today, then a printed-style receipt), and **Day close** (*Close day* blocks
entries until *Open day*).

| Mode | Service | What it owns | What the bridge reads |
|---|---|---|---|
| `sql` | `ledger-a` → http://localhost:7171 | Society A's `legacy-a.sqlite` (`MEMBER_MST`, `LOAN_LEDGER`, plus its own `SL_ENTRY` receipt book and `SL_META`) | `bridge-a` (STANDARD) reads the restricted views through its own read-only connection: a counter entry is the next live answer |
| `csv` | `ledger-b` → http://localhost:7172 | its own SQLite file | `members.csv` + `loans.csv` in the export folder, written on day close and after every entry (`LEDGER_EXPORT_ON_ENTRY=true`). Each file is written to `*.tmp` and then renamed, so `bridge-b` (LITE) never copies a half-written file |

In csv mode the column layout follows the bridge's CSV profile (`standard`, or `gomti` for the Hindi
vendor). If the export is changed outside the ledger (by the old admin control or by *Reset demo*),
the ledger re-imports it on the next page load. The ledger answers only to `localhost` /
`127.0.0.1` (and `LEDGER_ALLOWED_HOSTS`), and every form post needs a per-process token. It binds
to `127.0.0.1` outside Docker.

In `/admin`, a society with `SOCIETY_X_LEDGER_URL` set shows **open SocietyLedger ↗** instead of
the old *record a repayment* control. Set `ADMIN_CLERK_EDIT=1` to show both. The control's API and
`DEMO_CLERK` work as before. The hosted single-container demo (`start-all.js`) sets no ledger URLs,
so it is unchanged.

## Demo toggles (`/admin`)

Each society card shows its **tier badge** (LITE / STANDARD) and its bridge status: online or
offline, internet type, server power, last snapshot, and cache size. It also has query counts
by source (Live / Today's close / Cached / Offline) and by channel (app / IVR), plus "office
visits avoided". The controls are sent to the bridge as control messages over its existing
WebSocket.

| Control | What happens | Member hears / sees |
|---|---|---|
| **Mode** STRICT / RESILIENT | What the cloud does when the bridge is offline. STANDARD defaults to STRICT, LITE to RESILIENT. Switching to STRICT purges that society's cache. | — |
| **Server power → Off** on A (STANDARD) | The Bridge Box stays connected on its own UPS and answers from the summaries it held at closing time. | Badge **Today's close 5:00 pm**. Spoken answer ends "ഇന്ന് 5 മണിക്ക് അടച്ചപ്പോഴുള്ള കണക്ക്." |
| **Server power → Off** on B (LITE) | The office PC pushes a **final closing snapshot** to the cloud (savings, loan balance, next due only), then disconnects. The event log shows "final closing snapshot received: 10 members". | RESILIENT: badge **Cached · 2 min old**, answer ends "2 മിനിറ്റ് മുമ്പുള്ള കണക്ക്.". Interest and transactions get "available when the society system is online". STRICT: office-hours message. |
| **Internet → 4G** | About 300 ms is added to every answer. | Same answer, slightly slower. |
| **Internet → Offline** | The bridge drops its data link and keeps retrying (the retry count is shown). | STRICT: "society system offline, office hours 10am–5pm". RESILIENT: cached figures for members asked about before. |
| **Counter clerk: open SocietyLedger ↗** (compose) | The clerk posts a repayment in SocietyLedger: a `LOAN_LEDGER` row in A's DB, or a new B export after the entry. | Ask again: the new figure, Live. |
| **Counter clerk: record a repayment** (no ledger linked, or `ADMIN_CLERK_EDIT=1`) | Writes **directly to the legacy store** through the bridge: a `LOAN_LEDGER` row in A's SQLite DB, or a row appended to B's **original** export `loans.csv`, which the bridge then re-copies. Refused while server power is off. | Ask again: the new figure, Live. |

**Cloud cache (RESILIENT only).** It holds only `savings`, `loanOutstanding` and `nextDue`, plus
`asOf`, per member. Each entry is encrypted with AES-256-GCM, using a key from `CACHE_KEY` (a
dev default is used if unset) and bound to the society and member. Entries expire 24 h after
the figures' `asOf`. The cache is filled by the LITE final snapshot, and by live answers for
RESILIENT tenants. STRICT tenants keep nothing in the cloud.

**Simulation link.** When a bridge is simulated as disconnected (LITE PC off, or internet
offline), it holds a control-only link so that `/admin` can switch it back on. The cloud counts
the society as **offline**, and no query is ever sent over that link.

### Finale demo script (three screens, ≤ 3 min)

Full click order and fallbacks: [docs/finale/THREE-SCREEN-DEMO.md](docs/finale/THREE-SCREEN-DEMO.md) and
[docs/FINALE-RUNBOOK.md](docs/FINALE-RUNBOOK.md). Society B is a real Windows VM (the office PC) paired to
the VPS; A and C are simulated.

1. **Phone (Ramya, Society B):** `9846112233` → *രമ്യ ••2002* → PIN `5290` → *"ലോണിൽ ഇനി എത്ര അടക്കണം?"* →
   **Live**, spoken. Tap *How Sahakari answered* to show the trace.
2. **Office PC:** `http://127.0.0.1:7070/office` → Bindu, PIN `2580` → *"who is overdue"*, *"Janaki loan
   balance"* → F2 shows the member view (Esc back).
3. **Office PC:** counter slip *"Ramya, loan repayment, two thousand, cash"* → Save to day book → Checked →
   Print list for keying → post it in SocietyLedger → the day book marks it **in books** (≤ 15 s).
4. **Phone:** Ramya's inbox has *"your payment is in the books"*; she asks again → the new figure, **Live**.
5. **Office PC:** *What left the office* — only hello, status and that one receipt frame went to the cloud.
6. **Break it:** VM network off → Society B **offline** in `/admin` → the phone answers from **Cached** with
   its age; an out-of-scope question ("withdraw 2000") → "I can only read your society's records".
7. **Laptop `/admin`:** queries by source and channel, audit rows with no balances.

### Public demo script (`npm run demo:local`, ≤ 3 min)

1. **Society A**, Lakshmi (phone 9847012041 → *ലക്ഷ്മി ••1001* → PIN 4826). She says *"ലോണിൽ ഇനി
   എത്ര അടക്കണം?"* → Live answer, spoken. Without a tap it asks *"വേറെ എന്തെങ്കിലും അറിയണോ?"*; she
   says *"അത് എന്നാണ് അടക്കേണ്ടത്?"* → due date.
2. *"ആയിരം രൂപ കൂടുതൽ അടച്ചാൽ ലോൺ എപ്പോ തീരും?"* → payoff month, months saved, "this is an
   estimate". *"മതി"* → closing line, it stops listening and logs her out ("For your safety, logged
   out"); for step 3 she enters her PIN again.
3. **/admin**: the counter clerk records a repayment for Lakshmi ••1001 in the legacy DB. She asks
   *"എന്റെ ലോൺ ബാക്കി എന്തുകൊണ്ട് കുറഞ്ഞു?"* → *"You paid ₹X on {today}…"*.
4. **/admin, Society B**: the Secretary **dictates a notice with Wispr Flow** and sends due-date
   reminders. Ramya (phone 9846112233 → *രമ്യ ••2002* → PIN 5290) opens the app → voice card →
   *"എത്ര?"* → instalment amount.
5. **Society C, Uttar Pradesh**: Pooja (phone 9415000101 → *पूजा ••3002* → PIN 6148) asks *"मेरा
   लोन कितना बाकी है?"* → Hindi answer, then *"और अगली किस्त कब है?"* → due date.
6. **/phone**, Society C's shared feature phone: missed call → Hindi menu → picks Kamla Devi (1)
   → PIN 2719 → press 1 → her loan balance in Hindi.
7. **/admin**: queries by channel (app / IVR / notices) and office visits avoided.

The v2 offline story still works for the video: A server power **Off** → *Today's close*; B power
**Off** → final snapshot → *Cached · n min old*.

> `/admin` needs `ADMIN_PASSWORD` when it is set (basic auth). In `DEMO_PUBLIC=1` it is open on purpose (judges need the
> toggles) but guarded: enrollment off, toggles revert after 5 minutes, Reset demo, capped edits.

## Privacy

**What leaves the society office:** only the single figure she asked for (or the few fields of one
answer), computed by the bridge from the society's records and sent in transit over the bridge's
outbound WebSocket to the cloud and on to her phone. **What doesn't:** ledgers, account numbers
(masked to the last 4), PINs (only scrypt hashes, in the cloud's memory), and balances in logs —
audit rows hold who/what/when/where-from, never figures. RESILIENT societies keep at most savings,
loan balance and next due date per member in an AES-256-GCM cache for 24 h; STRICT societies keep
nothing.

**In the app**
- **Masked picker.** Before a PIN login the household picker shows only a masked label (first
  letter + ••last 4). The full name appears only after the PIN. The IVR picker still says names,
  because the IVR calls back the registered phone itself.
- **Quiet mode** (🔇 ശബ്ദമില്ലാതെ / चुपचाप / Quiet), remembered on the device: answers are shown, not
  spoken; the mic still works. A one-time tip says "In a crowd? Turn on Quiet mode."
- **Short sessions.** Saying "മതി" / "बस" / "that's all", or 3 minutes with no question, logs out
  ("For your safety, logged out"). The server's idle timeout is 5 minutes (`SESSION_IDLE_MS`).
- **Speech notice.** Before the mic is first used on a device: "Your question is turned into text by your browser's speech service. Your account details are never sent to it." — with
  **OK** and **Type instead**.
- Reminders to a phone say first name + due date only, never a balance.
- **Voice provider (only when `STT_PROVIDER=sarvam` / `TTS_PROVIDER=sarvam` are set).** Voice clips are sent to Sarvam AI for transcription and are not stored by Sahakari; account numbers never are.
  Answer text is sent to Sarvam to be spoken; the key stays on the server; logs keep provider,
  duration, latency and outcome only. The speech notice then names Sarvam.
- **Shadow Guard decides what may leave.** Every call to an AI provider (speech in, speech out, the
  intent fallback) goes through one module, `cloud/outbound.js`, and passes Shadow Guard first:
  fixed rules, no AI decides. Speech-to-text gets the audio and a language code only — no member
  number, phone or session. The intent model gets her words with her name, the society name, phone
  numbers, emails and UPI ids replaced by placeholders; if she says a PIN, card, Aadhaar or account
  number aloud, nothing is sent and she is told so. Spoken answers are de-identified first
  (`GUARD_TTS=deidentified`, the default: her name, the society name and account digits removed;
  amounts and dates stay, since without a name they belong to no one) — or `browser` (answers with
  figures spoken by the phone itself) or `full`. If the Guard itself fails, nothing is sent. Provider
  addresses are fixed in code, so configuration cannot redirect a key. Pattern rules limit accidents;
  they do not make a cloud provider private, which is why records never go to it at all.

**Admin and logs**
- `ADMIN_PASSWORD`: when set, `/admin` and `/api/admin/*` require it (HTTP basic auth, any user
  name). When it is not set (and not in the public demo), port 8080 stays bound to localhost and the
  cloud logs a warning. In `DEMO_PUBLIC=1` the admin stays open on purpose, with the protections
  described above (auto-revert, Reset demo, no enrollment, capped edits).
- `AUDIT_RETENTION_DAYS` (default **90**): older audit rows are purged hourly. The log is also
  capped at 5,000 rows and lives in memory.
- The notice composer reminds staff: "Don't dictate balances or account numbers. Reminders are
  created automatically."

**Third parties and what each receives**

| Third party | Receives | Never receives |
|---|---|---|
| The browser's speech service (e.g. Google, for Chrome's Web Speech API) | Her **voice** while the mic is on, and returns the text; the browser's own voice reads the answer aloud on the device | Account details, PINs, balances (the answer is computed and spoken without it) |
| **Wispr Flow** (society staff only, the desktop app on their own computer) | What staff dictate into the `/admin` notice box or the Office desk voice bar; Flow transcribes it in Wispr's own cloud and types the text into the field | Member data: members never use it; the app has no Wispr integration and calls no Wispr API |
| **WhatsApp / Meta** (later, not built) | Would receive the messages sent on that channel | — not used today |
| **Sarvam AI** (only with a Sarvam key) | Her voice clip + a language code (speech-to-text); de-identified answer text (speech); her question with names, phone numbers and other private values masked (intent fallback) | Records, balances from the books, member number, phone, session, her name; any PIN or card number (blocked) |
| **SubQ** (only with `SUBQ_API_KEY`, backup for the intent fallback) | The same masked question, when Sarvam fails or is slow | Same as Sarvam |

## Risks and how we handle them

Open technical issues from the 13 Dec code check are tracked in
[docs/KNOWN-ISSUES.md](docs/KNOWN-ISSUES.md), to be fixed before a pilot.

| Risk | How we handle it |
|---|---|
| Speech accuracy in dialects | Keyword tables cover Malayalam, Manglish, Hindi, Hinglish and recognition noise (200-phrase corpus, 100%); every login match is read back; misses get examples, "type instead" and the office phone; the IVR keypad never depends on speech. |
| Vendor / software access | The bridge reads only what the society already has (a read-only SQL view or the nightly CSV export), never writes to vendor ledgers; one adapter per vendor format; no real vendor is linked yet (SocietyLedger is a fictional stand-in). |
| Telecom cost of the IVR | The member only gives a missed call (free to her); the society pays for one short callback with one answer; the IVR is a simulator today and the per-call cost is to be measured with a provider before a pilot. |
| Consent and DPDP | Enrollment and PIN at the office with the member present; the cloud keeps at most 3 fields per member, encrypted, 24 h, RESILIENT only; audit rows without balances, 90-day retention; Shadow Guard on every AI call. A DPDP review is due before real member data is used. |
| Society adoption speed | LITE needs no new hardware (a service on the existing office PC); the Office desk helps the clerk from day one; start with one society, STRICT mode if the board wants nothing in the cloud. |
| Single-developer risk | Design pack with ADRs, runbooks, 584 automated tests, `docker compose up` with no keys; a second maintainer is the first hire. |

## Known limitations

This is a prototype of one core flow, not a product. Code-check findings still open, and the fixes
already made, are listed in [docs/KNOWN-ISSUES.md](docs/KNOWN-ISSUES.md).

- **`/admin` has no login unless `ADMIN_PASSWORD` is set** (HTTP basic auth). Without it, port 8080 is published on `127.0.0.1` only
  and the cloud logs a warning. No user accounts or roles.
- **IVR is simulator-only.** `/phone` simulates the missed call, the callback and the keypad in the
  browser. `POST /ivr/webhook` is a stub: it returns "key not set", and it is not wired to a real
  provider even when `IVR_PROVIDER_KEY` is set.
- **Keyword intent first; the AI fallback is key-gated.** Without a Sarvam/SubQ key it is keyword
  intent only. The model never sees the conversation, so follow-ups ("ethra?") use the last topic
  from the keyword path, never balances. The Sarvam chat model id (`SARVAM_LLM_MODEL`, default
  `sarvam-105b`) and the SubQ request shape were not checked against a live key in this build.
- **What-if is an estimate.** It assumes the current rate and EMI and monthly reducing balance;
  the society's own schedule may differ by a month.
- **Spoken amounts** are sent to the device voice as digits in Indian grouping (₹1,20,000). Not yet
  checked on a real Android phone in this version; if a voice garbles them, an `amountWords` helper
  for the spoken text (screen keeps digits) is the planned fix.
- **Notices and reminders** live in cloud memory (7-day TTL) and are wiped on restart. No real
  SMS/WhatsApp push.
- **Deposit is acknowledged only.** There is no read-back, no "ശരി" confirmation and no payment
  link. No money moves.
- **No super-admin "onboard society" form, and no voice-in on IVR calls.** Societies A, B and C are
  configured through env and `docker-compose.yml`.
- **Phone lookup shows names for registered numbers.** Production would add an SMS OTP before the
  member picker.
- **In-memory state.** Sessions, PIN locks, rate limits, enrollments, the audit log and the cloud
  cache are all lost on `docker compose restart cloud`.
- **Voice depends on the browser.** Malayalam speech recognition and a Malayalam voice are best on
  Chrome for Android. Desktop Chrome usually has a Hindi voice but often no Malayalam voice: the
  app then speaks the English line and says so, while the Malayalam text stays on screen. Other
  browsers may fall back to `en-IN`. No server-side TTS yet.

## Test

```sh
npm install
npm run test:all               # builds web/, then Node's built-in test runner (no GUI/browser)
```

Current count: **518 tests, all green** (`npm run test:all`, about 1 minute on a laptop). The off-script
sweep prints its score in the run: `[offscript] 200/200 = 100.0%` (target ≥ 95%). No test calls a real
network service: Sarvam, SubQ and the IVR provider are mocked.

**Test logins at a glance** (all fictional; full tables in [Test members](#test-members)):

| Where | Who | Phone | PIN |
|---|---|---|---|
| Member app, Society A | Lakshmi (*ല… ••1001*), shares the phone with Ammini (1357) | 9847012041 | 4826 |
| Member app, Society B | Ramya (*ര… ••2002*), shares the phone with Janaki | 9846112233 | 5290 |
| `/phone`, Society B | Janaki (press 1 in the picker), feature phone | 9846112233 | 3817 |
| Member app, Society C | Pooja (*पू… ••3002*), shares the phone with Kamla Devi | 9415000101 | 6148 |
| `/phone`, Society C | Kamla Devi (press 1), feature phone | 9415000101 | 2719 |
| Member app, Society D (English) | Priya (*P… ••4002*), shares the phone with Mary | 9845000401 | 6083 |
| `/phone`, Society D (English) | Mary (press 1), feature phone | 9845000401 | 4127 |
| Office desk, Society B office PC (`127.0.0.1:7070/office`) | Bindu · Clerk | — | 2580 |
| Office desk, Society B office PC | Mercy · Secretary (approves the day book) | — | 1470 |

`/admin` and `/operator` passwords are not in this repo: they are set as `ADMIN_PASSWORD_HASH` /
`OPERATOR_PASSWORD_HASH` on the server (open in `DEMO_PUBLIC=1`).

Covers: a 40-phrase keyword-intent table (needs ≥ 27 correct), a service-worker test that runs
`web/public/sw.js` in a sandbox and checks `/api` and WebSocket traffic is never intercepted or
cached, manifest/icon validity, the CSV adapter (parsing, mapping, copy-only reads, keeping the last good
copy), and HTTP end-to-end tests through real bridges for both societies (routing by `societyId`,
rejecting unknown societies and wrong pairing tokens). Step 4 tests cover:
- STANDARD power off → snapshot answers.
- LITE power off → final snapshot → cache answers.
- STRICT offline message.
- Cache TTL expiry on a fake clock.
- Cache encryption and tamper checks.
- RESILIENT cache use and the purge on switching to STRICT.
- 4G latency.
- Legacy edits through the bridge changing the next live answer.
- Admin counts, and an audit log with no balances.

Step 5 (IVR) tests run the call state machine on fake timers and the `/phone` API through real
bridges: unregistered caller, member picker on shared phones, wrong PIN ×3 → locked in the IVR
**and** the app (both directions), press 1 → the same loan figure as the app's `answerQuery`,
STANDARD power off → snapshot freshness phrase, LITE offline + STRICT → office-hours message,
9 repeat / 0 menu / HANGUP from every state, audit rows with channel `ivr` and no amounts, and
the `/ivr/webhook` "key not set" stub.

Step 6 (identity) tests, through real bridges on a fake clock: `/api/ask` / `/api/query` without a
session → 401; with A1001's session, a body asking for another member still answers for A1001;
the picker lists both members only for shared phones, an unknown phone gets the same shape;
3 wrong PINs in the app lock that member on the IVR too (and end her session) while the other
member on the phone is fine; DTMF "1" before the PIN never reaches `answerQuery`; the 11th query
in an hour (app + IVR together) and the 21st on a shared phone are `RATE_LIMITED`; session expiry
after 5 idle minutes; no legacy account number in any API response and a masked admin audit;
enrollment rejecting a duplicate PIN on a phone and a 6th member.

v3 tests: follow-up resolution (context lifts confidence by at most one notch), compound
questions, END and HELP in Malayalam, Manglish, English and Hindi; the hands-free loop rules; a
multi-turn e2e (loan → due date → "ethra?" from context → END); payoff maths against hand-worked
numbers (never clears, one-time, monthly extra, interest saved); explain after a clerk edit;
Society C (seed, vendor CSV profile, Hindi answers and follow-up, Hindi IVR with the shared phone,
language-file key parity); reminders with no balance fields, a session-scoped inbox, notices over
300 characters rejected, the IVR message prompt; `DEMO_PUBLIC` (personas only in public mode,
enrollment off, capped edits, 5-minute revert on fake timers, Reset demo re-seeding through real
bridges); the start-all service list; the STT "key not set" slot.

## Two products, one bridge

**Member answers go out. Office data never leaves the office.**

The same read-only bridge serves two products:

- **Sahakari for members** (cloud): app, missed-call IVR and notices. Each answer is one member's own figures, through
  the member allowlist `QUERY_TYPES` (unchanged).
- **Sahakari Office desk** (on the office PC): `http://127.0.0.1:7070/office`, served by the bridge console. The clerk
  can ask the books, take a counter slip by voice, keep the day book, turn the screen to the member, and see
  "What left the office". Office questions use a separate allowlist, `OFFICE_QUERY_TYPES` (`MEMBER_LOOKUP,
  MEMBER_SUMMARY, COLLECTIONS_TODAY, OVERDUE_LIST, DUES_NEXT_DAYS, MEMBER_LAST_TXNS`, in `shared/officeProtocol.js`).
  The bridge refuses these on the cloud link (`OFFICE_QUERY_LOCAL_ONLY`). Nothing from the desk goes over the cloud
  socket. The one exception is a matched counter slip: the bridge sends `{ memberId, amount, receiptNo }` so that
  member alone gets "your payment is in the books".

| ID | Boundary | Crosses it | Never crosses it |
|---|---|---|---|
| B1 | Member device ↔ Cloud | transcript, intent, her answer text + numbers for that intent | other members' data, PINs in clear |
| B2 | Cloud ↔ Bridge | one allowlisted member query + its answer; control messages; receipt-ready for one matched slip | society-wide lists, office queries, free-form SQL |
| B3 | Office desk ↔ Bridge (same PC) | office allowlisted queries, slips | anything to the cloud |
| B4 | Bridge ↔ Accounts software | read-only view / copy of the nightly export | writes (except the demo SocietyLedger import) |

Full table with B5 (AI services) and B6 (operator): `docs/design/02-architecture-security.md`.

**Office test login** (fictional, demo only): Bindu · Clerk, PIN `2580`; Mercy · Secretary, PIN `1470`. The Secretary
approves the day's day book. Staff PINs are hashed on the office PC; 3 wrong tries lock for 5 minutes; the desk locks
after 5 minutes idle.

**Try it on this machine:** `npm run build:web`, stop the docker `bridge-b`, then `npm run office:dev` and open
`http://127.0.0.1:7070/office`. This runs Society B's office PC against a copy of its demo export, linked to the
local cloud. The Windows installer ships the same desk in `{app}\office`.

## How it fits together

```
                                                  ┌── bridge-a (STANDARD, Bridge Box) ──read-only views──▶ legacy-a.sqlite
browser ──HTTP──▶ cloud (Express, :8080) ◀──WS────┤
                  routes by societyId             ├── bridge-b (LITE, office PC) ──parses its own COPY──▶ export/members.csv
                  answerQuery() + /lang           │                                                        export/loans.csv
                                                  └── bridge-c (LITE, Uttar Pradesh, CSV_PROFILE=gomti) ──▶ Hindi-vendor export
```

Bridges connect **outbound** to the cloud and pair with a per-society token. The cloud sends each
query only to the bridge of that society; a bridge cannot pair as another society, and an
unknown `societyId` gets `404` before anything is routed.

- `shared/protocol.js` — allowlist (`GET_SAVINGS, GET_LOAN, GET_NEXT_DUE, GET_INTEREST, GET_RECENT_TXNS`), MemberSummary validator, WS messages.
- `bridge/` — same code for both tiers (`BRIDGE_TIER`), data source picked by `BRIDGE_ADAPTER`.
  - `adapters/sqlView.js` (Society A) reads only the views `V_MEMBER_SUMMARY` / `V_LOAN_TXNS` with fixed prepared statements.
  - `adapters/csvExport.js` (Society B) copies `members.csv` + `loans.csv` from the export folder into
    its own folder on startup and every `EXPORT_COPY_INTERVAL_MS` (default 15 s; this simulates the nightly
    export). It parses **only the copy**, never the originals. If a copy fails, it keeps the last good copy.
    `asOf` is the time of the copy.
- `cloud/answerQuery.js` — channel-agnostic core used by the app and the IVR: live / snapshot / cache / offline, freshness phrase, in the society's language (`lang`, `textLocal`). Accepts the derived intents. Audit rows carry no balances.
- `cloud/derived.js` — explanations and what-if maths (pure functions). `cloud/notices.js` — reminders and notices. `cloud/demo.js` — `DEMO_PUBLIC` guide data, auto-revert and Reset demo. `cloud/stt.js` — speech-to-text provider slot.
- `bridge/adapters/csvProfiles.js` — vendor column profiles (`standard`, `gomti`).
- `scripts/start-all.js` — one container: cloud + bridges a/b/c (`Dockerfile.cloud`).
- `cloud/identity.js` — `phone_links` (phone → members, scrypt PIN hashes, per-member lock shared by both channels), enrollment, masking.
- `cloud/sessions.js` — app sessions (opaque token → member, 30 min idle). `cloud/rateLimit.js` — 10/member + 20/phone per hour.
- `cloud/ivr/session.js` — one IVR call as a pure state machine; `cloud/ivr/routes.js` — `/api/ivr/sim/*` for `/phone`, `/ivr/webhook` stub.
- `cloud/cache.js` — minimal encrypted cloud cache (AES-256-GCM, 24 h TTL). `cloud/admin.js` — `/api/admin/*`.
- `bridge/clerk.js` — demo-only counter clerk (`DEMO_CLERK=1`): the only code that writes to legacy data, kept apart from the read-only adapters.
- `shared/intent.js` — `keywordIntent()` (Malayalam stems, Manglish, English, Hindi Devanagari and
  Hinglish), `keywordIntents()` (compound questions), `resolveWithContext()` (follow-ups). `POST
  /api/ask` sends only the transcript (and the last topic) through it, then calls `answerQuery()`.
- `web/` — React + Vite member app, built into `web/dist` and served by the cloud. `web/public/sw.js`
  is the app-shell service worker; icons come from `npm run icons` (pure Node, no image libraries).
- `lang/ml.json`, `lang/hi.json`, `lang/en.json` — every answer template and UI string (same keys in all three).
- `seed/` — fictional members. On first start the bridges create Society A's demo DB and the B and C demo exports.

## Built with Wispr Flow

We built Sahakari hands-free with [Wispr Flow](https://wisprflow.ai), as the hackathon asks.
- Build prompts for the coding agent were dictated with Flow, often in Manglish, straight into the
  editor and terminal.
- The Malayalam and Hindi answer templates in `/lang` were drafted by voice and then checked.
- In the product, the Secretary's **Notice to all members** box on `/admin` is designed for Flow
  dictation ("Dictate with Wispr Flow, or type"), and so is the voice bar of the Office desk on the
  society's PC. Flow types into any text field, so there is no integration code and no Wispr API
  call; the dictated text is transcribed in Wispr's cloud, and member data never goes to Wispr.

## Next

- **WhatsApp channel** next to the app and the IVR, reusing `answerQuery()`.
- **Wispr Flow API as a speech provider** behind `POST /api/stt` (`STT_PROVIDER=wispr`), once
  official API access is approved — not done. (Sarvam is done, above.)
- **More languages** (Tamil, Kannada, Marathi): one `lang/*.json` + a keyword set each.
- SMS OTP before the member picker; real
  IVR provider.

## Test members

All data is fictional. Log in with the **phone**; the picker shows each member as name ••last4 of
her member number. **PIN** is the PIN each member set at the office, used by the app login
and the IVR. The cloud stores only its scrypt hash; it is never written into the legacy DB or the
CSV export. A locked member unlocks after 15 minutes (or restart the cloud: `docker compose
restart cloud`). In each society, one phone is shared by a mother-in-law and her
daughter-in-law, who have different PINs.

### Society A — നിള വനിതാ സഹകരണ സംഘം (STANDARD, Bridge Box, legacy SQL DB)

Shared family phone: **9847012041** (A1001 + A1002). Feature-phone members: A1002, A1006, A1009.

| Member | Picker shows | Name | Phone | PIN | Loan outstanding | Savings | Notes |
|---|---|---|---|---|---|---|---|
| A1001 | ••1001 | ലക്ഷ്മി Lakshmi | 9847012041 | 4826 | ₹50,000 | ₹18,500 | shares phone with A1002 (her mother-in-law) |
| A1002 | ••1002 | അമ്മിണി Ammini | 9847012041 | 1357 | ₹24,000 | ₹32,000 | shares phone with A1001 (her daughter-in-law), **feature phone** |
| A1003 | ••1003 | സരസ്വതി Saraswathi | 9847023310 | 7314 | ₹88,000 | ₹7,400 |  |
| A1004 | ••1004 | ഫാത്തിമ Fathima | 9847034425 | 6093 | ₹32,000 | ₹25,600 |  |
| A1005 | ••1005 | മേരി Mary | 9847045536 | 3742 | ₹18,000 | ₹2,350 |  |
| A1006 | ••1006 | ശാന്ത Shantha | 9847056647 | 8251 | ₹70,000 | ₹39,800 | **feature phone** |
| A1007 | ••1007 | സുലോചന Sulochana | 9847067758 | 5168 | ₹42,000 | ₹12,100 |  |
| A1008 | ••1008 | റസിയ Rasiya | 9847078869 | 9407 | ₹10,000 | ₹5,600 |  |
| A1009 | ••1009 | ഗീത Geetha | 9847089970 | 2735 | ₹90,000 | ₹21,000 | **feature phone** |
| A1010 | ••1010 | ബിന്ദു Bindu | 9847090081 | 6619 | ₹55,000 | ₹9,900 |  |

### Society B — പെരിയാർ മഹിളാ സഹകരണ സംഘം (LITE, office PC, nightly CSV export)

Shared family phone: **9846112233** (B2001 + B2002). Feature-phone members: B2001, B2005, B2007.

| Member | Picker shows | Name | Phone | PIN | Loan outstanding | Savings | Notes |
|---|---|---|---|---|---|---|---|
| B2001 | ••2001 | ജാനകി Janaki | 9846112233 | 3817 | ₹37,000 | ₹27,500 | shares phone with B2002 (her daughter-in-law), **feature phone** |
| B2002 | ••2002 | രമ്യ Ramya | 9846112233 | 5290 | ₹65,000 | ₹6,200 | shares phone with B2001 (her mother-in-law) |
| B2003 | ••2003 | സുമതി Sumathi | 9846223344 | 1468 | ₹24,000 | ₹14,300 |  |
| B2004 | ••2004 | ആയിഷ Ayisha | 9846334455 | 7702 | ₹98,000 | ₹3,100 |  |
| B2005 | ••2005 | ലീല Leela | 9846445566 | 2604 | ₹16,000 | ₹38,900 | **feature phone** |
| B2006 | ••2006 | ഷീബ Sheeba | 9846556677 | 6135 | ₹48,000 | ₹9,750 |  |
| B2007 | ••2007 | ഓമന Omana | 9846667788 | 4459 | ₹20,000 | ₹21,400 | **feature phone** |
| B2008 | ••2008 | ഷൈനി Shiny | 9846778899 | 8023 | ₹76,000 | ₹16,800 |  |
| B2009 | ••2009 | സൗമ്യ Soumya | 9846889900 | 3376 | ₹10,000 | ₹2,450 |  |
| B2010 | ••2010 | ഖദീജ Khadeeja | 9846990011 | 9148 | ₹56,000 | ₹33,300 |  |

To simulate the clerk recording a repayment in Society B's office software, append a row to the original export.
The bridge picks it up at its next copy (≤ 15 s):

```sh
docker compose exec bridge-b sh -c 'printf "B2001,MSL/2001,20-11-2026,EMI recd,0.00,2000.00\r\n" >> /data/export/loans.csv'
```

### Society C — गोमती महिला बचत सहकारी समिति (Uttar Pradesh, Hindi, LITE, nightly CSV export)

**Fictional** society, members, phone numbers and PINs. Same bridge code as Society B; a different
vendor's export (Hindi column names such as `SADASYA_KOD`, `BACHAT_SHESH`, `NAAM`/`JAMA`, dates
DD.MM.YYYY), read through `CSV_PROFILE=gomti`. Answers, speech and the IVR are in Hindi.

Shared family phone: **9415000101** (C3001 + C3002). Feature-phone members: C3001, C3005, C3007.

| Member | Picker shows | Name | Phone | PIN | Loan outstanding | Savings | Notes |
|---|---|---|---|---|---|---|---|
| C3001 | ••3001 | कमला देवी Kamla Devi | 9415000101 | 2719 | ₹32,000 | ₹12,400 | shares phone with C3002 (her daughter-in-law), **feature phone** |
| C3002 | ••3002 | पूजा Pooja | 9415000101 | 6148 | ₹50,000 | ₹5,600 | shares phone with C3001 (her mother-in-law) |
| C3003 | ••3003 | सुनीता Sunita | 9415000102 | 3052 | ₹24,000 | ₹21,300 |  |
| C3004 | ••3004 | गीता Geeta | 9415000103 | 8461 | ₹78,000 | ₹3,800 |  |
| C3005 | ••3005 | रेखा Rekha | 9415000104 | 1937 | ₹14,000 | ₹36,200 | **feature phone** |
| C3006 | ••3006 | सरिता Sarita | 9415000105 | 5524 | ₹44,000 | ₹9,100 |  |
| C3007 | ••3007 | मीना Meena | 9415000106 | 7380 | ₹20,000 | ₹18,700 | **feature phone** |
| C3008 | ••3008 | अनीता Anita | 9415000107 | 4605 | ₹68,000 | ₹14,500 |  |
| C3009 | ••3009 | शबनम Shabnam | 9415000108 | 3291 | ₹11,000 | ₹2,300 |  |
| C3010 | ••3010 | उर्मिला Urmila | 9415000109 | 9813 | ₹60,000 | ₹31,000 |  |

### Society D — Cauvery Women’s Co-operative Credit Society (Bengaluru, English, LITE, nightly CSV export)

**Fictional** society, members, phone numbers and PINs. Everything is in English (answers, voice, the
IVR) for judges and members who prefer English. Same bridge code and export format as Society B.
Start it in the container with `DEMO_SOCIETIES=A,C,D` (or `true`).

Shared family phone: **9845000401** (D4001 + D4002). Feature-phone members: D4001, D4006.

| Member | Picker shows | Name | Phone | PIN | Loan outstanding | Savings | Notes |
|---|---|---|---|---|---|---|---|
| D4001 | ••4001 | Mary | 9845000401 | 4127 | ₹40,000 | ₹18,400 | shares phone with D4002 (her daughter), **feature phone** |
| D4002 | ••4002 | Priya | 9845000401 | 6083 | ₹68,000 | ₹7,200 | shares phone with D4001 |
| D4003 | ••4003 | Asha | 9845000402 | 3591 | ₹32,000 | ₹25,600 |  |
| D4004 | ••4004 | Farida | 9845000403 | 8246 | ₹84,000 | ₹4,100 |  |
| D4005 | ••4005 | Lalitha | 9845000404 | 1758 | ₹24,000 | ₹31,200 |  |
| D4006 | ••4006 | Grace | 9845000405 | 5392 | ₹50,000 | ₹9,800 | **feature phone** |
| D4007 | ••4007 | Nandini | 9845000406 | 7614 | ₹30,000 | ₹15,500 |  |
| D4008 | ••4008 | Shirin | 9845000407 | 4970 | ₹58,000 | ₹12,000 |  |

### Office desk staff (Society B office PC)

Fictional, demo only. Staff PINs are set in the bridge console and kept as scrypt hashes on the office PC;
3 wrong tries lock for 5 minutes; the desk locks after 5 minutes idle.

| Staff | Role | PIN | Can |
|---|---|---|---|
| Bindu | Clerk | 2580 | ask the books, counter slips, day book, turn the screen to the member |
| Mercy | Secretary | 1470 | all of the above + approve the day's day book |

Enrollments made in `/admin` live in the cloud's memory: `docker compose restart cloud` goes back
to the seed links above. Reset the demo data: `docker compose down -v && docker compose up`.
