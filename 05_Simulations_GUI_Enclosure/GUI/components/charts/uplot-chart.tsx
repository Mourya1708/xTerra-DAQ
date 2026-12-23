"use client";
/**
 * Thin, lifecycle-safe uPlot wrapper.
 *
 * - The chart instance is created once per `deps` change and destroyed on unmount.
 * - Data is PULLED via `getData()` on requestAnimationFrame, throttled to `fps`,
 *   so high-rate ingestion never triggers React renders.
 * - Size follows the container (ResizeObserver).
 */
import { useEffect, useRef } from "react";
import uPlot from "uplot";
import { cn } from "@/lib/utils/cn";

export interface PullResult {
  data: uPlot.AlignedData;
  /** Reset auto scales (true for live views; false preserves user zoom). */
  resetScales?: boolean;
  /** Optional explicit x range. */
  x?: [number, number];
}

export interface UPlotChartProps {
  makeOptions: (size: { width: number; height: number }) => uPlot.Options;
  getData: () => PullResult | null;
  fps?: number;
  deps: unknown[];
  className?: string;
  onReady?: (u: uPlot) => void;
  /** When false, stops pulling (e.g. paused / static view after first draw). */
  live?: boolean;
  ariaLabel: string;
}

export function UPlotChart({ makeOptions, getData, fps = 30, deps, className, onReady, live = true, ariaLabel }: UPlotChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const getDataRef = useRef(getData);
  getDataRef.current = getData;
  const liveRef = useRef(live);
  liveRef.current = live;
  const forceRef = useRef(true);

  // (re)create chart
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const size = { width: Math.max(50, Math.floor(rect.width)), height: Math.max(50, Math.floor(rect.height)) };
    const opts = makeOptions(size);
    const first = getDataRef.current();
    const empty: uPlot.AlignedData = [new Float64Array(0), ...opts.series.slice(1).map(() => new Float64Array(0))];
    const u = new uPlot(opts, first?.data ?? empty, el);
    plotRef.current = u;
    forceRef.current = true;
    onReady?.(u);
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      const w = Math.max(50, Math.floor(r.width));
      const h = Math.max(50, Math.floor(r.height));
      if (w !== u.width || h !== u.height) u.setSize({ width: w, height: h });
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      u.destroy();
      plotRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  // pull loop
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const interval = 1000 / fps;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (!liveRef.current && !forceRef.current) return;
      if (t - last < interval) return;
      last = t;
      const u = plotRef.current;
      if (!u) return;
      const r = getDataRef.current();
      forceRef.current = false;
      if (!r) return;
      u.batch(() => {
        u.setData(r.data, r.resetScales ?? true);
        if (r.x) u.setScale("x", { min: r.x[0], max: r.x[1] });
      });
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [fps]);

  // a non-live chart still needs one refresh when inputs change
  useEffect(() => {
    forceRef.current = true;
  });

  return <div ref={ref} role="img" aria-label={ariaLabel} className={cn("relative h-full min-h-0 w-full min-w-0 overflow-hidden", className)} />;
}

/** uPlot treats `null` (not NaN) as a gap; convert typed arrays for plotting. */
export function gapsToNull(a: ArrayLike<number>): (number | null)[] {
  const out = new Array<number | null>(a.length);
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    out[i] = Number.isFinite(v) ? v : null;
  }
  return out;
}

let monoFamily: string | null = null;
let sansFamily: string | null = null;
/** Resolve the bundled font families for canvas text (CSS variables do not work in canvas). */
export function chartFonts(): { mono: string; sans: string } {
  if (typeof window !== "undefined" && (monoFamily === null || sansFamily === null)) {
    const cs = getComputedStyle(document.documentElement);
    monoFamily = cs.getPropertyValue("--font-geist-mono").trim() || "ui-monospace, monospace";
    sansFamily = cs.getPropertyValue("--font-geist-sans").trim() || "ui-sans-serif, sans-serif";
  }
  return { mono: monoFamily ?? "monospace", sans: sansFamily ?? "sans-serif" };
}

/** Common axis styling. */
export function axis(c: { axis: string; grid: string }, opts: Partial<uPlot.Axis> = {}): uPlot.Axis {
  return {
    stroke: c.axis,
    grid: { stroke: c.grid, width: 1 },
    ticks: { stroke: c.grid, width: 1, size: 4 },
    font: `10px ${chartFonts().mono}`,
    labelFont: `10px ${chartFonts().sans}`,
    gap: 3,
    size: 44,
    ...opts,
  };
}
