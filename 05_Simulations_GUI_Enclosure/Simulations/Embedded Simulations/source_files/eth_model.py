"""Ethernet monitoring model: the DAQ listens to the ROBOT's network (PS section 2 / bonus B1).

The robot's compute modules talk over 10/100 Mbps Ethernet. The DAQ plugs into that
network and records the traffic, like it records the CAN buses:

  connection "mirror": the DAQ sits on a switch mirror (SPAN) port, so it sees all traffic.
  connection "node":   the DAQ is an ordinary switch port, so it only sees broadcast and
                       multicast frames (a normal switch does not forward other nodes'
                       unicast traffic to it).

Each received frame is cut to `snaplen_bytes` (keep the headers, like `tcpdump -s`),
optionally filtered, timestamped and sent to the laptop as a T_ETH packet.

The MAC raises one receive interrupt per batch of frames (interrupt coalescing), which
saves CPU but delays software timestamps; hardware (IEEE 1588) stamps taken by the MAC
are not affected.
"""
from __future__ import annotations

import numpy as np

from can_eth_cfg import packet_size

ETH_RECORD_HEADER = 2          # original frame length, stored before the captured bytes


def wire_time_s(frame_bytes: float, e: dict) -> float:
    """Time one frame occupies the wire (frame + preamble/SFD + inter-frame gap)."""
    return (frame_bytes + e["wire_overhead_bytes"]) * 8.0 / e["link_bps"]


def mix(e: dict) -> tuple[np.ndarray, np.ndarray]:
    m = e["traffic"]["frame_mix"]
    sizes = np.array([int(k) for k in m.keys()])
    shares = np.array(list(m.values()), dtype=float)
    return sizes, shares / shares.sum()


def frames_per_s(e: dict) -> float:
    """Frames per second on the monitored link at the configured load."""
    sizes, p = mix(e)
    mean_wire = float(sum(pi * wire_time_s(s, e) for s, pi in zip(sizes, p)))
    return e["traffic"]["load_pct"] / 100.0 / mean_wire


def visible_fraction(e: dict) -> float:
    """Share of frames the DAQ can see, then keeps after filtering."""
    see = 1.0 if e["connection"] == "mirror" else e["node_visible_pct"] / 100.0
    return see * e["capture"]["keep_pct"] / 100.0


def captured_bytes(frame_bytes, e: dict):
    return np.minimum(frame_bytes, e["capture"]["snaplen_bytes"])


def packet_bytes(frame_bytes, e: dict):
    """Size of the DAQ packet carrying one captured frame."""
    return packet_size(ETH_RECORD_HEADER + captured_bytes(frame_bytes, e))


def budget_Bps(e: dict) -> float:
    if not e.get("enabled", True):
        return 0.0
    sizes, p = mix(e)
    mean_pkt = float(sum(pi * packet_bytes(s, e) for s, pi in zip(sizes, p)))
    return frames_per_s(e) * visible_fraction(e) * mean_pkt


def generate_traffic(e: dict, duration_s: float, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Random robot-network traffic the DAQ actually captures: (end_of_frame_times, frame_bytes).

    Frames never overlap on the wire; idle gaps are random with a mean that gives the
    configured load. Frames the DAQ cannot see (node mode) or filters out are removed.
    """
    sizes, p = mix(e)
    load = max(min(e["traffic"]["load_pct"] / 100.0, 0.999), 1e-3)
    mean_wire = float(sum(pi * wire_time_s(s, e) for s, pi in zip(sizes, p)))
    idle_mean = mean_wire * (1.0 / load - 1.0)
    n_est = int(duration_s / mean_wire * load * 1.2) + 10
    fr = rng.choice(sizes, size=n_est, p=p)
    wires = (fr + e["wire_overhead_bytes"]) * 8.0 / e["link_bps"]
    idles = rng.exponential(idle_mean, n_est) if idle_mean > 0 else np.zeros(n_est)
    ends = np.cumsum(idles + wires)
    keep = (ends < duration_s) & (rng.random(n_est) < visible_fraction(e))
    return ends[keep], fr[keep]


def interrupt_batches(ends: np.ndarray, e: dict) -> list[tuple[float, int, int]]:
    """Group frames into receive interrupts: (fire_time, first_index, last_index_exclusive).

    The interrupt fires when `irq_batch_frames` frames are waiting, or `irq_timeout_us`
    after the first waiting frame, whichever comes first.
    """
    batch = max(int(e["irq_batch_frames"]), 1)
    timeout = e["irq_timeout_us"] * 1e-6
    out, i, n = [], 0, len(ends)
    while i < n:
        deadline = ends[i] + timeout
        j = min(i + batch, n)
        late = np.searchsorted(ends[i:j], deadline, side="right")   # frames before the timeout
        if late < j - i:                       # timeout comes first
            out.append((float(deadline), i, i + late))
            i += late
        else:                                  # batch fills first
            out.append((float(ends[j - 1]), i, j))
            i = j
    return out


def cpu_s(n_frames: int, n_irqs: int, e: dict) -> float:
    return n_frames * e["frame_cpu_us"] * 1e-6 + n_irqs * e["irq_cpu_us"] * 1e-6
