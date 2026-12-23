"""Embedded simulation 1 - data path buffering vs laptop pauses.

    python psram_run.py                     # all experiments -> ../output_plots/
    python psram_run.py --set usb.long_stall_ms=500
    python psram_run.py --set can.scenario=stress
    python psram_run.py --quick

A  10 s run, all five cases, one 200 ms app stall          -> psram_A_cases_timeline.png
B  app-stall length sweep -> longest stall each case survives -> psram_B_stall_sweep.png
C  PSRAM bus-speed sweep (recommended case, 1 s stall)       -> psram_C_psram_bandwidth.png
D  capture mode: how long a window each memory holds         -> psram_D_capture_mode.png
E  CAN stress traffic: is CAN ever dropped?                   (table only)
"""
import sys
sys.dont_write_bytecode = True

import argparse
import copy
import json
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))                     # .../source_files
OUT_DIR = os.path.join(HERE, os.pardir, "output_plots")               # .../output_plots

import psram_cfg as C
import psram_model as model
import psram_rates as R

COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]   # categorical slots 1-5
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
FS_SCALE = 1.0


def fs(size):
    """Font size scaled by --font-scale (report figures use larger text)."""
    return size * FS_SCALE


plt.rcParams.update({"font.size": 9, "axes.edgecolor": INK2, "axes.labelcolor": INK,
                     "xtick.color": INK2, "ytick.color": INK2, "axes.grid": True,
                     "grid.color": GRID, "axes.spines.top": False, "axes.spines.right": False,
                     "lines.linewidth": 2})


def strip(res):
    return {k: v for k, v in res.items() if k != "trace"}


def closed_form_survival_s(cfg, case):
    return (case["ring_bytes"] + case["psram_bytes"] + case["host_queue_bytes"]) / sum(R.all_rates(cfg).values())


def catch_up_ms(res, cfg, stall_ms, case):
    tr = res["trace"]
    t_end = cfg["usb"]["long_stall_at_s"] + stall_ms / 1e3
    ok = (tr["t_s"] > t_end) & (tr["psram_bytes"] <= 1.0) & (tr["ring_pct"] <= cfg["spill_threshold_pct"])
    if case["host_queue_bytes"]:
        ok &= tr["queue_bytes"] <= 1.0
    return float((tr["t_s"][np.argmax(ok)] - t_end) * 1e3) if ok.any() else float("nan")


def exp_a(cfg, out):
    res = [model.run(cfg, c) for c in cfg["cases"]]
    at, ls = cfg["usb"]["long_stall_at_s"], cfg["usb"]["long_stall_ms"]
    t0, t1 = at - 0.05, at + ls / 1e3 + 0.25
    fig, ax = plt.subplots(3, 1, figsize=(8.5, 7.4), sharex=True, gridspec_kw={"height_ratios": [3, 2, 2]})
    for r, col in zip(res, COLORS):
        tr = r["trace"]
        m = (tr["t_s"] >= t0) & (tr["t_s"] <= t1)
        ax[0].plot(tr["t_s"][m], tr["board_bytes"][m] / 1e6, color=col, label=r["case"])
        ax[1].plot(tr["t_s"][m], tr["queue_bytes"][m] / 1e6, color=col)
        lost = tr["lost_vi_bytes"][m]
        ax[2].plot(tr["t_s"][m], (lost - lost[0]) / 1e6, color=col)
    tr = res[0]["trace"]
    m = (tr["t_s"] >= t0) & (tr["t_s"] <= t1)
    for a in ax:
        a.fill_between(tr["t_s"][m], 0, 1, where=~tr["app_on"][m], color="#cccccc", alpha=0.5, step="mid",
                       transform=a.get_xaxis_transform(), linewidth=0)
    ax[0].text(at + 0.003, ax[0].get_ylim()[1] * 0.95, "app stalled", color=INK2, fontsize=fs(8), va="top")
    ax[0].set_ylabel("On the board (MB)")
    ax[1].set_ylabel("Laptop queue (MB)")
    ax[2].set_ylabel("V/I lost (MB)")
    ax[2].set_xlabel("Time (s)")
    rate = sum(res[0]["rates_bytes_per_s"].values()) / 1e6
    ax[0].set_title(f"{ls:.0f} ms laptop stall, {rate:.2f} MB/s in", loc="left", color=INK, fontsize=fs(10))
    handles, labels = ax[0].get_legend_handles_labels()
    fig.legend(handles, labels, frameon=False, loc="lower center", ncol=3, fontsize=fs(8))
    ax[1].text(0.62, 0.85, "3 and 5 overlap: the laptop\nqueue absorbs the stall",
               transform=ax[1].transAxes, fontsize=fs(8), color=INK2, va="top")
    fig.tight_layout(rect=(0, 0.09 if FS_SCALE > 1 else 0.06, 1, 1))
    fig.savefig(os.path.join(out, "psram_A_cases_timeline.png"), dpi=150)
    plt.close(fig)
    rows = []
    for r, c in zip(res, cfg["cases"]):
        d = strip(r)
        d["catch_up_ms"] = catch_up_ms(r, cfg, ls, c)
        rows.append(d)
    return rows


def exp_b(cfg, out):
    T = cfg["sweep"]["duration_s"]
    at = cfg["usb"]["long_stall_at_s"]

    def dur(p):
        return max(T, at + p / 1e3 + 1.5)

    table, limits = [], {}
    baseline = {}

    def baseline_vi(case, duration):
        key = (case["name"], duration)
        if key not in baseline:
            baseline[key] = model.run(cfg, case, long_stall_ms=0, duration_s=duration)["lost_bytes"]["vi"]
        return baseline[key]
    fig, ax = plt.subplots(figsize=(8.5, 4.2))
    for case, col in zip(cfg["cases"], COLORS):
        lost = []
        for p in cfg["sweep"]["stall_ms"]:
            r = model.run(cfg, case, long_stall_ms=p, duration_s=dur(p))
            base = baseline_vi(case, dur(p))
            extra = (r["lost_bytes"]["vi"] - base) / 1e6
            lost.append(extra)
            table.append({"case": case["name"], "stall_ms": p, "vi_lost_extra_mb": extra,
                          "vi_lost_total_mb": r["lost_bytes"]["vi"] / 1e6, "can_lost_bytes": r["lost_bytes"]["can"]})
        # longest single stall with no extra V/I loss (bisection)
        def ok(p):
            a = model.run(cfg, case, long_stall_ms=p, duration_s=dur(p))
            b = baseline_vi(case, dur(p))
            return a["lost_bytes"]["vi"] - b < 1.0
        lo, hi = 0.0, 6000.0
        for _ in range(13):
            mid = (lo + hi) / 2
            lo, hi = (mid, hi) if ok(mid) else (lo, mid)
        base_loss = baseline_vi(case, T) / 1e6
        limits[case["name"]] = {"sim_ms": lo, "closed_form_ms": closed_form_survival_s(cfg, case) * 1e3,
                                "vi_lost_without_long_stall_mb": base_loss}
        ax.plot(np.array(cfg["sweep"]["stall_ms"]) / 1e3, lost, "-o", color=col, markersize=4,
                label=f"{case['name']} (V/I to {lo / 1e3:.2f} s)")
    ax.set_xscale("log")
    ax.set_xlabel("Length of one laptop stall (s, log scale)")
    ax.set_ylabel("V/I lost by the stall (MB)")
    ax.set_title("Longest laptop stall without extra V/I loss", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper left")
    fig.tight_layout()
    fig.savefig(os.path.join(out, "psram_B_stall_sweep.png"), dpi=150)
    plt.close(fig)
    return {"table": table, "survival": limits}


def exp_c(cfg, out):
    case = next(c for c in cfg["cases"] if c["name"] == cfg["recommended_case"])
    stall = 1000.0
    T = cfg["usb"]["long_stall_at_s"] + stall / 1e3 + 6.0     # long enough for slow catch-up
    rows = []
    for e in cfg["sweep"]["psram_efficiency_pct"]:
        c = C.with_changes(cfg, psram_bus__efficiency_pct=e)
        r = model.run(c, case, long_stall_ms=stall, duration_s=T)
        rows.append({"efficiency_pct": e, "psram_mb_per_s": R.psram_bytes_per_s(c) / 1e6,
                     "vi_lost_mb": r["lost_bytes"]["vi"] / 1e6, "can_lost_bytes": r["lost_bytes"]["can"],
                     "max_psram_mb": r["max_psram_bytes"] / 1e6, "catch_up_ms": catch_up_ms(r, c, stall, case)})
    inp = sum(R.all_rates(cfg).values()) / 1e6
    usb = R.usb_bytes_per_s(cfg) / 1e6
    fig, ax = plt.subplots(figsize=(8.5, 4.6))
    xs = [r["psram_mb_per_s"] for r in rows]
    ax.plot(xs, [r["catch_up_ms"] for r in rows], "-o", color=COLORS[4], markersize=5)
    ax.set_xlim(0, max(xs) * 1.05)
    ax.axvline(2 * inp, color=INK2, linestyle="--", linewidth=1)
    ax.axvline(usb + inp, color=INK2, linestyle=":", linewidth=1)
    ax.text(2 * inp - 1.5, 0.6, f"2 x input\n{2 * inp:.1f} MB/s:\nbelow, PSRAM\nnever empties",
            transform=ax.get_xaxis_transform(), va="top", ha="right", fontsize=fs(8), color=INK2)
    ax.text(usb + inp + 1.5, 0.6, f"USB + input = {usb + inp:.1f} MB/s:\nmean bandwidth target",
            transform=ax.get_xaxis_transform(), va="top", fontsize=fs(8), color=INK2)
    ax.set_xlabel("Effective PSRAM bus speed (MB/s), raw bus 200 MB/s")
    ax.set_ylabel("Catch-up after 1 s stall (ms)")
    ax.set_title("How fast must the PSRAM be?", loc="left", color=INK, fontsize=fs(10))
    fig.tight_layout()
    fig.savefig(os.path.join(out, "psram_C_psram_bandwidth.png"), dpi=150)
    plt.close(fig)
    return {"case": case["name"], "stall_ms": stall, "rows": rows, "input_mb_per_s": inp,
            "min_psram_mb_per_s_to_drain": 2 * inp, "psram_mb_per_s_for_full_usb_speed": usb + inp}


def exp_d(cfg, out):
    vi = R.vi_bytes_per_s(cfg)
    cap = cfg["capture"]
    window_b = vi * cap["window_ms"] / 1e3
    pre_b = window_b * cap["pretrigger_pct"] / 100
    mems = [("On-chip ring 360 KB", 368640), ("PSRAM 32 MB", 33554432)]
    rows = [{"memory": n, "bytes": b, "longest_window_ms": b / vi * 1e3,
             "windows_that_fit": int(b // window_b)} for n, b in mems]
    fig, ax = plt.subplots(figsize=(8.5, 3.0))
    ax.barh([r["memory"] for r in rows], [r["longest_window_ms"] for r in rows],
            color=[COLORS[1], COLORS[3]], height=0.5)
    ax.axvline(cap["window_ms"], color=INK2, linestyle="--", linewidth=1)
    ax.text(cap["window_ms"] * 1.08, 0.5, f"wanted: {cap['window_ms']} ms", color=INK2, fontsize=fs(8))
    for i, r in enumerate(rows):
        ax.text(r["longest_window_ms"] * 1.1, i, f"{r['longest_window_ms']:.0f} ms  ({r['windows_that_fit']} windows)",
                va="center", fontsize=fs(8), color=INK)
    ax.set_xscale("log")
    ax.set_xlim(5, 2e5)
    ax.set_xlabel("Longest V/I capture window (ms, log scale)")
    ax.set_title("Capture mode: 100 A trigger, 50 ms window", loc="left", color=INK, fontsize=fs(10))
    ax.grid(axis="y", visible=False)
    fig.tight_layout()
    fig.savefig(os.path.join(out, "psram_D_capture_mode.png"), dpi=150)
    plt.close(fig)
    return {"vi_mb_per_s": vi / 1e6, "window_bytes": window_b, "pretrigger_bytes": pre_b, "rows": rows}


def exp_e(cfg):
    c = copy.deepcopy(cfg)
    c["can"]["scenario"] = "stress"
    out = []
    for case in c["cases"]:
        r = model.run(c, case)
        out.append({"case": case["name"], "can_lost_bytes": r["lost_bytes"]["can"],
                    "vi_lost_mb": r["lost_bytes"]["vi"] / 1e6, "eth_lost_mb": r["lost_bytes"]["eth"] / 1e6})
    return {"total_in_mb_per_s": sum(R.all_rates(c).values()) / 1e6,
            "can_mb_per_s": R.can_bytes_per_s(c) / 1e6, "rows": out}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=os.path.join(HERE, "psram_config.yaml"))
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--out", default=OUT_DIR, help="folder for plots and results (default: ../output_plots)")
    ap.add_argument("--font-scale", type=float, default=1.5,
                    help="scale all plot text (1.5 = readable at half-page width in the report)")
    a = ap.parse_args()
    global FS_SCALE
    FS_SCALE = a.font_scale
    plt.rcParams.update({"font.size": 9 * FS_SCALE, "lines.linewidth": 2 * min(FS_SCALE, 1.4)})
    cfg = C.load(a.config, a.set)
    if a.quick:
        cfg["sim"]["duration_s"] = cfg["sweep"]["duration_s"] = 6.0
        cfg["sweep"]["stall_ms"] = [20, 200, 1000, 3000]
    os.makedirs(a.out, exist_ok=True)

    rates = R.all_rates(cfg)
    A = exp_a(cfg, a.out)
    B = exp_b(cfg, a.out)
    Cr = exp_c(cfg, a.out)
    D = exp_d(cfg, a.out)
    E = exp_e(cfg)

    pc = cfg["pass_criteria"]
    rec = next(r for r in A if r["case"] == cfg["recommended_case"])
    checks = [
        ("Recommended case: no V/I loss with the 200 ms stall", rec["lost_bytes"]["vi"] <= pc["max_vi_loss_bytes"]),
        ("CAN never dropped, all cases, realistic traffic", all(r["lost_bytes"]["can"] <= pc["max_can_loss_bytes"] for r in A)),
        ("CAN never dropped, all cases, stress traffic", all(r["can_lost_bytes"] <= pc["max_can_loss_bytes"] for r in E["rows"])),
        ("Simulated survival matches closed form (within 10 %, cases with storage)",
         all(abs(v["sim_ms"] - v["closed_form_ms"]) <= 0.1 * v["closed_form_ms"] + 5
             for k, v in B["survival"].items() if not k.startswith(("1", "2")))),
        ("PSRAM bus at assumed efficiency fast enough for full-speed catch-up",
         R.psram_bytes_per_s(cfg) / 1e6 >= Cr["psram_mb_per_s_for_full_usb_speed"]),
        ("A 50 ms capture window fits in on-chip RAM", D["rows"][0]["longest_window_ms"] >= cfg["capture"]["window_ms"]),
        ("A 50 ms capture window fits in PSRAM", D["rows"][1]["longest_window_ms"] >= cfg["capture"]["window_ms"]),
    ]

    with open(os.path.join(a.out, "psram_results.json"), "w") as f:
        json.dump({"rates_mb_per_s": {k: v / 1e6 for k, v in rates.items()},
                   "total_mb_per_s": sum(rates.values()) / 1e6, "overrides": a.set,
                   "A_cases": A, "B_stall_sweep": B, "C_psram_bus": Cr, "D_capture": D, "E_can_stress": E,
                   "checks": [{"check": n, "pass": bool(p)} for n, p in checks]}, f, indent=2, default=float)

    L = ["# Simulation 1 - data path buffering vs laptop pauses", "",
         f"Overrides: {a.set or 'none'}.  CAN scenario: {cfg['can']['scenario']}.", "",
         "On SRAM overflow, shed Ethernet before whole V/I blocks. The 16 KiB CAN/fault reserve is inside the ring. Inclusive missing sample-pair indices are saved per case in the results JSON.", "",
         "## Input data rate", "", "| Stream | MB/s |", "|---|---|"]
    for k, n in (("vi", "V/I, 2 x 2 MSPS x 3 B + 22 B per 2048-pair packet"), ("can", "CAN FD"),
                 ("eth", "Ethernet capture (mirror port, 30 % load, 128 B kept)"),
                 ("temp", f"Thermistors: {cfg['thermistor']['channels']} entries per packet every {1000*cfg['thermistor']['frame_period_s']:g} ms"), ("status", "Status, 1 per s")):
        L.append(f"| {n} | {rates[k] / 1e6:.4f} |")
    L += [f"| **Total** | **{sum(rates.values()) / 1e6:.3f}** |", "",
          f"## A - one {cfg['usb']['long_stall_ms']:.0f} ms laptop-app stall, 10 s run", "",
          "| Case | V/I lost | CAN lost | Worst ring fill | Worst PSRAM use | Worst laptop queue | Catch-up |",
          "|---|---|---|---|---|---|---|"]
    for r in A:
        cu = "-" if not np.isfinite(r["catch_up_ms"]) else f"{r['catch_up_ms']:.0f} ms"
        L.append(f"| {r['case']} | {r['lost_bytes']['vi'] / 1e6:.2f} MB | {r['lost_bytes']['can']:.0f} B | "
                 f"{r['max_ring_pct']:.0f} % | {r['max_psram_bytes'] / 1e6:.2f} MB | {r['max_queue_bytes'] / 1e6:.2f} MB | {cu} |")
    L += ["", "## B - longest single stall without extra V/I loss", "",
          "| Case | Simulated | Closed form (ring + PSRAM + queue) / rate | V/I lost on normal 5-40 ms stalls alone |",
          "|---|---|---|---|"]
    for k, v in B["survival"].items():
        L.append(f"| {k} | {v['sim_ms']:.0f} ms | {v['closed_form_ms']:.0f} ms | {v['vi_lost_without_long_stall_mb']:.2f} MB |")
    L += ["", f"## C - PSRAM bus speed ({Cr['case']}, 1 s stall so the PSRAM is used)", "",
          f"* Below **{Cr['min_psram_mb_per_s_to_drain']:.1f} MB/s** (2 x input) the PSRAM never empties.",
          f"* Above **{Cr['psram_mb_per_s_for_full_usb_speed']:.1f} MB/s** (USB + input) the mean bus budget supports full USB speed; burst writes can still delay reads.",
          f"* Assumed: **{R.psram_bytes_per_s(cfg) / 1e6:.0f} MB/s** ({cfg['psram_bus']['efficiency_pct']} % of the 200 MB/s raw bus).", "",
          "| PSRAM MB/s | V/I lost MB | Catch-up ms |", "|---|---|---|"]
    for r in Cr["rows"]:
        cu = "never" if not np.isfinite(r["catch_up_ms"]) else f"{r['catch_up_ms']:.0f}"
        L.append(f"| {r['psram_mb_per_s']:.0f} | {r['vi_lost_mb']:.2f} | {cu} |")
    L += ["", "## D - capture mode (100 A trigger, 50 ms window, 20 % pre-trigger)", "",
          f"One window = {D['window_bytes'] / 1e3:.0f} KB of V/I data.", "",
          "| Memory | Longest window | 50 ms windows that fit |", "|---|---|---|"]
    for r in D["rows"]:
        L.append(f"| {r['memory']} | {r['longest_window_ms']:.0f} ms | {r['windows_that_fit']} |")
    L += ["", f"## E - CAN stress traffic ({E['can_mb_per_s']:.3f} MB/s CAN, {E['total_in_mb_per_s']:.2f} MB/s total)", "",
          "| Case | CAN lost | V/I lost | Ethernet lost |", "|---|---|---|---|"]
    for r in E["rows"]:
        L.append(f"| {r['case']} | {r['can_lost_bytes']:.0f} B | {r['vi_lost_mb']:.2f} MB | {r['eth_lost_mb']:.3f} MB |")
    L += ["", "## Checks", "", "| Check | Result |", "|---|---|"]
    for n, p in checks:
        L.append(f"| {n} | {'PASS' if p else 'FAIL'} |")
    L += ["", "The on-chip capture check is expected to FAIL: a 50 ms window does not fit in 360 KB."]
    with open(os.path.join(a.out, "psram_summary.md"), "w") as f:
        f.write("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()
