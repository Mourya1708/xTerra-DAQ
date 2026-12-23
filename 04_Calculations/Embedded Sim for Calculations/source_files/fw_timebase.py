"""The master time base: extending the 32-bit timer to 64 bits, and the error budget.

Every stream is stamped from one 10 MHz timer. The hardware counter is 32 bits, so it
wraps every 2^32 / 10 MHz = 429.5 s; firmware keeps the high word in an overflow
interrupt. Reading the 64-bit time while a wrap is pending is the classic bug: the
low word has wrapped but the high word has not been incremented yet, so the time jumps
back by 429.5 s. This module tests a naive read against the safe one.
"""
from __future__ import annotations

import numpy as np


def extension_test(cfg: dict, rng: np.random.Generator) -> dict:
    tm = cfg["timing"]
    f = cfg["mcu"]["timer_hz"]
    wrap = 2 ** cfg["mcu"]["timer_bits"]
    n = tm["reads_per_test"]
    lo_lat, hi_lat = tm["overflow_isr_latency_us"]
    # reads clustered within +/- 10 us of a wrap (the dangerous moment), wraps 1..3
    k = rng.integers(1, 4, n)
    t_true_ticks = k * wrap + rng.integers(-100, 100, n)          # +/- 10 us at 10 MHz
    isr_delay = rng.uniform(lo_lat, hi_lat, n) * 1e-6 * f          # ticks after the wrap
    lo = t_true_ticks % wrap
    wraps_seen_by_isr = np.where(lo < isr_delay, k - 1, k)          # ISR has not run yet
    wraps_seen_by_isr = np.where(t_true_ticks < k * wrap, k - 1, wraps_seen_by_isr)
    pending = (t_true_ticks >= k * wrap) & (wraps_seen_by_isr == k - 1)  # overflow flag set, ISR not run

    # naive: high word from the ISR counter + current low word
    naive = wraps_seen_by_isr * wrap + lo
    # safe: also check the hardware overflow flag; if set and the low word is small,
    # the wrap belongs to this read (classic "read, check flag, adjust")
    safe = (wraps_seen_by_isr + (pending & (lo < wrap // 2))) * wrap + lo
    err_naive = (naive - t_true_ticks) / f
    err_safe = (safe - t_true_ticks) / f
    return {"reads": int(n), "wrap_period_s": wrap / f,
            "naive_errors": int((np.abs(err_naive) > 1e-9).sum()),
            "naive_worst_s": float(np.abs(err_naive).max()),
            "safe_errors": int((np.abs(err_safe) > 1e-9).sum())}


def budget(cfg: dict, thermistor_window_s: float) -> list[dict]:
    """Timing error of each stream relative to the master clock (one-sided half-ranges,
    in seconds). These add when two streams are compared."""
    tm, iso = cfg["timing"], cfg["isolation"]
    tick = 1.0 / cfg["mcu"]["timer_hz"]
    rows = []
    a = cfg["adc_vi"]
    skew = iso["vi_isolator"]["skew_ns"] * 1e-9 if iso.get("vi_isolated") else 0.0
    # CNV comes from the island's own oscillator. The master timer captures the FRAME
    # edge that starts each block (fixed isolator delay calibrated out); samples inside the
    # block are placed by index, so the two crystals' ppm difference grows across one block.
    block_s = a["block_samples"] / a["sample_rate_hz"]
    drift = (a.get("cnv_clock_ppm", 0.0) + cfg["mcu"]["clock_ppm"]) * 1e-6 * block_s
    rows.append({"stream": "V/I samples", "how": "FRAME edge captured per block; samples placed by index; island-vs-MCU crystal drift across a block",
                 "error_s": tick / 2 + skew + drift})
    rows.append({"stream": "CAN frames", "how": "FDCAN hardware stamp at frame end",
                 "error_s": cfg["can"]["hw_stamp_resolution_us"] * 1e-6 + tm["can_stamp_to_master_us"] * 1e-6})
    rows.append({"stream": "Ethernet frames", "how": "MAC (IEEE 1588) hardware stamp, PTP clock mapped to master",
                 "error_s": 3 * cfg["ethernet"]["hw_stamp_error_us"] * 1e-6 + tm["eth_ptp_to_master_us"] * 1e-6})
    rows.append({"stream": "GPIO edges", "how": "timer input capture", "error_s": tm["gpio_capture_tick_us"] * 1e-6})
    rows.append({"stream": "Thermistors", "how": "scan start + known per-channel offset; value is an average over the oversampling window",
                 "error_s": thermistor_window_s / 2})
    # laptop: board time -> laptop time from SYNC packets seen on 125 us USB frames
    sync_err = tm["usb_frame_jitter_us"] * 1e-6 / np.sqrt(12) / np.sqrt(tm["sync_average_n"]) * 3
    drift = cfg["mcu"]["clock_ppm"] * 1e-6 * tm["sync_period_s"]
    rows.append({"stream": "Board time -> laptop time", "how": f"SYNC every {tm['sync_period_s']:g} s, average of {tm['sync_average_n']}",
                 "error_s": sync_err + drift})
    for r in rows:
        r["error_s"] = max(r["error_s"], 0.0)
    rows.insert(0, {"stream": "Master timer tick", "how": f"{cfg['mcu']['timer_hz']/1e6:g} MHz", "error_s": tick / 2})
    return rows
