import type { WaveChannel } from "@/types/daq";
import { waveformStore, type CaptureRecord, type WaveSnapshot } from "./waveform-store";

/**
 * Uniform read access to waveform data, whether it comes from the live ring
 * buffers, a paused snapshot, a triggered capture or a playback recording.
 * Indices are absolute sample indices; time(t) = (index − originIndex)/rate.
 */
export interface WaveSource {
  kind: "live" | "snapshot" | "capture" | "playback";
  rateHz: number;
  originIndex: number;
  startIndex: number;
  endIndex: number;
  read(ch: WaveChannel, from: number, to: number): Float32Array;
}

export function liveSource(): WaveSource {
  const s = waveformStore;
  return {
    kind: "live",
    rateHz: s.rateHz,
    get originIndex() {
      return s.originIndex;
    },
    get startIndex() {
      return s.v.startIndex;
    },
    get endIndex() {
      return s.v.endIndex;
    },
    read: (ch, from, to) => s.ring(ch).read(from, to).values,
  };
}

function arraySource(kind: WaveSource["kind"], rateHz: number, originIndex: number, startIndex: number, arrays: Record<WaveChannel, Float32Array>): WaveSource {
  const n = arrays.voltage.length;
  return {
    kind,
    rateHz,
    originIndex,
    startIndex,
    endIndex: startIndex + n,
    read: (ch, from, to) => {
      const a = Math.max(0, Math.floor(from - startIndex));
      const b = Math.min(n, Math.ceil(to - startIndex));
      return b > a ? arrays[ch].subarray(a, b) : new Float32Array(0);
    },
  };
}

export function snapshotSource(snap: WaveSnapshot): WaveSource {
  return arraySource("snapshot", waveformStore.rateHz, waveformStore.originIndex, snap.startIndex, snap);
}

/** Capture source: t = 0 at the trigger point. */
export function captureSource(c: CaptureRecord): WaveSource {
  return arraySource("capture", c.sampleRateHz, c.triggerIndex, c.startIndex, { voltage: c.voltage, current: c.current, power: c.power });
}

export function playbackSource(rateHz: number, voltage: Float32Array, current: Float32Array, power: Float32Array): WaveSource {
  return arraySource("playback", rateHz, 0, 0, { voltage, current, power });
}

export const timeOfIndex = (src: WaveSource, idx: number) => (idx - src.originIndex) / src.rateHz;
export const indexOfTime = (src: WaveSource, t: number) => Math.round(t * src.rateHz + src.originIndex);

/** Live source, or the frozen snapshot while visualization is paused. */
export function currentDisplaySource(): WaveSource {
  const snap = waveformStore.pausedSnapshot;
  return snap ? snapshotSource(snap) : liveSource();
}
