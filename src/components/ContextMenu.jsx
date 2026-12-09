import React, { useEffect, useRef, useState } from 'react';
import {
  FolderPlus,
  Upload,
  Link2,
  ExternalLink,
  Sparkles,
  Trash2,
  Copy,
  ChevronRight,
  CheckSquare,
  EyeOff,
  FolderMinus,
  ArrowRightLeft,
} from 'lucide-react';
import { animateDropdownIn } from '../utils/motion';

export default function ContextMenu({
  menu,
  collections,
  activeCollectionId = '',
  selectedIds,
  onClose,
  onNewCollection,
  onUpload,
  onWrapLink,
  onSaveToCollection,
  onMoveToCollection,
  onRemoveFromCollection,
  onToggleSelect,
  onHideItems,
  onAnalyzeItem,
  onDeleteItem,
  onDeleteBulk,
  onCopyUrl,
}) {
  const menuRef = useRef(null);
  const [colMode, setColMode] = useState(activeCollectionId ? 'move' : 'add'); // 'add' | 'move'

  useEffect(() => {
    setColMode(activeCollectionId ? 'move' : 'add');
  }, [menu, activeCollectionId]);

  useEffect(() => {
    if (menu && menuRef.current) {
      animateDropdownIn(menuRef.current, { y: -5 });
    }
  }, [menu]);

  useEffect(() => {
    const close = () => onClose();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
    };
  }, [onClose]);

  if (!menu) return null;

  const targetItems =
    Array.isArray(menu.items) && menu.items.length > 0
      ? menu.items
      : menu.item
      ? [menu.item]
      : [];
  const isMulti = targetItems.length > 1;
  const primaryItem = menu.item || targetItems[0];
  const anyInCollection = targetItems.some(
    (it) => Boolean(it.collectionId) || (Array.isArray(it.collectionIds) && it.collectionIds.length > 0)
  );
  const allLibrary = targetItems.length > 0 && targetItems.every((it) => !it.isDiscover);
  const isPrimarySelected = primaryItem ? Boolean(selectedIds?.has(primaryItem.id)) : false;

  // Keep menu inside viewport
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - 255));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - 400));

  return (
    <div
      ref={menuRef}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left, top }}
      className="fixed z-[70] w-[244px] rounded-[11px] border border-white/[0.12] bg-[#1c1c1f] p-1.5 text-[12px] text-white/90 shadow-[0_16px_48px_rgba(0,0,0,0.8)]"
    >
      {menu.type === 'workspace' && (
        <>
          <button
            onClick={() => {
              onClose();
              onNewCollection();
            }}
            className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-white/[0.08]"
          >
            <FolderPlus className="size-3.5 text-[#fb923c]" />
            <span>New Collection</span>
          </button>
          <button
            onClick={() => {
              onClose();
              onUpload();
            }}
            className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-white/[0.08]"
          >
            <Upload className="size-3.5 text-[#4ade80]" />
            <span>Upload Files (Images/Video)</span>
          </button>
          <button
            onClick={() => {
              onClose();
              onWrapLink();
            }}
            className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-white/[0.08]"
          >
            <Link2 className="size-3.5 text-[#60a5fa]" />
            <span>Wrap Social / Web Link</span>
          </button>
        </>
      )}

      {menu.type === 'item' && primaryItem && (
        <>
          {isMulti && (
            <div className="mb-1 flex items-center justify-between rounded-[7px] bg-[#3b82f6]/15 px-2.5 py-1.5 text-[11px] font-semibold text-[#93c5fd]">
              <span>{targetItems.length} items selected</span>
            </div>
          )}

          {/* Add / Move Collection header with quick mode switch */}
          <div className="flex items-center justify-between px-2.5 py-1">
            <span className="text-[10px] font-semibold tracking-wider text-white/40 uppercase">
              {colMode === 'move' ? 'Move to Collection' : 'Add to Collection'}
            </span>
            {(activeCollectionId || anyInCollection) && (
              <button
                type="button"
                onClick={() => setColMode((m) => (m === 'move' ? 'add' : 'move'))}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-white/60 hover:bg-white/[0.08] hover:text-white"
                title={colMode === 'move' ? 'Switch to Add' : 'Switch to Move'}
              >
                <ArrowRightLeft className="size-2.5" />
                <span>{colMode === 'move' ? 'Add' : 'Move'}</span>
              </button>
            )}
          </div>

          <div className="max-h-[140px] overflow-y-auto">
            {collections.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  onClose();
                  if (colMode === 'move') {
                    onMoveToCollection?.(targetItems, c.id, activeCollectionId);
                  } else {
                    onSaveToCollection?.(isMulti ? targetItems : primaryItem, c.id);
                  }
                }}
                className="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
              >
                <span className="flex items-center gap-2 truncate">
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: c.color || '#f97316' }}
                  />
                  <span className="truncate">{c.name}</span>
                </span>
                <ChevronRight className="size-3 text-white/35" />
              </button>
            ))}
          </div>

          <button
            onClick={() => {
              onClose();
              onNewCollection(primaryItem);
            }}
            className="mt-0.5 flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[#fb923c] hover:bg-white/[0.08]"
          >
            <FolderPlus className="size-3.5" />
            <span>New Collection...</span>
          </button>

          {(activeCollectionId || (allLibrary && anyInCollection)) && (
            <button
              onClick={() => {
                onClose();
                onRemoveFromCollection?.(targetItems, activeCollectionId);
              }}
              className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-amber-300 hover:bg-amber-500/15"
            >
              <FolderMinus className="size-3.5" />
              <span>
                {activeCollectionId
                  ? `Remove from Collection${isMulti ? ` (${targetItems.length})` : ''}`
                  : `Clear Collections${isMulti ? ` (${targetItems.length})` : ''}`}
              </span>
            </button>
          )}

          <div className="my-1 border-t border-white/[0.07]" />

          {/* Multi-select toggle (Collections / Library only) */}
          {!primaryItem.isDiscover && (
            <button
              onClick={() => {
                onClose();
                onToggleSelect?.(primaryItem.id);
              }}
              className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
            >
              <CheckSquare className="size-3.5 text-[#60a5fa]" />
              <span>{isPrimarySelected ? 'Deselect Item' : 'Select Multiple...'}</span>
            </button>
          )}

          {/* Hide item(s) */}
          <button
            onClick={() => {
              onClose();
              onHideItems?.(targetItems);
            }}
            className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
          >
            <EyeOff className="size-3.5 text-white/60" />
            <span>{isMulti ? `Hide ${targetItems.length} Items` : 'Hide'}</span>
          </button>

          {!isMulti && primaryItem.sourceUrl && (
            <>
              <a
                href={primaryItem.sourceUrl}
                target="_blank"
                rel="noreferrer"
                onClick={onClose}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
              >
                <ExternalLink className="size-3.5 text-white/60" />
                <span>Open Original Source</span>
              </a>
              <button
                onClick={() => {
                  onClose();
                  onCopyUrl(primaryItem.sourceUrl);
                }}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
              >
                <Copy className="size-3.5 text-white/60" />
                <span>Copy Source URL</span>
              </button>
            </>
          )}

          {allLibrary && (
            <>
              {!isMulti && (
                <button
                  onClick={() => {
                    onClose();
                    onAnalyzeItem(primaryItem.id);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
                >
                  <Sparkles className="size-3.5 text-[#60a5fa]" />
                  <span>Analyze with Local AI</span>
                </button>
              )}
              <button
                onClick={() => {
                  onClose();
                  if (isMulti) onDeleteBulk?.(targetItems);
                  else onDeleteItem(primaryItem.id);
                }}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/15"
              >
                <Trash2 className="size-3.5" />
                <span>{isMulti ? `Delete ${targetItems.length} Items` : 'Delete'}</span>
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
