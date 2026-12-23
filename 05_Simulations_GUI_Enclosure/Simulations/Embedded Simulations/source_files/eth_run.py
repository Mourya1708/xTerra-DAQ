"""Embedded simulation 3 - monitoring the robot's Ethernet network (bonus B1).

    python eth_run.py                                   # all experiments -> ../output_plots/
    python eth_run.py --set ethernet.capture.snaplen_bytes=1518
    python eth_run.py --set ethernet.irq_batch_frames=1

The DAQ plugs into the robot's 10/100 Mbps network, records its traffic timestamped on
the same master clock as V/I and CAN, and sends it to the laptop over USB.

A  USB load vs robot network load, for each capture length       -> eth_A_usb_load.png
B  CPU vs network load, worst-case 64-byte frames, coalescing     -> eth_B_cpu_load.png
C  timestamp error: hardware (IEEE 1588) vs software stamps        -> eth_C_timestamps.png
D  what the DAQ can see: mirror (SPAN) port vs ordinary port       -> eth_D_visibility.png
E  full data path with Ethernet on: design point and heavy load     (table only)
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
import eth_model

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


def exp_a(c0, out):
    """USB load (all streams) as the robot network gets busier, per capture length."""
    e = c0["ethernet"]
    usb = c0["usb"]["throughput_Bps"]
    base = pipeline.budget(C.variant(c0, **{"ethernet.enabled": False}))["total_Bps"]
    loads = np.arange(10, 101, 10)
    snaps = sorted({64, int(e["capture"]["snaplen_bytes"]), 1518})
    usb_load = {}
    for s in snaps:
        usb_load[s] = [100 * (base + eth_model.budget_Bps(C.variant(
            c0, **{"ethernet.traffic.load_pct": float(L), "ethernet.capture.snaplen_bytes": s,
                   "ethernet.connection": "mirror"})["ethernet"])) / usb for L in loads]
    fig, ax = plt.subplots(figsize=FIGSIZE)
    for s, col in zip(snaps, COLORS):
        label = "whole frames" if s >= 1518 else f"first {s} B"
        ax.plot(loads, usb_load[s], "-o", color=col, markersize=4,
                label=label + (" (design)" if s == e["capture"]["snaplen_bytes"] else ""))
    ax.axhline(100 * base / usb, color=INK2, linestyle=":", linewidth=1)
    ax.text(loads[-1], 100 * base / usb - 2.5, "V/I + CAN + temp only", fontsize=fs(8), color=INK2, ha="right", va="top")
    ax.axhline(100, color=INK2, linestyle="--", linewidth=1)
    ax.text(loads[0], 101.5, "USB full (35 MB/s)", fontsize=fs(8), color=INK2)
    ax.set_ylim(100 * base / usb - 9, 112)
    ax.set_xlabel("Robot network load (% of 100 Mbps)")
    ax.set_ylabel("USB load, all streams (%)")
    ax.set_title("USB load with capture added", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="center left", bbox_to_anchor=(0, 0.62))
    save(fig, out, "eth_A_usb_load.png")
    return {"base_MBps": base / 1e6, "loads_pct": loads.tolist(),
            "usb_load_pct": {s: v for s, v in usb_load.items()}}


def exp_b(c0, out, rng):
    """CPU for Ethernet with only 64-byte frames (most frames per second), 1 / N / 32 per interrupt."""
    e = c0["ethernet"]
    loads = np.arange(10, 101, 10)
    batches = sorted({1, int(e["irq_batch_frames"]), 32})
    win = 0.05
    cpu = {}
    for b in batches:
        cpu[b] = []
        for L in loads:
            c = C.variant(c0, **{"ethernet.traffic.load_pct": float(L), "ethernet.irq_batch_frames": b,
                                 "ethernet.traffic.frame_mix": {64: 1.0}, "ethernet.connection": "mirror",
                                 "ethernet.capture.keep_pct": 100.0})
            ends, _ = eth_model.generate_traffic(c["ethernet"], win, rng)
            irqs = eth_model.interrupt_batches(ends, c["ethernet"])
            cpu[b].append(100 * eth_model.cpu_s(len(ends), len(irqs), c["ethernet"]) / win)
    max_fps = 1.0 / eth_model.wire_time_s(64, e)
    fig, ax = plt.subplots(figsize=FIGSIZE)
    for b, col in zip(batches, COLORS):
        ax.plot(loads, cpu[b], "-o", color=col, markersize=4,
                label=f"{b} frame{'s' if b > 1 else ''} / interrupt" + (" (design)" if b == e["irq_batch_frames"] else ""))
    ax.set_xlabel("Robot network load (% of 100 Mbps)")
    ax.set_ylabel("CPU for Ethernet (%)")
    ax.set_title(f"CPU, all 64 B frames ({max_fps / 1e3:.0f}k/s max)", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper left")
    save(fig, out, "eth_B_cpu_load.png")
    return {"loads_pct": loads.tolist(), "cpu_pct_64B": cpu, "max_frames_per_s": max_fps}


def exp_c(c0, out, rng):
    """Timestamp error at the design load: MAC hardware stamp vs timer read in the interrupt."""
    e = c0["ethernet"]
    ends, _ = eth_model.generate_traffic(e, 1.0, rng)
    irqs = eth_model.interrupt_batches(ends, e)
    lo, hi = e["sw_isr_latency_us"]
    sw = np.concatenate([fire + rng.uniform(lo, hi) * 1e-6 - ends[a:b] for fire, a, b in irqs]) * 1e6
    hw = np.abs(rng.normal(0.0, e["hw_stamp_error_us"], len(ends)))
    e1 = C.variant(c0, **{"ethernet.irq_batch_frames": 1})["ethernet"]
    sw1 = np.array([fire + rng.uniform(lo, hi) * 1e-6 - ends[a]
                    for fire, a, b in eth_model.interrupt_batches(ends, e1)]) * 1e6
    fig, ax = plt.subplots(figsize=FIGSIZE)
    for data, col, label in [(hw, COLORS[2], "hardware (IEEE 1588)"),
                             (sw1, COLORS[0], "software, 1 / interrupt"),
                             (sw, COLORS[1], f"software, {e['irq_batch_frames']} / interrupt")]:
        xs = np.sort(data)
        ax.plot(np.maximum(xs, 1e-3), np.linspace(0, 100, len(xs)), color=col, label=label)
    ax.axvline(10, color=INK2, linestyle="--", linewidth=1)
    ax.text(11, 50, "10 µs\ntarget", fontsize=fs(8), color=INK2)
    ax.set_xscale("log")
    ax.set_ylim(-3, 145)
    ax.set_yticks([0, 20, 40, 60, 80, 100])
    ax.set_xlabel("Timestamp error (µs, log scale)")
    ax.set_ylabel("Frames with smaller error (%)")
    ax.set_title(f"Timestamp error, {e['traffic']['load_pct']:g} % load", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper left")
    save(fig, out, "eth_C_timestamps.png")
    return {"frames": int(len(ends)),
            "hardware_p99_us": float(np.percentile(hw, 99)),
            "software_1_per_irq_p99_us": float(np.percentile(sw1, 99)),
            "software_batched_p99_us": float(np.percentile(sw, 99)),
            "software_batched_max_us": float(sw.max())}


def exp_d(c0, out):
    """Frames the DAQ captures: mirror (SPAN) port sees everything, an ordinary port only broadcast."""
    e = c0["ethernet"]
    fps = eth_model.frames_per_s(e)
    res = {}
    for mode in ("mirror", "node"):
        cm = C.variant(c0, **{"ethernet.connection": mode})["ethernet"]
        res[mode] = {"frames_per_s": fps * eth_model.visible_fraction(cm), "MBps": eth_model.budget_Bps(cm) / 1e6}
    names = {"mirror": "Mirror (SPAN) port", "node": "Ordinary switch port"}
    fig, ax = plt.subplots(figsize=(8.5, 3.0))
    keys = list(res)
    ax.barh([names[k] for k in keys], [res[k]["frames_per_s"] for k in keys],
            color=[COLORS[2], COLORS[3]], height=0.5)
    for i, k in enumerate(keys):
        ax.text(res[k]["frames_per_s"] + 120, i, f"{res[k]['frames_per_s']:,.0f} frames/s, {res[k]['MBps']:.2f} MB/s",
                va="center", fontsize=fs(8), color=INK)
    ax.set_xlim(0, fps * 1.75)
    ax.invert_yaxis()
    ax.set_xlabel(f"Frames captured per second ({fps:,.0f} on the network)")
    ax.set_title(f"What the DAQ sees at {e['traffic']['load_pct']:g} % load", loc="left", color=INK, fontsize=fs(10))
    ax.grid(axis="y", visible=False)
    save(fig, out, "eth_D_visibility.png")
    return res


def exp_e(c0):
    r = pipeline.run(c0)
    stress = C.variant(c0, **{"ethernet.traffic.load_pct": 95.0, "ethernet.capture.snaplen_bytes": 1518})
    rs = pipeline.run(stress, duration_s=3.0)
    return {"design": {"usb_load_pct": r.usb_used_pct, "cpu_pct": r.cpu_pct, "cpu_breakdown_pct": r.cpu_breakdown_pct,
                       "eth_frames": r.eth_frames, "eth_irqs": r.eth_irqs, "missing_vi_sample_ranges_inclusive": r.missing_vi_sample_ranges_inclusive, "dropped": dict(r.dropped),
                       "max_fill_kb": r.max_fill_bytes / 1024},
            "heavy": {"usb_load_pct": rs.usb_used_pct, "missing_vi_sample_ranges_inclusive": rs.missing_vi_sample_ranges_inclusive, "dropped": dict(rs.dropped), "sent": dict(rs.sent)}}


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
    c0 = C.variant(cfg, **{"ethernet.enabled": True})
    rng = np.random.default_rng(cfg["sim"]["seed"])
    os.makedirs(a.out, exist_ok=True)

    e = c0["ethernet"]
    design = {"eth_MBps": eth_model.budget_Bps(e) / 1e6,
              "frames_per_s_seen": eth_model.frames_per_s(e) * eth_model.visible_fraction(e)}
    A = exp_a(c0, a.out)
    design["usb_load_pct"] = 100 * (A["base_MBps"] * 1e6 + design["eth_MBps"] * 1e6) / c0["usb"]["throughput_Bps"]
    B = exp_b(c0, a.out, rng)
    Cr = exp_c(c0, a.out, rng)
    D = exp_d(c0, a.out)
    E = exp_e(c0)

    snap = int(e["capture"]["snaplen_bytes"])
    checks = [
        ("Design capture keeps USB below 50 % at 100 % network load", A["usb_load_pct"][snap][-1] < 50.0),
        (f"Coalescing ({e['irq_batch_frames']} per interrupt) cuts worst-case CPU at least 3x vs 1 per interrupt",
         B["cpu_pct_64B"][1][-1] >= 3 * B["cpu_pct_64B"][e["irq_batch_frames"]][-1]),
        ("Hardware timestamps within the 10 us target (99 %)", Cr["hardware_p99_us"] <= 10.0),
        ("Design point: nothing dropped in the full data path", sum(E["design"]["dropped"].values()) == 0),
        ("Heavy load (95 %, whole frames): CAN never dropped", E["heavy"]["dropped"]["can"] == 0),
    ]

    with open(os.path.join(a.out, "eth_results.json"), "w") as f:
        json.dump({"overrides": a.set, "design": design, "A_usb_load": A, "B_cpu": B, "C_timestamps": Cr,
                   "D_visibility": D, "E_full_path": E,
                   "checks": [{"check": n, "pass": bool(p)} for n, p in checks]}, f, indent=2, default=float)

    L = ["# Simulation 3 - Ethernet monitoring of the robot network", "",
         f"Overrides: {a.set or 'none'}.  {e['link_bps'] / 1e6:g} Mbps link, {e['traffic']['load_pct']:g} % load, "
         f"{e['connection']} port, first {snap} B of each frame kept, {e['irq_batch_frames']} frames per interrupt.", "",
         "## Design point", "",
         f"* Captured: {design['frames_per_s_seen']:,.0f} frames/s = {design['eth_MBps']:.2f} MB/s over USB",
         f"* USB load: {A['base_MBps']:.2f} MB/s without Ethernet -> {design['usb_load_pct']:.1f} % with it", "",
         "## A - USB load at 100 % network load", "", "| Capture | USB load |", "|---|---|"]
    for s, v in A["usb_load_pct"].items():
        L.append(f"| {'whole frames' if s >= 1518 else f'first {s} B'} | {v[-1]:.1f} % |")
    L += ["", f"## B - Ethernet CPU, all 64 B frames ({B['max_frames_per_s']:,.0f} frames/s at 100 %)", "",
          "| Frames per interrupt | CPU at 30 % | CPU at 100 % |", "|---|---|---|"]
    for b, v in B["cpu_pct_64B"].items():
        L.append(f"| {b} | {v[2]:.1f} % | {v[-1]:.1f} % |")
    L += ["", f"## C - timestamp error, 99th percentile ({Cr['frames']:,} frames)", "",
          f"* Hardware (IEEE 1588): {Cr['hardware_p99_us']:.2f} us",
          f"* Software, 1 frame per interrupt: {Cr['software_1_per_irq_p99_us']:.1f} us",
          f"* Software, {e['irq_batch_frames']} frames per interrupt: {Cr['software_batched_p99_us']:.1f} us "
          f"(max {Cr['software_batched_max_us']:.1f} us)", "",
          "## D - what the DAQ sees", "", "| Connection | Frames/s | MB/s |", "|---|---|---|"]
    for k, v in D.items():
        L.append(f"| {'mirror (SPAN) port' if k == 'mirror' else 'ordinary switch port'} | {v['frames_per_s']:,.0f} | {v['MBps']:.3f} |")
    d, o = E["design"], E["heavy"]
    L += ["", "## E - full data path (10 s, laptop stalls)", "",
          f"* Design point: USB {d['usb_load_pct']:.1f} %, CPU {d['cpu_pct']:.1f} % "
          f"({', '.join(f'{k} {v:.1f} %' for k, v in d['cpu_breakdown_pct'].items())}), "
          f"{d['eth_frames']:,} frames in {d['eth_irqs']:,} interrupts, ring peak {d['max_fill_kb']:.0f} KB, dropped {d['dropped']}",
          f"* Heavy load (95 % load, whole frames, 3 s): USB offered {o['usb_load_pct']:.0f} %, dropped {o['dropped']}", "",
          "## Checks", "", "| Check | Result |", "|---|---|"]
    for n, p in checks:
        L.append(f"| {n} | {'PASS' if p else 'FAIL'} |")
    with open(os.path.join(a.out, "eth_summary.md"), "w") as f:
        f.write("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()
