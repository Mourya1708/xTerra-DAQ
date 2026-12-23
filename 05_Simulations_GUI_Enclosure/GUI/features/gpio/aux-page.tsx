"use client";
import { useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, ZoomIn, ZoomOut } from "lucide-react";
import type { AuxMode, AuxPinConfig } from "@/types/daq";
import { useSettingsStore } from "@/stores/settings-store";
import { useDaqStore } from "@/stores/daq-store";
import { AUX_MODE_LABEL, AUX_PINS, validateAuxConfig, defaultAuxConfig } from "@/lib/gpio/capabilities";
import { auxStore } from "@/lib/live/stores";
import { usePolledVersion } from "@/lib/hooks/use-live";
import { Badge, KeyValue, PageHeader, Panel } from "@/components/instrumentation/panel";
import { Button, Input, Select, Tip } from "@/components/ui/primitives";
import { LogicAnalyzer, measureChannel } from "./logic-analyzer";
import { si } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";

const SPANS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000];
const ALL_MODES: AuxMode[] = ["disabled", "digital-in", "digital-out", "pwm", "ppm", "uart", "spi", "i2c", "encoder", "interrupt", "enable"];

export function AuxPage() {
  const aux = useSettingsStore((s) => s.settings.aux);
  const patch = useSettingsStore((s) => s.patch);
  const notify = useDaqStore((s) => s.notify);
  const globalPaused = useDaqStore((s) => s.visualizationPaused);
  const [draft, setDraft] = useState<AuxPinConfig[]>(aux);
  const [span, setSpan] = useState(50_000);
  const [hold, setHold] = useState<number | null>(null);
  const [cursors, setCursors] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  usePolledVersion(() => auxStore.version, 2);
  const conflicts = validateAuxConfig(draft);
  const dirty = JSON.stringify(draft) !== JSON.stringify(aux);
  const frozen = hold !== null || globalPaused;
  const frozenEnd = useRef<number>(0);
  if (globalPaused && hold === null && frozenEnd.current === 0) frozenEnd.current = auxStore.latestUs;
  if (!globalPaused) frozenEnd.current = 0;
  const endUs = () => (hold !== null ? hold : globalPaused ? frozenEnd.current : auxStore.latestUs - 2_000);
  const t1 = endUs();
  const t0 = t1 - span;
  const meas = useMemo(() => aux.map((c) => measureChannel(c.aux, t0, t1)), [aux, t0, t1]);

  const setPin = (i: number, p: Partial<AuxPinConfig>) => setDraft((d) => d.map((c, k) => (k === i ? { ...c, ...p } : c)));
  const apply = () => {
    const e = patch("aux", draft);
    if (Object.keys(e).length) notify("error", Object.values(e)[0]);
    else notify("success", "AUX configuration applied to the simulator (no hardware command sent).");
  };
  const zoom = (dir: number) => setSpan((s) => SPANS[Math.max(0, Math.min(SPANS.length - 1, SPANS.indexOf(s) + dir))] ?? s);

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="AUX GPIO / Logic Analyzer" description="Eight programmable pins · 3.3 V nominal logic. Capability map is configurable; timer/alternate-function capabilities are under engineering review.">
        <Badge tone="warn">Timer functions marked UNVERIFIED are simulation-only</Badge>
      </PageHeader>

      <Panel
        title="Pin configuration"
        subtitle={dirty ? "unapplied changes" : "applied"}
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => setDraft(defaultAuxConfig())}>
              Defaults
            </Button>
            <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setDraft(aux)}>
              Revert
            </Button>
            <Button size="sm" variant="primary" disabled={!dirty || conflicts.length > 0} onClick={apply}>
              Apply
            </Button>
          </>
        }
        bodyClassName="overflow-x-auto p-0"
      >
        <table className="w-full min-w-[980px] text-[11.5px]">
          <thead className="bg-panel-2 text-[10.5px] uppercase tracking-wide text-muted">
            <tr>
              {["AUX", "MCU pin", "Proposed function", "Mode", "Capability", "Label", "Parameters"].map((h) => (
                <th key={h} className="px-2 py-1.5 text-left font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {draft.map((c, i) => {
              const pin = AUX_PINS[i];
              const cap = pin.capabilities[c.mode];
              const bad = conflicts.some((x) => x.aux.includes(c.aux));
              return (
                <tr key={c.aux} className={cn("border-t border-border/60", bad && "bg-crit-soft")}>
                  <td className="num px-2 font-semibold">AUX{c.aux}</td>
                  <td className="num px-2">{pin.mcuPin}</td>
                  <td className="px-2 text-muted">{pin.proposedFunction}</td>
                  <td className="px-2 py-0.5">
                    <Select aria-label={`AUX${c.aux} mode`} value={c.mode} onChange={(e) => setPin(i, { mode: e.target.value as AuxMode })} className="h-6">
                      {ALL_MODES.map((m) => (
                        <option key={m} value={m} disabled={!pin.capabilities[m]}>
                          {AUX_MODE_LABEL[m]}
                          {!pin.capabilities[m] ? " (n/a on this pin)" : pin.capabilities[m] === "unverified" ? " (unverified)" : ""}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-2">
                    {cap && (
                      <Badge tone={cap === "proposed" ? "info" : cap === "unverified" ? "warn" : "muted"}>{cap === "proposed" ? "PIN MAP" : cap === "unverified" ? "UNVERIFIED" : "GPIO"}</Badge>
                    )}
                  </td>
                  <td className="px-2">
                    <Input aria-label={`AUX${c.aux} label`} value={c.label} className="h-6 w-28" onChange={(e) => setPin(i, { label: e.target.value })} />
                  </td>
                  <td className="px-2">
                    <div className="flex items-center gap-1.5">
                      {c.mode === "pwm" && (
                        <>
                          <Input aria-label="PWM frequency" type="number" className="h-6 w-20" value={c.pwmFreqHz} onChange={(e) => setPin(i, { pwmFreqHz: e.target.valueAsNumber })} />
                          <span className="text-muted">Hz</span>
                          <Input aria-label="PWM duty" type="number" className="h-6 w-16" value={+(c.pwmDuty * 100).toFixed(2)} onChange={(e) => setPin(i, { pwmDuty: e.target.valueAsNumber / 100 })} />
                          <span className="text-muted">% duty</span>
                        </>
                      )}
                      {c.mode === "uart" && (
                        <Select aria-label="UART baud" className="h-6" value={c.uartBaud} onChange={(e) => setPin(i, { uartBaud: Number(e.target.value) })}>
                          {[9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].map((b) => (
                            <option key={b} value={b}>
                              {b} baud
                            </option>
                          ))}
                        </Select>
                      )}
                      {c.mode === "digital-out" && (
                        <Select aria-label="Output level" className="h-6" value={c.outputLevel} onChange={(e) => setPin(i, { outputLevel: Number(e.target.value) as 0 | 1 })}>
                          <option value={0}>Low (0 V)</option>
                          <option value={1}>High (3.3 V)</option>
                        </Select>
                      )}
                      {c.mode === "spi" && <span className="text-muted">SPI2 · 1 MHz · mode 0 (sim)</span>}
                      {c.mode === "i2c" && <span className="text-muted">I2C1 · 400 kHz (sim)</span>}
                      {c.mode === "encoder" && <span className="text-muted">Quadrature A/B on AUX7/AUX8</span>}
                      {c.mode === "ppm" && <span className="text-muted">8 ch · 22.5 ms frame</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {conflicts.length > 0 && (
          <ul className="border-t border-crit/50 bg-crit-soft px-3 py-1.5 text-[11.5px] text-crit" role="alert">
            {conflicts.map((c) => (
              <li key={c.message}>⛔ {c.message}</li>
            ))}
          </ul>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Panel
          title="Logic analyzer"
          subtitle={`${span >= 1000 ? `${span / 1000} ms` : `${span} µs`} window · click = cursor A · shift+click = cursor B`}
          actions={
            <>
              <Select aria-label="Timebase" className="h-6" value={span} onChange={(e) => setSpan(Number(e.target.value))}>
                {SPANS.map((s) => (
                  <option key={s} value={s}>
                    {s >= 1000 ? `${s / 1000} ms` : `${s} µs`}
                  </option>
                ))}
              </Select>
              <Button size="iconSm" aria-label="Zoom in" onClick={() => zoom(-1)}>
                <ZoomIn />
              </Button>
              <Button size="iconSm" aria-label="Zoom out" onClick={() => zoom(1)}>
                <ZoomOut />
              </Button>
              <Button size="iconSm" aria-label="Pan left" disabled={!frozen} onClick={() => setHold(endUs() - span * 0.25)}>
                <ChevronLeft />
              </Button>
              <Button size="iconSm" aria-label="Pan right" disabled={!frozen} onClick={() => setHold(Math.min(auxStore.latestUs, endUs() + span * 0.25))}>
                <ChevronRight />
              </Button>
              <Tip content="Hold the logic view (acquisition continues)">
                <Button size="sm" active={hold !== null} onClick={() => setHold(hold === null ? endUs() : null)}>
                  {hold !== null ? <Play /> : <Pause />} {hold !== null ? "Run" : "Hold"}
                </Button>
              </Tip>
            </>
          }
          bodyClassName="h-[420px] p-1"
        >
          {auxStore.latestUs === 0 ? (
            <div className="flex h-full items-center justify-center text-[12px] text-muted">No AUX activity. Start acquisition to capture simulated GPIO signals.</div>
          ) : (
            <LogicAnalyzer config={aux} spanUs={span} endUs={endUs} cursors={cursors} onCursor={(k, t) => setCursors((c) => ({ ...c, [k]: t }))} live={!frozen} />
          )}
        </Panel>
        <div className="flex flex-col gap-2">
          <Panel title="Cursors" actions={<Button size="sm" variant="ghost" onClick={() => setCursors({ a: null, b: null })}>Clear</Button>} bodyClassName="py-1">
            <KeyValue k="A" v={cursors.a !== null ? `${((cursors.a - t1) / 1000).toFixed(4)} ms` : "click trace"} />
            <KeyValue k="B" v={cursors.b !== null ? `${((cursors.b - t1) / 1000).toFixed(4)} ms` : "shift + click"} />
            <KeyValue k="Δt" v={cursors.a !== null && cursors.b !== null ? si((cursors.b - cursors.a) * 1e-6, "s", 4) : "—"} />
            <KeyValue k="1/Δt" v={cursors.a !== null && cursors.b !== null && cursors.a !== cursors.b ? si(1e6 / Math.abs(cursors.b - cursors.a), "Hz", 4) : "—"} />
          </Panel>
          <Panel title="Measurements (window)" bodyClassName="overflow-x-auto p-0">
            <table className="num w-full text-[11px]">
              <thead className="bg-panel-2 text-[10px] uppercase text-muted">
                <tr>
                  <th className="px-1.5 py-1 text-left font-medium">Ch</th>
                  <th className="px-1.5 text-right font-medium">Edges</th>
                  <th className="px-1.5 text-right font-medium">Freq</th>
                  <th className="px-1.5 text-right font-medium">Duty</th>
                  <th className="px-1.5 text-right font-medium">t_high</th>
                </tr>
              </thead>
              <tbody>
                {meas.map((m) => (
                  <tr key={m.aux} className="border-t border-border/60">
                    <td className="px-1.5 py-[3px]">AUX{m.aux}</td>
                    <td className="px-1.5 text-right">{m.edges}</td>
                    <td className="px-1.5 text-right">{Number.isFinite(m.freqHz) ? si(m.freqHz, "Hz", 3) : "—"}</td>
                    <td className="px-1.5 text-right">{m.edges ? `${(m.duty * 100).toFixed(1)}%` : aux[m.aux - 1].mode === "disabled" ? "—" : `${(m.duty * 100).toFixed(0)}%`}</td>
                    <td className="px-1.5 text-right">{Number.isFinite(m.highUs) ? si(m.highUs * 1e-6, "s", 3) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-2 py-1 text-[10px] text-faint">Frequency from rising edges in view; duty = fraction of window high; t_high = mean pulse width.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
