"""Run firmware scheduling, timebase and laptop parser experiments."""
import argparse
import json
from pathlib import Path
from time import perf_counter

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

import can_eth_cfg as shared
import can_eth_pipeline as pipeline
import fw_packets as packets
import fw_scheduler as scheduler
import fw_timebase as timebase

HERE = Path(__file__).resolve().parent
COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]


def configuration(path, overrides):
    c = shared.load(path, overrides)
    vi = shared.load(HERE / "vi_config.yaml")  # V/I guide and page 5 study assumptions.
    therm = shared.load(HERE / "therm_config.yaml")  # Thermistor specification, slot timing.
    c.update(shared.load(HERE / "can_eth_config.yaml"))
    memory = shared.load(HERE / "psram_config.yaml")
    fw = c["firmware"]
    c["mcu"].update(c["clock_study"], cpu_hz=vi["cpu_mhz"]*1e6)
    c["adc_vi"].update(bits=vi["bits"], sample_rate_hz=vi["frame_mhz"]*1e6,
                       block_samples=vi["block_pairs"], sample_bytes=vi["packed_bytes_per_channel"],
                       cnv_clock_ppm=c["island_clock_ppm"])
    c["slots_per_frame"] = therm["frame"]["slots"]
    c["slot_s"] = therm["frame"]["slot_us"] * 1e-6
    c["window_s"] = therm["frame"]["conversions"] * (
        therm["adc"]["sample_cycles"] + therm["adc"]["conv_cycles"]) / therm["adc"]["clock_hz"]
    c["status_period_s"] = memory["status"]["period_s"]
    c["timing"]["gpio_capture_tick_us"] = 1e6 / c["mcu"]["timer_hz"]
    fw.update(vi_block_fixed_cycles=vi["fixed_cycles"] + 2*vi["irq_cycles"],
              vi_copy_cycles_per_byte=vi["copy_cycles_per_byte"],
              eth_irq_cycles=300*c["ethernet"]["irq_cpu_us"],
              eth_frame_cycles=300*c["ethernet"]["frame_cpu_us"],
              can_frame_cycles=300*c["mcu"]["can_isr_cpu_us"])
    return c


def exp_schedule(c):
    rows = []
    for hz in c["mcu"]["clock_sweep_hz"]:
        for traffic, mode, dec in [("realistic","host",1), ("stress","host",1),
                                   ("stress","mcu_full",1), ("stress","mcu_decimate",4)]:
            cfg = shared.variant(c, **{"mcu.cpu_hz": hz, "can.scenario": traffic,
                                       "firmware.vi_filter": mode, "adc_vi.stream_decimation": dec})
            result = scheduler.summarize(scheduler.simulate(cfg), cfg)
            rows.append(dict(mhz=hz/1e6, traffic=traffic, mode=mode, **result))
    return rows


def exp_parser(c):
    rng = np.random.default_rng(c["sim"]["seed"])
    a = c["adc_vi"]
    limit = 1 << (a["bits"]-1)
    writer = packets.PacketWriter()
    stream = bytearray()
    block_ticks = a["block_samples"] * c["mcu"]["timer_hz"] / a["sample_rate_hz"]
    for k in range(c["parser_frames"]):
        v, i = rng.integers(-limit, limit, size=(2, a["block_samples"]))
        v[0], i[0] = -limit, limit-1
        packet = writer.vi_block(round(k*block_ticks), v, i, a["sample_bytes"])
        decoded, = packets.StreamParser().feed(packet)
        got_v, got_i = packets.decode_vi(decoded)
        if not (np.array_equal(got_v,v) and np.array_equal(got_i,i)):
            raise ValueError("V/I round-trip mismatch")
        stream.extend(packet)
    rates = []
    for _ in range(5):
        parser = packets.StreamParser()
        start = perf_counter()
        count = 0
        for offset in range(0,len(stream),65536):
            for p in parser.feed(stream[offset:offset+65536]):
                packets.decode_vi(p)
                count += 1
        elapsed = perf_counter()-start
        if count != c["parser_frames"]:
            raise ValueError("Parser lost packets")
        rates.append(len(stream)/elapsed/1e6)
    required = pipeline.budget(c)["total_Bps"] + 34/c["status_period_s"]
    return dict(median_MBps=float(np.median(rates)), trials_MBps=rates,
                full_stream_MBps=required/1e6, exact_blocks=count)


def plots(rows, budget, c, out, font_scale=1.5):
    plt.rcParams.update({"font.size":9*font_scale,"axes.titlesize":10*font_scale,
                         "axes.titlelocation":"left","axes.grid":True,"axes.axisbelow":True,
                         "axes.titlecolor":"#191919","axes.labelcolor":"#191919",
                         "axes.edgecolor":"#666666","xtick.color":"#666666","ytick.color":"#666666",
                         "grid.color":"#e6e6e6","axes.spines.top":False,"axes.spines.right":False,
                         "lines.linewidth":2*min(1.4,font_scale)})
    nominal = [r for r in rows if r["mhz"] == c["mcu"]["cpu_hz"]/1e6 and r["traffic"]=="stress"]
    for name in ["clock","filter","deadlines","timestamps"]:
        fig, ax = plt.subplots(figsize=(8.5,4.6))
        if name == "clock":
            for traffic,col in zip(["realistic","stress"],COLORS):
                pts = [r for r in rows if r["traffic"]==traffic and r["mode"]=="host"]
                ax.plot([r["mhz"] for r in pts],[r["cpu_pct"] for r in pts],"-o",label=traffic+" CAN",color=col,markersize=4)
            ax.set(xlabel="CPU clock (MHz)",ylabel="CPU demand (%)",title="Host filtering across CPU clocks")
            ax.legend(frameon=False)
        elif name == "filter":
            ax.bar(["Laptop","MCU full rate","MCU ÷4"],[r["cpu_pct"] for r in nominal],color=COLORS[:3],alpha=0.75)
            ax.axhline(c["mcu"]["cpu_limit_pct"],ls="--",linewidth=1,color="#666666",label="Design limit")
            ax.legend(frameon=False)
            ax.set(ylabel="CPU demand (%)",title="Filter placement under stress CAN")
        elif name == "deadlines":
            src = nominal[0]["sources"]
            ax.barh(list(src),[100*s["worst_response_us"]/s["deadline_us"] for s in src.values()],color=COLORS[0],alpha=0.75)
            ax.set(xlabel="Worst response / deadline (%)",title="Deadline consumption by task")
        else:
            ax.barh(["Tick","V/I","CAN","Ethernet","GPIO","Thermistor","Laptop sync"],
                    [r["error_s"]*1e6 for r in budget],color=COLORS[2],alpha=0.75)
            ax.set(xscale="log",xlabel="Timing contribution (µs, log scale)",title="Stream timing relative to the master")
        fig.tight_layout()
        fig.savefig(out/f"fw_{name}.png",dpi=150)
        plt.close(fig)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--config",default=HERE/"fw_config.yaml")
    p.add_argument("--set",action="append",default=[])
    p.add_argument("--out",type=Path,default=HERE.parent/"output_plots")
    p.add_argument("--font-scale",type=float,default=1.5)
    args=p.parse_args()
    c=configuration(args.config,args.set)
    args.out.mkdir(parents=True,exist_ok=True)
    rows=exp_schedule(c)
    budget=timebase.budget(c,c["window_s"])
    wraps=timebase.extension_test(c,np.random.default_rng(c["sim"]["seed"]))
    host=exp_parser(c)
    plots(rows,budget,c,args.out,args.font_scale)
    data=dict(scheduling=rows,timestamps=budget,rollover=wraps,parser=host)
    (args.out/"fw_results.json").write_text(json.dumps(data,indent=2))
    lines=["# Firmware experiments","","| MHz | CAN | Filter | CPU demand (%) | Missed deadlines |",
           "|---:|---|---|---:|---:|"]
    for r in rows:
        misses=sum(s["misses"] for s in r["sources"].values())
        lines.append(f"| {r['mhz']:g} | {r['traffic']} | {r['mode']} | {r['cpu_pct']:.2f} | {misses} |")
    lines += ["",f"V/I parser median {host['median_MBps']:.1f} MB/s; whole-stream budget {host['full_stream_MBps']:.2f} MB/s.",
              f"Rollover errors: naive {wraps['naive_errors']}, flag-aware {wraps['safe_errors']} out of {wraps['reads']}."]
    (args.out/"fw_summary.md").write_text("\n".join(lines)+"\n")


if __name__ == "__main__":
    main()
