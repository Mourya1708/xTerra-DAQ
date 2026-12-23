"use client";
import { create } from "zustand";
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware";

import type { CalibrationRecord } from "@/types/daq";
import { HW } from "@/lib/config/hardware";
import { NOMINAL_BETA, resistanceAt } from "@/lib/thermal/thermistor";

/** No-op storage used during server prerendering. */
const memoryStorage: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

export const CALIBRATION_STORAGE_KEY = "xterra.calibration.v1";
const VALIDITY_DAYS = 180;

export function defaultCalibration(index: number): CalibrationRecord {
  const id = `T${String(index + 1).padStart(2, "0")}`;
  return {
    sensorIndex: index,
    sensorId: id,
    beta: NOMINAL_BETA.beta,
    r25Ohm: NOMINAL_BETA.r25Ohm,
    point1: { temperatureC: 25, resistanceOhm: NOMINAL_BETA.r25Ohm },
    point2: { temperatureC: 85, resistanceOhm: resistanceAt(85, NOMINAL_BETA) },
    calibratedAtIso: "",
    validUntilIso: "",
    source: "default",
    storage: "browser-local",
  };
}

export function isCalibrationValid(r: CalibrationRecord, now = new Date()): boolean {
  if (r.source !== "two-point" || !r.validUntilIso) return false;
  return new Date(r.validUntilIso).getTime() > now.getTime();
}

export function makeRecord(index: number, beta: number, r25: number, p1: { t: number; r: number }, p2: { t: number; r: number }, now = new Date()): CalibrationRecord {
  const until = new Date(now.getTime() + VALIDITY_DAYS * 86_400_000);
  return {
    ...defaultCalibration(index),
    beta,
    r25Ohm: r25,
    point1: { temperatureC: p1.t, resistanceOhm: p1.r },
    point2: { temperatureC: p2.t, resistanceOhm: p2.r },
    calibratedAtIso: now.toISOString(),
    validUntilIso: until.toISOString(),
    source: "two-point",
  };
}

/** Validate an imported JSON document of calibration records. */
export function parseCalibrationImport(json: unknown): { records: CalibrationRecord[]; errors: string[] } {
  const errors: string[] = [];
  const list = Array.isArray(json) ? json : (json as { records?: unknown })?.records;
  if (!Array.isArray(list)) return { records: [], errors: ["File must contain an array of calibration records (or {records: [...]})."] };
  const records: CalibrationRecord[] = [];
  for (const raw of list) {
    const r = raw as Partial<CalibrationRecord>;
    const idx = r.sensorIndex;
    if (typeof idx !== "number" || idx < 0 || idx >= HW.thermal.channels) {
      errors.push(`Record with invalid sensorIndex ${String(idx)} skipped.`);
      continue;
    }
    if (!(typeof r.beta === "number" && r.beta > 0 && typeof r.r25Ohm === "number" && r.r25Ohm > 0)) {
      errors.push(`T${idx + 1}: Beta and R25 must be positive numbers.`);
      continue;
    }
    records.push({ ...defaultCalibration(idx), ...r, storage: "browser-local" } as CalibrationRecord);
  }
  return { records, errors };
}

interface CalibrationState {
  records: CalibrationRecord[];
  save: (r: CalibrationRecord) => void;
  reset: (index: number) => void;
  resetAll: () => void;
  importRecords: (records: CalibrationRecord[]) => void;
}

export const useCalibrationStore = create<CalibrationState>()(
  persist(
    (set, get) => ({
      records: Array.from({ length: HW.thermal.channels }, (_, i) => defaultCalibration(i)),
      save: (r) => set({ records: get().records.map((x) => (x.sensorIndex === r.sensorIndex ? r : x)) }),
      reset: (index) => set({ records: get().records.map((x) => (x.sensorIndex === index ? defaultCalibration(index) : x)) }),
      resetAll: () => set({ records: Array.from({ length: HW.thermal.channels }, (_, i) => defaultCalibration(i)) }),
      importRecords: (records) => {
        const map = new Map(records.map((r) => [r.sensorIndex, r]));
        set({ records: get().records.map((x) => map.get(x.sensorIndex) ?? x) });
      },
    }),
    { name: CALIBRATION_STORAGE_KEY, storage: createJSONStorage(() => (typeof window === "undefined" ? memoryStorage : window.localStorage)),
      skipHydration: true, version: 1 },
  ),
);
