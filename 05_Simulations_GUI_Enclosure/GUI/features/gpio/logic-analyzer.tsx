"use client";
import { useEffect, useRef } from "react";
import type { AuxPinConfig } from "@/types/daq";
import { auxStore } from "@/lib/live/stores";
import { AUX_MODE_LABEL, AUX_PINS } from "@/lib/gpio/capabilities";
import { useThemeColors } from "@/lib/hooks/use-live";
import { chartFonts } from "@/components/charts/uplot-chart";

export interface ChannelMeasurement {
  aux: number;
  edges: number;
  freqHz: number;
  duty: number;
  highUs: number;
  lowUs: number;
}

/** Measure edges/frequency/duty/pulse width for one channel in [t0, t1]. */
export function measureChannel(aux: number, t0: number, t1: number): ChannelMeasurement {
  const w = auxStore.channels[aux - 1].window(t0, t1);
  let level = w.initial;
  let last = t0;
  let high = 0;
  const rises: number[] = [];
  const highWidths: number[] = [];
  const lowWidths: number[] = [];
  let riseAt: number | null = null;
  let fallAt: number | null = null;
  for (let k = 0; k < w.times.length; k++) {
    const t = w.times[k];
    const l = w.levels[k];
    if (level) high += t - last;
    if (l === 1 && level === 0) {
      rises.push(t);
      if (fallAt !== null) lowWidths.push(t - fallAt);
      riseAt = t;
    } else if (l === 0 && level === 1) {
      if (riseAt !== null) highWidths.push(t - riseAt);
      fallAt = t;
    }
    level = l;
    last = t;
  }
  if (level) high += t1 - last;
  const freq = rises.length >= 2 ? ((rises.length - 1) * 1e6) / (rises[rises.length - 1] - rises[0]) : NaN;
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  return { aux, edges: w.times.length, freqHz: freq, duty: high / Math.max(1e-9, t1 - t0), highUs: avg(highWidths), lowUs: avg(lowWidths) };
}

export function LogicAnalyzer({
  config,
  spanUs,
  endUs,
  cursors,
  onCursor,
  live,
}: {
  config: AuxPinConfig[];
  spanUs: number;
  endUs: () => number;
  cursors: { a: number | null; b: number | null };
  onCursor: (k: "a" | "b", tUs: number) => void;
  live: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const colors = useThemeColors();
  const props = useRef({ config, spanUs, endUs, cursors, live });
  props.current = { config, spanUs, endUs, cursors, live };
  const LABEL_W = 120;

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    let raf = 0;
    let last = 0;
    let lastFrozenKey = "";
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const p = props.current;
      const key = `${p.spanUs}|${p.cursors.a}|${p.cursors.b}|${p.endUs()}|${cv.clientWidth}|${colors.version}`;
      if (!p.live && key === lastFrozenKey) return;
      if (now - last < 33) return;
      last = now;
      lastFrozenKey = key;
      const dpr = devicePixelRatio || 1;
      const W = cv.clientWidth;
      const H = cv.clientHeight;
      if (cv.width !== W * dpr || cv.height !== H * dpr) {
        cv.width = W * dpr;
        cv.height = H * dpr;
      }
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const fonts = chartFonts();
      const t1 = p.endUs();
      const t0 = t1 - p.spanUs;
      const plotW = W - LABEL_W - 8;
      const axisH = 18;
      const rowH = (H - axisH) / 8;
      const xOf = (t: number) => LABEL_W + ((t - t0) / p.spanUs) * plotW;
      // grid
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      ctx.font = `10px ${fonts.mono}`;
      ctx.fillStyle = colors.muted;
      for (let k = 0; k <= 10; k++) {
        const x = LABEL_W + (k / 10) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H - axisH);
        ctx.stroke();
        const rel = ((k / 10) * p.spanUs - p.spanUs) / 1000;
        ctx.fillText(Math.abs(rel) < 1e-9 ? "0" : `${rel.toFixed(p.spanUs < 1000 ? 3 : p.spanUs < 100000 ? 1 : 0)} ms`, x + 2, H - 5);
      }
      for (let ch = 0; ch < 8; ch++) {
        const cfg = p.config[ch];
        const pin = AUX_PINS[ch];
        const yTop = ch * rowH;
        const hi = yTop + rowH * 0.2;
        const lo = yTop + rowH * 0.75;
        ctx.strokeStyle = colors.grid;
        ctx.beginPath();
        ctx.moveTo(0, yTop + rowH);
        ctx.lineTo(W, yTop + rowH);
        ctx.stroke();
        ctx.fillStyle = colors.text;
        ctx.font = `600 11px ${fonts.mono}`;
        ctx.fillText(`AUX${ch + 1}`, 6, yTop + rowH * 0.42);
        ctx.font = `10px ${fonts.mono}`;
        ctx.fillStyle = colors.muted;
        ctx.fillText(`${pin.mcuPin} ${cfg ? AUX_MODE_LABEL[cfg.mode] : ""}`.slice(0, 18), 6, yTop + rowH * 0.78);
        if (!cfg || cfg.mode === "disabled") continue;
        const w = auxStore.channels[ch].window(t0, t1);
        const color = [colors.i, colors.v, colors.p, colors.f, colors.ok, colors.accent, colors.warn, colors.crit][ch];
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        let level = w.initial;
        let x = LABEL_W;
        ctx.moveTo(x, level ? hi : lo);
        // collapse dense edges into vertical bars per pixel
        let lastPx = -1;
        for (let k = 0; k < w.times.length; k++) {
          const nx = xOf(w.times[k]);
          const px = Math.floor(nx);
          if (px === lastPx) {
            ctx.moveTo(nx, hi);
            ctx.lineTo(nx, lo);
            level = w.levels[k];
            ctx.moveTo(nx, level ? hi : lo);
            continue;
          }
          lastPx = px;
          ctx.lineTo(nx, level ? hi : lo);
          level = w.levels[k];
          ctx.lineTo(nx, level ? hi : lo);
          x = nx;
        }
        ctx.lineTo(LABEL_W + plotW, level ? hi : lo);
        ctx.stroke();
      }
      // protocol annotations
      const ann = auxStore.annotations.toArray();
      ctx.font = `10px ${fonts.mono}`;
      for (let k = ann.length - 1; k >= 0; k--) {
        const a = ann[k];
        if (a.endUs < t0) break;
        if (a.startUs > t1) continue;
        const ch = a.aux - 1;
        const x0 = Math.max(LABEL_W, xOf(a.startUs));
        const x1 = Math.min(LABEL_W + plotW, xOf(a.endUs));
        if (x1 - x0 < 18) continue;
        const yTop = ch * rowH + rowH * 0.18;
        ctx.fillStyle = colors.accent + "33";
        ctx.strokeStyle = colors.accent;
        ctx.lineWidth = 1;
        ctx.fillRect(x0, yTop, x1 - x0, rowH * 0.6);
        ctx.strokeRect(x0, yTop, x1 - x0, rowH * 0.6);
        ctx.fillStyle = colors.text;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x0, yTop, x1 - x0, rowH * 0.6);
        ctx.clip();
        ctx.fillText(a.text, x0 + 3, yTop + rowH * 0.38);
        ctx.restore();
      }
      // cursors
      (["a", "b"] as const).forEach((k) => {
        const t = p.cursors[k];
        if (t === null) return;
        const x = xOf(t);
        if (x < LABEL_W || x > LABEL_W + plotW) return;
        ctx.strokeStyle = k === "a" ? colors.text : colors.accent;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H - axisH);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillText(k.toUpperCase(), x + 3, 10);
      });
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [colors]);

  return (
    <canvas
      ref={ref}
      className="h-full w-full cursor-crosshair"
      role="img"
      aria-label="Eight-channel logic analyzer"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - r.left;
        if (x < LABEL_W) return;
        const plotW = r.width - LABEL_W - 8;
        const t1 = props.current.endUs();
        const t = t1 - props.current.spanUs + ((x - LABEL_W) / plotW) * props.current.spanUs;
        onCursor(e.shiftKey || e.altKey ? "b" : "a", t);
      }}
    />
  );
}
