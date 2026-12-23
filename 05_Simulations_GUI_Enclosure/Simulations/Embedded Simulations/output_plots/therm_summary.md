# Simulation 4 - thermistor front end

Overrides: none.  Probe R25 10000 ohm, B 3950; 200 random boards.

## Slot timing

* Conversion 390.6 ns -> 1280 conversions take 500.0 us, ending at 600.0 us (excitation off at 600 us)
* Frame 10.000 ms, excitation duty 6.0 %, 80 oversampled results per slot, max sum 5,241,600, max 16-sum 65,520

## A - settling

| Case | tau | Error at start of conversions | Mean error over the window |
|---|---|---|---|
| high range | 6.50 us | 8.60e-04 LSB | 1.12e-05 LSB |
| low range | 3.15 us | 6.78e-11 LSB | 4.27e-13 LSB |

## Per temperature (auto-ranging)

| T | R_T | Range | Noise 1 sigma | Worst error: raw | Chain, default R1 | Chain, measured R1 | Self-heating |
|---|---|---|---|---|---|---|---|
| -20 C | 105,385 ohm | HI | 0.6 mC | 0.804 C | 0.027 C | 0.013 C | 0.006 C |
| 0 C | 33,621 ohm | HI | 0.3 mC | 0.404 C | 0.044 C | 0.024 C | 0.013 C |
| 25 C | 10,000 ohm | HI | 0.3 mC | 0.325 C | 0.034 C | 0.010 C | 0.018 C |
| 50 C | 3,588 ohm | LO | 0.4 mC | 0.439 C | 0.050 C | 0.025 C | 0.083 C |
| 100 C | 698 ohm | LO | 0.6 mC | 0.518 C | 0.067 C | 0.028 C | 0.069 C |
| 150 C | 200 ohm | LO | 1.7 mC | 1.093 C | 0.152 C | 0.070 C | 0.030 C |
| 200 C | 74 ohm | LO | 5.2 mC | 2.820 C | 0.516 C | 0.365 C | 0.013 C |

## C - accuracy summary

* Worst error -20..200 C: raw 2.82 C, chain with default R1 0.516 C, chain with measured R1 0.375 C
* Worst resistance error: raw 5.13 %, chain default 0.916 %, measured 0.686 % (largest at the hot end, few codes)
* Fixed 4.7 k (LO) / 47 k (HI) resistors: default R1 0.245 %, measured R1 0.158 %
* Reading jump at a range switch: default R1 0.053 C, measured R1 0.015 C
* Reference fit residual (worst board): 1.27 LSB

## D - self-heating before correction

* Peak: low range 0.091 C, high range 0.018 C, auto-ranging 0.091 C

## Checks

| Check | Result |
|---|---|
| 1,280 conversions fit 100-600 us | PASS |
| 16 slots = 10.000 ms (100 Hz) | PASS |
| Settling error at 100 us below 0.01 LSB (worst case) | PASS |
| Noise per reading below 0.2 C over the whole range (auto) | PASS |
| Fixed 4.7 k (LO) / 47 k (HI) read within 0.2 % with default R1 values (spec acceptance) | FAIL |
| Fixed 4.7 k (LO) / 47 k (HI) read within 0.05 % with measured R1 values (spec acceptance) | FAIL |
| Range switch step below 0.05 C (measured R1 values) | PASS |
| Reference fit residual below 2 LSB | PASS |
