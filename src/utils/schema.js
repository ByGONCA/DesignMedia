/**
 * Client-side mirror of server/schema.js for Smart Collections,
 * complex property filtering, and Inspector property editing.
 */

export const DESIGN_TYPES = [
  'Landing page',
  'UI component',
  'Mobile app',
  'SaaS',
  'Launch video',
  'Branding',
  'Illustration',
  'Icon',
];

export const SECTION_OPTIONS = [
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

export const STYLE_OPTIONS = [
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

export const PLATFORM_OPTIONS = ['web', 'ios', 'android', 'desktop'];

export const MOTION_OPTIONS = ['static', 'animated', 'interactive', 'video'];

export function canonicalizeDesignType(raw, fallback = 'UI component') {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return fallback;
  if (/landing|hero|website|page/.test(s)) return 'Landing page';
  if (/mobile|ios|android|app\s*screen/.test(s)) return 'Mobile app';
  if (/saas|dashboard|crm|analytics/.test(s)) return 'SaaS';
  if (/video|motion|reel|launch/.test(s)) return 'Launch video';
  if (/brand|logo|typography|identity/.test(s)) return 'Branding';
  if (/icon|svgl|pictogram/.test(s)) return 'Icon';
  if (/illustrat|3d|background|shader|gradient|pattern/.test(s)) return 'Illustration';
  if (/component|ui|button|card|modal|block|widget/.test(s)) return 'UI component';
  const exact = DESIGN_TYPES.find((t) => t.toLowerCase() === s);
  return exact || fallback;
}

export function inferItemProperties(item = {}) {
  if (item.properties && typeof item.properties === 'object' && Object.keys(item.properties).length > 0) {
    return item.properties;
  }
  const text = `${item.title || ''} ${item.description || ''} ${item.subcategory || ''} ${item.sourceUrl || ''} ${(item.tags || []).join(' ')}`.toLowerCase();
  const cat = canonicalizeDesignType(item.category, 'UI component');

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

  let platform = 'web';
  if (/\b(ios|iphone|ipad|swiftui|apple)\b/.test(text)) platform = 'ios';
  else if (/\b(android|material|pixel)\b/.test(text)) platform = 'android';
  else if (/\b(desktop|macos|windows|electron|app\s*shell)\b/.test(text)) platform = 'desktop';
  else if (cat === 'Mobile app') platform = 'ios';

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

export function matchesSmartRules(item, rules = {}) {
  if (!item || !rules || typeof rules !== 'object') return false;
  const props = inferItemProperties(item);
  const checks = [];

  if (Array.isArray(rules.types) && rules.types.length > 0) {
    const itemType = canonicalizeDesignType(item.category, 'UI component').toLowerCase();
    checks.push(
      rules.types.some((t) => canonicalizeDesignType(t, String(t)).toLowerCase() === itemType)
    );
  }
  if (Array.isArray(rules.sections) && rules.sections.length > 0) {
    const sec = String(props.section || '').toLowerCase();
    checks.push(Boolean(sec && rules.sections.some((s) => String(s).toLowerCase() === sec)));
  }
  if (Array.isArray(rules.styles) && rules.styles.length > 0) {
    const st = String(props.style || '').toLowerCase();
    checks.push(Boolean(st && rules.styles.some((s) => String(s).toLowerCase() === st)));
  }
  if (Array.isArray(rules.platforms) && rules.platforms.length > 0) {
    const plat = String(props.platform || '').toLowerCase();
    checks.push(Boolean(plat && rules.platforms.some((p) => String(p).toLowerCase() === plat)));
  }
  if (Array.isArray(rules.motions) && rules.motions.length > 0) {
    const mot = String(props.motion || '').toLowerCase();
    checks.push(Boolean(mot && rules.motions.some((m) => String(m).toLowerCase() === mot)));
  }
  if (Array.isArray(rules.mediaTypes) && rules.mediaTypes.length > 0) {
    const isGif = /\.gif(\?.*)?$/i.test(item.mediaUrl || '');
    const isSvg =
      /\.svg(\?.*)?$/i.test(item.mediaUrl || '') ||
      (item.mediaUrl || '').startsWith('data:image/svg+xml');
    const mediaType = item.mediaType === 'video' ? 'video' : isGif ? 'gif' : isSvg ? 'svg' : 'image';
    checks.push(rules.mediaTypes.some((m) => String(m).toLowerCase() === mediaType));
  }
  if (Array.isArray(rules.sources) && rules.sources.length > 0) {
    const itemSrc = String(item.siteName || item.platform || 'web').toLowerCase();
    checks.push(rules.sources.some((s) => String(s).toLowerCase() === itemSrc));
  }
  if (Array.isArray(rules.tags) && rules.tags.length > 0) {
    const itemTags = new Set((item.tags || []).map((t) => String(t).toLowerCase()));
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
