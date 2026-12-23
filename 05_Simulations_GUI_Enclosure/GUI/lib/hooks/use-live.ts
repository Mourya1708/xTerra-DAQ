"use client";
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { useDaqStore } from "@/stores/daq-store";

/** Re-render at most `hz` times per second while `getVersion()` changes. */
export function usePolledVersion(getVersion: () => number, hz = 4, enabled = true): number {
  const [, force] = useReducer((x: number) => x + 1, 0);
  const last = useRef(-1);
  const getRef = useRef(getVersion);
  getRef.current = getVersion;
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      const v = getRef.current();
      if (v !== last.current) {
        last.current = v;
        force();
      }
    }, 1000 / hz);
    return () => clearInterval(id);
  }, [hz, enabled]);
  return last.current;
}

/** A ticking clock (ms) for elapsed-time displays. */
export function useNow(intervalMs = 500): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * Whether live data should be treated as stale: link lost, or acquisition
 * running but nothing delivered for > 750 ms (e.g. host stall).
 */
export function useDataFreshness(): { stale: boolean; live: boolean; reason: string | null } {
  const status = useDaqStore((s) => s.status);
  const now = useNow(250);
  if (status.connection === "disconnected") return { stale: false, live: false, reason: "Device disconnected" };
  if (status.connection === "link-lost") return { stale: true, live: false, reason: "USB link lost — readings are stale" };
  if (status.acquisition !== "running") return { stale: false, live: false, reason: status.acquisition === "fault-stopped" ? "Acquisition stopped by protection (latched)" : "Acquisition not running" };
  const age = status.lastDataWallMs ? now - status.lastDataWallMs : Infinity;
  if (age > 750) return { stale: true, live: false, reason: `No data received for ${(age / 1000).toFixed(1)} s` };
  return { stale: false, live: true, reason: null };
}

/** Diagnostics staleness is judged on the diagnostics stream itself (it keeps flowing during a host stall). */
export function useDiagnosticsStale(): boolean {
  const conn = useDaqStore((s) => s.status.connection);
  const at = useDaqStore((s) => s.diagnosticsWallMs);
  const now = useNow(500);
  if (conn === "disconnected") return false;
  return conn === "link-lost" || at === null || now - at > 1500;
}

export interface ThemeColors {
  v: string;
  i: string;
  p: string;
  f: string;
  ref: string;
  grid: string;
  axis: string;
  text: string;
  muted: string;
  accent: string;
  ok: string;
  warn: string;
  crit: string;
  panel: string;
  bg: string;
}

function readColors(): ThemeColors {
  if (typeof window === "undefined") {
    return { v: "#e8cf5a", i: "#45cfe0", p: "#d37ef0", f: "#ff9b5e", ref: "#7d8794", grid: "rgba(255,255,255,.06)", axis: "#6d7683", text: "#d9dee5", muted: "#8892a0", accent: "#2bb8c6", ok: "#3fb26b", warn: "#d9a33a", crit: "#ef5350", panel: "#12151a", bg: "#0b0d10" };
  }
  const cs = getComputedStyle(document.documentElement);
  const g = (n: string) => cs.getPropertyValue(n).trim();
  return { v: g("--wave-v"), i: g("--wave-i"), p: g("--wave-p"), f: g("--wave-f"), ref: g("--wave-ref"), grid: g("--grid"), axis: g("--axis"), text: g("--text"), muted: g("--muted"), accent: g("--accent"), ok: g("--ok"), warn: g("--warn"), crit: g("--crit"), panel: g("--panel"), bg: g("--bg") };
}

let themeVersion = 0;
const themeListeners = new Set<() => void>();
export function notifyThemeChanged(): void {
  themeVersion++;
  themeListeners.forEach((l) => l());
}

/** Theme colours resolved from CSS variables; updates when the theme changes. */
export function useThemeColors(): ThemeColors & { version: number } {
  const version = useSyncExternalStore(
    (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    () => themeVersion,
    () => 0,
  );
  return colorsFor(version);
}

let cached: (ThemeColors & { version: number }) | null = null;
/** Stable object per theme version (safe to use in dependency arrays). */
function colorsFor(version: number): ThemeColors & { version: number } {
  if (!cached || cached.version !== version) cached = { ...readColors(), version };
  return cached;
}
