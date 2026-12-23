"""Embedded simulation 4 - thermistor front end on the two internal ADCs.

    python therm_run.py                                  # all experiments -> ../output_plots/
    python therm_run.py --set adc.noise_lsb_rms=2
    python therm_run.py --set frame.settle_us=60

25 channels in two banks (A: CH1-13 -> ADC1, B: CH14-25 -> ADC2), 16 slots x 625 us = 100 Hz.
Each slot: excitation on at 0 us, 100 us settling, 1,280 conversions (100-600 us), excitation off.

A  settling after the excitation switches on, both ranges           -> therm_A_settling.png
B  temperature noise per reading: low range, high range, auto-ranging -> therm_B_resolution.png
C  accuracy after linearity table + reference fit (Monte Carlo boards) -> therm_C_accuracy.png
D  self-heating at 6.0 % duty, before correction                     -> therm_D_self_heating.png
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
import yaml

import therm_model as M

HERE = os.path.dirname(os.path.abspath(__file__))                     # .../source_files
OUT_DIR = os.path.join(HERE, os.pardir, "output_plots")               # .../output_plots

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


def _coerce(x):
    """YAML reads '64.0e6' as text; turn such values into numbers."""
    if isinstance(x, dict):
        return {k: _coerce(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_coerce(v) for v in x]
    if isinstance(x, str):
        try:
            return float(x)
        except ValueError:
            return x
    return x


def load(path, overrides=()):
    with open(path, encoding="utf-8") as f:
        cfg = _coerce(yaml.safe_load(f))
    for item in overrides:
        key, _, raw = item.partition("=")
        if not _:
            raise SystemExit(f"--set needs key=value, got '{item}'")
        node, parts = cfg, key.split(".")
        for p in parts[:-1]:
            node = node[p]
        if parts[-1] not in node:
            raise SystemExit(f"--set: unknown key '{key}'")
        node[parts[-1]] = _coerce(yaml.safe_load(raw))
    return cfg


def save(fig, out, name):
    fig.tight_layout()
    fig.savefig(os.path.join(out, name), dpi=150)
    plt.close(fig)


def temps(cfg, n=111):
    return np.linspace(cfg["range_c"][0], cfg["range_c"][1], n)


def exp_a(cfg, out):
    """Residual of the divider step after the excitation switches on at the slot edge."""
    d, f, p = cfg["divider"], cfg["frame"], cfg["probe"]
    r_cold = float(M.r_ntc(cfg["range_c"][0], p))
    hi_src = 1 / (1 / M.r1_nominal(cfg, "HI") + 1 / r_cold)          # worst: coldest probe, high range
    lo_src = M.r1_nominal(cfg, "LO")                                    # worst: open probe forced to LO
    cases = [("high range", M.settling_tau_s(hi_src, d["r2_ohm"], d["c1_f"]), COLORS[1]),
             ("low range", M.settling_tau_s(lo_src, d["r2_ohm"], d["c1_f"]), COLORS[0])]
    t = np.linspace(0, 160, 400)
    fig, ax = plt.subplots(figsize=FIGSIZE)
    rows = []
    for name, tau, col in cases:
        ax.semilogy(t, M.settle_residual_lsb(t, tau), color=col, label=f"{name}: τ {tau * 1e6:.1f} µs")
        rows.append({"case": name, "tau_us": tau * 1e6,
                     "residual_at_settle_lsb": float(M.settle_residual_lsb(f["settle_us"], tau)),
                     "window_mean_lsb": float(M.window_mean_residual_lsb(tau, f["settle_us"], f["exc_off_us"]))})
    for x, lab, y in ((f["settle_us"], "conversions\nstart", 3e-5),):
        ax.axvline(x, color=INK2, linestyle="--", linewidth=1)
        ax.text(x - 2, y, lab, fontsize=fs(8), color=INK2, va="top", ha="right")
    ax.axhline(0.01, color=INK2, linestyle=":", linewidth=1)
    ax.text(158, 0.013, "0.01 LSB", fontsize=fs(8), color=INK2, ha="right")
    ax.set_ylim(1e-6, 1e4)
    ax.set_xlim(0, 160)
    ax.set_xlabel("Time after the slot edge (µs)")
    ax.set_ylabel("Settling error, full-scale step (LSB)")
    ax.set_title("Divider settling after the excitation switches on", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper right")
    save(fig, out, "therm_A_settling.png")
    return {"timing": M.slot_timing(cfg), "cases": rows}


def exp_b(cfg, out):
    """Noise of one 1,280-conversion reading, as temperature, for each range."""
    T = temps(cfg)
    s = {k: M.sigma_t(T, cfg, k) for k in ("LO", "HI")}
    r = M.r_ntc(T, cfg["probe"])
    auto = np.array([max(s[k][i] for k in M.auto_ranges(ri, cfg)) for i, ri in enumerate(r)])
    a = cfg["autorange"]
    t_up, t_dn = float(M.t_ntc(a["up_ohm"], cfg["probe"])), float(M.t_ntc(a["down_ohm"], cfg["probe"]))
    fig, ax = plt.subplots(figsize=FIGSIZE)
    ax.semilogy(T, s["LO"] * 1e3, color=COLORS[0], linewidth=1.3, linestyle="--", label="low range only (2.00 k)")
    ax.semilogy(T, s["HI"] * 1e3, color=COLORS[1], linewidth=1.3, linestyle="--", label="high range only (10.0 k)")
    ax.semilogy(T, auto * 1e3, color=COLORS[2], label="auto-ranging (worst in hysteresis band)")
    ax.axvspan(t_up, t_dn, color="#cccccc", alpha=0.5, linewidth=0)
    ax.text((t_up + t_dn) / 2, 0.55, "switch\nband", ha="center", fontsize=fs(8), color=INK2,
            transform=ax.get_xaxis_transform())
    ax.axhline(cfg["resolution_target_c"] * 1e3, color=INK2, linestyle="--", linewidth=1)
    ax.text(T[0] + 2, cfg["resolution_target_c"] * 1e3 * 1.15, f"{cfg['resolution_target_c']} °C target",
            fontsize=fs(8), color=INK2)
    ax.set_xlabel("Probe temperature (°C)")
    ax.set_ylim(0.4, 4000)
    ax.set_ylabel("Noise per reading, 1 sigma (m°C)")
    ax.set_title(f"Resolution, {cfg['frame']['conversions']} conversions per reading", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper center")
    save(fig, out, "therm_B_resolution.png")
    return {"temps_c": T.tolist(), "sigma_mc": {k: (v * 1e3).tolist() for k, v in s.items()},
            "auto_sigma_mc": (auto * 1e3).tolist(), "switch_band_c": [t_dn, t_up]}


def exp_c(cfg, out):
    """Worst temperature error over many random boards, for three levels of correction."""
    rng = np.random.default_rng(cfg["sim"]["seed"])
    T = temps(cfg, 89)
    r = M.r_ntc(T, cfg["probe"])
    modes = [("raw", "no table, no fit, nominal R1", COLORS[4]),
             ("chain", "full chain, default R1 values", COLORS[0]),
             ("chain_measured", "full chain, R1 values measured", COLORS[2])]
    worst = {m: np.zeros(len(T)) for m, _, _ in modes}
    worst_r_pct = {m: np.zeros(len(T)) for m, _, _ in modes}
    a = cfg["autorange"]
    step = {m: 0.0 for m in ("chain", "chain_measured")}
    fixture = {m: 0.0 for m in ("chain", "chain_measured")}      # spec acceptance: 4.7 k in LO, 47 k in HI
    fit_resid = 0.0
    for _ in range(cfg["sim"]["boards"]):
        b = M.Board(cfg, rng)
        b.build_table()
        fit_resid = max(fit_resid, b.fit(False)[2])
        for m, _, _ in modes:
            for i, ri in enumerate(r):
                for rg in M.auto_ranges(ri, cfg):
                    rm = b.read(ri, rg, m)
                    worst[m][i] = max(worst[m][i], abs(float(M.t_ntc(rm, cfg["probe"])) - T[i]))
                    worst_r_pct[m][i] = max(worst_r_pct[m][i], abs(rm / ri - 1) * 100)
        for m in fixture:
            for rf, rg in ((4700.0, "LO"), (47000.0, "HI")):
                fixture[m] = max(fixture[m], abs(b.read(rf, rg, m) / rf - 1) * 100)
        for m in step:                                    # reading jump when the range switches
            for rs in (a["up_ohm"], a["down_ohm"]):
                tl = float(M.t_ntc(b.read(rs, "LO", m), cfg["probe"]))
                th = float(M.t_ntc(b.read(rs, "HI", m), cfg["probe"]))
                step[m] = max(step[m], abs(tl - th))
    fig, ax = plt.subplots(figsize=FIGSIZE)
    for m, label, col in modes:
        ax.semilogy(T, worst[m], color=col, label=label)
    ax.axhline(cfg["resolution_target_c"], color=INK2, linestyle="--", linewidth=1)
    ax.set_xlabel("Probe temperature (°C)")
    ax.set_ylabel(f"Worst error over {cfg['sim']['boards']} boards (°C)")
    ax.set_title("Accuracy of the measurement chain (probe model excluded)", loc="left", color=INK, fontsize=fs(10))
    ax.legend(frameon=False, fontsize=fs(8), loc="upper left")
    ax.set_ylim(top=ax.get_ylim()[1] * 4)
    save(fig, out, "therm_C_accuracy.png")
    return {"temps_c": T.tolist(), "worst_c": {m: v.tolist() for m, v in worst.items()},
            "worst_r_pct": {m: float(v.max()) for m, v in worst_r_pct.items()},
            "max_c": {m: float(v.max()) for m, v in worst.items()},
            "range_switch_step_c": step, "ref_fit_residual_lsb": fit_resid, "fixture_r_pct": fixture}


def exp_d(cfg, out):
    """Self-heating P / delta at 6.0 % duty, before the firmware subtracts it."""
    T = temps(cfg)
    sh = {k: M.self_heating_c(T, cfg, k) for k in ("LO", "HI")}
    r = M.r_ntc(T, cfg["probe"])
    auto = np.array([max(sh[k][i] for k in M.auto_ranges(ri, cfg)) for i, ri in enumerate(r)])
    fig, ax = plt.subplots(figsize=FIGSIZE)
    ax.plot(T, sh["LO"], color=COLORS[0], linewidth=1.3, linestyle="--", label="low range only")
    ax.plot(T, sh["HI"], color=COLORS[1], linewidth=1.3, linestyle="--", label="high range only")
    ax.plot(T, auto, color=COLORS[2], label="auto-ranging")
    ax.set_xlabel("Probe temperature (°C)")
    ax.set_ylabel("Self-heating before correction (°C)")
    s = cfg["self_heating"]
    ax.set_title(f"Self-heating, {s['duty'] * 100:.1f} % duty, {s['delta_mw_per_c']} mW/C", loc="left", color=INK, fontsize=fs(10))
    ax.set_ylim(0, max(sh["LO"].max(), sh["HI"].max()) * 1.35)
    ax.legend(frameon=False, fontsize=fs(8), loc="upper right")
    save(fig, out, "therm_D_self_heating.png")
    return {"peak_c": {k: float(v.max()) for k, v in sh.items()}, "auto_peak_c": float(auto.max())}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--config", default=os.path.join(HERE, "therm_config.yaml"))
    ap.add_argument("--set", action="append", default=[])
    ap.add_argument("--out", default=OUT_DIR, help="folder for plots and results (default: ../output_plots)")
    ap.add_argument("--font-scale", type=float, default=1.5,
                    help="scale all plot text (1.5 = readable at half-page width in the report)")
    a = ap.parse_args()
    global FS_SCALE
    FS_SCALE = a.font_scale
    plt.rcParams.update({"font.size": 9 * FS_SCALE, "lines.linewidth": 2 * min(FS_SCALE, 1.4)})
    cfg = load(a.config, a.set)
    os.makedirs(a.out, exist_ok=True)

    A = exp_a(cfg, a.out)
    B = exp_b(cfg, a.out)
    C = exp_c(cfg, a.out)
    D = exp_d(cfg, a.out)
    tm = A["timing"]

    # table rows at a few temperatures
    p = cfg["probe"]
    rows = []
    for t in (-20, 0, 25, 50, 100, 150, 200):
        r = float(M.r_ntc(t, p))
        rgs = M.auto_ranges(r, cfg)
        i = int(np.argmin(np.abs(np.array(C["temps_c"]) - t)))
        rows.append({"t_c": t, "r_ohm": r, "range": "/".join(rgs),
                     "sigma_mc": max(float(M.sigma_t(t, cfg, k)) for k in rgs) * 1e3,
                     "err_raw_c": C["worst_c"]["raw"][i], "err_chain_c": C["worst_c"]["chain"][i],
                     "err_meas_c": C["worst_c"]["chain_measured"][i],
                     "self_heat_c": max(float(M.self_heating_c(t, cfg, k)) for k in rgs)})

    checks = [
        ("1,280 conversions fit 100-600 us", abs(tm["adc_end_us"] - cfg["frame"]["exc_off_us"]) < 0.01),
        ("16 slots = 10.000 ms (100 Hz)", abs(tm["frame_ms"] - 10.0) < 1e-9),
        ("Settling error at 100 us below 0.01 LSB (worst case)", max(c["residual_at_settle_lsb"] for c in A["cases"]) < 0.01),
        (f"Noise per reading below {cfg['resolution_target_c']} C over the whole range (auto)",
         max(B["auto_sigma_mc"]) / 1e3 < cfg["resolution_target_c"]),
        ("Fixed 4.7 k (LO) / 47 k (HI) read within 0.2 % with default R1 values (spec acceptance)",
         C["fixture_r_pct"]["chain"] <= 0.2),
        ("Fixed 4.7 k (LO) / 47 k (HI) read within 0.05 % with measured R1 values (spec acceptance)",
         C["fixture_r_pct"]["chain_measured"] <= 0.05),
        ("Range switch step below 0.05 C (measured R1 values)", C["range_switch_step_c"]["chain_measured"] <= 0.05),
        ("Reference fit residual below 2 LSB", C["ref_fit_residual_lsb"] <= 2.0),
    ]

    with open(os.path.join(a.out, "therm_results.json"), "w") as f:
        json.dump({"overrides": a.set, "A_settling": A, "B_resolution": B, "C_accuracy": C,
                   "D_self_heating": D, "table": rows,
                   "checks": [{"check": n, "pass": bool(ok)} for n, ok in checks]}, f, indent=2, default=float)

    L = ["# Simulation 4 - thermistor front end", "",
         f"Overrides: {a.set or 'none'}.  Probe R25 {p['r25_ohm']:g} ohm, B {p['beta']:g}; "
         f"{cfg['sim']['boards']} random boards.", "",
         "## Slot timing", "",
         f"* Conversion {tm['t_conv_ns']:.1f} ns -> {cfg['frame']['conversions']} conversions take {tm['window_us']:.1f} us, "
         f"ending at {tm['adc_end_us']:.1f} us (excitation off at {cfg['frame']['exc_off_us']:g} us)",
         f"* Frame {tm['frame_ms']:.3f} ms, excitation duty {tm['duty_pct']:.1f} %, "
         f"{tm['results_per_slot']} oversampled results per slot, max sum {tm['max_sum']:,}, max 16-sum {tm['max_16sum']:,}", "",
         "## A - settling", "", "| Case | tau | Error at start of conversions | Mean error over the window |", "|---|---|---|---|"]
    for c in A["cases"]:
        L.append(f"| {c['case']} | {c['tau_us']:.2f} us | {c['residual_at_settle_lsb']:.2e} LSB | {c['window_mean_lsb']:.2e} LSB |")
    L += ["", "## Per temperature (auto-ranging)", "",
          "| T | R_T | Range | Noise 1 sigma | Worst error: raw | Chain, default R1 | Chain, measured R1 | Self-heating |",
          "|---|---|---|---|---|---|---|---|"]
    for r in rows:
        L.append(f"| {r['t_c']} C | {r['r_ohm']:,.0f} ohm | {r['range']} | {r['sigma_mc']:.1f} mC | {r['err_raw_c']:.3f} C | "
                 f"{r['err_chain_c']:.3f} C | {r['err_meas_c']:.3f} C | {r['self_heat_c']:.3f} C |")
    L += ["", "## C - accuracy summary", "",
          f"* Worst error -20..200 C: raw {C['max_c']['raw']:.2f} C, chain with default R1 {C['max_c']['chain']:.3f} C, "
          f"chain with measured R1 {C['max_c']['chain_measured']:.3f} C",
          f"* Worst resistance error: raw {C['worst_r_pct']['raw']:.2f} %, chain default {C['worst_r_pct']['chain']:.3f} %, "
          f"measured {C['worst_r_pct']['chain_measured']:.3f} % (largest at the hot end, few codes)",
          f"* Fixed 4.7 k (LO) / 47 k (HI) resistors: default R1 {C['fixture_r_pct']['chain']:.3f} %, "
          f"measured R1 {C['fixture_r_pct']['chain_measured']:.3f} %",
          f"* Reading jump at a range switch: default R1 {C['range_switch_step_c']['chain']:.3f} C, "
          f"measured R1 {C['range_switch_step_c']['chain_measured']:.3f} C",
          f"* Reference fit residual (worst board): {C['ref_fit_residual_lsb']:.2f} LSB", "",
          "## D - self-heating before correction", "",
          f"* Peak: low range {D['peak_c']['LO']:.3f} C, high range {D['peak_c']['HI']:.3f} C, "
          f"auto-ranging {D['auto_peak_c']:.3f} C", "",
          "## Checks", "", "| Check | Result |", "|---|---|"]
    for n, ok in checks:
        L.append(f"| {n} | {'PASS' if ok else 'FAIL'} |")
    with open(os.path.join(a.out, "therm_summary.md"), "w") as f:
        f.write("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()
