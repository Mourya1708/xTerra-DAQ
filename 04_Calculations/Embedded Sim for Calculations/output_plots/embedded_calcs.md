# Embedded engineering calculations

MCU STM32H7R3Z8T6 at 300 MHz (part rated 600 MHz). Inputs: V/I firmware guide via vi_config.yaml; thermistor specification via therm_config.yaml; existing memory and network models via psram_config.yaml and can_eth_config.yaml. Scheduler settings and timing assumptions use fw_config.yaml. Other worksheet inputs use embedded_calcs_config.yaml.

Each row: quantity, value, formula, target where there is one, whether the target is met, and where the inputs come from (Design = our schematic and firmware design, Datasheet = vendor figure, Standard = protocol standard, PS = problem statement, Assumption = estimate to confirm on the board).

Targets met: 97 of 117. Rows not met carry a note.

## E1 Data rates

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| V/I packet size | 12310 | B | 22 + 2 ch x 3 B x 2048 |  |  | Design |
| V/I packets per second | 976.6 | 1/s | 2000000 / 2048 |  |  | Design |
| V/I stream | 12.02 | MB/s | packet x packets/s |  |  | Design |
| CAN health-check frames per bus | 200 | 1/s | 2 x 2 nodes x 50 Hz (request + reply) |  |  | PS / Design |
| CAN stream (realistic) | 14 | KB/s | 2 buses x 200/s x 35 B |  |  | Design |
| CAN stream (stress, buses at configured load) | 822.3 | KB/s | sum over buses: load / mean frame time x mean packet |  |  | Assumption |
| Ethernet frames per second | 6,150 | 1/s | 30 % x 100 Mbit/s / mean wire frame |  |  | Assumption |
| Ethernet stream | 0.7379 | MB/s | frames/s x (22 + 2 + min(frame, 128)) |  |  | Design / Assumption |
| Thermistor stream | 8.6 | KB/s | (22 + 64) B x 100 Hz |  |  | Design |
| Status stream | 34 | B/s | (22 + 12) B / 1 s |  |  | Design |
| Total to laptop (realistic CAN) | 12.78 | MB/s | sum of streams |  |  |  |

## E2 USB budget

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| USB HS bulk ceiling | 53.25 | MB/s | 13 x 512 B per 125 us microframe |  |  | Standard |
| Sustained USB rate used in design | 35 | MB/s |  |  |  | Assumption |
| USB load, realistic | 36.52 | % | total / sustained | < 50 % | Yes |  |
| USB load, stress CAN | 38.83 | % |  | < 50 % | Yes |  |
| Spare USB bandwidth for catch-up | 22.22 | MB/s | sustained - total | > 0 | Yes |  |

## E3 Buffers

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| On-chip ring survives a USB stop for | 27.56 | ms | 352256 B after CAN/fault reserve / total rate | > 20 ms (typical laptop pause) | Yes | Design |
| + laptop queue | 355.7 | ms | (352256 + 4194304) B / total | > 200 ms rare stall | Yes | Design |
| + PSRAM 32 MB | 2.653 | s | (352256 + 33554432) B / total | > 1 s | Yes | Design |
| ring + queue + PSRAM | 2.981 | s |  |  |  | Design |
| Transient capture window (V/I) | 601.1 | KB | 50 ms x V/I rate |  |  | Design |
| Capture windows held in PSRAM | 55.82 | windows |  | >= 10 | Yes |  |
| Time to drain full board ring after USB resumes (host accepting data) | 16.59 | ms | ring / spare USB |  |  |  |

## E4 XSPI / PSRAM bandwidth

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| XSPI raw (100 MHz DTR x 8 lanes) | 200 | MB/s | f x 2 x 8 / 8 |  |  | Design |
| XSPI usable | 100 | MB/s | raw x 50 % |  |  | Assumption |
| Needed while buffering (write in + read out) | 25.56 | MB/s | 2 x total | < 100 MB/s | Yes |  |
| Needed during full-speed catch-up | 47.78 | MB/s | USB sustained + total in | < 100 MB/s | Yes |  |
| PSRAM fill time if USB stops | 2.625 | s | 32 MB / total |  |  |  |

## E5 AD4630-20 read-out timing

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| Conversion period | 500 | ns | 1 / 2 MSPS |  |  | Design |
| Read window | 470.6 | ns | 500 - 9.8 - 19.6 (quiet times) |  |  | Design / Datasheet |
| Read burst (20 bits, 1 lane, SDR) | 400 | ns | 20 bits / 50 MHz |  |  | Design |
| Timer tick | 3.333 | ns | 1 / 300 MHz V/I timer kernel |  |  | Design |
| SCK from timer | 50 | MHz | 6 ticks per bit | = 50 MHz | Yes | Design |
| CS low time | 416.7 | ns | 125 ticks | >= burst 400 ns | Yes | Design |
| Margin: CS falls after the quiet time | 13.53 | ns | 10 ns fastest path + 4 tick - 9.8 | > 0 | Yes | Assumption |
| Margin: CS rises before the next quiet time (worst) | 4.067 | ns | 480.4 - (43 ns path + 5 ticks + 416.7) | > 0 | Yes | Design / Assumption |
| Aggregate read-window margin | 27.6 | ns | 470.6 ns window - 400 ns burst - 43 ns crossings | > 0 | Yes | Design |
| Last SCK falling edge before CS rises | 13.33 | ns | CS 125 ticks - (4 + 19 x 6 + 3) ticks | > 0 | Yes | Design |
| Receiver select stays low past the 20th rising echo edge (typ) | 5.333 | ns | 135 ticks from FRAME - (last rising edge + 38 ns echo round trip) | > 0 | Yes | Design |
| Receiver select stays low past the 20th rising echo edge (worst) | 0.3333 | ns | 135 ticks from FRAME - (last rising edge + 43 ns echo round trip) | > 0 | Yes | Design |
| Isolator lane rate (data and echo clock) | 50 | Mbit/s | SCK (SDR) | <= 200 | Yes | Datasheet ISO6041 |
| Plain SPI limit through isolator (why echo clock) | 25 | MHz | round trip limits SCK | register access at <= 10 MHz | Yes | Datasheet ISO6041 / Design |
| Receiver setup headroom | 5.7 | ns | 7.7 ns available - 2 ns required | >= 0 | Yes | Sensing handoff; confirm MCU requirements at 50 MHz |
| Receiver hold headroom | 3.6 | ns | 4.6 ns available - 1 ns required | >= 0 | Yes | Sensing handoff; confirm MCU requirements at 50 MHz |
| DMA traffic: 2 receivers x 2 M words/s x 4 B | 16 | MB/s | 20-bit frames land in 32-bit words |  |  | Design |
| Jumper fallback, 20-bit at 1 MSPS: V/I stream | 6.011 | MB/s | same packet, half the rate |  |  | Design |

## E6 Sampling-jitter SNR

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| Jitter-limited SNR at 200 kHz | 113.4 | dB | -20 log10(2 pi f t_j) | > ADC SNR 105.7 dB | Yes | Design / PS |
| Ideal 20-bit SNR | 122.2 | dB | 6.02 N + 1.76 |  |  |  |
| ADC SNR with jitter added (full-scale 200 kHz tone) | 105 | dB | power sum |  |  | Datasheet AD4630-20 |
| SNR lost to jitter at 200 kHz | 0.6802 | dB | ADC SNR - combined | < 0.5 dB | No | Datasheet AD4630-20 |
| Largest jitter keeping 6 dB below ADC noise | 2.069 | ps |  |  |  |  |

- Note on "SNR lost to jitter at 200 kHz": Only for a full-scale tone at the band edge; below 170 kHz the loss is under 0.5 dB

## E7 Timebase and time stamps

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| Timer tick | 100 | ns | 1 / master timestamp frequency |  |  | Firmware configuration |
| 32-bit counter wraps every | 429.5 | s | 2^32 / 10 MHz | > 2 x read interval (1 s) | Yes |  |
| 64-bit extended counter lasts | 5.845e+04 | years |  |  |  |  |
| Drift vs real time (shared by all streams) | 72 | ms/h | +/-20 ppm x 3600 s |  |  | Assumption |
| Timestamp contribution: V/I samples | 0.09728 | us | FRAME edge captured per block; samples placed by index; island-vs-MCU crystal drift across a block |  |  | Firmware timestamp study |
| Timestamp contribution: CAN frames | 1 | us | FDCAN hardware stamp at frame end |  |  | Firmware timestamp study |
| Timestamp contribution: Ethernet frames | 0.25 | us | MAC (IEEE 1588) hardware stamp, PTP clock mapped to master |  |  | Firmware timestamp study |
| Timestamp contribution: GPIO edges | 0.1 | us | timer input capture |  |  | Firmware timestamp study |
| Timestamp contribution: Board time -> laptop time | 47.06 | us | SYNC every 1 s, average of 16 |  |  | Firmware timestamp study |
| Stamp error: thermistor (averaging window / 2) | 250 | us | 1280 conversions averaged over 500 us, stamp at the centre | << 10 ms sample period | Yes | Design |

## E8 FDCAN bit timing

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| nominal 1 Mbit/s: prescaler / TQ per bit | 1 / 80 |  | 80 MHz / brp / rate |  |  | Design |
| nominal: TSEG1 / TSEG2 / SJW | 63 / 16 / 16 | TQ |  |  |  | Design |
| nominal: sample point | 80 | % | (1 + TSEG1) / TQ | 80 % | Yes | Standard |
| data 8 Mbit/s: prescaler / TQ per bit | 1 / 10 |  | 80 MHz / brp / rate |  |  | Design |
| data: TSEG1 / TSEG2 / SJW | 7 / 2 / 2 | TQ |  |  |  | Design |
| data: sample point | 80 | % | (1 + TSEG1) / TQ | 80 % | Yes | Standard |
| Transceiver loop delay vs data bit | 175 / 125 | ns | loop delay > half a data bit -> transmitter delay compensation (TDC) on | TDC on |  | Assumption |
| TDC offset (= data sample point) | 8 | TQ | TSEG1 + 1 |  |  | Design |
| Frame time, 8 B payload | 44.41 | us | (29 nominal bits / 1M + data bits / 8M) x 1.1 stuffing |  |  | Standard / Assumption |
| Frame time, 64 B payload | 106.6 | us | (29 nominal bits / 1M + data bits / 8M) x 1.1 stuffing |  |  | Standard / Assumption |
| Thermal CAN TX load on CAN1 | 1.066 | % | frame rate x wire time |  |  | Thermal firmware handoff |
| Bus load from health check | 0.8882 | % | 200 frames/s x 8 B frame time | < 30 % | Yes |  |

## E9 Ethernet capture

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| Interrupts per second (batch of 8) | 768.7 | 1/s | frames / 8 |  |  | Design |
| CPU for capture, design load | 0.4612 | % | frames x 0.5 us + irq x 2 us | < 10 % | Yes | Assumption |
| CPU at 100 % load of 64 B frames | 11.16 | % | 148810 frames/s | < 50 % | Yes |  |
| Interrupt delay the descriptor ring tolerates (worst traffic) | 161.3 | us | (32 - 8) x 6.72 us | > worst ISR latency 4 us | Yes | Firmware ring depth; ISR latency is a model assumption |

## E10 CPU budget

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| CPU: V/I block | 2.677 | % | 977/s x 27.41 us |  |  | Assumption |
| CPU: Thermal CAN TX | 0.02 | % | 100/s x 2.00 us |  |  | Assumption |
| CPU: CAN frames | 0.08 | % | 400/s x 2.00 us |  |  | Assumption |
| CPU: Ethernet frames | 0.4612 | % | 6,150/s x 0.75 us |  |  | Assumption |
| CPU: Thermistor slots | 0.48 | % | 1,600/s x 3.00 us |  |  | Assumption |
| CPU: USB chunks | 1 | % | 2,000/s x 5.00 us |  |  | Assumption |
| CPU: RTOS tick | 0.06667 | % | 1,000/s x 0.67 us |  |  | Assumption |
| CPU: Status | 0.001667 | % | 1/s x 16.67 us |  |  | Assumption |
| CPU total at 300 MHz | 4.787 | % | sum of tasks | < 50 % | Yes |  |
| CPU total at 150 MHz | 9.573 | % | sum of tasks | < 50 % | Yes |  |
| CPU total at 200 MHz | 7.18 | % | sum of tasks | < 50 % | Yes |  |
| CPU total at 600 MHz | 2.393 | % | sum of tasks | < 50 % | Yes |  |

## E11 Clock tree

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| HSE 16 MHz -> sysclk 300 MHz | M=1 N=75 /4 |  | VCO 1200 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 16 MHz -> fdcan_kernel 80 MHz | M=1 N=25 /5 |  | VCO 400 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 16 MHz -> xspi_kernel 200 MHz | M=1 N=25 /2 |  | VCO 400 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 16 MHz -> adc_kernel 64 MHz | M=1 N=24 /6 |  | VCO 384 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 24 MHz -> sysclk 300 MHz | M=2 N=50 /2 |  | VCO 600 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 24 MHz -> fdcan_kernel 80 MHz | M=2 N=40 /6 |  | VCO 480 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 24 MHz -> xspi_kernel 200 MHz | M=2 N=50 /3 |  | VCO 600 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 24 MHz -> adc_kernel 64 MHz | M=2 N=32 /6 |  | VCO 384 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 25 MHz -> sysclk 300 MHz | M=2 N=48 /2 |  | VCO 600 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 25 MHz -> fdcan_kernel 80 MHz | M=2 N=32 /5 |  | VCO 400 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 25 MHz -> xspi_kernel 200 MHz | M=2 N=32 /2 |  | VCO 400 MHz |  |  | Assumption (RM0477 ranges) |
| HSE 25 MHz -> adc_kernel 64 MHz | M=2 N=128 /25 |  | VCO 1600 MHz |  |  | Assumption (RM0477 ranges) |
| rmii_ref | 50 | MHz | ECS 50 MHz oscillator to PHY and MAC |  |  | Design |
| adc_cnv | 2 | MHz | 16 MHz island oscillator / 8 (sensing board) |  |  | Design |
| HSE crystal frequency | not fixed yet |  |  | pick one marked exact above |  | Open |

## E12 Power per firmware module

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| Boot before acquisition, typical: total 5V_DAQ load | 1.028 | W | 0.778 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Boot before acquisition, typical: J1 current demand | 0.2718 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.21 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Boot before acquisition, typical: 6 W module margin | 4.972 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Boot before acquisition, typical: 3 A advertised, boot margin | 4.972 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Boot before acquisition, hot: total 5V_DAQ load | 2.885 | W | 2.635 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Boot before acquisition, hot: J1 current demand | 0.8775 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.799 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Boot before acquisition, hot: 6 W module margin | 3.115 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Boot before acquisition, hot: 3 A advertised, boot margin | 2.402 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, typical: total 5V_DAQ load | 3.103 | W | 2.853 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, typical: J1 current demand | 0.8266 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.762 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, typical: 6 W module margin | 2.897 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, typical: 1.5 A advertised margin | 1.581 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, typical: 3 A advertised margin | 2.897 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, hot: total 5V_DAQ load | 4.904 | W | 4.654 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, hot: J1 current demand | 1.603 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.513 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, hot: 6 W module margin | 1.096 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, hot: 1.5 A advertised margin | -1.02 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Two CAN receivers with acquisition, hot: 3 A advertised margin | 0.256 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, typical: total 5V_DAQ load | 3.389 | W | 3.139 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, typical: J1 current demand | 0.901 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.836 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, typical: 6 W module margin | 2.611 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, typical: 1.5 A advertised margin | 1.295 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, typical: 3 A advertised margin | 2.611 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, hot: total 5V_DAQ load | 5.343 | W | 5.093 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, hot: J1 current demand | 1.765 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.672 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, hot: 6 W module margin | 0.657 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, hot: 1.5 A advertised margin | -1.459 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory, hot: 3 A advertised margin | -0.183 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, typical: total 5V_DAQ load | 3.726 | W | 3.476 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, typical: J1 current demand | 0.9895 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.924 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, typical: 6 W module margin | 2.274 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, typical: 1.5 A advertised margin | 0.958 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, typical: 3 A advertised margin | 2.274 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, hot: total 5V_DAQ load | 5.751 | W | 5.501 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, hot: J1 current demand | 1.921 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.825 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, hot: 6 W module margin | 0.249 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, hot: 1.5 A advertised margin | -1.867 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Mandatory with Ethernet, hot: 3 A advertised margin | -0.591 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, typical: total 5V_DAQ load | 3.863 | W | 3.613 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, typical: J1 current demand | 1.026 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.96 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, typical: 6 W module margin | 2.137 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, typical: 1.5 A advertised margin | 0.821 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, typical: 3 A advertised margin | 2.137 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, hot: total 5V_DAQ load | 5.632 | W | 5.382 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, hot: J1 current demand | 1.875 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.78 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, hot: 6 W module margin | 0.368 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, hot: 1.5 A advertised margin | -1.748 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant, hot: 3 A advertised margin | -0.472 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, typical: total 5V_DAQ load | 4.2 | W | 3.950 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, typical: J1 current demand | 1.115 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.049 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, typical: 6 W module margin | 1.8 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, typical: 1.5 A advertised margin | 0.484 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, typical: 3 A advertised margin | 1.8 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, hot: total 5V_DAQ load | 6.04 | W | 5.790 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, hot: J1 current demand | 2.036 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.937 A | <= 2 A | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, hot: 6 W module margin | -0.04 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, hot: 1.5 A advertised margin | -2.156 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| Both CAN dominant with Ethernet, hot: 3 A advertised margin | -0.88 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, typical: total 5V_DAQ load | 4.363 | W | 4.113 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, typical: J1 current demand | 1.158 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.092 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, typical: 6 W module margin | 1.637 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, typical: 1.5 A advertised margin | 0.321 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, typical: 3 A advertised margin | 1.637 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, hot: total 5V_DAQ load | 6.132 | W | 5.882 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, hot: J1 current demand | 2.073 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.973 A | <= 2 A | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, hot: 6 W module margin | -0.132 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, hot: 1.5 A advertised margin | -2.248 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| CAN bus fault, hot: 3 A advertised margin | -0.972 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, typical: total 5V_DAQ load | 3.478 | W | 3.228 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, typical: J1 current demand | 0.9242 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.859 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, typical: 6 W module margin | 2.522 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, typical: 1.5 A advertised margin | 1.206 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, typical: 3 A advertised margin | 2.522 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, hot: total 5V_DAQ load | 5.44 | W | 5.190 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, hot: J1 current demand | 1.802 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.708 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, hot: 6 W module margin | 0.56 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, hot: 1.5 A advertised margin | -1.556 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz mandatory, hot: 3 A advertised margin | -0.28 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, typical: total 5V_DAQ load | 3.816 | W | 3.566 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, typical: J1 current demand | 1.013 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 0.947 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, typical: 6 W module margin | 2.184 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, typical: 1.5 A advertised margin | 0.868 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, typical: 3 A advertised margin | 2.184 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, hot: total 5V_DAQ load | 5.848 | W | 5.598 W baseline + 0.250 W fan |  |  | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, hot: J1 current demand | 1.959 | A | I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline 1.862 A | <= 2 A | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, hot: 6 W module margin | 0.152 | W | available output power minus fan-inclusive load | >= 0 W | Yes | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, hot: 1.5 A advertised margin | -1.964 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |
| 400 MHz with Ethernet, hot: 3 A advertised margin | -0.688 | W | available output power minus fan-inclusive load | >= 0 W | No | USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum |

## E13 Thermistor front end

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| Paired ADC slot | 625 | us | both banks sampled in the same slot |  |  | Thermistor firmware specification, p. 3 |
| DMA results per ADC per slot | 80 |  | 1280 conversions / 16 hardware oversampling |  |  | Thermistor firmware specification, p. 3 |
| Range switch thresholds, LO to HI / HI to LO | 5.4 / 3.6 | kOhm | apply hysteresis per channel |  |  | Thermistor firmware specification, p. 6 |
| Frame | 10 | ms | 16 slots x 625 us | 10 ms (100 Hz) | Yes | Design |
| One conversion | 390.6 | ns | (12.5 + 12.5) cycles / 64 MHz |  |  | Design / Datasheet |
| Conversion window | 500 | us | 1280 x t_conv |  |  | Design |
| Conversions end at | 600 | us | settle + window | <= excitation off 600 us | Yes | Design |
| Excitation duty | 6 | % | 600 us / 10 ms |  |  | Design |
| Largest sum of 1,280 codes | 5241600 |  | 1280 x 4095 | < 2^32 | Yes | Design |
| Settling time constant (worst, high range) | 6.911 | us | (R1H + R2) x C1 |  |  | Design |
| Residual after 100 us settle | 0.002131 | LSB | 4096 x exp(-100 us / tau) | < 0.1 LSB | Yes |  |
| Noise 1 sigma at -20 C (HI range) | 0.0006431 | C | ADC noise / sqrt(1280) through divider slope | < 0.2 C | Yes | Datasheet / Design |
| Noise 1 sigma at 25 C (HI range) | 0.0002826 | C | ADC noise / sqrt(1280) through divider slope | < 0.2 C | Yes | Datasheet / Design |
| Noise 1 sigma at 100 C (LO range) | 0.0005779 | C | ADC noise / sqrt(1280) through divider slope | < 0.2 C | Yes | Datasheet / Design |
| Noise 1 sigma at 200 C (LO range) | 0.005153 | C | ADC noise / sqrt(1280) through divider slope | < 0.2 C | Yes | Datasheet / Design |
| Worst self-heating | 0.09049 | C | VREF^2 R_T / (R1 + R_T)^2 x duty / dissipation | < 0.2 C | Yes | Design / Assumption |

## E14 End-to-end latency

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| V/I block fill | 1.024 | ms | 2048 / 2 MSPS |  |  | Design |
| Paired DMA block service | 0.02741 | ms | two IRQs + fixed block work + packed-byte copy, divided by CPU clock |  |  | Assumption |
| Wait for next USB chunk (worst) | 0.5 | ms |  |  |  | Design |
| USB transfer of one packet | 0.3517 | ms | 12310 B / sustained USB |  |  | Assumption |
| Sample to laptop, worst (no stall) | 1.903 | ms | sum | < 10 ms (live view) | Yes | Assumption |

## E15 V/I scaling constants

| Item | Value | Unit | Formula | Target | Met | Source |
|---|---|---|---|---|---|---|
| ADC LSB (20-bit, +/-VREF) | 7.812 | uV | 2 x 4.096 V / 2^20 |  |  | Design |
| Current range | -229.2 to 229.2 | A | (ADC voltage - offset) / gain |  |  | Nominal calibration coefficients; calibrate each board |
| Current per LSB | 0.4372 | mA | ADC LSB / gain |  |  | Design |
| Voltage range | -14.0 to 102.1 | V | (ADC voltage - offset) / gain | covers 0-100 V | Yes | Nominal calibration coefficients; calibrate each board |
| Voltage per LSB | 0.1107 | mV | ADC LSB / gain |  |  | Design |
| Current auto-zero averaging time | 32.77 | ms | 65536 raw samples / sample rate |  |  | Sensing handoff |
| Shunt gain shift for a 50 C rise | 0.375 | % | maximum temperature coefficient x 50 C |  |  | Sensing handoff |
| Shunt offset meaning 1 mA | 1 | uV | 1 mA x 1 mOhm |  |  | Design |
| Island DC-DC switching frequency | 500 | kHz | PWRCLK / 2 | > signal band 200 kHz | Yes | Design |
| Shunt dissipation at 90 A | 8.1 | W | I^2 R |  |  | Design |

- Note on "Current auto-zero averaging time": After 60 s warm-up at startup; in operation require abs(I) < 0.5 A for 1 s and motors disabled if available. Skip if shunt temperature changes by more than 1 C; update offset by 0.1 of the difference. Zero voltage only at startup with the bus disconnected.
- Note on "Shunt gain shift for a 50 C rise": Read TMP05 at 10 Hz: T = 421 - 751 TH/TL. Apply Icorr = I / (1 + alpha (T - Tcal)); use alpha = 0 until measured for the shunt.
