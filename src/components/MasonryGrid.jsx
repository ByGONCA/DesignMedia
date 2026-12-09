import React, { memo, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import MasonryCard from './MasonryCard';
import { animateScrollCards, gsap } from '../utils/motion';

const CHUNK_SIZE = 8;

function getColumnCount(width, cardDensity) {
  if (cardDensity <= 2) {
    return width >= 640 ? 2 : 1;
  }
  if (cardDensity === 3) {
    if (width >= 1024) return 3;
    if (width >= 640) return 2;
    return 1;
  }
  if (cardDensity === 4) {
    if (width >= 1280) return 4;
    if (width >= 1024) return 3;
    if (width >= 640) return 2;
    return 1;
  }
  if (cardDensity === 5) {
    if (width >= 1280) return 5;
    if (width >= 1024) return 4;
    if (width >= 640) return 3;
    return 2;
  }
  if (width >= 1280) return 6;
  if (width >= 1024) return 5;
  if (width >= 640) return 3;
  return 2;
}

function estimateRelativeHeight(item) {
  const w = item?.dimensions?.width || 0;
  const h = item?.dimensions?.height || 0;
  if (w > 0 && h > 0) {
    const ratio = h / w;
    return Math.min(2.2, Math.max(0.45, ratio));
  }
  return 0.85;
}

/**
 * Virtualized chunk of up to CHUNK_SIZE cards inside a single Flex column.
 * When scrolled far outside the viewport (>700px away), unmounts heavy
 * <img>/<video> DOM trees and preserves its exact measured height so there
 * is zero scroll jumping and constant low GPU/RAM usage.
 */
const ColumnChunk = memo(function ColumnChunk({
  chunkKey,
  items,
  registerChunk,
  chunkHeightsRef,
  isNearViewport,
  savedMediaSet,
  selectedIds,
  inCollectionView,
  onSelect,
  onToggleSelect,
  onCopyHex,
  onContextMenu,
  onQuickSave,
  onQuickHoldAction,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return registerChunk(chunkKey, el);
  }, [chunkKey, registerChunk]);

  if (!isNearViewport) {
    const savedHeight = chunkHeightsRef.current.get(chunkKey) ?? items.length * 240;
    return (
      <div
        ref={ref}
        data-chunk={chunkKey}
        style={{ height: `${savedHeight}px` }}
        className="w-full shrink-0"
      />
    );
  }

  return (
    <div ref={ref} data-chunk={chunkKey} data-chunk-active="1" className="flex flex-col gap-3.5">
      {items.map((item) => {
        const isBookmarked = item.isDiscover
          ? savedMediaSet.has(item.mediaUrl) ||
            (Boolean(item.sourceUrl) &&
              savedMediaSet.has(`${item.sourceUrl}::${(item.title || '').toLowerCase()}`))
          : Boolean(
              item.collectionId ||
                (Array.isArray(item.collectionIds) && item.collectionIds.length > 0)
            );
        return (
          <MasonryCard
            key={item.id}
            item={item}
            isSaved={isBookmarked}
            isSelected={Boolean(selectedIds?.has(item.id))}
            selectionMode={Boolean(selectedIds && selectedIds.size > 0)}
            inCollectionView={inCollectionView}
            onSelect={onSelect}
            onToggleSelect={onToggleSelect}
            onCopyHex={onCopyHex}
            onContextMenu={onContextMenu}
            onQuickSave={onQuickSave}
            onQuickHoldAction={onQuickHoldAction}
          />
        );
      })}
    </div>
  );
});

const MasonryGrid = memo(function MasonryGrid({
  items,
  cardDensity,
  scrollContainerRef,
  savedMediaSet,
  selectedIds,
  inCollectionView = false,
  onSelect,
  onToggleSelect,
  onCopyHex,
  onContextMenu,
  onQuickSave,
  onQuickHoldAction,
}) {
  const gridRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  // Track which chunks are within +/- 700px of the scroll viewport
  const [visibleChunks, setVisibleChunks] = useState(
    () =>
      new Set([
        '0-0', '1-0', '2-0', '3-0', '4-0', '5-0',
        '0-1', '1-1', '2-1', '3-1', '4-1', '5-1',
      ])
  );
  const observerRef = useRef(null);
  const chunkResizeObserverRef = useRef(null);
  const chunkElementsRef = useRef(new Map());
  const chunkHeightsRef = useRef(new Map());

  useEffect(() => {
    const el = gridRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth((prev) => (Math.abs(prev - w) >= 16 ? w : prev));
    };
    update();
    const ro = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(update);
    });
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    const root = scrollContainerRef?.current || null;
    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleChunks((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const key = entry.target.getAttribute('data-chunk');
            if (!key) continue;
            if (entry.isIntersecting) {
              if (!next.has(key)) {
                next.add(key);
                changed = true;
              }
            } else if (next.has(key)) {
              next.delete(key);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      {
        root,
        rootMargin: '700px 0px',
      }
    );
    observerRef.current = observer;

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            for (const entry of entries) {
              const el = entry.target;
              if (el.getAttribute('data-chunk-active') !== '1') continue;
              const key = el.getAttribute('data-chunk');
              if (!key) continue;
              const h = el.offsetHeight;
              if (h > 40) chunkHeightsRef.current.set(key, h);
            }
          })
        : null;
    chunkResizeObserverRef.current = resizeObserver;

    for (const el of chunkElementsRef.current.values()) {
      observer.observe(el);
      resizeObserver?.observe(el);
    }

    return () => {
      observer.disconnect();
      observerRef.current = null;
      resizeObserver?.disconnect();
      chunkResizeObserverRef.current = null;
    };
  }, [scrollContainerRef]);

  const registerChunk = useCallback((key, el) => {
    chunkElementsRef.current.set(key, el);
    observerRef.current?.observe(el);
    chunkResizeObserverRef.current?.observe(el);
    return () => {
      chunkElementsRef.current.delete(key);
      observerRef.current?.unobserve(el);
      chunkResizeObserverRef.current?.unobserve(el);
    };
  }, []);

  const colCount = useMemo(
    () => getColumnCount(containerWidth, cardDensity),
    [containerWidth, cardDensity]
  );

  // Ensure initial top chunks are visible whenever column count or list head changes
  const firstItemId = items[0]?.id || '';
  useEffect(() => {
    setVisibleChunks((prev) => {
      const next = new Set(prev);
      for (let c = 0; c < colCount; c++) {
        next.add(`${c}-0`);
        next.add(`${c}-1`);
      }
      return next;
    });
  }, [colCount, firstItemId]);

  // Shortest-estimated-column distribution: deterministic & stable as new items append
  const columns = useMemo(() => {
    const cols = Array.from({ length: colCount }, () => []);
    const heights = new Float64Array(colCount);
    for (let i = 0; i < items.length; i++) {
      let minIdx = 0;
      let minH = heights[0];
      for (let c = 1; c < colCount; c++) {
        if (heights[c] < minH) {
          minH = heights[c];
          minIdx = c;
        }
      }
      const item = items[i];
      cols[minIdx].push(item);
      heights[minIdx] += estimateRelativeHeight(item) + 0.08;
    }

    return cols.map((colItems) => {
      const chunks = [];
      for (let i = 0; i < colItems.length; i += CHUNK_SIZE) {
        chunks.push(colItems.slice(i, i + CHUNK_SIZE));
      }
      return chunks;
    });
  }, [items, colCount]);

  // Track scroll direction (down vs up) and reveal cards smoothly with GSAP as they enter viewport
  const scrollDirRef = useRef('down');
  const lastScrollTopRef = useRef(0);
  const revealedIdsRef = useRef(new Set());
  const revealObserverRef = useRef(null);

  useEffect(() => {
    const scroller = scrollContainerRef?.current;
    if (!scroller) return;
    lastScrollTopRef.current = scroller.scrollTop;
    const onScroll = () => {
      const cur = scroller.scrollTop;
      if (cur <= 2) scrollDirRef.current = 'down';
      else if (cur > lastScrollTopRef.current + 2) scrollDirRef.current = 'down';
      else if (cur < lastScrollTopRef.current - 2) scrollDirRef.current = 'up';
      lastScrollTopRef.current = cur;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [scrollContainerRef]);

  useEffect(() => {
    scrollDirRef.current = 'down';
  }, [firstItemId]);

  useEffect(() => {
    const gridEl = gridRef.current;
    const scroller = scrollContainerRef?.current || null;
    if (!gridEl || typeof IntersectionObserver === 'undefined') return;

    const pendingBatch = [];
    let rafId = 0;

    const flush = () => {
      rafId = 0;
      if (pendingBatch.length === 0) return;
      const toAnimate = pendingBatch.splice(0, pendingBatch.length);
      animateScrollCards(toAnimate, scrollDirRef.current);
    };

    const revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target;
          if (entry.isIntersecting) {
            const cardId = el.getAttribute('data-card-id');
            if (cardId && revealedIdsRef.current.has(cardId)) {
              revealObserver.unobserve(el);
              continue;
            }
            if (el.dataset.gsapVisible !== '1') {
              el.dataset.gsapVisible = '1';
              if (cardId) revealedIdsRef.current.add(cardId);
              pendingBatch.push(el);
            }
            revealObserver.unobserve(el);
          }
        }
        if (pendingBatch.length > 0 && !rafId) {
          rafId = requestAnimationFrame(flush);
        }
      },
      { root: scroller, threshold: 0.03 }
    );
    revealObserverRef.current = revealObserver;

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      revealObserver.disconnect();
      revealObserverRef.current = null;
      gsap.killTweensOf(gridEl.querySelectorAll('.masonry-card'));
    };
  }, [scrollContainerRef]);

  useEffect(() => {
    const gridEl = gridRef.current;
    const revealObserver = revealObserverRef.current;
    if (!gridEl || !revealObserver) return;

    gridEl.querySelectorAll('.masonry-card').forEach((card) => {
      const cardId = card.getAttribute('data-card-id');
      if (cardId && revealedIdsRef.current.has(cardId)) {
        card.dataset.gsapVisible = '1';
        return;
      }
      if (!card.dataset.gsapObserved) {
        card.dataset.gsapObserved = '1';
        revealObserver.observe(card);
      }
    });
  }, [visibleChunks, items, colCount, scrollContainerRef]);

  return (
    <div ref={gridRef} className="flex w-full items-start gap-3.5">
      {columns.map((colChunks, colIdx) => (
        <div key={colIdx} className="flex min-w-0 flex-1 flex-col gap-3.5">
          {colChunks.map((chunkItems, chunkIdx) => {
            const chunkKey = `${colIdx}-${chunkIdx}`;
            const isNear = visibleChunks.has(chunkKey);
            return (
              <ColumnChunk
                key={chunkKey}
                chunkKey={chunkKey}
                items={chunkItems}
                registerChunk={registerChunk}
                chunkHeightsRef={chunkHeightsRef}
                isNearViewport={isNear}
                savedMediaSet={savedMediaSet}
                selectedIds={selectedIds}
                inCollectionView={inCollectionView}
                onSelect={onSelect}
                onToggleSelect={onToggleSelect}
                onCopyHex={onCopyHex}
                onContextMenu={onContextMenu}
                onQuickSave={onQuickSave}
                onQuickHoldAction={onQuickHoldAction}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
});

export default MasonryGrid;
