"""Packet format shared by the (simulated) firmware and the laptop software.

    offset size field
    0      2    magic 0xA55A
    2      1    type  (1 V/I block, 2 CAN frame, 3 temperature scan, 4 status, 5 time sync,
                       6 captured Ethernet frame from the robot's network)
    3      1    flags (CAN: bits 0-1 bus index, bit 2 FD, bit 3 BRS)
    4      4    sequence number (+1 per packet; a gap = lost packet)
    8      8    timestamp of first item, in master-timer ticks
    16     2    payload length
    18     n    payload
    18+n   4    CRC-32 of header + payload

The laptop-side StreamParser is the same code you would use with the real board:
only the byte source changes (simulator -> USB).
"""
from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass, field

import numpy as np

MAGIC = 0xA55A
HEADER = struct.Struct("<HBBIQH")       # 18 bytes
CRC = struct.Struct("<I")              # 4 bytes
OVERHEAD = HEADER.size + CRC.size      # 22 bytes

T_VI, T_CAN, T_TEMP, T_STATUS, T_SYNC, T_ETH = 1, 2, 3, 4, 5, 6
TYPE_NAMES = {T_VI: "vi", T_CAN: "can", T_TEMP: "temp", T_STATUS: "status", T_SYNC: "sync", T_ETH: "eth"}
MAX_PAYLOAD = 60000


# ----------------------------------------------------------------------------
#  Firmware side
# ----------------------------------------------------------------------------
class PacketWriter:
    def __init__(self):
        self.seq = 0

    def _pack(self, ptype: int, flags: int, t_ticks: int, payload: bytes) -> bytes:
        head = HEADER.pack(MAGIC, ptype, flags, self.seq & 0xFFFFFFFF, int(t_ticks), len(payload))
        self.seq += 1
        body = head + payload
        return body + CRC.pack(zlib.crc32(body) & 0xFFFFFFFF)

    def vi_block(self, t_ticks: int, v_codes, i_codes, sample_bytes: int = 3) -> bytes:
        """Interleaved V/I sample pairs as signed little-endian integers of `sample_bytes`
        bytes each (3 for the 20-bit AD4630-20 in a three-byte container). The flags byte carries sample_bytes."""
        pairs = np.column_stack([v_codes, i_codes]).astype("<i4")
        if sample_bytes == 4:
            payload = pairs.tobytes()
        elif sample_bytes == 3:
            payload = pairs.reshape(-1).view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
        elif sample_bytes == 2:
            payload = pairs.astype("<i2").tobytes()
        else:
            raise ValueError("sample_bytes must be 2, 3 or 4")
        return self._pack(T_VI, sample_bytes, t_ticks, payload)

    def can_frame(self, t_ticks: int, bus: int, can_id: int, data: bytes, fd=True, brs=True) -> bytes:
        flags = (bus & 0x3) | (0x4 if fd else 0) | (0x8 if brs else 0)
        return self._pack(T_CAN, flags, t_ticks, struct.pack("<IB", can_id, len(data)) + data)

    def eth_frame(self, t_ticks: int, frame: bytes, snaplen: int) -> bytes:
        """A frame captured on the robot's network: original length + first `snaplen` bytes."""
        return self._pack(T_ETH, 0, t_ticks, struct.pack("<H", len(frame)) + frame[:snaplen])

    def temp_scan(self, t_ticks, frame: bytes):
        """Wrap the exact CAN FD thermal payload for USB transport."""
        if len(frame) != 64:
            raise ValueError("Expected one 64-byte thermal frame")
        return self._pack(T_TEMP, 0, t_ticks, bytes(frame))

    def status(self, t_ticks: int, ring_fill: int, dropped_vi: int, dropped_can: int) -> bytes:
        return self._pack(T_STATUS, 0, t_ticks, struct.pack("<III", ring_fill, dropped_vi, dropped_can))


def packet_size(payload_bytes: int) -> int:
    return OVERHEAD + payload_bytes


# ----------------------------------------------------------------------------
#  Laptop side
# ----------------------------------------------------------------------------
@dataclass
class Packet:
    ptype: int
    flags: int
    seq: int
    t_ticks: int
    payload: bytes

    @property
    def kind(self) -> str:
        return TYPE_NAMES.get(self.ptype, "unknown")


@dataclass
class ParserStats:
    packets: int = 0
    crc_errors: int = 0
    seq_gaps: int = 0          # packets missing (sequence jumped forward)
    duplicates: int = 0        # same sequence number seen again
    out_of_order: int = 0      # sequence went backwards
    resync_bytes: int = 0
    by_type: dict = field(default_factory=dict)


class StreamParser:
    """Feed it bytes in any chunk size; it returns complete, checked packets."""

    def __init__(self):
        self.buf = bytearray()
        self.stats = ParserStats()
        self._last_seq = None

    def feed(self, data: bytes) -> list[Packet]:
        self.buf += data
        out = []
        while True:
            if len(self.buf) < HEADER.size:
                break
            magic, ptype, flags, seq, t, n = HEADER.unpack_from(self.buf, 0)
            if magic != MAGIC or n > MAX_PAYLOAD:
                del self.buf[0]                       # not a packet start: slide by one byte
                self.stats.resync_bytes += 1
                continue
            total = HEADER.size + n + CRC.size
            if len(self.buf) < total:
                break
            body = bytes(self.buf[:HEADER.size + n])
            (crc,) = CRC.unpack_from(self.buf, HEADER.size + n)
            if crc != (zlib.crc32(body) & 0xFFFFFFFF):
                self.stats.crc_errors += 1
                del self.buf[0]
                self.stats.resync_bytes += 1
                continue
            del self.buf[:total]
            if self._last_seq is not None:
                step = (seq - self._last_seq) & 0xFFFFFFFF
                if step == 0:                         # repeated packet: drop it
                    self.stats.duplicates += 1
                    continue
                if step >= 0x80000000:                # went backwards: late packet, drop it
                    self.stats.out_of_order += 1
                    continue
                self.stats.seq_gaps += step - 1
            self._last_seq = seq
            self.stats.packets += 1
            self.stats.by_type[TYPE_NAMES.get(ptype, "unknown")] = \
                self.stats.by_type.get(TYPE_NAMES.get(ptype, "unknown"), 0) + 1
            out.append(Packet(ptype, flags, seq, t, body[HEADER.size:]))
        return out


def decode_vi(p: Packet) -> tuple[np.ndarray, np.ndarray]:
    """Signed V and I codes from a V/I block (sample size read from the flags byte)."""
    sb = p.flags or 2
    raw = np.frombuffer(p.payload, dtype=np.uint8).reshape(-1, sb)
    if sb == 3:
        ext = np.zeros((raw.shape[0], 4), dtype=np.uint8)
        ext[:, :3] = raw
        ext[:, 3] = np.where(raw[:, 2] & 0x80, 0xFF, 0x00)      # sign-extend to 32 bits
        vals = ext.reshape(-1).view("<i4")
    else:
        vals = raw.reshape(-1).view("<i4" if sb == 4 else "<i2")
    pairs = vals.astype(np.int64).reshape(-1, 2)
    return pairs[:, 0], pairs[:, 1]


def decode_temp(p: Packet):
    return p.payload  # Thermal frame bytes in firmware wire order.


def decode_can(p: Packet) -> tuple[int, int, bytes]:
    can_id, n = struct.unpack_from("<IB", p.payload, 0)
    return p.flags & 0x3, can_id, p.payload[5:5 + n]


def decode_eth(p: Packet) -> tuple[int, bytes]:
    """Returns (original frame length, captured bytes)."""
    (orig_len,) = struct.unpack_from("<H", p.payload, 0)
    return orig_len, p.payload[2:]
