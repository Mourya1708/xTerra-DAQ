"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Download, Pause, Play, Send, Square, Trash2, ArrowDownToLine } from "lucide-react";
import type { CanBusId, CanFrame } from "@/types/daq";
import { canStore } from "@/lib/live/stores";
import { usePolledVersion } from "@/lib/hooks/use-live";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { getDataProvider } from "@/lib/data-provider";
import { Badge, KeyValue, Meter, PageHeader, Panel, type Tone } from "@/components/instrumentation/panel";
import { Button, Checkbox, Field, Input, Segmented, Select, Switch } from "@/components/ui/primitives";
import { FD_LENGTHS, formatCanId, formatHex, parseHexPayload, validateCanFrame, dlcToLength } from "@/lib/can/can-utils";
import { downloadText, fileStamp, pct } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

type BusFilter = "all" | 1 | 2;

export function CanPage() {
  usePolledVersion(() => canStore.version, 4);
  const metrics = useDaqStore((s) => s.metrics);
  const canCfg = useSettingsStore((s) => s.settings.can);
  const patch = useSettingsStore((s) => s.patch);
  const [bus, setBus] = useState<BusFilter>("all");
  const [idQuery, setIdQuery] = useState("");
  const [payloadQuery, setPayloadQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "classic" | "fd" | "error" | "tx">("all");
  const [autoScroll, setAutoScroll] = useState(true);
  const [paused, setPaused] = useState(!canStore.captureEnabled);
  const [selected, setSelected] = useState<CanFrame | null>(null);

  const all = canStore.frames.toArray();
  const frames = useMemo(() => {
    const idq = idQuery.trim().toLowerCase().replace(/^0x/, "");
    const pq = payloadQuery.replace(/[\s:,-]/g, "").toLowerCase();
    return all.filter((f) => {
      if (bus !== "all" && f.bus !== bus) return false;
      if (typeFilter === "classic" && f.fd) return false;
      if (typeFilter === "fd" && !f.fd) return false;
      if (typeFilter === "error" && !f.error) return false;
      if (typeFilter === "tx" && f.direction !== "tx") return false;
      if (idq && !f.id.toString(16).toLowerCase().includes(idq)) return false;
      if (pq && !formatHex(f.data, "").toLowerCase().includes(pq)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canStore.version, bus, idQuery, payloadQuery, typeFilter]);

  const stats = metrics?.can;
  const exportCsv = () => {
    const rows = ["time_s,bus,id,format,direction,type,brs,dlc,length,data,error"];
    for (const f of frames) rows.push(`${(f.timeUs / 1e6).toFixed(6)},${f.bus},${formatCanId(f.id, f.extended)},${f.extended ? "EXT" : "STD"},${f.direction.toUpperCase()},${f.fd ? "FD" : "CAN"},${f.brs ? 1 : 0},${f.dlc},${f.data.length},${formatHex(f.data)},${f.error ?? ""}`);
    downloadText(`xterra-can-${fileStamp()}.csv`, rows.join("\n"));
  };

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="CAN FD Analyzer" description="Two independent CAN FD buses (TCAN1044AVDRQ1) · arbitration 1 Mbps (provisional) · data phase up to 8 Mbps. Simulated traffic only.">
        <Badge tone="muted">History bounded to {(canStore.frames.capacity / 1000).toFixed(0)}k frames</Badge>
      </PageHeader>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {([1, 2] as CanBusId[]).map((b) => {
          const s = stats?.[b - 1];
          const cfg = canCfg[b - 1];
          const tone: Tone = s?.errorState === "bus-off" ? "crit" : s?.errorState === "error-passive" ? "warn" : "ok";
          return (
            <Panel
              key={b}
              title={`Bus ${b}`}
              subtitle={`${cfg.arbitrationBitrate / 1e6} / ${cfg.dataBitrate / 1e6} Mbps`}
              actions={
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className={cfg.mode === "active" ? "text-warn" : "text-muted"}>{cfg.mode === "active" ? "ACTIVE (sim TX)" : "Passive monitor"}</span>
                  <Switch
                    label={`Bus ${b} active mode`}
                    checked={cfg.mode === "active"}
                    onCheckedChange={(v) => {
                      const next = [...canCfg] as typeof canCfg;
                      next[b - 1] = { ...cfg, mode: v ? "active" : "passive" };
                      patch("can", next);
                    }}
                  />
                </div>
              }
              bodyClassName="grid grid-cols-2 gap-x-4 sm:grid-cols-4"
            >
              <div className="col-span-2 flex flex-col gap-1 sm:col-span-4">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted">Bus utilization</span>
                  <span className="num">{s ? pct(s.utilization, 1) : "—"}</span>
                </div>
                <Meter value={s?.utilization ?? 0} warn={0.6} crit={0.8} label={`Bus ${b} utilization`} />
              </div>
              <KeyValue k="Frame rate" v={s ? `${s.frameRate.toFixed(0)} /s` : "—"} />
              <KeyValue k="RX" v={s?.rxCount.toLocaleString() ?? "—"} />
              <KeyValue k="TX" v={s?.txCount.toLocaleString() ?? "—"} />
              <KeyValue k="Error frames" v={s?.errorFrames.toLocaleString() ?? "—"} tone={s && s.errorFrames ? "warn" : undefined} />
              <KeyValue k="TEC" v={s ? s.tec.toFixed(0) : "—"} />
              <KeyValue k="REC" v={s ? s.rec.toFixed(0) : "—"} />
              <KeyValue k="State" v={s?.errorState ?? "—"} tone={s ? tone : undefined} />
              <KeyValue k="Bus-off" v={s?.errorState === "bus-off" ? "YES" : "no"} tone={s?.errorState === "bus-off" ? "crit" : undefined} />
            </Panel>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-2 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel
          title="Frames"
          subtitle={`${frames.length.toLocaleString()} shown of ${all.length.toLocaleString()}`}
          actions={
            <>
              <Button size="sm" active={paused} onClick={() => ((canStore.captureEnabled = paused), setPaused(!paused))}>
                {paused ? <Play /> : <Pause />} {paused ? "Resume" : "Pause"}
              </Button>
              <Button size="sm" active={autoScroll} onClick={() => setAutoScroll(!autoScroll)}>
                <ArrowDownToLine /> Auto-scroll
              </Button>
              <Button size="sm" onClick={() => (canStore.clear(), setSelected(null))}>
                <Trash2 /> Clear
              </Button>
              <Button size="sm" onClick={exportCsv} disabled={!frames.length}>
                <Download /> CSV
              </Button>
            </>
          }
          bodyClassName="flex flex-col gap-1.5 p-1.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <Segmented ariaLabel="Bus filter" value={bus} onChange={setBus} options={[{ value: "all", label: "Combined" }, { value: 1, label: "Bus 1" }, { value: 2, label: "Bus 2" }]} />
            <Input aria-label="Search arbitration ID (hex)" placeholder="ID (hex) e.g. 101" className="w-32" value={idQuery} onChange={(e) => setIdQuery(e.target.value)} />
            <Input aria-label="Payload filter (hex)" placeholder="Payload contains (hex)" className="w-40" value={payloadQuery} onChange={(e) => setPayloadQuery(e.target.value)} />
            <Select aria-label="Frame type filter" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}>
              <option value="all">All types</option>
              <option value="classic">Classical CAN</option>
              <option value="fd">CAN FD</option>
              <option value="error">Errors only</option>
              <option value="tx">TX only</option>
            </Select>
          </div>
          <FrameTable frames={frames} autoScroll={autoScroll && !paused} selected={selected} onSelect={setSelected} />
        </Panel>
        <div className="flex min-w-0 flex-col gap-2">
          <Panel title="Frame inspector" bodyClassName="py-1">
            {selected ? (
              <>
                <KeyValue k="Timestamp" v={`${(selected.timeUs / 1e6).toFixed(6)} s`} />
                <KeyValue k="Bus / direction" v={`${selected.bus} / ${selected.direction.toUpperCase()}`} />
                <KeyValue k="Arbitration ID" v={`${formatCanId(selected.id, selected.extended)} (${selected.extended ? "29-bit extended" : "11-bit standard"})`} />
                <KeyValue k="Format" v={selected.fd ? `CAN FD${selected.brs ? " + BRS" : ""}` : "Classical CAN"} />
                <KeyValue k="DLC → length" v={`${selected.dlc} → ${dlcToLength(selected.dlc, selected.fd)} bytes`} />
                <KeyValue k="ESI" v={selected.esi ? "error passive" : "error active"} />
                <KeyValue k="Wire time (est.)" v={`${selected.durationUs.toFixed(1)} µs`} />
                <KeyValue k="Error" v={selected.error ?? "none"} tone={selected.error ? "crit" : undefined} />
                <pre className="num mt-1.5 whitespace-pre-wrap break-all rounded-[3px] border border-border bg-panel-2 p-1.5 text-[11px]">{hexDump(selected.data)}</pre>
              </>
            ) : (
              <p className="p-2 text-[11.5px] text-muted">Select a frame to inspect.</p>
            )}
          </Panel>
          <TransmitPanel />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-2">
        <IdStatsPanel bus={bus} />
        <Panel title="Request / reply nodes (simulated health)" bodyClassName="overflow-x-auto p-0">
          <table className="num w-full text-[11.5px]">
            <thead className="bg-panel-2 text-[10.5px] uppercase text-muted">
              <tr>
                {["Node", "Bus", "Req → Reply", "Latency avg", "Latency max", "Timeouts", "Last reply", "Status"].map((h) => (
                  <th key={h} className="px-2 py-1 text-left font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(metrics?.nodes ?? []).map((n) => (
                <tr key={n.name} className="border-t border-border/60">
                  <td className="px-2 py-1 font-sans">{n.name}</td>
                  <td className="px-2">{n.bus}</td>
                  <td className="px-2">
                    {formatCanId(n.requestId, false)} → {formatCanId(n.replyId, false)}
                  </td>
                  <td className="px-2">{(n.latencyUsAvg / 1000).toFixed(3)} ms</td>
                  <td className="px-2">{(n.latencyUsMax / 1000).toFixed(3)} ms</td>
                  <td className={cn("px-2", n.timeouts && "text-crit")}>{n.timeouts}</td>
                  <td className="px-2">{n.lastReplyUs ? `${(n.lastReplyUs / 1e6).toFixed(2)} s` : "—"}</td>
                  <td className="px-2">
                    <Badge tone={n.status === "ok" ? "ok" : n.status === "late" ? "warn" : "crit"}>{n.status.toUpperCase()}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}

function hexDump(d: Uint8Array): string {
  const lines: string[] = [];
  for (let i = 0; i < d.length; i += 16) {
    const chunk = d.subarray(i, i + 16);
    lines.push(`${i.toString(16).padStart(2, "0")}: ${formatHex(chunk)}`);
  }
  return lines.join("\n") || "(no payload)";
}

const COLS = "grid-cols-[96px_34px_92px_38px_34px_40px_34px_34px_34px_minmax(160px,1fr)_46px]";

function FrameTable({ frames, autoScroll, selected, onSelect }: { frames: CanFrame[]; autoScroll: boolean; selected: CanFrame | null; onSelect: (f: CanFrame) => void }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: frames.length, getScrollElement: () => parentRef.current, estimateSize: () => 20, overscan: 20 });
  useEffect(() => {
    if (autoScroll && frames.length) v.scrollToIndex(frames.length - 1, { align: "end" });
  }, [frames.length, autoScroll, v]);
  return (
    <div className="flex min-h-0 flex-col overflow-x-auto rounded-[3px] border border-border">
      <div className="min-w-[760px]">
        <div className={cn("num grid h-6 items-center gap-1 border-b border-border bg-panel-2 px-2 text-[10px] uppercase text-muted", COLS)} role="row">
          <span>Time (s)</span>
          <span>Bus</span>
          <span>ID</span>
          <span>Fmt</span>
          <span>Dir</span>
          <span>Type</span>
          <span>BRS</span>
          <span>DLC</span>
          <span>Len</span>
          <span>Data</span>
          <span>Err</span>
        </div>
        <div ref={parentRef} className="h-[360px] overflow-y-auto" role="table" aria-label="CAN frames" aria-rowcount={frames.length}>
          {frames.length === 0 ? (
            <p className="p-4 text-center text-[12px] text-muted">No frames. Start acquisition to capture simulated CAN traffic.</p>
          ) : (
            <div style={{ height: v.getTotalSize(), position: "relative" }}>
              {v.getVirtualItems().map((it) => {
                const f = frames[it.index];
                return (
                  <div
                    key={it.key}
                    role="row"
                    onClick={() => onSelect(f)}
                    className={cn(
                      "num absolute left-0 grid w-full cursor-pointer items-center gap-1 px-2 text-[11px] hover:bg-panel-3",
                      COLS,
                      f.error && "text-crit",
                      f.direction === "tx" && "text-warn",
                      selected?.seq === f.seq && "bg-accent-soft",
                    )}
                    style={{ top: it.start, height: it.size }}
                  >
                    <span>{(f.timeUs / 1e6).toFixed(6)}</span>
                    <span>{f.bus}</span>
                    <span>{formatCanId(f.id, f.extended)}</span>
                    <span>{f.extended ? "EXT" : "STD"}</span>
                    <span>{f.direction.toUpperCase()}</span>
                    <span>{f.fd ? "FD" : "CAN"}</span>
                    <span>{f.brs ? "✓" : ""}</span>
                    <span>{f.dlc}</span>
                    <span>{f.data.length}</span>
                    <span className="truncate">{formatHex(f.data)}</span>
                    <span>{f.error ?? ""}</span>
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

function IdStatsPanel({ bus }: { bus: BusFilter }) {
  const list = [...canStore.idStats.values()].filter((s) => bus === "all" || s.bus === bus).sort((a, b) => a.bus - b.bus || a.id - b.id);
  return (
    <Panel title="Frame-frequency analysis" subtitle="per arbitration ID" bodyClassName="max-h-72 overflow-auto p-0">
      <table className="num w-full text-[11.5px]">
        <thead className="sticky top-0 bg-panel-2 text-[10.5px] uppercase text-muted">
          <tr>
            {["Bus", "ID", "Type", "Count", "Rate", "Period avg", "min", "max", "Jitter"].map((h) => (
              <th key={h} className="px-2 py-1 text-left font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.key} className="border-t border-border/60">
              <td className="px-2 py-0.5">{s.bus}</td>
              <td className="px-2">{formatCanId(s.id, s.extended)}</td>
              <td className="px-2">{s.fd ? "FD" : "CAN"}</td>
              <td className="px-2">{s.count.toLocaleString()}</td>
              <td className="px-2">{s.periodAvgUs ? `${(1e6 / s.periodAvgUs).toFixed(1)} Hz` : "—"}</td>
              <td className="px-2">{s.periodAvgUs ? `${(s.periodAvgUs / 1000).toFixed(2)} ms` : "—"}</td>
              <td className="px-2">{Number.isFinite(s.periodMinUs) ? (s.periodMinUs / 1000).toFixed(2) : "—"}</td>
              <td className="px-2">{s.periodMaxUs ? (s.periodMaxUs / 1000).toFixed(2) : "—"}</td>
              <td className="px-2">{s.periodAvgUs && Number.isFinite(s.periodMinUs) ? `${(((s.periodMaxUs - s.periodMinUs) / s.periodAvgUs) * 100).toFixed(0)} %` : "—"}</td>
            </tr>
          ))}
          {!list.length && (
            <tr>
              <td colSpan={9} className="p-3 text-center text-muted">
                No frames received.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Panel>
  );
}

function TransmitPanel() {
  const canCfg = useSettingsStore((s) => s.settings.can);
  const notify = useDaqStore((s) => s.notify);
  const [bus, setBus] = useState<CanBusId>(1);
  const [idText, setIdText] = useState("321");
  const [extended, setExtended] = useState(false);
  const [fd, setFd] = useState(true);
  const [brs, setBrs] = useState(true);
  const [payload, setPayload] = useState("DE AD BE EF 01 02 03 04 05 06 07 08");
  const [period, setPeriod] = useState("100");
  const [, setTick] = useState(0);
  const id = parseInt(idText.replace(/^0x/i, ""), 16);
  const data = parseHexPayload(payload);
  const errors = data ? validateCanFrame({ id: Number.isNaN(id) ? -1 : id, extended, fd, brs: fd && brs, data }) : ["Payload must be hex bytes, e.g. 'DE AD BE EF'."];
  const active = canCfg[bus - 1].mode === "active";
  const periodic = getDataProvider().listPeriodicCan();

  const send = async (withPeriod: boolean) => {
    if (!data) return;
    const r = await getDataProvider().transmitCan({ bus, id, extended, fd, brs: fd && brs, data, periodMs: withPeriod ? Number(period) : undefined });
    if (!r.ok) notify("error", r.error ?? "Transmit failed");
    else notify("success", withPeriod ? `Periodic transmission started (${period} ms)` : "Frame queued (simulated)");
    setTick((t) => t + 1);
  };

  return (
    <Panel title="Simulated transmission" subtitle={active ? "bus in active simulated mode" : "bus passive — TX blocked"} bodyClassName="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-2">
        <Field label="Bus">
          <Select value={bus} onChange={(e) => setBus(Number(e.target.value) as CanBusId)}>
            <option value={1}>Bus 1</option>
            <option value={2}>Bus 2</option>
          </Select>
        </Field>
        <Field label="ID (hex)" className="col-span-2">
          <Input value={idText} onChange={(e) => setIdText(e.target.value)} invalid={errors.some((e) => e.includes("dentifier"))} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-3">
        <Checkbox label="Extended (29-bit)" checked={extended} onChange={setExtended} />
        <Checkbox label="CAN FD" checked={fd} onChange={(v) => (setFd(v), v || setBrs(false))} />
        <Checkbox label="BRS" checked={brs && fd} disabled={!fd} onChange={setBrs} />
      </div>
      <Field label={`Payload (${data?.length ?? "?"} bytes → DLC ${data && !errors.some((e) => e.includes("payload") || e.includes("Payload")) ? (fd ? FD_LENGTHS.indexOf(data.length as (typeof FD_LENGTHS)[number]) : data.length) : "—"})`} hint={fd ? `Legal FD lengths: ${FD_LENGTHS.join(", ")}` : "Classical: 0–8 bytes"}>
        <Input value={payload} onChange={(e) => setPayload(e.target.value)} className="num" />
      </Field>
      {errors.length > 0 && (
        <ul className="text-[11px] text-crit">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {!active && <p className="text-[11px] text-warn">Bus {bus} is in passive monitoring mode. Enable active (simulated) mode on the bus card to transmit.</p>}
      <div className="flex items-end gap-2">
        <Button variant="primary" disabled={!active || errors.length > 0} onClick={() => void send(false)}>
          <Send /> Send once
        </Button>
        <Field label="Period (ms)">
          <Input type="number" value={period} onChange={(e) => setPeriod(e.target.value)} className="w-20" />
        </Field>
        <Button disabled={!active || errors.length > 0} onClick={() => void send(true)}>
          Start periodic
        </Button>
      </div>
      {periodic.length > 0 && (
        <ul className="flex flex-col gap-1">
          {periodic.map((p) => (
            <li key={p.id} className="num flex items-center justify-between rounded-[3px] border border-border bg-panel-2 px-2 py-1 text-[11px]">
              <span>
                Bus {p.request.bus} · {formatCanId(p.request.id, p.request.extended)} · every {p.request.periodMs} ms
              </span>
              <Button size="sm" variant="danger" onClick={() => void getDataProvider().stopPeriodicCan(p.id).then(() => setTick((t) => t + 1))}>
                <Square /> Stop
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
