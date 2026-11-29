<div align="center">

  <img src="assets/Images/Branding/GitHub README Header.png" alt="MANAR Search & Rescue Drone Header" width="100%" />

# MANAR / منار

**Supervised-Autonomy Multisensor Search-and-Rescue System**

[![License: Proprietary](https://img.shields.io/badge/License-Proprietary-yellow.svg)](LICENSE.md)
[![C++17](https://img.shields.io/badge/C%2B%2B-17-00599C.svg?logo=c%2B%2B)](core/)
[![JSON](https://img.shields.io/badge/JSON-Runtime%20%26%20Messaging-000000.svg?logo=json&logoColor=white)](core/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ground%20Station-3178C6.svg?logo=typescript&logoColor=white)](gui/)
[![Landing Page](https://img.shields.io/badge/Website-Live-brightgreen)](https://iamoumaribrahim.github.io/manar-search-rescue-drone/)

</div>

> **PROPRIETARY BY DEFAULT · SELECTED COMPONENTS MAY BE OPEN-SOURCED WHEN EXPLICITLY MARKED**
>
> MANAR is independently created and owned by **Oumar Ibrahim**.
> Unless explicitly licensed otherwise, all source code, engineering material,
> algorithms, documentation, and project assets in this repository are proprietary.

<h2 align="center">Component Overview</h2>

<p align="center">
  <img
    src="assets/Images/Branding/System Component Overview.png"
    alt="MANAR multisensor search-and-rescue system component overview"
    width="820"
  />
  <br />
  <em>MANAR Multisensor System Component Overview</em>
</p>

### Multisensor System Components

| Component | Primary Role |
| :--- | :--- |
| **Thermal** | Person/heat detection |
| **RGB/day** | Daytime detection/verification |
| **Low-light/IR** | Night visual confirmation |
| **24 GHz FMCW** | Presence, range, motion, breathing |
| **Speaker + mic** | Prompt, listen, direction finding |
| **Passive RF** | Detect/correlate device emissions |
| **Amber beacon** | 360° visual alert |
| **White strobe** | Directional visual guidance |
| **Downward spotlight** | Close-range illumination |
| **Heliograph mirrors** | Passive daylight signaling |
| **Smoke marker** | Location/wind marking |

### Repository Map

| Directory / File | Description |
| :--- | :--- |
| [`core/`](core/) | Deterministic C++ control system & flight state engine |
| [`perception/vision/`](perception/vision/) | Visual target detection, models (YOLO11n / D-FINE-N), and benchmark suite |
| [`perception/mamba/`](perception/mamba/) | Mamba SSM temporal multi-sensor fusion research |
| [`gui/`](gui/) | Operator Ground Control Station (GCS): local bridge and web dashboard |
| [`landing-page/`](landing-page/) | Project website |
| [`docs/`](docs/) | Technical paper, operator manual, and reference library |
| [`assets/`](assets/) | Shared branding, diagrams, and video evaluation datasets |
| [`SECURITY.md`](SECURITY.md) | Security policy |
| [`LICENSE.md`](LICENSE.md) | Licensing terms |

### Key Architectural Decisions

#### Implemented & Benchmarked Subsystems
| Subsystem / Decision | Validation & Rationale |
| :--- | :--- |
| **YOLO11n Edge Detector** | Empirically selected via multi-spectral benchmark (~29.2 ms CPU latency, ~1.73× faster than D-FINE-N, 0 false alarms on clutter, ~2.6M params) for real-time edge person detection. |
| **Greedy Route Heuristic** | Fast, deterministic $O(n^2)$ waypoint sequencing for multi-sector search planning with plan locking and operator override privilege. |
| **Deterministic C++ State Core** | State-locked 2 Hz (500 ms tick) flight state machine with a kinematic motion model, structured JSON command arbitration, and battery-reserve Return-to-Launch (RTL) preemption. |

#### Planned & Investigated Architecture
| Area / Concept | Current Scope & Rationale |
| :--- | :--- |
| **Mamba SSM Temporal Fusion** | Investigating linear $O(L)$ selective state spaces for real-time temporal verification across multi-sensor feature windows as a candidate escalation gate. |
| **1D CNN Feature Projection** | Planned feature compressor to align 2D visual candidates into compact 1D embeddings alongside acoustic, radar, and RF anomaly streams. |
| **Two-Level Passive RF** | Proposed architecture: Level 1 CFAR anomaly triggering + Level 2 signal derivative trend tracking ($\Delta S_k$). |
| **Multi-Tiered Telemetry** | Planned adaptive transmission rate policy (1–2 Hz baseline, 5 Hz proximity, on-event escalation) to prevent RF link saturation. |

---

<div align="center">

<img src="assets/Videos/demo.gif" alt="MANAR Autonomous Flight and Terminal Demo" width="900">
<br/><br/>
<img src="assets/Videos/demo2.gif" alt="MANAR Visual Detection Demo" width="900">

</div>

---

## Operator Ground Control Station

<div align="center">

<img src="gui/docs/media/gcs-demo.gif" alt="MANAR ground control station: planning a search, starting it, and reviewing a person detection" width="900">

<sub>Recorded in development mode: a training video stands in for the live camera.</sub>

</div>

The [`gui/`](gui/) dashboard gives the operator one screen:
- a satellite map and the CGO3 camera feed, side by side;
- aircraft vitals;
- YOLO11n detections, each with the exact frame the model scored;
- mission control of the C++ core, step by step.

Return-home and Land stay one click away on every view, and the ST10+ remains the manual override. The dashboard works in English or Arabic, in a dark or light theme. See the [GCS README](gui/README.md) for setup, field use and the hardware checklist.

---

## Quick Start

> **Requirements:** C++17 compliant compiler (`g++` / MinGW-w64, Clang, or MSVC) on Windows 10/11, Linux, or macOS. See the **[Operator Guide](docs/OPERATOR_GUIDE.md)** for a full mission walkthrough.

```powershell
cd core && mkdir -p build
g++ -std=c++17 apps/control.cpp system/shared.cpp system/flight.cpp system/components.cpp system/drone.cpp system/mission.cpp system/route_optimizer.cpp -I. -Ithird_party -o build/control.exe
g++ -std=c++17 apps/terminal.cpp -I. -Ithird_party -o build/terminal.exe
g++ -std=c++17 apps/setup.cpp   -I. -Ithird_party -o build/setup.exe
# Terminal 1: .\build\control.exe  |  Terminal 2: .\build\terminal.exe
```

**Ground control station** (Node.js 22+, `ffmpeg`), served at http://localhost:5173:

```bash
cd gui && npm install && npm run core:build && npm run dev
```

---

## Project Milestones

- [x] **System Architecture & Safety Specification**: Conceptual 10-stage lifecycle, SWaP constraints, safety invariants, and modular repo hierarchy.
- [x] **Deterministic C++ Control Core (`core/`)**: 2 Hz flight state machine with a kinematic motion model, greedy route optimizer, failsafe RTL preemption, JSON IPC, and interactive terminal.
- [x] **Edge Visual Perception & Benchmark (`perception/vision/`)**: Multi-spectral SAR video benchmark, locked YOLO11n ONNX inference engine (~29 ms CPU latency).
- [x] **Project Presentation & Website (`landing-page/`)**: Responsive project landing page, system diagrams, and public repository showcase.
- [ ] **Temporal Multi-Sensor Fusion (`perception/mamba/`)**: Mamba SSM sequence modeling across synchronized visual, radar, RF, and acoustic streams.
- [x] **Operator Ground Control Station (`gui/`)**: React / TypeScript dashboard with satellite mapping, CGO3 camera feed, YOLO11n detection review, and step-by-step mission control of the core. Field validation on the Q500 hardware is still pending.
- [ ] **Airframe Engineering & Hardware Validation**: Component mass/power budgets, 3D CAD modeling, and propulsion validation for 1-hour active search.
- [ ] **Academic Publication (`docs/paper/`)**: LaTeX technical paper, benchmark analysis, and formal dissemination.

---

## Ownership and License

Copyright © 2026 Oumar Ibrahim. All rights reserved.

Unless explicitly stated otherwise, all materials in this repository are
proprietary and governed by the MANAR Proprietary Software and Materials License.

Selected files, components, or directories may be released under separate
open-source licenses. Any such license applies only to the material explicitly
identified as being covered by it.

See the [LICENSE](LICENSE.md) and any applicable file or directory license notices for
the complete terms.
