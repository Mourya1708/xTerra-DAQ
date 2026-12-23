# V/I timing and DMA budget

| Quantity | Value |
|---|---:|
| tick_ns | 3.333 |
| burst_ns | 400.000 |
| cs_start_ns | 13.333 |
| sck_start_ns | 26.667 |
| rx_nss_start_ns | 0.000 |
| burst_end_ns | 426.667 |
| select_end_ns | 450.000 |
| window_ns | 470.600 |
| arithmetic_remainder_ns | 27.600 |
| block_deadline_us | 1024.000 |
| service_us | 27.413 |
| delay_budget_us | 996.587 |

Calculated aggregate margin equals period less both quiet times, burst and crossings.
The aggregate budget omits edge-specific propagation and phase offsets.
CPU service uses assumed cycle costs and excludes filtering.
