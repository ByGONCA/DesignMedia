const fs = require('fs');
const path = require('path');
const cheerio = require('cheerio');
const { DATA_DIR, atomicWriteJsonSync } = require('../store');
const { fetchHtml, fetchJson, validatePublicUrl } = require('./utils');
const { inferCategoryAndSubcategory } = require('./contextFilter');

const REGISTRY_PATH = path.join(DATA_DIR, 'source-registry.json');

const IGNORED_OUTBOUND_DOMAINS =
  /(?:^|\.)(github\.com|gitlab\.com|x\.com|twitter\.com|youtube\.com|youtu\.be|discord\.(?:gg|com)|npmjs\.com|linkedin\.com|facebook\.com|instagram\.com|reddit\.com|medium\.com|vercel\.com|netlify\.com|cloudflare\.com|stripe\.com|google\.com|apple\.com|microsoft\.com|tailwindcss\.com|nextjs\.org|react\.dev|reactjs\.org|mozilla\.org|w3\.org)$/i;

const DEFAULT_DIRECTORIES = [
  'https://shoogle.dev/directory',
  'https://component.gallery',
];

function loadSourceRegistry() {
  try {
    if (fs.existsSync(REGISTRY_PATH)) {
      return JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8'));
    }
  } catch {
    // ignore
  }
  return { sources: {}, updatedAt: null };
}

function saveSourceRegistry(store) {
  try {
    atomicWriteJsonSync(REGISTRY_PATH, store);
  } catch {
    // ignore
  }
}

async function evaluateCandidateUrl(candidateUrl, labelHint = '', { signal = null } = {}) {
  const check = await validatePublicUrl(candidateUrl, { resolveDns: true }).catch(() => ({
    valid: false,
  }));
  if (!check.valid) {
    return { status: 'rejected', reason: check.reason || 'Blocked URL', confidence: 0 };
  }

  let u;
  try {
    u = new URL(candidateUrl);
  } catch {
    return { status: 'rejected', reason: 'Invalid URL', confidence: 0 };
  }

  const origin = u.origin;
  const domain = u.hostname.replace(/^www\./, '').toLowerCase();

  const [{ html }, regJson] = await Promise.all([
    fetchHtml(origin, { timeoutMs: 6000, signal }),
    fetchJson(`${origin}/r/registry.json`, { timeoutMs: 4000, signal }),
  ]);

  if (!html) {
    return {
      name: labelHint || domain,
      domain,
      url: origin,
      status: 'unavailable',
      confidence: 10,
      lastCheckedAt: new Date().toISOString(),
    };
  }

  const $ = cheerio.load(html);
  const title = $('meta[property="og:title"]').attr('content')?.trim() || $('title').text().trim() || labelHint || domain;
  const description = $('meta[property="og:description"]').attr('content')?.trim() || $('meta[name="description"]').attr('content')?.trim() || '';
  const imgs = $('img').length;
  const vids = $('video').length;
  const svgs = $('svg').length;
  const hasRegistry = Boolean(regJson && (Array.isArray(regJson) || Array.isArray(regJson?.items)));
  const isSpa = /<div[^>]+id=["'](?:root|app|__next)["']/i.test(html);

  const combinedText = `${title} ${description} ${labelHint} ${domain}`.toLowerCase();
  const hasDesignSignal = /\b(ui|components?|design|icons?|illustrations?|templates?|landing|motion|animation|blocks?|tailwind|shadcn|showcase|gallery)\b/.test(
    combinedText
  );

  let confidence = 0;
  if (hasDesignSignal) confidence += 35;
  if (hasRegistry) confidence += 30;
  if (imgs >= 5 || vids >= 1) confidence += 20;
  else if (svgs >= 10) confidence += 10;
  if (description.length >= 20) confidence += 10;
  if (imgs === 0 && vids === 0 && !hasRegistry && !hasDesignSignal) confidence -= 20;

  confidence = Math.max(0, Math.min(100, confidence));
  const { category } = inferCategoryAndSubcategory(combinedText, 'UI component');

  return {
    name: title.slice(0, 60),
    domain,
    url: origin,
    description: description.slice(0, 180),
    categories: [category],
    estimatedResources: hasRegistry ? (Array.isArray(regJson) ? regJson.length : regJson?.items?.length || 20) : imgs + vids,
    apiAvailable: hasRegistry,
    renderingType: isSpa && imgs < 3 ? 'spa' : 'static',
    confidence,
    status: confidence >= 45 ? 'candidate' : 'rejected',
    lastCheckedAt: new Date().toISOString(),
  };
}

async function discoverCandidateSources({
  directories = DEFAULT_DIRECTORIES,
  existingSites = [],
  maxCandidatesToProbe = 8,
  signal = null,
} = {}) {
  const store = loadSourceRegistry();
  if (!store.sources) store.sources = {};

  const activeDomains = new Set(
    existingSites.map((s) => {
      try {
        return new URL(s.url).hostname.replace(/^www\./, '').toLowerCase();
      } catch {
        return '';
      }
    }).filter(Boolean)
  );

  // Sync active sites into registry
  for (const s of existingSites) {
    try {
      const dom = new URL(s.url).hostname.replace(/^www\./, '').toLowerCase();
      store.sources[dom] = {
        ...(store.sources[dom] || {}),
        name: s.name,
        domain: dom,
        url: s.url,
        categories: [s.category || 'UI component'],
        status: 'active',
        lastCheckedAt: store.sources[dom]?.lastCheckedAt || new Date().toISOString(),
      };
    } catch {
      // ignore
    }
  }

  const candidateLinks = new Map(); // domain -> { url, label }

  for (const dirUrl of directories) {
    if (signal?.aborted) break;
    const { html } = await fetchHtml(dirUrl, { timeoutMs: 7000, signal });
    if (!html) continue;
    const $ = cheerio.load(html);
    $('a[href^="http"]').each((_i, el) => {
      const href = $(el).attr('href');
      if (!href) return;
      try {
        const u = new URL(href);
        const dom = u.hostname.replace(/^www\./, '').toLowerCase();
        if (IGNORED_OUTBOUND_DOMAINS.test(dom) || activeDomains.has(dom)) return;
        if (store.sources[dom] && store.sources[dom].status !== 'candidate') return;
        const label = $(el).text().replace(/\s+/g, ' ').trim();
        if (!candidateLinks.has(dom)) {
          candidateLinks.set(dom, { url: u.origin, label });
        }
      } catch {
        // ignore
      }
    });
  }

  const toProbe = Array.from(candidateLinks.entries()).slice(0, maxCandidatesToProbe);
  const discovered = [];
  for (const [dom, info] of toProbe) {
    if (signal?.aborted) break;
    const evaluated = await evaluateCandidateUrl(info.url, info.label, { signal });
    store.sources[dom] = evaluated;
    discovered.push(evaluated);
  }

  store.updatedAt = new Date().toISOString();
  saveSourceRegistry(store);

  return {
    probed: discovered.length,
    candidates: Object.values(store.sources).filter((s) => s.status === 'candidate'),
    totalInRegistry: Object.keys(store.sources).length,
  };
}

module.exports = {
  loadSourceRegistry,
  saveSourceRegistry,
  evaluateCandidateUrl,
  discoverCandidateSources,
};
