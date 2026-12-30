import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const chrome = vi.hoisted(() => (globalThis.chrome = { storage: { local: {}, onChanged: {} } }));

import { createRateLimit } from '../src/lib/rateLimit.js';

const HOUR = 60 * 60 * 1000;

describe('createRateLimit', () => {
  let stored;
  let listeners;

  // Each call stands for one tab (or one page load)
  function openTab() {
    const state = { rateLimitedUntil: 0 };
    const onCooldownEnd = vi.fn();
    const rateLimit = createRateLimit({ state, cooldownMs: HOUR, onCooldownEnd });
    return { state, onCooldownEnd, ...rateLimit };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    stored = {};
    listeners = [];
    chrome.storage.onChanged.addListener = (fn) => listeners.push(fn);
    chrome.storage.local.get = async () => ({ ...stored });
    chrome.storage.local.set = async (items) => {
      Object.assign(stored, items);
      const changes = Object.fromEntries(Object.entries(items).map(([k, newValue]) => [k, { newValue }]));
      listeners.forEach((fn) => fn(changes, 'local'));
    };
  });

  afterEach(() => vi.useRealTimers());

  it('remembers the cooldown after a reload', async () => {
    openTab().start();
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);

    const reloaded = openTab();
    await vi.advanceTimersByTimeAsync(0);
    expect(reloaded.state.rateLimitedUntil - Date.now()).toBe(50 * 60 * 1000);
  });

  it('pauses tabs that are already open', () => {
    const [a, b] = [openTab(), openTab()];
    a.start();
    expect(b.state.rateLimitedUntil).toBe(Date.now() + HOUR);
  });

  it('keeps a cooldown that started before storage was read', async () => {
    const tab = openTab();
    tab.start();
    stored = { rateLimitedUntil: 0 };
    await vi.advanceTimersByTimeAsync(0);
    expect(tab.state.rateLimitedUntil).toBe(Date.now() + HOUR);
  });

  it('resumes once, after the latest cooldown ends', async () => {
    const tab = openTab();
    tab.start();
    await vi.advanceTimersByTimeAsync(HOUR / 2);
    tab.start();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(tab.onCooldownEnd).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(tab.onCooldownEnd).toHaveBeenCalledTimes(1);
  });

  it('ignores an expired cooldown', async () => {
    stored = { rateLimitedUntil: Date.now() - 1 };
    const tab = openTab();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(tab.onCooldownEnd).not.toHaveBeenCalled();
  });
});
