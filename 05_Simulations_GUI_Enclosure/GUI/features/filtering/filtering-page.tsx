"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Info } from "lucide-react";
import type uPlot from "uplot";
import type { HighResWindow } from "@/types/daq";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Badge, KeyValue, PageHeader, Panel, ProvenanceBadge } from "@/components/instrumentation/panel";
import { Button, Checkbox, Field, Input, Segmented, Select, Switch } from "@/components/ui/primitives";
import { XYChart } from "@/components/charts/simple-charts";
import { UPlotChart, axis, gapsToNull } from "@/components/charts/uplot-chart";
import { getDataProvider } from "@/lib/data-provider";
import { computeFilterDemo } from "@/lib/dsp/worker-client";
import type { FilterDemoResult } from "@/lib/dsp/filter-demo";
import { validateFilter } from "@/lib/config/validation";
import { HW, RATES } from "@/lib/config/hardware";
import { minMaxEnvelope } from "@/lib/dsp/downsample";
import { useThemeColors } from "@/lib/hooks/use-live";
import { fmtNum } from "@/components/charts/waveform-chart";
import { si } from "@/lib/utils/format";

const WINDOW_SAMPLES = [16384, 32768, 65536, 131072];

export function FilteringPage() {
  const status = useDaqStore((s) => s.status);
  const filter = useSettingsStore((s) => s.settings.filter);
  const patch = useSettingsStore((s) => s.patch);
  const colors = useThemeColors();
  const [draft, setDraft] = useState(filter);
  const [n, setN] = useState(65536);
  const [ch, setCh] = useState<"current" | "voltage">("current");
  const [win, setWin] = useState<HighResWindow | null>(null);
  const [res, setRes] = useState<FilterDemoResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [respScale, setRespScale] = useState<"log" | "lin">("log");
  const [zoomUs, setZoomUs] = useState(200);
  const errs = validateFilter(draft);

  const acquire = useCallback(async () => {
    setError(null);
    try {
      const w = await getDataProvider().requestHighResWindow(n);
      setWin(w);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [n]);

  useEffect(() => {
    if (status.connection === "connected" && !win) void acquire();
  }, [status.connection, win, acquire]);

  // recompute whenever the window or applied filter changes
  useEffect(() => {
    if (!win) return;
    let cancelled = false;
    setBusy(true);
    void computeFilterDemo({
      signal: ch === "current" ? win.current : win.voltage,
      sampleRateHz: win.sampleRateHz,
      cutoffHz: filter.cutoffHz,
      order: filter.order,
      zeroPhase: filter.zeroPhase,
      enabled: filter.enabled,
    })
      .then((r) => !cancelled && setRes(r))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [win, filter, ch]);

  const apply = () => {
    const e = patch("filter", draft);
    if (Object.keys(e).length) setError(Object.values(e).join(" "));
  };

  const unit = ch === "current" ? "A" : "V";
  const fs = win?.sampleRateHz ?? RATES.highResHz;

  const respData = useMemo<uPlot.AlignedData | null>(() => {
    if (!res?.response) return null;
    const r = res.response;
    const mag = filter.zeroPhase ? Array.from(r.magnitudeDb, (m) => 2 * m) : Array.from(r.magnitudeDb);
    const ph = filter.zeroPhase ? Array.from(r.phaseDeg, () => 0) : Array.from(r.phaseDeg);
    return [Array.from(r.freqHz, (f) => f / 1000), mag, ph];
  }, [res, filter.zeroPhase]);

  const specData = useMemo<uPlot.AlignedData | null>(() => {
    if (!res) return null;
    const db = (a: number) => 20 * Math.log10(Math.max(a, 1e-9));
    const f = Array.from(res.rawSpectrum.freqHz, (x) => x / 1000);
    const filt = res.filteredSpectrum.freqHz.length === f.length ? Array.from(res.filteredSpectrum.amplitude, db) : f.map(() => null);
    return [f, Array.from(res.rawSpectrum.amplitude, db), filt] as uPlot.AlignedData;
  }, [res]);

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Digital Filtering" description="Laptop-side low-pass filter demonstration on finite 2 MSPS windows. (No MCU-side filtering.)">
        <Badge tone="info">Window fs = {fs / 1e6} MSPS</Badge>
        <Badge tone="muted">Butterworth IIR · bilinear transform · biquad SOS</Badge>
        <ProvenanceBadge kind="simulated" />
      </PageHeader>

      <div className="flex items-start gap-2 rounded-[3px] border border-info/40 bg-panel px-3 py-2 text-[11.5px] text-muted">
        <Info className="mt-0.5 size-4 shrink-0 text-info" />
        <p>
          <b className="text-text">Demonstration processing.</b> A finite window of {n.toLocaleString()} samples ({((n / fs) * 1e3).toFixed(2)} ms) is synthesised at the physical 2 MSPS rate from the same simulated plant state as the
          live stream and filtered in a Web Worker. Coefficients are designed for fs = 2 MSPS, so the 200–500 kHz cutoff is valid (Nyquist 1 MHz). Continuous, full-resolution filtering will run in the future C++ backend; the
          live 200 kSPS display stream (Nyquist 100 kHz) is never filtered at 200–500 kHz.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[300px_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <Panel title="Filter configuration">
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px]">Filter enabled</span>
                <Switch label="Filter enabled" checked={draft.enabled} onCheckedChange={(v) => setDraft({ ...draft, enabled: v })} />
              </div>
              <Field label="Type">
                <Select value={draft.type} disabled>
                  <option value="butterworth-lpf">Butterworth low-pass (IIR)</option>
                </Select>
              </Field>
              <Field label={`Cutoff fc (kHz) — max ${HW.filter.maxCutoffHz / 1000}`} error={errs["filter.cutoffHz"]}>
                <div className="flex items-center gap-2">
                  <input aria-label="Cutoff slider" type="range" min={10} max={500} step={5} value={draft.cutoffHz / 1000} onChange={(e) => setDraft({ ...draft, cutoffHz: Number(e.target.value) * 1000 })} className="flex-1" />
                  <Input type="number" className="w-20" value={draft.cutoffHz / 1000} invalid={!!errs["filter.cutoffHz"]} onChange={(e) => setDraft({ ...draft, cutoffHz: e.target.valueAsNumber * 1000 })} />
                </div>
              </Field>
              <Field label="Order" error={errs["filter.order"]} hint="Roll-off ≈ 20·N dB/decade above fc">
                <Select value={draft.order} onChange={(e) => setDraft({ ...draft, order: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((o) => (
                    <option key={o} value={o}>
                      {o} ({o * 20} dB/dec)
                    </option>
                  ))}
                </Select>
              </Field>
              <Checkbox label="Zero-phase (forward–backward, offline only; |H|² response)" checked={draft.zeroPhase} onChange={(v) => setDraft({ ...draft, zeroPhase: v })} />
              <div className="flex gap-2">
                <Button variant="primary" disabled={Object.keys(errs).length > 0} onClick={apply}>
                  Apply
                </Button>
                <Button variant="ghost" onClick={() => setDraft({ ...draft, cutoffHz: HW.filter.defaultCutoffHz, order: 4, enabled: true, zeroPhase: false })}>
                  Default (200 kHz, N=4)
                </Button>
              </div>
              {JSON.stringify(draft) !== JSON.stringify(filter) && <p className="text-[11px] text-warn">Unapplied changes.</p>}
            </div>
          </Panel>
          <Panel title="Demonstration window" bodyClassName="flex flex-col gap-2">
            <Field label="Window length">
              <Select value={n} onChange={(e) => setN(Number(e.target.value))}>
                {WINDOW_SAMPLES.map((k) => (
                  <option key={k} value={k}>
                    {k.toLocaleString()} samples ({((k / RATES.highResHz) * 1e3).toFixed(2)} ms)
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Channel">
              <Segmented ariaLabel="Channel" value={ch} onChange={setCh} options={[{ value: "current", label: "Current" }, { value: "voltage", label: "Voltage" }]} />
            </Field>
            <Button onClick={() => void acquire()} disabled={status.connection !== "connected"}>
              <RefreshCw /> Acquire new 2 MSPS window
            </Button>
            {win && <p className="num text-[10.5px] text-faint">Window starts at device t = {(win.startTimeUs / 1e6).toFixed(4)} s</p>}
            {status.connection !== "connected" && <p className="text-[11px] text-warn">Connect the device to acquire a window.</p>}
            {error && <p className="text-[11px] text-crit">{error}</p>}
          </Panel>
          <Panel title="Noise-reduction metrics" subtitle={busy ? "computing…" : undefined} bodyClassName="py-1">
            {res ? (
              <>
                <KeyValue k="Raw RMS" v={`${fmtNum(res.metrics.rawRms)} ${unit}`} />
                <KeyValue k="Filtered RMS" v={`${fmtNum(res.metrics.filteredRms)} ${unit}`} />
                <KeyValue k="Raw AC RMS (σ)" v={`${res.metrics.rawAcRms.toFixed(4)} ${unit}`} />
                <KeyValue k="Filtered AC RMS (σ)" v={`${res.metrics.filteredAcRms.toFixed(4)} ${unit}`} />
                <KeyValue k={`Raw RMS above fc`} v={`${res.metrics.rawHfRms.toFixed(4)} ${unit}`} />
                <KeyValue k={`Filtered RMS above fc`} v={`${res.metrics.filteredHfRms.toFixed(4)} ${unit}`} />
                <KeyValue k="HF noise reduction" v={`${res.metrics.hfReductionDb.toFixed(1)} dB`} tone={res.metrics.hfReductionDb > 10 ? "ok" : undefined} />
                <KeyValue k="Measured −3 dB" v={si(res.metrics.minus3dbHz, "Hz", 4)} />
                {res.metrics.attenuationDb.map((a) => (
                  <KeyValue key={a.freqHz} k={`|H| at ${a.freqHz / 1000} kHz`} v={`${a.db.toFixed(1)} dB`} />
                ))}
              </>
            ) : (
              <p className="p-2 text-[11.5px] text-muted">{status.connection === "connected" ? "Acquiring window…" : "No data."}</p>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <Panel
            title="Raw vs filtered (time domain)"
            subtitle={`${ch} · ${zoomUs} µs from mid-window · ${filter.enabled ? `${filter.order}th-order LPF @ ${filter.cutoffHz / 1000} kHz` : "filter disabled"}`}
            actions={<Segmented size="sm" ariaLabel="Time span" value={zoomUs} onChange={setZoomUs} options={[50, 200, 1000, 5000].map((v) => ({ value: v, label: v >= 1000 ? `${v / 1000} ms` : `${v} µs` }))} />}
            bodyClassName="h-64 p-1"
          >
            <TimeCompare win={win} res={res} ch={ch} spanUs={zoomUs} colors={colors} />
          </Panel>
          <div className="grid grid-cols-1 gap-2 2xl:grid-cols-2">
            <Panel title="Spectrum: raw vs filtered" subtitle={res ? `N = ${res.rawSpectrum.n} · Δf = ${res.rawSpectrum.binWidthHz.toFixed(1)} Hz · Hann · 0 … ${fs / 2e3} kHz` : undefined} bodyClassName="h-64 p-1">
              <XYChart
                ariaLabel="Raw and filtered amplitude spectra"
                data={specData}
                series={[
                  { label: "Raw", color: colors.i },
                  { label: "Filtered", color: colors.f },
                ]}
                xLabel="Frequency (kHz)"
                yLabel={`dB re 1 ${unit} peak`}
                markers={[{ x: filter.cutoffHz / 1000, label: `fc ${filter.cutoffHz / 1000} kHz`, color: colors.warn }]}
              />
            </Panel>
            <Panel
              title="Filter frequency response"
              subtitle={res?.response ? `evaluated from the SOS coefficients at fs = ${fs / 1e6} MSPS${filter.zeroPhase ? " · zero-phase |H|²" : ""}` : undefined}
              actions={<Segmented size="sm" ariaLabel="Frequency axis" value={respScale} onChange={setRespScale} options={[{ value: "log", label: "Log f" }, { value: "lin", label: "Lin f" }]} />}
              bodyClassName="h-64 p-1"
            >
              <XYChart
                ariaLabel="Filter magnitude and phase response"
                data={respData}
                xLog={respScale === "log"}
                series={[
                  { label: "Magnitude", color: colors.accent, width: 1.5 },
                  { label: "Phase", color: colors.p, scale: "y2", dash: [4, 3] },
                ]}
                xLabel="Frequency (kHz)"
                yLabel="Magnitude (dB)"
                yRange={[-100, 5]}
                y2={{ label: "Phase (°)" }}
                markers={res?.response ? [{ x: res.response.minus3dbHz / 1000, label: `−3 dB @ ${(res.response.minus3dbHz / 1000).toFixed(1)} kHz`, color: colors.warn }] : undefined}
              />
            </Panel>
          </div>
          <Panel title="Second-order sections (b0 b1 b2 | a1 a2, a0 = 1)" bodyClassName="overflow-x-auto p-1.5">
            {res?.sections.length ? (
              <table className="num w-full text-[11px]">
                <thead className="text-muted">
                  <tr>
                    <th className="text-left font-normal">#</th>
                    {["b0", "b1", "b2", "a1", "a2"].map((h) => (
                      <th key={h} className="text-right font-normal">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {res.sections.map((s, i) => (
                    <tr key={i} className="border-t border-border/60">
                      <td>{i + 1}</td>
                      {[s.b0, s.b1, s.b2, s.a1, s.a2].map((v, k) => (
                        <td key={k} className="text-right">
                          {v.toExponential(8)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-[11.5px] text-muted">{res?.error ?? "No design."}</p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function TimeCompare({ win, res, ch, spanUs, colors }: { win: HighResWindow | null; res: FilterDemoResult | null; ch: "current" | "voltage"; spanUs: number; colors: ReturnType<typeof useThemeColors> }) {
  const data = useMemo<uPlot.AlignedData | null>(() => {
    if (!win || !res) return null;
    const raw = ch === "current" ? win.current : win.voltage;
    // show a span from the middle of the window (avoids causal filter start-up)
    const n = Math.min(raw.length, Math.round((spanUs * 1e-6) * win.sampleRateHz));
    const start = Math.floor(raw.length / 2);
    const a = raw.subarray(start, start + n);
    const b = res.filtered.subarray(start, start + n);
    const env = minMaxEnvelope([a, b], 0, 1e6 / win.sampleRateHz, 1200);
    return [Array.from(env.x), gapsToNull(env.ys[0]), gapsToNull(env.ys[1])];
  }, [win, res, ch, spanUs]);
  const makeOptions = useCallback(
    (size: { width: number; height: number }): uPlot.Options => ({
      width: size.width,
      height: size.height,
      legend: { show: false },
      padding: [6, 6, 0, 0],
      cursor: { drag: { x: true, y: false, setScale: true }, points: { show: false } },
      scales: { x: { time: false } },
      axes: [axis(colors, { size: 28, label: "t (µs)", labelSize: 12, values: (_u, t) => t.map((v) => (v === null ? "" : v.toFixed(0))) }), axis(colors, { size: 46, values: (_u, t) => t.map(fmtNum) })],
      series: [{}, { label: "Raw", stroke: colors.i, width: 1 }, { label: "Filtered", stroke: colors.f, width: 1.6 }],
    }),
    [colors],
  );
  if (!data) return <div className="flex h-full items-center justify-center text-[12px] text-muted">No window acquired.</div>;
  return <UPlotChart makeOptions={makeOptions} getData={() => ({ data, resetScales: true })} deps={[makeOptions, data]} live={false} ariaLabel="Raw and filtered time-domain comparison" />;
}
