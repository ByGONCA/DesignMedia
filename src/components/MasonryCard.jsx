import React, { useRef, useState, useEffect, memo } from 'react';
import { Heart, Play, Bookmark } from 'lucide-react';

const MasonryCard = memo(function MasonryCard({
  item,
  isSaved = false,
  onSelect,
  onToggleFavorite,
  onCopyHex,
  onContextMenu,
  onQuickSave,
  onQuickSaveLast,
}) {
  const videoRef = useRef(null);
  const holdTimer = useRef(null);
  const didHold = useRef(false);
  const [holding, setHolding] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [item.mediaUrl]);

  useEffect(() => {
    return () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
    };
  }, []);

  if (broken && item.isDiscover) return null;
  if (item.isDiscover && !item.mediaUrl) return null;

  const handleMouseEnter = () => {
    if (videoRef.current) {
      videoRef.current.play().catch(() => {});
    }
  };

  const handleMouseLeave = () => {
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
  };

  const isXWrap = item.platform === 'x' && item.social?.text;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(item);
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
      style={{ contentVisibility: 'auto', containIntrinsicSize: '240px' }}
      className="masonry-item group relative cursor-pointer overflow-hidden rounded-[12px] border border-white/[0.08] bg-[#141416] transition-all duration-150 hover:border-white/[0.2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
    >
      {/* Top action button: Bookmark (Discover) or Favorite (Library) */}
      <div className="pointer-events-none absolute top-2.5 right-2.5 z-20 flex items-center justify-end">
        {item.isDiscover ? (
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
                onQuickSaveLast?.(item);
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
            className={`pointer-events-auto relative flex size-9 items-center justify-center overflow-hidden rounded-full border transition-all duration-150 ${
              isSaved
                ? 'border-emerald-400/60 bg-emerald-500 text-white opacity-100 shadow-lg'
                : holding
                ? 'scale-105 border-white/40 bg-black/80 text-white opacity-100'
                : 'border-white/20 bg-black/80 text-white/85 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-white/40 hover:text-white'
            }`}
            title={
              isSaved
                ? 'Saved! Click to save to another Collection'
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
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(item);
            }}
            className={`pointer-events-auto rounded-full border p-1.5 transition-all ${
              item.favorite
                ? 'border-rose-500/40 bg-rose-500/25 text-rose-400 opacity-100'
                : 'border-white/10 bg-black/75 text-white/65 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-white'
            }`}
            title="Favorite"
          >
            <Heart className={`size-3.5 ${item.favorite ? 'fill-current' : ''}`} />
          </button>
        )}
      </div>

      {/* Media Content */}
      {!broken && item.mediaType === 'video' && item.mediaUrl ? (
        <div className="relative bg-[#09090b]">
          <video
            ref={videoRef}
            src={item.mediaUrl.includes('#') ? item.mediaUrl : `${item.mediaUrl}#t=0.1`}
            muted
            loop
            playsInline
            preload="metadata"
            onError={() => setBroken(true)}
            className="block w-full object-cover"
          />
          <div className="pointer-events-none absolute right-2.5 bottom-2.5 rounded-full bg-black/75 p-1.5 text-white/80 group-hover:opacity-0">
            <Play className="size-3 fill-current" />
          </div>
        </div>
      ) : !broken && item.mediaUrl ? (
        <div className="relative overflow-hidden bg-[#09090b]">
          <img
            src={item.mediaUrl}
            alt={item.title}
            loading="lazy"
            decoding="async"
            onError={() => setBroken(true)}
            onLoad={(e) => {
              if (e.currentTarget.naturalWidth > 0 && e.currentTarget.naturalWidth < 40) {
                setBroken(true);
              }
            }}
            className="block w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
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

      {/* Hover Overlay / Footer */}
      <div
        className={`${
          item.mediaUrl && !broken
            ? 'pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent p-3 pt-10 opacity-0 transition-opacity duration-200 group-hover:opacity-100'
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
    </div>
  );
});

export default MasonryCard;
