// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

vi.mock('country-flag-emoji-polyfill', () => ({ polyfillCountryFlagEmojis: vi.fn() }));

// Loads the real content script against a minimal post, with this file playing
// the part of injected.js
describe('content.js when rate limited', () => {
  const stored = {};
  let fetchResult;
  let button;

  beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.IntersectionObserver = class { observe() {} unobserve() {} };
    globalThis.chrome = {
      i18n: { getMessage: () => '' },
      runtime: {
        getURL: (path) => path,
        sendMessage: vi.fn(async () => ({})),
        onMessage: { addListener: () => {} }
      },
      storage: {
        local: { get: async () => ({}), set: async (items) => { Object.assign(stored, items); } },
        onChanged: { addListener: () => {} }
      }
    };

    window.addEventListener('message', ({ data }) => {
      const reply = (message) => window.postMessage({ ...message, requestId: data.requestId }, '*');
      if (data.type === 'threads-userid-request') reply({ type: 'threads-userid-response', userId: '1' });
      if (data.type === 'threads-fetch-request') reply({ type: 'threads-fetch-response', result: fetchResult });
    });

    document.body.innerHTML = `
      <div data-pressable-container="true">
        <a href="/@alice">alice</a>
        <div><span><a href="/@alice/post/1"><time>1h</time></a></span></div>
      </div>`;
    await import('../src/content.js');
    button = await vi.waitFor(() => {
      const btn = document.querySelector('.threads-fetch-btn');
      expect(btn).not.toBeNull();
      return btn;
    }, 3000);
  });

  async function click(result) {
    fetchResult = result;
    button.click();
    expect(button.disabled).toBe(true);
    await vi.waitFor(() => expect(button.disabled).toBe(false));
  }

  it('makes a clicked button clickable again', async () => {
    await click({ _rateLimited: true });
    expect(button.textContent).toBe('⏸');

    await click(null); // the retry really goes out
    expect(button.textContent).toBe('🔄');
  });

  it('stores when the cooldown ends', () => {
    const before = Date.now();
    window.dispatchEvent(new CustomEvent('threads-rate-limited'));
    expect(stored.rateLimitedUntil).toBeGreaterThanOrEqual(before + 60 * 60 * 1000);
  });
});
