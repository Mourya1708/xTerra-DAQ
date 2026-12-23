import { describe, expect, it } from "vitest";
import { Float32Ring, BoundedQueue } from "@/lib/buffers/ring-buffer";
import { dlcToLength, lengthToDlc, validateCanFrame, parseHexPayload, frameDurationUs } from "@/lib/can/can-utils";
import { validateAuxConfig, defaultAuxConfig } from "@/lib/gpio/capabilities";

describe("Float32Ring", () => {
  it("wraps and keeps only the newest capacity samples", () => {
    const r = new Float32Ring(8);
    r.push([1, 2, 3, 4, 5]);
    r.push(new Float32Array([6, 7, 8, 9, 10]));
    expect(r.startIndex).toBe(2);
    expect(r.endIndex).toBe(10);
    expect(Array.from(r.read(0, 10).values)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(r.at(1)).toBeNaN();
    expect(r.at(9)).toBe(10);
  });
  it("handles a push larger than capacity", () => {
    const r = new Float32Ring(4);
    r.push([1, 2, 3, 4, 5, 6]);
    expect(Array.from(r.read(0, 100).values)).toEqual([3, 4, 5, 6]);
  });
  it("rejects non power-of-two capacity", () => {
    expect(() => new Float32Ring(10)).toThrow();
  });
  it("bounded queue never exceeds capacity", () => {
    const q = new BoundedQueue<number>(100);
    for (let i = 0; i < 1000; i++) q.push(i);
    const a = q.toArray();
    expect(a.length).toBe(100);
    expect(a[0]).toBe(900);
  });
});

describe("CAN utils", () => {
  it("maps CAN FD DLC to payload length", () => {
    expect([9, 10, 11, 12, 13, 14, 15].map((d) => dlcToLength(d, true))).toEqual([12, 16, 20, 24, 32, 48, 64]);
    expect(dlcToLength(15, false)).toBe(8);
    expect(lengthToDlc(64, true)).toBe(15);
    expect(() => lengthToDlc(9, true)).toThrow();
    expect(() => lengthToDlc(9, false)).toThrow();
  });
  it("validates identifiers and payload lengths", () => {
    const ok = { id: 0x7ff, extended: false, fd: true, brs: true, data: new Uint8Array(12) };
    expect(validateCanFrame(ok)).toEqual([]);
    expect(validateCanFrame({ ...ok, id: 0x800 })[0]).toMatch(/0x7FF/);
    expect(validateCanFrame({ ...ok, id: 0x800, extended: true })).toEqual([]);
    expect(validateCanFrame({ ...ok, id: 0x20000000, extended: true })[0]).toMatch(/1FFFFFFF/);
    expect(validateCanFrame({ ...ok, data: new Uint8Array(13) })[0]).toMatch(/not legal/);
    expect(validateCanFrame({ ...ok, fd: false, brs: false, data: new Uint8Array(12) })[0]).toMatch(/0–8/);
    expect(validateCanFrame({ ...ok, fd: false, brs: true, data: new Uint8Array(8) }).join()).toMatch(/BRS/);
  });
  it("parses hex payloads", () => {
    expect(Array.from(parseHexPayload("DE AD be:ef")!)).toEqual([0xde, 0xad, 0xbe, 0xef]);
    expect(parseHexPayload("abc")).toBeNull();
    expect(parseHexPayload("zz")).toBeNull();
  });
  it("BRS shortens frame duration", () => {
    const base = { extended: false, fd: true, length: 64, nominalBps: 1e6, dataBps: 8e6 };
    expect(frameDurationUs({ ...base, brs: true })).toBeLessThan(frameDurationUs({ ...base, brs: false }) / 3);
  });
});

describe("AUX capability map", () => {
  it("default configuration is valid", () => {
    expect(validateAuxConfig(defaultAuxConfig())).toEqual([]);
  });
  it("rejects functions not available on a pin", () => {
    const c = defaultAuxConfig();
    c[1] = { ...c[1], mode: "uart" }; // AUX2 = PC2, no UART
    expect(validateAuxConfig(c).some((e) => e.message.includes("cannot be configured"))).toBe(true);
  });
  it("detects EXTI line conflicts (PC3 and PA3 share EXTI3)", () => {
    const c = defaultAuxConfig();
    c[2] = { ...c[2], mode: "interrupt" };
    c[4] = { ...c[4], mode: "digital-in" };
    c[5] = { ...c[5], mode: "interrupt" };
    expect(validateAuxConfig(c).some((e) => e.message.includes("EXTI line 3"))).toBe(true);
  });
  it("requires peripheral signals to be assigned together", () => {
    const c = defaultAuxConfig();
    c[6] = { ...c[6], mode: "digital-in" }; // break I2C pair
    expect(validateAuxConfig(c).some((e) => e.message.includes("I2C1"))).toBe(true);
  });
});
