/**
 * Structured Types & Properties schema for DesignMedia.
 * Enables Kuro-style complex filtering, Smart Collections, AI auto-fill,
 * and surgical MCP agent queries.
 */

const DESIGN_TYPES = [
  'Landing page',
  'UI component',
  'Mobile app',
  'SaaS',
  'Launch video',
  'Branding',
  'Illustration',
  'Icon',
];

const SECTION_OPTIONS = [
  'hero',
  'pricing',
  'features',
  'footer',
  'navbar',
  'testimonials',
  'cta',
  'auth',
  'dashboard',
  'settings',
  'modal',
  'card',
  'form',
  'chart',
  'navigation',
  'onboarding',
];

const STYLE_OPTIONS = [
  'dark',
  'light',
  'minimal',
  'glass',
  'bento',
  '3d',
  'gradient',
  'brutalist',
  'editorial',
  'colorful',
];

const PLATFORM_OPTIONS = ['web', 'ios', 'android', 'desktop'];

const MOTION_OPTIONS = ['static', 'animated', 'interactive', 'video'];

const SECTION_SET = new Set(SECTION_OPTIONS);
const STYLE_SET = new Set(STYLE_OPTIONS);
const PLATFORM_SET = new Set(PLATFORM_OPTIONS);
const MOTION_SET = new Set(MOTION_OPTIONS);

function canonicalizeDesignType(raw, fallback = 'UI component') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return fallback;
  const exact = DESIGN_TYPES.find((t) => t.toLowerCase() === s);
  if (exact) return exact;
  if (/landing|hero|website|page/.test(s)) return 'Landing page';
  if (/mobile|ios|android|app\s*screen/.test(s)) return 'Mobile app';
  if (/saas|dashboard|crm|analytics/.test(s)) return 'SaaS';
  if (/video|motion|reel|launch/.test(s)) return 'Launch video';
  if (/brand|logo|typography|identity/.test(s)) return 'Branding';
  if (/icon|svgl|pictogram/.test(s)) return 'Icon';
  if (/illustrat|3d|background|shader|gradient|pattern/.test(s)) return 'Illustration';
  if (/component|ui|button|card|modal|block|widget/.test(s)) return 'UI component';
  return fallback;
}

function inferStructuredProperties(item = {}) {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const text = `${item.title || ''} ${item.description || ''} ${item.subcategory || ''} ${item.sourceUrl || ''} ${tags.join(' ')}`.toLowerCase();
  const cat = canonicalizeDesignType(item.category || item.designType, 'UI component');

  // Section inference
  let section = '';
  if (/\b(hero|above the fold)\b/.test(text)) section = 'hero';
  else if (/\b(pricing|plans?|billing|subscription)\b/.test(text)) section = 'pricing';
  else if (/\b(footer)\b/.test(text)) section = 'footer';
  else if (/\b(navbar|nav\s*bar|header|topbar)\b/.test(text)) section = 'navbar';
  else if (/\b(testimonial|review|social proof)\b/.test(text)) section = 'testimonials';
  else if (/\b(cta|call to action)\b/.test(text)) section = 'cta';
  else if (/\b(login|sign\s*in|sign\s*up|auth|register)\b/.test(text)) section = 'auth';
  else if (/\b(dashboard|analytics|overview|metrics|kpi)\b/.test(text)) section = 'dashboard';
  else if (/\b(settings|preferences|account|profile)\b/.test(text)) section = 'settings';
  else if (/\b(modal|dialog|drawer|sheet|popover|command\s*palette)\b/.test(text)) section = 'modal';
  else if (/\b(chart|graph|sparkline|histogram|map|globe)\b/.test(text)) section = 'chart';
  else if (/\b(form|input|select|checkbox|switch|slider|search)\b/.test(text)) section = 'form';
  else if (/\b(onboarding|walkthrough|welcome)\b/.test(text)) section = 'onboarding';
  else if (/\b(sidebar|menu|tabs|breadcrumb|dock|navigation)\b/.test(text)) section = 'navigation';
  else if (/\b(feature|bento|showcase)\b/.test(text)) section = 'features';
  else if (/\b(card|tile)\b/.test(text)) section = 'card';

  // Style inference
  let style = '';
  if (/\b(glass|glassmorph\w*|frosted|blur)\b/.test(text)) style = 'glass';
  else if (/\b(bento)\b/.test(text)) style = 'bento';
  else if (/\b(3d|webgl|three\.?js|spline|isometric)\b/.test(text)) style = '3d';
  else if (/\b(gradient|mesh|aurora|shader|grain)\b/.test(text)) style = 'gradient';
  else if (/\b(brutal|neo-?brutal)\b/.test(text)) style = 'brutalist';
  else if (/\b(editorial|serif|magazine)\b/.test(text)) style = 'editorial';
  else if (/\b(dark|obsidian|midnight|noir)\b/.test(text)) style = 'dark';
  else if (/\b(light|clean|white)\b/.test(text)) style = 'light';
  else if (/\b(minimal|mono|monochrome)\b/.test(text)) style = 'minimal';
  else if (/\b(colorful|vibrant|playful)\b/.test(text)) style = 'colorful';

  // Platform inference
  let platform = 'web';
  if (/\b(ios|iphone|ipad|swiftui|apple)\b/.test(text)) platform = 'ios';
  else if (/\b(android|material|pixel)\b/.test(text)) platform = 'android';
  else if (/\b(desktop|macos|windows|electron|app\s*shell)\b/.test(text)) platform = 'desktop';
  else if (cat === 'Mobile app') platform = 'ios';

  // Motion inference
  let motion = 'static';
  if (item.mediaType === 'video' || /\.mp4|\.webm|\.mov/i.test(item.mediaUrl || '')) {
    motion = 'video';
  } else if (
    item.extractionMethod === 'chromium-component-capture' ||
    /\b(interactive|playground|toggle|button|slider|dropdown|tabs|dialog|modal|accordion)\b/.test(text)
  ) {
    motion = 'interactive';
  } else if (/\b(animat\w*|motion|transition|gif|60fps|morph|parallax|scroll)\b/.test(text) || /\.gif(\?.*)?$/i.test(item.mediaUrl || '')) {
    motion = 'animated';
  }

  const hasMobileMockup = /\b(mobile\s*app|iphone|ios|android|phone\s*mockup|app\s*screen)\b/.test(text);

  const props = {};
  if (section) props.section = section;
  if (style) props.style = style;
  if (platform) props.platform = platform;
  if (motion) props.motion = motion;
  if (hasMobileMockup) props.hasMobileMockup = true;
  return props;
}

function normalizeProperties(raw, fallbackItem = null) {
  const base = fallbackItem ? inferStructuredProperties(fallbackItem) : {};
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = { ...base };

  if (typeof src.section === 'string') {
    const v = src.section.trim().toLowerCase();
    if (SECTION_SET.has(v)) out.section = v;
    else if (v === '') delete out.section;
  }
  if (typeof src.style === 'string') {
    const v = src.style.trim().toLowerCase();
    if (STYLE_SET.has(v)) out.style = v;
    else if (v === '') delete out.style;
  }
  if (typeof src.platform === 'string') {
    const v = src.platform.trim().toLowerCase();
    if (PLATFORM_SET.has(v)) out.platform = v;
  }
  if (typeof src.motion === 'string') {
    const v = src.motion.trim().toLowerCase();
    if (MOTION_SET.has(v)) out.motion = v;
  }
  if (typeof src.hasMobileMockup === 'boolean') {
    if (src.hasMobileMockup) out.hasMobileMockup = true;
    else delete out.hasMobileMockup;
  }
  return out;
}

function ensureItemProperties(item) {
  if (!item || typeof item !== 'object') return item;
  if (!item.properties || typeof item.properties !== 'object' || Object.keys(item.properties).length === 0) {
    item.properties = inferStructuredProperties(item);
  }
  return item;
}

function matchesSmartRules(item, rules = {}) {
  if (!item || !rules || typeof rules !== 'object') return false;
  const props =
    item.properties && typeof item.properties === 'object' && Object.keys(item.properties).length > 0
      ? item.properties
      : inferStructuredProperties(item);
  const checks = [];

  if (Array.isArray(rules.types) && rules.types.length > 0) {
    const itemType = canonicalizeDesignType(item.category, 'UI component').toLowerCase();
    checks.push(rules.types.some((t) => canonicalizeDesignType(t, String(t)).toLowerCase() === itemType));
  }
  if (Array.isArray(rules.sections) && rules.sections.length > 0) {
    const sections = rules.sections.map((s) => String(s).toLowerCase());
    checks.push(Boolean(props.section && sections.includes(String(props.section).toLowerCase())));
  }
  if (Array.isArray(rules.styles) && rules.styles.length > 0) {
    const styles = rules.styles.map((s) => String(s).toLowerCase());
    checks.push(Boolean(props.style && styles.includes(String(props.style).toLowerCase())));
  }
  if (Array.isArray(rules.platforms) && rules.platforms.length > 0) {
    const platforms = rules.platforms.map((p) => String(p).toLowerCase());
    checks.push(Boolean(props.platform && platforms.includes(String(props.platform).toLowerCase())));
  }
  if (Array.isArray(rules.motions) && rules.motions.length > 0) {
    const motions = rules.motions.map((m) => String(m).toLowerCase());
    checks.push(Boolean(props.motion && motions.includes(String(props.motion).toLowerCase())));
  }
  if (Array.isArray(rules.mediaTypes) && rules.mediaTypes.length > 0) {
    const allowed = new Set(rules.mediaTypes.map((m) => String(m).toLowerCase()));
    const rawMt = String(item.mediaType || '').toLowerCase();
    const urlOrFile = String(item.mediaUrl || item.localFile || '').toLowerCase();
    const isGif = rawMt === 'gif' || /\.gif(\?.*)?$/i.test(urlOrFile);
    const isSvg = rawMt === 'svg' || /\.svg(\?.*)?$/i.test(urlOrFile);
    const isVideo = rawMt === 'video' || /\.(mp4|webm|mov)(\?.*)?$/i.test(urlOrFile);
    const effectiveMt = isGif ? 'gif' : isSvg ? 'svg' : isVideo ? 'video' : rawMt || (item.type === 'video' ? 'video' : 'image');
    checks.push(allowed.has(effectiveMt) || (rawMt && allowed.has(rawMt)));
  }
  if (Array.isArray(rules.sources) && rules.sources.length > 0) {
    const allowedSources = new Set(rules.sources.map((s) => String(s).toLowerCase()));
    const itemSource = String(item.siteName || item.platform || 'web').toLowerCase();
    checks.push(allowedSources.has(itemSource));
  }
  if (Array.isArray(rules.tags) && rules.tags.length > 0) {
    const itemTags = new Set((Array.isArray(item.tags) ? item.tags : []).map((t) => String(t).toLowerCase()));
    checks.push(rules.tags.some((t) => itemTags.has(String(t).toLowerCase())));
  }
  if (rules.hasMobileMockup === true) {
    checks.push(Boolean(props.hasMobileMockup));
  }
  if (rules.query && String(rules.query).trim()) {
    const q = String(rules.query).trim().toLowerCase();
    const hay = `${item.title || ''} ${item.description || ''} ${item.category || ''} ${item.siteName || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
    checks.push(hay.includes(q));
  }

  if (checks.length === 0) return false;
  return rules.match === 'any' ? checks.some(Boolean) : checks.every(Boolean);
}

module.exports = {
  DESIGN_TYPES,
  SECTION_OPTIONS,
  STYLE_OPTIONS,
  PLATFORM_OPTIONS,
  MOTION_OPTIONS,
  canonicalizeDesignType,
  inferStructuredProperties,
  normalizeProperties,
  ensureItemProperties,
  matchesSmartRules,
};
