import React from 'react';
import { Minus, Square, X } from 'lucide-react';

export default function TitleBar() {
  const isDesktop = Boolean(window.designmediaDesktop?.isDesktop);

  return (
    <div className="app-drag flex h-[34px] w-full shrink-0 items-center justify-between bg-[#141414] px-3 select-none">
      <div className="flex items-center gap-2 text-[12px] font-semibold text-white/85">
        <img src="/icon.png" alt="Design Media" className="size-4 rounded-[4px]" />
        <span>Design Media</span>
      </div>

      {isDesktop && (
        <div className="app-no-drag flex items-center gap-0.5">
          <button
            onClick={() => window.designmediaDesktop.minimize()}
            className="flex h-7 w-9 items-center justify-center rounded text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
            title="Minimize"
          >
            <Minus className="size-3.5" />
          </button>
          <button
            onClick={() => window.designmediaDesktop.maximize()}
            className="flex h-7 w-9 items-center justify-center rounded text-white/60 transition-colors hover:bg-white/[0.08] hover:text-white"
            title="Maximize"
          >
            <Square className="size-3" />
          </button>
          <button
            onClick={() => window.designmediaDesktop.close()}
            className="flex h-7 w-9 items-center justify-center rounded text-white/60 transition-colors hover:bg-red-500/80 hover:text-white"
            title="Close"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
