import React, { useState, useEffect, useCallback } from 'react';
import {
  LogIn,
  LogOut,
  RefreshCw,
  Loader2,
  FolderOpen,
  Copy,
  Check,
  Upload,
  SlidersHorizontal,
  Puzzle,
  X as XIcon,
} from 'lucide-react';

export default function XBookmarksSettingsSection({ onChanged, showToast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [connectingX, setConnectingX] = useState(false);
  const [syncLimit, setSyncLimit] = useState(60);
  const [copiedPath, setCopiedPath] = useState(false);
  const [manualText, setManualText] = useState('');
  const [manualBusy, setManualBusy] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch('/api/x-bookmarks');
      if (res.ok) setData(await res.json());
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const electronAuth = data?.electronAuth || { available: false, loggedIn: false };
  const syncStatus = data?.syncStatus || {};
  const xbSettings = data?.settings || {};
  const isSyncRunning = syncStatus.status === 'running';

  useEffect(() => {
    if (!isSyncRunning) return;
    const id = setInterval(async () => {
      try {
        const res = await fetch('/api/x-bookmarks');
        if (res.ok) {
          const json = await res.json();
          setData(json);
          if (json?.syncStatus?.status !== 'running') onChanged?.();
        }
      } catch {}
    }, 1500);
    return () => clearInterval(id);
  }, [isSyncRunning, onChanged]);

  const updateXbSettings = async (patch) => {
    setData((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));
    try {
      await fetch('/api/x-bookmarks/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
    } catch {}
  };

  const handleConnectX = async () => {
    setConnectingX(true);
    try {
      const res = await fetch('/api/x-bookmarks/electron/connect', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        showToast?.(json.error || 'Could not open X login window');
      } else {
        showToast?.(json.loggedIn ? 'X account connected!' : 'Sign-in window closed');
        await loadState();
        onChanged?.();
      }
    } catch {
      showToast?.('Failed to open X login window');
    } finally {
      setConnectingX(false);
    }
  };

  const handleDisconnectX = async () => {
    await fetch('/api/x-bookmarks/electron/disconnect', { method: 'POST' }).catch(() => {});
    showToast?.('Disconnected X session');
    await loadState();
    onChanged?.();
  };

  const handleElectronSync = async () => {
    try {
      const res = await fetch('/api/x-bookmarks/electron/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: syncLimit }),
      });
      const json = await res.json();
      if (!res.ok) {
        showToast?.(json.error || 'Sync failed');
      } else {
        showToast?.('Syncing X Bookmarks...');
        await loadState();
      }
    } catch {
      showToast?.('Failed to start X sync');
    }
  };

  const handleCancelSync = async () => {
    await fetch('/api/x-bookmarks/electron/cancel', { method: 'POST' }).catch(() => {});
    await loadState();
  };

  const handleOpenExtensionFolder = async () => {
    const res = await fetch('/api/x-bookmarks/open-extension-folder', { method: 'POST' });
    if (res.ok) showToast?.('Opened extension folder in Explorer');
    else showToast?.('Could not open extension folder');
  };

  const handleManualImport = async () => {
    const raw = manualText.trim();
    if (!raw) return;
    setManualBusy(true);
    try {
      let payload;
      if (raw.startsWith('[') || raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        payload = Array.isArray(parsed) ? { posts: parsed } : parsed;
      } else {
        const urls = raw.split(/[\n\s,]+/).filter((u) => /^https?:\/\//i.test(u));
        payload = { posts: urls.map((url) => ({ url, text: '' })) };
      }
      const res = await fetch('/api/x-bookmarks/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok) {
        setManualText('');
        showToast?.(`Imported: ${json.autoApproved} auto-saved, ${json.needsReview} in review`);
        await loadState();
        onChanged?.();
      } else {
        showToast?.(json.error || 'Import failed');
      }
    } catch (err) {
      showToast?.(`Invalid input: ${err.message}`);
    } finally {
      setManualBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center text-white/45">
        <Loader2 className="mr-2 size-4 animate-spin" />
        <span className="text-[12px]">Loading X & Extension settings...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 1. X Account Connection */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-semibold text-white">X Account Sync</span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                  electronAuth.loggedIn
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-white/[0.06] text-white/50'
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    electronAuth.loggedIn ? 'bg-emerald-400' : 'bg-white/40'
                  }`}
                />
                {electronAuth.loggedIn ? 'Connected' : 'Not Connected'}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-white/50">
              Sign in via embedded browser session to automatically fetch and filter your X bookmarks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {electronAuth.available && !electronAuth.loggedIn && (
              <button
                type="button"
                onClick={handleConnectX}
                disabled={connectingX}
                className="flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
              >
                {connectingX ? <Loader2 className="size-3.5 animate-spin" /> : <LogIn className="size-3.5" />}
                <span>Connect X Account</span>
              </button>
            )}

            {electronAuth.available && electronAuth.loggedIn && (
              <>
                <select
                  value={syncLimit}
                  onChange={(e) => setSyncLimit(Number(e.target.value))}
                  disabled={isSyncRunning}
                  className="rounded-xl border border-white/10 bg-[#1c1c1e] px-2.5 py-2 text-[12px] text-white outline-none"
                >
                  <option value={30}>Latest 30</option>
                  <option value={60}>Latest 60</option>
                  <option value={120}>Latest 120</option>
                  <option value={200}>Latest 200</option>
                </select>
                {isSyncRunning ? (
                  <button
                    type="button"
                    onClick={handleCancelSync}
                    className="flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-red-500"
                  >
                    <XIcon className="size-3.5" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleElectronSync}
                    className="flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
                  >
                    <RefreshCw className="size-3.5" />
                    <span>Sync Now</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDisconnectX}
                  title="Disconnect X session"
                  className="rounded-xl border border-white/10 bg-[#1c1c1e] p-2 text-white/55 hover:bg-white/[0.08] hover:text-white"
                >
                  <LogOut className="size-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 2. Smart Filter Rules */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
          <SlidersHorizontal className="size-4 text-[#60a5fa]" />
          <span>Smart Filter Rules</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 rounded-xl border border-white/[0.06] bg-[#1a1a1d] p-3 text-[12px]">
            <span className="text-white/55">Auto-import score ≥</span>
            <input
              type="number"
              min={30}
              max={100}
              value={xbSettings.autoApproveThreshold ?? 75}
              onChange={(e) => updateXbSettings({ autoApproveThreshold: Number(e.target.value) || 75 })}
              className="rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 font-mono text-[12px] text-white outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 rounded-xl border border-white/[0.06] bg-[#1a1a1d] p-3 text-[12px]">
            <span className="text-white/55">Review score ≥</span>
            <input
              type="number"
              min={10}
              max={90}
              value={xbSettings.reviewThreshold ?? 40}
              onChange={(e) => updateXbSettings({ reviewThreshold: Number(e.target.value) || 40 })}
              className="rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 font-mono text-[12px] text-white outline-none"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#1a1a1d] p-3 text-[12px]">
            <span className="text-white/80">Use Vision AI</span>
            <input
              type="checkbox"
              checked={xbSettings.useVisionAi !== false}
              onChange={(e) => updateXbSettings({ useVisionAi: e.target.checked })}
              className="size-4 accent-[#2563eb]"
            />
          </label>
        </div>
      </div>

      {/* 3. Browser Extension */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
            <Puzzle className="size-4 text-[#60a5fa]" />
            <span>Browser Extension (Chrome / Edge / Brave / Arc)</span>
          </div>
          <button
            type="button"
            onClick={handleOpenExtensionFolder}
            className="flex items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-white/[0.14]"
          >
            <FolderOpen className="size-3.5" />
            <span>Open Folder</span>
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#1a1a1d] px-3 py-2">
          <code className="truncate font-mono text-[11px] text-white/75">
            {data?.extensionPath || 'extension/'}
          </code>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(data?.extensionPath || '').catch(() => {});
              setCopiedPath(true);
              setTimeout(() => setCopiedPath(false), 1800);
            }}
            className="flex shrink-0 items-center gap-1 rounded-md bg-white/[0.07] px-2.5 py-1 text-[11px] text-white/85 hover:bg-white/[0.14]"
          >
            {copiedPath ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
            <span>{copiedPath ? 'Copied' : 'Copy Path'}</span>
          </button>
        </div>
        <p className="text-[11.5px] text-white/45">
          Open <code className="text-white/70">chrome://extensions</code> (or <code className="text-white/70">edge://extensions</code>), enable <strong className="text-white/70">Developer mode</strong>, click <strong className="text-white/70">Load unpacked</strong>, and select the folder above.
        </p>
      </div>

      {/* 4. Manual URLs / JSON Import */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
          <Upload className="size-4 text-white/70" />
          <span>Manual Import (URLs or JSON)</span>
        </div>
        <textarea
          rows={3}
          value={manualText}
          onChange={(e) => setManualText(e.target.value)}
          placeholder="Paste X post URLs (one per line) or JSON export..."
          className="w-full rounded-xl border border-white/10 bg-[#1a1a1d] p-3 font-mono text-[11.5px] text-white placeholder:text-white/30 outline-none focus:border-[#2563eb]"
        />
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!manualText.trim() || manualBusy}
            onClick={handleManualImport}
            className="rounded-xl bg-white/[0.1] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-white/[0.18] disabled:opacity-40"
          >
            {manualBusy ? 'Importing...' : 'Import'}
          </button>
        </div>
      </div>
    </div>
  );
}
