# Three-screen demo: society office PC, member phone, control room

The finale demo runs on three screens. Society B is real: a Windows VM is the office PC, running the
clerk's counter software and the Sahakari Bridge, paired to the VPS cloud. Societies A and C stay
simulated in the cloud container (`DEMO_SOCIETIES=A,C`).

> AI understands the question. Numbers come only from the society's records.

All names, phone numbers, PINs and figures are fictional.

**Presentation language: English first.** The judges follow English, so the main run is in English: on the
opening screen the judge taps **English**, and Ramya's live answers from the real office PC come back in
English (shown and spoken, with her Malayalam line beneath). Malayalam and Hindi appear as short "same
answer, her language" moments (step 2b and the Hindi line under "Closing"), not as the main thread.

## What each screen shows

| Screen | Plays the part of | What is open |
|---|---|---|
| **Windows VM** | Society B's office PC (Periyar Mahila, LITE, no extra hardware) | Tab 1: **SocietyLedger** at `http://127.0.0.1:7171` (red "DEMO — fictional software" banner), the clerk's counter app. Tab 2: **Sahakari Bridge console** at `http://127.0.0.1:7070`, showing **Connected**, the last export and LITE. |
| **Pixel 7** | The member, Ramya (shares her phone with her mother-in-law Janaki) | `https://sahakari.toonkettle.tech/` installed to the home screen, Society B remembered. Over **mobile data**, not the venue Wi-Fi. |
| **Laptop** | The control room | Tab 1: `https://sahakari.toonkettle.tech/operator` (operator password): scenes by voice, "status", "undo", "next judge". Tab 2: `/admin` (society view): Society B **LITE**, bridge **online**, queries by source and channel, audit log (no balances). |

The answer trace is built: tap **How Sahakari answered** under any answer (on `/phone`: *Behind the call*).
The Office desk runs on the VM at `http://127.0.0.1:7070/office` (Bindu 2580, Mercy 1470); see README "Finale demo script".

## Before going on stage

1. VPS health: `curl -s https://sahakari.toonkettle.tech/healthz` returns `{"ok":true}`.
2. VM: SocietyLedger and the bridge services are running; the console says **Connected**; the day is **open** in SocietyLedger.
3. Laptop: `/operator` → "status" (Nila strict, Periyar and Gomti resilient, all online) → "next judge" → "yes"; `/admin` shows Society B **online**.
4. Phone: logged out, volume up, Quiet mode off, mobile data on, Wi-Fi off. After "next judge" the app
   shows the **opening scene** (Sahakari Voice + "Talk to me in…").
5. Fallback ready on the laptop: port 8080 free, so `npm run demo:local` can start in seconds (see the end of this page).

## Click order

1. **Phone:** open Sahakari → opening scene → tap **English** → enter phone `9846112233` → the picker
   shows two masked names → tap **രമ്യ ••2002** → PIN `5290` on the keypad.
2. **Phone:** tap the mic and say **"How much is left on my loan?"** → spoken and shown answer in English,
   badge **Live**.
   2b. *(15 s, optional)* ⋯ menu → Language → Malayalam → "ലോണിൽ ഇനി എത്ര അടക്കണം?" → the same figure in
   Malayalam. Switch back to English the same way. Line: "Same record, her language."
3. **Laptop:** the audit log has a new row: channel `app`, source `live`, latency in ms. No amount in the row.
4. **VM, SocietyLedger:** find Ramya (B2002) → Counter entry → **loan repayment ₹2,000** → Post → receipt view.
5. **VM, bridge console:** the export time updates.
6. **Phone:** **"What is my loan balance now?"** → the new figure, **Live**. The number came from the clerk's entry on the office PC.
7. **VM, SocietyLedger:** **Close day**. Then switch the VM's network adapter **off** (the hypervisor's "disconnect network").
8. **Laptop:** within about two missed pings, Society B shows **offline**.
9. **Phone:** ask again (**"loan balance"**) → the answer comes from the cache, badge **Cached** with its age. Ledgers stay
   on the office PC; the cloud keeps only savings, loan outstanding and next due, encrypted, for 24 h.
10. **VM:** network adapter back **on** → console **Connected** → Society B **online** again.

Optional Hindi line (laptop, 20 s): `/phone`, Society C, Kamla Devi (9415000101, press 1, PIN 2719,
then 1) → the loan figure spoken in Hindi. English `/phone` instead: Society D, Mary (9845000401, press 1,
PIN 4127, then 1).

Closing line: "SMS tells her what happened. Sahakari answers what she wants to know — on any phone, with zero hardware."

## Fallback

If something fails, don't debug on stage. Switch in this order:

1. **VM or bridge fails, VPS fine:** in Coolify set `DEMO_SOCIETIES=true` and delete the `"B"` entry
   from `/data/cloud/pairing-tokens.json`, then restart (RUNBOOK §7.5). Society B comes back from the
   simulated bridge in the container. Do this before the session, not during it: restarting the
   container empties the cache.
2. **VPS fails:** on the laptop run `npm run demo:local` and open http://localhost:8080 (Railway was
   retired on 13 Dec). All societies are simulated there (`DEMO_PUBLIC=1`, judge's guide, admin open;
   speech recognition still needs internet). For the clerk step, use the admin's "edit member
   repayment" control instead of SocietyLedger. The VM stays paired to the VPS and is not part of
   this path.
3. **Mobile data fails:** use the laptop browser in a phone-sized window, or `/phone` (the feature-phone
   simulator) with Janaki: phone `9846112233` → press 1 for Janaki → PIN `3817` → 1 for the loan.
