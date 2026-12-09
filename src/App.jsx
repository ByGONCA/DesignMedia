import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Globe,
  Bookmark,
  Layers,
  Search,
  Palette,
  PanelRight,
  MoreHorizontal,
  Plus,
  ChevronDown,
  Upload,
  Trash2,
  RefreshCw,
  ExternalLink,
  Wrench,
  Terminal,
  FileText,
  Image as ImageIcon,
  Copy,
  Check,
  Inbox,
  Briefcase,
  Sparkles,
} from 'lucide-react';
import TitleBar from './components/TitleBar';
import Sidebar from './components/Sidebar';
import MasonryGrid from './components/MasonryGrid';
import InspectorModal from './components/InspectorModal';
import CommandSearchModal from './components/CommandSearchModal';
import AskLibraryPanel from './components/AskLibraryPanel';
import SettingsModal from './components/SettingsModal';
import NewItemModal from './components/NewItemModal';
import ContextMenu from './components/ContextMenu';
import FilterModal from './components/FilterModal';
import XBookmarksView from './components/XBookmarksView';
import ProjectsView from './components/ProjectsView';
import AiToolsView from './components/AiToolsView';
import SetupChecklistPopover from './components/SetupChecklistPopover';
import { extractPaletteFromSource } from './utils/colors';
import { canonicalizeDesignType, inferItemProperties, matchesSmartRules } from './utils/schema';
import { animateDropdownIn, animateSlidePanelIn, animateToastIn, animateViewEnter } from './utils/motion';

const DISCOVER_CATEGORIES = [
  'All',
  'Landing page',
  'UI component',
  'Branding',
  'Mobile app',
  'SaaS',
  'Launch video',
  'Illustration',
  'Icon',
];

const VIEW_META = {
  discover: { label: 'Discover', icon: Globe, color: '#ef4444' },
  library: { label: 'My Library', icon: ImageIcon, color: '#10b981' },
  collections: { label: 'Collections', icon: Bookmark, color: '#f97316' },
  projects: { label: 'Projects', icon: Briefcase, color: '#ec4899' },
  xbookmarks: { label: 'X Bookmarks', icon: Inbox, color: '#0ea5e9' },
  sites: { label: 'Sites', icon: Layers, color: '#3b82f6' },
  aitools: { label: 'AI Tools', icon: Sparkles, color: '#a855f7' },
};

function CollectionCover({ colItems }) {
  const thumbs = colItems.filter((it) => it.mediaUrl && it.mediaType !== 'video').slice(0, 4);
  if (thumbs.length === 0) {
    return (
      <div className="flex h-[155px] w-full items-center justify-center rounded-[10px] bg-[#17171a] text-white/25">
        <Bookmark className="size-8" />
      </div>
    );
  }
  if (thumbs.length === 1) {
    return (
      <div className="h-[155px] w-full overflow-hidden rounded-[10px] bg-[#17171a]">
        <img
          src={thumbs[0].mediaUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      </div>
    );
  }
  // Spotify-style 2x2 collage
  return (
    <div className="grid h-[155px] w-full grid-cols-2 grid-rows-2 gap-0.5 overflow-hidden rounded-[10px] bg-[#141416]">
      {[0, 1, 2, 3].map((idx) => {
        const img = thumbs[idx];
        return img ? (
          <img
            key={img.id}
            src={img.mediaUrl}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        ) : (
          <div key={idx} className="bg-[#1b1b1f]" />
        );
      })}
    </div>
  );
}

export default function App() {
  const [items, setItems] = useState([]);
  const [discoverItems, setDiscoverItems] = useState([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverProgress, setDiscoverProgress] = useState(null);
  const [crawlCoverage, setCrawlCoverage] = useState({});
  const [resumingCrawl, setResumingCrawl] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [collections, setCollections] = useState([]);
  const [sites, setSites] = useState([]);
  const [skills, setSkills] = useState([]);
  const [mcps, setMcps] = useState([]);
  const [prompts, setPrompts] = useState([]);
  const [projects, setProjects] = useState([]);
  const [xBookmarksReviewCount, setXBookmarksReviewCount] = useState(0);
  const [creatingPrompt, setCreatingPrompt] = useState(false);
  const [newPromptTitle, setNewPromptTitle] = useState('');
  const [newPromptCategory, setNewPromptCategory] = useState('UI component');
  const [newPromptContent, setNewPromptContent] = useState('');
  const [copiedPromptId, setCopiedPromptId] = useState('');
  const [mcpInfo, setMcpInfo] = useState({ configJson: '', mcpPath: '' });
  const [activeSiteFilter, setActiveSiteFilter] = useState('');
  const [creatingSite, setCreatingSite] = useState(false);
  const [newSiteUrl, setNewSiteUrl] = useState('');
  const [newSiteName, setNewSiteName] = useState('');
  const [skillUrlInput, setSkillUrlInput] = useState('');
  const [creatingSkill, setCreatingSkill] = useState(false);
  const [selectedSkill, setSelectedSkill] = useState(null);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillDesc, setNewSkillDesc] = useState('');
  const [newSkillBody, setNewSkillBody] = useState('');
  const [creatingMcp, setCreatingMcp] = useState(false);
  const [newMcpName, setNewMcpName] = useState('');
  const [newMcpUrl, setNewMcpUrl] = useState('');
  const [newMcpDesc, setNewMcpDesc] = useState('');
  const [copiedMcpId, setCopiedMcpId] = useState('');
  const [settings, setSettings] = useState({});
  const [aiStatus, setAiStatus] = useState({ connected: false, models: [] });

  const [activeView, setActiveView] = useState('discover');
  const [librarySubTab, setLibrarySubTab] = useState('all'); // all | xbookmarks
  const [aiToolsTab, setAiToolsTab] = useState('all');
  const [activeCategory, setActiveCategory] = useState('All');
  const [activeCollectionId, setActiveCollectionId] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showAskPanel, setShowAskPanel] = useState(false);
  const [cardDensity, setCardDensity] = useState(4);
  const [sortOrder, setSortOrder] = useState('latest'); // latest | oldest | az | za | most
  const [mediaFilter, setMediaFilter] = useState('all'); // all | images | videos | favorites
  const [openDropdown, setOpenDropdown] = useState(null); // null | 'sort' | 'filter' | 'density'
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [filterCategories, setFilterCategories] = useState([]);
  const [filterSections, setFilterSections] = useState([]);
  const [filterStyles, setFilterStyles] = useState([]);
  const [filterMotions, setFilterMotions] = useState([]);
  const [filterMediaTypes, setFilterMediaTypes] = useState([]);
  const [filterSources, setFilterSources] = useState([]);
  const [filterTags, setFilterTags] = useState([]);

  const [selectedItem, setSelectedItem] = useState(null);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState('ai');
  const [xBookmarksInitialTab, setXBookmarksInitialTab] = useState('review');
  const [showSetupChecklist, setShowSetupChecklist] = useState(false);
  const [setupChecklist, setSetupChecklist] = useState(null);
  const [newModalTab, setNewModalTab] = useState(null); // null | 'media' | 'link'
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [renamingColId, setRenamingColId] = useState('');
  const [renamingColName, setRenamingColName] = useState('');
  const [pendingSaveItem, setPendingSaveItem] = useState(null);
  const [newColName, setNewColName] = useState('');
  const [lastCollectionId, setLastCollectionId] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [contextMenu, setContextMenu] = useState(null);

  const [isDragging, setIsDragging] = useState(false);
  const [toast, setToast] = useState(null);
  const [visibleCount, setVisibleCount] = useState(48);

  const dragCounter = useRef(0);
  const loadMoreRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const filterDropdownRef = useRef(null);
  const sortDropdownRef = useRef(null);
  const catSidebarRef = useRef(null);
  const toastRef = useRef(null);
  const toastTimerRef = useRef(null);
  const discoverPollRef = useRef(null);
  const copiedMcpTimerRef = useRef(null);
  const copiedPromptTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (discoverPollRef.current) clearInterval(discoverPollRef.current);
      if (copiedMcpTimerRef.current) clearTimeout(copiedMcpTimerRef.current);
      if (copiedPromptTimerRef.current) clearTimeout(copiedPromptTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (openDropdown === 'filter' && filterDropdownRef.current) {
      animateDropdownIn(filterDropdownRef.current);
    } else if (openDropdown === 'sort' && sortDropdownRef.current) {
      animateDropdownIn(sortDropdownRef.current);
    }
  }, [openDropdown]);

  useEffect(() => {
    if (toast && toastRef.current) {
      animateToastIn(toastRef.current);
    }
  }, [toast]);

  useEffect(() => {
    if (activeView === 'discover' && catSidebarRef.current) {
      animateSlidePanelIn(catSidebarRef.current, -16);
    }
  }, [activeView]);

  useEffect(() => {
    if (!initialLoading && scrollContainerRef.current) {
      animateViewEnter(scrollContainerRef.current);
    }
  }, [activeView, activeCategory, activeCollectionId, activeSiteFilter, initialLoading]);

  const activeWorkspace = settings?.workspaceName || 'My Workspace';

  const workspaceItems = useMemo(
    () => items.filter((it) => (it.workspace || 'My Workspace') === activeWorkspace),
    [items, activeWorkspace]
  );

  const workspaceCollections = useMemo(
    () => collections.filter((c) => (c.workspace || 'My Workspace') === activeWorkspace),
    [collections, activeWorkspace]
  );

  const workspacePrompts = useMemo(
    () => prompts.filter((p) => (p.workspace || 'My Workspace') === activeWorkspace),
    [prompts, activeWorkspace]
  );

  const workspaceProjects = useMemo(
    () => projects.filter((p) => (p.workspace || 'My Workspace') === activeWorkspace),
    [projects, activeWorkspace]
  );

  const showToast = useCallback((msg) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const loadSetupChecklist = useCallback(async () => {
    try {
      const res = await fetch('/api/setup/checklist');
      if (res.ok) setSetupChecklist(await res.json());
    } catch {
      // ignore
    }
  }, []);

  const loadVault = useCallback(async () => {
    try {
      const [vaultRes, healthRes, skillsRes, mcpRes, checklistRes] = await Promise.all([
        fetch('/api/vault'),
        fetch('/api/health'),
        fetch('/api/skills'),
        fetch('/api/mcp/info'),
        fetch('/api/setup/checklist'),
      ]);
      if (vaultRes.ok) {
        const data = await vaultRes.json();
        setItems(data.items || []);
        setCollections(data.collections || []);
        setSites(data.sites || []);
        setMcps(data.mcps || []);
        setPrompts(data.prompts || []);
        setProjects(data.projects || []);
        setXBookmarksReviewCount(
          (data.xBookmarks?.inbox || []).filter((it) => it.bucket !== 'filtered').length
        );
        setSettings(data.settings || {});
        if (data.settings?.cardDensity) setCardDensity(data.settings.cardDensity);
      }
      if (healthRes.ok) {
        const health = await healthRes.json();
        setAiStatus(health.ai || { connected: false, models: [] });
      }
      if (skillsRes.ok) {
        const sd = await skillsRes.json();
        setSkills(sd.skills || []);
      }
      if (mcpRes.ok) {
        setMcpInfo(await mcpRes.json());
      }
      if (checklistRes.ok) {
        setSetupChecklist(await checklistRes.json());
      }
    } catch {
      showToast('Local backend unavailable');
    }
  }, [showToast]);

  const loadCoverage = useCallback(async () => {
    try {
      const res = await fetch('/api/discover/coverage');
      if (res.ok) {
        const data = await res.json();
        setCrawlCoverage(data?.sites || {});
      }
    } catch {
      // ignore
    }
  }, []);

  const handleResumeCrawl = useCallback(
    async (siteId = null) => {
      setResumingCrawl(true);
      try {
        const res = await fetch('/api/discover/resume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(siteId ? { siteId } : {}),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.items) && data.items.length > 0) {
            setDiscoverItems(data.items);
          }
          if (data.coverage) setCrawlCoverage(data.coverage);
          showToast(
            data.addedItems > 0
              ? `Continued crawl: +${data.addedItems} new resources`
              : 'No additional unvisited resources found'
          );
        }
      } catch {
        showToast('Failed to resume crawl');
      } finally {
        setResumingCrawl(false);
      }
    },
    [showToast]
  );

  const handleCancelDiscoverRefresh = useCallback(async () => {
    if (discoverPollRef.current) {
      clearInterval(discoverPollRef.current);
      discoverPollRef.current = null;
    }
    await fetch('/api/discover/cancel', { method: 'POST' }).catch(() => {});
    setDiscoverLoading(false);
    setDiscoverProgress(null);
    showToast('Discover refresh cancelled');
  }, [showToast]);

  const loadDiscover = useCallback(
    async (refresh = false) => {
      setDiscoverLoading(true);
      try {
        if (!refresh) {
          const res = await fetch('/api/discover');
          if (res.ok) {
            const data = await res.json();
            setDiscoverItems(data.items || []);
            loadCoverage();
          }
          setDiscoverLoading(false);
          return;
        }

        // 1. Instantly reload any updates from disk first
        const reloadRes = await fetch('/api/discover?reload=1');
        if (reloadRes.ok) {
          const reloadData = await reloadRes.json();
          setDiscoverItems(reloadData.items || []);
        }

        // 2. Start background re-scrape and poll progress
        const startRes = await fetch('/api/discover?refresh=1&async=1');
        if (!startRes.ok) {
          showToast('Failed to start Discover refresh');
          setDiscoverLoading(false);
          return;
        }
        const startData = await startRes.json();
        if (startData.progress) setDiscoverProgress(startData.progress);
        showToast('Refreshing Discover sources in background...');

        if (discoverPollRef.current) clearInterval(discoverPollRef.current);
        discoverPollRef.current = setInterval(async () => {
          try {
            const pRes = await fetch('/api/discover/progress');
            if (!pRes.ok) return;
            const prog = await pRes.json();
            setDiscoverProgress(prog);
            if (!prog.running) {
              clearInterval(discoverPollRef.current);
              discoverPollRef.current = null;
              const finalRes = await fetch('/api/discover');
              if (finalRes.ok) {
                const finalData = await finalRes.json();
                const list = finalData.items || [];
                setDiscoverItems(list);
                loadCoverage();
                showToast(`Discover refreshed (${list.length} items)`);
              }
              setDiscoverLoading(false);
              setDiscoverProgress(null);
            }
          } catch {
            // ignore transient poll error
          }
        }, 1500);
      } catch {
        if (refresh) showToast('Could not reach local backend');
        setDiscoverLoading(false);
        setDiscoverProgress(null);
      }
    },
    [showToast, loadCoverage]
  );

  useEffect(() => {
    Promise.all([loadVault(), loadDiscover()]).finally(() => {
      setInitialLoading(false);
    });
  }, [loadVault, loadDiscover]);

  // Apply System / Dark / Light theme
  useEffect(() => {
    const mode = settings?.theme || 'system';
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const isLight = mode === 'light' || (mode === 'system' && mq.matches);
      document.documentElement.classList.toggle('theme-light', isLight);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings?.theme]);

  const refreshAi = async () => {
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        const data = await res.json();
        setAiStatus(data.ai || { connected: false, models: [] });
      }
    } catch {
      // ignore
    }
  };

  // Upload local files
  const handleFilesUpload = useCallback(
    async (fileList, explicitColId = null) => {
      const files = Array.from(fileList || []).filter(
        (f) => f.type.startsWith('image/') || f.type.startsWith('video/')
      );
      if (files.length === 0) return;

      try {
        const palettes = await Promise.all(
          files.map((f) =>
            f.type.startsWith('image/') ? extractPaletteFromSource(f) : Promise.resolve([])
          )
        );
        const formData = new FormData();
        files.forEach((f) => formData.append('files', f));
        formData.append('palettes', JSON.stringify(palettes));
        formData.append('workspace', activeWorkspace);
        const targetCol =
          explicitColId !== null ? explicitColId : activeCollectionId || workspaceCollections[0]?.id || '';
        if (targetCol) formData.append('collectionId', targetCol);

        const res = await fetch('/api/upload', { method: 'POST', body: formData });
        if (!res.ok) throw new Error('Upload failed');
        const data = await res.json();
        setItems((prev) => [...(data.items || []), ...prev]);
        showToast(`Uploaded ${files.length} file${files.length > 1 ? 's' : ''} locally`);
      } catch (err) {
        showToast(err.message || 'Upload failed');
        throw err;
      }
    },
    [activeCollectionId, activeWorkspace, workspaceCollections, showToast]
  );

  // Wrap social/web link locally
  const handleIngestLink = useCallback(
    async (rawUrl, explicitColId = null) => {
      const url = rawUrl.trim();
      if (!url) return;
      try {
        const targetCol = explicitColId !== null ? explicitColId : (activeCollectionId || workspaceCollections[0]?.id || '');
        const res = await fetch('/api/ingest-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, collectionId: targetCol, workspace: activeWorkspace }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to wrap link');

        let savedItem = data.item;
        if (
          savedItem.mediaUrl &&
          savedItem.mediaType === 'image' &&
          (!savedItem.palette || savedItem.palette.length === 0)
        ) {
          const palette = await extractPaletteFromSource(savedItem.mediaUrl);
          if (palette.length > 0) {
            const patchRes = await fetch(`/api/items/${savedItem.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ palette }),
            });
            if (patchRes.ok) savedItem = await patchRes.json();
          }
        }
        setItems((prev) => [savedItem, ...prev]);
        showToast(`Wrapped ${savedItem.platform?.toUpperCase() || 'link'} locally`);
      } catch (err) {
        showToast(err.message || 'Could not wrap link');
        throw err;
      }
    },
    [activeCollectionId, activeWorkspace, workspaceCollections, showToast]
  );

  // Save Discover item or move existing item into a Collection
  const toggleSelectItem = useCallback((id) => {
    if (!id) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds((prev) => (prev.size > 0 ? new Set() : prev));
  }, []);

  const handleSaveToCollection = useCallback(
    async (itemOrItems, collectionId) => {
      const list = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
      if (list.length === 0) return;
      if (collectionId) setLastCollectionId(collectionId);
      const colName = collections.find((c) => c.id === collectionId)?.name || 'Collection';

      const discoverList = list.filter((it) => it.isDiscover);
      const libraryIds = list.filter((it) => !it.isDiscover).map((it) => it.id);

      try {
        let addedDiscover = 0;
        for (const dItem of discoverList) {
          const res = await fetch('/api/discover/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item: dItem, collectionId, workspace: activeWorkspace }),
          });
          if (res.ok) {
            const data = await res.json();
            if (!data.duplicate && data.item) {
              addedDiscover += 1;
              setItems((prev) => (prev.some((it) => it.id === data.item.id) ? prev : [data.item, ...prev]));
            }
          }
        }

        if (libraryIds.length > 0) {
          const res = await fetch('/api/items/bulk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'add_collection', ids: libraryIds, collectionId }),
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.items)) setItems(data.items);
          } else {
            showToast('Failed to add to collection');
            return;
          }
        }

        if (list.length === 1 && discoverList.length === 1 && addedDiscover === 0) {
          showToast(`Already in "${colName}"`);
        } else {
          showToast(`Bookmarked ${list.length > 1 ? `${list.length} items ` : ''}to "${colName}"`);
        }
        clearSelection();
      } catch {
        showToast('Could not reach local backend');
      }
    },
    [activeWorkspace, collections, showToast, clearSelection]
  );

  const handleMoveToCollection = useCallback(
    async (targetItems, collectionId, fromCollectionId = '') => {
      const list = Array.isArray(targetItems) ? targetItems : [targetItems];
      if (list.length === 0 || !collectionId) return;
      setLastCollectionId(collectionId);
      const colName = collections.find((c) => c.id === collectionId)?.name || 'Collection';

      const discoverList = list.filter((it) => it.isDiscover);
      const libraryIds = list.filter((it) => !it.isDiscover).map((it) => it.id);

      try {
        for (const dItem of discoverList) {
          const res = await fetch('/api/discover/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item: dItem, collectionId, workspace: activeWorkspace }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.item) {
              setItems((prev) => (prev.some((it) => it.id === data.item.id) ? prev : [data.item, ...prev]));
            }
          }
        }
        if (libraryIds.length > 0) {
          const res = await fetch('/api/items/bulk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'move_collection',
              ids: libraryIds,
              collectionId,
              fromCollectionId,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.items)) setItems(data.items);
          } else {
            showToast('Failed to move items');
            return;
          }
        }
        showToast(`Moved ${list.length > 1 ? `${list.length} items ` : ''}to "${colName}"`);
        clearSelection();
      } catch {
        showToast('Could not reach local backend');
      }
    },
    [activeWorkspace, collections, showToast, clearSelection]
  );

  const handleRemoveFromCollection = useCallback(
    async (targetItems, collectionId = '') => {
      const list = (Array.isArray(targetItems) ? targetItems : [targetItems]).filter((it) => !it.isDiscover);
      if (list.length === 0) return;
      try {
        const res = await fetch('/api/items/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'remove_collection',
            ids: list.map((it) => it.id),
            collectionId,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.items)) setItems(data.items);
          showToast(
            collectionId
              ? `Removed ${list.length > 1 ? `${list.length} items ` : ''}from collection`
              : `Cleared collections on ${list.length} item(s)`
          );
          clearSelection();
        } else {
          showToast('Failed to remove from collection');
        }
      } catch {
        showToast('Could not reach local backend');
      }
    },
    [showToast, clearSelection]
  );

  const handleHideItems = useCallback(
    async (targetItems) => {
      const list = Array.isArray(targetItems) ? targetItems : [targetItems];
      if (list.length === 0) return;
      const libraryIds = list.filter((it) => !it.isDiscover).map((it) => it.id);
      const discoverIds = list.filter((it) => it.isDiscover).map((it) => it.id);

      try {
        if (libraryIds.length > 0) {
          const res = await fetch('/api/items/bulk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'hide', ids: libraryIds }),
          });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data.items)) setItems(data.items);
          }
        }
        if (discoverIds.length > 0) {
          const prevHidden = settings?.hiddenDiscoverIds || [];
          const nextHidden = Array.from(new Set([...prevHidden, ...discoverIds]));
          setSettings((prev) => ({ ...prev, hiddenDiscoverIds: nextHidden }));
          await fetch('/api/settings', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hiddenDiscoverIds: nextHidden }),
          });
        }
        showToast(`Hidden ${list.length} item${list.length > 1 ? 's' : ''}`);
        clearSelection();
      } catch {
        showToast('Failed to hide items');
      }
    },
    [settings?.hiddenDiscoverIds, showToast, clearSelection]
  );

  const handleDeleteBulk = useCallback(
    async (targetItems) => {
      const ids = (Array.isArray(targetItems) ? targetItems : [targetItems])
        .filter((it) => !it.isDiscover)
        .map((it) => it.id);
      if (ids.length === 0) return;
      if (!window.confirm(`Delete ${ids.length} item(s) from your local vault?`)) return;
      try {
        const res = await fetch('/api/items/bulk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', ids }),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.items)) setItems(data.items);
          showToast(`Deleted ${ids.length} item(s)`);
          clearSelection();
        } else {
          showToast('Failed to delete items');
        }
      } catch {
        showToast('Failed to delete items');
      }
    },
    [showToast, clearSelection]
  );

  const handleQuickSaveLast = useCallback(
    (item) => {
      const targetId =
        (lastCollectionId && workspaceCollections.some((c) => c.id === lastCollectionId)
          ? lastCollectionId
          : workspaceCollections[0]?.id) || '';
      if (!targetId) {
        setPendingSaveItem(item);
        setActiveView('collections');
        setActiveCollectionId('');
        setCreatingCollection(true);
        showToast('Create a collection first');
        return;
      }
      handleSaveToCollection(item, targetId);
    },
    [lastCollectionId, workspaceCollections, handleSaveToCollection, showToast]
  );

  // Global Ctrl+V & shortcuts
  useEffect(() => {
    const onPaste = (e) => {
      const tag = document.activeElement?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea';

      const clipItems = Array.from(e.clipboardData?.items || []);
      const files = clipItems
        .filter((ci) => ci.kind === 'file')
        .map((ci) => ci.getAsFile())
        .filter(Boolean);

      if (files.length > 0) {
        e.preventDefault();
        handleFilesUpload(files);
        return;
      }

      if (!isTyping) {
        const text = e.clipboardData?.getData('text')?.trim();
        if (text && /^(https?:\/\/|x\.com\/|twitter\.com\/|youtube\.com\/|youtu\.be\/)/i.test(text)) {
          e.preventDefault();
          handleIngestLink(text);
        }
      }
    };

    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowSearchModal((v) => !v);
      } else if (!isTyping && e.key === '/') {
        e.preventDefault();
        setShowSearchModal(true);
      } else if (!isTyping && e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setShowFilterModal((v) => !v);
      } else if (!isTyping && e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setNewModalTab('media');
      } else if (e.key === 'Escape') {
        setSelectedSkill(null);
        setShowSettings(false);
        setNewModalTab(null);
        setCreatingCollection(false);
        setRenamingColId('');
        setOpenDropdown(null);
      }
    };

    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [handleFilesUpload, handleIngestLink]);

  // Drag & Drop
  const handleDragEnter = (e) => {
    e.preventDefault();
    dragCounter.current += 1;
    setIsDragging(true);
  };
  const handleDragLeave = (e) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setIsDragging(false);
    }
  };
  const handleDrop = (e) => {
    e.preventDefault();
    dragCounter.current = 0;
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      handleFilesUpload(e.dataTransfer.files);
      return;
    }
    const url = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
    if (url && /^https?:\/\//i.test(url.trim())) {
      handleIngestLink(url.trim());
    }
  };

  // Item CRUD
  const handleUpdateItem = useCallback(
    async (id, patch) => {
      try {
        const res = await fetch(`/api/items/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          const updated = await res.json();
          setItems((prev) => prev.map((it) => (it.id === id ? updated : it)));
          setSelectedItem((prev) => (prev?.id === id ? updated : prev));
        } else {
          showToast('Failed to update item');
        }
      } catch {
        showToast('Could not reach local backend');
      }
    },
    [showToast]
  );

  const handleQuickHoldAction = useCallback(
    (item) => {
      if (activeView === 'collections' && activeCollectionId && !item.isDiscover) {
        handleRemoveFromCollection([item], activeCollectionId);
        return;
      }
      handleQuickSaveLast(item);
    },
    [activeView, activeCollectionId, handleRemoveFromCollection, handleQuickSaveLast]
  );

  const handleDeleteItem = async (id) => {
    if (!window.confirm('Delete this item from your local vault?')) return;
    try {
      const res = await fetch(`/api/items/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setItems((prev) => prev.filter((it) => it.id !== id));
        if (selectedItem?.id === id) setSelectedItem(null);
        showToast('Deleted from local vault');
      } else {
        showToast('Failed to delete item');
      }
    } catch {
      showToast('Could not reach local backend');
    }
  };

  const handleReanalyze = async (id) => {
    try {
      const res = await fetch(`/api/items/${id}/analyze`, { method: 'POST' });
      if (res.ok) {
        const updated = await res.json();
        setItems((prev) => prev.map((it) => (it.id === id ? updated : it)));
        setSelectedItem(updated);
        showToast(`Analyzed via ${updated.aiSource}`);
      } else {
        showToast('Failed to analyze item');
      }
    } catch {
      showToast('Could not reach local backend');
    }
  };

  const handleCopyHex = useCallback(
    (hex) => {
      navigator.clipboard.writeText(hex).catch(() => {});
      showToast(`Copied ${hex}`);
    },
    [showToast]
  );

  const handleCreateCollection = async (e) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    const colors = ['#f97316', '#3b82f6', '#22c55e', '#a855f7', '#ec4899'];
    const color = colors[collections.length % colors.length];
    try {
      const res = await fetch('/api/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newColName.trim(), color, workspace: activeWorkspace }),
      });
      if (res.ok) {
        const created = await res.json();
        setCollections((prev) => [...prev, created]);
        if (pendingSaveItem) {
          await handleSaveToCollection(pendingSaveItem, created.id);
          setPendingSaveItem(null);
        } else {
          showToast(`Created collection "${created.name}"`);
        }
        setNewColName('');
        setCreatingCollection(false);
      } else {
        showToast('Failed to create collection');
      }
    } catch {
      showToast('Could not reach local backend');
    }
  };

  const handleRenameCollection = async (id, nextName) => {
    const trimmed = nextName.trim();
    setRenamingColId('');
    if (!trimmed) return;
    try {
      const res = await fetch(`/api/collections/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      if (res.ok) {
        const updated = await res.json();
        setCollections((prev) => prev.map((c) => (c.id === id ? updated : c)));
        showToast(`Renamed collection to "${updated.name}"`);
      } else {
        showToast('Failed to rename collection');
      }
    } catch {
      showToast('Could not reach local backend');
    }
  };

  const handleDeleteCollection = async (id) => {
    const col = collections.find((c) => c.id === id);
    if (!window.confirm(`Delete collection "${col?.name || 'this collection'}"? Saved items will remain in My Library.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/collections/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setCollections((prev) => prev.filter((c) => c.id !== id));
        setItems((prev) =>
          prev.map((it) => {
            const nextIds = Array.isArray(it.collectionIds)
              ? it.collectionIds.filter((cid) => cid !== id)
              : it.collectionId && it.collectionId !== id
              ? [it.collectionId]
              : [];
            const nextPrimary = it.collectionId === id ? nextIds[0] || '' : it.collectionId || '';
            return {
              ...it,
              collectionId: nextPrimary,
              ...(Array.isArray(it.collectionIds) ? { collectionIds: nextIds } : {}),
            };
          })
        );
        if (activeCollectionId === id) setActiveCollectionId('');
        showToast('Collection deleted');
      } else {
        showToast('Failed to delete collection');
      }
    } catch {
      showToast('Could not reach local backend');
    }
  };

  const handleAddSite = async (e) => {
    e.preventDefault();
    if (!newSiteUrl.trim()) return;
    try {
      const res = await fetch('/api/sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: newSiteUrl.trim(), name: newSiteName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSites((prev) => [...prev, data]);
        setNewSiteUrl('');
        setNewSiteName('');
        setCreatingSite(false);
        showToast(`Added "${data.name}" — syncing to Discover...`);
        loadDiscover(true);
      } else {
        showToast(data.error || 'Failed to add site');
      }
    } catch {
      showToast('Could not reach local backend');
    }
  };

  const handleDeleteSite = async (id) => {
    const site = sites.find((s) => s.id === id);
    if (!window.confirm(`Remove source "${site?.name || 'this site'}"?`)) return;
    try {
      const res = await fetch(`/api/sites/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setSites((prev) => prev.filter((s) => s.id !== id));
        if (activeSiteFilter === id) setActiveSiteFilter('');
        showToast('Source removed');
      } else {
        showToast('Failed to remove site');
      }
    } catch {
      showToast('Could not reach local backend');
    }
  };

  const handleSaveSettings = async (nextSettings) => {
    const discoverChanged =
      nextSettings.enableGodly !== settings?.enableGodly ||
      nextSettings.enableUiLibraries !== settings?.enableUiLibraries ||
      (nextSettings.freeApiUrl || '') !== (settings?.freeApiUrl || '') ||
      (nextSettings.freeApiKey || '') !== (settings?.freeApiKey || '');

    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextSettings),
    });
    if (res.ok) {
      setSettings(await res.json());
      if (discoverChanged) loadDiscover(true);
      showToast('Settings saved');
    } else {
      throw new Error('Failed to save settings');
    }
  };

  const handleSaveSmartCollection = useCallback(
    async ({ name, rules }) => {
      try {
        const res = await fetch('/api/collections', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            color: '#a855f7',
            workspace: activeWorkspace,
            isSmart: true,
            smartScope: activeView === 'discover' ? 'all' : 'library',
            rules,
          }),
        });
        if (res.ok) {
          const created = await res.json();
          setCollections((prev) => [...prev, created]);
          showToast(`Created Smart Collection "${created.name}"`);
        }
      } catch {
        showToast('Failed to create Smart Collection');
      }
    },
    [activeWorkspace, activeView, showToast]
  );

  const hiddenDiscoverIds = useMemo(
    () => new Set(settings?.hiddenDiscoverIds || []),
    [settings?.hiddenDiscoverIds]
  );

  // Filtered items
  const filteredItems = useMemo(() => {
    let list = activeView === 'discover' ? discoverItems : workspaceItems;
    list = list.filter((it) => !it.hidden && !(it.isDiscover && hiddenDiscoverIds.has(it.id)));

    if (activeView === 'discover') {
      if (activeSiteFilter) {
        list = list.filter((it) => it.siteId === activeSiteFilter);
      }
      if (activeCategory !== 'All') {
        list = list.filter(
          (it) => (it.category || '').toLowerCase() === activeCategory.toLowerCase()
        );
      } else if (!activeSiteFilter) {
        // Keep the main "All" Discover feed high-signal by excluding single-glyph icons (viewable under "Icon")
        list = list.filter((it) => (it.category || '').toLowerCase() !== 'icon');
      }
    } else if (activeView === 'collections' && activeCollectionId) {
      const targetCol = workspaceCollections.find((c) => c.id === activeCollectionId);
      if (targetCol?.isSmart) {
        const smartPool =
          targetCol.smartScope === 'library'
            ? workspaceItems
            : targetCol.smartScope === 'discover'
            ? discoverItems
            : [...workspaceItems, ...discoverItems];
        list = smartPool.filter((it) => matchesSmartRules(it, targetCol.rules));
      } else {
        list = list.filter((it) =>
          Array.isArray(it.collectionIds)
            ? it.collectionIds.includes(activeCollectionId)
            : it.collectionId === activeCollectionId
        );
      }
    }

    if (mediaFilter === 'images') {
      list = list.filter(
        (it) => it.mediaType !== 'video' && !/\.gif(\?.*)?$/i.test(it.mediaUrl || '')
      );
    } else if (mediaFilter === 'videos') {
      list = list.filter(
        (it) => it.mediaType === 'video' || /\.gif(\?.*)?$/i.test(it.mediaUrl || '')
      );
    } else if (mediaFilter === 'favorites') {
      list = list.filter((it) => it.favorite);
    }

    if (filterCategories.length > 0) {
      const catSet = new Set(filterCategories.map((c) => canonicalizeDesignType(c, c).toLowerCase()));
      list = list.filter((it) =>
        catSet.has(canonicalizeDesignType(it.category, 'UI component').toLowerCase())
      );
    }
    if (filterSections.length > 0) {
      list = list.filter((it) => filterSections.includes(inferItemProperties(it).section || ''));
    }
    if (filterStyles.length > 0) {
      list = list.filter((it) => filterStyles.includes(inferItemProperties(it).style || ''));
    }
    if (filterMotions.length > 0) {
      list = list.filter((it) => filterMotions.includes(inferItemProperties(it).motion || ''));
    }
    if (filterMediaTypes.length > 0) {
      list = list.filter((it) => {
        const isGif = /\.gif(\?.*)?$/i.test(it.mediaUrl || '');
        const isSvg = /\.svg(\?.*)?$/i.test(it.mediaUrl || '') || (it.mediaUrl || '').startsWith('data:image/svg+xml');
        const t = it.mediaType === 'video' ? 'video' : isGif ? 'gif' : isSvg ? 'svg' : 'image';
        return filterMediaTypes.includes(t);
      });
    }
    if (filterSources.length > 0) {
      list = list.filter((it) =>
        filterSources.includes(it.siteName || it.platform || 'web')
      );
    }
    if (filterTags.length > 0) {
      const tagSet = new Set(filterTags.map((t) => String(t).toLowerCase()));
      list = list.filter((it) =>
        (it.tags || []).some((tag) => tagSet.has(String(tag).toLowerCase()))
      );
    }

    if (sortOrder === 'oldest') {
      list = [...list].reverse();
    } else if (sortOrder === 'az') {
      list = [...list].sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else if (sortOrder === 'za') {
      list = [...list].sort((a, b) => (b.title || '').localeCompare(a.title || ''));
    }
    return list;
  }, [
    activeView,
    activeCategory,
    activeCollectionId,
    activeSiteFilter,
    discoverItems,
    workspaceItems,
    sortOrder,
    mediaFilter,
    filterCategories,
    filterSections,
    filterStyles,
    filterMotions,
    filterMediaTypes,
    filterSources,
    filterTags,
    workspaceCollections,
    hiddenDiscoverIds,
  ]);

  useEffect(() => {
    setVisibleCount(48);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [
    activeView,
    activeCategory,
    activeCollectionId,
    activeSiteFilter,
    mediaFilter,
    sortOrder,
    filterCategories,
    filterSections,
    filterStyles,
    filterMotions,
    filterMediaTypes,
    filterSources,
    filterTags,
    workspaceCollections,
    hiddenDiscoverIds,
  ]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filteredItems.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((c) => Math.min(filteredItems.length, c + 48));
        }
      },
      { root: scrollContainerRef.current || null, rootMargin: '800px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filteredItems.length, activeView, activeCollectionId, activeSiteFilter, initialLoading]);

  const savedMediaSet = useMemo(() => {
    const set = new Set();
    for (const it of workspaceItems) {
      if (it.mediaUrl) set.add(it.mediaUrl);
      if (it.originalMediaUrl) set.add(it.originalMediaUrl);
      if (it.sourceUrl && it.title) {
        set.add(`${it.sourceUrl}::${it.title.toLowerCase()}`);
      }
    }
    return set;
  }, [workspaceItems]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const allCombinedItems = useMemo(
    () => [...workspaceItems, ...discoverItems],
    [workspaceItems, discoverItems]
  );

  const discoverCategoryCounts = useMemo(() => {
    const counts = { All: 0 };
    for (const it of discoverItems) {
      if (it.hidden || hiddenDiscoverIds.has(it.id)) continue;
      const cat = (it.category || '').toLowerCase();
      if (cat !== 'icon') counts.All += 1;
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [discoverItems, hiddenDiscoverIds]);

  const siteItemCounts = useMemo(() => {
    const map = new Map();
    for (const d of discoverItems) {
      if (d.siteId) map.set(d.siteId, (map.get(d.siteId) || 0) + 1);
    }
    return map;
  }, [discoverItems]);

  const collectionItemsMap = useMemo(() => {
    const map = new Map();
    for (const it of workspaceItems) {
      const ids = Array.isArray(it.collectionIds)
        ? it.collectionIds
        : it.collectionId
        ? [it.collectionId]
        : [];
      for (const cid of ids) {
        if (!map.has(cid)) map.set(cid, []);
        map.get(cid).push(it);
      }
    }
    for (const col of workspaceCollections) {
      if (!col.isSmart) continue;
      const pool =
        col.smartScope === 'library'
          ? workspaceItems
          : col.smartScope === 'discover'
          ? discoverItems
          : allCombinedItems;
      map.set(
        col.id,
        pool.filter((it) => matchesSmartRules(it, col.rules))
      );
    }
    return map;
  }, [workspaceItems, workspaceCollections, discoverItems, allCombinedItems]);

  const handleCardContextMenu = useCallback(
    (e, it) => {
      let x = e.clientX;
      let y = e.clientY;
      if (!x && !y && e.currentTarget?.getBoundingClientRect) {
        const rect = e.currentTarget.getBoundingClientRect();
        x = Math.round(rect.left + rect.width / 2);
        y = Math.round(rect.bottom);
      }
      if (selectedIds.size > 0 && selectedIds.has(it.id)) {
        const pool = activeView === 'discover' ? discoverItems : workspaceItems;
        const selectedList = pool.filter((p) => selectedIds.has(p.id));
        setContextMenu({
          type: 'item',
          item: it,
          items: selectedList.length > 0 ? selectedList : [it],
          x,
          y,
        });
      } else {
        setContextMenu({ type: 'item', item: it, items: [it], x, y });
      }
    },
    [selectedIds, activeView, discoverItems, workspaceItems]
  );

  const handleToggleSidebar = useCallback(() => setSidebarCollapsed((v) => !v), []);

  const handleSelectView = useCallback((view, colId = '') => {
    clearSelection();
    if (view === 'xbookmarks') {
      setActiveView('library');
      setLibrarySubTab('xbookmarks');
      setActiveCollectionId('');
      setActiveSiteFilter('');
      return;
    }
    if (view === 'library') {
      setActiveView('library');
      setLibrarySubTab('all');
      setActiveCollectionId('');
      setActiveSiteFilter('');
      return;
    }
    if (view === 'skills' || view === 'mcps' || view === 'prompts') {
      setActiveView('aitools');
      setAiToolsTab(view);
      setActiveCollectionId('');
      setActiveSiteFilter('');
      return;
    }
    if (view === 'aitools') {
      setActiveView('aitools');
      if (colId) setAiToolsTab(colId);
      setActiveCollectionId('');
      setActiveSiteFilter('');
      return;
    }
    setActiveView(view);
    setActiveCollectionId(colId);
    if (view !== 'discover') setActiveSiteFilter('');
  }, []);

  const handleOpenSearch = useCallback(() => setShowSearchModal(true), []);
  const handleOpenSettings = useCallback(() => {
    setSettingsInitialTab('ai');
    setShowSettings(true);
  }, []);
  const handleToggleChecklist = useCallback(() => {
    setShowSetupChecklist((v) => {
      const next = !v;
      if (next) loadSetupChecklist();
      return next;
    });
  }, [loadSetupChecklist]);
  const handleOpenNewMedia = useCallback(() => setNewModalTab('media'), []);
  const handleSelectWorkspace = useCallback((ws) => {
    setSettings((prev) => ({ ...prev, workspaceName: ws }));
    setActiveCollectionId('');
    fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceName: ws }),
    }).catch(() => {});
  }, []);
  const handleCreateWorkspace = useCallback(
    async (ws) => {
      const trimmed = String(ws || '').trim();
      if (!trimmed) return;
      const existing = settings?.workspaces || ['My Workspace'];
      const nextList = existing.includes(trimmed) ? existing : [...existing, trimmed];
      setSettings((prev) => ({ ...prev, workspaceName: trimmed, workspaces: nextList }));
      setActiveCollectionId('');
      showToast(`Switched to "${trimmed}"`);
      try {
        const res = await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceName: trimmed, workspaces: nextList }),
        });
        if (!res.ok) showToast('Failed to save workspace');
      } catch {
        showToast('Failed to save workspace');
      }
    },
    [settings?.workspaces, showToast]
  );

  const hasActiveFilters =
    filterCategories.length > 0 ||
    filterSections.length > 0 ||
    filterStyles.length > 0 ||
    filterMotions.length > 0 ||
    filterMediaTypes.length > 0 ||
    filterSources.length > 0 ||
    filterTags.length > 0 ||
    mediaFilter !== 'all' ||
    (activeView === 'discover' && (activeCategory !== 'All' || Boolean(activeSiteFilter)));

  const clearAllFilters = () => {
    setFilterCategories([]);
    setFilterSections([]);
    setFilterStyles([]);
    setFilterMotions([]);
    setFilterMediaTypes([]);
    setFilterSources([]);
    setFilterTags([]);
    setMediaFilter('all');
    if (activeView === 'discover') {
      setActiveCategory('All');
      setActiveSiteFilter('');
    }
  };

  const currentMeta = VIEW_META[activeView] || VIEW_META.discover;
  const CurrentIcon = currentMeta.icon;
  const isCollectionLanding = activeView === 'collections' && !activeCollectionId;
  const showVisualControls =
    activeView === 'discover' ||
    activeView === 'library' ||
    (activeView === 'collections' && Boolean(activeCollectionId));

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#141414] text-white"
    >
      <TitleBar />

      {initialLoading ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#141414]">
          <div className="size-7 animate-spin rounded-full border-2 border-white/15 border-t-[#3b82f6]" />
          <div className="text-[13px] font-medium text-white/70">
            Loading DesignMedia...
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-2 px-2 pb-2">
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={handleToggleSidebar}
          activeView={activeView}
          activeCollectionId={activeCollectionId}
          setActiveView={handleSelectView}
          collections={workspaceCollections}
          myItemsCount={workspaceItems.length}
          sites={sites}
          skillsCount={skills.length}
          mcpsCount={mcps.length}
          promptsCount={workspacePrompts.length}
          projectsCount={workspaceProjects.length}
          xBookmarksReviewCount={xBookmarksReviewCount}
          setupRemainingCount={setupChecklist?.remainingCount || 0}
          setupDismissed={Boolean(setupChecklist?.dismissed)}
          workspaceName={settings?.workspaceName || 'My Workspace'}
          workspaces={settings?.workspaces || ['My Workspace']}
          onSelectWorkspace={handleSelectWorkspace}
          onCreateWorkspace={handleCreateWorkspace}
          aiStatus={aiStatus}
          onOpenSearch={handleOpenSearch}
          onOpenSettings={handleOpenSettings}
          onToggleChecklist={handleToggleChecklist}
          onOpenNew={handleOpenNewMedia}
        />

        {/* Main Panel (#1c1c1e) */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-white/[0.06] bg-[#1c1c1e]">
          {/* Header */}
          <header className="flex h-[48px] shrink-0 items-center justify-between border-b border-white/[0.06] px-4">
            <div className="flex items-center gap-2.5">
              <CurrentIcon className="size-4" style={{ color: currentMeta.color }} />
              <span className="text-[14px] font-semibold text-white">
                {activeCollectionId
                  ? collections.find((c) => c.id === activeCollectionId)?.name || 'Collection'
                  : currentMeta.label}
              </span>
              {activeCollectionId && (
                <button
                  onClick={() => setActiveCollectionId('')}
                  className="ml-1 rounded bg-white/[0.08] px-2 py-0.5 text-[11px] text-white/75 hover:text-white"
                >
                  All Collections
                </button>
              )}
              {activeView === 'discover' && activeSiteFilter && (
                <button
                  onClick={() => setActiveSiteFilter('')}
                  className="ml-1 rounded bg-[#2563eb]/25 px-2 py-0.5 text-[11px] text-[#60a5fa] hover:text-white"
                >
                  {sites.find((s) => s.id === activeSiteFilter)?.name || 'Site'} ×
                </button>
              )}
            </div>

            {/* Center Search Pill */}
            <button
              onClick={() => setShowSearchModal(true)}
              className="flex h-8 w-[200px] items-center justify-between rounded-full border border-white/[0.06] bg-[#2a2a2d] px-3 text-[12px] text-white/50 transition-colors hover:bg-[#323236] hover:text-white/80 sm:w-[240px]"
            >
              <span className="flex items-center gap-2">
                <Search className="size-3.5" />
                <span>Search</span>
              </span>
              {showVisualControls && <Palette className="size-3.5 text-white/50" />}
            </button>

            {/* Right Controls */}
            <div className="flex items-center gap-2.5">
              {activeView === 'discover' && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => (discoverLoading ? handleCancelDiscoverRefresh() : loadDiscover(true))}
                    title={discoverLoading ? 'Click to cancel Discover refresh' : 'Reload cache & refresh Discover Feed'}
                    className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#252528] px-2.5 py-1 text-[11px] text-white/80 hover:bg-[#2f2f34]"
                  >
                    <RefreshCw className={`size-3 ${discoverLoading ? 'animate-spin text-[#60a5fa]' : ''}`} />
                    <span className="hidden sm:inline">
                      {discoverLoading && discoverProgress?.totalSources > 0
                        ? `${discoverProgress.completedSources || 0}/${discoverProgress.totalSources}`
                        : discoverLoading
                        ? 'Refreshing...'
                        : 'Refresh'}
                    </span>
                  </button>
                </div>
              )}

              {showVisualControls && (
                <input
                  type="range"
                  min={2}
                  max={6}
                  value={cardDensity}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setCardDensity(val);
                    fetch('/api/settings', {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ cardDensity: val }),
                    }).catch(() => {});
                  }}
                  title="Card size"
                  className="designmedia-slider hidden w-20 sm:block"
                />
              )}

              {showVisualControls && (
                <div className="relative">
                  <button
                    onClick={() => setOpenDropdown((d) => (d === 'filter' ? null : 'filter'))}
                    className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#252528] px-2.5 py-1 text-[12px] text-white/80 hover:bg-[#2e2e32]"
                  >
                    <span>
                      {mediaFilter === 'all'
                        ? 'All Media'
                        : mediaFilter === 'images'
                        ? 'Images'
                        : mediaFilter === 'videos'
                        ? 'Videos & GIFs'
                        : 'Favorites'}
                    </span>
                    <ChevronDown className="size-3.5 text-white/50" />
                  </button>
                  {openDropdown === 'filter' && (
                    <div
                      ref={filterDropdownRef}
                      onMouseLeave={() => setOpenDropdown(null)}
                      className="absolute right-0 z-40 mt-1.5 w-40 rounded-xl border border-white/[0.1] bg-[#1c1c1f] p-1 shadow-xl"
                    >
                      {[
                        { id: 'all', label: 'All Media' },
                        { id: 'images', label: 'Images Only' },
                        { id: 'videos', label: 'Videos & GIFs' },
                        ...(activeView !== 'discover'
                          ? [{ id: 'favorites', label: 'Favorites Only' }]
                          : []),
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          onClick={() => {
                            setMediaFilter(opt.id);
                            setOpenDropdown(null);
                          }}
                          className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12px] ${
                            mediaFilter === opt.id
                              ? 'bg-white/[0.1] font-semibold text-white'
                              : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {(isCollectionLanding || showVisualControls) && (
                <div className="relative">
                  <button
                    onClick={() => setOpenDropdown((d) => (d === 'sort' ? null : 'sort'))}
                    className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#252528] px-2.5 py-1 text-[12px] text-white/80 hover:bg-[#2e2e32]"
                  >
                    <span>
                      {sortOrder === 'latest'
                        ? 'Latest'
                        : sortOrder === 'oldest'
                        ? 'Oldest'
                        : sortOrder === 'az'
                        ? 'Name A–Z'
                        : sortOrder === 'za'
                        ? 'Name Z–A'
                        : 'Most Items'}
                    </span>
                    <ChevronDown className="size-3.5 text-white/50" />
                  </button>
                  {openDropdown === 'sort' && (
                    <div
                      ref={sortDropdownRef}
                      onMouseLeave={() => setOpenDropdown(null)}
                      className="absolute right-0 z-40 mt-1.5 w-36 rounded-xl border border-white/[0.1] bg-[#1c1c1f] p-1 shadow-xl"
                    >
                      {[
                        { id: 'latest', label: 'Latest' },
                        { id: 'oldest', label: 'Oldest' },
                        { id: 'az', label: 'Name A–Z' },
                        { id: 'za', label: 'Name Z–A' },
                        ...(isCollectionLanding ? [{ id: 'most', label: 'Most Items' }] : []),
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          onClick={() => {
                            setSortOrder(opt.id);
                            setOpenDropdown(null);
                          }}
                          className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12px] ${
                            sortOrder === opt.id
                              ? 'bg-white/[0.1] font-semibold text-white'
                              : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                onClick={() => setShowAskPanel((v) => !v)}
                title="Ask your library (Local AI)"
                className={`rounded-md p-1.5 transition-colors ${
                  showAskPanel
                    ? 'bg-white/[0.12] text-white'
                    : 'text-white/55 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <PanelRight className="size-4" />
              </button>
            </div>
          </header>

          {/* Body */}
          <div className="flex min-h-0 flex-1">
            {/* Discover Categories Sub-Sidebar */}
            {activeView === 'discover' && (
              <div ref={catSidebarRef} className="hidden w-[185px] shrink-0 overflow-y-auto border-r border-white/[0.06] p-3 md:block">
                <div className="mb-2.5 px-2 text-[12px] font-medium text-white/55">
                  Categories
                </div>
                <div className="space-y-0.5">
                  {DISCOVER_CATEGORIES.map((cat) => {
                    const count =
                      cat === 'All'
                        ? discoverCategoryCounts.All || 0
                        : discoverCategoryCounts[cat.toLowerCase()] || 0;
                    const active = activeCategory === cat;
                    return (
                      <button
                        key={cat}
                        onClick={() => setActiveCategory(cat)}
                        className={`flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-[12px] transition-colors ${
                          active
                            ? 'bg-[#361b1e] font-semibold text-[#f87171]'
                            : 'text-white/70 hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        <span className="truncate">{cat}</span>
                        <span className={active ? 'text-[#f87171]' : 'text-white/40'}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Main Scrollable Content (keyed by view to prevent cross-tab image bleed) */}
            <div
              ref={scrollContainerRef}
              key={`${activeView}-${activeCollectionId}-${activeSiteFilter}`}
              onContextMenu={(e) => {
                if (activeView === 'collections' || activeView === 'library') {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({ type: 'workspace', x: e.clientX, y: e.clientY });
                }
              }}
              className="flex-1 overflow-y-auto p-4"
            >
              {activeView === 'projects' ? (
                <ProjectsView
                  projects={workspaceProjects}
                  collections={workspaceCollections}
                  prompts={workspacePrompts}
                  items={allCombinedItems}
                  collectionItemsMap={collectionItemsMap}
                  workspace={activeWorkspace}
                  onProjectsChanged={loadVault}
                  onSelectItem={setSelectedItem}
                  showToast={showToast}
                />
              ) : activeView === 'library' ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#18181b] p-1">
                      <button
                        type="button"
                        onClick={() => setLibrarySubTab('all')}
                        className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                          librarySubTab === 'all'
                            ? 'bg-white/[0.1] text-white shadow-sm'
                            : 'text-white/55 hover:text-white/85'
                        }`}
                      >
                        <ImageIcon className="size-3.5" />
                        <span>All Saved</span>
                        <span className="rounded-md bg-white/10 px-1.5 py-0.2 font-mono text-[10px]">
                          {workspaceItems.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLibrarySubTab('xbookmarks')}
                        className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                          librarySubTab === 'xbookmarks'
                            ? 'bg-white/[0.1] text-white shadow-sm'
                            : 'text-white/55 hover:text-white/85'
                        }`}
                      >
                        <Inbox className="size-3.5 text-[#38bdf8]" />
                        <span>X Bookmarks</span>
                        {xBookmarksReviewCount > 0 && (
                          <span className="rounded-md bg-[#0ea5e9]/20 px-1.5 py-0.2 font-mono text-[10px] text-[#38bdf8]">
                            {xBookmarksReviewCount}
                          </span>
                        )}
                      </button>
                    </div>
                  </div>

                  {librarySubTab === 'xbookmarks' ? (
                    <XBookmarksView
                      initialSubTab={xBookmarksInitialTab}
                      collections={workspaceCollections}
                      workspace={activeWorkspace}
                      aiStatus={aiStatus}
                      onVaultChanged={loadVault}
                      onNavigateView={(view) => {
                        setActiveView(view);
                        setActiveCollectionId('');
                      }}
                      onOpenSettings={(tabName = 'x') => {
                        setSettingsInitialTab(tabName);
                        setShowSettings(true);
                      }}
                      showToast={showToast}
                    />
                  ) : filteredItems.length === 0 ? (
                    <div className="flex h-[52vh] flex-col items-center justify-center text-center">
                      <p className="text-[14px] font-semibold text-white/80">Your library is empty</p>
                      <p className="mt-1 text-[12px] text-white/40">
                        Save items from Discover, wrap links, or import X Bookmarks.
                      </p>
                    </div>
                  ) : (
                    <MasonryGrid
                      items={visibleItems}
                      cardDensity={cardDensity}
                      scrollContainerRef={scrollContainerRef}
                      savedMediaSet={savedMediaSet}
                      selectedIds={selectedIds}
                      inCollectionView={false}
                      onSelect={setSelectedItem}
                      onToggleSelect={toggleSelectItem}
                      onCopyHex={handleCopyHex}
                      onContextMenu={handleCardContextMenu}
                      onQuickSave={handleCardContextMenu}
                      onQuickHoldAction={handleQuickHoldAction}
                    />
                  )}
                </div>
              ) : activeView === 'aitools' ? (
                <AiToolsView
                  activeTab={aiToolsTab}
                  onTabChange={setAiToolsTab}
                  skills={skills}
                  mcps={mcps}
                  setMcps={setMcps}
                  prompts={workspacePrompts}
                  setPrompts={setPrompts}
                  mcpInfo={mcpInfo}
                  activeWorkspace={activeWorkspace}
                  categories={DISCOVER_CATEGORIES}
                  loadVault={loadVault}
                  onSelectSkill={setSelectedSkill}
                  showToast={showToast}
                />
              ) : activeView === 'sites' ? (
                /* Sites Collection View */
                <div className="space-y-4">
                  <div className="flex items-center justify-end">
                    <button
                      onClick={() => setCreatingSite((v) => !v)}
                      className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
                    >
                      <Plus className="size-3.5" />
                      <span>Add Site</span>
                    </button>
                  </div>

                  {creatingSite && (
                    <form
                      onSubmit={handleAddSite}
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#222225] p-3"
                    >
                      <input
                        autoFocus
                        value={newSiteUrl}
                        onChange={(e) => setNewSiteUrl(e.target.value)}
                        placeholder="https://example.com"
                        className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none focus:border-[#2563eb]"
                      />
                      <input
                        value={newSiteName}
                        onChange={(e) => setNewSiteName(e.target.value)}
                        placeholder="Site name (optional)"
                        className="w-[180px] rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none focus:border-[#2563eb]"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-[#2563eb] px-4 py-2 text-[12px] font-semibold text-white"
                      >
                        Add & Sync
                      </button>
                    </form>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {sites.map((site) => {
                      let domain = site.url;
                      try {
                        domain = new URL(site.url).hostname.replace(/^www\./, '');
                      } catch {
                        // ignore
                      }
                      return (
                        <div
                          key={site.id}
                          onClick={() => {
                            if (site.url) {
                              window.open(site.url, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className="group flex cursor-pointer flex-col gap-1.5"
                        >
                          {/* Clean Site Card Banner */}
                          <div className="relative aspect-[1.91/1] w-full overflow-hidden rounded-[14px] border border-white/[0.1] bg-[#18181b] transition-all duration-200 group-hover:border-white/25">
                            {site.ogImage ? (
                              <img
                                src={site.ogImage}
                                alt={site.name}
                                loading="lazy"
                                decoding="async"
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center font-mono text-[12px] text-white/30">
                                {domain}
                              </div>
                            )}

                            {/* Bottom-left dark pill badge */}
                            <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 flex items-center justify-between gap-2">
                              <span className="truncate rounded-[6px] bg-black/85 px-2.5 py-1 text-[12px] font-medium text-white">
                                {site.name}
                              </span>
                            </div>

                            {/* Top-right Delete button on hover */}
                            <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteSite(site.id);
                                }}
                                className="rounded-lg bg-black/75 p-1.5 text-white/85 hover:bg-red-500/80 hover:text-white"
                                title="Remove site"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : isCollectionLanding ? (
                /* Collections Landing with Spotify-style 2x2 Collage Covers */
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] text-white/55">
                      Organize your saved visual references into multi-collection boards.
                    </p>
                    <button
                      onClick={() => setCreatingCollection(true)}
                      className="flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[12px] font-semibold text-[#141414] hover:opacity-90"
                    >
                      <Plus className="size-3.5" />
                      <span>New Collection</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {[...workspaceCollections]
                    .sort((a, b) => {
                      if (sortOrder === 'az') return (a.name || '').localeCompare(b.name || '');
                      if (sortOrder === 'za') return (b.name || '').localeCompare(a.name || '');
                      if (sortOrder === 'most') {
                        const ca = (collectionItemsMap.get(a.id) || []).length;
                        const cb = (collectionItemsMap.get(b.id) || []).length;
                        return cb - ca;
                      }
                      return 0;
                    })
                    .map((col) => {
                    const colItems = collectionItemsMap.get(col.id) || [];
                    const isRenaming = renamingColId === col.id;
                    return (
                      <div
                        key={col.id}
                        onClick={() => {
                          if (!isRenaming) setActiveCollectionId(col.id);
                        }}
                        className="group relative flex cursor-pointer flex-col gap-2.5 rounded-[14px] border border-white/[0.07] bg-[#222225] p-2.5 transition-colors hover:border-white/20 hover:bg-[#27272b]"
                      >
                        <div className="relative">
                          <CollectionCover colItems={colItems} />
                          {col.isSmart && (
                            <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-purple-600/90 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white shadow">
                              <Sparkles className="size-2.5" />
                              SMART
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-1 px-1 pb-1">
                          <div className="min-w-0 flex-1">
                            {isRenaming ? (
                              <form
                                onClick={(e) => e.stopPropagation()}
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleRenameCollection(col.id, renamingColName);
                                }}
                              >
                                <input
                                  autoFocus
                                  value={renamingColName}
                                  onChange={(e) => setRenamingColName(e.target.value)}
                                  onBlur={() => handleRenameCollection(col.id, renamingColName)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      e.stopPropagation();
                                      setRenamingColId('');
                                    }
                                  }}
                                  className="w-full rounded bg-[#141416] px-1.5 py-0.5 text-[13px] font-semibold text-white outline-none ring-1 ring-[#3b82f6]"
                                />
                              </form>
                            ) : (
                              <div
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setRenamingColId(col.id);
                                  setRenamingColName(col.name);
                                }}
                                title="Double-click to rename"
                                className="truncate text-[13px] font-semibold text-white"
                              >
                                {col.name}
                              </div>
                            )}
                            <div className="text-[11px] text-white/45">
                              {colItems.length} item{colItems.length === 1 ? '' : 's'}
                            </div>
                          </div>
                          <div className="hidden items-center gap-0.5 group-hover:flex">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingColId(col.id);
                                setRenamingColName(col.name);
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] text-white/55 hover:bg-white/10 hover:text-white"
                              title="Rename collection"
                            >
                              Rename
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteCollection(col.id);
                              }}
                              className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-red-400"
                              title="Delete collection"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Inline New Collection form */}
                  {creatingCollection && (
                    <form
                      onSubmit={handleCreateCollection}
                      className="flex h-[222px] flex-col items-center justify-center gap-3 rounded-[14px] border border-dashed border-white/25 bg-[#202023] p-4"
                    >
                      <input
                        autoFocus
                        value={newColName}
                        onChange={(e) => setNewColName(e.target.value)}
                        placeholder="Collection name..."
                        className="w-full rounded-lg border border-white/15 bg-[#141416] px-3 py-2 text-[13px] text-white outline-none focus:border-white/40"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCreatingCollection(false);
                            setPendingSaveItem(null);
                          }}
                          className="rounded-lg px-3 py-1 text-[12px] text-white/60 hover:bg-white/10"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded-lg bg-white px-3 py-1 text-[12px] font-semibold text-[#141414]"
                        >
                          Create
                        </button>
                      </div>
                    </form>
                  )}
                  </div>
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center pb-12 text-center">
                  <Bookmark className="mb-3 size-8 text-white/35" />
                  <h2 className="text-[15px] font-semibold text-white">
                    {hasActiveFilters
                      ? 'No resources match your active filters'
                      : activeView === 'discover'
                      ? discoverLoading
                        ? 'Discovering visual resources...'
                        : 'No discovered resources yet'
                      : activeView === 'library'
                      ? 'Your library is empty'
                      : 'This collection is empty'}
                  </h2>
                  <p className="mt-1 max-w-md text-[12px] text-white/50">
                    {hasActiveFilters
                      ? 'Try clearing or adjusting your filters to see more resources.'
                      : activeView === 'discover'
                      ? 'Click Refresh to crawl your configured design libraries, or add new sites in the Sites tab.'
                      : 'Press Ctrl+V to paste screenshots or links, drag & drop files, or right-click here.'}
                  </p>
                  {hasActiveFilters && (
                    <button
                      onClick={clearAllFilters}
                      className="mt-4 rounded-full bg-white px-4 py-1.5 text-[12px] font-semibold text-[#141414] hover:opacity-90"
                    >
                      Clear Filters
                    </button>
                  )}
                  {!hasActiveFilters && activeView === 'discover' && !discoverLoading && (
                    <button
                      onClick={() => loadDiscover(true)}
                      className="mt-4 flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-[12px] font-semibold text-[#141414] hover:opacity-90"
                    >
                      <RefreshCw className="size-3.5" />
                      <span>Refresh Discover</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <MasonryGrid
                    items={visibleItems}
                    cardDensity={cardDensity}
                    scrollContainerRef={scrollContainerRef}
                    savedMediaSet={savedMediaSet}
                    selectedIds={selectedIds}
                    inCollectionView={activeView === 'collections' && Boolean(activeCollectionId)}
                    onSelect={setSelectedItem}
                    onToggleSelect={toggleSelectItem}
                    onCopyHex={handleCopyHex}
                    onContextMenu={handleCardContextMenu}
                    onQuickSave={handleCardContextMenu}
                    onQuickHoldAction={handleQuickHoldAction}
                  />
                  {visibleCount < filteredItems.length && (
                    <div ref={loadMoreRef} className="h-10 w-full" />
                  )}
                </>
              )}
            </div>
          </div>
        </main>

        {showAskPanel && (
          <AskLibraryPanel
            activeViewLabel={currentMeta.label}
            activeViewDotColor={currentMeta.color}
            items={items}
            onClose={() => setShowAskPanel(false)}
            onSelectItem={setSelectedItem}
          />
        )}
      </div>
      )}

      {/* Right-Click Context Menu */}
      <ContextMenu
        menu={contextMenu}
        collections={workspaceCollections}
        activeCollectionId={activeView === 'collections' ? activeCollectionId : ''}
        selectedIds={selectedIds}
        onClose={() => setContextMenu(null)}
        onNewCollection={(itemToSave) => {
          setPendingSaveItem(itemToSave || null);
          setActiveView('collections');
          setActiveCollectionId('');
          setCreatingCollection(true);
        }}
        onUpload={() => setNewModalTab('media')}
        onWrapLink={() => setNewModalTab('link')}
        onSaveToCollection={handleSaveToCollection}
        onMoveToCollection={handleMoveToCollection}
        onRemoveFromCollection={handleRemoveFromCollection}
        onToggleSelect={toggleSelectItem}
        onHideItems={handleHideItems}
        onAnalyzeItem={handleReanalyze}
        onDeleteItem={handleDeleteItem}
        onDeleteBulk={handleDeleteBulk}
        onCopyUrl={(url) => {
          navigator.clipboard.writeText(url).catch(() => {});
          showToast('Copied source URL');
        }}
      />

      {/* Drag & Drop Overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75">
          <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-[#3b82f6] bg-[#1a1a1d] px-12 py-10 text-center">
            <Upload className="mb-3 size-9 text-[#60a5fa]" />
            <div className="text-[16px] font-semibold text-white">Drop to upload locally</div>
            <div className="mt-1 text-[12px] text-white/55">
              Images, videos, or social links
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {showSearchModal && (
        <CommandSearchModal
          items={allCombinedItems}
          collections={workspaceCollections}
          sites={sites}
          skills={skills}
          mcps={mcps}
          prompts={workspacePrompts}
          onClose={() => setShowSearchModal(false)}
          onSelectItem={setSelectedItem}
          onSaveToCollection={handleSaveToCollection}
          showToast={showToast}
          onNavigate={(view, targetId, isSiteFilter = false) => {
            setActiveView(view);
            if (view === 'discover') {
              if (isSiteFilter) {
                setActiveSiteFilter(targetId || '');
                setActiveCategory('All');
              } else {
                setActiveSiteFilter('');
                setActiveCategory(targetId || 'All');
              }
              setActiveCollectionId('');
            } else {
              setActiveSiteFilter('');
              setActiveCollectionId(targetId || '');
            }
          }}
        />
      )}

      {newModalTab && (
        <NewItemModal
          defaultTab={newModalTab}
          collections={workspaceCollections}
          onClose={() => setNewModalTab(null)}
          onIngestLink={handleIngestLink}
          onUploadFiles={handleFilesUpload}
        />
      )}

      {selectedItem && (
        <InspectorModal
          item={selectedItem}
          collections={workspaceCollections}
          allItems={allCombinedItems}
          isSaved={
            Boolean(selectedItem.isDiscover) &&
            (savedMediaSet.has(selectedItem.mediaUrl) ||
              (selectedItem.sourceUrl && savedMediaSet.has(`${selectedItem.sourceUrl}::${(selectedItem.title || '').toLowerCase()}`)))
          }
          onClose={() => setSelectedItem(null)}
          onUpdate={handleUpdateItem}
          onDelete={handleDeleteItem}
          onReanalyze={handleReanalyze}
          onSaveToCollection={handleSaveToCollection}
          onSelectItem={setSelectedItem}
          onCopyHex={handleCopyHex}
          showToast={showToast}
        />
      )}

      {showFilterModal && (
        <FilterModal
          items={activeView === 'discover' ? discoverItems : workspaceItems}
          selectedCategories={filterCategories}
          setSelectedCategories={setFilterCategories}
          selectedSections={filterSections}
          setSelectedSections={setFilterSections}
          selectedStyles={filterStyles}
          setSelectedStyles={setFilterStyles}
          selectedMotions={filterMotions}
          setSelectedMotions={setFilterMotions}
          selectedMediaTypes={filterMediaTypes}
          setSelectedMediaTypes={setFilterMediaTypes}
          selectedSources={filterSources}
          setSelectedSources={setFilterSources}
          selectedTags={filterTags}
          setSelectedTags={setFilterTags}
          filteredCount={filteredItems.length}
          onSaveSmartCollection={handleSaveSmartCollection}
          onClose={() => setShowFilterModal(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          initialTab={settingsInitialTab}
          settings={settings}
          onSave={handleSaveSettings}
          onRefreshAi={async () => {
            await refreshAi();
            await loadSetupChecklist();
          }}
          onVaultChanged={loadVault}
          showToast={showToast}
          onClose={() => {
            setShowSettings(false);
            loadSetupChecklist();
          }}
        />
      )}

      {showSetupChecklist && (
        <SetupChecklistPopover
          checklist={setupChecklist}
          onClose={() => setShowSetupChecklist(false)}
          onRefresh={loadSetupChecklist}
          onAction={(action) => {
            if (action === 'settings:ai') {
              setSettingsInitialTab('ai');
              setShowSettings(true);
            } else if (action === 'settings:mcp') {
              setSettingsInitialTab('mcp');
              setShowSettings(true);
            } else if (action === 'xbookmarks:extension') {
              setSettingsInitialTab('x');
              setShowSettings(true);
            } else if (action === 'xbookmarks') {
              setXBookmarksInitialTab('review');
              setActiveView('library');
              setLibrarySubTab('xbookmarks');
              setActiveCollectionId('');
            }
          }}
          onToggleStepManual={async (stepId, nextDone) => {
            const prevMap = settings?.setupChecklistDone || {};
            const nextMap = { ...prevMap, [stepId]: nextDone };
            setSettings((prev) => ({ ...prev, setupChecklistDone: nextMap }));
            await fetch('/api/settings', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ setupChecklistDone: nextMap }),
            }).catch(() => {});
            await loadSetupChecklist();
          }}
          onToggleDismissBadge={async (dismissed) => {
            setSettings((prev) => ({ ...prev, setupChecklistDismissed: dismissed }));
            await fetch('/api/settings', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ setupChecklistDismissed: dismissed }),
            }).catch(() => {});
            await loadSetupChecklist();
          }}
        />
      )}

      {selectedSkill && (
        <div
          onClick={() => setSelectedSkill(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[80vh] w-full max-w-[680px] flex-col overflow-hidden rounded-[16px] border border-white/[0.1] bg-[#1a1a1d] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
              <div>
                <div className="text-[14px] font-semibold text-white">{selectedSkill.name}</div>
                <div className="font-mono text-[11px] text-white/45">{selectedSkill.path}</div>
              </div>
              <button
                onClick={() => setSelectedSkill(null)}
                className="rounded-lg px-2.5 py-1 text-[12px] text-white/60 hover:bg-white/10 hover:text-white"
              >
                Close
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-white/80">
              {selectedSkill.content || selectedSkill.description}
            </pre>
          </div>
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="fixed bottom-4 left-1/2 z-[75] flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/[0.14] bg-[#1c1c1f]/95 px-4 py-2 text-[12px] text-white shadow-[0_16px_48px_rgba(0,0,0,0.8)]">
          <span className="font-semibold text-[#60a5fa]">{selectedIds.size} selected</span>
          <span className="h-3.5 w-px bg-white/15" />
          <button
            type="button"
            onClick={(e) => {
              const pool = activeView === 'discover' ? discoverItems : workspaceItems;
              const selectedList = pool.filter((p) => selectedIds.has(p.id));
              if (selectedList.length === 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setContextMenu({
                type: 'item',
                item: selectedList[0],
                items: selectedList,
                x: Math.round(rect.left),
                y: Math.round(rect.top - 260),
              });
            }}
            className="rounded-full bg-white/[0.08] px-3 py-1 font-medium text-white hover:bg-white/[0.15]"
          >
            Collections / Actions
          </button>
          {activeView === 'collections' && activeCollectionId && (
            <button
              type="button"
              onClick={() => {
                const selectedList = workspaceItems.filter((p) => selectedIds.has(p.id));
                handleRemoveFromCollection(selectedList, activeCollectionId);
              }}
              className="rounded-full bg-amber-500/20 px-3 py-1 font-medium text-amber-300 hover:bg-amber-500/30"
            >
              Remove
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const pool = activeView === 'discover' ? discoverItems : workspaceItems;
              const selectedList = pool.filter((p) => selectedIds.has(p.id));
              handleHideItems(selectedList);
            }}
            className="rounded-full bg-white/[0.06] px-3 py-1 font-medium text-white/80 hover:bg-white/[0.14]"
          >
            Hide
          </button>
          {activeView !== 'discover' && (
            <button
              type="button"
              onClick={() => {
                const selectedList = workspaceItems.filter((p) => selectedIds.has(p.id));
                handleDeleteBulk(selectedList);
              }}
              className="rounded-full bg-red-500/20 px-3 py-1 font-medium text-red-300 hover:bg-red-500/30"
            >
              Delete
            </button>
          )}
          <button
            type="button"
            onClick={clearSelection}
            className="ml-1 rounded-full px-2 py-1 text-white/50 hover:bg-white/10 hover:text-white"
            title="Clear selection"
          >
            ✕
          </button>
        </div>
      )}

      {toast && (
        <div ref={toastRef} className="fixed right-4 bottom-4 z-[80] rounded-lg border border-white/10 bg-[#242428] px-3.5 py-2 text-[12px] font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
