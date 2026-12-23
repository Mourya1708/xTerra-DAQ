/**
 * Simulated Ethernet traffic seen by the optional LAN8742Ai port.
 * Packets are real byte-level frames (MAC header + IPv4/UDP/TCP/ARP …),
 * truncated to the configured capture length. Capture is budgeted: the DAQ
 * does not guarantee line-rate capture over USB.
 */
import type { EthernetPacket, EthernetStats } from "@/types/daq";
import { Rng } from "./rng";

const MACS = {
  compute: "02:1A:7E:00:00:10",
  lidar: "02:1A:7E:00:00:21",
  camera: "02:1A:7E:00:00:30",
  switch: "02:1A:7E:00:00:01",
  broadcast: "FF:FF:FF:FF:FF:FF",
  ptp: "01:1B:19:00:00:00",
  lldp: "01:80:C2:00:00:0E",
};
const IPS = { compute: [192, 168, 10, 10], lidar: [192, 168, 10, 21], camera: [192, 168, 10, 30], laptop: [192, 168, 10, 99] };

/** Max captured packets per second forwarded over USB (assumption). */
export const ETH_CAPTURE_BUDGET_PPS = 4000;

function macBytes(mac: string): number[] {
  return mac.split(":").map((h) => parseInt(h, 16));
}

interface Template {
  weight: number;
  build: (seq: number, rng: Rng) => { src: string; dst: string; etherType: number; protocol: string; body: number[]; wireLength: number; info: string };
}

function ipv4(src: number[], dst: number[], proto: number, payloadLen: number, id: number): number[] {
  const total = 20 + payloadLen;
  const h = [0x45, 0, total >> 8, total & 0xff, id >> 8 & 0xff, id & 0xff, 0x40, 0, 64, proto, 0, 0, ...src, ...dst];
  let sum = 0;
  for (let i = 0; i < 20; i += 2) sum += (h[i] << 8) | h[i + 1];
  while (sum >> 16) sum = (sum & 0xffff) + (sum >> 16);
  const c = ~sum & 0xffff;
  h[10] = c >> 8;
  h[11] = c & 0xff;
  return h;
}

function udp(sport: number, dport: number, payload: number[]): number[] {
  const len = 8 + payload.length;
  return [sport >> 8, sport & 0xff, dport >> 8, dport & 0xff, len >> 8, len & 0xff, 0, 0, ...payload];
}

function ascii(s: string): number[] {
  return Array.from(s, (c) => c.charCodeAt(0) & 0x7f);
}

const TEMPLATES: Template[] = [
  {
    weight: 50,
    build: (seq) => {
      const text = `{"topic":"/odom","seq":${seq},"x":1.204,"y":-0.338,"yaw":0.72,"v":0.84}`;
      const payload = ascii(text.padEnd(220, " "));
      const ip = ipv4(IPS.compute, IPS.laptop, 17, 8 + payload.length, seq);
      return { src: MACS.compute, dst: MACS.switch, etherType: 0x0800, protocol: "IPv4/UDP", body: [...ip, ...udp(40100, 5005, payload)], wireLength: 14 + ip.length + 8 + payload.length + 4, info: `192.168.10.10:40100 → 192.168.10.99:5005 telemetry seq=${seq}` };
    },
  },
  {
    weight: 25,
    build: (seq) => {
      const payloadLen = 1200;
      const payload = Array.from({ length: 64 }, (_, i) => (seq * 13 + i) & 0xff);
      const ip = ipv4(IPS.lidar, IPS.compute, 17, 8 + payloadLen, seq);
      return { src: MACS.lidar, dst: MACS.compute, etherType: 0x0800, protocol: "IPv4/UDP", body: [...ip, ...udp(2368, 2368, payload)], wireLength: 14 + 20 + 8 + payloadLen + 4, info: `LiDAR point block ${seq & 0xffff}` };
    },
  },
  {
    weight: 15,
    build: (seq) => {
      const ip = ipv4(IPS.compute, IPS.camera, 6, 20 + 512, seq);
      const tcp = [0xc3, 0x50, 0x1f, 0x90, (seq >> 24) & 0xff, (seq >> 16) & 0xff, (seq >> 8) & 0xff, seq & 0xff, 0, 0, 0, 0, 0x50, 0x18, 0xff, 0xff, 0, 0, 0, 0];
      const http = ascii("GET /stream/frame HTTP/1.1\r\nHost: 192.168.10.30\r\n\r\n");
      return { src: MACS.compute, dst: MACS.camera, etherType: 0x0800, protocol: "IPv4/TCP", body: [...ip, ...tcp, ...http], wireLength: 14 + 20 + 20 + 512 + 4, info: `50000 → 8080 [PSH, ACK] len=512` };
    },
  },
  {
    weight: 4,
    build: (seq) => {
      const arp = [0, 1, 8, 0, 6, 4, 0, 1, ...macBytes(MACS.compute), ...IPS.compute, 0, 0, 0, 0, 0, 0, ...IPS.camera];
      return { src: MACS.compute, dst: MACS.broadcast, etherType: 0x0806, protocol: "ARP", body: arp, wireLength: 64, info: `Who has 192.168.10.30? Tell 192.168.10.10 (#${seq})` };
    },
  },
  {
    weight: 5,
    build: (seq) => {
      const ptp = [0x00, 0x02, 0, 44, 0, 0, 0, 0, ...new Array(8).fill(0), 0, 0, 0, 0, ...macBytes(MACS.switch).slice(0, 6), 0, 1, seq >> 8 & 0xff, seq & 0xff, 0, 0];
      return { src: MACS.switch, dst: MACS.ptp, etherType: 0x88f7, protocol: "PTPv2", body: ptp, wireLength: 64, info: `Sync seq=${seq & 0xffff}` };
    },
  },
  {
    weight: 1,
    build: () => {
      const lldp = [0x02, 0x07, 0x04, ...macBytes(MACS.switch), 0x04, 0x03, 0x05, 0x31, 0x2f, 0x06, 0x02, 0x00, 0x78, 0, 0];
      return { src: MACS.switch, dst: MACS.lldp, etherType: 0x88cc, protocol: "LLDP", body: lldp, wireLength: 64, info: "Chassis switch, port 1/0, TTL 120" };
    },
  },
];

const BURST: Template = {
  weight: 0,
  build: (seq) => {
    const payloadLen = 1400;
    const payload = ascii(`RTP video frag ${seq} `.padEnd(80, "."));
    const ip = ipv4(IPS.camera, IPS.compute, 17, 8 + payloadLen, seq);
    return { src: MACS.camera, dst: MACS.compute, etherType: 0x0800, protocol: "IPv4/UDP", body: [...ip, ...udp(5004, 5004, payload)], wireLength: 14 + 20 + 8 + payloadLen + 4, info: `RTP 5004 → 5004 video fragment ${seq}` };
  },
};

export class EthernetModel {
  private rng: Rng;
  private seq = 0;
  private stats: EthernetStats = {
    link: true, speedMbps: 100, fullDuplex: true, rxPackets: 0, txPackets: 0, rxBytes: 0, fcsErrors: 0, droppedCaptures: 0, rxRateBps: 0, packetRate: 0, protocolCounts: {},
  };
  private winStart = 0;
  private winBytes = 0;
  private winPackets = 0;
  private budgetCarry = 0;
  private totalWeight = TEMPLATES.reduce((a, t) => a + t.weight, 0);
  burst = false;
  captureLength = 128;
  enabled = true;
  /** Bytes of capture data generated in the last step (for the pipeline model). */
  lastCaptureBytes = 0;

  constructor(seed: number) {
    this.rng = new Rng(seed ^ 0xe7e7);
  }

  step(fromUs: number, toUs: number, capture: boolean): EthernetPacket[] {
    const dtS = (toUs - fromUs) / 1e6;
    this.lastCaptureBytes = 0;
    if (!this.enabled) {
      this.stats.link = false;
      this.stats.speedMbps = 0;
      return [];
    }
    this.stats.link = true;
    this.stats.speedMbps = 100;
    const baseRate = 320; // packets/s
    const burstRate = this.burst ? 7600 : 0; // ≈ 87 Mbps of 1442-byte frames
    const expected = (baseRate + burstRate) * dtS;
    const count = Math.max(0, Math.round(expected + this.rng.gauss(0, Math.sqrt(expected))));
    const out: EthernetPacket[] = [];
    this.budgetCarry += ETH_CAPTURE_BUDGET_PPS * dtS;
    for (let k = 0; k < count; k++) {
      const t = fromUs + ((k + this.rng.uniform()) / count) * (toUs - fromUs);
      const tpl = this.burst && this.rng.chance(burstRate / (baseRate + burstRate)) ? BURST : this.pickTemplate();
      const seq = ++this.seq;
      const p = tpl.build(seq, this.rng);
      const header = [...macBytes(p.dst), ...macBytes(p.src), p.etherType >> 8, p.etherType & 0xff];
      const full = [...header, ...p.body];
      const fcsError = this.rng.chance(this.burst ? 0.0004 : 0.00005);
      if (!capture) continue;
      this.stats.rxPackets++;
      this.stats.rxBytes += p.wireLength;
      this.winBytes += p.wireLength;
      this.winPackets++;
      this.stats.protocolCounts[p.protocol] = (this.stats.protocolCounts[p.protocol] ?? 0) + 1;
      if (fcsError) this.stats.fcsErrors++;
      if (this.budgetCarry < 1) {
        this.stats.droppedCaptures++;
        continue;
      }
      this.budgetCarry -= 1;
      const capLen = Math.min(this.captureLength, p.wireLength - 4, full.length + Math.max(0, p.wireLength - 4 - full.length));
      const data = new Uint8Array(capLen);
      for (let i = 0; i < capLen; i++) data[i] = i < full.length ? full[i] : (seq + i) & 0xff;
      this.lastCaptureBytes += capLen + 24;
      out.push({
        seq, timeUs: t, srcMac: p.src, dstMac: p.dst, etherType: p.etherType, protocol: p.protocol, wireLength: p.wireLength,
        capturedLength: capLen, truncated: capLen < p.wireLength - 4, data, info: p.info, fcsError,
      });
    }
    this.budgetCarry = Math.min(this.budgetCarry, ETH_CAPTURE_BUDGET_PPS * 0.05);
    const win = toUs - this.winStart;
    if (win >= 500_000) {
      this.stats.rxRateBps = (this.winBytes * 8 * 1e6) / win;
      this.stats.packetRate = (this.winPackets * 1e6) / win;
      this.winBytes = 0;
      this.winPackets = 0;
      this.winStart = toUs;
    }
    return out;
  }

  private pickTemplate(): Template {
    let r = this.rng.uniform(0, this.totalWeight);
    for (const t of TEMPLATES) {
      r -= t.weight;
      if (r <= 0) return t;
    }
    return TEMPLATES[0];
  }

  getStats(): EthernetStats {
    return { ...this.stats, protocolCounts: { ...this.stats.protocolCounts } };
  }
}
