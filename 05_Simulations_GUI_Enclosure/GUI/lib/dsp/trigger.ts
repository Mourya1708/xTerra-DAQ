import type { TriggerEdge } from "@/types/daq";

/**
 * Edge trigger detector with hysteresis that can be fed incrementally.
 *
 * Rising edge: the signal must first be below (threshold − hysteresis),
 * then cross to ≥ threshold. Falling is symmetric. The detector keeps its
 * arm state between blocks, so crossings spanning block boundaries are found.
 */
export class EdgeTrigger {
  private armedRise = false;
  private armedFall = false;

  constructor(
    public threshold: number,
    public edge: TriggerEdge,
    public hysteresis = 0,
  ) {}

  reset(): void {
    this.armedRise = false;
    this.armedFall = false;
  }

  /**
   * Scan `x` and return the index of the first trigger crossing, or -1.
   * Detector state is updated up to (and including) the returned index.
   */
  scan(x: ArrayLike<number>, from = 0, to = x.length): number {
    const hiArm = this.threshold - this.hysteresis;
    const loArm = this.threshold + this.hysteresis;
    for (let i = from; i < to; i++) {
      const v = x[i];
      if (Number.isNaN(v)) continue;
      if (v < hiArm) this.armedRise = true;
      if (v > loArm) this.armedFall = true;
      if ((this.edge === "rising" || this.edge === "either") && this.armedRise && v >= this.threshold) {
        this.armedRise = false;
        this.armedFall = false;
        return i;
      }
      if ((this.edge === "falling" || this.edge === "either") && this.armedFall && v <= this.threshold) {
        this.armedFall = false;
        this.armedRise = false;
        return i;
      }
    }
    return -1;
  }
}

/** Convenience: find all trigger indices in a complete array. */
export function findTriggers(x: ArrayLike<number>, threshold: number, edge: TriggerEdge, hysteresis = 0): number[] {
  const t = new EdgeTrigger(threshold, edge, hysteresis);
  const out: number[] = [];
  let i = 0;
  while (i < x.length) {
    const k = t.scan(x, i);
    if (k < 0) break;
    out.push(k);
    i = k + 1;
  }
  return out;
}

export function captureGeometry(durationMs: number, preFraction: number, sampleRateHz: number): { total: number; pre: number; post: number } {
  const total = Math.max(2, Math.round((durationMs / 1000) * sampleRateHz));
  const pre = Math.round(total * Math.min(1, Math.max(0, preFraction)));
  return { total, pre, post: total - pre };
}
