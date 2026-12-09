const https = require('https');
const cheerio = require('cheerio');
const store = require('../server/store');

function getHtml(url, depth = 0) {
  if (depth > 3) return Promise.resolve('');
  return new Promise((resolve) => {
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }, timeout: 4500 },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = res.headers.location.startsWith('http')
            ? res.headers.location
            : new URL(res.headers.location, url).toString();
          return resolve(getHtml(next, depth + 1));
        }
        if (res.statusCode !== 200) {
          res.resume();
          return resolve('');
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve(body));
      }
    );
    req.on('error', () => resolve(''));
    req.on('timeout', () => {
      req.destroy();
      resolve('');
    });
  });
}

(async () => {
  const db = store.readDb();
  let idx = 0;
  let ok = 0;
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      while (idx < db.sites.length) {
        const s = db.sites[idx++];
        if (s.ogImage) {
          ok++;
          continue;
        }
        const html = await getHtml(s.url);
        if (!html) continue;
        const $ = cheerio.load(html);
        const raw =
          $('meta[property="og:image"]').attr('content') ||
          $('meta[property="og:image:secure_url"]').attr('content') ||
          $('meta[name="twitter:image"]').attr('content') ||
          $('meta[name="twitter:image:src"]').attr('content') ||
          '';
        if (raw) {
          try {
            s.ogImage = raw.startsWith('http') ? raw : new URL(raw, s.url).toString();
            ok++;
          } catch {
            // ignore
          }
        }
      }
    })
  );
  store.writeDb(db);
  setTimeout(() => console.log(`Sites with OG Banner: ${ok} / ${db.sites.length}`), 150);
})();
