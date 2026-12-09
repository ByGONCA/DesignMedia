import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Cpu,
  Terminal,
  Globe,
  HardDrive,
  Check,
  Copy,
  Download,
  Play,
  RefreshCw,
  Loader2,
  Monitor,
  Moon,
  Sun,
  Sparkles,
  Search,
  Bookmark,
  Link2,
  FileText,
  Wrench,
  Plus,
  Trash2,
  Inbox,
} from 'lucide-react';

import AiProvidersSection from './AiProvidersSection';
import XBookmarksSettingsSection from './XBookmarksSettingsSection';
import { animateModalIn, animateModalOut } from '../utils/motion';

export default function SettingsModal({
  initialTab = 'ai',
  settings,
  onSave,
  onRefreshAi,
  onVaultChanged,
  showToast,
  onClose,
}) {
  const backdropRef = useRef(null);
  const panelRef = useRef(null);
  const closingRef = useRef(false);

  useEffect(() => {
    closingRef.current = false;
    animateModalIn(backdropRef.current, panelRef.current);
  }, []);

  const handleRequestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    animateModalOut(backdropRef.current, panelRef.current, onClose);
  }, [onClose]);
  const [tab, setTab] = useState(initialTab || 'ai'); // ai | mcp | discover | storage
  const [ollamaInfo, setOllamaInfo] = useState({
    installed: false,
    running: false,
    models: [],
    binPath: '',
  });
  const [mcpInfo, setMcpInfo] = useState({ mcpPath: '', tools: [], configJson: '' });

  const [aiModel, setAiModel] = useState(settings?.aiModel || '');
  const [autoAnalyze, setAutoAnalyze] = useState(settings?.autoAnalyze !== false);
  const [theme, setTheme] = useState(settings?.theme || 'system');
  const [freeApiUrl, setFreeApiUrl] = useState(settings?.freeApiUrl || '');
  const [freeApiKey, setFreeApiKey] = useState(settings?.freeApiKey || '');

  const [busyMsg, setBusyMsg] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [apiTestResult, setApiTestResult] = useState(null);
  const [testingApi, setTestingApi] = useState(false);
  const [enableGodly, setEnableGodly] = useState(settings?.enableGodly !== false);
  const [enableUiLibraries, setEnableUiLibraries] = useState(
    settings?.enableUiLibraries !== false
  );

  const [skills, setSkills] = useState([]);
  const [cliStatus, setCliStatus] = useState({ dmLinked: false, monidInstalled: false });
  const [skillUrl, setSkillUrl] = useState('');
  const [customPkg, setCustomPkg] = useState('');
  const [showCreateSkill, setShowCreateSkill] = useState(false);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillDesc, setNewSkillDesc] = useState('');
  const [newSkillBody, setNewSkillBody] = useState('');
  const [storageAudit, setStorageAudit] = useState(null);
  const [storageBusy, setStorageBusy] = useState(false);

  const runStorageAudit = async () => {
    setStorageBusy(true);
    try {
      const res = await fetch('/api/storage/audit');
      if (res.ok) setStorageAudit(await res.json());
      else setBusyMsg('Failed to run storage audit');
    } catch {
      setBusyMsg('Could not reach local backend for storage audit');
    } finally {
      setStorageBusy(false);
    }
  };

  const runOrphanCleanup = async () => {
    if (!storageAudit || storageAudit.orphanedCount === 0) return;
    if (!window.confirm(`Delete ${storageAudit.orphanedCount} orphaned files (${(storageAudit.orphanedBytes / 1024 / 1024).toFixed(2)} MB)? Vault items will not be touched.`)) {
      return;
    }
    setStorageBusy(true);
    try {
      const res = await fetch('/api/storage/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });
      if (res.ok) {
        const data = await res.json();
        setBusyMsg(`Removed ${data.deletedCount} orphaned files (${(data.reclaimedBytes / 1024 / 1024).toFixed(2)} MB freed)`);
        await runStorageAudit();
      } else {
        setBusyMsg('Failed to clean up orphaned files');
      }
    } catch {
      setBusyMsg('Could not reach local backend for cleanup');
    } finally {
      setStorageBusy(false);
    }
  };

  const checkOllama = async () => {
    try {
      const r = await fetch('/api/ollama/check');
      if (r.ok) setOllamaInfo(await r.json());
    } catch {
      // ignore
    }
  };

  const loadMcp = async () => {
    try {
      const r = await fetch('/api/mcp/info');
      if (r.ok) setMcpInfo(await r.json());
    } catch {
      // ignore
    }
  };

  const loadSkillsAndCli = async () => {
    try {
      const [sRes, cRes] = await Promise.all([
        fetch('/api/skills'),
        fetch('/api/cli/status'),
      ]);
      if (sRes.ok) {
        const d = await sRes.json();
        setSkills(d.skills || []);
      }
      if (cRes.ok) setCliStatus(await cRes.json());
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    checkOllama();
    loadMcp();
    loadSkillsAndCli();
  }, []);

  const handleInstallOllama = async () => {
    setBusyMsg('Installing Ollama via Windows winget (this may take 1-2 minutes)...');
    try {
      const r = await fetch('/api/ollama/install', { method: 'POST' });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Install failed');
      setBusyMsg('Ollama installed! Starting local AI service...');
      await fetch('/api/ollama/start', { method: 'POST' });
      await checkOllama();
      await onRefreshAi();
      setBusyMsg('');
    } catch (err) {
      setBusyMsg(err.message);
    }
  };

  const handleStartOllama = async () => {
    setBusyMsg('Starting Ollama...');
    try {
      await fetch('/api/ollama/start', { method: 'POST' });
      await checkOllama();
      await onRefreshAi();
      setBusyMsg('');
    } catch {
      setBusyMsg('Failed to start Ollama');
    }
  };

  const handlePullModel = async (modelName = 'qwen2.5vl:3b') => {
    setBusyMsg(`Downloading Vision AI model (${modelName})... This only runs once.`);
    try {
      const r = await fetch('/api/ollama/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelName }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Download failed');
      setAiModel(modelName);
      await checkOllama();
      await onRefreshAi();
      setBusyMsg('');
    } catch (err) {
      setBusyMsg(err.message);
    }
  };

  const handleSaveAll = async () => {
    try {
      await onSave({
        aiModel,
        autoAnalyze,
        theme,
        enableGodly,
        enableUiLibraries,
        freeApiUrl: freeApiUrl.trim(),
        freeApiKey: freeApiKey.trim(),
      });
      await onRefreshAi();
      onClose();
    } catch {
      setBusyMsg('Failed to save settings');
    }
  };

  const buildAiSetupPrompt = () => {
    const mcpPath = mcpInfo.mcpPath || './mcp/designmedia-mcp.js';
    return `Please install and configure the "designmedia" MCP server in my MCP configuration file so you can access my local DesignMedia visual library.

Use these exact settings:
- Server name: designmedia
- Command: node
- Args: ["${mcpPath.replace(/\\/g, '\\\\')}"]

JSON configuration to add under "mcpServers":
${mcpInfo.configJson}

Once added, verify the connection by listing my DesignMedia collections.`;
  };

  const navTabs = [
    { id: 'ai', label: 'AI & Theme', desc: 'OAuth, Cloud & Local AI', icon: Cpu },
    { id: 'x', label: 'X & Extension', desc: 'X sync & browser extension', icon: Inbox },
    { id: 'mcp', label: 'MCP Server', desc: 'Connect AI tools', icon: Terminal },
    { id: 'skills', label: 'Skills & CLI', desc: 'Install skills & dm CLI', icon: Wrench },
    { id: 'discover', label: 'Discover & APIs', desc: 'Feeds & freeapi.so', icon: Globe },
    { id: 'storage', label: 'Local Storage', desc: 'Files & database', icon: HardDrive },
  ];

  return (
    <div
      ref={backdropRef}
      onClick={handleRequestClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="flex h-[660px] max-h-[90vh] w-full max-w-[920px] overflow-hidden rounded-[18px] border border-white/[0.1] bg-[#1a1a1d] shadow-[0_32px_100px_rgba(0,0,0,0.85)]"
      >
        {/* Left Navigation */}
        <div className="w-[235px] shrink-0 border-r border-white/[0.07] bg-[#151517] p-4">
          <div className="mb-5 px-2.5 pt-1 text-[16px] font-bold tracking-tight text-white">
            Settings
          </div>
          <div className="space-y-1.5">
            {navTabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-white/[0.1] text-white'
                      : 'text-white/60 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <Icon className={`size-4 shrink-0 ${active ? 'text-[#60a5fa]' : 'text-white/50'}`} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold leading-tight">{t.label}</div>
                    <div className="mt-0.5 truncate text-[11px] text-white/40">{t.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-7 py-4">
            <div>
              <h2 className="text-[16px] font-semibold text-white">
                {navTabs.find((t) => t.id === tab)?.label}
              </h2>
              <p className="text-[12px] text-white/45">
                {navTabs.find((t) => t.id === tab)?.desc}
              </p>
            </div>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto p-7">
            {busyMsg && (
              <div className="flex items-center gap-3 rounded-xl border border-[#2563eb]/40 bg-[#2563eb]/15 px-4 py-3.5 text-[13px] text-white">
                <Loader2 className="size-4 shrink-0 animate-spin text-[#60a5fa]" />
                <span>{busyMsg}</span>
              </div>
            )}

            {/* TAB 1: AI PROVIDERS & THEME */}
            {tab === 'ai' && (
              <>
                <AiProvidersSection onRefreshAi={onRefreshAi} />

                {/* Ollama Card */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5 text-[14px] font-semibold text-white">
                        <span
                          className={`size-2.5 rounded-full ${
                            ollamaInfo.running
                              ? 'bg-emerald-400'
                              : ollamaInfo.installed
                              ? 'bg-amber-400'
                              : 'bg-red-400'
                          }`}
                        />
                        {ollamaInfo.running
                          ? 'Local AI (Ollama) is running'
                          : ollamaInfo.installed
                          ? 'Ollama is installed, but stopped'
                          : 'Ollama is not installed yet'}
                      </div>
                      <p className="mt-1.5 text-[13px] leading-relaxed text-white/55">
                        Ollama lets DesignMedia analyze screenshots, generate tags, and answer questions 100% offline on your PC.
                      </p>
                    </div>
                    <button
                      onClick={checkOllama}
                      className="rounded-lg border border-white/10 p-2 text-white/60 hover:bg-white/10 hover:text-white"
                      title="Refresh status"
                    >
                      <RefreshCw className="size-4" />
                    </button>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2.5">
                    {!ollamaInfo.installed && (
                      <button
                        onClick={handleInstallOllama}
                        className="flex items-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-[#1d4ed8]"
                      >
                        <Download className="size-4" />
                        Install Ollama Automatically
                      </button>
                    )}

                    {ollamaInfo.installed && !ollamaInfo.running && (
                      <button
                        onClick={handleStartOllama}
                        className="flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-[13px] font-semibold text-white hover:bg-emerald-500"
                      >
                        <Play className="size-4" />
                        Start Ollama Now
                      </button>
                    )}

                    {ollamaInfo.running && (
                      <button
                        onClick={() => handlePullModel('qwen2.5vl:3b')}
                        className="flex items-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] px-4 py-2.5 text-[13px] font-medium text-white hover:bg-white/[0.12]"
                      >
                        <Download className="size-4 text-[#60a5fa]" />
                        Download Vision AI (qwen2.5vl:3b)
                      </button>
                    )}
                  </div>
                </div>

                {/* Model Selector */}
                {ollamaInfo.running && (
                  <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                    <label className="mb-1.5 block text-[13px] font-semibold text-white">
                      Active AI Model
                    </label>
                    <p className="mb-3 text-[12px] text-white/50">
                      Choose which installed Ollama model analyzes your designs. Vision models can see inside images.
                    </p>
                    <select
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      className="w-full rounded-xl border border-white/12 bg-[#1c1c1f] px-4 py-3 text-[13px] text-white outline-none focus:border-[#2563eb]"
                    >
                      <option value="">Auto-select best installed model</option>
                      {ollamaInfo.models.map((m) => (
                        <option key={m.name} value={m.name}>
                          {m.name} {m.isVision ? '• Vision' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Auto-tag toggle */}
                <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/[0.08] bg-[#141416] px-5 py-4">
                  <div>
                    <div className="text-[13px] font-semibold text-white">Auto-tag on upload</div>
                    <div className="mt-0.5 text-[12px] text-white/50">
                      Automatically generate titles, tags, and color palettes when you add images or links
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoAnalyze}
                    onChange={(e) => setAutoAnalyze(e.target.checked)}
                    className="size-4 accent-[#2563eb]"
                  />
                </label>

                {/* Appearance */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="mb-1 text-[13px] font-semibold text-white">Appearance</div>
                  <p className="mb-3.5 text-[12px] text-white/50">
                    System mode automatically follows your Windows light or dark setting.
                  </p>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { id: 'system', label: 'System (Default)', icon: Monitor },
                      { id: 'dark', label: 'Dark Mode', icon: Moon },
                      { id: 'light', label: 'Light Mode', icon: Sun },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = theme === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTheme(opt.id)}
                          className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-[13px] font-medium transition-colors ${
                            active
                              ? 'border-[#2563eb] bg-[#2563eb]/20 text-white'
                              : 'border-white/10 bg-white/[0.03] text-white/65 hover:text-white'
                          }`}
                        >
                          <Icon className="size-4" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* TAB: X & EXTENSION */}
            {tab === 'x' && (
              <XBookmarksSettingsSection onChanged={onVaultChanged} showToast={showToast} />
            )}

            {/* TAB 2: MCP SERVER */}
            {tab === 'mcp' && (
              <>
                {/* Main AI Prompt CTA Card */}
                <div className="rounded-2xl border border-[#2563eb]/35 bg-gradient-to-br from-[#2563eb]/15 to-[#141416] p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-[15px] font-bold text-white">
                        <Sparkles className="size-4 text-[#60a5fa]" />
                        Connect DesignMedia to your AI
                      </div>
                      <p className="mt-1.5 max-w-lg text-[13px] leading-relaxed text-white/65">
                        Copy this setup prompt and send it directly to Claude, Cursor, Windsurf, or Antigravity — your AI will install and connect the MCP server for you automatically.
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(buildAiSetupPrompt());
                        setCopiedPrompt(true);
                        setTimeout(() => setCopiedPrompt(false), 2500);
                      }}
                      className="flex items-center gap-2 rounded-xl bg-[#2563eb] px-5 py-2.5 text-[13px] font-semibold text-white shadow-lg transition-colors hover:bg-[#1d4ed8]"
                    >
                      {copiedPrompt ? <Check className="size-4" /> : <Copy className="size-4" />}
                      {copiedPrompt ? 'Prompt Copied! Paste it in your AI' : 'Copy Setup Prompt for AI'}
                    </button>
                  </div>
                </div>

                {/* What your AI can do (Human-friendly) */}
                <div>
                  <div className="mb-3 text-[13px] font-semibold text-white">
                    What your AI assistant can do once connected
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {[
                      {
                        icon: Search,
                        title: 'Search your library',
                        desc: 'Find references by style, tag, platform, or hex color.',
                      },
                      {
                        icon: Bookmark,
                        title: 'Read your collections',
                        desc: 'Inspect any collection to match your visual taste.',
                      },
                      {
                        icon: Link2,
                        title: 'Save social & web links',
                        desc: 'Ask your AI to wrap and save URLs directly into folders.',
                      },
                      {
                        icon: FileText,
                        title: 'Write design notes',
                        desc: 'Store UI specs and prompts inside your collections.',
                      },
                    ].map((cap) => {
                      const Icon = cap.icon;
                      return (
                        <div
                          key={cap.title}
                          className="flex items-start gap-3 rounded-xl border border-white/[0.07] bg-[#141416] p-4"
                        >
                          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-[#60a5fa]">
                            <Icon className="size-4" />
                          </div>
                          <div>
                            <div className="text-[13px] font-semibold text-white">{cap.title}</div>
                            <div className="mt-0.5 text-[12px] text-white/50">{cap.desc}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Manual JSON Config (Secondary) */}
                <div className="rounded-2xl border border-white/[0.07] bg-[#141416] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[12px] font-medium text-white/60">
                      Manual JSON Configuration (advanced)
                    </span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(mcpInfo.configJson);
                        setCopiedJson(true);
                        setTimeout(() => setCopiedJson(false), 2000);
                      }}
                      className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-white/80 hover:bg-white/10"
                    >
                      {copiedJson ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                      {copiedJson ? 'Copied' : 'Copy JSON'}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-xl bg-[#0e0e10] p-3.5 font-mono text-[11px] leading-relaxed text-white/75">
                    {mcpInfo.configJson}
                  </pre>
                </div>
              </>
            )}

            {/* TAB 2.5: SKILLS & CLI */}
            {tab === 'skills' && (
              <>
                {/* DesignMedia Built-in CLI */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-white">
                        <span
                          className={`size-2.5 rounded-full ${
                            cliStatus.dmLinked ? 'bg-emerald-400' : 'bg-amber-400'
                          }`}
                        />
                        DesignMedia CLI (dm)
                      </div>
                      <p className="mt-1 text-[12px] text-white/55">
                        Control DesignMedia from PowerShell or CMD: search, wrap links, list collections, and install skills.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setBusyMsg('Linking global "dm" and "designmedia" CLI commands...');
                        const r = await fetch('/api/cli/link', { method: 'POST' });
                        const d = await r.json();
                        setBusyMsg(d.ok ? '' : d.error || 'Link failed');
                        await loadSkillsAndCli();
                      }}
                      className="shrink-0 rounded-xl bg-[#2563eb] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
                    >
                      {cliStatus.dmLinked ? 'Re-link CLI' : 'Install Global CLI (dm)'}
                    </button>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-1.5 font-mono text-[11px] text-white/80 sm:grid-cols-2">
                    <div className="rounded-lg bg-[#0e0e10] px-3 py-2">dm open</div>
                    <div className="rounded-lg bg-[#0e0e10] px-3 py-2">dm search dark</div>
                    <div className="rounded-lg bg-[#0e0e10] px-3 py-2">dm wrap https://x.com/...</div>
                    <div className="rounded-lg bg-[#0e0e10] px-3 py-2">dm skill install &lt;url&gt;</div>
                  </div>
                </div>

                {/* External CLIs */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[13px] font-semibold text-white">Install External CLIs</div>
                      <div className="text-[11px] text-white/50">
                        Monid CLI: {cliStatus.monidInstalled ? 'Installed' : 'Not installed'}
                      </div>
                    </div>
                    {!cliStatus.monidInstalled && (
                      <button
                        type="button"
                        onClick={async () => {
                          setBusyMsg('Installing @monid-ai/cli@latest...');
                          const r = await fetch('/api/cli/install', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ pkg: '@monid-ai/cli@latest' }),
                          });
                          const d = await r.json();
                          setBusyMsg(d.ok ? '' : d.error || 'Install failed');
                          await loadSkillsAndCli();
                        }}
                        className="rounded-lg border border-white/12 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.12]"
                      >
                        Install Monid CLI
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={customPkg}
                      onChange={(e) => setCustomPkg(e.target.value)}
                      placeholder="npm package name (e.g. @monid-ai/cli@latest)"
                      className="flex-1 rounded-xl border border-white/10 bg-[#1c1c1f] px-3.5 py-2 font-mono text-[12px] text-white outline-none focus:border-[#2563eb]"
                    />
                    <button
                      type="button"
                      disabled={!customPkg.trim()}
                      onClick={async () => {
                        setBusyMsg(`Installing ${customPkg.trim()}...`);
                        const r = await fetch('/api/cli/install', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ pkg: customPkg.trim() }),
                        });
                        const d = await r.json();
                        setBusyMsg(d.ok ? '' : d.error || 'Install failed');
                        if (d.ok) setCustomPkg('');
                        await loadSkillsAndCli();
                      }}
                      className="rounded-xl border border-white/12 bg-white/[0.06] px-4 py-2 text-[12px] font-semibold text-white hover:bg-white/[0.12] disabled:opacity-40"
                    >
                      Install CLI
                    </button>
                  </div>
                </div>

                {/* Skills Manager */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[14px] font-semibold text-white">AI Skills</div>
                      <p className="text-[12px] text-white/50">
                        Install SKILL.md files from any URL or create your own custom skills inside DesignMedia.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCreateSkill((v) => !v)}
                      className="flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.12]"
                    >
                      <Plus className="size-3.5" />
                      Create Skill
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <input
                      value={skillUrl}
                      onChange={(e) => setSkillUrl(e.target.value)}
                      placeholder="https://monid.ai/SKILL.md or any SKILL.md URL"
                      className="flex-1 rounded-xl border border-white/10 bg-[#1c1c1f] px-3.5 py-2 font-mono text-[12px] text-white outline-none focus:border-[#2563eb]"
                    />
                    <button
                      type="button"
                      disabled={!skillUrl.trim()}
                      onClick={async () => {
                        setBusyMsg('Installing skill...');
                        const r = await fetch('/api/skills/install', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ url: skillUrl.trim() }),
                        });
                        const d = await r.json();
                        setBusyMsg(d.ok ? '' : d.error || 'Skill install failed');
                        if (d.ok) setSkillUrl('');
                        await loadSkillsAndCli();
                      }}
                      className="rounded-xl bg-[#2563eb] px-4 py-2 text-[12px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-40"
                    >
                      Install Skill
                    </button>
                  </div>

                  {showCreateSkill && (
                    <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#1b1b1e] p-4">
                      <input
                        value={newSkillName}
                        onChange={(e) => setNewSkillName(e.target.value)}
                        placeholder="Skill name (e.g. my-ui-style)"
                        className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                      />
                      <input
                        value={newSkillDesc}
                        onChange={(e) => setNewSkillDesc(e.target.value)}
                        placeholder="Short description"
                        className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                      />
                      <textarea
                        rows={3}
                        value={newSkillBody}
                        onChange={(e) => setNewSkillBody(e.target.value)}
                        placeholder="Markdown instructions for the AI..."
                        className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowCreateSkill(false)}
                          className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!newSkillName.trim()}
                          onClick={async () => {
                            await fetch('/api/skills/install', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                name: newSkillName,
                                description: newSkillDesc,
                                instructions: newSkillBody,
                              }),
                            });
                            setNewSkillName('');
                            setNewSkillDesc('');
                            setNewSkillBody('');
                            setShowCreateSkill(false);
                            await loadSkillsAndCli();
                          }}
                          className="rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-[12px] font-semibold text-white"
                        >
                          Save Skill
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Installed Skills List */}
                  <div className="space-y-2">
                    {skills.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#1b1b1e] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-semibold text-white">{s.name}</span>
                            <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-white/60">
                              {s.scope}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-white/50">{s.description}</div>
                        </div>
                        {s.scope === 'local' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch(`/api/skills/${s.folder}`, { method: 'DELETE' });
                              await loadSkillsAndCli();
                            }}
                            className="rounded p-1.5 text-white/40 hover:bg-white/10 hover:text-red-400"
                            title="Delete skill"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* TAB 3: DISCOVER & APIS */}
            {tab === 'discover' && (
              <>
                {/* Built-in Live Sources */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="mb-1 text-[14px] font-semibold text-white">
                    Built-in Discover Sources
                  </div>
                  <p className="mb-4 text-[12px] text-white/50">
                    Choose which design platforms appear automatically in your Discover feed.
                  </p>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/[0.07] bg-[#1b1b1e] px-4 py-3 sm:col-span-2">
                      <div>
                        <div className="text-[13px] font-semibold text-white">Godly Websites</div>
                        <div className="text-[11px] text-white/45">Landing pages & Motion</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={enableGodly}
                        onChange={(e) => setEnableGodly(e.target.checked)}
                        className="size-4 accent-[#2563eb]"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/[0.07] bg-[#1b1b1e] px-4 py-3 sm:col-span-2">
                      <div>
                        <div className="text-[13px] font-semibold text-white">
                          UI Component Libraries (7 sources)
                        </div>
                        <div className="text-[11px] text-white/45">
                          HorizonX, Bencho, Transitions.dev, BoardUI, ObsidianUI, Aceternity UI, Astryx
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={enableUiLibraries}
                        onChange={(e) => setEnableUiLibraries(e.target.checked)}
                        className="size-4 accent-[#2563eb]"
                      />
                    </label>
                  </div>
                </div>

                {/* FreeAPI / External Social API */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5 space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[14px] font-semibold text-white">
                        FreeAPI & External Social Feeds (freeapi.so)
                      </div>
                      <p className="mt-1 text-[12px] leading-relaxed text-white/55">
                        Connect <code className="text-white/80">freeapi.so</code> or any JSON feed returning posts/images from X, TikTok, or Reddit.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!freeApiUrl.trim() || testingApi}
                      onClick={async () => {
                        setTestingApi(true);
                        setApiTestResult(null);
                        try {
                          const r = await fetch(freeApiUrl.trim(), {
                            headers: freeApiKey.trim()
                              ? { Authorization: `Bearer ${freeApiKey.trim()}` }
                              : {},
                          });
                          if (!r.ok) throw new Error(`HTTP ${r.status}`);
                          const json = await r.json();
                          const arr = Array.isArray(json)
                            ? json
                            : json.data || json.items || json.results || [];
                          setApiTestResult({
                            ok: true,
                            msg: `Connected! Found ${Array.isArray(arr) ? arr.length : 1} items.`,
                          });
                        } catch (err) {
                          setApiTestResult({ ok: false, msg: err.message || 'Connection failed' });
                        } finally {
                          setTestingApi(false);
                        }
                      }}
                      className="shrink-0 rounded-xl border border-white/12 bg-white/[0.06] px-3.5 py-2 text-[12px] font-semibold text-white hover:bg-white/[0.12] disabled:opacity-40"
                    >
                      {testingApi ? 'Testing...' : 'Test Endpoint'}
                    </button>
                  </div>

                  {apiTestResult && (
                    <div
                      className={`rounded-xl border px-3.5 py-2 text-[12px] ${
                        apiTestResult.ok
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-red-500/30 bg-red-500/10 text-red-300'
                      }`}
                    >
                      {apiTestResult.msg}
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-[12px] font-medium text-white/70">
                      Feed Endpoint URL
                    </label>
                    <input
                      value={freeApiUrl}
                      onChange={(e) => setFreeApiUrl(e.target.value)}
                      placeholder="https://freeapi.so/... or custom JSON endpoint"
                      className="w-full rounded-xl border border-white/10 bg-[#1c1c1f] px-3.5 py-2.5 font-mono text-[12px] text-white outline-none focus:border-[#2563eb]"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[12px] font-medium text-white/70">
                      API Key / Bearer Token (optional)
                    </label>
                    <input
                      type="password"
                      value={freeApiKey}
                      onChange={(e) => setFreeApiKey(e.target.value)}
                      placeholder="Optional token"
                      className="w-full rounded-xl border border-white/10 bg-[#1c1c1f] px-3.5 py-2.5 font-mono text-[12px] text-white outline-none focus:border-[#2563eb]"
                    />
                  </div>
                </div>

                {/* DesignMedia Local REST API Info */}
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="mb-1 text-[13px] font-semibold text-white">
                    DesignMedia Local REST API
                  </div>
                  <p className="mb-3 text-[12px] text-white/50">
                    Use these local endpoints in your own scripts, browser extensions, or automations:
                  </p>
                  <div className="space-y-1.5 font-mono text-[11px] text-white/80">
                    <div className="flex items-center justify-between rounded-lg bg-[#0e0e10] px-3 py-2">
                      <span>GET http://127.0.0.1:3847/api/search?q=dark</span>
                      <span className="text-white/40">Search vault</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-[#0e0e10] px-3 py-2">
                      <span>POST http://127.0.0.1:3847/api/ingest-link</span>
                      <span className="text-white/40">Wrap & save URL</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-[#0e0e10] px-3 py-2">
                      <span>GET http://127.0.0.1:3847/api/vault</span>
                      <span className="text-white/40">Full local JSON</span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* TAB 4: LOCAL STORAGE */}
            {tab === 'storage' && (
              <div className="space-y-4">
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="text-[13px] font-semibold text-white">Local Media Folder</div>
                  <p className="mt-1 text-[12px] text-white/50">
                    All uploaded images, videos, and cached social previews are stored directly on your drive:
                  </p>
                  <div className="mt-2.5 rounded-lg bg-[#0e0e10] px-3 py-2 font-mono text-[12px] text-white/85">
                    ./data/uploads/
                  </div>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="text-[13px] font-semibold text-white">Local Vault Database</div>
                  <p className="mt-1 text-[12px] text-white/50">
                    Collections, tags, color palettes, notes, and settings are saved locally in:
                  </p>
                  <div className="mt-2.5 rounded-lg bg-[#0e0e10] px-3 py-2 font-mono text-[12px] text-white/85">
                    ./data/vault.json
                  </div>
                </div>
                <div className="rounded-2xl border border-white/[0.08] bg-[#141416] p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-semibold text-white">Storage Integrity & Orphaned Media</div>
                      <p className="mt-1 text-[12px] text-white/50">
                        Scan ./data/uploads/ for unreferenced cache files (dry-run first; vault items are never deleted).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={runStorageAudit}
                      disabled={storageBusy}
                      className="shrink-0 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.12] disabled:opacity-50"
                    >
                      {storageBusy ? 'Scanning...' : 'Scan Storage'}
                    </button>
                  </div>
                  {storageAudit && (
                    <div className="mt-3 space-y-2 rounded-xl border border-white/[0.06] bg-[#0e0e10] p-3 text-[12px] text-white/75">
                      <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px]">
                        <span>Uploads: {storageAudit.uploadsCount} ({(storageAudit.uploadsBytes / 1024 / 1024).toFixed(2)} MB)</span>
                        <span>Vault: {storageAudit.vaultItemsCount}</span>
                        <span>Orphans: {storageAudit.orphanedCount} ({(storageAudit.orphanedBytes / 1024 / 1024).toFixed(2)} MB)</span>
                        <span>Missing Vault Refs: {storageAudit.missingVaultFiles?.length || 0}</span>
                      </div>
                      {storageAudit.orphanedCount > 0 && (
                        <button
                          type="button"
                          onClick={runOrphanCleanup}
                          disabled={storageBusy}
                          className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/30"
                        >
                          Clean {storageAudit.orphanedCount} Orphaned Files
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 border-t border-white/[0.07] px-7 py-4">
            <button
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-[13px] font-medium text-white/65 hover:bg-white/[0.06] hover:text-white"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveAll}
              className="rounded-xl bg-[#2563eb] px-5 py-2 text-[13px] font-semibold text-white hover:bg-[#1d4ed8]"
            >
              Save Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
