# Simulation 2 - CAN FD timing, CPU load and health check

Overrides: none.  Bit rates 1 / 8 Mbps, stuffing x1.1.

## Frame length

| Payload | Frame length | Max frames/s |
|---|---|---|
| 0 B | 35.6 us | 28,080 |
| 8 B | 44.4 us | 22,516 |
| 12 B | 48.8 us | 20,487 |
| 16 B | 53.2 us | 18,793 |
| 20 B | 58.2 us | 17,193 |
| 24 B | 62.6 us | 15,984 |
| 32 B | 71.4 us | 14,013 |
| 48 B | 89.0 us | 11,241 |
| 64 B | 106.6 us | 9,384 |

## A - timestamp error (77,984 frames, stress traffic)

* Hardware (FDCAN) stamp: <= 1.00 us
* Software stamp (timer read in ISR): 0.50 .. 4.00 us, mean 2.26 us
* Software minus mean ISR delay: +/- 1.76 us

## B - CPU used by CAN interrupts

| Load on each bus | Frames/s (both) | CPU |
|---|---|---|
| 10 % | 3,230 | 0.65 % |
| 20 % | 6,459 | 1.29 % |
| 30 % | 9,689 | 1.94 % |
| 40 % | 12,918 | 2.58 % |
| 50 % | 16,148 | 3.23 % |
| 60 % | 19,377 | 3.88 % |
| 70 % | 22,607 | 4.52 % |
| 80 % | 25,837 | 5.17 % |
| 90 % | 29,066 | 5.81 % |
| 100 % | 32,296 | 6.46 % |
| health check: 0.89 % | 400 | 0.080 % |

Thermal TX adds 1.07% wire load on the selected bus in addition to health traffic.

## C - health check (command mode)

* 998 requests per bus in 10 s
* Response time 0.25 .. 2.04 ms (mean 1.14 ms)
* Measurement error -0.94 .. 0.98 us
* Dead node CAN1 / node 1 stops at 5 s, flagged after 20.0 ms (worst case 30 ms)

## E - full data path, 10 s with laptop stalls

| CAN traffic | CAN packets sent | CAN dropped | V/I dropped | USB load | CAN CPU |
|---|---|---|---|---|---|
| realistic | 3,743 | 0 | 0 | 36.5 % | 0.09 % |
| stress | 155,929 | 0 | 0 | 38.8 % | 3.14 % |

## Checks

| Check | Result |
|---|---|
| Hardware timestamp error below the 10 us target | PASS |
| Software timestamp error below the 10 us target | PASS |
| Dead node flagged within one request period + timeout | PASS |
| CAN never dropped in the full data path (realistic and stress) | PASS |
| CAN CPU below 10 % with both buses 100 % loaded | PASS |
