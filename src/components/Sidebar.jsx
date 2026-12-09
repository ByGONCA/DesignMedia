import React, { useState, useRef, useEffect, memo } from 'react';
import {
  Globe,
  Bookmark,
  Layers,
  Image as ImageIcon,
  Settings,
  HelpCircle,
  PanelLeft,
  ChevronsUpDown,
  ChevronRight,
  Plus,
  Check,
  X,
  Inbox,
  Briefcase,
  Sparkles,
} from 'lucide-react';
import { animateSidebar, animateDropdownIn, gsap } from '../utils/motion';

const Sidebar = memo(function Sidebar({
  collapsed,
  onToggleCollapse,
  activeView,
  activeCollectionId = '',
  setActiveView,
  collections = [],
  myItemsCount = 0,
  sites = [],
  skillsCount = 0,
  mcpsCount = 0,
  promptsCount = 0,
  projectsCount = 0,
  xBookmarksReviewCount = 0,
  setupRemainingCount = 0,
  setupDismissed = false,
  workspaceName = 'My Workspace',
  workspaces = ['My Workspace'],
  onSelectWorkspace,
  onCreateWorkspace,
  onOpenSettings,
  onToggleChecklist,
  onOpenNew,
}) {
  const [wsOpen, setWsOpen] = useState(false);
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [collectionsExpanded, setCollectionsExpanded] = useState(false);

  const asideRef = useRef(null);
  const wsContainerRef = useRef(null);
  const wsMenuRef = useRef(null);
  const colListRef = useRef(null);
  const colArrowRef = useRef(null);
  const isFirstMount = useRef(true);
  const isFirstColMount = useRef(true);

  useEffect(() => {
    animateSidebar(asideRef.current, '.sidebar-label', collapsed, isFirstMount.current);
    isFirstMount.current = false;
    if (collapsed) {
      setWsOpen(false);
      setCreatingWs(false);
      setNewWsName('');
    }
  }, [collapsed]);

  useEffect(() => {
    const el = asideRef.current;
    const colEl = colListRef.current;
    const arrowEl = colArrowRef.current;
    return () => {
      if (el) gsap.killTweensOf(el);
      if (colEl) gsap.killTweensOf(colEl);
      if (arrowEl) gsap.killTweensOf(arrowEl);
    };
  }, []);

  // Animate Workspace Switcher dropdown + click-outside / Escape close
  useEffect(() => {
    if (!wsOpen) {
      setCreatingWs(false);
      setNewWsName('');
      return;
    }
    if (wsMenuRef.current) {
      animateDropdownIn(wsMenuRef.current, { y: -6 });
    }
    const handlePointerDown = (e) => {
      if (wsContainerRef.current && !wsContainerRef.current.contains(e.target)) {
        setWsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (creatingWs) {
          setCreatingWs(false);
          setNewWsName('');
        } else {
          setWsOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [wsOpen, creatingWs]);

  // Animate Your Collections expand / collapse + chevron rotation with GSAP
  useEffect(() => {
    const listEl = colListRef.current;
    const arrowEl = colArrowRef.current;
    if (!listEl || !arrowEl) return;

    if (isFirstColMount.current) {
      isFirstColMount.current = false;
      gsap.set(listEl, {
        height: collectionsExpanded ? 'auto' : 0,
        opacity: collectionsExpanded ? 1 : 0,
        display: collectionsExpanded ? 'block' : 'none',
      });
      gsap.set(arrowEl, { rotation: collectionsExpanded ? 90 : 0 });
      return;
    }

    gsap.killTweensOf(listEl);
    gsap.killTweensOf(arrowEl);

    gsap.to(arrowEl, {
      rotation: collectionsExpanded ? 90 : 0,
      duration: 0.22,
      ease: 'power2.out',
      overwrite: 'auto',
    });

    if (collectionsExpanded) {
      gsap.set(listEl, { display: 'block', overflow: 'hidden' });
      const targetHeight = listEl.scrollHeight || 'auto';
      gsap.fromTo(
        listEl,
        { height: 0, opacity: 0 },
        {
          height: targetHeight,
          opacity: 1,
          duration: 0.26,
          ease: 'power3.out',
          overwrite: 'auto',
          onComplete: () => {
            gsap.set(listEl, { height: 'auto', overflow: 'visible' });
          },
        }
      );
      const items = listEl.querySelectorAll('[data-sidebar-col-item]');
      if (items.length > 0) {
        gsap.fromTo(
          items,
          { opacity: 0, y: -4 },
          {
            opacity: 1,
            y: 0,
            duration: 0.2,
            stagger: 0.02,
            delay: 0.03,
            ease: 'power2.out',
            overwrite: 'auto',
            clearProps: 'transform',
          }
        );
      }
    } else {
      gsap.set(listEl, { overflow: 'hidden' });
      gsap.to(listEl, {
        height: 0,
        opacity: 0,
        duration: 0.2,
        ease: 'power2.inOut',
        overwrite: 'auto',
        onComplete: () => {
          gsap.set(listEl, { display: 'none' });
        },
      });
    }
  }, [collectionsExpanded, collections.length]);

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
      id: 'projects',
      label: 'Projects',
      icon: Briefcase,
      count: projectsCount,
      activeBg: 'bg-[#36192c]',
      activeText: 'text-[#f472b6]',
      iconColor: 'text-[#ec4899]',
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
      id: 'aitools',
      label: 'AI Tools',
      icon: Sparkles,
      count: skillsCount + mcpsCount + promptsCount,
      activeBg: 'bg-[#251b38]',
      activeText: 'text-[#c084fc]',
      iconColor: 'text-[#a855f7]',
    },
  ];

  const handleSubmitNewWorkspace = (e) => {
    e.preventDefault();
    const trimmed = newWsName.trim();
    if (!trimmed) return;
    onCreateWorkspace?.(trimmed);
    setNewWsName('');
    setCreatingWs(false);
    setWsOpen(false);
  };

  return (
    <aside
      ref={asideRef}
      data-sidebar-root="true"
      className={`flex h-full shrink-0 flex-col overflow-hidden bg-[#141414] pb-2.5 select-none ${
        collapsed ? 'items-center px-1.5 py-2' : 'px-2.5'
      }`}
    >
      {/* Top sidebar toggle */}
      <div className={`mb-2 flex w-full items-center ${collapsed ? 'justify-center' : 'justify-end px-1'}`}>
        <button
          data-sidebar-toggle="true"
          onClick={onToggleCollapse}
          className="rounded-md p-1.5 text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <PanelLeft className="size-4" />
        </button>
      </div>

      {/* Full-width Workspace Switcher (expanded) */}
      {!collapsed && (
        <div ref={wsContainerRef} className="sidebar-label relative mb-3 w-full px-0.5">
          <button
            type="button"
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
            <div
              ref={wsMenuRef}
              className="absolute right-0 left-0 z-40 mt-1 rounded-xl border border-white/[0.1] bg-[#1c1c1f] p-1.5 shadow-xl"
            >
              <div className="mb-1 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-white/40 uppercase">
                Workspaces
              </div>
              <div className="max-h-48 space-y-0.5 overflow-y-auto">
                {workspaces.map((ws) => (
                  <button
                    key={ws}
                    type="button"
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
                    {ws === workspaceName && <Check className="size-3 shrink-0 text-[#4ade80]" />}
                  </button>
                ))}
              </div>

              {creatingWs ? (
                <form
                  onSubmit={handleSubmitNewWorkspace}
                  className="mt-1.5 flex items-center gap-1 border-t border-white/[0.07] pt-1.5"
                >
                  <input
                    autoFocus
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    placeholder="Workspace name..."
                    className="min-w-0 flex-1 rounded-md border border-white/15 bg-[#141416] px-2 py-1 text-[11.5px] text-white placeholder:text-white/30 outline-none focus:border-white/35"
                  />
                  <button
                    type="submit"
                    disabled={!newWsName.trim()}
                    title="Create workspace"
                    className="rounded-md bg-emerald-500/20 p-1 text-emerald-400 transition-colors hover:bg-emerald-500/30 disabled:opacity-35"
                  >
                    <Check className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingWs(false);
                      setNewWsName('');
                    }}
                    title="Cancel"
                    className="rounded-md p-1 text-white/45 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setCreatingWs(true)}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-white/[0.07] px-2 pt-2 pb-1 text-[12px] text-white/65 transition-colors hover:text-white"
                >
                  <Plus className="size-3.5" />
                  <span>New Workspace</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Primary Nav */}
      <nav className={`w-full ${collapsed ? 'flex flex-col items-center gap-1' : 'space-y-0.5'}`}>
        {navItems.map((nav) => {
          const Icon = nav.icon;
          const active = activeView === nav.id;
          return (
            <button
              key={nav.id}
              onClick={() => setActiveView(nav.id)}
              title={collapsed ? nav.label : undefined}
              className={`flex items-center rounded-[8px] font-medium transition-colors ${
                collapsed
                  ? 'justify-center p-2'
                  : 'w-full justify-between px-2.5 py-[7px] text-[13px]'
              } ${
                active
                  ? `${nav.activeBg} ${nav.activeText}`
                  : 'text-white/75 hover:bg-white/[0.05] hover:text-white'
              }`}
            >
              <span className={`flex items-center overflow-hidden ${collapsed ? 'gap-0' : 'gap-2.5'}`}>
                <Icon className={`size-4 shrink-0 ${active ? nav.iconColor : 'text-white/50'}`} />
                <span className={`sidebar-label truncate whitespace-nowrap overflow-hidden ${collapsed ? 'w-0 opacity-0' : ''}`}>
                  {nav.label}
                </span>
              </span>
              {typeof nav.count === 'number' && (
                <span className={`sidebar-label overflow-hidden text-[12px] ${collapsed ? 'w-0 opacity-0' : ''} ${active ? nav.activeText : 'text-white/45'}`}>
                  {nav.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Collapsible Your Collections list under sidebar (text-only hover, arrow on right, GSAP animated) */}
      {!collapsed && collections.length > 0 && (
        <div className="sidebar-label mt-4 flex min-h-0 w-full flex-col">
          <button
            type="button"
            onClick={() => setCollectionsExpanded((v) => !v)}
            aria-expanded={collectionsExpanded}
            className={`group flex w-full items-center justify-between px-2.5 py-1 text-left text-[10px] font-semibold tracking-wider uppercase transition-colors ${
              collectionsExpanded
                ? 'text-white/85 hover:text-white'
                : 'text-white/40 hover:text-white/90'
            }`}
          >
            <span>Your Collections</span>
            <span ref={colArrowRef} className="inline-flex shrink-0 items-center justify-center">
              <ChevronRight className="size-3.5" />
            </span>
          </button>

          <div
            ref={colListRef}
            className="mt-1 space-y-0.5 overflow-y-auto pr-1"
            style={{ display: 'none', height: 0, opacity: 0 }}
          >
            {collections.map((c) => {
              const isColActive = activeView === 'collections' && activeCollectionId === c.id;
              return (
                <button
                  key={c.id}
                  data-sidebar-col-item
                  onClick={() => setActiveView('collections', c.id)}
                  className={`flex w-full items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                    isColActive
                      ? 'bg-white/[0.08] font-medium text-white'
                      : 'text-white/65 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  {c.isSmart ? (
                    <Sparkles className="size-2.5 shrink-0 text-purple-400" />
                  ) : c.icon === 'image' ? (
                    <ImageIcon className="size-3 shrink-0 text-[#f97316]" />
                  ) : (
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: c.color || '#f97316' }}
                    />
                  )}
                  <span className="truncate">{c.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex-1" />

      {/* Bottom Settings / Quick Add */}
      {collapsed ? (
        <div className="flex flex-col items-center gap-1.5">
          <button
            onClick={onToggleChecklist}
            title={
              setupRemainingCount > 0
                ? `Setup Checklist (${setupRemainingCount} left)`
                : 'Setup Checklist & Help'
            }
            className="relative rounded-lg p-2 text-white/55 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <HelpCircle className="size-4" />
            {setupRemainingCount > 0 && !setupDismissed && (
              <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-amber-400 ring-2 ring-[#141414]" />
            )}
          </button>
          <button
            onClick={onOpenNew}
            title="Upload / Wrap Link (N)"
            className="rounded-lg bg-white/[0.08] p-2 text-white transition-colors hover:bg-white/[0.14]"
          >
            <Plus className="size-4" />
          </button>
        </div>
      ) : (
        <div className="sidebar-label w-full space-y-2.5">
          <div className="flex items-center justify-between px-1.5">
            <button
              onClick={onOpenSettings}
              className="flex items-center gap-2.5 py-1 text-[13px] font-medium text-white/70 hover:text-white"
            >
              <Settings className="size-4 text-white/50" />
              <span>Settings</span>
            </button>
            <button
              onClick={onToggleChecklist}
              className="relative rounded-md p-1.5 text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white"
              title={
                setupRemainingCount > 0
                  ? `Setup Checklist (${setupRemainingCount} remaining)`
                  : 'Setup Checklist & Help'
              }
            >
              <HelpCircle className="size-4" />
              {setupRemainingCount > 0 && !setupDismissed && (
                <span className="absolute top-1 right-1 size-2 rounded-full bg-amber-400 ring-2 ring-[#141414]" />
              )}
            </button>
          </div>
        </div>
      )}
    </aside>
  );
});

export default Sidebar;
