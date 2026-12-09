# Local REST API Reference

Base URL: `http://127.0.0.1:3847`

All endpoints run locally inside the embedded Express server (`server/index.js`).

---

## Vault & Health

### `GET /api/health`
Returns server status, item/collection counts, and cached Ollama connection status.
```json
{
  "ok": true,
  "itemCount": 12,
  "collectionCount": 3,
  "ai": { "connected": true, "models": [{ "name": "qwen2.5vl:3b", "isVision": true }] }
}
```

### `GET /api/vault`
Returns the full local vault (`settings`, `collections`, `projects`, `items`).

### `PUT /api/settings`
Merges and persists settings into `data/vault.json`.
- Body fields: `theme` (`"system" | "dark" | "light"`), `cardDensity` (`2..6`), `aiEndpoint`, `aiModel`, `autoAnalyze`, `freeApiUrl`, `freeApiKey`, `discoverSubreddits`.

---

## Collections

### `POST /api/collections`
Creates a new collection.
- Body: `{ "name": "Landing Pages", "color": "#f97316" }`

### `DELETE /api/collections/:id`
Deletes a collection and unassigns `collectionId` on its items (does not delete the media files).

---

## Media Upload, Link Wrapping & Items

### `POST /api/upload`
Multipart form-data upload (`files[]`, max 20 files, 150 MB/file) saved to `data/uploads/`.
- Optional fields: `collectionId`, `palettes` (JSON array of hex arrays).
- Runs local AI / heuristic auto-tagging if `settings.autoAnalyze !== false`.

### `POST /api/ingest-link`
Scrapes and wraps a social or web URL locally.
- Body: `{ "url": "https://x.com/...", "collectionId": "col-landing" }`
- Supported platforms:
  - **X / Twitter**: `api.fxtwitter.com` (fallback `publish.twitter.com/oembed`), downloads attached photo/MP4 locally.
  - **YouTube**: `youtube.com/oembed`, caches HD thumbnail locally, stores embed URL.
  - **Generic Web / Dribbble / IG / GitHub / Figma**: OpenGraph + `noembed.com`, caches preview image locally (50 MB max guard).

### `POST /api/items/note`
Creates a text/prompt note item.
- Body: `{ "title": "...", "description": "...", "tags": ["ui"], "collectionId": "" }`

### `PATCH /api/items/:id`
Updates any item fields (`title`, `description`, `category`, `collectionId`, `tags`, `palette`, `favorite`, `notes`).

### `DELETE /api/items/:id`
Deletes the item from `vault.json` and removes its local file in `data/uploads/` if present.

### `POST /api/items/:id/analyze`
Re-runs Ollama (vision/text) or local heuristic analysis on an existing item.

### `GET /api/designmedia_search?q=<query>`
Lightweight agent-friendly search across `title`, `description`, `category`, `tags`, and `palette`.

---

## Discover Feed

### `GET /api/discover?refresh=1`
Returns live design inspiration items from Dribbble and configured `freeapi.so` endpoints (cached 5 minutes unless `refresh=1`).

### `POST /api/discover/save`
Saves a Discover item into a local collection and caches its media locally.
- Body: `{ "item": { ... }, "collectionId": "col-landing" }`

---

## Local AI (Ollama) & MCP

### `POST /api/ai/chat`
Natural-language query against the local library (`{ "query": "dark hero sections" }`). Uses Ollama if running, otherwise falls back to local multi-field scoring.

### `GET /api/ollama/check`
Checks if `ollama.exe` is installed on Windows, whether `127.0.0.1:11434` is running, and lists installed models.

### `POST /api/ollama/install`
Runs `winget install -e --id Ollama.Ollama --accept-package-agreements --accept-source-agreements`.

### `POST /api/ollama/start`
Spawns `ollama serve` detached in the background.

### `POST /api/ollama/pull`
Pulls a model via Ollama (`{ "model": "qwen2.5vl:3b" }`) and sets it as the active `aiModel`.

### `GET /api/mcp/info`
Returns the `mcp/designmedia-mcp.js` path, available MCP tool names, and ready-to-paste `mcpServers` JSON config.
