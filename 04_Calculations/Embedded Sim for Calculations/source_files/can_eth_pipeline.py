"""Event-level model of the firmware data path (SimPy discrete-event simulation).

Only events are simulated, not every sample:
  * a V/I block is ready (every block_samples / sample_rate seconds)
  * a CAN frame ends on bus 1 or 2 (random traffic at the configured load)
  * an Ethernet receive interrupt fires for a batch of captured robot-network frames
  * a temperature scan completes
  * a status packet (1 per second)
  * the USB task drains the ring buffer (every chunk_ms), except during laptop stalls

Answers: does the ring buffer overflow, what gets dropped, how late does data reach
the laptop, how accurate are CAN and Ethernet timestamps, how busy are USB and the CPU.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import numpy as np
import simpy

import can_model
import eth_model
from can_eth_cfg import packet_size

KINDS = ("vi", "can", "eth", "temp", "status")


def _per_kind(factory):
    return field(default_factory=lambda: {k: factory() for k in KINDS})


@dataclass
class Results:
    duration_s: float
    offered_Bps: float = 0.0
    usb_used_pct: float = 0.0
    cpu_pct: float = 0.0
    cpu_breakdown_pct: dict = field(default_factory=dict)
    max_fill_bytes: int = 0
    fill_t: list = field(default_factory=list)
    fill_b: list = field(default_factory=list)
    dropped: dict = _per_kind(int)
    missing_vi_sample_ranges_inclusive: list = field(default_factory=list)
    sent: dict = _per_kind(int)
    latency_s: dict = _per_kind(list)
    can_stamp_error_s: list = field(default_factory=list)
    can_health: list = field(default_factory=list)     # per bus: request/reply log
    eth_stamp_error_s: list = field(default_factory=list)
    eth_frames: int = 0
    eth_irqs: int = 0
    stalls: list = field(default_factory=list)
    gaps: list = field(default_factory=list)
    max_host_queue_bytes: float = 0.0


class RingBuffer:
    """FIFO with CAN/fault headroom. Only whole, unstarted packets can be evicted."""

    def __init__(self, capacity: int, drop_order: list, res: Results, reserve: int = 0):
        self.cap, self.drop_order, self.res = capacity, list(drop_order), res
        self.reserve = min(reserve, capacity)
        self.critical_fill = 0
        self.q = deque()
        self.fill = 0

    def _loss(self, kind, sample_range):
        self.res.dropped[kind] += 1
        if sample_range is not None:
            self.res.missing_vi_sample_ranges_inclusive.append(sample_range)

    def push(self, kind: str, size: int, now: float, sample_range=None) -> None:
        critical = kind in ("can", "status")
        limit = self.cap if critical else self.cap - max(0, self.reserve - self.critical_fill)
        if size > limit:
            self._loss(kind, sample_range)
            return
        if self.fill + size > limit:
            victims = self.drop_order
            if kind in victims:
                victims = victims[:victims.index(kind)]
            for victim in victims:
                i = 0
                while self.fill + size > limit and i < len(self.q):
                    pkt = self.q[i]
                    if pkt[0] == victim and pkt[1] == pkt[3]:
                        self.fill -= pkt[1]
                        self._loss(victim, pkt[4])
                        del self.q[i]
                    else:
                        i += 1
                if self.fill + size <= limit:
                    break
        if self.fill + size > limit:
            self._loss(kind, sample_range)
            return
        self.q.append([kind, size, now, size, sample_range])
        self.fill += size
        if critical:
            self.critical_fill += size
        self.res.max_fill_bytes = max(self.res.max_fill_bytes, self.fill)

    def drain(self, nbytes: float, now: float) -> float:
        sent = 0.0
        while self.q and nbytes > 0:
            head = self.q[0]
            take = min(head[1], nbytes)
            if head[0] in ("can", "status"):
                self.critical_fill -= take
            head[1] -= take
            nbytes -= take
            sent += take
            self.fill -= take
            if head[1] <= 0:
                self.q.popleft()
                self.res.sent[head[0]] += 1
                self.res.latency_s[head[0]].append(now - head[2])
        return sent


def default_stalls(cfg: dict, duration_s: float, rng: np.random.Generator) -> list[tuple[float, float]]:
    """App stalls: periodic random ones plus the configured rare long ones."""
    s = cfg["usb"]["stalls"]
    out, t = [], s["every_s"]
    while t < duration_s:
        out.append((t, rng.uniform(*s["duration_ms"]) * 1e-3))
        t += s["every_s"]
    for r in s.get("rare", []):
        if r["t_s"] < duration_s:
            out.append((r["t_s"], r["duration_ms"] * 1e-3))
    return sorted(out)


def default_gaps(cfg: dict, duration_s: float, rng: np.random.Generator) -> list[tuple[float, float]]:
    """USB controller gaps: random, exponentially spaced short pauses."""
    g = cfg["usb"].get("controller_gaps")
    if not g:
        return []
    out, t = [], 0.0
    while True:
        t += rng.exponential(g["mean_interval_ms"] * 1e-3)
        if t >= duration_s:
            return out
        out.append((t, rng.uniform(*g["duration_ms"]) * 1e-3))


def _active(intervals, now):
    return any(s <= now < s + d for s, d in intervals)


def drop_order(cfg: dict) -> list:
    return cfg["buffer"].get("drop_order", ["eth", "vi"])


def run(cfg: dict, duration_s: float | None = None, stalls: list | None = None,
        seed: int | None = None, gaps: list | None = None) -> Results:
    rng = np.random.default_rng(cfg["sim"]["seed"] if seed is None else seed)
    duration = duration_s or cfg["pipeline"]["duration_s"]
    res = Results(duration_s=duration)
    res.stalls = stalls if stalls is not None else default_stalls(cfg, duration, rng)
    res.gaps = gaps if gaps is not None else (default_gaps(cfg, duration, rng) if stalls is None else [])
    env = simpy.Environment()
    capacity = cfg["buffer"]["ring_bytes"] + cfg["buffer"].get("psram_bytes", 0)
    ring = RingBuffer(capacity, drop_order(cfg), res, cfg["buffer"]["event_reserve_bytes"])
    offered = {"bytes": 0}
    cpu = {"copy": 0.0, "can": 0.0, "eth": 0.0}
    mcu = cfg["mcu"]

    def push(kind, size, sample_range=None):
        offered["bytes"] += size
        cpu["copy"] += size / (mcu["memcpy_MBps"] * 1e6)    # packing / copy cost
        ring.push(kind, size, env.now, sample_range)

    # --- V/I blocks -------------------------------------------------------
    def vi_source():
        a = cfg["adc_vi"]
        period = a["block_samples"] * a.get("stream_decimation", 1) / a["sample_rate_hz"]
        size = packet_size(a["block_samples"] * 2 * a.get("sample_bytes", 2))
        first = 0
        stride = a.get("stream_decimation", 1)
        while True:
            yield env.timeout(period)
            last = first + (a["block_samples"] - 1) * stride
            push("vi", size, (first, last))
            first = last + stride

    # --- CAN buses --------------------------------------------------------
    def can_source(k, bus):
        c = cfg["can"]
        if c.get("scenario", "stress") == "realistic":
            h = can_model.health_traffic(k, bus, cfg, duration, rng)
            ends, pays = h["ends"], h["payloads"]
            res.can_health.append(h["log"])
        else:
            ends, pays = can_model.generate_traffic(bus, duration, c["stuffing_factor"], rng)
        lo, hi = mcu["can_isr_latency_us"]
        hw = c.get("timestamping", "software") == "hardware"
        for t_end, pay in zip(ends, pays):
            latency = rng.uniform(lo, hi) * 1e-6
            yield env.timeout(max(t_end + latency - env.now, 0.0))
            if hw:   # FDCAN latches its timestamp counter: error = counter resolution
                res.can_stamp_error_s.append(rng.uniform(0, c["hw_stamp_resolution_us"]) * 1e-6)
            else:    # firmware reads the timer in the interrupt: late by the ISR delay
                res.can_stamp_error_s.append(latency)
            cpu["can"] += mcu["can_isr_cpu_us"] * 1e-6
            push("can", packet_size(5 + int(pay)))

    # --- Ethernet: monitoring the robot's network -------------------------
    def eth_source():
        e = cfg["ethernet"]
        ends, sizes = eth_model.generate_traffic(e, duration, rng)
        lo, hi = e["sw_isr_latency_us"]
        hw = e["timestamping"] == "hardware"
        for fire, a, b in eth_model.interrupt_batches(ends, e):
            isr = fire + rng.uniform(lo, hi) * 1e-6
            yield env.timeout(max(isr - env.now, 0.0))
            n = b - a
            res.eth_irqs += 1
            res.eth_frames += n
            cpu["eth"] += eth_model.cpu_s(n, 1, e)
            if hw:     # MAC stamps each frame on arrival (IEEE 1588 hardware timestamp)
                res.eth_stamp_error_s.extend(np.abs(rng.normal(0.0, e["hw_stamp_error_us"] * 1e-6, n)))
            else:      # firmware reads the timer in the interrupt: late by the batching wait
                res.eth_stamp_error_s.extend(isr - ends[a:b])
            for s in sizes[a:b]:
                push("eth", int(eth_model.packet_bytes(int(s), e)))

    # --- temperatures -----------------------------------------------------
    def temp_source():
        th = cfg["thermistor"]
        scan = 1.0 / th["scan_rate_hz"]
        while True:
            yield env.timeout(scan)
            cpu["can"] += th["tx_cpu_us"] * 1e-6
            push("temp", packet_size(th["frame_bytes"]))

    def status_source():
        while True:
            yield env.timeout(1.0)
            push("status", packet_size(12))

    # --- USB task ---------------------------------------------------------
    def usb_sink():
        u = cfg["usb"]
        chunk = u["chunk_ms"] * 1e-3
        per_chunk = u["throughput_Bps"] * chunk
        host_cap = u.get("host_queue_bytes", 0)
        app_rate = u.get("app_read_Bps", 200e6) * chunk
        host_q = 0.0                                   # bytes waiting in the laptop's queued reads
        while True:
            yield env.timeout(chunk)
            now = env.now
            if _active(res.gaps, now):                 # controller not polling: nothing moves
                pass
            elif _active(res.stalls, now):             # app paused: controller fills the queued reads
                host_q += ring.drain(min(per_chunk, max(host_cap - host_q, 0.0)), now)
            else:                                      # app reading: queue empties, data flows
                host_q = max(host_q - app_rate, 0.0)
                ring.drain(per_chunk, now)
            res.max_host_queue_bytes = max(res.max_host_queue_bytes, host_q)
            res.fill_t.append(now)
            res.fill_b.append(ring.fill)

    env.process(vi_source())
    for k, bus in enumerate(cfg["can"]["buses"]):
        env.process(can_source(k, bus))
    if cfg.get("ethernet", {}).get("enabled", False):
        env.process(eth_source())
    env.process(temp_source())
    env.process(status_source())
    env.process(usb_sink())
    env.run(until=duration)

    res.offered_Bps = offered["bytes"] / duration
    res.usb_used_pct = 100.0 * res.offered_Bps / cfg["usb"]["throughput_Bps"]
    res.cpu_breakdown_pct = {k: float(100.0 * v / duration) for k, v in cpu.items()}
    res.cpu_pct = sum(res.cpu_breakdown_pct.values())
    return res


def budget(cfg: dict) -> dict:
    """Closed-form bandwidth figures (the paper budget), for cross-checking the simulation."""
    a, th = cfg["adc_vi"], cfg["thermistor"]
    vi = packet_size(a["block_samples"] * 2 * a.get("sample_bytes", 2)) * a["sample_rate_hz"] / (a["block_samples"] * a.get("stream_decimation", 1))
    can = 0.0
    if cfg["can"].get("scenario", "stress") == "realistic":
        hc = cfg["can"]["health_check"]
        mean_pkt = (packet_size(5 + hc["request_payload"]) + packet_size(5 + hc["reply_payload"])) / 2
        can = len(cfg["can"]["buses"]) * can_model.health_frames_per_s(cfg) * mean_pkt
    else:
        for bus in cfg["can"]["buses"]:
            sizes, p = can_model.mix(bus)
            mean_pkt = sum(pi * packet_size(5 + s) for s, pi in zip(sizes, p))
            can += can_model.frames_per_s(bus, cfg["can"]["stuffing_factor"]) * mean_pkt
    eth = eth_model.budget_Bps(cfg["ethernet"]) if "ethernet" in cfg else 0.0
    temp = packet_size(th["frame_bytes"]) * th["scan_rate_hz"]
    total = vi + can + eth + temp
    return {
        "vi_Bps": vi, "can_Bps": can, "eth_Bps": eth, "temp_Bps": temp, "total_Bps": total,
        "usb_load_pct": 100 * total / cfg["usb"]["throughput_Bps"],
        "stall_survival_ms": 1e3 * cfg["buffer"]["ring_bytes"] / total,
        "stall_survival_with_queue_ms": 1e3 * (cfg["buffer"]["ring_bytes"] + cfg["buffer"].get("psram_bytes", 0)
                                               + cfg["usb"].get("host_queue_bytes", 0)) / total,
    }
