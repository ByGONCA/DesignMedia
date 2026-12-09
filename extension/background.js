const API_BASE = 'http://127.0.0.1:3847';

async function apiFetch(endpoint, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 45000);
  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: data.error || `HTTP ${res.status}`, data };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      offline: true,
      error: err?.name === 'AbortError' ? 'Request timed out' : 'DesignMedia app is not running on 127.0.0.1:3847',
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshBadge() {
  const res = await apiFetch('/api/x-bookmarks/status?ext=1', { timeoutMs: 2500 });
  if (!res.ok) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  const reviewCount = Number(res.data?.inboxReviewCount || 0);
  if (reviewCount > 0) {
    chrome.action.setBadgeText({ text: reviewCount > 99 ? '99+' : String(reviewCount) });
    chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  refreshBadge();
});

chrome.runtime.onStartup.addListener(() => {
  refreshBadge();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'DM_GET_STATUS') {
    apiFetch('/api/x-bookmarks/status?ext=1', { timeoutMs: 3000 }).then((res) => {
      if (res.ok) refreshBadge();
      sendResponse(res);
    });
    return true;
  }

  if (message.type === 'DM_QUICK_SAVE') {
    chrome.storage.local.get(['defaultCollectionId'], async (stored) => {
      const collectionId = message.collectionId ?? stored.defaultCollectionId ?? '';
      const res = await apiFetch('/api/x-bookmarks/quick-save', {
        method: 'POST',
        timeoutMs: 30000,
        body: {
          bookmark: message.bookmark,
          destination: message.destination || 'auto',
          collectionId,
        },
      });
      sendResponse(res);
    });
    return true;
  }

  if (message.type === 'DM_SAVE_VISUAL') {
    chrome.storage.local.get(['defaultCollectionId'], async (stored) => {
      const collectionId = message.collectionId ?? stored.defaultCollectionId ?? '';
      const res = await apiFetch('/api/extension/save-visual', {
        method: 'POST',
        timeoutMs: 30000,
        body: {
          ...(message.payload || {}),
          collectionId,
        },
      });
      sendResponse(res);
    });
    return true;
  }

  if (message.type === 'DM_IMPORT_PINS') {
    chrome.storage.local.get(['defaultCollectionId'], async (stored) => {
      const collectionId = message.collectionId ?? stored.defaultCollectionId ?? '';
      const res = await apiFetch('/api/extension/import-pins', {
        method: 'POST',
        timeoutMs: 180000,
        body: {
          pins: message.pins || [],
          boardName: message.boardName || '',
          collectionId,
        },
      });
      sendResponse(res);
    });
    return true;
  }

  if (message.type === 'DM_INGEST_BOOKMARKS') {
    apiFetch('/api/x-bookmarks/ingest', {
      method: 'POST',
      timeoutMs: 180000,
      body: {
        bookmarks: message.bookmarks || [],
        source: 'extension',
        forceReprocess: Boolean(message.forceReprocess),
      },
    }).then((res) => {
      refreshBadge();
      sendResponse(res);
    });
    return true;
  }

  if (message.type === 'DM_OPEN_APP') {
    chrome.tabs.create({ url: API_BASE });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
