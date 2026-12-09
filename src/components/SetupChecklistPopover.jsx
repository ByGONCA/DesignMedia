import React, { useEffect, useRef, useCallback } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { gsap, animateModalOut } from '../utils/motion';

export default function SetupChecklistPopover({
  checklist,
  onClose,
  onAction,
  onToggleStepManual,
}) {
  const backdropRef = useRef(null);
  const popoverRef = useRef(null);
  const closingRef = useRef(false);
  const closingTlRef = useRef(null);

  const handleRequestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    closingTlRef.current = animateModalOut(backdropRef.current, popoverRef.current, onClose);
  }, [onClose]);

  useEffect(() => {
    closingRef.current = false;
    const popEl = popoverRef.current;
    if (popEl) {
      gsap.fromTo(
        popEl,
        { opacity: 0, y: 14, scale: 0.96, transformOrigin: 'bottom left' },
        { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: 'power3.out', overwrite: 'auto', clearProps: 'transform' }
      );
      const rows = popEl.querySelectorAll('[data-checklist-step]');
      if (rows.length > 0) {
        gsap.fromTo(
          rows,
          { opacity: 0, y: 6 },
          { opacity: 1, y: 0, duration: 0.2, stagger: 0.03, delay: 0.05, ease: 'power2.out', overwrite: 'auto', clearProps: 'transform' }
        );
      }
    }
    return () => {
      if (closingTlRef.current) closingTlRef.current.kill();
      if (popEl) gsap.killTweensOf(popEl);
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') handleRequestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleRequestClose]);

  const steps = checklist?.steps || [];
  const completedCount = checklist?.completedCount || 0;
  const totalCount = checklist?.totalCount || steps.length || 1;
  const ratio = Math.min(1, Math.max(0, completedCount / totalCount));

  // Circular progress ring geometry
  const radius = 10;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  return (
    <>
      <div ref={backdropRef} onClick={handleRequestClose} className="fixed inset-0 z-40" />

      <div
        ref={popoverRef}
        role="dialog"
        aria-label="Getting Started"
        className="fixed bottom-12 left-3 z-50 w-[264px] max-w-[calc(100vw-24px)] rounded-2xl border border-white/[0.09] bg-[#18181b] p-4 shadow-[0_20px_50px_rgba(0,0,0,0.75)]"
      >
        {/* Top Row: Circular Progress Ring + Collapse Chevron */}
        <div className="flex items-center justify-between">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            className="-rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="2.5"
            />
            <circle
              cx="12"
              cy="12"
              r={radius}
              fill="none"
              stroke="#3b82f6"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-300"
            />
          </svg>

          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="Close"
            className="rounded-lg p-1 text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <ChevronDown className="size-4" />
          </button>
        </div>

        {/* Title & Subtitle */}
        <div className="mt-3">
          <div className="text-[14px] font-semibold text-white">Getting Started</div>
          <div className="mt-0.5 text-[12px] text-white/45">
            {completedCount}/{totalCount} steps completed
          </div>
        </div>

        {/* Steps List */}
        <div className="mt-3 space-y-0.5">
          {steps.map((step) => (
            <div
              key={step.id}
              data-checklist-step
              onClick={() => {
                if (step.action) {
                  onAction?.(step.action);
                  handleRequestClose();
                } else if (step.id !== 'localhost') {
                  onToggleStepManual?.(step.id, !step.done);
                }
              }}
              className="group flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-white/[0.07]"
            >
              <button
                type="button"
                disabled={step.id === 'localhost'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleStepManual?.(step.id, !step.done);
                }}
                aria-label={step.done ? 'Mark incomplete' : 'Mark complete'}
                className={`flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  step.done
                    ? 'border-[#3b82f6] bg-[#3b82f6]/20 text-[#60a5fa]'
                    : 'border-white/20 bg-white/[0.03] text-transparent group-hover:border-white/35'
                }`}
              >
                <Check className="size-2.5" />
              </button>

              <span
                className={`truncate text-[12.5px] transition-colors ${
                  step.done
                    ? 'text-white/40 line-through'
                    : 'text-white/85 group-hover:text-white'
                }`}
              >
                {step.title}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
