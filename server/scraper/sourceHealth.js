const fs = require('fs');
const path = require('path');
const { DATA_DIR, atomicWriteJson } = require('../store');

const HEALTH_PATH = path.join(DATA_DIR, 'source-health.json');
let healthCache = null;
let healthWriteTimer = null;

function loadAllHealth() {
  if (healthCache) return healthCache;
  try {
    if (fs.existsSync(HEALTH_PATH)) {
      healthCache = JSON.parse(fs.readFileSync(HEALTH_PATH, 'utf8'));
      return healthCache;
    }
  } catch {
    // ignore
  }
  healthCache = { sites: {}, updatedAt: null };
  return healthCache;
}

function saveHealthStore() {
  if (healthWriteTimer) clearTimeout(healthWriteTimer);
  healthWriteTimer = setTimeout(() => {
    healthWriteTimer = null;
    if (healthCache) {
      atomicWriteJson(HEALTH_PATH, healthCache, { pretty: false }).catch(() => {});
    }
  }, 1500);
  healthWriteTimer.unref?.();
}

function recordSourceAttempt(site, { extractedCount = 0, elapsedMs = 0, coverageStatus = 'completed', error = null } = {}) {
  const store = loadAllHealth();
  if (!store.sites) store.sites = {};
  const id = site.id || site.url;
  const prev = store.sites[id] || {
    siteId: id,
    siteName: site.name || id,
    url: site.url,
    consecutiveFailures: 0,
    totalRuns: 0,
    avgResponseMs: 0,
    lastKnownResourceCount: 0,
  };

  const nowIso = new Date().toISOString();
  const isFailure = Boolean(error) || (extractedCount === 0 && coverageStatus === 'failed');
  const prevCount = prev.totalRuns || 0;
  const avgMs = Math.round(((prev.avgResponseMs || 0) * prevCount + elapsedMs) / (prevCount + 1));

  let consecutiveFailures = isFailure ? (prev.consecutiveFailures || 0) + 1 : 0;
  let backoffUntil = null;
  let availability = 'healthy';

  if (consecutiveFailures >= 3) {
    availability = 'unavailable';
    // Exponential backoff: 5m, 15m, 60m cap
    const mins = Math.min(60, 5 * Math.pow(3, consecutiveFailures - 3));
    backoffUntil = new Date(Date.now() + mins * 60 * 1000).toISOString();
  } else if (isFailure || extractedCount === 0) {
    availability = 'degraded';
  } else if (prev.lastKnownResourceCount >= 10 && extractedCount < Math.floor(prev.lastKnownResourceCount * 0.25)) {
    // Sudden drop in resource discovery (>75% drop)
    availability = 'degraded';
  }

  store.sites[id] = {
    siteId: id,
    siteName: site.name || prev.siteName,
    url: site.url || prev.url,
    lastSuccessAt: !isFailure && extractedCount > 0 ? nowIso : prev.lastSuccessAt || null,
    lastFailureAt: isFailure ? nowIso : prev.lastFailureAt || null,
    consecutiveFailures,
    totalRuns: prevCount + 1,
    avgResponseMs: avgMs,
    lastExtractionYield: extractedCount,
    lastKnownResourceCount:
      availability === 'healthy' && extractedCount > 0
        ? Math.max(extractedCount, prev.lastKnownResourceCount || 0)
        : prev.lastKnownResourceCount || extractedCount,
    coverageStatus,
    availability,
    backoffUntil,
    adapterVersion: '2.0',
    lastError: error ? String(error) : undefined,
  };
  store.updatedAt = nowIso;
  saveHealthStore();
  return store.sites[id];
}

function shouldSkipForBackoff(siteId) {
  const store = loadAllHealth();
  const entry = store.sites?.[siteId];
  if (!entry || !entry.backoffUntil) return false;
  return Date.now() < new Date(entry.backoffUntil).getTime();
}

module.exports = {
  loadAllHealth,
  recordSourceAttempt,
  shouldSkipForBackoff,
};
