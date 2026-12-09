const HARD_JUNK_URL_RE =
  /1x1|pixel\.(?:gif|png)|spacer\.(?:gif|png)|blank\.(?:gif|png)|gravatar\.com|pbs\.twimg\.com\/profile_images|avatars\.githubusercontent\.com|api\.dicebear\.com|avatar\.vercel\.sh|pravatar\.cc|ui-avatars\.com|boringavatars|robohash\.org|multiavatar\.com|google\.com\/s2\/favicons|icons\.duckduckgo\.com|shields\.io|shieldcn\.dev|badgen\.net|doubleclick\.net|googlesyndication|google-analytics|facebook\.com\/tr|bat\.bing\.com|ethicalads\.io|buysellads\.com|doubleverify\.com|carbonads\.|favicon(?:[-_.][^/?#]*)?\.(?:ico|png|svg|webp|jpe?g|gif|webm)|\/favicon\/|apple-touch-icon|site-icon|\/assets\/favicon\/|\/sponsor-media\/|\/sponsor-uploads\/|\/sponsors?(?:\/|$)|\/sponsorships?\/|\/%23[a-z0-9_-]+|i\.ytimg\.com\/vi\/|img\.youtube\.com\/vi\//i;

const CHROME_CONTAINER_RE =
  /\b(navbar|nav-bar|top-nav|site-nav|sidebar-nav|breadcrumb|pagination|cookie|consent|gdpr|privacy-banner|ad-banner|advertisement|sponsor-banner|sponsor|newsletter|footer-links|social-links|auth-bar|account-menu|user-menu|search-bar|search-box)\b/i;

const POSITIVE_CONTAINER_RE =
  /\b(preview|demo|showcase|example|playground|sandbox|component|gallery|grid|masonry|template|stage|specimen|shot|card|tile|block|widget|pattern|effect|shader|illustration|icon-grid|icon-list|icons|asset|canvas|interactive|live-demo)\b/i;

const UI_CHROME_ICON_NAME_RE =
  /^(chevron|arrow|caret|close|dismiss|menu|hamburger|search|magnifier|external-link|copy|copy command|check|plus|minus|dots|ellipsis|spinner|spinner-small|loading|toggle sidebar|social-twitter|social-github|discord|en|ui|button|form|examples|appearance|backgrounds?|coming soon\.?.*)$/i;

const JUNK_TITLE_RE =
  /^(home|skip to content|menu|close|search|login|sign in|sign up|get started|documentation|changelog|privacy policy|terms of service|cookie settings|loading|toggle sidebar|copy command|become the first sponsor)$/i;

const ICON_LIBRARY_RE =
  /\b(iconify|lucide|heroicons|phosphor|tabler|iconoir|feathericons?|remixicon|radix\s*icons|hugeicons|neaticons|jiggicons|central\s*icon|runeicons|simple-icons|streamlinehq|teenyicons|atlasicons)\b/i;

const LOGO_BRAND_LIBRARY_RE =
  /\b(svgl|rebrand|fontinlogo|brandbird|logosystem|bravemark|worldvectorlogo|logobook|logggos)\b/i;

const BG_ILLUSTRATION_LIBRARY_RE =
  /\b(grainient|shadergradient|meshgradient|haikei|fffuel|bgjar|svgbackgrounds|heropatterns|magicpattern|coolbackgrounds|uigradients|gradienta|undraw|storyset|humaaans|openpeeps|blush|drawkit|illlustrations)\b/i;

const AVATAR_URL_RE =
  /(?:\/(?:testimonials?|avatars?|authors?|profiles?|curators?|team|people|headshots?|portraits?)\/|\/avatar[-_][a-z0-9_-]*\.(?:png|jpe?g|webp|avif|gif|svg)|[-_]avatar(?:$|\/|\.(?:png|jpe?g|webp|avif|gif|svg))|avatar[-_]?\d*\.(?:png|jpe?g|webp|avif|gif|svg)|lh3\.googleusercontent\.com|cdn\.discordapp\.com\/avatars\/|img\.clerk\.com|images\.clerk\.dev|unavatar\.io)/i;

const PARTNER_OR_TOKEN_URL_RE =
  /\/(?:customers?|clients?|partners?|sponsors?|sponsorships?|companies|used-by|trusted|tokens?|ai-logos?|integrations?)\//i;

const OWN_LOGO_URL_RE =
  /(?:\/(?:logo|logos|brand|brands|shadcn-labs-brand)\/|\/(?:[a-z0-9-]*[-_])?(?:logo|logomark|wordmark|brandmark)(?:[-_][a-z0-9]+){0,3}\.(?:png|svg|webp|jpe?g|avif)|winfloat[-_]icon)/i;

const DEMO_PLACEHOLDER_PHOTO_RE =
  /(?:(?:images|source|plus)\.unsplash\.com|(?:images|videos)\.pexels\.com|images\.(?:beta\.)?cosmos\.so|picsum\.photos|placekitten|placehold\.co|via\.placeholder\.com|\/hover-img\/|\/parallax-slider-images?\/|\/imagess\/|\/demo-images\/|\/sample-images\/|\/template-assets\/|\/templates\/[^/]*(?:cover|profile|avatar|portrait)|\/carousel\/|\/ai-chat\/gallery\/|\/composer-panel\/|\/landing\/(?:hero\/neutral-|gradient\/)|\/organs\/|\/textures\/(?:debut-light|fabric-of-squares|groovepaper)|google-play-best-of|\/assets\/icons\/tile-|turbo-flourish|\/sparkles\.gif$|\/wp-content\/themes\/[^/]+\/dist\/images\/)/i;

const SPONSOR_TEXT_RE = /\b(sponsors?|sponsored|sponsorship|hosting sponsor|productivity sponsor)\b/i;

/**
 * Unwraps Next.js /_next/image?url=... proxy URLs and decodes percent-encoding
 * so junk/avatar/logo/favicon filters work reliably on proxied image URLs.
 */
function decodeMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  let target = url.trim();
  if (target.startsWith('data:')) return target;
  try {
    if (/\/_next\/image\?/i.test(target)) {
      const parsed = new URL(target);
      const inner = parsed.searchParams.get('url');
      if (inner) target = `${target} ${inner}`;
    }
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

function isHardJunkUrl(url) {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('javascript:') || trimmed === 'about:blank') return true;
  if (trimmed.startsWith('#')) return true;
  if (/\.ico(\?.*)?$/i.test(trimmed)) return true;
  if (trimmed.startsWith('data:image/')) {
    // Reject tiny blur placeholders (e.g., Next.js 16x12 base64 PNG/GIF/WebP placeholders)
    if (!trimmed.startsWith('data:image/svg') && trimmed.length < 1500) return true;
    return false;
  }
  const decoded = decodeMediaUrl(trimmed);
  if (HARD_JUNK_URL_RE.test(trimmed) || HARD_JUNK_URL_RE.test(decoded)) return true;
  // Reject CSS filter fragment references resolved into URLs (e.g. https://site.dev/%23noiseFilter)
  if (/\/(?:%23|#)[a-z0-9_-]+$/i.test(trimmed) || /\/#[a-z0-9_-]+$/i.test(decoded)) return true;
  return false;
}

function getSiteHost(urlStr) {
  if (!urlStr) return '';
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function isIconLibrary(site = {}) {
  const cat = (site.category || '').toLowerCase();
  if (cat === 'icon' || cat === 'icons') return true;
  const identity = `${site.name || ''} ${getSiteHost(site.url)}`.toLowerCase();
  return ICON_LIBRARY_RE.test(identity);
}

function isLogoOrBrandLibrary(site = {}) {
  const cat = (site.category || '').toLowerCase();
  if (cat === 'branding') return true;
  const identity = `${site.name || ''} ${getSiteHost(site.url)}`.toLowerCase();
  return LOGO_BRAND_LIBRARY_RE.test(identity);
}

function isBackgroundOrIllustrationLibrary(site = {}) {
  const cat = (site.category || '').toLowerCase();
  if (cat === 'illustration') return true;
  const identity = `${site.name || ''} ${getSiteHost(site.url)}`.toLowerCase();
  return BG_ILLUSTRATION_LIBRARY_RE.test(identity);
}

/**
 * Only returns true if the SITE itself is a dedicated icon, logo/brand, or
 * illustration/background library — never triggered by random words in a page title.
 */
function isIconOrAssetLibrary(site = {}) {
  return isIconLibrary(site) || isLogoOrBrandLibrary(site) || isBackgroundOrIllustrationLibrary(site);
}

function parseInlineSvgViewBox(dataUri) {
  if (!dataUri || !dataUri.startsWith('data:image/svg')) return null;
  const decoded = (() => {
    try {
      return decodeURIComponent(dataUri.slice(0, 4000));
    } catch {
      return dataUri.slice(0, 4000);
    }
  })();
  const isAriaHidden = /aria-hidden\s*=\s*["']true["']/i.test(decoded);
  const hasDecorativeClass =
    /(?:sponsor|annot-circle|lettering-fallback|edge-light-button__arrow|hero-tunnel-svg|tune-dim-svg|spinner|lucide-)/i.test(
      decoded
    );
  const vbMatch = decoded.match(/viewBox\s*=\s*["']\s*([\d.-]+)[\s,]+([\d.-]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i);
  let vbW = 0;
  let vbH = 0;
  if (vbMatch) {
    vbW = parseFloat(vbMatch[3]) || 0;
    vbH = parseFloat(vbMatch[4]) || 0;
  }
  return { isAriaHidden, hasDecorativeClass, vbW, vbH, decoded };
}

/**
 * Contextually scores whether a candidate visual element is an actual library resource
 * (component preview, icon, illustration, template, video, background, etc.)
 * vs website interface chrome (nav logo, footer icon, cookie banner, author avatar, demo photo, etc.).
 */
function evaluateVisualContext(candidate) {
  const {
    mediaUrl = '',
    title = '',
    alt = '',
    mediaType = 'image',
    width = 0,
    height = 0,
    inNav = false,
    inHeader = false,
    inFooter = false,
    inMain = false,
    inArticleOrFigure = false,
    inCookieOrAd = false,
    inAuthorOrTestimonial = false,
    inDemoOrPreview = false,
    inCardOrGrid = false,
    inButton = false,
    linksToHome = false,
    ariaHidden = false,
    classAndIdChain = '',
    nearbyHeading = '',
    nearbyText = '',
    site = {},
    pageContext = {},
  } = candidate;

  const reasons = [];

  if (mediaType !== 'svg-inline' && mediaType !== 'canvas' && mediaType !== 'css-gradient') {
    if (isHardJunkUrl(mediaUrl)) {
      return { score: -100, accepted: false, reasons: ['hard-junk-url'] };
    }
  }

  if (inCookieOrAd) {
    return { score: -100, accepted: false, reasons: ['cookie-or-ad-container'] };
  }

  const decodedUrl = decodeMediaUrl(mediaUrl);
  const cleanTitle = (title || alt || '').trim();
  const iconLib = isIconLibrary(site);
  const logoLib = isLogoOrBrandLibrary(site);
  const bgLib = isBackgroundOrIllustrationLibrary(site);
  const assetLibrary = iconLib || logoLib || bgLib;
  const isUiComponentSite =
    !assetLibrary &&
    ((site.category || '').toLowerCase() === 'ui component' ||
      /ui|shadcn|component|motion|blocks|transitions/i.test(`${site.name || ''} ${site.url || ''}`));

  // Unconditionally block sponsors (URL, title, text, or DOM class)
  if (SPONSOR_TEXT_RE.test(`${cleanTitle} ${nearbyHeading} ${nearbyText} ${classAndIdChain} ${decodedUrl}`)) {
    return { score: -100, accepted: false, reasons: ['sponsor-content'] };
  }

  if (cleanTitle && JUNK_TITLE_RE.test(cleanTitle)) {
    if (!iconLib || inNav || inHeader || inFooter) {
      return { score: -80, accepted: false, reasons: ['junk-ui-title'] };
    }
  }

  if (width > 0 && height > 0 && (width <= 4 || height <= 4)) {
    return { score: -100, accepted: false, reasons: ['tracking-pixel-dimensions'] };
  }

  // Block raw avatars, headshots, and testimonials unconditionally
  if (inAuthorOrTestimonial || AVATAR_URL_RE.test(decodedUrl)) {
    return { score: -100, accepted: false, reasons: ['author-or-testimonial-avatar'] };
  }

  // Block tiny raster icons/badges on non-icon libraries
  const isTinyRaster =
    mediaType === 'image' && width > 0 && height > 0 && (width <= 80 || height <= 80);
  if (isTinyRaster && !iconLib) {
    return { score: -100, accepted: false, reasons: ['tiny-raster-ui-or-icon'] };
  }

  // Block tiny OG-image thumbnails served via _next/image
  if (/og[-_]?image/i.test(decodedUrl) && (/[?&]w=(?:128|256|384)\b/i.test(mediaUrl) || (width > 0 && width < 400))) {
    return { score: -90, accepted: false, reasons: ['small-og-thumbnail'] };
  }

  // Block site brand logos, customer logo clouds, AI/token icons on non-logo libraries
  const isPartnerOrCustomerHeading =
    /\b(used by|trusted by|backed by|powered by|as seen in|our customers|featured in|loved by teams)\b/i.test(
      `${nearbyHeading} ${nearbyText} ${cleanTitle}`
    );
  if ((PARTNER_OR_TOKEN_URL_RE.test(decodedUrl) || isPartnerOrCustomerHeading) && !logoLib) {
    return { score: -95, accepted: false, reasons: ['partner-customer-or-token-logo'] };
  }

  const siteNameLower = (site.name || '').toLowerCase().trim();
  const isOwnBrandLogo =
    !logoLib &&
    (OWN_LOGO_URL_RE.test(decodedUrl) ||
      (siteNameLower &&
        cleanTitle.toLowerCase().includes(siteNameLower) &&
        (/\b(logo|home)\b/i.test(`${cleanTitle} ${decodedUrl} ${classAndIdChain}`) || linksToHome)));
  if (isOwnBrandLogo) {
    return { score: -95, accepted: false, reasons: ['site-or-brand-logo'] };
  }

  // Block stock/placeholder demo photos ripped out of UI component, template, docs, SaaS, or landing pages
  const isCuratedGallery = /dribbble|godly|onepagelove|lapa|awwwards|mobbin|seesaw|landingfolio|horizonx/i.test(
    site.name || ''
  );
  if (!assetLibrary && !isCuratedGallery && DEMO_PLACEHOLDER_PHOTO_RE.test(decodedUrl)) {
    return { score: -95, accepted: false, reasons: ['demo-placeholder-photo'] };
  }

  let score = 0;
  const contextText = `${nearbyHeading} ${nearbyText} ${cleanTitle} ${pageContext.title || ''} ${pageContext.url || ''}`.toLowerCase();
  const isAboutBackground = bgLib || /\b(backgrounds?|gradients?|shaders?|patterns?|textures?)\b/.test(contextText);

  // 1. Structural & container signals
  if (inDemoOrPreview) {
    score += 5;
    reasons.push('+demo-preview-container');
  }
  if (inCardOrGrid) {
    score += 3;
    reasons.push('+card-or-grid');
  }
  if (inMain) {
    score += 2;
    reasons.push('+in-main');
  }
  if (inArticleOrFigure) {
    score += 2;
    reasons.push('+article-or-figure');
  }

  if (POSITIVE_CONTAINER_RE.test(classAndIdChain)) {
    score += 3;
    reasons.push('+positive-class-chain');
  }

  if (CHROME_CONTAINER_RE.test(classAndIdChain) && !inDemoOrPreview) {
    score -= 6;
    reasons.push('-chrome-class-chain');
  }

  if (inNav && !inDemoOrPreview) {
    score -= 8;
    reasons.push('-in-nav');
  }
  if (inFooter && !inDemoOrPreview) {
    score -= 8;
    reasons.push('-in-footer');
  }
  if (inHeader && !inDemoOrPreview) {
    if (linksToHome || (width > 0 && width < 220)) {
      score -= 8;
      reasons.push('-header-logo-or-small');
    } else {
      score -= 4;
      reasons.push('-in-header');
    }
  }

  if (linksToHome && !inDemoOrPreview && !inCardOrGrid) {
    score -= 6;
    reasons.push('-links-to-home');
  }

  // 2. Media type & resolution signals
  if (mediaType === 'video' || mediaType === 'canvas' || mediaType === 'screenshot') {
    score += 4;
    reasons.push(`+high-value-media:${mediaType}`);
  } else if (mediaType === 'svg' || mediaType === 'svg-inline') {
    const svgInfo = parseInlineSvgViewBox(mediaUrl);
    const effectiveW = width || svgInfo?.vbW || 0;
    const effectiveH = height || svgInfo?.vbH || 0;
    const isTinySvg = effectiveW > 0 && effectiveH > 0 && (effectiveW <= 48 || effectiveH <= 48);
    const isUiActionTitle =
      /\b(copy prompt|copy command|open in full ?screen|pause clip|play clip|close|dismiss|toggle sidebar|loading)\b/i.test(
        cleanTitle
      );

    if ((UI_CHROME_ICON_NAME_RE.test(cleanTitle) || isUiActionTitle) && !iconLib) {
      return { score: -95, accepted: false, reasons: ['ui-chrome-svg'] };
    }
    if (inButton && !iconLib) {
      return { score: -95, accepted: false, reasons: ['button-ui-svg'] };
    }
    if ((ariaHidden || svgInfo?.isAriaHidden || svgInfo?.hasDecorativeClass) && !iconLib && !bgLib) {
      return { score: -95, accepted: false, reasons: ['decorative-or-aria-hidden-svg'] };
    }
    if (isTinySvg) {
      if (iconLib && !inNav && !inHeader && !inFooter) {
        score += 2;
        reasons.push('+valid-library-icon-svg');
      } else {
        return { score: -95, accepted: false, reasons: ['tiny-ui-svg-non-library'] };
      }
    } else if (iconLib || logoLib || bgLib) {
      score += 3;
      reasons.push('+valid-library-svg-resource');
    } else if (isUiComponentSite) {
      // On UI component sites, raw inline SVGs are almost always brand marks, icons, or decorative blobs
      // unless they are clearly large non-square component diagrams inside a preview container
      if (inDemoOrPreview && effectiveW >= 220 && effectiveH >= 140 && Math.abs(effectiveW - effectiveH) > 20) {
        score += 2;
        reasons.push('+large-component-svg-diagram');
      } else {
        return { score: -90, accepted: false, reasons: ['non-preview-svg-on-ui-site'] };
      }
    } else if (effectiveW >= 120 && effectiveH >= 80) {
      score += 2;
      reasons.push('+medium-svg');
    } else {
      score -= 4;
      reasons.push('-small-uncontextual-svg');
    }
  } else if (mediaType === 'css-gradient') {
    if (isAboutBackground || inDemoOrPreview || inCardOrGrid) {
      score += 3;
      reasons.push('+background-gradient-resource');
    } else {
      score -= 3;
      reasons.push('-decorative-gradient');
    }
  }

  // 3. Dimensions check
  if (width > 0 && height > 0) {
    if (width >= 200 && height >= 120) {
      score += 3;
      reasons.push('+large-dimensions');
    } else if (width >= 80 && height >= 60) {
      score += 1;
      reasons.push('+medium-dimensions');
    } else if (width < 48 && height < 48) {
      if (iconLib) {
        score += 1;
        reasons.push('+small-icon-in-library');
      } else {
        score -= 5;
        reasons.push('-tiny-element');
      }
    }
  }

  // 4. Decorative aria-hidden check
  if (ariaHidden && !inDemoOrPreview && !bgLib && !iconLib) {
    score -= 4;
    reasons.push('-aria-hidden-decorative');
  }

  // 5. Nearby heading / semantic text bonus
  if (nearbyHeading && nearbyHeading.length >= 2 && !JUNK_TITLE_RE.test(nearbyHeading)) {
    score += 1;
    reasons.push('+has-nearby-heading');
  }

  const accepted = score >= 1;
  return { score, accepted, reasons };
}

/**
 * Post-extraction & cache-load quality gate for Discover items.
 * Ensures no avatars, logos, sponsors, favicons, badges, tiny UI SVGs,
 * broken CSS #fragment URLs, or demo placeholder photos remain in the feed.
 */
function isCleanDiscoverItem(item) {
  if (!item || typeof item !== 'object') return false;
  const mediaUrl = item.mediaUrl;
  if (!mediaUrl || typeof mediaUrl !== 'string') return false;

  if (isHardJunkUrl(mediaUrl)) return false;

  const decodedUrl = decodeMediaUrl(mediaUrl);
  const title = String(item.title || '').trim();
  if (
    /newsletter-previews|\/letters?\/\d+|\/landing\/gradient\/|home-page-elements|reactbits\.dev\/og\//i.test(`${mediaUrl} ${item.sourceUrl || ''}`) ||
    /\/blog\//i.test(item.sourceUrl || '') ||
    /\b(love letter|newsletter preview)\b/i.test(title)
  ) {
    return false;
  }
  const desc = String(item.description || '').trim();
  const site = {
    name: item.siteName || item.sourceLibrary || '',
    url: item.sourceUrl || '',
    category: item.category || '',
  };

  const iconLib = isIconLibrary(site);
  const logoLib = isLogoOrBrandLibrary(site);
  const bgLib = isBackgroundOrIllustrationLibrary(site);
  const assetLib = iconLib || logoLib || bgLib;
  const method = item.extractionMethod || '';

  // Sponsor content
  if (SPONSOR_TEXT_RE.test(`${title} ${desc} ${decodedUrl}`)) return false;

  // Avatars / headshots / testimonials
  if (AVATAR_URL_RE.test(decodedUrl)) return false;

  // Partner / customer / token / ai-logo images on non-logo sites
  if (!logoLib && PARTNER_OR_TOKEN_URL_RE.test(decodedUrl)) return false;
  if (!logoLib && /\b(used by|trusted by|backed by|powered by|our customers)\b/i.test(title)) {
    return false;
  }

  // Site's own brand logos on non-logo sites
  if (!logoLib && OWN_LOGO_URL_RE.test(decodedUrl)) return false;

  // Small OG thumbnails
  if (/og[-_]?image/i.test(decodedUrl) && /[?&]w=(?:128|256|384)\b/i.test(mediaUrl)) return false;

  // Demo placeholder photos (e.g. hover-img Shree Krishna, parallax-slider, unsplash) on UI/template/docs/SaaS/Landing pages
  const isCuratedGallery = /dribbble|godly|onepagelove|lapa|awwwards|mobbin|seesaw|landingfolio|horizonx/i.test(
    site.name
  );
  if (!assetLib && !isCuratedGallery && DEMO_PLACEHOLDER_PHOTO_RE.test(decodedUrl)) return false;

  // Junk titles on non-icon libraries
  if (title && JUNK_TITLE_RE.test(title) && !iconLib) return false;

  const isSvgUrl = mediaUrl.startsWith('data:image/svg') || /\.svg(\?|$)/i.test(mediaUrl);

  // Tiny raster images on non-icon libraries
  const w = item.dimensions?.width || 0;
  const h = item.dimensions?.height || 0;
  if (!iconLib && !isSvgUrl && w > 0 && h > 0 && (w <= 80 || h <= 80)) {
    return false;
  }

  // SVG quality checks
  if (isSvgUrl && method !== 'cheerio-css-gradient') {
    const svgInfo = mediaUrl.startsWith('data:image/svg') ? parseInlineSvgViewBox(mediaUrl) : null;
    if (!iconLib && !bgLib) {
      if (svgInfo?.isAriaHidden || svgInfo?.hasDecorativeClass) return false;
      if (UI_CHROME_ICON_NAME_RE.test(title)) return false;
      const effW = w || svgInfo?.vbW || 0;
      const effH = h || svgInfo?.vbH || 0;
      if (!logoLib && (effW === 0 || effH === 0)) return false;
      if (effW > 0 && effH > 0 && (effW <= 64 || effH <= 64)) return false;
      // On UI component category, reject raw cheerio/chromium inline SVGs that are square logos or small icons
      if ((item.category || '').toLowerCase() === 'ui component' && !logoLib) {
        if (method === 'cheerio-svg' || method === 'chromium-svg' || effW <= 96 || effH <= 96) {
          if (effW < 220 || effH < 140 || Math.abs(effW - effH) <= 20) return false;
        }
      }
    }
  }

  // Reject huge raw base64 PNGs from old chromium-canvas / blur placeholders
  if (mediaUrl.startsWith('data:image/png')) {
    if (mediaUrl.length < 1500) return false;
  }

  // Must be valid http(s), /uploads/, or data:image/
  if (!mediaUrl.startsWith('/uploads/') && !mediaUrl.startsWith('data:image/') && !/^https?:\/\//i.test(mediaUrl)) {
    return false;
  }

  return true;
}

function inferCategoryAndSubcategory(urlOrText, fallback = 'UI component', mediaType = 'image') {
  const s = String(urlOrText || '').toLowerCase();
  let category = fallback;
  let subcategory = '';

  if (mediaType === 'video' || /\.(mp4|webm|mov|m4v|gif)(\?.*)?$/i.test(s)) {
    category = 'Launch video';
    subcategory = /\.gif/i.test(s) ? 'Animated GIF' : 'Motion & Animation';
  } else if (/\b(motion|animat\w*|transition|60fps|loader|preloader|spinner|micro-interaction)\b/.test(s)) {
    category = 'Launch video';
    subcategory = /\b(loader|preloader|spinner)\b/.test(s) ? 'Loader' : 'Animated Component';
  } else if (/\b(shader|gradient|background|texture|mesh|grain|noise)\b/.test(s)) {
    category = 'Illustration';
    subcategory = 'Background & Gradient';
  } else if (/\b(icons?|svg|svgl|pictogram)\b/.test(s)) {
    category = 'Icon';
    subcategory = 'Icon';
  } else if (/\b(illustrat\w*|3d|sticker|character|pattern|shape)\b/.test(s)) {
    category = 'Illustration';
    subcategory = 'Illustration';
  } else if (/\b(mobile|ios|android|iphone|appshot|screen|flow)\b/.test(s)) {
    category = 'Mobile app';
    subcategory = 'Mobile UI';
  } else if (/\b(brand|logo|font|typeface|typography|identity|rebrand)\b/.test(s)) {
    category = 'Branding';
    subcategory = /\b(font|typeface|typography)\b/.test(s) ? 'Typography' : 'Brand & Logo';
  } else if (/\b(dashboard|analytics|crm|saas|pricing)\b/.test(s)) {
    category = 'SaaS';
    subcategory = /\bdashboard\b/.test(s) ? 'Dashboard' : 'SaaS UI';
  } else if (/\b(landing|hero|website|template|footer|navbar|cta|404)\b/.test(s)) {
    category = 'Landing page';
    subcategory = /\btemplate\b/.test(s) ? 'Website Template' : 'Landing Section';
  } else if (
    /\b(component|block|ui|card|button|modal|dialog|drawer|chart|table|input|form|avatar|badge|tabs|tooltip|accordion|dropdown|select|slider|switch|toast)\b/.test(
      s
    )
  ) {
    category = 'UI component';
    const match = s.match(
      /\b(button|card|modal|dialog|drawer|chart|table|input|form|avatar|badge|tabs|tooltip|accordion|dropdown|select|slider|switch|toast|navbar|footer)\b/
    );
    if (match) subcategory = match[1].charAt(0).toUpperCase() + match[1].slice(1);
  }

  return { category, subcategory };
}

const GENERIC_TITLE_RE =
  /^(component thumbnail|preview|image|untitled|thumbnail|screenshot|picture|photo|graphic|banner|cover|placeholder|img|video|animation|vector)$/i;

function isGenericTitle(str) {
  if (!str || typeof str !== 'string') return true;
  const clean = str.trim();
  if (clean.length < 2) return true;
  return GENERIC_TITLE_RE.test(clean);
}

function slugToTitle(urlStr) {
  if (!urlStr) return '';
  try {
    const seg = new URL(urlStr).pathname.split('/').filter(Boolean).pop() || '';
    if (!seg || /^(components?|blocks?|templates?|docs?|index)$/i.test(seg)) return '';
    return seg
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
  } catch {
    return '';
  }
}

/**
 * Resolves component title and description using priority:
 * 1. Nearest meaningful heading
 * 2. Component-specific container metadata (aria-label, data-*, link slug)
 * 3. Associated descriptive text
 * 4. Site adapter metadata
 * 5. Non-generic image alt text
 * 6. Generated category-based fallback
 */
function resolveComponentMetadata({
  nearbyHeading = '',
  containerLabel = '',
  nearbyText = '',
  adapterTitle = '',
  adapterDescription = '',
  alt = '',
  sourceUrl = '',
  siteName = '',
  category = 'UI component',
  subcategory = '',
}) {
  const cleanHeading = String(nearbyHeading || '').trim();
  const cleanContainer = String(containerLabel || '').trim();
  const cleanDesc = String(nearbyText || '').trim();
  const cleanAdapterTitle = String(adapterTitle || '').trim();
  const cleanAlt = String(alt || '').trim();
  const slugTitle = slugToTitle(sourceUrl);

  let title = '';
  if (!isGenericTitle(cleanHeading)) title = cleanHeading;
  else if (!isGenericTitle(cleanContainer)) title = cleanContainer;
  else if (!isGenericTitle(slugTitle)) title = slugTitle;
  else if (!isGenericTitle(cleanAdapterTitle)) title = cleanAdapterTitle;
  else if (!isGenericTitle(cleanAlt)) title = cleanAlt;
  else title = `${siteName ? `${siteName} ` : ''}${subcategory || category || 'Component'}`.trim();

  const description =
    cleanDesc ||
    adapterDescription ||
    (subcategory ? `${subcategory} from ${siteName || 'library'}` : `From ${siteName || 'web'}`);

  const rawMetadata = {};
  if (cleanAlt && cleanAlt !== title) rawMetadata.alt = cleanAlt;
  if (cleanHeading && cleanHeading !== title) rawMetadata.heading = cleanHeading;

  return {
    title: title.slice(0, 80),
    description: description.slice(0, 220),
    rawMetadata: Object.keys(rawMetadata).length > 0 ? rawMetadata : undefined,
  };
}

module.exports = {
  decodeMediaUrl,
  isHardJunkUrl,
  isIconLibrary,
  isLogoOrBrandLibrary,
  isBackgroundOrIllustrationLibrary,
  isIconOrAssetLibrary,
  isCleanDiscoverItem,
  isGenericTitle,
  resolveComponentMetadata,
  evaluateVisualContext,
  inferCategoryAndSubcategory,
};
