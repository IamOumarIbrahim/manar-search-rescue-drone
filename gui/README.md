# MANAR Ground Control Station

The operator dashboard for MANAR. A local Node bridge talks to the MANAR core, the CGO3 camera, the SR24 radio sniffer and the YOLO11n person detector. A React client shows everything on one screen.

![Planning a search, starting it, and reviewing a person detection](docs/media/gcs-demo.gif)

<sub>Recorded in development mode (`MANAR_DEV_SIM=1`): a training video stands in for the CGO3 feed, and the aircraft is the MANAR core's motion model.</sub>

| Mission in progress | Detection review |
|---|---|
| ![Cockpit during a search: route, aircraft vitals, detections](docs/media/cockpit.jpg) | ![The exact frame the detector scored, enlarged, with its box](docs/media/review.jpg) |

![Light theme before a mission, with no camera connected](docs/media/light.jpg)

## What the operator sees

- **Mission**: the map and the camera feed share the main area. Click the small one to swap them. Beside them are the aircraft vitals (battery, altitude, speed, distance home), the detections, and the mission controls for the current phase only. Each detection shows the exact frame the model scored, with its box. Click it to enlarge. The live video carries no boxes: the detector runs about a second behind it, so a box drawn there would point at the wrong spot.
- **Payloads**: CGO3 camera controls and the sensor and signal payload switches. Signals (beacon, strobe, spotlight, speaker, smoke) ask for confirmation.
- **Log**: the event log of the core and the bridge.
- **System**: link status and restarts, mission settings profiles, flight-log replay, and engineering tools (CGO3 API, SR24 frame decoder, evidence ledger).

**RTL** and **Land** stay in the side rail on every view. The manual override is always the ST10+: the HOME switch returns the aircraft and ANGLE flies it by hand.

Keyboard: `R` return home (asks first), `P` photo, `V` start or stop recording.

## What is connected today

- **Mission computer**: the MANAR core (C++, [`../core`](../core)). Its aircraft position, speed and battery come from its own motion model. It is not connected to a flight controller, and the Q500 does not accept commands from MANAR. Mission commands change the core's state, not the aircraft's.
- **Camera**: CGO3 over its Wi-Fi at `192.168.42.1` (CGI commands and the RTSP stream).
- **Aircraft telemetry**: live from the SR24 radio sniffer (TI CC2531 + `whsniff`). After a flight, it comes from the ST10+ `FlightLog` CSV.
- **Person detection**: YOLO11n ([`../perception/vision/models/yolo11n.onnx`](../perception/vision/models)) on the camera feed. A candidate does nothing until the operator confirms it.

## Requirements

- Node.js 22 or later, and npm
- g++ with C++17 (to build the core)
- `ffmpeg` and `ffprobe` on `PATH` (video relay and detector)
- Optional: `whsniff` and a TI CC2531 dongle with the sniffer firmware (SR24 telemetry)

## Setup

```bash
cd gui
npm install
npm run core:build
cp config/hardware.example.json config/hardware.local.json
```

Fill in your unit's serial numbers and CGO3 MAC in `config/hardware.local.json`. The file is git-ignored, and the System view shows it.

## Run

```bash
npm run dev
```

This starts the bridge (reloads on change) and the dashboard at http://localhost:5173.

For a field laptop, build once and serve the built dashboard from the bridge at http://127.0.0.1:4310:

```bash
npm run build
npm start
```

The bridge listens on `127.0.0.1:4310` only. The core runs in `gui/.runtime/core` with the repository's `core/configs`, so it never modifies tracked files.

## In the field

1. Join the laptop to the CGO3 5.8 GHz Wi-Fi. The Camera dot turns green and the video starts by itself.
2. For live telemetry, plug in the CC2531. Open **System → Links → Telemetry radio** and select **Scan channels**, then **Start** on the channel that shows Q500 frames. Use the sniffer on the ground only, with the props off.
3. After the flight, open **System → Flight logs** and load `Telemetry_*.csv` from the ST10+ microSD (`FlightLog/` folder).

## Offline map

The CGO3 Wi-Fi has no internet, so online map tiles will not load in the field. Put XYZ tiles at `gui/tiles/{z}/{x}/{y}.png` and the map offers an **Offline** layer. For example, `gdal2tiles.py --xyz` creates them from your own imagery. Make sure you have the right to use the imagery offline. The folder is git-ignored.

## Development mode

```bash
MANAR_DEV_SIM=1 npm run dev
```

This turns on the CGO3 simulator, the training videos, the synthetic FlightLog sample and the sample SR24 frames, and the dashboard shows a **DEV** badge. In the default mode none of these exist: the API refuses them.

To play a training video in development mode:

```bash
curl -X POST http://127.0.0.1:4310/api/video/source -H 'Content-Type: application/json' -d '{"target":"file","name":"RGB Partially Concealed Rescuee.mp4"}'
```

## Before field use

These checks need the real hardware. Keep the props off and never arm the motors.

1. **CGO3 responses**: save the JSON from `INDEX_PAGE`, `GET_STATUS` and `GET_SPACE_FREE` as test fixtures.
2. **White balance spelling**: try `SET_WHITEBALANCE_MODE` and `SET_WHITEBLANCE_MODE`, and keep the one that returns `rval: 0`. You can switch the spelling in **System → Engineering**.
3. **Recording state**: confirm what `cam_mode` reports while recording and in photo mode.
4. **RTSP latency**: measure `rtsp://192.168.42.1/live` over TCP and over UDP.
5. **FlightLog**: load a real `FlightLog/` export. Check that the duration and the maximum altitude match the file.
6. **SR24 capture**: record with the CC2531 to confirm the channel and the byte alignment of the decoded frames.
7. **Override wording**: check the ST10+ override wording against the Q500 4K manual.

## Tests

```bash
npm run check
```

This runs the typecheck and all tests, including integration tests against the real core binary.

## Layout

| Path | Contents |
|---|---|
| `bridge/` | Express + WebSocket server: core supervisor and command queue, CGO3 client, RTSP relay, FlightLog player, SR24 sniffer, YOLO11n detector |
| `client/` | React dashboard |
| `shared/` | Types and logic shared by bridge and client |
| `tests/` | Vitest suites |
| `config/` | `hardware.example.json` (committed) and `hardware.local.json` (git-ignored) |
| `docs/AUDIT.md` | Audit of the first draft of this GUI |
