/**
 * A bounded least-recently-used cache with a total byte budget.
 * Used for process-wide player file and pack slice caches so switching stories or models never grows RAM unbounded.
 */
export class ByteLruCache<V> {
  private readonly entries = new Map<string, { value: V; bytes: number }>();
  private currentBytes = 0;

  constructor(
    private readonly maxBytes: number,
    private readonly maxEntries = Number.POSITIVE_INFINITY,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get bytes(): number {
    return this.currentBytes;
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  peek(key: string): V | undefined {
    return this.entries.get(key)?.value;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  set(key: string, value: V, bytes: number): boolean {
    const weight = Number.isFinite(bytes) && bytes > 0 ? Math.ceil(bytes) : 0;
    const prev = this.entries.get(key);
    if (prev) {
      this.currentBytes -= prev.bytes;
      this.entries.delete(key);
    }
    if (weight > this.maxBytes || this.maxEntries <= 0) {
      this.pruneOverflow();
      return false;
    }
    this.entries.set(key, { value, bytes: weight });
    this.currentBytes += weight;
    this.pruneOverflow();
    return true;
  }

  delete(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.entries.delete(key);
    this.currentBytes = Math.max(0, this.currentBytes - entry.bytes);
    return true;
  }

  clear(): void {
    this.entries.clear();
    this.currentBytes = 0;
  }

  /** Oldest-first iteration snapshot (does not change recency). */
  oldestFirst(): Array<[string, V]> {
    return [...this.entries].map(([key, entry]) => [key, entry.value] as [string, V]);
  }

  private pruneOverflow(): void {
    while (this.entries.size > 0
      && (this.currentBytes > this.maxBytes || this.entries.size > this.maxEntries)) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.delete(oldestKey);
    }
  }
}
