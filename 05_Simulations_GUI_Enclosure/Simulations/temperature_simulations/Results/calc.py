#!/usr/bin/env python3
import math

# Constants
K0 = 273.15
VREF = 3.3
NBITS = 12
FS = 1 << NBITS
LSB = VREF / FS
F_ADC = 64e6
SMP_CYC = 12.5
CONV_CYC = 12.5
OVS_RATIO = 16
T_SLOT = 625e-6
T_SETTLE = 100e-6
T_ACQ = 500e-6
T_EXC = 600e-6
N_SLOTS = 16
DS_SNR = 70.0
DS_THD = -70.0
SIG_1 = 0.458
PP_K = 6.6

R_ON_EXC = 5.0
R1L_NOM = 2000.0
R1H_NOM = 10000.0
R1L = R1L_NOM + R_ON_EXC
R1H = R1H_NOM + R_ON_EXC
R1H_OPT20K = 20000.0 + R_ON_EXC
R2 = 4700.0
R2_PREV1 = 1000.0
C1 = 470e-12
C_DON = 65e-12
C_TOT = C1 + C_DON
LSB_SETTLE = 0.05
C_RES = 1e-9
C_ADC = 3e-12

I_LEAK_1108 = 0.5e-9
I_LEAK_1208 = 500e-9
V_OPAMP = 5.0
V_CROSS_OFF = 1.4
V_FAULT = 12.0
V_CLAMP = 5.5
FB_Z_100M = 600.0
C_BULK_5VA = 10e-6
R_DAMP = 1.0

R25 = 10e3
B_REF = 3950.0
DELTA = 0.9e-3
DELTA_ERR = 0.30
TAU_PROBE = 10.0
R_SW_LO = 3600.0
R_SW_HI = 5400.0

TOL_R1 = 0.001
ADC_RESID = 0.39
R_CABLE = 0.34
CABLE_RES = 0.10
MODEL_ERR = 0.016
ERR_LIMIT = 0.40
B_MIN = 3000.0
B_MAX = 4500.0
T_MIN = -20.0
T_MAX = 200.0
Q_OPEN = 0.998
R_SHORT_ABS = 25.0
PWM_AMP = 2.0e-3
PWM_F = 20e3
HUM_FIELD = (0.2e-3, 0.1e-3)
HUM_STRESS = (1.0e-3, 0.5e-3)

V5 = 5.0
V3 = 3.3
I_OPAMP = (538e-6, 750e-6)
I_1108 = (0.008e-6, 1e-6)
I_1208 = (0.02e-6, 2.7e-6)
I_LDO_Q = (25e-6, 33e-6)
I_HC238_25 = 8e-6
I_HC238_85 = 80e-6
I_1G18 = 10e-6
I_EE_SB = 1e-6
I_EE_WRITE = 3e-3

N_CH = 25
EEPROM_SIZE = 4096
REC_BYTES = 1776
COST_ARC = 1814.0
COST_PREV1 = 1732.0
COST_PREV3 = 4786.0


# Helpers
def show(label, value, unit=""):
    suffix = f" {unit}" if unit else ""
    print(f"  {label:<42} = {value:.5g}{suffix}")


def r_beta(t_c, r25=R25, b=B_REF):
    return r25 * math.exp(b * (1.0 / (t_c + K0) - 1.0 / (25.0 + K0)))


def t_from_r_beta(r_ohm, r25=R25, b=B_REF):
    inv_t = 1.0 / (25.0 + K0) + math.log(r_ohm / r25) / b
    return 1.0 / inv_t - K0


def pick_r1(r_t):
    return R1H if r_t > math.sqrt(R1L * R1H) else R1L


def q_ratio(r_t, r1):
    return r_t / (r_t + r1)


def sensitivity(t_c, r25=R25, b=B_REF, r1=None):
    rt = r_beta(t_c, r25, b)
    r1_use = pick_r1(rt) if r1 is None else r1
    q = q_ratio(rt, r1_use)
    return FS * q * (1.0 - q) * b / ((t_c + K0) ** 2)


def dT_from_rel_dR(t_c, rel_dR, b=B_REF):
    return ((t_c + K0) ** 2 / b) * rel_dR


def self_heating_rise(t_c, duty, r1=None, r25=R25, b=B_REF):
    rt = r_beta(t_c, r25, b)
    r1_use = pick_r1(rt) if r1 is None else r1
    p_avg = (VREF ** 2 * rt / ((r1_use + rt) ** 2)) * duty
    return p_avg / DELTA


def solve_geom_bisect(fn, lo, hi, iters=120):
    for _ in range(iters):
        mid = math.sqrt(lo * hi)
        if fn(mid) > 0:
            hi = mid
        else:
            lo = mid
    return math.sqrt(lo * hi)


# 1. Timing, sampling, oversampling and duty cycle
print("\n1. Timing, sampling, oversampling and duty cycle")
t_conv = (SMP_CYC + CONV_CYC) / F_ADC
f_samp = 1.0 / t_conv
n_avg = round(T_ACQ / t_conv)
n_words = n_avg // OVS_RATIO
t_margin = T_SLOT - (T_SETTLE + T_ACQ)
t_frame = N_SLOTS * T_SLOT
f_scan = 1.0 / t_frame
duty = T_EXC / t_frame

show("Single ADC conversion time", t_conv * 1e9, "ns")
show("ADC sample rate", f_samp / 1e6, "MS/s")
show("Conversions per 500 us window", n_avg, "conv")
show("DMA words per slot", n_words, "words")
show("Slot margin", t_margin * 1e6, "us")
show("Frame period", t_frame * 1e3, "ms")
show("Channel scan rate", f_scan, "Hz")
show("Excitation duty cycle", duty * 100.0, "%")


# 2. Ratiometric transfer, probe curve and reference anchors
print("\n2. Ratiometric transfer, probe curve and reference anchors")
r_neg20 = r_beta(-20.0)
r_pos200 = r_beta(200.0)

show("1 LSB voltage", LSB * 1e6, "uV")
show("Effective R1L", R1L, "Ohm")
show("Effective R1H", R1H, "Ohm")
show("10 kOhm B3950 at -20 degC", r_neg20 / 1e3, "kOhm")
show("10 kOhm B3950 at 200 degC", r_pos200, "Ohm")

for name, r_ref in [("63.4 Ohm", 63.4), ("698 Ohm", 698.0), ("3.24 kOhm", 3240.0), ("93.1 kOhm", 93100.0)]:
    q_a = q_ratio(r_ref, R1L)
    show(f"Anchor {name} ratio q", q_a)
    show(f"Anchor {name} code", round(FS * q_a), "code")
    show(f"Anchor {name} voltage", VREF * q_a, "V")


# 3. Sensitivity, auto-ranging and supported R25 range
print("\n3. Sensitivity, auto-ranging and supported R25 range")
s_m20 = sensitivity(-20.0)
s_25 = sensitivity(25.0)
s_100 = sensitivity(100.0)
s_200 = sensitivity(200.0)
r_cross = math.sqrt(R1L_NOM * R1H_NOM)
t_rise_sw = t_from_r_beta(R_SW_LO)
t_fall_sw = t_from_r_beta(R_SW_HI)

s_min = 0.5 / ERR_LIMIT
win_dual = {}
win_single = {}
for b_val in (B_MIN, B_MAX):
    lo_d = solve_geom_bisect(lambda x: sensitivity(T_MAX, x, b_val, R1L) - s_min, 1e3, 1e5)
    hi_d = solve_geom_bisect(lambda x: s_min - sensitivity(T_MIN, x, b_val, R1H), 1e4, 1e7)
    hi_s = solve_geom_bisect(lambda x: s_min - sensitivity(T_MIN, x, b_val, R1L), 1e3, 1e6)
    win_dual[b_val] = (lo_d, hi_d)
    win_single[b_val] = (lo_d, hi_s)

r25_lo = max(v[0] for v in win_dual.values())
r25_hi_dual = min(v[1] for v in win_dual.values())
r25_hi_single = min(v[1] for v in win_single.values())

show("Sensitivity at -20 degC", s_m20, "codes/degC")
show("Sensitivity at 25 degC", s_25, "codes/degC")
show("Sensitivity at 100 degC", s_100, "codes/degC")
show("Sensitivity at 200 degC", s_200, "codes/degC")
show("Equal-sensitivity crossover", r_cross / 1e3, "kOhm")
show("Rising switch R1H->R1L (3.6 kOhm)", t_rise_sw, "degC")
show("Falling switch R1L->R1H (5.4 kOhm)", t_fall_sw, "degC")
show("Min supported R25", r25_lo / 1e3, "kOhm")
show("Max supported R25 dual-range", r25_hi_dual / 1e3, "kOhm")
show("Max supported R25 single R1L", r25_hi_single / 1e3, "kOhm")
show("Auto-range R25 span extension", r25_hi_dual / r25_hi_single, "x")


# 4. RC settling and anti-alias poles
print("\n4. RC settling and anti-alias poles")
n_tau = math.log(FS / LSB_SETTLE)
tau_lo = (R1L + R2) * C_TOT
tau_hi = (R1H + R2) * C_TOT
tau_20k = (R1H_OPT20K + R2) * C_TOT
ts_lo = n_tau * tau_lo
ts_hi = n_tau * tau_hi
ts_20k = n_tau * tau_20k
fc_lo = 1.0 / (2.0 * math.pi * tau_lo)
fc_hi = 1.0 / (2.0 * math.pi * tau_hi)

show("Total node capacitance", C_TOT * 1e12, "pF")
show("Settling multiplier", n_tau, "tau")
show("R1L time constant", tau_lo * 1e6, "us")
show("R1H time constant", tau_hi * 1e6, "us")
show("R1L settling time", ts_lo * 1e6, "us")
show("R1H settling time", ts_hi * 1e6, "us")
show("20 kOhm option settling time", ts_20k * 1e6, "us")
show("R1L -3 dB pole frequency", fc_lo / 1e3, "kHz")
show("R1H -3 dB pole frequency", fc_hi / 1e3, "kHz")


# 5. Self-heating thermal budget
print("\n5. Self-heating thermal budget")
p_pk = VREF ** 2 / (4.0 * R1L)
dt_cont = p_pk / DELTA
dt_pulse = dt_cont * duty
dt_res = dt_pulse * DELTA_ERR

show("Peak excited power (R_T = R1L)", p_pk * 1e3, "mW")
show("Continuous-excitation rise", dt_cont, "degC")
show("Pulsed heating reduction", 1.0 / duty, "x")
show("Peak pulsed rise (6.0% duty)", dt_pulse, "degC")
show("Residual after P/delta (30% err)", dt_res, "degC")


# 6. Protection, leakage, buffer and ferrite damping
print("\n6. Protection, leakage, buffer and ferrite damping")
r_src_max = R1H_NOM + R2
v_leak_1108 = I_LEAK_1108 * r_src_max
v_leak_1208 = I_LEAK_1208 * r_src_max
s_100k_m20 = sensitivity(-20.0, r25=100e3, b=B_REF, r1=R1H)
dt_leak_1108 = (v_leak_1108 / LSB) / s_100k_m20
dt_leak_1208 = (v_leak_1208 / LSB) / s_100k_m20

v_cross_5v = V_OPAMP - V_CROSS_OFF
v_5va_min = VREF + V_CROSS_OFF
cap_ratio = C_RES / C_ADC
i_fault_4k7 = (V_FAULT - V_CLAMP) / R2
i_fault_1k = (V_FAULT - V_CLAMP) / R2_PREV1
i_fault_r1l = (V_FAULT - V_CLAMP) / R1L
l_fb = FB_Z_100M / (2.0 * math.pi * 100e6)
q_fb = math.sqrt(l_fb / C_BULK_5VA) / R_DAMP

show("TMUX1108 leakage error", v_leak_1108 * 1e6, "uV")
show("TMUX1208 leakage error", v_leak_1208 * 1e3, "mV")
show("TMUX1108 temp error (-20 degC, 100k)", dt_leak_1108, "degC")
show("TMUX1208 temp error (-20 degC, 100k)", dt_leak_1208, "degC")
show("TLV9062 crossover on 5V_A", v_cross_5v, "V")
show("Minimum 5V_A rail", v_5va_min, "V")
show("Charge reservoir ratio", cap_ratio, "x")
show("12 V fault current into mux (4.7k)", i_fault_4k7 * 1e3, "mA")
show("12 V fault current Prev_1 (1.0k)", i_fault_1k * 1e3, "mA")
show("12 V fault current into R1L", i_fault_r1l * 1e3, "mA")
show("FB101 + 10 uF + 1 Ohm damping Q", q_fb)


# 7. Noise, SNR, SINAD, ENOB and resolution
print("\n7. Noise, SNR, SINAD, ENOB and resolution")
avg_gain_db = 20.0 * math.log10(math.sqrt(n_avg))
sig_avg = SIG_1 / math.sqrt(n_avg)
res_pp_200 = PP_K * sig_avg / s_200
sinad_ds_calc = -10.0 * math.log10(10.0 ** (-DS_SNR / 10.0) + 10.0 ** (DS_THD / 10.0))
enob_ds_calc = (sinad_ds_calc - 1.76) / 6.02
snr_avg = DS_SNR + avg_gain_db
enob_avg = (snr_avg - 1.76) / 6.02

show("1,280-sample noise reduction", avg_gain_db, "dB")
show("Averaged ADC noise", sig_avg, "LSB rms")
show("White-noise p-p resolution at 200 degC", res_pp_200, "degC")
show("Datasheet SINAD", sinad_ds_calc, "dB")
show("Datasheet ENOB", enob_ds_calc, "bits")
show("Averaged noise-only SNR", snr_avg, "dB")
show("Averaged resolution ENOB", enob_avg, "bits")


# 8. Motor PWM rejection and mains hum sensitivity
print("\n8. Motor PWM rejection and mains hum sensitivity")
env_4k_sinc = -20.0 * math.log10(1.0 / (math.pi * 4e3 * T_ACQ))
env_20k_sinc = -20.0 * math.log10(1.0 / (math.pi * PWM_F * T_ACQ))
rc_20k_db = -20.0 * math.log10(1.0 / math.sqrt(1.0 + (PWM_F / fc_lo) ** 2))
env_20k_tot = env_20k_sinc + rc_20k_db
pwm_2mv_lsb = (PWM_AMP * 10.0 ** (-env_20k_tot / 20.0)) / LSB

hum_field_lsb = sum(HUM_FIELD) / LSB
hum_field_200 = hum_field_lsb / s_200
hum_stress_lsb = sum(HUM_STRESS) / LSB
hum_stress_200 = hum_stress_lsb / s_200
hum_stress_100 = hum_stress_lsb / s_100

show("Async PWM attenuation at 4 kHz (sinc)", env_4k_sinc, "dB")
show("Async PWM attenuation at 20 kHz (sinc)", env_20k_sinc, "dB")
show("Async PWM attenuation at 20 kHz (+RC)", env_20k_tot, "dB")
show("2 mV at 20 kHz residual", pwm_2mv_lsb, "LSB")
show("Field hum (0.3 mV) at 200 degC", hum_field_200, "degC")
show("Stress hum (1.5 mV) at 200 degC", hum_stress_200, "degC")
show("Stress hum (1.5 mV) at 100 degC", hum_stress_100, "degC")


# 9. Static error budget
print("\n9. Static error budget (10 kOhm / B3950, degC)")
temps = (25.0, 100.0, 200.0)
budget_rows = [
    ("R1 tolerance (0.1%)",           [dT_from_rel_dR(t, TOL_R1) for t in temps]),
    ("ADC residual (0.39 LSB)",       [ADC_RESID / sensitivity(t) for t in temps]),
    ("Noise (3 sigma)",               [3.0 * sig_avg / sensitivity(t) for t in temps]),
    ("Self-heating residual (30%)",   [self_heating_rise(t, duty) * DELTA_ERR for t in temps]),
    ("Cable residual (10% of 0.34R)", [dT_from_rel_dR(t, CABLE_RES * R_CABLE / r_beta(t)) for t in temps]),
    ("Probe model (S-H + table)",     [MODEL_ERR for _ in temps]),
]
print(f"  {'Source':<34} {'25 degC':>9} {'100 degC':>9} {'200 degC':>9}")
for name, vals in budget_rows:
    print(f"  {name:<34} {vals[0]:>9.3f} {vals[1]:>9.3f} {vals[2]:>9.3f}")

lin_sum = [sum(row[1][i] for row in budget_rows) for i in range(3)]
rss_sum = [math.sqrt(sum(row[1][i] ** 2 for row in budget_rows)) for i in range(3)]
print(f"  {'Linear sum':<34} {lin_sum[0]:>9.3f} {lin_sum[1]:>9.3f} {lin_sum[2]:>9.3f}")
print(f"  {'RSS':<34} {rss_sum[0]:>9.3f} {rss_sum[1]:>9.3f} {rss_sum[2]:>9.3f}")


# 10. Fault thresholds and transient physics
print("\n10. Fault thresholds and transient physics")
r_small_200 = r_beta(200.0, r25=8.4e3, b=B_MAX)
short_thr_small = min(R_SHORT_ABS, 0.5 * r_small_200)
short_thr_ref = min(R_SHORT_ABS, 0.5 * r_pos200)
r_open_trip = R1H * Q_OPEN / (1.0 - Q_OPEN)
code_open_trip = round(FS * Q_OPEN)
r_cold_max = r_beta(-20.0, r25=155e3, b=B_MAX)
q_cold_max = q_ratio(r_cold_max, R1H)
code_cold_max = round(FS * q_cold_max)
margin_open_codes = code_open_trip - code_cold_max

lag_fast = 5.0 * TAU_PROBE
t_step_settle = TAU_PROBE * math.log(220.0 / 0.4)

vref_min_sim = 3.26637
v_stale_ideal = vref_min_sim * 81.0 / (81.0 + R1H)
v_stale_with_vos = v_stale_ideal + 1.6e-3
r_stale_raw = R1H * (v_stale_with_vos / vref_min_sim) / (1.0 - v_stale_with_vos / vref_min_sim)
dt_stale_raw = t_from_r_beta(r_stale_raw) - t_from_r_beta(81.0)

show("SHORT threshold (10 kOhm / B3950)", short_thr_ref, "Ohm")
show("SHORT threshold (8.4 kOhm / B4500)", short_thr_small, "Ohm")
show("OPEN trip resistance on R1H", r_open_trip / 1e6, "MOhm")
show("OPEN trip code", code_open_trip, "code")
show("Coldest valid probe q (155k / B4500)", q_cold_max)
show("OPEN margin above coldest probe", margin_open_codes, "codes")
show("5 degC/s ramp thermal lag", lag_fast, "degC")
show("220 degC step settling to 0.4 degC", t_step_settle, "s")
show("Stale-range V_ADC (81 Ohm + 1.6 mV)", v_stale_with_vos * 1e3, "mV")
show("Stale-range uncancelled Vos shift", dt_stale_raw, "degC")


# 11. Power budget, memory, CAN FD payload and cost
print("\n11. Power budget, memory, CAN FD payload and cost")
i_step_dual = 2.0 * VREF / R1L
i_ex_typ = 2.0 * VREF / (R1H + R25)
i_ex_max = i_step_dual

p_op_t, p_op_m = V5 * 2 * I_OPAMP[0], V5 * 2 * I_OPAMP[1]
p_mx_t = V5 * (4 * I_1108[0] + 8 * I_1208[0])
p_mx_m = V5 * (4 * I_1108[1] + 8 * I_1208[1])
p_ex_t, p_ex_m = VREF * i_ex_typ, VREF * i_ex_max
p_ldo_t, p_ldo_m = (V5 - VREF) * i_ex_typ, (V5 - VREF) * i_ex_max
p_iq_t, p_iq_m = V5 * I_LDO_Q[0], V5 * I_LDO_Q[1]

p_ana_typ = (p_op_t + p_mx_t + p_ex_t + p_ldo_t + p_iq_t) * 1e3
p_ana_max = (p_op_m + p_mx_m + p_ex_m + p_ldo_m + p_iq_m) * 1e3
p_log_25 = V3 * (2 * I_HC238_25 + I_1G18 + I_EE_SB) * 1e3
p_log_85 = V3 * (2 * I_HC238_85 + I_1G18 + I_EE_SB) * 1e3
p_tot_25 = p_ana_max + p_log_25
p_tot_85 = p_ana_max + p_log_85
p_ee_wr = V3 * I_EE_WRITE * 1e3

eeprom_used = 2 * REC_BYTES
can_bytes = N_CH * 2 + math.ceil(N_CH / 2) + 1
cost_per_ch = COST_ARC / N_CH
cost_delta_p1 = COST_ARC - COST_PREV1
cost_ratio_p3 = (COST_ARC / COST_PREV3) * 100.0

show("Dual-bank excitation step on 3V3_A", i_step_dual * 1e3, "mA")
show("Total steady power (typical)", p_ana_typ, "mW")
show("Total steady power (max at 25 degC)", p_tot_25, "mW")
show("Total steady power (max at 85 degC)", p_tot_85, "mW")
show("EEPROM active SAVE burst power", p_ee_wr, "mW")
show("EEPROM used (2 copies)", eeprom_used, "B")
show("EEPROM capacity", EEPROM_SIZE, "B")
show("CAN FD frame payload", can_bytes, "B")
show("Board cost per channel", cost_per_ch, "INR")
show("Cost delta vs Prev_1", cost_delta_p1, "INR")
show("Board cost share vs Prev_3", cost_ratio_p3, "%")