import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Link2, Upload, Loader2, Eye, Check, AlertCircle } from 'lucide-react';
import { animateModalIn, animateModalOut } from '../utils/motion';

export default function NewItemModal({
  defaultTab = 'link',
  collections = [],
  onClose,
  onIngestLink,
  onUploadFiles,
}) {
  const [tab, setTab] = useState(defaultTab);
  const [url, setUrl] = useState('');
  const [selectedCol, setSelectedCol] = useState(collections[0]?.id || '');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef(null);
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

  const handleInspectUrl = async () => {
    if (!url.trim() || previewing) return;
    setPreviewing(true);
    setPreviewError('');
    setPreview(null);
    try {
      const res = await fetch('/api/ingest-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPreviewError(data.error || `Failed to inspect URL (HTTP ${res.status})`);
      } else {
        setPreview(data.preview);
      }
    } catch {
      setPreviewError('Could not reach local backend');
    } finally {
      setPreviewing(false);
    }
  };

  const handleLinkSubmit = async (e) => {
    e.preventDefault();
    if (!url.trim() || loading) return;
    setLoading(true);
    setPreviewError('');
    try {
      await onIngestLink(url.trim(), selectedCol);
      onClose();
    } catch (err) {
      setPreviewError(err?.message || 'Failed to save link');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      ref={backdropRef}
      role="dialog"
      aria-modal="true"
      aria-label="Add new resource"
      onClick={handleRequestClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] overflow-hidden rounded-[14px] border border-white/[0.1] bg-[#1b1b1d] shadow-[0_24px_80px_rgba(0,0,0,0.75)]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTab('link')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium ${
                tab === 'link' ? 'bg-white/[0.12] text-white' : 'text-white/55 hover:text-white'
              }`}
            >
              <Link2 className="size-3.5" />
              Wrap Link
            </button>
            <button
              onClick={() => setTab('media')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium ${
                tab === 'media' ? 'bg-white/[0.12] text-white' : 'text-white/55 hover:text-white'
              }`}
            >
              <Upload className="size-3.5" />
              Import Media
            </button>
          </div>
          <button onClick={onClose} className="rounded p-1 text-white/45 hover:text-white">
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5">
          {tab === 'link' ? (
            <form onSubmit={handleLinkSubmit} className="space-y-3">
              <div className="text-[12px] text-white/60">
                Paste any image, SVG, video, X, YouTube, Dribbble, or UI library URL to preview &amp; save locally:
              </div>
              <div className="flex gap-2">
                <input
                  autoFocus
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setPreview(null);
                    setPreviewError('');
                  }}
                  placeholder="https://..."
                  className="flex-1 rounded-[9px] border border-white/[0.1] bg-[#141416] px-3 py-2 text-[13px] text-white placeholder-white/35 outline-none focus:border-[#2b7fff]"
                />
                <button
                  type="button"
                  onClick={handleInspectUrl}
                  disabled={previewing || !url.trim()}
                  className="flex shrink-0 items-center gap-1.5 rounded-[9px] border border-white/10 bg-white/[0.06] px-3 py-2 text-[12px] font-medium text-white/85 hover:bg-white/[0.12] disabled:opacity-50"
                >
                  {previewing ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />}
                  <span>Preview</span>
                </button>
              </div>

              {previewError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{previewError}</span>
                </div>
              )}

              {preview && (
                <div className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#141416] p-2.5">
                  {preview.mediaUrl && (
                    preview.mediaType === 'video' ? (
                      <video src={preview.mediaUrl} muted playsInline className="size-16 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <img src={preview.mediaUrl} alt={preview.title} className="size-16 shrink-0 rounded-lg object-cover" />
                    )
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-white">{preview.title}</div>
                    <div className="mt-0.5 line-clamp-2 text-[11px] text-white/55">{preview.description}</div>
                    <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-white/40">
                      <span>{preview.mediaType}</span>
                      {preview.category && <span>• {preview.category}</span>}
                    </div>
                  </div>
                </div>
              )}

              {collections.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-[12px] text-white/60">
                  <span>Collection:</span>
                  <select
                    value={selectedCol}
                    onChange={(e) => setSelectedCol(e.target.value)}
                    className="rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 text-[12px] text-white outline-none"
                  >
                    <option value="">Unsorted</option>
                    {collections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/[0.06]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || !url.trim()}
                  className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-50"
                >
                  {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                  {loading ? 'Saving...' : 'Save Resource'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3 text-center">
              <input
                ref={fileRef}
                type="file"
                multiple
                accept="image/*,video/*"
                className="hidden"
                onChange={async (e) => {
                  const files = e.target.files;
                  if (files?.length) {
                    setLoading(true);
                    setPreviewError('');
                    try {
                      await onUploadFiles(files, selectedCol);
                      onClose();
                    } catch (err) {
                      setPreviewError(err?.message || 'Failed to upload files');
                    } finally {
                      setLoading(false);
                      if (fileRef.current) fileRef.current.value = '';
                    }
                  }
                }}
              />
              {collections.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-left text-[12px] text-white/60">
                  <span>Collection:</span>
                  <select
                    value={selectedCol}
                    onChange={(e) => setSelectedCol(e.target.value)}
                    className="rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 text-[12px] text-white outline-none"
                  >
                    <option value="">Unsorted</option>
                    {collections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {previewError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-left text-[12px] text-red-300">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{previewError}</span>
                </div>
              )}
              <button
                disabled={loading}
                onClick={() => fileRef.current?.click()}
                className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#141416] py-10 text-white/70 transition-colors hover:border-white/30 hover:text-white disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="mb-2 size-7 animate-spin text-white/60" />
                ) : (
                  <Upload className="mb-2 size-7 text-white/50" />
                )}
                <span className="text-[13px] font-semibold">
                  {loading ? 'Uploading...' : 'Choose images or videos'}
                </span>
                <span className="mt-1 text-[11px] text-white/45">
                  Or press Ctrl+V / drag &amp; drop files anywhere
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
