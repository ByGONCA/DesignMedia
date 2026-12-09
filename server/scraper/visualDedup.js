const crypto = require('crypto');

function sha1Short(str) {
  return crypto.createHash('sha1').update(String(str || '')).digest('hex').slice(0, 16);
}

/**
 * Computes a structural hash for inline SVG or data:image/svg+xml URIs.
 * Strips volatile metadata (id, class, data-*, title, desc, comments, width/height, whitespace)
 * while preserving geometry (<path d=...>, viewBox) and colors (fill, stroke).
 */
function normalizeSvgHash(input) {
  if (!input || typeof input !== 'string') return '';
  let markup = input;
  if (markup.startsWith('data:image/svg+xml')) {
    const commaIdx = markup.indexOf(',');
    if (commaIdx === -1) return '';
    const raw = markup.slice(commaIdx + 1);
    try {
      markup = markup.includes(';base64,') ? Buffer.from(raw, 'base64').toString('utf8') : decodeURIComponent(raw);
    } catch {
      markup = raw;
    }
  }
  if (!markup.includes('<svg')) return '';

  const normalized = markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(title|desc|metadata)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+(?:id|class|data-[a-z0-9_-]+|aria-[a-z0-9_-]+|width|height)=["'][^"']*["']/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .trim();

  return sha1Short(normalized);
}

/**
 * Conservative visual asset signature for cross-format / cross-CDN raster duplicates
 * (e.g. foo.png vs foo.webp with identical dimensions and title).
 */
function getVisualAssetSignature(item) {
  if (!item || !item.mediaUrl || item.mediaUrl.startsWith('data:')) return '';
  try {
    const normalizedInput = item.mediaUrl.startsWith('//')
      ? `https:${item.mediaUrl}`
      : item.mediaUrl.startsWith('http')
      ? item.mediaUrl
      : `https://local.host${item.mediaUrl}`;
    const u = new URL(normalizedInput);
    let targetPath = u.pathname;
    if (u.pathname === '/_next/image' || u.pathname === '/_vercel/image') {
      const inner = u.searchParams.get('url');
      if (inner) {
        targetPath = inner.startsWith('http') ? new URL(inner).pathname : inner.split('?')[0];
      }
    }
    const baseNoExt = targetPath.split('/').pop()?.replace(/\.[a-z0-9]+$/i, '').toLowerCase() || '';
    // Only use basename if it's specific (not generic like "preview", "thumbnail", "image", "1")
    if (!baseNoExt || baseNoExt.length < 5 || /^(image|preview|thumb|thumbnail|cover|banner|index|\d+)$/i.test(baseNoExt)) {
      return '';
    }
    const titleNorm = (item.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!titleNorm || titleNorm.length < 3) return '';
    const dimKey = item.dimensions?.width && item.dimensions?.height
      ? `${item.dimensions.width}x${item.dimensions.height}`
      : '';
    if (!dimKey) return '';
    return `${baseNoExt}::${dimKey}::${titleNorm}`;
  } catch {
    return '';
  }
}

function recordAlternateSource(existing, incoming) {
  if (!existing || !incoming) return;
  if (existing.sourceUrl === incoming.sourceUrl && existing.mediaUrl === incoming.mediaUrl) return;
  if (!Array.isArray(existing.alternateSources)) existing.alternateSources = [];
  if (existing.alternateSources.length >= 5) return;
  if (
    !existing.alternateSources.some(
      (s) => s.sourceUrl === incoming.sourceUrl && s.mediaUrl === incoming.mediaUrl
    )
  ) {
    existing.alternateSources.push({
      sourceUrl: incoming.sourceUrl || '',
      mediaUrl: incoming.mediaUrl || '',
      siteName: incoming.siteName || incoming.sourceLibrary || '',
    });
  }
}

module.exports = {
  normalizeSvgHash,
  getVisualAssetSignature,
  recordAlternateSource,
};
