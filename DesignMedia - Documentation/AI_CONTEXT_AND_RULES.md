# AI Context, Rules & Architecture Guidelines — DesignMedia

> **For AI Agents**: Read this file before modifying DesignMedia. It captures the user's explicit product decisions, UI/UX rules, performance constraints, and technical gotchas.

---

## 1. Product Identity & Scope
- **App Name**: `DesignMedia` (desktop application via Electron, NOT a browser-only website).
- **Navigation Scope**: Keep the sidebar focused strictly on **Discover** and **Collections** (do NOT re-add `Medias`, `Links`, or `Projects` tabs).
- **Zero Cloud / Zero Paywalls**: Everything runs 100% locally (`data/vault.json`, `data/uploads/`, local Ollama, local `stdio` MCP). Never add subscription/upgrade prompts.
- **No Visible "Upload" Chrome Buttons**: Do not add explicit "Upload" buttons in the sidebar footer or collection headers. Users upload via right-click context menu, drag-and-drop, `Ctrl+V`, or the `N` shortcut.

---

## 2. UI & UX Rules (Mandatory)
1. **Pointer Cursor Everywhere**: All interactive elements (`button`, `[role="button"]`, `a`, `select`, `input[type="checkbox"]`, `input[type="range"]`, clickable cards) MUST show `cursor: pointer`. Enforced globally in `src/index.css`.
2. **Themes (System Default + Dark + Light)**:
   - Default theme is `system` (`prefers-color-scheme: light` toggles `html.theme-light`).
   - Dark palette: `#141414` shell/sidebar, `#1c1c1e` main card surface, `rgba(255,255,255,0.06)` hairlines.
   - Light palette: controlled via `html.theme-light` overrides in `src/index.css`.
3. **Collections UX**:
   - Collections landing shows **Spotify-style 2×2 collage covers** (`CollectionCover` in `src/App.jsx`) using the first 1–4 images inside each collection.
   - **No dashed `+ New collection` placeholder card**: Users create collections via **right-click context menu** inside Collections.
   - **Right-click Context Menu (`src/components/ContextMenu.jsx`)**:
     - Must stop propagation (`e.stopPropagation()`) on `onContextMenu`, and `ContextMenu` must NOT attach a global `window.addEventListener('contextmenu', close)` that closes itself on the same frame.
4. **Persistence**: Every UI setting (e.g. `cardDensity`, `theme`, `aiModel`, `freeApiUrl`) must persist to `data/vault.json` via `PUT /api/settings`, never ephemeral-only state.

---

## 3. Performance & Low RAM/CPU Rules
- **Single-process Electron**: `electron/main.js` loads `server/index.js` directly inside the Electron main process (no extra Node child process).
- **Electron Cache Isolation**: Always keep `app.setPath('userData', path.join(process.cwd(), 'data', 'electron-cache'))` and `disable-gpu-shader-disk-cache` to prevent Windows `Access is denied (0x5)` errors.
- **Vite Watcher Ignore**: `vite.config.js` MUST ignore `**/data/**` so Electron cache writes never trigger `EBUSY` file watcher errors or CPU spikes.
- **Off-screen Masonry Optimization**: Keep `content-visibility: auto; contain-intrinsic-size: 250px;` on `.masonry-item`, `decoding="async"` on images, `preload="none"` on grid videos, and progressive 60-item `IntersectionObserver` batching.
- **Zero Backdrop-Blur on Cards**: Never put `backdrop-blur-*` on masonry card badges (hundreds of cards would create hundreds of GPU compositor layers).
- **Palette Extraction**: Always use `createImageBitmap(file, { resizeWidth: 32, resizeHeight: 32 })` in `src/utils/colors.js` so 4K/8K screenshots don't allocate full-resolution bitmaps in RAM.
- **In-memory DB Cache**: `server/store.js` caches `vault.json` in memory and coalesces disk writes with a 50ms async debounce.

---

## 4. Scraping & Discover Notes
- **Dribbble**: `fetch('https://dribbble.com/shots')` can hit bot challenges, whereas Node's native `https.get` with Chrome `User-Agent` returns `200 OK` and `.shot2-item` cards.
- **X / Twitter**: `api.fxtwitter.com` is primary; `publish.twitter.com/oembed` is fallback.
- **Remote Media Cap**: `server/scraper.js` caps remote media downloads at 50 MB to prevent memory spikes.
- **Fast Short-Link / `t.co` Resolution**: Always use `node bin/resolve-link.js <url1> <url2> ...` (resolves `t.co` redirects + `<meta refresh>` / `location.replace` in <500ms without hanging PowerShell).

---

## 5. Relevant Skills & Workflows
When extending this project, leverage:
- **Frontend/UI design**: `frontend-design` / `ui-ux-pro-max` / `vercel-react-best-practices`
- **Electron / Browser QA**: `webapp-testing` or `orca-computer-use`
- **MCP**: Edit `mcp/designmedia-mcp.js` (and `GET /api/mcp/info` in `server/index.js`) to add new MCP tools.
