import React, { useState, useEffect, useMemo } from 'react';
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
} from 'lucide-react';
import { extractPaletteFromSource } from '../utils/colors';
import { getRelatedResources } from '../utils/related';

const SUGGESTED_TAGS = ['minimal', 'glassmorphism', 'gradient', 'dark', 'animated', 'interactive', 'saas', 'dashboard', 'landing-page', '3d'];

const CATEGORIES = [
  'Landing page',
  'UI component',
  'Mobile app',
  'Branding',
  'Launch video',
  'SaaS',
  'Illustration',
];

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
  const [newTag, setNewTag] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [pickingCol, setPickingCol] = useState(false);
  const [imgError, setImgError] = useState(false);

  const relatedItems = useMemo(
    () => getRelatedResources(item, allItems, { limit: 4 }),
    [item, allItems]
  );

  const categoryOptions = useMemo(() => {
    const matched = CATEGORIES.find((c) => c.toLowerCase() === (category || '').toLowerCase());
    if (matched || !category) return CATEGORIES;
    return [category, ...CATEGORIES];
  }, [category]);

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
    setPickingCol(false);
    setImgError(false);
  }, [item]);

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
    const spec = [
      `# Design Reference: ${title}`,
      `- Category: ${category}`,
      `- Platform: ${item.platform || 'local'}`,
      item.sourceUrl ? `- Source: ${item.sourceUrl}` : null,
      item.cliCommand ? `- CLI: ${item.cliCommand}` : null,
      tags.length ? `- Tags: ${tags.join(', ')}` : null,
      item.palette?.length ? `- Palette: ${item.palette.join(', ')}` : null,
      description ? `\n## Breakdown\n${description}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    navigator.clipboard.writeText(spec);
    setCopiedPrompt(true);
    showToast('Copied reference spec for AI agents');
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Resource Inspector'}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-2xl"
    >
      {/* Top-Right Floating Close Button */}
      <button
        onClick={onClose}
        className="fixed top-5 right-5 z-[60] flex size-9 items-center justify-center rounded-full bg-white/[0.1] text-white/80 transition-colors hover:bg-white/[0.2] hover:text-white"
        title="Close (ESC)"
      >
        <X className="size-4" />
      </button>

      {/* Clean Floating Stage (no outer box or black borders) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-[1040px] flex-col items-center justify-center gap-8 md:flex-row md:items-center"
      >
        {/* Left: Pure Rounded Media */}
        <div className="flex max-h-[80vh] flex-1 items-center justify-center overflow-hidden">
          {item.platform === 'youtube' && item.social?.embedUrl ? (
            <iframe
              src={item.social.embedUrl}
              title={item.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="aspect-video w-full max-w-[640px] rounded-[18px] shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
            />
          ) : item.mediaType === 'video' && item.mediaUrl ? (
            <video
              src={item.mediaUrl}
              controls
              autoPlay
              loop
              className="max-h-[78vh] max-w-full rounded-[18px] shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
            />
          ) : item.mediaUrl && !imgError ? (
            <img
              src={item.mediaUrl}
              alt={item.title}
              onError={() => setImgError(true)}
              className="max-h-[78vh] max-w-full rounded-[18px] object-contain shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
            />
          ) : (
            <div className="max-w-md rounded-[18px] bg-white/[0.06] p-6 text-center">
              <p className="text-[15px] leading-relaxed text-white/90">
                {item.social?.text || item.description || (imgError ? 'Preview unavailable' : 'No preview available')}
              </p>
              {imgError && item.sourceUrl && (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-[12px] text-white/80 hover:bg-white/20"
                >
                  <ExternalLink className="size-3.5" />
                  <span>Open Original Source</span>
                </a>
              )}
            </div>
          )}
        </div>

        {/* Right: Clean Floating Info & Actions */}
        <div className="flex w-full shrink-0 flex-col gap-4 md:w-[350px]">
          {/* Tags Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full bg-white/[0.1] px-2.5 py-1 text-[11px] font-medium text-white/85"
              >
                {tag}
                {!item.isDiscover && (
                  <button
                    onClick={() => handleRemoveTag(tag)}
                    className="text-white/45 hover:text-red-400"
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
                  className="w-16 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] text-white placeholder-white/40 outline-none focus:w-24 focus:bg-white/[0.12]"
                />
              </form>
            )}
          </div>

          {/* Title & Description */}
          <div>
            {item.isDiscover ? (
              <h2 className="text-[20px] font-bold leading-snug text-white">{title}</h2>
            ) : (
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => title !== item.title && handleSaveField({ title })}
                className="w-full bg-transparent text-[20px] font-bold leading-snug text-white outline-none focus:underline"
              />
            )}

            <div className="mt-1 text-[12px] font-medium text-white/55">
              {item.siteName || item.platform || 'Local Vault'}
            </div>

            {item.isDiscover ? (
              <p className="mt-2.5 text-[13px] leading-relaxed text-white/70">{description}</p>
            ) : (
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => description !== item.description && handleSaveField({ description })}
                className="mt-2.5 w-full resize-none bg-transparent text-[13px] leading-relaxed text-white/75 outline-none focus:text-white"
              />
            )}
          </div>

          {/* Metadata Mini-Cards (like Likes / Replies / Posted in marked.dev) */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-white/[0.07] px-3 py-2">
              <div className="text-[10px] text-white/45">Category</div>
              {item.isDiscover ? (
                <div className="mt-0.5 truncate text-[12px] font-semibold text-white">
                  {category}
                </div>
              ) : (
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    handleSaveField({ category: e.target.value });
                  }}
                  className="mt-0.5 w-full bg-transparent text-[12px] font-semibold text-white outline-none"
                >
                  {categoryOptions.map((c) => (
                    <option key={c} value={c} className="bg-[#1c1c1e]">
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="rounded-xl bg-white/[0.07] px-3 py-2">
              <div className="text-[10px] text-white/45">Collection</div>
              {item.isDiscover ? (
                <div className="mt-0.5 truncate text-[12px] font-semibold text-white">
                  {isSaved ? 'Saved' : 'Discover'}
                </div>
              ) : (
                <select
                  value={collectionIds[0] || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    const next = val ? Array.from(new Set([val, ...collectionIds])) : [];
                    setCollectionIds(next);
                    handleSaveField({ collectionId: val, collectionIds: next });
                  }}
                  className="mt-0.5 w-full bg-transparent text-[12px] font-semibold text-white outline-none"
                >
                  <option value="" className="bg-[#1c1c1e]">
                    Unsorted
                  </option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#1c1c1e]">
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Extra Visual Metadata (Dimensions, Subcategory, License, Extraction Method) */}
          {(item.subcategory || item.dimensions || item.license || item.extractionMethod) && (
            <div className="flex flex-wrap gap-1.5 font-mono text-[10px] text-white/60">
              {item.subcategory && (
                <span className="rounded-md bg-white/[0.06] px-2 py-0.5">{item.subcategory}</span>
              )}
              {item.dimensions?.width > 0 && item.dimensions?.height > 0 && (
                <span className="rounded-md bg-white/[0.06] px-2 py-0.5">
                  {item.dimensions.width}×{item.dimensions.height}
                </span>
              )}
              {item.license && (
                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                  {item.license}
                </span>
              )}
              {item.extractionMethod && (
                <span className="rounded-md bg-white/[0.06] px-2 py-0.5">{item.extractionMethod}</span>
              )}
            </div>
          )}

          {Array.isArray(item.alternateSources) && item.alternateSources.length > 0 && (
            <div className="rounded-xl bg-white/[0.05] px-3 py-2 text-[11px] text-white/55">
              <div className="text-[10px] font-medium text-white/40">Also seen on</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {item.alternateSources.slice(0, 4).map((alt, idx) => (
                  <a
                    key={idx}
                    href={alt.sourceUrl || alt.mediaUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded bg-white/[0.07] px-1.5 py-0.5 text-white/75 hover:text-white"
                  >
                    {alt.siteName || 'Source'}
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Color Palette Swatches */}
          {item.palette?.length > 0 ? (
            <div className="flex items-center gap-2">
              {item.palette.map((hex) => (
                <button
                  key={hex}
                  onClick={() => onCopyHex(hex)}
                  title={`Copy ${hex}`}
                  className="h-6 flex-1 rounded-lg border border-white/15 transition-transform hover:scale-105"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          ) : !item.isDiscover && item.mediaUrl && item.mediaType !== 'video' ? (
            <button
              onClick={handleExtractColors}
              className="self-start rounded-lg bg-white/[0.06] px-2.5 py-1 text-[11px] text-white/65 hover:bg-white/[0.12] hover:text-white"
            >
              Extract Color Palette
            </button>
          ) : null}

          {/* CLI Command if present */}
          {item.cliCommand && (
            <button
              onClick={() => {
                navigator.clipboard.writeText(item.cliCommand);
                showToast('Copied CLI command');
              }}
              className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.07] px-3 py-2 text-left font-mono text-[11px] text-[#60a5fa] hover:bg-white/[0.12]"
            >
              <span className="truncate">{item.cliCommand}</span>
              <Copy className="size-3.5 shrink-0 text-white/50" />
            </button>
          )}

          {/* Primary Action Row (Big White Pill + Circular Secondary Actions) */}
          <div className="relative flex items-center gap-2 pt-1">
            {item.isDiscover ? (
              <>
                <button
                  onClick={() => setPickingCol((v) => !v)}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-full py-2.5 text-[13px] font-semibold transition-all ${
                    isSaved
                      ? 'bg-emerald-500 text-white hover:bg-emerald-400'
                      : 'bg-white text-[#141414] hover:opacity-90'
                  }`}
                >
                  <Bookmark className={`size-4 ${isSaved ? 'fill-current' : ''}`} />
                  <span>{isSaved ? 'Saved' : 'Save'}</span>
                </button>

                {pickingCol && (
                  <div className="absolute right-0 bottom-12 left-0 z-20 rounded-2xl border border-white/15 bg-[#1c1c1f] p-1.5 shadow-2xl">
                    <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
                      Save to Collection
                    </div>
                    {collections.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => {
                          onSaveToCollection?.(item, c.id);
                          setPickingCol(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[12px] text-white hover:bg-white/[0.08]"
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
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-white py-2.5 text-[13px] font-semibold text-[#141414] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Sparkles className="size-4" />
                <span>{analyzing ? 'Analyzing...' : 'Analyze with AI'}</span>
              </button>
            )}

            {!item.isDiscover && (
              <button
                onClick={() => handleSaveField({ favorite: !item.favorite })}
                className={`flex size-10 shrink-0 items-center justify-center rounded-full bg-white/[0.1] transition-colors hover:bg-white/[0.18] ${
                  item.favorite ? 'text-rose-400' : 'text-white/80'
                }`}
                title="Favorite"
              >
                <Heart className={`size-4 ${item.favorite ? 'fill-current' : ''}`} />
              </button>
            )}

            <button
              onClick={handleCopyForAgent}
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-white/80 transition-colors hover:bg-white/[0.18] hover:text-white"
              title="Copy Agent Spec"
            >
              {copiedPrompt ? (
                <Check className="size-4 text-emerald-400" />
              ) : (
                <Terminal className="size-4" />
              )}
            </button>

            {!item.isDiscover && (
              <button
                onClick={() => onDelete(item.id)}
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/[0.1] text-white/80 transition-colors hover:bg-red-500/30 hover:text-red-300"
                title="Delete"
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </div>

          {/* Multi-collection assignment & Quick copy actions */}
          <div className="flex flex-wrap items-center gap-1.5">
            {item.sourceUrl && (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-white/70 hover:bg-white/[0.12] hover:text-white"
              >
                <ExternalLink className="size-3" />
                <span>Source</span>
              </a>
            )}
            {(item.originalMediaUrl || item.sourceUrl) && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(item.originalMediaUrl || item.sourceUrl);
                  showToast('Copied original URL');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-white/70 hover:bg-white/[0.12] hover:text-white"
              >
                <Copy className="size-3" />
                <span>Copy URL</span>
              </button>
            )}
            {item.localFile && (
              <button
                onClick={() => {
                  navigator.clipboard.writeText(`data/uploads/${item.localFile}`);
                  showToast('Copied local asset path');
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-white/70 hover:bg-white/[0.12] hover:text-white"
              >
                <FolderOpen className="size-3" />
                <span>Copy Path</span>
              </button>
            )}
          </div>

          {/* Multi-Collection Pills & Tag Suggestions for saved items */}
          {!item.isDiscover && collections.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[10px] text-white/40">Collections:</span>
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
                    className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      active
                        ? 'bg-[#2563eb]/30 text-[#93c5fd] ring-1 ring-[#2563eb]/50'
                        : 'bg-white/[0.05] text-white/50 hover:text-white'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}

          {!item.isDiscover && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[10px] text-white/40">Suggest:</span>
              {SUGGESTED_TAGS.filter((t) => !tags.includes(t)).slice(0, 5).map((st) => (
                <button
                  key={st}
                  onClick={() => {
                    const next = [...tags, st];
                    setTags(next);
                    handleSaveField({ tags: next });
                  }}
                  className="inline-flex items-center gap-0.5 rounded-full bg-white/[0.04] px-2 py-0.5 text-[10px] text-white/50 hover:bg-white/[0.1] hover:text-white"
                >
                  <Plus className="size-2.5" />
                  {st}
                </button>
              ))}
            </div>
          )}

          {/* Related Resources */}
          {relatedItems.length > 0 && (
            <div className="pt-1">
              <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
                Related Resources
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {relatedItems.map((rel) => (
                  <button
                    key={rel.id}
                    onClick={() => onSelectItem?.(rel)}
                    title={rel.title}
                    className="group relative aspect-square overflow-hidden rounded-lg border border-white/10 bg-[#0d0d0f] hover:border-white/30"
                  >
                    {rel.mediaType === 'video' ? (
                      <video src={rel.mediaUrl} muted playsInline className="h-full w-full object-cover" />
                    ) : (
                      <img src={rel.mediaUrl} alt={rel.title} className="h-full w-full object-cover" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
