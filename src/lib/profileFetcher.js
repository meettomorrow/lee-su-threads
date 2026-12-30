/**
 * Shared utility functions for fetching profile data and user IDs
 */

// Cross-browser compatibility
const browserAPI = typeof browser !== 'undefined' ? browser : chrome;

/**
 * Fetch profile information by user ID using postMessage to injected script
 * @param {string} userId - The user ID to fetch profile for
 * @param {Object} [options]
 * @param {number} [options.timeoutMs] - Timeout in milliseconds (default: 10000, or 20000 with checkReplyOnly)
 * @param {boolean} [options.checkReplyOnly] - Also run the low-follower replier check (post context only)
 * @returns {Promise<Object|null>} Profile info object or null if failed
 */
export async function fetchProfileByUserId(userId, { timeoutMs, checkReplyOnly = false } = {}) {
  // The low-follower replier check can add up to three sequential requests
  timeoutMs ??= checkReplyOnly ? 20000 : 10000;
  const fetchRequestId = Math.random().toString(36).substring(7);

  return new Promise((resolve) => {
    const handler = (event) => {
      if (event.data?.type === 'threads-fetch-response' &&
          event.data?.requestId === fetchRequestId) {
        window.removeEventListener('message', handler);
        resolve(event.data.result);
      }
    };
    window.addEventListener('message', handler);

    window.postMessage({
      type: 'threads-fetch-request',
      requestId: fetchRequestId,
      userId: userId,
      checkReplyOnly
    }, '*');

    setTimeout(() => {
      window.removeEventListener('message', handler);
      resolve(null);
    }, timeoutMs);
  });
}

/**
 * Run the low-follower replier check for a profile already in cache
 * @param {string} username - Username (without @)
 * @param {number} timeoutMs - Timeout in milliseconds (default: 60000; checks queue one at a time)
 * @returns {Promise<Object|null>} Replier signals, or null if the user wasn't seen replying
 */
export async function checkCachedReplier(username, timeoutMs = 60000) {
  const requestId = Math.random().toString(36).substring(7);

  return new Promise((resolve) => {
    const handler = (event) => {
      if (event.data?.type === 'threads-replier-check-response' &&
          event.data?.requestId === requestId) {
        window.removeEventListener('message', handler);
        resolve(event.data.signals);
      }
    };
    window.addEventListener('message', handler);

    window.postMessage({
      type: 'threads-replier-check-request',
      requestId: requestId,
      username: username
    }, '*');

    setTimeout(() => {
      window.removeEventListener('message', handler);
      resolve(null);
    }, timeoutMs);
  });
}

/**
 * Look up user ID by username using postMessage to injected script
 * @param {string} username - The username to look up (without @)
 * @param {number} timeoutMs - Timeout in milliseconds (default: 2000)
 * @returns {Promise<string|null>} User ID or null if not found
 */
export async function getUserIdByUsername(username, timeoutMs = 2000) {
  const requestId = Math.random().toString(36).substring(7);

  return new Promise((resolve) => {
    const handler = (event) => {
      if (event.data?.type === 'threads-userid-response' &&
          event.data?.requestId === requestId) {
        window.removeEventListener('message', handler);
        resolve(event.data.userId);
      }
    };
    window.addEventListener('message', handler);

    window.postMessage({
      type: 'threads-userid-request',
      requestId: requestId,
      username: username
    }, '*');

    setTimeout(() => {
      window.removeEventListener('message', handler);
      resolve(null);
    }, timeoutMs);
  });
}

/**
 * Put a button back into a clickable state after a fetch that got no profile
 * @param {HTMLButtonElement} btn - The button element to update
 * @param {Object|null} result - What fetchProfileByUserId returned
 * @returns {boolean} Whether the fetch failed; false leaves the button untouched
 */
export function showFetchFailure(btn, result) {
  if (result && !result._rateLimited && !result._loginRequired) return false;

  if (result?._rateLimited) {
    btn.textContent = '⏸';
    btn.title = 'Rate limited. Try again later.';
  } else if (result?._loginRequired) {
    btn.textContent = '🔒';
    btn.title = browserAPI.i18n.getMessage('loginRequired') || 'Login required. Click to learn more.';
    btn.setAttribute('data-login-required', 'true');
  } else {
    btn.textContent = '🔄';
    btn.title = 'Failed to load. Click to retry.';
  }
  btn.disabled = false;
  return true;
}

/**
 * Update button with fetch result - replace with badge or show error state
 * @param {HTMLButtonElement} btn - The button element to update
 * @param {string} username - Username (without @)
 * @param {Object|null} profileInfo - Profile info object or null if failed
 * @param {Map} profileCache - Cache to store profile data
 * @param {Function} createBadgeFunc - Function to create badge element (async)
 * @returns {Promise<void>}
 */
export async function updateButtonWithFetchResult(btn, username, profileInfo, profileCache, createBadgeFunc) {
  if (showFetchFailure(btn, profileInfo)) return;

  profileCache.set(username, profileInfo);

  // Replace button with badge
  if (profileInfo.location) {
    const badge = await createBadgeFunc(profileInfo);
    // The row may have been removed (dialog closed, list re-rendered) meanwhile
    btn.parentElement?.replaceChild(badge, btn);
  } else {
    // No location data
    btn.textContent = '➖';
    btn.title = 'No location available';
    btn.disabled = true;
    btn.style.cursor = 'default';
    btn.style.opacity = '0.4';
  }
}
