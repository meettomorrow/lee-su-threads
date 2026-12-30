/**
 * Rate-limit cooldown shared by all Threads tabs and the popup.
 *
 * The end time is kept in storage (`rateLimitedUntil`), so a reload or a new
 * tab doesn't start querying again in the middle of a cooldown.
 */

// Cross-browser compatibility
const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

const STORAGE_KEY = 'rateLimitedUntil';

/**
 * Keep `state.rateLimitedUntil` in sync with storage.
 * @param {Object} options
 * @param {Object} options.state - Shared content-script state
 * @param {number} options.cooldownMs
 * @param {() => void} options.onCooldownEnd - Restart whatever the cooldown stopped
 * @returns {{ start: () => void }} `start` begins a cooldown now
 */
export function createRateLimit({ state, cooldownMs, onCooldownEnd }) {
  let timer = null;

  function apply(until) {
    state.rateLimitedUntil = until;
    clearTimeout(timer);
    const waitMs = until - Date.now();
    // Slightly late, so the queues' own Date.now() checks have passed too
    if (waitMs > 0) timer = setTimeout(onCooldownEnd, waitMs + 100);
  }

  browserAPI.storage.local.get([STORAGE_KEY]).then((result) => {
    // A cooldown started in this tab while loading wins
    apply(Math.max(state.rateLimitedUntil, result[STORAGE_KEY] || 0));
  });

  // Another tab was rate limited
  browserAPI.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) {
      apply(changes[STORAGE_KEY].newValue || 0);
    }
  });

  return {
    start() {
      const until = Date.now() + cooldownMs;
      apply(until);
      browserAPI.storage.local.set({ [STORAGE_KEY]: until });
    }
  };
}
