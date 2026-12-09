# DesignMedia

**DesignMedia** is a 100% local-first desktop visual inspiration vault built with **Electron**, **React**, **Tailwind CSS**, and an embedded **Node.js / Express** backend. It stores all media files, wrapped social links, collections, color palettes, and AI metadata locally on your machine with zero cloud dependencies.

## Key Features
- **Native Desktop App**: Frameless Electron window with custom titlebar, system/dark/light theme support, and embedded single-process backend (`http://127.0.0.1:3847`).
- **Discover Feed**: Live design inspiration aggregated from Dribbble and optional `freeapi.so` / custom JSON endpoints, with category filtering and 1-click / right-click saving into Collections.
- **Collections with Spotify-style 2×2 Collage Covers**: Organize images, videos, and wrapped links into collections with automatic 2×2 mosaic covers.
- **Social Link Wrapper**: Paste or drop links from **X (Twitter)**, **YouTube**, **Dribbble**, **Instagram**, **GitHub**, **Figma**, or any web page—automatically extracts metadata and caches media locally in `data/uploads/`.
- **100% Local AI (Ollama + Built-in Analyzer)**: Auto-tags uploads, extracts 5-color hex palettes locally via `createImageBitmap`, and powers the **Ask your library** assistant. Includes 1-click Ollama installation, startup, and vision model download inside Settings.
- **MCP Server**: Built-in `stdio` Model Context Protocol server (`mcp/designmedia-mcp.js`) for Claude Desktop, Claude Code, Cursor, Windsurf, and Antigravity.

## Quick Commands

| Command | Description |
| :--- | :--- |
| `npm run app` | Starts Vite HMR + Electron desktop app (live-reloads UI edits automatically) |
| `npm run app:prod` | Builds `dist/` and launches Electron in single-process production mode |
| `npm start` | Builds `dist/` and runs the Express server only (`http://127.0.0.1:3847`) |
| `npm run build` | Compiles frontend production assets into `dist/` |

## Project Structure

```text
DesignMedia/
├── electron/
│   ├── main.js              # Electron main process, window, cache config, embedded server
│   └── preload.js           # Safe IPC bridge (minimize, maximize, close)
├── server/
│   ├── index.js             # Express REST API, Multer uploads, Ollama & MCP endpoints
│   ├── store.js             # In-memory cached JSON store (data/vault.json)
│   ├── scraper.js           # Social media wrapper (X, YouTube, OpenGraph, local media cache)
│   ├── discover.js          # Live Discover feed aggregator (Dribbble + freeapi.so)
│   └── ai.js                # Local Ollama integration + zero-config heuristic analyzer
├── mcp/
│   └── designmedia-mcp.js   # Stdio JSON-RPC 2.0 MCP server for external AI agents
├── src/
│   ├── App.jsx              # Main desktop shell, views, drag-drop, shortcuts, state
│   ├── index.css            # Tailwind v4, Light/Dark/System theme variables, cursor rules
│   ├── utils/colors.js      # Low-RAM 32x32 createImageBitmap color palette extractor
│   └── components/          # TitleBar, Sidebar, MasonryCard, ContextMenu, Modals
├── data/
│   ├── vault.json           # Local database (items, collections, settings)
│   ├── uploads/             # Locally stored images, videos, and cached link media
│   └── electron-cache/      # Isolated Electron browser cache
└── DesignMedia - Documentation/
    ├── README.md
    ├── TUTORIAL.md
    ├── API_REFERENCE.md
    ├── MCP_GUIDE.md
    └── AI_CONTEXT_AND_RULES.md
```
