# MANAR GCS: Audit of Gemini's `gui/` build (2026-11-29)

Source plan: audit-find-errors-plan-transient-whistle-of-0fc5d787-d04e-4c01-a579-f71a779b7d57.md

## Audit findings

### A. Verified correct (keep)

- **Hardware, from the photos.**
  - Typhoon Q500 4K airframe label: `11.1V ⎓ 15A`, `FCC ID 2ACS5-SR24`, `IC 11554B-SR24`, S/N (redacted), sticker `V 1.07`.
  - CGO3 gimbal with MAC label (redacted).
  - ST10+ (S/N (redacted), 3.6 V 5200 mAh pack). It has a microSD slot in the battery bay, which gives a direct path for exporting FlightLog files.
- **`bridge/sr24Decoder.ts` field offsets.** The Len-34/27/29/52 offsets, the 1e-7 and 0.01 factors, and the MSB-first extract-then-byte-swap algorithm all match `yuneec_protocol.csv` and `YuneecDecoder.cs` in CodeMakesItGo/YuneecGoogleEarth. That project captured the traffic with a TI CC2531 802.15.4 sniffer.
- **CGO3 facts confirmed by racerxdl/CGO `Docs/commands.md` and `connection.md`:**
  - CGI endpoint `http://192.168.42.1/cgi-bin/cgi?CMD=…`
  - RTSP stream `rtsp://192.168.42.1/live`
  - The `vidoe_mode` parameter name ("its REALLY vidoe_mode")
  - IQ values 0–3
  - White-balance codes 0, 1, 2, 3, 5, 6, 7
  - `SET_TIME` format `yyyy-MM-dd_HH:mm:ss`
  - `GET_SPACE_FREE → param`
- **Q500 `Telemetry_*.csv` format, confirmed against a public Q500 log** (mikecarr/yuneec-q500, which has no licence, so do not copy it):
  - The header starts with an empty column name: `,fsk_rssi,voltage,current,altitude,…,error_flags1,gps_accH`.
  - Timestamps look like `20150713 14:01:15:313`.
  - Rows are irregular, roughly 2–5 Hz.
  - `current` is always `0.0`.
- **`shared/contracts.ts`.** The runtime, config and command shapes match `control.cpp`, `mission.cpp` and `configs/slot*/config.json`. `CHANGE_MODE` correctly uses an int value (1 Quick, 2 Active, 3 Inspect, 4 Hover).
- **`client/src/utils/coordinates.ts`.** The lawnmower preview matches `mission.cpp::lawnmower` (6 passes for 100 m / 20 m). The decimal and DMS parsing mirrors `terminal.cpp::parseCoordinates`.
- **`bridge/rtspRelay.ts`.** The JPEG SOI/EOI splitter and the multipart MJPEG writer work. The CSS token values match `Final Color System.png`.

### B. Blockers (nothing builds, runs or tests)

| # | Where | Error |
|---|---|---|
| B1 | `client/index.html:10` | Loads `/src/main.tsx`, but neither `main.tsx` nor `App.tsx` exists. There is no client entry, no WebSocket hook and no layout composing the 11 components, so `vite build` fails. |
| B2 | `client/tsconfig.json` | `@shared/*` is aliased only in `vite.config.ts:10`. The client typecheck fails with **27 errors**: TS2307 ×10, which then cascade into TS7006 ×15 and TS2322 ×2. |
| B3 | `bridge/server.ts:215,497` | `fs` is used but never imported. Typecheck fails with TS2304 ×2 plus TS6133. Line 497 runs at module load, so the bridge throws a ReferenceError on boot. The `control` daemon and ffmpeg were already spawned at `:78`/`:86`, so the crash can orphan them. |
| B4 | `package.json` | `npm test` runs `vitest run`, but no test file exists, so it exits 1. `tsconfig.bridge.json` includes a `tests/**` folder that does not exist. |
| B5 | `package.json` | `vite` is not declared; it is only present transitively. `express@^4` is paired with `@types/express@^5`. |

### C. Safety and honesty (breaks the plan's own REA "never fabricate" rule)

| # | Where | Error |
|---|---|---|
| C1 | `bridge/server.ts:108-161` | Fabricates a whole "Q500/SR24" frame from the sim state: RSSI −52/−44 dBm, 15 satellites, HDOP 1.2, IMU 97, compass 21, motors 15. Yaw spins with `Date.now()/120` even while parked, roll is a sine wave, and voltage is computed from the sim battery %. The TopBar and the instrument panel display all of it as Q500 data. |
| C2 | `bridge/sr24Decoder.ts:402-423` | The "ST10+ stick mirror" is invented from sim speed and mode. `:419` emits a channel value of 4312, which is impossible for a 12-bit field (max 4095). |
| C3 | `bridge/server.ts:359-390`, `Cgo3VideoHud.tsx:107-122` | One button creates a "YOLO11n_SIM 84%" detection with made-up support scores (thermal 0.9, FMCW 0.72, acoustic 0.65, RF 0.44) and a fixed bounding box drawn over real training video. The repo's real `perception/vision/models/yolo11n.onnx` is never used. |
| C4 | `server.ts:131`, `SearchMap.tsx:76-77`, `manarCoreBridge.ts:30` | `drone.latitude \|\| home` hides that the core's drone sits at (0, 0) forever (see E1). |
| C5 | `SidebarNav.tsx:67` | The "RTL / Takeover" label implies control of the real aircraft. The GUI has no link to the Q500 flight controller. |
| C5 | `SupervisedAutonomyPanel.tsx:435-441` | "Hover Stop" sends `STOP_FLIGHT`, which in the core sets altitude 0, mode `Stall` and launched=false. That is a land/kill, not a hover. |
| C5 | `SupervisedAutonomyPanel.tsx:375-381` | `RESET_MISSION` has no confirmation step. |
| C5 | `SupervisedAutonomyPanel.tsx:170-181` | "Enable Scan Suite" turns on beacon, strobe, speaker and spotlight in bulk. These are consequential actuators, and the core's own responsibility notes require operator approval for each (`control.cpp:27`). |
| C6 | `server.ts:306`, `cgo3Client.ts:104` | `FORMAT_CARD` and `RESET_DEFAULT` run against the live camera with no server-side guard. |
| C7 | `server.ts:200-210,539` | The bridge listens on every network interface with `Access-Control-Allow-Origin: *`. Any device on the CGO3 Wi-Fi or the LAN could send core or camera commands and edit configs. |

### D. Core-integration bugs (bridge)

| # | Where | Error |
|---|---|---|
| D1 | `manarCoreBridge.ts:225` | There is no queue and no ACK wait. `control` reads one `commands.json` per 500 ms tick, so a second write in the same tick replaces the first and that command is lost. The UI's Lock, Start, Launch sequence and any double-click both hit this. Also, an ACK does not mean success: the core ACKs commands it rejected (`control.cpp:339`). |
| D2 | `server.ts:255-271`, `manarCoreBridge.ts:229-232` | Commands are not validated at runtime. Spreading `...payload` after `id` lets the client override the command id. A wrong argument type throws an uncaught `nlohmann::json` exception, which **crashes the C++ daemon** (see E3). |
| D3 | `server.ts:262-265` | The bridge auto-starts the core and then writes immediately. Core startup runs `resetCommands()`, which wipes `commands.json`, so the first command is silently lost. |
| D4 | `manarCoreBridge.ts:130` | The check `code !== 0 && code !== null` misses deaths by signal, so a SIGABRT from an uncaught exception goes unreported. |
| D5 | `manarCoreBridge.ts:119-122` | Runs `control` with `cwd` set to the repo's `core/`, so it constantly rewrites the git-tracked `core/runtime/*.json` files. |
| D6 | `ConfigSlotsModal.tsx:52-61`, `manarCoreBridge.ts:268-282` | Switching slot tabs never loads that slot. Save then copies the active slot's values into the chosen slot and silently switches `activeconfig.json`. There is no range or threshold-order validation, and writes are not atomic. |
| D7 | `server.ts:90,518-526` | Every 250 ms tick re-reads the configs synchronously with no guard. A malformed config throws inside `setInterval` and kills the bridge. |
| D8 | `MissionStateFlow.tsx:12-28` | "ALERT" can never show, because the core sets `waitingforhelp` in the same tick. "VERIFY" shows right after launch, because launch sets `Hover`. The stage names also differ from the brand board. |
| D9 | `SearchMap.tsx:184` | The route is drawn from HOME, but the core routes from `search_locations.json.origin`, which is the drone's position. |
| D10 | `server.ts:83`, `TopBar.tsx:58,70` | Labels claim "10 Hz loop", "CORE 10Hz" and "BRIDGE 5Hz". The real rates are 2 Hz and 4 Hz. |

### E. MANAR core defects in `manar-search-rescue-drone/core` (they block the GUI)

- **E1. No motion model.**
  - `drone.hpp:27-28` initialises the position to 0/0, and nothing ever updates it.
  - So `reachedDestination()`, the lawnmower and RTL arrival never happen.
  - `SET_SEARCH_LOCATIONS` starts its route at (0, 0) (`control.cpp:191-192`). For Dubai waypoints that gives ≈6,560 km in `total_route_distance_m`, and the greedy order picks from the wrong start point.
- **E2. Wrong loop rate in the docs.** The loop runs every 500 ms (`control.cpp:424`), which is 2 Hz. `core/README.md:35` and `docs/OPERATOR_GUIDE.md` say "10 Hz … flight dynamics simulation".
- **E3. Crashes on malformed commands.** A missing or wrong-typed argument throws inside `checkcommands` with no catch: `control.cpp:144,185,277,282,292,307`.
- **E4. `RESCUEE_FOUND` is sticky.** `rescueefound` is cleared only by RTL or reset (`mission.cpp:50-65,369`). A later `LAUNCH_DRONE` gets stopped again on the next tick, so search cannot resume. Gemini's state diagram edge "WaitingForHelp → Enroute (operator rejects)" does not exist.
- **E5. `terminal.cpp:19` truncates `runtime/logs.txt`** when it starts. Never run it against the GUI's runtime dir.

### F. CGO3, FlightLog and decoder bugs

| # | Where | Error |
|---|---|---|
| F1 | `cgo3Client.ts:244-247` | Maps `cam_mode` "1" to photo. racerxdl ties `cam_mode == 1` to recording (`status` and `record_time` are present then). This is unverified either way. `record_time` is also ignored. |
| F2 | `cgo3Client.ts:214-261` | `GET_SPACE_FREE` returns `param`, which is never parsed. |
| F3 | `Cgo3VideoHud.tsx:210`, `contracts.ts:248-251` | The UI sends `SET_WHITEBLANCE_MODE` and calls it a "verified firmware spelling". The cited source documents `SET_WHITEBALANCE_MODE`. The simulator accepts both spellings, which hides the problem. |
| F4 | `contracts.ts:254` | Uses an ISO example of `ISO_100`. The docs say `SET_SH_TM_ISO … value="100"`. The `rval` table (`contracts.ts:154-171`) looks like Ambarella SDK codes and is not in the cited CGO3 docs. Mark it unverified. |
| F5 | `cgo3Client.ts` | There is no live heartbeat, so `connected` only changes on user commands. Requests are not serialized. |
| F6 | `rtspRelay.ts:101-118` | Uses UDP only, with no TCP fallback, reconnect or stall watchdog. The demo ffmpeg starts at boot (`server.ts:86`) and loops forever even when nobody is watching. |
| F7 | `flightLogPlayer.ts:155,205-213` | Duration is computed as `rows×0.5` and playback advances 1 row per 250 ms. Real timestamps are ignored, and playback wraps forever (`:211`). |
| F8 | `flightLogPlayer.ts:42-77` | Missing columns get invented defaults: RSSI −60, 11.8 V, fix 3, IMU 15, f_mode 16. |
| F9 | `server.ts:184-187,414-428` | The synthetic sample flight is labelled telemetry source `FLIGHTLOG_CSV`. |
| F10 | `sr24Decoder.ts:136-141` | The header field named `pan` is really the 802.15.4 Frame Control Field (34881 = 0x8841). The PAN is 0x2CA6. The samples are built with the decoder's own offsets, so tests on them are circular. They are also logged as `observation`. |

### G. UI, brand and accessibility

- **G1. Redrawn logo.** `ManarIcons.tsx:8-31` hand-draws the monogram. The brand rules say "preserve exactly, do not redesign", so use `Logotransparent.png`.
- **G2. Hard-coded colours.** Components contain 55 hard-coded hex colours, which break light mode, for example `#FCA5A5` text on white.
- **G3. Incomplete i18n.** There are only 37 i18n keys, and most UI strings are hard-coded English. The board calls for bilingual chips, alerts and microcopy.
- **G4. Fonts not bundled.** No fonts are bundled and there is no Arabic face. The board's "MANAR Sans / Sans Arabic / Mono" are role names, not font files.
- **G5. Map problems.**
  - It rebuilds every layer 4 times a second.
  - It force-pans every tick, so the user cannot pan.
  - OSM/Esri attribution is turned off (`SearchMap.tsx:91`), which breaks their licences.
  - The "offline map" is only a synthetic grid.
- **G6. Request storm.** The RE workbench refetches evidence and the API surface on every telemetry tick, about 8 requests a second (`ReWorkbenchView.tsx:67-70`).
- **G7. Missing promised UI.** None of these exist: video empty/error state (currently a broken `<img>`), command PENDING→ACK UI, toasts, keyboard shortcuts (R/P/V/Space), `aria-live` alert banners.

### H. Errors in Gemini's written plan

1. It says "10 Hz" and "flight dynamics simulation". The loop is 2 Hz and there is no motion model (E1, E2).
2. It promises "12 verified commands" but lists 13. The real set is 13.
3. It credits mytechnotalent/Reverse-Engineering for an "SR24/ZigBee bit-level parser". That repo is an assembly-language reverse-engineering tutorial (x86/ARM/AVR/RISC-V). The offsets actually come from YuneecGoogleEarth.
4. It calls `SET_WHITEBLANCE_MODE` and the `rval` table "verified". Neither is in the cited sources (F3, F4).
5. It includes a state edge "operator rejects → resume search" that the core cannot perform (E4). The core also has no candidate state at all.
6. It has a "Manual Takeover / RTL Preempt" anchor. The GUI cannot command the Q500 (C5).
7. It promises a "100% offline map" (only a synthetic grid exists) and "zero external fonts" (fonts are not bundled).
8. Its "Unified Hardware + Core Sim" mode synthesizes Q500 telemetry, which breaks its own REA rule (C1).
9. It runs the core inside the repo, which dirties tracked files (D5).
10. Its verification relied on tests that were never written (B4).

**Corrections to the 5 design answers.**

- **Primary action.** The primary action is to monitor and review candidates. Real RTL and takeover happen on the ST10+ only: the SMART/ANGLE/HOME switch and START/STOP. The GUI shows that procedure instead of pretending to control the aircraft.
- **Data rates.**

  | Source | Rate |
  |---|---|
  | Core | 2 Hz |
  | Bridge push | 4 Hz |
  | FlightLog | 2–5 Hz, irregular |

- **Mission stages.** Use the brand board's set: TAKEOFF, CLIMB, SEARCH, DETECT, APPROACH, HOVER AND VERIFY, ALERT, MARK OR GUIDE, RETURN TO HOME.

---

