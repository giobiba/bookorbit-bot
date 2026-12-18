/**
 * Remembers the result of a load for `ttlMs`. Callers asking for the same key while a load is running
 * share it, and a load that fails is forgotten at once, so the next caller tries again.
 */
export class TtlCache<K, V> {
  readonly #entries = new Map<K, { value: Promise<V>; expiresAt: number }>();

  constructor(readonly ttlMs: number) {}

  get(key: K, load: () => Promise<V>): Promise<V> {
    const now = Date.now();
    const cached = this.#entries.get(key);
    if (cached && cached.expiresAt > now) return cached.value;

    // Drop expired entries on every miss, so keys that are never read again don't pile up.
    for (const [k, entry] of this.#entries) if (entry.expiresAt <= now) this.#entries.delete(k);
    const value = load();
    const entry = { value, expiresAt: now + this.ttlMs };
    this.#entries.set(key, entry);
    value.catch(() => {
      // Only drop it if a newer load hasn't replaced it meanwhile.
      if (this.#entries.get(key) === entry) this.#entries.delete(key);
    });
    return value;
  }

  /** How many entries are held, expired ones included until the next miss. */
  get size(): number {
    return this.#entries.size;
  }

  clear(): void {
    this.#entries.clear();
  }
}
