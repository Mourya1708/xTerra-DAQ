"""Load config.yaml and apply --set overrides (dotted.key=value)."""
import copy
import yaml


def load(path="psram_config.yaml", overrides=()):
    with open(path) as f:
        cfg = yaml.safe_load(f)
    for item in overrides:
        key, _, raw = item.partition("=")
        if not _:
            raise SystemExit(f"--set needs key=value, got '{item}'")
        node = cfg
        parts = key.split(".")
        for p in parts[:-1]:
            if p not in node:
                raise SystemExit(f"--set: unknown key '{key}'")
            node = node[p]
        if parts[-1] not in node:
            raise SystemExit(f"--set: unknown key '{key}'")
        node[parts[-1]] = yaml.safe_load(raw)
    return cfg


def with_changes(cfg, **dotted):
    """Copy of cfg with some values changed, keys given as 'a__b' for a.b."""
    c = copy.deepcopy(cfg)
    for k, v in dotted.items():
        node = c
        parts = k.split("__")
        for p in parts[:-1]:
            node = node[p]
        node[parts[-1]] = v
    return c
