# Simulation 3 - Ethernet monitoring of the robot network

Overrides: none.  100 Mbps link, 30 % load, mirror port, first 128 B of each frame kept, 8 frames per interrupt.

## Design point

* Captured: 6,150 frames/s = 0.74 MB/s over USB
* USB load: 12.04 MB/s without Ethernet -> 36.5 % with it

## A - USB load at 100 % network load

| Capture | USB load |
|---|---|
| first 64 B | 39.6 % |
| first 128 B | 41.4 % |
| whole frames | 70.4 % |

## B - Ethernet CPU, all 64 B frames (148,810 frames/s at 100 %)

| Frames per interrupt | CPU at 30 % | CPU at 100 % |
|---|---|---|
| 1 | 11.4 % | 37.2 % |
| 8 | 5.2 % | 11.1 % |
| 32 | 5.2 % | 11.2 % |

## C - timestamp error, 99th percentile (6,160 frames)

* Hardware (IEEE 1588): 0.13 us
* Software, 1 frame per interrupt: 4.0 us
* Software, 8 frames per interrupt: 53.9 us (max 54.0 us)

## D - what the DAQ sees

| Connection | Frames/s | MB/s |
|---|---|---|
| mirror (SPAN) port | 6,150 | 0.738 |
| ordinary switch port | 307 | 0.037 |

## E - full data path (10 s, laptop stalls)

* Design point: USB 36.5 %, CPU 4.6 % (copy 3.2 %, can 0.1 %, eth 1.4 %), 61,784 frames in 52,215 interrupts, ring peak 51 KB, dropped {'vi': 0, 'can': 0, 'eth': 0, 'temp': 0, 'status': 0}
* Heavy load (95 % load, whole frames, 3 s): USB offered 69 %, dropped {'vi': 0, 'can': 0, 'eth': 0, 'temp': 0, 'status': 0}

## Checks

| Check | Result |
|---|---|
| Design capture keeps USB below 50 % at 100 % network load | PASS |
| Coalescing (8 per interrupt) cuts worst-case CPU at least 3x vs 1 per interrupt | PASS |
| Hardware timestamps within the 10 us target (99 %) | PASS |
| Design point: nothing dropped in the full data path | PASS |
| Heavy load (95 %, whole frames): CAN never dropped | PASS |
