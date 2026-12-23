"use client";
import type { SensorHealth } from "@/types/daq";
import { thermalStore } from "@/lib/live/stores";
import { usePolledVersion } from "@/lib/hooks/use-live";
import { useSettingsStore } from "@/stores/settings-store";
import { useCalibrationStore, isCalibrationValid } from "@/stores/calibration-store";
import { cn } from "@/lib/utils/cn";
import { SENSOR_GROUPS } from "@/lib/config/defaults";

/** Temperature → colour on a perceptual blue→teal→amber→red scale (−20…200 °C, anchored on thresholds). */
export function tempColor(t: number, warn: number, crit: number): string {
  if (!Number.isFinite(t)) return "var(--panel-3)";
  const stops: [number, [number, number, number]][] = [
    [-20, [40, 70, 140]],
    [20, [30, 120, 150]],
    [warn * 0.6 + 10, [40, 150, 110]],
    [warn, [215, 165, 55]],
    [crit, [235, 85, 70]],
    [200, [170, 30, 60]],
  ];
  for (let k = 1; k < stops.length; k++) {
    const [t1, c1] = stops[k];
    const [t0, c0] = stops[k - 1];
    if (t <= t1 || k === stops.length - 1) {
      const f = Math.max(0, Math.min(1, (t - t0) / (t1 - t0 || 1)));
      const c = c0.map((v, i) => Math.round(v + (c1[i] - v) * f));
      return `rgb(${c[0]},${c[1]},${c[2]})`;
    }
  }
  return "var(--panel-3)";
}

export const HEALTH_LABEL: Record<SensorHealth, string> = { ok: "OK", warning: "WARN", critical: "CRIT", open: "OPEN", short: "SHORT", uncalibrated: "UNCAL" };

export function ThermalHeatmap({ compact, selected, onSelect, hz = 4 }: { compact?: boolean; selected?: number; onSelect?: (i: number) => void; hz?: number }) {
  usePolledVersion(() => thermalStore.version, hz);
  const thermal = useSettingsStore((s) => s.settings.thermal);
  const records = useCalibrationStore((s) => s.records);
  return (
    <div className={cn("grid gap-1", compact ? "grid-cols-5" : "grid-cols-5 lg:grid-cols-5")} role="grid" aria-label="Thermistor heatmap">
      {thermal.sensors.map((s, i) => {
        const t = thermalStore.latestT[i];
        const h = thermalStore.health(i, thermal.warningC, thermal.criticalC, isCalibrationValid(records[i]));
        const fault = h === "open" || h === "short";
        const bg = fault ? "transparent" : tempColor(t, thermal.warningC, thermal.criticalC);
        const has = thermalStore.version > 0;
        return (
          <button
            key={s.index}
            type="button"
            role="gridcell"
            onClick={() => onSelect?.(i)}
            title={`${s.id} ${s.name} · ${SENSOR_GROUPS.find((g) => g.id === s.group)?.label} · ${Number.isFinite(t) ? t.toFixed(2) + " °C" : HEALTH_LABEL[h]}`}
            className={cn(
              "relative flex min-w-0 flex-col items-start justify-between rounded-[3px] border px-1.5 text-left transition-colors",
              compact ? "h-9 py-0.5" : "h-14 py-1",
              fault ? "border-dashed border-crit text-crit" : "border-black/20 text-white",
              selected === i && "outline outline-2 outline-offset-1 outline-accent",
              !has && "opacity-50",
            )}
            style={{ background: has ? bg : "var(--panel-3)" }}
          >
            <span className={cn("num font-semibold leading-none drop-shadow", compact ? "text-[9.5px]" : "text-[10.5px]")}>{s.id}</span>
            <span className={cn("num leading-none drop-shadow", compact ? "text-[11px]" : "text-[14px]")}>
              {!has ? "—" : fault ? HEALTH_LABEL[h] : Number.isFinite(t) ? t.toFixed(compact ? 0 : 1) : "—"}
            </span>
            {!compact && <span className="truncate text-[9.5px] leading-none opacity-85 drop-shadow">{s.name !== s.id ? s.name : SENSOR_GROUPS.find((g) => g.id === s.group)?.label}</span>}
            {(h === "warning" || h === "critical") && <span className={cn("absolute right-1 top-1 size-1.5 rounded-full", h === "critical" ? "bg-white blink" : "bg-white")} />}
          </button>
        );
      })}
    </div>
  );
}
