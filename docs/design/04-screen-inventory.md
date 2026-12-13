# 04 · Screen inventory

Design canvas: https://claude.ai/artifact/5iNxLKrEPY1SJAebv35V7s (review + comments). **Current design = "Visual direction v5" at the end of this file; v2–v4 below are history.** Static copies of every artboard are in [screens/](screens/) — open them as reference HTML; implement in the app's own React/CSS, do not paste them in.

## Members app (mobile, 360×740 first)
| ID | Screen | States | Voice |
|---|---|---|---|
| S-M0 | Opening scene + language choice (v2) | forming, choose, auto-detect | M-OPEN-01 |
| S-M1 | Choose society | list, voice-match confirm, offline badge | M-LOGIN-01 |
| S-M2 | Phone number | empty, spoken read-back, invalid, unregistered | M-LOGIN-02 |
| S-M3 | Who is speaking (shared phone) | 2–5 masked cards | M-LOGIN-03 |
| S-M4 | PIN keypad | empty, typing, wrong (n left), locked | keypad only |
| S-M5 | Ask (home) | first-time greeting + chips, READY, LISTENING, THINKING, SPEAKING | M-ASK-* |
| S-M6 | Answer card | live / today's close / cached / offline; compound; estimate | M-ASK-01..04 |
| S-M7 | Boundary / help | capabilities, out of scope, not understood ×1/×2/×3 | M-ASK-05/06 |
| S-M8 | Inbox message | unread, heard | M-INBOX-01 |
| S-M9 | Errors | table in 03 | — |
| S-M10 | Settings sheet | language, quiet mode, show how it works | — |
| S-M11 | Answer trace ("How Sahakari answered") | collapsed / expanded timeline | — |

## Missed-call line (simulator /phone, desktop)
| S-P1 | Feature phone + caption + "Behind the call" trace | idle, missed call, ringing, menu, PIN, answer | M-IVR-* |

## Office desk (office PC, 1280×800, served by the bridge at 127.0.0.1:7070)
| ID | Screen | States | Voice |
|---|---|---|---|
| S-O1 | Staff sign-in | PIN keypad, locked | — |
| S-O2 | Desk home | voice bar (mic + "Dictate with Wispr Flow, or type"), today strip (collections, dues, overdue), recent activity | O-ASK |
| S-O3 | Answer panel | single member, member choice, list/table, totals | O-ASK-01..04 |
| S-O4 | Counter slip | filling, missing field, confirm, posted / ready to post | O-SLIP-* |
| S-O5 | Notices & reminders | compose, preview (2 languages), confirm, sent | O-NOTICE-* |
| S-O6 | Local activity log | table, filter by staff/intent | — |
| S-O7 | Bridge status (existing console) | online, offline, paired, error | — |
| S-O8 | Day book (end of day) | open, totals, cash tally, approved, matched, flagged | O-DAYBOOK-* |

## Society admin (client view, desktop) — no demo controls
| S-A1 | Society admin home | today's service, member questions (no names/balances), service health in plain words, notices, settings | — |

## Operator console (demo operator only, laptop)
| S-OP1 | Scenes + voice command bar + live status + command log with undo | idle, listening, applied (undo), reset confirm | OP-* |

## Public judge guide (Railway, DEMO_PUBLIC only)
| S-C3 | Judge landing | hero, 3 entry buttons, persona table | — |

## Visual language (applies to all)
Warm off-white surface, deep co-operative green primary, one accent for voice (amber). Source colours with icons:
Live (green dot), Today's close (amber clock), Saved copy (blue disk), Offline (red slash). Malayalam/Devanagari/Kannada
via Noto Sans; body ≥ 20 px on member screens, 16 px on office screens; numbers in tabular figures. Contrast AA everywhere.
The red "DEMO — fictional" banner only on SocietyLedger and DEMO_PUBLIC pages.

## Visual direction v2 — "a voice that knows you" (12 Dec, preferred)
Living presence orb (breathing ready · marigold rings listening · bars speaking) replaces the mic button; conversation in the
first person instead of cards; words light up as spoken; greeting by first name and time of day; follow-ups in her words.
Tokens: cream #FBF6EC, ink #1C1A15, presence green #0E5C36, marigold #F4C66B / #E8A33D / #C77D10, muted #6B6455.
Type: Baloo Chettan 2 (Malayalam + display), Baloo 2 (Devanagari), Baloo Tamma 2 (Kannada), Inter (English/UI small text).
Reference: screens/v2-*.html. Office and admin screens use the same tokens in a calmer, denser form (no orb hero).

## Visual direction v5 — native Android (12 Dec, CURRENT — supersedes v2, v3 and v4)
Sha rejected v2–v4 as "AI slop" (pills, gradients, full-screen colour washes, floating bubbles). v5 is built the way a real
Android app is built (Material 3 patterns). Reference: `screens/v5-*.html` (canvas page "v5 · native Android").
Name in the UI everywhere: **Sahakari Voice** (brand stays in Latin; all other member copy in her language only).

**Tokens.** Surface #FFFFFF · container #F1F4F2 · container-high #E4EAE6 · outline #D5DDD9 · ink #18201C · muted #4A5550 ·
primary #1F6B4F · primary container #CFE9DB / on #0B3A28 · saved-figures amber #FFE6BD / on #4A3000 (text) #7A4F00 (icon) ·
error #B3261E / container #F9DEDC · tooltip/inverse #2C3330. One brand colour only. No gradients, no chips/pills, no emoji.
**Type.** Noto Sans Malayalam (+ Devanagari/Kannada) and Roboto — the phone's own fonts. Member text 17 px minimum, most 19–22 px,
amounts 44 px Roboto tabular. Office 15–16 px body. **Shape.** Cards 16 px radius, buttons 12–14 px radius, large FAB 96 px / 28 px
radius, bottom sheets 28 px top radius. Touch targets ≥ 48 px; PIN keys 68 px.

**Components.** Top app bar (mark + "Sahakari Voice" + society name + avatar) · list rows (44 px tonal icon tile + text + chevron)
· outlined answer card (label, live chip, amount, key–value rows, text-button actions) · modal bottom sheet (listening, account
menu) · lock-screen PIN keypad · **voice dock** fixed at the bottom of every member screen: "ടൈപ്പ്" button left, 96 px mic FAB
centre, label under it. Dock states: idle (mic) → listening (bottom sheet, live transcript, level rings, Cancel / Done) →
speaking (tonal FAB with stop square, "പറയുന്നു · നിർത്താൻ തൊടുക"). Answers always read aloud with "വീണ്ടും കേൾക്കുക".
The right-hand "ചെവിയിൽ" (hold to ear) dock button in the canvas is **native-app only — omit it in the web build** (browsers
expose no proximity sensor and cannot route audio to the earpiece). It stays in the deck as roadmap.

**Voice guide for older members — ONBOARDING ONLY.** Runs once per member per device at first login: S-M12a voice guide (speech
speed, slow by default) → S-M12b try hold-to-hear (green guide strip, spoken tooltip, Skip / Got it, step dots) → S-M12c first
question guided (example phrase card + tooltip on the mic). The green guide strip and hint tooltips appear only in onboarding.
After it, screens are quiet; hold-to-hear (long-press ≥ 500 ms on any button speaks its label, normal tap still acts) stays
available silently; the guide can be replayed from the account menu. PIN digits are never spoken; phone digits are read back.

### v5 screen map (IDs → reference file)
| ID | Screen | File | Build |
|---|---|---|---|
| S-M12a/b/c | Onboarding 1–3 | v5-guide, v5-hold, v5-tour3 | S-M12a LIVE (B); b/c cut (B cut order), hold-to-hear itself is live (B9.8) |
| S-M1 | Choose society (voice match + list/search) | v5-society | LIVE (B) |
| S-M2 | Phone number + spoken read-back | v5-phone | LIVE (B) |
| S-M3 | Who is speaking (shared phone) | v5-picker | LIVE (B) |
| S-M4 | PIN keypad / locked | v5-pin, v5-locked | LIVE (B) |
| S-M5 | Home (greeting + "ഇങ്ങനെ ചോദിക്കാം" rows + dock) | v5-home | LIVE (B) |
| S-M5L | Listening bottom sheet | v5-listening | LIVE (B) |
| S-M6 | Answer (loan, savings, txns; saved figures) | v5-answer, v5-savings, v5-txns, v5-offline | LIVE (B) |
| S-M7 | Didn't understand / can't move money | v5-unclear, v5-boundary | LIVE (B) |
| S-M10 | Account menu sheet | v5-account | LIVE (B) |
| S-M11 | How it was found (trace) | v5-trace | LIVE (A/B) |
| S-M13 | Loan journey (24 dots) | v5-journey | LIVE (B) |
| S-M14 | What if I pay extra (two bars, ± stepper) | v5-extra | LIVE (B) |
| S-M15 | Show at the office (pass, running clock) | v5-show | LIVE (B) |
| S-M16 | Hold to ear | v5-ear | DECK (native) |
| S-M17 | Kuri by voice | v5-kuri | SPRINT only with an approved allowlist change, else DECK |
| S-O0 | Office Today: spoken morning brief | v5-o-today | SPRINT (H) |
| S-O2/O3 | Ask the books | v5-o-desk | LIVE (C) |
| S-O4 | Voice counter slip | v5-o-slip | LIVE (C) |
| S-O8 | Day book | v5-o-day-book | LIVE (C) |
| S-O8c | Count the cash by voice | v5-o-cash | SPRINT (H) |
| S-O9 | Turn the screen to the member | v5-o-counter | LIVE (C) |
| S-O10 | What left the office (auditor page) | v5-o-data | LIVE (C) |
| S-O11 | Committee minutes by voice | v5-o-minutes | DECK |
| S-F1 | Field collector app | v5-collector | DECK |
| S-A1 | Society admin overview | v5-admin | LIVE (G) |
| S-OP1 | Operator console | v5-operator | LIVE (G) |
