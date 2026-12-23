import type { ScenarioId, ScenarioInfo } from "@/types/daq";

export const SCENARIOS: ScenarioInfo[] = [
  { id: "normal", label: "Normal robot operation", description: "Loaded driving at 40–60 A with PWM ripple, periodic regenerative braking and moderate transients.", affects: ["Signals", "Thermal", "CAN", "Ethernet"] },
  { id: "motor-startup", label: "Motor startup", description: "Repeated start cycles: inrush to ≈150 A, correlated battery sag and power surge, then settling to ≈60 A.", affects: ["Signals", "Overview", "Events"] },
  { id: "high-current-transient", label: "High-current transient", description: "Short, fast-rising 130–170 A current spikes (stall / multi-motor acceleration). Triggers the default 100 A capture.", affects: ["Signals", "Events", "Thermal"] },
  { id: "voltage-sag", label: "Battery voltage sag", description: "Pack internal resistance rises (weak cell) and open-circuit voltage falls; terminal voltage sags under load.", affects: ["Signals", "Overview", "CAN (BMS)"] },
  { id: "thermistor-overheat", label: "Thermistor overheating", description: "Motor-driver sensors heat toward 110 °C; a damaged probe cable later reads open-circuit.", affects: ["Thermal", "Events", "Overview"] },
  { id: "can-node-timeout", label: "CAN node timeout", description: "The BMS node on bus 2 stops answering requests; timeout statistics and node health degrade.", affects: ["CAN", "Events"] },
  { id: "can-high-load", label: "High CAN bus utilization", description: "A flooding node pushes bus 1 above 85 % load with error frames and rising TEC.", affects: ["CAN", "Diagnostics", "Events"] },
  { id: "ethernet-burst", label: "Ethernet traffic burst", description: "A near line-rate UDP stream; capture budget is exceeded and captures are dropped (not full line-rate capture).", affects: ["Ethernet", "Diagnostics"] },
  { id: "host-stall", label: "Laptop processing stall", description: "Host processing stops: host queue fills, PSRAM backlog grows, then data is lost if the stall persists.", affects: ["Diagnostics", "Signals", "Events"] },
  { id: "usb-interruption", label: "USB interruption", description: "The USB link drops for 4 s. Readings become stale; the device buffers into PSRAM and drains the backlog on recovery.", affects: ["All pages", "Diagnostics"] },
  { id: "fan-failure", label: "Fan failure", description: "Fan RPM decays, fault detected, internal temperature rises (accelerated illustrative model), acquisition stops and safe shutdown latches.", affects: ["Diagnostics", "Overview", "Events"] },
  { id: "thermistor-calibration", label: "Thermistor calibration", description: "All probes in a reference bath alternating between 25 °C and 85 °C plateaus. Use the calibration wizard to capture points.", affects: ["Thermal", "Calibration"] },
];

export const SCENARIO_BY_ID: Record<ScenarioId, ScenarioInfo> = Object.fromEntries(SCENARIOS.map((s) => [s.id, s])) as Record<ScenarioId, ScenarioInfo>;

/** Calibration bath plateaus (°C) and dwell time (s). */
export const BATH = { lowC: 25, highC: 85, dwellS: 45, tauS: 4 };

/** Fan failure model parameters (illustrative, time-accelerated). */
export const FAN_MODEL = {
  nominalRpm: 3600, // ≈ 80 % of NF-A4x10 5V max (4500 rpm)
  failureStartS: 3,
  decayTauS: 1.5,
  stallDetectRpm: 1000,
  stallDetectHoldS: 1,
  ambientC: 30,
  boardPowerW: 7,
  boardPowerSafeW: 3,
  rthFanOn: 1.8, // K/W
  rthFanOff: 10, // K/W
  tauS: 15, // accelerated
  warningC: 75,
  criticalC: 90,
  recoveryBelowC: 65,
};

/** Pipeline outage timing. */
export const USB_OUTAGE = { startS: 2, durationS: 4 };
export const HOST_STALL = { startS: 2, durationS: 5, periodS: 20 };
