/**
 * Serialized updates to one object kept under a single storage key.
 *
 * storage.local has no transactions, so two overlapping get-modify-set cycles
 * on the same key lose one of the changes. Every write to a cache must go
 * through its updater. Updates that arrive while a write is in progress are
 * applied together in the next one, which also saves rewriting the whole cache
 * once per profile.
 *
 * @param {Object} storageArea - e.g. browserAPI.storage.local
 * @param {string} key - Storage key holding the object
 * @returns {{ update: (mutate: (cache: Object) => Object|void) => Promise<void> }}
 *   `mutate` edits the cache in place or returns a replacement. The promise
 *   resolves once the change was written (or failed and was logged).
 */
export function createCacheUpdater(storageArea, key) {
  let pending = [];
  let draining = null;

  async function drain() {
    await null; // let updates from the same tick join the first batch
    while (pending.length > 0) {
      const batch = pending;
      pending = [];
      try {
        const result = await storageArea.get([key]);
        let cache = result[key] || {};
        for (const mutate of batch) {
          try {
            cache = mutate(cache) || cache;
          } catch (e) { // must not take the rest of the batch down with it
            console.error(`[Threads Extractor] Bad update to ${key}:`, e);
          }
        }
        await storageArea.set({ [key]: cache });
      } catch (e) {
        console.error(`[Threads Extractor] Failed to update ${key}:`, e);
      }
    }
    draining = null;
  }

  return {
    update(mutate) {
      pending.push(mutate);
      draining ??= drain();
      return draining;
    }
  };
}
