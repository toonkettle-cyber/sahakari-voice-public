# 01 · Product spec

## One platform, two products, one bridge
| | **Sahakari Voice — Members** | **Sahakari Voice — Office** |
|---|---|---|
| User | Members of a co-operative society (many women, many on shared or feature phones, many with low reading confidence) | Secretary, clerks, collection staff in the society office |
| Job to be done | "Tell me my loan balance, savings, next due date, interest, recent payments — without a trip or a call to the office." | "Let me find, check and prepare work by speaking, while the society's accounts software stays the system of record." |
| Channels | Installable web app (PWA), missed-call / IVR for feature phones | Office desk on the office PC (served by the Bridge, local only); dictation with Wispr Flow or the browser |
| Reads | **Only her own record**, through the member allowlist (`QUERY_TYPES`, frozen) | Society-wide, through a separate **office allowlist** (`OFFICE_QUERY_TYPES`), read-only |
| Writes | Nothing. Deposit intent = "payment link sent (demo)"; no money moves | Nothing into the vendor ledger. **Voice prepares, a person posts.** Demo exception: SocietyLedger (our fictional app) accepts a confirmed slip to show what a vendor partnership unlocks |
| Who pays | Society (per-society subscription) — members never pay | Same subscription; Office is what the society buys, Members is why it says yes |

## Personas
- **Lakshmi (58), member, Kerala.** Shared family phone, reads Malayalam slowly, has a loan and savings. Today: bus or call
  to the office in office hours. Success: hears her balance in Malayalam in under 10 seconds, any time.
- **Kamla Devi (46), member, Uttar Pradesh.** Feature phone only. Success: missed call → callback → keypad PIN → answer in Hindi.
- **Bindu (35), counter clerk.** Types every receipt into the accounts software; answers ~30 "how much do I owe" calls a day.
  Success: answers counter and phone questions by asking the desk; prepares receipts by speaking.
- **The Secretary.** Chases overdue loans, writes notices, prepares committee minutes. Success: overdue list in one question;
  notices dictated in her language and sent to members.

## Scope for the finale (v4)
**Members (exists, harden + redesign):** voice login (society, phone, name; PIN on keypad), conversation mode, 5 balance
intents + 2 derived intents (explain change, what-if extra), capabilities + out-of-scope boundaries, quiet mode, freshness
labels, IVR, inbox of notices and due reminders, ml / hi / en (+ kn stretch).

**Office (new):**
- `O-ASK` Ask the books (read-only): member lookup ("Lakshmi's loan balance"), today's collections total, overdue list for a
  period, dues in the next N days, a member's last 5 transactions.
- `O-SLIP` Voice counter slip: "Lakshmi, loan repayment, two thousand, cash" → filled slip → clerk checks → posts in the
  accounts software (demo: SocietyLedger accepts it).
- `O-NOTICE` Notices and due reminders: dictate (Wispr Flow / browser), preview, send to members' inboxes (existing feature, moved here).
- `O-AUDIT` Local activity log on the office PC.

**Day book (Office, `O-DAYBOOK`):** at a busy counter, payments are spoken into a day book on the office PC; two counter lanes
(see below); clerk checks → Secretary approves with a cash tally → entries are keyed into the accounts software (official
receipts print there) → the bridge reads the books back and marks each entry **found in books** or flags it → the member hears
"your payment is in the books, receipt no. N is ready" (`M-INBOX-02`). Bulk push only via a vendor's own import/API, later.

**Society admin (`A`, what a real client sees):** today's service, member questions (no names/balances), service health in plain
words, notices, settings (mode, office hours, languages, reminders). No demo controls on it.

**Operator console (`OP`, Sahakari staff / demo operator only):** preset **scenes** (Normal day, Office PC off, Internet on 4G,
Strict privacy, Busy counter, Next judge) switched by one voice command or one tap; act → announce → undo. Separate login.

## Counter lanes and receipts
- **Lane 1 "receipt now":** clerk posts straight into the accounts software; official receipt prints as today. Sahakari stays out.
- **Lane 2 "receipt later":** spoken into the day book; official receipt prints when the entry is keyed in; member is told the real
  receipt number (read from the books) and collects it on her next visit. **Sahakari never issues receipts, provisional or official.**
- To confirm with the Secretary: is "collect receipt later" already practised; does it need a committee resolution / Registrar rules.

## Judge-proof requirements (finale)
- A judge can take the phone, open the installed app, log in by voice (PIN on keypad), and ask anything off-script — with no
  operator touching the phone or the code during the test.
- Defaults are safe for strangers: generous rate limits in demo, short PIN lock (2 min) in demo, idle logout, "Next judge" scene.
- The society admin a judge sees is the real client view; all demo levers live only in the operator console.

## Market context (sources)
- Kerala: 98% of sampled households own at least one smartphone, 78% more than one (Central Square Foundation, Bharat Survey for
  EdTech 2025, Kerala factsheet; 1,250 households). → app-first in Kerala.
- India (NSO CMS-Telecom 2025): 85.5% of households have a smartphone; mobile ownership 15+: men 83.9%, women 56.2%; 51.6% of
  rural women have no phone of their own; ~12.3% of rural households have only a non-smartphone. → shared-phone PINs are core;
  the missed-call line is the national safety net.

## Out of scope (say so when asked)
Moving money; issuing receipts; writing into a vendor's ledger; free-form questions to the database; loan approvals or advice; real telephony
(simulator + key-gated webhook only); fully local speech recognition (roadmap: Bhashini / on-device).

## Success measures (finale)
Off-script corpus ≥ 95%; answer in ≤ 3 s on 4G; every answer shows its source and freshness; zero society-wide data in the
cloud; each core task completable by voice except entering a PIN.
