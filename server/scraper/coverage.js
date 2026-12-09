const fs = require('fs');
const path = require('path');
const { DATA_DIR, atomicWriteJson, atomicWriteJsonSync } = require('../store');

const COVERAGE_STATE_PATH = path.join(DATA_DIR, 'crawl-coverage.json');

const DEFAULT_CRAWL_CONFIG = {
  maxResourcesPerSite: 200,
  maxResourcesPerCategory: 60,
  maxPagesPerDomain: 28,
  maxBrowserPagesPerDomain: 12,
  timeBudgetMs: 32000,
  requestBudget: 38,
  perDomainConcurrency: 3,
  maxFailedRetries: 2,
};

class CoverageTracker {
  constructor(site, config = {}) {
    this.siteId = site.id || site.name || 'unknown';
    this.siteName = site.name || site.url || 'unknown';
    this.siteUrl = site.url || '';
    this.config = { ...DEFAULT_CRAWL_CONFIG, ...config };

    this.discoveredCategories = new Set();
    this.discoveredPages = new Map(); // normUrl -> pageObj
    this.visitedPages = new Set();
    this.failedPages = new Set();
    this.failedPageRetries = new Map(); // normUrl -> count
    this.extractedCount = 0;
    this.rejectedCount = 0;
    this.duplicateCount = 0;
    this.skippedBudgetCount = 0;
    this.categoryCounts = new Map();
    this.requestsUsed = 0;
    this.startedAt = Date.now();
    this.completedAt = null;
    this.lastSuccessAt = null;
    this.status = 'running';
    this.limitReason = '';
    this.totalAvailableCount = null;
    this.coverageMode = 'estimated'; // 'enumerated' | 'estimated' | 'unknown'
    this.browserUsed = false;
  }

  addDiscoveredPage(pageObj) {
    if (!pageObj || !pageObj.normUrl) return;
    if (pageObj.category) this.discoveredCategories.add(pageObj.category);
    const retries = this.failedPageRetries.get(pageObj.normUrl) || 0;
    if (retries >= this.config.maxFailedRetries) return;
    const existing = this.discoveredPages.get(pageObj.normUrl);
    if (!existing || (pageObj.score || 0) > (existing.score || 0)) {
      this.discoveredPages.set(pageObj.normUrl, pageObj);
    }
  }

  markVisited(normUrl) {
    if (normUrl) this.visitedPages.add(normUrl);
  }

  markFailed(normUrl) {
    if (!normUrl) return;
    this.failedPages.add(normUrl);
    this.failedPageRetries.set(normUrl, (this.failedPageRetries.get(normUrl) || 0) + 1);
  }

  recordExtracted(item) {
    this.extractedCount += 1;
    const cat = item?.category || 'UI component';
    this.discoveredCategories.add(cat);
    this.categoryCounts.set(cat, (this.categoryCounts.get(cat) || 0) + 1);
  }

  recordRejected(count = 1) {
    this.rejectedCount += count;
  }

  recordDuplicate(count = 1) {
    this.duplicateCount += count;
  }

  canAcceptCategory(category) {
    const count = this.categoryCounts.get(category || 'UI component') || 0;
    return count < this.config.maxResourcesPerCategory;
  }

  checkBudget(signal = null) {
    if (signal?.aborted) {
      this.limitReason = 'cancelled';
      return false;
    }
    if (this.extractedCount >= this.config.maxResourcesPerSite) {
      this.limitReason = 'resource_limit_reached';
      return false;
    }
    if (this.visitedPages.size >= this.config.maxPagesPerDomain) {
      this.limitReason = 'page_limit_reached';
      return false;
    }
    if (this.requestsUsed >= this.config.requestBudget) {
      this.limitReason = 'request_budget_reached';
      return false;
    }
    if (Date.now() - this.startedAt >= this.config.timeBudgetMs) {
      this.limitReason = 'time_budget_reached';
      return false;
    }
    return true;
  }

  getUnvisitedPages() {
    const out = [];
    for (const [normUrl, pageObj] of this.discoveredPages.entries()) {
      const retries = this.failedPageRetries.get(normUrl) || 0;
      if (!this.visitedPages.has(normUrl) && retries < this.config.maxFailedRetries) {
        out.push(pageObj);
      }
    }
    return out.sort((a, b) => (b.score || 0) - (a.score || 0));
  }

  seedFromPrevious(prevSummary) {
    if (!prevSummary) return;
    if (prevSummary.lastSuccessAt) {
      this.lastSuccessAt = prevSummary.lastSuccessAt;
    }
    if (prevSummary.failedPageRetries && typeof prevSummary.failedPageRetries === 'object') {
      for (const [k, v] of Object.entries(prevSummary.failedPageRetries)) {
        this.failedPageRetries.set(k, Number(v) || 0);
      }
    }
    if (Array.isArray(prevSummary.visitedUrls)) {
      for (const u of prevSummary.visitedUrls) this.visitedPages.add(u);
    }
    if (Array.isArray(prevSummary.unvisitedQueue)) {
      for (const p of prevSummary.unvisitedQueue) {
        if (p && p.normUrl && !this.visitedPages.has(p.normUrl)) {
          this.addDiscoveredPage(p);
        }
      }
    }
    if (Array.isArray(prevSummary.discoveredCategories)) {
      for (const c of prevSummary.discoveredCategories) this.discoveredCategories.add(c);
    }
  }

  finalize({ cancelled = false, error = false } = {}) {
    this.completedAt = Date.now();
    const unvisited = this.getUnvisitedPages();
    this.skippedBudgetCount = unvisited.length;

    if (this.extractedCount > 0) {
      this.lastSuccessAt = new Date(this.completedAt).toISOString();
    }

    if (
      !this.limitReason &&
      typeof this.totalAvailableCount === 'number' &&
      this.totalAvailableCount > this.extractedCount
    ) {
      this.limitReason = 'resource_limit_reached';
    }

    if (cancelled || this.limitReason === 'cancelled') {
      this.status = 'interrupted';
    } else if (error && this.extractedCount === 0) {
      this.status = 'failed';
    } else if (this.limitReason) {
      this.status = this.limitReason;
    } else if (unvisited.length > 0) {
      this.status = 'partial';
    } else {
      this.status = 'completed';
    }

    return this.toSummary();
  }

  toSummary() {
    const unvisited = this.getUnvisitedPages();
    const categoryBreakdown = {};
    for (const [k, v] of this.categoryCounts.entries()) categoryBreakdown[k] = v;
    const retriesObj = {};
    for (const [k, v] of this.failedPageRetries.entries()) retriesObj[k] = v;

    return {
      siteId: this.siteId,
      siteName: this.siteName,
      siteUrl: this.siteUrl,
      status: this.status,
      limitReason: this.limitReason || undefined,
      discoveredCategories: Array.from(this.discoveredCategories),
      categoryBreakdown,
      discoveredPagesCount: this.discoveredPages.size,
      visitedPagesCount: this.visitedPages.size,
      visitedUrls: Array.from(this.visitedPages).slice(0, 250),
      failedPagesCount: this.failedPages.size,
      failedPageRetries: retriesObj,
      remainingPagesCount: unvisited.length,
      unvisitedPagesCount: unvisited.length,
      skippedBudgetCount: this.skippedBudgetCount,
      unvisitedSample: unvisited.slice(0, 20).map((p) => p.url),
      unvisitedQueue: unvisited.slice(0, 60),
      extractedCount: this.extractedCount,
      totalAvailableCount: this.totalAvailableCount,
      coverageMode: this.coverageMode,
      browserUsed: this.browserUsed,
      rejectedCount: this.rejectedCount,
      duplicateCount: this.duplicateCount,
      requestsUsed: this.requestsUsed,
      lastCrawlAt: new Date(this.completedAt || Date.now()).toISOString(),
      lastSuccessAt: this.lastSuccessAt,
      limits: {
        maxResourcesPerSite: this.config.maxResourcesPerSite,
        maxResourcesPerCategory: this.config.maxResourcesPerCategory,
        maxPagesPerDomain: this.config.maxPagesPerDomain,
        timeBudgetMs: this.config.timeBudgetMs,
        requestBudget: this.config.requestBudget,
      },
      elapsedMs: (this.completedAt || Date.now()) - this.startedAt,
    };
  }
}

let coverageCache = null;
let coverageWriteTimer = null;

function scheduleCoverageWrite() {
  if (coverageWriteTimer) clearTimeout(coverageWriteTimer);
  coverageWriteTimer = setTimeout(() => {
    coverageWriteTimer = null;
    if (coverageCache) {
      atomicWriteJson(COVERAGE_STATE_PATH, coverageCache, { pretty: false }).catch(() => {});
    }
  }, 1500);
  coverageWriteTimer.unref?.();
}

function flushCoverageSync() {
  if (coverageWriteTimer) {
    clearTimeout(coverageWriteTimer);
    coverageWriteTimer = null;
  }
  if (coverageCache) {
    try {
      atomicWriteJsonSync(COVERAGE_STATE_PATH, coverageCache, { pretty: false });
    } catch {
      // ignore
    }
  }
}

function loadAllCoverage() {
  if (coverageCache) return coverageCache;
  try {
    if (fs.existsSync(COVERAGE_STATE_PATH)) {
      coverageCache = JSON.parse(fs.readFileSync(COVERAGE_STATE_PATH, 'utf8'));
      return coverageCache;
    }
  } catch {
    // ignore
  }
  coverageCache = {};
  return coverageCache;
}

function persistSiteCoverage(summary) {
  try {
    const all = loadAllCoverage();
    if (!all.sites || typeof all.sites !== 'object') all.sites = {};
    all.sites[summary.siteId] = summary;
    all.updatedAt = new Date().toISOString();
    scheduleCoverageWrite();
  } catch {
    // ignore
  }
}

module.exports = {
  DEFAULT_CRAWL_CONFIG,
  CoverageTracker,
  loadAllCoverage,
  persistSiteCoverage,
  flushCoverageSync,
};
