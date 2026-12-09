import React, { useState, useMemo, useEffect, useDeferredValue, useRef, useCallback } from 'react';
import {
  Search,
  Image as ImageIcon,
  Bookmark,
  Layers,
  Wrench,
  Terminal,
  FileText,
  ExternalLink,
  Copy,
  Check,
  Film,
  ArrowUpRight,
} from 'lucide-react';
import { animateModalIn, animateModalOut } from '../utils/motion';

export default function CommandSearchModal({
  items = [],
  collections = [],
  sites = [],
  skills = [],
  mcps = [],
  prompts = [],
  onClose,
  onSelectItem,
  onSaveToCollection,
  onNavigate,
  showToast,
}) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [tab, setTab] = useState('All');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copiedId, setCopiedId] = useState('');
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

  // Pre-compute lowercase search index once when items array changes (not on every keystroke)
  const indexedItems = useMemo(
    () =>
      items.map((it) => {
        const titleLow = (it.title || '').toLowerCase();
        const catLow = `${it.category || ''} ${it.subcategory || ''}`.toLowerCase();
        const srcLow = `${it.siteName || ''} ${it.sourceLibrary || ''} ${it.platform || ''} ${(it.tags || []).join(' ')}`.toLowerCase();
        const descLow = (it.description || '').toLowerCase();
        const hay = `${titleLow} ${catLow} ${srcLow} ${descLow} ${it.mediaType || ''}`;
        return { it, titleLow, catLow, srcLow, descLow, hay };
      }),
    [items]
  );

  const results = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = [];

    const terms = q.split(/\s+/).filter(Boolean);

    const addItems = () => {
      if (terms.length === 0) {
        for (let i = 0; i < Math.min(28, indexedItems.length); i++) {
          const it = indexedItems[i].it;
          list.push({
            id: `item-${it.id}`,
            kind: it.mediaType === 'video' ? 'Video' : 'Item',
            title: it.title || 'Untitled',
            subtitle: it.sourceLibrary || it.siteName || it.category || it.platform || 'Reference',
            thumb: it.mediaType === 'image' ? it.mediaUrl : '',
            item: it,
          });
        }
        return;
      }

      const scored = [];
      for (const entry of indexedItems) {
        if (!terms.every((t) => entry.hay.includes(t))) continue;

        let score = 0;
        if (entry.titleLow === q) score += 20;
        else if (entry.titleLow.startsWith(q)) score += 12;
        for (const t of terms) {
          if (entry.titleLow.includes(t)) score += 6;
          if (entry.catLow.includes(t)) score += 3;
          if (entry.srcLow.includes(t)) score += 2;
          if (entry.descLow.includes(t)) score += 1;
        }
        scored.push({ it: entry.it, score });
      }

      scored.sort((a, b) => b.score - a.score);
      for (const { it } of scored.slice(0, 28)) {
        list.push({
          id: `item-${it.id}`,
          kind: it.mediaType === 'video' ? 'Video' : 'Item',
          title: it.title || 'Untitled',
          subtitle: it.sourceLibrary || it.siteName || it.category || it.platform || 'Reference',
          thumb: it.mediaType === 'image' ? it.mediaUrl : '',
          item: it,
        });
      }
    };

    const colCounts = new Map();
    for (const it of items) {
      if (it.isDiscover) continue;
      const ids = Array.isArray(it.collectionIds)
        ? it.collectionIds
        : it.collectionId
        ? [it.collectionId]
        : [];
      for (const cid of ids) {
        colCounts.set(cid, (colCounts.get(cid) || 0) + 1);
      }
    }

    const matchesTerms = (hay) => terms.length === 0 || terms.every((t) => hay.includes(t));

    const addCollections = () => {
      for (const c of collections) {
        const name = c.name || 'Untitled Collection';
        if (matchesTerms(name.toLowerCase())) {
          list.push({
            id: `col-${c.id}`,
            kind: 'Collection',
            title: name,
            subtitle: `${colCounts.get(c.id) || 0} items`,
            collection: c,
          });
        }
      }
    };

    const addSites = () => {
      let count = 0;
      for (const s of sites) {
        if (count >= 20) break;
        const hay = `${s.name || ''} ${s.url || ''} ${s.description || ''} ${s.category || ''}`.toLowerCase();
        if (matchesTerms(hay)) {
          list.push({
            id: `site-${s.id}`,
            kind: 'Site',
            title: s.name || s.url || 'Site',
            subtitle: (s.url || '').replace(/^https?:\/\/(www\.)?/, ''),
            thumb: s.ogImage || '',
            site: s,
          });
          count++;
        }
      }
    };

    const addSkills = () => {
      for (const sk of skills) {
        const hay = `${sk.name || ''} ${sk.description || ''}`.toLowerCase();
        if (matchesTerms(hay)) {
          list.push({
            id: `sk-${sk.id}`,
            kind: 'Skill',
            title: sk.name || sk.folder || 'Skill',
            subtitle: `${sk.scope || 'local'} skill`,
            skill: sk,
          });
        }
      }
    };

    const addMcps = () => {
      for (const m of mcps) {
        const hay = `${m.name || ''} ${m.description || ''} ${m.url || m.command || ''}`.toLowerCase();
        if (matchesTerms(hay)) {
          list.push({
            id: `mcp-${m.id}`,
            kind: 'MCP',
            title: m.name || 'MCP Server',
            subtitle: (m.transport || 'http').toUpperCase(),
            mcp: m,
          });
        }
      }
    };

    const addPrompts = () => {
      for (const p of prompts) {
        const hay = `${p.title || ''} ${p.content || ''} ${p.category || ''}`.toLowerCase();
        if (matchesTerms(hay)) {
          list.push({
            id: `pr-${p.id}`,
            kind: 'Prompt',
            title: p.title || 'Prompt',
            subtitle: p.category || 'Prompt',
            prompt: p,
          });
        }
      }
    };

    if (tab === 'All') {
      addCollections();
      addSites();
      addPrompts();
      addSkills();
      addMcps();
      addItems();
    } else if (tab === 'Items') addItems();
    else if (tab === 'Collections') addCollections();
    else if (tab === 'Sites') addSites();
    else if (tab === 'Skills') addSkills();
    else if (tab === 'MCPs') addMcps();
    else if (tab === 'Prompts') addPrompts();

    return list.slice(0, 45);
  }, [deferredQuery, tab, indexedItems, items, collections, sites, skills, mcps, prompts]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, tab]);

  const activeEntry = results[selectedIndex] || results[0];

  const handleActivate = (entry) => {
    if (!entry) return;
    if (entry.item) {
      onClose();
      onSelectItem(entry.item);
    } else if (entry.collection) {
      onClose();
      onNavigate('collections', entry.collection.id);
    } else if (entry.site) {
      onClose();
      onNavigate('discover', entry.site.id, true);
    } else if (entry.skill) {
      onClose();
      onNavigate('aitools', 'skills');
    } else if (entry.mcp) {
      onClose();
      onNavigate('aitools', 'mcps');
    } else if (entry.prompt) {
      navigator.clipboard.writeText(entry.prompt.content);
      showToast?.(`Copied prompt "${entry.prompt.title}"`);
      onClose();
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length === 0) return;
      setSelectedIndex((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleActivate(activeEntry);
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  const tabs = ['All', 'Items', 'Collections', 'Sites', 'Skills', 'MCPs', 'Prompts'];

  return (
    <div
      ref={backdropRef}
      onClick={handleRequestClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="flex h-[580px] max-h-[88vh] w-full max-w-[820px] flex-col overflow-hidden rounded-[16px] border border-white/[0.1] bg-[#1b1b1d] shadow-[0_28px_90px_rgba(0,0,0,0.85)]"
      >
        {/* Top Search Input */}
        <div className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-3.5">
          <Search className="size-4 text-white/45" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search items, sites, collections, skills, MCPs, or prompts..."
            className="flex-1 bg-transparent text-[14px] text-white placeholder-white/40 outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="rounded px-2 py-0.5 text-[11px] text-white/50 hover:bg-white/10 hover:text-white"
            >
              Clear
            </button>
          )}
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.07] px-4 py-2">
          {tabs.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`shrink-0 rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition-colors ${
                tab === t
                  ? 'bg-white/[0.14] text-white'
                  : 'text-white/55 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Split Body */}
        <div className="flex min-h-0 flex-1">
          {/* Left Results List */}
          <div className="w-[48%] overflow-y-auto border-r border-white/[0.07] p-2">
            <div className="mb-1.5 flex items-center justify-between px-2 text-[11px] font-medium text-white/40">
              <span>Results</span>
              <span>{results.length}</span>
            </div>

            {results.length === 0 ? (
              <div className="py-12 text-center text-[12px] text-white/40">
                No matches for "{query}"
              </div>
            ) : (
              results.map((entry, idx) => {
                const selected = idx === selectedIndex;
                const Icon =
                  entry.kind === 'Video'
                    ? Film
                    : entry.kind === 'Collection'
                    ? Bookmark
                    : entry.kind === 'Site'
                    ? Layers
                    : entry.kind === 'Skill'
                    ? Wrench
                    : entry.kind === 'MCP'
                    ? Terminal
                    : entry.kind === 'Prompt'
                    ? FileText
                    : ImageIcon;

                return (
                  <button
                    key={entry.id}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => handleActivate(entry)}
                    className={`flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left transition-colors ${
                      selected ? 'bg-white/[0.1]' : 'hover:bg-white/[0.05]'
                    }`}
                  >
                    {entry.thumb ? (
                      <img
                        src={entry.thumb}
                        alt=""
                        loading="lazy"
                        className="size-8 shrink-0 rounded-[6px] border border-white/10 object-cover"
                      />
                    ) : (
                      <div className="flex size-8 shrink-0 items-center justify-center rounded-[6px] bg-white/[0.07] text-white/70">
                        <Icon className="size-3.5" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-white">
                        {entry.title}
                      </div>
                      <div className="truncate text-[11px] text-white/45">{entry.subtitle}</div>
                    </div>
                    <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] text-white/45 uppercase">
                      {entry.kind}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Dynamic Preview & Quick Actions */}
          <div className="flex flex-1 flex-col justify-between overflow-y-auto p-5">
            {activeEntry ? (
              <>
                <div className="space-y-4">
                  {/* Visual Preview */}
                  {activeEntry.item?.mediaType === 'video' && activeEntry.item?.mediaUrl ? (
                    <video
                      src={`${activeEntry.item.mediaUrl}#t=0.1`}
                      autoPlay
                      muted
                      loop
                      playsInline
                      className="max-h-[230px] w-full rounded-xl border border-white/10 bg-black object-contain"
                    />
                  ) : activeEntry.thumb || activeEntry.item?.mediaUrl ? (
                    <img
                      src={activeEntry.thumb || activeEntry.item.mediaUrl}
                      alt={activeEntry.title}
                      className="max-h-[230px] w-full rounded-xl border border-white/10 bg-[#141416] object-cover"
                    />
                  ) : null}

                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-white/[0.08] px-2 py-0.5 font-mono text-[10px] text-white/65 uppercase">
                        {activeEntry.kind}
                      </span>
                      <span className="text-[11px] text-white/45">{activeEntry.subtitle}</span>
                    </div>
                    <h3 className="mt-2 text-[16px] font-bold text-white">{activeEntry.title}</h3>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-white/65">
                      {activeEntry.item?.description ||
                        activeEntry.site?.description ||
                        activeEntry.skill?.description ||
                        activeEntry.mcp?.description ||
                        activeEntry.prompt?.content ||
                        'Press Enter to open'}
                    </p>
                  </div>

                  {/* CLI Command if present */}
                  {activeEntry.item?.cliCommand && (
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(activeEntry.item.cliCommand);
                        showToast?.('Copied CLI command');
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#141416] px-3 py-2 font-mono text-[11px] text-[#60a5fa] hover:border-white/25"
                    >
                      <span className="truncate">{activeEntry.item.cliCommand}</span>
                      <Copy className="size-3.5 shrink-0 text-white/50" />
                    </button>
                  )}
                </div>

                {/* Quick Actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3.5">
                  <button
                    onClick={() => handleActivate(activeEntry)}
                    className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
                  >
                    <ArrowUpRight className="size-3.5" />
                    <span>{activeEntry.prompt ? 'Copy Prompt' : 'Open'}</span>
                  </button>

                  {activeEntry.item?.isDiscover && collections[0] && (
                    <button
                      onClick={() => {
                        onSaveToCollection?.(activeEntry.item, collections[0].id);
                        onClose();
                      }}
                      className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.12]"
                    >
                      <Bookmark className="size-3.5" />
                      <span>Save to {collections[0].name}</span>
                    </button>
                  )}

                  {(activeEntry.item?.sourceUrl || activeEntry.site?.url) && (
                    <a
                      href={activeEntry.item?.sourceUrl || activeEntry.site?.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white/85 hover:bg-white/[0.12]"
                    >
                      <ExternalLink className="size-3.5" />
                      <span>Website</span>
                    </a>
                  )}

                  {activeEntry.mcp && (
                    <button
                      onClick={() => {
                        const text = activeEntry.mcp.url || activeEntry.mcp.command || '';
                        navigator.clipboard.writeText(text);
                        setCopiedId(activeEntry.id);
                        setTimeout(() => setCopiedId(''), 1500);
                      }}
                      className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.12]"
                    >
                      {copiedId === activeEntry.id ? (
                        <Check className="size-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                      <span>Copy Endpoint</span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-full items-center justify-center text-[12px] text-white/40">
                Type to search across your entire DesignMedia workspace
              </div>
            )}
          </div>
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-white/[0.07] px-4 py-2.5 text-[11px] text-white/50">
          <div className="flex items-center gap-5">
            <span className="flex items-center gap-1.5">
              <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">↑↓</kbd>
              Select
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">↵</kbd>
              Open
            </span>
            <span className="flex items-center gap-1.5">
              <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px]">ESC</kbd>
              Close
            </span>
          </div>
          <span className="font-mono text-[10px] text-white/35">⌘K</span>
        </div>
      </div>
    </div>
  );
}
