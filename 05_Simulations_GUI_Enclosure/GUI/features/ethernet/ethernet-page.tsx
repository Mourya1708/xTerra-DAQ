"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDownToLine, Download, Pause, Play, Trash2 } from "lucide-react";
import type { EthernetPacket } from "@/types/daq";
import { ethStore } from "@/lib/live/stores";
import { usePolledVersion, useThemeColors } from "@/lib/hooks/use-live";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Badge, KeyValue, Metric, PageHeader, Panel } from "@/components/instrumentation/panel";
import { Button, Input, Select } from "@/components/ui/primitives";
import { TrendChart } from "@/components/charts/simple-charts";
import { downloadText, fileStamp } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { ETH_CAPTURE_BUDGET_PPS } from "@/lib/simulation/ethernet-model";

const ETYPE: Record<number, string> = { 0x0800: "IPv4", 0x0806: "ARP", 0x86dd: "IPv6", 0x88f7: "PTP", 0x88cc: "LLDP" };

export function EthernetPage() {
  usePolledVersion(() => ethStore.version, 4);
  const m = useDaqStore((s) => s.metrics);
  const eth = useSettingsStore((s) => s.settings.ethernet);
  const colors = useThemeColors();
  const [proto, setProto] = useState("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<EthernetPacket | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [paused, setPaused] = useState(!ethStore.captureEnabled);
  const s = m?.ethernet;
  const all = ethStore.packets.toArray();
  const packets = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return all.filter((p) => (proto === "all" || p.protocol === proto) && (!qq || p.srcMac.toLowerCase().includes(qq) || p.dstMac.toLowerCase().includes(qq) || p.info.toLowerCase().includes(qq)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ethStore.version, proto, q]);
  const protocols = Object.entries(s?.protocolCounts ?? {}).sort((a, b) => b[1] - a[1]);
  const total = protocols.reduce((a, [, c]) => a + c, 0);

  const exportCsv = () => {
    const rows = ["time_s,src_mac,dst_mac,ethertype,protocol,wire_len,captured_len,truncated,fcs_error,info,data_hex"];
    for (const p of packets) rows.push(`${(p.timeUs / 1e6).toFixed(6)},${p.srcMac},${p.dstMac},0x${p.etherType.toString(16).padStart(4, "0")},${p.protocol},${p.wireLength},${p.capturedLength},${p.truncated},${p.fcsError},"${p.info.replace(/"/g, '""')}",${Array.from(p.data, (b) => b.toString(16).padStart(2, "0")).join("")}`);
    downloadText(`xterra-ethernet-${fileStamp()}.csv`, rows.join("\n"));
  };

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Ethernet Monitor" description="Optional 10/100BASE-TX port (LAN8742Ai). Diagnostic capture with truncation — not guaranteed full line-rate capture over USB.">
        <Badge tone="info">Capture length {eth.captureLength} B</Badge>
        <Badge tone="muted">Capture budget ≈ {ETH_CAPTURE_BUDGET_PPS.toLocaleString()} pkt/s (assumption)</Badge>
      </PageHeader>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-8">
        <Metric label="Link" value={s ? (s.link ? "UP" : "DOWN") : "—"} tone={s?.link ? "ok" : "crit"} sub={s?.link ? `${s.fullDuplex ? "full" : "half"} duplex` : eth.enabled ? "no link" : "port disabled"} />
        <Metric label="Speed" value={s?.link ? `${s.speedMbps}` : "—"} unit="Mbps" sub="negotiated" />
        <Metric label="RX traffic" value={s ? (s.rxRateBps / 1e6).toFixed(2) : "—"} unit="Mbit/s" tone={s && s.rxRateBps > 50e6 ? "warn" : undefined} />
        <Metric label="Packet rate" value={s ? s.packetRate.toFixed(0) : "—"} unit="pkt/s" />
        <Metric label="RX packets" value={s?.rxPackets.toLocaleString() ?? "—"} />
        <Metric label="TX packets" value={s?.txPackets.toLocaleString() ?? "—"} sub="DAQ does not transmit" />
        <Metric label="FCS errors" value={s?.fcsErrors.toLocaleString() ?? "—"} tone={s && s.fcsErrors ? "warn" : undefined} />
        <Metric label="Dropped captures" value={s?.droppedCaptures.toLocaleString() ?? "—"} tone={s && s.droppedCaptures ? "warn" : undefined} sub="exceeded capture budget" />
      </div>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel title="Throughput history" bodyClassName="h-44 p-1">
          <TrendChart ariaLabel="Ethernet throughput history" unit="Mbit/s" series={[{ field: "ethMbps", label: "RX", color: colors.accent }]} reference={{ value: 100, label: "100 Mbit/s line rate" }} />
        </Panel>
        <Panel title="Protocol statistics" bodyClassName="py-1">
          {protocols.length ? (
            protocols.map(([p, c]) => <KeyValue key={p} k={p} v={`${c.toLocaleString()} (${((c / total) * 100).toFixed(1)} %)`} />)
          ) : (
            <p className="p-2 text-[11.5px] text-muted">No packets captured.</p>
          )}
        </Panel>
      </div>
      <div className="grid grid-cols-1 gap-2 2xl:grid-cols-[minmax(0,1fr)_460px]">
        <Panel
          title="Packets"
          subtitle={`${packets.length.toLocaleString()} shown · bounded to ${ethStore.packets.capacity.toLocaleString()}`}
          actions={
            <>
              <Button size="sm" active={paused} onClick={() => ((ethStore.captureEnabled = paused), setPaused(!paused))}>
                {paused ? <Play /> : <Pause />} {paused ? "Resume" : "Pause"}
              </Button>
              <Button size="sm" active={autoScroll} onClick={() => setAutoScroll(!autoScroll)}>
                <ArrowDownToLine /> Auto-scroll
              </Button>
              <Button size="sm" onClick={() => (ethStore.clear(), setSel(null))}>
                <Trash2 /> Clear
              </Button>
              <Button size="sm" onClick={exportCsv} disabled={!packets.length}>
                <Download /> CSV
              </Button>
            </>
          }
          bodyClassName="flex flex-col gap-1.5 p-1.5"
        >
          <div className="flex flex-wrap gap-1.5">
            <Select aria-label="Protocol filter" value={proto} onChange={(e) => setProto(e.target.value)}>
              <option value="all">All protocols</option>
              {protocols.map(([p]) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
            <Input aria-label="Search packets" placeholder="Search MAC / info" className="w-56" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <PacketTable packets={packets} sel={sel} onSel={setSel} autoScroll={autoScroll && !paused} />
        </Panel>
        <Panel title="Packet details" bodyClassName="flex flex-col gap-2">
          {sel ? (
            <>
              <div>
                <KeyValue k="Timestamp" v={`${(sel.timeUs / 1e6).toFixed(6)} s`} />
                <KeyValue k="Source MAC" v={sel.srcMac} />
                <KeyValue k="Destination MAC" v={sel.dstMac} />
                <KeyValue k="EtherType" v={`0x${sel.etherType.toString(16).padStart(4, "0").toUpperCase()} (${ETYPE[sel.etherType] ?? "unknown"})`} />
                <KeyValue k="Protocol" v={sel.protocol} />
                <KeyValue k="Wire length (original)" v={`${sel.wireLength} B (incl. FCS)`} />
                <KeyValue k="Captured length" v={`${sel.capturedLength} B`} />
                <KeyValue k="Truncated" v={sel.truncated ? `YES — ${sel.wireLength - 4 - sel.capturedLength} B not captured` : "no"} tone={sel.truncated ? "warn" : undefined} />
                <KeyValue k="FCS" v={sel.fcsError ? "ERROR" : "ok"} tone={sel.fcsError ? "crit" : undefined} />
                <KeyValue k="Info" v={sel.info} mono={false} />
              </div>
              <HexView data={sel.data} />
            </>
          ) : (
            <p className="text-[11.5px] text-muted">Select a packet to view its header fields, hexadecimal and ASCII payload.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}

const COLS = "grid-cols-[92px_128px_128px_64px_80px_52px_52px_minmax(160px,1fr)]";

function PacketTable({ packets, sel, onSel, autoScroll }: { packets: EthernetPacket[]; sel: EthernetPacket | null; onSel: (p: EthernetPacket) => void; autoScroll: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: packets.length, getScrollElement: () => ref.current, estimateSize: () => 20, overscan: 20 });
  useEffect(() => {
    if (autoScroll && packets.length) v.scrollToIndex(packets.length - 1, { align: "end" });
  }, [packets.length, autoScroll, v]);
  return (
    <div className="overflow-x-auto rounded-[3px] border border-border">
      <div className="min-w-[820px]">
        <div className={cn("num grid h-6 items-center gap-1 border-b border-border bg-panel-2 px-2 text-[10px] uppercase text-muted", COLS)}>
          <span>Time (s)</span>
          <span>Source</span>
          <span>Destination</span>
          <span>Type</span>
          <span>Protocol</span>
          <span>Wire</span>
          <span>Cap</span>
          <span>Info</span>
        </div>
        <div ref={ref} className="h-[340px] overflow-y-auto" role="table" aria-label="Ethernet packets">
          {packets.length === 0 ? (
            <p className="p-4 text-center text-[12px] text-muted">No packets. Start acquisition to capture simulated Ethernet traffic.</p>
          ) : (
            <div style={{ height: v.getTotalSize(), position: "relative" }}>
              {v.getVirtualItems().map((it) => {
                const p = packets[it.index];
                return (
                  <div
                    key={it.key}
                    role="row"
                    onClick={() => onSel(p)}
                    className={cn("num absolute left-0 grid w-full cursor-pointer items-center gap-1 px-2 text-[11px] hover:bg-panel-3", COLS, p.fcsError && "text-crit", sel?.seq === p.seq && "bg-accent-soft")}
                    style={{ top: it.start, height: it.size }}
                  >
                    <span>{(p.timeUs / 1e6).toFixed(6)}</span>
                    <span className="truncate">{p.srcMac}</span>
                    <span className="truncate">{p.dstMac}</span>
                    <span>0x{p.etherType.toString(16).padStart(4, "0")}</span>
                    <span>{p.protocol}</span>
                    <span>{p.wireLength}</span>
                    <span className={p.truncated ? "text-warn" : ""}>
                      {p.capturedLength}
                      {p.truncated ? "✂" : ""}
                    </span>
                    <span className="truncate font-sans">{p.info}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function HexView({ data }: { data: Uint8Array }) {
  const rows: { off: string; hex: string; ascii: string }[] = [];
  for (let i = 0; i < data.length; i += 16) {
    const c = data.subarray(i, i + 16);
    rows.push({
      off: i.toString(16).padStart(4, "0"),
      hex: Array.from(c, (b) => b.toString(16).padStart(2, "0")).join(" ").padEnd(47, " "),
      ascii: Array.from(c, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : ".")).join(""),
    });
  }
  return (
    <div className="num max-h-64 overflow-auto rounded-[3px] border border-border bg-panel-2 p-1.5 text-[11px] leading-[1.45]" aria-label="Hex and ASCII view">
      {rows.map((r) => (
        <div key={r.off} className="flex gap-3 whitespace-pre">
          <span className="text-faint">{r.off}</span>
          <span>{r.hex}</span>
          <span className="text-accent">{r.ascii}</span>
        </div>
      ))}
    </div>
  );
}
