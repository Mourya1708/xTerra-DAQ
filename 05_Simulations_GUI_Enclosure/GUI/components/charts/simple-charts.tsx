"use client";
import { useCallback, useRef } from "react";
import uPlot from "uplot";
import { UPlotChart, axis, gapsToNull, type PullResult } from "./uplot-chart";
import { historyStore, type HistoryField } from "@/lib/live/stores";
import { useThemeColors } from "@/lib/hooks/use-live";
import { fmtNum } from "./waveform-chart";

export interface TrendSeries {
  field: HistoryField;
  label: string;
  color: string;
  scale?: string;
}

/** Trend plot of low-rate telemetry history (≈4 Hz samples). */
export function TrendChart({
  series,
  unit,
  yRange,
  reference,
  lastN = 600,
  ariaLabel,
}: {
  series: TrendSeries[];
  unit: string;
  yRange?: [number, number];
  reference?: { value: number; label: string };
  lastN?: number;
  ariaLabel: string;
}) {
  const colors = useThemeColors();
  const refRef = useRef(reference);
  refRef.current = reference;
  const makeOptions = useCallback(
    (size: { width: number; height: number }): uPlot.Options => ({
      width: size.width,
      height: size.height,
      legend: { show: false },
      cursor: { drag: { x: false, y: false }, points: { show: false } },
      padding: [6, 6, 0, 0],
      scales: { x: { time: false }, y: yRange ? { range: () => yRange } : { range: (_u, mn, mx) => [Math.min(0, Number.isFinite(mn) ? mn : 0), Math.max(1e-6, (Number.isFinite(mx) ? mx : 1) * 1.15)] } },
      axes: [
        axis(colors, { size: 22, values: (_u, t) => t.map((v) => (v === null ? "" : `${v.toFixed(0)}s`)) }),
        axis(colors, { size: 42, values: (_u, t) => t.map((v) => fmtNum(v)), label: unit, labelSize: 10 }),
      ],
      series: [{}, ...series.map((s) => ({ label: s.label, stroke: s.color, width: 1.25, points: { show: false } }))],
      hooks: {
        draw: [
          (u) => {
            const r = refRef.current;
            if (!r) return;
            const y = u.valToPos(r.value, "y", true);
            const ctx = u.ctx;
            const dpr = devicePixelRatio || 1;
            ctx.save();
            ctx.strokeStyle = colors.warn;
            ctx.setLineDash([5 * dpr, 4 * dpr]);
            ctx.lineWidth = dpr;
            ctx.beginPath();
            ctx.moveTo(u.bbox.left, y);
            ctx.lineTo(u.bbox.left + u.bbox.width, y);
            ctx.stroke();
            ctx.fillStyle = colors.warn;
            ctx.font = `${10 * dpr}px monospace`;
            ctx.fillText(r.label, u.bbox.left + 4 * dpr, y - 3 * dpr);
            ctx.restore();
          },
        ],
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colors.version, JSON.stringify(series), unit, JSON.stringify(yRange)],
  );
  const getData = useCallback((): PullResult => {
    const t = historyStore.series("t", lastN);
    const ys = series.map((s) => historyStore.series(s.field, lastN));
    // x relative to now
    const tEnd = t.length ? t[t.length - 1] : 0;
    const x = Array.from(t, (v) => v - tEnd);
    return { data: [x, ...ys.map(gapsToNull)] as uPlot.AlignedData, resetScales: true };
  }, [series, lastN]);
  return <UPlotChart makeOptions={makeOptions} getData={getData} fps={4} deps={[makeOptions]} ariaLabel={ariaLabel} />;
}

/** Generic XY chart for static data (spectra, responses). */
export function XYChart({
  data,
  series,
  xLog,
  xLabel,
  yLabel,
  yRange,
  xFormat,
  markers,
  ariaLabel,
  y2,
}: {
  data: uPlot.AlignedData | null;
  series: { label: string; color: string; scale?: string; width?: number; dash?: number[] }[];
  xLog?: boolean;
  xLabel: string;
  yLabel: string;
  yRange?: [number, number];
  xFormat?: (v: number) => string;
  markers?: { x: number; label: string; color?: string }[];
  ariaLabel: string;
  y2?: { label: string; range?: [number, number] };
}) {
  const colors = useThemeColors();
  const dataRef = useRef(data);
  dataRef.current = data;
  const markersRef = useRef(markers);
  markersRef.current = markers;
  const makeOptions = useCallback(
    (size: { width: number; height: number }): uPlot.Options => {
      const scales: uPlot.Scales = {
        x: xLog ? { time: false, distr: 3, log: 10 } : { time: false },
        y: yRange ? { range: () => yRange } : { auto: true },
      };
      const axes: uPlot.Axis[] = [
        axis(colors, { size: 30, label: xLabel, labelSize: 12, values: (_u, t) => t.map((v) => (v === null ? "" : xFormat ? xFormat(v) : fmtNum(v))) }),
        axis(colors, { size: 46, label: yLabel, labelSize: 12, values: (_u, t) => t.map((v) => fmtNum(v)) }),
      ];
      if (y2) {
        scales.y2 = y2.range ? { range: () => y2.range! } : { auto: true };
        axes.push(axis(colors, { scale: "y2", side: 1, grid: { show: false }, size: 46, label: y2.label, labelSize: 12, values: (_u, t) => t.map((v) => fmtNum(v)) }));
      }
      return {
        width: size.width,
        height: size.height,
        legend: { show: false },
        cursor: { drag: { x: true, y: false, setScale: true }, points: { show: false } },
        padding: [8, 8, 0, 0],
        scales,
        axes,
        series: [{}, ...series.map((s) => ({ label: s.label, stroke: s.color, width: s.width ?? 1.25, scale: s.scale ?? "y", dash: s.dash, points: { show: false } }))],
        hooks: {
          draw: [
            (u) => {
              const ms = markersRef.current;
              if (!ms) return;
              const ctx = u.ctx;
              const dpr = devicePixelRatio || 1;
              ctx.save();
              for (const m of ms) {
                const x = u.valToPos(m.x, "x", true);
                if (!(x >= u.bbox.left && x <= u.bbox.left + u.bbox.width)) continue;
                ctx.strokeStyle = m.color ?? colors.accent;
                ctx.setLineDash([4 * dpr, 3 * dpr]);
                ctx.lineWidth = dpr;
                ctx.beginPath();
                ctx.moveTo(x, u.bbox.top);
                ctx.lineTo(x, u.bbox.top + u.bbox.height);
                ctx.stroke();
                ctx.fillStyle = ctx.strokeStyle;
                ctx.font = `${10 * dpr}px monospace`;
                ctx.fillText(m.label, x + 4 * dpr, u.bbox.top + 12 * dpr);
              }
              ctx.restore();
            },
          ],
        },
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colors.version, JSON.stringify(series), xLog, xLabel, yLabel, JSON.stringify(yRange), JSON.stringify(y2)],
  );
  const getData = useCallback((): PullResult | null => (dataRef.current ? { data: dataRef.current, resetScales: true } : null), []);
  return <UPlotChart makeOptions={makeOptions} getData={getData} fps={10} deps={[makeOptions]} live={false} ariaLabel={ariaLabel} />;
}

/** Tiny canvas sparkline for tables / tiles. */
export function Sparkline({ values, color, width = 80, height = 18 }: { values: ArrayLike<number>; color: string; width?: number; height?: number }) {
  const pts: string[] = [];
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    mn = Math.min(mn, v);
    mx = Math.max(mx, v);
  }
  if (!Number.isFinite(mn)) return <svg width={width} height={height} aria-hidden />;
  const span = mx - mn || 1;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    pts.push(`${((i / Math.max(1, values.length - 1)) * width).toFixed(1)},${(height - 1 - ((v - mn) / span) * (height - 2)).toFixed(1)}`);
  }
  return (
    <svg width={width} height={height} aria-hidden className="overflow-visible">
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth={1} />
    </svg>
  );
}
