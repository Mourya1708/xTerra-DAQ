"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Crosshair, Download, Maximize2, Pause, Play, Target, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import type { WaveChannel } from "@/types/daq";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Badge, KeyValue, PageHeader, Panel, ProvenanceBadge } from "@/components/instrumentation/panel";
import { Button, Checkbox, Input, Segmented, Select, Tip } from "@/components/ui/primitives";
import { CHANNEL_META, WaveformChart, type ViewWindow } from "@/components/charts/waveform-chart";
import { captureSource, currentDisplaySource, type WaveSource } from "@/lib/live/wave-source";
import { waveformStore } from "@/lib/live/waveform-store";
import { armTrigger, togglePauseVisualization } from "@/lib/live/controller";
import { usePolledVersion, useThemeColors } from "@/lib/hooks/use-live";
import { computeStats, estimateFrequency, type SignalStats } from "@/lib/dsp/stats";
import { downloadText, fileStamp, si } from "@/lib/utils/format";
import { RATES } from "@/lib/config/hardware";
import { transientMarkers } from "./markers";
import { FftPanel } from "./fft-panel";
import { rangeToCsv, resolveView, valueAt } from "./use-view-data";
import { NoAcq } from "@/features/overview/overview-page";

const TIMEBASES = [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2];
const fmtTb = (s: number) => (s < 1e-3 ? `${s * 1e6} µs` : s < 1 ? `${+(s * 1e3).toFixed(1)} ms` : `${s} s`);
const ALL: WaveChannel[] = ["voltage", "current", "power"];

type YMode = { auto: boolean; min: number; max: number };

export function SignalAnalysisPage() {
  const status = useDaqStore((s) => s.status);
  const paused = useDaqStore((s) => s.visualizationPaused);
  const trigger = useSettingsStore((s) => s.settings.trigger);
  const chanVis = useSettingsStore((s) => s.settings.channels);
  const patch = useSettingsStore((s) => s.patch);
  const colors = useThemeColors();
  usePolledVersion(() => waveformStore.captures.length * 10 + ["disarmed", "armed", "collecting", "triggered"].indexOf(waveformStore.armState), 4);

  const [mode, setMode] = useState<"live" | "capture">("live");
  const [captureId, setCaptureId] = useState<number | null>(null);
  const [layout, setLayout] = useState<"separate" | "combined">("separate");
  const [tailS, setTailS] = useState(0.02);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [cursors, setCursors] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [filterOn, setFilterOn] = useState(false);
  const [filterHz, setFilterHz] = useState(5000);
  const [showRaw, setShowRaw] = useState(true);
  const [y, setY] = useState<Record<WaveChannel, YMode>>({ voltage: { auto: true, min: 40, max: 55 }, current: { auto: true, min: -50, max: 200 }, power: { auto: true, min: -2000, max: 9000 } });
  const [disp, setDisp] = useState({ samples: 0, perBucket: 1 });

  const channels = ALL.filter((c) => chanVis[c]);
  const capture = waveformStore.captures.find((c) => c.id === captureId) ?? waveformStore.captures[0] ?? null;
  const inCapture = mode === "capture" && !!capture;
  const frozen = paused || inCapture;

  // Leaving pause / switching capture resets zoom
  useEffect(() => setRange(null), [paused, mode, captureId]);

  const source = useCallback((): WaveSource | null => {
    if (mode === "capture") return capture ? captureSource(capture) : null;
    return currentDisplaySource();
  }, [mode, capture]);

  const view = useCallback((): ViewWindow => {
    if (range) return { range };
    if (inCapture && capture) {
      const pre = capture.preSamples / capture.sampleRateHz;
      return { range: [-pre, capture.voltage.length / capture.sampleRateHz - pre] };
    }
    if (paused) {
      const src = currentDisplaySource();
      const end = (src.endIndex - src.originIndex) / src.rateHz;
      return { range: [end - tailS, end] };
    }
    return { tailS };
  }, [range, inCapture, capture, paused, tailS]);

  const yRange = useMemo(() => Object.fromEntries(ALL.map((c) => [c, y[c].auto ? null : ([y[c].min, y[c].max] as [number, number])])) as Record<WaveChannel, [number, number] | null>, [y]);

  // ---- measurements at 4 Hz ----
  const [meas, setMeas] = useState<{ stats: Record<WaveChannel, SignalStats & { freq: number }>; t0: number; t1: number; n: number } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const sourceRef = useRef(source);
  sourceRef.current = source;
  useEffect(() => {
    const run = () => {
      const src = sourceRef.current();
      if (!src) return setMeas(null);
      const { i0, i1, t0, t1 } = resolveView(src, viewRef.current());
      if (i1 - i0 < 2) return setMeas(null);
      const stats = {} as Record<WaveChannel, SignalStats & { freq: number }>;
      for (const ch of ALL) {
        const x = src.read(ch, i0, i1);
        stats[ch] = { ...computeStats(x), freq: estimateFrequency(x, src.rateHz) };
      }
      setMeas({ stats, t0, t1, n: i1 - i0 });
    };
    run();
    const id = setInterval(run, frozen ? 1000 : 250);
    return () => clearInterval(id);
  }, [frozen, range, tailS, mode, capture]);

  const zoom = (factor: number) => {
    const v = view();
    const src = source();
    if (!src) return;
    const { t0, t1 } = resolveView(src, v);
    if (!frozen) {
      const idx = TIMEBASES.findIndex((t) => t >= tailS);
      const next = TIMEBASES[Math.max(0, Math.min(TIMEBASES.length - 1, idx + (factor < 1 ? -1 : 1)))];
      setTailS(next);
      return;
    }
    const c = (t0 + t1) / 2;
    const h = ((t1 - t0) / 2) * factor;
    setRange([c - h, c + h]);
  };
  const pan = (dir: number) => {
    const src = source();
    if (!src || !frozen) return;
    const { t0, t1 } = resolveView(src, view());
    const span = t1 - t0;
    setRange([t0 + dir * span * 0.25, t1 + dir * span * 0.25]);
  };
  const exportRange = () => {
    const src = source();
    if (!src) return;
    const { i0, i1 } = resolveView(src, view());
    downloadText(`xterra-signals-${fileStamp()}.csv`, rangeToCsv(src, i0, i1));
  };

  const hasData = status.connection !== "disconnected" && (waveformStore.v.length > 0 || inCapture);
  const decim = disp.perBucket;

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Signal Analysis" description="Oscilloscope view of synchronized voltage, current and derived power (P = V × I).">
        <Badge tone="info">Physical: 2 MSPS / ch</Badge>
        <Badge tone="accent">Sim stream: {RATES.simStreamHz / 1000} kSPS</Badge>
        <Tip content="Number of stream samples represented by each plotted min/max pair. Display decimation does not change the acquisition rate.">
          <span>
            <Badge tone="muted">
              Display: {disp.samples.toLocaleString()} samples · {decim > 1 ? `1:${decim.toFixed(1)} min/max` : "1:1 raw"}
            </Badge>
          </span>
        </Tip>
        <ProvenanceBadge kind="simulated" />
      </PageHeader>

      {/* control strip */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-[4px] border border-border bg-panel px-2 py-1.5">
        <Segmented ariaLabel="View source" value={mode} onChange={setMode} options={[{ value: "live", label: "Live" }, { value: "capture", label: `Captures (${waveformStore.captures.length})` }]} />
        <div className="mx-1 h-5 w-px bg-border" />
        {ALL.map((c) => (
          <Checkbox
            key={c}
            label={<span style={{ color: colors[CHANNEL_META[c].colorKey] }}>{CHANNEL_META[c].label}</span>}
            checked={chanVis[c]}
            onChange={(v) => patch("channels", { ...chanVis, [c]: v })}
          />
        ))}
        <div className="mx-1 h-5 w-px bg-border" />
        <Segmented ariaLabel="Layout" value={layout} onChange={setLayout} options={[{ value: "separate", label: "Separate" }, { value: "combined", label: "Combined" }]} />
        <div className="mx-1 h-5 w-px bg-border" />
        <label className="text-[11px] text-muted" htmlFor="tb">
          Timebase
        </label>
        <Select id="tb" value={tailS} disabled={inCapture} onChange={(e) => (setTailS(Number(e.target.value)), setRange(null))}>
          {TIMEBASES.map((t) => (
            <option key={t} value={t}>
              {fmtTb(t)} window
            </option>
          ))}
        </Select>
        <Tip content="Zoom in (frozen views zoom the range; live view shortens the timebase)">
          <Button size="icon" aria-label="Zoom in" onClick={() => zoom(0.5)}>
            <ZoomIn />
          </Button>
        </Tip>
        <Tip content="Zoom out">
          <Button size="icon" aria-label="Zoom out" onClick={() => zoom(2)}>
            <ZoomOut />
          </Button>
        </Tip>
        <Button size="icon" aria-label="Pan left" disabled={!frozen} onClick={() => pan(-1)}>
          <ChevronLeft />
        </Button>
        <Button size="icon" aria-label="Pan right" disabled={!frozen} onClick={() => pan(1)}>
          <ChevronRight />
        </Button>
        <Tip content="Reset zoom and auto-scale all vertical axes">
          <Button
            size="md"
            onClick={() => {
              setRange(null);
              setY((p) => Object.fromEntries(ALL.map((c) => [c, { ...p[c], auto: true }])) as Record<WaveChannel, YMode>);
            }}
          >
            <Maximize2 /> Auto-scale
          </Button>
        </Tip>
        <div className="mx-1 h-5 w-px bg-border" />
        <Checkbox label="Raw" checked={showRaw} onChange={setShowRaw} />
        <Checkbox label="Filtered" checked={filterOn} onChange={setFilterOn} />
        <Select aria-label="Display filter cutoff" value={filterHz} disabled={!filterOn} onChange={(e) => setFilterHz(Number(e.target.value))}>
          {[1000, 2000, 5000, 10000, 50000].map((f) => (
            <option key={f} value={f}>
              LPF {f / 1000} kHz
            </option>
          ))}
        </Select>
        <div className="ml-auto flex items-center gap-1.5">
          <Button active={paused} onClick={togglePauseVisualization}>
            {paused ? <Play /> : <Pause />} {paused ? "Resume" : "Pause"}
          </Button>
          <Tip content="Arm a single-shot capture with the current trigger settings">
            <Button
              variant="primary"
              onClick={() => {
                patch("trigger", { ...trigger, mode: "single" });
                armTrigger();
              }}
              disabled={status.acquisition !== "running"}
            >
              <Target /> Single
            </Button>
          </Tip>
          <Button onClick={() => (waveformStore.armState === "disarmed" || waveformStore.armState === "triggered" ? armTrigger() : waveformStore.disarm())} disabled={status.acquisition !== "running"}>
            <Crosshair /> {waveformStore.armState === "disarmed" || waveformStore.armState === "triggered" ? "Arm" : "Disarm"}
          </Button>
          <Tip content="Export the visible time range as CSV (stream rate)">
            <Button size="md" onClick={exportRange} disabled={!hasData}>
              <Download /> CSV
            </Button>
          </Tip>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Panel
          title={inCapture ? `Capture #${capture?.id} — trigger at t = 0` : paused ? "Live (paused snapshot)" : "Live"}
          subtitle={frozen ? "drag to zoom · click = cursor A · shift+click = cursor B" : "click = cursor A · shift+click = cursor B"}
          actions={
            <span className="num text-[10.5px] text-muted">
              Trigger: {trigger.source} {trigger.edge} {trigger.threshold} · {trigger.captureDurationMs} ms · pre {Math.round(trigger.preTriggerFraction * 100)}% ·{" "}
              <span className={waveformStore.armState === "armed" || waveformStore.armState === "collecting" ? "text-accent" : ""}>{waveformStore.armState.toUpperCase()}</span>
            </span>
          }
          bodyClassName="flex flex-col gap-1 p-1.5"
        >
          {!hasData ? (
            mode === "capture" ? (
              <div className="flex h-72 flex-col items-center justify-center gap-2 text-center text-[12px] text-muted">
                <span className="text-[13px] text-text">No captures yet</span>
                Arm the trigger (default: current rising through 100 A, 50 ms, 20 % pre-trigger). Select the &ldquo;High-current transient&rdquo; or &ldquo;Motor startup&rdquo; scenario to produce qualifying events.
              </div>
            ) : (
              <NoAcq connected={status.connection !== "disconnected"} />
            )
          ) : layout === "combined" ? (
            <div className="h-[460px]">
              <WaveformChart
                source={source}
                view={view}
                channels={channels}
                yRange={yRange}
                live={!frozen}
                cursors={cursors}
                onCursor={(k, t) => setCursors((c) => ({ ...c, [k]: t }))}
                onSelectRange={setRange}
                markers={inCapture ? () => [{ t: 0, label: "TRIG", tone: "crit" }] : transientMarkers}
                triggerLevel={{ channel: trigger.source, value: trigger.threshold }}
                filteredCutoffHz={filterOn ? filterHz : null}
                showRaw={showRaw || !filterOn}
                onDisplayInfo={(i) => setDispThrottled(setDisp, i)}
                ariaLabel="Combined V, I and P waveforms"
              />
            </div>
          ) : (
            channels.map((ch, k) => (
              <div key={ch} className={channels.length === 1 ? "h-[460px]" : channels.length === 2 ? "h-[230px]" : "h-[160px]"}>
                <WaveformChart
                  source={source}
                  view={view}
                  channels={[ch]}
                  yRange={yRange}
                  live={!frozen}
                  cursors={cursors}
                  onCursor={(kk, t) => setCursors((c) => ({ ...c, [kk]: t }))}
                  onSelectRange={setRange}
                  markers={inCapture ? () => [{ t: 0, label: "TRIG", tone: "crit" }] : transientMarkers}
                  triggerLevel={{ channel: trigger.source, value: trigger.threshold }}
                  filteredCutoffHz={filterOn ? filterHz : null}
                  showRaw={showRaw || !filterOn}
                  onDisplayInfo={k === 0 ? (i) => setDispThrottled(setDisp, i) : undefined}
                  ariaLabel={`${CHANNEL_META[ch].label} waveform`}
                />
              </div>
            ))
          )}
          {filterOn && (
            <p className="px-1 text-[10.5px] text-faint">
              Filtered trace: 2nd-order Butterworth display LPF at {filterHz / 1000} kHz applied to the {RATES.simStreamHz / 1000} kSPS stream (visualisation aid). The 200–500 kHz production LPF is demonstrated on 2 MSPS windows on the Digital
              Filtering page.
            </p>
          )}
        </Panel>

        <div className="flex min-w-0 flex-col gap-2">
          <Panel title="Measurements" subtitle={meas ? `${(meas.t1 - meas.t0) * 1e3 < 1 ? ((meas.t1 - meas.t0) * 1e6).toFixed(0) + " µs" : ((meas.t1 - meas.t0) * 1e3).toFixed(2) + " ms"} · ${meas.n.toLocaleString()} samples` : undefined} bodyClassName="p-0">
            <table className="num w-full text-[11px]">
              <thead>
                <tr className="text-muted">
                  <th className="px-2 py-1 text-left font-normal" />
                  {ALL.map((c) => (
                    <th key={c} className="px-1.5 py-1 text-right font-medium" style={{ color: colors[CHANNEL_META[c].colorKey] }}>
                      {CHANNEL_META[c].unit}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Min", "min"],
                    ["Max", "max"],
                    ["Mean", "mean"],
                    ["RMS", "rms"],
                    ["Pk-pk", "peakToPeak"],
                    ["Std dev", "std"],
                  ] as const
                ).map(([label, key]) => (
                  <tr key={key} className="border-t border-border/60">
                    <td className="px-2 py-[3px] text-muted">{label}</td>
                    {ALL.map((c) => (
                      <td key={c} className="px-1.5 py-[3px] text-right">
                        {meas ? fmtVal(meas.stats[c][key], c) : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t border-border/60">
                  <td className="px-2 py-[3px] text-muted">Freq.</td>
                  {ALL.map((c) => (
                    <td key={c} className="px-1.5 py-[3px] text-right">
                      {meas && Number.isFinite(meas.stats[c].freq) ? si(meas.stats[c].freq, "Hz", 4) : "n/a"}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </Panel>
          <CursorPanel cursors={cursors} setCursors={setCursors} source={source} />
          <Panel title="Vertical scale" bodyClassName="flex flex-col gap-1.5">
            {ALL.map((c) => (
              <div key={c} className="flex items-center gap-1.5">
                <span className="w-14 text-[11px]" style={{ color: colors[CHANNEL_META[c].colorKey] }}>
                  {CHANNEL_META[c].label}
                </span>
                <Checkbox label="Auto" checked={y[c].auto} onChange={(v) => setY((p) => ({ ...p, [c]: { ...p[c], auto: v } }))} />
                <Input aria-label={`${c} min`} type="number" className="h-6 w-16" disabled={y[c].auto} value={y[c].min} onChange={(e) => setY((p) => ({ ...p, [c]: { ...p[c], min: e.target.valueAsNumber } }))} />
                <Input aria-label={`${c} max`} type="number" className="h-6 w-16" disabled={y[c].auto} value={y[c].max} onChange={(e) => setY((p) => ({ ...p, [c]: { ...p[c], max: e.target.valueAsNumber } }))} />
              </div>
            ))}
          </Panel>
          <Panel
            title="Captures"
            actions={
              <Button size="sm" variant="ghost" onClick={() => waveformStore.clearCaptures()} disabled={!waveformStore.captures.length} aria-label="Clear captures">
                <Trash2 />
              </Button>
            }
            bodyClassName="max-h-40 overflow-y-auto p-1"
          >
            {waveformStore.captures.length === 0 ? (
              <p className="p-2 text-[11.5px] text-muted">No captures. Arm the trigger to capture qualifying edges.</p>
            ) : (
              <ul>
                {waveformStore.captures.map((c) => {
                  const st = computeStats(c.current);
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setCaptureId(c.id);
                          setMode("capture");
                        }}
                        className={`num flex w-full items-center justify-between rounded-[3px] px-2 py-1 text-left text-[11px] hover:bg-panel-3 ${capture?.id === c.id && inCapture ? "bg-accent-soft text-accent-strong" : ""}`}
                      >
                        <span>#{c.id}</span>
                        <span>t={c.triggerTimeS.toFixed(3)} s</span>
                        <span>Ipk {st.max.toFixed(0)} A</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <FftPanel source={source} view={view} live={!frozen} />
    </div>
  );
}

let lastDisp = 0;
function setDispThrottled(set: (v: { samples: number; perBucket: number }) => void, i: { samples: number; perBucket: number }) {
  const now = performance.now();
  if (now - lastDisp < 500) return;
  lastDisp = now;
  set({ samples: i.samples, perBucket: i.perBucket });
}

function fmtVal(v: number, c: WaveChannel): string {
  if (!Number.isFinite(v)) return "—";
  if (c === "power") return Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)}k` : v.toFixed(0);
  return v.toFixed(c === "voltage" ? 3 : 2);
}

function CursorPanel({ cursors, setCursors, source }: { cursors: { a: number | null; b: number | null }; setCursors: (c: { a: number | null; b: number | null }) => void; source: () => WaveSource | null }) {
  usePolledVersion(() => Math.floor(performance.now() / 500), 2);
  const src = source();
  const { a, b } = cursors;
  const dt = a !== null && b !== null ? b - a : NaN;
  const at = (ch: WaveChannel, t: number | null) => (src && t !== null ? valueAt(src, ch, t) : NaN);
  return (
    <Panel
      title="Cursors"
      actions={
        <Button size="sm" variant="ghost" onClick={() => setCursors({ a: null, b: null })}>
          Clear
        </Button>
      }
      bodyClassName="py-1"
    >
      <KeyValue k="A (time)" v={a !== null ? `${(a * 1e3).toFixed(4)} ms` : "click plot"} />
      <KeyValue k="B (time)" v={b !== null ? `${(b * 1e3).toFixed(4)} ms` : "shift + click"} />
      <KeyValue k="Δt (B − A)" v={Number.isFinite(dt) ? si(dt, "s", 4) : "—"} />
      <KeyValue k="1 / Δt" v={Number.isFinite(dt) && dt !== 0 ? si(1 / Math.abs(dt), "Hz", 4) : "—"} />
      <KeyValue k="V(A) / V(B)" v={`${fmtVal(at("voltage", a), "voltage")} / ${fmtVal(at("voltage", b), "voltage")} V`} />
      <KeyValue k="ΔV" v={Number.isFinite(at("voltage", b) - at("voltage", a)) ? `${(at("voltage", b) - at("voltage", a)).toFixed(3)} V` : "—"} />
      <KeyValue k="I(A) / I(B)" v={`${fmtVal(at("current", a), "current")} / ${fmtVal(at("current", b), "current")} A`} />
      <KeyValue k="ΔI" v={Number.isFinite(at("current", b) - at("current", a)) ? `${(at("current", b) - at("current", a)).toFixed(2)} A` : "—"} />
      <KeyValue k="ΔP" v={Number.isFinite(at("power", b) - at("power", a)) ? `${(at("power", b) - at("power", a)).toFixed(0)} W` : "—"} />
    </Panel>
  );
}
