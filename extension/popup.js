document.addEventListener('DOMContentLoaded', () => {
  const statusPill = document.getElementById('status-pill');
  const offlineCard = document.getElementById('offline-card');
  const connectedPanel = document.getElementById('connected-panel');
  const statReview = document.getElementById('stat-review');
  const statFiltered = document.getElementById('stat-filtered');
  const statProcessed = document.getElementById('stat-processed');
  const colSelect = document.getElementById('collection-select');
  const limitSelect = document.getElementById('sync-limit');
  const syncBtn = document.getElementById('sync-btn');
  const savePageBtn = document.getElementById('save-page-btn');
  const saveSiteBtn = document.getElementById('save-site-btn');
  const openAppBtn = document.getElementById('open-app-btn');
  const feedback = document.getElementById('feedback-msg');

  // Adapt primary button label if currently on Pinterest
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const url = tabs[0]?.url || '';
    if (/pinterest\./i.test(url)) {
      syncBtn.textContent = 'Import Pinterest Pins';
    }
  });

  chrome.runtime.sendMessage({ type: 'DM_GET_STATUS' }, (res) => {
    if (!res || !res.ok) {
      statusPill.textContent = 'Offline';
      statusPill.className = 'dm-pill dm-pill-offline';
      offlineCard.classList.remove('dm-hidden');
      return;
    }

    const d = res.data || {};
    statusPill.textContent = 'Connected';
    statusPill.className = 'dm-pill dm-pill-online';
    connectedPanel.classList.remove('dm-hidden');

    statReview.textContent = String(d.inboxReviewCount || 0);
    statFiltered.textContent = String(d.inboxFilteredCount || 0);
    statProcessed.textContent = String(d.processedCount || 0);

    const cols = Array.isArray(d.collections) ? d.collections : [];
    for (const c of cols) {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      colSelect.appendChild(opt);
    }

    chrome.storage.local.get(['defaultCollectionId'], (stored) => {
      colSelect.value = stored.defaultCollectionId ?? d.defaultCollectionId ?? '';
    });
  });

  colSelect.addEventListener('change', () => {
    chrome.storage.local.set({ defaultCollectionId: colSelect.value });
    feedback.textContent = 'Default collection updated.';
  });

  syncBtn.addEventListener('click', () => {
    const maxCount = Number(limitSelect.value || 60);
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const active = tabs[0];
      const url = active?.url || '';
      if (/^https:\/\/(x|twitter)\.com\/i\/bookmarks/i.test(url) || /pinterest\./i.test(url)) {
        chrome.tabs.sendMessage(active.id, { type: 'DM_START_PAGE_SYNC', maxCount }, (resp) => {
          if (chrome.runtime.lastError || !resp?.ok) {
            feedback.textContent = 'Reload this tab and click again.';
          } else {
            feedback.textContent = 'Sync started on this tab!';
            setTimeout(() => window.close(), 700);
          }
        });
      } else {
        chrome.tabs.create({ url: 'https://x.com/i/bookmarks' });
        feedback.textContent = 'Opened X Bookmarks — click Sync on the bottom-right bar.';
      }
    });
  });

  savePageBtn.addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const active = tabs[0];
      if (!active?.url || !/^https?:\/\//i.test(active.url)) {
        feedback.textContent = 'Open a public website first.';
        return;
      }
      feedback.textContent = 'Saving current page...';
      chrome.runtime.sendMessage(
        {
          type: 'DM_SAVE_VISUAL',
          payload: {
            platform: /pinterest\./i.test(active.url)
              ? 'pinterest'
              : /dribbble\.com/i.test(active.url)
              ? 'dribbble'
              : 'web',
            url: active.url,
            title: active.title || '',
          },
          collectionId: colSelect.value,
        },
        (res) => {
          feedback.textContent = res?.ok
            ? res.data?.duplicate
              ? 'Already in DesignMedia!'
              : 'Saved page to My Library!'
            : res?.error || 'Save failed';
        }
      );
    });
  });

  saveSiteBtn.addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const active = tabs[0];
      if (!active?.url || !/^https?:\/\//i.test(active.url)) {
        feedback.textContent = 'Open a public website first.';
        return;
      }
      feedback.textContent = 'Adding website to Sites...';
      chrome.runtime.sendMessage(
        {
          type: 'DM_SAVE_VISUAL',
          payload: {
            platform: 'web',
            url: active.url,
            title: active.title || '',
            saveAsSite: true,
          },
        },
        (res) => {
          feedback.textContent = res?.ok
            ? res.data?.duplicate
              ? 'Website already in Sites!'
              : 'Added website to Sites!'
            : res?.error || 'Could not add site';
        }
      );
    });
  });

  openAppBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'DM_OPEN_APP' });
  });
});
