"use client";
import { useState } from "react";
import { Circle, Pause, Play, PlugZap, Power, RotateCcw, Square, Unplug, ShieldAlert } from "lucide-react";
import type { ScenarioId } from "@/types/daq";
import { Button, Input, Select, Tip } from "@/components/ui/primitives";
import { useDaqStore } from "@/stores/daq-store";
import { SCENARIOS } from "@/lib/simulation/scenarios";
import { clearLatched, connectDevice, disconnectDevice, setScenario, startAcquisition, startRecording, stopAcquisition, stopRecording, togglePauseVisualization } from "@/lib/live/controller";
import { TriggerDialog } from "@/components/instrumentation/trigger-dialog";
import { waveformStore } from "@/lib/live/waveform-store";
import { usePolledVersion } from "@/lib/hooks/use-live";

export function Toolbar() {
  const status = useDaqStore((s) => s.status);
  const paused = useDaqStore((s) => s.visualizationPaused);
  const rec = useDaqStore((s) => s.recording);
  const setRecording = useDaqStore((s) => s.setRecording);
  const [recName, setRecName] = useState("");
  usePolledVersion(() => (waveformStore.armState === "disarmed" ? 0 : waveformStore.armState === "armed" ? 1 : waveformStore.armState === "collecting" ? 2 : 3), 4);

  const connected = status.connection !== "disconnected";
  const running = status.acquisition === "running";

  return (
    <div role="toolbar" aria-label="Acquisition controls" className="flex h-10 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-panel-2 px-2">
      {connected ? (
        <Button onClick={() => void disconnectDevice()} title="Disconnect simulated device">
          <Unplug /> <span className="hidden md:inline">Disconnect</span>
        </Button>
      ) : (
        <Button variant="primary" onClick={() => void connectDevice()} title="Connect simulated device">
          <PlugZap /> Connect
        </Button>
      )}
      <div className="mx-1 h-5 w-px bg-border" />
      <Button variant="ok" disabled={!connected || running || status.safeShutdownLatched || status.connection === "link-lost"} onClick={() => void startAcquisition()}>
        <Play /> <span className="hidden md:inline">Start</span>
      </Button>
      <Button variant="danger" disabled={!running} onClick={() => void stopAcquisition()}>
        <Square /> <span className="hidden md:inline">Stop</span>
      </Button>
      <Tip content="Freezes the plots only. Acquisition, recording, triggers and metrics keep running.">
        <Button active={paused} onClick={togglePauseVisualization} disabled={!connected}>
          {paused ? <Play /> : <Pause />} <span className="hidden lg:inline">{paused ? "Resume view" : "Pause view"}</span>
        </Button>
      </Tip>
      <div className="mx-1 h-5 w-px bg-border" />
      {rec.active ? (
        <Button variant="danger" onClick={() => void stopRecording()}>
          <Square /> Stop rec
        </Button>
      ) : (
        <>
          <Input aria-label="Recording session name" placeholder="Session name" className="hidden w-32 lg:block" value={recName} onChange={(e) => setRecName(e.target.value)} />
          <Button
            disabled={!running}
            onClick={() => {
              setRecording({ name: recName });
              void startRecording(recName);
              setRecName("");
            }}
            title="Record a bounded demonstration session to IndexedDB"
          >
            <Circle className="fill-crit text-crit" /> <span className="hidden md:inline">Record</span>
          </Button>
        </>
      )}
      <div className="mx-1 h-5 w-px bg-border" />
      <TriggerDialog />
      <span className="num hidden text-[10.5px] uppercase text-muted xl:inline" aria-live="polite">
        {waveformStore.armState === "disarmed" ? "trig: off" : `trig: ${waveformStore.armState}`}
      </span>
      {status.safeShutdownLatched && (
        <>
          <div className="mx-1 h-5 w-px bg-border" />
          <Button variant="warn" onClick={() => void clearLatched()} title="Clear latched safe shutdown (requires fault removed and board cooled)">
            <ShieldAlert /> Clear latched fault
          </Button>
        </>
      )}
      <div className="ml-auto flex items-center gap-1.5">
        <label htmlFor="scenario" className="hidden text-[11px] text-muted md:inline">
          Scenario
        </label>
        <Select id="scenario" value={status.scenario} onChange={(e) => void setScenario(e.target.value as ScenarioId)} className="max-w-56">
          {SCENARIOS.map((s, i) => (
            <option key={s.id} value={s.id}>
              {i + 1}. {s.label}
            </option>
          ))}
        </Select>
        <Tip content="Restart the selected scenario timeline">
          <Button size="icon" aria-label="Restart scenario" onClick={() => void setScenario(status.scenario)}>
            <RotateCcw />
          </Button>
        </Tip>
        {!connected && (
          <span className="flex items-center gap-1 text-[11px] text-muted">
            <Power className="size-3.5" /> offline
          </span>
        )}
      </div>
    </div>
  );
}
