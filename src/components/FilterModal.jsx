import React, { useState, useMemo } from 'react';
import { Search, Layers, Film, Globe, Tag, Check } from 'lucide-react';

export default function FilterModal({
  items = [],
  selectedCategories = [],
  setSelectedCategories,
  selectedMediaTypes = [],
  setSelectedMediaTypes,
  selectedSources = [],
  setSelectedSources,
  selectedTags = [],
  setSelectedTags,
  filteredCount = 0,
  onClose,
}) {
  const [section, setSection] = useState('category'); // category | media | source | tags
  const [query, setQuery] = useState('');

  const facets = useMemo(() => {
    const catMap = new Map();
    const mediaMap = new Map([
      ['image', 0],
      ['video', 0],
      ['gif', 0],
      ['svg', 0],
    ]);
    const srcMap = new Map();
    const tagMap = new Map();

    for (const it of items) {
      const c = it.category || 'UI component';
      catMap.set(c, (catMap.get(c) || 0) + 1);

      const isGif = /\.gif(\?.*)?$/i.test(it.mediaUrl || '');
      const isSvg = /\.svg(\?.*)?$/i.test(it.mediaUrl || '') || (it.mediaUrl || '').startsWith('data:image/svg+xml');
      if (it.mediaType === 'video') mediaMap.set('video', mediaMap.get('video') + 1);
      else if (isGif) mediaMap.set('gif', mediaMap.get('gif') + 1);
      else if (isSvg) mediaMap.set('svg', mediaMap.get('svg') + 1);
      else mediaMap.set('image', mediaMap.get('image') + 1);

      const src = it.siteName || it.platform || 'web';
      srcMap.set(src, (srcMap.get(src) || 0) + 1);

      for (const t of it.tags || []) {
        tagMap.set(t, (tagMap.get(t) || 0) + 1);
      }
    }

    return {
      categories: Array.from(catMap.entries()).sort((a, b) => b[1] - a[1]),
      media: [
        ['image', mediaMap.get('image')],
        ['video', mediaMap.get('video')],
        ['gif', mediaMap.get('gif')],
        ['svg', mediaMap.get('svg')],
      ],
      sources: Array.from(srcMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 40),
      tags: Array.from(tagMap.entries()).sort((a, b) => b[1] - a[1]).slice(0, 40),
    };
  }, [items]);

  const toggle = (list, setList, val) => {
    setList(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const resetAll = () => {
    setSelectedCategories([]);
    setSelectedMediaTypes([]);
    setSelectedSources([]);
    setSelectedTags([]);
  };

  const q = query.trim().toLowerCase();

  const sections = [
    { id: 'category', label: 'Category', icon: Layers, count: selectedCategories.length },
    { id: 'media', label: 'Media Type', icon: Film, count: selectedMediaTypes.length },
    { id: 'source', label: 'Source / Site', icon: Globe, count: selectedSources.length },
    { id: 'tags', label: 'Tags', icon: Tag, count: selectedTags.length },
  ];

  const renderRows = (rows, selectedList, setSelectedList, labelTransform) => {
    const filtered = q
      ? rows.filter(([k]) => (labelTransform ? labelTransform(k) : k).toLowerCase().includes(q))
      : rows;

    if (filtered.length === 0) {
      return (
        <div className="py-10 text-center text-[12px] text-white/40">
          No matching options{q ? ` for "${query}"` : ''}
        </div>
      );
    }

    return filtered.map(([key, count]) => {
      const checked = selectedList.includes(key);
      return (
        <button
          key={key}
          onClick={() => toggle(selectedList, setSelectedList, key)}
          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-white/[0.06]"
        >
          <span className="flex items-center gap-2.5">
            <span
              className={`flex size-4 items-center justify-center rounded-[5px] border transition-colors ${
                checked
                  ? 'border-white bg-white text-[#141414]'
                  : 'border-white/25 bg-transparent'
              }`}
            >
              {checked && <Check className="size-3 stroke-[3]" />}
            </span>
            <span className={checked ? 'font-semibold text-white' : 'text-white/80'}>
              {labelTransform ? labelTransform(key) : key}
            </span>
          </span>
          <span className="font-mono text-[11px] text-white/40">{count}</span>
        </button>
      );
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Filter resources"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-[540px] max-h-[85vh] w-full max-w-[740px] flex-col overflow-hidden rounded-[16px] border border-white/[0.1] bg-[#171719] shadow-[0_28px_90px_rgba(0,0,0,0.85)]"
      >
        {/* Top Search */}
        <div className="flex items-center gap-2.5 border-b border-white/[0.07] px-4 py-3">
          <Search className="size-4 text-white/45" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search categories, media types, sources, tags..."
            className="flex-1 bg-transparent text-[13px] text-white placeholder-white/40 outline-none"
          />
          <button
            onClick={onClose}
            className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/50 hover:text-white"
          >
            esc
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1">
          {/* Left Nav */}
          <div className="w-[185px] shrink-0 space-y-1 border-r border-white/[0.07] p-2.5">
            {sections.map((s) => {
              const Icon = s.icon;
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => setSection(s.id)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
                    active
                      ? 'bg-white/[0.1] text-white'
                      : 'text-white/60 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="size-4 text-white/60" />
                    <span>{s.label}</span>
                  </span>
                  {s.count > 0 && (
                    <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#141414]">
                      {s.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right Checkboxes */}
          <div className="flex-1 space-y-1 overflow-y-auto p-4">
            <div className="mb-2 px-2 text-[11px] font-semibold tracking-wider text-white/40 uppercase">
              {sections.find((s) => s.id === section)?.label}
            </div>
            {section === 'category' &&
              renderRows(facets.categories, selectedCategories, setSelectedCategories)}
            {section === 'media' &&
              renderRows(facets.media, selectedMediaTypes, setSelectedMediaTypes, (k) =>
                k === 'image'
                  ? 'Images'
                  : k === 'video'
                  ? 'Videos (.mp4/.webm)'
                  : k === 'svg'
                  ? 'SVG / Vectors'
                  : 'Animated GIFs'
              )}
            {section === 'source' &&
              renderRows(facets.sources, selectedSources, setSelectedSources)}
            {section === 'tags' && renderRows(facets.tags, selectedTags, setSelectedTags)}
          </div>
        </div>

        {/* Bottom Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.07] px-5 py-3">
          <button
            onClick={resetAll}
            className="rounded-full bg-white/[0.08] px-4 py-2 text-[12px] font-semibold text-white/80 hover:bg-white/[0.14] hover:text-white"
          >
            Reset
          </button>
          <button
            onClick={onClose}
            className="rounded-full bg-white px-5 py-2 text-[12px] font-bold text-[#141414] hover:opacity-90"
          >
            Show {filteredCount}
          </button>
        </div>
      </div>
    </div>
  );
}
