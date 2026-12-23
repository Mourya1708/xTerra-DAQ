"""Timer-driven V/I acquisition and paired circular-DMA service budget."""
import argparse
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from can_eth_cfg import load

HERE = Path(__file__).resolve().parent
COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]


def exp_timers(c, ax):
    tick = 1000 / c["timer_mhz"]
    start = c["cs_start_ticks"] * tick
    clock = start + c["clock_delay_ticks"] * tick
    bit = c["ticks_per_bit"] * tick
    end = clock + c["bits"] * bit
    select_end = c["select_width_ticks"] * tick
    for row, (left, right) in enumerate([(start, start + c["cs_width_ticks"] * tick),
                                         (clock, end), (0, select_end)]):
        ax.barh(row, right-left, left=left, color=COLORS[row], alpha=0.75)
        ax.text((left+right)/2, row, f"{left:.2f} – {right:.2f} ns",
                ha="center", va="center")
    ax.axvline(0, color="#666666", linewidth=1, linestyle="--")
    ax.set_xlim(left=-2*tick)
    ax.set_yticks(range(3), ["ADC CS low", "SCK burst", "RX NSS low"])
    ax.set(xlabel="Time after MCU FRAME edge (ns)", title="Timer outputs at the MCU")
    return dict(tick_ns=tick, burst_ns=end-clock, cs_start_ns=start,
                sck_start_ns=clock, rx_nss_start_ns=0, burst_end_ns=end, select_end_ns=select_end)


def exp_window(c, timers, ax):
    period = 1000 / c["frame_mhz"]
    quiet = c["quiet_after_ns"] + c["quiet_before_ns"]
    parts = [c["quiet_after_ns"], c["quiet_before_ns"], timers["burst_ns"], c["crossing_ns"]]
    spare = period - sum(parts)
    bars = ax.barh(["After CNV", "Before CNV", "SCK burst", "Crossings", "Margin"],
                   parts + [spare], color=COLORS, alpha=0.75)
    ax.bar_label(bars, labels=[f"{value:g} ns" for value in parts + [spare]], padding=4)
    ax.margins(x=0.24)
    ax.set(xlabel="Time (ns)", title=f"Timing budget per {period:g} ns conversion")
    return dict(window_ns=period-quiet, arithmetic_remainder_ns=spare)


def exp_dma(c, ax):
    sizes = sorted({max(1, c["block_pairs"] // 4), max(1, c["block_pairs"] // 2),
                    c["block_pairs"], 2 * c["block_pairs"]})
    deadlines = np.array(sizes) / c["frame_mhz"]
    ax.bar([str(n) for n in sizes], deadlines, color=COLORS[0], alpha=0.75)
    ax.set(xlabel="Sample pairs per DMA half", ylabel="Time (µs)",
           title="Time until the DMA half is reused")
    return dict(block_deadline_us=c["block_pairs"]/c["frame_mhz"])


def exp_service(c, deadline, ax):
    # One interrupt per receiver, one paired block header, hardware CRC.
    cycles = 2*c["irq_cycles"] + c["fixed_cycles"] + (
        2*c["block_pairs"]*c["packed_bytes_per_channel"]*c["copy_cycles_per_byte"])
    work = cycles / c["cpu_mhz"]
    delay = np.linspace(0, deadline, 101)
    ax.plot(delay, deadline-work-delay, color=COLORS[0])
    ax.axhline(0, color=COLORS[1], linestyle="--")
    ax.set(xlabel="Receiver skew + scheduling delay (µs)", ylabel="Slack (µs)",
           title="Paired-block service deadline")
    return dict(service_us=work, delay_budget_us=deadline-work)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", default=HERE / "vi_config.yaml")
    parser.add_argument("--set", action="append", default=[])
    parser.add_argument("--font-scale", type=float, default=1.5)
    parser.add_argument("--out-dir", type=Path, default=HERE.parent / "output_plots")
    args = parser.parse_args()
    c = load(args.config, args.set)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    plt.rcParams.update({"font.size": 9*args.font_scale, "axes.titlelocation": "left",
                         "axes.titlesize": 10*args.font_scale, "axes.titlecolor": "#191919",
                         "axes.labelcolor": "#191919", "axes.edgecolor": "#666666",
                         "xtick.color": "#666666", "ytick.color": "#666666",
                         "axes.grid": True, "grid.color": "#e6e6e6", "axes.axisbelow": True,
                         "axes.spines.top": False, "axes.spines.right": False,
                         "lines.linewidth": 2*min(args.font_scale, 1.4)})
    results = {}
    for name in ["timers", "window", "dma", "service"]:
        fig, ax = plt.subplots(figsize=(8.5, 4.6))
        if name == "timers":
            values = exp_timers(c, ax)
        elif name == "window":
            values = exp_window(c, results, ax)
        elif name == "dma":
            values = exp_dma(c, ax)
        else:
            values = exp_service(c, results["block_deadline_us"], ax)
        results.update(values)
        fig.tight_layout()
        fig.savefig(args.out_dir / f"vi_{name}.png", dpi=150)
        plt.close(fig)
    (args.out_dir / "vi_results.json").write_text(json.dumps(results, indent=2))
    rows = ["# V/I timing and DMA budget", "", "| Quantity | Value |", "|---|---:|"]
    rows.extend(f"| {key} | {value:.3f} |" for key, value in results.items())
    rows += ["", "Calculated aggregate margin equals period less both quiet times, burst and crossings.",
             "The aggregate budget omits edge-specific propagation and phase offsets.",
             "CPU service uses assumed cycle costs and excludes filtering."]
    (args.out_dir / "vi_summary.md").write_text("\n".join(rows) + "\n")


if __name__ == "__main__":
    main()
