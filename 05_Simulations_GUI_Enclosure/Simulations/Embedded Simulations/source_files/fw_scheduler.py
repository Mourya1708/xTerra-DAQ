"""Preemptive fixed-priority model of the MCU: one CPU, every interrupt and task.

Each data source releases jobs (an interrupt or a task activation) with a cost in CPU
cycles. The highest-priority ready job always runs and preempts lower ones, like the
Cortex-M7 NVIC with an RTOS underneath. From the run we get, per source:
  * response time = finish - release, compared with its deadline
  * CPU utilisation
  * how full the hardware queues got (FDCAN receive FIFO, Ethernet descriptors) while
    the CPU was busy elsewhere - if they overflow, frames are lost in hardware.
"""
from __future__ import annotations

import heapq
from dataclasses import dataclass, field

import numpy as np

import can_model
import eth_model


@dataclass
class Job:
    release: float
    prio: int
    cost: float          # seconds of CPU
    source: str
    deadline: float      # absolute
    group: str = ""      # hardware queue this job empties (e.g. "can0")
    items: int = 1       # frames removed from that queue when the job finishes
    finish: float = float("nan")


@dataclass
class SchedResult:
    jobs: list
    window_s: float
    cpu_hz: float
    busy_s: float = 0.0
    queue_max: dict = field(default_factory=dict)
    trace: list = field(default_factory=list)      # (start, end, source) segments


def _cost(cycles, f, fw, rng, n=None):
    jit = fw["cost_jitter_pct"] / 100.0
    base = (np.asarray(cycles, dtype=float)) / f
    mult = 1.0 + rng.uniform(0.0, jit, size=None if n is None else n)
    return base * mult


def filter_cycles_per_block(cfg: dict) -> float:
    """CPU cycles to filter one V/I block (both channels) on the MCU."""
    fw, a = cfg["firmware"], cfg["adc_vi"]
    mode = fw.get("vi_filter", "host")
    if mode == "host":
        return 0.0
    dec = a.get("stream_decimation", 1) if mode == "mcu_decimate" else 1
    outputs = 2 * a["block_samples"] / dec           # only kept samples are computed
    return outputs * fw["filter_taps"] * fw["filter_cycles_per_tap"]


def build_jobs(cfg: dict, rng: np.random.Generator, window_s: float | None = None) -> tuple[list, dict]:
    fw, f = cfg["firmware"], cfg["mcu"]["cpu_hz"]
    pr = fw["priority"]
    T = window_s or fw["window_s"]
    jobs, arrivals = [], {}

    # V/I: one DMA half-buffer every block_samples / fs; must be handled before the
    # other half fills (one period), or the DMA overwrites unhandled data
    a = cfg["adc_vi"]
    P = a["block_samples"] / a["sample_rate_hz"]
    dec = a.get("stream_decimation", 1) if fw.get("vi_filter", "host") == "mcu_decimate" else 1
    nbytes = a["block_samples"] * 2 * a["sample_bytes"] / dec
    # Paired interrupt, block header and packed payload costs match the V/I service study.
    cyc = fw["vi_block_fixed_cycles"] + nbytes * (
        fw["vi_copy_cycles_per_byte"] + fw["crc_cycles_per_byte"])
    cyc_dsp = filter_cycles_per_block(cfg)
    for k in range(1, int(T / P) + 1):
        t = k * P
        jobs.append(Job(t, pr["vi"], float(_cost(cyc, f, fw, rng)), "vi", t + P))
        if cyc_dsp > 0:   # the filter runs as a low-priority task, so it never delays CAN/USB
            jobs.append(Job(t, pr["dsp"], float(_cost(cyc_dsp, f, fw, rng)), "dsp", t + P))

    # CAN: one interrupt per received frame; the FIFO holds frames until it runs
    stuff = cfg["can"]["stuffing_factor"]
    for b, bus in enumerate(cfg["can"]["buses"]):
        if cfg["can"].get("scenario", "stress") == "realistic":
            ends = can_model.health_traffic(b, bus, cfg, T, rng)["ends"]
        else:
            ends, _ = can_model.generate_traffic(bus, T, stuff, rng)
        ends = np.asarray(ends)
        arrivals[f"can{b}"] = ends
        # deadline: before the FIFO could fill at the fastest possible frame rate
        t_min = can_model.frame_time_s(0, bus, stuff)
        dl = fw["can_rx_fifo_elements"] * t_min
        costs = _cost(fw["can_frame_cycles"], f, fw, rng, len(ends))
        for t, c in zip(ends, costs):
            jobs.append(Job(float(t), pr["can"], float(c), "can", float(t) + dl, f"can{b}", 1))

    # Ethernet: batched receive interrupts
    e = cfg.get("ethernet", {})
    if e.get("enabled", False):
        ends, _ = eth_model.generate_traffic(e, T, rng)
        arrivals["eth"] = np.asarray(ends)
        t_min = eth_model.wire_time_s(64, e)
        dl = fw["eth_rx_descriptors"] * t_min
        for fire, i0, i1 in eth_model.interrupt_batches(np.asarray(ends), e):
            n = i1 - i0
            c = _cost(fw["eth_irq_cycles"] + n * fw["eth_frame_cycles"], f, fw, rng)
            jobs.append(Job(fire, pr["eth"], float(c), "eth", fire + dl, "eth", n))

    # USB: start the next bulk transfer every chunk
    ch = cfg["usb"]["chunk_ms"] * 1e-3
    for k in range(1, int(T / ch) + 1):
        jobs.append(Job(k * ch, pr["usb"], float(_cost(fw["usb_chunk_cycles"], f, fw, rng)), "usb", (k + 1) * ch))

    # RTOS tick
    for k in range(1, int(T / 1e-3) + 1):
        jobs.append(Job(k * 1e-3, pr["systick"], float(_cost(fw["systick_cycles"], f, fw, rng)), "systick", (k + 1) * 1e-3))

    # Both ADC banks finish a slot together; firmware services the paired DMA results.
    slot = cfg["slot_s"]
    for k in range(1, int(T / slot) + 1):
        cycles = fw["therm_slot_cycles"]
        if k % cfg["slots_per_frame"] == 0:
            cycles += cfg["thermistor"]["tx_cpu_us"] * 300  # Queue one outgoing CAN frame.
        jobs.append(Job(k*slot, pr["temp"], float(_cost(cycles, f, fw, rng)),
                        "temp", (k+1)*slot))

    period = cfg["status_period_s"]
    for k in range(int(np.ceil(T / period))):
        jobs.append(Job(k*period, pr["status"], float(_cost(fw["status_cycles"], f, fw, rng)),
                        "status", (k+1)*period))

    jobs.sort(key=lambda j: j.release)
    return jobs, arrivals


def simulate(cfg: dict, seed: int | None = None, window_s: float | None = None, keep_trace_s: float = 0.0) -> SchedResult:
    rng = np.random.default_rng(cfg["sim"]["seed"] if seed is None else seed)
    jobs, arrivals = build_jobs(cfg, rng, window_s)
    T = window_s or cfg["firmware"]["window_s"]
    res = SchedResult(jobs, T, cfg["mcu"]["cpu_hz"])

    ready: list = []                  # heap of (prio, release, idx)
    remaining = [j.cost for j in jobs]
    t, i, n = 0.0, 0, len(jobs)
    cur = None
    while i < n or ready:
        if not ready:
            t = max(t, jobs[i].release)
        while i < n and jobs[i].release <= t:
            heapq.heappush(ready, (jobs[i].prio, jobs[i].release, i))
            i += 1
        prio, rel, k = ready[0]
        nxt = jobs[i].release if i < n else float("inf")
        run = min(remaining[k], nxt - t)
        if t < keep_trace_s and run > 0:
            res.trace.append((t, t + run, jobs[k].source))
        t += run
        res.busy_s += run
        remaining[k] -= run
        if remaining[k] <= 1e-15:
            heapq.heappop(ready)
            jobs[k].finish = t

    # hardware queue occupancy: frames arrived but not yet handled by a finished job
    for g, arr in arrivals.items():
        done = sorted((j.finish, j.items) for j in jobs if j.group == g)
        ev = [(float(a), 1) for a in arr] + [(fin, -it) for fin, it in done]
        ev.sort(key=lambda x: (x[0], x[1]))
        level, peak = 0, 0
        for _, d in ev:
            level += d
            peak = max(peak, level)
        res.queue_max[g] = peak
    return res


def summarize(res: SchedResult, cfg: dict) -> dict:
    out = {"cpu_pct": 100 * res.busy_s / res.window_s, "sources": {}}
    fw = cfg["firmware"]
    for src in sorted({j.source for j in res.jobs}, key=lambda s: fw["priority"][s]):
        js = [j for j in res.jobs if j.source == src]
        resp = np.array([j.finish - j.release for j in js])
        slack = np.array([j.deadline - j.finish for j in js])
        out["sources"][src] = {
            "jobs": len(js), "worst_response_us": 1e6 * float(resp.max()),
            "mean_response_us": 1e6 * float(resp.mean()),
            "deadline_us": 1e6 * float(js[0].deadline - js[0].release),
            "misses": int((slack < 0).sum()),
            "cpu_pct": 100 * sum(j.cost for j in js) / res.window_s,
        }
    limits = {"eth": fw["eth_rx_descriptors"]}
    for g, peak in res.queue_max.items():
        cap = fw["can_rx_fifo_elements"] if g.startswith("can") else limits.get(g, np.inf)
        out.setdefault("queues", {})[g] = {"peak": int(peak), "capacity": int(cap), "overflow": bool(peak > cap)}
    return out
