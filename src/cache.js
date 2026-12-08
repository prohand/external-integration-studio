// -----------------------------------------------------------------------------
// In-memory cache with a TTL. Concurrent callers share the same pending load,
// and the last good value is kept when a refresh fails (served as "stale").
// -----------------------------------------------------------------------------

export class Cache {
  constructor(ttlMs, now = () => Date.now()) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.entries = new Map();
  }

  /**
   * Returns { value, fetchedAt, stale, error } for `key`, loading it with
   * `loader` when missing or expired.
   * `maxAgeMs`: for this call only, a value older than this is loaded again (shorter
   * than the TTL: a check right before a launch wants data of a minute, not of 15).
   */
  async get(key, loader, { force = false, maxAgeMs = Infinity } = {}) {
    const entry = this.entries.get(key);
    const fresh = entry?.value !== undefined && this.now() - entry.fetchedAt < Math.min(this.ttlMs, maxAgeMs);
    if (fresh && !force) {
      return { value: entry.value, fetchedAt: entry.fetchedAt, stale: false, error: null };
    }
    if (entry?.pending) {
      return entry.pending;
    }
    // Still this load's entry: when clear() ran meanwhile, the value loaded may be the
    // old one (read before the change): given to its callers, not stored.
    const ours = () => this.entries.get(key)?.pending === pending;
    const pending = (async () => {
      await null; // `pending` is set before the loader can end (even a loader that throws at once)
      try {
        const value = await loader();
        const fetchedAt = this.now();
        if (ours()) this.entries.set(key, { value, fetchedAt });
        return { value, fetchedAt, stale: false, error: null };
      } catch (error) {
        if (entry?.value !== undefined) {
          if (ours()) this.entries.set(key, { value: entry.value, fetchedAt: entry.fetchedAt });
          return { value: entry.value, fetchedAt: entry.fetchedAt, stale: true, error };
        }
        if (ours()) this.entries.delete(key);
        throw error;
      }
    })();
    this.entries.set(key, { ...entry, pending });
    return pending;
  }

  /** The last value of `key`, even expired ({ value, fetchedAt }), or null: no load. */
  peek(key) {
    const entry = this.entries.get(key);
    return entry?.value !== undefined ? { value: entry.value, fetchedAt: entry.fetchedAt } : null;
  }

  /** Puts a value read elsewhere (from disk after a restart), with its date. */
  put(key, value, fetchedAt) {
    this.entries.set(key, { value, fetchedAt });
  }

  /** True when `key` has a value not expired yet (no load needed). */
  fresh(key) {
    const entry = this.entries.get(key);
    return entry?.value !== undefined && this.now() - entry.fetchedAt < this.ttlMs;
  }

  clear(key) {
    if (key === undefined) this.entries.clear();
    else this.entries.delete(key);
  }

  /** Forgets every entry whose key starts with `prefix`. */
  clearPrefix(prefix) {
    for (const key of [...this.entries.keys()]) if (key.startsWith(prefix)) this.entries.delete(key);
  }
}
