# Firmware experiments

| MHz | CAN | Filter | CPU demand (%) | Missed deadlines |
|---:|---|---|---:|---:|
| 150 | realistic | host | 14.09 | 0 |
| 150 | stress | host | 21.71 | 0 |
| 150 | stress | mcu_full | 125.33 | 1287 |
| 150 | stress | mcu_decimate | 43.90 | 0 |
| 200 | realistic | host | 10.57 | 0 |
| 200 | stress | host | 16.29 | 0 |
| 200 | stress | mcu_full | 94.00 | 627 |
| 200 | stress | mcu_decimate | 32.92 | 0 |
| 300 | realistic | host | 7.05 | 0 |
| 300 | stress | host | 10.86 | 0 |
| 300 | stress | mcu_full | 62.67 | 17 |
| 300 | stress | mcu_decimate | 21.95 | 0 |
| 600 | realistic | host | 3.52 | 0 |
| 600 | stress | host | 5.43 | 0 |
| 600 | stress | mcu_full | 31.33 | 0 |
| 600 | stress | mcu_decimate | 10.97 | 0 |

V/I parser median 326.0 MB/s; whole-stream budget 12.78 MB/s.
Rollover errors: naive 25507, flag-aware 0 out of 200000.
