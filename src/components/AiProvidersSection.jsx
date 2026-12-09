import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Sparkles,
  Check,
  Loader2,
  ExternalLink,
  RefreshCw,
  Terminal,
  KeyRound,
  Unlink,
  Zap,
  Globe,
  Cpu,
} from 'lucide-react';

const OPENROUTER_MODELS = [
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (Fast + Vision)' },
  { id: 'openai/gpt-4o-mini', label: 'ChatGPT GPT-4o Mini (Fast + Vision)' },
  { id: 'openai/gpt-4o', label: 'ChatGPT GPT-4o (Vision)' },
  { id: 'anthropic/claude-3.5-haiku', label: 'Claude 3.5 Haiku (Fast + Vision)' },
  { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (Vision)' },
];

const DIRECT_PROVIDERS = [
  {
    id: 'openai',
    name: 'OpenAI (ChatGPT)',
    keyPlaceholder: 'sk-...',
    consoleUrl: 'https://platform.openai.com/api-keys',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  },
  {
    id: 'anthropic',
    name: 'Anthropic (Claude)',
    keyPlaceholder: 'sk-ant-...',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    models: ['claude-3-5-haiku-latest', 'claude-sonnet-4-20250514'],
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    keyPlaceholder: 'AIza...',
    consoleUrl: 'https://aistudio.google.com/apikey',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  },
  {
    id: 'custom',
    name: 'Custom OpenAI API',
    keyPlaceholder: 'Optional API key...',
    consoleUrl: '',
    models: [],
  },
];

const CLI_CARDS = [
  {
    id: 'cli-claude',
    title: 'Claude Code',
    bin: 'claude',
    desc: 'Uses your Claude account OAuth login',
  },
  {
    id: 'cli-codex',
    title: 'OpenAI Codex',
    bin: 'codex',
    desc: 'Uses your ChatGPT account OAuth login',
  },
  {
    id: 'cli-gemini',
    title: 'Gemini CLI',
    bin: 'gemini',
    desc: 'Uses your Google account OAuth login',
  },
  {
    id: 'cli-agy',
    title: 'Antigravity (agy)',
    bin: 'agy',
    desc: 'Uses your Antigravity account OAuth login',
  },
];

export default function AiProvidersSection({ onRefreshAi }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedDirect, setSelectedDirect] = useState('openai');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('gpt-4o-mini');
  const [baseUrlInput, setBaseUrlInput] = useState('');
  const [openRouterModel, setOpenRouterModel] = useState('google/gemini-2.5-flash');
  const [oauthWaiting, setOauthWaiting] = useState(false);
  const [busyProvider, setBusyProvider] = useState('');
  const [statusMsg, setStatusMsg] = useState(null); // { ok, text }
  const pollRef = useRef(null);

  const loadProviders = useCallback(async (force = false) => {
    try {
      const res = await fetch(`/api/ai/providers${force ? '?refresh=1' : ''}`);
      if (res.ok) {
        const d = await res.json();
        setInfo(d);
        if (d.connections?.openrouter?.model) {
          setOpenRouterModel(d.connections.openrouter.model);
        }
        return d;
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
    return null;
  }, []);

  useEffect(() => {
    loadProviders();
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [loadProviders]);

  // Sync direct provider inputs when switching direct tabs
  useEffect(() => {
    if (!info?.connections) return;
    const conn = info.connections[selectedDirect] || {};
    const meta = DIRECT_PROVIDERS.find((p) => p.id === selectedDirect);
    setApiKeyInput('');
    setModelInput(conn.model || meta?.models?.[0] || '');
    setBaseUrlInput(conn.baseUrl || '');
  }, [selectedDirect, info]);

  const activeProvider = info?.provider || 'ollama';
  const activeSummary = info?.active || {};
  const connections = info?.connections || {};
  const clis = info?.clis || {};

  const activateProvider = async (provider, extra = {}) => {
    setBusyProvider(provider);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/ai/providers/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, activate: true, ...extra }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed to activate provider');
      await loadProviders();
      await onRefreshAi?.();
      setStatusMsg({ ok: true, text: `Active AI switched to ${provider}` });
    } catch (err) {
      setStatusMsg({ ok: false, text: err.message });
    } finally {
      setBusyProvider('');
    }
  };

  const handleDisconnect = async (provider) => {
    setBusyProvider(provider);
    setStatusMsg(null);
    try {
      await fetch('/api/ai/providers/disconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      await loadProviders();
      await onRefreshAi?.();
      setStatusMsg({ ok: true, text: `Disconnected ${provider}` });
    } finally {
      setBusyProvider('');
    }
  };

  const handleTest = async (provider, extra = {}) => {
    setBusyProvider(`test:${provider}`);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/ai/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, ...extra }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) {
        setStatusMsg({ ok: false, text: d.error || 'Connection test failed' });
      } else {
        setStatusMsg({ ok: true, text: `Connected! (${d.source} • ${d.latencyMs}ms)` });
      }
    } catch (err) {
      setStatusMsg({ ok: false, text: err.message || 'Test failed' });
    } finally {
      setBusyProvider('');
    }
  };

  const handleOpenRouterOAuth = async () => {
    setOauthWaiting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/ai/oauth/openrouter/start', { method: 'POST' });
      const d = await res.json();
      if (!res.ok || !d.authUrl) throw new Error(d.error || 'Could not start OpenRouter OAuth');
      // If running in browser mode (not Electron), open OAuth tab directly
      if (!window.kuroDesktop?.isDesktop) {
        window.open(d.authUrl, '_blank', 'noopener,noreferrer');
      }

      let attempts = 0;
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        attempts++;
        const fresh = await loadProviders();
        if (fresh?.connections?.openrouter?.connected) {
          clearInterval(pollRef.current);
          pollRef.current = null;
          setOauthWaiting(false);
          await onRefreshAi?.();
          setStatusMsg({ ok: true, text: 'OpenRouter connected via OAuth and set as active AI!' });
        } else if (attempts >= 80) {
          clearInterval(pollRef.current);
          pollRef.current = null;
          setOauthWaiting(false);
        }
      }, 1500);
    } catch (err) {
      setOauthWaiting(false);
      setStatusMsg({ ok: false, text: err.message });
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-[#141416] p-5 text-[12px] text-white/50">
        <Loader2 className="size-4 animate-spin" />
        <span>Loading AI providers...</span>
      </div>
    );
  }

  const directMeta = DIRECT_PROVIDERS.find((p) => p.id === selectedDirect);
  const directConn = connections[selectedDirect] || {};

  return (
    <div className="space-y-4">
      {/* Active Provider Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2563eb]/35 bg-[#141416] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span
            className={`size-2.5 rounded-full ${
              activeSummary.connected ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
          <div>
            <div className="text-[13px] font-semibold text-white">
              Active AI: {activeSummary.label || activeProvider}
              {activeSummary.model ? ` • ${activeSummary.model}` : ''}
            </div>
            <div className="text-[11.5px] text-white/50">
              Powers X Bookmarks Vision filter, Auto-Tagging, and Ask Library.
              {activeSummary.isVision ? ' Vision enabled.' : ''}
            </div>
          </div>
        </div>
        {activeProvider !== 'ollama' && (
          <button
            type="button"
            onClick={() => activateProvider('ollama')}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11.5px] font-medium text-white/80 hover:bg-white/[0.1] hover:text-white"
          >
            <Cpu className="size-3.5" />
            <span>Switch to Local Ollama</span>
          </button>
        )}
      </div>

      {statusMsg && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-[12px] ${
            statusMsg.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* 1. OpenRouter 1-Click OAuth Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <Sparkles className="size-4 text-[#60a5fa]" />
              <span>1-Click OAuth — OpenRouter</span>
              {connections.openrouter?.connected && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Connected{connections.openrouter.connectedVia === 'oauth' ? ' (OAuth)' : ''}
                </span>
              )}
              {activeProvider === 'openrouter' && (
                <span className="rounded-full bg-[#2563eb]/25 px-2 py-0.5 text-[10px] font-semibold text-[#60a5fa]">
                  Active
                </span>
              )}
            </div>
            <p className="mt-1 text-[12px] text-white/55">
              Sign in once via official OAuth to use <strong>ChatGPT (GPT-4o)</strong>, <strong>Claude</strong>, <strong>Gemini</strong>, and 200+ Vision models without running Local Ollama.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenRouterOAuth}
              disabled={oauthWaiting}
              className="flex items-center gap-1.5 rounded-xl bg-[#2563eb] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-60"
            >
              {oauthWaiting ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Globe className="size-3.5" />
              )}
              <span>
                {oauthWaiting
                  ? 'Waiting for browser sign-in...'
                  : connections.openrouter?.connected
                  ? 'Reconnect OAuth'
                  : 'Connect with OpenRouter'}
              </span>
            </button>
            {connections.openrouter?.connected && (
              <button
                type="button"
                onClick={() => handleDisconnect('openrouter')}
                title="Disconnect OpenRouter"
                className="rounded-xl border border-white/10 p-2 text-white/50 hover:bg-white/[0.08] hover:text-red-400"
              >
                <Unlink className="size-3.5" />
              </button>
            )}
          </div>
        </div>

        {connections.openrouter?.connected && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
            <select
              value={openRouterModel}
              onChange={(e) => {
                setOpenRouterModel(e.target.value);
                activateProvider('openrouter', { model: e.target.value });
              }}
              className="flex-1 min-w-[210px] rounded-lg border border-white/10 bg-[#1c1c1f] px-3 py-2 text-[12px] text-white outline-none"
            >
              {OPENROUTER_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleTest('openrouter', { model: openRouterModel })}
              disabled={busyProvider === 'test:openrouter'}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-[12px] text-white/80 hover:bg-white/[0.1]"
            >
              {busyProvider === 'test:openrouter' ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Zap className="size-3.5" />
              )}
              <span>Test</span>
            </button>
            {activeProvider !== 'openrouter' && (
              <button
                type="button"
                onClick={() => activateProvider('openrouter', { model: openRouterModel })}
                className="rounded-lg bg-emerald-600 px-3 py-2 text-[12px] font-semibold text-white hover:bg-emerald-500"
              >
                Use Active
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2. Official Signed-in Account CLIs (Claude, ChatGPT Codex, Gemini, Agy) */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
              <Terminal className="size-4 text-[#a855f7]" />
              <span>Your Account CLIs (Claude, ChatGPT, Gemini, Agy)</span>
            </div>
            <p className="mt-0.5 text-[12px] text-white/50">
              Use your existing ChatGPT, Claude, Google, or Antigravity account signed in via their official CLI.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadProviders(true)}
            title="Re-scan installed CLIs"
            className="rounded-lg border border-white/10 p-1.5 text-white/55 hover:bg-white/[0.08] hover:text-white"
          >
            <RefreshCw className="size-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {CLI_CARDS.map((card) => {
            const st = clis[card.id] || { installed: false };
            const isActive = activeProvider === card.id;
            return (
              <div
                key={card.id}
                className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                  isActive
                    ? 'border-[#2563eb] bg-[#2563eb]/15'
                    : 'border-white/[0.07] bg-[#1b1b1e]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[12.5px] font-semibold text-white">
                    <span
                      className={`size-2 rounded-full ${
                        st.installed ? 'bg-emerald-400' : 'bg-white/25'
                      }`}
                    />
                    <span className="truncate">{card.title}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-white/45">
                    {st.installed ? card.desc : `CLI "${card.bin}" not detected on PATH`}
                  </div>
                </div>
                {st.installed && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleTest(card.id)}
                      disabled={busyProvider === `test:${card.id}`}
                      className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-white/70 hover:bg-white/10 hover:text-white"
                    >
                      {busyProvider === `test:${card.id}` ? '...' : 'Test'}
                    </button>
                    <button
                      type="button"
                      onClick={() => activateProvider(card.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                        isActive
                          ? 'bg-[#2563eb] text-white'
                          : 'bg-white/[0.08] text-white/85 hover:bg-white/[0.15]'
                      }`}
                    >
                      {isActive ? 'Active' : 'Use'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Direct Official Cloud APIs (OpenAI, Anthropic, Gemini, Custom) */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-3.5">
        <div>
          <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
            <KeyRound className="size-4 text-emerald-400" />
            <span>Direct Provider API Keys (Vision Enabled)</span>
          </div>
          <p className="mt-0.5 text-[12px] text-white/50">
            Connect directly to ChatGPT, Claude, Gemini, or any OpenAI-compatible server (Groq, DeepSeek, LM Studio). Keys stay 100% local in your vault.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {DIRECT_PROVIDERS.map((p) => {
            const active = selectedDirect === p.id;
            const isConnected = connections[p.id]?.connected;
            const isCurrent = activeProvider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedDirect(p.id)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? 'border-white/25 bg-white/[0.12] text-white'
                    : 'border-white/[0.07] bg-[#1b1b1e] text-white/60 hover:text-white'
                }`}
              >
                {isConnected && <span className="size-1.5 rounded-full bg-emerald-400" />}
                <span>{p.name}</span>
                {isCurrent && <Check className="size-3 text-[#60a5fa]" />}
              </button>
            );
          })}
        </div>

        <div className="space-y-2.5 rounded-xl border border-white/[0.07] bg-[#1b1b1e] p-3.5">
          {selectedDirect === 'custom' && (
            <div>
              <label className="mb-1 block text-[11px] font-medium text-white/60">
                Base URL (OpenAI-compatible)
              </label>
              <input
                value={baseUrlInput}
                onChange={(e) => setBaseUrlInput(e.target.value)}
                placeholder="https://api.groq.com/openai/v1 or http://127.0.0.1:1234/v1"
                className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-[#2563eb]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-[11px] font-medium text-white/60">
                  API Key {directConn.hasKey ? `(saved: ${directConn.maskedKey})` : ''}
                </label>
                {directMeta?.consoleUrl && (
                  <a
                    href={directMeta.consoleUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10.5px] text-[#60a5fa] hover:underline"
                  >
                    <span>Get Key</span>
                    <ExternalLink className="size-2.5" />
                  </a>
                )}
              </div>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={directConn.hasKey ? 'Leave blank to keep saved key' : directMeta?.keyPlaceholder}
                className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-[#2563eb]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-white/60">Model</label>
              {directMeta?.models?.length > 0 ? (
                <select
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none focus:border-[#2563eb]"
                >
                  {directMeta.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={modelInput}
                  onChange={(e) => setModelInput(e.target.value)}
                  placeholder="llama-3.2-11b-vision-preview"
                  className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-[#2563eb]"
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {directConn.connected && (
              <button
                type="button"
                onClick={() => handleDisconnect(selectedDirect)}
                className="mr-auto flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] text-red-300/80 hover:bg-red-500/10 hover:text-red-300"
              >
                <Unlink className="size-3" />
                <span>Disconnect</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                handleTest(selectedDirect, {
                  apiKey: apiKeyInput.trim() || undefined,
                  model: modelInput.trim() || undefined,
                  baseUrl: baseUrlInput.trim() || undefined,
                })
              }
              disabled={busyProvider === `test:${selectedDirect}`}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[12px] font-medium text-white/80 hover:bg-white/[0.1]"
            >
              {busyProvider === `test:${selectedDirect}` ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Zap className="size-3.5" />
              )}
              <span>Test</span>
            </button>
            <button
              type="button"
              disabled={
                busyProvider === selectedDirect ||
                (!apiKeyInput.trim() && !directConn.hasKey && selectedDirect !== 'custom') ||
                (selectedDirect === 'custom' && (!baseUrlInput.trim() || !modelInput.trim()))
              }
              onClick={async () => {
                await activateProvider(selectedDirect, {
                  apiKey: apiKeyInput.trim() || undefined,
                  model: modelInput.trim() || undefined,
                  baseUrl: baseUrlInput.trim() || undefined,
                });
                setApiKeyInput('');
              }}
              className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-40"
            >
              <Check className="size-3.5" />
              <span>Save &amp; Use {directMeta?.name}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
