// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('country-flag-emoji-polyfill', () => ({ polyfillCountryFlagEmojis: vi.fn() }));
vi.mock('emoji-picker-element', () => ({}));

const html = readFileSync('src/popup.html', 'utf8');

describe('popup rate-limit banner', () => {
  let changeListeners;

  async function openPopup(stored) {
    changeListeners = [];
    globalThis.chrome = {
      i18n: { getMessage: () => '' },
      runtime: {
        getURL: (path) => path,
        getManifest: () => ({ version: '1.0.0' }),
        onMessage: { addListener: () => {} }
      },
      storage: {
        local: { get: async () => stored, set: async () => {} },
        onChanged: { addListener: (fn) => changeListeners.push(fn) }
      }
    };
    window.matchMedia = () => ({ matches: false, addEventListener: () => {} });
    document.documentElement.innerHTML = html.replace(/<script[\s\S]*?<\/script>/g, '');
    vi.resetModules();
    // Only this popup's own listener should run, not those of earlier tests
    const add = vi.spyOn(document, 'addEventListener');
    await import('../src/popup.js');
    const ready = add.mock.calls.find(([type]) => type === 'DOMContentLoaded')[1];
    add.mockRestore();
    document.removeEventListener('DOMContentLoaded', ready);
    ready();
    await vi.advanceTimersByTimeAsync(0);
  }

  const banner = () => document.getElementById('rateLimitBanner');
  const isShown = () => banner().classList.contains('visible');

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('counts down a stored cooldown and then disappears', async () => {
    await openPopup({ rateLimitedUntil: Date.now() + 65_000 });
    expect(isShown()).toBe(true);
    expect(banner().textContent).toContain('1:05');
    await vi.advanceTimersByTimeAsync(65_000);
    expect(isShown()).toBe(false);
  });

  it('stays hidden without a current cooldown', async () => {
    await openPopup({ rateLimitedUntil: Date.now() - 1 });
    expect(isShown()).toBe(false);
  });

  it('appears when a cooldown starts while the popup is open', async () => {
    await openPopup({});
    changeListeners.forEach((fn) => fn({ rateLimitedUntil: { newValue: Date.now() + 5000 } }, 'local'));
    expect(isShown()).toBe(true);
  });

  it('shows the saved settings and leaves them editable while rate limited', async () => {
    await openPopup({
      rateLimitedUntil: Date.now() + 65_000,
      autoQueryEnabled: false, autoQueryFollowersEnabled: true, showFlags: false
    });
    const toggle = (id) => document.getElementById(id);
    expect(toggle('autoQueryToggle').checked).toBe(false);
    expect(toggle('autoQueryFollowersToggle').checked).toBe(true);
    expect(toggle('showFlagsToggle').checked).toBe(false);
    for (const id of ['autoQueryToggle', 'autoQueryFollowersToggle', 'showFlagsToggle']) {
      expect(toggle(id).disabled).toBe(false);
    }
  });
});
