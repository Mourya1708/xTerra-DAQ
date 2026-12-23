"""Embedded simulation 2 - CAN FD timing, CPU load and health check.

    python can_run.py                                   # all experiments -> ../output_plots/
    python can_run.py --set can.timestamping=software
    python can_run.py --set can.health_check.timeout_ms=5

A  timestamp error: FDCAN hardware stamp vs timer read in the ISR -> can_A_timestamp_error.png
B  CPU used by CAN interrupts vs bus load (both buses)             -> can_B_cpu_load.png
C  health check (request/reply): response time, dead-node detection -> can_C_health_check.png
D  frame length and maximum frame rate per payload size             -> can_D_frame_length.png
E  full data path, realistic and stress CAN: is CAN ever dropped?   (table only)
"""
import sys
sys.dont_write_bytecode = True

import argparse
import json
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

import can_eth_cfg as C
import can_eth_pipeline as pipeline
import can_model

COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
FS_SCALE = 1.0
FIGSIZE = (8.5, 4.6)               # half the page width in the report


def fs(size):
    return size * FS_SCALE


plt.rcParams.update({"font.size": 9, "axes.edgecolor": INK2, "axes.labelcolor": INK,
                     "xtick.color": INK2, "ytick.color": INK2, "axes.grid": True,
                     "grid.color": GRID, "axes.spines.top": False, "axes.spines.right": False,
                     "lines.linewidth": 2})


def save(fig, out, name):
    fig.tight_layout()
    fig.savefig(os.path.join(out, name), dpi=150)
    plt.close(fig)


def frame_table(cfg):
    stuff = cfg["can"]["stuffing_factor"]
    bus = cfg["can"]["buses"][0]
    return [{"payload_B": p, "frame_us": 1e6 * can_model.frame_time_s(p, bus, stuff),
             "max_frames_per_s": 1.0 / can_model.frame_time_s(p, bus, stuff)}
            for p in (0, 8, 12, 16, 20, 24, 32, 48, 64)]


def exp_a(cfg, out):
    """Timestamp error from the event model, stress traffic so there are plenty of frames."""
    dur = min(cfg["pipeline"]["duration_s"], 5.0)
    errs = {}
    for mode in ("software", "hardware"):
        c = C.variant(cfg, **{"can.scenario": "stress", "can.timestamping": mode})
        errs[mode] = np.array(pipeline.run(c, duration_s=dur, stalls=[]).can_stamp_error_s) * 1e6
    sw = errs["software"]
    corrected = sw - sw.mean()                       # firmware subtracts the mean ISR delay
    hw = errs["hardware"]
    fig, ax = plt.subplots(figsize=FIGSIZE)
    bins = np.linspace(-2.5, 4.5, 57)
    for data, col, label in [(hw, COLORS[2], "hardware (FDCAN stamp)"),
                             (sw, COLORS[0], "software (timer read in ISR)"),
                             (corrected, COLORS[1], "software - mean ISR delay")]:
        ax.hist(data, bins=bins, color=col, alpha=0.75, label=label)
    ax.set_ylim(top=ax.get_ylim()[1] * 1.55)
    ax.set_xlabel("Timestamp error (µs)")
    ax.set_ylabel("Frames")
    ax.set_title(f"Timestamp error, {len(sw):,} frames", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper left")
    save(fig, out, "can_A_timestamp_error.png")
    return {"frames_simulated": int(len(sw)),
            "software_us": {"min": float(sw.min()), "max": float(sw.max()), "mean": float(sw.mean())},
            "software_corrected_abs_max_us": float(np.abs(corrected).max()),
            "hardware_max_us": float(hw.max())}


def exp_b(cfg, out):
    """CPU used by CAN interrupts as both buses get busier; health-check point marked."""
    stuff = cfg["can"]["stuffing_factor"]
    n_bus = len(cfg["can"]["buses"])
    loads = np.arange(10, 101, 10)
    cpu, fps_all = [], []
    for L in loads:
        c = C.variant(cfg, **{f"can.buses.{k}.load_pct": float(L) for k in range(n_bus)})
        fps = sum(can_model.frames_per_s(b, stuff) for b in c["can"]["buses"])
        fps_all.append(fps)
        cpu.append(100 * fps * cfg["mcu"]["can_isr_cpu_us"] * 1e-6)
    hc = cfg["can"]["health_check"]
    health_fps = can_model.health_frames_per_s(cfg)
    bus = cfg["can"]["buses"][0]
    t_mean = 0.5 * (can_model.frame_time_s(hc["request_payload"], bus, stuff)
                    + can_model.frame_time_s(hc["reply_payload"], bus, stuff))
    thermal = cfg["thermistor"]
    tx_bus = cfg["can"]["buses"][thermal["tx_bus_index"]]
    tx_pct = 100 * thermal["scan_rate_hz"] * can_model.frame_time_s(thermal["frame_bytes"], tx_bus, stuff)
    health_load = 100 * health_fps * t_mean
    health_cpu = 100 * n_bus * health_fps * cfg["mcu"]["can_isr_cpu_us"] * 1e-6
    fig, ax = plt.subplots(figsize=FIGSIZE)
    ax.plot(loads, cpu, "-o", color=COLORS[0], markersize=5, label="stress traffic (payload mix)")
    ax.plot([health_load], [health_cpu], "D", color=COLORS[1], markersize=8,
            label=f"health check: {health_load:.1f} % load")
    ax.text(loads[-1] - 4, cpu[-1], f"{cpu[-1]:.1f} % at {fps_all[-1] / 1e3:.1f}k frames/s",
            ha="right", va="center", fontsize=fs(8), color=INK2)
    ax.set_xlim(0, 105)
    ax.set_ylim(0, max(cpu) * 1.3)
    ax.set_xlabel("Load on each bus (%)")
    ax.set_ylabel("CPU used by CAN interrupts (%)")
    ax.set_title("CAN CPU load, both buses", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper left")
    save(fig, out, "can_B_cpu_load.png")
    return {"loads_pct": loads.tolist(), "cpu_pct": cpu, "frames_per_s": fps_all,
            "health_frames_per_s_per_bus": health_fps, "health_load_pct": health_load,
            "health_cpu_pct": health_cpu, "thermal_tx_load_pct": tx_pct}


def evaluate(log, cfg, rng):
    """Firmware view of one bus: measured response times and timeouts.

    log rows: (node, request_end, reply_end or nan, true_delay)."""
    c = cfg["can"]
    hc = c["health_check"]
    res_us = c["hw_stamp_resolution_us"] * 1e-6 if c["timestamping"] == "hardware" else None
    lo, hi = cfg["mcu"]["can_isr_latency_us"]

    def stamp(t):
        err = rng.uniform(0, res_us, len(t)) if res_us else rng.uniform(lo, hi, len(t)) * 1e-6
        return t + err

    node, req, rep, true = log.T
    ok = ~np.isnan(rep)
    measured = np.full_like(req, np.nan)
    measured[ok] = stamp(rep[ok]) - stamp(req[ok])
    return {"node": node.astype(int), "req": req, "ok": ok, "measured_s": measured, "true_s": true,
            "timeout_at": req[~ok] + hc["timeout_ms"] * 1e-3, "timeout_node": node[~ok].astype(int)}


def exp_c(cfg, out):
    """Ping each node, stamp request and reply, flag a node with no reply within the timeout."""
    rng = np.random.default_rng(cfg["sim"]["seed"])
    c = C.variant(cfg, **{"can.scenario": "realistic"})
    hc = c["can"]["health_check"]
    r = pipeline.run(c, duration_s=c["pipeline"]["duration_s"], stalls=[])
    ev = [evaluate(log, c, rng) for log in r.can_health]
    dead = hc.get("dead_node") or {}
    detect = None
    if dead:
        e = ev[dead["bus"]]
        hits = e["timeout_at"][e["timeout_node"] == dead["node"]]
        if len(hits):
            detect = {"bus": c["can"]["buses"][dead["bus"]]["name"], "node": dead["node"],
                      "died_s": dead["at_s"], "detected_s": float(hits.min()),
                      "latency_ms": 1e3 * float(hits.min() - dead["at_s"]),
                      "worst_case_ms": 1e3 / hc["request_hz"] + hc["timeout_ms"]}
    e0 = ev[0]
    err_us = 1e6 * (e0["measured_s"][e0["ok"]] - e0["true_s"][e0["ok"]])
    resp_ms = 1e3 * e0["measured_s"][e0["ok"]]
    name = c["can"]["buses"][0]["name"]

    fig, ax = plt.subplots(figsize=FIGSIZE)
    for n in range(hc["nodes_per_bus"]):
        m = (e0["node"] == n) & e0["ok"]
        ax.plot(e0["req"][m], 1e3 * e0["measured_s"][m], ".", ms=3, color=COLORS[n], label=f"node {n} reply")
    if len(e0["timeout_at"]):
        ax.plot(e0["timeout_at"], np.full(len(e0["timeout_at"]), hc["timeout_ms"]), "x",
                color=COLORS[4], ms=5, label="no reply: timeout")
    ax.axhline(hc["timeout_ms"], color=INK2, linestyle="--", linewidth=1)
    if dead and dead["bus"] == 0:
        ax.axvline(dead["at_s"], color=INK2, linestyle=":", linewidth=1)
        ax.text(dead["at_s"] + 0.1, hc["timeout_ms"] * 0.62, f"node {dead['node']}\nstops", fontsize=fs(8), color=INK2)
    ax.set_xlabel("Time (s)")
    ax.set_ylabel("Measured response time (ms)")
    ax.set_ylim(0, hc["timeout_ms"] * 1.15)
    ax.set_title(f"{name} health check, {hc['request_hz']:g} Hz per node", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="center left", markerscale=2.5)
    save(fig, out, "can_C_health_check.png")
    return {"requests_per_bus": int(len(e0["req"])),
            "response_ms": {"min": float(resp_ms.min()), "mean": float(resp_ms.mean()), "max": float(resp_ms.max())},
            "response_error_us": {"min": float(err_us.min()), "max": float(err_us.max())},
            "detection": detect}


def exp_d(cfg, out, frames):
    """Frame length on the wire and the most frames per second one bus can carry."""
    bus = cfg["can"]["buses"][0]
    hc = cfg["can"]["health_check"]
    fig, ax = plt.subplots(figsize=FIGSIZE)
    x = [str(r["payload_B"]) for r in frames]
    cols = [COLORS[1] if r["payload_B"] == hc["request_payload"] else COLORS[0] for r in frames]
    ax.bar(x, [r["frame_us"] for r in frames], color=cols, width=0.65)
    for i, r in enumerate(frames):
        ax.text(i, r["frame_us"] + 1.5, f"{r['max_frames_per_s'] / 1e3:.1f}k/s", ha="center",
                fontsize=fs(7), color=INK2)
    ax.set_ylim(0, max(r["frame_us"] for r in frames) * 1.15)
    ax.set_xlabel("Payload (bytes)")
    ax.set_ylabel("Frame length (µs)")
    ax.set_title(f"Frame length at {bus['arb_bitrate'] / 1e6:g} / {bus['data_bitrate'] / 1e6:g} Mbps, max frames/s on top",
                 loc="left", color=INK, fontsize=fs(10))
    ax.grid(axis="x", visible=False)
    save(fig, out, "can_D_frame_length.png")


def exp_e(cfg):
    """Full data path (V/I, CAN, Ethernet, temperatures, laptop stalls) with each CAN scenario."""
    out = {}
    for scen in ("realistic", "stress"):
        r = pipeline.run(C.variant(cfg, **{"can.scenario": scen}))
        out[scen] = {"can_sent": int(r.sent["can"]), "can_dropped": int(r.dropped["can"]),
                     "missing_vi_sample_ranges_inclusive": r.missing_vi_sample_ranges_inclusive,
                     "vi_dropped": int(r.dropped["vi"]), "usb_load_pct": r.usb_used_pct,
                     "cpu_can_pct": r.cpu_breakdown_pct["can"]}
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", default=C.DEFAULT_CONFIG)
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--out", default=C.OUT_DIR, help="folder for plots and results (default: ../output_plots)")
    ap.add_argument("--font-scale", type=float, default=1.5,
                    help="scale all plot text (1.5 = readable at half-page width in the report)")
    a = ap.parse_args()
    global FS_SCALE
    FS_SCALE = a.font_scale
    plt.rcParams.update({"font.size": 9 * FS_SCALE, "lines.linewidth": 2 * min(FS_SCALE, 1.4)})
    cfg = C.load(a.config, a.set)
    os.makedirs(a.out, exist_ok=True)

    frames = frame_table(cfg)
    A = exp_a(cfg, a.out)
    B = exp_b(cfg, a.out)
    Cr = exp_c(cfg, a.out)
    exp_d(cfg, a.out, frames)
    D = exp_e(cfg)

    det = Cr["detection"]
    checks = [
        ("Hardware timestamp error below the 10 us target", A["hardware_max_us"] <= 10.0),
        ("Software timestamp error below the 10 us target", A["software_us"]["max"] <= 10.0),
        ("Dead node flagged within one request period + timeout", bool(det) and det["latency_ms"] <= det["worst_case_ms"]),
        ("CAN never dropped in the full data path (realistic and stress)", all(v["can_dropped"] == 0 for v in D.values())),
        ("CAN CPU below 10 % with both buses 100 % loaded", B["cpu_pct"][-1] < 10.0),
    ]

    with open(os.path.join(a.out, "can_results.json"), "w") as f:
        json.dump({"overrides": a.set, "frames": frames, "A_timestamps": A, "B_cpu": B,
                   "C_health_check": Cr, "E_full_path": D,
                   "checks": [{"check": n, "pass": bool(p)} for n, p in checks]}, f, indent=2, default=float)

    bus = cfg["can"]["buses"][0]
    L = ["# Simulation 2 - CAN FD timing, CPU load and health check", "",
         f"Overrides: {a.set or 'none'}.  Bit rates {bus['arb_bitrate'] / 1e6:g} / {bus['data_bitrate'] / 1e6:g} Mbps, "
         f"stuffing x{cfg['can']['stuffing_factor']}.", "",
         "## Frame length", "", "| Payload | Frame length | Max frames/s |", "|---|---|---|"]
    for r in frames:
        L.append(f"| {r['payload_B']} B | {r['frame_us']:.1f} us | {r['max_frames_per_s']:,.0f} |")
    s = A["software_us"]
    L += ["", f"## A - timestamp error ({A['frames_simulated']:,} frames, stress traffic)", "",
          f"* Hardware (FDCAN) stamp: <= {A['hardware_max_us']:.2f} us",
          f"* Software stamp (timer read in ISR): {s['min']:.2f} .. {s['max']:.2f} us, mean {s['mean']:.2f} us",
          f"* Software minus mean ISR delay: +/- {A['software_corrected_abs_max_us']:.2f} us", "",
          "## B - CPU used by CAN interrupts", "", "| Load on each bus | Frames/s (both) | CPU |", "|---|---|---|"]
    for l, fps, cp in zip(B["loads_pct"], B["frames_per_s"], B["cpu_pct"]):
        L.append(f"| {l} % | {fps:,.0f} | {cp:.2f} % |")
    L += [f"| health check: {B['health_load_pct']:.2f} % | {2 * B['health_frames_per_s_per_bus']:,.0f} | {B['health_cpu_pct']:.3f} % |",
          "", f"Thermal TX adds {B['thermal_tx_load_pct']:.2f}% wire load on the selected bus in addition to health traffic.",
          "", "## C - health check (command mode)", "",
          f"* {Cr['requests_per_bus']} requests per bus in {cfg['pipeline']['duration_s']:g} s",
          f"* Response time {Cr['response_ms']['min']:.2f} .. {Cr['response_ms']['max']:.2f} ms "
          f"(mean {Cr['response_ms']['mean']:.2f} ms)",
          f"* Measurement error {Cr['response_error_us']['min']:.2f} .. {Cr['response_error_us']['max']:.2f} us"]
    if det:
        L.append(f"* Dead node {det['bus']} / node {det['node']} stops at {det['died_s']:g} s, flagged after "
                 f"{det['latency_ms']:.1f} ms (worst case {det['worst_case_ms']:.0f} ms)")
    L += ["", "## E - full data path, 10 s with laptop stalls", "",
          "| CAN traffic | CAN packets sent | CAN dropped | V/I dropped | USB load | CAN CPU |", "|---|---|---|---|---|---|"]
    for k, v in D.items():
        L.append(f"| {k} | {v['can_sent']:,} | {v['can_dropped']} | {v['vi_dropped']} | {v['usb_load_pct']:.1f} % | {v['cpu_can_pct']:.2f} % |")
    L += ["", "## Checks", "", "| Check | Result |", "|---|---|"]
    for n, p in checks:
        L.append(f"| {n} | {'PASS' if p else 'FAIL'} |")
    with open(os.path.join(a.out, "can_summary.md"), "w") as f:
        f.write("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()
