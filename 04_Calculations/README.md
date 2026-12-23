# Calculations

| Folder | Contents |
|---|---|
| `VI Calculation` | Voltage and current channels: LTspice circuits and MATLAB scripts for bandwidth, noise, effective bits, power and shunt heating |
| `temperature` | `calc.py`: temperature error, resolution and power figures |
| `Embedded Sim for Calculations` | Python models of USB, memory buffering, CAN FD, Ethernet, timing and firmware load |

## Running them

- **MATLAB** (R2019b or newer): run `run_all.m` in `VI Calculation/MatlabScripts`.
- **Python**: `pip install numpy matplotlib pyyaml`, then run any `*_run.py` in `Embedded Sim for Calculations/source_files`. Settings are in the matching `.yaml` file, and results go to `output_plots`.

The voltage/current and embedded work also appears under [05_Simulations_GUI_Enclosure](../05_Simulations_GUI_Enclosure), as in the original submission.
