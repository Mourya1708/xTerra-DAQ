"use client";
/**
 * Oscilloscope-style waveform plot for V / I / P.
 * Reads a WaveSource on each frame, decimates with a min/max envelope to the
 * pixel width (display decimation ≠ physical sample rate) and draws trigger,
 * event markers and A/B measurement cursors.
 */
import { useCallback, useMemo, useRef } from "react";
import uPlot from "uplot";
import type { WaveChannel } from "@/types/daq";
import { UPlotChart, axis, chartFonts, gapsToNull, type PullResult } from "./uplot-chart";
import { minMaxEnvelope } from "@/lib/dsp/downsample";
import { designButterworthLowpass, sosFilter } from "@/lib/dsp/butterworth";
import { indexOfTime, timeOfIndex, type WaveSource } from "@/lib/live/wave-source";
import { useThemeColors } from "@/lib/hooks/use-live";

export const CHANNEL_META: Record<WaveChannel, { label: string; unit: string; colorKey: "v" | "i" | "p" }> = {
  voltage: { label: "Voltage", unit: "V", colorKey: "v" },
  current: { label: "Current", unit: "A", colorKey: "i" },
  power: { label: "Power", unit: "W", colorKey: "p" },
};

export interface ViewWindow {
  /** Live tail window in seconds (live sources), or explicit x range. */
  tailS?: number;
  range?: [number, number];
}

export interface WaveformChartProps {
  source: () => WaveSource | null;
  channels: WaveChannel[];
  view: () => ViewWindow;
  yRange?: Partial<Record<WaveChannel, [number, number] | null>>;
  filteredCutoffHz?: number | null;
  showRaw?: boolean;
  markers?: () => { t: number; label: string; tone?: "warn" | "crit" | "info" }[];
  cursors?: { a: number | null; b: number | null };
  onCursor?: (which: "a" | "b", t: number) => void;
  onSelectRange?: (r: [number, number]) => void;
  triggerLevel?: { channel: WaveChannel; value: number } | null;
  live: boolean;
  fps?: number;
  height?: number | string;
  ariaLabel: string;
  onDisplayInfo?: (info: { samples: number; buckets: number; perBucket: number; spanS: number }) => void;
}

export function WaveformChart(props: WaveformChartProps) {
  const { channels, yRange, filteredCutoffHz, showRaw = true, live, fps = 30, ariaLabel } = props;
  const colors = useThemeColors();
  const propsRef = useRef(props);
  propsRef.current = props;
  const widthRef = useRef(800);
  const readoutRef = useRef<HTMLDivElement>(null);

  const filterKey = filteredCutoffHz ?? 0;
  const seriesPlan = useMemo(() => {
    const plan: { ch: WaveChannel; filtered: boolean }[] = [];
    for (const ch of channels) {
      if (showRaw) plan.push({ ch, filtered: false });
      if (filterKey) plan.push({ ch, filtered: true });
    }
    return plan;
  }, [channels, showRaw, filterKey]);

  const makeOptions = useCallback(
    (size: { width: number; height: number }): uPlot.Options => {
      widthRef.current = size.width;
      const scales: uPlot.Scales = { x: { time: false } };
      const axes: uPlot.Axis[] = [
        axis(colors, {
          size: 28,
          values: (_u, ticks) => ticks.map((t) => (t === null ? "" : fmtTime(t, ticks))),
        }),
      ];
      channels.forEach((ch, k) => {
        const r = yRange?.[ch];
        scales[ch] = r ? { range: () => [r[0], r[1]] } : { range: (_u, mn, mx) => padRange(mn, mx) };
        axes.push(
          axis(colors, {
            scale: ch,
            side: k === 0 ? 3 : 1,
            stroke: colors[CHANNEL_META[ch].colorKey],
            grid: { show: k === 0, stroke: colors.grid, width: 1 },
            size: 50,
            values: (_u, ticks) => ticks.map((t) => `${fmtNum(t)}`),
            label: `${CHANNEL_META[ch].label} (${CHANNEL_META[ch].unit})`,
            labelSize: 12,
          }),
        );
      });
      const series: uPlot.Series[] = [{}];
      for (const s of seriesPlan) {
        const c = s.filtered ? colors.f : colors[CHANNEL_META[s.ch].colorKey];
        series.push({
          label: `${CHANNEL_META[s.ch].label}${s.filtered ? " (filtered)" : ""}`,
          scale: s.ch,
          stroke: c,
          width: s.filtered ? 1.5 : 1,
          points: { show: false },
          spanGaps: false,
        });
      }
      return {
        width: size.width,
        height: size.height,
        scales,
        axes,
        series,
        legend: { show: false },
        cursor: { drag: { x: !propsRef.current.live, y: false, setScale: false }, points: { show: false } },
        select: { show: !propsRef.current.live, left: 0, top: 0, width: 0, height: 0 },
        padding: [6, 4, 0, 4],
        hooks: {
          setSelect: [
            (u) => {
              if (u.select.width > 4) {
                const a = u.posToVal(u.select.left, "x");
                const b = u.posToVal(u.select.left + u.select.width, "x");
                propsRef.current.onSelectRange?.([a, b]);
              }
              u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
            },
          ],
          ready: [
            (u) => {
              u.over.addEventListener("click", (e) => {
                const p = propsRef.current;
                if (!p.onCursor) return;
                const rect = u.over.getBoundingClientRect();
                const t = u.posToVal(e.clientX - rect.left, "x");
                p.onCursor(e.shiftKey || e.altKey ? "b" : "a", t);
              });
            },
          ],
          draw: [(u) => drawOverlays(u, propsRef.current, colors)],
          setCursor: [
            (u) => {
              const el = readoutRef.current;
              if (!el) return;
              const idx = u.cursor.idx;
              const left = u.cursor.left ?? -1;
              if (idx === null || idx === undefined || left < 0) {
                el.style.display = "none";
                return;
              }
              const t = u.posToVal(left, "x");
              const parts = [`t = ${(t * 1e3).toFixed(4)} ms`];
              seriesPlan.forEach((s, k) => {
                const v = u.data[k + 1]?.[idx];
                if (v !== null && v !== undefined) parts.push(`${CHANNEL_META[s.ch].label[0]}${s.filtered ? "f" : ""} ${fmtNum(v as number)} ${CHANNEL_META[s.ch].unit}`);
              });
              el.textContent = parts.join("  ·  ");
              el.style.display = "block";
            },
          ],
        },
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colors.version, channels.join(","), JSON.stringify(yRange), seriesPlan, live],
  );

  const getData = useCallback((): PullResult | null => {
    const p = propsRef.current;
    const src = p.source();
    if (!src) return null;
    const view = p.view();
    let i0: number;
    let i1: number;
    if (view.range) {
      i0 = indexOfTime(src, view.range[0]);
      i1 = indexOfTime(src, view.range[1]);
    } else {
      const n = Math.round((view.tailS ?? 0.02) * src.rateHz);
      i1 = src.endIndex;
      i0 = i1 - n;
    }
    const a = Math.max(i0, src.startIndex);
    const b = Math.min(i1, src.endIndex);
    const buckets = Math.max(50, Math.floor(widthRef.current * 0.9));
    const arrays: Float32Array[] = [];
    let filt: Float32Array[] = [];
    if (b > a) {
      for (const ch of channels) arrays.push(src.read(ch, a, b));
      const cutoff = p.filteredCutoffHz;
      if (cutoff && b - a <= 400_000 && cutoff < src.rateHz * 0.45) {
        const d = designButterworthLowpass(2, cutoff, src.rateHz);
        filt = arrays.map((x) => Float32Array.from(sosFilter(d, x)));
      }
    }
    const ordered: Float32Array[] = [];
    for (const s of seriesPlan) {
      const k = channels.indexOf(s.ch);
      ordered.push(s.filtered ? filt[k] ?? new Float32Array(arrays[k]?.length ?? 0).fill(NaN) : arrays[k] ?? new Float32Array(0));
    }
    const t0 = b > a ? timeOfIndex(src, a) : 0;
    const env = minMaxEnvelope(ordered, t0, 1 / src.rateHz, buckets);
    p.onDisplayInfo?.({ samples: Math.max(0, b - a), buckets, perBucket: env.samplesPerBucket, spanS: (i1 - i0) / src.rateHz });
    const x0 = timeOfIndex(src, i0);
    const x1 = timeOfIndex(src, i1);
    return { data: [env.x, ...env.ys.map(gapsToNull)] as uPlot.AlignedData, resetScales: true, x: [x0, x1 > x0 ? x1 : x0 + 1e-6] };
  }, [channels, seriesPlan]);

  return (
    <div style={{ height: props.height ?? "100%" }} className="relative min-h-0 w-full">
      <div ref={readoutRef} className="num pointer-events-none absolute right-2 top-1 z-10 hidden rounded-[2px] border border-border bg-panel/90 px-1.5 py-0.5 text-[10px] text-text" aria-hidden />
      <UPlotChart makeOptions={makeOptions} getData={getData} fps={fps} deps={[makeOptions]} live={live} ariaLabel={ariaLabel} />
    </div>
  );
}

function padRange(mn: number | null, mx: number | null): [number, number] {
  if (mn === null || mx === null || !Number.isFinite(mn) || !Number.isFinite(mx)) return [0, 1];
  if (mn === mx) return [mn - 1, mx + 1];
  const pad = (mx - mn) * 0.08;
  return [mn - pad, mx + pad];
}

export function fmtNum(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "";
  const a = Math.abs(v);
  if (a >= 10000) return `${(v / 1000).toFixed(0)}k`;
  if (a >= 1000) return `${(v / 1000).toFixed(1)}k`;
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

function fmtTime(t: number, ticks: number[]): string {
  const span = ticks.length > 1 ? Math.abs(ticks[ticks.length - 1] - ticks[0]) : Math.abs(t);
  if (span < 2e-3) return `${(t * 1e6).toFixed(0)}µs`;
  if (span < 2) return `${(t * 1e3).toFixed(span < 0.02 ? 2 : span < 0.2 ? 1 : 0)}ms`;
  return `${t.toFixed(2)}s`;
}

function drawOverlays(u: uPlot, p: WaveformChartProps, colors: ReturnType<typeof useThemeColors>): void {
  const ctx = u.ctx;
  const { left, top, width, height } = u.bbox;
  const dpr = devicePixelRatio || 1;
  const xOf = (t: number) => u.valToPos(t, "x", true);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.font = `${10 * dpr}px ${chartFonts().mono}`;
  // trigger level
  if (p.triggerLevel && p.channels.includes(p.triggerLevel.channel)) {
    const y = u.valToPos(p.triggerLevel.value, p.triggerLevel.channel, true);
    if (Number.isFinite(y)) {
      ctx.strokeStyle = colors.accent;
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.lineWidth = dpr;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(left + width, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = colors.accent;
      ctx.fillText(`T ${p.triggerLevel.value}`, left + 4 * dpr, y - 3 * dpr);
    }
  }
  // event markers
  const marks = p.markers?.() ?? [];
  for (const m of marks) {
    const x = xOf(m.t);
    if (!(x >= left && x <= left + width)) continue;
    ctx.strokeStyle = m.tone === "crit" ? colors.crit : m.tone === "info" ? colors.muted : colors.warn;
    ctx.lineWidth = dpr;
    ctx.setLineDash([2 * dpr, 3 * dpr]);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + height);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.moveTo(x - 4 * dpr, top);
    ctx.lineTo(x + 4 * dpr, top);
    ctx.lineTo(x, top + 6 * dpr);
    ctx.fill();
    if (m.label) ctx.fillText(m.label, x + 4 * dpr, top + 14 * dpr);
  }
  // cursors
  const cur = p.cursors;
  if (cur) {
    (["a", "b"] as const).forEach((k) => {
      const t = cur[k];
      if (t === null) return;
      const x = xOf(t);
      if (!(x >= left && x <= left + width)) return;
      ctx.strokeStyle = k === "a" ? colors.text : colors.accent;
      ctx.lineWidth = dpr;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + height);
      ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(k.toUpperCase(), x + 3 * dpr, top + height - 4 * dpr);
    });
  }
  ctx.restore();
}
