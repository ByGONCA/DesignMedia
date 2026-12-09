const HARD_JUNK_URL_RE =
  /1x1|pixel\.(gif|png)|spacer\.(gif|png)|blank\.(gif|png)|gravatar\.com|pbs\.twimg\.com\/profile_images|avatars\.githubusercontent\.com|doubleclick\.net|googlesyndication|google-analytics|facebook\.com\/tr|bat\.bing\.com|favicon\.ico|apple-touch-icon|\/sponsor-media\//i;

const CHROME_CONTAINER_RE =
  /\b(navbar|nav-bar|top-nav|site-nav|sidebar-nav|breadcrumb|pagination|cookie|consent|gdpr|privacy-banner|ad-banner|advertisement|sponsor-banner|newsletter|footer-links|social-links|auth-bar|account-menu|user-menu|search-bar|search-box)\b/i;

const POSITIVE_CONTAINER_RE =
  /\b(preview|demo|showcase|example|playground|sandbox|component|gallery|grid|masonry|template|stage|specimen|shot|card|tile|block|widget|pattern|effect|shader|illustration|icon-grid|icon-list|icons|asset|canvas|interactive|live-demo)\b/i;

const UI_CHROME_ICON_NAME_RE =
  /^(chevron|arrow|caret|close|dismiss|menu|hamburger|search|magnifier|external-link|copy|check|plus|minus|dots|ellipsis|spinner-small|social-twitter|social-github|discord)$/i;

const JUNK_TITLE_RE =
  /^(home|skip to content|menu|close|search|login|sign in|sign up|get started|documentation|changelog|privacy policy|terms of service|cookie settings)$/i;

function isHardJunkUrl(url) {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('javascript:') || trimmed === 'about:blank') return true;
  if (trimmed.endsWith('.ico')) return true;
  if (HARD_JUNK_URL_RE.test(trimmed)) return true;
  return false;
}

function isIconOrAssetLibrary(site = {}, pageContext = {}) {
  const combined = `${site.name || ''} ${site.description || ''} ${site.category || ''} ${site.url || ''} ${pageContext.title || ''} ${pageContext.url || ''}`.toLowerCase();
  return /\b(icons?|svg|svgl|illustrations?|logos?|brand|shapes?|patterns?|backgrounds?|shaders?|gradients?|fonts?|typefaces?)\b/.test(
    combined
  );
}

/**
 * Contextually scores whether a candidate visual element is an actual library resource
 * (component preview, icon, illustration, template, video, background, etc.)
 * vs website interface chrome (nav logo, footer icon, cookie banner, author avatar, etc.).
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

  const cleanTitle = (title || alt || '').trim();
  const assetLibrary = isIconOrAssetLibrary(site, pageContext);
  const contextText = `${nearbyHeading} ${nearbyText} ${cleanTitle} ${pageContext.title || ''} ${pageContext.url || ''}`.toLowerCase();

  // Check if the page/section is explicitly about avatars, badges, icons, logos, buttons
  const isAboutAvatar = /\bavatars?\b/.test(contextText);
  const isAboutLogo = /\b(logos?|brands?|wordmarks?|svgl)\b/.test(contextText);
  const isAboutIcon = /\bicons?\b/.test(contextText);

  if (cleanTitle && JUNK_TITLE_RE.test(cleanTitle)) {
    if (!(assetLibrary || isAboutIcon) || inNav || inHeader || inFooter) {
      return { score: -80, accepted: false, reasons: ['junk-ui-title'] };
    }
  }

  if (width > 0 && height > 0 && (width <= 4 || height <= 4)) {
    return { score: -100, accepted: false, reasons: ['tracking-pixel-dimensions'] };
  }

  let score = 0;
  const isAboutBackground = /\b(backgrounds?|gradients?|shaders?|patterns?|textures?)\b/.test(contextText);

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
    score -= 7;
    reasons.push('-in-nav');
  }
  if (inFooter && !inDemoOrPreview) {
    score -= 7;
    reasons.push('-in-footer');
  }
  if (inHeader && !inDemoOrPreview) {
    // Headers can occasionally contain a hero showcase, so penalize strongly only for small/logo items
    if (linksToHome || (width > 0 && width < 220)) {
      score -= 7;
      reasons.push('-header-logo-or-small');
    } else {
      score -= 3;
      reasons.push('-in-header');
    }
  }

  if (linksToHome && !inDemoOrPreview && !inCardOrGrid) {
    score -= 5;
    reasons.push('-links-to-home');
  }

  // 2. Author / testimonial avatar check (contextual, not global!)
  const isTestimonialUrl = /\/testimonials?\//i.test(mediaUrl);
  if ((inAuthorOrTestimonial || isTestimonialUrl) && !isAboutAvatar && !inDemoOrPreview) {
    score -= 7;
    reasons.push('-author-or-testimonial-avatar');
  } else if (isAboutAvatar && /\bavatar\b/i.test(`${cleanTitle} ${mediaUrl} ${classAndIdChain}`)) {
    score += 3;
    reasons.push('+avatar-component-context');
  }

  // 3. Site logo / customer logo-cloud branding vs Logo resource
  const siteNameLower = (site.name || '').toLowerCase().trim();
  const isOwnBrandLogo =
    siteNameLower &&
    cleanTitle.toLowerCase().includes(siteNameLower) &&
    (/\b(logo|home)\b/i.test(`${cleanTitle} ${mediaUrl} ${classAndIdChain}`) || linksToHome) &&
    !isAboutLogo;
  if (isOwnBrandLogo && !inDemoOrPreview) {
    score -= 7;
    reasons.push('-site-own-logo');
  }

  const isPartnerLogoUrl = /\/(?:logos?|brands?)\//i.test(mediaUrl);
  if (isPartnerLogoUrl && !assetLibrary && !isAboutLogo && !inDemoOrPreview) {
    score -= 6;
    reasons.push('-partner-brand-logo');
  }

  // 4. Media type & resolution signals
  if (mediaType === 'video' || mediaType === 'canvas' || mediaType === 'screenshot') {
    score += 4;
    reasons.push(`+high-value-media:${mediaType}`);
  } else if (mediaType === 'svg' || mediaType === 'svg-inline') {
    const isTinySvg = width > 0 && height > 0 && width <= 32 && height <= 32;
    const isUiActionTitle = /\b(copy prompt|open in full ?screen|pause clip|play clip|close|dismiss)\b/i.test(cleanTitle);
    if ((UI_CHROME_ICON_NAME_RE.test(cleanTitle) || isUiActionTitle) && !assetLibrary && !isAboutIcon) {
      score -= 7;
      reasons.push('-ui-chrome-svg');
    } else if (inButton && !assetLibrary && !isAboutIcon) {
      score -= 6;
      reasons.push('-button-ui-svg');
    } else if (isTinySvg) {
      if ((assetLibrary || isAboutIcon) && !inNav && !inHeader && !inFooter) {
        score += 2;
        reasons.push('+valid-library-icon-svg');
      } else {
        score -= 7;
        reasons.push('-tiny-ui-svg-non-library');
      }
    } else if (assetLibrary || isAboutIcon || isAboutLogo || inDemoOrPreview || (inCardOrGrid && (width >= 64 || height >= 48))) {
      score += 3;
      reasons.push('+valid-svg-resource');
    } else if (width >= 64 && height >= 48) {
      score += 2;
      reasons.push('+medium-svg');
    } else {
      score -= 3;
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

  // 5. Dimensions check
  if (width > 0 && height > 0) {
    if (width >= 200 && height >= 120) {
      score += 3;
      reasons.push('+large-dimensions');
    } else if (width >= 80 && height >= 60) {
      score += 1;
      reasons.push('+medium-dimensions');
    } else if (width < 40 && height < 40) {
      if (assetLibrary || isAboutIcon || isAboutAvatar) {
        score += 1;
        reasons.push('+small-icon-in-library');
      } else {
        score -= 4;
        reasons.push('-tiny-element');
      }
    }
  }

  // 6. Decorative aria-hidden check
  if (ariaHidden && !inDemoOrPreview && !isAboutBackground && !assetLibrary) {
    score -= 3;
    reasons.push('-aria-hidden-decorative');
  }

  // 7. Nearby heading / semantic text bonus
  if (nearbyHeading && nearbyHeading.length >= 2 && !JUNK_TITLE_RE.test(nearbyHeading)) {
    score += 1;
    reasons.push('+has-nearby-heading');
  }

  const accepted = score >= 1;
  return { score, accepted, reasons };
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
    category = 'Illustration';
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
  isHardJunkUrl,
  isIconOrAssetLibrary,
  isGenericTitle,
  resolveComponentMetadata,
  evaluateVisualContext,
  inferCategoryAndSubcategory,
};
