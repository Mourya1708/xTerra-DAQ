/**
 * NTC thermistor Beta model.
 *
 *   R(T) = R25 · exp[ B · (1/T − 1/T25) ],  T in kelvin, T25 = 298.15 K
 *
 * Two-point calibration:
 *   B   = ln(R1/R2) / (1/T1 − 1/T2)
 *   R25 = R1 · exp[ −B · (1/T1 − 1/298.15) ]
 */
import { HW } from "@/lib/config/hardware";

export const KELVIN = 273.15;
export const T25_K = 298.15;

/** Electrical fault thresholds for the measured resistance (assumption, see SIMULATION_ASSUMPTIONS.md). */
export const OPEN_CIRCUIT_OHM = 1_000_000;
export const SHORT_CIRCUIT_OHM = 20;

export const toKelvin = (c: number) => c + KELVIN;
export const toCelsius = (k: number) => k - KELVIN;

export interface BetaParams {
  beta: number;
  r25Ohm: number;
}

export const NOMINAL_BETA: BetaParams = { beta: HW.thermal.nominalBeta, r25Ohm: HW.thermal.nominalR25 };

export function resistanceAt(tempC: number, p: BetaParams): number {
  return p.r25Ohm * Math.exp(p.beta * (1 / toKelvin(tempC) - 1 / T25_K));
}

export function temperatureFromResistance(rOhm: number, p: BetaParams): number {
  if (!(rOhm > 0) || !Number.isFinite(rOhm)) return Number.NaN;
  const invT = 1 / T25_K + Math.log(rOhm / p.r25Ohm) / p.beta;
  return toCelsius(1 / invT);
}

export interface CalibrationInput {
  t1C: number;
  r1Ohm: number;
  t2C: number;
  r2Ohm: number;
}

export interface CalibrationResult {
  ok: boolean;
  beta: number;
  r25Ohm: number;
  errors: string[];
  warnings: string[];
}

export function computeTwoPointCalibration(input: CalibrationInput): CalibrationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const { t1C, r1Ohm, t2C, r2Ohm } = input;
  const finite = [t1C, r1Ohm, t2C, r2Ohm].every((v) => Number.isFinite(v));
  if (!finite) errors.push("All four values must be finite numbers.");
  if (finite) {
    if (r1Ohm <= 0 || r2Ohm <= 0) errors.push("Resistances must be greater than 0 Ω (ln(R1/R2) is undefined otherwise).");
    if (toKelvin(t1C) <= 0 || toKelvin(t2C) <= 0) errors.push("Temperatures must be above absolute zero.");
    if (Math.abs(t1C - t2C) < 1e-9) errors.push("T1 and T2 must differ; the Beta equation divides by (1/T1 − 1/T2).");
    if (r1Ohm === r2Ohm && r1Ohm > 0) errors.push("R1 equals R2: Beta would be zero — not a valid NTC characteristic.");
  }
  if (errors.length) return { ok: false, beta: NaN, r25Ohm: NaN, errors, warnings };

  const T1 = toKelvin(t1C);
  const T2 = toKelvin(t2C);
  const beta = Math.log(r1Ohm / r2Ohm) / (1 / T1 - 1 / T2);
  const r25Ohm = r1Ohm * Math.exp(-beta * (1 / T1 - 1 / T25_K));

  if (beta <= 0) {
    errors.push("Computed Beta is negative: resistance must decrease as temperature increases for an NTC thermistor (check that R and T pairs are not swapped).");
  } else if (beta < 2000 || beta > 6000) {
    warnings.push(`Beta = ${beta.toFixed(0)} K is outside the typical NTC range (2000–6000 K).`);
  }
  if (Math.abs(t1C - t2C) < 10) warnings.push("Calibration points are less than 10 °C apart; Beta will be sensitive to measurement error.");
  for (const t of [t1C, t2C]) {
    if (t < HW.thermal.minC || t > HW.thermal.maxC) warnings.push(`${t} °C is outside the specified −20 °C … 200 °C measurement range.`);
  }
  if (!Number.isFinite(r25Ohm) || r25Ohm <= 0) errors.push("Computed R25 is not a positive finite value.");
  return { ok: errors.length === 0, beta, r25Ohm, errors, warnings };
}

export type ResistanceClass = "ok" | "open" | "short";

export function classifyResistance(rOhm: number): ResistanceClass {
  if (!Number.isFinite(rOhm) || rOhm >= OPEN_CIRCUIT_OHM) return "open";
  if (rOhm <= SHORT_CIRCUIT_OHM) return "short";
  return "ok";
}
