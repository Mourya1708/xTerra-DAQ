/**
 * Simulated traffic on two CAN FD buses, including request/reply nodes,
 * error counters and simulated (never physical) transmission.
 */
import type { CanBusConfig, CanBusId, CanBusStats, CanErrorState, CanFrame, CanNodeHealth, CanTransmitRequest } from "@/types/daq";
import { dlcToLength, frameDurationUs, lengthToDlc } from "@/lib/can/can-utils";
import { Rng } from "./rng";

interface PeriodicMsg {
  bus: CanBusId;
  id: number;
  extended: boolean;
  fd: boolean;
  brs: boolean;
  length: number;
  periodUs: number;
  nextUs: number;
  payload: (seq: number, ctx: CanContext) => Uint8Array;
  seq: number;
  flood?: boolean;
}

interface RequestReplyNode {
  name: string;
  bus: CanBusId;
  requestId: number;
  replyId: number;
  periodUs: number;
  nextUs: number;
  latencyMeanUs: number;
  timeoutUs: number;
  pending: { sentUs: number } | null;
  health: CanNodeHealth;
  latencies: number[];
}

export interface CanContext {
  currentA: number;
  voltageV: number;
  motorRpm: number;
  maxTempC: number;
}

export interface PeriodicTx {
  id: string;
  req: CanTransmitRequest;
  nextUs: number;
}

const le16 = (b: Uint8Array, o: number, v: number) => {
  const x = Math.max(-32768, Math.min(32767, Math.round(v))) & 0xffff;
  b[o] = x & 0xff;
  b[o + 1] = x >> 8;
};

export class CanModel {
  private rng: Rng;
  private periodic: PeriodicMsg[] = [];
  private nodes: RequestReplyNode[] = [];
  private seq = 0;
  private busyUs: [number, number] = [0, 0];
  private windowStartUs = 0;
  private framesInWindow: [number, number] = [0, 0];
  private stats: [CanBusStats, CanBusStats];
  private txPeriodic: PeriodicTx[] = [];
  private txCounter = 0;
  floodBus1 = false;
  bmsSilent = false;

  constructor(seed: number, private config: [CanBusConfig, CanBusConfig]) {
    this.rng = new Rng(seed ^ 0xca17);
    this.stats = [this.emptyStats(1), this.emptyStats(2)];
    this.setupTraffic();
  }

  private emptyStats(bus: CanBusId): CanBusStats {
    return { bus, rxCount: 0, txCount: 0, errorFrames: 0, tec: 0, rec: 0, errorState: "error-active", utilization: 0, frameRate: 0, mode: "passive" };
  }

  setConfig(cfg: [CanBusConfig, CanBusConfig]): void {
    this.config = cfg;
  }

  private setupTraffic(): void {
    const mk = (m: Omit<PeriodicMsg, "nextUs" | "seq">): PeriodicMsg => ({ ...m, nextUs: this.rng.uniform(0, m.periodUs), seq: 0 });
    // Bus 1 — drive train (CAN FD, BRS)
    for (let k = 0; k < 4; k++) {
      this.periodic.push(
        mk({
          bus: 1, id: 0x101 + k, extended: false, fd: true, brs: true, length: 16, periodUs: 5000,
          payload: (seq, c) => {
            const b = new Uint8Array(16);
            le16(b, 0, (c.currentA / 4 + this.rng.gauss(0, 0.5)) * 10); // phase current share, 0.1 A
            le16(b, 2, c.motorRpm * (1 + 0.01 * k));
            le16(b, 4, (c.maxTempC - 10 + k) * 10);
            le16(b, 6, c.voltageV * 100);
            b[8] = seq & 0xff;
            b[9] = 0x01; // state: RUN
            return b;
          },
        }),
      );
    }
    this.periodic.push(
      mk({
        bus: 1, id: 0x110, extended: false, fd: true, brs: true, length: 8, periodUs: 2000,
        payload: (seq, c) => {
          const b = new Uint8Array(8);
          le16(b, 0, c.motorRpm);
          le16(b, 2, c.currentA * 10);
          b[7] = seq & 0xff;
          return b;
        },
      }),
    );
    // Flood node (only active in high-load scenario): 64-byte FD frames without BRS
    this.periodic.push(
      mk({
        bus: 1, id: 0x050, extended: false, fd: true, brs: false, length: 64, periodUs: 650, flood: true,
        payload: (seq) => {
          const b = new Uint8Array(64);
          for (let i = 0; i < 64; i++) b[i] = (seq + i * 7) & 0xff;
          return b;
        },
      }),
    );
    // Bus 2 — BMS / sensors
    this.periodic.push(
      mk({
        bus: 2, id: 0x18ff50e5, extended: true, fd: false, brs: false, length: 8, periodUs: 10_000,
        payload: (seq, c) => {
          const b = new Uint8Array(8);
          le16(b, 0, c.voltageV * 100);
          le16(b, 2, c.currentA * 10);
          b[4] = 92; // SoC %
          b[5] = Math.round(c.maxTempC + 40);
          b[7] = seq & 0xff;
          return b;
        },
      }),
    );
    this.periodic.push(
      mk({
        bus: 2, id: 0x200, extended: false, fd: true, brs: true, length: 32, periodUs: 2500,
        payload: (seq) => {
          const b = new Uint8Array(32);
          for (let i = 0; i < 6; i++) le16(b, i * 2, this.rng.gauss(0, 200));
          b[31] = seq & 0xff;
          return b;
        },
      }),
    );
    const node = (name: string, bus: CanBusId, requestId: number, replyId: number, periodUs: number, latencyMeanUs: number, timeoutUs: number): RequestReplyNode => ({
      name, bus, requestId, replyId, periodUs, nextUs: this.rng.uniform(0, periodUs), latencyMeanUs, timeoutUs, pending: null, latencies: [],
      health: { bus, name, requestId, replyId, lastReplyUs: null, latencyUsAvg: 0, latencyUsMax: 0, timeouts: 0, status: "ok" },
    });
    this.nodes.push(node("Drive ECU", 1, 0x120, 0x121, 20_000, 250, 5_000));
    this.nodes.push(node("BMS", 2, 0x300, 0x381, 50_000, 900, 20_000));
    this.nodes.push(node("Sensor hub", 2, 0x310, 0x391, 100_000, 400, 20_000));
  }

  private makeFrame(bus: CanBusId, id: number, extended: boolean, fd: boolean, brs: boolean, data: Uint8Array, timeUs: number, direction: "rx" | "tx"): CanFrame {
    const cfg = this.config[bus - 1];
    const durationUs = frameDurationUs({ extended, fd, brs, length: data.length, nominalBps: cfg.arbitrationBitrate, dataBps: cfg.dataBitrate });
    return { seq: ++this.seq, timeUs, bus, id, extended, fd, brs: fd && brs, esi: false, dlc: lengthToDlc(data.length, fd), data, direction, error: null, durationUs };
  }

  /** Simulated transmit queue entry; validation happens in the provider. */
  queueTransmit(req: CanTransmitRequest, nowUs: number): string | null {
    if (req.periodMs && req.periodMs > 0) {
      const id = `ptx-${++this.txCounter}`;
      this.txPeriodic.push({ id, req, nextUs: nowUs });
      return id;
    }
    this.txPeriodic.push({ id: `stx-${++this.txCounter}`, req: { ...req, periodMs: undefined }, nextUs: nowUs });
    return null;
  }

  stopPeriodic(id?: string): void {
    this.txPeriodic = id ? this.txPeriodic.filter((p) => p.id !== id) : this.txPeriodic.filter((p) => !p.req.periodMs);
  }

  listPeriodic(): PeriodicTx[] {
    return this.txPeriodic.filter((p) => !!p.req.periodMs);
  }

  /** Generate all frames in (fromUs, toUs]. */
  step(fromUs: number, toUs: number, ctx: CanContext, capture: boolean): CanFrame[] {
    const out: CanFrame[] = [];
    for (const m of this.periodic) {
      if (m.flood && !this.floodBus1) {
        m.nextUs = toUs;
        continue;
      }
      while (m.nextUs <= toUs) {
        const t = Math.max(m.nextUs, fromUs);
        const f = this.makeFrame(m.bus, m.id, m.extended, m.fd, m.brs, m.payload(m.seq++, ctx), t, "rx");
        if (m.flood && this.rng.chance(0.004)) f.error = this.rng.pick(["crc", "stuff", "form"] as const);
        out.push(f);
        m.nextUs += m.periodUs * (1 + this.rng.gauss(0, 0.01));
      }
    }
    for (const n of this.nodes) {
      // timeout detection
      if (n.pending && toUs - n.pending.sentUs > n.timeoutUs) {
        n.health.timeouts++;
        n.health.status = "timeout";
        n.pending = null;
      }
      while (n.nextUs <= toUs) {
        const t = Math.max(n.nextUs, fromUs);
        const req = new Uint8Array(8);
        req[0] = 0x22;
        req[1] = (t / 1000) & 0xff;
        out.push(this.makeFrame(n.bus, n.requestId, false, false, false, req, t, "rx"));
        const silent = n.name === "BMS" && this.bmsSilent;
        if (!silent) {
          const lat = Math.max(60, this.rng.gauss(n.latencyMeanUs, n.latencyMeanUs * 0.25));
          const reply = new Uint8Array(n.bus === 1 ? 12 : 8);
          reply[0] = 0x62;
          reply[1] = req[1];
          for (let i = 2; i < reply.length; i++) reply[i] = this.rng.int(0, 255);
          const rt = t + lat;
          out.push(this.makeFrame(n.bus, n.replyId, false, n.bus === 1, n.bus === 1, reply, rt, "rx"));
          n.latencies.push(lat);
          if (n.latencies.length > 200) n.latencies.shift();
          n.health.lastReplyUs = rt;
          n.health.latencyUsAvg = n.latencies.reduce((a, b) => a + b, 0) / n.latencies.length;
          n.health.latencyUsMax = Math.max(...n.latencies);
          n.health.status = lat > n.timeoutUs * 0.5 ? "late" : "ok";
          n.pending = null;
        } else {
          n.pending = { sentUs: t };
        }
        n.nextUs += n.periodUs;
      }
    }
    // simulated transmissions (active mode only — enforced by provider)
    for (const p of this.txPeriodic) {
      while (p.nextUs <= toUs) {
        const t = Math.max(p.nextUs, fromUs);
        out.push(this.makeFrame(p.req.bus, p.req.id, p.req.extended, p.req.fd, p.req.brs, p.req.data, t, "tx"));
        p.nextUs = p.req.periodMs ? p.nextUs + p.req.periodMs * 1000 : Infinity;
      }
    }
    this.txPeriodic = this.txPeriodic.filter((p) => p.nextUs !== Infinity);
    out.sort((a, b) => a.timeUs - b.timeUs);

    if (!capture) {
      this.windowStartUs = toUs;
      return [];
    }
    // counters & utilisation — derived strictly from captured frames
    for (const f of out) {
      const s = this.stats[f.bus - 1];
      if (f.direction === "tx") s.txCount++;
      else s.rxCount++;
      this.busyUs[f.bus - 1] += f.durationUs;
      this.framesInWindow[f.bus - 1]++;
      if (f.error) {
        s.errorFrames++;
        s.rec = Math.min(255, s.rec + 1);
        if (f.direction === "rx") s.tec = Math.min(300, s.tec + 8); // illustrative: our node observes & flags
      } else {
        s.rec = Math.max(0, s.rec - 0.05);
        s.tec = Math.max(0, s.tec - 0.02);
      }
      s.errorState = errorStateFor(s.tec, s.rec);
    }
    const windowUs = toUs - this.windowStartUs;
    if (windowUs >= 250_000) {
      for (let b = 0; b < 2; b++) {
        this.stats[b].utilization = Math.min(1, this.busyUs[b] / windowUs);
        this.stats[b].frameRate = (this.framesInWindow[b] * 1e6) / windowUs;
        this.busyUs[b] = 0;
        this.framesInWindow[b] = 0;
      }
      this.windowStartUs = toUs;
    }
    this.stats[0].mode = this.config[0].mode;
    this.stats[1].mode = this.config[1].mode;
    return out;
  }

  getStats(): [CanBusStats, CanBusStats] {
    return [{ ...this.stats[0] }, { ...this.stats[1] }];
  }

  getNodes(): CanNodeHealth[] {
    return this.nodes.map((n) => ({ ...n.health }));
  }

  resetNodes(): void {
    for (const n of this.nodes) {
      n.health.timeouts = 0;
      n.health.status = "ok";
      n.pending = null;
    }
  }

  resetErrorCounters(): void {
    for (const s of this.stats) {
      s.tec = 0;
      s.rec = 0;
      s.errorState = "error-active";
    }
  }
}

export function errorStateFor(tec: number, rec: number): CanErrorState {
  if (tec > 255) return "bus-off";
  if (tec > 127 || rec > 127) return "error-passive";
  return "error-active";
}

export { dlcToLength };
