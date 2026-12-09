#!/usr/bin/env node
/**
 * Fast t.co / short-link resolver (<500ms)
 * Usage: node bin/resolve-link.js <url1> [url2] ...
 */
const https = require('https');
const http = require('http');

function resolveUrl(url) {
  return new Promise((resolve) => {
    const mod = url.startsWith('https') ? https : http;
    const req = mod.get(url, { headers: { 'User-Agent': 'curl/8.0' }, timeout: 4000 }, (res) => {
      if (res.headers.location) {
        res.resume();
        return resolve(res.headers.location);
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        const meta = body.match(/url=(https?:\/\/[^"'\s>]+)/i);
        const js = body.match(/location\.replace\(["'](https?:\/\/[^"']+)["']\)/i);
        resolve(meta?.[1] || js?.[1] || url);
      });
    });
    req.on('error', () => resolve(url));
    req.on('timeout', () => {
      req.destroy();
      resolve(url);
    });
  });
}

(async () => {
  for (const u of process.argv.slice(2)) {
    const finalUrl = await resolveUrl(u);
    console.log(`${u} -> ${finalUrl}`);
  }
})();
