import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, X, Send, ArrowUpRight } from 'lucide-react';
import { animateSlidePanelIn } from '../utils/motion';

export default function AskLibraryPanel({
  activeViewLabel,
  activeViewDotColor,
  items = [],
  onClose,
  onSelectItem,
}) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([]);
  const panelRef = useRef(null);

  useEffect(() => {
    animateSlidePanelIn(panelRef.current, 28);
  }, []);

  const handleSend = async (e) => {
    e.preventDefault();
    const text = query.trim();
    if (!text || loading) return;

    setQuery('');
    setMessages((prev) => [...prev, { role: 'user', text }]);
    setLoading(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: 'ai', text: data.error || `Request failed (HTTP ${res.status})`, source: 'error', matched: [] },
        ]);
        return;
      }
      const matched = Array.isArray(data.matchedIds)
        ? items.filter((it) => data.matchedIds.includes(it.id))
        : [];
      setMessages((prev) => [
        ...prev,
        { role: 'ai', text: data.answer || 'No response received.', source: data.source, matched },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: 'ai', text: 'Could not reach local AI engine.', source: 'error', matched: [] },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <aside ref={panelRef} className="flex h-full w-[310px] shrink-0 flex-col rounded-[10px] border border-white/[0.06] bg-[#19191b]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
          <Sparkles className="size-3.5 text-white/80" />
          <span>Ask your library</span>
        </div>
        <button
          onClick={onClose}
          className="rounded p-1 text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {/* Chat Area */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-2 text-[13px] font-semibold text-white">
              Local AI Library Assistant
            </div>
            <p className="max-w-[230px] text-[12px] leading-relaxed text-white/50">
              Ask anything about your saved medias, links, colors, or tags — runs 100% locally.
            </p>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`rounded-xl px-3 py-2.5 text-[12px] leading-relaxed ${
                m.role === 'user'
                  ? 'ml-6 bg-white/[0.1] text-white'
                  : 'mr-2 border border-white/[0.07] bg-[#141416] text-white/85'
              }`}
            >
              {m.source && (
                <div className="mb-1 font-mono text-[10px] text-white/40">{m.source}</div>
              )}
              <p>{m.text}</p>
              {m.matched?.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {m.matched.map((it) => (
                    <button
                      key={it.id}
                      onClick={() => onSelectItem(it)}
                      className="flex w-full items-center justify-between rounded-lg border border-white/[0.07] bg-white/[0.04] px-2.5 py-1.5 text-left text-[11px] text-white/85 hover:bg-white/[0.08]"
                    >
                      <span className="truncate">{it.title}</span>
                      <ArrowUpRight className="size-3 shrink-0 text-white/45" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Bottom Input */}
      <div className="border-t border-white/[0.06] p-3">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] text-white/55">
          <span
            className="size-2 rounded-full"
            style={{ backgroundColor: activeViewDotColor || '#a855f7' }}
          />
          <span>On: {activeViewLabel}</span>
        </div>
        <form onSubmit={handleSend} className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Ask anything about your library..."
            className="min-w-0 flex-1 rounded-[9px] border border-white/[0.08] bg-[#242427] px-3 py-2 text-[12px] text-white placeholder-white/40 outline-none focus:border-white/25"
          />
          <button
            type="submit"
            disabled={loading || !query.trim()}
            className="flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-white/[0.12] text-white transition-colors hover:bg-white/[0.2] disabled:opacity-40"
          >
            <Send className="size-3.5" />
          </button>
        </form>
      </div>
    </aside>
  );
}
