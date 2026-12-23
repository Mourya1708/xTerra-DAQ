/**
 * Fixed-capacity Float32 ring buffer addressed by ABSOLUTE sample index.
 *
 * The writer appends contiguous blocks; readers request any absolute range
 * that is still resident. Memory is allocated once and never grows.
 */
export class Float32Ring {
  readonly capacity: number;
  private readonly data: Float32Array;
  private readonly mask: number;
  /** Absolute index of the next sample to be written. */
  private end = 0;

  constructor(capacityPow2: number) {
    if (capacityPow2 <= 0 || (capacityPow2 & (capacityPow2 - 1)) !== 0) {
      throw new Error("Ring capacity must be a positive power of two");
    }
    this.capacity = capacityPow2;
    this.mask = capacityPow2 - 1;
    this.data = new Float32Array(capacityPow2);
  }

  /** Absolute index one past the newest sample. */
  get endIndex(): number {
    return this.end;
  }

  /** Absolute index of the oldest resident sample. */
  get startIndex(): number {
    return Math.max(0, this.end - this.capacity);
  }

  get length(): number {
    return this.end - this.startIndex;
  }

  /** Reset the buffer so that the next write lands at absolute index `next`. */
  reset(next = 0): void {
    this.end = next;
  }

  push(values: ArrayLike<number>): void {
    const n = values.length;
    if (n >= this.capacity) {
      // Only the newest `capacity` samples survive.
      const offset = n - this.capacity;
      for (let i = 0; i < this.capacity; i++) this.data[(this.end + offset + i) & this.mask] = values[offset + i];
      this.end += n;
      return;
    }
    const startPos = this.end & this.mask;
    const firstPart = Math.min(n, this.capacity - startPos);
    if (values instanceof Float32Array) {
      this.data.set(values.subarray(0, firstPart), startPos);
      if (firstPart < n) this.data.set(values.subarray(firstPart), 0);
    } else {
      for (let i = 0; i < n; i++) this.data[(this.end + i) & this.mask] = values[i];
    }
    this.end += n;
  }

  /** Value at absolute index (NaN if not resident). */
  at(absIndex: number): number {
    if (absIndex < this.startIndex || absIndex >= this.end) return Number.NaN;
    return this.data[absIndex & this.mask];
  }

  /**
   * Copy absolute range [from, to) into `out` (allocated if absent).
   * The range is clamped to resident data; returns the actual start index
   * and the filled view.
   */
  read(from: number, to: number, out?: Float32Array): { start: number; values: Float32Array } {
    const s = Math.max(Math.floor(from), this.startIndex);
    const e = Math.min(Math.ceil(to), this.end);
    const n = Math.max(0, e - s);
    const dst = out && out.length >= n ? out.subarray(0, n) : new Float32Array(n);
    if (n === 0) return { start: s, values: dst };
    const sp = s & this.mask;
    const first = Math.min(n, this.capacity - sp);
    dst.set(this.data.subarray(sp, sp + first), 0);
    if (first < n) dst.set(this.data.subarray(0, n - first), first);
    return { start: s, values: dst };
  }
}

/** Generic bounded FIFO for objects (frames, packets, events). */
export class BoundedQueue<T> {
  private items: T[] = [];
  constructor(readonly capacity: number) {}

  push(item: T): void {
    this.items.push(item);
    if (this.items.length > this.capacity * 1.25) {
      // Amortised trim keeps pushes O(1) on average.
      this.items = this.items.slice(this.items.length - this.capacity);
    }
  }

  pushMany(list: readonly T[]): void {
    for (const it of list) this.push(it);
  }

  toArray(): T[] {
    if (this.items.length > this.capacity) this.items = this.items.slice(this.items.length - this.capacity);
    return this.items;
  }

  get size(): number {
    return Math.min(this.items.length, this.capacity);
  }

  clear(): void {
    this.items = [];
  }
}
