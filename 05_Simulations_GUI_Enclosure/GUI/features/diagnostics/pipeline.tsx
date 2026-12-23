"use client";
import { ArrowRight } from "lucide-react";
import type { PipelineStage } from "@/types/daq";
import { useDaqStore } from "@/stores/daq-store";
import { Meter, StatusDot, type Tone } from "@/components/instrumentation/panel";
import { bytes, bytesPerSec, pct } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

const TONE: Record<PipelineStage["status"], Tone> = { ok: "ok", warning: "warn", fault: "crit", idle: "muted" };

export function PipelineDiagram({ compact }: { compact?: boolean }) {
  const diag = useDaqStore((s) => s.diagnostics);
  const conn = useDaqStore((s) => s.status.connection);
  const stages: PipelineStage[] =
    diag?.pipeline ??
    (["ADC / peripherals", "DMA", "Internal SRAM", "External PSRAM (backlog)", "USB 2.0 HS", "Laptop (host queue)"] as const).map((label, k) => ({
      id: (["adc", "dma", "sram", "psram", "usb", "host"] as const)[k],
      label,
      rateBps: 0,
      occupancy: null,
      capacityBytes: null,
      status: "idle" as const,
    }));
  const stale = conn !== "connected";
  return (
    <div className={cn("flex items-stretch gap-1 overflow-x-auto", stale && "opacity-60")} aria-label="Data pipeline">
      {stages.map((s, k) => (
        <div key={s.id} className="flex min-w-0 flex-1 items-center gap-1">
          <div className={cn("flex min-w-[92px] flex-1 flex-col gap-1 rounded-[3px] border bg-panel-2 px-2 py-1.5", s.status === "fault" ? "border-crit/70" : s.status === "warning" ? "border-warn/70" : "border-border")}>
            <div className="flex items-center gap-1.5">
              <StatusDot tone={stale ? "muted" : TONE[s.status]} />
              <span className="truncate text-[10.5px] font-medium text-text">{s.label}</span>
            </div>
            <span className="num text-[11px] text-muted">{bytesPerSec(s.rateBps)}</span>
            {s.occupancy !== null && (
              <>
                <Meter value={s.occupancy} warn={s.id === "sram" ? 0.98 : 0.3} crit={0.9} label={`${s.label} occupancy`} />
                {!compact && (
                  <span className="num text-[10px] text-faint">
                    {pct(s.occupancy, 1)} of {bytes(s.capacityBytes ?? 0)}
                  </span>
                )}
              </>
            )}
          </div>
          {k < stages.length - 1 && <ArrowRight className="size-3.5 shrink-0 text-faint" aria-hidden />}
        </div>
      ))}
    </div>
  );
}
