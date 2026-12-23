/**
 * CAN / CAN FD helpers: DLC mapping, identifier validation, frame timing.
 * References: ISO 11898-1:2015.
 */

export const FD_LENGTHS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 12, 16, 20, 24, 32, 48, 64] as const;

export const MAX_STD_ID = 0x7ff;
export const MAX_EXT_ID = 0x1fffffff;

/** DLC (0..15) → payload byte count. Classical CAN caps at 8 bytes. */
export function dlcToLength(dlc: number, fd: boolean): number {
  if (!Number.isInteger(dlc) || dlc < 0 || dlc > 15) throw new Error(`Invalid DLC ${dlc}`);
  return fd ? FD_LENGTHS[dlc] : Math.min(dlc, 8);
}

/** Payload length → DLC. Throws if the length is not a legal frame length. */
export function lengthToDlc(len: number, fd: boolean): number {
  if (!fd) {
    if (!Number.isInteger(len) || len < 0 || len > 8) throw new Error(`Classical CAN payload must be 0–8 bytes (got ${len}).`);
    return len;
  }
  const idx = FD_LENGTHS.indexOf(len as (typeof FD_LENGTHS)[number]);
  if (idx < 0) throw new Error(`CAN FD payload length ${len} is not legal; allowed: ${FD_LENGTHS.join(", ")}.`);
  return idx;
}

export function isLegalPayloadLength(len: number, fd: boolean): boolean {
  if (!fd) return Number.isInteger(len) && len >= 0 && len <= 8;
  return (FD_LENGTHS as readonly number[]).includes(len);
}

export interface CanValidationInput {
  id: number;
  extended: boolean;
  fd: boolean;
  brs: boolean;
  data: Uint8Array;
}

export function validateCanFrame(f: CanValidationInput): string[] {
  const errs: string[] = [];
  if (!Number.isInteger(f.id) || f.id < 0) errs.push("Identifier must be a non-negative integer.");
  else if (!f.extended && f.id > MAX_STD_ID) errs.push(`Standard (11-bit) identifier must be ≤ 0x7FF (got 0x${f.id.toString(16).toUpperCase()}).`);
  else if (f.extended && f.id > MAX_EXT_ID) errs.push(`Extended (29-bit) identifier must be ≤ 0x1FFFFFFF.`);
  if (!isLegalPayloadLength(f.data.length, f.fd)) {
    errs.push(
      f.fd
        ? `CAN FD payload length ${f.data.length} is not legal (allowed ${FD_LENGTHS.join(", ")}).`
        : `Classical CAN payload must be 0–8 bytes (got ${f.data.length}).`,
    );
  }
  if (f.brs && !f.fd) errs.push("Bit-rate switching (BRS) is only valid for CAN FD frames.");
  return errs;
}

/** Parse "DE AD BE EF" / "deadbeef" / "de,ad" → bytes. Returns null on syntax error. */
export function parseHexPayload(text: string): Uint8Array | null {
  const clean = text.replace(/0x/gi, "").replace(/[\s,:;-]/g, "");
  if (clean.length === 0) return new Uint8Array(0);
  if (!/^[0-9a-fA-F]+$/.test(clean) || clean.length % 2 !== 0) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function formatHex(bytes: Uint8Array, sep = " "): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += (i ? sep : "") + bytes[i].toString(16).padStart(2, "0").toUpperCase();
  return s;
}

export function formatCanId(id: number, extended: boolean): string {
  return "0x" + id.toString(16).toUpperCase().padStart(extended ? 8 : 3, "0");
}

/**
 * Estimated frame duration on the wire, including worst-case-ish bit stuffing
 * (≈ +10 % of stuffable bits). Arbitration-phase bits run at `nominalBps`,
 * data-phase bits at `dataBps` when BRS is set.
 */
export function frameDurationUs(opts: { extended: boolean; fd: boolean; brs: boolean; length: number; nominalBps: number; dataBps: number }): number {
  const { extended, fd, brs, length, nominalBps, dataBps } = opts;
  if (!fd) {
    const bits = (extended ? 67 : 47) + 8 * length; // incl. SOF..EOF + IFS (approx)
    return ((bits * 1.1) / nominalBps) * 1e6;
  }
  const arbBits = (extended ? 32 : 13) + 3 + 10; // SOF+ID+ctrl bits before BRS + ACK/EOF/IFS
  const crcBits = length > 16 ? 26 : 22;
  const dataBits = 4 + 1 + 8 * length + crcBits + 4; // DLC, ESI, payload, CRC + stuff count
  const dataRate = brs ? dataBps : nominalBps;
  return ((arbBits * 1.1) / nominalBps + (dataBits * 1.1) / dataRate) * 1e6;
}
