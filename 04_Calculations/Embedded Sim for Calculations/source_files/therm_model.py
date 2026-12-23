"""Thermistor front end: the measurement chain the firmware runs, plus a board model.

Per channel and frame (firmware specification, "Measurement chain"):
  code     average of 1,280 conversions while the divider R1 -> node -> probe -> GNDA is excited
           from VREF+, so the ideal code is 4096 * q with q = R_T / (R1 + R_T)
  c'       c + delta(c), the board's 33-point linearity table (linear interpolation)
  q        a + b * c', straight-line fit through the bank's reference anchors
  R_T      R1[range] * q / (1 - q)
  range    next frame: LO -> HI above 5.4 k, HI -> LO below 3.6 k
"""
import numpy as np

T0 = 298.15


# ---------------------------------------------------------------- probe
def r_ntc(t_c, p):
    t = np.asarray(t_c, dtype=float) + 273.15
    return p["r25_ohm"] * np.exp(p["beta"] * (1.0 / t - 1.0 / T0))


def t_ntc(r, p):
    inv_t = 1.0 / T0 + np.log(np.asarray(r, dtype=float) / p["r25_ohm"]) / p["beta"]
    return 1.0 / inv_t - 273.15


def r1_nominal(cfg, rng_name):
    d = cfg["divider"]
    return (d["r1l_ohm"] if rng_name == "LO" else d["r1h_ohm"]) + d["switch_ohm"]


def auto_ranges(r, cfg):
    """Ranges auto-ranging can be in for a resistance (both inside the hysteresis band)."""
    a = cfg["autorange"]
    if r > a["up_ohm"]:
        return ["HI"]
    if r < a["down_ohm"]:
        return ["LO"]
    return ["LO", "HI"]


# ---------------------------------------------------------------- timing
def slot_timing(cfg):
    f, a = cfg["frame"], cfg["adc"]
    t_conv = (a["sample_cycles"] + a["conv_cycles"]) / a["clock_hz"]
    window = f["conversions"] * t_conv
    return {"t_conv_ns": t_conv * 1e9, "window_us": window * 1e6,
            "adc_end_us": f["settle_us"] + window * 1e6, "frame_ms": f["slots"] * f["slot_us"] / 1e3,
            "duty_pct": 100 * f["exc_off_us"] / (f["slots"] * f["slot_us"]),
            "max_sum": f["conversions"] * (2 ** a["bits"] - 1),
            "max_16sum": f["hw_oversampling"] * (2 ** a["bits"] - 1),
            "results_per_slot": f["conversions"] // f["hw_oversampling"]}


def settling_tau_s(r_source, r2, c1):
    """Excitation switches on at the slot edge; C1 charges through (R1 || R_T) + R2."""
    return (r_source + r2) * c1


def settle_residual_lsb(t_us, tau_s, bits=12):
    """Worst case: a full-scale step, residual after t."""
    return (2 ** bits) * np.exp(-np.asarray(t_us) * 1e-6 / tau_s)


def window_mean_residual_lsb(tau_s, start_us, end_us, bits=12):
    """Average residual over the conversion window (what ends up in the reading)."""
    s, e = start_us * 1e-6, end_us * 1e-6
    return (2 ** bits) * tau_s * (np.exp(-s / tau_s) - np.exp(-e / tau_s)) / (e - s)


# ---------------------------------------------------------------- noise
def sigma_t(t_c, cfg, rng_name):
    """1-sigma temperature noise of one reading (1,280 averaged conversions)."""
    p, a, f = cfg["probe"], cfg["adc"], cfg["frame"]
    r = r_ntc(t_c, p)
    r1 = r1_nominal(cfg, rng_name)
    sigma_q = a["noise_lsb_rms"] / np.sqrt(f["conversions"]) / 2 ** a["bits"]
    dq_dr = r1 / (r + r1) ** 2
    t_k = np.asarray(t_c) + 273.15
    dr_dt = r * p["beta"] / t_k ** 2
    return sigma_q / (dq_dr * dr_dt)


# ---------------------------------------------------------------- self-heating
def self_heating_c(t_c, cfg, rng_name):
    a, s = cfg["adc"], cfg["self_heating"]
    r = r_ntc(t_c, cfg["probe"])
    r1 = r1_nominal(cfg, rng_name)
    p_w = a["vref_v"] ** 2 * r / (r1 + r) ** 2 * s["duty"]
    return p_w / (s["delta_mw_per_c"] * 1e-3)


# ---------------------------------------------------------------- one board
class Board:
    """Random board: divider resistors, reference resistors and ADC transfer function."""

    def __init__(self, cfg, rng):
        self.cfg = cfg
        d, a = cfg["divider"], cfg["adc"]
        full = 2 ** a["bits"]
        u = lambda w, n=None: rng.uniform(-w, w, n)
        tol = d["tol_pct"] / 100
        self.r1 = {"LO": d["r1l_ohm"] * (1 + u(tol)) + d["switch_ohm"] + u(d["switch_tol_ohm"]),
                   "HI": d["r1h_ohm"] * (1 + u(tol)) + d["switch_ohm"] + u(d["switch_tol_ohm"])}
        refs = cfg["references"]["bank_a"]
        self.ref_nom = np.array(refs)
        self.ref_true = self.ref_nom * (1 + u(tol, len(refs)))
        self.ref_r1_true = d["r1l_ohm"] * (1 + u(tol, len(refs))) + d["switch_ohm"] + u(d["switch_tol_ohm"], len(refs))
        self.bow = u(a["inl_bow_lsb"])
        self.ripple = a["inl_ripple_lsb"]
        self.phase = rng.uniform(0, 2 * np.pi)
        self.offset = u(a["offset_lsb"])
        self.gain = u(a["gain_err_pct"] / 100)
        self.drift_off = u(a["drift_offset_lsb"])
        self.drift_gain = u(a["drift_gain_pct"] / 100)
        self.full = full
        m = d["meter_tol_pct"] / 100
        self.meas = {"LO": self.r1["LO"] * (1 + u(m)), "HI": self.r1["HI"] * (1 + u(m))}
        self.ref_r1_meas = self.ref_r1_true * (1 + u(m, len(refs)))
        self.rng, self.m = rng, m
        self.table = None

    def inl(self, c):
        x = np.asarray(c, dtype=float) / self.full
        period = self.cfg["adc"]["inl_ripple_period_codes"]
        return self.bow * np.sin(np.pi * x) + self.ripple * np.sin(2 * np.pi * np.asarray(c) / period + self.phase)

    def code(self, q, drifted=True):
        """Average code (noise averaged out) for a true divider ratio q."""
        ideal = np.asarray(q, dtype=float) * self.full
        off, g = self.offset, self.gain
        if drifted:
            off, g = off + self.drift_off, g + self.drift_gain
        return ideal * (1 + g) + off + self.inl(ideal)

    def build_table(self):
        """Commissioning sweep (specification 'Linearity sweep'): fixture resistors on a bank-A connector."""
        n = self.cfg["linearity_table_points"]
        c_ideal_target = np.linspace(0.5, self.full - 0.5, n)
        q_t = c_ideal_target / self.full
        r1_true = self.r1["LO"]
        r_fix = r1_true * q_t / (1 - q_t)                              # resistor that gives that code
        r_fix_meas = r_fix * (1 + self.rng.uniform(-self.m, self.m, n))  # value typed in from the meter
        measured = self.code(r_fix / (r_fix + r1_true), drifted=False)
        ideal = self.full * r_fix_meas / (r_fix_meas + self.meas["LO"])
        self.table = (measured, ideal - measured)

    def corrected(self, c):
        xs, delta = self.table
        return np.asarray(c) + np.interp(c, xs, delta)

    def fit(self, measured_r1):
        """Straight line q = a + b c' through the bank's reference anchors (least squares)."""
        q_true = self.ref_true / (self.ref_true + self.ref_r1_true)
        c_ref = self.corrected(self.code(q_true))
        r1_used = self.ref_r1_meas if measured_r1 else np.full(len(self.ref_nom), 2005.0)
        q_anchor = self.ref_nom / (self.ref_nom + r1_used)
        b, a = np.polyfit(c_ref, q_anchor, 1)
        resid_lsb = (q_anchor - (a + b * c_ref)) / b
        return a, b, float(np.abs(resid_lsb).max())

    def read(self, r_true, rng_name, mode):
        """Resistance the firmware reports. mode: 'raw' | 'chain' | 'chain_measured'."""
        q = r_true / (r_true + self.r1[rng_name])
        c = self.code(q)
        if mode == "raw":
            qm = c / self.full
            r1 = r1_nominal(self.cfg, rng_name)
        else:
            measured = mode == "chain_measured"
            a, b, _ = self.fit(measured)
            qm = a + b * self.corrected(c)
            r1 = self.meas[rng_name] if measured else r1_nominal(self.cfg, rng_name)
        return r1 * qm / (1 - qm)
