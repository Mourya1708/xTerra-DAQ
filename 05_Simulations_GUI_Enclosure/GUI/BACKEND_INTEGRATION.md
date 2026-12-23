# Backend Integration — Proposed Contract

> **Status: proposal.** This is a *proposed* integration contract between the frontend and the future laptop backend (C++20, CMake, libusb asynchronous bulk transfers / WinUSB, Boost.Beast WebSockets, multithreaded acquisition with bounded queues). It is **not** a finalized firmware or USB protocol. Field names follow `types/daq.ts`, which stays the source of truth for the frontend.

---

## 1. Integration point

The UI talks to exactly one object, `DAQDataProvider` (`lib/data-provider/types.ts`). Today `getDataProvider()` (`lib/data-provider/index.ts`) returns a `MockDataProvider`. To integrate the backend:

1. Implement `WebSocketDataProvider` (placeholder in `lib/data-provider/websocket-provider.ts`).
2. Construct it in `getDataProvider()`, e.g. `new WebSocketDataProvider("ws://127.0.0.1:8765/daq")`.
3. Leave pages, stores and charts unchanged. They consume the same typed streams.

```ts
interface DAQDataProvider {
  readonly kind: "mock" | "websocket";
  capabilities(): BackendCapabilities;

  connect(): Promise<CommandResult>;
  disconnect(): Promise<CommandResult>;
  dispose(): void;

  startAcquisition(): Promise<CommandResult>;
  stopAcquisition(): Promise<CommandResult>;
  updateConfig(update: ProviderConfigUpdate): Promise<CommandResult>;
  requestHighResWindow(samples: number): Promise<HighResWindow>;

  transmitCan(req: CanTransmitRequest): Promise<CommandResult & { periodicId?: string }>;
  stopPeriodicCan(id?: string): Promise<CommandResult>;
  listPeriodicCan(): PeriodicTransmission[];

  acknowledgeFault(eventId: number): Promise<CommandResult>;
  clearLatchedFaults(): Promise<CommandResult>;

  // simulator-only; a real backend returns { ok:false } for these
  setScenario(id: ScenarioId): Promise<CommandResult>;
  restoreFan(): Promise<CommandResult>;

  subscribe<K extends StreamName>(stream: K, cb: (p: StreamMap[K]) => void): Unsubscribe;
}

type StreamMap = {
  status: DeviceStatus;          // ~50 Hz or on change
  waveform: WaveformBatch;       // binary, high rate
  thermal: ThermalBatch;         // 100 Hz scans, batched
  can: CanFrame[];               // batched
  ethernet: EthernetPacket[];    // batched, truncated captures
  aux: AuxEdgeBatch;             // edge lists + protocol annotations
  diagnostics: Diagnostics;      // 4–10 Hz
  events: DaqEvent[];            // on occurrence
  busStats: BusStatsSnapshot;    // 4 Hz (CAN stats, Ethernet stats, node health)
};
```

### Subscription model

* `subscribe` returns an unsubscribe function. Subscribers are called synchronously in arrival order and must not block. They write into ring buffers or stores only.
* The provider owns one WebSocket. Stream fan-out happens in the browser. The backend may support server-side stream selection (`subscribe`/`unsubscribe` control messages, §4) to save bandwidth.
* The frontend's `DataBridge` (`lib/live/bridge.ts`) is the only consumer for display. The `Recorder` subscribes on its own. The backend is expected to record full-resolution data itself.

---

## 2. Message categories

| Category | Direction | Encoding | Examples |
|---|---|---|---|
| Control request / response | UI → BE → UI | JSON | `start_acquisition`, `update_config`, `can_transmit`, `clear_latched_faults` |
| Hello / capabilities | BE → UI | JSON | sent once after connect |
| Status & state | BE → UI | JSON | `status`, `diagnostics`, `bus_stats` |
| Events / faults | BE → UI | JSON | `events` (raise, clear, acknowledge echo) |
| High-volume data | BE → UI | **Binary** | waveform batches, thermal scans, CAN/Ethernet batches, AUX edges |
| On-demand data | UI → BE → UI | JSON request, binary response | `high_res_window` |

### Common JSON envelope

```json
{ "v": 1, "type": "status", "seq": 1842, "ts_us": 123456789, "payload": { } }
```

* `v`: protocol version. `seq`: per-connection message counter. `ts_us`: device time in µs (§6).
* Requests carry `"id": "<uuid>"`. Responses echo it: `{ "type": "response", "id": "...", "ok": true }` or `{ "ok": false, "error": { "code": "...", "message": "..." } }`.

---

## 3. Binary data frames

Every binary WebSocket message starts with a fixed 32-byte little-endian header:

| Offset | Type | Field |
|---|---|---|
| 0 | u32 | magic `0x58545241` ("XTRA") |
| 4 | u8 | protocol version (1) |
| 5 | u8 | stream id: 1 waveform, 2 thermal, 3 CAN, 4 Ethernet, 5 AUX, 6 high-res window |
| 6 | u16 | flags (bit0 = gap before this batch, bit1 = backlog replay, bit2 = decimated) |
| 8 | u64 | stream sequence number (per stream, monotonic) |
| 16 | u64 | device timestamp of the first element, µs |
| 24 | u32 | element count |
| 28 | u32 | payload byte length |

### 3.1 Waveform batch (stream 1) → `WaveformBatch`

Proposed payload:

| Field | Type | Notes |
|---|---|---|
| first_sample_index | u64 | absolute sample index at `sample_rate_hz` |
| sample_rate_hz | u32 | rate of **this** stream (e.g. 200 000 decimated display stream) |
| decimation | u16 | physical-to-stream decimation factor (e.g. 10 from 2 MSPS) |
| reserved | u16 | |
| voltage | f32[count] | volts, calibrated, after backend filtering if enabled |
| current | f32[count] | amperes, calibrated; negative = regenerative |

* Decoded straight into `Float32Array` views (zero copy where alignment allows), then pushed into the ring buffers.
* Power is **not** transmitted. The frontend derives `P = V·I` per sample. If the backend computes power for recording, it must do it the same way.
* The device → host USB format (24-bit packed samples, as in the firmware plan) is decoded by the backend. The WebSocket carries engineering units as float32.
* **Display decimation:** the backend should send an anti-aliased stream (≤ 200–500 kSPS) for live display and keep full 2 MSPS data for recording, triggering and windows. If it sends min/max envelopes instead, it sets flag bit2 and sends `[min,max]` pairs.

### 3.2 High-resolution window (stream 6) → `HighResWindow`

Requested with `{"type":"high_res_window","id":"…","payload":{"samples":65536,"channel_mask":3}}`. The response uses the waveform payload layout at the physical rate (2 MSPS) and is limited to `capabilities.maxHighResWindowSamples`. Used by the Digital Filtering demonstration.

### 3.3 Thermal (stream 2) → `ThermalBatch`

`count` scans; each scan = `u64 time_us` + `f32[25] resistance_ohm` (`+Inf` = open circuit). The frontend converts resistance → °C with its calibration records (or the backend may also send `f32[25] temperature_c` when calibration moves to the backend; add flag bit3).

### 3.4 CAN (stream 3) → `CanFrame[]`

Per frame: `u64 time_us, u32 id, u8 bus, u8 flags (ext, fd, brs, esi, tx, err), u8 dlc, u8 error_code, u16 duration_us_x10, u8 len, u8[len] data` (variable length). Frame and error counters in `bus_stats` must equal the frames the device actually saw. Dropped captures are reported separately.

### 3.5 Ethernet (stream 4) → `EthernetPacket[]`

Per packet: `u64 time_us, u16 wire_length, u16 captured_length, u8 flags (fcs_error, truncated), u8[captured_length] data`. The UI derives MAC addresses and EtherType from the captured bytes. The **capture length defaults to 128 B**, and the backend must report `dropped_captures` when its capture budget is exceeded. This is not a line-rate capture guarantee.

### 3.6 AUX (stream 5) → `AuxEdgeBatch`

Per channel: `u8 aux, u32 n, (u64 time_us, u8 level)[n]`. Protocol decodes (UART/SPI/I²C/PPM) are sent as JSON `aux_annotations` messages or produced in the frontend from edges.

---

## 4. Control commands

```json
{ "v":1, "type":"start_acquisition", "id":"7c1…" }
{ "v":1, "type":"stop_acquisition",  "id":"…" }
{ "v":1, "type":"update_config", "id":"…", "payload": {
    "mcu_profile": "300MHz",
    "can": [{ "bus":1, "mode":"passive", "arbitration_bitrate":1000000, "data_bitrate":5000000, "termination":false }, { "bus":2, "…":"…" }],
    "ethernet": { "enabled": true, "capture_length": 128, "promiscuous": true },
    "aux": [{ "aux":1, "mode":"pwm", "pwm_freq_hz":50, "pwm_duty":0.075 }],
    "filter": { "enabled": true, "type":"butterworth-lpf", "cutoff_hz":200000, "order":4 },
    "trigger": { "source":"current", "threshold":100, "edge":"rising", "capture_ms":50, "pre_fraction":0.2, "hysteresis":5, "mode":"normal" }
}}
{ "v":1, "type":"can_transmit", "id":"…", "payload": { "bus":1, "can_id":801, "extended":false, "fd":true, "brs":true, "data_hex":"DEADBEEF0102030405060708", "period_ms":100 } }
{ "v":1, "type":"can_stop_periodic", "id":"…", "payload": { "periodic_id":"ptx-3" } }
{ "v":1, "type":"ack_fault", "id":"…", "payload": { "event_id": 42 } }
{ "v":1, "type":"clear_latched_faults", "id":"…" }
{ "v":1, "type":"subscribe", "id":"…", "payload": { "streams": ["waveform","thermal","can"] } }
```

Rules:

* The **backend validates everything again**. The frontend validators (`lib/config/validation.ts`, `lib/can/can-utils.ts`, `lib/gpio/capabilities.ts`) are a convenience, not a safety boundary.
* `can_transmit` is refused unless the bus is in `active` mode. Both buses default to `passive`.
* MCU profile values are `300MHz` (default) or `400MHz` (qualification pending). Anything else is rejected.
* The digital LPF runs **on the laptop** (backend). It is never configured into the MCU.

---

## 5. Device state model

```
                connect                start
 disconnected ──────────► connected/idle ──────► running
      ▲  ▲                    ▲   ▲                │ │
      │  └──── disconnect ────┘   └──── stop ──────┘ │  protection (e.g. over-temperature)
      │                                              ▼
      │                         fault-stopped (safe shutdown LATCHED)
      │                              │ clear_latched_faults (only if cause removed)
      └── USB loss ─► link-lost ─────┘─► connected/idle
```

`DeviceStatus` carries `connection`, `acquisition`, `deviceTimeUs`, `acquisitionStartUs`, `safeShutdownLatched`, `optionalLoadsEnabled` and `mcuProfile`. A latched shutdown must be cleared explicitly, and `start_acquisition` is rejected while latched.

Faults are `DaqEvent`s with a stable `id`. A raise has `active: true`. The clear is sent as the **same id** with `active: false`. `latched: true` faults only clear through `clear_latched_faults`.

---

## 6. Timestamps

* All data and events carry **device time in µs** (u64) from a single device clock (the MCU timer that also paces the ADC), with epoch = device boot or acquisition start, announced in `hello`.
* The backend sends `{ "type":"clock", "payload": { "device_us": …, "host_unix_ms": … } }` once per second so the UI can map device time to wall time. The UI never orders data by wall time.
* For the waveform stream, `time = first_sample_index / sample_rate_hz`.

---

## 7. Data-loss reporting

* Every binary stream has a monotonic sequence number. A jump means messages were lost between backend and UI.
* Device-level loss (DMA overrun, PSRAM full, USB CRC failure) is reported in `diagnostics` (`dmaOverruns`, `crcErrors`, `sequenceGaps`, `lostSamples`) and as `DATA_LOSS` events with the affected time range.
* For waveform batches with a gap (`first_sample_index` ≠ previous end, flag bit0), the frontend writes NaN into the ring buffer so the plots show a visible break. It never interpolates.

---

## 8. Connection and reconnection

1. `connect()` opens the WebSocket. The backend replies with `hello` (protocol version, `BackendCapabilities`, device serial, firmware version, clock epoch).
2. On version mismatch the provider fails with a clear error. The UI shows *disconnected*.
3. When the socket drops, `status.connection = "link-lost"`. The UI marks all readings **stale**: stale banner, dimmed metrics, frozen plots. The provider reconnects with exponential back-off (0.5 s → 8 s) and re-sends the last applied configuration and subscriptions after `hello`.
4. A USB loss on the backend side is reported as `link-lost` in `status` (backend still connected). It is shown the same way.
5. After USB recovers, the device drains its PSRAM backlog. The backend forwards backlog data with flag bit1 so the UI can show catch-up (the live view lags, then converges).

---

## 9. Backpressure

* Device: SRAM ping-pong → **PSRAM is backlog only** (32 MB ≈ 2.5 s at 12.8 MB/s) → loss when full.
* Backend: bounded queues between the USB reader, decoder, DSP/recorder and WebSocket writer. When the WebSocket client is slow, the backend **drops display data first** (it may lower the display decimation rate or skip waveform batches, marking gaps). It never stalls USB reading or full-resolution recording because of a slow UI.
* WebSocket: watch `bufferedAmount` on the server side. Above a threshold (e.g. 8 MB), skip low-priority streams (waveform display, Ethernet captures) and keep control, status and events flowing.
* Frontend: ingestion is O(batch) into fixed-size TypedArray rings, and rendering is pulled at the plot rate, so a burst cannot grow memory without bound. All history buffers are bounded (`lib/config/hardware.ts`).

---

## 10. Error handling

| Situation | Backend behaviour | Frontend behaviour |
|---|---|---|
| Invalid command / config | `ok:false`, `error.code = "VALIDATION"`, message | toast + field errors; config not applied |
| Command not allowed in state | `error.code = "STATE"` (e.g. TX in passive mode, start while latched) | toast with reason |
| Device not present | `status.connection = "disconnected"` | empty states with guidance |
| Decode/CRC error | count in diagnostics, `DATA_LOSS` event | counters, events, gap in plot |
| Internal backend error | `events` with `severity:"critical"`, `source:"backend"` | active-fault panel |

---

## 11. Type definitions

The authoritative TypeScript definitions are in `types/daq.ts`: `DeviceConfig`, `DeviceStatus`, `AcquisitionState`, `WaveformBatch`, `HighResWindow`, `ThermistorScan`, `ThermalBatch`, `CalibrationRecord`, `CanFrame`, `CanBusConfig`, `CanBusStats`, `CanTransmitRequest`, `CanNodeHealth`, `EthernetConfig`, `EthernetPacket`, `EthernetStats`, `AuxPinConfig`, `AuxEdgeBatch`, `Diagnostics`, `PipelineStage`, `DaqEvent`, `TriggerConfig`, `FilterConfig`, `RecordingSession`, `RecordingChunk`, `ScenarioInfo`, `BackendCapabilities`, `MetricsSnapshot`. The C++ side should mirror these, e.g. in a shared schema (FlatBuffers or a hand-written header plus JSON (de)serialisers) to keep the two in sync.
