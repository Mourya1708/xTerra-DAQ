/**
 * AUX GPIO signal simulation. Produces edge lists (time, level) per pin
 * plus protocol annotations for UART / SPI / I²C / PPM. 3.3 V logic.
 */
import type { AuxAnnotation, AuxEdgeBatch, AuxPinConfig } from "@/types/daq";
import { Rng } from "./rng";

interface PinState {
  level: number;
  nextEventUs: number;
}

export class AuxModel {
  private rng: Rng;
  private state = new Map<number, PinState>();
  private cfg: AuxPinConfig[] = [];
  /** Motor speed proxy (rpm) for encoder frequency. */
  motorRpm = 1500;
  outputsEnabled = true;
  private uartCounter = 0;

  constructor(seed: number) {
    this.rng = new Rng(seed ^ 0xa0a0);
  }

  setConfig(cfg: AuxPinConfig[]): void {
    this.cfg = cfg.map((c) => ({ ...c }));
  }

  private st(aux: number): PinState {
    let s = this.state.get(aux);
    if (!s) {
      s = { level: 0, nextEventUs: 0 };
      this.state.set(aux, s);
    }
    return s;
  }

  step(fromUs: number, toUs: number): AuxEdgeBatch {
    const edges = new Map<number, { t: number[]; l: number[] }>();
    const ann: AuxAnnotation[] = [];
    const push = (aux: number, t: number, level: number) => {
      let e = edges.get(aux);
      if (!e) {
        e = { t: [], l: [] };
        edges.set(aux, e);
      }
      const st = this.st(aux);
      if (st.level === level) return;
      st.level = level;
      e.t.push(t);
      e.l.push(level);
    };
    const byAux = new Map(this.cfg.map((c) => [c.aux, c]));

    for (const c of this.cfg) {
      const s = this.st(c.aux);
      if (s.nextEventUs < fromUs - 1e6) s.nextEventUs = fromUs;
      const outputsForcedLow = !this.outputsEnabled && (c.mode === "digital-out" || c.mode === "pwm" || c.mode === "enable");
      switch (c.mode) {
        case "disabled":
          break;
        case "digital-out":
        case "enable":
          push(c.aux, fromUs, outputsForcedLow ? 0 : c.mode === "enable" ? 1 : c.outputLevel);
          break;
        case "pwm": {
          if (outputsForcedLow) {
            push(c.aux, fromUs, 0);
            break;
          }
          const period = 1e6 / Math.max(1, c.pwmFreqHz);
          while (s.nextEventUs <= toUs) {
            const t = s.nextEventUs;
            if (c.pwmDuty > 0) push(c.aux, t, 1);
            if (c.pwmDuty < 1) push(c.aux, t + period * c.pwmDuty, 0);
            s.nextEventUs = t + period;
          }
          break;
        }
        case "ppm": {
          // 8-channel PPM, 22.5 ms frame, 0.3 ms low separator pulses (idle high)
          while (s.nextEventUs <= toUs) {
            let t = s.nextEventUs;
            const frameStart = t;
            for (let ch = 0; ch < 9; ch++) {
              push(c.aux, t, 0);
              push(c.aux, t + 300, 1);
              if (ch === 8) break;
              const width = 1500 + 400 * Math.sin(t / 4e5 + ch);
              ann.push({ aux: c.aux, startUs: t, endUs: t + width, text: `CH${ch + 1} ${Math.round(width)} µs`, kind: "ppm" });
              t += width;
            }
            s.nextEventUs = frameStart + 22_500;
          }
          break;
        }
        case "digital-in":
          while (s.nextEventUs <= toUs) {
            push(c.aux, s.nextEventUs, s.level ? 0 : 1);
            s.nextEventUs += this.rng.uniform(150_000, 900_000);
          }
          break;
        case "interrupt":
          while (s.nextEventUs <= toUs) {
            const t = s.nextEventUs;
            push(c.aux, t, 1);
            push(c.aux, t + this.rng.uniform(20, 200), 0);
            s.nextEventUs = t + this.rng.uniform(40_000, 250_000);
          }
          break;
        case "encoder": {
          // quadrature A (lower AUX of the pair) / B (+90°)
          if (c.aux !== 7) break;
          const cpr = 1024;
          const freq = Math.max(1, (Math.abs(this.motorRpm) / 60) * cpr * 0.05); // geared-down shaft
          const quarter = 1e6 / freq / 4;
          const sB = this.st(8);
          let phase = (s.level << 1) | sB.level;
          while (s.nextEventUs <= toUs) {
            const t = s.nextEventUs;
            // gray sequence 00 → 10 → 11 → 01
            phase = phase === 0 ? 2 : phase === 2 ? 3 : phase === 3 ? 1 : 0;
            push(7, t, phase >> 1);
            push(8, t, phase & 1);
            s.nextEventUs = t + quarter;
          }
          break;
        }
        case "uart": {
          if (c.aux !== 5) break; // TX generates; RX echoes a reply
          while (s.nextEventUs <= toUs) {
            const msg = `T${(this.uartCounter++ % 1000).toString().padStart(3, "0")}\n`;
            let t = s.nextEventUs;
            const bit = 1e6 / c.uartBaud;
            for (const target of [5, 6]) {
              const tc = byAux.get(target);
              if (!tc || tc.mode !== "uart") continue;
              let tt = target === 6 ? t + 2_000 : t;
              const text = target === 6 ? "OK\n" : msg;
              for (const ch of text) {
                const code = ch.charCodeAt(0);
                const start = tt;
                push(target, tt, 0); // start bit
                for (let b = 0; b < 8; b++) push(target, tt + bit * (b + 1), (code >> b) & 1);
                push(target, tt + bit * 9, 1); // stop bit
                ann.push({ aux: target, startUs: start, endUs: start + bit * 10, text: ch === "\n" ? "\\n" : ch, kind: "uart" });
                tt += bit * 10;
              }
            }
            t += 100_000;
            s.nextEventUs = t;
          }
          break;
        }
        case "spi": {
          if (c.aux !== 1) break; // SCK drives the transaction for all SPI pins
          while (s.nextEventUs <= toUs) {
            const t0 = s.nextEventUs;
            const half = 0.5; // 1 MHz SCK
            const tx = [0x9f, 0x00, 0x00, 0x00];
            const rx = [0xff, 0xef, 0x40, 0x18];
            const hasNss = byAux.get(4)?.mode === "spi";
            if (hasNss) push(4, t0 - 1, 0);
            for (let by = 0; by < tx.length; by++) {
              const bStart = t0 + by * 9;
              for (let b = 7; b >= 0; b--) {
                const tb = bStart + (7 - b) * 1;
                push(3, tb, (tx[by] >> b) & 1);
                push(2, tb, (rx[by] >> b) & 1);
                push(1, tb + half * 0.5, 1);
                push(1, tb + half * 1.5, 0);
              }
              ann.push({ aux: 3, startUs: bStart, endUs: bStart + 8, text: `0x${tx[by].toString(16).toUpperCase().padStart(2, "0")}`, kind: "spi" });
              ann.push({ aux: 2, startUs: bStart, endUs: bStart + 8, text: `0x${rx[by].toString(16).toUpperCase().padStart(2, "0")}`, kind: "spi" });
            }
            if (hasNss) push(4, t0 + tx.length * 9 + 1, 1);
            s.nextEventUs = t0 + 10_000;
          }
          break;
        }
        case "i2c": {
          if (c.aux !== 7) break;
          while (s.nextEventUs <= toUs) {
            const t0 = s.nextEventUs;
            const q = 0.625; // 400 kHz → 2.5 µs period, quarter = 0.625 µs
            push(7, t0 - 5, 1);
            push(8, t0 - 5, 1);
            push(8, t0, 0); // START
            let t = t0 + q * 2;
            const bytes = [{ v: (0x68 << 1) | 0, label: "W 0x68" }, { v: 0x3b, label: "0x3B" }];
            for (const byte of bytes) {
              const bs = t;
              for (let b = 8; b >= 0; b--) {
                const bitVal = b === 0 ? 0 : (byte.v >> (b - 1)) & 1; // 9th bit = ACK (low)
                push(7, t, 0);
                push(8, t + q, bitVal);
                push(7, t + 2 * q, 1);
                t += 4 * q;
              }
              ann.push({ aux: 8, startUs: bs, endUs: t, text: `${byte.label} ACK`, kind: "i2c" });
            }
            push(7, t, 0);
            push(8, t + q, 0);
            push(7, t + 2 * q, 1);
            push(8, t + 3 * q, 1); // STOP
            s.nextEventUs = t0 + 20_000;
          }
          break;
        }
      }
    }
    const out: AuxEdgeBatch = { edges: [], annotations: ann, windowEndUs: toUs };
    for (const [aux, e] of edges) out.edges.push({ aux, timeUs: Float64Array.from(e.t), level: Uint8Array.from(e.l) });
    return out;
  }
}
