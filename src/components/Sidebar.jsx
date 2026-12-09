import React, { useState, memo } from 'react';
import {
  Globe,
  Bookmark,
  Layers,
  Wrench,
  Terminal,
  FileText,
  Image as ImageIcon,
  Settings,
  HelpCircle,
  PanelLeft,
  ChevronsUpDown,
  Plus,
  Check,
} from 'lucide-react';

const Sidebar = memo(function Sidebar({
  collapsed,
  onToggleCollapse,
  activeView,
  setActiveView,
  collections = [],
  myItemsCount = 0,
  sites = [],
  skillsCount = 0,
  mcpsCount = 0,
  promptsCount = 0,
  workspaceName = 'My Workspace',
  workspaces = ['My Workspace'],
  onSelectWorkspace,
  onCreateWorkspace,
  onOpenSettings,
  onOpenNew,
}) {
  const [wsOpen, setWsOpen] = useState(false);
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const navItems = [
    {
      id: 'discover',
      label: 'Discover',
      icon: Globe,
      activeBg: 'bg-[#361b1e]',
      activeText: 'text-[#f87171]',
      iconColor: 'text-[#ef4444]',
    },
    {
      id: 'library',
      label: 'My Library',
      icon: ImageIcon,
      count: myItemsCount,
      activeBg: 'bg-[#142d26]',
      activeText: 'text-[#34d399]',
      iconColor: 'text-[#10b981]',
    },
    {
      id: 'collections',
      label: 'Collections',
      icon: Bookmark,
      count: collections.length,
      activeBg: 'bg-[#332113]',
      activeText: 'text-[#fb923c]',
      iconColor: 'text-[#f97316]',
    },
    {
      id: 'sites',
      label: 'Sites',
      icon: Layers,
      count: sites.length,
      activeBg: 'bg-[#15263c]',
      activeText: 'text-[#60a5fa]',
      iconColor: 'text-[#3b82f6]',
    },
    {
      id: 'skills',
      label: 'Skills',
      icon: Wrench,
      count: skillsCount,
      activeBg: 'bg-[#163024]',
      activeText: 'text-[#4ade80]',
      iconColor: 'text-[#22c55e]',
    },
    {
      id: 'mcps',
      label: 'MCPs',
      icon: Terminal,
      count: mcpsCount,
      activeBg: 'bg-[#2d1836]',
      activeText: 'text-[#c084fc]',
      iconColor: 'text-[#a855f7]',
    },
    {
      id: 'prompts',
      label: 'Prompts',
      icon: FileText,
      count: promptsCount,
      activeBg: 'bg-[#332b12]',
      activeText: 'text-[#facc15]',
      iconColor: 'text-[#eab308]',
    },
  ];

  if (collapsed) {
    return (
      <aside className="flex h-full w-[52px] shrink-0 flex-col items-center bg-[#141414] py-2 select-none">
        <button
          onClick={onToggleCollapse}
          className="mb-3 rounded-lg p-2 text-white/55 hover:bg-white/[0.06] hover:text-white"
          title="Expand sidebar"
        >
          <PanelLeft className="size-4" />
        </button>
        <div className="flex flex-1 flex-col gap-1">
          {navItems.map((nav) => {
            const Icon = nav.icon;
            const active = activeView === nav.id;
            return (
              <button
                key={nav.id}
                onClick={() => setActiveView(nav.id)}
                title={nav.label}
                className={`rounded-lg p-2 transition-colors ${
                  active ? `${nav.activeBg} ${nav.activeText}` : 'text-white/55 hover:bg-white/[0.06]'
                }`}
              >
                <Icon className="size-4" />
              </button>
            );
          })}
        </div>
        <button
          onClick={onOpenNew}
          title="Upload / Wrap Link (N)"
          className="rounded-lg bg-white/[0.08] p-2 text-white hover:bg-white/[0.14]"
        >
          <Plus className="size-4" />
        </button>
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-[216px] shrink-0 flex-col bg-[#141414] px-2.5 pb-2.5 select-none">
      {/* Top sidebar toggle */}
      <div className="mb-2 flex items-center justify-end px-1">
        <button
          onClick={onToggleCollapse}
          className="rounded-md p-1 text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white"
          title="Collapse sidebar"
        >
          <PanelLeft className="size-4" />
        </button>
      </div>

      {/* Full-width Workspace Switcher */}
      <div className="relative mb-3 px-0.5">
        <button
          onClick={() => setWsOpen((v) => !v)}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
        >
          <div className="flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-[#c94a4a] text-[11px] font-bold text-white uppercase">
            {(workspaceName || 'M')[0]}
          </div>
          <span className="truncate text-[13px] font-semibold text-white/90">
            {workspaceName || 'My Workspace'}
          </span>
          <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-white/40" />
        </button>

        {wsOpen && (
          <div className="absolute right-0 left-0 z-40 mt-1 rounded-xl border border-white/[0.1] bg-[#1c1c1f] p-1.5 shadow-xl">
            <div className="mb-1 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
              Workspaces
            </div>
            {workspaces.map((ws) => (
              <button
                key={ws}
                onClick={() => {
                  onSelectWorkspace?.(ws);
                  setWsOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[12px] text-white/85 hover:bg-white/[0.08]"
              >
                <span className="flex items-center gap-2 truncate">
                  <span className="flex size-4 shrink-0 items-center justify-center rounded bg-[#c94a4a] text-[9px] font-bold text-white uppercase">
                    {ws[0]}
                  </span>
                  <span className="truncate">{ws}</span>
                </span>
                {ws === workspaceName && <Check className="size-3 text-[#4ade80]" />}
              </button>
            ))}

            {creatingWs ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newWsName.trim()) return;
                  onCreateWorkspace?.(newWsName.trim());
                  setNewWsName('');
                  setCreatingWs(false);
                  setWsOpen(false);
                }}
                className="mt-1 flex gap-1 px-1"
              >
                <input
                  autoFocus
                  value={newWsName}
                  onChange={(e) => setNewWsName(e.target.value)}
                  placeholder="Workspace name..."
                  className="min-w-0 flex-1 rounded-md border border-white/15 bg-[#141416] px-2 py-1 text-[11px] text-white outline-none"
                />
              </form>
            ) : (
              <button
                onClick={() => setCreatingWs(true)}
                className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-white/[0.07] px-2 pt-2 pb-1 text-[12px] text-white/65 hover:text-white"
              >
                <Plus className="size-3.5" />
                <span>New Workspace</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Primary Nav: Discover + Collections */}
      <nav className="space-y-0.5">
        {navItems.map((nav) => {
          const Icon = nav.icon;
          const active = activeView === nav.id;
          return (
            <button
              key={nav.id}
              onClick={() => setActiveView(nav.id)}
              className={`flex w-full items-center justify-between rounded-[8px] px-2.5 py-[7px] text-[13px] font-medium transition-colors ${
                active
                  ? `${nav.activeBg} ${nav.activeText}`
                  : 'text-white/75 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={`size-4 ${active ? nav.iconColor : 'text-white/50'}`} />
                <span>{nav.label}</span>
              </span>
              {typeof nav.count === 'number' && (
                <span className={`text-[12px] ${active ? nav.activeText : 'text-white/45'}`}>
                  {nav.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Quick Collections list under sidebar */}
      {collections.length > 0 && (
        <div className="mt-4 space-y-0.5 overflow-y-auto pr-1">
          <div className="mb-1 px-2.5 text-[10px] font-semibold tracking-wider text-white/35 uppercase">
            Your Collections
          </div>
          {collections.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveView('collections', c.id)}
              className="flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[12px] text-white/65 transition-colors hover:bg-white/[0.05] hover:text-white"
            >
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: c.color || '#f97316' }}
              />
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex-1" />

      {/* Bottom Settings & Local AI Card */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1.5">
          <button
            onClick={onOpenSettings}
            className="flex items-center gap-2.5 py-1 text-[13px] font-medium text-white/70 hover:text-white"
          >
            <Settings className="size-4 text-white/50" />
            <span>Settings</span>
          </button>
          <button
            onClick={onOpenSettings}
            className="rounded p-1 text-white/40 hover:text-white"
            title="Settings & MCP"
          >
            <HelpCircle className="size-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
});

export default Sidebar;
