"""Average data rate of each packet stream (bytes per second), used by the buffering benchmark."""


def overhead(cfg):
    return cfg["packet"]["header_bytes"] + cfg["packet"]["crc_bytes"]


def vi_bytes_per_s(cfg):
    v = cfg["vi"]
    pkt = overhead(cfg) + v["channels"] * v["sample_bytes"] * v["block_samples"]
    return pkt * v["sample_rate_hz"] / v["block_samples"]


def can_frame_time_s(cfg, payload):
    c = cfg["can"]
    k = c["stuffing_factor"]
    crc = 17 if payload <= 16 else 21
    b_arb = (17 + 12) * k
    b_data = (1 + 4 + 8 * payload + 4 + crc + 1) * k
    return b_arb / c["arb_bitrate_bps"] + b_data / c["data_bitrate_bps"]


def can_frames(cfg):
    """List of (frames_per_s, payload_bytes) over both buses."""
    c = cfg["can"]
    out = []
    if c["scenario"] == "realistic":
        h = c["health_check"]
        per_dir = h["buses"] * h["nodes_per_bus"] * h["request_hz"]
        out += [(per_dir, h["request_payload_bytes"]), (per_dir, h["reply_payload_bytes"])]
    elif c["scenario"] == "stress":
        for bus in c["stress"]["buses"]:
            mean_t = sum(m["share_pct"] / 100 * can_frame_time_s(cfg, m["bytes"]) for m in bus["payload_mix"])
            fps = bus["load_pct"] / 100 / mean_t
            out += [(fps * m["share_pct"] / 100, m["bytes"]) for m in bus["payload_mix"]]
    else:
        raise SystemExit("can.scenario must be realistic or stress")
    return out


def can_bytes_per_s(cfg):
    extra = overhead(cfg) + cfg["can"]["packet_extra_bytes"]
    return sum(f * (extra + n) for f, n in can_frames(cfg))


def eth_frames_per_s(cfg):
    e = cfg["ethernet"]
    if not e["enabled"]:
        return 0.0
    mean_wire = sum(m["share_pct"] / 100 * (m["bytes"] + e["wire_overhead_bytes"]) for m in e["frame_mix"])
    seen = 1.0 if e["connection"] == "mirror" else e["node_visible_pct"] / 100
    return e["load_pct"] / 100 * e["link_bps"] / 8 / mean_wire * seen * e["keep_pct"] / 100


def eth_bytes_per_s(cfg):
    e = cfg["ethernet"]
    if not e["enabled"]:
        return 0.0
    cap = sum(m["share_pct"] / 100 * min(m["bytes"], e["snaplen_bytes"]) for m in e["frame_mix"])
    return eth_frames_per_s(cfg) * (overhead(cfg) + e["packet_extra_bytes"] + cap)


def temp_bytes_per_s(cfg):
    t = cfg["thermistor"]
    scan_s = t["frame_period_s"]
    return (overhead(cfg) + t["frame_bytes"]) / scan_s


def status_bytes_per_s(cfg):
    s = cfg["status"]
    return (overhead(cfg) + s["payload_bytes"]) / s["period_s"]


def all_rates(cfg):
    return {"vi": vi_bytes_per_s(cfg), "can": can_bytes_per_s(cfg), "eth": eth_bytes_per_s(cfg),
            "temp": temp_bytes_per_s(cfg), "status": status_bytes_per_s(cfg)}


def psram_bytes_per_s(cfg):
    p = cfg["psram_bus"]
    return p["clock_hz"] * 2 * p["lanes"] / 8 * p["efficiency_pct"] / 100


def usb_bytes_per_s(cfg):
    return cfg["usb"]["throughput_mb_per_s"] * 1e6
