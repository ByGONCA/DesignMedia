import React, { useState, useRef, useEffect } from 'react';
import {
  Briefcase,
  Plus,
  Trash2,
  Copy,
  Check,
  Bookmark,
  FileText,
  Sparkles,
  ArrowLeft,
} from 'lucide-react';
import { animateDropdownIn, animateViewEnter } from '../utils/motion';

const PROJECT_COLORS = ['#3b82f6', '#a855f7', '#10b981', '#f97316', '#ec4899', '#eab308'];

export default function ProjectsView({
  projects = [],
  collections = [],
  prompts = [],
  items = [],
  collectionItemsMap,
  workspace = 'My Workspace',
  onProjectsChanged,
  onSelectItem,
  showToast,
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCols, setSelectedCols] = useState([]);
  const [selectedPrompts, setSelectedPrompts] = useState([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [copiedBriefId, setCopiedBriefId] = useState('');

  const createFormRef = useRef(null);
  const detailRef = useRef(null);
  const copiedBriefTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (copiedBriefTimerRef.current) clearTimeout(copiedBriefTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (creating && createFormRef.current) {
      animateDropdownIn(createFormRef.current, { y: -6 });
    }
  }, [creating]);

  useEffect(() => {
    if (detailRef.current) {
      animateViewEnter(detailRef.current);
    }
  }, [activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;

  const getProjectItems = (proj) => {
    const out = [];
    const seen = new Set();
    for (const cid of proj.collectionIds || []) {
      const list = collectionItemsMap?.get(cid) || [];
      for (const it of list) {
        if (!seen.has(it.id)) {
          seen.add(it.id);
          out.push(it);
        }
      }
    }
    if (Array.isArray(proj.itemIds) && proj.itemIds.length > 0 && items.length > 0) {
      const itemIdSet = new Set(proj.itemIds);
      for (const it of items) {
        if (itemIdSet.has(it.id) && !seen.has(it.id)) {
          seen.add(it.id);
          out.push(it);
        }
      }
    }
    return out;
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const color = PROJECT_COLORS[projects.length % PROJECT_COLORS.length];
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          color,
          workspace,
          collectionIds: selectedCols,
          promptIds: selectedPrompts,
        }),
      });
      if (res.ok) {
        const created = await res.json();
        setName('');
        setDescription('');
        setSelectedCols([]);
        setSelectedPrompts([]);
        setCreating(false);
        await onProjectsChanged?.();
        showToast?.(`Created project "${created.name}"`);
      } else {
        showToast?.('Failed to create project');
      }
    } catch {
      showToast?.('Could not reach local backend');
    }
  };

  const handleDelete = async (proj) => {
    if (!window.confirm(`Delete project "${proj.name}"?`)) return;
    try {
      const res = await fetch(`/api/projects/${proj.id}`, { method: 'DELETE' });
      if (res.ok) {
        if (activeProjectId === proj.id) setActiveProjectId('');
        await onProjectsChanged?.();
        showToast?.('Project deleted');
      } else {
        showToast?.('Failed to delete project');
      }
    } catch {
      showToast?.('Could not reach local backend');
    }
  };

  const handleCopyBrief = (proj) => {
    const pItems = getProjectItems(proj);
    const pPrompts = prompts.filter((p) => (proj.promptIds || []).includes(p.id));
    const brief = [
      `# DesignMedia Project Brief: ${proj.name}`,
      proj.description ? `\n${proj.description}` : '',
      `\n## Linked References (${pItems.length})`,
      ...pItems.slice(0, 25).map(
        (it) =>
          `- **${it.title}** (${it.category || 'UI component'}${it.properties?.section ? ` / ${it.properties.section}` : ''}${it.properties?.style ? ` / ${it.properties.style}` : ''}) — ${it.sourceUrl || it.mediaUrl || 'Local'}`
      ),
      pPrompts.length > 0 ? `\n## Prompts (${pPrompts.length})` : '',
      ...pPrompts.map((p) => `### ${p.title}\n${p.content}`),
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard.writeText(brief).catch(() => {});
    setCopiedBriefId(proj.id);
    showToast?.(`Copied AI Project Brief for "${proj.name}"`);
    if (copiedBriefTimerRef.current) clearTimeout(copiedBriefTimerRef.current);
    copiedBriefTimerRef.current = setTimeout(() => setCopiedBriefId(''), 2000);
  };

  if (activeProject) {
    const pItems = getProjectItems(activeProject);
    const pCols = collections.filter((c) => (activeProject.collectionIds || []).includes(c.id));
    const pPrompts = prompts.filter((p) => (activeProject.promptIds || []).includes(p.id));

    return (
      <div ref={detailRef} className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#202024] p-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setActiveProjectId('')}
              className="rounded-lg border border-white/10 bg-[#141416] p-1.5 text-white/70 hover:text-white"
              title="All Projects"
            >
              <ArrowLeft className="size-4" />
            </button>
            <span
              className="size-3 rounded-full"
              style={{ backgroundColor: activeProject.color || '#3b82f6' }}
            />
            <div>
              <h2 className="text-[15px] font-bold text-white">{activeProject.name}</h2>
              {activeProject.description && (
                <p className="text-[12px] text-white/55">{activeProject.description}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleCopyBrief(activeProject)}
              className="flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#141414] hover:opacity-90"
            >
              {copiedBriefId === activeProject.id ? (
                <Check className="size-3.5 text-emerald-600" />
              ) : (
                <Copy className="size-3.5" />
              )}
              <span>{copiedBriefId === activeProject.id ? 'Brief Copied!' : 'Copy Brief for AI Agent'}</span>
            </button>
            <button
              onClick={() => handleDelete(activeProject)}
              className="rounded-lg border border-white/10 bg-[#141416] p-1.5 text-white/55 hover:border-red-500/40 hover:text-red-400"
              title="Delete project"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        </div>

        {/* Linked Collections & Prompts summary */}
        <div className="flex flex-wrap gap-2">
          {pCols.map((c) => (
            <span
              key={c.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[11px] text-white/80"
            >
              {c.isSmart ? (
                <Sparkles className="size-3 text-purple-400" />
              ) : (
                <Bookmark className="size-3 text-orange-400" />
              )}
              <span>{c.name}</span>
            </span>
          ))}
          {pPrompts.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-yellow-500/20 bg-yellow-500/10 px-3 py-1 text-[11px] text-yellow-200"
            >
              <FileText className="size-3" />
              <span>{p.title}</span>
            </span>
          ))}
        </div>

        {/* Visual References Grid */}
        {pItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-[#18181b] p-10 text-center text-[12px] text-white/50">
            No visual references linked yet. Link collections or Smart Collections to populate this project.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {pItems.slice(0, 60).map((it) => (
              <div
                key={it.id}
                onClick={() => onSelectItem?.(it)}
                className="group cursor-pointer overflow-hidden rounded-xl border border-white/[0.08] bg-[#141416] transition-colors hover:border-white/25"
              >
                {it.mediaUrl && it.mediaType !== 'video' ? (
                  <img
                    src={it.mediaUrl}
                    alt={it.title}
                    loading="lazy"
                    decoding="async"
                    className="h-40 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-40 items-center justify-center bg-[#1c1c1e] px-3 text-center text-[12px] text-white/60">
                    {it.title}
                  </div>
                )}
                <div className="p-2.5">
                  <div className="truncate text-[12px] font-semibold text-white">{it.title}</div>
                  <div className="mt-0.5 truncate font-mono text-[10px] text-white/45">
                    {it.category}
                    {it.properties?.section ? ` • ${it.properties.section}` : ''}
                    {it.properties?.style ? ` • ${it.properties.style}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={detailRef} className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-white/55">
          Group collections, smart filters, and prompts into dedicated Projects to feed your AI agents via MCP.
        </p>
        <button
          onClick={() => setCreating((v) => !v)}
          className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[#ec4899] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#db2777]"
        >
          <Plus className="size-3.5" />
          <span>New Project</span>
        </button>
      </div>

      {creating && (
        <form
          ref={createFormRef}
          onSubmit={handleCreate}
          className="space-y-3 rounded-xl border border-white/10 bg-[#222225] p-4"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name (e.g. SaaS Redesign 2026)"
              className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none focus:border-[#ec4899]"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short direction / visual brief..."
              className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none focus:border-[#ec4899]"
            />
          </div>

          {collections.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-white/55">
                Link Collections &amp; Smart Collections:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {collections.map((c) => {
                  const active = selectedCols.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setSelectedCols((prev) =>
                          prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                        )
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                        active
                          ? 'border-white bg-white font-semibold text-[#141414]'
                          : 'border-white/12 bg-[#141416] text-white/70 hover:text-white'
                      }`}
                    >
                      {c.isSmart && <Sparkles className="size-3" />}
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {prompts.length > 0 && (
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-white/55">Link Prompts:</div>
              <div className="flex flex-wrap gap-1.5">
                {prompts.map((p) => {
                  const active = selectedPrompts.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setSelectedPrompts((prev) =>
                          prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id]
                        )
                      }
                      className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                        active
                          ? 'border-yellow-400 bg-yellow-400/20 font-semibold text-yellow-200'
                          : 'border-white/12 bg-[#141416] text-white/70 hover:text-white'
                      }`}
                    >
                      {p.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#ec4899] px-4 py-1.5 text-[12px] font-semibold text-white"
            >
              Create Project
            </button>
          </div>
        </form>
      )}

      {projects.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/12 bg-[#17171a] py-16 text-center">
          <Briefcase className="mb-3 size-8 text-white/30" />
          <div className="text-[14px] font-semibold text-white">No projects yet</div>
          <p className="mt-1 max-w-md text-[12px] text-white/50">
            Create a project to bundle references, Smart Collections, and prompts into a single AI-ready brief for MCP.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((proj) => {
            const pItems = getProjectItems(proj);
            return (
              <div
                key={proj.id}
                onClick={() => setActiveProjectId(proj.id)}
                className="group flex cursor-pointer flex-col justify-between rounded-[14px] border border-white/[0.08] bg-[#222225] p-4 transition-colors hover:border-white/25 hover:bg-[#26262a]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: proj.color || '#3b82f6' }}
                      />
                      <h3 className="text-[14px] font-semibold text-white">{proj.name}</h3>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(proj);
                      }}
                      className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-red-400"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                  {proj.description && (
                    <p className="mt-1.5 line-clamp-2 text-[12px] text-white/55">{proj.description}</p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 text-[11px] text-white/50">
                  <span>
                    {pItems.length} refs • {(proj.collectionIds || []).length} cols • {(proj.promptIds || []).length} prompts
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopyBrief(proj);
                    }}
                    className="flex items-center gap-1 rounded-md bg-white/[0.08] px-2 py-1 font-medium text-white hover:bg-white/[0.15]"
                  >
                    {copiedBriefId === proj.id ? (
                      <Check className="size-3 text-emerald-400" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                    <span>{copiedBriefId === proj.id ? 'Copied' : 'Brief'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
