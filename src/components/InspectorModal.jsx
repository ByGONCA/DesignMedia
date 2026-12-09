import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  X,
  Heart,
  Trash2,
  Sparkles,
  Check,
  Bookmark,
  Terminal,
  Copy,
  Plus,
  ExternalLink,
  FolderOpen,
  Layers,
  Palette,
  Globe,
  Eye,
} from 'lucide-react';
import { extractPaletteFromSource } from '../utils/colors';
import { getRelatedResources } from '../utils/related';
import { getSourceBrand } from '../utils/sourceBrand';
import SourceLogo from './SourceLogo';
import { animateModalIn, animateModalOut } from '../utils/motion';
import {
  SECTION_OPTIONS,
  STYLE_OPTIONS,
  PLATFORM_OPTIONS,
  MOTION_OPTIONS,
  inferItemProperties,
} from '../utils/schema';

const SUGGESTED_TAGS = [
  'minimal',
  'glassmorphism',
  'gradient',
  'dark',
  'animated',
  'interactive',
  'saas',
  'dashboard',
  'landing-page',
  '3d',
];

const CATEGORIES = [
  'Landing page',
  'UI component',
  'Mobile app',
  'Branding',
  'Launch video',
  'SaaS',
  'Illustration',
  'Icon',
];

function isRedundantDescription(desc, title, siteName) {
  const d = String(desc || '').trim().toLowerCase();
  if (!d) return true;
  const t = String(title || '').trim().toLowerCase();
  if (d === t) return true;
  if (/^(rendered component|saved directly|wrapped reference|visual reference|component) from /i.test(d)) {
    return true;
  }
  if (siteName && d === siteName.toLowerCase()) return true;
  return false;
}

export default function InspectorModal({
  item,
  collections = [],
  allItems = [],
  isSaved = false,
  onClose,
  onUpdate,
  onDelete,
  onReanalyze,
  onSaveToCollection,
  onSelectItem,
  onCopyHex,
  showToast,
}) {
  const [title, setTitle] = useState(item.title || '');
  const [description, setDescription] = useState(item.description || '');
  const [category, setCategory] = useState(item.category || 'UI component');
  const [collectionIds, setCollectionIds] = useState(
    Array.isArray(item.collectionIds)
      ? item.collectionIds
      : item.collectionId
      ? [item.collectionId]
      : []
  );
  const [tags, setTags] = useState(item.tags || []);
  const [properties, setProperties] = useState(() => inferItemProperties(item));
  const [newTag, setNewTag] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [pickingCol, setPickingCol] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const backdropRef = useRef(null);
  const panelRef = useRef(null);
  const closingRef = useRef(false);
  const closingTlRef = useRef(null);
  const copiedPromptTimerRef = useRef(null);

  const canLivePreview = Boolean(
    item.sourceUrl &&
      /^https?:\/\//i.test(item.sourceUrl) &&
      item.platform !== 'youtube'
  );

  useEffect(() => {
    closingRef.current = false;
    animateModalIn(backdropRef.current, panelRef.current);
    return () => {
      closingTlRef.current?.kill();
      if (copiedPromptTimerRef.current) clearTimeout(copiedPromptTimerRef.current);
    };
  }, []);

  const handleRequestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    closingTlRef.current = animateModalOut(backdropRef.current, panelRef.current, onClose);
  }, [onClose]);

  const brand = useMemo(() => getSourceBrand(item), [item]);

  const relatedItems = useMemo(
    () => getRelatedResources(item, allItems, { limit: 4 }),
    [item, allItems]
  );

  const categoryOptions = useMemo(() => {
    const matched = CATEGORIES.find((c) => c.toLowerCase() === (category || '').toLowerCase());
    if (matched || !category) return CATEGORIES;
    return [category, ...CATEGORIES];
  }, [category]);

  // Deduplicate tags & strip generic boilerplate tags already shown in "Powered by"
  const displayTags = useMemo(() => {
    const siteSlug = (brand.name || '').toLowerCase().replace(/\W+/g, '-');
    const catSlug = (category || '').toLowerCase().replace(/\W+/g, '-');
    const seen = new Set();
    const out = [];
    for (const raw of tags) {
      const clean = String(raw || '').trim().toLowerCase();
      if (!clean || seen.has(clean)) continue;
      if (item.isDiscover && (clean === 'site' || clean === siteSlug || clean === catSlug)) continue;
      seen.add(clean);
      out.push(clean);
    }
    return out;
  }, [tags, brand.name, category, item.isDiscover]);

  const showDiscoverDescription = useMemo(
    () => !isRedundantDescription(description, title, brand.name),
    [description, title, brand.name]
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') handleRequestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleRequestClose]);

  useEffect(() => {
    setTitle(item.title || '');
    setDescription(item.description || '');
    const rawCat = item.category || 'UI component';
    const canonicalCat = CATEGORIES.find((c) => c.toLowerCase() === rawCat.toLowerCase()) || rawCat;
    setCategory(canonicalCat);
    setCollectionIds(
      Array.isArray(item.collectionIds)
        ? item.collectionIds
        : item.collectionId
        ? [item.collectionId]
        : []
    );
    setTags(item.tags || []);
    setProperties(inferItemProperties(item));
  }, [item]);

  useEffect(() => {
    setPickingCol(false);
    setImgError(false);
    setLiveMode(false);
  }, [item.id]);

  const handleSaveField = (patch) => {
    if (item.isDiscover) return;
    onUpdate(item.id, patch);
  };

  const handleAddTag = (e) => {
    e.preventDefault();
    const cleaned = newTag.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleaned || tags.includes(cleaned)) {
      setNewTag('');
      return;
    }
    const next = [...tags, cleaned];
    setTags(next);
    setNewTag('');
    handleSaveField({ tags: next });
  };

  const handleRemoveTag = (tag) => {
    const next = tags.filter((t) => t !== tag);
    setTags(next);
    handleSaveField({ tags: next });
  };

  const handleExtractColors = async () => {
    if (!item.mediaUrl || item.isDiscover) return;
    const palette = await extractPaletteFromSource(item.mediaUrl);
    if (palette.length > 0) {
      handleSaveField({ palette });
      showToast('Extracted color palette locally');
    }
  };

  const handleReanalyze = async () => {
    if (item.isDiscover) return;
    setAnalyzing(true);
    try {
      await onReanalyze(item.id);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCopyForAgent = () => {
    const propParts = [
      properties.section ? `section=${properties.section}` : null,
      properties.style ? `style=${properties.style}` : null,
      properties.platform ? `platform=${properties.platform}` : null,
      properties.motion ? `motion=${properties.motion}` : null,
    ].filter(Boolean);

    const spec = [
      `# Design Reference: ${title}`,
      `- Category: ${category}`,
      propParts.length ? `- Properties: ${propParts.join(', ')}` : null,
      !brand.isLocal ? `- Powered by: ${brand.name} (${brand.url || brand.domain})` : '- Source: Local Vault',
      item.cliCommand ? `- CLI: ${item.cliCommand}` : null,
      displayTags.length ? `- Tags: ${displayTags.join(', ')}` : null,
      item.palette?.length ? `- Palette: ${item.palette.join(', ')}` : null,
      showDiscoverDescription ? `\n## Notes\n${description}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard.writeText(spec).catch(() => {});
    setCopiedPrompt(true);
    showToast('Copied reference spec for AI agents');
    if (copiedPromptTimerRef.current) clearTimeout(copiedPromptTimerRef.current);
    copiedPromptTimerRef.current = setTimeout(() => setCopiedPrompt(false), 2000);
  };

  return (
    <div
      ref={backdropRef}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Resource Inspector'}
      onClick={handleRequestClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sm:p-6"
    >
      {/* Cohesive Elevated Two-Column Sheet */}
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="relative flex h-[88vh] max-h-[820px] w-full max-w-[1140px] flex-col overflow-hidden rounded-[20px] border border-white/[0.1] bg-[#1a1a1d] shadow-[0_32px_100px_rgba(0,0,0,0.85)] md:flex-row"
      >
        {/* Top-Right Close Button inside modal */}
        <button
          onClick={handleRequestClose}
          className="absolute top-3.5 right-3.5 z-30 flex size-8 items-center justify-center rounded-full border border-white/[0.08] bg-[#141416]/90 text-white/70 transition-colors hover:bg-white/[0.14] hover:text-white"
          title="Close (ESC)"
        >
          <X className="size-4" />
        </button>

        {/* Left: Studio Media Stage */}
        <div className="relative flex min-h-[260px] flex-1 flex-col items-center justify-center overflow-hidden bg-[#141416] p-6 sm:p-8">

          {/* Top-center Preview / Interactive Live toggle */}
          {canLivePreview && (
            <div className="absolute top-4 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/[0.1] bg-[#1a1a1d]/95 p-1 text-[11px] shadow-lg">
              <button
                onClick={() => setLiveMode(false)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
                  !liveMode ? 'bg-white text-[#141414]' : 'text-white/65 hover:text-white'
                }`}
              >
                <Eye className="size-3" />
                <span>Preview</span>
              </button>
              <button
                onClick={() => setLiveMode(true)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
                  liveMode ? 'bg-white text-[#141414]' : 'text-white/65 hover:text-white'
                }`}
                title="Interact with the live component (click buttons, trigger messages/toasts)"
              >
                <Globe className="size-3" />
                <span>Interactive Live</span>
              </button>
            </div>
          )}

          {liveMode && canLivePreview ? (
            <div className="mt-10 flex w-full flex-1 min-h-0 flex-col overflow-hidden rounded-[14px] border border-white/[0.12] bg-[#0e0e11] shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#16161a] px-3.5 py-2 text-[11px] text-white/60">
                <span className="truncate font-mono">{item.sourceUrl}</span>
                <div className="ml-3 flex shrink-0 items-center gap-2">
                  <span className="hidden text-[10px] text-white/40 sm:inline">
                    Blank? Site may block embeds
                  </span>
                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 rounded bg-white/[0.08] px-2 py-0.5 text-white/80 hover:bg-white/[0.16] hover:text-white"
                  >
                    <ExternalLink className="size-3" />
                    <span>Open</span>
                  </a>
                </div>
              </div>
              <iframe
                src={item.sourceUrl}
                title={`Live preview: ${item.title}`}
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                referrerPolicy="no-referrer"
                className="min-h-0 w-full flex-1 border-0 bg-[#0e0e11]"
              />
            </div>
          ) : item.platform === 'youtube' && item.social?.embedUrl ? (
            <iframe
              src={item.social.embedUrl}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="aspect-video w-full max-w-[680px] rounded-[14px] border border-white/[0.08] shadow-2xl"
            />
          ) : item.mediaType === 'video' && item.mediaUrl ? (
            <video
              src={item.mediaUrl}
              controls
              autoPlay
              loop
              className="max-h-full max-w-full rounded-[14px] border border-white/[0.08] shadow-2xl"
            />
          ) : item.mediaUrl && !imgError ? (
            <img
              src={item.mediaUrl}
              alt={item.title}
              onError={() => setImgError(true)}
              className="max-h-full max-w-full rounded-[14px] border border-white/[0.06] object-contain shadow-2xl"
            />
          ) : (
            <div className="max-w-md rounded-2xl border border-white/[0.08] bg-[#1c1c1e] p-6 text-center">
              {item.social?.authorName && (
                <div className="mb-2 text-[12px] font-semibold text-white/75">
                  {item.social.authorName}{' '}
                  <span className="font-mono text-white/45">{item.social.authorHandle}</span>
                </div>
              )}
              <p className="text-[14px] leading-relaxed text-white/85">
                {item.social?.text ||
                  item.description ||
                  (imgError ? 'Preview unavailable' : 'No visual preview')}
              </p>
              {imgError && brand.url && (
                <a
                  href={brand.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/[0.14]"
                >
                  <ExternalLink className="size-3.5" />
                  <span>Open on {brand.name}</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* Right: Clean, Scrollable Details & Attribution Panel */}
        <div className="flex w-full shrink-0 flex-col border-t border-white/[0.07] bg-[#1a1a1d] md:w-[375px] md:border-t-0 md:border-l">
          <div className="flex-1 space-y-5 overflow-y-auto p-5 pr-5 pt-5">
            {/* 1. PROMINENT "POWERED BY" ATTRIBUTION CARD */}
            {!brand.isLocal ? (
              <a
                href={brand.url}
                target="_blank"
                rel="noreferrer"
                className="group mr-8 flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#141416] p-3 transition-colors hover:border-white/[0.2] hover:bg-[#1f1f23]"
                title={`Visit ${brand.name}`}
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#1c1c1e]">
                  <SourceLogo brand={brand} size={22} className="rounded-[5px]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[9.5px] font-semibold tracking-wider text-white/45 uppercase">
                    Powered by
                  </div>
                  <div className="truncate text-[13.5px] font-semibold text-white">
                    {brand.name}
                  </div>
                  {brand.domain && brand.domain !== brand.name.toLowerCase() && (
                    <div className="truncate font-mono text-[10.5px] text-white/40">
                      {brand.domain}
                    </div>
                  )}
                </div>
                <span className="flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-white/75 transition-colors group-hover:bg-[#2563eb] group-hover:border-[#2563eb] group-hover:text-white">
                  <span>Visit</span>
                  <ExternalLink className="size-3" />
                </span>
              </a>
            ) : (
              <div className="mr-8 flex items-center gap-2.5 text-[11.5px] font-medium text-white/50">
                <span className="size-2 rounded-full bg-emerald-400" />
                <span>Saved in Local Vault</span>
              </div>
            )}

            {/* 2. TITLE & NON-REDUNDANT DESCRIPTION */}
            <div>
              {item.isDiscover ? (
                <h2 className="text-[19px] font-bold leading-snug tracking-tight text-white">
                  {title}
                </h2>
              ) : (
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => title !== (item.title || '') && handleSaveField({ title })}
                  className="w-full bg-transparent text-[19px] font-bold leading-snug tracking-tight text-white outline-none focus:underline"
                />
              )}

              {item.isDiscover ? (
                showDiscoverDescription && (
                  <p className="mt-2 text-[12.5px] leading-relaxed text-white/65">{description}</p>
                )
              ) : (
                <textarea
                  rows={2}
                  value={description}
                  placeholder="Add design notes..."
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() =>
                    description !== (item.description || '') && handleSaveField({ description })
                  }
                  className="mt-2 w-full resize-none rounded-lg border border-transparent bg-transparent py-1 text-[12.5px] leading-relaxed text-white/70 placeholder-white/30 outline-none focus:border-white/10 focus:bg-[#141416] focus:px-2.5 focus:text-white"
                />
              )}
            </div>

            {/* 3. PRIMARY ACTIONS */}
            <div className="relative flex items-center gap-2">
              {item.isDiscover ? (
                <>
                  <button
                    onClick={() => setPickingCol((v) => !v)}
                    className={`flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-[13px] font-semibold transition-all ${
                      isSaved
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'bg-white text-[#141414] hover:opacity-90'
                    }`}
                  >
                    <Bookmark className={`size-4 ${isSaved ? 'fill-current' : ''}`} />
                    <span>{isSaved ? 'Saved to Library' : 'Save to Collection'}</span>
                  </button>

                  {pickingCol && (
                    <div className="absolute right-0 top-12 left-0 z-20 rounded-xl border border-white/15 bg-[#1c1c1f] p-1.5 shadow-2xl">
                      <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
                        Choose Collection
                      </div>
                      <button
                        onClick={() => {
                          onSaveToCollection?.(item, '');
                          setPickingCol(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-white/80 hover:bg-white/[0.08] hover:text-white"
                      >
                        <span className="size-2 rounded-full bg-white/35" />
                        <span>My Library (Unsorted)</span>
                      </button>
                      {collections.filter((c) => !c.isSmart).map((c) => (
                        <button
                          key={c.id}
                          onClick={() => {
                            onSaveToCollection?.(item, c.id);
                            setPickingCol(false);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-white hover:bg-white/[0.08]"
                        >
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: c.color || '#f97316' }}
                          />
                          <span className="truncate">{c.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <button
                  onClick={handleReanalyze}
                  disabled={analyzing}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-[13px] font-semibold text-[#141414] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Sparkles className="size-4" />
                  <span>{analyzing ? 'Analyzing...' : 'Analyze with AI'}</span>
                </button>
              )}

              {!item.isDiscover && (
                <button
                  onClick={() => handleSaveField({ favorite: !item.favorite })}
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#141416] transition-colors hover:bg-white/[0.1] ${
                    item.favorite ? 'text-rose-400' : 'text-white/75'
                  }`}
                  title="Favorite"
                >
                  <Heart className={`size-4 ${item.favorite ? 'fill-current' : ''}`} />
                </button>
              )}

              <button
                onClick={handleCopyForAgent}
                className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#141416] text-white/75 transition-colors hover:bg-white/[0.1] hover:text-white"
                title="Copy Spec for AI Agents"
              >
                {copiedPrompt ? (
                  <Check className="size-4 text-emerald-400" />
                ) : (
                  <Terminal className="size-4" />
                )}
              </button>

              {(item.originalMediaUrl || item.sourceUrl) && (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(item.sourceUrl || item.originalMediaUrl).catch(() => {});
                    showToast('Copied source URL');
                  }}
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#141416] text-white/75 transition-colors hover:bg-white/[0.1] hover:text-white"
                  title="Copy Source Link"
                >
                  <Copy className="size-4" />
                </button>
              )}

              {!item.isDiscover && (
                <button
                  onClick={() => onDelete(item.id)}
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#141416] text-white/70 transition-colors hover:border-red-500/30 hover:bg-red-500/20 hover:text-red-300"
                  title="Delete"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>

            {/* 3B. STRUCTURED PROPERTIES (Section, Style, Platform, Motion) */}
            <div className="rounded-xl border border-white/[0.07] bg-[#141416] p-3">
              <div className="mb-2 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
                Properties
              </div>
              {item.isDiscover ? (
                <div className="flex flex-wrap gap-1.5">
                  {properties.section && (
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/80">
                      Section: <strong className="capitalize text-white">{properties.section}</strong>
                    </span>
                  )}
                  {properties.style && (
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/80">
                      Style: <strong className="capitalize text-white">{properties.style}</strong>
                    </span>
                  )}
                  {properties.platform && (
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/80">
                      Platform: <strong className="uppercase text-white">{properties.platform}</strong>
                    </span>
                  )}
                  {properties.motion && (
                    <span className="rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] text-white/80">
                      Motion: <strong className="capitalize text-white">{properties.motion}</strong>
                    </span>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={properties.section || ''}
                    onChange={(e) => {
                      const next = { ...properties, section: e.target.value };
                      setProperties(next);
                      handleSaveField({ properties: next });
                    }}
                    className="rounded-lg border border-white/[0.08] bg-[#1c1c1e] px-2 py-1 text-[11px] text-white/85 outline-none"
                    title="Section"
                  >
                    <option value="">Section: Any</option>
                    {SECTION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <select
                    value={properties.style || ''}
                    onChange={(e) => {
                      const next = { ...properties, style: e.target.value };
                      setProperties(next);
                      handleSaveField({ properties: next });
                    }}
                    className="rounded-lg border border-white/[0.08] bg-[#1c1c1e] px-2 py-1 text-[11px] text-white/85 outline-none"
                    title="Style"
                  >
                    <option value="">Style: Any</option>
                    {STYLE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <select
                    value={properties.platform || 'web'}
                    onChange={(e) => {
                      const next = { ...properties, platform: e.target.value };
                      setProperties(next);
                      handleSaveField({ properties: next });
                    }}
                    className="rounded-lg border border-white/[0.08] bg-[#1c1c1e] px-2 py-1 text-[11px] text-white/85 outline-none"
                    title="Platform"
                  >
                    {PLATFORM_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  <select
                    value={properties.motion || 'static'}
                    onChange={(e) => {
                      const next = { ...properties, motion: e.target.value };
                      setProperties(next);
                      handleSaveField({ properties: next });
                    }}
                    className="rounded-lg border border-white/[0.08] bg-[#1c1c1e] px-2 py-1 text-[11px] text-white/85 outline-none"
                    title="Motion"
                  >
                    {MOTION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* 4. CATEGORY & OPTIONAL LICENSE/SUBCATEGORY (Single clean row, zero debug clutter) */}
            <div className="space-y-3 border-t border-white/[0.06] pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-white/45">
                  <Layers className="size-3.5" />
                  <span>Category</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {item.isDiscover ? (
                    <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2.5 py-1 text-[11.5px] font-semibold text-white">
                      {category}
                    </span>
                  ) : (
                    <select
                      value={category}
                      onChange={(e) => {
                        setCategory(e.target.value);
                        handleSaveField({ category: e.target.value });
                      }}
                      className="rounded-lg border border-white/[0.08] bg-[#141416] px-2.5 py-1 text-[11.5px] font-semibold text-white outline-none"
                    >
                      {categoryOptions.map((c) => (
                        <option key={c} value={c} className="bg-[#1c1c1e]">
                          {c}
                        </option>
                      ))}
                    </select>
                  )}
                  {item.subcategory &&
                    item.subcategory.toLowerCase() !== category.toLowerCase() && (
                      <span className="rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-white/65">
                        {item.subcategory}
                      </span>
                    )}
                  {item.license && (
                    <span className="rounded-lg bg-emerald-500/15 px-2 py-1 font-mono text-[10.5px] text-emerald-300">
                      {item.license}
                    </span>
                  )}
                </div>
              </div>

              {/* Single Collections Section (Saved items only — never duplicated) */}
              {!item.isDiscover && collections.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-white/45">Collections</div>
                  <div className="flex flex-wrap gap-1.5">
                    {collections.map((c) => {
                      const active = collectionIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          onClick={() => {
                            const next = active
                              ? collectionIds.filter((id) => id !== c.id)
                              : [...collectionIds, c.id];
                            setCollectionIds(next);
                            handleSaveField({ collectionIds: next, collectionId: next[0] || '' });
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[#2563eb]/60 bg-[#2563eb]/20 text-white'
                              : 'border-white/[0.07] bg-[#141416] text-white/55 hover:text-white'
                          }`}
                        >
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: c.color || '#f97316' }}
                          />
                          <span>{c.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Color Palette */}
              {item.palette?.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/45">
                    <Palette className="size-3.5" />
                    <span>Color Palette</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {item.palette.map((hex) => (
                      <button
                        key={hex}
                        onClick={() => onCopyHex(hex)}
                        title={`Copy ${hex}`}
                        className="group relative h-7 flex-1 rounded-lg border border-white/15 transition-transform hover:scale-105"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              ) : !item.isDiscover && item.mediaUrl && item.mediaType !== 'video' ? (
                <button
                  onClick={handleExtractColors}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#141416] px-2.5 py-1.5 text-[11.5px] text-white/70 hover:bg-white/[0.08] hover:text-white"
                >
                  <Palette className="size-3.5" />
                  <span>Extract Color Palette</span>
                </button>
              ) : null}

              {/* Tags (Deduplicated) */}
              {(displayTags.length > 0 || !item.isDiscover) && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-white/45">Tags</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {displayTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full border border-white/[0.07] bg-[#141416] px-2.5 py-0.5 text-[11px] font-medium text-white/80"
                      >
                        {tag}
                        {!item.isDiscover && (
                          <button
                            onClick={() => handleRemoveTag(tag)}
                            className="text-white/40 hover:text-red-400"
                          >
                            <X className="size-2.5" />
                          </button>
                        )}
                      </span>
                    ))}
                    {!item.isDiscover && (
                      <form onSubmit={handleAddTag} className="inline-flex items-center">
                        <input
                          value={newTag}
                          onChange={(e) => setNewTag(e.target.value)}
                          placeholder="+ tag"
                          className="w-16 rounded-full border border-white/[0.07] bg-[#141416] px-2.5 py-0.5 text-[11px] text-white placeholder-white/40 outline-none focus:w-24 focus:border-[#2563eb]"
                        />
                      </form>
                    )}
                  </div>

                  {!item.isDiscover && (
                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      {SUGGESTED_TAGS.filter((t) => !tags.includes(t))
                        .slice(0, 4)
                        .map((st) => (
                          <button
                            key={st}
                            onClick={() => {
                              const next = [...tags, st];
                              setTags(next);
                              handleSaveField({ tags: next });
                            }}
                            className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.04] px-2 py-0.5 text-[10px] text-white/45 hover:bg-white/[0.1] hover:text-white"
                          >
                            <Plus className="size-2.5" />
                            {st}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              )}

              {/* CLI Command if present */}
              {item.cliCommand && (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(item.cliCommand).catch(() => {});
                    showToast('Copied CLI command');
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#141416] px-3 py-2 text-left font-mono text-[11px] text-[#60a5fa] hover:border-white/20"
                >
                  <span className="truncate">{item.cliCommand}</span>
                  <Copy className="size-3.5 shrink-0 text-white/45" />
                </button>
              )}

              {/* Local file path copy for saved items */}
              {!item.isDiscover && item.localFile && (
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`data/uploads/${item.localFile}`).catch(() => {});
                    showToast('Copied local asset path');
                  }}
                  className="inline-flex items-center gap-1.5 text-[11px] text-white/45 hover:text-white"
                >
                  <FolderOpen className="size-3.5" />
                  <span>Copy local file path</span>
                </button>
              )}

              {/* Alternate sources with logos */}
              {Array.isArray(item.alternateSources) && item.alternateSources.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-white/45">Also featured on</div>
                  <div className="flex flex-wrap gap-1.5">
                    {item.alternateSources.slice(0, 4).map((alt, idx) => {
                      const altBrand = getSourceBrand({
                        sourceUrl: alt.sourceUrl || alt.mediaUrl,
                        siteName: alt.siteName,
                      });
                      return (
                        <a
                          key={idx}
                          href={alt.sourceUrl || alt.mediaUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#141416] px-2 py-1 text-[11px] text-white/75 hover:border-white/20 hover:text-white"
                        >
                          <SourceLogo brand={altBrand} size={13} />
                          <span>{altBrand.name}</span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 5. RELATED RESOURCES */}
            {relatedItems.length > 0 && (
              <div className="border-t border-white/[0.06] pt-4">
                <div className="mb-2 text-[11px] font-semibold tracking-wider text-white/45 uppercase">
                  Related
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {relatedItems.map((rel) => (
                    <button
                      key={rel.id}
                      onClick={() => onSelectItem?.(rel)}
                      title={rel.title}
                      className="group relative aspect-square overflow-hidden rounded-lg border border-white/[0.08] bg-[#141416] transition-colors hover:border-white/30"
                    >
                      {rel.mediaType === 'video' ? (
                        <video
                          src={rel.mediaUrl}
                          muted
                          playsInline
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <img
                          src={rel.mediaUrl}
                          alt={rel.title}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            const btn = e.currentTarget.closest('button');
                            if (btn) btn.style.display = 'none';
                          }}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
