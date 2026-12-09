const cheerio = require('cheerio');
const { fetchHtml, fetchJson, resolveUrl, hashContent } = require('./utils');
const { evaluateVisualContext, inferCategoryAndSubcategory } = require('./contextFilter');

const adapters = [
  {
    name: 'svgl',
    match: (site, url) => /svgl\.app/i.test(`${site?.url || ''} ${url || ''}`),
    async extract({ site, signal, deduplicator, config = {}, coverage = null }) {
      const data = await fetchJson('https://api.svgl.app', { signal, timeoutMs: 10000 });
      if (!Array.isArray(data)) return [];
      const maxTotal = config.maxResourcesPerSite || 250;
      const maxPerCat = config.maxResourcesPerCategory || 60;

      // Group by category for balanced coverage across all 41 SVGL categories
      const byCat = new Map();
      for (const entry of data) {
        const cat = String(entry.category || 'General');
        coverage?.discoveredCategories?.add(cat);
        if (!byCat.has(cat)) byCat.set(cat, []);
        byCat.get(cat).push(entry);
      }

      const items = [];
      const catCounts = new Map();
      let added = true;
      while (items.length < maxTotal && added) {
        added = false;
        for (const [cat, list] of byCat.entries()) {
          if (items.length >= maxTotal) break;
          if ((catCounts.get(cat) || 0) >= maxPerCat) continue;
          const entry = list.shift();
          if (!entry) continue;
          added = true;

          const route = typeof entry.route === 'string' ? entry.route : entry.route?.dark || entry.route?.light || '';
          const mediaUrl = resolveUrl(route, 'https://svgl.app');
          if (!mediaUrl) continue;

          const item = {
            id: `disc-svgl-${entry.id || hashContent(mediaUrl).slice(0, 8)}`,
            title: (entry.title || 'SVG Logo').slice(0, 80),
            description: `${cat} SVG logo on SVGL`,
            sourceUrl: entry.url || 'https://svgl.app',
            platform: 'web',
            siteId: site.id,
            siteName: site.name,
            sourceLibrary: site.name,
            category: 'Illustration',
            subcategory: cat,
            tags: ['svg', 'logo', 'svgl', cat.toLowerCase()],
            palette: [],
            mediaUrl,
            mediaType: 'image',
            extractionMethod: 'adapter:svgl',
            isDiscover: true,
          };
          if (!deduplicator.has(item)) {
            deduplicator.add(item);
            items.push(item);
            catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
            coverage?.recordExtracted?.(item);
          }
        }
      }
      return items;
    },
  },
  {
    name: 'godly',
    match: (site, url) => /godly\.website/i.test(`${site?.url || ''} ${url || ''}`),
    async extract({ site, signal, deduplicator }) {
      const { html } = await fetchHtml('https://godly.website', { signal });
      if (!html) return [];
      const $ = cheerio.load(html);
      const items = [];
      $('a[href*="/website/"]').each((_i, el) => {
        if (items.length >= 48) return false;
        const $el = $(el);
        const href = resolveUrl($el.attr('href'), 'https://godly.website');
        const $vid = $el.find('video').first();
        const vidSrc = $vid.attr('src') || $vid.find('source').first().attr('src') || '';
        const rawMedia = vidSrc || $el.find('img').attr('src') || $el.find('img').attr('data-src') || '';
        const mediaUrl = resolveUrl(rawMedia, 'https://godly.website');
        const title = $el.find('img').attr('alt')?.trim() || $el.text().trim() || 'Godly Website';
        if (!mediaUrl || !href) return;

        const isVideo = /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(mediaUrl);
        const isGif = /\.gif(\?.*)?$/i.test(mediaUrl);
        const evalRes = evaluateVisualContext({
          mediaUrl,
          title,
          mediaType: isVideo ? 'video' : 'image',
          inMain: true,
          inCardOrGrid: true,
          site,
        });
        if (!evalRes.accepted) return;

        const item = {
          id: `disc-godly-${items.length}-${hashContent(href).slice(0, 6)}`,
          title: title.slice(0, 80),
          description: 'Curated web inspiration on Godly',
          sourceUrl: href,
          platform: 'web',
          siteId: site?.id,
          siteName: site?.name || 'Godly',
          sourceLibrary: 'Godly',
          category: isVideo || isGif ? 'Launch video' : 'Landing page',
          subcategory: 'Website Inspiration',
          tags: ['godly', 'landing-page', 'web-design'],
          palette: [],
          mediaUrl,
          mediaType: isVideo ? 'video' : 'image',
          extractionMethod: 'adapter:godly',
          isDiscover: true,
        };
        if (!deduplicator.has(item)) {
          deduplicator.add(item);
          items.push(item);
        }
      });
      return items;
    },
  },
  {
    name: 'onepagelove',
    match: (site, url) => /onepagelove\.com/i.test(`${site?.url || ''} ${url || ''}`),
    async extract({ site, signal, deduplicator }) {
      const { html } = await fetchHtml('https://onepagelove.com/inspiration', { signal });
      if (!html) return [];
      const $ = cheerio.load(html);
      const items = [];
      $('article, .thumb, a[href*="onepagelove.com/"]').each((_i, el) => {
        if (items.length >= 40) return false;
        const $el = $(el);
        const $img = $el.find('img').first();
        const mediaUrl = resolveUrl($img.attr('data-src') || $img.attr('src') || '', 'https://onepagelove.com');
        const title = $img.attr('alt')?.trim() || $el.find('h2, h3').first().text().trim() || 'Landing Page';
        const link = $el.is('a') ? $el.attr('href') : $el.find('a').first().attr('href') || 'https://onepagelove.com';
        const sourceUrl = resolveUrl(link, 'https://onepagelove.com');
        if (!mediaUrl || !sourceUrl) return;

        const evalRes = evaluateVisualContext({
          mediaUrl,
          title,
          mediaType: 'image',
          inMain: true,
          inCardOrGrid: true,
          site,
        });
        if (!evalRes.accepted) return;

        const item = {
          id: `disc-opl-${items.length}-${hashContent(mediaUrl).slice(0, 6)}`,
          title: title.slice(0, 80),
          description: 'Landing page inspiration on One Page Love',
          sourceUrl,
          platform: 'web',
          siteId: site?.id,
          siteName: site?.name || 'One Page Love',
          sourceLibrary: 'One Page Love',
          category: 'Landing page',
          subcategory: 'Landing Page',
          tags: ['landing-page', 'onepagelove'],
          palette: [],
          mediaUrl,
          mediaType: 'image',
          extractionMethod: 'adapter:onepagelove',
          isDiscover: true,
        };
        if (!deduplicator.has(item)) {
          deduplicator.add(item);
          items.push(item);
        }
      });
      return items;
    },
  },
  {
    name: 'lapaninja',
    match: (site, url) => /lapa\.ninja/i.test(`${site?.url || ''} ${url || ''}`),
    async extract({ site, signal, deduplicator }) {
      const { html } = await fetchHtml('https://www.lapa.ninja/', { signal });
      if (!html) return [];
      const $ = cheerio.load(html);
      const items = [];
      $('a[href*="/post/"]').each((_i, el) => {
        if (items.length >= 40) return false;
        const $el = $(el);
        const $img = $el.find('img').first();
        const mediaUrl = resolveUrl($img.attr('data-src') || $img.attr('src') || '', 'https://www.lapa.ninja');
        const title = $img.attr('alt')?.trim() || $el.text().trim() || 'Lapa Ninja Landing';
        const sourceUrl = resolveUrl($el.attr('href') || '', 'https://www.lapa.ninja');
        if (!mediaUrl || !sourceUrl) return;

        const evalRes = evaluateVisualContext({
          mediaUrl,
          title,
          mediaType: 'image',
          inMain: true,
          inCardOrGrid: true,
          site,
        });
        if (!evalRes.accepted) return;

        const item = {
          id: `disc-lapa-${items.length}-${hashContent(mediaUrl).slice(0, 6)}`,
          title: title.slice(0, 80),
          description: 'Curated landing page on Lapa Ninja',
          sourceUrl,
          platform: 'web',
          siteId: site?.id,
          siteName: site?.name || 'Lapa Ninja',
          sourceLibrary: 'Lapa Ninja',
          category: 'Landing page',
          subcategory: 'Landing Page',
          tags: ['landing-page', 'lapa-ninja'],
          palette: [],
          mediaUrl,
          mediaType: 'image',
          extractionMethod: 'adapter:lapaninja',
          isDiscover: true,
        };
        if (!deduplicator.has(item)) {
          deduplicator.add(item);
          items.push(item);
        }
      });
      return items;
    },
  },
  {
    name: 'iconify',
    match: (site, url) =>
      /(?:iconify\.design|lucide\.dev|tabler\.io\/icons|phosphoricons\.com|heroicons\.com|iconoir\.com)/i.test(
        `${site?.url || ''} ${url || ''}`
      ),
    async extract({ site, signal, deduplicator, config = {}, coverage = null }) {
      const target = `${site?.url || ''}`.toLowerCase();
      let prefixes = ['lucide', 'tabler', 'ph', 'heroicons', 'solar', 'line-md'];
      if (target.includes('lucide.dev')) prefixes = ['lucide'];
      else if (target.includes('tabler.io')) prefixes = ['tabler'];
      else if (target.includes('phosphoricons.com')) prefixes = ['ph'];
      else if (target.includes('heroicons.com')) prefixes = ['heroicons'];
      else if (target.includes('iconoir.com')) prefixes = ['iconoir'];

      const maxTotal = Math.min(config.maxResourcesPerSite || 200, 120);
      const perPrefixLimit = Math.max(12, Math.floor(maxTotal / prefixes.length));
      const collectionsMeta = (await fetchJson('https://api.iconify.design/collections', { signal, timeoutMs: 8000 })) || {};
      const items = [];

      for (const prefix of prefixes) {
        if (signal?.aborted || items.length >= maxTotal) break;
        const col = await fetchJson(`https://api.iconify.design/collection?prefix=${prefix}`, { signal, timeoutMs: 8000 });
        if (!col) continue;

        const meta = collectionsMeta[prefix] || {};
        const license = meta.license?.spdx || meta.license?.title || '';
        const setName = meta.name || prefix;
        coverage?.discoveredCategories?.add('Icon');

        // Collect icon names across categories or uncategorized list
        const iconEntries = [];
        if (col.categories && typeof col.categories === 'object') {
          for (const [catName, names] of Object.entries(col.categories)) {
            coverage?.discoveredCategories?.add(catName);
            for (const n of Array.isArray(names) ? names.slice(0, 8) : []) {
              iconEntries.push({ name: n, cat: catName });
            }
          }
        }
        if (Array.isArray(col.uncategorized)) {
          for (const n of col.uncategorized.slice(0, perPrefixLimit)) {
            iconEntries.push({ name: n, cat: 'Icon' });
          }
        }

        let countForPrefix = 0;
        for (const { name, cat } of iconEntries) {
          if (items.length >= maxTotal || countForPrefix >= perPrefixLimit) break;
          const mediaUrl = `https://api.iconify.design/${prefix}/${encodeURIComponent(name)}.svg?color=%23e4e4e7&height=96`;
          const cleanTitle = name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
          const item = {
            id: `disc-ico-${prefix}-${hashContent(mediaUrl).slice(0, 8)}`,
            title: cleanTitle.slice(0, 80),
            description: `${setName} SVG icon${license ? ` (${license})` : ''}`,
            sourceUrl: site.url,
            platform: 'web',
            siteId: site.id,
            siteName: site.name,
            sourceLibrary: setName,
            category: 'Illustration',
            subcategory: cat === 'Icon' ? 'Icon' : `Icon • ${cat}`,
            license,
            tags: ['icon', 'svg', prefix, cat.toLowerCase()].filter(Boolean),
            palette: [],
            mediaUrl,
            mediaType: 'image',
            dimensions: { width: 96, height: 96 },
            extractionMethod: 'adapter:iconify',
            isDiscover: true,
          };
          if (!deduplicator.has(item)) {
            deduplicator.add(item);
            items.push(item);
            countForPrefix++;
            coverage?.recordExtracted?.(item);
          }
        }
      }
      return items;
    },
  },
];

async function enrichWithShadcnRegistry({ origin, site, existingItems, signal, deduplicator }) {
  const candidates = ['/r/registry.json', '/registry.json', '/r/index.json'];
  for (const p of candidates) {
    const json = await fetchJson(`${origin}${p}`, { signal });
    if (!json) continue;
    const list = Array.isArray(json) ? json : Array.isArray(json.items) ? json.items : [];
    if (list.length === 0) continue;

    const results = [];
    for (const comp of list) {
      if (results.length >= 25) break;
      const name = comp.name || comp.title;
      if (!name || name === 'index' || name === 'ui') continue;
      const cleanTitle = (comp.title || name).replace(/[-_]+/g, ' ');

      // Only use genuine component-specific media (from registry item or matched extracted preview),
      // NEVER reuse the site's generic OG banner!
      const directMedia = comp.preview || comp.image || comp.video || comp.mediaUrl || '';
      const slugNorm = String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
      const matchedExisting = existingItems.find((it) => {
        const t = `${it.title || ''} ${it.sourceUrl || ''}`.toLowerCase().replace(/[^a-z0-9]/g, '');
        return slugNorm.length >= 3 && t.includes(slugNorm);
      });

      const mediaUrl = directMedia ? resolveUrl(directMedia, origin) : matchedExisting?.mediaUrl || '';
      if (!mediaUrl) continue;

      const isVideo = /\.(mp4|webm|mov)(\?.*)?$/i.test(mediaUrl);
      const cliCmd = origin.includes('ui.shadcn.com')
        ? `npx shadcn@latest add ${name}`
        : `npx shadcn@latest add ${origin}/r/${name}.json`;

      const { category, subcategory } = inferCategoryAndSubcategory(
        `${cleanTitle} ${comp.description || ''}`,
        site.category || 'UI component',
        isVideo ? 'video' : 'image'
      );

      const item = {
        id: `disc-reg-${site.id}-${name}`,
        title: cleanTitle,
        description: comp.description || `${site.name} component`,
        sourceUrl: matchedExisting?.sourceUrl || `${origin}/docs/components/${name}`,
        cliCommand: cliCmd,
        platform: 'web',
        siteId: site.id,
        siteName: site.name,
        sourceLibrary: site.name,
        category,
        subcategory: subcategory || 'Registry Component',
        tags: ['shadcn', 'cli', site.name.toLowerCase().replace(/\W+/g, '-')],
        palette: [],
        mediaUrl,
        mediaType: isVideo ? 'video' : 'image',
        extractionMethod: 'adapter:shadcn-registry',
        isDiscover: true,
      };

      if (!deduplicator.has(item)) {
        deduplicator.add(item);
        results.push(item);
      }
    }
    if (results.length > 0) return results;
  }
  return [];
}

function findMatchingAdapter(site, url) {
  return adapters.find((a) => a.match(site, url)) || null;
}

module.exports = {
  adapters,
  findMatchingAdapter,
  enrichWithShadcnRegistry,
};
