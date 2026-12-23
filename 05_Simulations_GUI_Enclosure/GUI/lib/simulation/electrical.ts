/**
 * Electrical plant model of the robot's main power path.
 *
 * A 1 kHz "control history" holds slow state (load current, open-circuit
 * voltage, internal resistance, ripple amplitude). Fast content — PWM ripple,
 * fast transients, switching ringing, EMI and noise — is synthesised
 * analytically as a pure function of time, so any sample can be regenerated
 * at any sample rate (200 kSPS stream, 2 MSPS high-res windows, backlog replay).
 *
 *   I(t) = I_base(t) + Σ transients(t) + ripple(t) [+ HF content] + noise
 *   V(t) = V_oc(t) − R_int(t) · I_lf(t) + noise [+ HF content]
 *
 * Power is NOT synthesised here: it is always derived as V × I downstream.
 */
import { hashGauss } from "./rng";

export const CTRL_RATE_HZ = 1000;
const CTRL_LEN = 1 << 15; // 32.8 s of history
const CTRL_MASK = CTRL_LEN - 1;

export const PWM_RIPPLE_HZ = 20_000;
const EMI_TONE_HZ = 300_000; // auxiliary DC-DC converter interference (HF only)
const RING_HZ = 650_000; // switching-edge ringing (HF only)
const RING_TAU_US = 1.8;

export interface Transient {
  t0Us: number;
  peakA: number;
  tauRiseUs: number;
  tauDecayUs: number;
}

export interface SynthOptions {
  /** Include content above 100 kHz (only meaningful at ≥ 1 MSPS). */
  includeHf: boolean;
  /** Current noise σ (A) and voltage noise σ (V). */
  currentNoiseA: number;
  voltageNoiseV: number;
  salt: number;
}

export class ElectricalModel {
  private iBase = new Float32Array(CTRL_LEN);
  private vOc = new Float32Array(CTRL_LEN);
  private rInt = new Float32Array(CTRL_LEN);
  private ripple = new Float32Array(CTRL_LEN);
  /** Absolute control index (ms) one past the newest written entry. */
  private ctrlEnd = 0;
  private transients: Transient[] = [];

  /** Append one control-rate step at absolute ms index `ms`. */
  writeControl(ms: number, iBase: number, vOc: number, rInt: number, rippleA: number): void {
    // fill any gap by holding the value
    while (this.ctrlEnd <= ms) {
      const k = this.ctrlEnd & CTRL_MASK;
      this.iBase[k] = iBase;
      this.vOc[k] = vOc;
      this.rInt[k] = rInt;
      this.ripple[k] = rippleA;
      this.ctrlEnd++;
    }
  }

  get controlEndMs(): number {
    return this.ctrlEnd;
  }

  addTransient(t: Transient): void {
    this.transients.push(t);
    if (this.transients.length > 256) this.transients.splice(0, this.transients.length - 256);
  }

  recentTransients(sinceUs: number): Transient[] {
    return this.transients.filter((t) => t.t0Us >= sinceUs);
  }

  /** Linear interpolation of a control array at time t (µs). */
  private ctrl(arr: Float32Array, tUs: number): number {
    const ms = tUs / 1000;
    let i0 = Math.floor(ms);
    const maxIdx = this.ctrlEnd - 1;
    const minIdx = Math.max(0, this.ctrlEnd - CTRL_LEN + 1);
    if (i0 >= maxIdx) return arr[maxIdx & CTRL_MASK];
    if (i0 < minIdx) i0 = minIdx;
    const f = ms - i0;
    return arr[i0 & CTRL_MASK] * (1 - f) + arr[(i0 + 1) & CTRL_MASK] * f;
  }

  private transientCurrent(tUs: number, active: Transient[]): number {
    let s = 0;
    for (const tr of active) {
      const d = tUs - tr.t0Us;
      if (d < 0) continue;
      s += tr.peakA * (1 - Math.exp(-d / tr.tauRiseUs)) * Math.exp(-d / tr.tauDecayUs);
    }
    return s;
  }

  /**
   * Synthesise `n` samples starting at absolute sample index `startIndex`
   * at `rateHz`. Writes into the provided arrays.
   */
  synthesize(startIndex: number, n: number, rateHz: number, opts: SynthOptions, outV: Float32Array, outI: Float32Array): void {
    const dtUs = 1e6 / rateHz;
    const t0 = startIndex * dtUs;
    const t1 = (startIndex + n) * dtUs;
    const active = this.transients.filter((tr) => tr.t0Us <= t1 && tr.t0Us + tr.tauDecayUs * 12 >= t0);
    const ringPeriodUs = 1e6 / (2 * PWM_RIPPLE_HZ); // a switching edge every half PWM period
    for (let k = 0; k < n; k++) {
      const idx = startIndex + k;
      const t = idx * dtUs;
      const base = this.ctrl(this.iBase, t);
      const rip = this.ctrl(this.ripple, t);
      const phase = (t * PWM_RIPPLE_HZ * 1e-6) % 1;
      const tri = 4 * Math.abs(phase - 0.5) - 1;
      const iLf = base + this.transientCurrent(t, active) + rip * tri;
      let i = iLf + opts.currentNoiseA * hashGauss(idx, opts.salt);
      const voc = this.ctrl(this.vOc, t);
      const rint = this.ctrl(this.rInt, t);
      let v = voc - rint * iLf + opts.voltageNoiseV * hashGauss(idx, opts.salt + 7919);
      if (opts.includeHf) {
        const emi = Math.sin(2 * Math.PI * EMI_TONE_HZ * t * 1e-6);
        const since = t % ringPeriodUs;
        const ring = Math.exp(-since / RING_TAU_US) * Math.sin(2 * Math.PI * RING_HZ * since * 1e-6);
        i += 0.45 * emi + 1.6 * ring;
        v += 0.06 * emi + 0.35 * ring;
      }
      outV[k] = v;
      outI[k] = i;
    }
  }

  /** Instantaneous low-frequency current (no ripple/noise), for plant & telemetry. */
  lowFrequencyCurrent(tUs: number): number {
    const active = this.transients.filter((tr) => tr.t0Us <= tUs && tr.t0Us + tr.tauDecayUs * 12 >= tUs);
    return this.ctrl(this.iBase, tUs) + this.transientCurrent(tUs, active);
  }

  terminalVoltage(tUs: number): number {
    return this.ctrl(this.vOc, tUs) - this.ctrl(this.rInt, tUs) * this.lowFrequencyCurrent(tUs);
  }
}
