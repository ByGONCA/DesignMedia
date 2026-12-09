const { BrowserWindow, session } = require('electron');

const X_PARTITION = 'persist:designmedia-x-bookmarks';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let activeLoginWin = null;
let activeSyncWin = null;
let syncCancelled = false;

function getXSession() {
  const ses = session.fromPartition(X_PARTITION);
  ses.setUserAgent(CHROME_UA);
  return ses;
}

async function checkAuth() {
  try {
    const ses = getXSession();
    const cookies = await ses.cookies.get({});
    const hasAuthToken = cookies.some(
      (c) =>
        (c.domain?.includes('x.com') || c.domain?.includes('twitter.com')) &&
        c.name === 'auth_token' &&
        Boolean(c.value)
    );
    const ct0 = cookies.some(
      (c) =>
        (c.domain?.includes('x.com') || c.domain?.includes('twitter.com')) &&
        c.name === 'ct0' &&
        Boolean(c.value)
    );
    return { loggedIn: hasAuthToken && ct0 };
  } catch {
    return { loggedIn: false };
  }
}

async function disconnect() {
  try {
    if (activeLoginWin && !activeLoginWin.isDestroyed()) activeLoginWin.close();
    if (activeSyncWin && !activeSyncWin.isDestroyed()) activeSyncWin.destroy();
    const ses = getXSession();
    await ses.clearStorageData();
  } catch {
    // ignore
  }
}

function openLogin() {
  return new Promise((resolve) => {
    if (activeLoginWin && !activeLoginWin.isDestroyed()) {
      activeLoginWin.focus();
      return resolve({ ok: true, alreadyOpen: true });
    }

    const ses = getXSession();
    const win = new BrowserWindow({
      width: 520,
      height: 740,
      title: 'Sign in to X — DesignMedia',
      backgroundColor: '#000000',
      autoHideMenuBar: true,
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    activeLoginWin = win;

    let resolved = false;
    const finish = (payload) => {
      if (resolved) return;
      resolved = true;
      resolve(payload);
    };

    const checkIfSignedIn = async () => {
      if (win.isDestroyed()) return;
      const status = await checkAuth();
      if (status.loggedIn) {
        const currentUrl = win.webContents.getURL() || '';
        if (
          currentUrl.includes('x.com/home') ||
          currentUrl.includes('x.com/i/bookmarks') ||
          currentUrl.includes('twitter.com/home')
        ) {
          setTimeout(() => {
            if (!win.isDestroyed()) win.close();
          }, 900);
          finish({ ok: true, loggedIn: true });
        }
      }
    };

    win.webContents.on('did-navigate', () => {
      checkIfSignedIn();
    });
    win.webContents.on('did-navigate-in-page', () => {
      checkIfSignedIn();
    });

    win.on('closed', async () => {
      activeLoginWin = null;
      const status = await checkAuth();
      finish({ ok: true, loggedIn: status.loggedIn });
    });

    win.loadURL('https://x.com/i/bookmarks').catch(() => {
      win.loadURL('https://x.com/i/flow/login').catch(() => {});
    });
  });
}

function cancelSync() {
  syncCancelled = true;
  if (activeSyncWin && !activeSyncWin.isDestroyed()) {
    try {
      activeSyncWin.destroy();
    } catch {
      // ignore
    }
  }
  activeSyncWin = null;
}

const DOM_EXTRACT_SCRIPT = `
(() => {
  const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
  const results = [];

  for (const article of articles) {
    // Find canonical status link for this tweet (ignore quoted tweet links when possible)
    const timeEl = article.querySelector('time');
    const timeLink = timeEl ? timeEl.closest('a[href*="/status/"]') : null;
    const anyStatusLink = timeLink || article.querySelector('a[href*="/status/"]');
    if (!anyStatusLink) continue;

    const href = anyStatusLink.getAttribute('href') || '';
    const m = href.match(/\\/([^\\/]+)\\/status\\/(\\d+)/i);
    if (!m) continue;
    const authorHandle = m[1];
    const tweetId = m[2];
    const url = 'https://x.com/' + authorHandle + '/status/' + tweetId;

    // Author name & avatar
    const userNameEl = article.querySelector('[data-testid="User-Name"]');
    let authorName = authorHandle;
    if (userNameEl) {
      const firstSpan = userNameEl.querySelector('span');
      if (firstSpan && firstSpan.innerText) authorName = firstSpan.innerText.trim();
    }
    const avatarImg = article.querySelector('[data-testid="Tweet-User-Avatar"] img');
    const authorAvatar = avatarImg ? (avatarImg.getAttribute('src') || '') : '';

    // Tweet text (first tweetText block belongs to primary tweet, not quoted tweet)
    const textEl = article.querySelector('[data-testid="tweetText"]');
    const text = textEl ? textEl.innerText.trim() : '';

    // Media: photos + video posters
    const media = [];
    const seenMedia = new Set();

    const photoImgs = article.querySelectorAll('[data-testid="tweetPhoto"] img, img[src*="pbs.twimg.com/media/"]');
    photoImgs.forEach((img) => {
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
        media.unshift({ type: 'video', url: vSrc && vSrc.startsWith('http') ? vSrc : poster, posterUrl: poster });
      } else if (media.length === 0) {
        media.push({ type: 'video', url: '', posterUrl: '' });
      }
    }

    // External URLs (cards + anchor links inside tweet text)
    const externalUrls = [];
    const seenLinks = new Set();
    const cardLinks = article.querySelectorAll('[data-testid="card.wrapper"] a[href], [data-testid="tweetText"] a[href]');
    cardLinks.forEach((a) => {
      const linkHref = a.getAttribute('href') || '';
      if (!linkHref || !/^https?:\\/\\//i.test(linkHref)) return;
      if (/^https?:\\/\\/(www\\.)?(x\\.com|twitter\\.com)\\//i.test(linkHref)) return;
      if (seenLinks.has(linkHref)) return;
      seenLinks.add(linkHref);
      externalUrls.push(linkHref);
    });

    const createdAt = timeEl ? (timeEl.getAttribute('datetime') || '') : '';

    results.push({
      tweetId,
      url,
      authorName,
      authorHandle: '@' + authorHandle,
      authorAvatar,
      text,
      media,
      hasVideo,
      externalUrls,
      createdAt,
    });
  }

  return {
    url: location.href,
    count: results.length,
    tweets: results,
    scrollY: window.scrollY || 0,
    scrollHeight: document.documentElement.scrollHeight || 0,
  };
})();
`;

async function syncBookmarks(options = {}) {
  const {
    maxCount = 50,
    knownIds = new Set(),
    showWindow = false,
    onProgress = null,
  } = options;

  syncCancelled = false;
  const auth = await checkAuth();
  if (!auth.loggedIn) {
    return { authRequired: true, bookmarks: [] };
  }

  const ses = getXSession();
  const win = new BrowserWindow({
    show: Boolean(showWindow),
    width: 1180,
    height: 900,
    backgroundColor: '#000000',
    title: 'Syncing X Bookmarks — DesignMedia',
    webPreferences: {
      offscreen: !showWindow,
      images: true,
      session: ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  activeSyncWin = win;

  const collectedMap = new Map();
  let consecutiveKnown = 0;

  try {
    onProgress?.({ phase: 'collecting', collected: 0, message: 'Loading x.com/i/bookmarks...' });

    await Promise.race([
      win.loadURL('https://x.com/i/bookmarks'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout loading X bookmarks')), 20000)),
    ]);

    // Wait for SPA timeline hydration
    await new Promise((r) => setTimeout(r, 3200));
    if (syncCancelled || win.isDestroyed()) return { cancelled: true, bookmarks: [] };

    const currentUrl = win.webContents.getURL() || '';
    if (currentUrl.includes('/login') || currentUrl.includes('/i/flow/login')) {
      return { authRequired: true, bookmarks: [] };
    }

    const maxScrollSteps = Math.max(12, Math.ceil(maxCount / 2));
    let stagnantSteps = 0;
    let prevCollectedSize = 0;

    for (let step = 0; step < maxScrollSteps; step++) {
      if (syncCancelled || win.isDestroyed()) break;
      if (collectedMap.size >= maxCount) break;

      const snapshot = await win.webContents.executeJavaScript(DOM_EXTRACT_SCRIPT).catch(() => null);
      if (!snapshot) break;

      if (snapshot.url?.includes('/login') || snapshot.url?.includes('/i/flow/login')) {
        return { authRequired: true, bookmarks: [] };
      }

      for (const tw of snapshot.tweets || []) {
        if (!tw.tweetId) continue;
        if (knownIds.has(tw.tweetId)) {
          consecutiveKnown++;
          continue;
        }
        consecutiveKnown = 0;
        if (!collectedMap.has(tw.tweetId)) {
          collectedMap.set(tw.tweetId, tw);
          if (collectedMap.size >= maxCount) break;
        }
      }

      onProgress?.({
        phase: 'collecting',
        collected: collectedMap.size,
        message: `Collected ${collectedMap.size} new bookmark${collectedMap.size === 1 ? '' : 's'} from X...`,
      });

      // Fast incremental stop if we hit a streak of already-synced bookmarks
      if (consecutiveKnown >= 8 && collectedMap.size > 0) {
        break;
      }

      if (collectedMap.size === prevCollectedSize) {
        stagnantSteps++;
        if (stagnantSteps >= 4) break;
      } else {
        stagnantSteps = 0;
        prevCollectedSize = collectedMap.size;
      }

      await win.webContents
        .executeJavaScript('window.scrollBy(0, Math.round(window.innerHeight * 0.9));')
        .catch(() => {});
      await new Promise((r) => setTimeout(r, 1150));
    }

    return {
      authRequired: false,
      bookmarks: Array.from(collectedMap.values()),
    };
  } finally {
    if (!win.isDestroyed()) {
      try {
        win.destroy();
      } catch {
        // ignore
      }
    }
    if (activeSyncWin === win) activeSyncWin = null;
  }
}

module.exports = {
  checkAuth,
  openLogin,
  disconnect,
  syncBookmarks,
  cancelSync,
};
