import React, { useEffect } from 'react';
import {
  FolderPlus,
  Upload,
  Link2,
  ExternalLink,
  Sparkles,
  Trash2,
  Copy,
  ChevronRight,
} from 'lucide-react';

export default function ContextMenu({
  menu,
  collections,
  onClose,
  onNewCollection,
  onUpload,
  onWrapLink,
  onSaveToCollection,
  onAnalyzeItem,
  onDeleteItem,
  onCopyUrl,
}) {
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

  // Keep menu inside viewport
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - 230));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - 320));

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left, top }}
      className="fixed z-[70] w-[220px] rounded-[11px] border border-white/[0.12] bg-[#1c1c1f] p-1.5 text-[12px] text-white/90 shadow-[0_16px_48px_rgba(0,0,0,0.8)]"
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

      {menu.type === 'item' && menu.item && (
        <>
          <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
            Save to Collection
          </div>
          <div className="max-h-[150px] overflow-y-auto">
            {collections.map((c) => (
              <button
                key={c.id}
                onClick={() => {
                  onClose();
                  onSaveToCollection(menu.item, c.id);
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
              onNewCollection(menu.item);
            }}
            className="mt-0.5 flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[#fb923c] hover:bg-white/[0.08]"
          >
            <FolderPlus className="size-3.5" />
            <span>New Collection...</span>
          </button>

          <div className="my-1 border-t border-white/[0.07]" />

          {menu.item.sourceUrl && (
            <>
              <a
                href={menu.item.sourceUrl}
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
                  onCopyUrl(menu.item.sourceUrl);
                }}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
              >
                <Copy className="size-3.5 text-white/60" />
                <span>Copy Source URL</span>
              </button>
            </>
          )}

          {!menu.item.isDiscover && (
            <>
              <button
                onClick={() => {
                  onClose();
                  onAnalyzeItem(menu.item.id);
                }}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left hover:bg-white/[0.08]"
              >
                <Sparkles className="size-3.5 text-[#60a5fa]" />
                <span>Analyze with Local AI</span>
              </button>
              <button
                onClick={() => {
                  onClose();
                  onDeleteItem(menu.item.id);
                }}
                className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-1.5 text-left text-red-400 hover:bg-red-500/15"
              >
                <Trash2 className="size-3.5" />
                <span>Delete</span>
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
