(() => {
  const SAVED_IDS = new Set();
  let syncing = false;
  let cancelRequested = false;

  const host = location.hostname.toLowerCase();
  const IS_X = host === 'x.com' || host === 'twitter.com' || host.endsWith('.x.com') || host.endsWith('.twitter.com');
  const IS_PINTEREST = host.includes('pinterest.');
  const IS_DRIBBBLE = host.includes('dribbble.com');

  const SAVE_ICON_SVG = `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="4"></rect>
      <path d="M12 8v8"></path>
      <path d="M8 12h8"></path>
    </svg>
  `;

  const CHECK_ICON_SVG = `
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5"></path>
    </svg>
  `;

  function showToast(text, tone = 'default') {
    let el = document.getElementById('dm-ext-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'dm-ext-toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.dataset.tone = tone;
    el.classList.add('dm-visible');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.classList.remove('dm-visible');
    }, 3400);
  }

  /* =========================================================================
     X / TWITTER
     ========================================================================= */
  function extractTweetFromArticle(article) {
    const timeEl = article.querySelector('time');
    const timeLink = timeEl ? timeEl.closest('a[href*="/status/"]') : null;
    const anyStatusLink = timeLink || article.querySelector('a[href*="/status/"]');
    if (!anyStatusLink) return null;

    const href = anyStatusLink.getAttribute('href') || '';
    const m = href.match(/\/([^/]+)\/status\/(\d+)/i);
    if (!m) return null;

    const handle = m[1];
    const tweetId = m[2];
    const url = `https://x.com/${handle}/status/${tweetId}`;

    const userNameEl = article.querySelector('[data-testid="User-Name"]');
    let authorName = handle;
    if (userNameEl) {
      const firstSpan = userNameEl.querySelector('span');
      if (firstSpan && firstSpan.innerText) authorName = firstSpan.innerText.trim();
    }

    const avatarImg = article.querySelector('[data-testid="Tweet-User-Avatar"] img');
    const authorAvatar = avatarImg ? avatarImg.getAttribute('src') || '' : '';

    const textEl = article.querySelector('[data-testid="tweetText"]');
    const text = textEl ? textEl.innerText.trim() : '';

    const media = [];
    const seenMedia = new Set();

    article
      .querySelectorAll('[data-testid="tweetPhoto"] img, img[src*="pbs.twimg.com/media/"]')
      .forEach((img) => {
        const src = img.getAttribute('src') || '';
        if (!src || seenMedia.has(src)) return;
        if (/profile_images|emoji|twemoji/i.test(src)) return;
        seenMedia.add(src);
        media.push({ type: 'image', url: src, posterUrl: src });
      });

    const videoEl = article.querySelector('video');
    const videoPlayer = article.querySelector('[data-testid="videoPlayer"], [data-testid="videoComponent"]');
    const hasVideo = Boolean(videoEl || videoPlayer);
    if (hasVideo) {
      const poster = videoEl?.getAttribute('poster') || '';
      const vSrc = videoEl?.currentSrc || videoEl?.getAttribute('src') || '';
      if (poster && !seenMedia.has(poster)) {
        seenMedia.add(poster);
        media.unshift({
          type: 'video',
          url: vSrc && vSrc.startsWith('http') ? vSrc : poster,
          posterUrl: poster,
        });
      } else if (media.length === 0) {
        media.push({ type: 'video', url: '', posterUrl: '' });
      }
    }

    const externalUrls = [];
    const seenLinks = new Set();
    article
      .querySelectorAll('[data-testid="card.wrapper"] a[href], [data-testid="tweetText"] a[href]')
      .forEach((a) => {
        const linkHref = a.getAttribute('href') || '';
        if (!linkHref || !/^https?:\/\//i.test(linkHref)) return;
        if (/^https?:\/\/(www\.)?(x\.com|twitter\.com)\//i.test(linkHref)) return;
        if (seenLinks.has(linkHref)) return;
        seenLinks.add(linkHref);
        externalUrls.push(linkHref);
      });

    const createdAt = timeEl ? timeEl.getAttribute('datetime') || '' : '';

    return {
      tweetId,
      url,
      authorName,
      authorHandle: `@${handle}`,
      authorAvatar,
      text,
      media,
      hasVideo,
      externalUrls,
      createdAt,
    };
  }

  function injectXSaveButtons() {
    const articles = document.querySelectorAll('article[data-testid="tweet"]');
    for (const article of articles) {
      if (article.dataset.dmInjected === '1') continue;
      const actionBar = article.querySelector('[role="group"]:last-of-type');
      if (!actionBar) continue;

      const tweetData = extractTweetFromArticle(article);
      if (!tweetData) continue;

      article.dataset.dmInjected = '1';

      const wrapper = document.createElement('div');
      wrapper.className = 'dm-action-wrap';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dm-save-btn';
      btn.title = 'Save to DesignMedia';
      btn.setAttribute('aria-label', 'Save to DesignMedia');
      const isSaved = SAVED_IDS.has(`x:${tweetData.tweetId}`);
      btn.innerHTML = isSaved ? CHECK_ICON_SVG : SAVE_ICON_SVG;
      if (isSaved) btn.classList.add('dm-saved');

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.classList.contains('dm-loading')) return;

        const fresh = extractTweetFromArticle(article) || tweetData;
        btn.classList.add('dm-loading');

        chrome.runtime.sendMessage(
          { type: 'DM_QUICK_SAVE', bookmark: fresh, destination: 'auto' },
          (res) => {
            btn.classList.remove('dm-loading');
            if (!res || !res.ok) {
              showToast(res?.error || 'Could not reach DesignMedia — is the app running?', 'error');
              return;
            }
            SAVED_IDS.add(`x:${fresh.tweetId}`);
            btn.classList.add('dm-saved');
            btn.innerHTML = CHECK_ICON_SVG;
            const destLabel =
              res.data?.destination === 'site'
                ? 'Sites'
                : res.data?.destination === 'prompt'
                ? 'Prompts'
                : 'My Library';
            showToast(
              res.data?.duplicate
                ? `Already in DesignMedia (${destLabel})`
                : `Saved to DesignMedia → ${destLabel}`,
              'success'
            );
          }
        );
      });

      wrapper.appendChild(btn);
      actionBar.appendChild(wrapper);
    }
  }

  function isXBookmarksPage() {
    return IS_X && /^\/i\/bookmarks\b/i.test(location.pathname);
  }

  function ensureXBookmarksBar() {
    const existing = document.getElementById('dm-bookmarks-bar');
    if (!isXBookmarksPage()) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    const bar = document.createElement('div');
    bar.id = 'dm-bookmarks-bar';
    bar.innerHTML = `
      <div class="dm-bar-brand">
        <span class="dm-bar-dot"></span>
        <strong>DesignMedia</strong>
        <span class="dm-bar-sub" id="dm-bar-status">AI-filtered X Bookmarks Sync</span>
      </div>
      <div class="dm-bar-controls">
        <select id="dm-bar-limit" class="dm-bar-select" title="Max bookmarks to scan">
          <option value="30">Latest 30</option>
          <option value="60" selected>Latest 60</option>
          <option value="120">Latest 120</option>
          <option value="200">Latest 200</option>
        </select>
        <button type="button" id="dm-bar-sync-btn" class="dm-bar-btn">Sync to DesignMedia</button>
      </div>
    `;
    document.body.appendChild(bar);

    const syncBtn = bar.querySelector('#dm-bar-sync-btn');
    syncBtn.addEventListener('click', () => {
      if (syncing) {
        cancelRequested = true;
        syncBtn.textContent = 'Stopping...';
        return;
      }
      const limit = Number(bar.querySelector('#dm-bar-limit')?.value || 60);
      runXBookmarksSync(limit);
    });
  }

  function setBarState(text, buttonText, isBusy = false) {
    const statusEl = document.getElementById('dm-bar-status');
    const btnEl = document.getElementById('dm-bar-sync-btn');
    if (statusEl) statusEl.textContent = text;
    if (btnEl) {
      btnEl.textContent = buttonText;
      btnEl.classList.toggle('dm-busy', isBusy);
    }
  }

  async function runXBookmarksSync(maxCount = 60) {
    if (syncing) return;
    if (!isXBookmarksPage()) {
      showToast('Open x.com/i/bookmarks to sync your bookmarks.', 'error');
      return;
    }

    syncing = true;
    cancelRequested = false;
    setBarState('Scanning bookmarks on page...', 'Stop Sync', true);

    const collected = new Map();
    let stagnant = 0;
    let prevSize = 0;
    const maxSteps = Math.max(12, Math.ceil(maxCount / 2));

    try {
      window.scrollTo({ top: 0, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 450));

      for (let step = 0; step < maxSteps; step++) {
        if (cancelRequested || collected.size >= maxCount) break;

        document.querySelectorAll('article[data-testid="tweet"]').forEach((art) => {
          const data = extractTweetFromArticle(art);
          if (data && !collected.has(data.tweetId) && collected.size < maxCount) {
            collected.set(data.tweetId, data);
          }
        });

        setBarState(`Collected ${collected.size}/${maxCount} bookmarks...`, 'Stop Sync', true);

        if (collected.size === prevSize) {
          stagnant++;
          if (stagnant >= 4) break;
        } else {
          stagnant = 0;
          prevSize = collected.size;
        }

        window.scrollBy(0, Math.round(window.innerHeight * 0.88));
        await new Promise((r) => setTimeout(r, 950));
      }

      const list = Array.from(collected.values());
      if (list.length === 0) {
        setBarState('No bookmarks found on this page.', 'Sync to DesignMedia', false);
        showToast('No bookmarks found. Make sure you are signed into X.', 'error');
        return;
      }

      setBarState(`Filtering ${list.length} bookmarks with DesignMedia AI...`, 'Analyzing...', true);

      const res = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'DM_INGEST_BOOKMARKS', bookmarks: list },
          (response) => resolve(response)
        );
      });

      if (!res || !res.ok) {
        const msg = res?.error || 'DesignMedia app not running';
        setBarState(msg, 'Sync to DesignMedia', false);
        showToast(msg, 'error');
        return;
      }

      const st = res.data?.stats || {};
      const summary = `${st.autoImported || 0} auto-imported • ${st.review || 0} to review • ${st.filtered || 0} filtered`;
      setBarState(summary, 'Sync Again', false);
      showToast(`DesignMedia Sync complete: ${summary}`, 'success');
    } finally {
      syncing = false;
      cancelRequested = false;
    }
  }

  /* =========================================================================
     PINTEREST (1-Click Pin Save + Bulk Board / Profile Pin Importer)
     ========================================================================= */
  function upgradePinterestImage(src) {
    if (!src || !src.includes('pinimg.com')) return { hiRes: src, fallback: src };
    const hiRes = src.replace(/\/(236x|474x|564x|736x)\//i, '/originals/');
    const fallback = src.replace(/\/(236x|474x)\//i, '/736x/');
    return { hiRes, fallback };
  }

  function extractPinFromCard(card) {
    const img = card.querySelector('img[src*="pinimg.com"]');
    if (!img) return null;
    const rawSrc = img.currentSrc || img.getAttribute('src') || '';
    if (!rawSrc || /avatars|75x75/i.test(rawSrc)) return null;

    const link = card.querySelector('a[href*="/pin/"]');
    const pinHref = link ? link.getAttribute('href') : '';
    const pinIdMatch = pinHref.match(/\/pin\/(\d+)/i);
    const pinId = pinIdMatch ? pinIdMatch[1] : rawSrc.slice(-24);
    const url = pinHref
      ? pinHref.startsWith('http')
        ? pinHref.split('?')[0]
        : `${location.origin}${pinHref.split('?')[0]}`
      : location.href;

    const { hiRes, fallback } = upgradePinterestImage(rawSrc);
    const title = (img.getAttribute('alt') || '').trim() || 'Pinterest Reference';

    return {
      pinId,
      platform: 'pinterest',
      url,
      title: title.slice(0, 80),
      description: title,
      imageUrl: hiRes,
      fallbackImageUrl: fallback,
    };
  }

  function injectPinterestButtons() {
    const cards = document.querySelectorAll('[data-test-id="pin"], [data-test-id="pinWrapper"]');
    for (const card of cards) {
      if (card.dataset.dmInjected === '1') continue;
      const pinData = extractPinFromCard(card);
      if (!pinData) continue;

      card.dataset.dmInjected = '1';
      if (getComputedStyle(card).position === 'static') {
        card.style.position = 'relative';
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dm-overlay-save-btn';
      btn.title = 'Save Pin to DesignMedia';
      const savedKey = `pin:${pinData.pinId}`;
      const isSaved = SAVED_IDS.has(savedKey);
      btn.innerHTML = `${isSaved ? CHECK_ICON_SVG : SAVE_ICON_SVG}<span>${isSaved ? 'Saved' : 'DesignMedia'}</span>`;
      if (isSaved) btn.classList.add('dm-saved');

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.classList.contains('dm-loading')) return;

        const fresh = extractPinFromCard(card) || pinData;
        btn.classList.add('dm-loading');
        chrome.runtime.sendMessage({ type: 'DM_SAVE_VISUAL', payload: fresh }, (res) => {
          btn.classList.remove('dm-loading');
          if (!res || !res.ok) {
            showToast(res?.error || 'Could not reach DesignMedia — is the app running?', 'error');
            return;
          }
          SAVED_IDS.add(savedKey);
          btn.classList.add('dm-saved');
          btn.innerHTML = `${CHECK_ICON_SVG}<span>Saved</span>`;
          showToast(
            res.data?.duplicate ? 'Pin already in DesignMedia' : 'Saved Pin to DesignMedia!',
            'success'
          );
        });
      });

      card.appendChild(btn);
    }
  }

  function ensurePinterestImportBar() {
    if (!IS_PINTEREST) return;
    const existing = document.getElementById('dm-bookmarks-bar');
    // Show on board/profile/saved pages (skip single pin detail & login pages)
    const isSinglePin = /^\/pin\/\d+/i.test(location.pathname);
    if (isSinglePin) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    const boardH1 = document.querySelector('h1')?.innerText?.trim() || '';
    const bar = document.createElement('div');
    bar.id = 'dm-bookmarks-bar';
    bar.innerHTML = `
      <div class="dm-bar-brand">
        <span class="dm-bar-dot" style="background:#ef4444"></span>
        <strong>DesignMedia</strong>
        <span class="dm-bar-sub" id="dm-bar-status">${boardH1 ? `Board: ${boardH1.slice(0, 28)}` : 'Pinterest Importer'}</span>
      </div>
      <div class="dm-bar-controls">
        <select id="dm-bar-limit" class="dm-bar-select" title="Max pins to import">
          <option value="20">20 Pins</option>
          <option value="40" selected>40 Pins</option>
          <option value="80">80 Pins</option>
        </select>
        <button type="button" id="dm-bar-sync-btn" class="dm-bar-btn">Import Pins</button>
      </div>
    `;
    document.body.appendChild(bar);

    const syncBtn = bar.querySelector('#dm-bar-sync-btn');
    syncBtn.addEventListener('click', () => {
      if (syncing) {
        cancelRequested = true;
        syncBtn.textContent = 'Stopping...';
        return;
      }
      const limit = Number(bar.querySelector('#dm-bar-limit')?.value || 40);
      runPinterestBoardImport(limit);
    });
  }

  async function runPinterestBoardImport(maxCount = 40) {
    if (syncing || !IS_PINTEREST) return;
    syncing = true;
    cancelRequested = false;
    setBarState('Collecting Pins on page...', 'Stop', true);

    const collected = new Map();
    const boardName = document.querySelector('h1')?.innerText?.trim() || '';
    let stagnant = 0;
    let prevSize = 0;
    const maxSteps = Math.max(8, Math.ceil(maxCount / 4));

    try {
      for (let step = 0; step < maxSteps; step++) {
        if (cancelRequested || collected.size >= maxCount) break;

        document.querySelectorAll('[data-test-id="pin"], [data-test-id="pinWrapper"]').forEach((card) => {
          const pin = extractPinFromCard(card);
          if (pin && !collected.has(pin.pinId) && collected.size < maxCount) {
            collected.set(pin.pinId, pin);
          }
        });

        setBarState(`Collected ${collected.size}/${maxCount} Pins...`, 'Stop', true);

        if (collected.size === prevSize) {
          stagnant++;
          if (stagnant >= 3) break;
        } else {
          stagnant = 0;
          prevSize = collected.size;
        }

        window.scrollBy(0, Math.round(window.innerHeight * 0.9));
        await new Promise((r) => setTimeout(r, 850));
      }

      const list = Array.from(collected.values());
      if (list.length === 0) {
        setBarState('No Pins found on this page.', 'Import Pins', false);
        return;
      }

      setBarState(`Downloading ${list.length} Pins into DesignMedia...`, 'Importing...', true);
      const res = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'DM_IMPORT_PINS', pins: list, boardName },
          (response) => resolve(response)
        );
      });

      if (!res || !res.ok) {
        const msg = res?.error || 'DesignMedia app not running';
        setBarState(msg, 'Import Pins', false);
        showToast(msg, 'error');
        return;
      }

      const summary = `${res.data?.imported || 0} imported • ${res.data?.skipped || 0} skipped`;
      setBarState(summary, 'Import Again', false);
      showToast(`Pinterest import complete: ${summary}`, 'success');
    } finally {
      syncing = false;
      cancelRequested = false;
    }
  }

  /* =========================================================================
     DRIBBBLE (1-Click Shot Save)
     ========================================================================= */
  function injectDribbbleButtons() {
    const cards = document.querySelectorAll('li.shot-thumbnail, .shot-thumbnail-base');
    for (const card of cards) {
      if (card.dataset.dmInjected === '1') continue;
      const img = card.querySelector('img[src*="dribbble.com"]');
      const link = card.querySelector('a[href*="/shots/"]');
      if (!img || !link) continue;

      card.dataset.dmInjected = '1';
      if (getComputedStyle(card).position === 'static') {
        card.style.position = 'relative';
      }

      const shotUrl = link.href.split('?')[0];
      const imgUrl = img.currentSrc || img.getAttribute('src') || '';
      const title = (img.getAttribute('alt') || link.getAttribute('title') || 'Dribbble Shot').trim();

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dm-overlay-save-btn';
      btn.innerHTML = `${SAVE_ICON_SVG}<span>DesignMedia</span>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.classList.contains('dm-loading')) return;
        btn.classList.add('dm-loading');
        chrome.runtime.sendMessage(
          {
            type: 'DM_SAVE_VISUAL',
            payload: {
              platform: 'dribbble',
              url: shotUrl,
              title,
              imageUrl: imgUrl,
            },
          },
          (res) => {
            btn.classList.remove('dm-loading');
            if (!res || !res.ok) {
              showToast(res?.error || 'Could not reach DesignMedia', 'error');
              return;
            }
            btn.classList.add('dm-saved');
            btn.innerHTML = `${CHECK_ICON_SVG}<span>Saved</span>`;
            showToast('Saved Dribbble shot to DesignMedia!', 'success');
          }
        );
      });
      card.appendChild(btn);
    }
  }

  // Listen for popup triggers
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'DM_START_PAGE_SYNC') {
      if (isXBookmarksPage()) {
        runXBookmarksSync(Number(msg.maxCount || 60));
        sendResponse({ ok: true });
        return false;
      }
      if (IS_PINTEREST) {
        runPinterestBoardImport(Number(msg.maxCount || 40));
        sendResponse({ ok: true });
        return false;
      }
      sendResponse({ ok: false, error: 'Open x.com/i/bookmarks or a Pinterest board first' });
      return false;
    }
    return false;
  });

  let tickTimer = null;
  const scheduleScan = () => {
    if (tickTimer) return;
    tickTimer = setTimeout(() => {
      tickTimer = null;
      if (IS_X) {
        injectXSaveButtons();
        ensureXBookmarksBar();
      } else if (IS_PINTEREST) {
        injectPinterestButtons();
        ensurePinterestImportBar();
      } else if (IS_DRIBBBLE) {
        injectDribbbleButtons();
      }
    }, 280);
  };

  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, { childList: true, subtree: true });

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      scheduleScan();
    }
  }, 700);

  scheduleScan();
})();
