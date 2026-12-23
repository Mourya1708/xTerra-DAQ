"""Embedded engineering calculations (deterministic, no random numbers).

Each line of the output is: what is checked -> formula -> value -> target -> met or not
-> where the inputs come from. Shared inputs come from the V/I, thermistor, memory, network and firmware study
configurations listed under uses in embedded_calcs_config.yaml.

    python embedded_calcs.py                       # writes ../output_plots/embedded_calcs.md / .json
    python embedded_calcs.py --set mcu.cpu_hz=600e6

Sections
  E1  data rates per stream            E8  FDCAN bit timing
  E2  USB budget                       E9  Ethernet capture
  E3  buffers and stall survival       E10 CPU budget
  E4  XSPI / PSRAM bandwidth           E11 clock tree
  E5  AD4630-20 read-out timing        E12 USB power profiles with fan
  E6  sampling-jitter SNR              E13 thermistor front end
  E7  timebase and time stamps         E14 end-to-end latency
                                       E15 V/I scaling constants
"""
import argparse
import json
import math
import os
import sys

sys.dont_write_bytecode = True
import yaml  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, os.pardir, "output_plots")
sys.path.insert(0, HERE)

import can_eth_cfg  # noqa: E402
import can_model  # noqa: E402
import eth_model  # noqa: E402
import therm_model  # noqa: E402

ROWS = []


def row(sec, item, value, unit, formula="", target="", ok=None, src="", note=""):
    """ok: True -> target met, False -> not met (give a note), None -> no target."""
    status = "INFO" if ok is None else ("PASS" if ok else "CHECK")
    ROWS.append({"section": sec, "item": item, "value": value, "unit": unit, "formula": formula,
                 "target": target, "status": status, "source": src, "note": note})
    return value


# ------------------------------------------------------------------ config
def _coerce(x):
    if isinstance(x, dict):
        return {k: _coerce(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_coerce(v) for v in x]
    if isinstance(x, str) and any(ch in x for ch in "eE"):  # PyYAML reads 2e6 as a string
        try:
            return float(x)
        except ValueError:
            return x
    return x


def load(overrides=()):
    with open(os.path.join(HERE, "embedded_calcs_config.yaml")) as f:
        c = _coerce(yaml.safe_load(f))
    def source(key):
        return can_eth_cfg.load(os.path.join(HERE, c["uses"][key]))

    vi, mem = source("vi_config"), source("memory_config")
    fw, s, t = source("firmware_config"), source("streams_config"), source("thermistor_config")
    c["vi"] = vi
    c["fw"] = fw
    a = s["adc_vi"]
    a.update(sample_rate_hz=vi["frame_mhz"]*1e6, sample_bytes=vi["packed_bytes_per_channel"],
             block_samples=vi["block_pairs"])
    c["vi_adc"].update(bits=vi["bits"], quiet_after_cnv_ns=vi["quiet_after_ns"],
                       quiet_before_cnv_ns=vi["quiet_before_ns"])
    c["vi_timers"].update(kernel_hz=vi["timer_mhz"]*1e6, cs_start_ticks=vi["cs_start_ticks"],
                          cs_low_ticks=vi["cs_width_ticks"], sck_start_ticks=vi["clock_delay_ticks"],
                          sck_period_ticks=vi["ticks_per_bit"], sck_high_ticks=vi["ticks_per_bit"]/2,
                          select_low_ticks=vi["select_width_ticks"])
    c["isolator"].update(path_max_ns=vi["crossing_ns"], echo_round_trip_max_ns=vi["crossing_ns"])
    case = next(case for case in mem["cases"] if case["name"] == mem["recommended_case"])
    c["xspi"] = dict(mem["psram_bus"], psram_bytes=case["psram_bytes"])
    c["capture"] = mem["capture"]
    s["buffer"]["ring_bytes"] = case["ring_bytes"]
    s["usb"].update(host_queue_bytes=case["host_queue_bytes"], throughput_Bps=mem["usb"]["throughput_mb_per_s"]*1e6)
    c["packet"].update(mem["packet"], status_period_s=mem["status"]["period_s"],
                       status_payload_bytes=mem["status"]["payload_bytes"])
    frame = t["frame"]
    c["slot_us"] = frame["slot_us"]
    s["thermistor"].update(channels=t["channels"], scan_rate_hz=1e6/(frame["slot_us"]*frame["slots"]))
    clock = fw["clock_study"]
    c["mcu"].update(cpu_hz=vi["cpu_mhz"]*1e6, clock_sweep_hz=clock["clock_sweep_hz"],
                    cpu_limit_pct=clock["cpu_limit_pct"])
    c["timebase"].update(tick_hz=clock["timer_hz"], counter_bits=clock["timer_bits"], crystal_ppm=clock["clock_ppm"])
    c["eth_rx"]["descriptors"] = fw["firmware"]["eth_rx_descriptors"]
    for job in ("therm_slot", "usb_chunk", "systick", "status"):
        name = "rtos_tick" if job == "systick" else job
        c["cpu_cost_us"][name] = fw["firmware"][job+"_cycles"]/300
    for item in overrides:
        key, _, raw = item.partition("=")
        node = c
        *path, last = key.split(".")
        for p in path:
            node = node[p]
        if last not in node:
            raise SystemExit(f"--set: unknown key '{key}'")
        node[last] = _coerce(yaml.safe_load(raw))
    c["clocks"]["needs"].update(sysclk=c["mcu"]["cpu_hz"], adc_kernel=t["adc"]["clock_hz"])
    c["clocks"]["fixed"]["adc_cnv"]["hz"] = a["sample_rate_hz"]
    s["mcu"]["cpu_hz"] = c["mcu"]["cpu_hz"]      # one clock for every model
    return c, s, t


def ovh(c):
    return c["packet"]["header_bytes"] + c["packet"]["crc_bytes"]


# ------------------------------------------------------------------ E1 data rates
def e1_rates(c, s):
    a, th, k = s["adc_vi"], s["thermistor"], ovh(c)
    vi_pkt = k + 2 * a["sample_bytes"] * a["block_samples"]
    vi = vi_pkt * a["sample_rate_hz"] / (a["block_samples"] * a.get("stream_decimation", 1))
    row("E1", "V/I packet size", vi_pkt, "B", f"{k} + 2 ch x {a['sample_bytes']} B x {a['block_samples']}", src="Design")
    row("E1", "V/I packets per second", a["sample_rate_hz"] / a["block_samples"], "1/s",
        f"{a['sample_rate_hz']:.0f} / {a['block_samples']}", src="Design")
    row("E1", "V/I stream", vi / 1e6, "MB/s", "packet x packets/s", src="Design")

    hc = s["can"]["health_check"]
    n_bus = len(s["can"]["buses"])
    fps_bus = can_model.health_frames_per_s(s)
    can_pkt = (k + c["packet"]["can_extra_bytes"] + hc["request_payload"]
               + k + c["packet"]["can_extra_bytes"] + hc["reply_payload"]) / 2
    can = n_bus * fps_bus * can_pkt
    row("E1", "CAN health-check frames per bus", fps_bus, "1/s",
        f"2 x {hc['nodes_per_bus']} nodes x {hc['request_hz']:g} Hz (request + reply)", src="PS / Design")
    row("E1", "CAN stream (realistic)", can / 1e3, "KB/s", f"{n_bus} buses x {fps_bus:g}/s x {can_pkt:g} B", src="Design")
    stuff = s["can"]["stuffing_factor"]
    can_stress = 0.0
    for bus in s["can"]["buses"]:
        sizes, p = can_model.mix(bus)
        mean_pkt = sum(pi * (k + c["packet"]["can_extra_bytes"] + sz) for sz, pi in zip(sizes, p))
        can_stress += can_model.frames_per_s(bus, stuff) * mean_pkt
    row("E1", "CAN stream (stress, buses at configured load)", can_stress / 1e3, "KB/s",
        "sum over buses: load / mean frame time x mean packet", src="Assumption")

    e = s["ethernet"]
    eth = eth_model.budget_Bps(e) if e.get("enabled", True) else 0.0
    row("E1", "Ethernet frames per second", eth_model.frames_per_s(e) * eth_model.visible_fraction(e), "1/s",
        f"{e['traffic']['load_pct']:g} % x 100 Mbit/s / mean wire frame", src="Assumption")
    row("E1", "Ethernet stream", eth / 1e6, "MB/s", f"frames/s x (22 + 2 + min(frame, {e['capture']['snaplen_bytes']}))",
        src="Design / Assumption")

    tp = k + th["frame_bytes"]
    temp = tp * th["scan_rate_hz"]
    row("E1", "Thermistor stream", temp / 1e3, "KB/s",
        f"({k} + {th['frame_bytes']}) B x {th['scan_rate_hz']:g} Hz", src="Design")
    status = (k + c["packet"]["status_payload_bytes"]) / c["packet"]["status_period_s"]
    row("E1", "Status stream", status, "B/s", f"({k} + 12) B / 1 s", src="Design")
    total = vi + can + eth + temp + status
    row("E1", "Total to laptop (realistic CAN)", total / 1e6, "MB/s", "sum of streams", src="")
    return {"vi": vi, "can": can, "can_stress": can_stress, "eth": eth, "temp": temp, "status": status, "total": total}


# ------------------------------------------------------------------ E2 USB
def e2_usb(c, s, r):
    u = c["usb_hs"]
    theo = u["packets_per_microframe"] * u["max_packet_bytes"] / u["microframe_s"]
    row("E2", "USB HS bulk ceiling", theo / 1e6, "MB/s", "13 x 512 B per 125 us microframe", src="Standard")
    sus = s["usb"]["throughput_Bps"]
    row("E2", "Sustained USB rate used in design", sus / 1e6, "MB/s", "", src="Assumption")
    pct = 100 * r["total"] / sus
    row("E2", "USB load, realistic", pct, "%", "total / sustained", "< 50 %", pct < 50, "")
    worst = r["total"] - r["can"] + r["can_stress"]
    pct_w = 100 * worst / sus
    row("E2", "USB load, stress CAN", pct_w, "%", "", "< 50 %", pct_w < 50, "")
    head = sus - r["total"]
    row("E2", "Spare USB bandwidth for catch-up", head / 1e6, "MB/s", "sustained - total", "> 0", head > 0, "")
    return {"sustained": sus, "spare": head}


# ------------------------------------------------------------------ E3 buffers
def e3_buffers(c, s, r):
    tot = r["total"]
    ring, q, ps = s["buffer"]["ring_bytes"], s["usb"]["host_queue_bytes"], c["xspi"]["psram_bytes"]
    ring -= s["buffer"]["event_reserve_bytes"]  # conservative capacity before shedding optional traffic
    t_ring = row("E3", "On-chip ring survives a USB stop for", 1e3 * ring / tot, "ms",
                 f"{ring} B after CAN/fault reserve / total rate", "> 20 ms (typical laptop pause)", 1e3 * ring / tot > 20, "Design")
    row("E3", "+ laptop queue", 1e3 * (ring + q) / tot, "ms", f"({ring} + {q}) B / total", "> 200 ms rare stall",
        1e3 * (ring + q) / tot > 200, "Design")
    row("E3", "+ PSRAM 32 MB", (ring + ps) / tot, "s", f"({ring} + {ps}) B / total", "> 1 s", (ring + ps) / tot > 1, "Design")
    row("E3", "ring + queue + PSRAM", (ring + q + ps) / tot, "s", "", src="Design")
    win = c["capture"]["window_ms"] * 1e-3 * r["vi"]
    row("E3", "Transient capture window (V/I)", win / 1e3, "KB", f"{c['capture']['window_ms']:g} ms x V/I rate", src="Design")
    row("E3", "Capture windows held in PSRAM", ps / win, "windows", "", ">= 10", ps / win >= 10, "")
    catch = s["buffer"]["ring_bytes"] / (s["usb"]["throughput_Bps"] - tot)
    row("E3", "Time to drain full board ring after USB resumes (host accepting data)", 1e3 * catch, "ms",
        "ring / spare USB", src="")
    return {"ring_ms": t_ring}


# ------------------------------------------------------------------ E4 XSPI / PSRAM
def e4_xspi(c, s, r):
    x = c["xspi"]
    raw = x["clock_hz"] * 2 * x["lanes"] / 8
    eff = raw * x["efficiency_pct"] / 100
    row("E4", "XSPI raw (100 MHz DTR x 8 lanes)", raw / 1e6, "MB/s", "f x 2 x 8 / 8", src="Design")
    row("E4", "XSPI usable", eff / 1e6, "MB/s", f"raw x {x['efficiency_pct']:g} %", src="Assumption")
    need_drain = 2 * r["total"]
    row("E4", "Needed while buffering (write in + read out)", need_drain / 1e6, "MB/s", "2 x total",
        f"< {eff/1e6:.0f} MB/s", need_drain < eff, "")
    need_catch = s["usb"]["throughput_Bps"] + r["total"]
    row("E4", "Needed during full-speed catch-up", need_catch / 1e6, "MB/s", "USB sustained + total in",
        f"< {eff/1e6:.0f} MB/s", need_catch < eff, "")
    row("E4", "PSRAM fill time if USB stops", x["psram_bytes"] / r["total"], "s", "32 MB / total", src="")


# ------------------------------------------------------------------ E5 AD4630-20 read-out
def e5_readout(c, s):
    """Times are from the CNV edge at the ADC. The MCU timers start from FRAME (a copy of CNV that has
    crossed the isolator), so every MCU edge reaches the ADC one isolator path later."""
    v, iso, spi, tm = c["vi_adc"], c["isolator"], c["mcu_spi"], c["vi_timers"]
    fs = s["adc_vi"]["sample_rate_hz"]
    tick = 1e9 / tm["kernel_hz"]
    t_cyc = 1e9 / fs
    row("E5", "Conversion period", t_cyc, "ns", f"1 / {fs/1e6:g} MSPS", src="Design")
    win_open, win_close = v["quiet_after_cnv_ns"], t_cyc - v["quiet_before_cnv_ns"]
    row("E5", "Read window", win_close - win_open, "ns",
        f"{t_cyc:g} - {v['quiet_after_cnv_ns']:g} - {v['quiet_before_cnv_ns']:g} (quiet times)", src="Design / Datasheet")
    bits = v["bits"] / v["lanes_per_channel"]
    burst = bits / v["sck_hz"] * 1e9
    row("E5", "Read burst (20 bits, 1 lane, SDR)", burst, "ns", f"{bits:g} bits / {v['sck_hz']/1e6:g} MHz", src="Design")
    row("E5", "Timer tick", tick, "ns", f"1 / {tm['kernel_hz']/1e6:g} MHz V/I timer kernel", src="Design")
    sck_ticks = tm["sck_period_ticks"] * tick
    row("E5", "SCK from timer", 1e3 / sck_ticks, "MHz", f"{tm['sck_period_ticks']} ticks per bit",
        f"= {v['sck_hz']/1e6:g} MHz", abs(1e3 / sck_ticks - v["sck_hz"] / 1e6) < 0.01, "Design")
    cs_len = tm["cs_low_ticks"] * tick
    row("E5", "CS low time", cs_len, "ns", f"{tm['cs_low_ticks']} ticks", f">= burst {burst:g} ns", cs_len >= burst, "Design")
    start_min = iso["path_min_ns"] + tm["cs_start_ticks"] * tick
    start_max = iso["path_max_ns"] + (tm["cs_start_ticks"] + tm["etr_sync_ticks"]) * tick
    early = start_min - win_open
    row("E5", "Margin: CS falls after the quiet time", early, "ns",
        f"{iso['path_min_ns']:g} ns fastest path + {tm['cs_start_ticks']} tick - {win_open:g}", "> 0", early > 0, "Assumption")
    late = win_close - (start_max + cs_len)
    row("E5", "Margin: CS rises before the next quiet time (worst)", late, "ns",
        f"{win_close:.1f} - ({iso['path_max_ns']:g} ns path + {tm['cs_start_ticks'] + tm['etr_sync_ticks']} ticks + {cs_len:.1f})",
        "> 0", late > 0, "Design / Assumption")
    window = win_close - win_open
    crossing = iso["path_max_ns"]
    margin = window - burst - crossing
    row("E5", "Aggregate read-window margin", margin, "ns",
        f"{window:g} ns window - {burst:g} ns burst - {crossing:g} ns crossings",
        "> 0", margin > 0, "Design")
    last_sck = (tm["sck_start_ticks"] + (bits - 1) * tm["sck_period_ticks"] + tm["sck_high_ticks"]) * tick
    row("E5", "Last SCK falling edge before CS rises", cs_len - last_sck, "ns",
        f"CS {tm['cs_low_ticks']} ticks - ({tm['sck_start_ticks']} + 19 x 6 + 3) ticks", "> 0", cs_len > last_sck, "Design")
    sel_end = tm["select_low_ticks"] * tick
    last_rise = (tm["cs_start_ticks"] + tm["sck_start_ticks"] + (bits - 1)*tm["sck_period_ticks"]) * tick
    for name, rt in (("typ", iso["echo_round_trip_typ_ns"]), ("worst", iso["echo_round_trip_max_ns"])):
        m = sel_end - (last_rise + rt)
        row("E5", f"Receiver select stays low past the 20th rising echo edge ({name})", m, "ns",
            f"{tm['select_low_ticks']} ticks from FRAME - (last rising edge + {rt:g} ns echo round trip)", "> 0", m > 0,
            "Design", "" if m > 0 else
            "To be confirmed at bring-up (scope: select rises after the 20th rising echo edge); "
            "each extra select tick adds 3.3 ns, and the cycle has room for it")
    row("E5", "Isolator lane rate (data and echo clock)", v["sck_hz"] / 1e6, "Mbit/s", "SCK (SDR)",
        f"<= {iso['max_data_rate_bps']/1e6:g}", v["sck_hz"] <= iso["max_data_rate_bps"], "Datasheet ISO6041")
    row("E5", "Plain SPI limit through isolator (why echo clock)", iso["plain_spi_max_hz"] / 1e6, "MHz",
        "round trip limits SCK", f"register access at <= {spi['register_sck_max_hz']/1e6:g} MHz",
        spi["register_sck_max_hz"] <= iso["plain_spi_max_hz"], "Datasheet ISO6041 / Design")
    for edge in ("setup", "hold"):
        available = spi[edge + "_available_ns"]
        target = spi[edge + "_target_ns"]
        row("E5", f"Receiver {edge} headroom", available-target, "ns",
            f"{available:g} ns available - {target:g} ns required", ">= 0", available >= target,
            "Sensing handoff; confirm MCU requirements at 50 MHz")
    dma = 2 * fs * 4
    row("E5", "DMA traffic: 2 receivers x 2 M words/s x 4 B", dma / 1e6, "MB/s", "20-bit frames land in 32-bit words",
        src="Design")
    row("E5", "Jumper fallback, 20-bit at 1 MSPS: V/I stream", (ovh(c) + 6 * s["adc_vi"]["block_samples"]) * v["fallback_rate_hz"]
        / s["adc_vi"]["block_samples"] / 1e6, "MB/s", "same packet, half the rate", src="Design")
    return {"tick_ns": tick}


# ------------------------------------------------------------------ E15 V/I scaling
def e15_scaling(c, s):
    f, v = c["vi_frontend"], c["vi_adc"]
    lsb = 2 * f["vref_v"] / 2 ** v["bits"]
    row("E15", "ADC LSB (20-bit, +/-VREF)", lsb * 1e6, "uV", f"2 x {f['vref_v']:g} V / 2^20", src="Design")
    low, high = -f["vref_v"], f["vref_v"]-lsb
    for channel, gain, offset, unit in (
        ("Current", f["current_gain_v_per_a"], f["current_offset_v"], "A"),
        ("Voltage", f["voltage_gain_v_per_v"], f["voltage_offset_v"], "V")):
        lo, hi = (low-offset)/gain, (high-offset)/gain
        row("E15", channel+" range", f"{lo:.1f} to {hi:.1f}", unit, "(ADC voltage - offset) / gain",
            "covers 0-100 V" if unit=="V" else "", lo <= 0 and hi >= 100 if unit=="V" else None,
            "Nominal calibration coefficients; calibrate each board")
        row("E15", channel+" per LSB", 1000*lsb/gain, "m"+unit, "ADC LSB / gain", src="Design")
    row("E15", "Current auto-zero averaging time", 1000*f["zero_samples"]/s["adc_vi"]["sample_rate_hz"],
        "ms", f"{f['zero_samples']} raw samples / sample rate", src="Sensing handoff",
        note="After 60 s warm-up at startup; in operation require |I| < 0.5 A for 1 s and motors disabled if available. Skip if shunt temperature changes by more than 1 C; update offset by 0.1 of the difference. Zero voltage only at startup with the bus disconnected.".replace("|I|","abs(I)"))
    row("E15", "Shunt gain shift for a 50 C rise", f["shunt_tcr_max_ppm_per_c"]*50/1e4, "%",
        "maximum temperature coefficient x 50 C", src="Sensing handoff",
        note="Read TMP05 at 10 Hz: T = 421 - 751 TH/TL. Apply Icorr = I / (1 + alpha (T - Tcal)); use alpha = 0 until measured for the shunt.")
    row("E15", "Shunt offset meaning 1 mA", f["r_shunt_ohm"] * 1e-3 * 1e6, "uV", "1 mA x 1 mOhm", src="Design")
    sw = f["pwrclk_hz"] / 2
    row("E15", "Island DC-DC switching frequency", sw / 1e3, "kHz", "PWRCLK / 2", f"> signal band {v['signal_bw_hz']/1e3:g} kHz",
        sw > v["signal_bw_hz"], "Design")
    p = f["shunt_current_a"] ** 2 * f["r_shunt_ohm"]
    row("E15", f"Shunt dissipation at {f['shunt_current_a']:g} A", p, "W", "I^2 R", src="Design")


# ------------------------------------------------------------------ E6 jitter SNR
def e6_jitter(c):
    v = c["vi_adc"]
    snr_j = -20 * math.log10(2 * math.pi * v["signal_bw_hz"] * v["cnv_jitter_ps"] * 1e-12)
    row("E6", "Jitter-limited SNR at 200 kHz", snr_j, "dB", "-20 log10(2 pi f t_j)",
        f"> ADC SNR {v['snr_db']:g} dB", snr_j > v["snr_db"], "Design / PS")
    ideal = 6.02 * v["bits"] + 1.76
    row("E6", "Ideal 20-bit SNR", ideal, "dB", "6.02 N + 1.76", src="")
    comb = -10 * math.log10(10 ** (-v["snr_db"] / 10) + 10 ** (-snr_j / 10))
    row("E6", "ADC SNR with jitter added (full-scale 200 kHz tone)", comb, "dB", "power sum", src="Datasheet AD4630-20")
    loss = v["snr_db"] - comb
    snr_j_ok = v["snr_db"] - 10 * math.log10(10 ** (0.5 / 10) - 1)
    f_ok = 10 ** (-snr_j_ok / 20) / (2 * math.pi * v["cnv_jitter_ps"] * 1e-12)
    row("E6", "SNR lost to jitter at 200 kHz", loss, "dB", "ADC SNR - combined", "< 0.5 dB", loss < 0.5,
        "Datasheet AD4630-20", "" if loss < 0.5 else
        f"Only for a full-scale tone at the band edge; below {f_ok/1e3:.0f} kHz the loss is under 0.5 dB")
    tj_max = 10 ** (-(v["snr_db"] + 6) / 20) / (2 * math.pi * v["signal_bw_hz"]) * 1e12
    row("E6", "Largest jitter keeping 6 dB below ADC noise", tj_max, "ps", "", src="")


# ------------------------------------------------------------------ E7 timebase
def e7_timebase(c, t, s):
    tb = c["timebase"]
    tick_ns = 1e9 / tb["tick_hz"]
    row("E7", "Timer tick", tick_ns, "ns", "1 / master timestamp frequency", src="Firmware configuration")
    wrap = 2 ** tb["counter_bits"] / tb["tick_hz"]
    row("E7", "32-bit counter wraps every", wrap, "s", "2^32 / 10 MHz",
        f"> 2 x read interval ({tb['max_unextended_read_s']:g} s)", wrap > 2 * tb["max_unextended_read_s"], "")
    row("E7", "64-bit extended counter lasts", 2 ** 64 / tb["tick_hz"] / 3.15576e7, "years", "", src="")
    row("E7", "Drift vs real time (shared by all streams)", tb["crystal_ppm"] * 3600e-6 * 1e3, "ms/h",
        f"+/-{tb['crystal_ppm']:g} ppm x 3600 s", src="Assumption")
    from fw_timebase import budget
    model = dict(s, timing=dict(c["fw"]["timing"], gpio_capture_tick_us=tick_ns/1000),
                 isolation=c["fw"]["isolation"],
                 mcu=dict(s["mcu"], timer_hz=tb["tick_hz"], clock_ppm=tb["crystal_ppm"]),
                 adc_vi=dict(s["adc_vi"], cnv_clock_ppm=c["fw"]["island_clock_ppm"]))
    window_s = therm_model.slot_timing(t)["window_us"] * 1e-6
    for entry in budget(model, window_s):
        if entry["stream"] not in ("Master timer tick", "Thermistors"):
            row("E7", "Timestamp contribution: " + entry["stream"], entry["error_s"]*1e6,
                "us", entry["how"], src="Firmware timestamp study")
    f = t["frame"]
    a = t["adc"]
    win_us = f["conversions"] * (a["sample_cycles"] + a["conv_cycles"]) / a["clock_hz"] * 1e6
    row("E7", "Stamp error: thermistor (averaging window / 2)", win_us / 2, "us",
        f"{f['conversions']} conversions averaged over {win_us:.0f} us, stamp at the centre",
        "<< 10 ms sample period", win_us / 2 < 1e3, "Design")


# ------------------------------------------------------------------ E8 FDCAN bit timing
def _bit_timing(kernel, rate, sp, lim):
    best = None
    for brp in range(1, lim["brp_max"] + 1):
        tq = kernel / brp / rate
        if abs(tq - round(tq)) > 1e-9:
            continue
        n = int(round(tq))
        seg2 = max(1, round(n * (1 - sp / 100)))
        seg1 = n - 1 - seg2
        if not (1 <= seg1 <= lim["tseg1_max"] and seg2 <= lim["tseg2_max"]):
            continue
        cand = {"brp": brp, "tq_per_bit": n, "tseg1": seg1, "tseg2": seg2, "sjw": seg2,
                "sample_point_pct": 100 * (1 + seg1) / n}
        if best is None or n > best["tq_per_bit"]:
            best = cand
        break  # smallest prescaler gives the finest time quantum
    return best


def e8_can(c, s):
    fd = c["fdcan"]
    stuff = s["can"]["stuffing_factor"]
    out = {}
    for phase, key in (("nominal", "arb_bitrate"), ("data", "data_bitrate")):
        rate = s["can"]["buses"][0][key]
        bt = _bit_timing(fd["kernel_hz"], rate, fd["sample_point_target_pct"], fd["limits"][phase])
        out[phase] = bt
        if bt is None:
            row("E8", f"{phase} bit timing at {rate/1e6:g} Mbit/s", float("nan"), "", "no integer solution", "", False, "")
            continue
        row("E8", f"{phase} {rate/1e6:g} Mbit/s: prescaler / TQ per bit", f"{bt['brp']} / {bt['tq_per_bit']}", "",
            f"{fd['kernel_hz']/1e6:g} MHz / brp / rate", src="Design")
        row("E8", f"{phase}: TSEG1 / TSEG2 / SJW", f"{bt['tseg1']} / {bt['tseg2']} / {bt['sjw']}", "TQ", src="Design")
        row("E8", f"{phase}: sample point", bt["sample_point_pct"], "%", "(1 + TSEG1) / TQ",
            f"{fd['sample_point_target_pct']:g} %", abs(bt["sample_point_pct"] - fd["sample_point_target_pct"]) < 2.5,
            "Standard")
    bit_ns = 1e9 / s["can"]["buses"][0]["data_bitrate"]
    tdc = fd["transceiver_loop_ns"] > 0.5 * bit_ns
    row("E8", "Transceiver loop delay vs data bit", f"{fd['transceiver_loop_ns']:g} / {bit_ns:g}", "ns",
        "loop delay > half a data bit -> transmitter delay compensation (TDC) on", "TDC on", None, "Assumption")
    if out.get("data"):
        tdco = out["data"]["tseg1"] + 1
        row("E8", "TDC offset (= data sample point)", tdco, "TQ", "TSEG1 + 1", src="Design")
    bus = s["can"]["buses"][0]
    for p in (8, 64):
        row("E8", f"Frame time, {p} B payload", can_model.frame_time_s(p, bus, stuff) * 1e6, "us",
            f"(29 nominal bits / 1M + data bits / 8M) x {stuff:g} stuffing", src="Standard / Assumption")
    load = can_model.health_frames_per_s(s) * can_model.frame_time_s(8, bus, stuff) * 100
    thermal = s["thermistor"]
    bus_tx = s["can"]["buses"][thermal["tx_bus_index"]]
    thermal_load = 100 * thermal["scan_rate_hz"] * can_model.frame_time_s(thermal["frame_bytes"], bus_tx, stuff)
    row("E8", "Thermal CAN TX load on " + bus_tx["name"], thermal_load, "%", "frame rate x wire time", src="Thermal firmware handoff")
    row("E8", "Bus load from health check", load, "%", "200 frames/s x 8 B frame time", "< 30 %", load < 30, "")


# ------------------------------------------------------------------ E9 Ethernet
def e9_eth(c, s):
    e, rx = s["ethernet"], c["eth_rx"]
    fps = eth_model.frames_per_s(e) * eth_model.visible_fraction(e)
    irq = fps / e["irq_batch_frames"]
    cpu = eth_model.cpu_s(fps, irq, e) * 100
    row("E9", "Interrupts per second (batch of 8)", irq, "1/s", "frames / 8", src="Design")
    row("E9", "CPU for capture, design load", cpu, "%", f"frames x {e['frame_cpu_us']:g} us + irq x {e['irq_cpu_us']:g} us",
        "< 10 %", cpu < 10, "Assumption")
    fmin = rx["min_wire_bytes"] * 8 / e["link_bps"]
    worst_fps = 1 / fmin
    cpu_w = eth_model.cpu_s(worst_fps, worst_fps / e["irq_batch_frames"], e) * 100
    row("E9", "CPU at 100 % load of 64 B frames", cpu_w, "%", f"{worst_fps:.0f} frames/s", "< 50 %", cpu_w < 50, "")
    tol = (rx["descriptors"] - e["irq_batch_frames"]) * fmin * 1e6
    row("E9", "Interrupt delay the descriptor ring tolerates (worst traffic)", tol, "us",
        f"({rx['descriptors']} - {e['irq_batch_frames']}) x {fmin*1e6:.2f} us", "> worst ISR latency 4 us", tol > 4, "Firmware ring depth; ISR latency is a model assumption")


# ------------------------------------------------------------------ E10 CPU budget
def paired_service_cycles(c, a):
    vi = c["vi"]
    return (2*vi["irq_cycles"] + vi["fixed_cycles"]
            + 2*a["sample_bytes"]*a["block_samples"]*vi["copy_cycles_per_byte"])


def e10_cpu(c, s, r):
    k = c["cpu_cost_us"]
    a, e = s["adc_vi"], s["ethernet"]
    vi_rate = a["sample_rate_hz"] / a["block_samples"]
    vi_work_us = paired_service_cycles(c, a) / 300
    hc_fps = can_model.health_frames_per_s(s) * len(s["can"]["buses"])
    eth_fps = eth_model.frames_per_s(e) * eth_model.visible_fraction(e)
    tasks = {  # name: (events/s, cpu us at 300 MHz that scales with clock, us that does not)
        "V/I block": (vi_rate, vi_work_us, 0.0),
        "Thermal CAN TX": (s["thermistor"]["scan_rate_hz"], s["thermistor"]["tx_cpu_us"], 0.0),
        "CAN frames": (hc_fps, s["mcu"]["can_isr_cpu_us"], 0.0),
        "Ethernet frames": (eth_fps, e["frame_cpu_us"] + e["irq_cpu_us"] / e["irq_batch_frames"], 0.0),
        "Thermistor slots": (1e6 / c["slot_us"], k["therm_slot"], 0.0),
        "USB chunks": (1e3 / s["usb"]["chunk_ms"], k["usb_chunk"], 0.0),
        "RTOS tick": (k["rtos_tick_hz"], k["rtos_tick"], 0.0),
        "Status": (1 / c["packet"]["status_period_s"], k["status"], 0.0),
    }
    ref = 300e6
    out = {}
    sweep = [c["mcu"]["cpu_hz"]] + [f for f in c["mcu"]["clock_sweep_hz"] if f != c["mcu"]["cpu_hz"]]
    for f in sweep:
        total = 0.0
        for name, (n, cpu_us, fixed_us) in tasks.items():
            pct = n * (cpu_us * ref / f + fixed_us) * 1e-6 * 100
            total += pct
            if f == c["mcu"]["cpu_hz"]:
                row("E10", f"CPU: {name}", pct, "%", f"{n:,.0f}/s x {cpu_us*ref/f + fixed_us:.2f} us", src="Assumption")
        out[f] = total
        row("E10", f"CPU total at {f/1e6:.0f} MHz", total, "%", "sum of tasks", f"< {c['mcu']['cpu_limit_pct']:g} %",
            total < c["mcu"]["cpu_limit_pct"], "")
    return out


# ------------------------------------------------------------------ E11 clock tree
def _pll(hse, target, cl):
    lo_ref, hi_ref = cl["pll_ref_range_hz"]
    lo_v, hi_v = cl["vco_range_hz"]
    for m in range(1, 64):
        ref = hse / m
        if not lo_ref <= ref <= hi_ref:
            continue
        for p in range(1, 129):
            vco = target * p
            if not lo_v <= vco <= hi_v:
                continue
            n = vco / ref
            if abs(n - round(n)) < 1e-9 and 4 <= round(n) <= 512:
                return {"M": m, "N": int(round(n)), "div": p, "vco_mhz": vco / 1e6}
    return None


def e11_clocks(c):
    cl = c["clocks"]
    found = {}
    for hse in cl["hse_candidates_hz"]:
        ok = True
        for name, hz in cl["needs"].items():
            sol = _pll(hse, hz, cl)
            ok &= sol is not None
            if sol:
                row("E11", f"HSE {hse/1e6:g} MHz -> {name} {hz/1e6:g} MHz", f"M={sol['M']} N={sol['N']} /{sol['div']}",
                    "", f"VCO {sol['vco_mhz']:.0f} MHz", src="Assumption (RM0477 ranges)")
            else:
                row("E11", f"HSE {hse/1e6:g} MHz -> {name} {hz/1e6:g} MHz", "no exact integer PLL", "", "", "", False, "")
        found[hse] = ok
    for name, d in cl["fixed"].items():
        row("E11", f"{name}", d["hz"] / 1e6, "MHz", d["from"], src="Design")
    row("E11", "HSE crystal frequency", "not fixed yet", "", "", "pick one marked exact above", None, "Open")
    return found


# ------------------------------------------------------------------ E12 power
def e12_power(c):
    p = c["power"]

    fan = p["fan_w"]
    for profile in p["profiles"]:
        for i, case in enumerate(("typical", "hot")):
            label = f"{profile['name']}, {case}"
            base = profile["base_w"][i]
            load = base + fan
            source = "USB & Isolated Power, p. 3; Noctua NF-A4x10 5V maximum"
            row("E12", label + ": total 5V_DAQ load", load, "W",
                f"{base:.3f} W baseline + {fan:.3f} W fan", src=source)
            # Anchor upstream losses to the published current at zero added load.
            v, r = p["v_host"][i], p["r_loop_ohm"][i]
            initial = profile["j1_a"][i]
            required = initial*(v-r*initial) + fan/p["eta_chain"][i]
            amps = 2*required / (v + math.sqrt(v*v - 4*r*required))
            row("E12", label + ": J1 current demand", amps, "A",
                f"I(V - IR) = baseline connector power after loop loss + fan / efficiency; baseline {initial:g} A",
                f"<= {p['j1_limit_a']:g} A", amps <= p["j1_limit_a"], source)
            margins = {"6 W module": p["module_w"] - load}
            if "boot_high_rp_margin_w" in profile:
                margins["3 A advertised, boot"] = profile["boot_high_rp_margin_w"][i] - fan
            else:
                for key, tier in (("low_rp", "1.5 A advertised"), ("high_rp", "3 A advertised")):
                    margins[tier] = p["run_available_w"][key][i] - load
            for tier, spare in margins.items():
                row("E12", label + ": " + tier + " margin", spare, "W",
                    "available output power minus fan-inclusive load", ">= 0 W", spare >= 0, source)


# ------------------------------------------------------------------ E13 thermistor
def e13_therm(t):
    st = therm_model.slot_timing(t)
    f = t["frame"]
    row("E13", "Paired ADC slot", f["slot_us"], "us", "both banks sampled in the same slot",
        src="Thermistor firmware specification, p. 3")
    row("E13", "DMA results per ADC per slot", f["conversions"] / f["hw_oversampling"], "",
        f"{f['conversions']} conversions / {f['hw_oversampling']} hardware oversampling",
        src="Thermistor firmware specification, p. 3")
    row("E13", "Range switch thresholds, LO to HI / HI to LO",
        f"{t['autorange']['up_ohm']/1000:g} / {t['autorange']['down_ohm']/1000:g}", "kOhm",
        "apply hysteresis per channel", src="Thermistor firmware specification, p. 6")
    row("E13", "Frame", st["frame_ms"], "ms", f"{f['slots']} slots x {f['slot_us']:g} us", "10 ms (100 Hz)",
        abs(st["frame_ms"] - 10) < 1e-9, "Design")
    row("E13", "One conversion", st["t_conv_ns"], "ns", "(12.5 + 12.5) cycles / 64 MHz", src="Design / Datasheet")
    row("E13", "Conversion window", st["window_us"], "us", f"{f['conversions']} x t_conv", src="Design")
    row("E13", "Conversions end at", st["adc_end_us"], "us", "settle + window",
        f"<= excitation off {f['exc_off_us']:g} us", st["adc_end_us"] <= f["exc_off_us"] + 1e-9, "Design")
    row("E13", "Excitation duty", st["duty_pct"], "%", "600 us / 10 ms", src="Design")
    row("E13", "Largest sum of 1,280 codes", st["max_sum"], "", "1280 x 4095", "< 2^32", st["max_sum"] < 2 ** 32, "Design")
    d = t["divider"]
    tau = therm_model.settling_tau_s(d["r1h_ohm"] + d["switch_ohm"], d["r2_ohm"], d["c1_f"])
    row("E13", "Settling time constant (worst, high range)", tau * 1e6, "us", "(R1H + R2) x C1", src="Design")
    res = float(therm_model.settle_residual_lsb(f["settle_us"], tau, t["adc"]["bits"]))
    row("E13", "Residual after 100 us settle", res, "LSB", "4096 x exp(-100 us / tau)", "< 0.1 LSB", res < 0.1, "")
    worst_sigma = 0.0
    for tc in (-20.0, 25.0, 100.0, 200.0):
        rt = float(therm_model.r_ntc(tc, t["probe"]))
        rng = "HI" if rt > t["autorange"]["up_ohm"] else "LO"
        sg = float(therm_model.sigma_t(tc, t, rng))
        worst_sigma = max(worst_sigma, sg)
        row("E13", f"Noise 1 sigma at {tc:g} C ({rng} range)", sg, "C", "ADC noise / sqrt(1280) through divider slope",
            f"< {t['resolution_target_c']:g} C", sg < t["resolution_target_c"], "Datasheet / Design")
    sh = max(float(therm_model.self_heating_c(tc, t, rg)) for tc in range(-20, 201, 5) for rg in ("LO", "HI"))
    row("E13", "Worst self-heating", sh, "C", "VREF^2 R_T / (R1 + R_T)^2 x duty / dissipation", f"< {t['resolution_target_c']:g} C", sh < t["resolution_target_c"],
        "Design / Assumption")


# ------------------------------------------------------------------ E14 latency
def e14_latency(c, s):
    a = s["adc_vi"]
    fill = a["block_samples"] / a["sample_rate_hz"] * 1e3
    pkt = 2 * a["sample_bytes"] * a["block_samples"] + ovh(c)
    pack = paired_service_cycles(c, a) / c["mcu"]["cpu_hz"] * 1e3
    wait = s["usb"]["chunk_ms"]
    xfer = pkt / s["usb"]["throughput_Bps"] * 1e3
    row("E14", "V/I block fill", fill, "ms", "2048 / 2 MSPS", src="Design")
    row("E14", "Paired DMA block service", pack, "ms", "two IRQs + fixed block work + packed-byte copy, divided by CPU clock", src="Assumption")
    row("E14", "Wait for next USB chunk (worst)", wait, "ms", "", src="Design")
    row("E14", "USB transfer of one packet", xfer, "ms", f"{pkt} B / sustained USB", src="Assumption")
    tot = fill + pack + wait + xfer
    row("E14", "Sample to laptop, worst (no stall)", tot, "ms", "sum", "< 10 ms (live view)", tot < 10, "Assumption")


# ------------------------------------------------------------------ output
def write(cfg_note):
    os.makedirs(OUT_DIR, exist_ok=True)
    with open(os.path.join(OUT_DIR, "embedded_calcs.json"), "w") as f:
        json.dump(ROWS, f, indent=1, default=str)
    titles = {"E1": "Data rates", "E2": "USB budget", "E3": "Buffers", "E4": "XSPI / PSRAM bandwidth",
              "E5": "AD4630-20 read-out timing", "E6": "Sampling-jitter SNR", "E7": "Timebase and time stamps",
              "E8": "FDCAN bit timing", "E9": "Ethernet capture", "E10": "CPU budget", "E11": "Clock tree",
              "E12": "Power per firmware module", "E13": "Thermistor front end", "E14": "End-to-end latency",
              "E15": "V/I scaling constants"}

    def fmt(v):
        if isinstance(v, float):
            if v != v:
                return "-"
            return f"{v:,.4g}" if abs(v) < 1e5 else f"{v:,.0f}"
        return str(v)

    lines = ["# Embedded engineering calculations", "", cfg_note, "",
             "Each row: quantity, value, formula, target where there is one, whether the target is met, and "
             "where the inputs come from (Design = our schematic and firmware design, Datasheet = vendor figure, "
             "Standard = protocol standard, PS = problem statement, Assumption = estimate to confirm on the board).",
             ""]
    n = {"PASS": 0, "CHECK": 0, "INFO": 0}
    for r in ROWS:
        n[r["status"]] += 1
    lines += [f"Targets met: {n['PASS']} of {n['PASS'] + n['CHECK']}. Rows not met carry a note.", ""]
    met = {"PASS": "Yes", "CHECK": "No", "INFO": ""}
    for sec, title in titles.items():
        rs = [r for r in ROWS if r["section"] == sec]
        if not rs:
            continue
        lines += [f"## {sec} {title}", "", "| Item | Value | Unit | Formula | Target | Met | Source |",
                  "|---|---|---|---|---|---|---|"]
        for r in rs:
            lines.append(f"| {r['item']} | {fmt(r['value'])} | {r['unit']} | {r['formula']} | {r['target']} | "
                         f"{met[r['status']]} | {r['source']} |")
        notes = [r for r in rs if r["note"]]
        if notes:
            lines.append("")
            for text in dict.fromkeys(r["note"] for r in notes):
                items = ", ".join(f"\"{r['item']}\"" for r in notes if r["note"] == text)
                lines.append(f"- Note on {items}: {text}")
        lines.append("")
    with open(os.path.join(OUT_DIR, "embedded_calcs.md"), "w") as f:
        f.write("\n".join(lines))
    return n


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--set", action="append", default=[], metavar="key=value")
    args = ap.parse_args()
    c, s, t = load(args.set)
    r = e1_rates(c, s)
    e2_usb(c, s, r)
    e3_buffers(c, s, r)
    e4_xspi(c, s, r)
    e5_readout(c, s)
    e6_jitter(c)
    e7_timebase(c, t, s)
    e8_can(c, s)
    e9_eth(c, s)
    e10_cpu(c, s, r)
    e11_clocks(c)
    e12_power(c)
    e13_therm(t)
    e14_latency(c, s)
    e15_scaling(c, s)
    note = (f"MCU {c['mcu']['part']} at {c['mcu']['cpu_hz']/1e6:.0f} MHz (part rated {c['mcu']['cpu_max_hz']/1e6:.0f} MHz). "
            "Inputs: V/I firmware guide via vi_config.yaml; thermistor specification via therm_config.yaml; existing memory and network models via psram_config.yaml and can_eth_config.yaml. Scheduler settings and timing assumptions use fw_config.yaml. Other worksheet inputs use embedded_calcs_config.yaml.")
    n = write(note)
    for r_ in ROWS:
        if r_["status"] == "CHECK":
            print(f"Not met  {r_['section']} {r_['item']}: {r_['value']} {r_['unit']} (target {r_['target']})")
    print(f"Targets met {n['PASS']} of {n['PASS'] + n['CHECK']} -> {os.path.normpath(OUT_DIR)}/embedded_calcs.md")


if __name__ == "__main__":
    main()
