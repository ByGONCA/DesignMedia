import React, { useRef, useState, useEffect, useMemo, memo } from 'react';
import { Play, Bookmark } from 'lucide-react';
import { getSourceBrand } from '../utils/sourceBrand';
import SourceLogo from './SourceLogo';

const MasonryCard = memo(function MasonryCard({
  item,
  isSaved = false,
  isSelected = false,
  selectionMode = false,
  inCollectionView = false,
  onSelect,
  onToggleSelect,
  onCopyHex,
  onContextMenu,
  onQuickSave,
  onQuickHoldAction,
}) {
  const videoRef = useRef(null);
  const holdTimer = useRef(null);
  const hoverPlayTimer = useRef(null);
  const didHold = useRef(false);
  const isPlayingRef = useRef(false);
  const [holding, setHolding] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [item.mediaUrl]);

  useEffect(() => {
    return () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      if (hoverPlayTimer.current) clearTimeout(hoverPlayTimer.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      const v = videoRef.current;
      if (v) {
        v.pause();
        v.removeAttribute('src');
        v.load();
      }
    };
  }, []);

  const brand = useMemo(() => getSourceBrand(item), [item]);

  if (broken && item.isDiscover) return null;
  if (item.isDiscover && !item.mediaUrl) return null;

  const isVideo = !broken && item.mediaType === 'video' && Boolean(item.mediaUrl);

  // Debounce hover video playback so sweeping cursor while scrolling never thrashes decoders
  const handleMouseEnter = isVideo
    ? () => {
        if (hoverPlayTimer.current) clearTimeout(hoverPlayTimer.current);
        hoverPlayTimer.current = setTimeout(() => {
          const v = videoRef.current;
          if (!v) return;
          isPlayingRef.current = true;
          v.play().catch(() => {
            isPlayingRef.current = false;
          });
        }, 120);
      }
    : undefined;

  const handleMouseLeave = isVideo
    ? () => {
        if (hoverPlayTimer.current) {
          clearTimeout(hoverPlayTimer.current);
          hoverPlayTimer.current = null;
        }
        const v = videoRef.current;
        if (v && isPlayingRef.current) {
          v.pause();
          if (v.currentTime > 0.15) v.currentTime = 0.1;
          isPlayingRef.current = false;
        }
      }
    : undefined;

  const isXWrap = item.platform === 'x' && item.social?.text;

  // Reserve aspect ratio when dimensions are known to eliminate layout shift during scroll
  const aspectStyle =
    item.dimensions?.width > 0 && item.dimensions?.height > 0
      ? {
          aspectRatio: `${Math.min(
            2.4,
            Math.max(0.5, item.dimensions.width / item.dimensions.height)
          )}`,
        }
      : undefined;

  return (
    <div
      data-card-id={item.id}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if (!item.isDiscover && (e.ctrlKey || e.metaKey || e.shiftKey || selectionMode)) {
          e.preventDefault();
          e.stopPropagation();
          onToggleSelect?.(item.id);
          return;
        }
        onSelect(item);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!item.isDiscover && selectionMode) onToggleSelect?.(item.id);
          else onSelect(item);
        }
      }}
      onContextMenu={(e) => {
        if (onContextMenu) {
          e.preventDefault();
          e.stopPropagation();
          onContextMenu(e, item);
        }
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={`masonry-card group relative cursor-pointer overflow-hidden rounded-[12px] border bg-[#141416] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
        isSelected
          ? 'border-[#3b82f6] ring-2 ring-[#3b82f6]/60'
          : 'border-white/[0.08] hover:border-white/[0.22]'
      }`}
    >
      {/* Multi-select checkbox (ONLY shown when selectionMode is active on non-Discover items) */}
      {!item.isDiscover && selectionMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.(item.id);
          }}
          title={isSelected ? 'Deselect' : 'Select'}
          className={`absolute bottom-2.5 left-2.5 z-20 flex size-6 items-center justify-center rounded-full border text-[11px] font-bold transition-opacity duration-150 ${
            isSelected
              ? 'border-[#3b82f6] bg-[#3b82f6] text-white opacity-100 shadow-md'
              : 'border-white/35 bg-black/75 text-white/70 opacity-100 hover:border-white'
          }`}
        >
          {isSelected ? '✓' : ''}
        </button>
      )}

      {/* Top-Left Source Brand Logo */}
      {!brand.isLocal && (
        <div
          title={`Powered by ${brand.name}`}
          className="pointer-events-none absolute top-2.5 left-2.5 z-20"
        >
          <SourceLogo brand={brand} size={16} />
        </div>
      )}

      {/* Top-right unified Bookmark button (Green = in a Collection; Hold in Collection to remove) */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-20 flex items-center justify-end">
        <button
          onClick={(e) => {
            e.stopPropagation();
            if (didHold.current) {
              didHold.current = false;
              return;
            }
            onQuickSave?.(e, item);
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            didHold.current = false;
            setHolding(true);
            holdTimer.current = setTimeout(() => {
              didHold.current = true;
              setHolding(false);
              onQuickHoldAction?.(item);
            }, 850);
          }}
          onPointerUp={() => {
            setHolding(false);
            if (holdTimer.current) clearTimeout(holdTimer.current);
          }}
          onPointerLeave={() => {
            setHolding(false);
            if (holdTimer.current) clearTimeout(holdTimer.current);
          }}
          onPointerCancel={() => {
            setHolding(false);
            if (holdTimer.current) clearTimeout(holdTimer.current);
          }}
          className={`pointer-events-auto relative flex size-9 items-center justify-center overflow-hidden rounded-full border transition-opacity duration-150 ${
            isSaved
              ? 'border-emerald-400/60 bg-emerald-500 text-white opacity-100 shadow-lg'
              : holding
              ? 'scale-105 border-white/40 bg-black/80 text-white opacity-100'
              : 'border-white/20 bg-black/80 text-white/85 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-white/40 hover:text-white'
          }`}
          title={
            inCollectionView
              ? 'Bookmarked • Click to move/add Collection • Hold to remove from Collection'
              : isSaved
              ? 'Bookmarked! Click to pick Collection • Hold to save to last Collection'
              : 'Click to pick Collection • Hold to save to last Collection'
          }
        >
          {/* Smooth bottom-to-top fill animation while holding (850ms) */}
          <span
            className={`pointer-events-none absolute inset-x-0 bottom-0 bg-white/30 transition-[height] ease-linear ${
              holding ? 'h-full duration-[850ms]' : 'h-0 duration-100'
            }`}
          />
          <Bookmark
            className={`relative z-10 size-4 ${isSaved || holding ? 'fill-current' : ''}`}
          />
        </button>
      </div>

      {/* Media Content */}
      {isVideo ? (
        <div className="relative bg-[#09090b]" style={aspectStyle}>
          <video
            ref={videoRef}
            src={item.mediaUrl}
            muted
            loop
            playsInline
            preload="metadata"
            onError={() => setBroken(true)}
            className={aspectStyle ? 'block h-full w-full object-cover' : 'block h-auto w-full object-cover'}
          />
          <div className="pointer-events-none absolute right-2.5 bottom-2.5 rounded-full bg-black/75 p-1.5 text-white/80 transition-opacity duration-150 group-hover:opacity-0">
            <Play className="size-3 fill-current" />
          </div>
        </div>
      ) : !broken && item.mediaUrl ? (
        <div className="relative overflow-hidden bg-[#09090b]" style={aspectStyle}>
          <img
            src={item.mediaUrl}
            alt={item.title}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            onLoad={(e) => {
              const nw = e.currentTarget.naturalWidth;
              const nh = e.currentTarget.naturalHeight;
              if (nw > 0 && nh > 0 && (nw < 40 || nh < 40)) {
                setBroken(true);
              }
            }}
            className={aspectStyle ? 'block h-full w-full object-cover' : 'block h-auto w-full object-cover'}
          />
          {item.platform === 'youtube' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
              <div className="flex size-11 items-center justify-center rounded-full border border-white/20 bg-black/75 text-white">
                <Play className="ml-0.5 size-4 fill-current" />
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Social X / Note / Broken-media fallback body */}
      {(isXWrap || !item.mediaUrl || broken) && (
        <div className="p-4 pt-10">
          {item.social?.authorName && (
            <div className="mb-2 flex items-center gap-2">
              {item.social.authorAvatar && (
                <img
                  src={item.social.authorAvatar}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-6 rounded-full border border-white/10 object-cover"
                />
              )}
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold text-white">
                  {item.social.authorName}
                </div>
                {item.social.authorHandle && (
                  <div className="truncate font-mono text-[10px] text-white/45">
                    {item.social.authorHandle}
                  </div>
                )}
              </div>
            </div>
          )}
          <p className="line-clamp-5 text-[13px] leading-relaxed text-white/80">
            {item.social?.text || item.description || item.title}
          </p>
        </div>
      )}

      {/* Hover Overlay / Footer (Library items only) */}
      {!item.isDiscover && (
      <div
        className={`${
          item.mediaUrl && !broken
            ? 'pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3 pt-10 opacity-0 transition-opacity duration-150 group-hover:opacity-100'
            : 'border-t border-white/[0.06] bg-white/[0.02] px-4 py-2.5'
        }`}
      >
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-[13px] font-semibold text-white">{item.title}</h3>
            <div className="mt-1 flex items-center gap-1.5">
              {(item.palette || []).slice(0, 5).map((hex) => (
                <button
                  key={hex}
                  onClick={(e) => {
                    e.stopPropagation();
                    onCopyHex(hex);
                  }}
                  title={`Copy ${hex}`}
                  className="pointer-events-auto size-3 rounded-full border border-white/25 transition-transform hover:scale-125"
                  style={{ backgroundColor: hex }}
                />
              ))}
              {item.category && (
                <span className="ml-1 truncate font-mono text-[10px] text-white/50">
                  {item.category}
                </span>
              )}
              {(item.sourceLibrary || item.siteName) && (
                <span className="ml-auto shrink-0 truncate rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[9px] text-white/65">
                  {item.sourceLibrary || item.siteName}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
});

export default MasonryCard;
