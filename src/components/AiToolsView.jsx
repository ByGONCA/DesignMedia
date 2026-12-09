import React, { useState, useRef, useEffect } from 'react';
import {
  Wrench,
  Terminal,
  FileText,
  Plus,
  Trash2,
  Copy,
  Check,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';
import { animateViewEnter, animateDropdownIn, gsap } from '../utils/motion';

export default function AiToolsView({
  activeTab = 'all',
  onTabChange,
  skills = [],
  mcps = [],
  setMcps,
  prompts = [],
  setPrompts,
  mcpInfo = { configJson: '', mcpPath: '' },
  activeWorkspace = 'My Workspace',
  categories = [],
  loadVault,
  onSelectSkill,
  showToast,
}) {
  const [skillUrlInput, setSkillUrlInput] = useState('');
  const [creatingSkill, setCreatingSkill] = useState(false);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillDesc, setNewSkillDesc] = useState('');
  const [newSkillBody, setNewSkillBody] = useState('');

  const [creatingMcp, setCreatingMcp] = useState(false);
  const [newMcpName, setNewMcpName] = useState('');
  const [newMcpUrl, setNewMcpUrl] = useState('');
  const [newMcpDesc, setNewMcpDesc] = useState('');
  const [copiedMcpId, setCopiedMcpId] = useState('');

  const [creatingPrompt, setCreatingPrompt] = useState(false);
  const [newPromptTitle, setNewPromptTitle] = useState('');
  const [newPromptCategory, setNewPromptCategory] = useState(
    categories.find((c) => c !== 'All') || 'Landing page'
  );
  const [newPromptContent, setNewPromptContent] = useState('');
  const [copiedPromptId, setCopiedPromptId] = useState('');

  const rootRef = useRef(null);
  const sectionsRef = useRef(null);
  const skillFormRef = useRef(null);
  const mcpFormRef = useRef(null);
  const promptFormRef = useRef(null);
  const copiedMcpTimerRef = useRef(null);
  const copiedPromptTimerRef = useRef(null);

  useEffect(() => {
    const el = rootRef.current;
    return () => {
      if (copiedMcpTimerRef.current) clearTimeout(copiedMcpTimerRef.current);
      if (copiedPromptTimerRef.current) clearTimeout(copiedPromptTimerRef.current);
      if (el) gsap.killTweensOf(el);
    };
  }, []);

  useEffect(() => {
    if (sectionsRef.current) {
      animateViewEnter(sectionsRef.current);
    }
  }, [activeTab]);

  useEffect(() => {
    if (creatingSkill && skillFormRef.current) animateDropdownIn(skillFormRef.current, { y: -8 });
  }, [creatingSkill]);

  useEffect(() => {
    if (creatingMcp && mcpFormRef.current) animateDropdownIn(mcpFormRef.current, { y: -8 });
  }, [creatingMcp]);

  useEffect(() => {
    if (creatingPrompt && promptFormRef.current) animateDropdownIn(promptFormRef.current, { y: -8 });
  }, [creatingPrompt]);

  const tabs = [
    { id: 'all', label: 'All', count: skills.length + mcps.length + prompts.length, icon: Sparkles },
    { id: 'skills', label: 'Skills', count: skills.length, icon: Wrench },
    { id: 'mcps', label: 'MCPs', count: mcps.length, icon: Terminal },
    { id: 'prompts', label: 'Prompts', count: prompts.length, icon: FileText },
  ];

  const showSkills = activeTab === 'all' || activeTab === 'skills';
  const showMcps = activeTab === 'all' || activeTab === 'mcps';
  const showPrompts = activeTab === 'all' || activeTab === 'prompts';

  return (
    <div ref={rootRef} className="space-y-6">
      {/* Top segmented switcher + quick actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#18181b] p-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => onTabChange?.(t.id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-white/[0.1] text-white shadow-sm'
                    : 'text-white/55 hover:text-white/85'
                }`}
              >
                <Icon className="size-3.5" />
                <span>{t.label}</span>
                <span
                  className={`rounded-md px-1.5 py-0.2 font-mono text-[10px] ${
                    active ? 'bg-white/15 text-white' : 'bg-white/[0.05] text-white/45'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              if (activeTab !== 'all' && activeTab !== 'skills') onTabChange?.('skills');
              setCreatingSkill((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
          >
            <Plus className="size-3.5" />
            <span>Skill</span>
          </button>
          <button
            onClick={() => {
              if (activeTab !== 'all' && activeTab !== 'mcps') onTabChange?.('mcps');
              setCreatingMcp((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-purple-500/25 bg-purple-500/10 px-3 py-1.5 text-[12px] font-medium text-purple-300 transition-colors hover:bg-purple-500/20"
          >
            <Plus className="size-3.5" />
            <span>MCP</span>
          </button>
          <button
            onClick={() => {
              if (activeTab !== 'all' && activeTab !== 'prompts') onTabChange?.('prompts');
              setCreatingPrompt((v) => !v);
            }}
            className="flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-[12px] font-medium text-amber-300 transition-colors hover:bg-amber-500/20"
          >
            <Plus className="size-3.5" />
            <span>Prompt</span>
          </button>
        </div>
      </div>

      <div ref={sectionsRef} className="space-y-6">
        {/* SKILLS SECTION */}
        {showSkills && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex size-6 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                  <Wrench className="size-3.5" />
                </div>
                <h2 className="text-[13px] font-semibold text-white">Skills</h2>
                <span className="text-[11px] text-white/40">{skills.length}</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={skillUrlInput}
                  onChange={(e) => setSkillUrlInput(e.target.value)}
                  placeholder="Paste SKILL.md URL..."
                  className="w-[220px] rounded-lg border border-white/10 bg-[#18181b] px-3 py-1.5 font-mono text-[11.5px] text-white placeholder:text-white/35 outline-none focus:border-emerald-500/60"
                />
                <button
                  disabled={!skillUrlInput.trim()}
                  onClick={async () => {
                    try {
                      const r = await fetch('/api/skills/install', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ url: skillUrlInput.trim() }),
                      });
                      const d = await r.json();
                      if (r.ok && d.ok) {
                        setSkillUrlInput('');
                        showToast?.(`Installed skill "${d.folder}"`);
                        loadVault?.();
                      } else {
                        showToast?.(d.error || 'Failed to install skill');
                      }
                    } catch {
                      showToast?.('Failed to install skill');
                    }
                  }}
                  className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11.5px] font-semibold text-[#071a0e] hover:bg-emerald-400 disabled:opacity-40"
                >
                  Install
                </button>
              </div>
            </div>

            {creatingSkill && (
              <form
                ref={skillFormRef}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newSkillName.trim()) return;
                  try {
                    const r = await fetch('/api/skills/install', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        name: newSkillName,
                        description: newSkillDesc,
                        instructions: newSkillBody,
                      }),
                    });
                    if (r.ok) {
                      setNewSkillName('');
                      setNewSkillDesc('');
                      setNewSkillBody('');
                      setCreatingSkill(false);
                      showToast?.('Created custom skill');
                      loadVault?.();
                    } else {
                      const err = await r.json().catch(() => ({}));
                      showToast?.(err.error || 'Failed to create skill');
                    }
                  } catch {
                    showToast?.('Failed to create skill');
                  }
                }}
                className="space-y-2.5 rounded-2xl border border-white/10 bg-[#19191d] p-4"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    autoFocus
                    value={newSkillName}
                    onChange={(e) => setNewSkillName(e.target.value)}
                    placeholder="Skill name (e.g. my-design-rules)"
                    className="rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none focus:border-emerald-500/60"
                  />
                  <input
                    value={newSkillDesc}
                    onChange={(e) => setNewSkillDesc(e.target.value)}
                    placeholder="Short description"
                    className="rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none focus:border-emerald-500/60"
                  />
                </div>
                <textarea
                  rows={3}
                  value={newSkillBody}
                  onChange={(e) => setNewSkillBody(e.target.value)}
                  placeholder="Markdown instructions for the AI..."
                  className="w-full rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none focus:border-emerald-500/60"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatingSkill(false)}
                    className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-500 px-4 py-1.5 text-[12px] font-semibold text-[#071a0e]"
                  >
                    Save Skill
                  </button>
                </div>
              </form>
            )}

            {skills.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#18181b]/60 px-4 py-6 text-center text-[12px] text-white/40">
                No skills installed yet. Paste a SKILL.md URL or create a custom one.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {skills.map((sk) => (
                  <div
                    key={sk.id}
                    onClick={() => onSelectSkill?.(sk)}
                    className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#19191d] p-4 transition-all duration-150 hover:border-emerald-500/30 hover:bg-[#1e1e23]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-white">
                            {sk.name}
                          </span>
                          <span className="shrink-0 rounded-md bg-emerald-500/12 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {sk.scope}
                          </span>
                        </div>
                        {sk.scope === 'local' && (
                          <button
                            onClick={async (e) => {
                              e.stopPropagation();
                              try {
                                const r = await fetch(`/api/skills/${sk.folder}`, { method: 'DELETE' });
                                if (!r.ok) throw new Error();
                                loadVault?.();
                              } catch {
                                showToast?.('Failed to delete skill');
                              }
                            }}
                            className="rounded-md p-1 text-white/35 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/10 hover:text-red-400"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-white/60">
                        {sk.description}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-white/40">
                      <span className="truncate font-mono text-[10px]">{sk.folder}/SKILL.md</span>
                      <span className="flex shrink-0 items-center gap-1 font-medium text-emerald-400">
                        <span>Open</span>
                        <ArrowUpRight className="size-3" />
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* MCPS SECTION */}
        {showMcps && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex size-6 items-center justify-center rounded-lg bg-purple-500/15 text-purple-400">
                  <Terminal className="size-3.5" />
                </div>
                <h2 className="text-[13px] font-semibold text-white">MCP Servers</h2>
                <span className="text-[11px] text-white/40">{mcps.length}</span>
              </div>
            </div>

            {creatingMcp && (
              <form
                ref={mcpFormRef}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newMcpName.trim()) return;
                  try {
                    const r = await fetch('/api/mcps', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        name: newMcpName,
                        transport: newMcpUrl.startsWith('http') ? 'http' : 'stdio',
                        url: newMcpUrl.startsWith('http') ? newMcpUrl : '',
                        command: newMcpUrl.startsWith('http') ? '' : newMcpUrl,
                        description: newMcpDesc,
                      }),
                    });
                    if (r.ok) {
                      const created = await r.json();
                      setMcps?.((prev) => [...prev, created]);
                      setNewMcpName('');
                      setNewMcpUrl('');
                      setNewMcpDesc('');
                      setCreatingMcp(false);
                      showToast?.(`Added MCP "${created.name}"`);
                    } else {
                      const err = await r.json().catch(() => ({}));
                      showToast?.(err.error || 'Failed to add MCP');
                    }
                  } catch {
                    showToast?.('Failed to add MCP');
                  }
                }}
                className="space-y-2.5 rounded-2xl border border-white/10 bg-[#19191d] p-4"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    autoFocus
                    value={newMcpName}
                    onChange={(e) => setNewMcpName(e.target.value)}
                    placeholder="MCP Name (e.g. Figma MCP)"
                    className="rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none focus:border-purple-500/60"
                  />
                  <input
                    value={newMcpUrl}
                    onChange={(e) => setNewMcpUrl(e.target.value)}
                    placeholder="URL (https://...) or stdio command"
                    className="rounded-lg border border-white/10 bg-[#121215] px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-purple-500/60"
                  />
                </div>
                <input
                  value={newMcpDesc}
                  onChange={(e) => setNewMcpDesc(e.target.value)}
                  placeholder="Description"
                  className="w-full rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none focus:border-purple-500/60"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatingMcp(false)}
                    className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-purple-500 px-4 py-1.5 text-[12px] font-semibold text-white"
                  >
                    Save MCP
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {mcps.map((mcp) => {
                const promptText = mcp.builtin
                  ? `Please configure the "designmedia" MCP server:\n${mcpInfo.configJson}`
                  : mcp.url
                  ? `Please add the "${mcp.name}" MCP server at URL: ${mcp.url}`
                  : `Please add the "${mcp.name}" MCP server with command: ${mcp.command}`;
                return (
                  <div
                    key={mcp.id}
                    className="group flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#19191d] p-4 transition-all duration-150 hover:border-purple-500/30 hover:bg-[#1e1e23]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-semibold text-white">{mcp.name}</span>
                          <span className="rounded-md bg-purple-500/12 px-1.5 py-0.5 font-mono text-[10px] text-purple-300 uppercase">
                            {mcp.transport}
                          </span>
                        </div>
                        {!mcp.builtin && (
                          <button
                            onClick={async () => {
                              try {
                                const r = await fetch(`/api/mcps/${mcp.id}`, { method: 'DELETE' });
                                if (!r.ok) throw new Error();
                                setMcps?.((prev) => prev.filter((m) => m.id !== mcp.id));
                              } catch {
                                showToast?.('Failed to delete MCP');
                              }
                            }}
                            className="rounded-md p-1 text-white/35 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/10 hover:text-red-400"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="mt-1.5 text-[12px] text-white/60">{mcp.description}</p>
                      <div className="mt-3 truncate rounded-lg border border-white/[0.05] bg-[#121215] px-2.5 py-1.5 font-mono text-[11px] text-white/70">
                        {mcp.url || mcp.command}
                      </div>
                    </div>

                    <div className="mt-3.5 flex items-center justify-end border-t border-white/[0.06] pt-3">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(promptText).catch(() => {});
                          setCopiedMcpId(mcp.id);
                          showToast?.(`Copied AI setup prompt for ${mcp.name}`);
                          if (copiedMcpTimerRef.current) clearTimeout(copiedMcpTimerRef.current);
                          copiedMcpTimerRef.current = setTimeout(() => setCopiedMcpId(''), 2000);
                        }}
                        className="flex items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 py-1.5 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/[0.14]"
                      >
                        {copiedMcpId === mcp.id ? (
                          <Check className="size-3 text-emerald-400" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                        <span>{copiedMcpId === mcp.id ? 'Prompt Copied!' : 'Copy Setup Prompt'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* PROMPTS SECTION */}
        {showPrompts && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="flex size-6 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                  <FileText className="size-3.5" />
                </div>
                <h2 className="text-[13px] font-semibold text-white">Prompts</h2>
                <span className="text-[11px] text-white/40">{prompts.length}</span>
              </div>
            </div>

            {creatingPrompt && (
              <form
                ref={promptFormRef}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newPromptTitle.trim() || !newPromptContent.trim()) return;
                  try {
                    const r = await fetch('/api/prompts', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        title: newPromptTitle,
                        category: newPromptCategory,
                        content: newPromptContent,
                        workspace: activeWorkspace,
                      }),
                    });
                    if (r.ok) {
                      const created = await r.json();
                      setPrompts?.((prev) => [created, ...prev]);
                      setNewPromptTitle('');
                      setNewPromptContent('');
                      setCreatingPrompt(false);
                      showToast?.(`Saved prompt "${created.title}"`);
                    } else {
                      const err = await r.json().catch(() => ({}));
                      showToast?.(err.error || 'Failed to save prompt');
                    }
                  } catch {
                    showToast?.('Failed to save prompt');
                  }
                }}
                className="space-y-2.5 rounded-2xl border border-white/10 bg-[#19191d] p-4"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    autoFocus
                    value={newPromptTitle}
                    onChange={(e) => setNewPromptTitle(e.target.value)}
                    placeholder="Prompt title (e.g. Glassmorphic Pricing)"
                    className="rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none focus:border-amber-500/60 sm:col-span-2"
                  />
                  <select
                    value={newPromptCategory}
                    onChange={(e) => setNewPromptCategory(e.target.value)}
                    className="rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none"
                  >
                    {categories
                      .filter((c) => c !== 'All')
                      .map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                  </select>
                </div>
                <textarea
                  rows={4}
                  value={newPromptContent}
                  onChange={(e) => setNewPromptContent(e.target.value)}
                  placeholder="Write or paste your design prompt..."
                  className="w-full rounded-lg border border-white/10 bg-[#121215] px-3 py-2 text-[12px] text-white outline-none focus:border-amber-500/60"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setCreatingPrompt(false)}
                    className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-amber-400 px-4 py-1.5 text-[12px] font-semibold text-[#1a1505]"
                  >
                    Save Prompt
                  </button>
                </div>
              </form>
            )}

            {prompts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 bg-[#18181b]/60 px-4 py-6 text-center text-[12px] text-white/40">
                No saved prompts yet. Click + Prompt to store your favorite design prompts.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {prompts.map((p) => (
                  <div
                    key={p.id}
                    className="group flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#19191d] p-4 transition-all duration-150 hover:border-amber-500/30 hover:bg-[#1e1e23]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[13.5px] font-semibold text-white">
                            {p.title}
                          </div>
                          <span className="mt-1 inline-block rounded-md bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                            {p.category}
                          </span>
                        </div>
                        <button
                          onClick={async () => {
                            try {
                              const r = await fetch(`/api/prompts/${p.id}`, { method: 'DELETE' });
                              if (!r.ok) throw new Error();
                              setPrompts?.((prev) => prev.filter((x) => x.id !== p.id));
                            } catch {
                              showToast?.('Failed to delete prompt');
                            }
                          }}
                          className="rounded-md p-1 text-white/35 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-white/10 hover:text-red-400"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                      <p className="mt-2.5 line-clamp-5 text-[12px] leading-relaxed text-white/70">
                        {p.content}
                      </p>
                    </div>

                    <div className="mt-3.5 flex justify-end border-t border-white/[0.06] pt-3">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(p.content).catch(() => {});
                          setCopiedPromptId(p.id);
                          showToast?.(`Copied "${p.title}"`);
                          if (copiedPromptTimerRef.current) clearTimeout(copiedPromptTimerRef.current);
                          copiedPromptTimerRef.current = setTimeout(() => setCopiedPromptId(''), 2000);
                        }}
                        className="flex items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 py-1.5 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/[0.14]"
                      >
                        {copiedPromptId === p.id ? (
                          <Check className="size-3 text-emerald-400" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                        <span>{copiedPromptId === p.id ? 'Copied!' : 'Copy Prompt'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
