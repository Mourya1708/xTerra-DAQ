"use client";
import { useState } from "react";
import { Crosshair } from "lucide-react";
import type { TriggerConfig } from "@/types/daq";
import { Button, Dialog, DialogClose, DialogContent, DialogTrigger, Field, Input, Select } from "@/components/ui/primitives";
import { useSettingsStore } from "@/stores/settings-store";
import { validateTrigger } from "@/lib/config/validation";
import { DEFAULT_TRIGGER } from "@/lib/config/defaults";
import { armTrigger } from "@/lib/live/controller";
import { RATES } from "@/lib/config/hardware";
import { captureGeometry } from "@/lib/dsp/trigger";

const UNIT = { voltage: "V", current: "A", power: "W" } as const;

export function TriggerForm({ onApplied }: { onApplied?: () => void }) {
  const current = useSettingsStore((s) => s.settings.trigger);
  const patch = useSettingsStore((s) => s.patch);
  const [draft, setDraft] = useState<TriggerConfig>(current);
  const errs = validateTrigger(draft);
  const geo = captureGeometry(draft.captureDurationMs, draft.preTriggerFraction, RATES.simStreamHz);
  const set = <K extends keyof TriggerConfig>(k: K, v: TriggerConfig[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const apply = (arm: boolean) => {
    const e = patch("trigger", draft);
    if (Object.keys(e).length) return;
    if (arm) armTrigger();
    onApplied?.();
  };
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Source">
        <Select value={draft.source} onChange={(e) => set("source", e.target.value as TriggerConfig["source"])}>
          <option value="current">Current (A)</option>
          <option value="voltage">Voltage (V)</option>
          <option value="power">Power (W, derived)</option>
        </Select>
      </Field>
      <Field label="Edge">
        <Select value={draft.edge} onChange={(e) => set("edge", e.target.value as TriggerConfig["edge"])}>
          <option value="rising">Rising</option>
          <option value="falling">Falling</option>
          <option value="either">Either</option>
        </Select>
      </Field>
      <Field label={`Threshold (${UNIT[draft.source]})`} error={errs["trigger.threshold"]}>
        <Input type="number" step="any" value={draft.threshold} invalid={!!errs["trigger.threshold"]} onChange={(e) => set("threshold", e.target.valueAsNumber)} />
      </Field>
      <Field label={`Hysteresis (${UNIT[draft.source]})`} error={errs["trigger.hysteresis"]} hint="Signal must re-cross threshold − hysteresis before re-arming.">
        <Input type="number" step="any" min={0} value={draft.hysteresis} onChange={(e) => set("hysteresis", e.target.valueAsNumber)} />
      </Field>
      <Field label="Capture duration (ms)" error={errs["trigger.captureDurationMs"]}>
        <Input type="number" step="any" value={draft.captureDurationMs} onChange={(e) => set("captureDurationMs", e.target.valueAsNumber)} />
      </Field>
      <Field label="Pre-trigger (%)" error={errs["trigger.preTriggerFraction"]}>
        <Input type="number" step={5} min={0} max={100} value={Math.round(draft.preTriggerFraction * 100)} onChange={(e) => set("preTriggerFraction", e.target.valueAsNumber / 100)} />
      </Field>
      <Field label="Mode" className="col-span-2">
        <Select value={draft.mode} onChange={(e) => set("mode", e.target.value as TriggerConfig["mode"])}>
          <option value="normal">Normal — capture every qualifying edge (re-arms after each capture)</option>
          <option value="single">Single — capture once, then disarm</option>
          <option value="auto">Auto — as Normal; live view keeps running between triggers</option>
        </Select>
      </Field>
      <p className="num col-span-2 text-[11px] text-muted">
        Capture = {geo.total.toLocaleString()} samples ({geo.pre.toLocaleString()} pre / {geo.post.toLocaleString()} post) of the {RATES.simStreamHz / 1000} kSPS simulated stream. Physical
        acquisition rate is 2 MSPS; on hardware the backend would trigger on full-rate data.
      </p>
      <div className="col-span-2 flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setDraft({ ...DEFAULT_TRIGGER })}>
          Defaults
        </Button>
        <Button onClick={() => apply(false)} disabled={Object.keys(errs).length > 0}>
          Apply
        </Button>
        <Button variant="primary" onClick={() => apply(true)} disabled={Object.keys(errs).length > 0}>
          Apply &amp; arm
        </Button>
      </div>
    </div>
  );
}

export function TriggerDialog() {
  const [open, setOpen] = useState(false);
  const t = useSettingsStore((s) => s.settings.trigger);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="md" title="Trigger configuration">
          <Crosshair />
          <span className="num hidden xl:inline">
            {t.source === "current" ? "I" : t.source === "voltage" ? "V" : "P"} {t.edge === "rising" ? "↑" : t.edge === "falling" ? "↓" : "↕"} {t.threshold}
            {UNIT[t.source]}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent title="Trigger configuration" description="Edge trigger evaluated on the simulated V/I stream. Captures appear in Signal Analysis → Captures.">
        {open && <TriggerForm onApplied={() => setOpen(false)} />}
        <DialogClose className="sr-only">Close</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
