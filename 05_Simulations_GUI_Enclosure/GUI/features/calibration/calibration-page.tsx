"use client";
import { useMemo, useRef, useState } from "react";
import type uPlot from "uplot";
import { Download, RotateCcw, Save, Upload, Thermometer, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { useCalibrationStore, isCalibrationValid, makeRecord, parseCalibrationImport } from "@/stores/calibration-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useDaqStore } from "@/stores/daq-store";
import { thermalStore } from "@/lib/live/stores";
import { usePolledVersion, useThemeColors } from "@/lib/hooks/use-live";
import { computeTwoPointCalibration, resistanceAt, temperatureFromResistance, NOMINAL_BETA } from "@/lib/thermal/thermistor";
import { Badge, KeyValue, PageHeader, Panel } from "@/components/instrumentation/panel";
import { Button, Field, Input, Select } from "@/components/ui/primitives";
import { XYChart } from "@/components/charts/simple-charts";
import { downloadText, fileStamp } from "@/lib/utils/format";
import { cn } from "@/lib/utils/cn";
import { HW } from "@/lib/config/hardware";

type Pt = { t: string; r: string };

export function CalibrationPage() {
  usePolledVersion(() => thermalStore.version, 2);
  const records = useCalibrationStore((s) => s.records);
  const save = useCalibrationStore((s) => s.save);
  const reset = useCalibrationStore((s) => s.reset);
  const resetAll = useCalibrationStore((s) => s.resetAll);
  const importRecords = useCalibrationStore((s) => s.importRecords);
  const sensors = useSettingsStore((s) => s.settings.thermal.sensors);
  const metrics = useDaqStore((s) => s.metrics);
  const notify = useDaqStore((s) => s.notify);
  const colors = useThemeColors();
  const fileRef = useRef<HTMLInputElement>(null);

  const [sensor, setSensor] = useState(0);
  const [p1, setP1] = useState<Pt>({ t: "25", r: "" });
  const [p2, setP2] = useState<Pt>({ t: "85", r: "" });
  const [testR, setTestR] = useState("5000");
  const [readback, setReadback] = useState<string | null>(null);

  const bath = metrics?.calibrationReference ?? null;
  const liveR = thermalStore.latestR[sensor];
  const rec = records[sensor];

  const input = { t1C: parseFloat(p1.t), r1Ohm: parseFloat(p1.r), t2C: parseFloat(p2.t), r2Ohm: parseFloat(p2.r) };
  const filled = p1.r !== "" && p2.r !== "" && p1.t !== "" && p2.t !== "";
  const result = filled ? computeTwoPointCalibration(input) : null;

  const captureLive = (which: 1 | 2) => {
    if (!Number.isFinite(liveR)) return notify("error", "No valid live resistance for this sensor (open/short or not acquiring).");
    const pt = { t: bath ? bath.bathTempC.toFixed(3) : which === 1 ? p1.t : p2.t, r: liveR.toFixed(2) };
    if (which === 1) setP1(pt);
    else setP2(pt);
  };

  const curve = useMemo<uPlot.AlignedData>(() => {
    const ts: number[] = [];
    for (let t = HW.thermal.minC; t <= HW.thermal.maxC; t += 2) ts.push(t);
    const nominal = ts.map((t) => Math.log10(resistanceAt(t, NOMINAL_BETA)));
    const stored = ts.map((t) => Math.log10(resistanceAt(t, { beta: rec.beta, r25Ohm: rec.r25Ohm })));
    const fresh = result?.ok ? ts.map((t) => Math.log10(resistanceAt(t, { beta: result.beta, r25Ohm: result.r25Ohm }))) : ts.map(() => null);
    return [ts, nominal, stored, fresh] as uPlot.AlignedData;
  }, [rec, result?.ok, result?.beta, result?.r25Ohm]);

  const testT = (params: { beta: number; r25Ohm: number }) => temperatureFromResistance(parseFloat(testR), params);

  const doSave = () => {
    if (!result?.ok) return;
    save(makeRecord(sensor, result.beta, result.r25Ohm, { t: input.t1C, r: input.r1Ohm }, { t: input.t2C, r: input.r2Ohm }));
    notify("success", `${sensors[sensor].id}: calibration saved to browser storage (β = ${result.beta.toFixed(1)} K, R25 = ${result.r25Ohm.toFixed(1)} Ω).`);
  };

  const doExport = () => downloadText(`xterra-thermistor-calibration-${fileStamp()}.json`, JSON.stringify({ format: "xterra-calibration-v1", exportedIso: new Date().toISOString(), storage: "browser-local (not device EEPROM/NOR)", records }, null, 2), "application/json");

  const doImport = async (f: File) => {
    try {
      const json: unknown = JSON.parse(await f.text());
      const { records: recs, errors } = parseCalibrationImport(json);
      if (recs.length) importRecords(recs);
      notify(errors.length ? "error" : "success", `Imported ${recs.length} record(s).${errors.length ? ` ${errors.length} rejected: ${errors[0]}` : ""}`);
    } catch (e) {
      notify("error", `Import failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <PageHeader title="Sensor Calibration" description="Two-point Beta / R25 calibration for each of the 25 thermistors (Beta model, temperatures in kelvin).">
        <Badge tone="warn">Stored in this browser only — not written to device EEPROM / NOR flash</Badge>
        <Button onClick={doExport}>
          <Download /> Export JSON
        </Button>
        <Button onClick={() => fileRef.current?.click()}>
          <Upload /> Import
        </Button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && void doImport(e.target.files[0])} />
      </PageHeader>

      {bath ? (
        <div className="flex items-center gap-2 rounded-[3px] border border-accent/50 bg-accent-soft px-3 py-1.5 text-[12px]">
          <Thermometer className="size-4 text-accent" />
          Calibration scenario active — reference bath at <b className="num">{bath.bathTempC.toFixed(3)} °C</b> (plateaus 25 °C / 85 °C, 45 s each). Wait for the plateau, then use &ldquo;Capture live&rdquo;.
        </div>
      ) : (
        <div className="rounded-[3px] border border-border bg-panel px-3 py-1.5 text-[11.5px] text-muted">
          Tip: select scenario &ldquo;12. Thermistor calibration&rdquo; and start acquisition to immerse all probes in a simulated reference bath; points can then be captured from live readings. Manual entry is always available.
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[360px_minmax(0,1fr)_320px]">
        <Panel title="1 · Points" bodyClassName="flex flex-col gap-3">
          <Field label="Sensor">
            <Select value={sensor} onChange={(e) => (setSensor(Number(e.target.value)), setReadback(null))}>
              {sensors.map((s) => (
                <option key={s.index} value={s.index}>
                  {s.id} {s.name !== s.id ? `— ${s.name}` : ""} {isCalibrationValid(records[s.index]) ? "✓" : ""}
                </option>
              ))}
            </Select>
          </Field>
          <div className="num rounded-[3px] border border-border bg-panel-2 px-2 py-1 text-[11px] text-muted">
            Live R = {Number.isFinite(liveR) ? `${liveR.toFixed(2)} Ω` : "— (open / not acquiring)"} · T(stored cal) = {Number.isFinite(liveR) ? temperatureFromResistance(liveR, rec).toFixed(3) : "—"} °C
          </div>
          {([1, 2] as const).map((k) => {
            const p = k === 1 ? p1 : p2;
            const set = k === 1 ? setP1 : setP2;
            return (
              <fieldset key={k} className="rounded-[3px] border border-border p-2">
                <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Point {k}</legend>
                <div className="grid grid-cols-2 gap-2">
                  <Field label={`T${k} (°C)`}>
                    <Input type="number" step="any" value={p.t} onChange={(e) => set({ ...p, t: e.target.value })} />
                  </Field>
                  <Field label={`R${k} (Ω)`}>
                    <Input type="number" step="any" value={p.r} onChange={(e) => set({ ...p, r: e.target.value })} />
                  </Field>
                </div>
                <Button size="sm" className="mt-2" onClick={() => captureLive(k)} disabled={!Number.isFinite(liveR)}>
                  Capture live {bath ? "(bath T + measured R)" : "(measured R)"}
                </Button>
              </fieldset>
            );
          })}
        </Panel>

        <Panel title="2 · Result & R–T curve" bodyClassName="flex flex-col gap-2">
          {!result ? (
            <p className="text-[12px] text-muted">Enter both points to compute Beta and R25.</p>
          ) : (
            <div className={cn("rounded-[3px] border px-3 py-2", result.ok ? "border-ok/50 bg-ok-soft" : "border-crit/50 bg-crit-soft")}>
              <div className="flex items-center gap-2 text-[12.5px] font-medium">
                {result.ok ? <CheckCircle2 className="size-4 text-ok" /> : <XCircle className="size-4 text-crit" />}
                {result.ok ? "Valid calibration" : "Invalid calibration — not saved"}
              </div>
              {result.ok && (
                <div className="num mt-1 grid grid-cols-2 gap-x-6 text-[13px]">
                  <span>
                    β = <b className="text-strong">{result.beta.toFixed(2)}</b> K
                  </span>
                  <span>
                    R25 = <b className="text-strong">{result.r25Ohm.toFixed(2)}</b> Ω
                  </span>
                </div>
              )}
              {result.errors.map((e) => (
                <p key={e} className="mt-1 text-[11.5px] text-crit">
                  {e}
                </p>
              ))}
              {result.warnings.map((w) => (
                <p key={w} className="mt-1 flex items-center gap-1 text-[11.5px] text-warn">
                  <AlertTriangle className="size-3" /> {w}
                </p>
              ))}
            </div>
          )}
          <p className="num text-[10.5px] text-faint">β = ln(R1/R2) / (1/T1 − 1/T2) · R25 = R1·exp[−β(1/T1 − 1/298.15)] · T in K</p>
          <div className="h-64 min-h-0">
            <XYChart
              ariaLabel="Resistance-temperature curve"
              data={curve}
              series={[
                { label: "Nominal B3950/10k", color: colors.ref, dash: [4, 3] },
                { label: "Stored", color: colors.i },
                { label: "New", color: colors.f, width: 1.8 },
              ]}
              xLabel="Temperature (°C)"
              yLabel="log10 R (Ω)"
            />
          </div>
          <div className="flex flex-wrap gap-3 text-[10.5px]">
            <span style={{ color: colors.ref }}>— nominal β=3950, R25=10 kΩ</span>
            <span style={{ color: colors.i }}>— stored</span>
            <span style={{ color: colors.f }}>— new (unsaved)</span>
          </div>
          <div className="flex items-end gap-2">
            <Field label="Test conversion R (Ω)">
              <Input type="number" value={testR} onChange={(e) => setTestR(e.target.value)} className="w-28" />
            </Field>
            <div className="num pb-1 text-[11.5px]">
              stored: {fmt(testT(rec))} °C · new: {result?.ok ? fmt(testT(result)) : "—"} °C · nominal: {fmt(testT(NOMINAL_BETA))} °C
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="primary" disabled={!result?.ok} onClick={doSave}>
              <Save /> Save calibration
            </Button>
            <Button onClick={() => setReadback(JSON.stringify(records[sensor], null, 2))}>Read back</Button>
            <Button variant="danger" onClick={() => (reset(sensor), setReadback(null))}>
              <RotateCcw /> Reset {sensors[sensor].id}
            </Button>
          </div>
          {readback && <pre className="num max-h-40 overflow-auto rounded-[3px] border border-border bg-panel-2 p-2 text-[10.5px]">{readback}</pre>}
        </Panel>

        <Panel title="Stored record" bodyClassName="py-1">
          <KeyValue k="Sensor" v={`${rec.sensorId} ${sensors[sensor].name !== rec.sensorId ? sensors[sensor].name : ""}`} />
          <KeyValue k="Source" v={rec.source === "two-point" ? "Two-point" : "Default (nominal)"} />
          <KeyValue k="β" v={`${rec.beta.toFixed(2)} K`} />
          <KeyValue k="R25" v={`${rec.r25Ohm.toFixed(2)} Ω`} />
          <KeyValue k="Point 1" v={`${rec.point1.temperatureC} °C / ${rec.point1.resistanceOhm.toFixed(1)} Ω`} />
          <KeyValue k="Point 2" v={`${rec.point2.temperatureC} °C / ${rec.point2.resistanceOhm.toFixed(1)} Ω`} />
          <KeyValue k="Calibrated" v={rec.calibratedAtIso ? new Date(rec.calibratedAtIso).toLocaleString() : "never"} />
          <KeyValue k="Valid until" v={rec.validUntilIso ? new Date(rec.validUntilIso).toLocaleDateString() : "—"} />
          <KeyValue k="Validity" v={isCalibrationValid(rec) ? "VALID" : "NOT CALIBRATED"} tone={isCalibrationValid(rec) ? "ok" : "warn"} />
          <KeyValue k="Storage" v="browser localStorage" />
        </Panel>
      </div>

      <Panel
        title="All sensors"
        actions={
          <Button size="sm" variant="danger" onClick={() => resetAll()}>
            <RotateCcw /> Reset all
          </Button>
        }
        bodyClassName="grid grid-cols-2 gap-1 sm:grid-cols-5 lg:grid-cols-[repeat(13,minmax(0,1fr))]"
      >
        {records.map((r) => (
          <button
            key={r.sensorIndex}
            type="button"
            onClick={() => (setSensor(r.sensorIndex), setReadback(null))}
            className={cn("num rounded-[3px] border px-1.5 py-1 text-left text-[10.5px] hover:border-accent", sensor === r.sensorIndex ? "border-accent bg-accent-soft" : "border-border bg-panel-2")}
          >
            <div className="flex items-center justify-between font-semibold">
              {r.sensorId}
              <span className={cn("size-1.5 rounded-full", isCalibrationValid(r) ? "bg-ok" : "bg-faint")} />
            </div>
            <div className="text-faint">β {r.beta.toFixed(0)}</div>
          </button>
        ))}
      </Panel>
    </div>
  );
}

const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(3) : "—");
