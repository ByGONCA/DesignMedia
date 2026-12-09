const cheerio = require('cheerio');
const { fetchHtml, resolveUrl, normalizeUrl } = require('./utils');
const { inferCategoryAndSubcategory } = require('./contextFilter');

const HIGH_VALUE_LINK_RE =
  /\b(components?|blocks?|elements?|templates?|showcase|gallery|examples?|demos?|animations?|effects?|transitions?|icons?|illustrations?|backgrounds?|gradients?|shaders?|patterns?|landing|sections?|dashboards?|mobile|screens?|flows?|ui|cards?|buttons?|forms?|modals?|charts?|explore|browse|directory|library|primitives|motion)\b/i;

const AVOID_LINK_RE =
  /\/(login|signin|sign-in|signup|sign-up|register|auth|oauth|pricing|billing|checkout|cart|about|company|team|careers|jobs|press|contact|privacy|terms|legal|cookie|changelog|release-notes|status|support|help|faq|account|settings|profile)\b/i;

const PAGINATION_RE = /([?&]page=\d+|\/page\/\d+)/i;

function getRegistrableHost(hostname) {
  const parts = String(hostname || '').toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

function isSameSiteHost(urlA, urlB) {
  try {
    const a = new URL(urlA).hostname.toLowerCase().replace(/^www\./, '');
    const b = new URL(urlB).hostname.toLowerCase().replace(/^www\./, '');
    if (a === b) return true;
    return getRegistrableHost(a) === getRegistrableHost(b);
  } catch {
    return false;
  }
}

function scoreAndBuildPageCandidate(absUrl, linkText, ariaLabel, site, { isPagination = false, inFooter = false, inMainOrAside = false, fromSitemap = false } = {}) {
  let u;
  try {
    u = new URL(absUrl);
  } catch {
    return null;
  }

  if (/\.(zip|tar|gz|pdf|json|xml|txt|css|js|map|woff2?|ttf|eot|png|jpe?g|webp|svg|mp4|webm)$/i.test(u.pathname)) {
    return null;
  }
  if (u.pathname === '/' || u.pathname === '') return null;

  const combinedText = `${u.pathname} ${linkText} ${ariaLabel}`;
  if (AVOID_LINK_RE.test(u.pathname) && !HIGH_VALUE_LINK_RE.test(linkText)) {
    return null;
  }

  let score = fromSitemap ? 2 : 0;
  if (HIGH_VALUE_LINK_RE.test(u.pathname)) score += 5;
  if (HIGH_VALUE_LINK_RE.test(`${linkText} ${ariaLabel}`)) score += 4;
  if (isPagination) score += 5;

  const segments = u.pathname.split('/').filter(Boolean);
  const isDetailPage =
    segments.length >= 2 &&
    (HIGH_VALUE_LINK_RE.test(segments[0]) || HIGH_VALUE_LINK_RE.test(segments[1] || ''));

  // Prioritize listing/index/gallery pages (e.g. /components, /templates, /showcase, /explore) above individual detail pages
  if (!isDetailPage && HIGH_VALUE_LINK_RE.test(segments[0] || '')) {
    score += 6;
  } else if (isDetailPage) {
    score += 2;
  }

  if (inFooter) score -= 4;
  if (inMainOrAside) score += 1;
  if (u.search && u.search.length > 45 && !isPagination) score -= 2;
  if (/\/(intro|introduction|installation|getting-started|quickstart|cli|theming|dark-mode)\b/i.test(u.pathname)) {
    score -= 3;
  }

  if (score < 3) return null;

  const { category } = inferCategoryAndSubcategory(combinedText, site.category || 'UI component');
  return {
    url: absUrl,
    normUrl: normalizeUrl(absUrl),
    score,
    category,
    label: linkText || segments[segments.length - 1] || '',
    isDetailPage: segments.length >= 2 && (HIGH_VALUE_LINK_RE.test(segments[0]) || HIGH_VALUE_LINK_RE.test(segments[1] || '')),
  };
}

/**
 * Discovers resource pages and categories from /sitemap.xml (and 1 level of sitemap index).
 */
async function discoverFromSitemap(origin, site, visitedSet = new Set(), signal = null, maxItems = 120) {
  const results = [];
  const seen = new Set();

  const parseXmlLocs = (xml) =>
    (xml.match(/<loc>([^<]+)<\/loc>/gi) || []).map((m) => m.replace(/<\/?loc>/gi, '').trim());

  const { html: xml } = await fetchHtml(`${origin}/sitemap.xml`, { timeoutMs: 6000, signal });
  if (!xml) return results;

  let urls = [];
  if (/<sitemapindex/i.test(xml)) {
    const subSitemaps = parseXmlLocs(xml).slice(0, 2);
    for (const smUrl of subSitemaps) {
      if (signal?.aborted) break;
      const { html: subXml } = await fetchHtml(smUrl, { timeoutMs: 5000, signal });
      if (subXml) urls.push(...parseXmlLocs(subXml));
    }
  } else {
    urls = parseXmlLocs(xml);
  }

  for (const rawUrl of urls) {
    if (!isSameSiteHost(rawUrl, site.url || origin)) continue;
    const norm = normalizeUrl(rawUrl);
    if (!norm || visitedSet.has(norm) || seen.has(norm)) continue;
    const cand = scoreAndBuildPageCandidate(rawUrl, '', '', site, { fromSitemap: true });
    if (cand) {
      seen.add(norm);
      results.push(cand);
    }
  }

  // Sort by score & interleave categories for diverse coverage
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, maxItems);
}

/**
 * Discovers and scores candidate subpages from HTML (nav, main, category lists, pagination).
 */
function discoverCandidatePages(html, currentUrl, site, visitedSet = new Set(), { maxPages = 30 } = {}) {
  if (!html) return [];
  const $ = cheerio.load(html);
  const candidates = new Map();

  $('a[href], link[rel="next"][href]').each((_i, el) => {
    const $a = $(el);
    const rawHref = $a.attr('href');
    const absUrl = resolveUrl(rawHref, currentUrl);
    if (!absUrl || !/^https?:\/\//i.test(absUrl)) return;
    if (!isSameSiteHost(absUrl, site.url || currentUrl)) return;

    const norm = normalizeUrl(absUrl);
    if (!norm || visitedSet.has(norm) || norm === normalizeUrl(currentUrl)) return;

    const linkText = $a.text().replace(/\s+/g, ' ').trim();
    const ariaLabel = $a.attr('aria-label')?.trim() || '';
    const isPagination =
      $a.attr('rel') === 'next' ||
      PAGINATION_RE.test(absUrl) ||
      /^(next|more|load more|page \d+)$/i.test(linkText);

    const cand = scoreAndBuildPageCandidate(absUrl, linkText, ariaLabel, site, {
      isPagination,
      inFooter: $a.closest('footer').length > 0,
      inMainOrAside: $a.closest('main, aside, nav, [role="navigation"]').length > 0,
    });
    if (!cand) return;

    const existing = candidates.get(norm);
    if (!existing || cand.score > existing.score) {
      candidates.set(norm, cand);
    }
  });

  // Sort by score descending, then round-robin across categories
  const sorted = Array.from(candidates.values()).sort((a, b) => b.score - a.score);
  const picked = [];
  const seenNorms = new Set();
  const byCategory = new Map();

  for (const cand of sorted) {
    if (!byCategory.has(cand.category)) byCategory.set(cand.category, []);
    byCategory.get(cand.category).push(cand);
  }

  let added = true;
  while (picked.length < maxPages && added) {
    added = false;
    for (const list of byCategory.values()) {
      if (picked.length >= maxPages) break;
      const next = list.shift();
      if (next && !seenNorms.has(next.normUrl)) {
        seenNorms.add(next.normUrl);
        picked.push(next);
        added = true;
      }
    }
  }

  return picked;
}

module.exports = {
  isSameSiteHost,
  discoverFromSitemap,
  discoverCandidatePages,
};
