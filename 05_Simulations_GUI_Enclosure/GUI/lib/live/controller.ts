"use client";
/**
 * UI-facing command layer. Components call these functions instead of
 * touching the provider directly, so notifications and state sync stay
 * consistent.
 */
import type { ScenarioId } from "@/types/daq";
import { getDataProvider } from "@/lib/data-provider";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useCalibrationStore } from "@/stores/calibration-store";
import { Recorder, type RecorderStopReason } from "@/lib/storage/recorder";
import { waveformStore } from "./waveform-store";

const notify = (k: "info" | "error" | "success", t: string) => useDaqStore.getState().notify(k, t);

export async function connectDevice(): Promise<void> {
  const r = await getDataProvider().connect();
  if (!r.ok) notify("error", r.error ?? "Connection failed");
}

export async function disconnectDevice(): Promise<void> {
  if (activeRecorder) await stopRecording();
  await getDataProvider().disconnect();
}

export async function startAcquisition(): Promise<void> {
  const r = await getDataProvider().startAcquisition();
  if (!r.ok) notify("error", r.error ?? "Could not start acquisition");
}

export async function stopAcquisition(): Promise<void> {
  await getDataProvider().stopAcquisition();
}

export function togglePauseVisualization(): void {
  const s = useDaqStore.getState();
  const pausing = !s.visualizationPaused;
  waveformStore.pausedSnapshot = pausing ? waveformStore.snapshot() : null;
  s.setPaused(pausing);
}

export async function setScenario(id: ScenarioId): Promise<void> {
  await getDataProvider().setScenario(id);
}

export async function clearLatched(): Promise<void> {
  const r = await getDataProvider().clearLatchedFaults();
  if (!r.ok) notify("error", r.error ?? "Cannot clear fault");
  else notify("success", "Latched fault cleared");
}

export async function acknowledgeFault(id: number): Promise<void> {
  await getDataProvider().acknowledgeFault(id);
  useDaqStore.getState().ackLocal(id);
}

export function armTrigger(): void {
  waveformStore.arm(useSettingsStore.getState().settings.trigger);
}

/* ------------------------------ recording ------------------------------ */

let activeRecorder: Recorder | null = null;
const recordingListeners = new Set<() => void>();
export const onRecordingsChanged = (l: () => void) => {
  recordingListeners.add(l);
  return () => recordingListeners.delete(l);
};
const fireRecordingsChanged = () => recordingListeners.forEach((l) => l());

export async function startRecording(name?: string): Promise<void> {
  if (activeRecorder) return;
  const st = useDaqStore.getState();
  if (st.status.acquisition !== "running") {
    notify("error", "Start acquisition before recording.");
    return;
  }
  const s = useSettingsStore.getState().settings;
  const rec = new Recorder(
    getDataProvider(),
    {
      name: name ?? st.recording.name ?? "",
      channels: s.recording.channels,
      waveformRateHz: s.recording.waveformRateHz,
      maxDurationS: s.recording.maxDurationS,
      storageLimitBytes: s.recording.storageLimitMB * 1e6,
      scenario: st.status.scenario,
      calibration: () => useCalibrationStore.getState().records.map((r) => ({ beta: r.beta, r25Ohm: r.r25Ohm })),
    },
    (sess) => {
      useDaqStore.getState().setRecording({ bytes: sess.bytes, durationS: sess.durationS });
    },
    (reason: RecorderStopReason, sess, error) => {
      activeRecorder = null;
      useDaqStore.getState().setRecording({ active: false, sessionId: null, startedWallMs: null, error: error ?? null });
      const msg: Record<RecorderStopReason, string> = {
        user: "Recording saved",
        "max-duration": "Recording stopped: maximum duration reached",
        "storage-limit": "Recording stopped: storage limit reached",
        error: `Recording failed: ${error ?? "unknown error"}`,
        "acquisition-stopped": "Recording stopped because acquisition stopped",
      };
      notify(reason === "error" ? "error" : reason === "user" ? "success" : "info", `${msg[reason]} — "${sess.name}" (${sess.durationS.toFixed(1)} s)`);
      fireRecordingsChanged();
    },
  );
  try {
    await rec.start();
    activeRecorder = rec;
    useDaqStore.getState().setRecording({ active: true, sessionId: rec.session.id, name: rec.session.name, startedWallMs: Date.now(), bytes: 0, durationS: 0, error: null });
    fireRecordingsChanged();
  } catch (e) {
    notify("error", e instanceof Error ? e.message : String(e));
  }
}

export async function stopRecording(): Promise<void> {
  if (!activeRecorder) return;
  await activeRecorder.stop("user");
}
