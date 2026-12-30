/**
 * fetch() wrapper used by injected.js to read Threads' own API responses.
 *
 * The page must never wait for us: the response is handed back as soon as the
 * original fetch resolves, and a clone is read in the background. Awaiting the
 * body here would hold back every request on the page until it has fully
 * downloaded, and defeat streamed responses altogether.
 */

import { toUrlString } from './requestUrl.js';

// Bodies that can't contain the JSON we look for. Cloning one would buffer the
// whole file a second time for nothing. Everything else is read, because
// Threads doesn't reliably label its JSON as JSON.
const SKIPPED_CONTENT_TYPES = /^\s*(?:(?:image|video|audio|font)\/|text\/(?:css|event-stream)|application\/wasm)/i;

/**
 * @param {string} url - Request URL ('' if unknown)
 * @param {Response} response
 * @returns {boolean} Whether the body is worth reading
 */
export function shouldReadResponse(url, response) {
  if (!url || !response.body) return false;
  return !SKIPPED_CONTENT_TYPES.test(response.headers.get('content-type') || '');
}

/**
 * @param {Function} originalFetch
 * @param {Object} handlers - Errors thrown by either are swallowed, so they
 *   can't break the page's request
 * @param {(url: string, options: Object) => *} handlers.onRequest - Called
 *   before the request goes out; its return value is passed to onResponseText
 * @param {(url: string, text: string, context: *) => void} handlers.onResponseText -
 *   Called once the whole body has arrived
 * @returns {Function} Drop-in replacement for fetch
 */
export function wrapFetch(originalFetch, { onRequest, onResponseText }) {
  return async function(...args) {
    const url = toUrlString(args[0]); // always a string ('' if unknown)
    let context;
    try {
      context = onRequest(url, args[1] || {});
    } catch (e) {
      console.error('[Threads Extractor] Error inspecting request:', e);
    }

    const response = await originalFetch.apply(this, args);

    try {
      if (shouldReadResponse(url, response)) {
        // Clone before returning: once the page starts reading, it's too late
        response.clone().text()
          .then((text) => onResponseText(url, text, context))
          .catch(() => { /* request aborted, or not a response we understand */ });
      }
    } catch (e) { /* not cloneable */ }

    return response;
  };
}
