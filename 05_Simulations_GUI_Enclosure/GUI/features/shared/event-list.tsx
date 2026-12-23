"use client";
import { Check } from "lucide-react";
import type { DaqEvent } from "@/types/daq";
import { useDaqStore } from "@/stores/daq-store";
import { acknowledgeFault } from "@/lib/live/controller";
import { Badge, EmptyState, type Tone } from "@/components/instrumentation/panel";
import { Button } from "@/components/ui/primitives";
import { cn } from "@/lib/utils/cn";

const SEV_TONE: Record<DaqEvent["severity"], Tone> = { info: "info", warning: "warn", critical: "crit" };

export function fmtDeviceTime(us: number): string {
  return `${(us / 1e6).toFixed(3)} s`;
}

export function EventRow({ e, showAck }: { e: DaqEvent; showAck?: boolean }) {
  return (
    <li className="flex items-start gap-2 border-b border-border/60 px-1 py-1 text-[11.5px] last:border-b-0">
      <span className="num w-20 shrink-0 text-faint" title={e.wallIso}>
        {fmtDeviceTime(e.timeUs)}
      </span>
      <Badge tone={SEV_TONE[e.severity]} className="h-4 w-12 shrink-0 justify-center px-1 text-[9px] uppercase">
        {e.severity === "critical" ? "crit" : e.severity === "warning" ? "warn" : "info"}
      </Badge>
      <span className={cn("min-w-0 flex-1", e.active && !e.acknowledged && e.severity !== "info" ? "text-strong" : "text-text")}>
        <span className="num mr-1.5 text-[10px] text-faint">{e.code}</span>
        {e.message}
        {e.latched && <Badge tone="crit" className="ml-1.5 h-4 px-1 text-[9px]">LATCHED</Badge>}
      </span>
      {showAck && e.active && (
        <Button size="sm" variant={e.acknowledged ? "ghost" : "default"} disabled={e.acknowledged} onClick={() => void acknowledgeFault(e.id)} aria-label={`Acknowledge ${e.code}`}>
          <Check /> {e.acknowledged ? "Ack'd" : "Ack"}
        </Button>
      )}
    </li>
  );
}

export function RecentEvents({ limit = 30, filter }: { limit?: number; filter?: (e: DaqEvent) => boolean }) {
  const events = useDaqStore((s) => s.events);
  const list = (filter ? events.filter(filter) : events).slice(0, limit);
  if (!list.length) return <EmptyState title="No events yet">Events appear when acquisition starts or a scenario triggers faults.</EmptyState>;
  return (
    <ul className="h-full overflow-y-auto" aria-label="Event history">
      {list.map((e, i) => (
        <EventRow key={`${e.id}-${e.active ? "a" : "c"}-${i}`} e={e} />
      ))}
    </ul>
  );
}

export function ActiveFaults({ filter }: { filter?: (e: DaqEvent) => boolean }) {
  const faults = useDaqStore((s) => s.activeFaults);
  const list = filter ? faults.filter(filter) : faults;
  if (!list.length)
    return (
      <div className="flex h-full items-center justify-center gap-2 py-3 text-[12px] text-ok">
        <Check className="size-4" /> No active warnings or faults
      </div>
    );
  return (
    <ul className="h-full overflow-y-auto" aria-label="Active faults">
      {list.map((e) => (
        <EventRow key={e.id} e={e} showAck />
      ))}
    </ul>
  );
}
