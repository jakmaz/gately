export const BUS_MIN_BITS = 2;
export const BUS_MAX_BITS = 8;
export const DEFAULT_BUS_BITS = 4;

export function clampBits(bits: number | undefined): number {
  if (bits === undefined || !Number.isFinite(bits)) return DEFAULT_BUS_BITS;
  return Math.min(BUS_MAX_BITS, Math.max(BUS_MIN_BITS, Math.round(bits)));
}

/** Bits of a bus value, most significant first. */
export function valueToBits(value: number, bits: number): boolean[] {
  return Array.from({ length: bits }, (_, index) => Math.floor(value / 2 ** (bits - 1 - index)) % 2 === 1);
}

/** Unsigned integer for bits listed most significant first. */
export function bitsToValue(bits: boolean[]): number {
  return bits.reduce((value, bit) => value * 2 + Number(bit), 0);
}
