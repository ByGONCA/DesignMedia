const dns = require('dns').promises;
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR, atomicWriteJson } = require('../store');
const { normalizeSvgHash, getVisualAssetSignature, recordAlternateSource } = require('./visualDedup');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
]);

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80') || lower.startsWith('ff')) return true;
    if (lower.startsWith('64:ff9b:')) return true;
    if (lower.startsWith('::') && net.isIPv4(lower.slice(2))) {
      return isPrivateOrReservedIp(lower.slice(2));
    }
    return false;
  }
  return true;
}

async function validatePublicUrl(rawUrl, { resolveDns = true } = {}) {
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'Invalid URL' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { valid: false, reason: 'Unsupported protocol' };
  }
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { valid: false, reason: 'Blocked local hostname' };
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { valid: false, reason: 'Blocked private IP' };
    }
    return { valid: true, url: u, resolvedIp: host, family: net.isIPv6(host) ? 6 : 4 };
  }
  if (resolveDns) {
    try {
      const records = await dns.lookup(host, { all: true });
      if (!records || records.length === 0) {
        return { valid: false, reason: 'DNS resolution failed' };
      }
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          return { valid: false, reason: 'DNS resolved to private IP' };
        }
      }
      return {
        valid: true,
        url: u,
        resolvedIp: records[0].address,
        family: records[0].family || (net.isIPv6(records[0].address) ? 6 : 4),
      };
    } catch {
      return { valid: false, reason: 'DNS lookup failed' };
    }
  }
  return { valid: true, url: u };
}

class DomainLimiter {
  constructor({ maxConcurrentPerHost = 2, minDelayMs = 150 } = {}) {
    this.maxConcurrentPerHost = maxConcurrentPerHost;
    this.minDelayMs = minDelayMs;
    this.hosts = new Map();
  }

  _getState(host) {
    if (!this.hosts.has(host)) {
      this.hosts.set(host, { active: 0, lastAt: 0, queue: [] });
    }
    return this.hosts.get(host);
  }

  async schedule(urlStr, fn, signal = null) {
    let host = 'default';
    try {
      host = new URL(urlStr).hostname.toLowerCase();
    } catch {
      // keep default
    }
    const state = this._getState(host);

    if (state.active >= this.maxConcurrentPerHost) {
      await new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(new Error('Aborted'));
        const entry = {
          aborted: false,
          wake: () => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          },
        };
        const onAbort = () => {
          entry.aborted = true;
          const idx = state.queue.indexOf(entry);
          if (idx !== -1) state.queue.splice(idx, 1);
          reject(new Error('Aborted'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        state.queue.push(entry);
      });
    }

    state.active += 1;
    try {
      const elapsed = Date.now() - state.lastAt;
      if (elapsed < this.minDelayMs) {
        await new Promise((r) => setTimeout(r, this.minDelayMs - elapsed));
      }
      state.lastAt = Date.now();
      return await fn();
    } finally {
      state.active -= 1;
      while (state.queue.length > 0) {
        const next = state.queue.shift();
        if (next && !next.aborted) {
          next.wake();
          break;
        }
      }
    }
  }
}

const defaultDomainLimiter = new DomainLimiter();

function pinnedHttpRequest(urlObj, check, { method = 'GET', headers = {}, timeoutMs = 10000, maxBytes = 50 * 1024 * 1024, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Request aborted'));
    const isHttps = urlObj.protocol === 'https:';
    const transport = isHttps ? https : http;
    const pinnedLookup = check.resolvedIp
      ? (_hostname, opts, cb) => {
          if (typeof opts === 'function') {
            return opts(null, check.resolvedIp, check.family);
          }
          if (opts && opts.all) {
            return cb(null, [{ address: check.resolvedIp, family: check.family }]);
          }
          return cb(null, check.resolvedIp, check.family);
        }
      : undefined;

    const reqOpts = {
      protocol: urlObj.protocol,
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: `${urlObj.pathname}${urlObj.search}`,
      method,
      headers: {
        'User-Agent': USER_AGENT,
        ...headers,
      },
      lookup: pinnedLookup,
      ...(isHttps && !net.isIP(urlObj.hostname) ? { servername: urlObj.hostname } : {}),
    };

    let settled = false;
    const req = transport.request(reqOpts, (res) => {
      const status = res.statusCode || 0;
      const rawHeaders = res.headers || {};
      const headerWrapper = {
        get(name) {
          const val = rawHeaders[String(name).toLowerCase()];
          return Array.isArray(val) ? val.join(', ') : val ?? null;
        },
      };

      const readBody = () =>
        new Promise((resBody, rejBody) => {
          const chunks = [];
          let totalBytes = 0;
          let bodyDone = false;
          const finishBody = (err, buf) => {
            if (bodyDone) return;
            bodyDone = true;
            clearTimeout(bodyTimer);
            signal?.removeEventListener('abort', onBodyAbort);
            if (err) rejBody(err);
            else resBody(buf);
          };
          const bodyTimer = setTimeout(() => {
            const err = new Error('Response body timeout');
            res.destroy(err);
            finishBody(err);
          }, timeoutMs);
          const onBodyAbort = () => {
            const err = new Error('Request aborted');
            res.destroy(err);
            finishBody(err);
          };
          if (signal?.aborted) {
            onBodyAbort();
            return;
          }
          signal?.addEventListener('abort', onBodyAbort, { once: true });
          res.on('data', (c) => {
            totalBytes += c.length;
            if (totalBytes > maxBytes) {
              const err = new Error(`Response exceeded maxBytes (${maxBytes})`);
              res.destroy(err);
              return finishBody(err);
            }
            chunks.push(c);
          });
          res.on('end', () => finishBody(null, Buffer.concat(chunks)));
          res.on('error', (err) => finishBody(err));
        });

      let bodyPromise = null;
      const getBuf = () => {
        if (!bodyPromise) bodyPromise = readBody();
        return bodyPromise;
      };

      if (!settled) {
        settled = true;
        cleanup();
        resolve({
          status,
          ok: status >= 200 && status < 300,
          headers: headerWrapper,
          async arrayBuffer() {
            const buf = await getBuf();
            return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
          },
          async text() {
            const buf = await getBuf();
            return buf.toString('utf8');
          },
          async json() {
            const buf = await getBuf();
            return JSON.parse(buf.toString('utf8'));
          },
        });
      }
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        req.destroy(new Error('Request timeout'));
        reject(new Error('Request timeout'));
      }
    }, timeoutMs);

    const onAbort = () => {
      if (!settled) {
        settled = true;
        cleanup();
        req.destroy(new Error('Request aborted'));
        reject(new Error('Request aborted'));
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }

    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    });

    req.end();
  });
}

async function safeFetch(urlStr, options = {}) {
  const {
    timeoutMs = 10000,
    maxRedirects = 5,
    maxBytes = 50 * 1024 * 1024,
    headers = {},
    signal = null,
    limiter = defaultDomainLimiter,
    resolveDns = true,
  } = options;

  let currentUrl = urlStr;
  for (let i = 0; i <= maxRedirects; i++) {
    if (signal?.aborted) throw new Error('Request aborted');
    const check = await validatePublicUrl(currentUrl, { resolveDns });
    if (!check.valid) {
      throw new Error(`SSRF blocked (${check.reason}): ${currentUrl}`);
    }

    const res = await limiter.schedule(
      currentUrl,
      async () => {
        if (check.resolvedIp) {
          return await pinnedHttpRequest(check.url, check, {
            method: options.method || 'GET',
            headers,
            timeoutMs,
            maxBytes,
            signal,
          });
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const onParentAbort = () => controller.abort();
        signal?.addEventListener('abort', onParentAbort, { once: true });
        try {
          return await fetch(currentUrl, {
            method: options.method || 'GET',
            headers: {
              'User-Agent': USER_AGENT,
              ...headers,
            },
            redirect: 'manual',
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onParentAbort);
        }
      },
      signal
    );

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return { response: res, finalUrl: currentUrl };
      // Drain body to avoid socket leaks
      try {
        await res.arrayBuffer();
      } catch {
        // ignore
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    return { response: res, finalUrl: currentUrl };
  }
  throw new Error('Too many redirects');
}

async function fetchHtml(urlStr, options = {}) {
  try {
    const { response, finalUrl } = await safeFetch(urlStr, {
      timeoutMs: options.timeoutMs || 8000,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...options.headers,
      },
      signal: options.signal,
    });
    if (!response.ok) return { html: '', finalUrl, contentType: '' };
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('html') && !contentType.includes('xml') && !contentType.includes('text/')) {
      return { html: '', finalUrl, contentType };
    }
    const maxBytes = options.maxBytes || 2 * 1024 * 1024;
    const buf = await response.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      return { html: Buffer.from(buf.slice(0, maxBytes)).toString('utf8'), finalUrl, contentType };
    }
    return { html: Buffer.from(buf).toString('utf8'), finalUrl, contentType };
  } catch {
    return { html: '', finalUrl: urlStr, contentType: '' };
  }
}

async function fetchJson(urlStr, options = {}) {
  try {
    const { response } = await safeFetch(urlStr, {
      timeoutMs: options.timeoutMs || 7000,
      headers: {
        Accept: 'application/json,text/plain,*/*',
        ...options.headers,
      },
      signal: options.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function normalizeUrl(rawUrl, { stripAllQuery = false } = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  if (rawUrl.startsWith('data:')) return rawUrl;
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    if (stripAllQuery) {
      u.search = '';
    } else {
      for (const key of [...u.searchParams.keys()]) {
        if (TRACKING_PARAMS.has(key.toLowerCase())) {
          u.searchParams.delete(key);
        }
      }
    }
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.replace(/\/+$/, '');
    }
    return u.toString();
  } catch {
    return rawUrl.trim();
  }
}

function resolveUrl(src, baseUrl) {
  if (!src || typeof src !== 'string') return '';
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith('javascript:') || trimmed.startsWith('mailto:') || trimmed.startsWith('#')) {
    return '';
  }
  if (trimmed.startsWith('data:')) return trimmed;
  try {
    let resolved = new URL(trimmed, baseUrl).toString();
    // Unwrap nested proxy paths like https://21st.dev/community/components/s/format=webp/https://cdn.21st.dev/...
    const nested = resolved.match(/\/(?:community\/components\/s|cdn-cgi\/image)\/[^/]*\/(https?:\/\/.+)$/i);
    if (nested?.[1]) resolved = nested[1];
    return resolved;
  } catch {
    return '';
  }
}

function hashContent(input) {
  return crypto.createHash('sha1').update(String(input || '')).digest('hex').slice(0, 16);
}

function getCanonicalMediaKey(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  if (rawUrl.startsWith('data:')) return rawUrl;
  try {
    const u = new URL(rawUrl);
    if (u.pathname === '/_next/image' || u.pathname === '/_vercel/image') {
      const inner = u.searchParams.get('url');
      if (inner) {
        const resolvedInner = inner.startsWith('http') ? inner : new URL(inner, u.origin).toString();
        return normalizeUrl(resolvedInner);
      }
    }
    return normalizeUrl(rawUrl);
  } catch {
    return normalizeUrl(rawUrl);
  }
}

function getMediaQualityScore(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return 0;
  if (rawUrl.startsWith('data:')) return 10;
  try {
    const u = new URL(rawUrl);
    if (u.pathname === '/_next/image' || u.pathname === '/_vercel/image') {
      const w = parseInt(u.searchParams.get('w') || '0', 10);
      const q = parseInt(u.searchParams.get('q') || '75', 10);
      return w * 100 + q;
    }
    const wParam = parseInt(u.searchParams.get('w') || u.searchParams.get('width') || '0', 10);
    return 1000000 + wParam;
  } catch {
    return 1000000;
  }
}

class ResourceDeduplicator {
  constructor() {
    this.seenMediaUrls = new Set();
    this.byCanonicalKey = new Map();
    this.byVisualSig = new Map();
    this.bySvgHash = new Map();
    this.seenContentHashes = new Set();
    this.seenTitleSource = new Set();
  }

  has(item) {
    if (!item) return true;
    if (item.mediaUrl) {
      if (item.mediaUrl.startsWith('data:')) {
        const dHash = hashContent(item.mediaUrl);
        if (this.seenContentHashes.has(dHash)) return true;
        if (item.mediaUrl.startsWith('data:image/svg+xml')) {
          const svgHash = normalizeSvgHash(item.mediaUrl);
          if (svgHash && this.bySvgHash.has(svgHash)) {
            recordAlternateSource(this.bySvgHash.get(svgHash), item);
            return true;
          }
        }
      } else {
        const norm = normalizeUrl(item.mediaUrl);
        if (this.seenMediaUrls.has(norm)) return true;

        const canonical = getCanonicalMediaKey(item.mediaUrl);
        const existing = this.byCanonicalKey.get(canonical);
        if (existing) {
          if (getMediaQualityScore(item.mediaUrl) > getMediaQualityScore(existing.mediaUrl)) {
            const prevSnapshot = {
              sourceUrl: existing.sourceUrl,
              mediaUrl: existing.mediaUrl,
              siteName: existing.siteName,
              sourceLibrary: existing.sourceLibrary,
            };
            existing.mediaUrl = item.mediaUrl;
            if (item.dimensions) existing.dimensions = item.dimensions;
            recordAlternateSource(existing, prevSnapshot);
          } else {
            recordAlternateSource(existing, item);
          }
          this.seenMediaUrls.add(norm);
          return true;
        }

        const visSig = getVisualAssetSignature(item);
        if (visSig && this.byVisualSig.has(visSig)) {
          const visExisting = this.byVisualSig.get(visSig);
          recordAlternateSource(visExisting, item);
          this.seenMediaUrls.add(norm);
          return true;
        }
      }
    }
    if (item.contentHash && this.seenContentHashes.has(item.contentHash)) {
      return true;
    }
    if (item.title && item.sourceUrl) {
      const key = `${normalizeUrl(item.sourceUrl, { stripAllQuery: true })}::${item.title.trim().toLowerCase()}`;
      if (this.seenTitleSource.has(key) && !(item.extractionMethod || '').startsWith('adapter')) return true;
    }
    return false;
  }

  add(item) {
    if (!item) return;
    if (item.mediaUrl) {
      if (item.mediaUrl.startsWith('data:')) {
        this.seenContentHashes.add(hashContent(item.mediaUrl));
        if (item.mediaUrl.startsWith('data:image/svg+xml')) {
          const svgHash = normalizeSvgHash(item.mediaUrl);
          if (svgHash && !this.bySvgHash.has(svgHash)) {
            this.bySvgHash.set(svgHash, item);
          }
        }
      } else {
        this.seenMediaUrls.add(normalizeUrl(item.mediaUrl));
        const canonical = getCanonicalMediaKey(item.mediaUrl);
        if (!this.byCanonicalKey.has(canonical)) {
          this.byCanonicalKey.set(canonical, item);
        }
        const visSig = getVisualAssetSignature(item);
        if (visSig && !this.byVisualSig.has(visSig)) {
          this.byVisualSig.set(visSig, item);
        }
      }
    }
    if (item.contentHash) {
      this.seenContentHashes.add(item.contentHash);
    }
    if (item.title && item.sourceUrl) {
      const key = `${normalizeUrl(item.sourceUrl, { stripAllQuery: true })}::${item.title.trim().toLowerCase()}`;
      this.seenTitleSource.add(key);
    }
  }
}

const PROGRESS_PATH = path.join(DATA_DIR, 'crawl-progress.json');

function saveCrawlProgress(progress) {
  try {
    atomicWriteJson(PROGRESS_PATH, progress).catch(() => {});
  } catch {
    // ignore
  }
}

function loadCrawlProgress() {
  try {
    if (fs.existsSync(PROGRESS_PATH)) {
      return JSON.parse(fs.readFileSync(PROGRESS_PATH, 'utf8'));
    }
  } catch {
    // ignore
  }
  return {};
}

const GH_IGNORE_HOST_RE =
  /(?:^|\.)(github\.com|githubusercontent\.com|githubassets\.com|shields\.io|badgen\.net|codecov\.io|coveralls\.io|travis-ci\.org|circleci\.com|npmjs\.com|yarnpkg\.com|pypi\.org|crates\.io|twitter\.com|x\.com|discord\.gg|discord\.com|youtube\.com|youtu\.be|opencollective\.com|buymeacoffee\.com|ko-fi\.com|patreon\.com|linkedin\.com|t\.me|slack\.com)$/i;

/**
 * Given a GitHub repository URL (e.g. https://github.com/owner/repo),
 * resolves its official live website / docs URL from the repo description (`homepage`)
 * or README.md. Falls back to the original GitHub URL if no live site exists.
 */
async function resolveGitHubHomepage(rawUrl, signal) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { resolvedUrl: rawUrl, isGitHub: false };
  }
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host !== 'github.com') {
    return { resolvedUrl: rawUrl, isGitHub: false };
  }

  const segs = parsed.pathname.split('/').filter(Boolean);
  if (segs.length < 2) {
    return { resolvedUrl: rawUrl, isGitHub: true };
  }
  const owner = segs[0];
  const repo = segs[1].replace(/\.git$/i, '');

  const isCandidateWebsite = async (candidate) => {
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      const h = u.hostname.replace(/^www\./, '').toLowerCase();
      if (GH_IGNORE_HOST_RE.test(h)) return false;
      if (/\.(png|jpe?g|gif|svg|webp|mp4|webm|pdf|zip)$/i.test(u.pathname)) return false;
      const check = await validatePublicUrl(u.toString());
      return check.valid;
    } catch {
      return false;
    }
  };

  let description = '';
  let repoName = repo;

  try {
    const apiRes = await fetchJson(`https://api.github.com/repos/${owner}/${repo}`, {
      signal,
      timeoutMs: 7000,
    });
    if (apiRes && typeof apiRes === 'object') {
      description = String(apiRes.description || '').trim();
      repoName = String(apiRes.name || repo);
      if (apiRes.homepage && typeof apiRes.homepage === 'string') {
        let hp = apiRes.homepage.trim();
        if (hp && !/^https?:\/\//i.test(hp)) hp = `https://${hp}`;
        if (await isCandidateWebsite(hp)) {
          return { resolvedUrl: hp, isGitHub: true, resolvedFrom: 'github-homepage', repoName, description };
        }
      }
      // Also check URLs embedded directly in repo description
      const descUrls = description.match(/https?:\/\/[^\s)>"']+/gi) || [];
      for (const du of descUrls) {
        if (await isCandidateWebsite(du)) {
          return { resolvedUrl: du, isGitHub: true, resolvedFrom: 'github-description', repoName, description };
        }
      }
    }
  } catch {
    // fallback to README below
  }

  // Fallback: inspect README.md for official website / docs / demo links
  try {
    const { html: readme } = await fetchHtml(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md`, {
      signal,
      timeoutMs: 7000,
    });
    if (readme) {
      const head = readme.slice(0, 7000);
      const candidates = [];
      const mdLinkRe = /\[([^\]]{1,60})\]\((https?:\/\/[^\s)]+)\)/gi;
      let m;
      while ((m = mdLinkRe.exec(head)) !== null) {
        const label = m[1].toLowerCase();
        const url = m[2];
        let score = 0;
        if (/\b(website|homepage|docs|documentation|demo|live|preview|visit|site|app)\b/.test(label)) score += 10;
        if (url.toLowerCase().includes(repo.toLowerCase().replace(/[-_]/g, ''))) score += 6;
        if (url.toLowerCase().includes(repo.toLowerCase())) score += 5;
        candidates.push({ url, score });
      }
      const hrefRe = /href=["'](https?:\/\/[^"']+)["']/gi;
      while ((m = hrefRe.exec(head)) !== null) {
        const url = m[1];
        const score = url.toLowerCase().includes(repo.toLowerCase()) ? 5 : 1;
        candidates.push({ url, score });
      }
      const bareRe = /https?:\/\/[^\s)>"'`]+/gi;
      while ((m = bareRe.exec(head)) !== null) {
        const url = m[0];
        const score = url.toLowerCase().includes(repo.toLowerCase()) ? 4 : 0;
        candidates.push({ url, score });
      }
      candidates.sort((a, b) => b.score - a.score);
      const seen = new Set();
      for (const c of candidates) {
        const clean = c.url.replace(/[.,;:!?]+$/, '');
        if (seen.has(clean)) continue;
        seen.add(clean);
        if (await isCandidateWebsite(clean)) {
          return { resolvedUrl: clean, isGitHub: true, resolvedFrom: 'github-readme', repoName, description };
        }
      }
    }
  } catch {
    // ignore
  }

  return { resolvedUrl: rawUrl, isGitHub: true, resolvedFrom: 'github-fallback', repoName, description };
}

module.exports = {
  USER_AGENT,
  isPrivateOrReservedIp,
  validatePublicUrl,
  DomainLimiter,
  defaultDomainLimiter,
  safeFetch,
  fetchHtml,
  fetchJson,
  normalizeUrl,
  getCanonicalMediaKey,
  getMediaQualityScore,
  resolveUrl,
  hashContent,
  ResourceDeduplicator,
  saveCrawlProgress,
  loadCrawlProgress,
  resolveGitHubHomepage,
};
