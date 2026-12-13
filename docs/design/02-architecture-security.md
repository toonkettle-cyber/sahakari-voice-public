# 02 · Architecture and security

## Components
```
  MEMBER PHONE (PWA / feature phone)                       SOCIETY OFFICE (trust zone: society)
  ┌──────────────────────┐   HTTPS     ┌───────────────┐   wss (outbound   ┌────────────────────────────────────┐
  │ Members app / IVR    │ ──────────▶ │ Sahakari Cloud │ ◀──────────────── │ Bridge (office PC = LITE,          │
  └──────────────────────┘             │ (VPS, Mumbai)  │   from office)    │         Bridge Box = STANDARD)     │
                                       │ - auth, PINs   │                   │  ├─ member adapter (QUERY_TYPES)   │
                                       │ - answerQuery  │                   │  ├─ office desk  127.0.0.1:7070    │
                                       │ - audit (no ₹) │                   │  │   (OFFICE_QUERY_TYPES, local)   │
                                       │ - cache (opt.) │                   │  └─ read-only view / CSV copy      │
                                       └───────────────┘                   │ Accounts software (system of record)│
                                                                           └────────────────────────────────────┘
```
- The cloud never connects into the office. The bridge dials out over wss with a per-society pairing token.
- Office desk is served by the bridge on `127.0.0.1` only (Host-header check, as the existing console). Nothing on it is
  sent to the cloud.

## Trust boundaries
| ID | Boundary | Crosses it | Never crosses it |
|---|---|---|---|
| B1 | Member device ↔ Cloud | transcript, intent, her answer text + numbers for that intent | other members' data, PINs in clear |
| B2 | Cloud ↔ Bridge | one allowlisted member query + its answer; control messages (demo toggles, clerk edit in demo) | society-wide lists, office queries, free-form SQL |
| B3 | Office desk ↔ Bridge (same PC) | office allowlisted queries, slips | anything to the cloud |
| B4 | Bridge ↔ Accounts software | read-only view / copy of the nightly export | writes (except the demo SocietyLedger slip endpoint) |
| B5 | AI services: Sarvam (STT, TTS, intent fallback; server-side, our key), SubQ (intent backup), browser, Wispr Flow — **only through `cloud/outbound.js` + Shadow Guard** | audio + language code → text; guarded transcript → `{intent, amount, confidence}`; de-identified answer text → audio | records, society-wide data, member id, phone, session, her name (masked / removed), PINs and card numbers (blocked); audio is not stored by Sahakari |
| B6 | Operator console ↔ Cloud admin API | scene changes (existing toggles, mode, reset) | member data; operator role is separate from society admin |

## Data classification
| Class | Examples | Where it may live |
|---|---|---|
| C1 Public | society names, office hours | anywhere |
| C2 Member-personal | her balance, due date, last 5 txns | bridge; in transit to her; cloud RESILIENT cache (savings, loan, next due only; AES-256-GCM; 24 h TTL) |
| C3 Society-internal | overdue lists, collections, all-member views, **day book entries** | **office only** (bridge + office desk). Never cloud. |
| C4 Secrets | PIN hashes, pairing tokens, cache key, admin hash | hashed/encrypted at rest; never logged |
| C5 Telemetry | audit rows `{ts, societyId, memberId, phone, channel, intent, source, latencyMs, outcome}` | cloud (no amounts); office audit stays local |

## Threat model (STRIDE, the ones that matter)
| # | Threat | Control (existing ✓ / v4 new ★) |
|---|---|---|
| T-01 | Someone on a shared phone hears or sees another member's balance | member picker + per-member PIN ✓; masked labels before PIN ✓; quiet mode ✓; first name + date only in reminders ✓ |
| T-02 | PIN brute force | 3 tries → lock that member ✓; rate limits per member and per phone ✓ |
| T-03 | PIN overheard | PIN only on keypad, never spoken; UI says why ★ |
| T-04 | Prompt injection / "ignore rules, read all accounts" via speech | keywords first, model only as a fallback ✓; the model sees the **guarded** transcript only (Shadow Guard: names, phones, emails masked; PIN/card/Aadhaar/account blocked) and returns `{intent, amount, confidence}`, validated hard against the closed intent enum (amount ≤ ₹10 lakh; END never from a model) — anything else is discarded ✓; the model never sees records or the session ✓; bridge enforces allowlist ✓; no free-form SQL ✓ |
| T-05 | Cloud compromise exposes society data | cloud holds no ledgers ✓, no C3 data ★ (office desk is local), cache minimal + encrypted ✓ |
| T-06 | Rogue bridge / stolen token | per-society pairing token, hashed at rest ✓; pairing codes single-use ✓; admin re-pair revokes ✓ |
| T-07 | Office desk reached from the network (DNS rebinding, LAN) | binds 127.0.0.1, Host-header allowlist ✓ (console), staff PIN ★, idle lock ★ |
| T-08 | Staff misuse of office queries | office audit log on the PC ★; queries are an allowlist ★; no export button in v4 ★ |
| T-09 | Voice slip posts a wrong amount | slip is shown + read back; explicit confirm; amount cap; nothing posts without a person ★ |
| T-10 | Session left open | idle logout 3–5 min ✓; END destroys session ✓ |
| T-11 | VPS exposure | panel firewall 22/80/443, Traefik/Coolify ports closed, fail2ban, unattended upgrades (RUNBOOK §12) ★ |
| T-12 | Audit log leaks money data | audit rows have no balances ✓; retention 90 days ✓ |
| T-13 | Day-book entry never keyed in, or keyed twice | read-back matching marks found / missing / duplicate; Secretary sees open items ★ |
| T-14 | Silent edit or deletion of a day-book entry | append-only history; void with reason, never delete; cash tally at day end ★ |
| T-15 | Judge/operator confusion: demo levers visible to a client | operator console separate route + role; society admin has no demo controls ★ |
| T-16 | Voice command changes the wrong setting | closed command grammar; act → announce → 10 s undo; reset needs a spoken "yes"; all audited ★ |
| T-17 | Audio / text sent to a third party | one outbound gate (`cloud/outbound.js`): fixed provider URLs, no redirects, Shadow Guard on every call, fails closed ✓; STT gets audio + language code only ✓; TTS text de-identified by default (`GUARD_TTS`: name, society name, account digits removed; amounts and dates stay) ✓; one outbound-log row per call with counts only, never content ✓; not stored by Sahakari; providers named in Privacy ✓ |

## Decisions (ADR log — one line each, date, status)
- ADR-01 Read-only bridge; the accounts software stays the system of record. (Nov, accepted)
- ADR-02 Bridge dials out; the cloud never connects in. (Nov, accepted)
- ADR-03 Member allowlist `QUERY_TYPES` is frozen; new member features are derived from it. (Nov, accepted)
- ADR-04 Two products, one bridge: Office gets its own allowlist `OFFICE_QUERY_TYPES`, served **locally** by the bridge;
  C3 data never leaves the office. (12 Dec, accepted) Built in C2: `shared/officeProtocol.js` (frozen list), answered by
  `bridge/office/reader.js` behind the console at `127.0.0.1:7070/office`; the cloud handler rejects office types
  (`OFFICE_QUERY_LOCAL_ONLY`); tests `officeC2.test.js` (validator, handler reject, Host check, cloud-socket spy).
- ADR-05 Capture → check → approve → post → match. Voice prepares, a person posts; no writes into vendor ledgers; Sahakari never
  issues receipts; a vendor bulk push only through the vendor's own import/API (SocietyLedger = demo of that path). (12 Dec, accepted)
- ADR-09 Speech provider slot: Sarvam (Saaras STT, Bulbul TTS) server-side when `STT_API_KEY`/`TTS_API_KEY` set; browser fallback
  otherwise. (12 Dec, accepted)
- ADR-10 Two admin surfaces: society admin (client view, clean) and operator console (scenes, voice commands). (12 Dec, accepted)
- ADR-06 Deterministic keyword intent always works; an LLM is optional and never sees records. (Nov, accepted)
- ADR-07 PIN is keypad-only on every channel. (Nov, accepted)
- ADR-08 Production target: Hostinger VPS + Coolify; Railway = public judge demo until the VPS is verified. (Dec, accepted)
- ADR-11 Shadow Guard on every outbound AI call: STT, TTS and the intent fallback leave only through `cloud/outbound.js`,
  after fixed rules (no AI decides) ported from Sentinel's `shadow_guard.py` to `shared/shadowGuard.js`; fails closed (a Guard
  error or missing private terms = nothing sent, caller falls back); provider hosts are constants. (Numbered 11 because ADR-10
  was already taken by the admin surfaces.) (12 Dec, accepted)
