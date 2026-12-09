const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cheerio = require('cheerio');
const { v4: uuidv4 } = require('uuid');
const { UPLOADS_DIR, ensureDirs } = require('./store');
const { safeFetch, validatePublicUrl } = require('./scraper/utils');
const { extractVisualsFromHtml } = require('./scraper/extractor');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function detectPlatform(urlStr) {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'x.com' || host === 'twitter.com' || host.endsWith('.twitter.com')) return 'x';
    if (host === 'youtube.com' || host === 'youtu.be' || host === 'm.youtube.com') return 'youtube';
    if (host.includes('instagram.com')) return 'instagram';
    if (host.includes('tiktok.com')) return 'tiktok';
    if (host.includes('dribbble.com')) return 'dribbble';
    if (host.includes('behance.net')) return 'behance';
    if (host.includes('github.com')) return 'github';
    if (host.includes('figma.com')) return 'figma';
    if (host.includes('pinterest.')) return 'pinterest';
    if (host.includes('reddit.com')) return 'reddit';
    return 'web';
  } catch {
    return 'web';
  }
}

function extractYouTubeId(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.slice(1).split('/')[0];
    }
    if (u.searchParams.get('v')) return u.searchParams.get('v');
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'shorts' || parts[0] === 'embed') return parts[1];
  } catch {
    return null;
  }
  return null;
}

function extractTweetInfo(urlStr) {
  const match = urlStr.match(/(?:x\.com|twitter\.com)\/([^/]+)\/status\/(\d+)/i);
  if (!match) return null;
  return { user: match[1], id: match[2] };
}

const ALLOWED_MIME_TO_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};

const ALLOWED_EXTS = new Set(Object.values(ALLOWED_MIME_TO_EXT));

function isValidMediaBuffer(buffer, ext) {
  if (!buffer || buffer.length < 12) return false;
  if (ext === '.png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.gif') {
    const hdr = buffer.slice(0, 4).toString('ascii');
    return hdr === 'GIF8';
  }
  if (ext === '.webp') {
    return buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP';
  }
  if (ext === '.svg') {
    const content = buffer.toString('utf8').trim().toLowerCase();
    if (!content.includes('<svg')) return false;
    if (/^\s*(?:<!doctype\s+html|<html\b)/i.test(content) || /<body\b|<head\b/i.test(content)) return false;
    if (/<script\b|<foreignobject\b|javascript:|on[a-z]{2,}\s*=/i.test(content)) return false;
    return true;
  }
  if (ext === '.avif') {
    const box = buffer.slice(4, 12).toString('ascii');
    return box === 'ftypavif' || box === 'ftypavis';
  }
  if (ext === '.mp4' || ext === '.mov') {
    return buffer.slice(4, 8).toString('ascii') === 'ftyp';
  }
  if (ext === '.webm') {
    return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
  }
  return ALLOWED_EXTS.has(ext);
}

async function downloadMediaLocally(mediaUrl, preferredExt = '') {
  if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) return null;
  ensureDirs();
  let tmpPath = '';
  try {
    const MAX_BYTES = 50 * 1024 * 1024;
    const { response: res } = await safeFetch(mediaUrl, { timeoutMs: 15000, maxBytes: MAX_BYTES });
    if (!res.ok) return null;

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_BYTES) {
      console.warn('Media skipped (>50MB):', mediaUrl);
      return null;
    }

    const rawCt = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    // Reject explicitly non-media content types (e.g. text/html, application/javascript)
    if (rawCt && !rawCt.startsWith('image/') && !rawCt.startsWith('video/') && rawCt !== 'application/octet-stream') {
      return null;
    }

    let ext = (preferredExt || '').toLowerCase();
    if (!ext || !ALLOWED_EXTS.has(ext)) {
      ext = ALLOWED_MIME_TO_EXT[rawCt] || '';
      if (!ext) {
        const urlPath = new URL(mediaUrl).pathname;
        const parsedExt = path.extname(urlPath).split('?')[0].toLowerCase();
        ext = ALLOWED_EXTS.has(parsedExt) ? parsedExt : '';
      }
    }
    if (!ext || !ALLOWED_EXTS.has(ext)) return null;

    const arrayBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length < 100 || buffer.length > MAX_BYTES) return null;
    if (ext !== '.svg' && buffer.length < 500) return null;
    if (!isValidMediaBuffer(buffer, ext)) return null;

    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20);
    const filename = `media-${sha256}${ext}`;
    const uploadsRoot = path.resolve(UPLOADS_DIR);
    const dest = path.resolve(uploadsRoot, filename);
    if (!dest.startsWith(uploadsRoot + path.sep)) {
      throw new Error('Path traversal blocked');
    }

    if (!fs.existsSync(dest)) {
      tmpPath = `${dest}.${uuidv4().slice(0, 6)}.tmp`;
      fs.writeFileSync(tmpPath, buffer);
      fs.renameSync(tmpPath, dest);
      tmpPath = '';
    }

    const isVideo = ['.mp4', '.webm', '.mov'].includes(ext) || rawCt.startsWith('video/');
    return {
      filename,
      mediaUrl: `/uploads/${filename}`,
      mediaType: isVideo ? 'video' : 'image',
      size: buffer.length,
      sha256,
    };
  } catch (err) {
    if (tmpPath && fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    console.warn('Media download skipped:', err.message);
    return null;
  }
}

async function scrapeXPost(urlStr, { downloadMedia = true } = {}) {
  const info = extractTweetInfo(urlStr);
  if (!info) return null;

  try {
    const apiUrl = `https://api.fxtwitter.com/${info.user}/status/${info.id}`;
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const json = await res.json();
      const tweet = json.tweet;
      if (tweet) {
        let downloaded = null;
        const video = tweet.media?.videos?.[0];
        const photo = tweet.media?.photos?.[0];

        if (downloadMedia && video?.url) {
          downloaded = await downloadMediaLocally(video.url, '.mp4');
        }
        if (downloadMedia && !downloaded && (photo?.url || video?.thumbnail_url)) {
          downloaded = await downloadMediaLocally(photo?.url || video?.thumbnail_url);
        }

        return {
          title: `${tweet.author?.name || info.user} on X`,
          description: tweet.text || '',
          mediaUrl: downloaded?.mediaUrl || photo?.url || video?.thumbnail_url || '',
          localFile: downloaded?.filename || '',
          mediaType: downloaded?.mediaType || (video ? 'video' : photo ? 'image' : 'social'),
          social: {
            platform: 'x',
            authorName: tweet.author?.name || info.user,
            authorHandle: `@${tweet.author?.screen_name || info.user}`,
            authorAvatar: tweet.author?.avatar_url || '',
            text: tweet.text || '',
            likes: tweet.likes || 0,
            retweets: tweet.retweets || 0,
            postedAt: tweet.created_at || '',
          },
        };
      }
    }
  } catch (err) {
    console.warn('fxtwitter fetch failed:', err.message);
  }

  // Fallback to Twitter oEmbed
  try {
    const oembedUrl = `https://publish.twitter.com/oembed?url=${encodeURIComponent(urlStr)}&omit_script=true`;
    const res = await fetch(oembedUrl, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = await res.json();
      const $ = cheerio.load(data.html || '');
      const text = $('p').text() || '';
      return {
        title: `${data.author_name || info.user} on X`,
        description: text,
        mediaUrl: '',
        localFile: '',
        mediaType: 'social',
        social: {
          platform: 'x',
          authorName: data.author_name || info.user,
          authorHandle: `@${info.user}`,
          text,
        },
      };
    }
  } catch {
    // ignore
  }
  return null;
}

async function scrapeYouTube(urlStr, { downloadMedia = true } = {}) {
  const videoId = extractYouTubeId(urlStr);
  if (!videoId) return null;

  let title = 'YouTube Video';
  let authorName = '';
  try {
    const oembed = `https://www.youtube.com/oembed?url=${encodeURIComponent(urlStr)}&format=json`;
    const res = await fetch(oembed, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const data = await res.json();
      title = data.title || title;
      authorName = data.author_name || '';
    }
  } catch {
    // ignore
  }

  const thumbUrl = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
  let downloaded = null;
  if (downloadMedia) {
    downloaded = await downloadMediaLocally(thumbUrl, '.jpg');
    if (!downloaded) {
      downloaded = await downloadMediaLocally(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, '.jpg');
    }
  }

  return {
    title,
    description: authorName ? `Video by ${authorName}` : 'YouTube reference',
    mediaUrl: downloaded?.mediaUrl || thumbUrl,
    localFile: downloaded?.filename || '',
    mediaType: 'image',
    social: {
      platform: 'youtube',
      authorName,
      videoId,
      embedUrl: `https://www.youtube.com/embed/${videoId}`,
    },
  };
}

async function scrapeGenericUrl(urlStr, platform, { downloadMedia = true } = {}) {
  let title = '';
  let description = '';
  let imageUrl = '';
  let videoUrl = '';
  let siteName = '';
  let themeColor = '';

  // Try noembed first for supported social sites
  try {
    const noembedRes = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(urlStr)}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (noembedRes.ok) {
      const ne = await noembedRes.json();
      if (!ne.error) {
        title = ne.title || '';
        siteName = ne.provider_name || '';
        imageUrl = ne.thumbnail_url || '';
        if (ne.author_name) description = `By ${ne.author_name}`;
      }
    }
  } catch {
    // ignore
  }

  // Fetch HTML for OpenGraph tags + contextual visual fallback
  try {
    const { response: res, finalUrl } = await safeFetch(urlStr, {
      timeoutMs: 12000,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    if (res.ok) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.startsWith('image/') || contentType.startsWith('video/')) {
        if (!downloadMedia) {
          const isVideo = contentType.startsWith('video/');
          return {
            title: path.basename(new URL(finalUrl || urlStr).pathname) || 'Direct Media',
            description: `Direct media from ${new URL(finalUrl || urlStr).hostname}`,
            mediaUrl: finalUrl || urlStr,
            localFile: '',
            mediaType: isVideo ? 'video' : 'image',
            social: { platform },
          };
        }
        const downloaded = await downloadMediaLocally(finalUrl || urlStr);
        if (downloaded) {
          return {
            title: path.basename(new URL(finalUrl || urlStr).pathname) || 'Direct Media',
            description: `Saved directly from ${new URL(finalUrl || urlStr).hostname}`,
            mediaUrl: downloaded.mediaUrl,
            localFile: downloaded.filename,
            mediaType: downloaded.mediaType,
            social: { platform },
          };
        }
      }

      const html = await res.text();
      const $ = cheerio.load(html);

      const getMeta = (sel) => $(sel).attr('content')?.trim() || '';
      title =
        getMeta('meta[property="og:title"]') ||
        getMeta('meta[name="twitter:title"]') ||
        $('title').text().trim() ||
        title;
      description =
        getMeta('meta[property="og:description"]') ||
        getMeta('meta[name="twitter:description"]') ||
        getMeta('meta[name="description"]') ||
        description;
      imageUrl =
        getMeta('meta[property="og:image"]') ||
        getMeta('meta[property="og:image:secure_url"]') ||
        getMeta('meta[name="twitter:image"]') ||
        getMeta('meta[name="twitter:image:src"]') ||
        imageUrl;
      videoUrl =
        getMeta('meta[property="og:video"]') ||
        getMeta('meta[property="og:video:url"]') ||
        '';
      siteName = getMeta('meta[property="og:site_name"]') || siteName;
      themeColor = getMeta('meta[name="theme-color"]') || '';

      if (imageUrl && !imageUrl.startsWith('http')) {
        try {
          imageUrl = new URL(imageUrl, finalUrl || urlStr).toString();
        } catch {
          imageUrl = '';
        }
      }

      // If no og:image was found, extract the highest-scoring contextual visual from the page
      if (!imageUrl) {
        const extracted = extractVisualsFromHtml({
          html,
          pageUrl: finalUrl || urlStr,
          site: { id: 'ingest', name: siteName || title || 'Web', url: urlStr, category: 'UI component' },
        });
        const best = extracted.items.sort((a, b) => (b.contextScore || 0) - (a.contextScore || 0))[0];
        if (best?.mediaUrl && best.mediaUrl.startsWith('http')) {
          imageUrl = best.mediaUrl;
        }
      }
    }
  } catch (err) {
    console.warn('Generic scrape warning:', err.message);
  }

  let downloaded = null;
  if (downloadMedia && imageUrl) {
    downloaded = await downloadMediaLocally(imageUrl);
  }

  const domain = (() => {
    try {
      return new URL(urlStr).hostname.replace(/^www\./, '');
    } catch {
      return 'web';
    }
  })();

  const finalMediaUrl = downloadMedia ? (downloaded?.mediaUrl || '') : (imageUrl || '');

  return {
    title: title || domain,
    description: description || `Wrapped reference from ${siteName || domain}`,
    mediaUrl: finalMediaUrl,
    localFile: downloaded?.filename || '',
    mediaType: downloaded?.mediaType || (finalMediaUrl ? 'image' : 'social'),
    themeColor,
    social: {
      platform,
      siteName: siteName || domain,
      authorName: siteName || domain,
      text: description,
      videoUrl,
    },
  };
}

async function ingestUrl(rawUrl, options = {}) {
  const { downloadMedia = true } = options;
  let urlStr = rawUrl.trim();
  if (!/^https?:\/\//i.test(urlStr)) {
    urlStr = 'https://' + urlStr;
  }

  const check = await validatePublicUrl(urlStr);
  if (!check.valid) {
    throw new Error(`Blocked URL (${check.reason})`);
  }

  const platform = detectPlatform(urlStr);
  let result = null;

  if (platform === 'x') {
    result = await scrapeXPost(urlStr, { downloadMedia });
  } else if (platform === 'youtube') {
    result = await scrapeYouTube(urlStr, { downloadMedia });
  }

  if (!result) {
    result = await scrapeGenericUrl(urlStr, platform, { downloadMedia });
  }

  return {
    sourceUrl: urlStr,
    platform,
    ...result,
  };
}

module.exports = {
  ingestUrl,
  detectPlatform,
  downloadMediaLocally,
};
