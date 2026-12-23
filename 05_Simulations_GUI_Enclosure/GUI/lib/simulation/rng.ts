/** Seeded, deterministic random number generation for reproducible demos. */

/** Mulberry32 PRNG — returns a function producing uniform [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Rng {
  private next: () => number;
  constructor(seed: number) {
    this.next = mulberry32(seed);
  }
  uniform(lo = 0, hi = 1): number {
    return lo + (hi - lo) * this.next();
  }
  int(lo: number, hiInclusive: number): number {
    return Math.floor(this.uniform(lo, hiInclusive + 1));
  }
  gauss(mean = 0, sd = 1): number {
    const u1 = Math.max(this.next(), 1e-12);
    const u2 = this.next();
    return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.next() * list.length)];
  }
}

/**
 * Stateless hash noise: approximately N(0,1) as a pure function of an
 * integer index and salt, so any sample can be regenerated on demand
 * (used for backlog replay and high-resolution windows).
 */
export function hashUniform(index: number, salt: number): number {
  let h = (Math.floor(index) ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  // mix in the high part for indices > 2^32
  const hi = Math.floor(index / 4294967296);
  if (hi) h = Math.imul(h ^ hi, 0x27d4eb2d) ^ (h >>> 15);
  return (h >>> 0) / 4294967296;
}

export function hashGauss(index: number, salt: number): number {
  // Irwin–Hall with 4 terms, rescaled to unit variance.
  const s = hashUniform(index, salt) + hashUniform(index, salt + 101) + hashUniform(index, salt + 211) + hashUniform(index, salt + 307);
  return (s - 2) * Math.sqrt(3);
}
