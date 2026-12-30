import { describe, it, expect, vi } from 'vitest';
import { wrapFetch, shouldReadResponse } from '../src/lib/fetchInterceptor.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const respond = (body, type = 'application/json') =>
  new Response(body, { headers: { 'content-type': type } });

function setup(response, handlers = {}) {
  const originalFetch = vi.fn(async () => response);
  const onRequest = vi.fn(() => 'context');
  const onResponseText = vi.fn();
  const fetch = wrapFetch(originalFetch, { onRequest, onResponseText, ...handlers });
  return { fetch, originalFetch, onRequest, onResponseText };
}

describe('wrapFetch', () => {
  it('returns the response before its body has arrived', async () => {
    let controller;
    const body = new ReadableStream({ start(c) { controller = c; } });
    const { fetch, onResponseText } = setup(respond(body));

    // Would never resolve if the wrapper waited for the body
    const response = await fetch('/graphql/query');
    expect(onResponseText).not.toHaveBeenCalled();

    controller.enqueue(new TextEncoder().encode('{"a":1}'));
    controller.close();
    expect(await response.json()).toEqual({ a: 1 }); // still readable by the page
    await tick();
    expect(onResponseText).toHaveBeenCalledExactlyOnceWith('/graphql/query', '{"a":1}', 'context');
  });

  it('passes the arguments through and rejects like the original', async () => {
    const { fetch, originalFetch, onRequest } = setup(respond('{}'));
    const options = { method: 'POST' };
    await fetch('/x', options);
    expect(originalFetch).toHaveBeenCalledWith('/x', options);
    expect(onRequest).toHaveBeenCalledWith('/x', options);

    originalFetch.mockRejectedValueOnce(new TypeError('offline'));
    await expect(fetch('/x')).rejects.toThrow('offline');
  });

  it('keeps the request working when a handler throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = () => { throw new Error('boom'); };
    const { fetch } = setup(respond('{"ok":true}'), { onRequest: boom, onResponseText: boom });
    expect(await (await fetch('/x')).json()).toEqual({ ok: true });
    await tick();
    error.mockRestore();
  });

  it('does not clone media', async () => {
    const response = respond('binary', 'video/mp4');
    const clone = vi.spyOn(response, 'clone');
    const { fetch, onResponseText } = setup(response);
    await fetch('https://cdn/video.mp4');
    await tick();
    expect(clone).not.toHaveBeenCalled();
    expect(onResponseText).not.toHaveBeenCalled();
  });
});

describe('shouldReadResponse', () => {
  it.each(['application/json', 'text/html; charset=utf-8', 'application/x-javascript', 'text/plain'])(
    'reads %s', (type) => expect(shouldReadResponse('/x', respond('{}', type))).toBe(true));

  it.each(['image/png', 'video/mp4', 'audio/mpeg', 'font/woff2', 'text/css', 'text/event-stream', 'application/wasm'])(
    'skips %s', (type) => expect(shouldReadResponse('/x', respond('x', type))).toBe(false));

  it('skips unknown URLs and empty bodies', () => {
    expect(shouldReadResponse('', respond('{}'))).toBe(false);
    expect(shouldReadResponse('/x', new Response(null, { status: 204 }))).toBe(false);
  });
});
