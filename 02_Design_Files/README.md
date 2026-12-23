# Design files

| Folder | Contents |
|---|---|
| `KiCad_Source/kicad` | The KiCad 10 project: `xterra_PCB.kicad_pro`, 15 schematic files, the board and the custom design rules |
| `KiCad_Source/Libraries` | Project symbols, footprints and 3D models |
| `Schematic_PDF` | All schematic sheets as one PDF |
| `ERC_DRC_Reports` | ERC and DRC reports, and an explanation of every warning |

## Opening the project

1. Install KiCad 10.
2. Open `KiCad_Source/kicad/xterra_PCB.kicad_pro`.

Keep the `kicad` and `Libraries` folders next to each other, because the project finds its libraries by relative path.

## Schematic sheets

| Sheet | Covers |
|---|---|
| `mcu`, `memory` | STM32H7R3 microcontroller, flash and PSRAM |
| `sense_current`, `sense_voltage`, `sense_adc` | Voltage and current front end, ADC, reference and sampling clock |
| `sense_isolation`, `sense_power`, `sense_thermal` | Digital isolators, island power, shunt temperature and fan |
| `thermistor` | 25-channel temperature front end |
| `usb_power` | Isolated USB and main board power |
| `can1`, `ethernet`, `aux_gpio` | CAN FD, Ethernet and programmable I/O |

`xterra_PCB.kicad_dru` holds the custom rules, including the isolation distances around the USB and sensing barriers.
