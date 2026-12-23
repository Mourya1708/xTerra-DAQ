import { useDaqStore } from "@/stores/daq-store";
import { waveformStore } from "@/lib/live/waveform-store";

/** Transient-event markers (seconds on the live time axis). */
export function transientMarkers(): { t: number; label: string; tone?: "warn" | "crit" | "info" }[] {
  const ev = useDaqStore.getState().events;
  const out: { t: number; label: string; tone?: "warn" | "crit" | "info" }[] = [];
  for (const e of ev) {
    if (e.code !== "OVERCURRENT_TRANSIENT" && e.code !== "VOLTAGE_SAG") continue;
    const idx = e.timeUs * (waveformStore.rateHz / 1e6);
    const t = (idx - waveformStore.originIndex) / waveformStore.rateHz;
    const m = /≈(\d+) A/.exec(e.message);
    out.push({ t, label: e.code === "VOLTAGE_SAG" ? "SAG" : m ? `${m[1]} A` : "TR", tone: e.severity === "warning" ? "warn" : "info" });
    if (out.length > 40) break;
  }
  return out;
}
