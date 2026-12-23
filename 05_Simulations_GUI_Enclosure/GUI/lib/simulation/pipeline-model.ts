/**
 * Data pipeline model: ADC/peripherals → DMA → internal SRAM → external
 * PSRAM (backlog only) → USB HS → host queue → host processing.
 *
 * Works in bytes. PSRAM is used ONLY when USB cannot keep up (link down or
 * host back-pressure); during normal operation data flows SRAM → USB.
 */
import { HW } from "@/lib/config/hardware";

export const HOST_QUEUE_BYTES = 16 * 1024 * 1024; // bounded host-side queue (assumption)
export const HOST_PROCESS_BPS = 80_000_000; // host processing capacity when not stalled (assumption)

export interface PipelineState {
  sramBytes: number;
  psramBytes: number;
  hostQueueBytes: number;
  usbBpsAvg: number;
  producedBpsAvg: number;
  consumedBpsAvg: number;
  lostBytesTotal: number;
}

export interface PipelineStepResult {
  /** Bytes the host processed this step (delivered to the UI). */
  consumedBytes: number;
  /** Bytes dropped at the device because PSRAM was full. */
  lostBytes: number;
  usbBytes: number;
}

export class PipelineModel {
  state: PipelineState = { sramBytes: 0, psramBytes: 0, hostQueueBytes: 0, usbBpsAvg: 0, producedBpsAvg: 0, consumedBpsAvg: 0, lostBytesTotal: 0 };
  private sramPhase = 0;
  /** Bytes held in internal SRAM awaiting USB. */
  private held = 0;

  reset(): void {
    this.held = 0;
    this.state = { sramBytes: 0, psramBytes: 0, hostQueueBytes: 0, usbBpsAvg: 0, producedBpsAvg: 0, consumedBpsAvg: 0, lostBytesTotal: 0 };
  }

  get backlogBytes(): number {
    return this.held + this.state.psramBytes + this.state.hostQueueBytes;
  }

  step(dtS: number, producedBytes: number, linkUp: boolean, hostStalled: boolean): PipelineStepResult {
    const s = this.state;
    const sramCap = HW.memory.internalSramBufferBytes;
    const usbCap = linkUp ? HW.usb.applicationThroughputTargetBps * dtS : 0;
    const hostFree = Math.max(0, HOST_QUEUE_BYTES - s.hostQueueBytes);

    // Pending data at the device: backlog first (FIFO: SRAM-held + PSRAM), then fresh data.
    const heldBefore = this.held;
    const pending = heldBefore + s.psramBytes + producedBytes;
    const usbBytes = Math.min(usbCap, pending, hostFree);
    const leftover = pending - usbBytes;

    // Internal SRAM buffers hold the first part of any shortfall; the rest spills to PSRAM.
    this.held = Math.min(leftover, sramCap);
    let psram = leftover - this.held;
    let lostBytes = 0;
    if (psram > HW.memory.psramBytes) {
      lostBytes = psram - HW.memory.psramBytes;
      psram = HW.memory.psramBytes;
    }
    s.psramBytes = psram;
    // Visual SRAM occupancy: ping-pong fill level when flowing, held backlog when backed up.
    this.sramPhase = (this.sramPhase + producedBytes / (sramCap / 2)) % 1;
    const flowing = producedBytes > 0 ? (sramCap / 2) * (0.35 + 0.5 * this.sramPhase) : 0;
    s.sramBytes = Math.min(sramCap, Math.max(this.held, flowing));

    s.hostQueueBytes += usbBytes;
    const proc = hostStalled ? 0 : HOST_PROCESS_BPS * dtS;
    const consumedBytes = Math.min(s.hostQueueBytes, proc);
    s.hostQueueBytes -= consumedBytes;
    s.lostBytesTotal += lostBytes;

    const a = Math.min(1, dtS / 0.5);
    s.usbBpsAvg += (usbBytes / dtS - s.usbBpsAvg) * a;
    s.producedBpsAvg += (producedBytes / dtS - s.producedBpsAvg) * a;
    s.consumedBpsAvg += (consumedBytes / dtS - s.consumedBpsAvg) * a;
    return { consumedBytes, lostBytes, usbBytes };
  }
}
