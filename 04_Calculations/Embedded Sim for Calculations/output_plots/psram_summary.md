# Simulation 1 - data path buffering vs laptop pauses

Overrides: none.  CAN scenario: realistic.

On SRAM overflow, shed Ethernet before whole V/I blocks. The 16 KiB CAN/fault reserve is inside the ring. Inclusive missing sample-pair indices are saved per case in the results JSON.

## Input data rate

| Stream | MB/s |
|---|---|
| V/I, 2 x 2 MSPS x 3 B + 22 B per 2048-pair packet | 12.0215 |
| CAN FD | 0.0140 |
| Ethernet capture (mirror port, 30 % load, 128 B kept) | 0.7379 |
| Thermistors: 25 entries per packet every 10 ms | 0.0086 |
| Status, 1 per s | 0.0000 |
| **Total** | **12.782** |

## A - one 200 ms laptop-app stall, 10 s run

| Case | V/I lost | CAN lost | Worst ring fill | Worst PSRAM use | Worst laptop queue | Catch-up |
|---|---|---|---|---|---|---|
| 1 Baseline | 2.70 MB | 0 B | 94 % | 0.00 MB | 0.00 MB | 8 ms |
| 2 Bigger ring | 2.31 MB | 0 B | 96 % | 0.00 MB | 0.00 MB | 12 ms |
| 3 Laptop queue | 0.00 MB | 0 B | 13 % | 0.00 MB | 2.56 MB | 14 ms |
| 4 PSRAM 32 MB | 0.00 MB | 0 B | 28 % | 2.56 MB | 0.00 MB | 143 ms |
| 5 PSRAM + queue | 0.00 MB | 0 B | 13 % | 0.00 MB | 2.56 MB | 14 ms |

## B - longest single stall without extra V/I loss

| Case | Simulated | Closed form (ring + PSRAM + queue) / rate | V/I lost on normal 5-40 ms stalls alone |
|---|---|---|---|
| 1 Baseline | 19 ms | 21 ms | 0.52 MB |
| 2 Bigger ring | 29 ms | 29 ms | 0.25 MB |
| 3 Laptop queue | 357 ms | 357 ms | 0.00 MB |
| 4 PSRAM 32 MB | 2654 ms | 2654 ms | 0.00 MB |
| 5 PSRAM + queue | 2982 ms | 2982 ms | 0.00 MB |

## C - PSRAM bus speed (5 PSRAM + queue, 1 s stall so the PSRAM is used)

* Below **25.6 MB/s** (2 x input) the PSRAM never empties.
* Above **47.8 MB/s** (USB + input) the mean bus budget supports full USB speed; burst writes can still delay reads.
* Assumed: **100 MB/s** (50 % of the 200 MB/s raw bus).

| PSRAM MB/s | V/I lost MB | Catch-up ms |
|---|---|---|
| 10 | 30.41 | never |
| 20 | 3.32 | never |
| 30 | 0.00 | 2028 |
| 40 | 0.00 | 740 |
| 60 | 0.00 | 569 |
| 100 | 0.00 | 467 |
| 150 | 0.00 | 412 |

## D - capture mode (100 A trigger, 50 ms window, 20 % pre-trigger)

One window = 601 KB of V/I data.

| Memory | Longest window | 50 ms windows that fit |
|---|---|---|
| On-chip ring 360 KB | 31 ms | 0 |
| PSRAM 32 MB | 2791 ms | 55 |

## E - CAN stress traffic (0.822 MB/s CAN, 13.59 MB/s total)

| Case | CAN lost | V/I lost | Ethernet lost |
|---|---|---|---|
| 1 Baseline | 0 B | 2.87 MB | 0.221 MB |
| 2 Bigger ring | 0 B | 2.49 MB | 0.204 MB |
| 3 Laptop queue | 0 B | 0.00 MB | 0.000 MB |
| 4 PSRAM 32 MB | 0 B | 0.00 MB | 0.000 MB |
| 5 PSRAM + queue | 0 B | 0.00 MB | 0.000 MB |

## Checks

| Check | Result |
|---|---|
| Recommended case: no V/I loss with the 200 ms stall | PASS |
| CAN never dropped, all cases, realistic traffic | PASS |
| CAN never dropped, all cases, stress traffic | PASS |
| Simulated survival matches closed form (within 10 %, cases with storage) | PASS |
| PSRAM bus at assumed efficiency fast enough for full-speed catch-up | PASS |
| A 50 ms capture window fits in on-chip RAM | FAIL |
| A 50 ms capture window fits in PSRAM | PASS |

The on-chip capture check is expected to FAIL: a 50 ms window does not fit in 360 KB.
