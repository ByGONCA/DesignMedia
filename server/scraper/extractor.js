const { resolveUrl, hashContent } = require('./utils');
const {
  evaluateVisualContext,
  inferCategoryAndSubcategory,
  isIconOrAssetLibrary,
  resolveComponentMetadata,
} = require('./contextFilter');

function pickBestSrcset(srcsetStr) {
  if (!srcsetStr || typeof srcsetStr !== 'string') return '';
  const candidates = srcsetStr
    .split(',')
    .map((part) => {
      const tokens = part.trim().split(/\s+/);
      const url = tokens[0] || '';
      const desc = tokens[1] || '';
      let weight = 1;
      if (desc.endsWith('w')) weight = parseInt(desc, 10) || 1;
      else if (desc.endsWith('x')) weight = (parseFloat(desc) || 1) * 1000;
      return { url, weight };
    })
    .filter((c) => c.url);
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => b.weight - a.weight);
  return candidates[0].url;
}

function getDomContext($, $el, pageUrl, site) {
  const parents = $el.parents().slice(0, 6);
  let inNav = $el.closest('nav, [role="navigation"]').length > 0;
  let inHeader = $el.closest('header').length > 0;
  let inFooter = $el.closest('footer').length > 0;
  const inMain = $el.closest('main, [role="main"]').length > 0;
  const inArticleOrFigure = $el.closest('article, figure').length > 0;

  let classAndIdChain = `${$el.attr('class') || ''} ${$el.attr('id') || ''}`;
  parents.each((_i, p) => {
    const $p = $(p);
    classAndIdChain += ` ${$p.attr('class') || ''} ${$p.attr('id') || ''}`;
  });
  classAndIdChain = classAndIdChain.trim();

  const inCookieOrAd =
    /\b(cookie|consent|gdpr|privacy-banner|ad-banner|advertisement|sponsor-banner)\b/i.test(
      classAndIdChain
    );
  const inAuthorOrTestimonial =
    /\b(author|byline|testimonial|reviewer|avatar-group|team-member|contributor)\b/i.test(
      classAndIdChain
    );
  const inDemoOrPreview =
    /\b(preview|demo|showcase|example|playground|sandbox|live-demo|stage|specimen|canvas-wrapper)\b/i.test(
      classAndIdChain
    );
  const inCardOrGrid =
    /\b(card|grid|masonry|gallery|tile|item|shot|block|icon-grid|icon-card|component-card)\b/i.test(
      classAndIdChain
    );

  // If inside <header> but also inside a hero/showcase/demo, don't treat as nav chrome
  if (inHeader && inDemoOrPreview) {
    inHeader = false;
  }

  const $parentLink = $el.closest('a[href]');
  const linkHref = resolveUrl($parentLink.attr('href'), pageUrl);
  let linksToHome = false;
  if (linkHref) {
    try {
      const lu = new URL(linkHref);
      const su = new URL(site.url || pageUrl);
      if (lu.hostname === su.hostname && (lu.pathname === '/' || lu.pathname === '')) {
        linksToHome = true;
      }
    } catch {
      // ignore
    }
  }

  const cleanText = ($node) => {
    if (!$node || $node.length === 0) return '';
    const $c = $node.first().clone();
    $c.find('script, style, noscript').remove();
    return $c.text().replace(/\s+/g, ' ').trim();
  };

  const $card = $el.closest('article, figure, li, [class*="card"], [class*="item"], a[href], section');
  const nearbyHeading =
    cleanText($card.find('h1, h2, h3, h4, figcaption, [class*="title"], [class*="name"]')) ||
    cleanText($el.closest('section, div').prevAll('h1, h2, h3, h4')) ||
    '';

  const containerLabel =
    $el.attr('aria-label')?.trim() ||
    $card.attr('aria-label')?.trim() ||
    $card.attr('data-component')?.trim() ||
    $card.attr('data-title')?.trim() ||
    $card.attr('data-name')?.trim() ||
    '';

  const nearbyText =
    cleanText($card.find('p, [class*="desc"], [class*="subtitle"]')).slice(0, 160) || '';

  return {
    inNav,
    inHeader,
    inFooter,
    inMain,
    inArticleOrFigure,
    inCookieOrAd,
    inAuthorOrTestimonial,
    inDemoOrPreview,
    inCardOrGrid,
    inButton: $el.closest('button, [role="button"]').length > 0,
    linksToHome,
    linkHref,
    classAndIdChain,
    nearbyHeading: nearbyHeading.slice(0, 100),
    containerLabel: containerLabel.slice(0, 100),
    nearbyText,
    ariaHidden: $el.attr('aria-hidden') === 'true',
  };
}

function normalizeSvgForPreview($, $svg) {
  const $clone = $svg.clone();
  if (!$clone.attr('xmlns')) {
    $clone.attr('xmlns', 'http://www.w3.org/2000/svg');
  }
  const rawW = parseInt($clone.attr('width') || '0', 10);
  const rawH = parseInt($clone.attr('height') || '0', 10);
  const viewBox = $clone.attr('viewBox') || $clone.attr('viewbox') || '';

  if (!viewBox && rawW > 0 && rawH > 0) {
    $clone.attr('viewBox', `0 0 ${rawW} ${rawH}`);
  }
  // Ensure crisp rendering >= 128px in MasonryCard without tripping tiny-image filters
  if (!rawW || rawW < 96) $clone.attr('width', '160');
  if (!rawH || rawH < 96) $clone.attr('height', '160');

  // Replace currentColor with light stroke/fill so dark-mode MasonryCard shows it clearly
  let markup = $.html($clone);
  markup = markup.replace(/currentColor/gi, '#e4e4e7');
  return {
    dataUri: `data:image/svg+xml;utf8,${encodeURIComponent(markup)}`,
    contentHash: hashContent(markup),
    width: rawW || 24,
    height: rawH || 24,
  };
}

function buildGradientDataUri(gradientCss) {
  const safeCss = String(gradientCss).replace(/["<>]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:400px;height:300px;background:${safeCss};"></div></foreignObject></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function extractVisualsFromHtml({ html, pageUrl, site, pageCategory = null, deduplicator }) {
  if (!html) return { items: [], pageTitle: '', pageDescription: '' };
  const cheerio = require('cheerio');
  const $ = cheerio.load(html);

  const pageTitle =
    $('meta[property="og:title"]').attr('content')?.trim() || $('title').text().trim() || '';
  const pageDescription =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    $('meta[name="description"]').attr('content')?.trim() ||
    '';

  const pageContext = {
    url: pageUrl,
    title: pageTitle,
    description: pageDescription,
  };

  const activeFallbackCategory =
    pageCategory ||
    inferCategoryAndSubcategory(`${pageUrl} ${pageTitle}`, site.category || 'UI component').category;

  const items = [];
  const stats = { rejected: 0, duplicates: 0 };
  const siteTag = (site.name || 'web').toLowerCase().replace(/\W+/g, '-');

  const pushIfAccepted = (rawCandidate, itemMeta) => {
    const evaluation = evaluateVisualContext({
      ...rawCandidate,
      site,
      pageContext,
    });
    if (!evaluation.accepted) {
      stats.rejected += 1;
      return;
    }

    const { category, subcategory } = inferCategoryAndSubcategory(
      `${itemMeta.title} ${itemMeta.sourceUrl} ${pageUrl} ${rawCandidate.nearbyHeading || ''}`,
      activeFallbackCategory,
      itemMeta.mediaType
    );

    const meta = resolveComponentMetadata({
      nearbyHeading: rawCandidate.nearbyHeading,
      containerLabel: rawCandidate.containerLabel,
      nearbyText: itemMeta.description || rawCandidate.nearbyText,
      adapterTitle: itemMeta.title,
      alt: rawCandidate.alt,
      sourceUrl: itemMeta.sourceUrl || pageUrl,
      siteName: site.name,
      category,
      subcategory,
    });

    const item = {
      id: itemMeta.id,
      title: meta.title,
      description: meta.description,
      rawMetadata: meta.rawMetadata,
      sourceUrl: itemMeta.sourceUrl || pageUrl,
      platform: 'web',
      siteId: site.id,
      siteName: site.name,
      sourceLibrary: site.name,
      category,
      subcategory,
      tags: Array.from(new Set([...(itemMeta.tags || []), siteTag].filter(Boolean))),
      palette: [],
      mediaUrl: itemMeta.mediaUrl,
      mediaType: itemMeta.mediaType,
      dimensions:
        rawCandidate.width > 0 && rawCandidate.height > 0
          ? { width: rawCandidate.width, height: rawCandidate.height }
          : undefined,
      extractionMethod: itemMeta.extractionMethod,
      contextScore: evaluation.score,
      contentHash: itemMeta.contentHash || undefined,
      isDiscover: true,
    };

    if (deduplicator && deduplicator.has(item)) {
      stats.duplicates += 1;
      return;
    }
    if (deduplicator) deduplicator.add(item);
    items.push(item);
  };

  // 1. <video> & <source> elements (highest priority)
  $('video').each((idx, el) => {
    const $el = $(el);
    const rawVid =
      $el.attr('src') ||
      $el.find('source').first().attr('src') ||
      $el.attr('data-src') ||
      '';
    const mediaUrl = resolveUrl(rawVid, pageUrl);
    if (!mediaUrl) return;

    const domCtx = getDomContext($, $el, pageUrl, site);
    const width = parseInt($el.attr('width') || '0', 10);
    const height = parseInt($el.attr('height') || '0', 10);
    const title =
      $el.attr('aria-label')?.trim() ||
      domCtx.nearbyHeading ||
      `${site.name} Motion`;

    pushIfAccepted(
      {
        ...domCtx,
        mediaUrl,
        title,
        mediaType: 'video',
        width,
        height,
      },
      {
        id: `disc-v-${site.id}-${idx}-${hashContent(mediaUrl).slice(0, 6)}`,
        title,
        sourceUrl: domCtx.linkHref || pageUrl,
        mediaUrl,
        mediaType: 'video',
        tags: ['video', 'motion'],
        extractionMethod: 'cheerio-video',
      }
    );
  });

  // 2. <picture> and <img> elements (including srcset)
  $('img').each((idx, el) => {
    const $el = $(el);
    const $picture = $el.closest('picture');
    let rawSrc = '';
    let extractionMethod = 'cheerio-img';

    if ($picture.length > 0) {
      const $source = $picture.find('source[srcset]').first();
      if ($source.length > 0) {
        rawSrc = pickBestSrcset($source.attr('srcset'));
        extractionMethod = 'cheerio-picture';
      }
    }
    if (!rawSrc) {
      rawSrc =
        pickBestSrcset($el.attr('srcset')) ||
        $el.attr('data-src') ||
        $el.attr('src') ||
        '';
    }

    const mediaUrl = resolveUrl(rawSrc, pageUrl);
    if (!mediaUrl) return;

    const domCtx = getDomContext($, $el, pageUrl, site);
    const width = parseInt($el.attr('width') || '0', 10);
    const height = parseInt($el.attr('height') || '0', 10);
    const alt = $el.attr('alt')?.trim() || '';
    const isSvg = /\.svg(\?.*)?$/i.test(mediaUrl) || mediaUrl.startsWith('data:image/svg+xml');
    const isGif = /\.gif(\?.*)?$/i.test(mediaUrl);

    const title =
      domCtx.nearbyHeading ||
      domCtx.containerLabel ||
      alt ||
      '';

    pushIfAccepted(
      {
        ...domCtx,
        mediaUrl,
        title,
        alt,
        mediaType: isSvg ? 'svg' : 'image',
        width,
        height,
      },
      {
        id: `disc-img-${site.id}-${idx}-${hashContent(mediaUrl).slice(0, 6)}`,
        title,
        sourceUrl: domCtx.linkHref || pageUrl,
        mediaUrl,
        mediaType: 'image',
        tags: [isGif ? 'gif' : isSvg ? 'svg' : 'visual'],
        extractionMethod,
      }
    );
  });

  // 3. Direct .mp4 / .webm / .m4v / .gif URLs embedded in Next.js/JSON props
  const animMatches = html.match(/https?:\/\/[^"'\s\\<>]+\.(?:mp4|webm|m4v|gif)(?:\?[^"'\s\\<>]*)?/gi) || [];
  for (let i = 0; i < animMatches.length && i < 30; i++) {
    const rawAnim = animMatches[i];
    const isVideo = /\.(mp4|webm|m4v)(\?.*)?$/i.test(rawAnim);
    pushIfAccepted(
      {
        mediaUrl: rawAnim,
        title: `${site.name} Animation`,
        mediaType: isVideo ? 'video' : 'image',
        inMain: true,
        inDemoOrPreview: true,
      },
      {
        id: `disc-anim-${site.id}-${i}-${hashContent(rawAnim).slice(0, 6)}`,
        title: `${site.name} Animation`,
        sourceUrl: pageUrl,
        mediaUrl: rawAnim,
        mediaType: isVideo ? 'video' : 'image',
        tags: [isVideo ? 'video' : 'gif', 'motion'],
        extractionMethod: 'cheerio-html-anim',
      }
    );
  }

  // 4. Inline <svg> assets (only when contextually valid: icon/logo/illustration library or showcase)
  const assetLib = isIconOrAssetLibrary(site, pageContext);
  $('svg').each((idx, el) => {
    if (items.length >= 80) return false;
    const $svg = $(el);
    // Skip nested SVGs
    if ($svg.parents('svg').length > 0) return;

    const domCtx = getDomContext($, $svg, pageUrl, site);
    const width = parseInt($svg.attr('width') || '0', 10);
    const height = parseInt($svg.attr('height') || '0', 10);

    // Quick pre-filter before serializing large DOM trees
    if (!assetLib && !domCtx.inDemoOrPreview && !domCtx.inCardOrGrid && width < 48 && height < 48) {
      return;
    }

    const title =
      $svg.attr('aria-label')?.trim() ||
      $svg.find('title').first().text().trim() ||
      domCtx.nearbyHeading ||
      $svg.closest('[data-name], [title]').attr('data-name') ||
      $svg.closest('[title]').attr('title') ||
      '';

    const svgInfo = normalizeSvgForPreview($, $svg);
    pushIfAccepted(
      {
        ...domCtx,
        mediaUrl: svgInfo.dataUri,
        title: title || `${site.name} Vector`,
        mediaType: 'svg-inline',
        width: svgInfo.width,
        height: svgInfo.height,
      },
      {
        id: `disc-svg-${site.id}-${idx}-${svgInfo.contentHash.slice(0, 6)}`,
        title: title || `${site.name} Vector`,
        sourceUrl: domCtx.linkHref || pageUrl,
        mediaUrl: svgInfo.dataUri,
        mediaType: 'image',
        tags: ['svg', 'vector'],
        extractionMethod: 'cheerio-svg',
        contentHash: svgInfo.contentHash,
      }
    );
  });

  // 5. CSS background-image & gradients in inline styles
  $('[style*="background"]').each((idx, el) => {
    if (items.length >= 80) return false;
    const $el = $(el);
    const style = $el.attr('style') || '';
    const domCtx = getDomContext($, $el, pageUrl, site);

    const urlMatch = style.match(/background(?:-image)?\s*:[^;]*url\(\s*['"]?([^'")]+)['"]?\s*\)/i);
    if (urlMatch?.[1]) {
      const mediaUrl = resolveUrl(urlMatch[1], pageUrl);
      if (mediaUrl) {
        const title = domCtx.nearbyHeading || `${site.name} Background`;
        pushIfAccepted(
          {
            ...domCtx,
            mediaUrl,
            title,
            mediaType: 'image',
          },
          {
            id: `disc-bg-${site.id}-${idx}-${hashContent(mediaUrl).slice(0, 6)}`,
            title,
            sourceUrl: domCtx.linkHref || pageUrl,
            mediaUrl,
            mediaType: 'image',
            tags: ['background'],
            extractionMethod: 'cheerio-css-bg',
          }
        );
      }
      return;
    }

    const gradMatch = style.match(/(?:linear|radial|conic)-gradient\([^;]+\)/i);
    if (gradMatch?.[0] && (assetLib || domCtx.inDemoOrPreview || domCtx.inCardOrGrid)) {
      const dataUri = buildGradientDataUri(gradMatch[0]);
      const hash = hashContent(gradMatch[0]);
      const title = domCtx.nearbyHeading || `${site.name} Gradient`;
      pushIfAccepted(
        {
          ...domCtx,
          mediaUrl: dataUri,
          title,
          mediaType: 'css-gradient',
          width: 400,
          height: 300,
        },
        {
          id: `disc-grad-${site.id}-${idx}-${hash.slice(0, 6)}`,
          title,
          sourceUrl: domCtx.linkHref || pageUrl,
          mediaUrl: dataUri,
          mediaType: 'image',
          tags: ['gradient', 'background'],
          extractionMethod: 'cheerio-css-gradient',
          contentHash: hash,
        }
      );
    }
  });

  return { items, pageTitle, pageDescription, stats };
}

module.exports = {
  pickBestSrcset,
  getDomContext,
  extractVisualsFromHtml,
};
