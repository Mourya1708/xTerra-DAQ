"use client";
import { useState } from "react";
import Link from "next/link";
import { RotateCcw, Save, Undo2 } from "lucide-react";
import { useSettingsStore } from "@/stores/settings-store";
import { useCalibrationStore } from "@/stores/calibration-store";
import { useDaqStore } from "@/stores/daq-store";
import { defaultSettings, type AppSettings } from "@/lib/config/defaults";
import { validateSettings } from "@/lib/config/validation";
import { MCU_PROFILES, HW } from "@/lib/config/hardware";
import { SCENARIOS } from "@/lib/simulation/scenarios";
import { Badge, PageHeader, Panel } from "@/components/instrumentation/panel";
import { Button, Checkbox, Field, Input, Select, Switch } from "@/components/ui/primitives";
import { MAX_ORDER } from "@/lib/dsp/butterworth";
import { cn } from "@/lib/utils/cn";

const SECTIONS = [
  ["appearance", "Appearance & theme"],
  ["acquisition", "Acquisition"],
  ["channels", "Channel visibility"],
  ["mcu", "MCU operating profile"],
  ["thermistor", "Thermistor configuration"],
  ["calibration", "Calibration"],
  ["thresholds", "Temperature thresholds"],
  ["can", "CAN configuration"],
  ["ethernet", "Ethernet configuration"],
  ["aux", "AUX configuration"],
  ["filter", "Digital filter"],
  ["trigger", "Trigger"],
  ["recording", "Recording"],
  ["simulation", "Simulation scenarios"],
] as const;

type Target = "ui" | "sim" | "hw";
const TARGET_BADGE: Record<Target, { label: string; tone: "muted" | "accent" | "warn" }> = {
  ui: { label: "UI only", tone: "muted" },
  sim: { label: "Applied to simulator", tone: "accent" },
  hw: { label: "Future hardware command", tone: "warn" },
};

function Section({ id, title, target, keys, onReset, children }: { id: string; title: string; target: Target[]; keys: (keyof AppSettings)[]; onReset: (keys: (keyof AppSettings)[]) => void; children: React.ReactNode }) {
  return (
    <Panel
      id={id}
      title={title}
      actions={
        <>
          {target.map((t) => (
            <Badge key={t} tone={TARGET_BADGE[t].tone}>
              {TARGET_BADGE[t].label}
            </Badge>
          ))}
          {keys.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => onReset(keys)} title="Reset this section to defaults (not applied until Apply)">
              <RotateCcw /> Default
            </Button>
          )}
        </>
      }
      bodyClassName="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
    >
      {children}
    </Panel>
  );
}

export function SettingsPage() {
  const applied = useSettingsStore((s) => s.settings);
  const apply = useSettingsStore((s) => s.apply);
  const resetAllSettings = useSettingsStore((s) => s.resetAll);
  const resetCal = useCalibrationStore((s) => s.resetAll);
  const notify = useDaqStore((s) => s.notify);
  const [d, setD] = useState<AppSettings>(applied);
  const errs = validateSettings(d);
  const dirty = JSON.stringify(d) !== JSON.stringify(applied);
  const def = defaultSettings();
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setD((p) => ({ ...p, [k]: v }));
  const resetSection = (keys: (keyof AppSettings)[]) => setD((p) => ({ ...p, ...Object.fromEntries(keys.map((k) => [k, def[k]])) }));

  const save = () => {
    const e = apply(d);
    if (Object.keys(e).length) notify("error", `Not applied: ${Object.values(e)[0]}`);
    else notify("success", d.simulation.seed !== applied.simulation.seed ? "Settings applied. New simulation seed takes effect after reloading the page." : "Settings validated and applied.");
  };

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Settings" description="Validated before applying · persisted in this browser (localStorage).">
        <Button variant="ghost" disabled={!dirty} onClick={() => setD(applied)}>
          <Undo2 /> Discard
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            resetAllSettings();
            setD(defaultSettings());
            notify("info", "All settings reset to defaults.");
          }}
        >
          <RotateCcw /> Reset all to defaults
        </Button>
        <Button variant="primary" disabled={!dirty || Object.keys(errs).length > 0} onClick={save}>
          <Save /> Apply
        </Button>
      </PageHeader>
      <div className="rounded-[3px] border border-warn/40 bg-warn-soft px-3 py-1.5 text-[11.5px] text-warn">
        Device-related settings are currently applied to the <b>simulator</b> only. With the future backend they will be sent as device configuration commands (not implemented in this frontend milestone).
      </div>
      {Object.keys(errs).length > 0 && (
        <ul className="rounded-[3px] border border-crit/50 bg-crit-soft px-3 py-1.5 text-[11.5px] text-crit" role="alert">
          {Object.entries(errs).map(([k, v]) => (
            <li key={k}>
              <span className="num">{k}</span>: {v}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-0 flex flex-col gap-px">
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="block rounded-[3px] px-2 py-1 text-[12px] text-muted hover:bg-panel-3 hover:text-text">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-2">
          <Section id="appearance" title="Appearance & theme" target={["ui"]} keys={["theme"]} onReset={resetSection}>
            <Field label="Theme">
              <Select value={d.theme} onChange={(e) => set("theme", e.target.value as AppSettings["theme"])}>
                <option value="dark">Dark (default)</option>
                <option value="light">Light</option>
              </Select>
            </Field>
          </Section>

          <Section id="acquisition" title="Acquisition" target={["ui"]} keys={["acquisition"]} onReset={resetSection}>
            <Field label="Plot refresh rate" error={errs["acquisition.plotFps"]} hint="Rendering only — independent of acquisition rate.">
              <Select value={d.acquisition.plotFps} onChange={(e) => set("acquisition", { ...d.acquisition, plotFps: Number(e.target.value) })}>
                {[15, 30, 60].map((f) => (
                  <option key={f} value={f}>
                    {f} FPS
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Physical V/I sample rate">
              <Input value="2 MSPS per channel (fixed, design spec)" disabled />
            </Field>
            <Field label="Simulated stream rate">
              <Input value="200 kSPS per channel (simulator)" disabled />
            </Field>
          </Section>

          <Section id="channels" title="Channel visibility" target={["ui"]} keys={["channels"]} onReset={resetSection}>
            {(["voltage", "current", "power"] as const).map((c) => (
              <Checkbox key={c} label={`${c[0].toUpperCase()}${c.slice(1)}${c === "power" ? " (derived V×I)" : ""}`} checked={d.channels[c]} onChange={(v) => set("channels", { ...d.channels, [c]: v })} />
            ))}
          </Section>

          <Section id="mcu" title="MCU operating profile" target={["sim", "hw"]} keys={["mcuProfile"]} onReset={resetSection}>
            {Object.values(MCU_PROFILES).map((p) => (
              <label key={p.id} className={cn("flex cursor-pointer items-start gap-2 rounded-[3px] border p-2", d.mcuProfile === p.id ? "border-accent bg-accent-soft" : "border-border")}>
                <input type="radio" name="mcu" checked={d.mcuProfile === p.id} onChange={() => set("mcuProfile", p.id)} className="mt-0.5 accent-[var(--accent)]" />
                <span>
                  <span className="text-[12.5px] font-medium">{p.label}</span>
                  <span className="block text-[11px] text-muted">{p.note}</span>
                  {!p.qualified && <Badge tone="warn" className="mt-1">Qualification pending</Badge>}
                </span>
              </label>
            ))}
            <p className="text-[11px] text-muted">{HW.mcu.part}. Only the 300 MHz (default) and 400 MHz (optional) profiles are defined; no other profile is presented as qualified.</p>
          </Section>

          <Section id="thermistor" title="Thermistor configuration" target={["ui"]} keys={["thermal"]} onReset={resetSection}>
            <p className="text-[12px] text-muted sm:col-span-2">
              {HW.thermal.channels} channels · {HW.thermal.rateHz} Hz · default probe model β = {HW.thermal.nominalBeta} K, R25 = {HW.thermal.nominalR25 / 1000} kΩ. Sensor names and group assignments are edited on the{" "}
              <Link className="text-accent underline" href="/thermal">
                Thermal Monitoring
              </Link>{" "}
              page.
            </p>
            <Button
              variant="ghost"
              onClick={() => set("thermal", { ...d.thermal, sensors: def.thermal.sensors })}
            >
              <RotateCcw /> Reset names & groups
            </Button>
          </Section>

          <Section id="calibration" title="Calibration" target={["ui"]} keys={[]} onReset={resetSection}>
            <p className="text-[12px] text-muted sm:col-span-2">
              Calibration records are stored in this browser only (not device EEPROM/NOR). Use the{" "}
              <Link className="text-accent underline" href="/calibration">
                calibration wizard
              </Link>{" "}
              to calibrate, import or export.
            </p>
            <Button variant="danger" onClick={() => (resetCal(), notify("info", "All calibration records reset to nominal defaults."))}>
              <RotateCcw /> Reset all calibration
            </Button>
          </Section>

          <Section id="thresholds" title="Temperature thresholds" target={["ui"]} keys={[]} onReset={resetSection}>
            <Field label="Warning (°C)" error={errs["thermal.warningC"]}>
              <Input type="number" value={d.thermal.warningC} onChange={(e) => set("thermal", { ...d.thermal, warningC: e.target.valueAsNumber })} />
            </Field>
            <Field label="Critical (°C)" error={errs["thermal.criticalC"]}>
              <Input type="number" value={d.thermal.criticalC} onChange={(e) => set("thermal", { ...d.thermal, criticalC: e.target.valueAsNumber })} />
            </Field>
            <Field label="Rate-of-rise warning (°C/s)" error={errs["thermal.rateWarningCPerS"]}>
              <Input type="number" step={0.1} value={d.thermal.rateWarningCPerS} onChange={(e) => set("thermal", { ...d.thermal, rateWarningCPerS: e.target.valueAsNumber })} />
            </Field>
          </Section>

          <Section id="can" title="CAN configuration" target={["sim", "hw"]} keys={["can"]} onReset={resetSection}>
            {d.can.map((b, i) => (
              <fieldset key={b.bus} className="flex flex-col gap-2 rounded-[3px] border border-border p-2">
                <legend className="px-1 text-[11px] font-semibold uppercase text-muted">Bus {b.bus}</legend>
                <Field label="Arbitration bit rate" error={errs[`can.${b.bus}.arbitrationBitrate`]} hint="1 Mbps is provisional">
                  <Select value={b.arbitrationBitrate} onChange={(e) => set("can", d.can.map((x, k) => (k === i ? { ...x, arbitrationBitrate: Number(e.target.value) } : x)) as AppSettings["can"])}>
                    {[125_000, 250_000, 500_000, 1_000_000].map((r) => (
                      <option key={r} value={r}>
                        {r / 1000} kbps
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Data-phase bit rate" error={errs[`can.${b.bus}.dataBitrate`]}>
                  <Select value={b.dataBitrate} onChange={(e) => set("can", d.can.map((x, k) => (k === i ? { ...x, dataBitrate: Number(e.target.value) } : x)) as AppSettings["can"])}>
                    {[1, 2, 4, 5, 8].map((r) => (
                      <option key={r} value={r * 1e6}>
                        {r} Mbps
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="flex items-center justify-between text-[12px]">
                  <span>Active (simulated TX) mode</span>
                  <Switch label={`Bus ${b.bus} active`} checked={b.mode === "active"} onCheckedChange={(v) => set("can", d.can.map((x, k) => (k === i ? { ...x, mode: v ? "active" : "passive" } : x)) as AppSettings["can"])} />
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span>120 Ω termination</span>
                  <Switch label={`Bus ${b.bus} termination`} checked={b.terminationEnabled} onCheckedChange={(v) => set("can", d.can.map((x, k) => (k === i ? { ...x, terminationEnabled: v } : x)) as AppSettings["can"])} />
                </div>
              </fieldset>
            ))}
          </Section>

          <Section id="ethernet" title="Ethernet configuration" target={["sim", "hw"]} keys={["ethernet"]} onReset={resetSection}>
            <div className="flex items-center justify-between text-[12px]">
              <span>Ethernet port enabled</span>
              <Switch label="Ethernet enabled" checked={d.ethernet.enabled} onCheckedChange={(v) => set("ethernet", { ...d.ethernet, enabled: v })} />
            </div>
            <Field label="Capture length (bytes)" error={errs["ethernet.captureLength"]} hint="Default 128 B; packets longer than this are truncated.">
              <Input type="number" value={d.ethernet.captureLength} onChange={(e) => set("ethernet", { ...d.ethernet, captureLength: e.target.valueAsNumber })} />
            </Field>
            <Checkbox label="Promiscuous capture" checked={d.ethernet.promiscuous} onChange={(v) => set("ethernet", { ...d.ethernet, promiscuous: v })} />
          </Section>

          <Section id="aux" title="AUX configuration" target={["sim", "hw"]} keys={["aux"]} onReset={resetSection}>
            <p className="text-[12px] text-muted sm:col-span-2">
              Pin modes are validated against the capability map, peripheral groups and EXTI sharing. Configure them on the{" "}
              <Link className="text-accent underline" href="/gpio">
                AUX / Logic Analyzer
              </Link>{" "}
              page. Current: {d.aux.map((a) => `AUX${a.aux}=${a.mode}`).join(", ")}.
            </p>
          </Section>

          <Section id="filter" title="Digital filter (laptop-side)" target={["sim"]} keys={["filter"]} onReset={resetSection}>
            <div className="flex items-center justify-between text-[12px]">
              <span>Enabled</span>
              <Switch label="Filter enabled" checked={d.filter.enabled} onCheckedChange={(v) => set("filter", { ...d.filter, enabled: v })} />
            </div>
            <Field label={`Cutoff (kHz, ≤ ${HW.filter.maxCutoffHz / 1000})`} error={errs["filter.cutoffHz"]}>
              <Input type="number" value={d.filter.cutoffHz / 1000} onChange={(e) => set("filter", { ...d.filter, cutoffHz: e.target.valueAsNumber * 1000 })} />
            </Field>
            <Field label="Order" error={errs["filter.order"]}>
              <Select value={d.filter.order} onChange={(e) => set("filter", { ...d.filter, order: Number(e.target.value) })}>
                {Array.from({ length: MAX_ORDER }, (_, i) => i + 1).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </Select>
            </Field>
          </Section>

          <Section id="trigger" title="Trigger" target={["ui"]} keys={["trigger"]} onReset={resetSection}>
            <Field label="Source">
              <Select value={d.trigger.source} onChange={(e) => set("trigger", { ...d.trigger, source: e.target.value as AppSettings["trigger"]["source"] })}>
                <option value="current">Current</option>
                <option value="voltage">Voltage</option>
                <option value="power">Power</option>
              </Select>
            </Field>
            <Field label="Threshold" error={errs["trigger.threshold"]}>
              <Input type="number" value={d.trigger.threshold} onChange={(e) => set("trigger", { ...d.trigger, threshold: e.target.valueAsNumber })} />
            </Field>
            <Field label="Edge">
              <Select value={d.trigger.edge} onChange={(e) => set("trigger", { ...d.trigger, edge: e.target.value as AppSettings["trigger"]["edge"] })}>
                <option value="rising">Rising</option>
                <option value="falling">Falling</option>
                <option value="either">Either</option>
              </Select>
            </Field>
            <Field label="Capture duration (ms)" error={errs["trigger.captureDurationMs"]}>
              <Input type="number" value={d.trigger.captureDurationMs} onChange={(e) => set("trigger", { ...d.trigger, captureDurationMs: e.target.valueAsNumber })} />
            </Field>
            <Field label="Pre-trigger (%)" error={errs["trigger.preTriggerFraction"]}>
              <Input type="number" value={Math.round(d.trigger.preTriggerFraction * 100)} onChange={(e) => set("trigger", { ...d.trigger, preTriggerFraction: e.target.valueAsNumber / 100 })} />
            </Field>
            <Field label="Hysteresis" error={errs["trigger.hysteresis"]}>
              <Input type="number" value={d.trigger.hysteresis} onChange={(e) => set("trigger", { ...d.trigger, hysteresis: e.target.valueAsNumber })} />
            </Field>
          </Section>

          <Section id="recording" title="Recording" target={["ui"]} keys={["recording"]} onReset={resetSection}>
            <Field label="Max duration per session (s)" error={errs["recording.maxDurationS"]}>
              <Input type="number" value={d.recording.maxDurationS} onChange={(e) => set("recording", { ...d.recording, maxDurationS: e.target.valueAsNumber })} />
            </Field>
            <Field label="Storage limit (MB)" error={errs["recording.storageLimitMB"]}>
              <Input type="number" value={d.recording.storageLimitMB} onChange={(e) => set("recording", { ...d.recording, storageLimitMB: e.target.valueAsNumber })} />
            </Field>
            <Field label="Stored V/I rate" error={errs["recording.waveformRateHz"]} hint="Boxcar-averaged from the 200 kSPS stream">
              <Select value={d.recording.waveformRateHz} onChange={(e) => set("recording", { ...d.recording, waveformRateHz: Number(e.target.value) })}>
                {[5000, 10000, 20000, 50000].map((r) => (
                  <option key={r} value={r}>
                    {r / 1000} kSPS
                  </option>
                ))}
              </Select>
            </Field>
          </Section>

          <Section id="simulation" title="Simulation scenarios" target={["sim"]} keys={["simulation"]} onReset={resetSection}>
            <Field label="Random seed" error={errs["simulation.seed"]} hint="Deterministic demos; takes effect after reload.">
              <Input type="number" value={d.simulation.seed} onChange={(e) => set("simulation", { ...d.simulation, seed: Math.round(e.target.valueAsNumber) })} />
            </Field>
            <Field label="Default scenario">
              <Select value={d.simulation.defaultScenario} onChange={(e) => set("simulation", { ...d.simulation, defaultScenario: e.target.value as AppSettings["simulation"]["defaultScenario"] })}>
                {SCENARIOS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
            <ul className="text-[11px] text-muted sm:col-span-2 lg:col-span-3">
              {SCENARIOS.map((s, i) => (
                <li key={s.id}>
                  <b className="text-text">
                    {i + 1}. {s.label}
                  </b>{" "}
                  — {s.description}
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
