# xTerra DAQ

**A high precision multi channel data acquisition (DAQ) and diagnostic board for robots.**

Built by Team 5624 for the xTerra Robotics problem statement at Inter IIT Tech Meet 15.0.

![Top view of the board](docs/images/board_top.png)

A robot's battery, motor drivers and networks each report their own telemetry. This board measures them independently: battery voltage and current, 25 temperatures, two CAN FD buses and Ethernet, all stamped by one clock and streamed to a laptop over a single isolated USB-C cable.

> **Project status:** the design is complete and ready for fabrication, but no board has been built yet. Every figure below comes from calculation or simulation, not from hardware measurement. The firmware plan is complete, but firmware source code has not been written.

## Key figures

| Area | Required | This design |
|---|---|---|
| Voltage | up to 100 V | 0 to 105.3 V, 16.58 effective bits (0–200 kHz) |
| Current | 160 A peak, 200 A preferred | ±218 A, 16.15 effective bits (0–200 kHz) |
| Sampling | ≥ 1 MSPS per channel, 2 preferred | 2 MSPS, voltage and current at the same instant, 20-bit |
| Temperature | ≥ 25 channels, −20 to +200 °C, ±0.40 °C | 25 channels at 100 Hz; 0.081 °C typical, 0.348 °C worst case |
| CAN FD | 2 buses, up to 8 Mbps | 2 buses, 8 Mbps |
| Ethernet | optional | 10/100 Mbps, M12 connector |
| Laptop link | USB 2.0, real time | USB 2.0 High-Speed, isolated; 12.78 of 35 MB/s used |
| Programmable I/O | ≥ 6 pins | 8 pins |
| Power | – | 2.387 W, all from the USB-C port |
| Board | – | 185 × 130 mm, 4 layers, 637 footprints |
| Cost | – | about Rs. 41,900 for one unit, Rs. 37,000 each in a batch of 10 (estimate, Dec 2026) |

Design checks: **0 ERC errors and 0 DRC violations**. The ERC warnings are explained in [ERC_DRC_Reports](02_Design_Files/ERC_DRC_Reports).

## How it works

![Block diagram](docs/images/block_diagram.png)

- **Three isolated zones.** The voltage/current front end floats at battery negative on its own island, the microcontroller sits on the robot's ground, and the USB port sits on the laptop's ground. Only digital signals and isolated power cross between them.
- **Digitise first, then isolate.** A dual 20-bit ADC (AD4630-20) samples on the island, and digital isolators carry its data across. This avoids the noise and bandwidth limits of analog isolators.
- **Clock made next to the ADC.** The sample clock never crosses an isolator, so isolator jitter cannot affect the measurement.
- **Thermistors powered only while being read.** Each probe is on for 6 % of the time, which keeps self-heating error under 0.1 °C.
- **One time base.** An STM32H7R3 stamps every sample and message with a 100 ns tick, so a current spike can be matched to the CAN message that caused it.

## Firmware Architecture (Planned)

No firmware source code is submitted per the problem statement. The [standalone firmware plan](07_Firmware_Plan/Firmware%20Plan.pdf) was developed **subsystem by subsystem**—each circuit block designed independently and then merged into a unified guide—targeting the **STM32H7R3Z8Tx (300 MHz)** with a modular, non-blocking C architecture:

- **Board pin map (Block 1):** Centralizes pin, clock, and power constants across all subsystems (AD4630-20 SPI link, 25 thermistor internal ADC channels, dual CAN-FD buses, full-duplex Ethernet, 8 AUX/GPIO pins, fan tachometer, and USB/power).
- **Unified time base:** A shared 64-bit `t_ticks` counter on TIM4 (10 MHz, 100 ns resolution) timestamps every ADC sample and bus frame for cross-channel correlation.
- **Modular, non-blocking lanes:** Each subsystem runs independently with hardware-timed DMA and built-in validation modes (mock USB, synthetic `SET_MODE` streams, and ADC test patterns) before merging into the shared `0xA55A` frame queue.
- **Packetization & transport:** Frames telemetry into a 360 KiB SRAM ring (spilling to 32 MiB PSRAM during stalls) and streams via 2 × 16 KiB SRAM slabs over isolated USB 2.0 High-Speed (12.78 of 35 MB/s).

## Desktop application

![Overview page of the GUI](docs/images/gui_overview.png)

A Next.js interface with an oscilloscope view, digital filtering, thermal monitoring, CAN FD and Ethernet analysis, and recording. It currently runs on simulated data. To try it (Node.js 20 or newer):

```bash
cd 05_Simulations_GUI_Enclosure/GUI
npm ci
npm run dev
```

Then open http://localhost:3000.

## Repository layout

| Folder | Contents |
|---|---|
| [01_Design_Report](01_Design_Report) | The full design report (PDF) and its figures |
| [02_Design_Files](02_Design_Files) | KiCad project, libraries, schematic PDF, ERC and DRC reports |
| [03_Manufacturing](03_Manufacturing) | Gerbers, drill files, bill of materials, JLCPCB order files |
| [04_Calculations](04_Calculations) | Calculations behind the design figures |
| [05_Simulations_GUI_Enclosure](05_Simulations_GUI_Enclosure) | LTspice, MATLAB and Python simulations, the GUI, and the enclosure |
| [06_Pitch_Slides](06_Pitch_Slides) | The final presentation (HTML) |
| [07_Firmware_Plan](07_Firmware_Plan) | Standalone firmware architecture and implementation plan (PDF) |

**New here?** Start with the [design report](01_Design_Report/Design_Report.pdf), then the [schematic PDF](02_Design_Files/Schematic_PDF/xterra_PCB_schematic.pdf).

## Tools

KiCad 10, LTspice, MATLAB, Python, Next.js and TypeScript.
