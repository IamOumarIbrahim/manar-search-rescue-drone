<div align="center">

# MANAR: An Evidence-Scoped Software Testbed for Human-Supervised Aerial Search and Rescue

**Oumar Ibrahim** — University of Sharjah

![Status](https://img.shields.io/badge/Status-Research-black)
![C++](https://img.shields.io/badge/C%2B%2B-17-black)
![Python](https://img.shields.io/badge/Python-3.10%2B-black)
![License](https://img.shields.io/badge/License-Proprietary-black)

<img src="docs/paper/figures/detector_qualitative_comparison.png" alt="Qualitative comparison of D-FINE-N and YOLO11n on search-and-rescue video" width="800">

*Figure 1: Frame-aligned qualitative comparison on an aerial search clip showing person detection with YOLO11n versus D-FINE-N.*

</div>

## Summary

Search and rescue (SAR) unmanned aircraft must automate repetitive area coverage without allowing noisy perception to make autonomous life-critical decisions. MANAR (Multi-sensor Autonomous Navigation and Aerial Rescue) provides an evidence-scoped software testbed that isolates implemented control software from unverified physical flight claims. The system couples a deterministic C++17 flight control core featuring Haversine navigation, nearest-neighbor route heuristics, plan locking, and return-to-launch (RTL) safety logic with ONNX Runtime visual detection harnesses. In a zero-shot diagnostic benchmark across 26 SAR video clips (6,240 frames), YOLO11n achieves 29.25 ms CPU session latency and flags persons in 12 of 15 positive clips with zero false alarms on negative clutter clips.

## Key results

YOLO11n provides lower inference latency and higher positive-scenario detection coverage than D-FINE-N across 26 evaluation clips while both models achieve zero false detections on negative clutter.

| Model | Parameters | Input Size / px | Session Latency / ms | Processing Rate / FPS | Positive Clips Detected | Negative False Alarms |
|---|---:|:---:|---:|---:|:---:|:---:|
| **YOLO11n (Selected)** | ~2.6M | 640 × 640 | **29.25** | **34.19** | **12 / 15** | **0 / 11** |
| D-FINE-N (Baseline) | ~4.0M | 640 × 640 | 50.53 | 19.79 | 6 / 15 | 0 / 11 |

Greedy nearest-neighbor sector ordering produces tours that are 4.63% to 11.09% longer on average than 2-opt local search across 500 fixed-seed synthetic layouts.

| Search Locations ($n$) | Trials | Greedy Mean Distance / km | 2-Opt Mean Distance / km | Relative Excess / % |
|---:|---:|---:|---:|---:|
| 5 | 100 | 11.42 | 10.92 | 4.63 ± 5.30 |
| 8 | 100 | 14.75 | 13.69 | 7.97 ± 7.41 |
| 10 | 100 | 16.15 | 14.90 | 8.61 ± 8.12 |
| 15 | 100 | 19.50 | 17.96 | 8.56 ± 7.13 |
| 20 | 100 | 21.81 | 19.63 | 11.09 ± 7.63 |

## Figures

<p align="center">
  <img src="docs/paper/figures/yolo11n_sar_detection.png" alt="YOLO11n SAR Detection" width="750"><br>
  <em>Figure 2: Real-time person candidate bounding-box detection under multi-spectral thermal and infrared aerial imagery.</em>
</p>

<p align="center">
  <img src="assets/Images/Paper/fig3_lawnmower_and_route.png" alt="Lawnmower sweep and route geometry" width="750"><br>
  <em>Figure 3: Lawnmower sweep geometry within a search sector (left) and greedy waypoint sequence connecting sectors to home (right).</em>
</p>

## Reproduce

The testbed requires Python 3.10+ for benchmarks and a C++17 compiler (`g++`, Clang, or MSVC) for the control core.

```bash
# Clone the repository
git clone https://github.com/IamOumarIbrahim/manar-search-rescue-drone.git
cd manar-search-rescue-drone

# Run the route planning benchmark (500 fixed-seed layouts)
python docs/paper/reproducibility/route_benchmark.py

# Build the C++ deterministic flight control core
cd core && mkdir -p build
g++ -std=c++17 apps/control.cpp system/shared.cpp system/flight.cpp system/components.cpp system/drone.cpp system/mission.cpp system/route_optimizer.cpp -I. -Ithird_party -o build/control
g++ -std=c++17 apps/terminal.cpp -I. -Ithird_party -o build/terminal
g++ -std=c++17 apps/setup.cpp -I. -Ithird_party -o build/setup
```

<details>
<summary>Repository layout</summary>

```text
├── core/                  # Deterministic C++17 flight control core and state engine
│   ├── apps/              # Flight control daemon, interactive terminal, and setup tool
│   ├── system/            # Flight dynamics, mission states, and route optimizer
│   └── runtime/           # JSON inter-process communication exchange files
├── perception/            # Multi-spectral vision detectors and ONNX Runtime harnesses
│   └── vision/            # YOLO11n integration module, benchmarks, and model artifacts
├── gui/                   # React and TypeScript operator ground control station
├── docs/                  # LaTeX paper manuscript, operator manual, and benchmarks
└── assets/                # Visual datasets, evaluation media, and brand graphics
```

</details>

## Citation

```bibtex
@misc{ibrahim2026manar,
  author       = {Oumar Ibrahim},
  title        = {{MANAR: An Evidence-Scoped Software Testbed for Human-Supervised Aerial Search and Rescue}},
  institution  = {University of Sharjah},
  year         = {2026},
  howpublished = {\url{https://github.com/IamOumarIbrahim/manar-search-rescue-drone}}
}
```

## Affiliation & License

Oumar Ibrahim, University of Sharjah. Source code and project assets are governed by the [MANAR License](LICENSE.md).
