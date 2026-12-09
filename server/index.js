const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');
const { v4: uuidv4 } = require('uuid');
const { readDb, writeDb, flushDbSync, DATA_DIR, UPLOADS_DIR, ensureDirs } = require('./store');
const { ingestUrl, downloadMediaLocally } = require('./scraper');
const { getOllamaStatus, analyzeWithOllama, chatWithVault, localHeuristicAnalyze } = require('./ai');
const {
  getDiscoverFeed,
  resumeIncompleteCrawls,
  cancelActiveCrawl,
  getDiscoverCacheItems,
  getCoverageReport,
  getHealthReport,
} = require('./discover');
const { auditStorageConsistency, cleanupOrphanedUploads } = require('./storageAudit');
const { loadSourceRegistry, saveSourceRegistry, discoverCandidateSources } = require('./scraper/sourceDiscovery');
const { extractControlledTags } = require('./scraper/tagger');
const { safeFetch, validatePublicUrl } = require('./scraper/utils');

ensureDirs();

const app = express();
const PORT = process.env.PORT || 3847;

const ALLOWED_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
]);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || ALLOWED_ORIGINS.has(origin)) return callback(null, true);
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: '4mb' }));
app.use(
  '/uploads',
  express.static(UPLOADS_DIR, {
    maxAge: '365d',
    immutable: true,
    etag: true,
    setHeaders(res, filePath) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (path.extname(filePath).toLowerCase() === '.svg') {
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        );
      }
    },
  })
);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.png';
    cb(null, `${uuidv4()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 }, // 150MB local files
});

// Health & AI status
app.get('/api/health', async (_req, res) => {
  const db = readDb();
  const aiStatus = await getOllamaStatus(db.settings?.aiEndpoint);
  res.json({
    ok: true,
    itemCount: db.items.length,
    collectionCount: db.collections.length,
    ai: aiStatus,
  });
});

// Get entire vault
app.get('/api/vault', (_req, res) => {
  const db = readDb();
  res.json(db);
});

// Update settings
app.put('/api/settings', (req, res) => {
  const db = readDb();
  db.settings = { ...db.settings, ...req.body };
  writeDb(db);
  res.json(db.settings);
});

// Collections CRUD
app.post('/api/collections', (req, res) => {
  const { name, color, description = '', workspace = 'My Workspace' } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  const db = readDb();
  const col = {
    id: `col-${uuidv4().slice(0, 8)}`,
    name: name.trim(),
    description: String(description || '').trim(),
    color: color || '#2b7fff',
    workspace,
    updatedAt: new Date().toISOString(),
  };
  db.collections.push(col);
  writeDb(db);
  res.json(col);
});

app.patch('/api/collections/:id', (req, res) => {
  const db = readDb();
  const idx = (db.collections || []).findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Collection not found' });
  const { name, color, description } = req.body || {};
  db.collections[idx] = {
    ...db.collections[idx],
    ...(name?.trim() ? { name: name.trim() } : {}),
    ...(color ? { color } : {}),
    ...(typeof description === 'string' ? { description: description.trim() } : {}),
    updatedAt: new Date().toISOString(),
  };
  writeDb(db);
  res.json(db.collections[idx]);
});

app.delete('/api/collections/:id', (req, res) => {
  const db = readDb();
  const targetId = req.params.id;
  db.collections = (db.collections || []).filter((c) => c.id !== targetId);
  db.items = db.items.map((it) => {
    const nextIds = Array.isArray(it.collectionIds)
      ? it.collectionIds.filter((cid) => cid !== targetId)
      : it.collectionId && it.collectionId !== targetId
      ? [it.collectionId]
      : [];
    const nextPrimary = it.collectionId === targetId ? nextIds[0] || '' : it.collectionId || '';
    return {
      ...it,
      collectionId: nextPrimary,
      ...(Array.isArray(it.collectionIds) ? { collectionIds: nextIds } : {}),
    };
  });
  writeDb(db);
  res.json({ ok: true });
});

// Projects CRUD
app.post('/api/projects', (req, res) => {
  const { name, color } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  const db = readDb();
  if (!db.projects) db.projects = [];
  const proj = {
    id: `proj-${uuidv4().slice(0, 8)}`,
    name: name.trim(),
    color: color || '#a855f7',
    createdAt: new Date().toISOString(),
  };
  db.projects.push(proj);
  writeDb(db);
  res.json(proj);
});

app.delete('/api/projects/:id', (req, res) => {
  const db = readDb();
  db.projects = (db.projects || []).filter((p) => p.id !== req.params.id);
  db.items = db.items.map((it) => (it.projectId === req.params.id ? { ...it, projectId: '' } : it));
  writeDb(db);
  res.json({ ok: true });
});

// Upload local files (drag/drop or Ctrl+V)
app.post('/api/upload', upload.array('files', 20), async (req, res) => {
  const db = readDb();
  const collectionId = req.body.collectionId || '';
  const workspace = req.body.workspace || 'My Workspace';
  let palettes = [];
  try {
    if (req.body.palettes) palettes = JSON.parse(req.body.palettes);
  } catch {
    palettes = [];
  }

  const created = [];
  for (let i = 0; i < (req.files || []).length; i++) {
    const file = req.files[i];
    const isVideo = file.mimetype.startsWith('video/');
    const baseName = path.basename(file.originalname, path.extname(file.originalname)).replace(/[-_]+/g, ' ');

    let item = {
      id: uuidv4(),
      type: isVideo ? 'video' : 'image',
      title: baseName && baseName !== 'image' ? baseName : 'Captured Reference',
      description: '',
      sourceUrl: '',
      platform: 'local',
      category: isVideo ? 'Motion / Video' : 'UI Component',
      tags: isVideo ? ['video', 'motion'] : ['capture'],
      palette: Array.isArray(palettes[i]) ? palettes[i] : [],
      collectionId,
      collectionIds: collectionId ? [collectionId] : [],
      workspace,
      favorite: false,
      localFile: file.filename,
      mediaUrl: `/uploads/${file.filename}`,
      mediaType: isVideo ? 'video' : 'image',
      notes: '',
      aiSource: 'local-analyzer',
      createdAt: new Date().toISOString(),
    };

    if (db.settings?.autoAnalyze !== false) {
      const analyzed = await analyzeWithOllama(item, db.settings);
      item = { ...item, ...analyzed };
    } else {
      item = { ...item, ...localHeuristicAnalyze(item) };
    }

    db.items.unshift(item);
    created.push(item);
  }

  writeDb(db);
  res.json({ items: created });
});

// Preview external URL before importing (does not persist to vault.json or download files)
app.post('/api/ingest-preview', async (req, res) => {
  const { url } = req.body || {};
  if (!url?.trim()) return res.status(400).json({ error: 'URL is required' });
  try {
    const scraped = await ingestUrl(url, { downloadMedia: false });
    const preview = {
      title: scraped.title,
      description: scraped.description,
      sourceUrl: scraped.sourceUrl,
      platform: scraped.platform,
      category: scraped.platform === 'youtube' ? 'Motion / Video' : scraped.mediaType === 'video' ? 'Launch video' : 'UI component',
      mediaUrl: scraped.mediaUrl || '',
      localFile: '',
      mediaType: scraped.mediaType || 'image',
      tags: extractControlledTags(scraped),
      social: scraped.social || null,
    };
    res.json({ preview });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to inspect URL' });
  }
});

// Ingest & wrap social media / web link
app.post('/api/ingest-link', async (req, res) => {
  const { url, collectionId = '', palette = [], workspace = 'My Workspace' } = req.body;
  if (!url?.trim()) return res.status(400).json({ error: 'URL is required' });

  try {
    const db = readDb();
    const scraped = await ingestUrl(url);

    let item = {
      id: uuidv4(),
      type: 'link',
      title: scraped.title,
      description: scraped.description,
      sourceUrl: scraped.sourceUrl,
      platform: scraped.platform,
      category: scraped.platform === 'youtube' ? 'Motion / Video' : 'Social Post',
      tags: [scraped.platform].filter(Boolean),
      palette: Array.isArray(palette) && palette.length > 0 ? palette : scraped.themeColor ? [scraped.themeColor] : [],
      collectionId,
      collectionIds: collectionId ? [collectionId] : [],
      workspace,
      favorite: false,
      localFile: scraped.localFile || '',
      mediaUrl: scraped.mediaUrl || '',
      mediaType: scraped.mediaType || 'social',
      social: scraped.social || null,
      notes: '',
      aiSource: 'local-analyzer',
      createdAt: new Date().toISOString(),
    };

    if (db.settings?.autoAnalyze !== false) {
      const analyzed = await analyzeWithOllama(item, db.settings);
      item = { ...item, ...analyzed };
    } else {
      item = { ...item, ...localHeuristicAnalyze(item) };
    }

    db.items.unshift(item);
    writeDb(db);
    res.json({ item });
  } catch (err) {
    console.error('Ingest link error:', err);
    const status = /Blocked URL|Invalid URL|Unsupported protocol|SSRF/i.test(err?.message || '') ? 400 : 500;
    res.status(status).json({ error: err.message || 'Failed to wrap link' });
  }
});

// Update item (tags, title, palette, favorite, collectionIds, notes)
app.patch('/api/items/:id', (req, res) => {
  const db = readDb();
  const idx = db.items.findIndex((it) => it.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });

  const patch = { ...(req.body || {}) };
  delete patch.id;
  delete patch.localFile;
  delete patch.createdAt;

  if (Array.isArray(patch.collectionIds)) {
    patch.collectionIds = Array.from(new Set(patch.collectionIds.filter(Boolean)));
    patch.collectionId = patch.collectionIds[0] || '';
  } else if (typeof patch.collectionId === 'string') {
    const existingIds = Array.isArray(db.items[idx].collectionIds)
      ? db.items[idx].collectionIds
      : db.items[idx].collectionId
      ? [db.items[idx].collectionId]
      : [];
    if (patch.collectionId && !existingIds.includes(patch.collectionId)) {
      patch.collectionIds = [patch.collectionId, ...existingIds];
    } else if (!patch.collectionId) {
      patch.collectionIds = [];
    }
  }

  db.items[idx] = {
    ...db.items[idx],
    ...patch,
    id: db.items[idx].id,
    updatedAt: new Date().toISOString(),
  };
  writeDb(db);
  res.json(db.items[idx]);
});

// Delete item and its local file (only if not shared by another item or discover cache)
app.delete('/api/items/:id', (req, res) => {
  const db = readDb();
  const item = db.items.find((it) => it.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Not found' });

  const remainingItems = db.items.filter((it) => it.id !== req.params.id);
  if (item.localFile) {
    const fn = path.basename(item.localFile);
    const uploadsRoot = path.resolve(UPLOADS_DIR);
    const filePath = path.resolve(uploadsRoot, fn);
    const usedByVault = remainingItems.some(
      (it) => it.localFile === fn || it.mediaUrl === `/uploads/${fn}`
    );
    const usedByDiscover = getDiscoverCacheItems().some(
      (it) => it.localFile === fn || it.mediaUrl === `/uploads/${fn}`
    );
    if (!usedByVault && !usedByDiscover && filePath.startsWith(uploadsRoot + path.sep) && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
    }
  }

  db.items = remainingItems;
  writeDb(db);
  res.json({ ok: true });
});

// Re-run Local AI analysis on a specific item
app.post('/api/items/:id/analyze', async (req, res) => {
  const db = readDb();
  const idx = db.items.findIndex((it) => it.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Not found' });

  const analyzed = await analyzeWithOllama(db.items[idx], db.settings);
  db.items[idx] = { ...db.items[idx], ...analyzed };
  writeDb(db);
  res.json(db.items[idx]);
});

// Local AI Taste Chat / Search
app.post('/api/ai/chat', async (req, res) => {
  const { query } = req.body;
  if (!query?.trim()) return res.status(400).json({ error: 'Query required' });
  const db = readDb();
  const result = await chatWithVault(query, db.items, db.settings);
  res.json(result);
});

// Sites CRUD (source websites whose components/images/videos feed Discover)
app.post('/api/sites', async (req, res) => {
  const { name, url, description = '', category = 'UI component' } = req.body || {};
  if (!url?.trim()) return res.status(400).json({ error: 'URL required' });
  let normalizedUrl = url.trim();
  if (!/^https?:\/\//i.test(normalizedUrl)) normalizedUrl = 'https://' + normalizedUrl;

  const db = readDb();
  if (!db.sites) db.sites = [];
  let host = 'Site';
  try {
    host = new URL(normalizedUrl).hostname.replace(/^www\./, '');
  } catch {
    // ignore
  }

  const urlCheck = await validatePublicUrl(normalizedUrl);
  if (!urlCheck.valid) {
    return res.status(400).json({ error: `Invalid or blocked URL (${urlCheck.reason})` });
  }

  let ogImage = '';
  let ogDesc = description.trim();
  try {
    const { response: r } = await safeFetch(normalizedUrl, { timeoutMs: 8000 });
    if (r.ok) {
      const html = await r.text();
      const mImg =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
      if (mImg?.[1]) {
        ogImage = mImg[1].startsWith('http') ? mImg[1] : new URL(mImg[1], normalizedUrl).toString();
      }
      if (!ogDesc) {
        const mDesc = html.match(/<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]+content=["']([^"']+)["']/i);
        if (mDesc?.[1]) ogDesc = mDesc[1].trim();
      }
    }
  } catch {
    // ignore
  }

  const site = {
    id: `site-${uuidv4().slice(0, 8)}`,
    name: name?.trim() || host,
    url: normalizedUrl,
    description: ogDesc || `Source site (${host})`,
    category,
    ogImage,
  };
  db.sites.push(site);
  writeDb(db);
  res.json(site);
});

app.delete('/api/sites/:id', (req, res) => {
  const db = readDb();
  db.sites = (db.sites || []).filter((s) => s.id !== req.params.id);
  writeDb(db);
  res.json({ ok: true });
});

// MCPs CRUD
app.post('/api/mcps', (req, res) => {
  const { name, transport = 'http', url = '', command = '', description = '' } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  const db = readDb();
  if (!db.mcps) db.mcps = [];
  const mcp = {
    id: `mcp-${uuidv4().slice(0, 8)}`,
    name: name.trim(),
    transport,
    url: url.trim(),
    command: command.trim(),
    description: description.trim() || `${transport.toUpperCase()} MCP Server`,
    builtin: false,
  };
  db.mcps.push(mcp);
  writeDb(db);
  res.json(mcp);
});

app.delete('/api/mcps/:id', (req, res) => {
  const db = readDb();
  db.mcps = (db.mcps || []).filter((m) => m.id !== req.params.id || m.builtin);
  writeDb(db);
  res.json({ ok: true });
});

// Prompts CRUD
app.post('/api/prompts', (req, res) => {
  const { title, content, category = 'UI component', workspace = 'My Workspace' } = req.body || {};
  if (!title?.trim() || !content?.trim()) {
    return res.status(400).json({ error: 'Title and content required' });
  }
  const db = readDb();
  if (!db.prompts) db.prompts = [];
  const prompt = {
    id: `prompt-${uuidv4().slice(0, 8)}`,
    title: title.trim(),
    content: content.trim(),
    category,
    workspace,
    createdAt: new Date().toISOString(),
  };
  db.prompts.unshift(prompt);
  writeDb(db);
  res.json(prompt);
});

app.delete('/api/prompts/:id', (req, res) => {
  const db = readDb();
  db.prompts = (db.prompts || []).filter((p) => p.id !== req.params.id);
  writeDb(db);
  res.json({ ok: true });
});

// Discover Feed (Dribbble + Godly + all contents crawled from user's Sites + freeapi.so)
app.get('/api/discover', async (req, res) => {
  const db = readDb();
  const force = req.query.refresh === '1';
  const items = await getDiscoverFeed(db, force);
  res.json({ items });
});

app.get('/api/discover/coverage', (_req, res) => {
  res.json(getCoverageReport());
});

app.get('/api/discover/health', (_req, res) => {
  res.json(getHealthReport());
});

app.get('/api/sources/registry', (_req, res) => {
  res.json(loadSourceRegistry());
});

app.post('/api/sources/discover', async (_req, res) => {
  const db = readDb();
  const result = await discoverCandidateSources({ existingSites: db.sites || [] });
  res.json(result);
});

app.post('/api/sources/promote', (req, res) => {
  const { domain } = req.body || {};
  if (!domain) return res.status(400).json({ error: 'domain required' });
  const reg = loadSourceRegistry();
  const entry = reg.sources?.[domain];
  if (!entry) return res.status(404).json({ error: 'Candidate not found' });

  const db = readDb();
  if (!db.sites) db.sites = [];
  if (!db.sites.some((s) => s.url === entry.url)) {
    const newSite = {
      id: `site-${uuidv4().slice(0, 8)}`,
      name: entry.name || domain,
      url: entry.url,
      description: entry.description || `Discovered source (${domain})`,
      category: entry.categories?.[0] || 'UI component',
    };
    db.sites.push(newSite);
    writeDb(db);
  }
  entry.status = 'active';
  saveSourceRegistry(reg);
  res.json({ ok: true, site: entry });
});

app.post('/api/discover/resume', async (req, res) => {
  const db = readDb();
  const result = await resumeIncompleteCrawls(db, req.body?.siteId || null);
  res.json(result);
});

app.post('/api/discover/cancel', (_req, res) => {
  cancelActiveCrawl();
  res.json({ ok: true });
});

app.get('/api/storage/audit', (_req, res) => {
  res.json(auditStorageConsistency());
});

app.post('/api/storage/cleanup', (req, res) => {
  const result = cleanupOrphanedUploads({ confirm: req.body?.confirm === true });
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
});

// Save a Discover item into a local Collection
app.post('/api/discover/save', async (req, res) => {
  const { item, collectionId = '', workspace = 'My Workspace' } = req.body;
  if (!item) return res.status(400).json({ error: 'Item required' });

  const db = readDb();
  let saved = null;

  // Prevent duplicate saves of the same resource into the same collection
  if (item.mediaUrl) {
    const existing = (db.items || []).find((it) => {
      const inTargetCollection = Array.isArray(it.collectionIds)
        ? collectionId
          ? it.collectionIds.includes(collectionId)
          : it.collectionIds.length === 0
        : (it.collectionId || '') === collectionId;
      return (
        inTargetCollection &&
        (it.mediaUrl === item.mediaUrl || it.originalMediaUrl === item.mediaUrl)
      );
    });
    if (existing) {
      return res.json({ item: existing, duplicate: true });
    }
  }

  // Preserve the extracted Discover visual resource (and cache remote HTTP assets locally)
  if (item.mediaUrl) {
    let localFile = item.localFile || '';
    let finalMediaUrl = item.mediaUrl;
    let finalMediaType = item.mediaType || 'image';
    if (!localFile && item.mediaUrl.startsWith('http')) {
      const downloaded = await downloadMediaLocally(item.mediaUrl).catch(() => null);
      if (downloaded) {
        localFile = downloaded.filename;
        finalMediaUrl = downloaded.mediaUrl;
        finalMediaType = downloaded.mediaType || finalMediaType;
      }
    }

    saved = {
      ...item,
      id: uuidv4(),
      type: finalMediaType === 'video' ? 'video' : 'image',
      title: item.title || 'Saved Resource',
      description: item.description || '',
      sourceUrl: item.sourceUrl || '',
      platform: item.platform || 'web',
      category: item.category || 'UI component',
      subcategory: item.subcategory || '',
      palette: Array.isArray(item.palette) ? item.palette : [],
      collectionId,
      collectionIds: collectionId ? [collectionId] : [],
      workspace,
      favorite: false,
      localFile,
      mediaUrl: finalMediaUrl,
      originalMediaUrl: item.mediaUrl,
      mediaType: finalMediaType,
      dimensions: item.dimensions || undefined,
      sourceLibrary: item.sourceLibrary || item.siteName || '',
      extractionMethod: item.extractionMethod || '',
      tags: extractControlledTags(item),
      isDiscover: false,
      aiSource: 'discover-saved',
      createdAt: new Date().toISOString(),
    };
  } else if (item.sourceUrl) {
    try {
      const scraped = await ingestUrl(item.sourceUrl);
      saved = {
        id: uuidv4(),
        type: scraped.localFile ? 'image' : 'link',
        title: item.title || scraped.title,
        description: item.description || scraped.description,
        sourceUrl: item.sourceUrl,
        platform: item.platform || scraped.platform,
        category: item.category || 'UI component',
        subcategory: item.subcategory || '',
        tags: extractControlledTags(item),
        palette: item.palette || [],
        collectionId,
        collectionIds: collectionId ? [collectionId] : [],
        workspace,
        favorite: false,
        localFile: scraped.localFile || '',
        mediaUrl: scraped.mediaUrl || '',
        mediaType: scraped.mediaType || 'image',
        dimensions: item.dimensions || undefined,
        sourceLibrary: item.sourceLibrary || item.siteName || '',
        extractionMethod: item.extractionMethod || '',
        social: scraped.social || null,
        notes: '',
        aiSource: 'discover-saved',
        createdAt: new Date().toISOString(),
      };
    } catch {
      // fallback below
    }
  }

  if (!saved) {
    saved = {
      ...item,
      id: uuidv4(),
      type: 'image',
      collectionId,
      collectionIds: collectionId ? [collectionId] : [],
      isDiscover: false,
      createdAt: new Date().toISOString(),
    };
  }

  db.items.unshift(saved);
  writeDb(db);
  res.json({ item: saved });
});

// Add note (for MCP kuro_add_note)
app.post('/api/items/note', (req, res) => {
  const { title, description, tags = [], collectionId = '' } = req.body;
  const db = readDb();
  const item = {
    id: uuidv4(),
    type: 'note',
    title: title || 'Design Note',
    description: description || '',
    sourceUrl: '',
    platform: 'local',
    category: 'UI component',
    tags,
    palette: [],
    collectionId,
    collectionIds: collectionId ? [collectionId] : [],
    favorite: false,
    localFile: '',
    mediaUrl: '',
    mediaType: 'note',
    notes: '',
    aiSource: 'mcp',
    createdAt: new Date().toISOString(),
  };
  db.items.unshift(item);
  writeDb(db);
  res.json({ item });
});

// Ollama installation & status helpers
function findOllamaBinary() {
  return new Promise((resolve) => {
    const defaultWin = path.join(
      process.env.LOCALAPPDATA || '',
      'Programs',
      'Ollama',
      'ollama.exe'
    );
    if (defaultWin && fs.existsSync(defaultWin)) return resolve(defaultWin);
    exec('where.exe ollama', (err, stdout) => {
      if (!err && stdout.trim()) return resolve(stdout.trim().split(/\r?\n/)[0]);
      resolve(null);
    });
  });
}

app.get('/api/ollama/check', async (_req, res) => {
  const db = readDb();
  const binPath = await findOllamaBinary();
  const status = await getOllamaStatus(db.settings?.aiEndpoint, true);
  res.json({
    installed: Boolean(binPath) || status.connected,
    binPath: binPath || '',
    running: status.connected,
    models: status.models || [],
  });
});

app.post('/api/ollama/install', (_req, res) => {
  exec(
    'winget install -e --id Ollama.Ollama --accept-package-agreements --accept-source-agreements',
    { timeout: 180000 },
    (err, stdout, stderr) => {
      if (err) {
        return res.status(500).json({
          ok: false,
          error: 'Winget install failed. You can install from https://ollama.com/download',
          details: stderr || err.message,
        });
      }
      res.json({ ok: true, output: stdout });
    }
  );
});

app.post('/api/ollama/start', async (_req, res) => {
  const binPath = await findOllamaBinary();
  if (!binPath) return res.status(404).json({ ok: false, error: 'Ollama not installed' });
  try {
    const child = spawn(binPath, ['serve'], { detached: true, stdio: 'ignore' });
    child.unref();
    setTimeout(async () => {
      const db = readDb();
      const status = await getOllamaStatus(db.settings?.aiEndpoint, true);
      res.json({ ok: status.connected, models: status.models || [] });
    }, 1800);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/ollama/pull', async (req, res) => {
  const db = readDb();
  const model = (req.body?.model || 'qwen2.5vl:3b').trim();
  const endpoint = (db.settings?.aiEndpoint || 'http://127.0.0.1:11434').replace(/\/$/, '');
  try {
    const r = await fetch(`${endpoint}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model, stream: false }),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    db.settings = { ...db.settings, aiModel: model };
    writeDb(db);
    const status = await getOllamaStatus(endpoint, true);
    res.json({ ok: true, model, models: status.models });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// MCP config info for Claude Desktop / Cursor / Antigravity
app.get('/api/mcp/info', (_req, res) => {
  const mcpPath = path.join(process.cwd(), 'mcp', 'kuro-mcp.js');
  const config = {
    mcpServers: {
      designmedia: {
        command: 'node',
        args: [mcpPath],
      },
    },
  };
  res.json({
    mcpPath,
    tools: [
      'kuro_search',
      'kuro_list_collections',
      'kuro_get_collection_items',
      'kuro_save_link',
      'kuro_add_note',
    ],
    configJson: JSON.stringify(config, null, 2),
  });
});

// Skills & CLI Manager endpoints
const LOCAL_SKILLS_DIR = path.join(DATA_DIR, 'skills');

function readSkillsFromDir(dir, scope) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const list = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const skillFile = path.join(dir, ent.name, 'SKILL.md');
    if (!fs.existsSync(skillFile)) continue;
    const content = fs.readFileSync(skillFile, 'utf8');
    const nameMatch = content.match(/^name:\s*(.+)$/m);
    const descMatch = content.match(/^description:\s*([^\n]+)/m);
    let desc = descMatch ? descMatch[1].trim() : '';
    if (!desc || desc === '>-' || desc === '|') {
      const bodyLines = content
        .replace(/^---[\s\S]*?---/, '')
        .split(/\r?\n/)
        .map((l) => l.replace(/^[#>*\-\s`]+/, '').trim())
        .filter((l) => l.length > 12 && !l.startsWith('http'));
      desc = bodyLines[0] || 'AI Skill instructions';
    }
    list.push({
      id: `${scope}:${ent.name}`,
      folder: ent.name,
      name: nameMatch ? nameMatch[1].trim() : ent.name,
      description: desc.slice(0, 140),
      content,
      scope,
      path: skillFile,
    });
  }
  return list;
}

app.get('/api/skills', (_req, res) => {
  if (!fs.existsSync(LOCAL_SKILLS_DIR)) fs.mkdirSync(LOCAL_SKILLS_DIR, { recursive: true });
  const localSkills = readSkillsFromDir(LOCAL_SKILLS_DIR, 'local');
  const globalDir = path.join(process.env.USERPROFILE || '', '.agents', 'skills');
  const globalSkills = readSkillsFromDir(globalDir, 'global');
  res.json({ skills: [...localSkills, ...globalSkills] });
});

app.post('/api/skills/install', async (req, res) => {
  const { url, name, description, instructions } = req.body || {};
  if (!fs.existsSync(LOCAL_SKILLS_DIR)) fs.mkdirSync(LOCAL_SKILLS_DIR, { recursive: true });

  try {
    let md = '';
    let folderName = '';

    if (url?.trim()) {
      let targetUrl = url.trim();
      const check = await validatePublicUrl(targetUrl);
      if (!check.valid) {
        return res.status(400).json({ error: `Invalid or blocked URL (${check.reason})` });
      }
      const ghMatch = targetUrl.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git|\/)?$/i);
      if (ghMatch) {
        const [, owner, repo] = ghMatch;
        const candidates = [
          `https://raw.githubusercontent.com/${owner}/${repo}/main/SKILL.md`,
          `https://raw.githubusercontent.com/${owner}/${repo}/master/SKILL.md`,
          `https://raw.githubusercontent.com/${owner}/${repo}/main/skills/${repo}/SKILL.md`,
          `https://raw.githubusercontent.com/${owner}/${repo}/main/README.md`,
          `https://raw.githubusercontent.com/${owner}/${repo}/master/README.md`,
        ];
        for (const c of candidates) {
          try {
            const { response: r } = await safeFetch(c, { timeoutMs: 8000, maxBytes: 1024 * 1024 });
            if (r.ok) {
              md = await r.text();
              break;
            }
          } catch {
            // try next candidate
          }
        }
        if (!md) return res.status(400).json({ error: 'Could not find SKILL.md or README.md in repo' });
        if (!/^---\s*\nname:/m.test(md)) {
          md = `---\nname: ${repo}\ndescription: Installed from ${targetUrl}\n---\n\n${md}`;
        }
        folderName = repo.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
      } else {
        const { response: r } = await safeFetch(targetUrl, { timeoutMs: 8000, maxBytes: 1024 * 1024 });
        if (!r.ok) return res.status(400).json({ error: `Failed to fetch skill (HTTP ${r.status})` });
        md = await r.text();
        const match = md.match(/^name:\s*(.+)$/m);
        folderName = (match ? match[1].trim() : 'custom-skill')
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '-');
      }
      folderName = folderName.replace(/^-+|-+$/g, '') || 'custom-skill';
      const skillsRoot = path.resolve(LOCAL_SKILLS_DIR);
      const targetDir = path.resolve(skillsRoot, folderName);
      if (!targetDir.startsWith(skillsRoot + path.sep)) {
        return res.status(400).json({ error: 'Invalid skill folder name' });
      }
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, 'SKILL.md'), md, 'utf8');
      return res.json({ ok: true, folder: folderName });
    } else if (name?.trim()) {
      folderName = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '') || 'custom-skill';
      md = `---\nname: ${folderName}\ndescription: ${description?.trim() || 'Custom DesignMedia skill'}\n---\n\n# ${name.trim()}\n\n${instructions?.trim() || 'Add your AI instructions here.'}\n`;
    } else {
      return res.status(400).json({ error: 'Provide a SKILL.md URL or a custom skill name' });
    }

    const skillsRoot = path.resolve(LOCAL_SKILLS_DIR);
    const targetDir = path.resolve(skillsRoot, folderName);
    if (!targetDir.startsWith(skillsRoot + path.sep)) {
      return res.status(400).json({ error: 'Invalid skill folder name' });
    }
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(targetDir, 'SKILL.md'), md, 'utf8');
    res.json({ ok: true, folder: folderName });
  } catch (err) {
    const status = /SSRF|Blocked|Invalid/i.test(err?.message || '') ? 400 : 500;
    res.status(status).json({ error: err.message });
  }
});

app.delete('/api/skills/:folder', (req, res) => {
  const folder = String(req.params.folder || '');
  if (!folder || !/^[a-z0-9._-]+$/i.test(folder) || folder === '.' || folder === '..') {
    return res.status(400).json({ error: 'Invalid skill folder name' });
  }
  const skillsRoot = path.resolve(LOCAL_SKILLS_DIR);
  const targetDir = path.resolve(skillsRoot, folder);
  if (!targetDir.startsWith(skillsRoot + path.sep)) {
    return res.status(400).json({ error: 'Invalid skill path' });
  }
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  res.json({ ok: true });
});

function checkCliBinary(cmdName) {
  return new Promise((resolve) => {
    exec(`where.exe ${cmdName}`, (err, stdout) => {
      resolve(!err && Boolean(stdout.trim()));
    });
  });
}

app.get('/api/cli/status', async (_req, res) => {
  const [dmLinked, monidInstalled] = await Promise.all([
    checkCliBinary('dm'),
    checkCliBinary('monid'),
  ]);
  res.json({ dmLinked, monidInstalled });
});

app.post('/api/cli/link', (_req, res) => {
  exec('npm link', { cwd: process.cwd(), timeout: 60000 }, (err, stdout, stderr) => {
    if (err) return res.status(500).json({ ok: false, error: stderr || err.message });
    res.json({ ok: true, output: stdout });
  });
});

app.post('/api/cli/install', (req, res) => {
  const pkg = String(req.body?.pkg || '').trim();
  if (!pkg || pkg.startsWith('-') || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/i.test(pkg)) {
    return res.status(400).json({ ok: false, error: 'Invalid package name' });
  }
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const child = spawn(npmBin, ['install', '-g', pkg], {
    shell: false,
    windowsHide: true,
  });
  let stdout = '';
  let stderr = '';
  const timer = setTimeout(() => child.kill(), 120000);
  child.stdout.on('data', (d) => { stdout += d.toString(); });
  child.stderr.on('data', (d) => { stderr += d.toString(); });
  child.on('error', (err) => {
    clearTimeout(timer);
    if (!res.headersSent) res.status(500).json({ ok: false, error: err.message });
  });
  child.on('close', (code) => {
    clearTimeout(timer);
    if (res.headersSent) return;
    if (code !== 0) return res.status(500).json({ ok: false, error: stderr || `Exit code ${code}` });
    res.json({ ok: true, output: stdout });
  });
});

// Public MCP-friendly local search endpoint for external local agents (Claude Code, Cursor, etc.)
app.get(['/api/search', '/api/kuro_search'], (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const db = readDb();
  const matches = !q
    ? db.items.slice(0, 20)
    : db.items.filter((it) => {
        const hay = `${it.title} ${it.description} ${it.category} ${(it.tags || []).join(' ')} ${(it.palette || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
  res.json({ count: matches.length, items: matches });
});

// Single-process production serving of built Vite UI (lowest RAM/CPU)
const DIST_DIR = path.join(__dirname, '..', 'dist');
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https: http:",
  "media-src 'self' data: blob: https: http:",
  "frame-src https://www.youtube.com",
  "connect-src 'self' http://127.0.0.1:* http://localhost:*",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

if (fs.existsSync(DIST_DIR)) {
  app.use(
    express.static(DIST_DIR, {
      maxAge: '7d',
      etag: true,
      setHeaders(res, filePath) {
        if (path.extname(filePath).toLowerCase() === '.html') {
          res.setHeader('Content-Security-Policy', APP_CSP);
        }
      },
    })
  );
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next();
    res.setHeader('Content-Security-Policy', APP_CSP);
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`DesignMedia running at http://127.0.0.1:${PORT}`);
});

function gracefulFlush() {
  try {
    cancelActiveCrawl();
    flushDbSync();
  } catch {
    // ignore
  }
}

process.on('SIGINT', () => {
  gracefulFlush();
  server.close(() => process.exit(0));
});
process.on('SIGTERM', () => {
  gracefulFlush();
  server.close(() => process.exit(0));
});

module.exports = { app, server, gracefulFlush };
