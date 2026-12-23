"""Time-step model of the data path with a shared PSRAM bus.

    sources -> on-chip ring (SRAM) -> PSRAM (optional) -> USB -> laptop queue -> laptop app

* Buffers are tracked as bytes per stream (vi, can, eth, temp, status).
* First-in-first-out between stages: once PSRAM holds data, USB reads only
  from it and new data also passes through it.
* PSRAM has one bus shared by writes (ring -> PSRAM) and reads (PSRAM -> USB);
  writes get priority so the ring never overflows during catch-up.
* Laptop [Doc]: during a USB controller gap nothing moves; during an app stall
  the controller keeps filling the laptop's queued reads (Q bytes) until full;
  otherwise USB runs at full rate and the app empties the queue at app_read.
* Overflow [Doc]: shed Ethernet before whole V/I blocks. Protect CAN, temperature and status.
"""
from collections import deque

import numpy as np

import psram_rates as R

CH = ("vi", "can", "eth", "temp", "status")
PROTECTED = ("can", "temp", "status")


def schedules(cfg, n, dt, rng, long_stall_ms=None):
    """Two boolean arrays: app_on (app reading) and link_on (no controller gap)."""
    app_on = np.ones(n, dtype=bool)
    link_on = np.ones(n, dtype=bool)
    u = cfg["usb"]
    t_end = n * dt

    def block(arr, t0, length_s):
        i0, i1 = int(t0 / dt), int(np.ceil((t0 + length_s) / dt))
        arr[max(i0, 0):min(i1, n)] = False

    t = 1.0
    while t < t_end:
        block(app_on, t, rng.uniform(*u["stall_ms"]) / 1e3)
        t += u["stall_every_s"]
    t = rng.exponential(u["gap_every_ms"] / 1e3)
    while t < t_end:
        block(link_on, t, rng.uniform(*u["gap_ms"]) / 1e3)
        t += rng.exponential(u["gap_every_ms"] / 1e3)
    ls = u["long_stall_ms"] if long_stall_ms is None else long_stall_ms
    if ls and ls > 0:
        block(app_on, u["long_stall_at_s"], ls / 1e3)
    return app_on, link_on


def _take(store, amount):
    tot = sum(store.values())
    if tot <= 0 or amount <= 0:
        return 0.0
    f = min(amount / tot, 1.0)
    for c in store:
        store[c] -= store[c] * f
    return f * tot


def _move(src, dst, amount):
    tot = sum(src.values())
    if tot <= 0 or amount <= 0:
        return 0.0
    f = min(amount / tot, 1.0)
    for c in src:
        m = src[c] * f
        src[c] -= m
        dst[c] += m
    return f * tot


def run(cfg, case, long_stall_ms=None, duration_s=None, record_every_ms=1.0):
    rng = np.random.default_rng(cfg["sim"]["seed"])
    dt = cfg["sim"]["step_us"] * 1e-6
    T = duration_s if duration_s is not None else cfg["sim"]["duration_s"]
    n = int(round(T / dt))

    rate = R.all_rates(cfg)
    in_step = {c: rate[c] * dt for c in CH}
    usb_step = R.usb_bytes_per_s(cfg) * dt
    app_step = cfg["usb"]["app_read_mb_per_s"] * 1e6 * dt
    ps_step = R.psram_bytes_per_s(cfg) * dt
    ring_cap = case["ring_bytes"]
    ps_cap = case["psram_bytes"]
    Q = case["host_queue_bytes"]
    use_ps = ps_cap > 0
    spill_at = ring_cap * cfg["spill_threshold_pct"] / 100
    order = cfg["drop_order"]

    reserve = min(ring_cap, cfg["event_reserve_bytes"])
    samples = cfg["vi"]["block_samples"]
    block_bytes = R.overhead(cfg) + samples * cfg["vi"]["channels"] * cfg["vi"]["sample_bytes"]
    blocks_per_step = cfg["vi"]["sample_rate_hz"] * dt / samples
    complete = 0
    vi_ring = deque()  # [first sample index, bytes still in SRAM], oldest first
    missing = []
    app_on, link_on = schedules(cfg, n, dt, rng, long_stall_ms)

    ring = {c: 0.0 for c in CH}
    ps = {c: 0.0 for c in CH}
    lost = {c: 0.0 for c in CH}
    produced = {c: 0.0 for c in CH}
    q = 0.0
    max_ring = max_ps = max_q = 0.0
    ps_busy = 0
    every = max(1, int(round(record_every_ms * 1e-3 / dt)))
    tr = {k: [] for k in ("t_s", "board_bytes", "ring_pct", "psram_bytes", "queue_bytes",
                          "lost_vi_bytes", "lost_can_bytes", "app_on", "link_on")}

    for k in range(n):
        vi_before = ring["vi"]
        budget = ps_step if use_ps else 0.0
        # 1) ring -> PSRAM (writes first on the PSRAM bus)
        if use_ps:
            r_tot = sum(ring.values())
            if r_tot > 0 and (sum(ps.values()) > 1e-9 or r_tot > spill_at):
                budget -= _move(ring, ps, min(r_tot, budget, ps_cap - sum(ps.values())))
        # 2) how much USB may carry this step [Doc]
        if not link_on[k]:
            cap = 0.0
        elif not app_on[k]:
            cap = min(usb_step, max(Q - q, 0.0))
        else:
            cap = usb_step
        sent = 0.0
        if use_ps and cap > 0:
            r1 = _take(ps, min(cap, budget))
            budget -= r1
            cap -= r1
            sent += r1
        if cap > 0 and sum(ps.values()) < 1e-9:
            sent += _take(ring, cap)
        if use_ps and budget < ps_step - 1e-9:
            ps_busy += 1
        # laptop queue
        if link_on[k] and not app_on[k]:
            q += sent
        else:
            q = max(q + sent - (app_step if app_on[k] else 0.0), 0.0) if Q > 0 else 0.0
        # 3) new data, overflow rule
        transferred = vi_before - ring["vi"]
        while transferred > 1e-7 and vi_ring:
            head = vi_ring[0]
            moved = min(head[1], transferred)
            head[1] -= moved
            transferred -= moved
            if head[1] < 1e-7:
                vi_ring.popleft()
        ready = int((k + 1) * blocks_per_step + 1e-12)
        new_vi = (ready - complete) * block_bytes
        other = in_step["eth"] + in_step["temp"]
        critical = ring["can"] + ring["status"] + in_step["can"] + in_step["status"]
        if ring["vi"] + ring["eth"] + ring["temp"] + other + new_vi + max(reserve, critical) <= ring_cap:
            for c in CH:
                add = new_vi if c == "vi" else in_step[c]
                ring[c] += add
                produced[c] += add
            for index in range(complete, ready):
                vi_ring.append([index * samples, block_bytes])
        else:
            # Admit protected traffic first and lowest-priority optional traffic last.
            for c in ("status", "can", "temp", *reversed(order)):
                count = ready - complete if c == "vi" else 1
                for j in range(count):
                    need = block_bytes if c == "vi" else in_step[c]
                    produced[c] += need
                    free = ring_cap - sum(ring.values())
                    if c not in ("can", "status"):
                        free -= max(0, reserve - ring["can"] - ring["status"])
                    first = (complete + j) * samples
                    if free < need:
                        victims = order if c in PROTECTED else order[:order.index(c)]
                        for victim in victims:
                            if victim == "eth":
                                shed = min(ring["eth"], need - free)
                                ring["eth"] -= shed
                                lost["eth"] += shed
                                free += shed
                            else:
                                while free < need and vi_ring and vi_ring[-1][1] == block_bytes:
                                    start, _ = vi_ring.pop()
                                    missing.append((start, start + samples - 1))
                                    ring["vi"] -= block_bytes
                                    lost["vi"] += block_bytes
                                    free += block_bytes
                            if free >= need:
                                break
                    accepted = min(need, max(0, free))
                    if c == "vi":
                        if accepted < need:
                            accepted = 0
                            missing.append((first, first + samples - 1))
                        else:
                            vi_ring.append([first, block_bytes])
                    ring[c] += accepted
                    lost[c] += need - accepted
        complete = ready
        r_tot, p_tot = sum(ring.values()), sum(ps.values())
        max_ring, max_ps, max_q = max(max_ring, r_tot), max(max_ps, p_tot), max(max_q, q)
        if k % every == 0:
            tr["t_s"].append(k * dt)
            tr["board_bytes"].append(r_tot + p_tot)
            tr["ring_pct"].append(100 * r_tot / ring_cap)
            tr["psram_bytes"].append(p_tot)
            tr["queue_bytes"].append(q)
            tr["lost_vi_bytes"].append(lost["vi"])
            tr["lost_can_bytes"].append(lost["can"])
            tr["app_on"].append(bool(app_on[k]))
            tr["link_on"].append(bool(link_on[k]))

    return {
        "case": case["name"], "duration_s": T,
        "rates_bytes_per_s": rate,
        "missing_vi_sample_ranges_inclusive": sorted(missing),
        "produced_bytes": produced, "lost_bytes": lost,
        "lost_pct": {c: (100 * lost[c] / produced[c] if produced[c] else 0.0) for c in CH},
        "max_ring_pct": 100 * max_ring / ring_cap,
        "max_psram_bytes": max_ps,
        "max_psram_pct": 100 * max_ps / ps_cap if ps_cap else 0.0,
        "max_queue_bytes": max_q,
        "psram_busy_pct": 100 * ps_busy / n,
        "trace": {k: np.array(v) for k, v in tr.items()},
    }
