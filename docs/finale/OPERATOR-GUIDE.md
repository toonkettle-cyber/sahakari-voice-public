# Operator guide: finale console (`/operator`)

The operator console is for Sahakari staff running the demo. Judges never see it: it has its own
login (`OPERATOR_PASSWORD_HASH`), and no member or society page links to it. The society admin at
`/admin` is the clean client view with no demo controls. The operator's password opens `/admin`
too. The society admin's password never opens `/operator`.

Rule on every screen: **AI understands the question. Numbers come only from the society's records.**
The operator console uses no AI. Commands go through a closed word list (`shared/operatorCommands.js`)
that gives the same result for the same words every time. Anything outside that list changes nothing.

## Set-up (VPS finale instance)
- `DEMO_PUBLIC=0`, `DEMO_MODE=finale`: no banner and no judge guide. Demo values that are safe for
  strangers: 60 questions per member per hour, 120 per phone, PIN lock of 2 minutes after 3 wrong
  tries, logout after 3 minutes idle.
- `ADMIN_PASSWORD_HASH` (society admin) and `OPERATOR_PASSWORD_HASH` (operator): two different
  passwords. Make each one with `node scripts/hash-password.mjs`. Without the operator hash,
  `/operator` stays locked on the VPS.
- Print the test-members card: open `/operator/card` and press Print. It lists 3 phones and their
  PINs for each society. The shared family phone comes first. All of them are fictional.
- Railway keeps `DEMO_PUBLIC=1`, so remote judges see no change: the guide and the old demo admin
  are still there.

## Voice commands that work
Press the mic (or type in the box) and say one command. The console carries it out, shows and speaks
"Done: …", and gives you **10 seconds to undo**.

| Say (English) | Also works | What changes |
|---|---|---|
| "normal day" | "back to normal", "സാധാരണ ദിവസം", "सामान्य दिन" | Every society: office PC on, broadband, its usual mode (Nila strict, Periyar and Gomti resilient) |
| "power cut at Nila" / "Periyar office PC off" | "പെരിയാറിൽ കറന്റ് പോയി", "गोमती में बिजली गई" | That society's server power goes off. Nila (Bridge Box on UPS): members hear **today's close** with the time, on an amber banner. Periyar / Gomti (office PC) in resilient mode: the PC pushes its closing figures, and members hear **saved figures** with the time. In strict mode members hear the office hours |
| "Periyar on 4G" | "Gomti internet on 4G", "फोर जी" | Internet on 4G: answers are still live, about 0.3 s slower |
| "Periyar offline" | "internet down at Gomti" | Internet off: saved figures (resilient) or office hours (strict) |
| "use resilient mode for Periyar" | "resilient mode for Nila", "पेरियार के लिए रेजिलिएंट मोड" | Mode RESILIENT: if the office PC goes off, members keep hearing saved figures (24 h, encrypted, 3 figures) |
| "strict mode for Nila" | "strict mode for society B", "നിള സ്ട്രിക്റ്റ് മോഡ്" | Mode STRICT: nothing is saved outside the office (any saved copy is deleted) |
| "status" | "സ്ഥിതി", "स्थिति" | Speaks one line per society: online/offline, mode, where the last answer came from |
| "undo" | "go back", "वापस" | Puts back the modes and toggles exactly as they were before the last change (within 10 s) |
| "next judge" → "yes" | "അടുത്ത ജഡ്ജ്" → "അതെ", "अगला जज" → "हाँ" | See the reset routine below. Asks for a spoken "yes" first. "no" / "cancel" stops it. It cannot be undone |
| "busy counter" | | Points to the Office desk on the office PC (127.0.0.1:7070/office → Counter slip); the cloud cannot drive it (ADR-04). Changes nothing |

Society names are matched loosely: Nila / Neela, Periyar / Periyaar / Periar, Gomti / Gomati / Gomathi,
or "society A/B/C". A command for one society needs the society name. Without it, the console asks
"Which society?". Two societies in one command, unknown words or half commands are refused, and the
console replies with "I can do: …".

Every command goes into the command log `{ts, operator, command, scene, by: voice|tap, outcome}`. The
log holds no member data.

## Reset routine between judges (about 10 seconds)
1. Say **"next judge"**, then **"yes"** (or tap the Next judge tile, then **Yes, next judge**).
2. That one command:
   - logs out every app session,
   - unlocks every PIN and clears the rate counters, the saved figures and the notices,
   - re-seeds every demo store through the bridges (`demo_reset`),
   - puts every scene back to Normal day.
3. On the judge's phone the app notices the reset within about 4 s. It forgets the onboarding and the
   one-time hints and goes back to the login. The next judge then starts at onboarding screen 1 (with
   Skip) after the PIN. The installed icon still opens the same society.
4. Hand over the phone and the printed card. Do not touch the phone during the test.

## If a command misfires
1. Say **"undo"** (or tap **Undo · N s**) within 10 seconds. Modes and toggles go back exactly.
2. Then use the **tap version**: the scene tiles below the bar. Pick a society button on the tile for
   commands that are for one society.
3. Still wrong? Say "normal day", or tap the Normal day tile. "status" tells you what is on now.
4. If the mic mishears, type the command into the box: the same words work.
5. "Bridge not reachable, nothing changed" means the bridge or VM for that society is off. Start it.
   Nothing was changed.

## 60-second operator rehearsal
| Time | Operator says / does | Check |
|---|---|---|
| 0:00 | "status" | Three lines: Nila online strict, Periyar online resilient, Gomti online resilient |
| 0:08 | "power cut at Nila" | "Done. Power cut at Nila … today's close …"; Live status shows Nila "PC off" |
| 0:15 | (judge asks Lakshmi's loan on the phone) | Amber banner "today's close" with the time |
| 0:25 | "undo" | "Undone. Nila is back to how it was." Live again |
| 0:30 | "Periyar on 4G" | Periyar "Live · 4G" |
| 0:36 | "strict mode for Periyar" → "undo" | Strict, then back to resilient within 10 s |
| 0:44 | "make Periyar richer" | "I can do: …" and nothing changes (near-miss check) |
| 0:48 | "next judge" → "yes" | "Done. Ready for the next judge …"; the phone returns to the login within about 4 s |
| 0:58 | "status" | All three online, usual modes: ready |

## Not built yet / limits
- "Busy counter" is played on the office PC itself (Office desk, prompt C): the cloud has no way into the
  desk. An open member view (C8) closes itself after 60 s idle, or with Esc. "Next judge" resets the member's phone.
- Pairing a new bridge (the Windows installer) now happens in the operator console: Live status →
  **Pairing code**. It is off in `DEMO_PUBLIC`.
- Real VM bridge for Periyar: "next judge" cannot re-seed it (it has no demo clerk). The console
  then reports "Reset done, but not re-seeded: B (RESET_DISABLED)". Everything else is reset.
