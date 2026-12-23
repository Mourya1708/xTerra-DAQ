"use client";
import { Wrench } from "lucide-react";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Badge, KeyValue, Metric, PageHeader, Panel, ProvenanceBadge } from "@/components/instrumentation/panel";
import { Button } from "@/components/ui/primitives";
import { TrendChart } from "@/components/charts/simple-charts";
import { PipelineDiagram } from "./pipeline";
import { ActiveFaults, RecentEvents } from "@/features/shared/event-list";
import { useDataFreshness, useDiagnosticsStale, useThemeColors } from "@/lib/hooks/use-live";
import { HW, MCU_PROFILES, SPEC_TABLE, estimateProducedRate } from "@/lib/config/hardware";
import { getDataProvider } from "@/lib/data-provider";
import { bytesPerSec } from "@/lib/utils/format";
import { FAN_MODEL } from "@/lib/simulation/scenarios";

const DIAG_CODES = new Set(["HOST_STALL", "PSRAM_HIGH", "DATA_LOSS", "USB_LINK_LOST", "FAN_FAULT", "INTERNAL_TEMP_WARNING", "INTERNAL_TEMP_CRITICAL", "SAFE_SHUTDOWN", "ACQ_STOPPED", "CAN_BUS_OFF", "CAN_HIGH_LOAD", "ETH_BURST"]);

export function DiagnosticsPage() {
  const d = useDaqStore((s) => s.diagnostics);
  const m = useDaqStore((s) => s.metrics);
  const status = useDaqStore((s) => s.status);
  const profileId = useSettingsStore((s) => s.settings.mcuProfile);
  const colors = useThemeColors();
  const fresh = useDataFreshness();
  const diagStale = useDiagnosticsStale();
  const stale = diagStale;
  const prof = MCU_PROFILES[profileId];
  const budget = estimateProducedRate({ viActive: true, canFramesPerS: (m?.can[0].frameRate ?? 1400) + (m?.can[1].frameRate ?? 560), ethBytesPerS: 300 * 152, auxBytesPerS: 2000 });
  const v = (x: number | undefined, f: (n: number) => string) => (d && x !== undefined && Number.isFinite(x) ? f(x) : "—");

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="System Diagnostics" description="DAQ health, data pipeline, buffers and protection state.">
        <div className="flex items-center gap-1 text-[10.5px] text-muted">
          <ProvenanceBadge kind="simulated" /> live simulated <ProvenanceBadge kind="design-spec" /> design spec <ProvenanceBadge kind="estimate" /> estimate <ProvenanceBadge kind="pending" /> validation pending
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-8">
        <Metric label="MCU clock" value={`${prof.frequencyHz / 1e6}`} unit="MHz" provenance={prof.qualified ? "design-spec" : "pending"} sub={prof.qualified ? `${HW.mcu.part}` : "400 MHz qualification pending"} />
        <Metric label="CPU utilization" value={v(d?.cpuUtilization, (x) => (x * 100).toFixed(1))} unit="%" stale={stale} tone={d && d.cpuUtilization > HW.cpu.utilizationTarget ? "warn" : undefined} sub="target < 50 % (reference)" />
        <Metric label="USB link" value={status.connection === "connected" ? "HS 480 Mb/s" : status.connection === "link-lost" ? "LOST" : "—"} tone={status.connection === "connected" ? "ok" : status.connection === "link-lost" ? "crit" : undefined} provenance={null} sub={`${HW.usb.isolator} isolated`} />
        <Metric label="USB throughput" value={v(d?.usbThroughputBps, (x) => (x / 1e6).toFixed(2))} unit="MB/s" stale={stale} sub={`target ${HW.usb.applicationThroughputTargetBps / 1e6} MB/s (est.)`} />
        <Metric label="USB current adv." value={v(d?.usbCurrentAdvertisementMa, (x) => (x / 1000).toFixed(1))} unit="A" stale={stale} sub="host advertisement (sim)" />
        <Metric label="Est. input current" value={v(d?.usbInputCurrentA, (x) => x.toFixed(2))} unit="A" stale={stale} provenance="estimate" sub={`max ${HW.usb.maxInputCurrentA} A`} />
        <Metric label="Fan" value={v(d?.fanRpm, (x) => x.toFixed(0))} unit="rpm" stale={stale} tone={d && d.fanRpm < FAN_MODEL.stallDetectRpm ? "crit" : undefined} sub={`tach ${HW.fan.tachPin}`} />
        <Metric label="Internal temp" value={v(d?.internalTempC, (x) => x.toFixed(1))} unit="°C" stale={stale} tone={d ? (d.internalTempC > FAN_MODEL.criticalC ? "crit" : d.internalTempC > FAN_MODEL.warningC ? "warn" : undefined) : undefined} sub={`warn ${FAN_MODEL.warningC} / crit ${FAN_MODEL.criticalC} °C`} />
      </div>

      <Panel title="Data pipeline" subtitle="ADC / peripherals → DMA → internal SRAM → external PSRAM (backlog only) → USB HS → laptop" help="PSRAM is used only when USB cannot drain the SRAM buffers (link loss or host back-pressure). In normal operation data flows SRAM → USB directly.">
        <PipelineDiagram />
      </Panel>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
        <Panel title="Buffer occupancy" bodyClassName="h-48 p-1">
          <TrendChart
            ariaLabel="Buffer occupancy history"
            unit="%"
            yRange={[0, 105]}
            series={[
              { field: "sram", label: "SRAM", color: colors.i },
              { field: "psram", label: "PSRAM", color: colors.warn },
              { field: "hostQueue", label: "Host queue", color: colors.p },
            ]}
          />
        </Panel>
        <Panel title="Throughput" bodyClassName="h-48 p-1">
          <TrendChart
            ariaLabel="Throughput history"
            unit="MB/s"
            series={[
              { field: "producedMBps", label: "Produced", color: colors.v },
              { field: "usbMBps", label: "USB", color: colors.accent },
            ]}
            reference={{ value: HW.usb.applicationThroughputTargetBps / 1e6, label: "35 MB/s target" }}
          />
        </Panel>
        <Panel title="CPU utilization" bodyClassName="h-48 p-1">
          <TrendChart ariaLabel="CPU utilization history" unit="%" yRange={[0, 100]} series={[{ field: "cpu", label: "CPU", color: colors.ok }]} reference={{ value: 50, label: "50 % design target (reference)" }} />
        </Panel>
      </div>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_1fr_1fr]">
        <Panel title="Integrity counters" bodyClassName="py-1">
          <KeyValue k="ADC acquisition" v={d?.adcStatus ?? "—"} tone={d?.adcStatus === "running" ? "ok" : d?.adcStatus === "fault" ? "crit" : undefined} />
          <KeyValue k="Power-good" v={d ? (d.powerGood ? "OK" : "FAIL") : "—"} tone={d?.powerGood ? "ok" : undefined} />
          <KeyValue k="eFuse" v={d ? (d.efuseOk ? "OK" : "TRIPPED") : "—"} tone={d?.efuseOk ? "ok" : undefined} />
          <KeyValue k="DMA overruns" v={d?.dmaOverruns ?? "—"} tone={d && d.dmaOverruns ? "warn" : undefined} />
          <KeyValue k="CRC errors" v={d?.crcErrors ?? "—"} />
          <KeyValue k="Sequence gaps" v={d?.sequenceGaps ?? "—"} tone={d && d.sequenceGaps ? "warn" : undefined} />
          <KeyValue k="Lost samples" v={d ? d.lostSamples.toLocaleString() : "—"} tone={d && d.lostSamples ? "crit" : undefined} />
          <KeyValue k="CAN 1 errors (TEC/REC)" v={m ? `${m.can[0].errorFrames} (${m.can[0].tec.toFixed(0)}/${m.can[0].rec.toFixed(0)})` : "—"} />
          <KeyValue k="CAN 2 errors (TEC/REC)" v={m ? `${m.can[1].errorFrames} (${m.can[1].tec.toFixed(0)}/${m.can[1].rec.toFixed(0)})` : "—"} />
          <KeyValue k="Ethernet FCS / dropped" v={m ? `${m.ethernet.fcsErrors} / ${m.ethernet.droppedCaptures}` : "—"} />
          <KeyValue k="Safe shutdown" v={status.safeShutdownLatched ? "LATCHED" : "not latched"} tone={status.safeShutdownLatched ? "crit" : "ok"} />
          <KeyValue k="Optional loads" v={status.optionalLoadsEnabled ? "enabled" : "DISABLED"} tone={status.optionalLoadsEnabled ? undefined : "warn"} />
        </Panel>
        <Panel title="Fan & board thermal" subtitle="illustrative, time-accelerated model" bodyClassName="flex h-64 flex-col gap-1 p-1">
          <div className="min-h-0 flex-1">
            <TrendChart ariaLabel="Board temperature history" unit="°C" series={[{ field: "boardTemp", label: "Board", color: colors.crit }]} reference={{ value: FAN_MODEL.criticalC, label: "critical" }} />
          </div>
          <div className="flex items-center gap-2 px-1">
            <Button size="sm" onClick={() => void getDataProvider().restoreFan()} title="Simulated service action: restore the fan">
              <Wrench /> Simulate fan repair
            </Button>
            <span className="text-[10.5px] text-faint">Clearing a latched shutdown needs fan OK and board &lt; {FAN_MODEL.recoveryBelowC} °C.</span>
          </div>
        </Panel>
        <Panel title="Data-rate budget" subtitle="engineering estimate" bodyClassName="py-1">
          <KeyValue k="V/I (2 × 2 MSPS × 24 bit)" v={bytesPerSec(budget.viBps)} />
          <KeyValue k="Thermistors (2 500/s)" v={bytesPerSec(budget.thermalBps)} />
          <KeyValue k="CAN (current traffic)" v={bytesPerSec(budget.canBps)} />
          <KeyValue k="Ethernet captures" v={bytesPerSec(budget.ethBps)} />
          <KeyValue k="AUX events" v={bytesPerSec(budget.auxBps)} />
          <KeyValue k="Framing (≈4 %)" v={bytesPerSec(budget.framingBps)} />
          <KeyValue k="Total" v={bytesPerSec(budget.total)} tone="accent" />
          <KeyValue k="Design estimate" v={bytesPerSec(HW.aggregateDataRateBps)} />
          <KeyValue k="USB headroom vs 35 MB/s" v={`${((1 - budget.total / HW.usb.applicationThroughputTargetBps) * 100).toFixed(0)} %`} />
          <KeyValue k="PSRAM backlog capacity" v={`≈ ${(HW.memory.psramBytes / budget.total).toFixed(2)} s at full rate`} />
        </Panel>
      </div>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        <Panel title="Active faults" bodyClassName="max-h-56 overflow-hidden p-1">
          <ActiveFaults />
        </Panel>
        <Panel title="Fault history" bodyClassName="h-56 p-1">
          <RecentEvents limit={200} filter={(e) => DIAG_CODES.has(e.code) || e.severity !== "info"} />
        </Panel>
      </div>
      <Panel title="System specification" subtitle="authoritative configuration (lib/config/hardware.ts)" bodyClassName="grid grid-cols-1 gap-x-6 md:grid-cols-2">
        {SPEC_TABLE.map((r) => (
          <div key={r.parameter} className="flex items-center gap-2 border-b border-border/60 py-[3px] text-[11.5px]">
            <span className="w-48 shrink-0 text-muted">{r.parameter}</span>
            <span className="min-w-0 flex-1 truncate">{r.value}</span>
            <ProvenanceBadge kind={r.provenance} />
          </div>
        ))}
      </Panel>
      {fresh.stale && <Badge tone="warn">Measurement stream: {fresh.reason}</Badge>}
    </div>
  );
}
