const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec, spawn } = require('child_process');
const { UPLOADS_DIR } = require('./store');
const {
  SECTION_OPTIONS,
  STYLE_OPTIONS,
  PLATFORM_OPTIONS,
  MOTION_OPTIONS,
  canonicalizeDesignType,
  inferStructuredProperties,
  normalizeProperties,
} = require('./schema');

let ollamaCache = { endpoint: '', ts: 0, result: null };
let cliCache = { ts: 0, result: null };
let pendingOpenRouterPkce = null;

const DEFAULT_MODELS = {
  openrouter: 'google/gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  gemini: 'gemini-2.5-flash',
  custom: 'gpt-4o-mini',
};

const PROVIDER_LABELS = {
  ollama: 'Local AI (Ollama)',
  openrouter: 'OpenRouter (OAuth)',
  openai: 'OpenAI (ChatGPT)',
  anthropic: 'Anthropic (Claude)',
  gemini: 'Google Gemini',
  'cli-claude': 'Claude Code CLI',
  'cli-codex': 'OpenAI Codex CLI',
  'cli-gemini': 'Gemini CLI',
  'cli-agy': 'Antigravity CLI (agy)',
  custom: 'Custom OpenAI API',
};

function base64UrlEncode(buf) {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function createOpenRouterAuthUrl(callbackUrl) {
  const verifier = base64UrlEncode(crypto.randomBytes(32));
  const challenge = base64UrlEncode(crypto.createHash('sha256').update(verifier).digest());
  pendingOpenRouterPkce = {
    verifier,
    createdAt: Date.now(),
  };
  const params = new URLSearchParams({
    callback_url: callbackUrl,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `https://openrouter.ai/auth?${params.toString()}`;
}

async function exchangeOpenRouterCode(code) {
  if (!code) throw new Error('Missing OAuth authorization code');
  if (!pendingOpenRouterPkce || Date.now() - pendingOpenRouterPkce.createdAt > 15 * 60 * 1000) {
    throw new Error('OAuth session expired. Please click Connect with OpenRouter again.');
  }
  const { verifier } = pendingOpenRouterPkce;
  pendingOpenRouterPkce = null;

  const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      code,
      code_verifier: verifier,
      code_challenge_method: 'S256',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.key) {
    throw new Error(data.error?.message || data.error || `OpenRouter OAuth failed (HTTP ${res.status})`);
  }
  return { key: data.key };
}

function findCliPath(binName) {
  return new Promise((resolve) => {
    const cmd = process.platform === 'win32' ? `where.exe ${binName}` : `which ${binName}`;
    exec(cmd, { timeout: 3000 }, (err, stdout) => {
      if (err || !stdout?.trim()) return resolve('');
      const lines = stdout
        .trim()
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      // Prefer .cmd or .exe on Windows
      const preferred =
        lines.find((l) => /\.(cmd|exe)$/i.test(l)) || lines[0] || '';
      resolve(preferred);
    });
  });
}

async function detectInstalledAiClis(force = false) {
  const now = Date.now();
  if (!force && cliCache.result && now - cliCache.ts < 30000) {
    return cliCache.result;
  }
  const [claude, codex, gemini, agy] = await Promise.all([
    findCliPath('claude'),
    findCliPath('codex'),
    findCliPath('gemini'),
    findCliPath('agy'),
  ]);
  const result = {
    'cli-claude': { installed: Boolean(claude), path: claude, bin: 'claude', label: 'Claude Code CLI' },
    'cli-codex': { installed: Boolean(codex), path: codex, bin: 'codex', label: 'OpenAI Codex CLI' },
    'cli-gemini': { installed: Boolean(gemini), path: gemini, bin: 'gemini', label: 'Gemini CLI' },
    'cli-agy': { installed: Boolean(agy), path: agy, bin: 'agy', label: 'Antigravity CLI (agy)' },
  };
  cliCache = { ts: now, result };
  return result;
}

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

function extractJsonObject(rawText) {
  const str = String(rawText || '').trim();
  if (!str) throw new Error('Empty AI response');
  try {
    return JSON.parse(str);
  } catch {
    // Strip markdown fences or surrounding chatter
    const fenced = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // fall through to brace extraction
      }
    }
    const start = str.indexOf('{');
    const end = str.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(str.slice(start, end + 1));
    }
    throw new Error('Could not parse JSON from AI response');
  }
}

async function getActiveAiSummary(settings = {}) {
  const provider = settings?.aiProvider || 'ollama';
  const conns = settings?.aiConnections || {};

  if (provider === 'ollama') {
    const status = await getOllamaStatus(settings?.aiEndpoint);
    const model = pickBestModel(status.models || [], settings?.aiModel);
    const modelMeta = (status.models || []).find((m) => m.name === model);
    return {
      provider: 'ollama',
      label: PROVIDER_LABELS.ollama,
      model: model || '',
      connected: Boolean(status.connected && status.models?.length > 0),
      isVision: Boolean(modelMeta?.isVision),
      models: status.models || [],
    };
  }

  if (provider === 'openrouter' || provider === 'openai' || provider === 'anthropic' || provider === 'gemini') {
    const cfg = conns[provider] || {};
    const apiKey = String(cfg.apiKey || '').trim();
    const model = String(cfg.model || DEFAULT_MODELS[provider] || '').trim();
    return {
      provider,
      label: PROVIDER_LABELS[provider] || provider,
      model,
      connected: Boolean(apiKey),
      isVision: true, // GPT-4o, Claude 3.5/4, Gemini 2.5, and OpenRouter default models all support Vision
      connectedVia: cfg.connectedVia || 'api-key',
    };
  }

  if (provider === 'custom') {
    const cfg = conns.custom || {};
    const baseUrl = String(cfg.baseUrl || '').trim();
    const model = String(cfg.model || DEFAULT_MODELS.custom).trim();
    return {
      provider: 'custom',
      label: PROVIDER_LABELS.custom,
      model,
      connected: Boolean(baseUrl && model),
      isVision: true,
    };
  }

  if (provider.startsWith('cli-')) {
    const clis = await detectInstalledAiClis();
    const info = clis[provider] || { installed: false, label: PROVIDER_LABELS[provider] || provider };
    return {
      provider,
      label: info.label,
      model: 'Account OAuth (CLI)',
      connected: Boolean(info.installed),
      isVision: false,
    };
  }

  return {
    provider,
    label: PROVIDER_LABELS[provider] || provider,
    model: '',
    connected: false,
    isVision: false,
  };
}

async function callOpenAiCompatible({ baseUrl, apiKey, model, systemPrompt, prompt, imageBase64, imageMimeType, extraHeaders = {}, timeoutMs = 28000 }) {
  const url = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
  const userContent = imageBase64
    ? [
        { type: 'text', text: prompt },
        {
          type: 'image_url',
          image_url: { url: `data:${imageMimeType || 'image/jpeg'};base64,${imageBase64}` },
        },
      ]
    : prompt;

  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({ role: 'user', content: userContent });

  const headers = {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    ...extraHeaders,
  };

  const body = {
    model,
    messages,
    temperature: 0.2,
    response_format: { type: 'json_object' },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify(body),
    });

    // Some OpenAI-compatible endpoints reject response_format: json_object — retry cleanly without it
    if (res.status === 400 || res.status === 422) {
      const errText = await res.text().catch(() => '');
      if (/response_format|json_object|structured_outputs/i.test(errText)) {
        delete body.response_format;
        res = await fetch(url, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify(body),
        });
      } else {
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180)}`);
      }
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || '';
    return extractJsonObject(content);
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropic({ apiKey, model, systemPrompt, prompt, imageBase64, imageMimeType, timeoutMs = 28000 }) {
  const contentBlocks = [];
  if (imageBase64) {
    contentBlocks.push({
      type: 'image',
      source: {
        type: 'base64',
        media_type: imageMimeType || 'image/jpeg',
        data: imageBase64,
      },
    });
  }
  contentBlocks.push({ type: 'text', text: prompt });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        max_tokens: 1024,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages: [{ role: 'user', content: contentBlocks }],
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Anthropic HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    const text = (data.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
    return extractJsonObject(text);
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini({ apiKey, model, systemPrompt, prompt, imageBase64, imageMimeType, timeoutMs = 28000 }) {
  const parts = [];
  if (imageBase64) {
    parts.push({
      inline_data: {
        mime_type: imageMimeType || 'image/jpeg',
        data: imageBase64,
      },
    });
  }
  parts.push({ text: systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('\n') || '';
    return extractJsonObject(text);
  } finally {
    clearTimeout(timer);
  }
}

function runOfficialCli(provider, fullPrompt, timeoutMs = 35000) {
  return new Promise(async (resolve, reject) => {
    const spec = {
      'cli-claude': { bin: 'claude', args: ['-p', '--output-format', 'text'] },
      'cli-codex': { bin: 'codex', args: ['exec', '-'] },
      'cli-gemini': { bin: 'gemini', args: ['-p', ''] },
      'cli-agy': { bin: 'agy', args: ['chat'] },
    }[provider];

    if (!spec) return reject(new Error(`Unsupported CLI provider: ${provider}`));

    const isWin = process.platform === 'win32';
    const resolvedBin = isWin ? await findCliPath(spec.bin) : '';
    const isExe = isWin && /\.exe$/i.test(resolvedBin);
    const cmd = isWin ? (isExe ? resolvedBin : 'cmd.exe') : spec.bin;
    const args = isWin ? (isExe ? spec.args : ['/c', spec.bin, ...spec.args]) : spec.args;

    const child = spawn(cmd, args, {
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new Error(`${spec.bin} CLI timed out`));
    }, timeoutMs);

    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) {
        return reject(new Error(stderr.trim().slice(0, 220) || `${spec.bin} exited with code ${code}`));
      }
      try {
        resolve(extractJsonObject(stdout));
      } catch (err) {
        reject(new Error(`Invalid JSON from ${spec.bin}: ${err.message}`));
      }
    });

    child.stdin.write(fullPrompt);
    child.stdin.end();
  });
}

/**
 * Unified AI JSON runner supporting Ollama, OpenRouter (OAuth), OpenAI, Anthropic, Gemini,
 * Custom OpenAI-compatible APIs, and official logged-in CLIs (Claude Code, Codex, Gemini, Agy).
 */
async function runAiJsonPrompt({
  systemPrompt = '',
  prompt,
  imageBase64 = '',
  imageMimeType = 'image/jpeg',
  settings = {},
  timeoutMs = 28000,
}) {
  const provider = settings?.aiProvider || 'ollama';
  const conns = settings?.aiConnections || {};

  if (provider === 'openrouter') {
    const cfg = conns.openrouter || {};
    if (!cfg.apiKey) throw new Error('OpenRouter is not connected');
    const model = cfg.model || DEFAULT_MODELS.openrouter;
    const parsed = await callOpenAiCompatible({
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: cfg.apiKey,
      model,
      systemPrompt,
      prompt,
      imageBase64,
      imageMimeType,
      extraHeaders: {
        'HTTP-Referer': 'http://127.0.0.1:3847',
        'X-Title': 'DesignMedia',
      },
      timeoutMs,
    });
    return { parsed, source: `openrouter:${model}${imageBase64 ? ':vision' : ''}` };
  }

  if (provider === 'openai') {
    const cfg = conns.openai || {};
    if (!cfg.apiKey) throw new Error('OpenAI API key is not configured');
    const model = cfg.model || DEFAULT_MODELS.openai;
    const parsed = await callOpenAiCompatible({
      baseUrl: 'https://api.openai.com/v1',
      apiKey: cfg.apiKey,
      model,
      systemPrompt,
      prompt,
      imageBase64,
      imageMimeType,
      timeoutMs,
    });
    return { parsed, source: `openai:${model}${imageBase64 ? ':vision' : ''}` };
  }

  if (provider === 'anthropic') {
    const cfg = conns.anthropic || {};
    if (!cfg.apiKey) throw new Error('Anthropic API key is not configured');
    const model = cfg.model || DEFAULT_MODELS.anthropic;
    const parsed = await callAnthropic({
      apiKey: cfg.apiKey,
      model,
      systemPrompt,
      prompt,
      imageBase64,
      imageMimeType,
      timeoutMs,
    });
    return { parsed, source: `anthropic:${model}${imageBase64 ? ':vision' : ''}` };
  }

  if (provider === 'gemini') {
    const cfg = conns.gemini || {};
    if (!cfg.apiKey) throw new Error('Gemini API key is not configured');
    const model = cfg.model || DEFAULT_MODELS.gemini;
    const parsed = await callGemini({
      apiKey: cfg.apiKey,
      model,
      systemPrompt,
      prompt,
      imageBase64,
      imageMimeType,
      timeoutMs,
    });
    return { parsed, source: `gemini:${model}${imageBase64 ? ':vision' : ''}` };
  }

  if (provider === 'custom') {
    const cfg = conns.custom || {};
    if (!cfg.baseUrl || !cfg.model) throw new Error('Custom OpenAI-compatible URL and model are required');
    const parsed = await callOpenAiCompatible({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey || '',
      model: cfg.model,
      systemPrompt,
      prompt,
      imageBase64,
      imageMimeType,
      timeoutMs,
    });
    return { parsed, source: `custom:${cfg.model}${imageBase64 ? ':vision' : ''}` };
  }

  if (provider.startsWith('cli-')) {
    const fullPrompt = systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt;
    const parsed = await runOfficialCli(provider, fullPrompt, Math.max(timeoutMs, 35000));
    return { parsed, source: provider };
  }

  // Default: Local Ollama
  const endpoint = (settings?.aiEndpoint || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const status = await getOllamaStatus(endpoint);
  if (!status.connected || status.models.length === 0) {
    throw new Error('Ollama is offline or has no installed models');
  }
  const modelName = pickBestModel(status.models, settings?.aiModel);
  const modelMeta = status.models.find((m) => m.name === modelName);
  const useVision = Boolean(modelMeta?.isVision && imageBase64);

  const messages = [];
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
  messages.push({
    role: 'user',
    content: prompt,
    ...(useVision ? { images: [imageBase64] } : {}),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${endpoint}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: modelName,
        stream: false,
        format: 'json',
        messages,
      }),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    const parsed = extractJsonObject(data.message?.content || '');
    return { parsed, source: `ollama:${modelName}${useVision ? ':vision' : ''}` };
  } finally {
    clearTimeout(timer);
  }
}

async function testAiConnection(provider, overrideConfig, currentSettings = {}) {
  const start = Date.now();
  const mergedSettings = {
    ...currentSettings,
    aiProvider: provider,
    ...(provider === 'ollama' && (overrideConfig?.aiEndpoint || overrideConfig?.endpoint || overrideConfig?.baseUrl)
      ? { aiEndpoint: overrideConfig.aiEndpoint || overrideConfig.endpoint || overrideConfig.baseUrl }
      : {}),
    ...(provider === 'ollama' && (overrideConfig?.aiModel || overrideConfig?.model)
      ? { aiModel: overrideConfig.aiModel || overrideConfig.model }
      : {}),
    aiConnections: {
      ...(currentSettings.aiConnections || {}),
      ...(overrideConfig ? { [provider]: { ...(currentSettings.aiConnections?.[provider] || {}), ...overrideConfig } } : {}),
    },
  };
  const { parsed, source } = await runAiJsonPrompt({
    prompt: 'Respond ONLY with valid JSON: {"ok": true, "status": "ready"}',
    settings: mergedSettings,
    timeoutMs: 18000,
  });
  return {
    ok: Boolean(parsed),
    source,
    latencyMs: Date.now() - start,
  };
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
    category: canonicalizeDesignType(category, 'UI component'),
    properties: inferStructuredProperties({ ...item, category, tags: Array.from(tags) }),
    tags: Array.from(tags).slice(0, 8),
    aiSource: 'local-analyzer',
  };
}

function readLocalImageBase64(localFile) {
  if (!localFile) return null;
  const filePath = path.join(UPLOADS_DIR, localFile);
  if (!fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
  };
  if (!mimeMap[ext]) return null;
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 8 * 1024 * 1024) return null;
    return {
      base64: fs.readFileSync(filePath).toString('base64'),
      mimeType: mimeMap[ext],
    };
  } catch {
    return null;
  }
}

async function analyzeWithOllama(item, settings) {
  const img = item.mediaType === 'image' ? readLocalImageBase64(item.localFile) : null;

  const prompt = `You are DesignMedia, a sharp design-director AI organizing a personal visual inspiration library.
Analyze this saved reference and respond ONLY with valid JSON (no markdown fences) with keys:
- "title": short crisp title (3-6 words)
- "description": 1-2 sentence design breakdown (layout, style, mood, UI details)
- "category": one of ["Landing page", "UI component", "Mobile app", "SaaS", "Launch video", "Branding", "Illustration", "Icon"]
- "properties": object with structured design metadata:
  - "section": one of ${JSON.stringify(SECTION_OPTIONS)} (or "" if N/A)
  - "style": one of ${JSON.stringify(STYLE_OPTIONS)} (or "" if N/A)
  - "platform": one of ${JSON.stringify(PLATFORM_OPTIONS)}
  - "motion": one of ${JSON.stringify(MOTION_OPTIONS)}
  - "hasMobileMockup": boolean
- "tags": array of 4-6 lowercase hyphenated tags (e.g. ["dark-mode", "bento-grid", "typography"])

Context:
Existing title: ${item.title || 'None'}
Source URL: ${item.sourceUrl || 'Local upload'}
Platform: ${item.platform || 'local'}
Caption/Description: ${item.description || 'None'}
Extracted Palette: ${(item.palette || []).join(', ')}`;

  try {
    const { parsed, source } = await runAiJsonPrompt({
      prompt,
      imageBase64: img?.base64 || '',
      imageMimeType: img?.mimeType || 'image/jpeg',
      settings,
      timeoutMs: 30000,
    });

    const resolvedCategory = canonicalizeDesignType(parsed.category || item.category, 'UI component');
    const resolvedTags = Array.isArray(parsed.tags)
      ? parsed.tags.map((t) => String(t).toLowerCase().trim().replace(/\s+/g, '-')).filter(Boolean).slice(0, 8)
      : localHeuristicAnalyze(item).tags;
    const rawProps = parsed.properties && typeof parsed.properties === 'object' ? { ...parsed.properties } : {};
    if (typeof rawProps.section === 'string' && rawProps.section.trim() === '') delete rawProps.section;
    if (typeof rawProps.style === 'string' && rawProps.style.trim() === '') delete rawProps.style;

    return {
      title: parsed.title || item.title || 'Untitled Reference',
      description: parsed.description || item.description || '',
      category: resolvedCategory,
      properties: normalizeProperties(rawProps, {
        ...item,
        title: parsed.title || item.title,
        description: parsed.description || item.description,
        category: resolvedCategory,
        tags: resolvedTags,
      }),
      tags: resolvedTags,
      aiSource: source,
    };
  } catch (err) {
    console.warn('AI analyze fallback:', err.message);
    return localHeuristicAnalyze(item);
  }
}

async function chatWithVault(query, items, settings) {
  const q = query.toLowerCase();
  const terms = q.split(/\s+/).filter((t) => t.length > 1);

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
  const topIds = new Set(topMatches.map((m) => m.id));
  const summaryPool = [...topMatches, ...items.filter((it) => !topIds.has(it.id))].slice(0, 40);

  const librarySummary = summaryPool.map((it) => ({
    id: it.id,
    title: it.title,
    category: it.category,
    tags: it.tags,
    palette: it.palette,
    platform: it.platform,
  }));

  try {
    const { parsed, source } = await runAiJsonPrompt({
      systemPrompt:
        'You are DesignMedia AI. Answer the user concisely about their personal design library and return matching item IDs. Respond ONLY with JSON: {"answer": "...", "matchedIds": ["..."]}.',
      prompt: `Query: ${query}\n\nLibrary:\n${JSON.stringify(librarySummary)}`,
      settings,
      timeoutMs: 25000,
    });
    const matchedItems = Array.isArray(parsed.matchedIds)
      ? items.filter((it) => parsed.matchedIds.includes(it.id))
      : topMatches;
    return {
      answer: parsed.answer || 'Here are the closest matches from your local vault.',
      matchedIds: matchedItems.map((m) => m.id),
      source,
    };
  } catch {
    // fall through to local response
  }

  if (topMatches.length > 0) {
    return {
      answer: `Found ${topMatches.length} matching reference${topMatches.length > 1 ? 's' : ''} in your local vault for "${query}".`,
      matchedIds: topMatches.map((m) => m.id),
      source: 'local-search',
    };
  }

  return {
    answer: `No exact matches for "${query}" in your ${items.length} saved items. Try searching by tag, platform (x, youtube, dribbble), or connect an AI provider in Settings for semantic taste queries.`,
    matchedIds: [],
    source: 'local-search',
  };
}

module.exports = {
  DEFAULT_MODELS,
  PROVIDER_LABELS,
  createOpenRouterAuthUrl,
  exchangeOpenRouterCode,
  detectInstalledAiClis,
  getOllamaStatus,
  getActiveAiSummary,
  runAiJsonPrompt,
  testAiConnection,
  analyzeWithOllama,
  chatWithVault,
  localHeuristicAnalyze,
};
