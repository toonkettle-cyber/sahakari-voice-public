# VM test — Society B's office PC (VirtualBox, Windows 10 22H2 Pro)

Installers (git-ignored, built 13 Dec 01:53 from 3bde310 = v4-finale code + docs; bridge `--version` 0.4.0):
- `dist\windows\SocietyLedger-Demo-Setup.exe` (28.8 MB) — install **first** (it writes the export the bridge reads)
- `dist\windows\Sahakari-Bridge-Setup.exe` (29 MB) — pairs with `https://sahakari.toonkettle.tech`

Both are unsigned: SmartScreen says "Windows protected your PC" → **More info → Run anyway**. No Node needed on the VM.
Each line: **do** → **pass looks like**.

## 1. Get the installers into the VM
| # | Do | Pass |
|---|---|---|
| 1.1 | VM window → Devices → Insert Guest Additions CD image → run `VBoxWindowsAdditions.exe` in the VM, reboot | Mouse moves freely, window resizes |
| 1.2 | VM Settings → Shared Folders → add `<repo>\dist\windows`, Read-only, Auto-mount | `Z:` (or similar) in the VM's File Explorer shows both .exe files |
| 1.3 | Copy both .exe to the VM's Desktop (don't run them from the share) | Two files on the Desktop, same sizes as above |

## 2. Install (VM network adapter: **NAT**)
| # | Do | Pass |
|---|---|---|
| 2.1 | Run `SocietyLedger-Demo-Setup.exe`, accept UAC, keep folder `C:\SahakariExport` | Browser opens `http://127.0.0.1:7171` with the red **DEMO — fictional software** banner; `C:\SahakariExport` has `members.csv` + `loans.csv` |
| 2.2 | Laptop: `/operator` (operator password) → Live status → Society B row → **Pairing code** | A code `SKV-XXXX-XXXX` (one use, 24 h) |
| 2.3 | VM: run `Sahakari-Bridge-Setup.exe` → language → licence → paste the code (leave the cloud address) → **LITE** → folder `C:\SahakariExport` | "Connecting to the Sahakari cloud…" then finish; console opens `http://127.0.0.1:7070` showing **Connected** |
| 2.4 | VM: `services.msc` | **Sahakari Bridge** Running (Local Service), **SocietyLedger Demo** Running |
| 2.5 | Laptop `/admin` | Society **B online**, tier **LITE**, csv |
| 2.6 | Coolify: set `DEMO_SOCIETIES=A,C` (edit the existing row, no duplicate) → **Redeploy** | `/admin` still shows A, C online (simulated) and B online (the VM). Pairing rotated B's token, so the container's simulated B is refused until this is set — expect B to flap or show refusals in the log before it |
| 2.7 | Phone or laptop member app: Society B → Janaki (PIN from the README test logins) → "loan ethra" | Answer with the **Live** badge |

## 3. Network: NAT, then Bridged + phone hotspot
| # | Do | Pass |
|---|---|---|
| 3.1 | On NAT: VirtualBox → Devices → Network → untick "Connect Network Adapter" for ~30 s | `/admin` shows B **offline** after two missed pings (≈ 30–60 s); a B question answers from **Cached** (RESILIENT) |
| 3.2 | Tick it again | Console **Connected** within ~15 s; `/admin` B **online**; note the seconds |
| 3.3 | Laptop joins the Pixel hotspot. VM Settings → Network → **Bridged Adapter** (the laptop's Wi-Fi) → in the VM `ipconfig` | The VM has a hotspot address (often 10.x / 192.168.x); console **Connected** again by itself |
| 3.4 | Laptop: `node scripts/ws-check.mjs https://sahakari.toonkettle.tech` | `OK: WebSocket upgrade reached the cloud` through the hotspot |
| 3.5 | Repeat 3.1–3.2 on the hotspot; then laptop hotspot → home Wi-Fi → hotspot | Each time the bridge reconnects by itself, no reinstall, no re-pair |
| 3.6 | Back to **NAT** for the demo (safer: it follows whatever network the laptop is on) | Connected |

## 4. Office desk (VM browser, `http://127.0.0.1:7070/office`)
| # | Do | Pass |
|---|---|---|
| 4.1 | Open `/office` → **Bindu · Clerk** → PIN `2580` | Office home; wrong PIN 3× → 5-minute lock (optional check) |
| 4.2 | Ask the books: type "Janaki loan balance" (MEMBER_LOOKUP / MEMBER_SUMMARY) | Janaki's card with her loan figure = the same as her phone shows |
| 4.3 | "collections today" (COLLECTIONS_TODAY) | Today's list + total (may be empty before step 4.6) |
| 4.4 | "who is overdue" (OVERDUE_LIST) | A list of names + amounts, or "nobody is overdue" |
| 4.5 | **F2** → member view; **Esc** | Screen turned to the member shows only her own figures; Esc returns |
| 4.6 | Counter slip: "Ramya, loan repayment, two thousand, cash" → **Save to day book** → **Checked** | Slip in the day book as *checked* |
| 4.7 | Log out → **Mercy · Secretary** `1470` → approve the slip | Slip *approved* |
| 4.8 | **Print list for keying**; post it in SocietyLedger `http://127.0.0.1:7171` (Ramya, ₹2,000) | Within ~15 s the day book marks the slip **in books** |
| 4.9 | Ramya's phone (Society B) | Inbox: "your payment is in the books"; "ലോൺ ബാക്കി എത്ര?" → new figure, **Live** |
| 4.10 | Office desk → **What left the office** | Only `hello`, `status` and the one `receipt_ready` frame — no lists, collections or day book |

## 5. After the run (tell Claude; Claude checks)
- `/api/admin/state`: Society B online, `LITE`, adapter csv.
- Audit log: member questions only (app/ivr/notice rows); nothing with an office query type, and `receipt_ready`
  without an amount.
- Cloud log: no `OFFICE_QUERY` line, no office data. The spy-test promise: office data never crossed the socket.

If the VM fails on the day: FINALE-RUNBOOK §1 "Give Society B back to the simulation" (RUNBOOK §7.5).
