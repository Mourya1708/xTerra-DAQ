"use client";
import { useEffect, useRef, useState } from "react";
import type uPlot from "uplot";
import type { WaveChannel } from "@/types/daq";
import type { WaveSource } from "@/lib/live/wave-source";
import type { ViewWindow } from "@/components/charts/waveform-chart";
import { CHANNEL_META } from "@/components/charts/waveform-chart";
import { XYChart } from "@/components/charts/simple-charts";
import { Panel } from "@/components/instrumentation/panel";
import { Segmented, Select } from "@/components/ui/primitives";
import { computeSpectrum } from "@/lib/dsp/worker-client";
import { largestPow2AtMost } from "@/lib/dsp/fft";
import { resolveView } from "./use-view-data";
import { useThemeColors } from "@/lib/hooks/use-live";

/**
 * Single-sided amplitude spectrum of the visible range. Computed in the DSP
 * worker; frequency axis = k·fs/N with fs the ACTUAL sample rate of the source.
 */
export function FftPanel({ source, view, defaultChannel = "current", live }: { source: () => WaveSource | null; view: () => ViewWindow; defaultChannel?: WaveChannel; live: boolean }) {
  const colors = useThemeColors();
  const [ch, setCh] = useState<WaveChannel>(defaultChannel);
  const [scale, setScale] = useState<"db" | "lin">("db");
  const [spec, setSpec] = useState<{ data: uPlot.AlignedData; n: number; fs: number; df: number; peak: { f: number; a: number } } | null>(null);
  const busy = useRef(false);
  const srcRef = useRef(source);
  srcRef.current = source;
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (busy.current) return;
      const src = srcRef.current();
      if (!src) return;
      const { i0, i1 } = resolveView(src, viewRef.current());
      const n = largestPow2AtMost(Math.min(i1 - i0, 1 << 17));
      if (n < 256) {
        setSpec(null);
        return;
      }
      const x = src.read(ch, i1 - n, i1);
      if (x.some((v) => !Number.isFinite(v))) return;
      busy.current = true;
      try {
        const s = await computeSpectrum(x, src.rateHz, "hann", 2048);
        if (cancelled) return;
        let pk = 1;
        for (let k = 2; k < s.amplitude.length; k++) if (s.amplitude[k] > s.amplitude[pk]) pk = k;
        const y = scale === "db" ? Array.from(s.amplitude, (a) => 20 * Math.log10(Math.max(a, 1e-9))) : Array.from(s.amplitude);
        setSpec({ data: [Array.from(s.freqHz, (f) => f / 1000), y], n: s.n, fs: src.rateHz, df: s.binWidthHz, peak: { f: s.freqHz[pk], a: s.amplitude[pk] } });
      } finally {
        busy.current = false;
      }
    };
    void run();
    const id = live ? setInterval(run, 600) : null;
    return () => {
      cancelled = true;
      if (id) clearInterval(id);
    };
  }, [ch, scale, live]);

  const unit = CHANNEL_META[ch].unit;
  return (
    <Panel
      title="FFT — frequency domain"
      subtitle={spec ? `fs = ${(spec.fs / 1000).toFixed(0)} kSPS · N = ${spec.n} · Δf = ${spec.df.toFixed(1)} Hz · Hann window · single-sided peak amplitude` : "needs ≥ 256 samples in view"}
      help="Amplitude is the peak amplitude of each sinusoidal component (Hann coherent gain corrected). The axis extends to fs/2 of the data actually analysed. On this page fs is the 200 kSPS simulated stream (Nyquist 100 kHz); 2 MSPS spectra are on the Digital Filtering page."
      actions={
        <>
          <Select aria-label="FFT channel" value={ch} onChange={(e) => setCh(e.target.value as WaveChannel)} className="h-6">
            <option value="current">Current</option>
            <option value="voltage">Voltage</option>
            <option value="power">Power</option>
          </Select>
          <Segmented size="sm" ariaLabel="Amplitude scale" value={scale} onChange={setScale} options={[{ value: "db", label: "dB" }, { value: "lin", label: "Lin" }]} />
        </>
      }
      bodyClassName="flex h-56 flex-col p-1"
    >
      <div className="min-h-0 flex-1">
        <XYChart
          ariaLabel="Amplitude spectrum"
          data={spec?.data ?? null}
          series={[{ label: CHANNEL_META[ch].label, color: colors[CHANNEL_META[ch].colorKey] }]}
          xLabel="Frequency (kHz)"
          yLabel={scale === "db" ? `dB re 1 ${unit}` : `Amplitude (${unit} peak)`}
          markers={spec ? [{ x: spec.peak.f / 1000, label: `${(spec.peak.f / 1000).toFixed(2)} kHz · ${spec.peak.a.toFixed(3)} ${unit}` }] : undefined}
        />
      </div>
    </Panel>
  );
}
