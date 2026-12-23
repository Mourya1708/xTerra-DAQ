"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Circle, Download, FastForward, Pause, Play, Pencil, SkipBack, SkipForward, Square, Trash2, FolderOpen, Check, X } from "lucide-react";
import type { RecordingSession } from "@/types/daq";
import { deleteSession, listSessions, renameSession } from "@/lib/storage/recording-db";
import { loadPlayback, playbackToCsv, type PlaybackData } from "@/lib/storage/playback";
import { onRecordingsChanged, startRecording, stopRecording } from "@/lib/live/controller";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Badge, EmptyState, KeyValue, Meter, PageHeader, Panel } from "@/components/instrumentation/panel";
import { Button, Checkbox, Dialog, DialogContent, Input, Select } from "@/components/ui/primitives";
import { WaveformChart } from "@/components/charts/waveform-chart";
import { playbackSource } from "@/lib/live/wave-source";
import { tempColor } from "@/features/thermal/heatmap";
import { downloadText, duration, useNowSafe } from "./util";
import { HW } from "@/lib/config/hardware";
import { EventRow } from "@/features/shared/event-list";

const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5, 10];

export function RecordingsPage() {
  const [sessions, setSessions] = useState<RecordingSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pb, setPb] = useState<PlaybackData | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RecordingSession | null>(null);
  const rec = useDaqStore((s) => s.recording);
  const status = useDaqStore((s) => s.status);
  const recSettings = useSettingsStore((s) => s.settings.recording);
  const patch = useSettingsStore((s) => s.patch);
  const notify = useDaqStore((s) => s.notify);
  const [name, setName] = useState("");
  const now = useNowSafe(500);

  const refresh = useCallback(async () => {
    try {
      setSessions(await listSessions());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const off = onRecordingsChanged(() => void refresh());
    return () => {
      off();
    };
  }, [refresh]);
  useEffect(() => {
    if (!rec.active) return;
    const id = setInterval(() => void refresh(), 2000);
    return () => clearInterval(id);
  }, [rec.active, refresh]);

  const used = sessions.reduce((a, s) => a + s.bytes, 0);
  const limit = recSettings.storageLimitMB * 1e6;

  const open = async (s: RecordingSession) => {
    try {
      setPb(await loadPlayback(s));
    } catch (e) {
      notify("error", `Could not load session: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Recordings & Playback" description="Bounded, decimated demonstration recordings stored in this browser (IndexedDB). Full-resolution 2 MSPS recording is a backend feature.">
        <Badge tone="muted">V/I stored at {recSettings.waveformRateHz / 1000} kSPS (boxcar-decimated) · thermal 10 Hz · max {recSettings.maxDurationS} s</Badge>
      </PageHeader>

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <Panel title="Record" bodyClassName="flex flex-col gap-2">
            {rec.active ? (
              <>
                <div className="flex items-center gap-2 text-[12px]">
                  <Circle className="blink size-3 fill-crit text-crit" />
                  <span className="num">
                    {rec.name || "Session"} · {duration(rec.startedWallMs ? (now - rec.startedWallMs) / 1000 : 0)} · {(rec.bytes / 1e6).toFixed(2)} MB
                  </span>
                </div>
                <Meter value={(rec.durationS || 0) / recSettings.maxDurationS} warn={0.8} crit={0.95} label="Recording duration vs limit" />
                <Button variant="danger" onClick={() => void stopRecording()}>
                  <Square /> Stop recording
                </Button>
              </>
            ) : (
              <>
                <Input aria-label="Session name" placeholder="Custom session name" value={name} onChange={(e) => setName(e.target.value)} />
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ["voltageCurrent", "Voltage / current"],
                      ["thermal", "Thermistors"],
                      ["can", "CAN frames"],
                      ["events", "Events"],
                    ] as const
                  ).map(([k, l]) => (
                    <Checkbox key={k} label={l} checked={recSettings.channels[k]} onChange={(v) => patch("recording", { ...recSettings, channels: { ...recSettings.channels, [k]: v } })} />
                  ))}
                </div>
                <Button variant="primary" disabled={status.acquisition !== "running" || !Object.values(recSettings.channels).some(Boolean)} onClick={() => (void startRecording(name), setName(""))}>
                  <Circle className="fill-crit text-crit" /> Start recording
                </Button>
                {status.acquisition !== "running" && <p className="text-[11px] text-muted">Start acquisition first.</p>}
              </>
            )}
            {rec.error && <p className="text-[11px] text-crit">{rec.error}</p>}
          </Panel>
          <Panel title="Storage" bodyClassName="flex flex-col gap-1.5">
            <div className="flex justify-between text-[11.5px]">
              <span className="text-muted">Used</span>
              <span className="num">
                {(used / 1e6).toFixed(1)} / {recSettings.storageLimitMB} MB
              </span>
            </div>
            <Meter value={used / limit} warn={0.75} crit={0.95} label="Storage usage" />
            <p className="text-[10.5px] text-faint">Explicit limit enforced by the recorder; change it in Settings → Recording.</p>
          </Panel>
          <Panel title="Sessions" subtitle={`${sessions.length}`} bodyClassName="max-h-[440px] overflow-y-auto p-1">
            {loading ? (
              <p className="p-2 text-[11.5px] text-muted">Loading…</p>
            ) : error ? (
              <p className="p-2 text-[11.5px] text-crit">IndexedDB unavailable: {error}</p>
            ) : sessions.length === 0 ? (
              <EmptyState title="No recordings">Start acquisition, then press Record.</EmptyState>
            ) : (
              <ul className="flex flex-col gap-1">
                {sessions.map((s) => (
                  <li key={s.id} className={`rounded-[3px] border px-2 py-1.5 ${pb?.session.id === s.id ? "border-accent bg-accent-soft" : "border-border bg-panel-2"}`}>
                    {renaming?.id === s.id ? (
                      <form
                        className="flex gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!renaming.name.trim()) return;
                          void renameSession(s.id, renaming.name.trim()).then(() => (setRenaming(null), void refresh()));
                        }}
                      >
                        <Input autoFocus aria-label="New name" value={renaming.name} onChange={(e) => setRenaming({ ...renaming, name: e.target.value })} className="h-6" />
                        <Button size="iconSm" type="submit" aria-label="Save name">
                          <Check />
                        </Button>
                        <Button size="iconSm" variant="ghost" type="button" aria-label="Cancel rename" onClick={() => setRenaming(null)}>
                          <X />
                        </Button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1">
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{s.name}</span>
                        {rec.sessionId === s.id && <Badge tone="crit">REC</Badge>}
                      </div>
                    )}
                    <div className="num mt-0.5 text-[10.5px] text-muted">
                      {new Date(s.createdIso).toLocaleString()} · {s.durationS.toFixed(1)} s · {(s.bytes / 1e6).toFixed(2)} MB · {s.scenario}
                    </div>
                    <div className="num text-[10.5px] text-faint">
                      {[s.channels.voltageCurrent && `V/I ${s.waveformRateHz / 1000}k`, s.channels.thermal && "thermal", s.channels.can && `${s.canFrameCount} CAN`, s.channels.events && `${s.eventCount} events`].filter(Boolean).join(" · ")}
                    </div>
                    <div className="mt-1 flex gap-1">
                      <Button size="sm" variant="primary" disabled={rec.sessionId === s.id || s.chunkCount === 0} onClick={() => void open(s)}>
                        <FolderOpen /> Play
                      </Button>
                      <Button size="sm" onClick={() => setRenaming({ id: s.id, name: s.name })} aria-label={`Rename ${s.name}`}>
                        <Pencil />
                      </Button>
                      <Button
                        size="sm"
                        disabled={s.chunkCount === 0}
                        onClick={() => void loadPlayback(s).then((d) => downloadText(`${s.name.replace(/[^\w-]+/g, "_")}.csv`, playbackToCsv(d)))}
                        aria-label={`Export ${s.name} as CSV`}
                      >
                        <Download /> CSV
                      </Button>
                      <Button size="sm" variant="danger" disabled={rec.sessionId === s.id} onClick={() => setConfirmDelete(s)} aria-label={`Delete ${s.name}`}>
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        {pb ? <Player data={pb} onClose={() => setPb(null)} /> : <Panel title="Playback"><EmptyState icon={<Play />} title="No session loaded">Select a session and press Play. Playback reads only recorded data from IndexedDB; it is separate from live acquisition.</EmptyState></Panel>}
      </div>

      <Dialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <DialogContent title="Delete recording?" description="This permanently removes the session and its data from this browser's IndexedDB. It cannot be undone.">
          <p className="text-[12px]">{confirmDelete?.name}</p>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const s = confirmDelete;
                setConfirmDelete(null);
                if (!s) return;
                if (pb?.session.id === s.id) setPb(null);
                void deleteSession(s.id).then(refresh);
              }}
            >
              <Trash2 /> Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Player({ data, onClose }: { data: PlaybackData; onClose: () => void }) {
  const total = data.voltage.length / data.waveformRateHz || data.thermalScans / data.thermalRateHz;
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [windowS, setWindowS] = useState(0.5);
  const posRef = useRef(0);
  posRef.current = pos;
  const src = useMemo(() => playbackSource(data.waveformRateHz, data.voltage, data.current, data.power), [data]);
  const sensors = useSettingsStore((s) => s.settings.thermal);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      const next = posRef.current + dt * speed;
      if (next >= total) {
        setPos(total);
        setPlaying(false);
        return;
      }
      setPos(next);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total]);

  const events = data.events.filter((e) => e.severity !== "info" || e.code === "OVERCURRENT_TRANSIENT");
  const jump = (dir: 1 | -1) => {
    const list = dir > 0 ? events.filter((e) => e.tRelS > pos + 1e-3) : events.filter((e) => e.tRelS < pos - 1e-3).reverse();
    if (list[0]) setPos(Math.max(0, Math.min(total, list[0].tRelS + windowS / 2)));
  };
  const scan = Math.min(data.thermalScans - 1, Math.floor(pos * data.thermalRateHz));
  const temps = scan >= 0 ? data.temps.subarray(scan * HW.thermal.channels, (scan + 1) * HW.thermal.channels) : null;
  const hasWave = data.voltage.length > 0;

  return (
    <Panel
      title={`Playback — ${data.session.name}`}
      subtitle="RECORDED DATA · not live"
      actions={
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
      bodyClassName="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="info">PLAYBACK</Badge>
        <Button size="icon" aria-label="Jump to previous event" onClick={() => jump(-1)}>
          <SkipBack />
        </Button>
        <Button variant="primary" onClick={() => (pos >= total ? (setPos(0), setPlaying(true)) : setPlaying(!playing))}>
          {playing ? <Pause /> : <Play />} {playing ? "Pause" : "Play"}
        </Button>
        <Button size="icon" aria-label="Jump to next event" onClick={() => jump(1)}>
          <SkipForward />
        </Button>
        <FastForward className="ml-2 size-3.5 text-muted" />
        <Select aria-label="Playback speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {s}×
            </option>
          ))}
        </Select>
        <Select aria-label="Display window" value={windowS} onChange={(e) => setWindowS(Number(e.target.value))}>
          {[0.01, 0.05, 0.1, 0.5, 1, 5, 10].map((w) => (
            <option key={w} value={w}>
              {w < 1 ? `${w * 1000} ms` : `${w} s`} window
            </option>
          ))}
        </Select>
        <span className="num ml-auto text-[12px]">
          {pos.toFixed(3)} / {total.toFixed(3)} s
        </span>
      </div>
      <input
        type="range"
        aria-label="Playback timeline"
        min={0}
        max={total}
        step={0.001}
        value={pos}
        onChange={(e) => (setPos(Number(e.target.value)), setPlaying(false))}
        className="w-full"
      />
      <div className="relative h-2 w-full">
        {events.map((e) => (
          <button
            key={`${e.id}-${e.tRelS}`}
            type="button"
            title={`${e.tRelS.toFixed(3)} s · ${e.code}: ${e.message}`}
            onClick={() => setPos(Math.max(0, e.tRelS + windowS / 2))}
            className={`absolute top-0 h-2 w-1 -translate-x-1/2 rounded-sm ${e.severity === "critical" ? "bg-crit" : e.severity === "warning" ? "bg-warn" : "bg-info"}`}
            style={{ left: `${(e.tRelS / Math.max(total, 1e-9)) * 100}%` }}
          />
        ))}
      </div>
      {hasWave ? (
        <div className="flex flex-col gap-1">
          {(["voltage", "current", "power"] as const).map((ch) => (
            <div key={ch} className="h-[130px]">
              <WaveformChart
                source={() => src}
                channels={[ch]}
                view={() => ({ range: [Math.max(0, posRef.current - windowS), Math.max(windowS, posRef.current)] })}
                markers={() => data.events.filter((e) => e.code === "OVERCURRENT_TRANSIENT" || e.severity !== "info").map((e) => ({ t: e.tRelS, label: e.code.slice(0, 10), tone: e.severity === "critical" ? "crit" : "warn" }))}
                live
                fps={20}
                ariaLabel={`Recorded ${ch}`}
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[12px] text-muted">No V/I data in this session.</p>
      )}
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-[10.5px] uppercase tracking-wide text-muted">Recorded thermal at playhead</div>
          {temps ? (
            <div className="grid grid-cols-5 gap-1">
              {Array.from(temps).map((t, i) => (
                <div key={i} className="num flex h-8 flex-col justify-center rounded-[2px] px-1 text-[10px] text-white" style={{ background: tempColor(t, sensors.warningC, sensors.criticalC) }}>
                  <span className="font-semibold">{sensors.sensors[i].id}</span>
                  <span>{Number.isFinite(t) ? t.toFixed(1) : "OPEN"}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[11.5px] text-muted">No thermal data recorded.</p>
          )}
        </div>
        <div>
          <div className="mb-1 text-[10.5px] uppercase tracking-wide text-muted">Recorded events ({data.events.length})</div>
          <ul className="max-h-48 overflow-y-auto rounded-[3px] border border-border">
            {data.events.length === 0 && <li className="p-2 text-[11.5px] text-muted">None</li>}
            {data.events.map((e, i) => (
              <li key={`${e.id}-${i}`} onClick={() => setPos(Math.max(0, e.tRelS + windowS / 2))} className="cursor-pointer hover:bg-panel-3">
                <EventRow e={{ ...e, timeUs: e.tRelS * 1e6 }} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      <KeyValue k="Session metadata" v={`${data.session.waveformRateHz / 1000} kSPS V/I · ${data.thermalScans} thermal scans · ${data.canFrames.length} CAN frames · scenario ${data.session.scenario}`} mono={false} />
    </Panel>
  );
}
