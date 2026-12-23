/**
 * Thermal plant: 25 probe locations with first-order dynamics driven by
 * I² heating (per group), plus per-probe manufacturing spread in Beta/R25
 * so that two-point calibration has a measurable effect.
 */
import type { SensorGroup } from "@/types/daq";
import { HW } from "@/lib/config/hardware";
import { resistanceAt, type BetaParams } from "@/lib/thermal/thermistor";
import { Rng } from "./rng";
import { BATH } from "./scenarios";

const GROUP_PARAMS: Record<SensorGroup, { k: number; tauS: number; offset: number }> = {
  battery: { k: 0.0035, tauS: 90, offset: 3 },
  motor: { k: 0.011, tauS: 60, offset: 6 },
  "motor-driver": { k: 0.009, tauS: 30, offset: 8 },
  connector: { k: 0.005, tauS: 40, offset: 2 },
  compute: { k: 0, tauS: 50, offset: 20 },
  other: { k: 0.001, tauS: 120, offset: 1 },
};

export type ProbeFault = "none" | "open" | "short";

export class ThermalModel {
  readonly n = HW.thermal.channels;
  readonly trueTempC = new Float64Array(this.n);
  readonly trueParams: BetaParams[] = [];
  readonly faults: ProbeFault[] = new Array(this.n).fill("none");
  private groups: SensorGroup[] = [];
  private rng: Rng;
  ambientC = 26;
  /** Extra target temperature per sensor (scenario driven). */
  readonly extraTargetC = new Float64Array(this.n);
  bathMode = false;
  bathStartS = 0;

  constructor(seed: number, groups: SensorGroup[]) {
    this.rng = new Rng(seed ^ 0x7e57);
    this.setGroups(groups);
    for (let i = 0; i < this.n; i++) {
      this.trueParams.push({
        beta: HW.thermal.nominalBeta * (1 + this.rng.gauss(0, 0.012)),
        r25Ohm: HW.thermal.nominalR25 * (1 + this.rng.gauss(0, 0.01)),
      });
      this.trueTempC[i] = this.ambientC + GROUP_PARAMS[this.groups[i]].offset * 0.5;
    }
  }

  setGroups(groups: SensorGroup[]): void {
    this.groups = groups.slice();
  }

  bathTemperature(tS: number): number {
    const phase = Math.floor((tS - this.bathStartS) / BATH.dwellS);
    const target = phase % 2 === 0 ? BATH.lowC : BATH.highC;
    const prev = phase % 2 === 0 ? BATH.highC : BATH.lowC;
    const since = (tS - this.bathStartS) - phase * BATH.dwellS;
    if (phase === 0) return BATH.lowC;
    return target + (prev - target) * Math.exp(-since / BATH.tauS);
  }

  /** Advance the plant by dt seconds with mean-square current iSq (A²). */
  step(dtS: number, iSq: number, tS: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.bathMode) {
        // probes immersed in bath: fast thermal contact (τ ≈ 3 s)
        const tb = this.bathTemperature(tS);
        this.trueTempC[i] += (tb - this.trueTempC[i]) * (1 - Math.exp(-dtS / 3));
        continue;
      }
      const g = GROUP_PARAMS[this.groups[i]];
      const target = this.ambientC + g.offset + g.k * iSq + this.extraTargetC[i] + (i % 3) * 0.6;
      const tau = this.extraTargetC[i] > 0 ? Math.min(g.tauS, 20) : g.tauS;
      this.trueTempC[i] += (target - this.trueTempC[i]) * (1 - Math.exp(-dtS / tau));
    }
  }

  /** One measured resistance per channel (with 0.05 % measurement noise). */
  measure(out: Float32Array): void {
    for (let i = 0; i < this.n; i++) {
      if (this.faults[i] === "open") {
        out[i] = Number.POSITIVE_INFINITY;
        continue;
      }
      if (this.faults[i] === "short") {
        out[i] = 2 + Math.abs(this.rng.gauss(0, 0.5));
        continue;
      }
      const r = resistanceAt(this.trueTempC[i], this.trueParams[i]);
      out[i] = r * (1 + this.rng.gauss(0, 0.0005));
    }
  }

  maxTrueTemp(): number {
    let m = -Infinity;
    for (let i = 0; i < this.n; i++) m = Math.max(m, this.trueTempC[i]);
    return m;
  }
}
