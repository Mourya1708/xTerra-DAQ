"use client";
import { Moon, Sun, FlaskConical, AlertTriangle, Usb } from "lucide-react";
import { useDaqStore } from "@/stores/daq-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useNow } from "@/lib/hooks/use-live";
import { Badge, StatusDot, type Tone } from "@/components/instrumentation/panel";
import { Button, Tip } from "@/components/ui/primitives";
import { bytesPerSec, duration } from "@/lib/utils/format";

export function StatusBar() {
  const status = useDaqStore((s) => s.status);
  const diag = useDaqStore((s) => s.diagnostics);
  const faults = useDaqStore((s) => s.activeFaults);
  const rec = useDaqStore((s) => s.recording);
  const theme = useSettingsStore((s) => s.settings.theme);
  const patch = useSettingsStore((s) => s.patch);
  const now = useNow(500);

  const connTone: Tone = status.connection === "connected" ? "ok" : status.connection === "link-lost" ? "crit" : "muted";
  const connLabel = { connected: "Connected", disconnected: "Disconnected", connecting: "Connecting", "link-lost": "USB link lost" }[status.connection];
  const acqTone: Tone = status.acquisition === "running" ? "ok" : status.acquisition === "fault-stopped" ? "crit" : "muted";
  const acqLabel = { idle: "Idle", running: "Acquiring", stopped: "Stopped", "fault-stopped": "Fault stop (latched)" }[status.acquisition];
  const acqS = status.acquisition === "running" && status.acquisitionStartUs !== null ? (status.deviceTimeUs - status.acquisitionStartUs) / 1e6 : NaN;
  const warn = faults.filter((f) => f.severity === "warning").length;
  const crit = faults.filter((f) => f.severity === "critical").length;
  const recS = rec.active && rec.startedWallMs ? (now - rec.startedWallMs) / 1000 : 0;

  return (
    <header className="flex h-10 shrink-0 items-center gap-3 border-b border-border bg-panel px-3" role="banner">
      <div className="flex items-baseline gap-2">
        <span className="text-[14px] font-bold tracking-tight text-strong">
          x<span className="text-accent">Terra</span> DAQ
        </span>
        <span className="hidden text-[11px] text-muted md:inline">Multi-Channel DAQ &amp; Diagnostics</span>
      </div>
      <div className="mx-1 h-5 w-px bg-border" />
      <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden text-[11.5px]">
        <Item label="Device">
          <StatusDot tone={connTone} pulse={status.connection === "link-lost"} />
          <Usb className="size-3.5 text-muted" />
          <span className={connTone === "crit" ? "text-crit" : "text-text"}>{connLabel}</span>
        </Item>
        <Item label="Acquisition">
          <StatusDot tone={acqTone} pulse={status.acquisition === "running"} />
          <span className={acqTone === "crit" ? "text-crit" : "text-text"}>{acqLabel}</span>
          <span className="num text-muted">{duration(acqS)}</span>
        </Item>
        <Item label="Recording" className="hidden sm:flex">
          <StatusDot tone={rec.active ? "crit" : "muted"} pulse={rec.active} />
          <span className="num">{rec.active ? `REC ${duration(recS)}` : "Not recording"}</span>
        </Item>
        <Item label="USB throughput" className="hidden lg:flex">
          <span className="text-muted">USB</span>
          <span className="num">{diag && status.connection === "connected" ? bytesPerSec(diag.usbThroughputBps) : "—"}</span>
        </Item>
        <Item label="Active faults">
          <Tip content={`${crit} critical, ${warn} warning active`}>
            <span className="flex items-center gap-1">
              <AlertTriangle className={`size-3.5 ${crit ? "text-crit" : warn ? "text-warn" : "text-faint"}`} />
              <span className={`num ${crit ? "text-crit" : warn ? "text-warn" : "text-muted"}`}>
                {crit}C / {warn}W
              </span>
            </span>
          </Tip>
        </Item>
      </div>
      <Tip content="All data shown is produced by the in-browser simulation engine (MockDataProvider). No hardware is connected.">
        <span>
          <Badge tone="accent" className="cursor-help">
            <FlaskConical className="size-3" /> SIMULATION
          </Badge>
        </span>
      </Tip>
      <Button variant="ghost" size="icon" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} onClick={() => patch("theme", theme === "dark" ? "light" : "dark")}>
        {theme === "dark" ? <Sun /> : <Moon />}
      </Button>
    </header>
  );
}

function Item({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div aria-label={label} className={`flex shrink-0 items-center gap-1.5 ${className ?? ""}`}>
      {children}
    </div>
  );
}
