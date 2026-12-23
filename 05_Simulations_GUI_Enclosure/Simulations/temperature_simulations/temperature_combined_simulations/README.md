# Rev 9 thermistor front end: combined simulation (th3_rev9.asc)

This folder holds two MATLAB + LTspice simulations of the same schematic, `th3_rev9.asc` (Rev 9, Bank A, 3 thermistors CH1 to CH3 and 3 reference resistors). Open `run_sim.m`, choose one with `SELECT`, and press Run.

| `SELECT` | Simulation | Question it answers | Time scale |
|---|---|---|---|
| **1** | **Sim 1: design cases** (`run_th3.m`, `th3_*.m`) | How accurate is one reading, and how many effective bits does the ADC chain give, when every part is nominal, at its expected spread, at its datasheet maximum, or ideal? What happens on a sudden temperature step? | one frame (6 slots, 3.75 ms) |
| **2** | **Sim 2: real-world suite** (`run_rw.m`, `rw_*.m`) | Does the board keep ±0.4 °C over time in a running robot (motors, hum, warm board, 2 m cable)? This covers probe types, ramps, range switching, wiring faults and motor PWM. | seconds to minutes (thousands of 10 ms frames) |

Pass limits in both simulations: **accuracy |error| ≤ 0.4 °C** and **resolution ≤ 0.2 °C peak-to-peak**.

---

## 1. Quick start

1. Unzip the folder anywhere (a path without spaces is safest) and keep every file together.
2. Set your LTspice path. It is written in each entry script, and all of them currently point to `C:\Program Files\ADI\LTspice\LTspice.exe` (change it to your install):

   | Script | Line to edit |
   |---|---|
   | `run_th3.m` | `S.run.ltspice_exe` |
   | `th3_run_all.m`, `th3_sweep.m` | `LTSPICE_EXE` |
   | `run_rw.m` | `P.LTSPICE_EXE` |

3. Open `run_sim.m` in MATLAB (R2019b or newer):
   ```matlab
   SELECT = 1;              % 1 = design cases, 2 = real-world suite
   SIM1   = 'run_th3';      % sim 1 only: run_th3 | th3_run_all | th3_sweep | th3_adc_enob
   ```
4. Press **Run**. `run_sim.m` changes to this folder and runs the selected script unchanged.

You can still run `run_th3.m`, `th3_run_all.m`, `th3_sweep.m` or `run_rw.m` directly; `run_sim.m` is only a switch. Settings for each simulation stay in its own script (for example `CASE` in `run_th3.m`, or `P.TESTS` in `run_rw.m`).

---

## 2. What was checked when the two folders were combined

| Check | Result |
|---|---|
| `th3_rev9.asc` in sim 1, in sim 2, and `th3_rev9_real.asc` | **Byte-for-byte identical** (MD5 149cb6c3…). Every wire, flag, symbol and value is the same, so `th3_rev9_real.asc` is used as `th3_rev9.asc`. The name stays `th3_rev9.asc` because both simulations open it by that name. |
| `th3_lib.lib` and the 13 `R9_*.asy` symbols | Identical in both. One copy is kept. |
| MATLAB files | No file name is shared between the two suites (sim 1: `th3_*`, `adc_model`, `probe_true_R`, `raw_signal`, `read_ltspice_*`; sim 2: `run_rw`, `rw_*`). Both sets sit in the same folder without clashing. |
| `th3_settings.txt`, `th3_meas.txt` | Different, but both are **written by MATLAB before every LTspice run**. They have the same parameter names, so either simulation can overwrite them. One pair is kept (the last sim 1 run, spike_worst) so that `th3_rev9.asc` opens in LTspice on its own. |
| Result screenshots and CSVs | **No duplicates** between the two suites; all 31 sim 1 files and 43 sim 2 files are unique. The duplicate zips of the sim 2 results from the earlier upload (`results_realword-v1.zip` and `results/realworld_…zip`) are not included. |
| LTspice run outputs (`th3_rev9.raw`, `th3_rev9 (1).raw`, `.op.raw`, `.log`, `.db`, `.net`, `th3_settings_used.txt`) | Removed. The two folders held different last runs that cannot share one file name, and every run regenerates them. |
| Old `README.txt` files | Replaced by this file. |
| Comments | Sim 1: the long help headers, the commented-out examples in `run_th3.m` and the multi-line explanations were removed (176 → 58 comment lines). Each file keeps a one-line description, and the short unit comments on parameters stay. The examples are now in section 4.6. Sim 2 had no comments except the parameter units in `run_rw.m`, which stay. **No code line was changed**: the code of every file was compared with all comments stripped. |

---

## 3. The circuit (shared by both simulations)

| Block | Parts | Modelled |
|---|---|---|
| Supply | +5V → FB101 → R179 → 5V_A → U101 TLV75533P → **3V3_A** | 3V3_A = VDDA = VREF+ = excitation (ratiometric). Also modelled: +5 V ripple and noise, LDO PSRR, output impedance and noise, MCU load steps (C104, C151, C152). |
| Control | MCU GPIO → U125 74HC238 → U103/U104 (R1L) and U121 (R1H) excitation muxes; U120 SN74LVC1G18 → EN_LO / EN_HI | Address and enable sequencing, with pull-downs. |
| Dividers | R1L 2.00 kΩ / R1H 10.0 kΩ → THn → R2 4.7 kΩ + C1 470 pF → MEAS_An | Tolerances, TCR. |
| Probe path | TVS + PROBE per channel | Cable R/C (24 AWG), NTC, faults: OPEN, SHORT, bad crimp, leakage, lead tied to +12 V. |
| References | A14 63.4 Ω, A15 93.1 kΩ, A16 698 Ω | Same path as the probes, so the firmware calibrates the whole chain. |
| Measurement | U108/U109 TMUX1108 → TA_RAW → U112A TLV9062 follower (on 5V_A) → R166 33 Ω → ADC_TA (C146 1 nF, D101 BAT54S, ADC sampling switch) | Ron, charge injection, leakage, op-amp offset/GBW/slew/crossover, optional sampling-capacitor kick (`KICK`). |

U122 (the high-range mux for CH9 to CH13) is left out because only 3 sensors are connected.

**Timing:** 6 slots of 625 µs (CH1, CH2, CH3, A14, A15, A16). Each slot settles from 0 to 100 µs, takes **1,280 ADC conversions** from 100 to 600 µs (STM32 at 64 MHz, 12.5 + 12.5 cycles, ×16 hardware oversampling), and switches excitation off at 600 µs. The bank then idles until the end of the 10 ms frame (100 Hz). Self-heating uses that 600 µs / 10 ms duty cycle.

**Firmware (both simulations):**
1. Per-board linearity table.
2. Linear fit of ADC code to divider ratio through the 3 references (averaged over 8 frames).
3. R = R1 · q / (1 − q) − stored cable resistance.
4. Temperature model (Steinhart-Hart or the maker table).
5. Self-heating correction.
6. Auto-range: switch to R1H above 5.4 kΩ and back to R1L below 3.6 kΩ.
7. Fault flags.

**LTspice on its own:** open `th3_rev9.asc` and press Run. It includes `th3_lib.lib`, `th3_settings.txt` and `th3_meas.txt`, so it shows the last frame either simulation wrote. Press Ctrl+L for the per-slot `.meas` values (va = slot-average ADC voltage, vr = VREF+, vd = VREF+ minimum). If it stops with "time step too small", relax `.options` (for example `reltol=1e-3`).

---

## 4. SELECT = 1: Sim 1, design cases

### 4.1 Method

1. `th3_write_ltspice.m` writes the circuit settings for the chosen case. The probe resistances use the real R-T law (1/T = 1/T0 + x/B + C3·x³ with C3 = 5.7e-8) plus self-heating, and MATLAB chooses the range (`th3_operating_point.m`).
2. LTspice simulates one frame (6 slots).
3. MATLAB samples V(ADC_TA) and V(3V3_A) at each of the 1,280 conversion instants per slot and passes them through the STM32 ADC model (`adc_model.m`). The model includes offset, gain, INL (5 shapes), DNL, wide codes and noise, and repeats the reading 20 times (`S.adc.mc_runs`) to measure the noise.
4. The Rev 9 firmware (`th3_firmware.m`) converts the codes to temperature and flags.
5. The same codes are also run with the exact probe law and with an ideal ADC path. This splits the error into three parts:

| Error | What it includes |
|---|---|
| **total** | everything, including the 3-point calibration of the probe |
| **electronics** | ADC + circuit only (exact probe law) |
| **analogue only** | circuit only (ideal ADC) |

### 4.2 The cases (`CASE` in `run_th3.m`)

| Case | Probes (CH1 / CH2 / CH3) | Conditions | What it shows |
|---|---|---|---|
| `nominal` | 0 / 100 / 200 °C | Typical datasheet values, no extra errors. Probe model `sh3` with ideal calibration. | baseline accuracy |
| `all_errors_normal` | −20 / 200 / 85 °C (big jumps between slots) | **Every error at its expected real-board level at once**: probes ±1 % (R25 and B), 3-point S-H calibration with 0.05 °C reference error, R1 0.1 %, references within 0.1 %, R2 +0.5 %, C1 +2 %, mux leakage 10 nA, op-amp Vos 0.3 mV, ADC typical (offset 3, gain −3.5, INL 2 LSB, noise 0.32 LSB), ADC kick simulated, LDO −0.3 %, 10 mV ripple, 30 µV LDO noise, 0.3 mV motor PWM pickup at 20 kHz, cables 1 / 1.5 / 2 m, probe δ 0.85 mW/°C (firmware assumes 0.9) | expected production board |
| `max_error` | −20 / 200 / 85 °C | **Every error at its datasheet maximum at once**: probes ±1 %, calibration error 0.1 °C, references at 0.1 %, R2 +1 %, C1 +5 %, mux Ron ×2, Cd ×1.3, charge injection ×2, leakage 150 nA (85 °C), op-amp Vos 1.6 mV, GBW 7 MHz, ADC maximum (offset 5.5, gain −11, INL 6.5 LSB, noise 0.45 LSB), LDO −1 %, 50 mV ripple, 100 µV noise, 2 mV PWM pickup, 2 m cables, probe δ 0.7 mW/°C | worst-case stack-up |
| `best_case` | 0 / 100 / 200 °C | Ideal parts: exact probe law, no offsets, no ADC errors, only 0.5 LSB noise and quantisation | floor set by the ADC alone |
| `spike_good` | 25→85, 100→150, 60→40 °C | Temperature step that **stays inside the current range** (HI, LO, LO), typical errors, reading 10 ms after the step (τ = 0) | step response without re-ranging |
| `spike_worst` | −20→200, 200→−20, 25→200 °C | **Largest steps, read in the old range** (75 Ω on R1H, 106 kΩ on R1L), maximum errors | the hardest first reading after a step |

The ADC error numbers come from STM32H7Rxx8 DS14360, Table 103 (single-ended).

### 4.3 What is checked and printed

**Per slot (CH1 to CH3, A14 to A16):**
* ADC output: last raw code, first oversampler word, the 1,280-conversion sum and the mean code.
* ENOB = (SNR − 1.76) / 6.02, using the full-scale sine convention:

| ENOB | Meaning |
|---|---|
| one conversion | noise of the 1,280 raw codes, including quantisation, ripple and EMI |
| averaged | spread of the 1,280-conversion reading over repeated frames |
| accuracy, raw | averaged noise + offset, gain and INL of the raw ADC |
| accuracy, cal | what remains after the linearity table and the reference fit |

* ER and NF bits (effective-resolution and noise-free bits) of the averaged reading.
* Settling error at the start of the window.

**Per channel:**
* Medium, true and probe temperature; range; probe resistance; measured temperature.
* Total, electronics and analogue error.
* Resolution p-p = 6.6 σ ÷ (codes per °C).
* Flags:

| Flag | Rule |
|---|---|
| OPEN | reading below −30 °C |
| SHORT | reading above 215 °C, or R ≤ 0 |
| SAT | mean code at either rail |
| BANK FAULT | an anchor misses the fit by > 2 LSB, or a reference has moved > 0.5 % |

**PASS** means the worst |total error| ≤ 0.4 °C **and** the worst resolution ≤ 0.2 °C, over channels without an OPEN or SHORT flag.

### 4.4 Outputs

`run_th3.m` (one case, tag = case name) writes these to the main folder:

| File | Contents |
|---|---|
| `<case>_results.csv` | every value above, one row per slot |
| `<case>_adc.mat` | every raw code, oversampler word and sum, plus the settings S |
| `<case>_error.png` | total / electronics / analogue error vs probe temperature, with ±0.2 and ±0.4 °C lines |
| `<case>_enob.png` | the 4 ENOB bars per slot |
| `<case>_waveforms.png` | LTspice V(ADC_TA) over the 6 slots and the V(3V3_A) deviation from nominal |

The other sim 1 tools (set `SIM1` in `run_sim.m`):

| SIM1 | What it does | Output |
|---|---|---|
| `th3_run_all` | runs all 6 cases | `summary_th3.csv`: worst error, electronics error, resolution, mean ENOBs, bank fault, pass per case |
| `th3_sweep` | error, resolution and ENOB vs temperature, −20 to 200 °C (8 LTspice runs × 3 probes = 24 points; `CASE` inside sets the error level) | `sweep_<case>.png`, `sweep_<case>.csv` |
| `th3_adc_enob` | the ADC alone: −0.5 dBFS coherent sine (1021 cycles in 16384 samples), FFT → SNR, SINAD, THD, SFDR, ENOB for best_case, nominal and max_error, with and without the linearity table (datasheet: 10.8 bits, 68 dB) | `adc_enob.csv`, `adc_enob_<case>.png` |

Cases with `KICK = 1` (all_errors_normal, max_error and both spike cases) are several times slower in LTspice.

### 4.5 Results included (`results\sim1_th3_cases_20261202\`)

| Case | Worst total error (°C) | Worst electronics error (°C) | Worst resolution p-p (°C) | Accuracy ENOB after cal (bits, CH1/2/3) | Result |
|---|---|---|---|---|---|
| nominal | 0.081 | 0.159 | 0.021 | 12.9 / 13.2 / 11.6 | PASS |
| all_errors_normal | 0.362 (CH1 at −20 °C) | 0.072 | 0.032 | 11.8 / 12.0 / 12.0 | PASS |
| max_error | 0.348 (CH1 at −20 °C) | 0.188 | 0.048 | 10.9 / 12.0 / 10.2 | PASS |
| best_case | 0.026 | 0.026 | 0.043 | 15.0 / 14.6 / 14.0 | PASS |
| spike_good | 0.077 | 0.027 | 0.013 | 15.7 / 12.7 / 14.2 | PASS |
| spike_worst | 0.378 (CH1, 200 °C read on R1H) | 0.246 | 0.179 | 10.8 / 11.8 / 10.7 | PASS (close to the limit) |

In the error cases, most of the total error at −20 °C is the 3-point Steinhart-Hart calibration (25/110/190 °C) extrapolated below its span; the electronics error there is only 0.06 to 0.19 °C.

> **Check this:** in `summary_th3.csv` (the batch run on 2 Dec at 20:09 to 20:11) both spike cases show NaN and FAIL, which means they threw an error during `th3_run_all`. The spike result files included here come from separate single runs earlier that evening (19:20 and 19:23). Run `th3_run_all` again to confirm the spike cases work in the batch.

### 4.6 Changing sim 1 settings (moved from run_th3.m)

Add any of these lines under "your own changes" in `run_th3.m`. Every field is listed with its default in `th3_config.m`.

```matlab
S.probe.T_set = [-20 25 150];                       % the 3 probe temperatures, degC
S.probe.R25(2) = 100e3;  S.probe.B(2) = 4250;       % a different probe on CH2
S.probe.RANGE{1} = 'HI';                            % force a range on CH1
S.adc.offset_lsb = 5.5; S.adc.gain_lsb = -11; S.adc.inl_lsb = 6.5;   % worst-case ADC
S.adc.inl_shape = 'sawtooth';  S.adc.dnl_sigma = 0.3;  S.adc.noise_lsb = 0.45;
S.adc.lin_table = false;                            % no per-board linearity table
S.adc.fadc = 57.5e6;  S.adc.nsamp = 1136;           % 2.3 MSPS (1,136 samples fit in 500 us)
S.div.R1H = 15e3;  S.fw.R1H_EFF = 15005;  S.div.R2 = 10e3;  S.div.C1 = 1e-9;
S.opa.VOS = 1.6e-3;  S.mux.ILK_EXC = 150e-9;  S.supply.RIP_A = 0.05;
S.spike.tau = 0.5;  S.spike.t_after = 0.2;          % probe thermal lag, reading 200 ms after the step
S.spike.frame = 2;                                  % reading after the firmware has re-ranged
S.run.run_ltspice = false;                          % re-use the last LTspice run
```

To get back a hand-editable `th3_settings.txt` (RPk = RNTC(Tk, R25, B), so you can change T1 to T3 in LTspice yourself), run `th3_write_ltspice(th3_scenarios(th3_config(),'nominal'), pwd, true)`.

---

## 5. SELECT = 2: Sim 2, real-world suite

### 5.1 Method

1. **Characterisation in LTspice** (`rw_char.m`): the schematic is run over a grid of probe resistances (3 Ω to 3 MΩ) on both ranges, giving the real ratio at the ADC pin (mux Ron, leakage, op-amp offset, LDO droop, settling) and the 3 reference slots. If the ratio differs from the ideal divider by more than 0.01, the run stops, because that means the testbench is broken. Runs are cached in `cache\`.
2. **ADC model** (`rw_adc.m`): the same STM32 model, plus slow INL drift, one wide code at 2048, and the 24-point fixture linearity table.
3. **Interference** (`rw_interference.m`): motor PWM (fundamental, 3rd and 5th harmonics, ppm offset and jitter), 50/100 Hz hum and +5 V ripple, added at the real sampling instants.
4. **Firmware** (`rw_firmware.m`, `rw_fw_step.m`): the final rules, using the maker-table Steinhart-Hart. The fault rules (Table 3) are:

| Flag | Rule | Value reported? |
|---|---|---|
| RERANGE | R crossed a range threshold | last value held for 1 frame |
| OPEN retry → OPEN | q ≥ 0.998 on R1L → retry on R1H → confirmed | no |
| SHORT retry → SHORT | q ≤ 0 or R < min(25 Ω, 0.5 × R(200 °C)) on R1H → retry on R1L → confirmed | no |
| SAT | any raw conversion at 0 or 4095 | no |
| BANK | anchor > 8 LSB from stored, or fit residual > 2 LSB | bank flagged |

5. **Probe**: first-order lag, τ = 10 s, heated by its own excitation.
6. **Self-test** (`rw_selftest.m`) runs first: ideal parts and no noise, with a 10k probe at −20, 25, 60 and 150 °C. Each must read back within 0.1 °C. If it fails, nothing else runs.

### 5.2 Conditions

**Part corner `field`** (all test cases): probe ±1 %, C3 spread 12 %, R1 0.1 %, references +0.05/−0.08/+0.06 %, 25 ppm/°C TCR, R2 +0.5 %, C1 +2 %, Vos 0.3 mV, GBW 9 MHz, full ADC errors, LDO −0.3 %, 15 % of the cable hot, 10 mΩ contact resistance, 1 % cable-calibration error, **board at 45 °C** (calibrated at 25 °C).

**Field noise profile** (`P.FIELD` in `run_rw.m`), representing a battery robot with motors running and a laptop on USB:

| Parameter | Value |
|---|---|
| ADC noise | 0.55 LSB rms |
| +5 V ripple | 10 mV, 20 kHz |
| motor PWM pickup | **0.5 mV at 19 kHz**, +50 ppm against the ADC clock |
| hum | 0.2 mV at 50 Hz + 0.1 mV at 100 Hz (mains at 50.02 Hz) |
| mux leakage | 10 nA |
| cable | 2 m, 24 AWG twisted pair |

### 5.3 Test cases (`P.TESTS` in `run_rw.m`; there is no TC3)

| TC | Conditions | Checks | Outputs (`results\realworld_<date-time>\TCn_…\`) |
|---|---|---|---|
| **TC1 probe sweep** | R25 4.7k/10k/22k/47k/100k × B 3000/3950/4500, −20 to 200 °C in 10 °C steps, 100 frames per point; both sides of the range hysteresis. Plus a staircase −20 → 200 °C (20 °C steps, 50 s each) for 10k/22k/100k probes. | Worst error ≤ 0.4 °C and p-p ≤ 0.2 °C per probe type, scored only for R25 in the claimed 8.4k to 155k range | `tc1_error_vs_T.png`, `tc1_resolution_vs_T.png`, `tc1_max_vs_R25.png`, `tc1_staircase_in_out_vs_time.png`, `tc1_detail.csv`, `tc1_staircase_levels.csv` |
| **TC2 ramps and steps** | CH1 −20 → 200 °C, CH2 200 → −20 °C, CH3 at 85 °C; at 0.5 °C/s, 5 °C/s and a step (probe moved between baths) | \|reported − probe\| ≤ 0.4 °C and p-p after settling ≤ 0.2 °C. Also recorded: lag vs medium, range switches, frames not reported, settling time. | `tc2_<slow/fast/step>_in_out_vs_time.png`, `tc2_<…>_errors.png`, `tc2_summary.png`, `tc2_<…>_timeseries.csv`, `tc2_summary.csv` |
| **TC4 range thresholds** | 500 s. CH1 dwells at the 5.4 kΩ threshold (39.5 °C) and CH2 at the 3.6 kΩ threshold (49.8 °C), both with a ±0.4 °C wobble; CH3 sweeps a triangle 35 ↔ 60 °C at 0.2 °C/s. | Number of range changes = ideal hysteresis (no chatter); switch within 1 % of the threshold R; error ≤ 0.4 °C | `tc4_R_and_range_vs_time.png`, `tc4_in_out_vs_time.png`, `tc4_summary.csv` |
| **TC5 faults** (LTspice every frame) | On CH2: cable cut (10 MΩ), crushed cable (1 Ω), lead on +12 V, 1-frame connector drop-out, 20 µs / 5 V burst at the ADC pin | Correct flag within 2 frames; no wrong temperature ever reported; recovery within 3 frames; healthy CH1/CH3 move ≤ 0.1 °C | `tc5_<fault>_in_out_vs_time.png`, `tc5_<fault>_ltspice_waveform.png`, `tc5_<fault>_frames.csv`, `tc5_summary.csv` |
| **TC6 motor PWM** | PWM swept 2.5 to 25 kHz at −20/100/200 °C, PWM on vs off. Motor profile: off → cruise → stall (4× pickup) → cruise → off. | Rejection within 0.5 dB of the 1/(π·f·T) sinc envelope; PWM-only error and total error ≤ 0.4 °C | `tc6_rejection_vs_frequency.png`, `tc6_error_vs_frequency.png`, `tc6_motor_profile_in_out_vs_time.png`, `tc6_pwm_sweep.csv`, `tc6_motor_profile.csv` |

Every run also writes `summary_realworld.csv` and `summary_realworld.png`, which hold every metric with its limit and pass/fail. Item labels contain commas, so read the last column as *pass*.

Colour code in all input/output plots:

| Mark | Meaning |
|---|---|
| black | input (medium) |
| blue dashed | probe temperature |
| red | reported output |
| green diamond | value held (RERANGE) |
| black × | no value (fault flag) |
| red dashed | limit |

### 5.4 Results included (`results\realworld_20261204_004254\`): 69 of 71 pass

| TC | Result |
|---|---|
| TC1 | Every scored probe is within ±0.4 °C (worst 0.32 °C). **Two resolution failures:** 10k/B3950 gives 0.237 °C and 10k/B4500 gives 0.373 °C p-p at the hot end, where a 10k probe has few codes per °C and the 50 Hz hum dominates. Try `P.FW_AVG_FRAMES = 2`, which cancels the hum at the cost of 5 ms of delay. |
| TC2 | Pass. Worst 0.34 °C (step), one range switch per ramp, 23 to 64 s to settle (this is the probe's τ, not the electronics). |
| TC4 | Pass. Range changes 1/0/4 = ideal, no chatter. |
| TC5 | Pass. Every fault flagged in frame 1 or 2, zero wrong values, recovery in 1 to 2 frames, neighbours moved ≤ 0.007 °C. |
| TC6 | Pass. Rejection matches the envelope, PWM alone adds ≤ 0.08 °C, worst total 0.30 °C. |

### 5.5 Run time and switches

The first run needs about 50 LTspice runs; these are cached, so later runs are faster. The full suite takes 30 to 90 minutes. For a quick check, set `P.TC1.FRAMES = 20`, `P.TC1.STAIR_DWELL = 20`, `P.TC2.RATES = [5 Inf]` and `P.CHAR_POINTS = 15`.

| Switch in `run_rw.m` | Effect |
|---|---|
| `P.TESTS` | which test cases run, e.g. `[5]` or `[2 4]` |
| `P.PROBE_TAU` | probe time constant (10 s) |
| `P.FW_AVG_FRAMES` | frames averaged per reported value |
| `P.FIELD.*` | noise, cable and board temperature (`HUM_50HZ = 0` models a battery-only robot) |
| `P.TC1.*` … `P.TC6.*` | scenario definitions |
| `P.USE_CACHE`, `P.LTSPICE_KICK`, `P.SELFTEST` | run options |

---

## 6. Living together in one folder

* **Delete `cache\` after any edit to `th3_rev9.asc` or `th3_lib.lib`.** Sim 2 would otherwise reuse old LTspice results. Sim 1 does not use the cache.
* Both simulations rewrite `th3_settings.txt`, `th3_meas.txt` and `th3_rev9.raw/.log/.net` on every LTspice run, so whichever ran last owns them. If you set `S.run.run_ltspice = false` in sim 1 after a sim 2 run, sim 1 detects that the settings differ from `th3_settings_used.txt` and warns.
* Output locations follow the unchanged code:

| Simulation | Writes new results to |
|---|---|
| Sim 1 | the main folder (`<case>_*.png/csv/mat`, `summary_th3.csv`, `sweep_*`, `adc_enob*`) |
| Sim 2 | `results\realworld_<date-time>\` |

  The results that came with the two uploads are in `results\sim1_th3_cases_20261202\` and `results\realworld_20261204_004254\`.

---

## 7. Files

| Group | Files |
|---|---|
| Launcher | `run_sim.m` |
| Shared LTspice | `th3_rev9.asc`, `th3_lib.lib`, `R9_*.asy` (13), `th3_settings.txt`, `th3_meas.txt` |
| Sim 1 | `run_th3.m` (one case), `th3_run_all.m`, `th3_sweep.m`, `th3_adc_enob.m`, `th3_config.m` (all parameters), `th3_scenarios.m` (the cases), `th3_simulate.m`, `th3_firmware.m`, `th3_operating_point.m`, `th3_write_ltspice.m`, `adc_model.m`, `probe_true_R.m`, `read_ltspice_raw.m`, `read_ltspice_log.m`, `raw_signal.m` |
| Sim 2 | `run_rw.m`; test cases `rw_tc1_probes.m`, `rw_tc2_ramps.m`, `rw_tc4_threshold.m`, `rw_tc5_faults.m`, `rw_tc6_pwm.m`; parameters `rw_config.m`, `rw_setup.m`, `rw_corner.m`, `rw_profile.m`, `rw_channels.m`; LTspice link `rw_ltspice.m`, `rw_write_settings.m`, `rw_char.m`, `rw_read_raw.m`, `rw_raw_signal.m`, `rw_hash.m`; models `rw_engine.m`, `rw_adc.m`, `rw_firmware.m`, `rw_fw_step.m`, `rw_interference.m`, `rw_probe_R.m`, `rw_cable_extra.m`, `rw_T_of_R.m`, `rw_ramp.m`; helpers `rw_selftest.m`, `rw_style.m`, `rw_fig.m`, `rw_tag.m`, `rw_limits.m`, `rw_save.m`, `rw_csv.m`, `rw_row.m`, `rw_summary_plot.m`, `rw_flagname.m`, `rw_phname.m`, `rw_pf.m`, `rw_rname.m`, `rw_ohm.m` |
| Data | `cache\lt2_*.mat` (sim 2 LTspice cache), `results\` |

### Model limits
* Muxes, decoder, LDO, op-amp and ADC switch are datasheet-based behavioural models, not vendor SPICE models. To use TI's TLV9062 model, add `.lib tlv9062.lib` and set XU112A's Value to TLV9062.
* ADC numbers come from ST's datasheet (characterised on BGA); the LQFP part may differ, so replace them with bench data when you have it. ADC noise is added in MATLAB, because LTspice transient noise is not physical.
