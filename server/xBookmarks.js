const https = require('https');
const http = require('http');
const { v4: uuidv4 } = require('uuid');
const { readDb, writeDb } = require('./store');
const { ingestUrl, downloadMediaLocally } = require('./scraper');
const { getActiveAiSummary, runAiJsonPrompt, analyzeWithOllama, localHeuristicAnalyze } = require('./ai');
const { safeFetch, validatePublicUrl } = require('./scraper/utils');
const { ensureItemProperties } = require('./schema');

const MAX_PROCESSED_IDS = 5000;
const MAX_INBOX_ITEMS = 400;
const MAX_RECENT_AUTO = 120;

const DESIGN_DOMAINS = [
  'figma.com',
  'framer.com',
  'framer.website',
  'dribbble.com',
  'behance.net',
  'mobbin.com',
  '21st.dev',
  'marked.dev',
  'ui.shadcn.com',
  'shadcnblocks.com',
  'reactbits.dev',
  'magicui.design',
  'aceternity.com',
  'cult-ui.com',
  'animate-ui.com',
  'motion-primitives.com',
  'originui.com',
  'untitledui.com',
  'uiverse.io',
  'godly.website',
  'awwwards.com',
  'land-book.com',
  'landing.love',
  'saaspo.com',
  '60fps.design',
  'refero.design',
  'spline.design',
  'rive.app',
  'lottiefiles.com',
  'codepen.io',
  'codesandbox.io',
  'v0.dev',
  'lovable.dev',
  'bolt.new',
  'lucide.dev',
  'phosphoricons.com',
  'iconify.design',
  'fontshare.com',
  'uncut.wtf',
  'svgl.app',
  'curations.supply',
  'layers.to',
  'cosmos.so',
  'savee.it',
  'read.cv',
  'posts.cv',
  'super.so',
  'webflow.io',
  'webflow.com',
  'vercel.app',
  'netlify.app',
  'github.com',
];

const DESIGN_DOMAIN_TLDS = ['.design', '.ui', '.studio', '.supply', '.gallery', '.dev'];

const IGNORED_LINK_HOSTS = new Set([
  'x.com',
  'www.x.com',
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
  't.co',
  'pic.twitter.com',
  'pic.x.com',
]);

const DESIGN_KEYWORDS = [
  'ui', 'ux', 'ui/ux', 'design', 'interface', 'landing page', 'landing', 'hero section', 'hero',
  'dashboard', 'bento', 'bento grid', 'mobile app', 'ios app', 'app design', 'web design',
  'component', 'components', 'design system', 'figma', 'framer', 'webflow', 'shadcn',
  'tailwind', 'tailwindcss', 'css', 'animation', 'micro-interaction', 'microinteraction',
  'motion', 'motion design', 'transition', 'transitions', 'shader', 'shaders', 'webgl',
  'three.js', 'threejs', 'gsap', 'spline', 'rive', '3d', 'typography', 'typeface', 'font',
  'branding', 'brand identity', 'logo', 'icon', 'icons', 'icon pack', 'svg', 'illustration',
  'mockup', 'prototype', 'wireframe', 'redesign', 'dark mode', 'glassmorphism', 'minimalist',
  'minimal', 'portfolio', 'saas', 'onboarding', 'pricing page', 'navbar', 'sidebar', 'modal',
  'drawer', 'carousel', 'dock', 'cursor', 'hover', 'scroll', 'parallax', 'gradient', 'palette',
  'color palette', 'aesthetic', 'layout', 'grid', 'visual', 'craft', 'design engineer',
  'frontend', 'react component', 'open source ui', 'ui kit', 'template', 'showcase',
  'inspiracao', 'inspiração', 'tipografia', 'identidade visual', 'protótipo', 'prototipo',
];

const SITE_LAUNCH_KEYWORDS = [
  'open source', 'open-source', 'component library', 'ui library', 'icon library', 'icon pack',
  'free tool', 'design tool', 'launched', 'launching', 'check it out', 'registry', 'shadcn',
  'curated', 'directory', 'collection of', 'gallery of', 'website', 'webapp', 'live demo',
  'try it', 'bookmark this', 'built this', 'made a tool', 'freebie', 'resource', 'resources',
  'playground', 'generator', 'editor', 'kit', 'templates',
];

const PROMPT_KEYWORDS = [
  'prompt:', 'system prompt', 'copy this prompt', 'use this prompt', 'paste this prompt',
  'here is the prompt', "here's the prompt", 'exact prompt', 'full prompt', 'my prompt',
  'midjourney', '--ar ', '--v ', '--sref', '--style', 'v0 prompt', 'claude prompt',
  'cursor prompt', 'chatgpt prompt', 'gemini prompt', 'design prompt', 'ui prompt',
  'prompt para', 'este prompt', 'usa este prompt', 'act as a', 'you are a senior',
  'you are an expert',
];

const NON_DESIGN_NOISE_KEYWORDS = [
  'giveaway', 'airdrop', 'retweet to win', 'rt to win', 'follow & rt', 'crypto signal',
  'pump', 'memecoin', 'presale', 'whitelist', 'breaking news', 'election', 'president',
  'parliament', 'senate', 'football', 'soccer', 'champions league', 'nba', 'ufc', 'goal!',
  'matchday', 'transfer news', 'celebrity', 'gossip', 'horoscope', 'good morning everyone',
  'unpopular opinion', 'hot take:', 'ratio', 'lmao', 'lmfao', 'bruh', 'ngl',
];

// Live sync progress state (shared across Electron sync & Extension sync)
let syncState = {
  running: false,
  source: null,
  phase: 'idle',
  message: '',
  collected: 0,
  processed: 0,
  total: 0,
  autoImported: 0,
  review: 0,
  filtered: 0,
  skipped: 0,
  error: '',
  startedAt: null,
  finishedAt: null,
};

function getSyncStatus() {
  return { ...syncState };
}

function updateSyncStatus(patch) {
  syncState = { ...syncState, ...patch };
  return syncState;
}

function extractTweetIdFromUrl(urlStr = '') {
  const m = String(urlStr).match(/(?:x\.com|twitter\.com)\/(?:[^/]+)\/status\/(\d+)/i);
  return m ? m[1] : '';
}

function normalizeImageUrl(urlStr = '') {
  if (!urlStr || typeof urlStr !== 'string') return '';
  const trimmed = urlStr.trim();
  if (!/^https?:\/\//i.test(trimmed)) return '';
  if (/profile_images|emoji\/v2|twemoji|abs-0\.twimg\.com\/emoji|hashflags/i.test(trimmed)) {
    return '';
  }
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('pbs.twimg.com') && u.pathname.startsWith('/media/')) {
      u.searchParams.set('name', 'large');
      if (!u.searchParams.get('format')) u.searchParams.set('format', 'jpg');
      return u.toString();
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

function normalizeRawBookmark(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const rawUrl = String(raw.url || raw.sourceUrl || raw.tweetUrl || '').trim();
  const tweetId = String(raw.tweetId || raw.id || extractTweetIdFromUrl(rawUrl) || '').replace(/\D/g, '');
  if (!tweetId) return null;

  let handle = String(raw.authorHandle || raw.screenName || raw.handle || '').trim();
  if (!handle && rawUrl) {
    const m = rawUrl.match(/(?:x\.com|twitter\.com)\/([^/]+)\/status\/\d+/i);
    if (m && m[1] !== 'i') handle = m[1];
  }
  handle = handle.replace(/^@+/, '');

  const canonicalUrl =
    rawUrl && /(?:x\.com|twitter\.com)\/[^/]+\/status\/\d+/i.test(rawUrl)
      ? rawUrl.split('?')[0]
      : `https://x.com/${handle || 'i'}/status/${tweetId}`;

  const rawMedia = Array.isArray(raw.media) ? raw.media : [];
  const media = [];
  const seenMedia = new Set();
  for (const m of rawMedia) {
    if (!m) continue;
    const type = m.type === 'video' || m.type === 'gif' ? 'video' : 'image';
    const url = type === 'video' ? String(m.url || m.posterUrl || '').trim() : normalizeImageUrl(m.url || m.src || '');
    const posterUrl = normalizeImageUrl(m.posterUrl || m.thumbnailUrl || (type === 'image' ? url : ''));
    const key = url || posterUrl;
    if (!key || seenMedia.has(key)) continue;
    seenMedia.add(key);
    media.push({ type, url: url || posterUrl, posterUrl });
  }

  // Also support flat mediaUrl/imageUrl fields
  if (media.length === 0 && (raw.mediaUrl || raw.imageUrl)) {
    const mUrl = normalizeImageUrl(raw.mediaUrl || raw.imageUrl);
    if (mUrl) {
      media.push({
        type: raw.hasVideo || raw.mediaType === 'video' ? 'video' : 'image',
        url: mUrl,
        posterUrl: mUrl,
      });
    }
  }

  const text = String(raw.text || raw.fullText || raw.description || '').trim();
  const externalUrls = new Set();
  if (Array.isArray(raw.externalUrls)) {
    for (const u of raw.externalUrls) {
      if (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) {
        externalUrls.add(u.trim());
      }
    }
  }
  // Extract inline URLs from text too
  const textUrls = text.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  for (const u of textUrls) {
    externalUrls.add(u.replace(/[.,);!?]+$/, ''));
  }

  return {
    tweetId,
    url: canonicalUrl,
    authorName: String(raw.authorName || raw.name || handle || 'X User').trim(),
    authorHandle: handle ? `@${handle}` : '',
    authorAvatar: String(raw.authorAvatar || '').trim(),
    text,
    media,
    hasVideo: Boolean(raw.hasVideo || media.some((m) => m.type === 'video')),
    externalUrls: Array.from(externalUrls),
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

function resolveShortUrlOnce(url) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return resolve(url);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return resolve(url);
    const mod = parsed.protocol === 'https:' ? https : http;
    const req = mod.get(
      url,
      {
        headers: { 'User-Agent': 'curl/8.0' },
        timeout: 3500,
      },
      (res) => {
        if (res.headers.location) {
          res.resume();
          try {
            return resolve(new URL(res.headers.location, url).toString());
          } catch {
            return resolve(res.headers.location);
          }
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          if (body.length < 16384) body += chunk;
        });
        res.on('end', () => {
          const meta = body.match(/url=(https?:\/\/[^"'\s>]+)/i);
          const js = body.match(/location\.replace\(["'](https?:\/\/[^"']+)["']\)/i);
          resolve(meta?.[1] || js?.[1] || url);
        });
      }
    );
    req.on('error', () => resolve(url));
    req.on('timeout', () => {
      req.destroy();
      resolve(url);
    });
  });
}

async function resolveExternalUrls(urls = []) {
  const resolved = [];
  const seen = new Set();
  for (const raw of urls.slice(0, 5)) {
    let candidate = raw;
    try {
      const host = new URL(raw).hostname.toLowerCase();
      if (host === 't.co' || host === 'bit.ly' || host === 'tinyurl.com' || host === 'buff.ly') {
        const check = await validatePublicUrl(raw);
        if (check.valid) {
          candidate = await resolveShortUrlOnce(raw);
        }
      }
      const finalParsed = new URL(candidate);
      const finalHost = finalParsed.hostname.toLowerCase();
      if (IGNORED_LINK_HOSTS.has(finalHost)) continue;
      if (finalHost.endsWith('.twimg.com')) continue;
      const checkFinal = await validatePublicUrl(candidate);
      if (!checkFinal.valid) continue;
      const clean = finalParsed.toString();
      if (!seen.has(clean)) {
        seen.add(clean);
        resolved.push(clean);
      }
    } catch {
      // skip invalid URL
    }
  }
  return resolved;
}

function isKnownDesignHost(urlStr) {
  try {
    const host = new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
    if (DESIGN_DOMAINS.some((d) => host === d || host.endsWith('.' + d))) return true;
    if (DESIGN_DOMAIN_TLDS.some((tld) => host.endsWith(tld))) return true;
    return false;
  } catch {
    return false;
  }
}

function inferCategoryFromText(text, hasVideo, destination) {
  const lower = text.toLowerCase();
  if (destination === 'site') return 'UI component';
  if (destination === 'prompt') {
    if (/landing|hero|website|saas/.test(lower)) return 'Landing page';
    if (/mobile|ios|android/.test(lower)) return 'Mobile app';
    if (/brand|logo|typography/.test(lower)) return 'Branding';
    return 'UI component';
  }
  if (hasVideo || /motion|animation|transition|micro-?interaction|shader|webgl|reel|launch video|prototype/.test(lower)) {
    return 'Motion / Video';
  }
  if (/landing|hero|homepage|website|framer|webflow|portfolio/.test(lower)) return 'Landing Page';
  if (/mobile|ios|android|iphone|app screen|onboarding/.test(lower)) return 'Mobile App';
  if (/brand|logo|identity|typography|typeface|font|poster|packaging/.test(lower)) return 'Branding';
  if (/3d|spline|blender|illustration|icon pack|icons|svg/.test(lower)) return '3D / Illustration';
  if (/saas|dashboard|pricing|analytics/.test(lower)) return 'SaaS';
  return 'UI Component';
}

function extractKeywordsTags(text, hasVideo, destination) {
  const lower = text.toLowerCase();
  const tags = new Set(['x-bookmark']);
  const map = [
    ['dark mode', 'dark-mode'],
    ['dark', 'dark-mode'],
    ['minimal', 'minimal'],
    ['bento', 'bento-grid'],
    ['glass', 'glassmorphism'],
    ['dashboard', 'dashboard'],
    ['landing', 'landing-page'],
    ['hero', 'hero'],
    ['mobile', 'mobile-ui'],
    ['ios', 'ios'],
    ['figma', 'figma'],
    ['framer', 'framer'],
    ['shadcn', 'shadcn'],
    ['tailwind', 'tailwind'],
    ['shader', 'shader'],
    ['motion', 'motion'],
    ['animation', 'animation'],
    ['3d', '3d'],
    ['typography', 'typography'],
    ['font', 'typography'],
    ['logo', 'branding'],
    ['brand', 'branding'],
    ['icon', 'icons'],
    ['component', 'ui-component'],
    ['prompt', 'prompt'],
    ['saas', 'saas'],
  ];
  for (const [kw, tag] of map) {
    if (lower.includes(kw)) tags.add(tag);
  }
  if (hasVideo) tags.add('video');
  if (destination === 'site') tags.add('tool');
  return Array.from(tags).slice(0, 7);
}

function buildShortTitle(bookmark, destination, primarySiteUrl) {
  if (destination === 'site' && primarySiteUrl) {
    try {
      const host = new URL(primarySiteUrl).hostname.replace(/^www\./, '');
      const cleanName = host.split('.')[0];
      if (cleanName && cleanName.length > 1) {
        return cleanName.charAt(0).toUpperCase() + cleanName.slice(1) + ' (' + host + ')';
      }
      return host;
    } catch {
      // fall through
    }
  }
  const cleanText = bookmark.text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleanText.length >= 10) {
    const firstSentence = cleanText.split(/[.!?\n]/)[0].trim();
    if (firstSentence.length >= 6) {
      return firstSentence.slice(0, 64) + (firstSentence.length > 64 ? '…' : '');
    }
  }
  return `${bookmark.authorName || 'X'} — ${destination === 'prompt' ? 'Design Prompt' : 'Design Reference'}`;
}

function heuristicClassifyBookmark(bookmark, resolvedUrls = []) {
  const text = bookmark.text || '';
  const lower = text.toLowerCase();
  const hasMedia = bookmark.media.length > 0 || bookmark.hasVideo;
  const hasVideo = bookmark.hasVideo;
  const hasLinks = resolvedUrls.length > 0;
  const designLinks = resolvedUrls.filter(isKnownDesignHost);
  const hasDesignLink = designLinks.length > 0;

  let designHits = 0;
  const matchedDesignTerms = [];
  for (const kw of DESIGN_KEYWORDS) {
    const rx = kw.length <= 3 ? new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i') : null;
    if (rx ? rx.test(lower) : lower.includes(kw)) {
      designHits++;
      if (matchedDesignTerms.length < 4) matchedDesignTerms.push(kw);
    }
  }

  let siteHits = 0;
  for (const kw of SITE_LAUNCH_KEYWORDS) {
    if (lower.includes(kw)) siteHits++;
  }

  let promptHits = 0;
  for (const kw of PROMPT_KEYWORDS) {
    if (lower.includes(kw)) promptHits++;
  }
  const hasQuotedPromptBlock =
    (/[""`][^""`]{55,}[""`]/.test(text) || /```[\s\S]{40,}```/.test(text)) &&
    (promptHits > 0 || designHits > 0);

  let noiseHits = 0;
  for (const kw of NON_DESIGN_NOISE_KEYWORDS) {
    if (lower.includes(kw)) noiseHits++;
  }

  // 1. Prompt detection
  if (promptHits >= 1 && (designHits >= 1 || hasQuotedPromptBlock || text.length >= 90)) {
    let score = 62 + Math.min(25, promptHits * 12 + designHits * 6) + (hasQuotedPromptBlock ? 10 : 0) - noiseHits * 25;
    score = Math.max(5, Math.min(96, score));
    return {
      isDesign: score >= 40,
      score,
      destination: score >= 40 ? 'prompt' : 'ignore',
      category: inferCategoryFromText(text, false, 'prompt'),
      title: buildShortTitle(bookmark, 'prompt', ''),
      reason:
        matchedDesignTerms.length > 0
          ? `Design/AI prompt detected (${matchedDesignTerms.slice(0, 3).join(', ')})`
          : 'Structured AI prompt detected in bookmark text',
      tags: extractKeywordsTags(text, false, 'prompt'),
      extractedPrompt: text.replace(/https?:\/\/t\.co\/\S+/gi, '').trim(),
      extractedSiteUrl: designLinks[0] || resolvedUrls[0] || '',
      classifierSource: 'heuristic',
    };
  }

  // 2. Site / UI library link detection
  if (hasLinks && (hasDesignLink || (siteHits >= 1 && designHits >= 1))) {
    const primaryUrl = designLinks[0] || resolvedUrls[0];
    // If it's a visual showcase with a video/image AND a design link, decide whether it's mainly a site/tool or visual media
    const isPrimarilySite =
      !hasMedia ||
      siteHits >= 1 ||
      /library|tool|kit|icons|registry|directory|generator|free|open.?source|templates/i.test(lower);

    if (isPrimarilySite) {
      let score = 58 + (hasDesignLink ? 22 : 8) + Math.min(18, designHits * 6 + siteHits * 6) - noiseHits * 25;
      score = Math.max(5, Math.min(95, score));
      return {
        isDesign: score >= 40,
        score,
        destination: score >= 40 ? 'site' : 'ignore',
        category: inferCategoryFromText(text, false, 'site'),
        title: buildShortTitle(bookmark, 'site', primaryUrl),
        reason: hasDesignLink
          ? `Design/dev site link detected (${new URL(primaryUrl).hostname.replace(/^www\./, '')})`
          : 'UI tool or resource link detected in bookmark',
        tags: extractKeywordsTags(text, false, 'site'),
        extractedPrompt: '',
        extractedSiteUrl: primaryUrl,
        classifierSource: 'heuristic',
      };
    }
  }

  // 3. Visual media detection (Images / Videos)
  if (hasMedia) {
    if (noiseHits >= 1 && designHits === 0) {
      return {
        isDesign: false,
        score: 14,
        destination: 'ignore',
        category: 'Not Design',
        title: buildShortTitle(bookmark, 'media', ''),
        reason: 'Non-design social/meme/news post with no UI/UX context',
        tags: ['x-bookmark'],
        extractedPrompt: '',
        extractedSiteUrl: '',
        classifierSource: 'heuristic',
      };
    }

    if (designHits >= 2 || (designHits >= 1 && (hasVideo || hasDesignLink))) {
      let score = 70 + Math.min(25, designHits * 8 + (hasVideo ? 6 : 0) + (hasDesignLink ? 8 : 0)) - noiseHits * 25;
      score = Math.max(10, Math.min(96, score));
      return {
        isDesign: score >= 40,
        score,
        destination: score >= 40 ? 'media' : 'ignore',
        category: inferCategoryFromText(text, hasVideo, 'media'),
        title: buildShortTitle(bookmark, 'media', ''),
        reason: `Visual ${hasVideo ? 'motion/video' : 'UI/design'} reference (${matchedDesignTerms.slice(0, 3).join(', ')})`,
        tags: extractKeywordsTags(text, hasVideo, 'media'),
        extractedPrompt: '',
        extractedSiteUrl: designLinks[0] || resolvedUrls[0] || '',
        classifierSource: 'heuristic',
      };
    }

    if (designHits === 1) {
      return {
        isDesign: true,
        score: 64,
        destination: 'media',
        category: inferCategoryFromText(text, hasVideo, 'media'),
        title: buildShortTitle(bookmark, 'media', ''),
        reason: `Media post with design signal (${matchedDesignTerms[0]}) — needs quick review`,
        tags: extractKeywordsTags(text, hasVideo, 'media'),
        extractedPrompt: '',
        extractedSiteUrl: designLinks[0] || resolvedUrls[0] || '',
        classifierSource: 'heuristic',
      };
    }

    // Has image/video but zero design text: could be a clean UI shot with caption "clean." OR a random meme/photo!
    // Never auto-import blindly; send to review (or let Vision AI inspect the pixels!)
    return {
      isDesign: true,
      score: 48,
      destination: 'media',
      category: hasVideo ? 'Motion / Video' : 'UI Component',
      title: buildShortTitle(bookmark, 'media', ''),
      reason: 'Image/video with no design text — needs Vision AI or manual check to confirm it is UI/UX',
      tags: extractKeywordsTags(text, hasVideo, 'media'),
      extractedPrompt: '',
      extractedSiteUrl: resolvedUrls[0] || '',
      classifierSource: 'heuristic',
    };
  }

  // 4. Text-only tweet (no media, no design link, no prompt)
  if (designHits >= 2 && text.length >= 80 && noiseHits === 0) {
    return {
      isDesign: true,
      score: 44,
      destination: 'prompt',
      category: 'UI component',
      title: buildShortTitle(bookmark, 'prompt', ''),
      reason: 'Text-only design note/tip without visual media — placed in review',
      tags: extractKeywordsTags(text, false, 'prompt'),
      extractedPrompt: text,
      extractedSiteUrl: '',
      classifierSource: 'heuristic',
    };
  }

  return {
    isDesign: false,
    score: Math.max(5, 18 - noiseHits * 10),
    destination: 'ignore',
    category: 'Not Design',
    title: buildShortTitle(bookmark, 'ignore', ''),
    reason: 'Text-only tweet with no visual design media, UI tool link, or prompt',
    tags: ['x-bookmark'],
    extractedPrompt: '',
    extractedSiteUrl: '',
    classifierSource: 'heuristic',
  };
}

async function fetchImageBase64ForVision(imageUrl) {
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) return null;
  try {
    const MAX_VISION_BYTES = 6 * 1024 * 1024;
    const { response: res } = await safeFetch(imageUrl, { timeoutMs: 6500, maxBytes: MAX_VISION_BYTES });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (ct && !ct.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 400 || buf.length > MAX_VISION_BYTES) return null;
    return {
      base64: buf.toString('base64'),
      mimeType: ct && ct.startsWith('image/') ? ct : 'image/jpeg',
    };
  } catch {
    return null;
  }
}

async function classifyWithOllamaVision(bookmark, resolvedUrls, heuristic, appSettings) {
  const aiSummary = await getActiveAiSummary(appSettings);
  if (!aiSummary.connected) {
    return heuristic;
  }

  const previewUrl =
    bookmark.media[0]?.posterUrl ||
    (bookmark.media[0]?.type === 'image' ? bookmark.media[0].url : '');

  // If active provider has no Vision and this is an ambiguous image-only tweet, keep heuristic instead of guessing blindly from empty text
  if (!aiSummary.isVision && bookmark.media.length > 0 && bookmark.text.length < 25) {
    return heuristic;
  }

  let imgData = null;
  if (aiSummary.isVision && previewUrl) {
    imgData = await fetchImageBase64ForVision(previewUrl);
  }

  const prompt = `You are a strict UI/UX Design Curator for DesignMedia (a personal design inspiration vault).
Your job is to inspect an X (Twitter) bookmark and decide whether it is genuinely useful for UI/UX, Web/Mobile Design, Motion/3D Design, Branding/Typography, Design Tools/Component Libraries, or AI/UI Design Prompts.

STRICT REJECTION RULES (set "isDesign": false, "score": 0-30, "destination": "ignore"):
- Random memes, jokes, reaction images, selfies, pets, food, travel photos, sports, politics, finance/crypto hype, news headlines.
- Text-only personal opinions, motivational quotes, or conversations with NO design/UI reference, NO design tool URL, and NO reusable design prompt.
- Screenshots of plain text tweets or chat messages that are NOT UI design inspiration or a design prompt.

ACCEPTANCE & DESTINATION RULES:
- "media": Visual UI/UX design screenshots, landing pages, mobile app screens, dashboards, components, motion/interaction videos, branding/logos, typography specimens, 3D/illustrations, icons.
- "site": A tweet sharing a useful UI component library, design tool, website gallery, font/icon site, or developer UI repo (MUST have a real URL in Resolved External Links).
- "prompt": A tweet sharing a reusable AI / UI / visual design prompt (Midjourney, Claude, Cursor, v0, CSS/UI prompt).

Respond ONLY with valid JSON (no markdown fences):
{
  "isDesign": boolean,
  "score": integer 0-100,
  "destination": "media" | "site" | "prompt" | "ignore",
  "category": "Landing Page" | "UI Component" | "Mobile App" | "Motion / Video" | "Branding" | "3D / Illustration" | "SaaS" | "Site / Tool" | "Design Prompt" | "Not Design",
  "title": "Short crisp title (3-7 words)",
  "reason": "One concise sentence explaining why it IS or IS NOT design inspiration",
  "tags": ["3-6", "lowercase-hyphenated", "tags"],
  "extractedPrompt": "clean prompt text if destination is prompt, else empty string",
  "extractedSiteUrl": "best external URL if destination is site, else empty string"
}

Bookmark Context:
Author: ${bookmark.authorName} (${bookmark.authorHandle})
Has Media: ${bookmark.media.length > 0 ? `${bookmark.media.length} ${bookmark.hasVideo ? 'video/media' : 'image(s)'}` : 'None'}
Text: ${bookmark.text || '(no text)'}
Resolved External Links: ${resolvedUrls.length > 0 ? resolvedUrls.join(', ') : 'None'}`;

  try {
    const { parsed, source } = await runAiJsonPrompt({
      prompt,
      imageBase64: imgData?.base64 || '',
      imageMimeType: imgData?.mimeType || 'image/jpeg',
      settings: appSettings,
      timeoutMs: 25000,
    });

    let score = Number(parsed.score);
    if (!Number.isFinite(score)) score = parsed.isDesign ? 75 : 15;
    score = Math.max(0, Math.min(100, Math.round(score)));

    let destination = ['media', 'site', 'prompt', 'ignore'].includes(parsed.destination)
      ? parsed.destination
      : parsed.isDesign
      ? heuristic.destination
      : 'ignore';

    const isDesign = parsed.isDesign !== false && destination !== 'ignore' && score >= 35;
    if (!isDesign) {
      destination = 'ignore';
      score = Math.min(score, 34);
    }

    // Guardrail: site destination must actually have a valid external URL
    let extractedSiteUrl = String(parsed.extractedSiteUrl || '').trim();
    if (destination === 'site') {
      if (!extractedSiteUrl || !resolvedUrls.includes(extractedSiteUrl)) {
        extractedSiteUrl = resolvedUrls[0] || '';
      }
      if (!extractedSiteUrl) {
        destination = bookmark.media.length > 0 ? 'media' : 'ignore';
      }
    }

    // Guardrail: media destination without any media falls back to site/prompt/ignore
    if (destination === 'media' && bookmark.media.length === 0) {
      if (resolvedUrls.length > 0) {
        destination = 'site';
        extractedSiteUrl = resolvedUrls[0];
      } else {
        destination = 'ignore';
        score = Math.min(score, 25);
      }
    }

    const tags = Array.isArray(parsed.tags)
      ? Array.from(
          new Set([
            'x-bookmark',
            ...parsed.tags
              .map((t) => String(t).toLowerCase().trim().replace(/\s+/g, '-'))
              .filter(Boolean),
          ])
        ).slice(0, 8)
      : heuristic.tags;

    return {
      isDesign: destination !== 'ignore',
      score,
      destination,
      category: String(parsed.category || heuristic.category || 'UI Component'),
      title: String(parsed.title || heuristic.title).slice(0, 80),
      reason: String(parsed.reason || heuristic.reason).slice(0, 200),
      tags,
      extractedPrompt:
        destination === 'prompt'
          ? String(parsed.extractedPrompt || bookmark.text || '').trim()
          : '',
      extractedSiteUrl,
      classifierSource: source,
    };
  } catch (err) {
    console.warn('X Bookmark AI classify fallback:', err.message);
    return heuristic;
  }
}

async function classifyXBookmark(rawBookmark, appSettings, xbSettings) {
  const bookmark = normalizeRawBookmark(rawBookmark);
  if (!bookmark) return null;

  const resolvedUrls = await resolveExternalUrls(bookmark.externalUrls);
  const heuristic = heuristicClassifyBookmark(bookmark, resolvedUrls);

  let classification = heuristic;
  // Use Ollama Vision/LLM when enabled, especially valuable for media items or uncertain scores
  const shouldCallAi =
    xbSettings?.useVisionAi !== false &&
    (bookmark.media.length > 0 || resolvedUrls.length > 0 || bookmark.text.length >= 35);

  if (shouldCallAi) {
    classification = await classifyWithOllamaVision(bookmark, resolvedUrls, heuristic, appSettings);
  }

  // Respect user's enabled destination toggles
  if (classification.destination === 'media' && xbSettings?.importMedia === false) {
    classification = {
      ...classification,
      destination: 'ignore',
      score: Math.min(classification.score, 25),
      reason: 'Visual media import is disabled in X Bookmarks settings',
    };
  }
  if (classification.destination === 'site' && xbSettings?.importSites === false) {
    if (bookmark.media.length > 0 && xbSettings?.importMedia !== false) {
      classification = { ...classification, destination: 'media' };
    } else {
      classification = {
        ...classification,
        destination: 'ignore',
        score: Math.min(classification.score, 25),
        reason: 'Site link import is disabled in X Bookmarks settings',
      };
    }
  }
  if (classification.destination === 'prompt' && xbSettings?.importPrompts === false) {
    classification = {
      ...classification,
      destination: 'ignore',
      score: Math.min(classification.score, 25),
      reason: 'Prompt import is disabled in X Bookmarks settings',
    };
  }

  const highThresh = Number(xbSettings?.highConfidenceThreshold) || 75;
  const reviewThresh = Number(xbSettings?.reviewThreshold) || 40;

  let bucket = 'filtered';
  if (classification.destination !== 'ignore') {
    if (classification.score >= highThresh) bucket = 'high';
    else if (classification.score >= reviewThresh) bucket = 'review';
  }

  return {
    id: `xb-${bookmark.tweetId}`,
    tweetId: bookmark.tweetId,
    url: bookmark.url,
    authorName: bookmark.authorName,
    authorHandle: bookmark.authorHandle,
    authorAvatar: bookmark.authorAvatar,
    text: bookmark.text,
    media: bookmark.media,
    hasVideo: bookmark.hasVideo,
    resolvedUrls,
    createdAt: bookmark.createdAt,
    syncedAt: new Date().toISOString(),
    bucket,
    ...classification,
  };
}

function recordProcessedId(db, tweetId) {
  if (!tweetId) return;
  if (!Array.isArray(db.xBookmarks.processedIds)) db.xBookmarks.processedIds = [];
  if (!db.xBookmarks.processedIds.includes(tweetId)) {
    db.xBookmarks.processedIds.unshift(tweetId);
    if (db.xBookmarks.processedIds.length > MAX_PROCESSED_IDS) {
      db.xBookmarks.processedIds = db.xBookmarks.processedIds.slice(0, MAX_PROCESSED_IDS);
    }
  }
}

async function commitBookmarkToVault(entry, options = {}) {
  const db = readDb();
  const destination = options.destination || entry.destination || 'media';
  const collectionId =
    typeof options.collectionId === 'string'
      ? options.collectionId
      : db.xBookmarks?.settings?.defaultCollectionId || '';
  const workspace = options.workspace || 'My Workspace';

  if (destination === 'site') {
    const targetUrl =
      options.siteUrl || entry.extractedSiteUrl || entry.resolvedUrls?.[0] || entry.url;
    const urlCheck = await validatePublicUrl(targetUrl);
    if (!urlCheck.valid) {
      throw new Error(`Invalid site URL (${urlCheck.reason})`);
    }
    let normalizedUrl = targetUrl.trim();
    if (!/^https?:\/\//i.test(normalizedUrl)) normalizedUrl = 'https://' + normalizedUrl;

    let host = 'Site';
    let normOriginPath = normalizedUrl.toLowerCase().replace(/\/+$/, '');
    try {
      const u = new URL(normalizedUrl);
      host = u.hostname.replace(/^www\./, '');
      normOriginPath = `${host}${u.pathname.replace(/\/+$/, '')}`.toLowerCase();
    } catch {
      // ignore
    }

    if (!Array.isArray(db.sites)) db.sites = [];
    const existingSite = db.sites.find((s) => {
      try {
        const su = new URL(s.url);
        const sKey = `${su.hostname.replace(/^www\./, '')}${su.pathname.replace(/\/+$/, '')}`.toLowerCase();
        return sKey === normOriginPath || su.hostname.replace(/^www\./, '').toLowerCase() === host;
      } catch {
        return false;
      }
    });

    if (existingSite) {
      recordProcessedId(db, entry.tweetId);
      db.xBookmarks.inbox = (db.xBookmarks.inbox || []).filter((x) => x.tweetId !== entry.tweetId);
      writeDb(db);
      return { destination: 'site', record: existingSite, duplicate: true };
    }

    let ogImage = entry.media?.[0]?.posterUrl || entry.media?.[0]?.url || '';
    let ogDesc = entry.text ? entry.text.replace(/https?:\/\/\S+/g, '').trim().slice(0, 180) : '';
    let ogTitle = '';
    try {
      const { response: r } = await safeFetch(normalizedUrl, { timeoutMs: 7000 });
      if (r.ok) {
        const html = await r.text();
        const mTitle =
          html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<title[^>]*>([^<]+)<\/title>/i);
        if (mTitle?.[1]) ogTitle = mTitle[1].trim().slice(0, 60);

        const mImg =
          html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
          html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
        if (mImg?.[1]) {
          try {
            ogImage = mImg[1].startsWith('http') ? mImg[1] : new URL(mImg[1], normalizedUrl).toString();
          } catch {
            // ignore malformed og:image URL
          }
        }
        const mDesc = html.match(
          /<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]+content=["']([^"']+)["']/i
        );
        if (mDesc?.[1]) ogDesc = mDesc[1].trim().slice(0, 180);
      }
    } catch {
      // ignore metadata fetch failure
    }

    const site = {
      id: `site-${uuidv4().slice(0, 8)}`,
      name: ogTitle || entry.title || host,
      url: normalizedUrl,
      description: ogDesc || `Imported from X bookmark (${entry.authorHandle || host})`,
      category: entry.category && entry.category !== 'Site / Tool' ? entry.category : 'UI component',
      ogImage,
      sourceTweetUrl: entry.url,
    };

    db.sites.unshift(site);
    recordProcessedId(db, entry.tweetId);
    db.xBookmarks.inbox = (db.xBookmarks.inbox || []).filter((x) => x.tweetId !== entry.tweetId);
    writeDb(db);
    return { destination: 'site', record: site, duplicate: false };
  }

  if (destination === 'prompt') {
    if (!Array.isArray(db.prompts)) db.prompts = [];
    const content = String(
      options.promptContent || entry.extractedPrompt || entry.text || ''
    )
      .replace(/https?:\/\/t\.co\/\S+/gi, '')
      .trim();

    const existingPrompt = db.prompts.find(
      (p) => p.sourceTweetId === entry.tweetId || (content && p.content === content)
    );
    if (existingPrompt) {
      recordProcessedId(db, entry.tweetId);
      db.xBookmarks.inbox = (db.xBookmarks.inbox || []).filter((x) => x.tweetId !== entry.tweetId);
      writeDb(db);
      return { destination: 'prompt', record: existingPrompt, duplicate: true };
    }

    const prompt = {
      id: `prompt-${uuidv4().slice(0, 8)}`,
      title: (entry.title || `Prompt by ${entry.authorHandle || entry.authorName}`).slice(0, 80),
      content: content || entry.text || entry.url,
      category:
        entry.category && entry.category !== 'Design Prompt' && entry.category !== 'Not Design'
          ? entry.category
          : 'UI component',
      workspace,
      sourceTweetId: entry.tweetId,
      sourceUrl: entry.url,
      authorHandle: entry.authorHandle || '',
      createdAt: new Date().toISOString(),
    };

    db.prompts.unshift(prompt);
    recordProcessedId(db, entry.tweetId);
    db.xBookmarks.inbox = (db.xBookmarks.inbox || []).filter((x) => x.tweetId !== entry.tweetId);
    writeDb(db);
    return { destination: 'prompt', record: prompt, duplicate: false };
  }

  // Default destination: 'media' -> My Library / Collection
  const existingItem = (db.items || []).find(
    (it) =>
      (it.sourceUrl && it.sourceUrl.includes(`/status/${entry.tweetId}`)) ||
      it.social?.tweetId === entry.tweetId
  );
  if (existingItem) {
    recordProcessedId(db, entry.tweetId);
    db.xBookmarks.inbox = (db.xBookmarks.inbox || []).filter((x) => x.tweetId !== entry.tweetId);
    writeDb(db);
    return { destination: 'media', record: existingItem, duplicate: true };
  }

  let scraped = null;
  let localFile = '';
  let mediaUrl = '';
  let mediaType = entry.hasVideo ? 'video' : 'image';

  // For videos or missing media, prefer fxtwitter scraper so we get the real HD MP4 or photo
  if (entry.hasVideo || !entry.media || entry.media.length === 0) {
    try {
      scraped = await ingestUrl(entry.url, { downloadMedia: true });
      localFile = scraped.localFile || '';
      mediaUrl = scraped.mediaUrl || '';
      mediaType = scraped.mediaType || mediaType;
    } catch {
      // fall through to direct media download
    }
  }

  if (!localFile && entry.media?.length > 0) {
    const primary = entry.media[0];
    const dlTarget = primary.url || primary.posterUrl;
    if (dlTarget) {
      const downloaded = await downloadMediaLocally(dlTarget).catch(() => null);
      if (downloaded) {
        localFile = downloaded.filename;
        mediaUrl = downloaded.mediaUrl;
        mediaType = downloaded.mediaType || mediaType;
      } else {
        mediaUrl = primary.posterUrl || primary.url || '';
      }
    }
  }

  const item = {
    id: uuidv4(),
    type: mediaType === 'video' ? 'video' : localFile || mediaUrl ? 'image' : 'link',
    title: entry.title || scraped?.title || `${entry.authorName || 'X'} on X`,
    description: entry.text || scraped?.description || entry.reason || '',
    sourceUrl: entry.url,
    platform: 'x',
    category:
      entry.category && !['Not Design', 'Site / Tool', 'Design Prompt'].includes(entry.category)
        ? entry.category
        : mediaType === 'video'
        ? 'Motion / Video'
        : 'UI Component',
    tags: Array.isArray(entry.tags) && entry.tags.length > 0 ? entry.tags : ['x-bookmark', 'x'],
    palette: [],
    collectionId,
    collectionIds: collectionId ? [collectionId] : [],
    workspace,
    favorite: false,
    localFile,
    mediaUrl,
    originalMediaUrl: entry.media?.[0]?.url || '',
    mediaType: mediaUrl ? mediaType : 'social',
    social: {
      ...(scraped?.social || {}),
      platform: 'x',
      tweetId: entry.tweetId,
      authorName: entry.authorName || scraped?.social?.authorName || '',
      authorHandle: entry.authorHandle || scraped?.social?.authorHandle || '',
      authorAvatar: entry.authorAvatar || scraped?.social?.authorAvatar || '',
      text: entry.text || scraped?.social?.text || '',
      extraMedia: (entry.media || []).slice(1).map((m) => m.url || m.posterUrl).filter(Boolean),
    },
    notes: entry.reason ? `X Bookmark AI: ${entry.reason} (${entry.score}%)` : '',
    aiSource: entry.classifierSource || 'x-bookmarks-triage',
    createdAt: new Date().toISOString(),
  };

  ensureItemProperties(item);
  db.items.unshift(item);
  recordProcessedId(db, entry.tweetId);
  db.xBookmarks.inbox = (db.xBookmarks.inbox || []).filter((x) => x.tweetId !== entry.tweetId);
  writeDb(db);
  return { destination: 'media', record: item, duplicate: false };
}

async function ingestXBookmarksBatch(rawBookmarks, options = {}) {
  const { source = 'extension', workspace = 'My Workspace', forceReprocess = false } = options;
  const db = readDb();
  const xb = db.xBookmarks;
  const xbSettings = xb.settings || {};

  const normalizedList = [];
  const seenBatchIds = new Set();
  for (const raw of Array.isArray(rawBookmarks) ? rawBookmarks : []) {
    const norm = normalizeRawBookmark(raw);
    if (!norm || seenBatchIds.has(norm.tweetId)) continue;
    seenBatchIds.add(norm.tweetId);
    normalizedList.push(norm);
  }

  const processedSet = new Set(xb.processedIds || []);
  const inboxSet = new Set((xb.inbox || []).map((it) => it.tweetId));
  const savedItemUrls = new Set(
    (db.items || [])
      .map((it) => extractTweetIdFromUrl(it.sourceUrl) || it.social?.tweetId)
      .filter(Boolean)
  );

  const toProcess = [];
  let skipped = 0;
  for (const bm of normalizedList) {
    if (
      !forceReprocess &&
      (processedSet.has(bm.tweetId) || inboxSet.has(bm.tweetId) || savedItemUrls.has(bm.tweetId))
    ) {
      skipped++;
      continue;
    }
    toProcess.push(bm);
  }

  updateSyncStatus({
    running: true,
    source,
    phase: 'classifying',
    message: `Analyzing ${toProcess.length} new bookmark${toProcess.length === 1 ? '' : 's'}...`,
    collected: normalizedList.length,
    processed: 0,
    total: toProcess.length,
    autoImported: 0,
    review: 0,
    filtered: 0,
    skipped,
    error: '',
    startedAt: syncState.startedAt || new Date().toISOString(),
    finishedAt: null,
  });

  let autoImportedCount = 0;
  let reviewCount = 0;
  let filteredCount = 0;
  const autoImportedSummary = [];

  for (let i = 0; i < toProcess.length; i++) {
    const bm = toProcess[i];
    updateSyncStatus({
      processed: i + 1,
      message: `Classifying ${i + 1}/${toProcess.length}: ${bm.authorHandle || bm.authorName}...`,
    });

    const classified = await classifyXBookmark(bm, db.settings, xbSettings);
    if (!classified) continue;

    if (classified.bucket === 'high' && xbSettings.autoImportHighConfidence !== false) {
      try {
        const committed = await commitBookmarkToVault(classified, {
          destination: classified.destination,
          collectionId: xbSettings.defaultCollectionId || '',
          workspace,
        });
        autoImportedCount++;
        const summaryEntry = {
          id: `auto-${classified.tweetId}`,
          tweetId: classified.tweetId,
          url: classified.url,
          title: classified.title,
          authorName: classified.authorName,
          authorHandle: classified.authorHandle,
          score: classified.score,
          reason: classified.reason,
          destination: committed.destination,
          category: classified.category,
          recordId: committed.record?.id || '',
          previewUrl:
            committed.record?.mediaUrl ||
            committed.record?.ogImage ||
            classified.media?.[0]?.posterUrl ||
            classified.media?.[0]?.url ||
            '',
          importedAt: new Date().toISOString(),
        };
        autoImportedSummary.push(summaryEntry);
        const latestDb = readDb();
        latestDb.xBookmarks.recentAutoImported = [
          summaryEntry,
          ...(latestDb.xBookmarks.recentAutoImported || []).filter(
            (x) => x.tweetId !== classified.tweetId
          ),
        ].slice(0, MAX_RECENT_AUTO);
        writeDb(latestDb);
      } catch (err) {
        console.warn('Auto-import failed, moving to review:', err.message);
        const latestDb = readDb();
        latestDb.xBookmarks.inbox = [
          { ...classified, bucket: 'review', reason: `${classified.reason} (auto-import retry needed)` },
          ...(latestDb.xBookmarks.inbox || []).filter((x) => x.tweetId !== classified.tweetId),
        ].slice(0, MAX_INBOX_ITEMS);
        writeDb(latestDb);
        reviewCount++;
      }
    } else {
      const latestDb = readDb();
      const targetBucket = classified.bucket === 'high' ? 'review' : classified.bucket;
      latestDb.xBookmarks.inbox = [
        { ...classified, bucket: targetBucket },
        ...(latestDb.xBookmarks.inbox || []).filter((x) => x.tweetId !== classified.tweetId),
      ].slice(0, MAX_INBOX_ITEMS);
      writeDb(latestDb);
      if (targetBucket === 'filtered') filteredCount++;
      else reviewCount++;
    }

    updateSyncStatus({
      autoImported: autoImportedCount,
      review: reviewCount,
      filtered: filteredCount,
    });
  }

  const finalDb = readDb();
  const stats = {
    totalReceived: normalizedList.length,
    newProcessed: toProcess.length,
    skipped,
    autoImported: autoImportedCount,
    review: reviewCount,
    filtered: filteredCount,
    syncedAt: new Date().toISOString(),
    source,
  };
  finalDb.xBookmarks.lastSyncAt = stats.syncedAt;
  finalDb.xBookmarks.lastSyncSource = source;
  finalDb.xBookmarks.lastSyncStats = stats;
  writeDb(finalDb);

  updateSyncStatus({
    running: false,
    phase: 'done',
    message: `Done: ${autoImportedCount} auto-imported, ${reviewCount} to review, ${filteredCount} filtered out${skipped ? `, ${skipped} already synced` : ''}`,
    autoImported: autoImportedCount,
    review: reviewCount,
    filtered: filteredCount,
    skipped,
    finishedAt: stats.syncedAt,
  });

  return {
    ok: true,
    stats,
    autoImportedItems: autoImportedSummary,
  };
}

async function quickSaveXPost(rawBookmark, options = {}) {
  const { destination = 'auto', collectionId = '', workspace = 'My Workspace' } = options;
  const norm = normalizeRawBookmark(rawBookmark);
  if (!norm) throw new Error('Valid X post URL or tweet ID is required');

  const db = readDb();
  const resolvedUrls = await resolveExternalUrls(norm.externalUrls);

  let finalDest = destination;
  if (finalDest === 'auto') {
    const h = heuristicClassifyBookmark(norm, resolvedUrls);
    finalDest = h.destination === 'ignore' ? (norm.media.length > 0 ? 'media' : resolvedUrls.length > 0 ? 'site' : 'media') : h.destination;
  }

  const entry = {
    id: `xb-${norm.tweetId}`,
    tweetId: norm.tweetId,
    url: norm.url,
    authorName: norm.authorName,
    authorHandle: norm.authorHandle,
    authorAvatar: norm.authorAvatar,
    text: norm.text,
    media: norm.media,
    hasVideo: norm.hasVideo,
    resolvedUrls,
    createdAt: norm.createdAt,
    score: 100,
    destination: finalDest,
    category: inferCategoryFromText(norm.text, norm.hasVideo, finalDest),
    title: buildShortTitle(norm, finalDest, resolvedUrls[0] || ''),
    reason: 'Saved directly via 1-click X extension',
    tags: extractKeywordsTags(norm.text, norm.hasVideo, finalDest),
    extractedPrompt: norm.text.replace(/https?:\/\/t\.co\/\S+/gi, '').trim(),
    extractedSiteUrl: resolvedUrls[0] || '',
    classifierSource: 'quick-save',
  };

  const committed = await commitBookmarkToVault(entry, {
    destination: finalDest,
    collectionId: collectionId || db.xBookmarks?.settings?.defaultCollectionId || '',
    workspace,
  });

  // Optionally run full local AI analysis on saved visual item if autoAnalyze is enabled
  if (
    committed.destination === 'media' &&
    !committed.duplicate &&
    committed.record &&
    db.settings?.autoAnalyze !== false
  ) {
    try {
      const latestDb = readDb();
      const idx = latestDb.items.findIndex((it) => it.id === committed.record.id);
      if (idx !== -1) {
        const analyzed = await analyzeWithOllama(latestDb.items[idx], latestDb.settings);
        latestDb.items[idx] = { ...latestDb.items[idx], ...analyzed };
        writeDb(latestDb);
        committed.record = latestDb.items[idx];
      }
    } catch {
      const latestDb = readDb();
      const idx = latestDb.items.findIndex((it) => it.id === committed.record.id);
      if (idx !== -1) {
        latestDb.items[idx] = { ...latestDb.items[idx], ...localHeuristicAnalyze(latestDb.items[idx]) };
        writeDb(latestDb);
      }
    }
  }

  return committed;
}

module.exports = {
  getSyncStatus,
  updateSyncStatus,
  normalizeRawBookmark,
  classifyXBookmark,
  commitBookmarkToVault,
  ingestXBookmarksBatch,
  quickSaveXPost,
  recordProcessedId,
  extractTweetIdFromUrl,
};
