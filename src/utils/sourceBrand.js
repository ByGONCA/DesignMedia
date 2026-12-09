const PLATFORM_FALLBACKS = {
  x: { name: 'X', domain: 'x.com', url: 'https://x.com' },
  twitter: { name: 'X', domain: 'x.com', url: 'https://x.com' },
  dribbble: { name: 'Dribbble', domain: 'dribbble.com', url: 'https://dribbble.com' },
  pinterest: { name: 'Pinterest', domain: 'pinterest.com', url: 'https://pinterest.com' },
  youtube: { name: 'YouTube', domain: 'youtube.com', url: 'https://youtube.com' },
  behance: { name: 'Behance', domain: 'behance.net', url: 'https://behance.net' },
  figma: { name: 'Figma', domain: 'figma.com', url: 'https://figma.com' },
  github: { name: 'GitHub', domain: 'github.com', url: 'https://github.com' },
  instagram: { name: 'Instagram', domain: 'instagram.com', url: 'https://instagram.com' },
  tiktok: { name: 'TikTok', domain: 'tiktok.com', url: 'https://tiktok.com' },
  reddit: { name: 'Reddit', domain: 'reddit.com', url: 'https://reddit.com' },
};

const MONOGRAM_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#059669',
  '#ea580c',
  '#db2777',
  '#0891b2',
  '#4f46e5',
  '#ca8a04',
];

// Global set so a broken favicon domain is never re-requested across hundreds of cards
export const failedFaviconDomains = new Set();

function hashString(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function getSourceBrand(item) {
  if (!item || typeof item !== 'object') {
    return {
      isLocal: true,
      name: 'Local Vault',
      domain: '',
      url: '',
      faviconUrl: '',
      monogram: 'DM',
      accent: '#2563eb',
    };
  }

  let domain = '';
  let cleanUrl = '';
  const rawUrl = String(item.sourceUrl || '').trim();

  if (rawUrl && /^https?:\/\//i.test(rawUrl)) {
    try {
      const parsed = new URL(rawUrl);
      domain = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      cleanUrl = parsed.href;
    } catch {
      // ignore invalid URL
    }
  }
  if (domain === 'github.com' && item.mediaUrl && /^https?:\/\//i.test(item.mediaUrl)) {
    try {
      const mHost = new URL(item.mediaUrl).hostname.replace(/^www\./i, '').toLowerCase();
      if (mHost && !mHost.includes('github')) {
        domain = mHost;
      }
    } catch {}
  }

  const platformKey = String(item.platform || '').toLowerCase();
  const platformInfo = PLATFORM_FALLBACKS[platformKey];

  if (!domain && platformInfo) {
    domain = platformInfo.domain;
    cleanUrl = cleanUrl || platformInfo.url;
  }

  const explicitName = String(
    item.sourceLibrary || item.siteName || item.social?.siteName || ''
  ).trim();

  if (!domain && !explicitName) {
    return {
      isLocal: true,
      name: 'Local Vault',
      domain: '',
      url: '',
      faviconUrl: '',
      monogram: 'DM',
      accent: '#2563eb',
    };
  }

  const name =
    explicitName ||
    platformInfo?.name ||
    (domain
      ? domain
          .split('.')[0]
          .replace(/[-_]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase())
      : 'Web Source');

  const faviconUrl = domain
    ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`
    : '';

  const letters = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'W';
  const accent = MONOGRAM_COLORS[hashString(domain || name) % MONOGRAM_COLORS.length];

  return {
    isLocal: false,
    name,
    domain,
    url: cleanUrl || (domain ? `https://${domain}` : ''),
    faviconUrl,
    monogram: letters,
    accent,
  };
}
