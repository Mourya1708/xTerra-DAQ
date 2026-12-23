"""Load can_eth_config.yaml, apply --set overrides, and the packet size rule.

    python can_run.py --set can.timestamping=software
    python eth_run.py --set ethernet.traffic.load_pct=80 --set can.buses.0.load_pct=90
"""
import copy
import os

import yaml

HERE = os.path.dirname(os.path.abspath(__file__))                     # .../source_files
DEFAULT_CONFIG = os.path.join(HERE, "can_eth_config.yaml")
OUT_DIR = os.path.join(HERE, os.pardir, "output_plots")               # .../output_plots

# USB packet = 18-byte header (magic 2, type 1, flags 1, seq 4, time 8, len 2) + payload + CRC-32
PACKET_OVERHEAD = 18 + 4


def packet_size(payload_bytes):
    return PACKET_OVERHEAD + payload_bytes


def _set_path(cfg, dotted, value):
    """cfg['a']['b']['c'] = value for dotted='a.b.c' (list index allowed: can.buses.0.load_pct)."""
    keys = dotted.split(".")
    node = cfg
    for k in keys[:-1]:
        node = node[int(k)] if isinstance(node, list) else node[k]
    last = keys[-1]
    if isinstance(node, list):
        node[int(last)] = value
    else:
        if last not in node:
            raise KeyError(f"Unknown parameter '{dotted}' (check spelling in can_eth_config.yaml)")
        node[last] = value


def _coerce(x):
    """YAML reads '2.0e6' as text; turn such values into numbers."""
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


def load(path=None, overrides=()):
    with open(path or DEFAULT_CONFIG, "r", encoding="utf-8") as f:
        cfg = yaml.safe_load(f)
    for item in overrides:
        key, _, raw = item.partition("=")
        if not _:
            raise SystemExit(f"--set needs key=value, got '{item}'")
        _set_path(cfg, key.strip(), yaml.safe_load(raw))
    return _coerce(cfg)


def variant(cfg, **dotted_values):
    """Copy of cfg with some values changed: variant(cfg, **{'can.scenario': 'stress'})."""
    new = copy.deepcopy(cfg)
    for k, v in dotted_values.items():
        _set_path(new, k, v)
    return new
