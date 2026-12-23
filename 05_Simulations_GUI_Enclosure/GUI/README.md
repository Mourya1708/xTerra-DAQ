# xTerra DAQ — Frontend

**High-Precision Multi-Channel DAQ and Diagnostic System for Robotics**

A Next.js frontend for the xTerra DAQ. It behaves like a desktop instrument: an oscilloscope, a CAN FD analyzer, a 25-channel thermal logger, a logic analyzer and a diagnostics console in one application. In this milestone **all data comes from an in-browser simulation engine** (`MockDataProvider`). Nothing talks to USB, firmware or a backend. The architecture is set up so that a future C++ backend can replace the simulator through a WebSocket provider without UI changes (see [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md)).

> Everything shown in the UI is either **simulated**, a **design specification**, an **engineering estimate**, or **pending validation**, and is labelled as such (`SIM` / `SPEC` / `EST` / `PENDING` badges). Nothing is presented as a hardware measurement.

---

## Quick start

Requirements: Node.js ≥ 20 (tested with Node 26) and npm.

For development, install dependencies with `npm i`:

```powershell
npm i
npm run dev          # http://localhost:3000
```

For a clean, reproducible install that follows `package-lock.json` exactly (CI or a fresh demo machine), use `npm ci` instead. It deletes `node_modules` first and does not modify the lockfile.

Production build:

```powershell
npm ci               # or npm i during development
npm run build
npm start            # serves the optimized build on http://localhost:3000
```

Quality gates:

```powershell
npm run typecheck    # tsc --noEmit (strict)
npm run lint         # eslint (next/core-web-vitals + typescript)
npm test             # vitest — 49 unit/integration tests
```

At runtime the app needs no internet access. Fonts (Geist) ship inside the `geist` npm package and are served locally.

### Demo walkthrough (≈ 5 minutes)

1. **Connect** → **Start** in the toolbar. The Overview fills with V/I/P waveforms, the thermal heatmap, CAN load and pipeline status.
2. Scenario **3. High-current transient** → **Signal Analysis** → **Arm**. Each 130–170 A spike is captured with the default trigger (Current ↑ 100 A, 50 ms, 20 % pre-trigger). Open the **Captures** tab and place cursors (click / shift+click).
3. **Digital Filtering**: a 65 536-sample window at 2 MSPS is filtered by a 4th-order Butterworth LPF at 200 kHz. The page shows the spectrum, magnitude/phase response and −3 dB marker, plus the noise metrics.
4. Scenario **12. Thermistor calibration** → **Sensor Calibration**: capture a point at the 25 °C plateau and another at 85 °C, then save. The calibrated reading then matches the bath.
5. Scenario **9. Laptop processing stall** → **System Diagnostics**. The host queue fills, then PSRAM backlog grows to 32 MB, then data loss and sequence gaps appear, and the backlog drains once the stall ends.
6. Scenario **11. Fan failure**: RPM decays → fan fault → internal temperature warning → critical → acquisition stops, optional loads are disabled and a safe shutdown latches. Select another scenario (restores the fan), wait for the board to cool below 65 °C, then **Clear latched fault**.
7. **Record** a few seconds, then play it back on **Recordings & Playback** (timeline scrubbing, speed, event navigation, CSV export).

---

## Implemented features

| Page | Highlights |
|---|---|
| **Overview** | 16 key metrics (V, I, instantaneous and average power, energy, peak I, max temperature, USB, CPU, PSRAM, fan, CAN 1/2, Ethernet, faults, uptime). Synchronized V/I and derived P (= V·I per sample) plots. 25-sensor heatmap, active warnings, recording controls, pipeline, USB history, CAN load and node health, recent events. |
| **Signal Analysis** | Oscilloscope: V/I/P channels, separate or combined layout, timebase from 0.5 ms to 2 s, zoom and pan (drag to zoom when frozen), per-channel manual or auto vertical scale, crosshair readout, A/B cursors with Δt, 1/Δt, ΔV, ΔI, ΔP. Measurements over the visible range: min, max, mean, RMS, p-p, σ, frequency. Edge trigger (auto/normal/single) that really runs on the stream, with capture history. Transient markers, CSV export of the visible range, raw vs display-LPF overlay, FFT (Hann, single-sided peak amplitude, true fs/N axis) in a Web Worker. Display decimation (min/max envelope) is reported separately from the physical rate. |
| **Digital Filtering** | Butterworth IIR LPF (orders 1–8, bilinear transform with pre-warp, biquad SOS) designed for **fs = 2 MSPS**, applied to finite high-resolution windows. Raw/filtered time and frequency comparison, exact magnitude and unwrapped phase response, measured −3 dB point, attenuation at 100/300/650 kHz, RMS and HF-band noise reduction, coefficient table, optional zero-phase filtering. Cutoff limited to 500 kHz (default 200 kHz). |
| **Thermal Monitoring** | 25 channels at 100 Hz, heatmap, multi-channel history (10–120 s), min/max/avg, rate of rise, configurable warning/critical/rise thresholds, open- and short-circuit detection, per-sensor health and calibration status, renaming and group assignment (Battery, Motor, Motor driver, Power connectors, Compute, Other). |
| **Sensor Calibration** | Two-point Beta/R25 wizard (temperatures in K), validation with explicit reasons, R–T curve (nominal/stored/new), test conversion, save/readback/reset/recalibrate, JSON import and export, capture from the live reference bath. Records are stored in browser localStorage only. |
| **CAN FD Analyzer** | Two buses with combined and per-bus views, virtualized frame table (40 k bounded), ID/payload/type filters, pause, auto-scroll, clear, inspector, CSV. Per-ID frame-frequency analysis, request/reply latency, node timeouts and health, utilization, TEC/REC and error state. Simulated TX (single or periodic, std/ext, classical/FD, BRS) that is **blocked until the bus is set to active mode**. DLC and ID validation. |
| **Ethernet Monitor** | Link, speed, rates, counters, FCS errors, dropped captures (capture budget), protocol statistics, throughput history, virtualized packet table, filter and search, details, hex + ASCII view, wire length vs captured length (default 128 B), CSV. |
| **AUX / Logic Analyzer** | 8-pin configuration validated against a **configurable capability map** (pin-map functions, generic GPIO, timer functions marked *unverified*), peripheral grouping and EXTI-line conflicts. 8-trace logic analyzer with timebase, zoom/pan/hold, cursors, edges, frequency, duty, pulse width, and UART/SPI/I²C/PPM annotations. |
| **Recordings & Playback** | IndexedDB sessions (1 s chunks) with custom name, channel selection, duration and storage limits, rename/delete (with confirmation), playback from recorded data only (play/pause, scrubbing, 0.1–10× speed, event navigation, recorded thermal at the playhead), CSV export. |
| **System Diagnostics** | MCU clock/profile, CPU vs the 50 % target reference, USB status/throughput/current, power-good, eFuse, ADC, DMA overruns, CRC, sequence gaps, lost samples, SRAM/PSRAM/host-queue occupancy, CAN/Ethernet errors, fan, board temperature. Pipeline diagram with rates and occupancy, trend plots, data-rate budget, fault history, specification table with provenance. |
| **Settings** | Appearance, acquisition, channels, MCU profile (300 MHz default / 400 MHz qualification pending, nothing else), thermistors, calibration, thresholds, CAN, Ethernet, AUX, filter, trigger, recording, simulation. Everything is validated before it is applied, persisted to localStorage, and resettable per section or globally. Each section is labelled *UI only*, *Applied to simulator* or *Future hardware command*. |

Global shell: collapsible sidebar, status bar (connection, acquisition, recording, uptime, USB throughput, fault counts, SIMULATION badge, theme), and toolbar (connect/disconnect, start/stop, **pause view** — distinct from stop —, record, trigger dialog, scenario selector and restart, latched-fault clearing). Acquisition state survives page navigation. Stale-data and safe-shutdown banners appear app-wide.

---

## Architecture

```
app/                      Next.js App Router routes (thin wrappers)
components/
  layout/                 shell: sidebar, status bar, toolbar, providers
  charts/                 uPlot wrapper, waveform chart, trend/XY charts
  instrumentation/        panels, metrics, meters, badges, trigger dialog
  ui/                     shadcn-style primitives (Radix + Tailwind)
features/<page>/          one folder per page (overview, signals, filtering, …)
lib/
  config/                 hardware.ts (single source of truth), defaults, validation, nav
  data-provider/          DAQDataProvider interface, MockDataProvider, WebSocket placeholder
  simulation/             engine + electrical/thermal/CAN/Ethernet/AUX/pipeline models
  dsp/                    FFT, Butterworth, stats, trigger, min/max decimation, worker client
  buffers/                Float32 ring buffer, bounded queue
  live/                   data bridge, live stores (outside React), controller
  storage/                IndexedDB recording DB, recorder, playback
  thermal/ can/ aux/      domain math and validation
stores/                   Zustand: settings (persisted), calibration (persisted), daq (low-rate)
types/daq.ts              shared typed data model
workers/dsp.worker.ts     FFT / filter-demo worker
tests/                    vitest suites
```

**Data flow**

```
SimulationEngine ──tick(20 ms)──► MockDataProvider ──typed streams──► DataBridge
   (virtual device clock,                                   │
    pipeline/backlog model)                                 ├─► Float32 ring buffers (V, I, P = V·I)   ← charts pull at 15–60 FPS
                                                            ├─► thermal / CAN / Ethernet / AUX live stores ← views poll at 2–4 Hz
                                                            └─► Zustand (status, diagnostics, metrics, events) at ≤ 4 Hz
Recorder ──(subscribes to the provider directly)──► IndexedDB
```

* High-rate samples never enter React state. Charts read the ring buffers on `requestAnimationFrame` and decimate to the pixel width with a min/max envelope.
* Power is **always derived** as `V[k]·I[k]` from the same sample index; energy is the integral of that power.
* The provider is the only data source. Switching to the backend means constructing a `WebSocketDataProvider` in `lib/data-provider/index.ts`.

### Rates kept separate

| Rate | Value | Where |
|---|---|---|
| Physical V/I acquisition | 2 MSPS / channel (design spec) | `RATES.physicalHz` |
| Simulated live stream | 200 kSPS / channel | `RATES.simStreamHz` |
| High-res demonstration windows | 2 MSPS (finite) | `requestHighResWindow()` |
| Transport (modelled) | ≈ 12.8 MB/s produced, 35 MB/s USB target | pipeline model |
| Plot refresh | 15/30/60 FPS (setting) | chart wrapper |
| Dashboard metrics | 4 Hz | `RATES.metricsHz` |
| Thermistor acquisition | 100 Hz × 25 | engine; UI refresh 2–4 Hz |

---

## Testing

`npm test` runs 49 tests in 5 suites:

* **thermistor**: Beta/R25 two-point maths (Kelvin), R→T round trip, invalid-input rejection, open/short classification.
* **dsp**: Butterworth pole Q against published tables, unity DC gain, −3.01 dB at fc for orders 1–8, analytic biquad coefficients, roll-off, inadequate-sampling rejection, tone removal, filter-demo metrics, FFT bin axis and amplitude scaling, statistics, frequency estimation, trigger detection (hysteresis, incremental, falling), capture geometry, min/max envelope spike preservation.
* **buffers-can**: ring buffer wrap and overflow, bounded queue, CAN FD DLC mapping, ID/length/BRS validation, hex parsing, BRS timing, AUX capability/EXTI/peripheral-group conflicts.
* **engine**: no V/I samples before start or after stop, determinism for a fixed seed, 100 Hz × 25 thermal scans, CAN counters equal generated frames, motor-start current/voltage correlation, host stall → queue → PSRAM → data loss, USB interruption → no delivery and stale diagnostics, the full fan-failure sequence including latch, clearance conditions and restart, CAN TX passive/active gating plus periodic start/stop, 2 MSPS window.
* **recording**: record → IndexedDB (fake-indexeddb) → playback reproduces the decimated recorded samples exactly, derived power, CSV, rename/delete, max-duration enforcement, configuration validation.

---

## Known limitations

* Data is simulated. The values are physically plausible demonstration assumptions ([SIMULATION_ASSUMPTIONS.md](SIMULATION_ASSUMPTIONS.md)), not robot telemetry.
* The live stream is 200 kSPS (decimated view). 2 MSPS is available only as finite on-demand windows. The 200–500 kHz LPF is demonstrated on those windows, never continuously.
* The simulation runs on the main thread (light: ≈ 4 000 V/I samples per 20 ms tick). FFT and filter demos run in a Web Worker.
* Browser recordings are decimated (5–50 kSPS) and bounded (default 120 s per session, 256 MB total).
* The trigger runs on the 200 kSPS stream. Hardware/backend triggering would use full-rate data.
* Calibration is stored in localStorage and is **not** written to device EEPROM or NOR flash.
* AUX timer and alternate-function capabilities are unverified and live in `lib/gpio/capabilities.ts`.
* No performance benchmarks are claimed. Observed in development: the UI stays responsive at 1366×768 with all streams active.
* `WebSocketDataProvider` is a typed placeholder only.

See [BACKEND_INTEGRATION.md](BACKEND_INTEGRATION.md) for the proposed backend contract.
