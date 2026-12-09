const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');
const { v4: uuidv4 } = require('uuid');
const { readDb, writeDb, flushDbSync, DATA_DIR, UPLOADS_DIR, ensureDirs } = require('./store');
const { ingestUrl, downloadMediaLocally } = require('./scraper');
const {
  DEFAULT_MODELS,
  createOpenRouterAuthUrl,
  exchangeOpenRouterCode,
  detectInstalledAiClis,
  getOllamaStatus,
  getActiveAiSummary,
  analyzeWithOllama,
  chatWithVault,
  localHeuristicAnalyze,
  testAiConnection,
} = require('./ai');
const {
  getDiscoverFeed,
  reloadDiscoverCacheFromDisk,
  getCrawlProgress,
  resumeIncompleteCrawls,
  cancelActiveCrawl,
  getDiscoverCacheItems,
  getCoverageReport,
  getHealthReport,
} = require('./discover');
const { auditStorageConsistency, cleanupOrphanedUploads } = require('./storageAudit');
const { loadSourceRegistry, saveSourceRegistry, discoverCandidateSources } = require('./scraper/sourceDiscovery');
const { extractControlledTags } = require('./scraper/tagger');
const { safeFetch, validatePublicUrl, resolveGitHubHomepage } = require('./scraper/utils');
const {
  getSyncStatus,
  updateSyncStatus,
  commitBookmarkToVault,
  ingestXBookmarksBatch,
  quickSaveXPost,
  recordProcessedId,
  extractTweetIdFromUrl,
} = require('./xBookmarks');
const {
  normalizeProperties,
  ensureItemProperties,
  matchesSmartRules,
  canonicalizeDesignType,
} = require('./schema');

ensureDirs();

const app = express();
const PORT = process.env.PORT || 3847;
const VITE_PORT = process.env.VITE_PORT || 5173;

const ALLOWED_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  `http://localhost:${VITE_PORT}`,
  `http://127.0.0.1:${VITE_PORT}`,
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
]);

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        ALLOWED_ORIGINS.has(origin) ||
        origin.startsWith('chrome-extension://') ||
        origin.startsWith('edge-extension://') ||
        origin.startsWith('moz-extension://')
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: '12mb' }));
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
  const [aiStatus, activeAi] = await Promise.all([
    getOllamaStatus(db.settings?.aiEndpoint),
    getActiveAiSummary(db.settings),
  ]);
  res.json({
    ok: true,
    itemCount: db.items.length,
    collectionCount: db.collections.length,
    ai: {
      ...aiStatus,
      activeProvider: activeAi.provider,
      activeLabel: activeAi.label,
      activeModel: activeAi.model,
      activeConnected: activeAi.connected,
      activeIsVision: activeAi.isVision,
    },
  });
});

// Multi-provider AI Hub (OAuth, Cloud APIs, Official CLIs & Local Ollama)
function maskSecret(val = '') {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 10) return '••••••';
  return `${s.slice(0, 6)}••••${s.slice(-4)}`;
}

app.get('/api/ai/providers', async (req, res) => {
  const db = readDb();
  const force = req.query.refresh === '1';
  const [active, clis, ollama] = await Promise.all([
    getActiveAiSummary(db.settings),
    detectInstalledAiClis(force),
    getOllamaStatus(db.settings?.aiEndpoint, force),
  ]);
  const rawConns = db.settings?.aiConnections || {};
  const connections = {};
  for (const key of ['openrouter', 'openai', 'anthropic', 'gemini', 'custom']) {
    const c = rawConns[key] || {};
    connections[key] = {
      connected: key === 'custom' ? Boolean(c.baseUrl && c.model) : Boolean(c.apiKey),
      hasKey: Boolean(c.apiKey),
      maskedKey: maskSecret(c.apiKey),
      model: c.model || DEFAULT_MODELS[key] || '',
      baseUrl: c.baseUrl || '',
      connectedVia: c.connectedVia || (c.apiKey ? 'api-key' : ''),
    };
  }
  res.json({
    active,
    provider: db.settings?.aiProvider || 'ollama',
    connections,
    clis,
    ollama,
  });
});

app.post('/api/ai/providers/save', (req, res) => {
  const { provider, apiKey, model, baseUrl, activate = true } = req.body || {};
  const validProviders = new Set([
    'ollama',
    'openrouter',
    'openai',
    'anthropic',
    'gemini',
    'custom',
    'cli-claude',
    'cli-codex',
    'cli-gemini',
    'cli-agy',
  ]);
  if (!validProviders.has(provider)) {
    return res.status(400).json({ error: 'Invalid AI provider' });
  }

  const db = readDb();
  if (!db.settings) db.settings = {};
  if (!db.settings.aiConnections) db.settings.aiConnections = {};

  if (['openrouter', 'openai', 'anthropic', 'gemini', 'custom'].includes(provider)) {
    const prev = db.settings.aiConnections[provider] || {};
    const next = {
      ...prev,
      ...(typeof model === 'string' && model.trim() ? { model: model.trim() } : {}),
      ...(typeof baseUrl === 'string' ? { baseUrl: baseUrl.trim() } : {}),
    };
    if (typeof apiKey === 'string' && apiKey.trim()) {
      next.apiKey = apiKey.trim();
      next.connectedVia = 'api-key';
    }
    db.settings.aiConnections[provider] = next;
  }

  if (activate) {
    db.settings.aiProvider = provider;
  }
  writeDb(db);
  res.json({ ok: true, aiProvider: db.settings.aiProvider });
});

app.post('/api/ai/providers/disconnect', (req, res) => {
  const { provider } = req.body || {};
  const db = readDb();
  if (db.settings?.aiConnections?.[provider]) {
    delete db.settings.aiConnections[provider];
  }
  if (db.settings?.aiProvider === provider) {
    db.settings.aiProvider = 'ollama';
  }
  writeDb(db);
  res.json({ ok: true, aiProvider: db.settings?.aiProvider || 'ollama' });
});

app.post('/api/ai/providers/test', async (req, res) => {
  const { provider, apiKey, model, baseUrl } = req.body || {};
  if (!provider) return res.status(400).json({ error: 'Provider required' });
  const db = readDb();
  const override = {};
  if (typeof apiKey === 'string' && apiKey.trim()) override.apiKey = apiKey.trim();
  if (typeof model === 'string' && model.trim()) override.model = model.trim();
  if (typeof baseUrl === 'string' && baseUrl.trim()) override.baseUrl = baseUrl.trim();

  try {
    const result = await testAiConnection(
      provider,
      Object.keys(override).length > 0 ? override : null,
      db.settings
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'Connection test failed' });
  }
});

app.post('/api/ai/oauth/openrouter/start', (_req, res) => {
  const callbackUrl = `http://127.0.0.1:${PORT}/api/ai/oauth/openrouter/callback`;
  const authUrl = createOpenRouterAuthUrl(callbackUrl);
  if (typeof global.designmediaOpenExternal === 'function') {
    global.designmediaOpenExternal(authUrl);
  }
  res.json({ ok: true, authUrl, callbackUrl });
});

app.get('/api/ai/oauth/openrouter/callback', async (req, res) => {
  const code = String(req.query.code || '').trim();
  try {
    const { key } = await exchangeOpenRouterCode(code);
    const db = readDb();
    if (!db.settings) db.settings = {};
    if (!db.settings.aiConnections) db.settings.aiConnections = {};
    const prev = db.settings.aiConnections.openrouter || {};
    db.settings.aiConnections.openrouter = {
      ...prev,
      apiKey: key,
      model: prev.model || DEFAULT_MODELS.openrouter,
      connectedVia: 'oauth',
    };
    db.settings.aiProvider = 'openrouter';
    writeDb(db);
    res
      .status(200)
      .type('html')
      .send(`<!doctype html><html><body style="background:#141414;color:#f4f4f5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="background:#1c1c1e;border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:28px 34px;text-align:center;max-width:420px"><div style="font-size:28px;margin-bottom:8px">✓</div><h2 style="margin:0 0 8px;font-size:18px">OpenRouter Connected!</h2><p style="margin:0;color:#a1a1aa;font-size:13px;line-height:1.5">Your OpenRouter account is now connected to DesignMedia via OAuth. You can close this tab and return to DesignMedia.</p></div></body></html>`);
  } catch (err) {
    res
      .status(400)
      .type('html')
      .send(`<!doctype html><html><body style="background:#141414;color:#f4f4f5;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="background:#1c1c1e;border:1px solid rgba(239,68,68,.35);border-radius:16px;padding:28px 34px;text-align:center;max-width:420px"><h2 style="margin:0 0 8px;font-size:18px;color:#f87171">OAuth Connection Failed</h2><p style="margin:0;color:#a1a1aa;font-size:13px">${String(err.message || 'Unknown error').replace(/</g, '&lt;')}</p></div></body></html>`);
  }
});

// Get entire vault
app.get('/api/vault', (_req, res) => {
  const db = readDb();
  res.json(db);
});

// Update settings
app.put('/api/settings', (req, res) => {
  const db = readDb();
  db.settings = { ...db.settings, ...(req.body || {}) };
  writeDb(db);
  res.json(db.settings);
});

function itemInCollection(item, collectionId) {
  if (Array.isArray(item.collectionIds)) return item.collectionIds.includes(collectionId);
  return item.collectionId === collectionId;
}

function getSmartCollectionItems(col, db) {
  const scope = String(col.smartScope || 'all').toLowerCase();
  const libraryItems = db.items || [];
  const discoverItems = scope === 'library' ? [] : getDiscoverCacheItems();
  const pool =
    scope === 'discover'
      ? discoverItems
      : scope === 'library'
      ? libraryItems
      : [...libraryItems, ...discoverItems];
  return pool.filter((it) => matchesSmartRules(it, col.rules));
}

// Collections CRUD (with Smart Collections support)
app.get('/api/collections', (_req, res) => {
  const db = readDb();
  const items = db.items || [];
  const collections = (db.collections || []).map((c) => ({
    ...c,
    itemCount: c.isSmart
      ? getSmartCollectionItems(c, db).length
      : items.filter((it) => itemInCollection(it, c.id)).length,
  }));
  res.json({ collections });
});

app.get('/api/collections/:id/items', (req, res) => {
  const db = readDb();
  const collection = (db.collections || []).find((c) => c.id === req.params.id);
  if (!collection) return res.status(404).json({ error: 'Collection not found' });
  const items = collection.isSmart
    ? getSmartCollectionItems(collection, db)
    : (db.items || []).filter((it) => itemInCollection(it, collection.id));
  res.json({ collection, items });
});

app.post('/api/collections', (req, res) => {
  const {
    name,
    color,
    description = '',
    workspace = 'My Workspace',
    isSmart = false,
    smartScope = 'all',
    rules = null,
  } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  const db = readDb();
  if (!Array.isArray(db.collections)) db.collections = [];
  const normalizedScope = ['library', 'discover', 'all'].includes(String(smartScope).toLowerCase())
    ? String(smartScope).toLowerCase()
    : 'all';
  const col = {
    id: `col-${uuidv4().slice(0, 8)}`,
    name: name.trim(),
    description: String(description || '').trim(),
    color: color || '#2b7fff',
    workspace,
    ...(isSmart
      ? {
          isSmart: true,
          smartScope: normalizedScope,
          rules: rules && typeof rules === 'object' ? rules : {},
        }
      : {}),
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
  const { name, color, description, workspace, isSmart, smartScope, rules } = req.body || {};
  const normalizedScope =
    smartScope !== undefined && ['library', 'discover', 'all'].includes(String(smartScope).toLowerCase())
      ? String(smartScope).toLowerCase()
      : undefined;
  db.collections[idx] = {
    ...db.collections[idx],
    ...(name?.trim() ? { name: name.trim() } : {}),
    ...(color ? { color } : {}),
    ...(typeof description === 'string' ? { description: description.trim() } : {}),
    ...(typeof workspace === 'string' && workspace.trim() ? { workspace: workspace.trim() } : {}),
    ...(typeof isSmart === 'boolean' ? { isSmart } : {}),
    ...(normalizedScope ? { smartScope: normalizedScope } : {}),
    ...(rules && typeof rules === 'object' ? { rules } : {}),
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
app.get('/api/projects', (_req, res) => {
  const db = readDb();
  res.json({ projects: db.projects || [] });
});

app.post('/api/projects', (req, res) => {
  const {
    name,
    description = '',
    color,
    workspace = 'My Workspace',
    itemIds = [],
    collectionIds = [],
    promptIds = [],
    palette = [],
  } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  const db = readDb();
  if (!Array.isArray(db.projects)) db.projects = [];
  const now = new Date().toISOString();
  const proj = {
    id: `proj-${uuidv4().slice(0, 8)}`,
    name: name.trim(),
    description: String(description || '').trim(),
    color: color || '#a855f7',
    workspace,
    itemIds: Array.isArray(itemIds) ? Array.from(new Set(itemIds.filter(Boolean))) : [],
    collectionIds: Array.isArray(collectionIds) ? Array.from(new Set(collectionIds.filter(Boolean))) : [],
    promptIds: Array.isArray(promptIds) ? Array.from(new Set(promptIds.filter(Boolean))) : [],
    palette: Array.isArray(palette) ? palette.filter(Boolean) : [],
    createdAt: now,
    updatedAt: now,
  };
  db.projects.push(proj);
  writeDb(db);
  res.json(proj);
});

app.patch('/api/projects/:id', (req, res) => {
  const db = readDb();
  if (!Array.isArray(db.projects)) db.projects = [];
  const idx = db.projects.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Project not found' });
  const {
    name,
    description,
    color,
    workspace,
    itemIds,
    collectionIds,
    promptIds,
    palette,
  } = req.body || {};
  db.projects[idx] = {
    ...db.projects[idx],
    ...(name?.trim() ? { name: name.trim() } : {}),
    ...(typeof description === 'string' ? { description: description.trim() } : {}),
    ...(color ? { color } : {}),
    ...(typeof workspace === 'string' && workspace.trim() ? { workspace: workspace.trim() } : {}),
    ...(Array.isArray(itemIds) ? { itemIds: Array.from(new Set(itemIds.filter(Boolean))) } : {}),
    ...(Array.isArray(collectionIds) ? { collectionIds: Array.from(new Set(collectionIds.filter(Boolean))) } : {}),
    ...(Array.isArray(promptIds) ? { promptIds: Array.from(new Set(promptIds.filter(Boolean))) } : {}),
    ...(Array.isArray(palette) ? { palette: palette.filter(Boolean) } : {}),
    updatedAt: new Date().toISOString(),
  };
  writeDb(db);
  res.json(db.projects[idx]);
});

app.delete('/api/projects/:id', (req, res) => {
  const db = readDb();
  db.projects = (db.projects || []).filter((p) => p.id !== req.params.id);
  db.items = (db.items || []).map((it) =>
    it.projectId === req.params.id ? { ...it, projectId: '' } : it
  );
  writeDb(db);
  res.json({ ok: true });
});

app.get('/api/projects/:id/brief', (req, res) => {
  const db = readDb();
  const project = (db.projects || []).find((p) => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const itemSet = new Set(project.itemIds || []);
  const colSet = new Set(project.collectionIds || []);
  const linkedCols = (db.collections || []).filter((c) => colSet.has(c.id));
  const projectItems = (db.items || []).filter((it) => {
    if (it.projectId === project.id || itemSet.has(it.id)) return true;
    for (const c of linkedCols) {
      if (c.isSmart) {
        if (String(c.smartScope || 'all').toLowerCase() === 'discover') continue;
        if (matchesSmartRules(it, c.rules)) return true;
      } else if (itemInCollection(it, c.id)) {
        return true;
      }
    }
    return false;
  });
  const promptSet = new Set(project.promptIds || []);
  const projectPrompts = (db.prompts || []).filter((p) => promptSet.has(p.id));
  res.json({
    project,
    collections: linkedCols,
    prompts: projectPrompts,
    itemCount: projectItems.length,
    items: projectItems.slice(0, 60),
  });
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
  const { url, collectionId = '', palette = [], workspace = 'My Workspace' } = req.body || {};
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

// Update item (tags, title, palette, favorite, collectionIds, notes, properties, hidden)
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

  if (patch.properties && typeof patch.properties === 'object') {
    patch.properties = normalizeProperties(patch.properties, db.items[idx]);
  }
  if ('hidden' in patch) {
    patch.hidden = Boolean(patch.hidden);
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

// Bulk item operations
app.post('/api/items/bulk', (req, res) => {
  const { action, ids = [], collectionId = '', fromCollectionId = '' } = req.body || {};
  const validActions = new Set([
    'add_collection',
    'move_collection',
    'remove_collection',
    'hide',
    'unhide',
    'delete',
  ]);
  if (!validActions.has(action)) {
    return res.status(400).json({ error: 'Invalid bulk action' });
  }
  if (!Array.isArray(ids)) {
    return res.status(400).json({ error: 'ids must be an array' });
  }
  if ((action === 'add_collection' || action === 'move_collection') && !collectionId) {
    return res.status(400).json({ error: 'collectionId required' });
  }

  const db = readDb();
  const idSet = new Set(ids.filter(Boolean));
  if (idSet.size === 0) {
    return res.json({ ok: true, count: 0 });
  }

  const now = new Date().toISOString();
  let count = 0;

  if (action === 'delete') {
    const toDelete = (db.items || []).filter((it) => idSet.has(it.id));
    const remainingItems = (db.items || []).filter((it) => !idSet.has(it.id));
    const discoverItems = getDiscoverCacheItems();
    const uploadsRoot = path.resolve(UPLOADS_DIR);
    for (const item of toDelete) {
      count++;
      if (item.localFile) {
        const fn = path.basename(item.localFile);
        const filePath = path.resolve(uploadsRoot, fn);
        const usedByVault = remainingItems.some(
          (it) => it.localFile === fn || it.mediaUrl === `/uploads/${fn}`
        );
        const usedByDiscover = discoverItems.some(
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
    }
    db.items = remainingItems;
  } else {
    db.items = (db.items || []).map((it) => {
      if (!idSet.has(it.id)) return it;
      count++;
      const existingIds = Array.isArray(it.collectionIds)
        ? it.collectionIds.filter(Boolean)
        : it.collectionId
        ? [it.collectionId]
        : [];

      if (action === 'add_collection') {
        const nextIds = Array.from(new Set([...existingIds, collectionId]));
        return {
          ...it,
          collectionIds: nextIds,
          collectionId: it.collectionId || nextIds[0] || '',
          updatedAt: now,
        };
      }
      if (action === 'move_collection') {
        const filtered = fromCollectionId
          ? existingIds.filter((cid) => cid !== fromCollectionId)
          : [];
        const nextIds = Array.from(new Set([...filtered, collectionId]));
        return {
          ...it,
          collectionIds: nextIds,
          collectionId,
          updatedAt: now,
        };
      }
      if (action === 'remove_collection') {
        const target = collectionId || fromCollectionId;
        const nextIds = target ? existingIds.filter((cid) => cid !== target) : [];
        return {
          ...it,
          collectionIds: nextIds,
          collectionId: nextIds[0] || '',
          updatedAt: now,
        };
      }
      if (action === 'hide') {
        return { ...it, hidden: true, updatedAt: now };
      }
      if (action === 'unhide') {
        return { ...it, hidden: false, updatedAt: now };
      }
      return it;
    });
  }

  writeDb(db);
  res.json({ ok: true, count });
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
  const { query } = req.body || {};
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

  // If user pasted a GitHub repository URL, automatically resolve its official live website
  // from the GitHub repo homepage/description or README.md (falling back to GitHub if none).
  let resolvedName = name?.trim() || '';
  let resolvedDesc = description.trim();
  try {
    const gh = await resolveGitHubHomepage(normalizedUrl);
    if (gh.isGitHub) {
      normalizedUrl = gh.resolvedUrl;
      if (!resolvedName && gh.repoName) resolvedName = gh.repoName;
      if (!resolvedDesc && gh.description) resolvedDesc = gh.description;
      host = new URL(normalizedUrl).hostname.replace(/^www\./, '');
    }
  } catch {
    // keep normalizedUrl fallback
  }

  let ogImage = '';
  let ogDesc = resolvedDesc;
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
    name: resolvedName || host,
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
  if (req.query.reload === '1') {
    await reloadDiscoverCacheFromDisk(true);
    return res.json({ items: getDiscoverCacheItems() });
  }
  const force = req.query.refresh === '1';
  if (force && req.query.async === '1') {
    getDiscoverFeed(db, true).catch(() => {});
    return res.json({ started: true, progress: getCrawlProgress() });
  }
  const items = await getDiscoverFeed(db, force);
  res.json({ items });
});

app.get('/api/discover/progress', (_req, res) => {
  res.json(getCrawlProgress());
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
  const { item, collectionId = '', workspace = 'My Workspace' } = req.body || {};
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

  ensureItemProperties(saved);
  db.items.unshift(saved);
  writeDb(db);
  res.json({ item: saved });
});

// Add note (for MCP designmedia_add_note)
app.post('/api/items/note', (req, res) => {
  const { title, description, tags = [], collectionId = '' } = req.body || {};
  const db = readDb();
  const item = ensureItemProperties({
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
  });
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
      try {
        const db = readDb();
        const status = await getOllamaStatus(db.settings?.aiEndpoint, true);
        if (!res.headersSent) {
          res.json({ ok: status.connected, models: status.models || [] });
        }
      } catch (err) {
        if (!res.headersSent) {
          res.status(500).json({ ok: false, error: err.message });
        }
      }
    }, 1800);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ ok: false, error: err.message });
    }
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
      signal: AbortSignal.timeout(120000),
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
  const mcpPath = path.join(process.cwd(), 'mcp', 'designmedia-mcp.js');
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
      'designmedia_search',
      'designmedia_list_collections',
      'designmedia_get_collection_items',
      'designmedia_list_projects',
      'designmedia_get_project_brief',
      'designmedia_save_link',
      'designmedia_add_note',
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

// X Bookmarks Sync, Smart Triage & Extension API
const EXTENSION_DIR = path.join(__dirname, '..', 'extension');

app.get('/api/x-bookmarks', async (_req, res) => {
  const db = readDb();
  const xb = db.xBookmarks || {};
  let electronAuth = { available: false, loggedIn: false };
  if (typeof global.designmediaXBookmarks?.checkAuth === 'function') {
    try {
      const auth = await global.designmediaXBookmarks.checkAuth();
      electronAuth = { available: true, ...auth };
    } catch {
      electronAuth = { available: true, loggedIn: false };
    }
  }
  res.json({
    inbox: xb.inbox || [],
    recentAutoImported: xb.recentAutoImported || [],
    processedCount: (xb.processedIds || []).length,
    lastSyncAt: xb.lastSyncAt || null,
    lastSyncSource: xb.lastSyncSource || null,
    lastSyncStats: xb.lastSyncStats || null,
    settings: xb.settings || {},
    syncStatus: getSyncStatus(),
    electronAuth,
    extensionPath: EXTENSION_DIR,
  });
});

app.get('/api/x-bookmarks/status', (req, res) => {
  const db = readDb();
  const origin = String(req.headers.origin || '');
  if (
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('edge-extension://') ||
    origin.startsWith('moz-extension://') ||
    req.query.ext === '1'
  ) {
    if (!db.settings) db.settings = {};
    db.settings.lastExtensionPingAt = new Date().toISOString();
    writeDb(db);
  }
  const xb = db.xBookmarks || {};
  const inbox = xb.inbox || [];
  res.json({
    ok: true,
    connected: true,
    syncStatus: getSyncStatus(),
    inboxReviewCount: inbox.filter((i) => i.bucket === 'review').length,
    inboxFilteredCount: inbox.filter((i) => i.bucket === 'filtered').length,
    processedCount: (xb.processedIds || []).length,
    lastSyncAt: xb.lastSyncAt || null,
    collections: (db.collections || []).map((c) => ({ id: c.id, name: c.name, color: c.color })),
    defaultCollectionId: xb.settings?.defaultCollectionId || '',
    settings: xb.settings || {},
  });
});

// Live Setup Checklist status for bottom-left Help & Setup popover
app.get('/api/setup/checklist', async (_req, res) => {
  const db = readDb();
  const activeAi = await getActiveAiSummary(db.settings);
  let xLoggedIn = false;
  if (typeof global.designmediaXBookmarks?.checkAuth === 'function') {
    try {
      const auth = await global.designmediaXBookmarks.checkAuth();
      xLoggedIn = Boolean(auth?.loggedIn);
    } catch {
      xLoggedIn = false;
    }
  }
  const manual = db.settings?.setupChecklistDone || {};
  const items = db.items || [];
  const hasX = Boolean(
    xLoggedIn ||
      db.xBookmarks?.lastSyncAt ||
      items.some((i) => i.platform === 'x') ||
      manual.x
  );
  const hasPinterest = Boolean(
    items.some((i) => i.platform === 'pinterest') || manual.pinterest
  );
  const hasExtension = Boolean(db.settings?.lastExtensionPingAt || manual.extension);

  const steps = [
    {
      id: 'localhost',
      title: 'Localhost server running',
      desc: `Connected on 127.0.0.1:${PORT}`,
      done: true,
      action: null,
    },
    {
      id: 'ai',
      title: 'Connect an AI Provider',
      desc: activeAi.connected
        ? `${activeAi.label}${activeAi.model ? ` (${activeAi.model})` : ''}`
        : 'OpenRouter OAuth, ChatGPT, Claude, Gemini, CLI, or Local Ollama',
      done: Boolean(activeAi.connected || manual.ai),
      action: 'settings:ai',
    },
    {
      id: 'extension',
      title: 'Install Browser Extension',
      desc: 'Save 1-click from X, Pinterest, Dribbble & sync boards/bookmarks',
      done: hasExtension,
      action: 'xbookmarks:extension',
    },
    {
      id: 'x',
      title: 'Connect X (Twitter) Bookmarks',
      desc: hasX
        ? 'X connected or bookmarks synced'
        : 'Sign in inside DesignMedia or sync via extension',
      done: hasX,
      action: 'xbookmarks',
    },
    {
      id: 'pinterest',
      title: 'Import from Pinterest',
      desc: hasPinterest
        ? 'Pinterest pins imported to your vault'
        : 'Use the browser extension on Pinterest to save Pins or whole Boards',
      done: hasPinterest,
      action: 'xbookmarks:extension',
    },
    {
      id: 'mcp',
      title: 'Connect AI Coding Agent (MCP)',
      desc: 'Give Cursor, Claude Code, or Antigravity access to your vault',
      done: Boolean(manual.mcp),
      action: 'settings:mcp',
    },
  ];

  const remainingCount = steps.filter((s) => !s.done).length;
  res.json({
    steps,
    remainingCount,
    completedCount: steps.length - remainingCount,
    totalCount: steps.length,
    dismissed: Boolean(db.settings?.setupChecklistDismissed),
  });
});

// Multi-platform Extension Save (Pinterest, Dribbble, Web)
app.post('/api/extension/save-visual', async (req, res) => {
  const {
    platform = 'web',
    url = '',
    title = '',
    description = '',
    imageUrl = '',
    fallbackImageUrl = '',
    collectionId = '',
    workspace = 'My Workspace',
    saveAsSite = false,
  } = req.body || {};

  const db = readDb();
  if (!db.settings) db.settings = {};
  db.settings.lastExtensionPingAt = new Date().toISOString();

  if (saveAsSite && url) {
    let normalizedUrl = String(url).trim();
    if (!/^https?:\/\//i.test(normalizedUrl)) normalizedUrl = 'https://' + normalizedUrl;
    const check = await validatePublicUrl(normalizedUrl);
    if (!check.valid) return res.status(400).json({ ok: false, error: `Blocked URL (${check.reason})` });

    let host = 'Site';
    try {
      host = new URL(normalizedUrl).hostname.replace(/^www\./, '');
    } catch {
      // ignore
    }
    if (!Array.isArray(db.sites)) db.sites = [];
    const existing = db.sites.find((s) => {
      try {
        return new URL(s.url).hostname.replace(/^www\./, '') === host;
      } catch {
        return false;
      }
    });
    if (existing) {
      writeDb(db);
      return res.json({ ok: true, destination: 'site', record: existing, duplicate: true });
    }
    const site = {
      id: `site-${uuidv4().slice(0, 8)}`,
      name: (title || host).slice(0, 64),
      url: normalizedUrl,
      description: (description || `Saved from browser (${host})`).slice(0, 180),
      category: 'UI component',
      ogImage: imageUrl || fallbackImageUrl || '',
    };
    db.sites.unshift(site);
    writeDb(db);
    return res.json({ ok: true, destination: 'site', record: site, duplicate: false });
  }

  // Deduplicate by sourceUrl or originalMediaUrl
  const existingItem = (db.items || []).find(
    (it) =>
      (url && it.sourceUrl === url) ||
      (imageUrl && (it.originalMediaUrl === imageUrl || it.mediaUrl === imageUrl))
  );
  if (existingItem) {
    writeDb(db);
    return res.json({ ok: true, destination: 'media', record: existingItem, duplicate: true });
  }

  let downloaded = null;
  if (imageUrl) {
    downloaded = await downloadMediaLocally(imageUrl).catch(() => null);
  }
  if (!downloaded && fallbackImageUrl && fallbackImageUrl !== imageUrl) {
    downloaded = await downloadMediaLocally(fallbackImageUrl).catch(() => null);
  }

  // If no direct image was passed (e.g. generic webpage), fall back to ingestUrl
  let scraped = null;
  if (!downloaded && !imageUrl && url) {
    try {
      scraped = await ingestUrl(url, { downloadMedia: true });
    } catch {
      // ignore
    }
  }

  const finalMediaUrl = downloaded?.mediaUrl || scraped?.mediaUrl || fallbackImageUrl || imageUrl || '';
  const finalLocalFile = downloaded?.filename || scraped?.localFile || '';
  const finalMediaType = downloaded?.mediaType || scraped?.mediaType || (finalMediaUrl ? 'image' : 'social');
  const targetCol = collectionId || db.xBookmarks?.settings?.defaultCollectionId || '';

  let item = {
    id: uuidv4(),
    type: finalMediaType === 'video' ? 'video' : finalMediaUrl ? 'image' : 'link',
    title: (title || scraped?.title || `${platform.charAt(0).toUpperCase() + platform.slice(1)} Reference`).slice(0, 80),
    description: (description || scraped?.description || '').slice(0, 400),
    sourceUrl: url || scraped?.sourceUrl || '',
    platform: platform || scraped?.platform || 'web',
    category: finalMediaType === 'video' ? 'Motion / Video' : 'UI Component',
    tags: Array.from(new Set([platform, 'extension'].filter(Boolean))),
    palette: [],
    collectionId: targetCol,
    collectionIds: targetCol ? [targetCol] : [],
    workspace,
    favorite: false,
    localFile: finalLocalFile,
    mediaUrl: finalMediaUrl,
    originalMediaUrl: imageUrl || fallbackImageUrl || '',
    mediaType: finalMediaType,
    notes: '',
    aiSource: 'extension-save',
    createdAt: new Date().toISOString(),
  };

  if (db.settings?.autoAnalyze !== false) {
    try {
      const analyzed = await analyzeWithOllama(item, db.settings);
      item = { ...item, ...analyzed };
    } catch {
      item = { ...item, ...localHeuristicAnalyze(item) };
    }
  } else {
    item = { ...item, ...localHeuristicAnalyze(item) };
  }

  db.items.unshift(item);
  writeDb(db);
  res.json({ ok: true, destination: 'media', record: item, duplicate: false });
});

// Bulk Pinterest Board / Saved Pins Import from Extension
app.post('/api/extension/import-pins', async (req, res) => {
  const { pins = [], collectionId = '', boardName = '', workspace = 'My Workspace' } = req.body || {};
  if (!Array.isArray(pins) || pins.length === 0) {
    return res.status(400).json({ ok: false, error: 'No Pinterest pins provided' });
  }

  const db = readDb();
  if (!db.settings) db.settings = {};
  db.settings.lastExtensionPingAt = new Date().toISOString();

  // Optionally reuse or create a collection matching the Pinterest board name if no collectionId was picked
  let targetCol = collectionId || db.xBookmarks?.settings?.defaultCollectionId || '';
  if (!targetCol && boardName && boardName.trim()) {
    const cleanBoard = boardName.trim().slice(0, 48);
    const existingCol = (db.collections || []).find(
      (c) => c.name.toLowerCase() === cleanBoard.toLowerCase()
    );
    if (existingCol) {
      targetCol = existingCol.id;
    } else {
      const newCol = {
        id: `col-${uuidv4().slice(0, 8)}`,
        name: cleanBoard,
        description: 'Imported from Pinterest board',
        color: '#ef4444',
        workspace,
        updatedAt: new Date().toISOString(),
      };
      db.collections.push(newCol);
      targetCol = newCol.id;
    }
  }

  const existingUrls = new Set(
    (db.items || [])
      .flatMap((it) => [it.sourceUrl, it.originalMediaUrl, it.mediaUrl])
      .filter(Boolean)
  );

  let imported = 0;
  let skipped = 0;
  for (const pin of pins.slice(0, 120)) {
    const pinUrl = String(pin.url || '').trim();
    const imgUrl = String(pin.imageUrl || '').trim();
    const fallbackUrl = String(pin.fallbackImageUrl || '').trim();
    if (!imgUrl && !fallbackUrl) {
      skipped++;
      continue;
    }
    if ((pinUrl && existingUrls.has(pinUrl)) || (imgUrl && existingUrls.has(imgUrl))) {
      skipped++;
      continue;
    }

    let downloaded = null;
    if (imgUrl) downloaded = await downloadMediaLocally(imgUrl).catch(() => null);
    if (!downloaded && fallbackUrl && fallbackUrl !== imgUrl) {
      downloaded = await downloadMediaLocally(fallbackUrl).catch(() => null);
    }

    const finalMediaUrl = downloaded?.mediaUrl || fallbackUrl || imgUrl;
    const item = {
      id: uuidv4(),
      type: downloaded?.mediaType === 'video' ? 'video' : 'image',
      title: String(pin.title || boardName || 'Pinterest Inspiration').slice(0, 80),
      description: String(pin.description || (boardName ? `From Pinterest board "${boardName}"` : 'Imported from Pinterest')).slice(0, 300),
      sourceUrl: pinUrl,
      platform: 'pinterest',
      category: 'UI Component',
      tags: Array.from(new Set(['pinterest', boardName ? boardName.toLowerCase().replace(/\W+/g, '-') : ''].filter(Boolean))),
      palette: [],
      collectionId: targetCol,
      collectionIds: targetCol ? [targetCol] : [],
      workspace,
      favorite: false,
      localFile: downloaded?.filename || '',
      mediaUrl: finalMediaUrl,
      originalMediaUrl: imgUrl || fallbackUrl,
      mediaType: downloaded?.mediaType || 'image',
      notes: '',
      aiSource: 'pinterest-import',
      createdAt: new Date().toISOString(),
    };

    const enriched = localHeuristicAnalyze(item);
    const finalItem = { ...item, ...enriched, tags: Array.from(new Set(['pinterest', ...(enriched.tags || [])])).slice(0, 8) };
    db.items.unshift(finalItem);
    if (pinUrl) existingUrls.add(pinUrl);
    if (imgUrl) existingUrls.add(imgUrl);
    imported++;
  }

  writeDb(db);
  res.json({ ok: true, imported, skipped, collectionId: targetCol });
});

app.put('/api/x-bookmarks/settings', (req, res) => {
  const db = readDb();
  db.xBookmarks.settings = {
    ...(db.xBookmarks.settings || {}),
    ...(req.body || {}),
  };
  writeDb(db);
  res.json({ ok: true, settings: db.xBookmarks.settings });
});

app.post('/api/x-bookmarks/ingest', async (req, res) => {
  const { bookmarks, urls, source = 'extension', workspace = 'My Workspace', forceReprocess = false } = req.body || {};

  let list = Array.isArray(bookmarks) ? bookmarks : [];

  // Also support pasting plain X URLs (enriched via fxtwitter)
  if (list.length === 0 && Array.isArray(urls) && urls.length > 0) {
    for (const rawUrl of urls.slice(0, 60)) {
      const tweetId = extractTweetIdFromUrl(rawUrl);
      if (!tweetId) continue;
      try {
        const scraped = await ingestUrl(rawUrl, { downloadMedia: false });
        list.push({
          tweetId,
          url: rawUrl,
          authorName: scraped?.social?.authorName || scraped?.title || 'X User',
          authorHandle: scraped?.social?.authorHandle || '',
          authorAvatar: scraped?.social?.authorAvatar || '',
          text: scraped?.social?.text || scraped?.description || '',
          media: scraped?.mediaUrl
            ? [{ type: scraped.mediaType === 'video' ? 'video' : 'image', url: scraped.mediaUrl, posterUrl: scraped.mediaUrl }]
            : [],
          hasVideo: scraped?.mediaType === 'video',
          externalUrls: [],
          createdAt: scraped?.social?.postedAt || new Date().toISOString(),
        });
      } catch {
        list.push({ tweetId, url: rawUrl, text: '', media: [] });
      }
    }
  }

  if (list.length === 0) {
    return res.status(400).json({ error: 'No valid X bookmarks provided' });
  }

  try {
    const result = await ingestXBookmarksBatch(list, { source, workspace, forceReprocess });
    res.json(result);
  } catch (err) {
    updateSyncStatus({ running: false, phase: 'error', error: err.message });
    res.status(500).json({ error: err.message || 'Failed to ingest X bookmarks' });
  }
});

app.post('/api/x-bookmarks/quick-save', async (req, res) => {
  const { bookmark, url, destination = 'auto', collectionId = '', workspace = 'My Workspace' } = req.body || {};
  try {
    const payload = bookmark && typeof bookmark === 'object' ? bookmark : { url };
    const result = await quickSaveXPost(payload, { destination, collectionId, workspace });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'Failed to save X post' });
  }
});

app.post('/api/x-bookmarks/inbox/:tweetId/approve', async (req, res) => {
  const db = readDb();
  const tweetId = String(req.params.tweetId || '');
  const entry = (db.xBookmarks.inbox || []).find((x) => x.tweetId === tweetId);
  if (!entry) return res.status(404).json({ error: 'Bookmark not found in inbox' });

  try {
    const { destination, collectionId, siteUrl, promptContent, workspace = 'My Workspace' } = req.body || {};
    const result = await commitBookmarkToVault(entry, {
      destination: destination || (entry.destination === 'ignore' ? 'media' : entry.destination),
      collectionId,
      siteUrl,
      promptContent,
      workspace,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to import bookmark' });
  }
});

app.post('/api/x-bookmarks/inbox/approve-bulk', async (req, res) => {
  const { tweetIds = [], collectionId = '', workspace = 'My Workspace' } = req.body || {};
  const db = readDb();
  const results = [];
  for (const tid of tweetIds) {
    const entry = (db.xBookmarks.inbox || []).find((x) => x.tweetId === String(tid));
    if (!entry) continue;
    try {
      const r = await commitBookmarkToVault(entry, {
        destination: entry.destination === 'ignore' ? 'media' : entry.destination,
        collectionId,
        workspace,
      });
      results.push({ tweetId: tid, ok: true, destination: r.destination });
    } catch (err) {
      results.push({ tweetId: tid, ok: false, error: err.message });
    }
  }
  res.json({ ok: true, count: results.filter((r) => r.ok).length, results });
});

app.post('/api/x-bookmarks/inbox/:tweetId/dismiss', (req, res) => {
  const db = readDb();
  const tweetId = String(req.params.tweetId || '');
  db.xBookmarks.inbox = (db.xBookmarks.inbox || []).filter((x) => x.tweetId !== tweetId);
  recordProcessedId(db, tweetId);
  writeDb(db);
  res.json({ ok: true });
});

app.post('/api/x-bookmarks/inbox/clear', (req, res) => {
  const { bucket = 'filtered', resetHistory = false } = req.body || {};
  const db = readDb();
  const current = db.xBookmarks.inbox || [];
  if (bucket === 'all') {
    for (const it of current) recordProcessedId(db, it.tweetId);
    db.xBookmarks.inbox = [];
  } else {
    const toRemove = current.filter((it) => it.bucket === bucket);
    for (const it of toRemove) recordProcessedId(db, it.tweetId);
    db.xBookmarks.inbox = current.filter((it) => it.bucket !== bucket);
  }
  if (resetHistory) {
    db.xBookmarks.processedIds = [];
    db.xBookmarks.recentAutoImported = [];
  }
  writeDb(db);
  res.json({ ok: true, remaining: db.xBookmarks.inbox.length });
});

// Embedded Electron X Login & Sync endpoints
app.post('/api/x-bookmarks/electron/connect', async (_req, res) => {
  if (typeof global.designmediaXBookmarks?.openLogin !== 'function') {
    return res.status(400).json({ error: 'Embedded X login requires running DesignMedia desktop app (Electron).' });
  }
  try {
    const result = await global.designmediaXBookmarks.openLogin();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to open X login window' });
  }
});

app.post('/api/x-bookmarks/electron/disconnect', async (_req, res) => {
  if (typeof global.designmediaXBookmarks?.disconnect !== 'function') {
    return res.status(400).json({ error: 'Embedded X session not available.' });
  }
  try {
    await global.designmediaXBookmarks.disconnect();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/x-bookmarks/electron/sync', async (req, res) => {
  if (typeof global.designmediaXBookmarks?.syncBookmarks !== 'function') {
    return res.status(400).json({ error: 'Embedded X sync requires running DesignMedia desktop app (Electron).' });
  }
  if (getSyncStatus().running) {
    return res.status(409).json({ error: 'An X bookmarks sync is already running.' });
  }
  const { maxCount = 50, workspace = 'My Workspace', showWindow = false } = req.body || {};
  const db = readDb();
  const knownIds = new Set([
    ...(db.xBookmarks.processedIds || []),
    ...(db.xBookmarks.inbox || []).map((i) => i.tweetId),
  ]);

  updateSyncStatus({
    running: true,
    source: 'electron',
    phase: 'collecting',
    message: 'Opening X Bookmarks session...',
    collected: 0,
    processed: 0,
    total: 0,
    autoImported: 0,
    review: 0,
    filtered: 0,
    skipped: 0,
    error: '',
    startedAt: new Date().toISOString(),
    finishedAt: null,
  });

  // Run async in background and respond immediately so UI polls live progress cleanly
  res.json({ ok: true, started: true });

  try {
    const collected = await global.designmediaXBookmarks.syncBookmarks({
      maxCount: Math.max(10, Math.min(250, Number(maxCount) || 50)),
      knownIds,
      showWindow: Boolean(showWindow),
      onProgress: (p) => {
        updateSyncStatus({
          phase: p.phase || 'collecting',
          collected: p.collected ?? syncStateCollected(p),
          message: p.message || 'Collecting bookmarks from X...',
        });
      },
    });

    if (collected.authRequired) {
      updateSyncStatus({
        running: false,
        phase: 'auth-required',
        error: 'Not logged into X. Click "Connect X Account" to sign in first.',
        message: 'X login required',
        finishedAt: new Date().toISOString(),
      });
      return;
    }

    if (!collected.bookmarks || collected.bookmarks.length === 0) {
      updateSyncStatus({
        running: false,
        phase: 'done',
        message: 'No new X bookmarks found.',
        finishedAt: new Date().toISOString(),
      });
      return;
    }

    await ingestXBookmarksBatch(collected.bookmarks, {
      source: 'electron',
      workspace,
    });
  } catch (err) {
    updateSyncStatus({
      running: false,
      phase: 'error',
      error: err.message || 'X bookmarks sync failed',
      message: err.message || 'X bookmarks sync failed',
      finishedAt: new Date().toISOString(),
    });
  }
});

function syncStateCollected(p) {
  return typeof p?.collected === 'number' ? p.collected : getSyncStatus().collected;
}

app.post('/api/x-bookmarks/electron/cancel', (_req, res) => {
  try {
    global.designmediaXBookmarks?.cancelSync?.();
  } catch {
    // ignore
  }
  updateSyncStatus({
    running: false,
    phase: 'cancelled',
    message: 'Sync cancelled',
    finishedAt: new Date().toISOString(),
  });
  res.json({ ok: true });
});

app.post('/api/x-bookmarks/open-extension-folder', (_req, res) => {
  if (!fs.existsSync(EXTENSION_DIR)) {
    return res.status(404).json({ error: 'Extension folder not found' });
  }
  if (typeof global.designmediaOpenPath === 'function') {
    global.designmediaOpenPath(EXTENSION_DIR);
    return res.json({ ok: true, path: EXTENSION_DIR });
  }
  if (process.platform === 'win32') {
    spawn('explorer.exe', [EXTENSION_DIR], { detached: true, stdio: 'ignore' }).unref();
  }
  res.json({ ok: true, path: EXTENSION_DIR });
});

// Public MCP-friendly local search endpoint for external local agents (Claude Code, Cursor, etc.)
app.get(['/api/search', '/api/designmedia_search'], (req, res) => {
  const db = readDb();
  const q = String(req.query.q || '').trim().toLowerCase();
  const typeStr = String(req.query.type || '').trim();
  const sectionStr = String(req.query.section || '').trim().toLowerCase();
  const styleStr = String(req.query.style || '').trim().toLowerCase();
  const platformStr = String(req.query.platform || '').trim().toLowerCase();
  const motionStr = String(req.query.motion || '').trim().toLowerCase();
  const hasMobileMockup =
    req.query.hasMobileMockup === '1' || req.query.hasMobileMockup === 'true';
  const projectId = String(req.query.projectId || '').trim();
  const scope = String(req.query.scope || 'all').trim().toLowerCase();
  const colorStr = String(req.query.color || '').trim().toLowerCase();
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 20;

  let pool =
    scope === 'discover'
      ? [...getDiscoverCacheItems()]
      : scope === 'library'
      ? [...(db.items || [])]
      : [...(db.items || []), ...getDiscoverCacheItems()];

  if (projectId) {
    const proj = (db.projects || []).find((p) => p.id === projectId);
    if (!proj) {
      return res.json({ count: 0, items: [] });
    }
    const idSet = new Set(proj.itemIds || []);
    const colSet = new Set(proj.collectionIds || []);
    const linkedCols = (db.collections || []).filter((c) => colSet.has(c.id));
    pool = pool.filter((it) => {
      if (it.projectId === projectId || idSet.has(it.id)) return true;
      for (const c of linkedCols) {
        if (c.isSmart) {
          const cScope = String(c.smartScope || 'all').toLowerCase();
          if (cScope === 'discover' && !it.isDiscover) continue;
          if (cScope === 'library' && it.isDiscover) continue;
          if (matchesSmartRules(it, c.rules)) return true;
        } else if (itemInCollection(it, c.id)) {
          return true;
        }
      }
      return false;
    });
  }

  const hasStructuredFilter = Boolean(
    typeStr || sectionStr || styleStr || platformStr || motionStr || hasMobileMockup
  );
  const rules = {
    ...(typeStr
      ? { types: typeStr.split(',').map((s) => canonicalizeDesignType(s.trim(), s.trim())) }
      : {}),
    ...(sectionStr ? { sections: sectionStr.split(',').map((s) => s.trim()) } : {}),
    ...(styleStr ? { styles: styleStr.split(',').map((s) => s.trim()) } : {}),
    ...(platformStr ? { platforms: platformStr.split(',').map((s) => s.trim()) } : {}),
    ...(motionStr ? { motions: motionStr.split(',').map((s) => s.trim()) } : {}),
    ...(hasMobileMockup ? { hasMobileMockup: true } : {}),
    match: 'all',
  };

  const matches = pool
    .filter((it) => {
      ensureItemProperties(it);
      if (hasStructuredFilter && !matchesSmartRules(it, rules)) return false;
      if (colorStr) {
        const hasColor = (it.palette || []).some((c) =>
          String(c).toLowerCase().includes(colorStr)
        );
        if (!hasColor) return false;
      }
      if (q) {
        const props = it.properties || {};
        const hay = `${it.title || ''} ${it.description || ''} ${it.category || ''} ${it.siteName || ''} ${props.section || ''} ${props.style || ''} ${props.platform || ''} ${props.motion || ''} ${(it.tags || []).join(' ')} ${(it.palette || []).join(' ')}`.toLowerCase();
        if (!q.split(/\s+/).every((term) => hay.includes(term))) return false;
      }
      return true;
    })
    .slice(0, limit);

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

// Express 5 JSON error handler
app.use((err, _req, res, _next) => {
  console.error('Unhandled server error:', err);
  if (res.headersSent) return;
  const status = err.status || err.statusCode || 500;
  res.status(status).json({ error: err.message || 'Internal server error' });
});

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
