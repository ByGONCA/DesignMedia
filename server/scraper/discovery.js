const cheerio = require('cheerio');
const { fetchHtml, resolveUrl, normalizeUrl } = require('./utils');
const { inferCategoryAndSubcategory } = require('./contextFilter');

const HIGH_VALUE_LINK_RE =
  /\b(components?|blocks?|elements?|templates?|showcase|gallery|examples?|demos?|animations?|effects?|transitions?|icons?|illustrations?|backgrounds?|gradients?|shaders?|patterns?|landing|sections?|dashboards?|mobile|screens?|flows?|ui|cards?|buttons?|forms?|modals?|charts?|explore|browse|directory|library|primitives|motion|inspiration|catalog|collections?|designs?|websites?|sites?|shots?|works?|widgets?|snippets?|kits?|themes?|layouts?|pages?)\b/i;

const AVOID_LINK_RE =
  /\/(login|signin|sign-in|signup|sign-up|register|auth|oauth|pricing|billing|checkout|cart|about|company|team|careers|jobs|press|contact|privacy|terms|legal|cookie|changelog|release-notes|status|support|help|faq|account|settings|profile|licensing|license|blog|news|articles?|posts?|community|sponsor|sponsors|affiliates?|saved|bookmarks?)\b/i;

const DOCS_PROSE_PATH_RE =
  /\/(intro|introduction|installation|install|getting-started|get-started|quickstart|quick-start|cli|theming|theme-setup|dark-mode|rtl|mcp|skill|skills|ai|llm|llms|usage|setup|configuration|config|migration|upgrade|contributing|accessibility|a11y|overview|hooks?|utilities|utils|use[A-Z][a-zA-Z0-9]*|philosophy|guides?|learn)\b|\/docs\/(about|faq)\b/;

const PAGINATION_RE = /([?&]page=\d+|\/page\/\d+)/i;

const HUB_CTA_TEXT_RE =
  /\b(browse|explore|view all|see all|all components|all blocks|all templates|all screens|components?|blocks?|screens?|templates?|showcase|gallery|library|directory|catalog|inspiration|examples?|demos?|icons?|illustrations?|playground)\b/i;

const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  'vercel.app',
  'netlify.app',
  'github.io',
  'gitlab.io',
  'pages.dev',
  'web.app',
  'firebaseapp.com',
  'herokuapp.com',
  'fly.dev',
  'onrender.com',
  'railway.app',
  'webflow.io',
  'framer.website',
  'framer.ai',
  'co.uk',
  'org.uk',
  'ac.uk',
  'com.au',
  'com.br',
  'co.jp',
  'co.in',
]);

function getRegistrableHost(hostname) {
  const parts = String(hostname || '').toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_PUBLIC_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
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

function getPathSegments(urlStr) {
  try {
    return new URL(urlStr).pathname.split('/').filter(Boolean);
  } catch {
    return [];
  }
}

function isNonContentPath(pathname) {
  if (!pathname || pathname === '/') return true;
  if (/\.(zip|tar|gz|pdf|json|xml|txt|css|js|map|woff2?|ttf|eot|png|jpe?g|webp|svg|mp4|webm|ico)$/i.test(pathname)) {
    return true;
  }
  if (AVOID_LINK_RE.test(pathname)) return true;
  if (DOCS_PROSE_PATH_RE.test(pathname)) return true;
  // Skip localized duplicate roots like /ar, /zh, /ja, /es, /fr, /de, /ko
  if (/^\/[a-z]{2}(?:-[a-z]{2})?(\/|$)/i.test(pathname)) {
    const segs = pathname.split('/').filter(Boolean);
    const first = (segs[0] || '').toLowerCase();
    if (segs.length === 1 || (first.length === 2 && first !== 'ui' && first !== 'ai' && first !== 'ux')) return true;
  }
  return false;
}

/**
 * Analyzes URL path clusters across sitemap + HTML links to automatically discover
 * where a site's real content catalog lives (without hardcoding specific page names).
 * Example: if a site has 40 URLs under /creations/* or /components/* or /screens/*,
 * that prefix is automatically recognized as a high-value content cluster.
 */
function detectContentPrefixes(urls) {
  const prefixCounts = new Map();
  const twoSegCounts = new Map();

  for (const rawUrl of urls) {
    let u;
    try {
      u = new URL(rawUrl);
    } catch {
      continue;
    }
    if (isNonContentPath(u.pathname)) continue;
    const segs = u.pathname.split('/').filter(Boolean);
    if (segs.length >= 2) {
      const p1 = `/${segs[0].toLowerCase()}`;
      prefixCounts.set(p1, (prefixCounts.get(p1) || 0) + 1);
    }
    if (segs.length >= 3) {
      const p2 = `/${segs[0].toLowerCase()}/${segs[1].toLowerCase()}`;
      twoSegCounts.set(p2, (twoSegCounts.get(p2) || 0) + 1);
    }
  }

  const strongPrefixes = new Set();
  for (const [prefix, count] of prefixCounts.entries()) {
    if (count >= 4 || (count >= 2 && HIGH_VALUE_LINK_RE.test(prefix))) {
      strongPrefixes.add(prefix);
    }
  }
  for (const [prefix, count] of twoSegCounts.entries()) {
    if (count >= 3 || (count >= 2 && HIGH_VALUE_LINK_RE.test(prefix))) {
      strongPrefixes.add(prefix);
    }
  }

  return { strongPrefixes, prefixCounts, twoSegCounts };
}

function scoreAndBuildPageCandidate(
  absUrl,
  linkText,
  ariaLabel,
  site,
  {
    isPagination = false,
    inFooter = false,
    inMainOrAside = false,
    inSidebar = false,
    inTopNavOrHero = false,
    fromSitemap = false,
    strongPrefixes = null,
    sectionGroup = '',
  } = {}
) {
  let u;
  try {
    u = new URL(absUrl);
  } catch {
    return null;
  }

  if (/\.(zip|tar|gz|pdf|json|xml|txt|css|js|map|woff2?|ttf|eot|png|jpe?g|webp|svg|mp4|webm|ico)$/i.test(u.pathname)) {
    return null;
  }
  if (u.pathname === '/' || u.pathname === '') return null;

  const combinedText = `${u.pathname} ${linkText} ${ariaLabel}`;
  if (AVOID_LINK_RE.test(u.pathname)) {
    return null;
  }
  // Reject prose-only docs pages (getting-started, installation, cli, hooks, theming, etc.)
  if (DOCS_PROSE_PATH_RE.test(u.pathname)) {
    return null;
  }
  // Skip non-English locale duplicate paths (e.g. /ar/components, /zh/components)
  const segments = u.pathname.split('/').filter(Boolean);
  const firstSeg = (segments[0] || '').toLowerCase();
  if (segments.length >= 1 && /^[a-z]{2}(?:-[a-z]{2})?$/i.test(firstSeg) && firstSeg !== 'ui' && firstSeg !== 'ai' && firstSeg !== 'ux') {
    return null;
  }

  const p1 = segments.length >= 1 ? `/${segments[0].toLowerCase()}` : '';
  const p2 = segments.length >= 2 ? `/${segments[0].toLowerCase()}/${segments[1].toLowerCase()}` : '';
  const inStrongCluster = Boolean(
    strongPrefixes && (strongPrefixes.has(p1) || (p2 && strongPrefixes.has(p2)))
  );

  let score = fromSitemap ? 2 : 0;
  if (HIGH_VALUE_LINK_RE.test(u.pathname)) score += 5;
  if (HIGH_VALUE_LINK_RE.test(`${linkText} ${ariaLabel}`)) score += 4;
  if (inStrongCluster) score += 5;
  if (isPagination) score += 5;

  const isDetailPage =
    segments.length >= 2 &&
    (HIGH_VALUE_LINK_RE.test(segments[0]) ||
      HIGH_VALUE_LINK_RE.test(segments[1] || '') ||
      inStrongCluster ||
      inSidebar);

  // Listing / catalog hub pages (e.g. /components, /blocks, /screens, /templates, /showcase, /explore)
  // get highest priority so we enter them first and discover their full sidebar/catalog tree!
  const isHubPage =
    !isDetailPage &&
    (HIGH_VALUE_LINK_RE.test(segments[0] || '') ||
      inStrongCluster ||
      (inTopNavOrHero && HUB_CTA_TEXT_RE.test(`${linkText} ${ariaLabel}`)));

  if (isHubPage) {
    score += 8;
  } else if (isDetailPage) {
    score += inSidebar ? 5 : 3;
  }

  if (inSidebar) score += 4;
  if (inTopNavOrHero && HUB_CTA_TEXT_RE.test(`${linkText} ${ariaLabel}`)) score += 4;
  if (inFooter) score -= 5;
  if (inMainOrAside) score += 1;
  if (u.search && u.search.length > 45 && !isPagination) score -= 2;

  if (score < 3) return null;

  const { category } = inferCategoryAndSubcategory(combinedText, site.category || 'UI component');
  return {
    url: absUrl,
    normUrl: normalizeUrl(absUrl),
    score,
    category,
    label: linkText || segments[segments.length - 1] || '',
    isDetailPage,
    isHubPage,
    inSidebar: Boolean(inSidebar),
    sectionGroup: sectionGroup || p2 || p1 || category,
  };
}

/**
 * Interleaves candidates across categories AND section groups (e.g. Buttons, Gestures,
 * Menus, Blocks, Screens, Templates) so crawls get broad visual diversity instead of
 * exhausting the budget on 25 links from a single section.
 */
function interleaveByGroup(sortedCandidates, maxItems) {
  const picked = [];
  const seenNorms = new Set();
  const byGroup = new Map();

  for (const cand of sortedCandidates) {
    const key = `${cand.category || 'general'}::${cand.sectionGroup || ''}`;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(cand);
  }

  let added = true;
  while (picked.length < maxItems && added) {
    added = false;
    for (const list of byGroup.values()) {
      if (picked.length >= maxItems) break;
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

/**
 * Classifies whether a site's root URL (/) is a marketing landing homepage
 * (with hero banners/mockups and links to inner catalog/docs/component pages)
 * vs a direct visual gallery/feed root (like godly.website, seesaw.website, navbar.gallery).
 */
function isMarketingLandingRoot(rootHtml, rootUrl, discoveredPages = [], strongPrefixes = new Set()) {
  if (!rootHtml) return false;
  const $ = cheerio.load(rootHtml);

  const hubPages = discoveredPages.filter((p) => p.isHubPage || p.inSidebar);
  const detailPages = discoveredPages.filter((p) => p.isDetailPage);
  const hasStrongInnerCatalog =
    hubPages.length >= 1 || detailPages.length >= 4 || strongPrefixes.size >= 1;

  if (!hasStrongInnerCatalog) return false;

  // Check if root itself is a dense repeating visual gallery feed (many uniform cards with images/videos)
  const mainEl = $('main').length > 0 ? $('main') : $('body');
  const mainVisualCards = mainEl
    .find('article img, article video, figure img, figure video, a[href] img, a[href] video')
    .filter((_i, el) => {
      const $el = $(el);
      const w = parseInt($el.attr('width') || '0', 10) || 0;
      const h = parseInt($el.attr('height') || '0', 10) || 0;
      if ((w > 0 && w <= 48) || (h > 0 && h <= 48)) return false;
      return true;
    }).length;
  const pageText = mainEl.text().slice(0, 12000);

  // Marketing / component library homepage signals
  const hasDocsOrInstallSignals =
    /\b(get started|getting started|browse components|explore components|explore library|npm install|npx |pnpm add|yarn add|copy and paste|install via cli|pricing|pro access)\b/i.test(
      pageText
    );
  const hasComponentOrDocsHub = discoveredPages.some((p) =>
    /\/(components?|blocks?|screens?|primitives|elements?|docs|templates?|ui|playground|storybook)\b/i.test(p.url)
  );

  // If it clearly links to a component/docs/block/template hub and has install/browse CTAs,
  // `/` is a marketing homepage — skip its decorative hero imagery and scrape the inner catalog!
  if (hasComponentOrDocsHub && hasDocsOrInstallSignals) {
    return true;
  }

  // Even without install text, if `/` has very few gallery visuals (< 10) while inner pages have a large catalog (>= 6),
  // prefer the inner catalog pages over the marketing root.
  if (mainVisualCards < 10 && (detailPages.length >= 6 || hubPages.length >= 2)) {
    return true;
  }

  return false;
}

/**
 * Discovers resource pages and categories from /sitemap.xml (and 1 level of sitemap index).
 * Uses structural path-cluster detection so non-standard catalog paths are discovered automatically.
 */
async function discoverFromSitemap(origin, site, visitedSet = new Set(), signal = null, maxItems = 140) {
  const results = [];
  const seen = new Set();

  const parseXmlLocs = (xml) => {
    const out = [];
    const re = /<loc>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]+))\s*<\/loc>/gi;
    let m;
    while ((m = re.exec(xml)) !== null) {
      const raw = (m[1] || m[2] || '').trim().replace(/&amp;/gi, '&');
      if (raw) out.push(raw);
    }
    return out;
  };

  const { html: xml } = await fetchHtml(`${origin}/sitemap.xml`, { timeoutMs: 6000, signal });
  if (!xml) return results;

  let urls = [];
  if (/<sitemapindex/i.test(xml)) {
    const subSitemaps = parseXmlLocs(xml)
      .filter((smUrl) => isSameSiteHost(smUrl, site.url || origin))
      .slice(0, 3);
    for (const smUrl of subSitemaps) {
      if (signal?.aborted) break;
      const { html: subXml } = await fetchHtml(smUrl, { timeoutMs: 5000, signal });
      if (subXml) urls.push(...parseXmlLocs(subXml));
    }
  } else {
    urls = parseXmlLocs(xml);
  }

  const sameSiteUrls = urls.filter((u) => isSameSiteHost(u, site.url || origin));
  const { strongPrefixes } = detectContentPrefixes(sameSiteUrls);

  for (const rawUrl of sameSiteUrls) {
    const norm = normalizeUrl(rawUrl);
    if (!norm || visitedSet.has(norm) || seen.has(norm)) continue;
    const cand = scoreAndBuildPageCandidate(rawUrl, '', '', site, {
      fromSitemap: true,
      strongPrefixes,
    });
    if (cand) {
      seen.add(norm);
      results.push(cand);
    }
  }

  results.sort((a, b) => b.score - a.score);
  return interleaveByGroup(results, maxItems);
}

/**
 * Discovers and scores candidate subpages from HTML — including top nav hubs,
 * hero CTAs, sidebar navigation trees (e.g. Components / Blocks / Screens sidebars),
 * category lists, and pagination.
 */
function discoverCandidatePages(html, currentUrl, site, visitedSet = new Set(), { maxPages = 45 } = {}) {
  if (!html) return [];
  const $ = cheerio.load(html);

  // Pass 1: collect all same-site links to detect structural content clusters & sidebar trees
  const rawLinks = [];
  const allAbsUrls = [];

  $('a[href], link[rel="next"][href]').each((_i, el) => {
    const $a = $(el);
    const rawHref = $a.attr('href');
    const absUrl = resolveUrl(rawHref, currentUrl);
    if (!absUrl || !/^https?:\/\//i.test(absUrl)) return;
    if (!isSameSiteHost(absUrl, site.url || currentUrl)) return;

    const norm = normalizeUrl(absUrl);
    if (!norm || visitedSet.has(norm) || norm === normalizeUrl(currentUrl)) return;

    allAbsUrls.push(absUrl);

    const $aside = $a.closest('aside, [class*="sidebar"], [class*="sidenav"], [data-sidebar], nav[aria-label*="side" i], nav[aria-label*="docs" i], nav[aria-label*="component" i]');
    const inSidebar = $aside.length > 0;
    const inFooter = $a.closest('footer').length > 0;
    const inHeaderNav = !inSidebar && $a.closest('header, nav, [role="navigation"]').length > 0;
    const inMainOrAside = inSidebar || $a.closest('main, aside, nav, [role="navigation"]').length > 0;

    // Extract nearby sidebar section group title (e.g. "Buttons", "Gestures", "Menus", "Text fields")
    let sectionGroup = '';
    if (inSidebar) {
      const $group = $a.closest('ul, div, section');
      const groupHeading =
        $group.prev('button, h2, h3, h4, h5, span, div, p').first().text().replace(/\s+/g, ' ').trim() ||
        $group.children('button, h2, h3, h4, h5').first().text().replace(/\s+/g, ' ').trim();
      if (groupHeading && groupHeading.length <= 40) {
        sectionGroup = groupHeading.replace(/\d+$/, '').trim();
      }
    }

    const linkText = $a.text().replace(/\s+/g, ' ').trim();
    const ariaLabel = $a.attr('aria-label')?.trim() || '';
    const isPagination =
      $a.attr('rel') === 'next' ||
      PAGINATION_RE.test(absUrl) ||
      /^(next|more|load more|page \d+)$/i.test(linkText);

    rawLinks.push({
      absUrl,
      norm,
      linkText,
      ariaLabel,
      isPagination,
      inFooter,
      inMainOrAside,
      inSidebar,
      inTopNavOrHero: inHeaderNav || (!inFooter && HUB_CTA_TEXT_RE.test(linkText)),
      sectionGroup,
    });
  });

  const { strongPrefixes } = detectContentPrefixes(allAbsUrls);
  const candidates = new Map();

  for (const link of rawLinks) {
    const cand = scoreAndBuildPageCandidate(link.absUrl, link.linkText, link.ariaLabel, site, {
      isPagination: link.isPagination,
      inFooter: link.inFooter,
      inMainOrAside: link.inMainOrAside,
      inSidebar: link.inSidebar,
      inTopNavOrHero: link.inTopNavOrHero,
      strongPrefixes,
      sectionGroup: link.sectionGroup,
    });
    if (!cand) continue;

    const existing = candidates.get(link.norm);
    if (!existing || cand.score > existing.score) {
      candidates.set(link.norm, cand);
    }
  }

  const sorted = Array.from(candidates.values()).sort((a, b) => b.score - a.score);
  return interleaveByGroup(sorted, maxPages);
}

module.exports = {
  isSameSiteHost,
  detectContentPrefixes,
  isMarketingLandingRoot,
  discoverFromSitemap,
  discoverCandidatePages,
};
