import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RefreshCw,
  Check,
  X,
  ExternalLink,
  Sparkles,
  Filter,
  Trash2,
  FolderOpen,
  Copy,
  Link2,
  FileText,
  Image as ImageIcon,
  Globe,
  LogIn,
  LogOut,
  Loader2,
  SlidersHorizontal,
  Upload,
  CheckCircle2,
  AlertCircle,
  Puzzle,
  RotateCcw,
} from 'lucide-react';
import { animateDropdownIn, animateViewEnter } from '../utils/motion';

function ScoreBadge({ score }) {
  const n = Number(score) || 0;
  const cls =
    n >= 75
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : n >= 40
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : 'bg-red-500/15 text-red-300 border-red-500/30';
  return (
    <span className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${cls}`}>
      {n}% UI
    </span>
  );
}

function DestBadge({ destination }) {
  if (destination === 'site') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[#15263c] px-1.5 py-0.5 text-[10px] font-semibold text-[#60a5fa]">
        <Globe className="size-2.5" />
        Site
      </span>
    );
  }
  if (destination === 'prompt') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-[#332b12] px-1.5 py-0.5 text-[10px] font-semibold text-[#facc15]">
        <FileText className="size-2.5" />
        Prompt
      </span>
    );
  }
  if (destination === 'ignore') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-white/45">
        Filtered
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-[#142d26] px-1.5 py-0.5 text-[10px] font-semibold text-[#34d399]">
      <ImageIcon className="size-2.5" />
      Library
    </span>
  );
}

export default function XBookmarksView({
  initialSubTab = 'review',
  collections = [],
  workspace = 'My Workspace',
  aiStatus = { connected: false, models: [] },
  onVaultChanged,
  onNavigateView,
  onOpenSettings,
  showToast,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState(initialSubTab || 'review'); // review | auto | filtered | extension
  const [syncLimit, setSyncLimit] = useState(60);
  const [showSettingsBar, setShowSettingsBar] = useState(false);
  const [showManualImport, setShowManualImport] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [connectingX, setConnectingX] = useState(false);
  const [actionBusyId, setActionBusyId] = useState('');
  const [copiedPath, setCopiedPath] = useState(false);

  // Per-card destination & collection overrides before approving
  const [destOverrides, setDestOverrides] = useState({});
  const [colOverrides, setColOverrides] = useState({});
  const settingsBarRef = useRef(null);
  const manualImportRef = useRef(null);
  const tabBodyRef = useRef(null);

  useEffect(() => {
    if (showSettingsBar && settingsBarRef.current) {
      animateDropdownIn(settingsBarRef.current, { y: -6 });
    }
  }, [showSettingsBar]);

  useEffect(() => {
    if (showManualImport && manualImportRef.current) {
      animateDropdownIn(manualImportRef.current, { y: -6 });
    }
  }, [showManualImport]);

  useEffect(() => {
    if (!loading && tabBodyRef.current) {
      animateViewEnter(tabBodyRef.current);
    }
  }, [subTab, loading]);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/x-bookmarks');
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Poll while Electron or Extension sync is running
  const isSyncRunning = Boolean(data?.syncStatus?.running);
  useEffect(() => {
    if (!isSyncRunning) return undefined;
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/x-bookmarks');
        if (res.ok) {
          const json = await res.json();
          setData(json);
          if (!json.syncStatus?.running) {
            onVaultChanged?.();
          }
        }
      } catch {
        // ignore
      }
    }, 1100);
    return () => clearInterval(timer);
  }, [isSyncRunning, onVaultChanged]);

  const reviewItems = useMemo(
    () => (data?.inbox || []).filter((it) => it.bucket !== 'filtered'),
    [data]
  );
  const filteredItems = useMemo(
    () => (data?.inbox || []).filter((it) => it.bucket === 'filtered'),
    [data]
  );
  const autoItems = useMemo(() => data?.recentAutoImported || [], [data]);
  const xbSettings = data?.settings || {};
  const electronAuth = data?.electronAuth || { available: false, loggedIn: false };
  const syncStatus = data?.syncStatus || {};

  const visionModel = useMemo(
    () => (aiStatus?.models || []).find((m) => m.isVision),
    [aiStatus]
  );

  const activeAiLabel = useMemo(() => {
    if (xbSettings.useVisionAi === false) return 'Local Heuristic Filter';
    if (aiStatus?.activeConnected && aiStatus?.activeLabel) {
      const visionTag = aiStatus.activeIsVision ? ' • Vision' : '';
      return `${aiStatus.activeLabel}${visionTag}`;
    }
    if (visionModel) return `Vision AI (${visionModel.name})`;
    if (aiStatus?.connected) return 'Ollama Text AI';
    return 'Local Heuristic Filter';
  }, [aiStatus, visionModel, xbSettings.useVisionAi]);

  const updateXbSettings = async (patch) => {
    const next = { ...xbSettings, ...patch };
    setData((prev) => (prev ? { ...prev, settings: next } : prev));
    try {
      await fetch('/api/x-bookmarks/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
    } catch {
      showToast?.('Failed to save X Bookmarks settings');
    }
  };

  const handleConnectX = async () => {
    setConnectingX(true);
    try {
      const res = await fetch('/api/x-bookmarks/electron/connect', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        showToast?.(json.error || 'Could not open X login window');
      } else if (json.loggedIn) {
        showToast?.('Connected to X! Ready to sync bookmarks.');
      }
      await loadState();
    } catch {
      showToast?.('Could not reach local backend');
    } finally {
      setConnectingX(false);
    }
  };

  const handleDisconnectX = async () => {
    await fetch('/api/x-bookmarks/electron/disconnect', { method: 'POST' }).catch(() => {});
    showToast?.('Disconnected embedded X session');
    await loadState();
  };

  const handleElectronSync = async () => {
    try {
      const res = await fetch('/api/x-bookmarks/electron/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxCount: syncLimit, workspace }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast?.(json.error || 'Could not start sync');
        return;
      }
      await loadState();
    } catch {
      showToast?.('Could not reach local backend');
    }
  };

  const handleCancelSync = async () => {
    await fetch('/api/x-bookmarks/electron/cancel', { method: 'POST' }).catch(() => {});
    await loadState();
  };

  const handleApprove = async (item) => {
    setActionBusyId(item.tweetId);
    const chosenDest =
      destOverrides[item.tweetId] ||
      (item.destination === 'ignore' ? 'media' : item.destination || 'media');
    const chosenCol =
      colOverrides[item.tweetId] ?? xbSettings.defaultCollectionId ?? '';

    try {
      const res = await fetch(`/api/x-bookmarks/inbox/${item.tweetId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: chosenDest,
          collectionId: chosenCol,
          workspace,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast?.(json.error || 'Failed to import bookmark');
      } else {
        const destName =
          chosenDest === 'site' ? 'Sites' : chosenDest === 'prompt' ? 'Prompts' : 'My Library';
        showToast?.(`Imported to ${destName}`);
        await Promise.all([loadState(), onVaultChanged?.()]);
      }
    } catch {
      showToast?.('Could not reach local backend');
    } finally {
      setActionBusyId('');
    }
  };

  const handleDismiss = async (tweetId) => {
    setActionBusyId(tweetId);
    try {
      await fetch(`/api/x-bookmarks/inbox/${tweetId}/dismiss`, { method: 'POST' });
      setData((prev) =>
        prev
          ? {
              ...prev,
              inbox: (prev.inbox || []).filter((x) => x.tweetId !== tweetId),
              processedCount: (prev.processedCount || 0) + 1,
            }
          : prev
      );
    } finally {
      setActionBusyId('');
    }
  };

  const handleApproveAllReview = async () => {
    if (reviewItems.length === 0) return;
    setActionBusyId('bulk');
    try {
      const res = await fetch('/api/x-bookmarks/inbox/approve-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tweetIds: reviewItems.map((i) => i.tweetId),
          collectionId: xbSettings.defaultCollectionId || '',
          workspace,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        showToast?.(`Imported ${json.count || 0} bookmarks`);
        await Promise.all([loadState(), onVaultChanged?.()]);
      }
    } finally {
      setActionBusyId('');
    }
  };

  const handleClearBucket = async (bucket, resetHistory = false) => {
    if (
      resetHistory &&
      !window.confirm('Reset synced history? Future syncs will re-scan previously synced bookmarks.')
    ) {
      return;
    }
    await fetch('/api/x-bookmarks/inbox/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bucket, resetHistory }),
    });
    showToast?.(resetHistory ? 'Cleared X Bookmarks history' : `Cleared ${bucket} queue`);
    await loadState();
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    const raw = manualText.trim();
    if (!raw || manualBusy) return;
    setManualBusy(true);
    try {
      let body = null;
      if (raw.startsWith('[') || raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        const arr = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.bookmarks)
          ? parsed.bookmarks
          : [parsed];
        body = { bookmarks: arr, source: 'json-import', workspace };
      } else {
        const urls = raw
          .split(/[\s,\n]+/)
          .map((s) => s.trim())
          .filter((s) => /(?:x\.com|twitter\.com)\/[^/]+\/status\/\d+/i.test(s));
        if (urls.length === 0) {
          showToast?.('Paste valid x.com/.../status/... URLs or JSON export');
          setManualBusy(false);
          return;
        }
        body = { urls, source: 'manual-urls', workspace };
      }

      const res = await fetch('/api/x-bookmarks/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast?.(json.error || 'Import failed');
      } else {
        const st = json.stats || {};
        showToast?.(
          `Processed: ${st.autoImported || 0} auto-imported, ${st.review || 0} to review, ${st.filtered || 0} filtered`
        );
        setManualText('');
        setShowManualImport(false);
        await Promise.all([loadState(), onVaultChanged?.()]);
      }
    } catch (err) {
      showToast?.(err.message || 'Invalid JSON or URL list');
    } finally {
      setManualBusy(false);
    }
  };

  const handleOpenExtensionFolder = async () => {
    const res = await fetch('/api/x-bookmarks/open-extension-folder', { method: 'POST' });
    if (res.ok) showToast?.('Opened extension folder in Explorer');
    else showToast?.('Could not open extension folder');
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-white/50">
        <Loader2 className="mr-2 size-4 animate-spin" />
        <span className="text-[13px]">Loading X Bookmarks...</span>
      </div>
    );
  }

  if (
    !electronAuth.loggedIn &&
    reviewItems.length === 0 &&
    autoItems.length === 0 &&
    filteredItems.length === 0
  ) {
    return (
      <div className="flex h-[52vh] flex-col items-center justify-center text-center">
        <div className="mb-3 flex size-11 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#18181b] text-white/80">
          <svg viewBox="0 0 24 24" className="size-5 fill-current" aria-hidden="true">
            <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
          </svg>
        </div>
        <h2 className="text-[15px] font-semibold text-white">X Bookmarks not connected</h2>
        <p className="mt-1.5 max-w-[360px] text-[12.5px] leading-relaxed text-white/50">
          Go to <strong className="text-white/80">Settings → X &amp; Extension</strong> to connect your X account, configure filter rules, or install the browser extension.
        </p>
        <button
          type="button"
          onClick={() => onOpenSettings?.('x')}
          className="mt-4 flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-[12.5px] font-semibold text-white transition-colors hover:bg-[#1d4ed8]"
        >
          <SlidersHorizontal className="size-3.5" />
          <span>Open Settings</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1280px] space-y-4 pb-8">
      {/* Top Connection & Sync Control Card */}
      <div className="rounded-xl border border-white/[0.07] bg-[#141416] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold text-white">X Bookmarks Smart Sync</h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  electronAuth.loggedIn
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-white/[0.06] text-white/55'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    electronAuth.loggedIn ? 'bg-emerald-400' : 'bg-white/40'
                  }`}
                />
                {electronAuth.loggedIn
                  ? 'X Session Connected'
                  : electronAuth.available
                  ? 'X Not Connected'
                  : 'Extension / URL Mode'}
              </span>
              <button
                type="button"
                onClick={onOpenSettings}
                title="Configure AI provider (OpenRouter OAuth, ChatGPT, Claude, Gemini, CLIs, or Local Ollama)"
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors hover:opacity-90 ${
                  (aiStatus?.activeConnected || visionModel) && xbSettings.useVisionAi !== false
                    ? 'bg-[#2563eb]/20 text-[#60a5fa]'
                    : 'bg-white/[0.06] text-white/50'
                }`}
              >
                <Sparkles className="size-3" />
                <span>{activeAiLabel}</span>
              </button>
            </div>
            <p className="text-[12px] text-white/50">
              Filters out memes, off-topic photos, and text chatter — automatically importing high-confidence UI/UX, design sites, and prompts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {electronAuth.available && electronAuth.loggedIn && (
              <>
                <select
                  value={syncLimit}
                  onChange={(e) => setSyncLimit(Number(e.target.value))}
                  disabled={isSyncRunning}
                  className="rounded-lg border border-white/10 bg-[#1c1c1e] px-2.5 py-2 text-[12px] text-white outline-none"
                  title="Max bookmarks to fetch"
                >
                  <option value={30}>Latest 30</option>
                  <option value={60}>Latest 60</option>
                  <option value={120}>Latest 120</option>
                  <option value={200}>Latest 200</option>
                </select>

                {isSyncRunning ? (
                  <button
                    onClick={handleCancelSync}
                    className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-red-500"
                  >
                    <X className="size-3.5" />
                    <span>Stop Sync</span>
                  </button>
                ) : (
                  <button
                    onClick={handleElectronSync}
                    className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
                  >
                    <RefreshCw className="size-3.5" />
                    <span>Sync Bookmarks</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => onOpenSettings?.('x')}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1c1e] px-3 py-2 text-[12px] font-medium text-white/80 hover:bg-white/[0.08] hover:text-white"
            >
              <SlidersHorizontal className="size-3.5" />
              <span>X Settings</span>
            </button>
          </div>
        </div>

        {/* Live Sync Status / Last Sync Summary */}
        {(syncStatus.running || syncStatus.phase === 'error' || syncStatus.phase === 'auth-required' || syncStatus.message) && (
          <div
            className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[12px] ${
              syncStatus.phase === 'error' || syncStatus.phase === 'auth-required'
                ? 'border-red-500/30 bg-red-500/10 text-red-200'
                : syncStatus.running
                ? 'border-[#2563eb]/40 bg-[#2563eb]/15 text-white'
                : 'border-white/[0.07] bg-[#1c1c1e] text-white/75'
            }`}
          >
            <div className="flex items-center gap-2">
              {syncStatus.running ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-[#60a5fa]" />
              ) : syncStatus.phase === 'error' || syncStatus.phase === 'auth-required' ? (
                <AlertCircle className="size-3.5 shrink-0 text-red-400" />
              ) : (
                <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
              )}
              <span>{syncStatus.error || syncStatus.message}</span>
            </div>
            {syncStatus.running && syncStatus.total > 0 && (
              <span className="font-mono text-[11px] text-white/60">
                {syncStatus.processed}/{syncStatus.total} • {syncStatus.autoImported} auto • {syncStatus.review} review • {syncStatus.filtered} filtered
              </span>
            )}
          </div>
        )}

        {/* Collapsible Filter Rules Panel */}
        {showSettingsBar && (
          <div ref={settingsBarRef} className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-white/[0.07] bg-[#1c1c1e] p-3.5 md:grid-cols-2">
            <div className="space-y-2.5">
              <label className="flex items-center justify-between gap-2 text-[12px] text-white/85">
                <span>Auto-import high-confidence design (≥{xbSettings.highConfidenceThreshold || 75}%)</span>
                <input
                  type="checkbox"
                  checked={xbSettings.autoImportHighConfidence !== false}
                  onChange={(e) => updateXbSettings({ autoImportHighConfidence: e.target.checked })}
                  className="size-4 accent-[#2563eb]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-[12px] text-white/85">
                <span>Use AI Vision/LLM ({aiStatus?.activeLabel || 'Active AI'}) to inspect images</span>
                <input
                  type="checkbox"
                  checked={xbSettings.useVisionAi !== false}
                  onChange={(e) => updateXbSettings({ useVisionAi: e.target.checked })}
                  className="size-4 accent-[#2563eb]"
                />
              </label>

              <div className="flex items-center justify-between gap-2 pt-0.5 text-[12px] text-white/75">
                <span>Default Collection for visual imports</span>
                <select
                  value={xbSettings.defaultCollectionId || ''}
                  onChange={(e) => updateXbSettings({ defaultCollectionId: e.target.value })}
                  className="rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1 text-[12px] text-white outline-none"
                >
                  <option value="">My Library (Unsorted)</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-white/[0.06] pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-3.5">
              <div className="text-[11px] font-semibold tracking-wider text-white/45 uppercase">
                Allowed Content Destinations
              </div>
              <label className="flex items-center justify-between gap-2 text-[12px] text-white/85">
                <span>Visual UI/UX, Motion, Branding &amp; 3D → Library</span>
                <input
                  type="checkbox"
                  checked={xbSettings.importMedia !== false}
                  onChange={(e) => updateXbSettings({ importMedia: e.target.checked })}
                  className="size-4 accent-[#2563eb]"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-[12px] text-white/85">
                <span>Design tools &amp; component library links → Sites</span>
                <input
                  type="checkbox"
                  checked={xbSettings.importSites !== false}
                  onChange={(e) => updateXbSettings({ importSites: e.target.checked })}
                  className="size-4 accent-[#2563eb]"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-[12px] text-white/85">
                <span>AI &amp; UI design prompts → Prompts</span>
                <input
                  type="checkbox"
                  checked={xbSettings.importPrompts !== false}
                  onChange={(e) => updateXbSettings({ importPrompts: e.target.checked })}
                  className="size-4 accent-[#2563eb]"
                />
              </label>
            </div>
          </div>
        )}

        {/* Manual URLs / JSON Import Form */}
        {showManualImport && (
          <form ref={manualImportRef} onSubmit={handleManualSubmit} className="mt-3 space-y-2.5 rounded-xl border border-white/[0.07] bg-[#1c1c1e] p-3.5">
            <div className="text-[12px] font-medium text-white/85">
              Paste X post URLs (one per line) or a JSON bookmarks export array:
            </div>
            <textarea
              rows={4}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder={'https://x.com/designer/status/1234567890\nhttps://x.com/builder/status/9876543210'}
              className="w-full rounded-lg border border-white/10 bg-[#141416] p-2.5 font-mono text-[12px] text-white placeholder-white/30 outline-none focus:border-[#2563eb]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualImport(false)}
                className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/[0.06]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={manualBusy || !manualText.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                {manualBusy && <Loader2 className="size-3.5 animate-spin" />}
                <span>Analyze &amp; Import</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Sub-Navigation Tabs + Bulk Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.06] bg-[#141416] p-1">
          {[
            { id: 'review', label: 'Needs Review', count: reviewItems.length },
            { id: 'auto', label: 'Auto-Imported', count: autoItems.length },
            { id: 'filtered', label: 'Filtered Noise', count: filteredItems.length },
          ].map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-white/[0.12] text-white'
                    : 'text-white/60 hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                {t.icon && <t.icon className="size-3.5" />}
                <span>{t.label}</span>
                {typeof t.count === 'number' && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                      active ? 'bg-white/20 text-white' : 'bg-white/[0.07] text-white/50'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'review' && reviewItems.length > 0 && (
            <>
              <button
                onClick={handleApproveAllReview}
                disabled={actionBusyId === 'bulk'}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Check className="size-3.5" />
                <span>Approve All ({reviewItems.length})</span>
              </button>
              <button
                onClick={() => handleClearBucket('review', false)}
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 text-[12px] text-white/65 hover:text-white"
              >
                <Trash2 className="size-3.5" />
                <span>Dismiss All</span>
              </button>
            </>
          )}

          {subTab === 'filtered' && filteredItems.length > 0 && (
            <button
              onClick={() => handleClearBucket('filtered', false)}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#141416] px-3 py-1.5 text-[12px] text-white/70 hover:text-white"
            >
              <Trash2 className="size-3.5" />
              <span>Clear Filtered ({filteredItems.length})</span>
            </button>
          )}

          {(data?.processedCount || 0) > 0 && (
            <button
              onClick={() => handleClearBucket('all', true)}
              title="Reset processed tweet history so future syncs re-check old bookmarks"
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 text-[11px] text-white/50 hover:text-white"
            >
              <RotateCcw className="size-3" />
              <span>Reset History ({data.processedCount})</span>
            </button>
          )}
        </div>
      </div>

      <div ref={tabBodyRef}>
      {/* TAB 1: NEEDS REVIEW */}
      {subTab === 'review' && (
        reviewItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.06] bg-[#141416] px-6 py-14 text-center">
            <Filter className="mb-3 size-8 text-white/25" />
            <div className="text-[14px] font-semibold text-white/85">Review inbox is clear</div>
            <p className="mt-1 max-w-md text-[12px] text-white/45">
              Click <strong>Sync Bookmarks</strong> above or use the Chrome/Edge extension on{' '}
              <span className="font-mono text-white/65">x.com/i/bookmarks</span>. High-confidence UI/UX items auto-import, uncertain ones land here for 1-click review, and noise stays filtered out.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {reviewItems.map((item) => {
              const previewImg = item.media?.[0]?.posterUrl || item.media?.[0]?.url || '';
              const chosenDest =
                destOverrides[item.tweetId] ||
                (item.destination === 'ignore' ? 'media' : item.destination || 'media');
              const chosenCol =
                colOverrides[item.tweetId] ?? xbSettings.defaultCollectionId ?? '';
              const isBusy = actionBusyId === item.tweetId;

              return (
                <div
                  key={item.tweetId}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#141416] p-3.5"
                >
                  <div className="flex gap-3">
                    {previewImg ? (
                      <img
                        src={previewImg}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="h-24 w-28 shrink-0 rounded-lg border border-white/[0.07] bg-[#1c1c1e] object-cover"
                      />
                    ) : (
                      <div className="flex h-24 w-28 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-[#1c1c1e] text-white/25">
                        {chosenDest === 'site' ? (
                          <Link2 className="size-6" />
                        ) : (
                          <FileText className="size-6" />
                        )}
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ScoreBadge score={item.score} />
                        <DestBadge destination={chosenDest} />
                        <span className="truncate text-[11px] font-medium text-white/55">
                          {item.authorHandle || item.authorName}
                        </span>
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-auto text-white/40 hover:text-white"
                          title="Open original X post"
                        >
                          <ExternalLink className="size-3.5" />
                        </a>
                      </div>

                      <div className="truncate text-[13px] font-semibold text-white">
                        {item.title}
                      </div>

                      {item.text && (
                        <p className="line-clamp-2 text-[11.5px] leading-relaxed text-white/65">
                          {item.text}
                        </p>
                      )}

                      <div className="text-[11px] text-[#60a5fa]/90">
                        AI: {item.reason}
                      </div>

                      {item.resolvedUrls?.length > 0 && (
                        <div className="truncate font-mono text-[10.5px] text-white/45">
                          Link: {item.resolvedUrls[0]}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Destination / Collection Picker + Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={chosenDest}
                        onChange={(e) =>
                          setDestOverrides((prev) => ({ ...prev, [item.tweetId]: e.target.value }))
                        }
                        className="rounded-lg border border-white/10 bg-[#1c1c1e] px-2 py-1 text-[11.5px] text-white outline-none"
                      >
                        <option value="media">Save to Library</option>
                        <option value="site">Save to Sites</option>
                        <option value="prompt">Save to Prompts</option>
                      </select>

                      {chosenDest === 'media' && collections.length > 0 && (
                        <select
                          value={chosenCol}
                          onChange={(e) =>
                            setColOverrides((prev) => ({ ...prev, [item.tweetId]: e.target.value }))
                          }
                          className="rounded-lg border border-white/10 bg-[#1c1c1e] px-2 py-1 text-[11.5px] text-white outline-none"
                        >
                          <option value="">Unsorted</option>
                          {collections.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleDismiss(item.tweetId)}
                        disabled={isBusy}
                        className="flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11.5px] text-white/60 hover:bg-white/[0.06] hover:text-white disabled:opacity-40"
                      >
                        <X className="size-3" />
                        <span>Ignore</span>
                      </button>
                      <button
                        onClick={() => handleApprove(item)}
                        disabled={isBusy}
                        className="flex items-center gap-1 rounded-lg bg-[#2563eb] px-3 py-1 text-[11.5px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Check className="size-3" />
                        )}
                        <span>Import</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* TAB 2: AUTO-IMPORTED HISTORY */}
      {subTab === 'auto' && (
        autoItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.06] bg-[#141416] px-6 py-14 text-center">
            <Sparkles className="mb-3 size-8 text-white/25" />
            <div className="text-[14px] font-semibold text-white/85">No auto-imported items yet</div>
            <p className="mt-1 max-w-md text-[12px] text-white/45">
              High-confidence UI/UX references, design sites, and prompts synced from X will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {autoItems.map((it) => (
              <div
                key={it.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#141416] p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {it.previewUrl ? (
                    <img
                      src={it.previewUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-12 shrink-0 rounded-lg border border-white/[0.07] object-cover"
                    />
                  ) : (
                    <div className="flex size-12 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-[#1c1c1e] text-white/30">
                      {it.destination === 'site' ? (
                        <Globe className="size-5" />
                      ) : it.destination === 'prompt' ? (
                        <FileText className="size-5" />
                      ) : (
                        <ImageIcon className="size-5" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ScoreBadge score={it.score} />
                      <DestBadge destination={it.destination} />
                      <span className="truncate text-[13px] font-semibold text-white">
                        {it.title}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px] text-white/50">
                      {it.authorHandle} • {it.reason}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() =>
                      onNavigateView?.(
                        it.destination === 'site'
                          ? 'sites'
                          : it.destination === 'prompt'
                          ? 'prompts'
                          : 'library'
                      )
                    }
                    className="rounded-lg border border-white/10 bg-[#1c1c1e] px-2.5 py-1.5 text-[11.5px] font-medium text-white/80 hover:bg-white/[0.08] hover:text-white"
                  >
                    Open in{' '}
                    {it.destination === 'site'
                      ? 'Sites'
                      : it.destination === 'prompt'
                      ? 'Prompts'
                      : 'Library'}
                  </button>
                  <a
                    href={it.url}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg p-1.5 text-white/40 hover:bg-white/[0.06] hover:text-white"
                    title="Open original X post"
                  >
                    <ExternalLink className="size-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )
      )}

      {/* TAB 3: FILTERED NOISE */}
      {subTab === 'filtered' && (
        filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.06] bg-[#141416] px-6 py-14 text-center">
            <CheckCircle2 className="mb-3 size-8 text-emerald-400/50" />
            <div className="text-[14px] font-semibold text-white/85">No filtered noise waiting</div>
            <p className="mt-1 max-w-md text-[12px] text-white/45">
              Memes, text-only tweets, and non-design images skipped by the AI filter show up here so they never pollute your library (and you can still rescue any false negative).
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredItems.map((item) => {
              const previewImg = item.media?.[0]?.posterUrl || item.media?.[0]?.url || '';
              return (
                <div
                  key={item.tweetId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#141416] p-3 opacity-85 hover:opacity-100"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {previewImg && (
                      <img
                        src={previewImg}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="size-12 shrink-0 rounded-lg border border-white/[0.06] object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ScoreBadge score={item.score} />
                        <span className="text-[11.5px] font-medium text-white/60">
                          {item.authorHandle || item.authorName}
                        </span>
                        <span className="text-[11px] text-red-300/80">• {item.reason}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[12px] text-white/55">
                        {item.text || item.url}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      onClick={() => handleApprove(item)}
                      disabled={actionBusyId === item.tweetId}
                      className="rounded-lg border border-white/10 bg-[#1c1c1e] px-2.5 py-1 text-[11px] font-medium text-white/75 hover:bg-white/[0.08] hover:text-white"
                    >
                      Rescue → Import
                    </button>
                    <button
                      onClick={() => handleDismiss(item.tweetId)}
                      className="rounded-lg p-1.5 text-white/40 hover:bg-white/[0.06] hover:text-red-400"
                      title="Delete forever"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* TAB 4: BROWSER EXTENSION SETUP */}
      {subTab === 'extension' && (
        <div className="rounded-xl border border-white/[0.07] bg-[#141416] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-[15px] font-semibold text-white">
                <Puzzle className="size-4 text-[#60a5fa]" />
                <span>DesignMedia Browser Extension (Chrome / Edge / Brave / Arc)</span>
              </div>
              <p className="mt-1 text-[12.5px] text-white/55">
                Inspired by Marked.dev — adds a <strong>1-click Save to DesignMedia</strong> button on <strong>X, Pinterest &amp; Dribbble</strong>, bulk import bars on{' '}
                <span className="font-mono text-white/75">x.com/i/bookmarks</span> and <strong>Pinterest boards</strong>, plus Save Page / Add to Sites in the popup.
              </p>
            </div>
            <button
              onClick={handleOpenExtensionFolder}
              className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
            >
              <FolderOpen className="size-3.5" />
              <span>Open Extension Folder</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#1c1c1e] px-3 py-2">
            <code className="truncate font-mono text-[11.5px] text-white/80">
              {data?.extensionPath || './extension'}
            </code>
            <button
              onClick={() => {
                navigator.clipboard.writeText(data?.extensionPath || '');
                setCopiedPath(true);
                setTimeout(() => setCopiedPath(false), 2000);
              }}
              className="flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-white/80 hover:bg-white/[0.1]"
            >
              {copiedPath ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
              <span>{copiedPath ? 'Copied' : 'Copy Path'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1e] p-3.5">
              <div className="mb-1 font-mono text-[11px] font-semibold text-[#60a5fa]">STEP 1</div>
              <div className="text-[13px] font-semibold text-white">Open Extensions Page</div>
              <p className="mt-1 text-[11.5px] text-white/55">
                Go to <code className="text-white/80">chrome://extensions</code> (or{' '}
                <code className="text-white/80">edge://extensions</code>) and turn on{' '}
                <strong>Developer mode</strong>.
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1e] p-3.5">
              <div className="mb-1 font-mono text-[11px] font-semibold text-[#60a5fa]">STEP 2</div>
              <div className="text-[13px] font-semibold text-white">Load Unpacked</div>
              <p className="mt-1 text-[11.5px] text-white/55">
                Click <strong>Load unpacked</strong> and select the{' '}
                <code className="text-white/80">extension</code> folder shown above.
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-[#1c1c1e] p-3.5">
              <div className="mb-1 font-mono text-[11px] font-semibold text-[#60a5fa]">STEP 3</div>
              <div className="text-[13px] font-semibold text-white">Save &amp; Sync on X</div>
              <p className="mt-1 text-[11.5px] text-white/55">
                Visit <code className="text-white/80">x.com/i/bookmarks</code> and click{' '}
                <strong>Sync to DesignMedia</strong>, or click the <strong>+</strong> button on any post!
              </p>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
