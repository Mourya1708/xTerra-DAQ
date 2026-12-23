import { describe, expect, it } from "vitest";
import { computeTwoPointCalibration, resistanceAt, temperatureFromResistance, classifyResistance, NOMINAL_BETA } from "@/lib/thermal/thermistor";

describe("thermistor Beta model", () => {
  it("R25 at 25 °C equals nominal", () => {
    expect(resistanceAt(25, NOMINAL_BETA)).toBeCloseTo(10_000, 6);
  });
  it("matches the analytic B3950 10k value at 85 °C", () => {
    const expected = 10_000 * Math.exp(3950 * (1 / 358.15 - 1 / 298.15));
    expect(resistanceAt(85, NOMINAL_BETA)).toBeCloseTo(expected, 6);
    expect(expected).toBeGreaterThan(1000);
    expect(expected).toBeLessThan(1200);
  });
  it("resistance → temperature is the inverse of temperature → resistance", () => {
    for (const t of [-20, 0, 25, 60, 120, 200]) {
      expect(temperatureFromResistance(resistanceAt(t, NOMINAL_BETA), NOMINAL_BETA)).toBeCloseTo(t, 9);
    }
  });
  it("two-point calibration recovers Beta and R25 exactly", () => {
    const p = { beta: 3977, r25Ohm: 10_150 };
    const r = computeTwoPointCalibration({ t1C: 25, r1Ohm: resistanceAt(25, p), t2C: 85, r2Ohm: resistanceAt(85, p) });
    expect(r.ok).toBe(true);
    expect(r.beta).toBeCloseTo(3977, 6);
    expect(r.r25Ohm).toBeCloseTo(10_150, 4);
  });
  it("uses Kelvin: Beta = ln(R1/R2)/(1/T1 - 1/T2)", () => {
    const r = computeTwoPointCalibration({ t1C: 0, r1Ohm: 32_000, t2C: 100, r2Ohm: 680 });
    const expected = Math.log(32_000 / 680) / (1 / 273.15 - 1 / 373.15);
    expect(r.beta).toBeCloseTo(expected, 9);
    expect(r.r25Ohm).toBeCloseTo(32_000 * Math.exp(-expected * (1 / 273.15 - 1 / 298.15)), 6);
  });
  it("rejects invalid inputs with reasons", () => {
    expect(computeTwoPointCalibration({ t1C: 25, r1Ohm: 10_000, t2C: 25, r2Ohm: 1_000 }).errors[0]).toMatch(/must differ/);
    expect(computeTwoPointCalibration({ t1C: 25, r1Ohm: 0, t2C: 85, r2Ohm: 1_000 }).ok).toBe(false);
    expect(computeTwoPointCalibration({ t1C: 25, r1Ohm: 1_000, t2C: 85, r2Ohm: 10_000 }).errors.join()).toMatch(/negative/);
    expect(computeTwoPointCalibration({ t1C: 25, r1Ohm: 5_000, t2C: 85, r2Ohm: 5_000 }).ok).toBe(false);
    expect(computeTwoPointCalibration({ t1C: NaN, r1Ohm: 5_000, t2C: 85, r2Ohm: 1_000 }).ok).toBe(false);
  });
  it("classifies open and short circuits", () => {
    expect(classifyResistance(Infinity)).toBe("open");
    expect(classifyResistance(2_000_000)).toBe("open");
    expect(classifyResistance(5)).toBe("short");
    expect(classifyResistance(10_000)).toBe("ok");
  });
});
