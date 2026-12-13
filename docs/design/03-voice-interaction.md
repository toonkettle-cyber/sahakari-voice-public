# 03 · Voice interaction design

## Principles
1. **Voice is the primary path; screens confirm.** Every task has a spoken path; the screen shows what was heard, what will
   happen, and the result. Touch is always an equal fallback.
2. **Hear → show → confirm → act** for anything that changes state (send notice, post slip, admin change).
   Reads answer immediately; writes always wait for "yes / ശരി / हाँ / ಹೌದು" or a tap.
3. **Never speak secrets.** PINs on keypad; balances are not spoken in quiet mode; reminders carry first name + date only.
4. **Short turns.** Answers lead with the number, ≤ 2 sentences, then freshness. Follow-ups use context ("ethra?" after a loan answer).
5. **Fail forward.** Every error offers the next best path (repeat, examples, type, office number). No dead ends, no silent failures.
6. **Honest boundaries.** Out-of-scope requests get a calm "I can only read your society's records" — never a pretend action.

## Voice states (shared component, members + office)
`READY → LISTENING → THINKING → SPEAKING → (READY | LISTENING in conversation mode)` plus `ERROR(kind)` and `PAUSED`.
| State | Screen | Sound / haptic | Exit |
|---|---|---|---|
| READY | mic button + "Tap and speak" + example chips | — | tap / hands-free |
| LISTENING | pulsing ring, live transcript | start tone, vibrate 10 ms | silence 1.5 s, tap, 10 s cap |
| THINKING | dots + "Checking your society's records…" | — | answer / timeout 8 s |
| SPEAKING | answer card, sound bars, "tap to stop" | — | end of speech, tap (barge-in) |
| ERROR | message + one recovery button | soft tone | per error table |

## Flows (IDs referenced by screens and tests)
**Members**
- `M-LOGIN-01` Society by voice: "Say your society's name" → fuzzy match → "Nila Vanitha society — right?" → yes/tap.
- `M-LOGIN-02` Phone by voice: digits in ml/hi/en/kn number words → read back in groups → yes/tap.
- `M-LOGIN-03` Shared phone: "Who is speaking? Lakshmi or Ammini?" → name → PIN keypad (spoken prompt says not to say it).
- `M-ASK-01` Question → answer card with the number as hero → freshness → "Anything else?" (conversation mode).
- `M-ASK-02` Compound: "loan and next due" → two cards.
- `M-ASK-03` Follow-up with context: "ethra?" / "and interest?".
- `M-ASK-04` Derived: "if I pay 5000 extra?" → estimate, labelled as an estimate.
- `M-ASK-05` Not understood — escalation, counted per conversation, reset on any success:
  1st miss → "Could you say it again?" + 3 example chips; mic stays on.
  2nd miss → gentle warning ("I'm having trouble hearing — maybe it's noisy?") + the full list of 6 things as big tiles;
  mic still on.
  3rd miss → warning card with 3 dots, **mic paused** (no more listening loops), tap-only list of 6, "Speak in English?" /
  other language switch, Type instead, Call the office (S-M7 v2). Tapping the mic resumes listening.
- `M-OPEN-01` Opening scene (first launch, and after "Next judge"): presence orb forms, name + tagline, "Talk to me in…"
  Malayalam / Hindi / Kannada / English tiles in their own scripts, or "Or just speak" → language auto-detected (Sarvam
  `unknown` language code; browser fallback asks to choose). Only languages that are actually enabled appear (Kannada tile hidden until prompt E ships). Choice remembered on the device; changeable from the ⋯ menu.
- `M-ASK-06` Out of scope → boundary answer; capabilities on "what can you ask".
- `M-INBOX-01` After login: "You have 1 message from the office" → play → "ethra?" answers the instalment.
- `M-INBOX-02` Receipt ready: "Janaki, your ₹4,500 payment is in the society's books. Receipt 10482 is ready at the office."
- `M-END-01` "That's all / mathi / bas" or 3 min silence → logout, spoken goodbye.
- `M-IVR-01..07` Missed call → callback → picker → keypad PIN → menu digits or speech → answer + freshness → 9 repeat / 0 menu.

**Office**
- `O-LOGIN-01` Staff PIN on keypad on the office PC; idle lock 5 min.
- `O-ASK-01` "Lakshmi's loan balance" → if several Lakshmis: list with member no. + masked phone → pick by number.
- `O-ASK-02` "Who is overdue this week?" → table + spoken count and total ("7 members, ₹42,300") — table is not read aloud.
- `O-ASK-03` "Today's collection" → total + split by type.
- `O-ASK-04` "Dues in the next 10 days" → list → "send reminders to these?" → hands to O-NOTICE-02 (confirm).
- `O-SLIP-01` "Janaki, loan repayment, four thousand five hundred, cash" → slip (member, kind, amount, mode, date), each field
  editable → read back → "Save to day book" (Lane 2). Lane 1 members are posted directly in the accounts software as today.
- `O-DAYBOOK-01` Day book: list, totals by kind and mode, status per entry (draft / checked / approved / in books / flagged).
- `O-DAYBOOK-02` Secretary approval with cash tally ("cash recorded ₹18,400 — counted?") → approved list → print / export file
  for keying; SocietyLedger demo: "push approved entries" (vendor-import path).
- `O-DAYBOOK-03` Match: on the next read of the books, entries are marked **in books** (with receipt no.) or **flagged**.
- `O-SLIP-02` Missing field → asks only for that field ("Cash or UPI?").
- `O-NOTICE-01` Dictate notice (Wispr Flow or mic) → ≤ 300 chars → preview in member language + English → confirm → send.
- `O-NOTICE-02` Due reminders for the selected members → count shown → confirm → send.

**Operator (demo operator only, laptop)**
- `OP-SCENE-01` One command → one scene: "normal day", "power cut at Periyar" / "Periyar office PC off", "Periyar internet on 4G",
  "use resilient mode for Periyar", "strict mode for Nila", "busy counter", "next judge". Applies at once, speaks + shows
  "Done: Periyar is in resilient mode. Say undo to go back." Undo window 10 s.
- `OP-SCENE-02` "Next judge" = log everyone out, unlock PINs, clear rate counters and cache, reseed demo data, scenes to Normal.
  Needs a spoken "yes".
- `OP-STATUS-01` "Status" → one spoken line per society (online/offline, mode, last answer source).

## Error matrix
| Kind | Message (en; ml/hi/kn in lang files) | Recovery |
|---|---|---|
| no-speech | "I didn't hear anything." | listen again / chips |
| not-allowed | "Microphone is blocked." | how-to + type instead |
| network (speech) | "Voice needs internet right now." | type instead |
| timeout | "The society system is slow. Trying again…" | 1 auto retry, then office hours |
| offline society (STRICT) | "Society system is offline. Office hours 10–5." | inbox / call office |
| rate limited | "That's enough questions for this hour." | time until reset |
| no voice for language | "Voice not available on this phone." | text shown |

## Language rule (12 Dec)
Everything the member sees and hears — greeting ("സുപ്രഭാതം, ലക്ഷ്മി" / "सुप्रभात, कमला जी" / "ಶುಭೋದಯ, …" / "Good morning, …"),
prompts, buttons, labels, errors — is in the language she chose. No English subtitles in the member UI; English lines appear
only when "Answers in: English" (judge mode) is on. Time-of-day greetings: morning / afternoon / evening per language file.
