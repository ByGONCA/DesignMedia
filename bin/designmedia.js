#!/usr/bin/env node
/**
 * DesignMedia CLI (`designmedia` / `dm`)
 * Manage your local visual vault, wrap links, search, and install skills from the terminal.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const VAULT_PATH = path.join(ROOT_DIR, 'data', 'vault.json');
const SKILLS_DIR = path.join(ROOT_DIR, 'data', 'skills');
const API_BASE = 'http://127.0.0.1:3847';

const [, , cmd, ...args] = process.argv;

function readVaultDirect() {
  if (!fs.existsSync(VAULT_PATH)) return { items: [], collections: [] };
  return JSON.parse(fs.readFileSync(VAULT_PATH, 'utf8'));
}

async function callApi(urlPath, options) {
  try {
    const res = await fetch(`${API_BASE}${urlPath}`, options);
    if (res.ok) return await res.json();
  } catch {
    return null;
  }
  return null;
}

function parseSkillName(markdown, fallback = 'custom-skill') {
  const match = markdown.match(/^name:\s*(.+)$/m);
  if (match) return match[1].trim().replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
  return fallback;
}

async function run() {
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(`
DesignMedia CLI (dm)

Usage:
  dm open                             Launch DesignMedia Desktop App
  dm search <query>                   Search your local vault
  dm collections                      List all collections
  dm wrap <url> [collectionId]        Wrap & cache a social/web link locally
  dm note <title> <description>       Add a design note to your vault
  dm skill list                       List installed DesignMedia skills
  dm skill install <url>              Install a SKILL.md from URL into DesignMedia
  dm mcp                              Print MCP server JSON configuration
`);
    return;
  }

  if (cmd === 'open') {
    console.log('Launching DesignMedia...');
    const child = spawn('npm', ['run', 'app'], {
      cwd: ROOT_DIR,
      detached: true,
      stdio: 'ignore',
      shell: true,
    });
    child.unref();
    return;
  }

  if (cmd === 'search') {
    const q = args.join(' ').trim();
    if (!q) {
      console.error('Usage: dm search <query>');
      process.exit(1);
    }
    const live = await callApi(`/api/search?q=${encodeURIComponent(q)}`);
    const items = live
      ? live.items
      : readVaultDirect().items.filter((it) => {
          const hay = `${it.title} ${it.description} ${(it.tags || []).join(' ')} ${(it.palette || []).join(' ')}`.toLowerCase();
          return hay.includes(q.toLowerCase());
        });

    if (!items.length) {
      console.log(`No matches for "${q}".`);
      return;
    }
    console.log(`Found ${items.length} item(s):\n`);
    for (const it of items.slice(0, 15)) {
      console.log(`- ${it.title} [${it.category || it.platform}]`);
      if (it.palette?.length) console.log(`  Palette: ${it.palette.join(', ')}`);
      if (it.sourceUrl) console.log(`  Source:  ${it.sourceUrl}`);
    }
    return;
  }

  if (cmd === 'collections') {
    const vault = (await callApi('/api/vault')) || readVaultDirect();
    console.log(`Collections (${(vault.collections || []).length}):\n`);
    for (const c of vault.collections || []) {
      const count = (vault.items || []).filter((i) => i.collectionId === c.id).length;
      console.log(`- ${c.name} (${c.id}) — ${count} items`);
    }
    return;
  }

  if (cmd === 'wrap') {
    const url = args[0];
    const collectionId = args[1] || '';
    if (!url) {
      console.error('Usage: dm wrap <url> [collectionId]');
      process.exit(1);
    }
    const res = await callApi('/api/ingest-link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, collectionId }),
    });
    if (!res) {
      console.error('DesignMedia app must be running (npm run app) to wrap links.');
      process.exit(1);
    }
    console.log(`Wrapped: ${res.item.title} [${res.item.platform}]`);
    return;
  }

  if (cmd === 'note') {
    const title = args[0];
    const description = args.slice(1).join(' ');
    if (!title) {
      console.error('Usage: dm note <title> <description>');
      process.exit(1);
    }
    const res = await callApi('/api/items/note', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, description }),
    });
    if (!res) {
      console.error('DesignMedia app must be running (npm run app) to add notes.');
      process.exit(1);
    }
    console.log(`Saved note: ${res.item.title}`);
    return;
  }

  if (cmd === 'skill') {
    const sub = args[0];
    if (!fs.existsSync(SKILLS_DIR)) fs.mkdirSync(SKILLS_DIR, { recursive: true });

    if (sub === 'list') {
      const dirs = fs.readdirSync(SKILLS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
      console.log(`Installed DesignMedia skills (${dirs.length}):`);
      for (const d of dirs) console.log(`- ${d.name}`);
      return;
    }

    if (sub === 'install') {
      const url = args[1];
      if (!url) {
        console.error('Usage: dm skill install <url>');
        process.exit(1);
      }
      const r = await fetch(url);
      if (!r.ok) {
        console.error(`Failed to fetch skill: HTTP ${r.status}`);
        process.exit(1);
      }
      const md = await r.text();
      const name = parseSkillName(md, 'installed-skill');
      const targetDir = path.join(SKILLS_DIR, name);
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, 'SKILL.md'), md, 'utf8');
      console.log(`Installed skill "${name}" -> data/skills/${name}/SKILL.md`);
      return;
    }
  }

  if (cmd === 'mcp') {
    const mcpPath = path.join(ROOT_DIR, 'mcp', 'designmedia-mcp.js');
    console.log(
      JSON.stringify(
        {
          mcpServers: {
            designmedia: { command: 'node', args: [mcpPath] },
          },
        },
        null,
        2
      )
    );
    return;
  }

  console.error(`Unknown command: ${cmd}. Run "dm help" for usage.`);
  process.exit(1);
}

run();
