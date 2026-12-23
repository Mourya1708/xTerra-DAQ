"use client";
import Link from "next/link";
import { Circle, Square, Pause } from "lucide-react";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Badge, KeyValue, Metric, Meter, PageHeader, Panel, type Tone } from "@/components/instrumentation/panel";
import { Button } from "@/components/ui/primitives";
import { WaveformChart } from "@/components/charts/waveform-chart";
import { TrendChart } from "@/components/charts/simple-charts";
import { ThermalHeatmap } from "@/features/thermal/heatmap";
import { PipelineDiagram } from "@/features/diagnostics/pipeline";
import { ActiveFaults, RecentEvents } from "@/features/shared/event-list";
import { currentDisplaySource } from "@/lib/live/wave-source";
import { transientMarkers } from "@/features/signals/markers";
import { useDataFreshness, useDiagnosticsStale, useNow, useThemeColors } from "@/lib/hooks/use-live";
import { startRecording, stopRecording } from "@/lib/live/controller";
import { duration, fixed, pct } from "@/lib/utils/format";
import { HW } from "@/lib/config/hardware";

export function OverviewPage() {
  const m = useDaqStore((s) => s.metrics);
  const status = useDaqStore((s) => s.status);
  const diag = useDaqStore((s) => s.diagnostics);
  const faults = useDaqStore((s) => s.activeFaults);
  const paused = useDaqStore((s) => s.visualizationPaused);
  const rec = useDaqStore((s) => s.recording);
  const thermal = useSettingsStore((s) => s.settings.thermal);
  const sensors = thermal.sensors;
  const fresh = useDataFreshness();
  const colors = useThemeColors();
  const now = useNow(500);
  const stale = fresh.stale;
  const dStale = useDiagnosticsStale();
  const noData = !m || status.connection === "disconnected";
  const running = status.acquisition === "running";

  const uptime = running && status.acquisitionStartUs !== null ? (status.deviceTimeUs - status.acquisitionStartUs) / 1e6 : NaN;
  const tempTone: Tone | undefined = m && Number.isFinite(m.maxTempC) ? (m.maxTempC >= thermal.criticalC ? "crit" : m.maxTempC >= thermal.warningC ? "warn" : undefined) : undefined;
  const busTone = (u: number, st: string): Tone => (st === "bus-off" ? "crit" : u > 0.8 || st === "error-passive" ? "warn" : "ok");
  const crit = faults.filter((f) => f.severity === "critical").length;
  const warn = faults.filter((f) => f.severity === "warning").length;
  const live = !noData && running;
  const val = (v: number | undefined, d: number) => (live || stale ? fixed(v ?? NaN, d) : "—");

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Overview" description="Robot power, thermal and communication health together with DAQ pipeline status.">
        {paused && (
          <Badge tone="warn">
            <Pause className="size-3" /> View paused
          </Badge>
        )}
        <Badge tone="muted">Physical V/I: 2 MSPS/ch · Stream: 200 kSPS · Metrics: 4 Hz</Badge>
      </PageHeader>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
        <Metric label="Battery voltage" value={val(m?.voltageV, 2)} unit="V" stale={stale} big />
        <Metric label="Current" value={val(m?.currentA, 1)} unit="A" stale={stale} big sub={m && m.currentA < 0 ? "regenerative" : undefined} />
        <Metric label="Power (inst.)" value={val(m ? m.powerW / 1000 : NaN, 2)} unit="kW" stale={stale} big sub="P = V·I per sample" />
        <Metric label="Power (avg)" value={val(m ? m.avgPowerW / 1000 : NaN, 2)} unit="kW" stale={stale} sub={m ? `E = ${fixed(m.energyWh, 2)} Wh` : undefined} />
        <Metric label="Peak current" value={val(m?.peakCurrentA, 1)} unit="A" stale={stale} tone={m && m.peakCurrentA > 140 ? "warn" : undefined} sub={m ? `min V ${fixed(m.minVoltageV, 2)} V` : undefined} />
        <Metric
          label="Max temperature"
          value={val(m?.maxTempC, 1)}
          unit="°C"
          tone={tempTone}
          stale={stale}
          sub={m && m.maxTempSensor >= 0 ? `${sensors[m.maxTempSensor]?.id} ${sensors[m.maxTempSensor]?.name !== sensors[m.maxTempSensor]?.id ? sensors[m.maxTempSensor]?.name : ""}` : undefined}
        />
        <Metric label="USB throughput" value={diag && !noData ? (diag.usbThroughputBps / 1e6).toFixed(2) : "—"} unit="MB/s" stale={dStale} sub={`target ${HW.usb.applicationThroughputTargetBps / 1e6} MB/s`} />
        <Metric label="CPU utilization" value={diag && !noData ? (diag.cpuUtilization * 100).toFixed(0) : "—"} unit="%" stale={dStale} tone={diag && diag.cpuUtilization > 0.5 ? "warn" : undefined} sub="design target < 50 %" />
        <Metric label="PSRAM backlog" value={diag && !noData ? (diag.psramOccupancy * 100).toFixed(1) : "—"} unit="%" stale={dStale} tone={diag && diag.psramOccupancy > 0.5 ? "warn" : undefined} sub="of 32 MB" />
        <Metric label="Fan" value={diag && !noData ? diag.fanRpm.toFixed(0) : "—"} unit="rpm" stale={dStale} tone={diag && diag.fanRpm < 1000 ? "crit" : undefined} sub={diag ? `board ${diag.internalTempC.toFixed(1)} °C` : undefined} />
        <Metric
          label="CAN bus 1"
          value={m && !noData ? pct(m.can[0].utilization, 1) : "—"}
          tone={m ? busTone(m.can[0].utilization, m.can[0].errorState) : undefined}
          stale={dStale}
          sub={m ? `${m.can[0].errorState} · ${m.can[0].frameRate.toFixed(0)} fps` : undefined}
        />
        <Metric
          label="CAN bus 2"
          value={m && !noData ? pct(m.can[1].utilization, 1) : "—"}
          tone={m ? busTone(m.can[1].utilization, m.can[1].errorState) : undefined}
          stale={dStale}
          sub={m ? `${m.can[1].errorState} · ${m.can[1].frameRate.toFixed(0)} fps` : undefined}
        />
        <Metric
          label="Ethernet"
          value={m && !noData ? (m.ethernet.link ? `${m.ethernet.speedMbps} Mb/s` : "No link") : "—"}
          tone={m && !noData ? (m.ethernet.link ? "ok" : "muted") : undefined}
          stale={dStale}
          sub={m ? `${(m.ethernet.rxRateBps / 1e6).toFixed(1)} Mbit/s rx` : undefined}
        />
        <Metric label="Active faults" value={`${crit} / ${warn}`} unit="crit / warn" tone={crit ? "crit" : warn ? "warn" : "ok"} provenance={null} />
        <Metric label="Acquisition uptime" value={duration(uptime)} provenance={null} sub={status.acquisition} />
        <Metric label="Scenario" value={status.scenario} provenance={null} sub={`${status.scenarioElapsedS.toFixed(0)} s elapsed`} className="[&_.num]:text-[13px]" />
      </div>

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel
          title="Synchronized V / I / P"
          subtitle="last 100 ms · min/max envelope"
          actions={
            <Link href="/signals" className="text-[11px] text-accent hover:underline">
              Open oscilloscope →
            </Link>
          }
          bodyClassName="flex flex-col gap-1 p-1.5"
        >
          {noData ? (
            <NoAcq connected={status.connection !== "disconnected"} />
          ) : (
            <>
              <div className="h-[150px]">
                <WaveformChart source={currentDisplaySource} channels={["voltage"]} view={() => ({ tailS: 0.1 })} live={!paused} markers={transientMarkers} ariaLabel="Battery voltage waveform" fps={20} />
              </div>
              <div className="h-[150px]">
                <WaveformChart source={currentDisplaySource} channels={["current"]} view={() => ({ tailS: 0.1 })} live={!paused} markers={transientMarkers} ariaLabel="Current waveform" fps={20} />
              </div>
              <div className="h-[130px]">
                <WaveformChart source={currentDisplaySource} channels={["power"]} view={() => ({ tailS: 0.1 })} live={!paused} ariaLabel="Instantaneous power waveform (derived V×I)" fps={20} />
              </div>
            </>
          )}
        </Panel>
        <div className="flex min-w-0 flex-col gap-2">
          <Panel title="Thermal (25 ch)" actions={<Link href="/thermal" className="text-[11px] text-accent hover:underline">Details →</Link>}>
            <ThermalHeatmap compact />
          </Panel>
          <Panel title="Active warnings" bodyClassName="max-h-44 overflow-hidden p-1.5">
            <ActiveFaults />
          </Panel>
          <Panel title="Recording" bodyClassName="flex items-center gap-2">
            {rec.active ? (
              <>
                <Circle className="blink size-3 fill-crit text-crit" />
                <span className="num min-w-0 flex-1 truncate text-[12px]">
                  {rec.name || "Session"} · {duration(rec.startedWallMs ? (now - rec.startedWallMs) / 1000 : 0)} · {(rec.bytes / 1e6).toFixed(1)} MB
                </span>
                <Button variant="danger" size="sm" onClick={() => void stopRecording()}>
                  <Square /> Stop
                </Button>
              </>
            ) : (
              <>
                <span className="flex-1 text-[12px] text-muted">{running ? "Not recording" : "Start acquisition to enable recording"}</span>
                <Button size="sm" disabled={!running} onClick={() => void startRecording()}>
                  <Circle className="fill-crit text-crit" /> Record
                </Button>
              </>
            )}
          </Panel>
        </div>
      </div>

      <Panel title="Acquisition pipeline" subtitle="ADC → DMA → SRAM → PSRAM (backlog only) → USB HS → laptop">
        <PipelineDiagram compact />
      </Panel>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
        <Panel title="USB throughput history" bodyClassName="h-40 p-1">
          <TrendChart
            ariaLabel="USB throughput history"
            unit="MB/s"
            series={[
              { field: "usbMBps", label: "USB", color: colors.accent },
              { field: "producedMBps", label: "Produced", color: colors.v },
            ]}
          />
        </Panel>
        <Panel title="CAN utilization" bodyClassName="flex flex-col gap-2">
          {[0, 1].map((b) => {
            const s = m?.can[b];
            return (
              <div key={b} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11.5px]">
                  <span>Bus {b + 1}</span>
                  <span className="num text-muted">
                    {s ? `${pct(s.utilization, 1)} · ${s.frameRate.toFixed(0)} fps · ${s.mode}` : "—"}
                  </span>
                </div>
                <Meter value={s?.utilization ?? 0} warn={0.6} crit={0.8} label={`CAN bus ${b + 1} utilization`} />
              </div>
            );
          })}
          <div className="mt-1">
            {(m?.nodes ?? []).map((n) => (
              <KeyValue key={n.name} k={`${n.name} (bus ${n.bus})`} v={n.status === "ok" ? `${(n.latencyUsAvg / 1000).toFixed(2)} ms` : n.status.toUpperCase()} tone={n.status === "ok" ? undefined : n.status === "late" ? "warn" : "crit"} />
            ))}
          </div>
        </Panel>
        <Panel title="Recent events" bodyClassName="h-40 p-1">
          <RecentEvents limit={40} />
        </Panel>
      </div>
    </div>
  );
}

export function NoAcq({ connected }: { connected: boolean }) {
  return (
    <div className="flex h-full min-h-40 flex-col items-center justify-center gap-1 text-center text-[12px] text-muted">
      <span className="text-[13px] text-text">{connected ? "Acquisition not running" : "Device disconnected"}</span>
      <span>{connected ? "Press Start in the toolbar to acquire simulated V/I data." : "Press Connect in the toolbar to attach the simulated device."}</span>
    </div>
  );
}
