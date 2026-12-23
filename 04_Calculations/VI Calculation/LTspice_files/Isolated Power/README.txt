DAQ Rev G - isolated power, LTspice
===================================
Keep all files in ONE folder, then open daq_power.asc and press Run.

  daq_power.asc          schematic: USB 5 V -> FB301 -> SN6505B stand-in (500 kHz) -> T301 -> D309/D310
                         -> VRAW -> FB302/FB303 -> LT3045 (+5V_ISO) / LT3042 (+1V8_ISO), with every cap and the loads
  daq_power.lib          models: W760390014 transformer, PP_DRIVER (SN6505B stand-in), PMEG4010CEH diode,
                         LDO_BEH (approximate LT3045/LT3042), BLM18KG601SN1D bead
  *.asy                  symbols for the above

Parts are connected by net labels at each pin (same name = connected wire).
GND_SENSE = island ground, 0 = MCU/USB ground. They are linked only through T301's 12.5 pF + 1 Gohm,
which gives SPICE the DC path it needs (this is what fixed the earlier "floating ground" errors).

Simulation-only choices (change for detail runs):
  Cset = 10 nF (C346/C348). Real board: 4.7 uF -> ~1 s soft start, too long to simulate at 500 kHz.
  RL5 = 200 ohm (25 mA), RL18 = 45 ohm (40 mA): set these to your real rail currents.
  .tran 0 6m with 20 ns max step: about 30 s to a few minutes.

Checked by simulating the same netlist in ngspice:
  VRAW            6.12 V, 1.1 mV p-p ripple
  VIN5 minimum    6.11 V  (LT3045 needs > 5.26 V: 0.85 V headroom)
  +5V_ISO         4.99 V   (100 uA x 49.9 k)
  +1V8_ISO        1.80 V   (100 uA x 18.0 k), ~9 uV p-p
  USB current     84 mA at these loads
  Switch node     ~13-16 V peak (2 x 5 V + ringing from the assumed 0.998 coupling)

Swapping in ADI's real LT3045 / LT3042 (for PSRR and noise detail):
  delete U309 / U310, place LT3045 / LT3042 from Component > PowerProducts, and wire to the same labels:
  IN = VIN5 (or VIN18), SET = SET5 (SET18), OUT and OUTS = +5V_ISO (+1V8_ISO), GND = GND_SENSE,
  EN/UV and PGFB to IN, ILIM to GND_SENSE, PG open.
Not modelled: TL431 clamp (fault case only), core saturation (check < 11 V-us per half), cap DC-bias loss.
