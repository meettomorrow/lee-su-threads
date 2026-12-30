import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.hoisted(() => {
  globalThis.chrome = { i18n: { getMessage: () => '' } };
});
vi.mock('../src/lib/postUI.js', () => ({ displayProfileInfo: vi.fn(), autoFetchProfile: vi.fn() }));
vi.mock('../src/lib/friendshipsUI.js', () => ({ createLocationBadge: vi.fn() }));
vi.mock('../src/lib/profileFetcher.js', async (importOriginal) => ({
  ...await importOriginal(),
  fetchProfileByUserId: vi.fn()
}));

import { autoFetchProfile } from '../src/lib/postUI.js';
import { createLocationBadge } from '../src/lib/friendshipsUI.js';
import { fetchProfileByUserId } from '../src/lib/profileFetcher.js';
import { processFetchQueue, processFollowersFetchQueue } from '../src/lib/queueManager.js';

const DELAY = 800;

const makeButton = () => {
  const btn = {
    style: {}, parentElement: { replaceChild: vi.fn() },
    getAttribute: () => '1', setAttribute: vi.fn()
  };
  return btn;
};

describe('fetch queues', () => {
  let state;
  let cache;
  let queue;

  const feed = () => processFetchQueue(queue, state, cache, DELAY);
  const followers = () => processFollowersFetchQueue(queue, state, cache, DELAY);
  const add = (username, btn = makeButton()) => { queue.push({ username, btn }); return btn; };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    autoFetchProfile.mockReset().mockResolvedValue();
    createLocationBadge.mockReset().mockResolvedValue({});
    fetchProfileByUserId.mockReset().mockImplementation(async () => ({ username: 'x', location: 'Taiwan' }));
    state = {
      autoQueryEnabled: true, autoQueryFollowersEnabled: true, rateLimitedUntil: 0,
      isUserLoggedIn: true, isFetching: false, isFetchingFollowers: false
    };
    cache = new Map();
    queue = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('getting stuck', () => {
    it('survives a followers row removed while its profile is fetched', async () => {
      const gone = add('gone');
      createLocationBadge.mockImplementationOnce(async () => { gone.parentElement = null; return {}; });
      const next = add('next');

      const done = followers();
      await vi.advanceTimersByTimeAsync(DELAY * 2);
      await done;

      expect(next.parentElement.replaceChild).toHaveBeenCalledTimes(1);
      expect(state.isFetchingFollowers).toBe(false);
    });

    it('survives a cached followers row removed while its badge is built', async () => {
      const gone = add('gone');
      cache.set('gone', { username: 'gone', location: 'Taiwan' });
      createLocationBadge.mockImplementationOnce(async () => { gone.parentElement = null; return {}; });
      await followers();
      expect(state.isFetchingFollowers).toBe(false);
    });

    it('is not left busy by an unexpected error', async () => {
      add('a');
      fetchProfileByUserId.mockRejectedValueOnce(new Error('boom'));
      await expect(followers()).rejects.toThrow('boom');
      expect(state.isFetchingFollowers).toBe(false);

      queue.length = 0;
      add('b');
      autoFetchProfile.mockRejectedValueOnce(new Error('boom'));
      await expect(feed()).rejects.toThrow('boom');
      expect(state.isFetching).toBe(false);
    });
  });

  describe.each([
    ['feed', feed, () => autoFetchProfile],
    ['followers', followers, () => fetchProfileByUserId]
  ])('%s pacing', (_name, run, request) => {
    it('waits even when the queue was empty in between', async () => {
      add('a');
      await run();
      expect(request()).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(100);
      add('b');
      run();
      await vi.advanceTimersByTimeAsync(DELAY - 101);
      expect(request()).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(request()).toHaveBeenCalledTimes(2);
    });

    it('does not wait when the last request was long ago', async () => {
      add('a');
      await run();
      await vi.advanceTimersByTimeAsync(DELAY);
      add('b');
      await run();
      expect(request()).toHaveBeenCalledTimes(2);
    });

    it('stops when rate limited during the wait', async () => {
      add('a');
      add('b');
      const done = run();
      await vi.advanceTimersByTimeAsync(1);
      state.rateLimitedUntil = Date.now() + 60_000;
      await vi.advanceTimersByTimeAsync(DELAY);
      await done;
      expect(request()).toHaveBeenCalledTimes(1);
      expect(queue).toHaveLength(1);
    });
  });
});
