const fs = require('fs');
const path = require('path');
const { DATA_DIR, atomicWriteJson } = require('./store');

const {
  fetchHtml,
  fetchJson,
  normalizeUrl,
  ResourceDeduplicator,
  saveCrawlProgress,
} = require('./scraper/utils');
const { isHardJunkUrl, isCleanDiscoverItem } = require('./scraper/contextFilter');
const { extractVisualsFromHtml } = require('./scraper/extractor');
const {
  discoverFromSitemap,
  discoverCandidatePages,
  detectContentPrefixes,
  isMarketingLandingRoot,
} = require('./scraper/discovery');
const { findMatchingAdapter, enrichWithShadcnRegistry } = require('./scraper/adapters');
const {
  DEFAULT_CRAWL_CONFIG,
  CoverageTracker,
  loadAllCoverage,
  persistSiteCoverage,
} = require('./scraper/coverage');
const { loadAllHealth, recordSourceAttempt, shouldSkipForBackoff } = require('./scraper/sourceHealth');
const { extractControlledTags } = require('./scraper/tagger');
const { ensureItemProperties } = require('./schema');

const DISCOVER_CACHE_PATH = path.join(DATA_DIR, 'discover-cache.json');
let discoverCache = { ts: 0, items: [] };
let discoverCacheMtimeMs = 0;
let activeCrawlController = null;
let crawlProgressState = { status: 'idle', completedSources: 0, totalSources: 0, totalItems: 0 };
const activeResumeControllers = new Set();
const activeSiteCrawls = new Map();

async function reloadDiscoverCacheFromDisk(forceRead = false) {
  try {
    const stat = await fs.promises.stat(DISCOVER_CACHE_PATH).catch(() => null);
    if (!stat) return false;
    if (!forceRead && stat.mtimeMs <= discoverCacheMtimeMs && discoverCache.items.length > 0) {
      return false;
    }
    const raw = await fs.promises.readFile(DISCOVER_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
    const valid = [];
    for (const it of rawItems) {
      if (isValidCachedItem(it)) {
        ensureItemProperties(it);
        valid.push(it);
      }
    }
    discoverCache = { ts: parsed?.ts || stat.mtimeMs || Date.now(), items: valid };
    discoverCacheMtimeMs = stat.mtimeMs;
    return true;
  } catch {
    return false;
  }
}

function getCrawlProgress() {
  return {
    ...crawlProgressState,
    running: Boolean(activeCrawlController),
    cachedItemsCount: discoverCache.items.length,
  };
}

function getDiscoverCacheItems() {
  return discoverCache.items || [];
}

function isValidCachedItem(item) {
  return isCleanDiscoverItem(item);
}

function compactDiscoverItem(item) {
  if (!item || typeof item !== 'object') return item;
  const clean = item.rawMetadata ? (({ rawMetadata, ...rest }) => rest)(item) : item;
  return ensureItemProperties(clean);
}

async function loadDiskCacheAsync() {
  try {
    const raw = await fs.promises.readFile(DISCOVER_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
      const stat = await fs.promises.stat(DISCOVER_CACHE_PATH).catch(() => null);
      discoverCache = {
        ts: parsed.ts || 0,
        items: parsed.items.filter(isValidCachedItem).map(compactDiscoverItem),
      };
      if (stat) discoverCacheMtimeMs = stat.mtimeMs;
    }
  } catch {
    // ignore
  }
}
loadDiskCacheAsync();

async function fetchGodlyFeed(signal = null) {
  const adapter = findMatchingAdapter({ name: 'Godly', url: 'https://godly.website' }, 'https://godly.website');
  if (!adapter) return [];
  return adapter.extract({
    site: { id: 'godly', name: 'Godly', url: 'https://godly.website', category: 'Landing page' },
    signal,
    deduplicator: new ResourceDeduplicator(),
  });
}

async function fetchOnePageLove(signal = null) {
  const adapter = findMatchingAdapter({ name: 'One Page Love', url: 'https://onepagelove.com' }, 'https://onepagelove.com');
  if (!adapter) return [];
  return adapter.extract({
    site: { id: 'onepagelove', name: 'One Page Love', url: 'https://onepagelove.com', category: 'Landing page' },
    signal,
    deduplicator: new ResourceDeduplicator(),
  });
}

async function fetchLapaNinja(signal = null) {
  const adapter = findMatchingAdapter({ name: 'Lapa Ninja', url: 'https://www.lapa.ninja' }, 'https://www.lapa.ninja');
  if (!adapter) return [];
  return adapter.extract({
    site: { id: 'lapaninja', name: 'Lapa Ninja', url: 'https://www.lapa.ninja', category: 'Landing page' },
    signal,
    deduplicator: new ResourceDeduplicator(),
  });
}

async function fetchFreeApiSocial(settings, signal = null) {
  const baseUrl = (settings?.freeApiUrl || '').trim().replace(/\/$/, '');
  const apiKey = (settings?.freeApiKey || '').trim();
  if (!baseUrl) return [];

  try {
    const json = await fetchJson(baseUrl, {
      signal,
      headers: apiKey ? { Authorization: `Bearer ${apiKey}`, 'x-api-key': apiKey } : {},
    });
    if (!json) return [];
    const rows = Array.isArray(json) ? json : json.data || json.items || json.results || [];
    if (!Array.isArray(rows)) return [];

    return rows
      .slice(0, 30)
      .map((row, idx) => {
        const mediaUrl = row.video || row.image || row.mediaUrl || row.thumbnail || '';
        const isVideo = /\.(mp4|webm|mov)(\?.*)?$/i.test(mediaUrl);
        return {
          id: `disc-freeapi-${row.id || idx}`,
          title: row.title || row.text?.slice(0, 70) || 'Social Design Inspiration',
          description: row.description || row.text || '',
          sourceUrl: row.url || row.link || '',
          platform: row.platform || 'web',
          category: isVideo ? 'Launch video' : row.category || 'UI component',
          tags: Array.isArray(row.tags) ? row.tags : ['freeapi'],
          palette: [],
          mediaUrl,
          mediaType: isVideo ? 'video' : 'image',
          extractionMethod: 'api:freeapi',
          isDiscover: true,
        };
      })
      .filter((it) => !isHardJunkUrl(it.mediaUrl));
  } catch {
    return [];
  }
}

async function crawlSiteContents(site, signal = null, customConfig = {}) {
  const lockKey = site?.id || site?.url || 'unknown';
  const existing = activeSiteCrawls.get(lockKey);
  if (existing && !existing.signal?.aborted) {
    return existing.promise;
  }
  const entry = { promise: null, signal };
  const promise = _crawlSiteContentsInternal(site, signal, customConfig).finally(() => {
    if (activeSiteCrawls.get(lockKey) === entry) {
      activeSiteCrawls.delete(lockKey);
    }
  });
  entry.promise = promise;
  activeSiteCrawls.set(lockKey, entry);
  return promise;
}

async function _crawlSiteContentsInternal(site, signal = null, customConfig = {}) {
  const config = { ...DEFAULT_CRAWL_CONFIG, ...customConfig };
  if (!config.ignoreBackoff && !config.resume && shouldSkipForBackoff(site?.id || site?.url)) {
    return [];
  }
  const coverage = new CoverageTracker(site, config);
  if (config.resume) {
    const prev = loadAllCoverage()?.sites?.[coverage.siteId];
    if (prev) coverage.seedFromPrevious(prev);
  }
  const deduplicator = new ResourceDeduplicator();
  const results = [];

  const pushAlreadyDeduped = (item) => {
    if (!item || !coverage.canAcceptCategory(item.category)) return false;
    if (results.length >= config.maxResourcesPerSite) {
      coverage.limitReason = 'resource_limit_reached';
      return false;
    }
    results.push(item);
    coverage.recordExtracted(item);
    return true;
  };

  const pushItem = (item) => {
    if (!item || !coverage.canAcceptCategory(item.category)) return false;
    if (results.length >= config.maxResourcesPerSite) {
      coverage.limitReason = 'resource_limit_reached';
      return false;
    }
    if (!deduplicator.has(item)) {
      deduplicator.add(item);
      results.push(item);
      coverage.recordExtracted(item);
      return true;
    }
    coverage.recordDuplicate(1);
    return false;
  };

  try {
    if (signal?.aborted) {
      coverage.finalize({ cancelled: true });
      persistSiteCoverage(coverage.toSummary());
      return [];
    }

    // 0. Dedicated browse-elements fast path for Uiverse (individual live CSS/Tailwind elements, never homepage collage)
    if (
      /uiverse\.io/i.test(site.url || '') &&
      !signal?.aborted &&
      typeof global.designmediaBrowserScrape === 'function'
    ) {
      coverage.browserUsed = true;
      const uiverseItems = await global.designmediaBrowserScrape(site, {
        signal,
        urls: [
          'https://uiverse.io/elements',
          'https://uiverse.io/buttons',
          'https://uiverse.io/cards',
          'https://uiverse.io/inputs',
          'https://uiverse.io/loaders',
        ],
        maxItems: Math.min(40, config.maxResourcesPerSite),
        maxBrowserPages: 5,
        discoverSidebar: false,
      });
      for (const item of uiverseItems) {
        if (deduplicator.has(item)) continue;
        deduplicator.add(item);
        results.push(item);
        coverage.recordExtracted(item);
      }
      persistSiteCoverage(coverage.toSummary());
      recordSourceAttempt(site, { ok: results.length > 0, count: results.length, method: 'browser:uiverse' });
      return results;
    }

    // 0b. Dedicated live Chromium capture for React Bits (real .demo-container previews, never static /og/ cards)
    if (
      /reactbits\.dev/i.test(site.url || '') &&
      !signal?.aborted &&
      typeof global.designmediaBrowserScrape === 'function'
    ) {
      coverage.browserUsed = true;
      const rbItems = await global.designmediaBrowserScrape(site, {
        signal,
        urls: [
          'https://reactbits.dev/text-animations/tech-text',
          'https://reactbits.dev/text-animations/blur-text',
          'https://reactbits.dev/components/dock',
          'https://reactbits.dev/components/spotlight-card',
          'https://reactbits.dev/components/magic-bento',
          'https://reactbits.dev/components/flowing-menu',
          'https://reactbits.dev/backgrounds/aurora',
          'https://reactbits.dev/backgrounds/silk',
        ],
        maxItems: Math.min(30, config.maxResourcesPerSite),
        maxBrowserPages: config.maxBrowserPagesPerDomain,
        discoverSidebar: true,
      });
      for (const item of rbItems) {
        if (deduplicator.has(item)) continue;
        deduplicator.add(item);
        results.push(item);
        coverage.recordExtracted(item);
      }
      persistSiteCoverage(coverage.toSummary());
      recordSourceAttempt(site, { ok: results.length > 0, count: results.length, method: 'browser:reactbits' });
      return results;
    }

    // 1. Check if a specialized adapter matches this site
    const adapter = findMatchingAdapter(site, site.url);
    if (adapter) {
      coverage.requestsUsed += 1;
      const adapterItems = await adapter.extract({
        site,
        signal,
        deduplicator,
        config,
        coverage,
      });
      for (const it of adapterItems) {
        if (results.length >= config.maxResourcesPerSite) {
          coverage.limitReason = 'resource_limit_reached';
          break;
        }
        results.push(it);
      }
      if (results.length >= 25) {
        if (results.length >= config.maxResourcesPerSite) {
          coverage.limitReason = 'resource_limit_reached';
        }
        const summary = coverage.finalize({ cancelled: Boolean(signal?.aborted) });
        persistSiteCoverage(summary);
        if (!signal?.aborted) {
          recordSourceAttempt(site, {
            extractedCount: results.length,
            elapsedMs: summary.elapsedMs,
            coverageStatus: summary.status,
          });
        }
        return results;
      }
    }

    let origin = site.url;
    try {
      origin = new URL(site.url).origin;
    } catch {
      // ignore
    }

    // 2. Discover from sitemap.xml in parallel with root HTML fetch
    const rootNorm = normalizeUrl(site.url);
    coverage.markVisited(rootNorm);
    coverage.requestsUsed += 2;
    const [{ html: rootHtml, finalUrl }, sitemapPages] = await Promise.all([
      fetchHtml(site.url, { signal }),
      discoverFromSitemap(origin, site, coverage.visitedPages, signal, 120),
    ]);

    for (const sp of sitemapPages) {
      coverage.addDiscoveredPage(sp);
    }

    let looksLikeSpa = false;
    let detailExtractedCount = 0;
    let innerExtractedCount = 0;
    let rootFallbackItems = [];
    let skippedMarketingRoot = false;

    if (rootHtml) {
      const htmlPages = discoverCandidatePages(
        rootHtml,
        finalUrl || site.url,
        site,
        coverage.visitedPages,
        { maxPages: 60 }
      );
      for (const hp of htmlPages) coverage.addDiscoveredPage(hp);

      const allDiscovered = Array.from(coverage.discoveredPages.values());
      const { strongPrefixes } = detectContentPrefixes(allDiscovered.map((p) => p.url));
      const rootIsMarketing = isMarketingLandingRoot(
        rootHtml,
        finalUrl || site.url,
        allDiscovered,
        strongPrefixes
      );

      // Extract root visuals only if root is itself a visual gallery/feed,
      // OR keep them as fallback if inner catalog/component pages yield < 3 items.
      const rootDedup = rootIsMarketing ? new ResourceDeduplicator() : deduplicator;
      const extractedRoot = extractVisualsFromHtml({
        html: rootHtml,
        pageUrl: finalUrl || site.url,
        site,
        deduplicator: rootDedup,
      });
      if (extractedRoot.stats) {
        coverage.recordRejected(extractedRoot.stats.rejected);
        coverage.recordDuplicate(extractedRoot.stats.duplicates);
      }

      if (rootIsMarketing) {
        skippedMarketingRoot = true;
        rootFallbackItems = extractedRoot.items;
      } else {
        for (const it of extractedRoot.items) pushAlreadyDeduped(it);
      }

      looksLikeSpa =
        extractedRoot.items.length < 5 &&
        (/<div[^>]+id=["'](?:root|app|__next)["']/i.test(rootHtml) ||
          /self\.__next_f|data-reactroot|__NUXT__/i.test(rootHtml));
    } else {
      looksLikeSpa = true;
    }

    // 3a. Enter top Hub / Catalog entry pages FIRST (e.g. /components, /blocks, /screens, /templates, /showcase, /explore)
    // so we immediately discover their full sidebar / catalog tree before spending crawl budget!
    const initialHubs = coverage
      .getUnvisitedPages()
      .filter((p) => p.isHubPage || p.inSidebar)
      .slice(0, 4);

    if (initialHubs.length > 0 && coverage.checkBudget(signal)) {
      await Promise.all(
        initialHubs.map(async (hub) => {
          if (!coverage.checkBudget(signal)) return;
          coverage.markVisited(hub.normUrl);
          coverage.requestsUsed += 1;
          const { html: hubHtml, finalUrl: hubFinalUrl } = await fetchHtml(hub.url, { signal });
          if (!hubHtml) {
            coverage.markFailed(hub.normUrl);
            return;
          }
          const sidebarAndCatalogPages = discoverCandidatePages(
            hubHtml,
            hubFinalUrl || hub.url,
            site,
            coverage.visitedPages,
            { maxPages: 80 }
          );
          for (const dp of sidebarAndCatalogPages) coverage.addDiscoveredPage(dp);

          const extractedHub = extractVisualsFromHtml({
            html: hubHtml,
            pageUrl: hubFinalUrl || hub.url,
            site,
            pageCategory: hub.category,
            deduplicator,
          });
          if (extractedHub.stats) {
            coverage.recordRejected(extractedHub.stats.rejected);
            coverage.recordDuplicate(extractedHub.stats.duplicates);
          }
          for (const it of extractedHub.items) {
            if (pushAlreadyDeduped(it)) {
              innerExtractedCount++;
              if (hub.isDetailPage) detailExtractedCount++;
            }
          }
        })
      );
    }

    // 3b. Static crawl of prioritized unvisited inner/sidebar/detail pages within adaptive budgets
    const remainingBudget = Math.max(0, config.maxPagesPerDomain - coverage.visitedPages.size);
    const staticQueue = coverage.getUnvisitedPages().slice(0, remainingBudget);
    for (let i = 0; i < staticQueue.length; i += config.perDomainConcurrency) {
      if (!coverage.checkBudget(signal)) break;
      const batch = staticQueue.slice(i, i + config.perDomainConcurrency);
      await Promise.all(
        batch.map(async (sub) => {
          if (!coverage.checkBudget(signal)) return;
          coverage.markVisited(sub.normUrl);
          coverage.requestsUsed += 1;
          const { html: subHtml, finalUrl: subFinalUrl } = await fetchHtml(sub.url, { signal });
          if (!subHtml) {
            coverage.markFailed(sub.normUrl);
            return;
          }

          // Also discover sidebar / pagination / deeper links from listing or component pages
          const deeper = discoverCandidatePages(
            subHtml,
            subFinalUrl || sub.url,
            site,
            coverage.visitedPages,
            { maxPages: 25 }
          );
          for (const dp of deeper) coverage.addDiscoveredPage(dp);

          const extractedSub = extractVisualsFromHtml({
            html: subHtml,
            pageUrl: subFinalUrl || sub.url,
            site,
            pageCategory: sub.category,
            deduplicator,
          });
          if (extractedSub.stats) {
            coverage.recordRejected(extractedSub.stats.rejected);
            coverage.recordDuplicate(extractedSub.stats.duplicates);
          }
          let addedFromSub = 0;
          for (const it of extractedSub.items) {
            if (pushAlreadyDeduped(it)) addedFromSub++;
          }
          innerExtractedCount += addedFromSub;
          if (sub.isDetailPage && addedFromSub > 0) {
            detailExtractedCount += addedFromSub;
          }
        })
      );
    }

    // 4. Enrich with shadcn registry metadata ONLY when matched to real previews
    if (results.length > 0 && coverage.checkBudget(signal)) {
      const regItems = await enrichWithShadcnRegistry({
        origin,
        site,
        existingItems: results,
        signal,
        deduplicator,
      });
      for (const it of regItems) pushItem(it);
    }

    // 5. Adaptive Chromium fallback / live component detail-page capture (reuses 1 BrowserWindow)
    const allDiscoveredAfterCrawl = Array.from(coverage.discoveredPages.values());
    // Interleave detail pages across section groups (e.g. Buttons, Gestures, Menus, Blocks, Screens)
    const detailPagesRaw = allDiscoveredAfterCrawl
      .filter((p) => p.isDetailPage)
      .sort((a, b) => (b.score || 0) - (a.score || 0));
    const detailByGroup = new Map();
    for (const dp of detailPagesRaw) {
      const g = dp.sectionGroup || dp.category || 'default';
      if (!detailByGroup.has(g)) detailByGroup.set(g, []);
      detailByGroup.get(g).push(dp);
    }
    const detailPages = [];
    let addedDetail = true;
    while (detailPages.length < config.maxBrowserPagesPerDomain * 2 && addedDetail) {
      addedDetail = false;
      for (const list of detailByGroup.values()) {
        const next = list.shift();
        if (next) {
          detailPages.push(next);
          addedDetail = true;
        }
      }
    }

    const hubPages = allDiscoveredAfterCrawl
      .filter((p) => p.isHubPage)
      .sort((a, b) => (b.score || 0) - (a.score || 0));

    const needsChromiumRoot = results.length === 0 || (looksLikeSpa && innerExtractedCount < 5);
    const needsChromiumDetailPages =
      detailPages.length >= 2 &&
      detailExtractedCount < 5 &&
      results.length < config.maxResourcesPerSite;

    if (
      (needsChromiumRoot || needsChromiumDetailPages) &&
      !signal?.aborted &&
      typeof global.designmediaBrowserScrape === 'function'
    ) {
      const browserUrls = [];
      if (needsChromiumDetailPages) {
        for (const dp of detailPages.slice(0, config.maxBrowserPagesPerDomain)) {
          if (!browserUrls.includes(dp.url)) browserUrls.push(dp.url);
        }
      }
      if (needsChromiumRoot) {
        // Enter the best inner hub page (e.g. /components, /explore, /gallery) rather than marketing root
        const topHub = hubPages[0] || detailPages[0];
        if (topHub && !browserUrls.includes(topHub.url)) {
          browserUrls.unshift(topHub.url);
        } else if (browserUrls.length === 0) {
          browserUrls.push(site.url);
        }
      }

      if (browserUrls.length > 0) {
        coverage.browserUsed = true;
        const spaItems = await global.designmediaBrowserScrape(site, {
          signal,
          urls: browserUrls.slice(0, config.maxBrowserPagesPerDomain),
          maxItems: Math.min(80, config.maxResourcesPerSite - results.length + 10),
          maxBrowserPages: config.maxBrowserPagesPerDomain,
          discoverSidebar: true,
        });
        for (const item of spaItems) {
          if (pushItem(item)) innerExtractedCount++;
        }
      }
    }

    // 6. Only fall back to marketing root visuals if inner catalog + Chromium yielded < 3 items
    if (skippedMarketingRoot && results.length < 3 && rootFallbackItems.length > 0) {
      for (const it of rootFallbackItems) {
        pushItem(it);
      }
    }

    const summary = coverage.finalize({ cancelled: Boolean(signal?.aborted) });
    persistSiteCoverage(summary);
    if (!signal?.aborted) {
      recordSourceAttempt(site, {
        extractedCount: results.length,
        elapsedMs: summary.elapsedMs,
        coverageStatus: summary.status,
      });
    }
    return results.slice(0, config.maxResourcesPerSite);
  } catch (err) {
    const summary = coverage.finalize({ cancelled: Boolean(signal?.aborted), error: true });
    persistSiteCoverage(summary);
    if (!signal?.aborted) {
      recordSourceAttempt(site, {
        extractedCount: results.length,
        elapsedMs: summary.elapsedMs,
        coverageStatus: summary.status,
        error: err?.message || 'Crawl error',
      });
    }
    return results;
  }
}

async function runPool(tasks, concurrency = 10, signal = null) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      if (signal?.aborted) break;
      const current = idx++;
      try {
        results[current] = await tasks[current]();
      } catch {
        results[current] = [];
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return results;
}

function cancelActiveCrawl() {
  if (activeCrawlController) {
    activeCrawlController.abort();
    activeCrawlController = null;
  }
  for (const ctrl of activeResumeControllers) {
    try {
      ctrl.abort();
    } catch {
      // ignore
    }
  }
  activeResumeControllers.clear();
  activeSiteCrawls.clear();
}

async function getDiscoverFeed(dbOrSettings, forceRefresh = false) {
  const settings = dbOrSettings?.settings || dbOrSettings || {};
  const sites = Array.isArray(dbOrSettings?.sites) ? dbOrSettings.sites : [];

  const now = Date.now();
  // Auto-reload from disk if discover-cache.json changed externally
  await reloadDiscoverCacheFromDisk(false);
  // Use disk/memory cache for 24h unless user explicitly clicks Refresh (?refresh=1)
  if (!forceRefresh && discoverCache.items.length > 0 && now - discoverCache.ts < 24 * 60 * 60 * 1000) {
    return discoverCache.items;
  }

  cancelActiveCrawl();
  activeCrawlController = new AbortController();
  const { signal } = activeCrawlController;

  const tasks = [];
  if (settings?.enableGodly !== false) {
    tasks.push(
      () => fetchGodlyFeed(signal),
      () => fetchOnePageLove(signal),
      () => fetchLapaNinja(signal)
    );
  }
  if (settings?.enableUiLibraries !== false && sites.length > 0) {
    for (const site of sites) {
      tasks.push(() => crawlSiteContents(site, signal));
    }
  }
  if (settings?.freeApiUrl) {
    tasks.push(() => fetchFreeApiSocial(settings, signal));
  }

  crawlProgressState = {
    status: 'running',
    completedSources: 0,
    totalSources: tasks.length,
    totalItems: discoverCache.items.length,
  };
  saveCrawlProgress({
    status: 'running',
    startedAt: new Date(now).toISOString(),
    totalSources: tasks.length,
  });

  const wrappedTasks = tasks.map((fn) => async () => {
    try {
      return await fn();
    } finally {
      if (!signal.aborted) {
        crawlProgressState.completedSources += 1;
      }
    }
  });

  let settled = [];
  try {
    settled = await runPool(wrappedTasks, 6, signal);
  } finally {
    if (activeCrawlController?.signal === signal) {
      activeCrawlController = null;
    }
  }
  const maxLen = Math.max(...settled.map((a) => (Array.isArray(a) ? a.length : 0)), 0);
  const globalDedup = new ResourceDeduplicator();
  const combined = [];

  for (let i = 0; i < maxLen; i++) {
    for (const arr of settled) {
      const item = Array.isArray(arr) ? arr[i] : null;
      if (item && isValidCachedItem(item) && !globalDedup.has(item)) {
        item.tags = extractControlledTags(item);
        globalDedup.add(item);
        combined.push(compactDiscoverItem(item));
      }
    }
  }

  if (!signal.aborted) {
    discoverCache = { ts: Date.now(), items: combined };
    try {
      await atomicWriteJson(DISCOVER_CACHE_PATH, discoverCache, { pretty: false });
      if (fs.existsSync(DISCOVER_CACHE_PATH)) {
        discoverCacheMtimeMs = fs.statSync(DISCOVER_CACHE_PATH).mtimeMs;
      }
    } catch {
      // ignore
    }
    crawlProgressState = {
      status: 'completed',
      completedSources: tasks.length,
      totalSources: tasks.length,
      totalItems: combined.length,
    };
    saveCrawlProgress({
      status: 'completed',
      completedAt: new Date().toISOString(),
      totalItems: combined.length,
    });
  } else {
    crawlProgressState = { ...crawlProgressState, status: 'cancelled' };
  }

  return combined;
}

async function resumeIncompleteCrawls(dbOrSettings, targetSiteId = null) {
  const sites = Array.isArray(dbOrSettings?.sites) ? dbOrSettings.sites : [];
  const allCov = loadAllCoverage()?.sites || {};
  const RESUMABLE_STATUSES = new Set([
    'partial',
    'partially_crawled',
    'interrupted',
    'resource_limit_reached',
    'page_limit_reached',
    'time_budget_reached',
    'request_budget_reached',
  ]);
  const incompleteSites = sites.filter((s) => {
    if (targetSiteId && s.id !== targetSiteId) return false;
    const c = allCov[s.id];
    return c && RESUMABLE_STATUSES.has(c.status) && (c.remainingPagesCount > 0 || c.unvisitedPagesCount > 0);
  });
  if (incompleteSites.length === 0) {
    return { resumedSites: 0, addedItems: 0, items: discoverCache.items, coverage: allCov };
  }

  const controller = new AbortController();
  const { signal } = controller;
  activeResumeControllers.add(controller);

  let settled = [];
  try {
    settled = await runPool(
      incompleteSites.map((s) => () =>
        crawlSiteContents(s, signal, {
          resume: true,
          maxResourcesPerSite: DEFAULT_CRAWL_CONFIG.maxResourcesPerSite + 150,
        })
      ),
      4,
      signal
    );
  } finally {
    activeResumeControllers.delete(controller);
  }

  const globalDedup = new ResourceDeduplicator();
  const merged = [];
  for (const existing of discoverCache.items) {
    if (isValidCachedItem(existing) && !globalDedup.has(existing)) {
      globalDedup.add(existing);
      merged.push(existing);
    }
  }
  let addedItems = 0;
  for (const arr of settled) {
    for (const item of Array.isArray(arr) ? arr : []) {
      if (isValidCachedItem(item) && !globalDedup.has(item)) {
        globalDedup.add(item);
        merged.push(item);
        addedItems++;
      }
    }
  }

  if (!signal.aborted && addedItems > 0) {
    discoverCache = { ts: Date.now(), items: merged };
    try {
      await atomicWriteJson(DISCOVER_CACHE_PATH, discoverCache, { pretty: false });
    } catch {
      // ignore
    }
  }

  return { resumedSites: incompleteSites.length, addedItems, items: merged, coverage: loadAllCoverage()?.sites || {} };
}

module.exports = {
  getDiscoverFeed,
  reloadDiscoverCacheFromDisk,
  getCrawlProgress,
  crawlSiteContents,
  resumeIncompleteCrawls,
  cancelActiveCrawl,
  getDiscoverCacheItems,
  getCoverageReport: loadAllCoverage,
  getHealthReport: loadAllHealth,
};
