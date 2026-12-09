#!/usr/bin/env node
/**
 * Kuro Local MCP Server (stdio JSON-RPC 2.0)
 * Works with Claude Desktop, Claude Code, Cursor, Windsurf, and Antigravity.
 */
const readline = require('readline');
const path = require('path');
const fs = require('fs');

const VAULT_PATH = path.join(__dirname, '..', 'data', 'vault.json');
const API_BASE = 'http://127.0.0.1:3847';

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
    const res = await fetch(`${API_BASE}${pathUrl}`, options);
    if (res.ok) return await res.json();
  } catch {
    // app might be closed, fallback to direct file read for read ops
  }
  return null;
}

const TOOLS = [
  {
    name: 'kuro_search',
    description:
      'Search your personal Kuro Local visual inspiration vault by keyword, tag, category, platform, or hex color.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query (e.g. "dark hero", "#2b7fff", "bento")' },
        limit: { type: 'number', description: 'Max results to return (default 15)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'kuro_list_collections',
    description: 'List all collections in your Kuro Local vault with their IDs and item counts.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'kuro_get_collection_items',
    description: 'Get all saved design references inside a specific Kuro collection.',
    inputSchema: {
      type: 'object',
      properties: {
        collectionId: { type: 'string', description: 'Collection ID (e.g. col-landing)' },
      },
      required: ['collectionId'],
    },
  },
  {
    name: 'kuro_save_link',
    description:
      'Wrap and save a social media or web link (X/Twitter, YouTube, Reddit, Dribbble, etc.) into Kuro Local.',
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
    name: 'kuro_add_note',
    description: 'Save a design note, style guideline, or UI prompt into a Kuro collection.',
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
  if (name === 'kuro_search') {
    const q = String(args.query || '').toLowerCase();
    const limit = Number(args.limit || 15);
    const live = await apiOrDirect(`/api/kuro_search?q=${encodeURIComponent(q)}`);
    const items = live ? live.items : readVaultDirect().items.filter((it) => {
      const hay = `${it.title} ${it.description} ${it.category} ${(it.tags || []).join(' ')} ${(it.palette || []).join(' ')}`.toLowerCase();
      return !q || hay.includes(q);
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(items.slice(0, limit), null, 2) }],
    };
  }

  if (name === 'kuro_list_collections') {
    const vault = (await apiOrDirect('/api/vault')) || readVaultDirect();
    const summary = (vault.collections || []).map((c) => ({
      id: c.id,
      name: c.name,
      itemCount: (vault.items || []).filter((i) => i.collectionId === c.id).length,
    }));
    return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
  }

  if (name === 'kuro_get_collection_items') {
    const vault = (await apiOrDirect('/api/vault')) || readVaultDirect();
    const items = (vault.items || []).filter((i) => i.collectionId === args.collectionId);
    return { content: [{ type: 'text', text: JSON.stringify(items, null, 2) }] };
  }

  if (name === 'kuro_save_link') {
    const res = await apiOrDirect('/api/ingest-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: args.url, collectionId: args.collectionId || '' }),
    });
    if (!res) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Kuro Local app must be running to wrap links.' }],
      };
    }
    return { content: [{ type: 'text', text: JSON.stringify(res.item, null, 2) }] };
  }

  if (name === 'kuro_add_note') {
    const res = await apiOrDirect('/api/items/note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Kuro Local app must be running to add notes.' }],
      };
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
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split(/\r?\n/);
  buffer = lines.pop() || '';
  for (const line of lines) {
    processLine(line);
  }
});
process.stdin.on('end', () => {
  if (buffer.trim()) processLine(buffer);
});
