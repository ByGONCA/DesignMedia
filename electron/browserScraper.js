const { BrowserWindow, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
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

function createIsolatedScraperSession() {
  const partName = `dm-scraper-${uuidv4().slice(0, 8)}`;
  const ses = session.fromPartition(partName, { cache: false });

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
      if (cached && Date.now() - cached.ts < 1000) {
        return callback({ cancel: !cached.valid });
      }

      validatePublicUrl(reqUrl, { resolveDns: true })
        .then((res) => {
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
    maxCaptures = 12,
    maxScrollSteps = 10,
    scrollStepPx = 750,
    scrollWaitMs = 350,
    maxScrollDurationMs = 6500,
  } = options;
  let win = null;
  let onAbort = null;
  let scraperSession = null;

  const targetUrls = Array.isArray(urls) && urls.length > 0 ? urls : [site.url];
  const items = [];

  try {
    const check = await validatePublicUrl(targetUrls[0], { resolveDns: true });
    if (!check.valid) return [];
    if (signal?.aborted) return [];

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

    for (let uIdx = 0; uIdx < targetUrls.length; uIdx++) {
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
      await new Promise((r) => setTimeout(r, uIdx === 0 ? 1800 : 1400));
      if (signal?.aborted || win.isDestroyed()) break;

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
          const nearbyHeading = headingEl ? headingEl.innerText.trim().slice(0, 100) : '';
          const descEl = card?.querySelector('p, [class*="desc"], [class*="subtitle"]');
          const nearbyText = descEl ? descEl.innerText.trim().slice(0, 160) : '';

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
            if (!${assetLibHint} && !ctx.inDemoOrPreview && !ctx.inCardOrGrid && rect.width < 48) return;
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

          // 5. Live-rendered UI component preview containers (top-level document only for capturePage)
          if (root === document) {
            const isDetailPage = /\\/(components?|docs\\/components?|blocks?|motion|screens?)\\/[^\\/]+/i.test(location.pathname);
            const pageH1 = document.querySelector('h1')?.innerText?.trim()?.slice(0, 80) || '';
            const selector = isDetailPage
              ? '[class*="preview"], [class*="demo"], [class*="showcase"], [class*="playground"], [data-preview], main [role="tabpanel"], main [class*="rounded-lg"][class*="border"], main [class*="rounded-xl"][class*="border"]'
              : '[class*="preview"], [class*="demo"], [class*="showcase"], [class*="playground"], [data-preview]';

            let pageCaps = 0;
            const maxForPage = isDetailPage ? 2 : ${maxCaptures};

            root.querySelectorAll(selector).forEach((box) => {
              if (captureTargets.length >= ${maxCaptures} || pageCaps >= maxForPage) return;
              if (box.closest('nav, header, footer')) return;
              if (box.querySelector('img, video')) return;
              if (box.querySelector('pre code') && box.innerText.includes('import ')) return;
              const rect = box.getBoundingClientRect();
              if (rect.width < 120 || rect.height < 60 || rect.width > 1150 || rect.height > 780) return;
              const uiControls = box.querySelectorAll('button, input, select, textarea, canvas, svg, [role="slider"], [role="switch"], [role="tablist"], div').length;
              if (uiControls < 4) return;

              const capId = 'dm-cap-' + (++capCounter);
              box.setAttribute('data-dm-cap-id', capId);
              const ctx = getContext(box);
              pageCaps++;
              captureTargets.push({
                ...ctx,
                capId,
                title: ctx.nearbyHeading || pageH1 || 'Component Preview',
                sourceUrl: ctx.linkHref || location.href,
              });
            });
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

    for (let i = 0; i < (domResult.candidates || []).length; i++) {
      if (items.length >= maxItems) break;
      const cand = domResult.candidates[i];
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

      const item = {
        id: `disc-spa-${site.id}-${i}-${hashContent(cand.mediaUrl).slice(0, 6)}`,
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
        mediaUrl: cand.mediaUrl,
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

    // Capture individual live-rendered component containers using post-scroll bounding rects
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
              await new Promise((r) => setTimeout(r, 120));
              const r = el.getBoundingClientRect();
              const vw = window.innerWidth || 1280;
              const vh = window.innerHeight || 900;
              const x = Math.max(0, Math.round(r.left));
              const y = Math.max(0, Math.round(r.top));
              const right = Math.min(vw, Math.round(r.right));
              const bottom = Math.min(vh, Math.round(r.bottom));
              const width = right - x;
              const height = bottom - y;
              if (width < 100 || height < 60) return null;
              return { x, y, width, height };
            })();
          `);

          if (!captureRect) continue;

          const image = await win.webContents.capturePage(captureRect);
          const pngBuf = image.toPNG();
          if (!pngBuf || pngBuf.length < 1500) continue;

          const filename = `comp-${site.id}-${uuidv4().slice(0, 8)}.png`;
          fs.writeFileSync(path.join(UPLOADS_DIR, filename), pngBuf);

          const { category, subcategory } = inferCategoryAndSubcategory(
            `${target.title} ${target.sourceUrl}`,
            site.category || 'UI component',
            'screenshot'
          );

          items.push({
            id: `disc-cap-${site.id}-${i}-${uuidv4().slice(0, 6)}`,
            title: (target.title || `${site.name} Component`).slice(0, 80),
            description: target.nearbyText || `Rendered component from ${site.name}`,
            sourceUrl: target.sourceUrl || site.url,
            platform: 'web',
            siteId: site.id,
            siteName: site.name,
            sourceLibrary: site.name,
            category,
            subcategory: subcategory || 'Component Preview',
            tags: ['component', 'preview', siteTag],
            palette: [],
            mediaUrl: `/uploads/${filename}`,
            mediaType: 'image',
            dimensions: { width: captureRect.width, height: captureRect.height },
            extractionMethod: 'chromium-component-capture',
            isDiscover: true,
          });
        } catch {
          // ignore individual capture failure
        }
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
  }
}

module.exports = { scrapeSiteWithBrowser };
