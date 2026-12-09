const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const { DATA_DIR, atomicWriteJson } = require('./store');

const {
  fetchHtml,
  fetchJson,
  normalizeUrl,
  resolveUrl,
  hashContent,
  ResourceDeduplicator,
  saveCrawlProgress,
} = require('./scraper/utils');
const {
  evaluateVisualContext,
  isHardJunkUrl,
  inferCategoryAndSubcategory,
} = require('./scraper/contextFilter');
const { extractVisualsFromHtml } = require('./scraper/extractor');
const { discoverFromSitemap, discoverCandidatePages } = require('./scraper/discovery');
const { findMatchingAdapter, enrichWithShadcnRegistry } = require('./scraper/adapters');
const {
  DEFAULT_CRAWL_CONFIG,
  CoverageTracker,
  loadAllCoverage,
  persistSiteCoverage,
} = require('./scraper/coverage');
const { loadAllHealth, recordSourceAttempt, shouldSkipForBackoff } = require('./scraper/sourceHealth');
const { extractControlledTags } = require('./scraper/tagger');

const DISCOVER_CACHE_PATH = path.join(DATA_DIR, 'discover-cache.json');
let discoverCache = { ts: 0, items: [] };
let activeCrawlController = null;
const activeResumeControllers = new Set();
const activeSiteCrawls = new Map();

function getDiscoverCacheItems() {
  return discoverCache.items || [];
}

function isValidCachedItem(item) {
  if (!item || !item.mediaUrl || typeof item.mediaUrl !== 'string') return false;
  if (item.mediaUrl.startsWith('/uploads/')) return true;
  if (item.mediaUrl.startsWith('data:image/svg+xml') || item.mediaUrl.startsWith('data:image/png')) return true;
  if (!/^https?:\/\//i.test(item.mediaUrl)) return false;
  if (isHardJunkUrl(item.mediaUrl)) return false;
  return true;
}

function loadDiskCache() {
  try {
    if (fs.existsSync(DISCOVER_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DISCOVER_CACHE_PATH, 'utf8'));
      if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
        discoverCache = {
          ts: parsed.ts || 0,
          items: parsed.items.filter(isValidCachedItem),
        };
      }
    }
  } catch {
    // ignore
  }
}
loadDiskCache();

async function fetchDribbbleFeed(page = 1, signal = null) {
  try {
    const { html } = await fetchHtml(`https://dribbble.com/shots?page=${page}`, { signal });
    if (!html) return [];
    const $ = cheerio.load(html);
    const results = [];

    $('.shot2-item').each((_i, el) => {
      const $el = $(el);
      const link = $el.find('a[href*="/shots/"]').first().attr('href');
      const $img = $el.find('img[src*="dribbble"], img[data-src*="dribbble"], img').first();
      const $vid = $el.find('video').first();
      const vidSrc = $vid.attr('src') || $vid.find('source').first().attr('src') || '';
      const img =
        vidSrc ||
        $img.attr('src') ||
        $img.attr('data-src') ||
        ($img.attr('srcset') || '').split(',')[0]?.trim().split(' ')[0] ||
        '';
      const title =
        $el.find('.shot2-item-thumbnail__title, .shot-title').first().text().trim() ||
        $img.attr('alt')?.trim() ||
        'Dribbble Shot';
      const author = $el.find('.display-name').first().text().trim() || 'Designer';

      if (!link || !img || isHardJunkUrl(img)) return;
      const fullUrl = resolveUrl(link, 'https://dribbble.com');
      const cleanMedia = img.replace(/\?.*$/, '');
      const isVideo = /\.(mp4|webm|mov|m4v)$/i.test(cleanMedia);

      const evalRes = evaluateVisualContext({
        mediaUrl: cleanMedia,
        title,
        mediaType: isVideo ? 'video' : 'image',
        inMain: true,
        inCardOrGrid: true,
      });
      if (!evalRes.accepted) return;

      const { category, subcategory } = inferCategoryAndSubcategory(
        title,
        isVideo ? 'Launch video' : 'UI component',
        isVideo ? 'video' : 'image'
      );

      results.push({
        id: `disc-dr-p${page}-${results.length}-${hashContent(fullUrl).slice(0, 6)}`,
        title: title.slice(0, 80),
        description: `By ${author} on Dribbble`,
        sourceUrl: fullUrl,
        platform: 'dribbble',
        sourceLibrary: 'Dribbble',
        category,
        subcategory,
        tags: ['dribbble', category.toLowerCase().replace(/\s+/g, '-')],
        palette: [],
        mediaUrl: cleanMedia,
        mediaType: isVideo ? 'video' : 'image',
        extractionMethod: 'adapter:dribbble',
        isDiscover: true,
      });
    });

    return results;
  } catch {
    return [];
  }
}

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
  if (activeSiteCrawls.has(lockKey)) {
    return activeSiteCrawls.get(lockKey);
  }
  const promise = _crawlSiteContentsInternal(site, signal, customConfig).finally(() => {
    activeSiteCrawls.delete(lockKey);
  });
  activeSiteCrawls.set(lockKey, promise);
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
        coverage.finalize();
        persistSiteCoverage(coverage.toSummary());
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

    if (rootHtml) {
      const extractedRoot = extractVisualsFromHtml({
        html: rootHtml,
        pageUrl: finalUrl || site.url,
        site,
        deduplicator,
      });
      if (extractedRoot.stats) {
        coverage.recordRejected(extractedRoot.stats.rejected);
        coverage.recordDuplicate(extractedRoot.stats.duplicates);
      }
      for (const it of extractedRoot.items) pushAlreadyDeduped(it);

      looksLikeSpa =
        extractedRoot.items.length < 5 &&
        (/<div[^>]+id=["'](?:root|app|__next)["']/i.test(rootHtml) ||
          /self\.__next_f|data-reactroot|__NUXT__/i.test(rootHtml));

      const htmlPages = discoverCandidatePages(
        rootHtml,
        finalUrl || site.url,
        site,
        coverage.visitedPages,
        { maxPages: config.maxPagesPerDomain }
      );
      for (const hp of htmlPages) coverage.addDiscoveredPage(hp);
    } else {
      looksLikeSpa = true;
    }

    // 3. Static crawl of prioritized unvisited pages within adaptive budgets
    const staticQueue = coverage.getUnvisitedPages().slice(0, config.maxPagesPerDomain - 1);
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

          // Also discover pagination / deeper links from listing pages
          const deeper = discoverCandidatePages(
            subHtml,
            subFinalUrl || sub.url,
            site,
            coverage.visitedPages,
            { maxPages: 12 }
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

    // 5. Adaptive Chromium fallback / CSR detail-page sampling (reuses 1 BrowserWindow)
    const detailPages = Array.from(coverage.discoveredPages.values())
      .filter((p) => p.isDetailPage)
      .sort((a, b) => (b.score || 0) - (a.score || 0));

    const needsChromiumRoot = results.length === 0 || (looksLikeSpa && results.length < 5);
    const needsChromiumDetailPages = detailPages.length >= 3 && detailExtractedCount === 0 && results.length < config.maxResourcesPerSite;

    if (
      (needsChromiumRoot || needsChromiumDetailPages) &&
      !signal?.aborted &&
      typeof global.designmediaBrowserScrape === 'function'
    ) {
      const browserUrls = [];
      if (needsChromiumRoot) {
        // Prioritize listing/explore page first if discovered, else root
        const topListing = Array.from(coverage.discoveredPages.values()).find((p) => !p.isDetailPage);
        if (topListing) browserUrls.push(topListing.url);
        else browserUrls.push(site.url);
      }
      if (needsChromiumDetailPages) {
        for (const dp of detailPages.slice(0, config.maxBrowserPagesPerDomain)) {
          if (!browserUrls.includes(dp.url)) browserUrls.push(dp.url);
        }
      }

      if (browserUrls.length > 0) {
        const spaItems = await global.designmediaBrowserScrape(site, {
          signal,
          urls: browserUrls.slice(0, config.maxBrowserPagesPerDomain),
          maxItems: Math.min(80, config.maxResourcesPerSite - results.length + 10),
        });
        for (const item of spaItems) {
          pushItem(item);
        }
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
}

async function getDiscoverFeed(dbOrSettings, forceRefresh = false) {
  const settings = dbOrSettings?.settings || dbOrSettings || {};
  const sites = Array.isArray(dbOrSettings?.sites) ? dbOrSettings.sites : [];

  const now = Date.now();
  if (!forceRefresh && discoverCache.items.length > 0 && now - discoverCache.ts < 5 * 60 * 1000) {
    return discoverCache.items;
  }

  cancelActiveCrawl();
  activeCrawlController = new AbortController();
  const { signal } = activeCrawlController;

  const tasks = [];
  if (settings?.enableDribbble !== false) {
    tasks.push(
      () => fetchDribbbleFeed(1, signal),
      () => fetchDribbbleFeed(2, signal),
      () => fetchDribbbleFeed(3, signal),
      () => fetchDribbbleFeed(4, signal)
    );
  }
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

  saveCrawlProgress({
    status: 'running',
    startedAt: new Date(now).toISOString(),
    totalSources: tasks.length,
  });

  const settled = await runPool(tasks, 10, signal);
  const maxLen = Math.max(...settled.map((a) => (Array.isArray(a) ? a.length : 0)), 0);
  const globalDedup = new ResourceDeduplicator();
  const combined = [];

  for (let i = 0; i < maxLen; i++) {
    for (const arr of settled) {
      const item = Array.isArray(arr) ? arr[i] : null;
      if (item && isValidCachedItem(item) && !globalDedup.has(item)) {
        item.tags = extractControlledTags(item);
        globalDedup.add(item);
        combined.push(item);
      }
    }
  }

  if (!signal.aborted) {
    discoverCache = { ts: Date.now(), items: combined };
    try {
      atomicWriteJson(DISCOVER_CACHE_PATH, discoverCache, { pretty: false }).catch(() => {});
    } catch {
      // ignore
    }
    saveCrawlProgress({
      status: 'completed',
      completedAt: new Date().toISOString(),
      totalItems: combined.length,
    });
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
    atomicWriteJson(DISCOVER_CACHE_PATH, discoverCache, { pretty: false }).catch(() => {});
  }

  return { resumedSites: incompleteSites.length, addedItems, items: merged, coverage: loadAllCoverage()?.sites || {} };
}

module.exports = {
  getDiscoverFeed,
  crawlSiteContents,
  resumeIncompleteCrawls,
  cancelActiveCrawl,
  getDiscoverCacheItems,
  getCoverageReport: loadAllCoverage,
  getHealthReport: loadAllHealth,
};
