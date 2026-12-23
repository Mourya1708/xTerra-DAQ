/**
 * AUX GPIO hardware capability map.
 *
 * The pin mapping below is the latest proposal. Alternate-function and timer
 * capabilities of the integrated design are STILL UNDER ENGINEERING REVIEW,
 * so every capability carries a status. "proposed" = function listed in the
 * current pin map; "gpio" = generic GPIO-class behaviour any pin supports;
 * "unverified" = timer/capture based function that is allowed in simulation
 * only and must be confirmed against the datasheet before hardware use.
 *
 * Edit this table (not the UI) to change what the configuration panel allows.
 */
import type { AuxMode, AuxPinConfig } from "@/types/daq";

export type CapabilityStatus = "proposed" | "gpio" | "unverified";

export interface AuxPinDef {
  aux: number;
  mcuPin: string;
  port: string;
  pinNumber: number; // EXTI line = pin number
  proposedFunction: string;
  peripheral: "SPI2" | "USART2" | "I2C1";
  signal: string;
  capabilities: Partial<Record<AuxMode, CapabilityStatus>>;
}

const GPIO_CAPS: Partial<Record<AuxMode, CapabilityStatus>> = {
  disabled: "gpio",
  "digital-in": "gpio",
  "digital-out": "gpio",
  interrupt: "gpio",
  enable: "gpio",
};

export const AUX_PINS: AuxPinDef[] = [
  { aux: 1, mcuPin: "PB10", port: "B", pinNumber: 10, proposedFunction: "SPI2 SCK", peripheral: "SPI2", signal: "SCK", capabilities: { ...GPIO_CAPS, spi: "proposed", pwm: "unverified", ppm: "unverified" } },
  { aux: 2, mcuPin: "PC2", port: "C", pinNumber: 2, proposedFunction: "SPI2 MISO", peripheral: "SPI2", signal: "MISO", capabilities: { ...GPIO_CAPS, spi: "proposed" } },
  { aux: 3, mcuPin: "PC3", port: "C", pinNumber: 3, proposedFunction: "SPI2 MOSI", peripheral: "SPI2", signal: "MOSI", capabilities: { ...GPIO_CAPS, spi: "proposed" } },
  { aux: 4, mcuPin: "PA11", port: "A", pinNumber: 11, proposedFunction: "SPI2 NSS", peripheral: "SPI2", signal: "NSS", capabilities: { ...GPIO_CAPS, spi: "proposed", pwm: "unverified" } },
  { aux: 5, mcuPin: "PD5", port: "D", pinNumber: 5, proposedFunction: "USART2 TX", peripheral: "USART2", signal: "TX", capabilities: { ...GPIO_CAPS, uart: "proposed" } },
  { aux: 6, mcuPin: "PA3", port: "A", pinNumber: 3, proposedFunction: "USART2 RX", peripheral: "USART2", signal: "RX", capabilities: { ...GPIO_CAPS, uart: "proposed", pwm: "unverified", ppm: "unverified" } },
  { aux: 7, mcuPin: "PB6", port: "B", pinNumber: 6, proposedFunction: "I2C1 SCL", peripheral: "I2C1", signal: "SCL", capabilities: { ...GPIO_CAPS, i2c: "proposed", encoder: "unverified", pwm: "unverified", ppm: "unverified" } },
  { aux: 8, mcuPin: "PB7", port: "B", pinNumber: 7, proposedFunction: "I2C1 SDA", peripheral: "I2C1", signal: "SDA", capabilities: { ...GPIO_CAPS, i2c: "proposed", encoder: "unverified", pwm: "unverified" } },
];

export const AUX_MODE_LABEL: Record<AuxMode, string> = {
  disabled: "Disabled",
  "digital-in": "Digital input",
  "digital-out": "Digital output",
  pwm: "PWM",
  ppm: "PPM",
  uart: "UART",
  spi: "SPI",
  i2c: "I²C",
  encoder: "Encoder",
  interrupt: "Interrupt",
  enable: "Enable / control",
};

export interface AuxConflict {
  aux: number[];
  message: string;
}

/**
 * Validates a complete AUX configuration against the capability map and
 * peripheral / EXTI sharing rules. Returns an empty array when valid.
 */
export function validateAuxConfig(config: AuxPinConfig[]): AuxConflict[] {
  const errors: AuxConflict[] = [];
  const byAux = new Map(config.map((c) => [c.aux, c]));

  for (const c of config) {
    const def = AUX_PINS.find((p) => p.aux === c.aux);
    if (!def) {
      errors.push({ aux: [c.aux], message: `AUX${c.aux} does not exist.` });
      continue;
    }
    if (!def.capabilities[c.mode]) {
      errors.push({ aux: [c.aux], message: `AUX${c.aux} (${def.mcuPin}) cannot be configured as ${AUX_MODE_LABEL[c.mode]}.` });
    }
    if (c.mode === "pwm" && (c.pwmFreqHz <= 0 || c.pwmFreqHz > 1_000_000)) {
      errors.push({ aux: [c.aux], message: `AUX${c.aux}: PWM frequency must be between 1 Hz and 1 MHz.` });
    }
    if (c.mode === "pwm" && (c.pwmDuty < 0 || c.pwmDuty > 1)) {
      errors.push({ aux: [c.aux], message: `AUX${c.aux}: PWM duty must be between 0 and 100 %.` });
    }
    if (c.mode === "uart" && ![9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1_000_000].includes(c.uartBaud)) {
      errors.push({ aux: [c.aux], message: `AUX${c.aux}: unsupported UART baud rate ${c.uartBaud}.` });
    }
  }

  // Peripheral groups: a peripheral's required signals must be assigned together.
  const groupRule = (mode: AuxMode, required: number[], optional: number[], name: string) => {
    const using = [...required, ...optional].filter((a) => byAux.get(a)?.mode === mode);
    if (using.length === 0) return;
    const missing = required.filter((a) => byAux.get(a)?.mode !== mode);
    if (missing.length > 0) {
      errors.push({
        aux: [...using, ...missing],
        message: `${name} requires ${required.map((a) => `AUX${a}`).join(", ")} to be assigned together (missing ${missing.map((a) => `AUX${a}`).join(", ")}).`,
      });
    }
  };
  groupRule("spi", [1, 2, 3], [4], "SPI2");
  groupRule("uart", [5, 6], [], "USART2");
  groupRule("i2c", [7, 8], [], "I2C1");
  groupRule("encoder", [7, 8], [], "Quadrature encoder (A/B)");

  // EXTI line sharing: pins with the same number share one EXTI line.
  const extiUsers = new Map<number, number[]>();
  for (const c of config) {
    if (c.mode !== "interrupt" && c.mode !== "encoder") continue;
    const def = AUX_PINS.find((p) => p.aux === c.aux);
    if (!def) continue;
    const list = extiUsers.get(def.pinNumber) ?? [];
    list.push(c.aux);
    extiUsers.set(def.pinNumber, list);
  }
  for (const [line, auxes] of extiUsers) {
    if (auxes.length > 1) {
      errors.push({ aux: auxes, message: `EXTI line ${line} conflict: ${auxes.map((a) => `AUX${a}`).join(" and ")} share the same EXTI line.` });
    }
  }
  return errors;
}

export function defaultAuxConfig(): AuxPinConfig[] {
  const base = (aux: number, mode: AuxMode, label: string): AuxPinConfig => ({
    aux,
    mode,
    label,
    pwmFreqHz: 50,
    pwmDuty: 0.075,
    outputLevel: 0,
    uartBaud: 115200,
  });
  return [
    { ...base(1, "pwm", "Servo PWM"), pwmFreqHz: 50, pwmDuty: 0.075 },
    base(2, "digital-in", "Limit SW"),
    base(3, "interrupt", "E-stop IRQ"),
    base(4, "enable", "Driver EN"),
    base(5, "uart", "UART TX"),
    base(6, "uart", "UART RX"),
    base(7, "i2c", "I2C SCL"),
    base(8, "i2c", "I2C SDA"),
  ];
}
