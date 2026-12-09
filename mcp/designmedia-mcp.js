#!/usr/bin/env node
/**
 * DesignMedia MCP Server (stdio JSON-RPC 2.0)
 * Works with Claude Desktop, Claude Code, Cursor, Windsurf, and Antigravity.
 */
const path = require('path');
const fs = require('fs');
const {
  matchesSmartRules,
  ensureItemProperties,
  canonicalizeDesignType,
} = require('../server/schema');

const VAULT_PATH = process.env.DESIGNMEDIA_DATA_DIR
  ? path.join(path.resolve(process.env.DESIGNMEDIA_DATA_DIR), 'vault.json')
  : path.join(__dirname, '..', 'data', 'vault.json');
const API_BASE = `http://127.0.0.1:${process.env.PORT || 3847}`;

function readVaultDirect() {
  try {
    if (fs.existsSync(VAULT_PATH)) {
      return JSON.parse(fs.readFileSync(VAULT_PATH, 'utf8'));
    }
  } catch {
    // ignore
  }
  return { items: [], collections: [] };
}

async function apiOrDirect(pathUrl, options) {
  try {
    const res = await fetch(`${API_BASE}${pathUrl}`, {
      ...options,
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => null);
    if (res.ok) return data;
    return {
      __httpError: true,
      status: res.status,
      error: data?.error || `HTTP ${res.status} ${res.statusText || 'Error'}`.trim(),
    };
  } catch {
    // app might be closed, fallback to direct file read for read ops
  }
  return null;
}

function itemInCollection(item, collectionId) {
  if (Array.isArray(item.collectionIds)) return item.collectionIds.includes(collectionId);
  return item.collectionId === collectionId;
}

const TOOLS = [
  {
    name: 'designmedia_search',
    description:
      'Search DesignMedia visual inspiration (personal library & Discover feed) by keyword, structured type, section, style, platform, motion, project, or hex color.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional keyword or hex color (e.g. "dark hero", "#2b7fff", "bento")' },
        type: { type: 'string', description: 'Design type filter (e.g. "Landing page", "UI component", "Mobile app", "SaaS", "Launch video", "Branding")' },
        section: { type: 'string', description: 'Page/UI section filter (e.g. "hero", "pricing", "features", "footer", "navbar", "dashboard", "modal", "chart")' },
        style: { type: 'string', description: 'Visual style filter (e.g. "dark", "light", "minimal", "glass", "bento", "3d", "gradient")' },
        platform: { type: 'string', description: 'Platform filter ("web", "ios", "android", "desktop")' },
        motion: { type: 'string', description: 'Motion filter ("static", "animated", "interactive", "video")' },
        hasMobileMockup: { type: 'boolean', description: 'Filter for items featuring a mobile mockup' },
        scope: { type: 'string', description: '"all" (default), "library", or "discover"' },
        projectId: { type: 'string', description: 'Optional project ID to scope results to a specific Project' },
        limit: { type: 'number', description: 'Max results to return (default 15)' },
      },
    },
  },
  {
    name: 'designmedia_list_projects',
    description: 'List all DesignMedia Projects with their IDs, descriptions, and linked collections/prompts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'designmedia_get_project_brief',
    description: 'Get the full Project Brief (linked references, collections, and prompts) for a specific DesignMedia Project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID (e.g. proj-12345678)' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'designmedia_list_collections',
    description: 'List all collections in your DesignMedia vault with their IDs and item counts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'designmedia_get_collection_items',
    description: 'Get all saved design references inside a specific DesignMedia collection.',
    inputSchema: {
      type: 'object',
      properties: {
        collectionId: { type: 'string', description: 'Collection ID (e.g. col-landing)' },
      },
      required: ['collectionId'],
    },
  },
  {
    name: 'designmedia_save_link',
    description:
      'Wrap and save a social media or web link (X/Twitter, YouTube, Reddit, Dribbble, etc.) into DesignMedia.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'URL to wrap and cache locally' },
        collectionId: { type: 'string', description: 'Optional collection ID to save into' },
      },
      required: ['url'],
    },
  },
  {
    name: 'designmedia_add_note',
    description: 'Save a design note, style guideline, or UI prompt into a DesignMedia collection.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        collectionId: { type: 'string' },
      },
      required: ['title', 'description'],
    },
  },
];

async function handleToolCall(name, args = {}) {
  if (name === 'designmedia_search') {
    const q = String(args.query || '').trim();
    const rawLimit = Number(args.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(200, Math.floor(rawLimit)) : 15;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (args.type) params.set('type', String(args.type));
    if (args.section) params.set('section', String(args.section));
    if (args.style) params.set('style', String(args.style));
    if (args.platform) params.set('platform', String(args.platform));
    if (args.motion) params.set('motion', String(args.motion));
    if (args.hasMobileMockup) params.set('hasMobileMockup', '1');
    if (args.scope) params.set('scope', String(args.scope));
    if (args.projectId) params.set('projectId', String(args.projectId));
    params.set('limit', String(limit));

    const live = await apiOrDirect(`/api/designmedia_search?${params.toString()}`);
    if (live?.__httpError) {
      return { isError: true, content: [{ type: 'text', text: live.error }] };
    }
    let items;
    if (live) {
      items = live.items || [];
    } else {
      const vault = readVaultDirect();
      const scope = String(args.scope || 'all').toLowerCase();
      let pool = scope === 'discover' ? [] : [...(vault.items || [])];

      if (args.projectId) {
        const proj = (vault.projects || []).find((p) => p.id === args.projectId);
        if (!proj) {
          pool = [];
        } else {
          const idSet = new Set(proj.itemIds || []);
          const colSet = new Set(proj.collectionIds || []);
          const linkedCols = (vault.collections || []).filter((c) => colSet.has(c.id));
          pool = pool.filter((it) => {
            if (it.projectId === proj.id || idSet.has(it.id)) return true;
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
        }
      }

      const typeStr = String(args.type || '').trim();
      const sectionStr = String(args.section || '').trim().toLowerCase();
      const styleStr = String(args.style || '').trim().toLowerCase();
      const platformStr = String(args.platform || '').trim().toLowerCase();
      const motionStr = String(args.motion || '').trim().toLowerCase();
      const hasMobileMockup = Boolean(args.hasMobileMockup);
      const hasStructuredFilter = Boolean(
        typeStr || sectionStr || styleStr || platformStr || motionStr || hasMobileMockup
      );
      const rules = {
        ...(typeStr ? { types: typeStr.split(',').map((s) => canonicalizeDesignType(s.trim(), s.trim())) } : {}),
        ...(sectionStr ? { sections: sectionStr.split(',').map((s) => s.trim()) } : {}),
        ...(styleStr ? { styles: styleStr.split(',').map((s) => s.trim()) } : {}),
        ...(platformStr ? { platforms: platformStr.split(',').map((s) => s.trim()) } : {}),
        ...(motionStr ? { motions: motionStr.split(',').map((s) => s.trim()) } : {}),
        ...(hasMobileMockup ? { hasMobileMockup: true } : {}),
        match: 'all',
      };

      const qLower = q.toLowerCase();
      items = pool.filter((it) => {
        ensureItemProperties(it);
        if (hasStructuredFilter && !matchesSmartRules(it, rules)) return false;
        if (qLower) {
          const props = it.properties || {};
          const hay = `${it.title || ''} ${it.description || ''} ${it.category || ''} ${it.siteName || ''} ${props.section || ''} ${props.style || ''} ${props.platform || ''} ${props.motion || ''} ${(it.tags || []).join(' ')} ${(it.palette || []).join(' ')}`.toLowerCase();
          if (!qLower.split(/\s+/).every((term) => hay.includes(term))) return false;
        }
        return true;
      });
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(items.slice(0, limit), null, 2) }],
    };
  }

  if (name === 'designmedia_list_projects') {
    const live = await apiOrDirect('/api/projects');
    if (live?.__httpError) {
      return { isError: true, content: [{ type: 'text', text: live.error }] };
    }
    const projects = live ? live.projects : readVaultDirect().projects || [];
    return { content: [{ type: 'text', text: JSON.stringify(projects, null, 2) }] };
  }

  if (name === 'designmedia_get_project_brief') {
    const live = await apiOrDirect(`/api/projects/${encodeURIComponent(args.projectId || '')}/brief`);
    if (live?.__httpError) {
      return { isError: true, content: [{ type: 'text', text: live.error }] };
    }
    if (live) {
      return { content: [{ type: 'text', text: JSON.stringify(live, null, 2) }] };
    }
    const vault = readVaultDirect();
    const project = (vault.projects || []).find((p) => p.id === args.projectId);
    if (!project) {
      return { isError: true, content: [{ type: 'text', text: 'Project not found.' }] };
    }
    const itemSet = new Set(project.itemIds || []);
    const colSet = new Set(project.collectionIds || []);
    const linkedCols = (vault.collections || []).filter((c) => colSet.has(c.id));
    const projectItems = (vault.items || []).filter((it) => {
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
    const projectPrompts = (vault.prompts || []).filter((p) => promptSet.has(p.id));
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              project,
              collections: linkedCols,
              prompts: projectPrompts,
              itemCount: projectItems.length,
              items: projectItems.slice(0, 60),
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (name === 'designmedia_list_collections') {
    const live = await apiOrDirect('/api/collections');
    if (live?.__httpError) {
      return { isError: true, content: [{ type: 'text', text: live.error }] };
    }
    if (live && Array.isArray(live.collections)) {
      const summary = live.collections.map((c) => ({
        id: c.id,
        name: c.name,
        ...(c.isSmart ? { isSmart: true, smartScope: c.smartScope || 'all' } : {}),
        itemCount: c.itemCount ?? 0,
      }));
      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
    }
    const vault = readVaultDirect();
    const summary = (vault.collections || []).map((c) => ({
      id: c.id,
      name: c.name,
      ...(c.isSmart ? { isSmart: true, smartScope: c.smartScope || 'all' } : {}),
      itemCount: c.isSmart
        ? String(c.smartScope || 'all').toLowerCase() === 'discover'
          ? 0
          : (vault.items || []).filter((i) => matchesSmartRules(i, c.rules)).length
        : (vault.items || []).filter((i) => itemInCollection(i, c.id)).length,
    }));
    return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
  }

  if (name === 'designmedia_get_collection_items') {
    const live = await apiOrDirect(`/api/collections/${encodeURIComponent(args.collectionId || '')}/items`);
    if (live?.__httpError) {
      return { isError: true, content: [{ type: 'text', text: live.error }] };
    }
    if (live && Array.isArray(live.items)) {
      return { content: [{ type: 'text', text: JSON.stringify(live.items, null, 2) }] };
    }
    const vault = readVaultDirect();
    const col = (vault.collections || []).find((c) => c.id === args.collectionId);
    if (!col) {
      return { isError: true, content: [{ type: 'text', text: 'Collection not found.' }] };
    }
    const items = col.isSmart
      ? String(col.smartScope || 'all').toLowerCase() === 'discover'
        ? []
        : (vault.items || []).filter((i) => matchesSmartRules(i, col.rules))
      : (vault.items || []).filter((i) => itemInCollection(i, args.collectionId));
    return { content: [{ type: 'text', text: JSON.stringify(items, null, 2) }] };
  }

  if (name === 'designmedia_save_link') {
    const res = await apiOrDirect('/api/ingest-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: args.url, collectionId: args.collectionId || '' }),
    });
    if (!res) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'DesignMedia app must be running to wrap links.' }],
      };
    }
    if (res.__httpError) {
      return { isError: true, content: [{ type: 'text', text: res.error }] };
    }
    return { content: [{ type: 'text', text: JSON.stringify(res.item, null, 2) }] };
  }

  if (name === 'designmedia_add_note') {
    const res = await apiOrDirect('/api/items/note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'DesignMedia app must be running to add notes.' }],
      };
    }
    if (res.__httpError) {
      return { isError: true, content: [{ type: 'text', text: res.error }] };
    }
    return { content: [{ type: 'text', text: JSON.stringify(res.item, null, 2) }] };
  }

  return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function processLine(line) {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }

  const { id, method, params } = req;

  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'designmedia', version: '1.0.0' },
        },
      });
    } else if (method === 'notifications/initialized') {
      // no-op
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (method === 'tools/call') {
      const result = await handleToolCall(params?.name, params?.arguments);
      send({ jsonrpc: '2.0', id, result });
    } else if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32603, message: err?.message || 'Internal error' } });
    }
  }
}

let buffer = '';
let queue = Promise.resolve();
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop() || '';
  for (const line of lines) {
    queue = queue.then(() => processLine(line)).catch(() => {});
  }
});
process.stdin.on('end', () => {
  if (buffer.trim()) {
    queue = queue.then(() => processLine(buffer)).catch(() => {});
  }
});
