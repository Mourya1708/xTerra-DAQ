"use client";
import { useCallback, useMemo, useState } from "react";
import type uPlot from "uplot";
import type { SensorGroup, ThermalConfig } from "@/types/daq";
import { useSettingsStore } from "@/stores/settings-store";
import { useCalibrationStore, isCalibrationValid } from "@/stores/calibration-store";
import { thermalStore } from "@/lib/live/stores";
import { usePolledVersion, useThemeColors, useDataFreshness } from "@/lib/hooks/use-live";
import { Badge, Metric, PageHeader, Panel, type Tone } from "@/components/instrumentation/panel";
import { Button, Field, Input, Segmented, Select } from "@/components/ui/primitives";
import { UPlotChart, axis, gapsToNull } from "@/components/charts/uplot-chart";
import { ThermalHeatmap, HEALTH_LABEL } from "./heatmap";
import { SENSOR_GROUPS } from "@/lib/config/defaults";
import { validateThermal } from "@/lib/config/validation";
import { fmtNum } from "@/components/charts/waveform-chart";
import { cn } from "@/lib/utils/cn";

const PALETTE = ["#45cfe0", "#e8cf5a", "#d37ef0", "#ff9b5e", "#7ee787", "#6aa2ff", "#ff6b9a", "#b8e05a", "#c0a7ff", "#5ad1a6"];
const HEALTH_TONE: Record<string, Tone> = { ok: "ok", warning: "warn", critical: "crit", open: "crit", short: "crit", uncalibrated: "muted" };

export function ThermalPage() {
  usePolledVersion(() => thermalStore.version, 2);
  const thermal = useSettingsStore((s) => s.settings.thermal);
  const patch = useSettingsStore((s) => s.patch);
  const records = useCalibrationStore((s) => s.records);
  const fresh = useDataFreshness();
  const [selected, setSelected] = useState<number[]>([13, 0, 8]);
  const [windowS, setWindowS] = useState(60);
  const [groupFilter, setGroupFilter] = useState<SensorGroup | "all">("all");
  const [thr, setThr] = useState({ warningC: thermal.warningC, criticalC: thermal.criticalC, rateWarningCPerS: thermal.rateWarningCPerS });
  const thrErrs = validateThermal({ ...thermal, ...thr });

  const n = thermalStore.n;
  const temps = Array.from({ length: n }, (_, i) => thermalStore.latestT[i]);
  const finite = temps.filter(Number.isFinite);
  const maxT = finite.length ? Math.max(...finite) : NaN;
  const minT = finite.length ? Math.min(...finite) : NaN;
  const avgT = finite.length ? finite.reduce((a, b) => a + b, 0) / finite.length : NaN;
  const rates = Array.from({ length: n }, (_, i) => thermalStore.rateOfRise(i));
  const maxRate = Math.max(...rates.filter(Number.isFinite), -Infinity);
  const maxRateIdx = rates.indexOf(maxRate);
  const faults = Array.from({ length: n }, (_, i) => thermalStore.electrical[i]).filter((e) => e !== "ok").length;
  const has = thermalStore.version > 0;

  const toggleSel = (i: number) => setSelected((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i].slice(-10)));
  const updateSensor = (i: number, p: Partial<ThermalConfig["sensors"][number]>) => {
    const sensors = thermal.sensors.map((s) => (s.index === i ? { ...s, ...p } : s));
    patch("thermal", { ...thermal, sensors });
  };

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Thermal Monitoring" description="25 NTC thermistor channels · 100 Hz per channel (10 ms scan, 2 500 readings/s) · −20 … 200 °C. UI refresh 2 Hz.">
        <Badge tone="muted">Sensor names/groups are editable; positions are not assumed</Badge>
      </PageHeader>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
        <Metric label="Max temperature" value={has ? fmtT(maxT) : "—"} unit="°C" stale={fresh.stale} tone={maxT >= thermal.criticalC ? "crit" : maxT >= thermal.warningC ? "warn" : undefined} sub={has ? thermal.sensors[temps.indexOf(maxT)]?.id : undefined} />
        <Metric label="Min temperature" value={has ? fmtT(minT) : "—"} unit="°C" stale={fresh.stale} />
        <Metric label="Average" value={has ? fmtT(avgT) : "—"} unit="°C" stale={fresh.stale} sub={`${finite.length} valid ch`} />
        <Metric label="Max rate of rise" value={has && Number.isFinite(maxRate) ? maxRate.toFixed(2) : "—"} unit="°C/s" stale={fresh.stale} tone={maxRate > thermal.rateWarningCPerS ? "warn" : undefined} sub={maxRateIdx >= 0 ? thermal.sensors[maxRateIdx]?.id : undefined} />
        <Metric label="Open / short" value={String(faults)} tone={faults ? "crit" : "ok"} sub="electrical faults" />
        <Metric label="Calibrated" value={`${records.filter((r) => isCalibrationValid(r)).length} / 25`} provenance={null} sub="two-point, valid" />
      </div>

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[420px_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <Panel title="Heatmap" subtitle="click to add/remove from comparison plot">
            <ThermalHeatmap onSelect={toggleSel} selected={selected[selected.length - 1]} hz={2} />
            <div className="mt-2 flex items-center gap-2 text-[10.5px] text-muted">
              <span>−20</span>
              <div className="h-2 flex-1 rounded" style={{ background: "linear-gradient(90deg, rgb(40,70,140), rgb(30,120,150), rgb(40,150,110), rgb(215,165,55), rgb(235,85,70), rgb(170,30,60))" }} />
              <span>200 °C</span>
            </div>
          </Panel>
          <Panel title="Thresholds" bodyClassName="flex flex-col gap-2">
            <div className="grid grid-cols-3 gap-2">
              <Field label="Warning °C" error={thrErrs["thermal.warningC"]}>
                <Input type="number" value={thr.warningC} onChange={(e) => setThr({ ...thr, warningC: e.target.valueAsNumber })} />
              </Field>
              <Field label="Critical °C" error={thrErrs["thermal.criticalC"]}>
                <Input type="number" value={thr.criticalC} onChange={(e) => setThr({ ...thr, criticalC: e.target.valueAsNumber })} />
              </Field>
              <Field label="Rise °C/s" error={thrErrs["thermal.rateWarningCPerS"]}>
                <Input type="number" step={0.1} value={thr.rateWarningCPerS} onChange={(e) => setThr({ ...thr, rateWarningCPerS: e.target.valueAsNumber })} />
              </Field>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" disabled={Object.keys(thrErrs).length > 0} onClick={() => patch("thermal", { ...thermal, ...thr })}>
                Apply thresholds
              </Button>
              <span className="self-center text-[10.5px] text-faint">Alarms are evaluated host-side on calibrated readings.</span>
            </div>
          </Panel>
        </div>
        <Panel
          title="Temperature history"
          subtitle={`${selected.length} channel(s) · 100 Hz data, plotted with min/max decimation`}
          actions={
            <>
              <Segmented size="sm" ariaLabel="History window" value={windowS} onChange={setWindowS} options={[10, 30, 60, 120].map((v) => ({ value: v, label: `${v}s` }))} />
              <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
                Clear
              </Button>
            </>
          }
          bodyClassName="flex flex-col p-1"
        >
          <div className="flex flex-wrap gap-1 px-1 pb-1">
            {selected.map((i, k) => (
              <button key={i} type="button" onClick={() => toggleSel(i)} className="num rounded-[2px] border px-1 text-[10.5px]" style={{ borderColor: PALETTE[k % PALETTE.length], color: PALETTE[k % PALETTE.length] }}>
                {thermal.sensors[i].id} ×
              </button>
            ))}
          </div>
          <div className="h-[330px] min-h-0">
            <ThermalHistory channels={selected} windowS={windowS} warn={thermal.warningC} crit={thermal.criticalC} />
          </div>
        </Panel>
      </div>

      <Panel
        title="Sensors"
        actions={
          <Select aria-label="Filter by group" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value as SensorGroup | "all")} className="h-6">
            <option value="all">All groups</option>
            {SENSOR_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </Select>
        }
        bodyClassName="overflow-x-auto p-0"
      >
        <table className="w-full min-w-[900px] text-[11.5px]">
          <thead className="sticky top-0 bg-panel-2 text-[10.5px] uppercase tracking-wide text-muted">
            <tr>
              {["", "ID", "Name", "Group", "Temp °C", "R (Ω)", "Rise °C/s", "Session min / max", "Health", "Calibration"].map((h) => (
                <th key={h} className="px-2 py-1.5 text-left font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {thermal.sensors
              .filter((s) => groupFilter === "all" || s.group === groupFilter)
              .map((s) => {
                const i = s.index;
                const t = thermalStore.latestT[i];
                const r = thermalStore.latestR[i];
                const cal = isCalibrationValid(records[i]);
                const h = thermalStore.health(i, thermal.warningC, thermal.criticalC, cal);
                const rate = rates[i];
                return (
                  <tr key={i} className={cn("border-t border-border/60", selected.includes(i) && "bg-accent-soft/40")}>
                    <td className="px-2">
                      <input type="checkbox" aria-label={`Plot ${s.id}`} checked={selected.includes(i)} onChange={() => toggleSel(i)} className="accent-[var(--accent)]" />
                    </td>
                    <td className="num px-2 font-semibold">{s.id}</td>
                    <td className="px-2 py-0.5">
                      <Input aria-label={`${s.id} name`} defaultValue={s.name} className="h-6 w-36" onBlur={(e) => e.target.value.trim() && e.target.value !== s.name && updateSensor(i, { name: e.target.value.trim() })} />
                    </td>
                    <td className="px-2">
                      <Select aria-label={`${s.id} group`} value={s.group} className="h-6" onChange={(e) => updateSensor(i, { group: e.target.value as SensorGroup })}>
                        {SENSOR_GROUPS.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.label}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className={cn("num px-2 text-right", h === "critical" ? "text-crit" : h === "warning" ? "text-warn" : "text-strong")}>{has ? fmtT(t) : "—"}</td>
                    <td className="num px-2 text-right text-muted">{!has ? "—" : Number.isFinite(r) ? (r >= 1000 ? `${(r / 1000).toFixed(3)} k` : r.toFixed(1)) : "∞ (open)"}</td>
                    <td className={cn("num px-2 text-right", rate > thermal.rateWarningCPerS ? "text-warn" : "text-muted")}>{Number.isFinite(rate) ? rate.toFixed(3) : "—"}</td>
                    <td className="num px-2 text-muted">{Number.isFinite(thermalStore.sessionMin[i]) ? `${thermalStore.sessionMin[i].toFixed(1)} / ${thermalStore.sessionMax[i].toFixed(1)}` : "—"}</td>
                    <td className="px-2">{has ? <Badge tone={HEALTH_TONE[h]}>{HEALTH_LABEL[h]}</Badge> : "—"}</td>
                    <td className="px-2 text-[11px]">{cal ? <span className="text-ok">2-pt · {new Date(records[i].calibratedAtIso).toLocaleDateString()}</span> : <span className="text-muted">default β={records[i].beta.toFixed(0)}</span>}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

function fmtT(t: number): string {
  return Number.isFinite(t) ? t.toFixed(2) : "—";
}

function ThermalHistory({ channels, windowS, warn, crit }: { channels: number[]; windowS: number; warn: number; crit: number }) {
  const colors = useThemeColors();
  const key = channels.join(",");
  const makeOptions = useCallback(
    (size: { width: number; height: number }): uPlot.Options => ({
      width: size.width,
      height: size.height,
      legend: { show: false },
      padding: [6, 8, 0, 0],
      cursor: { drag: { x: false, y: false }, points: { show: false } },
      scales: { x: { time: false }, y: { range: (_u, mn, mx) => [Math.min(Number.isFinite(mn) ? mn - 2 : 20, 20), Math.max(Number.isFinite(mx) ? mx + 3 : 50, warn + 5)] } },
      axes: [axis(colors, { size: 26, values: (_u, t) => t.map((v) => (v === null ? "" : `${v.toFixed(0)}s`)) }), axis(colors, { size: 42, label: "°C", labelSize: 10, values: (_u, t) => t.map(fmtNum) })],
      series: [{}, ...channels.map((_c, k) => ({ stroke: PALETTE[k % PALETTE.length], width: 1.3, points: { show: false } }))],
      hooks: {
        draw: [
          (u) => {
            const ctx = u.ctx;
            const dpr = devicePixelRatio || 1;
            ctx.save();
            for (const [v, c] of [
              [warn, colors.warn],
              [crit, colors.crit],
            ] as const) {
              const y = u.valToPos(v, "y", true);
              if (y < u.bbox.top || y > u.bbox.top + u.bbox.height) continue;
              ctx.strokeStyle = c;
              ctx.setLineDash([5 * dpr, 4 * dpr]);
              ctx.lineWidth = dpr;
              ctx.beginPath();
              ctx.moveTo(u.bbox.left, y);
              ctx.lineTo(u.bbox.left + u.bbox.width, y);
              ctx.stroke();
            }
            ctx.restore();
          },
        ],
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colors.version, key, warn, crit],
  );
  const getData = useMemo(
    () => () => {
      const tr = thermalStore.time;
      const end = tr.endIndex;
      const start = Math.max(tr.startIndex, end - windowS * 100);
      const t = tr.read(start, end).values;
      if (t.length < 2) return null;
      const series = channels.map((c) => thermalStore.temps[c].read(start, end).values);
      const tEnd = t[t.length - 1];
      // uniform 10 ms scans → envelope on index
      const buckets = 600;
      if (t.length <= buckets * 2) {
        return { data: [Array.from(t, (v) => v - tEnd), ...series.map(gapsToNull)] as uPlot.AlignedData, resetScales: true };
      }
      const per = t.length / buckets;
      const x: number[] = [];
      const ys: (number | null)[][] = series.map(() => []);
      for (let b = 0; b < buckets; b++) {
        const s = Math.floor(b * per);
        const e = Math.floor((b + 1) * per);
        x.push(t[s] - tEnd, t[e - 1] - tEnd);
        series.forEach((arr, k) => {
          let mn = Infinity;
          let mx = -Infinity;
          for (let i = s; i < e; i++) {
            const v = arr[i];
            if (v < mn) mn = v;
            if (v > mx) mx = v;
          }
          ys[k].push(Number.isFinite(mn) ? mn : null, Number.isFinite(mx) ? mx : null);
        });
      }
      return { data: [x, ...ys] as uPlot.AlignedData, resetScales: true };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, windowS],
  );
  if (!channels.length) return <div className="flex h-full items-center justify-center text-[12px] text-muted">Select sensors in the heatmap or table.</div>;
  return <UPlotChart makeOptions={makeOptions} getData={getData} fps={4} deps={[makeOptions]} ariaLabel="Thermistor temperature history" />;
}
