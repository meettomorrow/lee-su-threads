// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

// Loads the real page script, to check how its fetch wrapper is wired up
describe('injected.js fetch interception', () => {
  let respondWith;

  beforeAll(async () => {
    for (const method of ['log', 'warn', 'group', 'groupEnd']) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
    window.fetch = vi.fn(async () => respondWith);
    await import('../src/injected.js');
  });

  it('hands the response to the page first, then learns user IDs from it', async () => {
    let controller;
    respondWith = new Response(new ReadableStream({ start(c) { controller = c; } }));

    const response = await window.fetch('/graphql/query');
    expect(window.__threadsUserIdMap.size).toBe(0);

    const json = '{"data":{"user":{"pk":"123","username":"alice"}}}';
    controller.enqueue(new TextEncoder().encode(`for (;;);${json}`));
    controller.close();

    expect(await response.text()).toBe(`for (;;);${json}`);
    await vi.waitFor(() => expect(window.__threadsUserIdMap.get('alice')).toBe('123'));
  });

  it('still recognizes a followers list by its friendly name', async () => {
    const lists = [];
    window.addEventListener('threads-friendships-list-loaded', (e) => lists.push(e.detail.users));
    respondWith = new Response(JSON.stringify({
      data: { user: { followers: { edges: [{ node: { pk: '7', username: 'bob', full_name: 'Bob' } }] } } }
    }));

    await window.fetch('/api/graphql', {
      headers: { 'X-FB-Friendly-Name': 'BarcelonaFriendshipsFollowersTabQuery' }
    });

    await vi.waitFor(() => expect(lists).toEqual([[{ pk: '7', username: 'bob', full_name: 'Bob' }]]));
  });
});
