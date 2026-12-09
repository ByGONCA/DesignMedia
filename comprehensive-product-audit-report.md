# DesignMedia — Comprehensive Product Audit & Polish Report

**Audit Date:** 2026-12-09  
**Workspace:** `C:\Users\gonca\Projects\DesignMedia`  
**Note on Version Control:** No `.git` repository was present in the workspace; all user data and existing modifications were preserved without destructive operations.

---

## A. Executive Summary

DesignMedia is a local-first Electron + Express + React visual resource manager with a strong feature foundation (hybrid Cheerio + offscreen Chromium scraper, library adapters, crawl coverage/health tracking, multi-collection support, URL import preview, and local storage auditing). However, independent code inspection and real end-to-end testing uncovered **several critical runtime, security, and data-integrity defects** that prevented reliable regular use.

### Major Strengths
- **Local-first architecture:** Single-process Electron + Express backend with JSON vault and local uploads cache; fast startup and low memory footprint (~83–120 MB RSS even at 10,000 items).
- **Solid SSRF foundation:** `safeFetch` with DNS pinning (`pinnedHttpRequest`), manual redirect inspection, and isolated offscreen Chromium sessions in `electron/browserScraper.js`.
- **Clean visual design & core workflows:** Masonry browsing, quick-save hold gesture, command search (`Ctrl+K`), faceted filtering (`F`), and multi-collection tagging.

### Critical Weaknesses Found & Fixed
1. **Complete UI crash on resource inspection:** `src/components/InspectorModal.jsx:83` called an undefined `setCollectionId(...)`, throwing a `ReferenceError` whenever any resource card was clicked.
2. **Data-loss hazard in `server/store.js`:** Corrupted/locked `vault.json` reads silently overwrote the file with defaults without creating a backup; rapid writes used a shared `.tmp` path with no shutdown flush.
3. **Non-atomic cache corruption:** `data/discover-cache.json` was found truncated at **0 bytes** (`Unexpected end of JSON input`) due to non-atomic `fs.promises.writeFile`.
4. **High-severity local API security gaps:** Wildcard `cors()` exposed destructive/shell endpoints to arbitrary websites; `DELETE /api/skills/:folder` lacked path traversal protection; `POST /api/skills/install` used raw `fetch` (SSRF bypass); `POST /api/cli/install` used `exec` string interpolation allowing flag/command injection; IPv6 `[::1]` bypassed `validatePublicUrl` when `resolveDns: false`; Electron renderer lacked a Content-Security-Policy and `sandbox: true`.
5. **Broken multi-collection & shared-asset behavior:** `DELETE /api/items/:id` unlinked shared `localFile` assets still referenced by other items; Collections landing page ignored `collectionIds` (showing 0 items for secondary collections) and lacked Rename / New Collection UI; `POST /api/ingest-preview` downloaded orphaned files to `data/uploads/`; `FilterModal` rendered `"SVG / Vectors"` as a duplicate `"Animated GIFs"` row; `SettingsModal` silently wiped `discoverSubreddits` categories on save.

### Most Important Improvements Implemented
- Fixed the `InspectorModal` crash, added broken-media fallbacks, full tag visibility, and React `ErrorBoundary`.
- Implemented atomic, serialized JSON writes across `store.js`, `discover.js`, `coverage.js`, `sourceHealth.js`, `sourceDiscovery.js`, and `utils.js`, plus automatic `.corrupt.<ts>.bak` backups and `flushDbSync()` on graceful shutdown.
- Hardened backend CORS, `/uploads` SVG CSP sandbox + full-buffer `<script>`/`on*=` rejection, skills path traversal/SSRF, CLI `spawn` argument isolation, IPv6 bracket validation, and Electron `sandbox: true` + `will-navigate` + production CSP header.
- Restored full multi-collection consistency (counts, covers, duplicate save detection, collection rename & creation UI), My Library visual controls, accurate Discover category counts, and memoized `App.jsx` callbacks/derivations.

---

## B. Initial Architecture Audit

### Components Inspected
- **Electron:** `electron/main.js`, `electron/preload.js`, `electron/browserScraper.js`
- **Backend API & Storage:** `server/index.js`, `server/store.js`, `server/discover.js`, `server/scraper.js`, `server/storageAudit.js`, `server/ai.js`
- **Scraper Submodules:** `server/scraper/{adapters,contextFilter,coverage,discovery,extractor,sourceDiscovery,sourceHealth,tagger,utils,visualDedup}.js`
- **Frontend:** `src/main.jsx`, `src/App.jsx`, `src/index.css`, `src/utils/{colors,related}.js`, and all 11 components in `src/components/`
- **CLI, MCP & Build:** `mcp/designmedia-mcp.js`, `bin/{designmedia,fetch-site-banners,resolve-link}.js`, `package.json`, `vite.config.js`, `index.html`, `start.bat`

### Architecture Map
```
Electron Main (electron/main.js)
 ├── Preload Bridge (electron/preload.js -> window.designmediaDesktop, sandbox: true)
 ├── Offscreen Scraper (electron/browserScraper.js -> isolated session + SSRF filter)
 └── In-Process Express Server (server/index.js on 127.0.0.1:3847)
      ├── Vault Storage (server/store.js -> DATA_DIR/vault.json + DATA_DIR/uploads/)
      ├── Discover & Crawl Engine (server/discover.js + server/scraper/*)
      ├── URL Ingest & Media Downloader (server/scraper.js)
      ├── Storage Audit & Cleanup (server/storageAudit.js)
      ├── Local AI / Ollama Bridge (server/ai.js)
      └── Static Production UI (dist/index.html + strict CSP)
           └── React 19 SPA (src/App.jsx + src/components/*)
```

### Identified Inconsistencies & Technical Debt
- **Hardcoded `process.cwd()` paths:** Previously scattered across 6 backend modules; centralized via `DATA_DIR` in `server/store.js` with `DESIGNMEDIA_DATA_DIR` override support.
- **Dead code removed:** Deleted unused `src/components/AiChatModal.jsx` and unused `PlatformBadge` in `MasonryCard.jsx` and unused `Bookmark` import in `ContextMenu.jsx`.
- **Remaining technical debt:** `src/App.jsx` remains a large (~2,100-line) monolith; `vite.config.js` emits a Vite 8 CJS/ESM loader warning; `bin/fetch-site-banners.js` and `bin/resolve-link.js` still use raw `http`/`https` without `safeFetch`; light-mode CSS overrides in `src/index.css` still miss some dark modal surfaces.

---

## C. End-to-End Testing

All tests were executed against isolated temporary `DESIGNMEDIA_DATA_DIR` directories so real user data in `data/` was never modified.

| Workflow | Scenario | Expected | Actual (Before → After) | Result |
|---|---|---|---|---|
| **Discover & Inspector** | Load Discover, click card to open Inspector, save to collection, verify "Saved" badge, close with `Esc` | Inspector opens with preview/metadata, Save persists item & marks only that resource Saved | **Before:** Crashed app with `ReferenceError: setCollectionId is not defined`; duplicate saves created duplicate cards. **After:** Opens cleanly, saves once, marks Saved, `Esc` closes. | **PASS** (Electron E2E) |
| **Collections** | Create collection, rename it, assign item to 2 collections (`collectionIds`), remove 1 collection, restart/reload | Multi-collection counts & covers accurate; deleting 1 collection preserves item in 2nd collection; persists across restart | **Before:** No rename UI or New Collection button; landing page ignored `collectionIds`; local state didn't strip deleted collection from items. **After:** Full CRUD + rename + persistence verified. | **PASS** (API + Electron E2E) |
| **Tagging & Favorites** | Add/remove tags, toggle favorite, partial `PATCH /api/items/:id` | Unrelated metadata preserved; protected fields (`id`, `localFile`, `createdAt`) immutable; `updatedAt` set | **Before:** Inspector truncated tags at 5; `PATCH` allowed overwriting arbitrary fields and didn't set `updatedAt`. **After:** All tags visible, partial updates safe & persisted. | **PASS** (API + Electron E2E) |
| **Search & Filtering** | `Ctrl+K` multi-word search, `F` FilterModal Media Type (`SVG / Vectors`), My Library controls, empty states | Multi-word search works across entities; SVG filter labeled distinctly; My Library has sort/filter/density controls | **Before:** SVG rendered as duplicate "Animated GIFs"; My Library lacked visual controls; Discover empty state said "This collection is empty". **After:** All fixed and verified. | **PASS** (Electron E2E) |
| **URL Import & Preview** | Preview URL (`POST /api/ingest-preview`), block private IPs/SSRF (`POST /api/ingest-link`) | Preview leaves 0 orphaned files in `uploads/`; blocked URLs return HTTP 400 with clear error | **Before:** Preview downloaded files to `uploads/`; SSRF failures returned HTTP 500. **After:** Zero orphaned files on preview; HTTP 400 on blocked URLs. | **PASS** (API) |
| **Shared Asset Safety** | Two items referencing same `localFile`; delete item 1, then delete item 2 | File preserved after deleting item 1; removed after deleting item 2 | **Before:** Deleting item 1 immediately deleted the shared file. **After:** Reference-checked across vault & discover cache before unlinking. | **PASS** (API) |
| **Crawl Management** | Cancel active/resumed crawls, atomic cache/progress writes | `cancelActiveCrawl()` aborts resumed crawls too; `discover-cache.json` and `crawl-progress.json` written atomically | **Before:** Resumed crawls used untracked `AbortController`; non-atomic writes caused 0-byte `discover-cache.json`. **After:** Tracked & atomic. | **PASS** (Code + API) |

---

## D. Code Quality

- **Centralized atomic storage utilities:** Added `atomicWriteJson`, `atomicWriteJsonSync`, `flushDbSync`, and `resetDbCache` in `server/store.js` and reused them across `discover.js`, `coverage.js`, `sourceHealth.js`, `sourceDiscovery.js`, and `utils.js`.
- **Fixed broken logic:**
  - `server/scraper/utils.js`: Fixed adapter dedup exemption (`!(item.extractionMethod || '').startsWith('adapter')`).
  - `server/scraper/contextFilter.js`: Fixed broken word-boundary regexes (`\banimat\w*`, `\billustrat\w*`).
  - `server/scraper/sourceDiscovery.js`: Anchored `IGNORED_OUTBOUND_DOMAINS` to domain boundaries so `horizonx.com`, `radix.com`, `remix.com` are not falsely rejected; forwarded `AbortSignal` to `evaluateCandidateUrl`.
  - `server/index.js`: Removed duplicate `tags` property in `/api/discover/save`; normalized `collectionIds` across all item creation routes.
- **Dead code removed:** Removed `src/components/AiChatModal.jsx`, unused `PlatformBadge`, and unused `Bookmark` import.
- **Dependencies:** No new dependencies were added. All 8 runtime dependencies in `package.json` are actively used.

---

## E. Data Integrity

### Real Local Storage Audit (Read-Only)
- `data/vault.json`: Valid JSON (4 items, 1 collection, 134 sites, 8 MCPs, 2 prompts). **Untouched user items preserved.**
- `data/discover-cache.json`: Found at **0 bytes** (invalid JSON) from a prior interrupted non-atomic write.
- `data/uploads/`: 342 files (6.17 MB total); 341 files (5.97 MB) are currently unreferenced orphans (primarily prior crawl captures orphaned when `discover-cache.json` was truncated). **No automatic deletion performed**; user can review and clean via Settings → Local Storage.
- `data/electron-cache-*`: 5 leftover temporary cache folders (`audit`, `dbg`, `inspect`, `ssrf`, `test`) from prior sessions exist in `data/` (left untouched per safety rules).

### Safeguards Implemented & Tested
- **Corrupt `vault.json` recovery:** Verified via automated test — corrupted JSON is copied to `vault.json.corrupt.<timestamp>.bak` before initializing defaults.
- **Atomic writes & shutdown flush:** Unique per-write `.tmp` filenames + rename, serialized per file path, plus synchronous flush on `SIGINT`, `SIGTERM`, and Electron `before-quit`.
- **Legacy schema compatibility:** Full backward compatibility preserved for items having only `collectionId` without `collectionIds`.

---

## F. Security

### Electron Security
- **Hardened `electron/main.js`:** Enabled `sandbox: true` (alongside `contextIsolation: true`, `nodeIntegration: false`), verified preload bridge works cleanly under sandbox.
- **Navigation & window guards:** `setWindowOpenHandler` now denies all non-http/https schemes by default and only opens external `http(s)` links via `shell.openExternal`; added `will-navigate` guard blocking navigation away from the local app origin.
- **Content Security Policy:** Added strict `APP_CSP` response header on production HTML (`script-src 'self'`, `object-src 'none'`, `base-uri 'self'`, no `unsafe-eval`), eliminating the Electron Security Warning in E2E testing.

### Backend, SSRF, Downloads & IPC
- **CORS restricted:** Replaced wildcard `app.use(cors())` with an explicit localhost allowlist (`localhost`/`127.0.0.1` on ports `5173` and `PORT`).
- **SSRF & IPv6 fix:** Stripped `[` / `]` brackets in `validatePublicUrl` so `http://[::1]` is blocked even with `resolveDns: false`; replaced raw `fetch` in `POST /api/skills/install` with `safeFetch` + `validatePublicUrl`.
- **Path traversal & command injection:** Added strict folder regex + `path.resolve` containment checks to `DELETE /api/skills/:folder` and `POST /api/skills/install`; replaced `exec` string interpolation in `POST /api/cli/install` with `spawn(npmBin, ['install', '-g', pkg], { shell: false })` and strict package regex disallowing leading `-`.
- **SVG XSS defense:** Full-buffer `<script>` / `<foreignObject>` / `on*=` / `javascript:` rejection in `server/scraper.js`, plus `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` on `/uploads/*.svg`.
- **Secrets:** No hardcoded API keys or tokens found in source code; removed personal hardcoded path `C:\Users\gonca\...` from `SettingsModal.jsx`.

### Remaining Security Limitations
- Local API on `127.0.0.1:3847` has no per-session auth token (same-machine local processes can still call it, though browser cross-origin access is now blocked by CORS).
- `POST /api/ollama/install` and `POST /api/cli/link` execute local tooling (`winget`, `npm link`) when invoked locally.
- CLI utility scripts `bin/fetch-site-banners.js`, `bin/resolve-link.js`, and `bin/designmedia.js` (`skill install`) still use raw HTTP fetches outside `safeFetch`.

---

## G. UI/UX

### Improvements Implemented
- **InspectorModal:** Fixed `ReferenceError` crash, added broken-image fallback with "Open Original Source" link, displayed all tags, normalized category casing, wired "Extract Color Palette" button, and added `role="dialog" aria-modal="true"`.
- **Collections:** Added visible "+ New Collection" button, inline "Rename" button & double-click rename, and accurate multi-collection item counts & 2×2 covers.
- **My Library:** Enabled sort dropdown, media/favorites filter, density slider, and floating Search/Filter/Density pill.
- **Discover:** Fixed category sidebar counts (Discover items only), fixed empty state messaging, and added a "Clear Filters" action.
- **FilterModal & CommandSearchModal:** Fixed `"SVG / Vectors"` label, added empty facet search state, made multi-word search consistent across all entity types, fixed `selectedIndex` underflow, and guarded null fields.
- **MasonryCard:** Cleaned up 850ms `holdTimer` on unmount/`onPointerCancel`, reset `broken` state on URL change, preserved saved items with broken media as fallback cards, and added keyboard accessibility (`role="button"`, `tabIndex`, `Enter`/`Space`, `focus-visible`).
- **Destructive confirmations & error feedback:** Added confirmation prompts before deleting items, collections, and sites; added error toasts on failed API mutations; fixed `SettingsModal` silent `discoverSubreddits` overwrite and unhandled fetch rejections.
- **ErrorBoundary:** Wrapped `<App />` in `src/main.jsx` so unexpected render errors show a recovery screen.

### Remaining UI/UX Issues
- Light mode (`html.theme-light` in `src/index.css`) still has contrast gaps on several dark modal surfaces (`bg-[#1c1c1f]`, `bg-[#171719]`, `bg-[#161618]/95`) and colored buttons.
- `SettingsModal.jsx` still displays a spinner icon on `busyMsg` even for error/success status text, and its FreeAPI test fetches directly from the renderer (subject to CORS).
- `ContextMenu` and `Sidebar` workspace dropdown could benefit from full focus trapping.

---

## H. Performance

### Optimizations Implemented
- Memoized `discoverCategoryCounts`, `siteItemCounts` (eliminating O(S × D) scans in Sites view), `collectionItemsMap`, `allCombinedItems`, and `MasonryCard` / `Sidebar` callbacks in `src/App.jsx` so `React.memo` works as intended.
- Replaced O(C × I) collection counting per keystroke in `CommandSearchModal.jsx` with a single O(I) `Map` pass.
- Prevented `SettingsModal` saves from triggering a full 134-site Discover re-crawl when only theme/AI settings changed.

### Measured Backend & Storage Benchmarks (Node v24.19.0, Windows)
| Dataset Size (N) | Atomic Write (`vault.json`) | Cold Read (`readDb`) | Search (`/api/search`) | Matches | Process RSS |
|---:|---:|---:|---:|---:|---:|
| 500 items | 3 ms | 2 ms | 2 ms | 100 | 83 MB |
| 2,000 items | 6 ms | 6 ms | 6 ms | 400 | 86 MB |
| 5,000 items | 13 ms | 14 ms | 12 ms | 1,000 | 97 MB |
| 10,000 items | 23 ms | 28 ms | 15 ms | 2,000 | 120 MB |

---

## I. Packaging & Windows Readiness

- **Current state:** `package.json` has `electron` (`^45.6.2`) and `start.bat` (`npm run build && npx electron .`), with icons at `electron/icon.ico`, `electron/icon.png`, and `public/icon.png`. **No `electron-builder` or `electron-forge` packaging configuration is installed.**
- **Production startup verified:** Tested `npm run build` + production Express serving `dist/` inside real Electron (`electron/main.js` logic with `sandbox: true`, `preload.js`, `APP_CSP`). Added retry loop in `electron/main.js` so `loadURL` never races `app.listen()`, and resolved `DIST_DIR` via `__dirname` instead of `process.cwd()`.
- **Packaged-mode data path fixed:** `electron/main.js` now sets `DESIGNMEDIA_DATA_DIR` to `app.getPath('appData')/DesignMedia` when `app.isPackaged === true` (avoiding read-only `Program Files` writes) while keeping `./data` in local/dev runs.
- **Windows path compatibility verified:** Tested `server/store.js` read/write/flush in a directory with spaces and non-ASCII characters (`DesignMedia Spaced Café`).
- **Distribution readiness:** **Not yet packaged for distribution** — an installer/portable build (`electron-builder` NSIS/portable target, ASAR unpacking for any external paths, code signing, and clean-machine install/uninstall testing) has not been configured or executed.

---

## J. Testing Summary

| Test Suite | Scope | Status | Details |
|---|---|---|---|
| **JS Syntax Checks** | All `.js` in `electron/`, `server/`, `mcp/`, `bin/` | **PASSED** | `node --check` exited 0 on every file |
| **Production Build** | `npm run build` (Vite 8.4.2) | **PASSED** | Built `dist/` in 1.79s (378 kB JS / 107 kB gzip) |
| **Backend API & Collections** | CRUD, rename, multi-collection, partial PATCH, restart persistence | **PASSED** | 2/2 assertions passed |
| **Storage & Recovery** | Shared-file deletion safety, orphan cleanup guard, corrupt `vault.json` `.bak` recovery | **PASSED** | 3/3 assertions passed |
| **Security Tests** | SSRF (IPv4/IPv6 `[::1]`/local/non-http), CORS, skills path traversal & SSRF, CLI flag/shell injection, SVG `nosniff` + `sandbox` CSP | **PASSED** | 4/4 assertions passed |
| **Classifier Regression** | `inferCategoryAndSubcategory` animation & illustration regexes | **PASSED** | 1/1 assertion passed |
| **Performance Benchmarks** | 500 / 2,000 / 5,000 / 10,000 synthetic items | **PASSED** | Write ≤23ms, Read ≤28ms, Search ≤15ms, RSS ≤120MB |
| **Windows Path Test** | Spaces + non-ASCII (`DesignMedia Spaced Café`) | **PASSED** | Read/write/flush/reload verified |
| **Electron Desktop E2E** | Real Electron `BrowserWindow` + `preload.js` + `sandbox: true` + production `dist/` | **PASSED** | 9/9 assertions passed; **0 console errors / 0 security warnings** |
| **Packaged Installer Test** | NSIS / Portable `.exe` build & clean-machine install | **SKIPPED / NOT CONFIGURED** | No `electron-builder` config exists in repo |

---

## K. Remaining Issues

### Critical
- None identified after fixes.

### High Priority
- **Windows packaging not configured:** Add `electron-builder` (NSIS + portable), test packaged startup, clean uninstall, and user data persistence across upgrades.
- **Orphaned uploads cleanup:** 341 orphaned files (~5.97 MB) remain in `data/uploads/` from prior sessions; user should review and run cleanup via Settings → Local Storage.

### Medium Priority
- **Light mode CSS polish:** Fix remaining dark-surface overrides and colored button text contrast under `html.theme-light` in `src/index.css`.
- **CLI/MCP hardening:** Route `bin/designmedia.js` (`skill install`), `bin/fetch-site-banners.js`, and `bin/resolve-link.js` through `safeFetch`; add `await`/`.catch` to `processLine` in `mcp/designmedia-mcp.js`.
- **Scraper refinements:** Fix multi-part TLD handling (`*.vercel.app`, `*.github.io`, `*.co.uk`) in `server/scraper/discovery.js` `getRegistrableHost` and `<![CDATA[...]]>` / `&amp;` handling in `parseXmlLocs`; sanitize `;` / `}` in `buildGradientDataUri`.
- **SettingsModal UX:** Separate loading vs error vs success banners (remove spinner on error/success) and proxy FreeAPI test through backend.

### Low Priority / Optional Future Improvements
- Split `src/App.jsx` into focused view components (`DiscoverView`, `CollectionsView`, `SitesView`, `SkillsView`, `McpsView`, `PromptsView`).
- Rename `vite.config.js` to `vite.config.mjs` to eliminate the Vite 8 CJS warning.
- Clean up the 5 leftover `data/electron-cache-*` directories from prior dev sessions.
- Add optional per-launch local API auth token for defense-in-depth against same-machine local processes.

---

## L. Final Assessment

| Dimension | Assessment |
|---|---|
| **Functional reliability** | **Good** — Critical Inspector crash, duplicate saves, and multi-collection bugs resolved; all core E2E workflows pass cleanly. |
| **Data integrity** | **Strong** — Atomic serialized writes, corrupt-file `.bak` recovery, shared-asset deletion protection, and shutdown flush verified. |
| **Security** | **Good** — Localhost CORS, Electron `sandbox` + strict CSP + navigation guards, SSRF/IPv6, path traversal, CLI injection, and SVG XSS defenses verified. |
| **Performance** | **Strong** — Sub-30ms read/write/search at 10,000 items (~120 MB RSS); memoized React lists and `content-visibility: auto`. |
| **UI/UX consistency** | **Good** — Dark mode cohesive, Inspector/Collections/Library/Filter/Search polished; light mode still needs contrast fixes. |
| **Scraper reliability** | **Good** — Hybrid Cheerio + isolated Chromium with coverage/health tracking and atomic state; minor edge cases remain in TLD/XML parsing. |
| **Search and organization** | **Strong** — Consistent multi-word search, multi-collection support, controlled tags, favorites, and faceted filtering. |
| **Offline functionality** | **Strong** — Local vault, cached media, heuristic analyzer, and local search work completely offline. |
| **Windows packaging** | **Incomplete** — Runs reliably via `start.bat` / `npm run app:prod` with Windows path fixes, but no installer/portable builder is configured yet. |
| **Overall maturity** | **Stable for regular personal use** |

**Honest Readiness Classification:** **Stable for regular personal use.**  
DesignMedia is now coherent, reliable, and safe for daily personal use on Windows via local launch (`npm run app:prod` / `start.bat`). It is **not yet ready for wider distribution** until an `electron-builder` installer/portable build is configured and tested on a clean Windows machine.
