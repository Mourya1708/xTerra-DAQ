"""Hand calculations the simulation must agree with for the buffering benchmark.

    python psram_check_hand_calcs.py
"""
import sys
sys.dont_write_bytecode = True

import psram_cfg as C
import psram_model as model
import psram_rates as R
from psram_run import catch_up_ms

import os
cfg = C.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), "psram_config.yaml"), sys.argv[1:])
ok_all = True


def check(name, hand, sim, tol_pct):
    global ok_all
    ok = abs(sim - hand) <= abs(hand) * tol_pct / 100 + 1e-9
    ok_all &= ok
    print(f"{'PASS' if ok else 'FAIL'}  {name:62s} hand {hand:11.4g}   sim {sim:11.4g}   (tol {tol_pct} %)")


rates = R.all_rates(cfg)
inp = sum(rates.values())
usb = R.usb_bytes_per_s(cfg)
cases = {c["name"]: c for c in cfg["cases"]}

check("V/I rate: (22 + 2x3x2048) B every 1.024 ms (B/s)", (22 + 12288) / 1.024e-3, rates["vi"], 0.01)
check("CAN realistic: 2 buses x 200 frames/s x (22+5+8) B (B/s)", 2 * 200 * 35, rates["can"], 0.01)
check("CAN FD frame, 8 B, k=1.10: (29/1M + 91/8M) x 1.1 (us)",
      (29 / 1e6 + (1 + 4 + 64 + 4 + 17 + 1) / 8e6) * 1.1 * 1e6, R.can_frame_time_s(cfg, 8) * 1e6, 0.01)
check("Ethernet: 0.30 x 100 Mbit/s / 8 / 609.8 B (frames/s)", 0.30 * 100e6 / 8 / 609.8, R.eth_frames_per_s(cfg), 0.1)
check("Thermistor: (22 + 64) B every 10 ms (B/s)", (22 + 64) / 0.010, rates["temp"], 0.01)
check("Total input with 100 Hz thermistor frames (MB/s)", 12.782, inp / 1e6, 0.1)
check("PSRAM raw bus: 100 MHz x 2 (DTR) x 8 lanes / 8 (MB/s)", 200.0,
      R.psram_bytes_per_s(cfg) / (cfg["psram_bus"]["efficiency_pct"] / 100) / 1e6, 0.01)

lp = cfg["usb"]["long_stall_ms"] / 1e3
c2 = cases["2 Bigger ring"]
a = model.run(cfg, c2)
b = model.run(cfg, c2, long_stall_ms=0)
usable = c2["ring_bytes"] - cfg["event_reserve_bytes"]
check("Case 2: V/I overflow after shedding optional Ethernet (MB)",
      max(0, lp * rates["vi"] - usable) / 1e6, (a["lost_bytes"]["vi"] - b["lost_bytes"]["vi"]) / 1e6, 8)
r3 = model.run(cfg, cases["3 Laptop queue"])
check("Case 3: laptop queue peak = stall x rate (MB)", lp * inp / 1e6, r3["max_queue_bytes"] / 1e6, 5)
c4 = cases["4 PSRAM 32 MB"]
r4 = model.run(cfg, c4)
check("Case 4: PSRAM peak = stall x rate - spill level (MB)",
      (lp * inp - c4["ring_bytes"] * cfg["spill_threshold_pct"] / 100) / 1e6, r4["max_psram_bytes"] / 1e6, 8)
# During spill, writes have first use of the bus each step. With full DMA
# blocks a write can consume the USB read slot even at 100 MB/s average.
dt = cfg["sim"]["step_us"] * 1e-6
blocks_s = cfg["vi"]["sample_rate_hz"] / cfg["vi"]["block_samples"]
block_bytes = rates["vi"] / blocks_s
bus_slot = R.psram_bytes_per_s(cfg) * dt
other_bytes = (inp - rates["vi"]) * dt
write_room = bus_slot - other_bytes
if write_room > 0:
    full, tail = divmod(block_bytes, write_room)
    read_slot = min(usb * dt, write_room)
    lost_service = full * read_slot + max(0, read_slot - (write_room - tail))
    effective_usb = read_slot / dt - blocks_s * lost_service
    if effective_usb > inp:
        check("Case 4: DMA-burst catch-up (ms), excluding controller gaps",
              lp * inp / (effective_usb - inp) * 1e3, catch_up_ms(r4, cfg, cfg["usb"]["long_stall_ms"], c4), 10)
for n, c in cases.items():
    print(f"INFO  {n:18s} closed-form survival (ring + PSRAM + queue) / rate = "
          f"{(c['ring_bytes'] + c['psram_bytes'] + c['host_queue_bytes']) / inp * 1e3:7.0f} ms")
print("\nALL PASS" if ok_all else "\nSOME CHECKS FAILED")
sys.exit(0 if ok_all else 1)
