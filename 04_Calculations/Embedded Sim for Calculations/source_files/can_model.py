"""CAN FD timing and traffic models.

Traffic is described by parameters (bit rates, bus load, payload mix), so no real
DBC file is needed.
"""
from __future__ import annotations

import numpy as np


def frame_bits(payload_bytes: int, stuffing: float) -> tuple[float, float]:
    """Approximate CAN FD frame length (11-bit ID, bit-rate switch on).

    Returns (bits at the arbitration rate, bits at the data rate).
    Arbitration phase: SOF, 11-bit ID, RRS, IDE, FDF, res, BRS        ~17 bits
    End of frame:      ACK slot + delimiters, EOF (7), IFS (3)        ~12 bits
    Data phase:        ESI, DLC (4), data, stuff count (4), CRC (17 or 21), CRC delimiter
    Stuffing is applied as an average factor. For exact worst-case figures in the
    report, count bits from ISO 11898-1.
    """
    crc = 17 if payload_bytes <= 16 else 21
    nominal = (17 + 12) * stuffing
    data = (1 + 4 + 8 * payload_bytes + 4 + crc + 1) * stuffing
    return nominal, data


def frame_time_s(payload_bytes: int, bus: dict, stuffing: float) -> float:
    nom, dat = frame_bits(payload_bytes, stuffing)
    return nom / bus["arb_bitrate"] + dat / bus["data_bitrate"]


def mix(bus: dict) -> tuple[np.ndarray, np.ndarray]:
    sizes = np.array([int(k) for k in bus["payload_mix"].keys()])
    shares = np.array(list(bus["payload_mix"].values()), dtype=float)
    return sizes, shares / shares.sum()


def mean_frame_time_s(bus: dict, stuffing: float) -> float:
    sizes, p = mix(bus)
    return float(sum(pi * frame_time_s(s, bus, stuffing) for s, pi in zip(sizes, p)))


def frames_per_s(bus: dict, stuffing: float) -> float:
    return bus["load_pct"] / 100.0 / mean_frame_time_s(bus, stuffing)


def generate_traffic(bus: dict, duration_s: float, stuffing: float,
                     rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """Random traffic at the configured load. Returns (end_of_frame_times, payload_sizes).

    Frames never overlap: each gap = preceding frame + random idle time, with the
    idle mean chosen so the long-run bus load equals load_pct.
    """
    sizes, p = mix(bus)
    load = max(min(bus["load_pct"] / 100.0, 0.999), 1e-3)
    idle_mean = mean_frame_time_s(bus, stuffing) * (1.0 / load - 1.0)
    n_est = int(duration_s * frames_per_s(bus, stuffing) * 1.2) + 10
    pay = rng.choice(sizes, size=n_est, p=p)
    durations = np.array([frame_time_s(s, bus, stuffing) for s in pay])
    idles = rng.exponential(idle_mean, n_est) if idle_mean > 0 else np.zeros(n_est)
    ends = np.cumsum(idles + durations)
    keep = ends < duration_s
    return ends[keep], pay[keep]


def health_traffic(bus_index: int, bus: dict, cfg: dict, duration_s: float,
                   rng: np.random.Generator) -> dict:
    """Request/reply health-check traffic on one bus (command mode).

    The DAQ asks each node `request_hz` times per second; the node answers after a
    random delay, unless it is the configured dead node and the time is past `at_s`.
    Arbitration collisions are ignored: at ~1-2 % bus load they are rare.
    Returns frame end times + payloads (everything on the bus, both directions) and,
    per request, (node, request_end, reply_end or nan, true_delay).
    """
    hc = cfg["can"]["health_check"]
    stuff = cfg["can"]["stuffing_factor"]
    t_req = frame_time_s(hc["request_payload"], bus, stuff)
    t_rep = frame_time_s(hc["reply_payload"], bus, stuff)
    period = 1.0 / hc["request_hz"]
    nodes = hc["nodes_per_bus"]
    dead = hc.get("dead_node") or {}
    ends, pays, log = [], [], []
    for node in range(nodes):
        phase = period * node / nodes                     # spread requests over the period
        for t0 in np.arange(phase, duration_s - period, period):
            req_end = t0 + t_req
            ends.append(req_end); pays.append(hc["request_payload"])
            is_dead = dead.get("bus") == bus_index and dead.get("node") == node and t0 >= dead.get("at_s", np.inf)
            if is_dead:
                log.append((node, req_end, np.nan, np.nan))
                continue
            delay = rng.uniform(*hc["reply_delay_ms"]) * 1e-3
            rep_end = req_end + delay + t_rep
            ends.append(rep_end); pays.append(hc["reply_payload"])
            log.append((node, req_end, rep_end, delay + t_rep))
    order = np.argsort(ends)
    return {"ends": np.array(ends)[order], "payloads": np.array(pays)[order],
            "log": np.array(log, dtype=float).reshape(-1, 4)}


def health_frames_per_s(cfg: dict) -> float:
    """Frames per second on ONE bus from the health check (request + reply)."""
    hc = cfg["can"]["health_check"]
    return 2 * hc["nodes_per_bus"] * hc["request_hz"]

