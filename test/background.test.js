import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Storage that, like the real one, takes a moment and hands out copies
function createStorage(initial = {}) {
  const data = structuredClone(initial);
  const delay = () => new Promise((resolve) => setTimeout(resolve, 1));
  return {
    data,
    get: vi.fn(async (keys) => {
      await delay();
      return structuredClone(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])));
    }),
    set: vi.fn(async (items) => {
      const copy = structuredClone(items);
      await delay();
      Object.assign(data, copy);
    })
  };
}

describe('background cache writes', () => {
  let storage;
  let send;
  let startup;

  async function load(initial) {
    storage = createStorage(initial);
    globalThis.chrome = {
      storage: { local: storage },
      runtime: {
        onMessage: { addListener: (fn) => { send = (message) => fn(message, {}, () => {}); } },
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: (fn) => { startup = fn; } }
      }
    };
    vi.resetModules();
    await import('../src/background.js');
  }

  const saveProfile = (username, extra) =>
    send({ type: 'PROFILE_INFO_EXTRACTED', data: { username, location: 'Taiwan', ...extra } });
  const settle = () => vi.advanceTimersByTimeAsync(100);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete globalThis.chrome;
  });

  it('keeps every profile when saves overlap', async () => {
    await load();
    saveProfile('a');
    saveProfile('b');
    await vi.advanceTimersByTimeAsync(1); // the first write is now in progress
    saveProfile('c');
    await settle();
    expect(Object.keys(storage.data.profileCache).sort()).toEqual(['a', 'b', 'c']);
  });

  it('writes a burst of profiles in one go', async () => {
    await load();
    for (let i = 0; i < 20; i++) saveProfile(`user${i}`);
    await settle();
    expect(Object.keys(storage.data.profileCache)).toHaveLength(20);
    expect(storage.set).toHaveBeenCalledTimes(1);
  });

  it('keeps every user ID when saves overlap, and the first ID per user', async () => {
    await load();
    send({ type: 'STORE_USER_IDS', data: { a: '1' } });
    send({ type: 'STORE_USER_IDS', data: { a: '9', b: '2' } });
    await settle();
    expect(storage.data.userIdCache).toMatchObject({ a: { userId: '1' }, b: { userId: '2' } });
  });

  it('does not lose a profile saved during the startup cleanup', async () => {
    await load({ profileCache: { old: { username: 'old', location: 'Japan', timestamp: 0 } } });
    startup();
    saveProfile('new');
    await settle();
    expect(Object.keys(storage.data.profileCache)).toEqual(['new']);
  });

  it('keeps a given timestamp and sets a missing one', async () => {
    await load();
    saveProfile('kept', { timestamp: 5 });
    saveProfile('fresh');
    await settle();
    expect(storage.data.profileCache.kept.timestamp).toBe(5);
    expect(storage.data.profileCache.fresh.timestamp).toBeGreaterThan(5);
  });

  it('carries on after a failed write or a bad update', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await load();
    storage.set.mockRejectedValueOnce(new Error('quota'));
    saveProfile('lost');
    await settle();
    send({ type: 'STORE_USER_IDS', data: null });
    send({ type: 'STORE_USER_IDS', data: { a: '1' } });
    saveProfile('ok');
    await settle();
    expect(error).toHaveBeenCalledTimes(2);
    expect(Object.keys(storage.data.profileCache)).toEqual(['ok']);
    expect(storage.data.userIdCache.a.userId).toBe('1');
  });
});
