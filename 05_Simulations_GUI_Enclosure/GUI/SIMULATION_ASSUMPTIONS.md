# Simulation Assumptions

Every number on this page is a **demonstration assumption** used by the in-browser simulator (`lib/simulation/*`). None of them is robot telemetry or a measured property of the xTerra hardware. Finalized hardware figures are in `lib/config/hardware.ts` and are labelled `SPEC`, `EST` or `PENDING` in the UI.

## Clock, determinism and rates

| Item | Value | Notes |
|---|---|---|
| Virtual device clock | µs resolution, advanced by real elapsed time (capped at 100 ms per tick) | one clock for every subsystem |
| Engine tick | 20 ms | `RATES.engineTickMs` |
| Plant control rate | 1 kHz | slow state: load current, V_oc, R_int, ripple amplitude |
| Live V/I stream | 200 kSPS / channel | anti-aliased display stream (no content above 100 kHz) |
| High-res windows | 2 MSPS, ≤ 131 072 samples | include HF content (EMI tone, switching ringing) |
| Random numbers | seeded Mulberry32 + stateless hash noise | seed in Settings → Simulation (default 152026) |

Fast signal content is an analytic function of time, so any sample can be regenerated at any rate. That property is what makes the 2 MSPS windows and the backlog replay after a USB outage consistent with the live stream.

## Electrical model (battery / main power path)

* `I(t) = I_base(t) + Σ transients(t) + ripple(t) + noise`
* `V(t) = V_oc − R_int · I_lf(t) + noise` (I_lf = current without noise). Voltage sag is therefore correlated with current by construction.
* `P(t) = V(t) · I(t)`, computed downstream per sample, never generated independently. Energy = ∫P dt.

| Parameter | Assumption |
|---|---|
| Open-circuit voltage | 50.2 V (48–50 V terminal under load) |
| Internal resistance | 28 mΩ nominal |
| Loaded current | 48 A ± 9 A (9 s period) ± 4 A (2.3 s) + Ornstein–Uhlenbeck noise (τ 0.8 s) |
| Regenerative braking | ≈ −24 A for 1.2 s every 10–14 s |
| PWM ripple | 20 kHz triangle, amplitude 2.2 A + 2.5 % of load |
| Moderate transients | +18…38 A, rise τ 60–120 µs, decay τ 2–5 ms, every 2.5–5 s |
| Stream noise | 0.08 A, 6 mV (σ) |
| High-res extras | 300 kHz EMI tone (0.45 A / 60 mV), 650 kHz ringing after each switching edge (1.6 A / 0.35 V, τ 1.8 µs), noise 0.18 A / 12 mV |

## Scenarios

| # | Scenario | Behaviour |
|---|---|---|
| 1 | Normal | as above |
| 2 | Motor startup | 8 s cycle: idle 3 A → inrush transient ≈ 138–148 A (rise τ 80 µs, decay τ 22 ms) + ramp to 60 A (τ 0.6 s) → regen −15 A → idle |
| 3 | High-current transient | +88…122 A spikes above base (≈ 130–170 A total), rise τ 25–60 µs, decay 1.8–4 ms, every 1.2–2 s |
| 4 | Battery voltage sag | R_int 28 → 85 mΩ and V_oc 50.2 → 47.6 V over 8 s, load steps 55 ↔ 92 A every 3 s; `VOLTAGE_SAG` below 45 V for > 50 ms |
| 5 | Thermistor overheating | motor-driver sensors T13–T16 heat toward +45…70 °C above normal (T14 hottest, ≈ 110 °C); at 25 s T19 reads open circuit (simulated cable damage) |
| 6 | CAN node timeout | BMS (bus 2, request 0x300 → reply 0x381) stops replying after 3 s; 20 ms timeout |
| 7 | High CAN utilization | flood node 0x050 (64 B FD, no BRS, every 650 µs) on bus 1 → > 85 % load, 0.4 % error frames, rising TEC |
| 8 | Ethernet burst | +7 600 pkt/s of 1 442-byte UDP (≈ 87 Mbit/s) for 12 s of every 20 s |
| 9 | Laptop processing stall | host processing stops for 5 s of every 20 s |
| 10 | USB interruption | link down from 2 s to 6 s after scenario start; device buffers to PSRAM and drains afterwards |
| 11 | Fan failure | fan fails at 3 s (see below) |
| 12 | Thermistor calibration | all probes in a reference bath alternating 25 °C / 85 °C plateaus (45 s dwell, bath τ 4 s, probe contact τ 3 s) |

## Thermal plant

* Per-group first-order model: `T_target = 26 °C + offset + k·I²_avg + scenario extra`.

| Group | k (°C/A²) | τ | offset |
|---|---|---|---|
| Battery | 0.0035 | 90 s | 3 °C |
| Motor | 0.011 | 60 s | 6 °C |
| Motor driver | 0.009 | 30 s | 8 °C |
| Power connectors | 0.005 | 40 s | 2 °C |
| Compute | 0 | 50 s | 20 °C |
| Other | 0.001 | 120 s | 1 °C |

* Group membership follows the user-editable assignment (it is not a physical position).
* Probes: NTC with true β = 3950 K ± 1.2 % and R25 = 10 kΩ ± 1 % per probe (seeded). The default conversion uses the nominal values, so uncalibrated readings carry realistic errors that two-point calibration removes.
* Measurement noise: 0.05 % of R per reading.
* Electrical fault thresholds (host-side classification): **open** when R ≥ 1 MΩ (or infinite), **short** when R ≤ 20 Ω. For reference, a nominal 10 k/3950 probe reads ≈ 106 kΩ at −20 °C and ≈ 74 Ω at 200 °C.
* Default alarm thresholds: warning 70 °C, critical 90 °C, rate of rise 1 °C/s (all configurable).

## Data pipeline model

| Item | Assumption |
|---|---|
| Produced data | V/I 2 × 2 MSPS × 3 B = 12 MB/s + thermal 2 500 × 3 B/s + CAN (≈ 40 B/frame) + Ethernet captures (len + 24 B) + AUX edges (9 B) + 4 % framing ≈ 12.7 MB/s |
| USB application throughput | 35 MB/s (design target) |
| Internal SRAM buffers | 256 KiB (ping-pong) |
| PSRAM | 32 MB, used **only as backlog** when USB cannot drain |
| Host queue | 16 MiB bounded; host processing 80 MB/s when not stalled |
| Loss | when PSRAM is full, newest data is dropped → lost samples, DMA overrun counter, sequence gap |
| Ethernet capture budget | 4 000 captured packets/s over USB; excess counted as dropped captures |

## CAN traffic

* Bus 1 (1 / 5 Mbps): four motor-controller status frames 0x101–0x104 (FD 16 B, BRS, 200 Hz each), command 0x110 (FD 8 B, 500 Hz), Drive ECU request/reply 0x120 → 0x121 (50 Hz, ≈ 250 µs latency).
* Bus 2 (1 / 2 Mbps): BMS 0x18FF50E5 (extended, classical 8 B, 100 Hz), IMU 0x200 (FD 32 B, 400 Hz), BMS request/reply 0x300 → 0x381 (20 Hz, ≈ 0.9 ms), sensor hub 0x310 → 0x391 (10 Hz).
* Payloads carry values correlated with the plant (current, voltage, rpm, temperature).
* Wire time = estimated bits × 1.1 (stuffing) at the arbitration or data rate. Utilization = Σ wire time / window. Counters are derived only from generated frames.
* TEC/REC behaviour is illustrative and does not reproduce exact ISO 11898-1 fault-confinement rules.

## Fan-failure model (illustrative, time-accelerated)

| Item | Assumption |
|---|---|
| Fan | Noctua NF-A4x10 5V, nominal 3 600 rpm (≈ 80 % of 4 500 rpm max) |
| Failure | RPM decays with τ 1.5 s from t = 3 s |
| Stall detection | tach (PC7) < 1 000 rpm for > 1 s |
| Board thermal | `T = 30 °C + P·R_th`, P = 7 W (3 W with optional loads off), R_th 1.8 K/W (fan on) / 10 K/W (fan off), τ = 15 s (accelerated for demo) |
| Thresholds | warning 75 °C, critical 90 °C, recovery below 65 °C |
| Protection | at critical: stop acquisition, disable optional loads (Ethernet PHY, AUX outputs, CAN TX), latch safe shutdown; clearing requires a working fan and board < 65 °C |

This is a demonstration of the intended fault-management behaviour, **not** a validated thermal protection specification.

## Other housekeeping assumptions

* CPU utilization: 30 % base while acquiring (7 % idle) at 300 MHz, plus small CAN/Ethernet/backlog terms, scaled by 300/f for the 400 MHz profile. The 50 % target is drawn as a reference line only and does not limit the simulated value.
* USB current advertisement 3.0 A (host side, simulated). Estimated input current = board power / 5 V / 92 %.
* AUX: PWM 50 Hz servo pulses, PPM 8 ch / 22.5 ms, UART 115 200 baud text every 100 ms with an "OK" reply, SPI2 1 MHz JEDEC-ID style transaction every 10 ms, I²C1 400 kHz write to 0x68 every 20 ms, quadrature encoder at 5 % of motor speed × 1 024 CPR, random digital input and interrupt activity.
