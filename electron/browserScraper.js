const { BrowserWindow, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { UPLOADS_DIR, ensureDirs } = require('../server/store');
const {
  validatePublicUrl,
  hashContent,
  ResourceDeduplicator,
} = require('../server/scraper/utils');
const {
  evaluateVisualContext,
  inferCategoryAndSubcategory,
  isIconOrAssetLibrary,
  resolveComponentMetadata,
} = require('../server/scraper/contextFilter');

const SCRAPER_PARTITION = 'dm-scraper-ephemeral';

function createIsolatedScraperSession() {
  const ses = session.fromPartition(SCRAPER_PARTITION, { cache: false });
  if (ses._dmGuarded) {
    return ses;
  }
  ses._dmGuarded = true;

  // Cache validated public hosts briefly per session to reduce DNS overhead while still validating every new host
  const validatedHosts = new Map();

  ses.webRequest.onBeforeRequest(
    { urls: ['*://*/*', 'file://*/*', 'ftp://*/*', 'ws://*/*', 'wss://*/*'] },
    (details, callback) => {
      const reqUrl = details.url || '';
      if (!/^https?:\/\//i.test(reqUrl)) {
        return callback({ cancel: true });
      }
      let host = '';
      try {
        host = new URL(reqUrl).hostname.toLowerCase();
      } catch {
        return callback({ cancel: true });
      }

      const cached = validatedHosts.get(host);
      if (cached && Date.now() - cached.ts < 60000) {
        return callback({ cancel: !cached.valid });
      }

      validatePublicUrl(reqUrl, { resolveDns: true })
        .then((res) => {
          if (validatedHosts.size >= 500) {
            const oldestKey = validatedHosts.keys().next().value;
            if (oldestKey !== undefined) validatedHosts.delete(oldestKey);
          }
          validatedHosts.set(host, { valid: res.valid, ts: Date.now() });
          callback({ cancel: !res.valid });
        })
        .catch(() => {
          callback({ cancel: true });
        });
    }
  );

  return ses;
}

const MAX_CONCURRENT_BROWSERS = 2;
let activeBrowsers = 0;
const browserWaitQueue = [];

function acquireBrowserSlot(signal = null) {
  if (signal?.aborted) return Promise.resolve(false);
  if (activeBrowsers < MAX_CONCURRENT_BROWSERS) {
    activeBrowsers++;
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const entry = { resolve, signal };
    const onAbort = () => {
      const idx = browserWaitQueue.indexOf(entry);
      if (idx !== -1) browserWaitQueue.splice(idx, 1);
      resolve(false);
    };
    entry.onAbort = onAbort;
    signal?.addEventListener('abort', onAbort, { once: true });
    browserWaitQueue.push(entry);
  });
}

function releaseBrowserSlot() {
  activeBrowsers = Math.max(0, activeBrowsers - 1);
  while (browserWaitQueue.length > 0 && activeBrowsers < MAX_CONCURRENT_BROWSERS) {
    const next = browserWaitQueue.shift();
    if (next.signal && next.onAbort) {
      next.signal.removeEventListener('abort', next.onAbort);
    }
    if (next.signal?.aborted) {
      next.resolve(false);
      continue;
    }
    activeBrowsers++;
    next.resolve(true);
    break;
  }
}

/**
 * Renders a JS/SPA site in a hidden offscreen Electron BrowserWindow
 * with network-level SSRF protection, extracts live DOM / Shadow DOM /
 * same-origin iframe visual resources, and captures individual live-rendered
 * component preview containers using post-scroll bounding boxes.
 */
async function scrapeSiteWithBrowser(site, options = {}) {
  const {
    signal = null,
    urls = null,
    maxItems = 60,
    maxCaptures = 18,
    maxBrowserPages = 12,
    discoverSidebar = true,
    maxScrollSteps = 8,
    scrollStepPx = 750,
    scrollWaitMs = 300,
    maxScrollDurationMs = 5500,
  } = options;
  let win = null;
  let onAbort = null;
  let scraperSession = null;
  let slotAcquired = false;

  const targetUrls = Array.isArray(urls) && urls.length > 0 ? [...urls] : [site.url];
  const normBrowserUrl = (raw) => {
    try {
      const parsed = new URL(raw);
      return parsed.origin + parsed.pathname.replace(/\/$/, '') + parsed.search;
    } catch {
      return String(raw).replace(/#.*$/, '').replace(/\/$/, '');
    }
  };
  const queuedNormUrls = new Set(targetUrls.map(normBrowserUrl));
  let sidebarExpandedOnce = false;
  const items = [];

  try {
    const check = await validatePublicUrl(targetUrls[0], { resolveDns: true });
    if (!check.valid) return [];
    if (signal?.aborted) return [];

    slotAcquired = await acquireBrowserSlot(signal);
    if (!slotAcquired || signal?.aborted) return [];

    scraperSession = createIsolatedScraperSession();

    win = new BrowserWindow({
      show: false,
      width: 1280,
      height: 900,
      backgroundColor: '#0c0c0f',
      webPreferences: {
        offscreen: true,
        images: true,
        session: scraperSession,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    // Defense-in-depth: validate top-level & iframe navigations/redirects
    const guardNav = async (event, targetUrl) => {
      if (!/^https?:\/\//i.test(targetUrl)) {
        event.preventDefault();
        return;
      }
      const navCheck = await validatePublicUrl(targetUrl, { resolveDns: true }).catch(() => ({
        valid: false,
      }));
      if (!navCheck.valid && !win.isDestroyed()) {
        win.webContents.stop();
      }
    };
    win.webContents.on('will-navigate', guardNav);
    win.webContents.on('will-redirect', guardNav);
    win.webContents.on('will-frame-navigate', (event) => {
      guardNav(event, event.url);
    });

    onAbort = () => {
      if (win && !win.isDestroyed()) win.destroy();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const deduplicator = new ResourceDeduplicator();
    const siteTag = (site.name || 'web').toLowerCase().replace(/\W+/g, '-');
    const assetLibHint = isIconOrAssetLibrary(site, { url: site.url });
    const isMultiPage = targetUrls.length > 1;

    for (let uIdx = 0; uIdx < targetUrls.length && uIdx < maxBrowserPages; uIdx++) {
      if (signal?.aborted || win.isDestroyed() || items.length >= maxItems) break;
      const pageUrl = targetUrls[uIdx];
      const pageCheck = await validatePublicUrl(pageUrl, { resolveDns: true }).catch(() => ({ valid: false }));
      if (!pageCheck.valid) continue;

      try {
        await Promise.race([
          win.loadURL(pageUrl),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 11000)),
        ]);
      } catch {
        continue;
      }

      // Allow SPA hydration & animations to settle
      await new Promise((r) => setTimeout(r, uIdx === 0 ? 1600 : 1200));
      if (signal?.aborted || win.isDestroyed()) break;

      // Expand collapsed sidebar accordion groups & harvest hidden catalog/component links
      if (discoverSidebar && !sidebarExpandedOnce) {
        try {
          const sidebarLinks = await win.webContents.executeJavaScript(`
            (async () => {
              const sidebars = Array.from(document.querySelectorAll('aside, [class*="sidebar"], [class*="sidenav"], [data-sidebar], nav[aria-label*="side" i], nav[aria-label*="docs" i], nav[aria-label*="component" i]'));
              if (sidebars.length === 0) return [];
              let clicked = 0;
              for (const sb of sidebars) {
                const toggles = Array.from(sb.querySelectorAll('button[aria-expanded="false"], [role="button"][aria-expanded="false"], details:not([open]) > summary'));
                for (const btn of toggles) {
                  if (clicked >= 14) break;
                  try {
                    btn.click();
                    clicked++;
                  } catch {}
                }
              }
              if (clicked > 0) {
                await new Promise((r) => setTimeout(r, 250));
              }
              const out = [];
              const seenH = new Set();
              const avoidRe = /\\/(login|signin|signup|auth|pricing|billing|about|contact|privacy|terms|legal|changelog|blog|intro|introduction|installation|install|getting-started|get-started|quickstart|cli|theming|dark-mode|rtl|mcp|skill|skills|ai|llm|license|licensing|saved|hooks?|utils|use[A-Z][a-zA-Z0-9]*)(\\b|$)/i;
              for (const sb of sidebars) {
                sb.querySelectorAll('a[href]').forEach((a) => {
                  const raw = a.getAttribute('href');
                  if (!raw || raw.startsWith('#') || raw.startsWith('mailto:') || raw.startsWith('javascript:')) return;
                  let abs = '';
                  try { abs = new URL(raw, location.href).href; } catch { return; }
                  let u;
                  try { u = new URL(abs); } catch { return; }
                  if (u.hostname !== location.hostname) return;
                  if (u.pathname === '/' || u.pathname === '') return;
                  if (avoidRe.test(u.pathname)) return;
                  const norm = u.origin + u.pathname.replace(/\\/$/, '') + u.search;
                  if (seenH.has(norm)) return;
                  seenH.add(norm);
                  const groupEl = a.closest('ul, div, section');
                  const grpText = (groupEl?.previousElementSibling?.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 30);
                  out.push({ url: norm, group: grpText || u.pathname.split('/')[1] || 'general' });
                });
              }
              return out;
            })();
          `);

          if (Array.isArray(sidebarLinks) && sidebarLinks.length > 0) {
            sidebarExpandedOnce = true;
            // Interleave discovered sidebar links across groups (e.g. Buttons, Gestures, Menus, Text fields)
            const byGroup = new Map();
            for (const sl of sidebarLinks) {
              if (!byGroup.has(sl.group)) byGroup.set(sl.group, []);
              byGroup.get(sl.group).push(sl.url);
            }
            let addedAny = true;
            let addedWhenFull = 0;
            const maxInsertWhenFull = Math.max(0, Math.min(3, maxBrowserPages - uIdx - 1));
            while (addedAny && (targetUrls.length < maxBrowserPages || addedWhenFull < maxInsertWhenFull)) {
              addedAny = false;
              for (const list of byGroup.values()) {
                if (targetUrls.length >= maxBrowserPages && addedWhenFull >= maxInsertWhenFull) break;
                const nextUrl = list.shift();
                if (nextUrl && !queuedNormUrls.has(nextUrl)) {
                  queuedNormUrls.add(nextUrl);
                  if (targetUrls.length < maxBrowserPages) {
                    targetUrls.push(nextUrl);
                  } else {
                    targetUrls.splice(uIdx + 1 + addedWhenFull, 0, nextUrl);
                    if (targetUrls.length > maxBrowserPages) targetUrls.pop();
                    addedWhenFull++;
                  }
                  addedAny = true;
                }
              }
            }
          }
        } catch {
          // ignore sidebar discovery errors
        }
      }

      // Bounded progressive scrolling (fewer steps on detail pages when visiting multiple pages)
      const effectiveSteps = isMultiPage && uIdx > 0 ? Math.min(3, maxScrollSteps) : maxScrollSteps;
      const scrollStart = Date.now();
      let prevHeight = 0;
      let prevMediaCount = 0;
      let stagnantSteps = 0;

      for (let step = 0; step < effectiveSteps; step++) {
        if (signal?.aborted || win.isDestroyed()) break;
        if (Date.now() - scrollStart > maxScrollDurationMs) break;

        const stepStats = await win.webContents
          .executeJavaScript(`
            (() => {
              window.scrollBy(0, ${scrollStepPx});
              return {
                scrollY: window.scrollY || 0,
                clientHeight: window.innerHeight || 900,
                scrollHeight: document.documentElement.scrollHeight || document.body?.scrollHeight || 0,
                mediaCount: document.querySelectorAll('img, video, svg, canvas').length,
              };
            })();
          `)
          .catch(() => null);

        if (!stepStats) break;
        await new Promise((r) => setTimeout(r, scrollWaitMs));

        const atBottom = stepStats.scrollY + stepStats.clientHeight >= stepStats.scrollHeight - 24;
        if (
          atBottom &&
          stepStats.scrollHeight === prevHeight &&
          stepStats.mediaCount === prevMediaCount
        ) {
          stagnantSteps++;
          if (stagnantSteps >= 2) break;
        } else {
          stagnantSteps = 0;
        }
        prevHeight = stepStats.scrollHeight;
        prevMediaCount = stepStats.mediaCount;
      }

      if (signal?.aborted || win.isDestroyed()) break;

    let domResult = null;
    try {
      domResult = await win.webContents.executeJavaScript(`
      (() => {
        const candidates = [];
        const captureTargets = [];
        const seen = new Set();
        let capCounter = 0;

        const abs = (s) => {
          if (!s || s.startsWith('javascript:') || s === 'about:blank') return '';
          if (s.startsWith('data:')) return s;
          try { return new URL(s, location.href).href; } catch { return ''; }
        };

        const getChain = (el) => {
          let chain = '';
          let cur = el;
          for (let i = 0; i < 6 && cur && cur.nodeType === 1; i++) {
            chain += ' ' + (cur.className && typeof cur.className === 'string' ? cur.className : '') + ' ' + (cur.id || '');
            cur = cur.parentElement;
          }
          return chain.trim();
        };

        const getContext = (el) => {
          const chain = getChain(el);
          const inNav = Boolean(el.closest('nav, [role="navigation"]'));
          const inFooter = Boolean(el.closest('footer'));
          const inMain = Boolean(el.closest('main, [role="main"]'));
          const inArticleOrFigure = Boolean(el.closest('article, figure'));
          const inButton = Boolean(el.closest('button, [role="button"]'));
          const inCookieOrAd = /\\b(cookie|consent|gdpr|privacy-banner|ad-banner|advertisement|sponsor-banner)\\b/i.test(chain);
          const inAuthorOrTestimonial = /\\b(author|byline|testimonial|reviewer|avatar-group|team-member|contributor)\\b/i.test(chain);
          const inDemoOrPreview = /\\b(preview|demo|showcase|example|playground|sandbox|live-demo|stage|specimen|canvas-wrapper)\\b/i.test(chain);
          const inCardOrGrid = /\\b(card|grid|masonry|gallery|tile|item|shot|block|icon-grid|icon-card|component-card)\\b/i.test(chain);
          let inHeader = Boolean(el.closest('header'));
          if (inHeader && inDemoOrPreview) inHeader = false;

          const link = el.closest('a[href]');
          const linkHref = link ? abs(link.getAttribute('href')) : '';
          let linksToHome = false;
          if (linkHref) {
            try {
              const lu = new URL(linkHref);
              if (lu.hostname === location.hostname && (lu.pathname === '/' || lu.pathname === '')) linksToHome = true;
            } catch {}
          }

          const card = el.closest('article, figure, li, [class*="card"], [class*="item"], a[href], section');
          const headingEl = card?.querySelector('h1, h2, h3, h4, figcaption, [class*="title"], [class*="name"]');
          const nearbyHeading = headingEl ? headingEl.innerText.replace(/\\s+/g, ' ').trim().slice(0, 100) : '';
          const descEl = card?.querySelector('p, [class*="desc"], [class*="subtitle"]');
          const nearbyText = descEl ? descEl.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160) : '';

          return {
            inNav, inHeader, inFooter, inMain, inArticleOrFigure, inButton,
            inCookieOrAd, inAuthorOrTestimonial, inDemoOrPreview, inCardOrGrid,
            linksToHome, linkHref, classAndIdChain: chain, nearbyHeading, nearbyText,
            ariaHidden: el.getAttribute('aria-hidden') === 'true',
          };
        };

        const collectRoots = (root, outRoots = [root]) => {
          root.querySelectorAll('*').forEach((el) => {
            if (el.shadowRoot) {
              outRoots.push(el.shadowRoot);
              collectRoots(el.shadowRoot, outRoots);
            }
          });
          root.querySelectorAll('iframe').forEach((frame) => {
            try {
              if (frame.contentDocument) {
                outRoots.push(frame.contentDocument);
                collectRoots(frame.contentDocument, outRoots);
              }
            } catch {}
          });
          return outRoots;
        };

        const roots = collectRoots(document);

        for (const root of roots) {
          // 1. Videos (skip HLS .m3u8 / DASH .mpd streams unsupported by native <video>)
          root.querySelectorAll('video').forEach((v) => {
            const src = abs(v.currentSrc || v.getAttribute('src') || v.querySelector('source')?.getAttribute('src') || '');
            if (!src || /\\.(m3u8|mpd)(\\?.*)?$/i.test(src) || seen.has(src)) return;
            seen.add(src);
            const rect = v.getBoundingClientRect();
            const ctx = getContext(v);
            candidates.push({
              ...ctx,
              mediaUrl: src,
              mediaType: 'video',
              title: v.getAttribute('aria-label') || ctx.nearbyHeading || '',
              width: Math.round(rect.width || v.videoWidth || 0),
              height: Math.round(rect.height || v.videoHeight || 0),
              sourceUrl: ctx.linkHref || location.href,
              extractionMethod: 'chromium-video',
            });
          });

          // 2. Images
          root.querySelectorAll('img').forEach((img) => {
            const src = abs(img.currentSrc || img.getAttribute('src') || img.getAttribute('data-src') || '');
            if (!src || seen.has(src)) return;
            seen.add(src);
            const rect = img.getBoundingClientRect();
            const w = Math.round(img.naturalWidth || rect.width || 0);
            const h = Math.round(img.naturalHeight || rect.height || 0);
            const ctx = getContext(img);
            const isSvg = /\\.svg(\\?.*)?$/i.test(src) || src.startsWith('data:image/svg+xml');
            candidates.push({
              ...ctx,
              mediaUrl: src,
              mediaType: isSvg ? 'svg' : 'image',
              alt: img.getAttribute('alt')?.trim() || '',
              title: ctx.nearbyHeading || img.getAttribute('alt')?.trim() || '',
              width: w,
              height: h,
              sourceUrl: ctx.linkHref || location.href,
              extractionMethod: 'chromium-img',
            });
          });

          // 3. Canvases
          root.querySelectorAll('canvas').forEach((canvas, idx) => {
            const rect = canvas.getBoundingClientRect();
            if (rect.width < 80 || rect.height < 60) return;
            try {
              const dataUrl = canvas.toDataURL('image/png');
              if (!dataUrl || dataUrl.length < 200 || seen.has(dataUrl)) return;
              seen.add(dataUrl);
              const ctx = getContext(canvas);
              candidates.push({
                ...ctx,
                mediaUrl: dataUrl,
                mediaType: 'canvas',
                title: ctx.nearbyHeading || 'Canvas Preview #' + (idx + 1),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
                sourceUrl: ctx.linkHref || location.href,
                extractionMethod: 'chromium-canvas',
              });
            } catch {}
          });

          // 4. Inline SVGs
          root.querySelectorAll('svg').forEach((svg) => {
            if (candidates.length >= 90) return;
            if (svg.parentElement?.closest('svg')) return;
            const rect = svg.getBoundingClientRect();
            const ctx = getContext(svg);
            if (!${assetLibHint}) {
              if (ctx.ariaHidden || ctx.inNav || ctx.inHeader || ctx.inFooter || ctx.inButton) return;
              if (rect.width < 48 || rect.height < 48) return;
              if (!ctx.inDemoOrPreview && !ctx.inCardOrGrid && rect.width < 160) return;
            }
            const clone = svg.cloneNode(true);
            if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
            if (!clone.getAttribute('viewBox') && rect.width > 0 && rect.height > 0) {
              clone.setAttribute('viewBox', '0 0 ' + Math.round(rect.width) + ' ' + Math.round(rect.height));
            }
            clone.setAttribute('width', '160');
            clone.setAttribute('height', '160');
            const markup = clone.outerHTML.replace(/currentColor/gi, '#e4e4e7');
            const dataUri = 'data:image/svg+xml;utf8,' + encodeURIComponent(markup);
            if (seen.has(dataUri)) return;
            seen.add(dataUri);
            candidates.push({
              ...ctx,
              mediaUrl: dataUri,
              mediaType: 'svg-inline',
              title: svg.getAttribute('aria-label') || ctx.nearbyHeading || svg.closest('[title]')?.getAttribute('title') || '',
              width: Math.round(rect.width || 24),
              height: Math.round(rect.height || 24),
              sourceUrl: ctx.linkHref || location.href,
              extractionMethod: 'chromium-svg',
            });
          });

          // 5. Live-rendered UI component preview containers (CSS-framework-agnostic: Tailwind, StyleX, CSS Modules, etc.)
          if (root === document) {
            const pathSegs = location.pathname.split('/').filter(Boolean);
            const isDetailPage = pathSegs.length >= 2;
            const pageH1 = document.querySelector('h1')?.innerText?.replace(/\\s+/g, ' ')?.trim()?.slice(0, 80) || '';
            const explicitSelector = '[data-preview], [data-demo], [data-example], [class*="preview"], [class*="demo"], [class*="showcase"], [class*="playground"], [class*="stage"], main [role="tabpanel"]:not([hidden]):not([data-state="inactive"])';

            let pageCaps = 0;
            const maxForPage = isDetailPage ? 2 : location.hostname.includes('uiverse.io') ? 10 : 6;
            const pickedBoxes = [];
            const mainRoot = document.querySelector('main, [role="main"], article') || document.body;

            // ReactBits.dev: capture only the primary .demo-container / .preview-stage (skip .pro-card-preview upsells)
            if (location.hostname.includes('reactbits.dev')) {
              const demoEl = document.querySelector('.demo-container') || document.querySelector('.preview-stage');
              if (demoEl) {
                const rect = demoEl.getBoundingClientRect();
                if (rect.width >= 200 && rect.height >= 120) {
                  const capId = 'dm-rb-0';
                  demoEl.setAttribute('data-dm-cap-id', capId);
                  captureTargets.push({
                    capId,
                    title: pageH1 || document.title.split('—')[0].trim() || 'React Bits Component',
                    nearbyText: '',
                    sourceUrl: location.href,
                  });
                  pickedBoxes.push(demoEl);
                  pageCaps = maxForPage;
                }
              }
            }

            // Uiverse.io individual element cards (<article> with /author/slug link)
            if (location.hostname.includes('uiverse.io')) {
              const articles = Array.from(document.querySelectorAll('article'));
              const segLabel = (pathSegs[0] || 'elements').replace(/s$/i, '');
              for (const art of articles) {
                if (pageCaps >= maxForPage) break;
                const elLink = Array.from(art.querySelectorAll('a[href]')).find((a) => {
                  try {
                    const p = new URL(a.href).pathname;
                    const segs = p.split('/').filter(Boolean);
                    return segs.length === 2 && segs[0] !== 'profile' && segs[0] !== 'blog' && segs[0] !== 'ui' && segs[0] !== 'elements';
                  } catch {
                    return false;
                  }
                });
                if (!elLink) continue;
                const artRect = art.getBoundingClientRect();
                const wrapper = art.querySelector('.clickable-wrapper');
                const wrapRect = wrapper ? wrapper.getBoundingClientRect() : null;
                const box = wrapRect && wrapRect.width >= 100 && wrapRect.height >= 60 ? wrapper : art;
                const rect = box.getBoundingClientRect();
                if (rect.width < 100 || rect.height < 60 || rect.width > 700 || rect.height > 700) continue;
                const capId = 'dm-uiverse-' + captureTargets.length;
                box.setAttribute('data-dm-cap-id', capId);
                let author = '';
                try {
                  author = new URL(elLink.href).pathname.split('/').filter(Boolean)[0] || '';
                } catch {}
                captureTargets.push({
                  capId,
                  title: author ? 'Uiverse ' + segLabel + ' by ' + author : 'Uiverse ' + segLabel,
                  nearbyText: '',
                  sourceUrl: elLink.href,
                });
                pickedBoxes.push(art);
                pageCaps += 1;
              }
            }

            const isValidPreviewBox = (box, strictStyleCheck = false) => {
              if (!box || box === document.body || box === mainRoot) return false;
              if (box.closest('nav, header, footer, aside, [class*="sidebar"], [class*="sidenav"]')) return false;
              if (pickedBoxes.some((prev) => prev.contains(box) || box.contains(prev))) return false;
              if (box.getAttribute('role') === 'tabpanel') {
                const state = box.getAttribute('data-state');
                if ((state && state !== 'active') || box.hasAttribute('hidden') || box.getAttribute('aria-hidden') === 'true') return false;
              }

              const textContent = (box.innerText || '').trim();
              // Skip code blocks, API props tables, and CLI install snippets
              if (box.querySelector('pre code')) return false;
              if (/^(?:npm|npx|pnpm|yarn|bun)\\s+(?:i|install|add|dlx|shadcn)/i.test(textContent) && textContent.length < 240) return false;
              const tbl = box.querySelector('table');
              if (tbl && tbl.rows && tbl.rows.length >= 3) return false;
              // Skip prose-heavy documentation paragraphs
              if (textContent.length > 900) return false;

              const rect = box.getBoundingClientRect();
              if (rect.width < 140 || rect.height < 64 || rect.width > 1120 || rect.height > 740) return false;
              // Avoid full-page wrappers
              if (rect.height > (window.innerHeight || 900) * 0.88 && rect.width > (window.innerWidth || 1280) * 0.78) return false;

              const interactiveControls = box.querySelectorAll('button, input, select, textarea, canvas, [role="slider"], [role="switch"], [role="tablist"], [role="button"], [role="checkbox"], [role="radio"], [role="combobox"], [role="menuitem"], [role="dialog"], [role="alert"], [role="status"]').length;
              const hasBareSingleImgOnly = box.querySelectorAll('img, video').length > 0 && interactiveControls === 0 && textContent.length < 40;
              if (hasBareSingleImgOnly) return false;
              if (interactiveControls < 1) return false;

              if (strictStyleCheck) {
                if (/\\b(pricing|per month|\\/mo\\b|billed annually|get started|subscribe|free plan|pro plan|enterprise|testimonials?|frequently asked)\\b/i.test(textContent)) return false;
                const richControls = box.querySelectorAll('input, select, textarea, canvas, [role="slider"], [role="switch"], [role="tablist"], [role="checkbox"], [role="radio"], [role="combobox"], [role="menuitem"], [role="dialog"]').length;
                if (richControls === 0 && box.querySelectorAll('p, li').length >= 2) return false;
                const cs = window.getComputedStyle(box);
                const borderW = parseFloat(cs.borderTopWidth || '0') + parseFloat(cs.borderBottomWidth || '0');
                const radius = parseFloat(cs.borderTopLeftRadius || '0');
                const bg = cs.backgroundColor || '';
                const hasDistinctBg = bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
                const hasBorderOrCard = (borderW >= 1 && radius >= 4) || (hasDistinctBg && radius >= 6);
                if (!hasBorderOrCard) return false;
              }
              return true;
            };

            const addPreviewBox = (box) => {
              pickedBoxes.push(box);
              const capId = 'dm-cap-' + (++capCounter);
              box.setAttribute('data-dm-cap-id', capId);
              const ctx = getContext(box);
              pageCaps++;
              captureTargets.push({
                ...ctx,
                capId,
                isDetailPage,
                title: pageH1 || ctx.nearbyHeading || 'Component Preview',
                sourceUrl: location.href,
              });
            };

            // Pass A: explicit semantic preview/demo/tabpanel containers
            root.querySelectorAll(explicitSelector).forEach((box) => {
              if (captureTargets.length >= ${maxCaptures} || pageCaps >= maxForPage) return;
              if (isValidPreviewBox(box, false)) addPreviewBox(box);
            });

            // Pass B (CSS-framework-agnostic fallback for StyleX, CSS Modules, Emotion, etc.):
            // find bordered/rounded live component preview boxes inside <main> using computed styles!
            if (isDetailPage && pageCaps === 0 && mainRoot) {
              const candidatesBoxes = Array.from(mainRoot.querySelectorAll('section, div, figure')).slice(0, 220);
              for (const box of candidatesBoxes) {
                if (captureTargets.length >= ${maxCaptures} || pageCaps >= maxForPage) break;
                if (isValidPreviewBox(box, true)) {
                  addPreviewBox(box);
                }
              }
            }
          }
        }

        return {
          pageTitle: document.title || '',
          pageUrl: location.href,
          candidates,
          captureTargets,
        };
      })();
    `);
    } catch {
      continue;
    }
    if (!domResult) continue;

    const pageContext = {
      url: domResult.pageUrl || pageUrl,
      title: domResult.pageTitle || site.name,
    };

    // Capture individual live-rendered component containers FIRST (including interactive trigger states!)
    let pageCapturedCount = 0;
    if (items.length < maxItems && (domResult.captureTargets || []).length > 0 && !win.isDestroyed()) {
      ensureDirs();
      for (let i = 0; i < domResult.captureTargets.length && items.length < maxItems; i++) {
        if (signal?.aborted || win.isDestroyed()) break;
        const target = domResult.captureTargets[i];
        try {
          const captureRect = await win.webContents.executeJavaScript(`
            (async () => {
              const el = document.querySelector('[data-dm-cap-id="${target.capId}"]');
              if (!el) return null;
              el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' });
              await new Promise((r) => setTimeout(r, 140));

              const vw = window.innerWidth || 1280;
              const vh = window.innerHeight || 900;

              // Interactive trigger support: if this is an interactive component preview (e.g. button/toast/popover/dialog/menu),
              // click the primary demo trigger button to reveal live feedback messages/toasts/popovers before capture!
              const titleAndPath = (document.title + ' ' + location.pathname).toLowerCase();
              const isInteractiveReveal = /\\b(toast|message|alert|notify|notification|dialog|modal|popover|dropdown|menu|sheet|drawer|confirm|action|morph|tooltip|snackbar|sonner|reaction|swipe|hold|button|copy)\\b/.test(titleAndPath);
              const toolbarBtnRe = /^(copy|copy code|code|preview|reset|replay|theme|dark|light|install|cli|v0|open in|github|share|docs|documentation|next|prev|previous|back|fullscreen|expand|collapse|pro|upgrade|get pro)$/i;
              const toolbarWordRe = /\\b(copy|share|github|docs|next|prev|back)\\b/i;

              let overlayRect = null;
              if (isInteractiveReveal) {
                const demoBtns = Array.from(el.querySelectorAll('button, [role="button"]')).filter((b) => {
                  if (b.disabled) return false;
                  const br = b.getBoundingClientRect();
                  if (br.width < 28 || br.height < 20) return false;
                  const txt = (b.innerText || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
                  if (toolbarBtnRe.test(txt) || toolbarWordRe.test(txt)) return false;
                  return true;
                });
                if (demoBtns.length > 0) {
                  try {
                    demoBtns[0].click();
                    await new Promise((r) => setTimeout(r, 380));
                    // Check if a floating toast, alert, status message, dialog, popover, or menu appeared
                    const overlays = Array.from(document.querySelectorAll('[role="status"], [role="alert"], [role="dialog"], [role="menu"], [data-sonner-toast], [data-state="open"], [aria-live="polite"], [aria-live="assertive"]'));
                    for (const ov of overlays) {
                      if (ov.closest('nav, header, footer, aside')) continue;
                      const or = ov.getBoundingClientRect();
                      if (or.width >= 60 && or.height >= 24 && or.bottom > 0 && or.top < vh && or.right > 0 && or.left < vw) {
                        overlayRect = { left: or.left, top: or.top, right: or.right, bottom: or.bottom };
                        break;
                      }
                    }
                  } catch {}
                }
              }

              // Reject loading spinners, "coming soon" placeholders, and empty wrappers
              const boxText = (el.innerText || '').replace(/\\s+/g, ' ').trim();
              if (/\\b(coming soon|under construction)\\b/i.test(boxText) && boxText.length < 120) return null;
              if (el.querySelector('.animate-spin, [role="progressbar"], [aria-busy="true"]') && boxText.length < 25) return null;

              const r = el.getBoundingClientRect();
              let left = r.left;
              let top = r.top;
              let right = r.right;
              let bottom = r.bottom;

              // If a triggered message/popover/toast appeared close to the preview, include it in the capture frame
              if (overlayRect) {
                const distY = Math.max(0, overlayRect.top - bottom, top - overlayRect.bottom);
                const distX = Math.max(0, overlayRect.left - right, left - overlayRect.right);
                if (distY < 260 && distX < 260) {
                  left = Math.min(left, overlayRect.left - 8);
                  top = Math.min(top, overlayRect.top - 8);
                  right = Math.max(right, overlayRect.right + 8);
                  bottom = Math.max(bottom, overlayRect.bottom + 8);
                }
              }

              const x = Math.max(0, Math.round(left));
              const y = Math.max(0, Math.round(top));
              const rx = Math.min(vw, Math.round(right));
              const by = Math.min(vh, Math.round(bottom));
              const width = rx - x;
              const height = by - y;
              if (width < 100 || height < 60) return null;
              return { x, y, width, height };
            })();
          `);

          if (!captureRect) continue;

          const image = await win.webContents.capturePage(captureRect);
          const pngBuf = image.toPNG();
          if (!pngBuf || pngBuf.length < 2200) continue;

          // Reject blank/uniform-color boxes and tiny spinner-only captures using 24x24 pixel variance
          try {
            const thumb = image.resize({ width: 24, height: 24 });
            const bmp = thumb.toBitmap();
            if (bmp && bmp.length >= 16) {
              const r0 = bmp[0];
              const g0 = bmp[1];
              const b0 = bmp[2];
              let diffCount = 0;
              const totalPx = Math.floor(bmp.length / 4);
              for (let p = 0; p < bmp.length; p += 4) {
                if (
                  Math.abs(bmp[p] - r0) > 14 ||
                  Math.abs(bmp[p + 1] - g0) > 14 ||
                  Math.abs(bmp[p + 2] - b0) > 14
                ) {
                  diffCount += 1;
                }
              }
              if (totalPx > 0 && diffCount / totalPx < 0.03) continue;
            }
          } catch {}

          const filename = `comp-${site.id}-${hashContent(pngBuf).slice(0, 8)}.png`;
          const targetPath = path.join(UPLOADS_DIR, filename);
          await fs.promises.writeFile(targetPath, pngBuf, { flag: 'wx' }).catch(() => {});

          const { category, subcategory } = inferCategoryAndSubcategory(
            `${target.title} ${target.sourceUrl}`,
            site.category || 'UI component',
            'screenshot'
          );

          const capMeta = resolveComponentMetadata({
            nearbyHeading: target.title === 'Component Preview' ? '' : target.title,
            nearbyText: target.nearbyText,
            sourceUrl: target.sourceUrl || pageUrl,
            siteName: site.name,
            category,
            subcategory,
          });

          const capItem = {
            id: `disc-cap-${site.id}-${uIdx}-${i}-${hashContent(pngBuf).slice(0, 6)}`,
            title: capMeta.title,
            description: capMeta.description || `Interactive component preview from ${site.name}`,
            sourceUrl: target.sourceUrl || pageUrl,
            platform: 'web',
            siteId: site.id,
            siteName: site.name,
            sourceLibrary: site.name,
            category,
            subcategory: subcategory || 'Component Preview',
            tags: ['component', 'preview', 'interactive', siteTag],
            palette: [],
            mediaUrl: `/uploads/${filename}`,
            mediaType: 'image',
            dimensions: { width: captureRect.width, height: captureRect.height },
            extractionMethod: 'chromium-component-capture',
            isDiscover: true,
          };

          if (!deduplicator.has(capItem)) {
            deduplicator.add(capItem);
            items.push(capItem);
            pageCapturedCount++;
          }
        } catch {
          // ignore individual capture failure
        }
      }
    }

    // Extract DOM candidates (videos, canvases, images, SVGs).
    // On detail pages or Uiverse element catalog pages, skip stray inner raster images / ad banners!
    const isDetailPageUrl = (() => {
      try {
        const u = new URL(domResult.pageUrl || pageUrl);
        if (u.hostname.includes('uiverse.io') || u.hostname.includes('reactbits.dev')) return true;
        return u.pathname.split('/').filter(Boolean).length >= 2;
      } catch {
        return false;
      }
    })();

    for (let i = 0; i < (domResult.candidates || []).length; i++) {
      if (items.length >= maxItems) break;
      const cand = domResult.candidates[i];
      if (isDetailPageUrl && pageCapturedCount > 0 && cand.extractionMethod === 'chromium-img') {
        continue;
      }
      const evalRes = evaluateVisualContext({
        ...cand,
        site,
        pageContext,
      });
      if (!evalRes.accepted) continue;

      const { category, subcategory } = inferCategoryAndSubcategory(
        `${cand.title} ${cand.sourceUrl} ${cand.nearbyHeading}`,
        site.category || 'UI component',
        cand.mediaType
      );

      const meta = resolveComponentMetadata({
        nearbyHeading: cand.nearbyHeading,
        containerLabel: cand.title,
        nearbyText: cand.nearbyText,
        alt: cand.alt,
        sourceUrl: cand.sourceUrl || site.url,
        siteName: site.name,
        category,
        subcategory,
      });

      let finalMediaUrl = cand.mediaUrl;
      // Save canvas data:image/png to local uploads instead of bloating discover-cache.json with base64 strings
      if (cand.mediaType === 'canvas' && typeof finalMediaUrl === 'string' && finalMediaUrl.startsWith('data:image/png;base64,')) {
        try {
          const pngBuf = Buffer.from(finalMediaUrl.slice('data:image/png;base64,'.length), 'base64');
          if (pngBuf.length < 1800) continue;
          ensureDirs();
          const filename = `comp-canvas-${site.id}-${hashContent(pngBuf).slice(0, 8)}.png`;
          const targetPath = path.join(UPLOADS_DIR, filename);
          await fs.promises.writeFile(targetPath, pngBuf, { flag: 'wx' }).catch(() => {});
          finalMediaUrl = `/uploads/${filename}`;
        } catch {
          continue;
        }
      }

      const item = {
        id: `disc-spa-${site.id}-${i}-${hashContent(finalMediaUrl).slice(0, 6)}`,
        title: meta.title,
        description: meta.description,
        rawMetadata: meta.rawMetadata,
        sourceUrl: cand.sourceUrl || site.url,
        platform: 'web',
        siteId: site.id,
        siteName: site.name,
        sourceLibrary: site.name,
        category,
        subcategory,
        tags: ['site', siteTag],
        palette: [],
        mediaUrl: finalMediaUrl,
        mediaType: cand.mediaType === 'video' ? 'video' : 'image',
        dimensions:
          cand.width > 0 && cand.height > 0
            ? { width: cand.width, height: cand.height }
            : undefined,
        extractionMethod: cand.extractionMethod,
        contextScore: evalRes.score,
        isDiscover: true,
      };

      if (!deduplicator.has(item)) {
        deduplicator.add(item);
        items.push(item);
      }
    }
    } // end targetUrls loop

    return items;
  } catch {
    return items || [];
  } finally {
    if (signal && onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
    if (win && !win.isDestroyed()) win.destroy();
    if (scraperSession) {
      scraperSession.clearStorageData().catch(() => {});
    }
    if (slotAcquired) {
      releaseBrowserSlot();
    }
  }
}

module.exports = { scrapeSiteWithBrowser };
