const fs = require('fs');
const path = require('path');
const { UPLOADS_DIR } = require('./store');

let ollamaCache = { endpoint: '', ts: 0, result: null };

async function getOllamaStatus(endpoint = 'http://127.0.0.1:11434', force = false) {
  const base = endpoint.replace(/\/$/, '');
  const now = Date.now();
  if (!force && ollamaCache.endpoint === base && now - ollamaCache.ts < 15000 && ollamaCache.result) {
    return ollamaCache.result;
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`${base}/api/tags`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) {
      const result = { connected: false, models: [], error: `HTTP ${res.status}` };
      ollamaCache = { endpoint: base, ts: now, result };
      return result;
    }
    const data = await res.json();
    const models = (data.models || []).map((m) => ({
      name: m.name,
      size: m.size,
      isVision: /vision|llava|vl|gemma3|minicpm|moondream/i.test(m.name),
    }));
    const result = { connected: true, models };
    ollamaCache = { endpoint: base, ts: now, result };
    return result;
  } catch (err) {
    const result = { connected: false, models: [], error: err.message };
    ollamaCache = { endpoint: base, ts: now, result };
    return result;
  }
}

function pickBestModel(models, preferredModel) {
  if (preferredModel && models.some((m) => m.name === preferredModel)) {
    return preferredModel;
  }
  const vision = models.find((m) => m.isVision);
  if (vision) return vision.name;
  return models[0]?.name || '';
}

function localHeuristicAnalyze(item) {
  const text = `${item.title || ''} ${item.description || ''} ${item.sourceUrl || ''} ${item.notes || ''}`.toLowerCase();
  const tags = new Set(Array.isArray(item.tags) ? item.tags : []);

  let category = item.category || 'UI Component';
  if (item.mediaType === 'video' || item.platform === 'youtube' || /motion|3d|animation|reel|video/.test(text)) {
    category = 'Motion / Video';
    tags.add('motion');
  } else if (item.platform === 'x' || item.platform === 'instagram' || item.platform === 'tiktok') {
    category = 'Social Post';
    tags.add(item.platform);
  } else if (/landing|hero|saas|website|framer|webflow/.test(text)) {
    category = 'Landing Page';
    tags.add('landing-page');
  } else if (/mobile|ios|android|app|screen/.test(text)) {
    category = 'Mobile App';
    tags.add('mobile-ui');
  } else if (/brand|logo|identity|typography|poster/.test(text)) {
    category = 'Branding';
    tags.add('branding');
  }

  const keywordMap = [
    ['dark', 'dark-mode'],
    ['minimal', 'minimal'],
    ['glass', 'glassmorphism'],
    ['bento', 'bento-grid'],
    ['3d', '3d'],
    ['gradient', 'gradient'],
    ['dashboard', 'dashboard'],
    ['card', 'cards'],
    ['font', 'typography'],
    ['type', 'typography'],
    ['ai', 'ai-ui'],
    ['dribbble', 'dribbble'],
    ['figma', 'figma'],
    ['github', 'open-source'],
  ];

  for (const [kw, tag] of keywordMap) {
    if (text.includes(kw)) tags.add(tag);
  }

  if (item.platform && item.platform !== 'local' && item.platform !== 'web') {
    tags.add(item.platform);
  }
  if (tags.size === 0) {
    tags.add('inspiration');
    tags.add('reference');
  }

  return {
    title: item.title || 'Untitled Reference',
    description: item.description || 'Saved locally in DesignMedia.',
    category,
    tags: Array.from(tags).slice(0, 8),
    aiSource: 'local-analyzer',
  };
}

async function analyzeWithOllama(item, settings) {
  const endpoint = (settings?.aiEndpoint || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const status = await getOllamaStatus(endpoint);
  if (!status.connected || status.models.length === 0) {
    return localHeuristicAnalyze(item);
  }

  const modelName = pickBestModel(status.models, settings?.aiModel);
  const modelMeta = status.models.find((m) => m.name === modelName);
  const useVision = Boolean(modelMeta?.isVision && item.localFile && item.mediaType === 'image');

  let images = undefined;
  if (useVision) {
    const filePath = path.join(UPLOADS_DIR, item.localFile);
    if (fs.existsSync(filePath)) {
      const ext = path.extname(filePath).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        images = [fs.readFileSync(filePath).toString('base64')];
      }
    }
  }

  const prompt = `You are DesignMedia, a sharp design-director AI organizing a personal visual inspiration library.
Analyze this saved reference and respond ONLY with valid JSON (no markdown fences) with keys:
- "title": short crisp title (3-6 words)
- "description": 1-2 sentence design breakdown (layout, style, mood, UI details)
- "category": one of ["Landing Page", "Mobile App", "UI Component", "Branding", "Motion / Video", "Social Post", "3D / Illustration"]
- "tags": array of 4-6 lowercase hyphenated tags (e.g. ["dark-mode", "bento-grid", "typography"])

Context:
Existing title: ${item.title || 'None'}
Source URL: ${item.sourceUrl || 'Local upload'}
Platform: ${item.platform || 'local'}
Caption/Description: ${item.description || 'None'}
Extracted Palette: ${(item.palette || []).join(', ')}`;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const res = await fetch(`${endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: modelName,
        stream: false,
        format: 'json',
        messages: [
          {
            role: 'user',
            content: prompt,
            ...(images ? { images } : {}),
          },
        ],
      }),
    });
    clearTimeout(timeout);

    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    const content = data.message?.content || '';
    const parsed = JSON.parse(content);

    return {
      title: parsed.title || item.title || 'Untitled Reference',
      description: parsed.description || item.description || '',
      category: parsed.category || 'UI Component',
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.map((t) => String(t).toLowerCase().trim().replace(/\s+/g, '-')).slice(0, 8)
        : localHeuristicAnalyze(item).tags,
      aiSource: `ollama:${modelName}`,
    };
  } catch (err) {
    console.warn('Ollama analyze fallback:', err.message);
    return localHeuristicAnalyze(item);
  }
}

async function chatWithVault(query, items, settings) {
  const q = query.toLowerCase();
  const terms = q.split(/\s+/).filter((t) => t.length > 1);

  // Score local items for relevance
  const scored = items
    .map((item) => {
      const hay = `${item.title} ${item.description} ${item.category} ${(item.tags || []).join(' ')} ${(item.palette || []).join(' ')} ${item.notes || ''} ${item.platform || ''}`.toLowerCase();
      let score = 0;
      for (const t of terms) {
        if (hay.includes(t)) score += 2;
        if ((item.tags || []).some((tag) => tag.includes(t))) score += 2;
      }
      if (item.favorite && q.includes('fav')) score += 3;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score);

  const topMatches = scored.filter((s) => s.score > 0).slice(0, 6).map((s) => s.item);

  const endpoint = (settings?.aiEndpoint || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const status = await getOllamaStatus(endpoint);

  if (status.connected && status.models.length > 0) {
    const modelName = pickBestModel(status.models, settings?.aiModel);
    const librarySummary = items.slice(0, 40).map((it) => ({
      id: it.id,
      title: it.title,
      category: it.category,
      tags: it.tags,
      palette: it.palette,
      platform: it.platform,
    }));

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      const res = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: modelName,
          stream: false,
          format: 'json',
          messages: [
            {
              role: 'system',
              content:
                'You are DesignMedia AI. Answer the user concisely about their personal design library and return matching item IDs. Respond ONLY with JSON: {"answer": "...", "matchedIds": ["..."]}.',
            },
            {
              role: 'user',
              content: `Query: ${query}\n\nLibrary:\n${JSON.stringify(librarySummary)}`,
            },
          ],
        }),
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = await res.json();
        const parsed = JSON.parse(data.message?.content || '{}');
        const matchedItems = Array.isArray(parsed.matchedIds)
          ? items.filter((it) => parsed.matchedIds.includes(it.id))
          : topMatches;
        return {
          answer: parsed.answer || 'Here are the closest matches from your local vault.',
          matchedIds: matchedItems.map((m) => m.id),
          source: `ollama:${modelName}`,
        };
      }
    } catch {
      // fall through to local response
    }
  }

  if (topMatches.length > 0) {
    return {
      answer: `Found ${topMatches.length} matching reference${topMatches.length > 1 ? 's' : ''} in your local vault for "${query}".`,
      matchedIds: topMatches.map((m) => m.id),
      source: 'local-search',
    };
  }

  return {
    answer: `No exact matches for "${query}" in your ${items.length} saved items. Try searching by tag, platform (x, youtube, dribbble), or connect Ollama for semantic taste queries.`,
    matchedIds: [],
    source: 'local-search',
  };
}

module.exports = {
  getOllamaStatus,
  analyzeWithOllama,
  chatWithVault,
  localHeuristicAnalyze,
};
