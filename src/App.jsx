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
  SlidersHorizontal,
  LayoutGrid,
} from 'lucide-react';
import TitleBar from './components/TitleBar';
import Sidebar from './components/Sidebar';
import MasonryCard from './components/MasonryCard';
import InspectorModal from './components/InspectorModal';
import CommandSearchModal from './components/CommandSearchModal';
import AskLibraryPanel from './components/AskLibraryPanel';
import SettingsModal from './components/SettingsModal';
import NewItemModal from './components/NewItemModal';
import ContextMenu from './components/ContextMenu';
import FilterModal from './components/FilterModal';
import { extractPaletteFromSource } from './utils/colors';

const DISCOVER_CATEGORIES = [
  'All',
  'Landing page',
  'UI component',
  'Branding',
  'Mobile app',
  'SaaS',
  'Launch video',
  'Illustration',
];

const VIEW_META = {
  discover: { label: 'Discover', icon: Globe, color: '#ef4444' },
  library: { label: 'My Library', icon: ImageIcon, color: '#10b981' },
  collections: { label: 'Collections', icon: Bookmark, color: '#f97316' },
  sites: { label: 'Sites', icon: Layers, color: '#3b82f6' },
  skills: { label: 'Skills', icon: Wrench, color: '#22c55e' },
  mcps: { label: 'MCPs', icon: Terminal, color: '#a855f7' },
  prompts: { label: 'Prompts', icon: FileText, color: '#eab308' },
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
  const [crawlCoverage, setCrawlCoverage] = useState({});
  const [resumingCrawl, setResumingCrawl] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [collections, setCollections] = useState([]);
  const [sites, setSites] = useState([]);
  const [skills, setSkills] = useState([]);
  const [mcps, setMcps] = useState([]);
  const [prompts, setPrompts] = useState([]);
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
  const [filterMediaTypes, setFilterMediaTypes] = useState([]);
  const [filterSources, setFilterSources] = useState([]);
  const [filterTags, setFilterTags] = useState([]);

  const [selectedItem, setSelectedItem] = useState(null);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [newModalTab, setNewModalTab] = useState(null); // null | 'media' | 'link'
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [renamingColId, setRenamingColId] = useState('');
  const [renamingColName, setRenamingColName] = useState('');
  const [pendingSaveItem, setPendingSaveItem] = useState(null);
  const [newColName, setNewColName] = useState('');
  const [lastCollectionId, setLastCollectionId] = useState('');
  const [contextMenu, setContextMenu] = useState(null);

  const [isDragging, setIsDragging] = useState(false);
  const [toast, setToast] = useState(null);
  const [visibleCount, setVisibleCount] = useState(60);

  const dragCounter = useRef(0);
  const loadMoreRef = useRef(null);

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

  const showToast = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const loadVault = useCallback(async () => {
    try {
      const [vaultRes, healthRes, skillsRes, mcpRes] = await Promise.all([
        fetch('/api/vault'),
        fetch('/api/health'),
        fetch('/api/skills'),
        fetch('/api/mcp/info'),
      ]);
      if (vaultRes.ok) {
        const data = await vaultRes.json();
        setItems(data.items || []);
        setCollections(data.collections || []);
        setSites(data.sites || []);
        setMcps(data.mcps || []);
        setPrompts(data.prompts || []);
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

  const loadDiscover = useCallback(
    async (refresh = false) => {
      setDiscoverLoading(true);
      try {
        const res = await fetch(`/api/discover${refresh ? '?refresh=1' : ''}`);
        if (res.ok) {
          const data = await res.json();
          const list = data.items || [];
          setDiscoverItems(list);
          loadCoverage();
          if (refresh) {
            showToast(`Discover refreshed (${list.length} items)`);
          }
        } else if (refresh) {
          showToast('Failed to refresh Discover');
        }
      } catch {
        if (refresh) showToast('Could not reach local backend');
      } finally {
        setDiscoverLoading(false);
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
  const handleSaveToCollection = useCallback(
    async (item, collectionId) => {
      if (collectionId) setLastCollectionId(collectionId);
      try {
        if (item.isDiscover) {
          const res = await fetch('/api/discover/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ item, collectionId, workspace: activeWorkspace }),
          });
          if (!res.ok) {
            showToast('Failed to save resource');
            return;
          }
          const data = await res.json();
          const colName = collections.find((c) => c.id === collectionId)?.name || 'Collection';
          if (data.duplicate) {
            showToast(`Already in "${colName}"`);
            return;
          }
          setItems((prev) => (prev.some((it) => it.id === data.item.id) ? prev : [data.item, ...prev]));
          showToast(`Saved to "${colName}"`);
        } else {
          const res = await fetch(`/api/items/${item.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ collectionId }),
          });
          if (!res.ok) {
            showToast('Failed to move resource');
            return;
          }
          const updated = await res.json();
          setItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)));
          const colName = collections.find((c) => c.id === collectionId)?.name || 'Collection';
          showToast(`Moved to "${colName}"`);
        }
      } catch {
        showToast('Could not reach local backend');
      }
    },
    [activeWorkspace, collections, showToast]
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
        setSelectedItem(null);
        setSelectedSkill(null);
        setShowSearchModal(false);
        setShowFilterModal(false);
        setShowSettings(false);
        setNewModalTab(null);
        setCreatingCollection(false);
        setRenamingColId('');
        setContextMenu(null);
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
  const handleUpdateItem = useCallback(async (id, patch) => {
    const res = await fetch(`/api/items/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const updated = await res.json();
      setItems((prev) => prev.map((it) => (it.id === id ? updated : it)));
      setSelectedItem((prev) => (prev?.id === id ? updated : prev));
    }
  }, []);

  const handleToggleFavorite = useCallback(
    (it) => handleUpdateItem(it.id, { favorite: !it.favorite }),
    [handleUpdateItem]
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
    const res = await fetch(`/api/items/${id}/analyze`, { method: 'POST' });
    if (res.ok) {
      const updated = await res.json();
      setItems((prev) => prev.map((it) => (it.id === id ? updated : it)));
      setSelectedItem(updated);
      showToast(`Analyzed via ${updated.aiSource}`);
    }
  };

  const handleCopyHex = useCallback(
    (hex) => {
      navigator.clipboard.writeText(hex);
      showToast(`Copied ${hex}`);
    },
    [showToast]
  );

  const handleCreateCollection = async (e) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    const colors = ['#f97316', '#3b82f6', '#22c55e', '#a855f7', '#ec4899'];
    const color = colors[collections.length % colors.length];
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
      nextSettings.enableDribbble !== settings?.enableDribbble ||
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

  // Filtered items
  const filteredItems = useMemo(() => {
    let list = activeView === 'discover' ? discoverItems : workspaceItems;

    if (activeView === 'discover') {
      if (activeSiteFilter) {
        list = list.filter((it) => it.siteId === activeSiteFilter);
      }
      if (activeCategory !== 'All') {
        list = list.filter(
          (it) => (it.category || '').toLowerCase() === activeCategory.toLowerCase()
        );
      }
    } else if (activeView === 'collections' && activeCollectionId) {
      list = list.filter((it) =>
        Array.isArray(it.collectionIds)
          ? it.collectionIds.includes(activeCollectionId)
          : it.collectionId === activeCollectionId
      );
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
      list = list.filter((it) =>
        filterCategories.includes(it.category || 'UI component')
      );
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
      list = list.filter((it) =>
        (it.tags || []).some((tag) => filterTags.includes(tag))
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
    filterMediaTypes,
    filterSources,
    filterTags,
  ]);

  useEffect(() => {
    setVisibleCount(60);
  }, [
    activeView,
    activeCategory,
    activeCollectionId,
    activeSiteFilter,
    mediaFilter,
    sortOrder,
    filterCategories,
    filterMediaTypes,
    filterSources,
    filterTags,
  ]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filteredItems.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((c) => Math.min(filteredItems.length, c + 60));
        }
      },
      { rootMargin: '400px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filteredItems.length]);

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
    const counts = { All: discoverItems.length };
    for (const it of discoverItems) {
      const cat = (it.category || '').toLowerCase();
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [discoverItems]);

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
    return map;
  }, [workspaceItems]);

  const handleCardContextMenu = useCallback((e, it) => {
    setContextMenu({ type: 'item', item: it, x: e.clientX, y: e.clientY });
  }, []);

  const handleToggleSidebar = useCallback(() => setSidebarCollapsed((v) => !v), []);

  const handleSelectView = useCallback((view, colId = '') => {
    setActiveView(view);
    setActiveCollectionId(colId);
    if (view !== 'discover') setActiveSiteFilter('');
  }, []);

  const hasActiveFilters =
    filterCategories.length > 0 ||
    filterMediaTypes.length > 0 ||
    filterSources.length > 0 ||
    filterTags.length > 0 ||
    mediaFilter !== 'all' ||
    (activeView === 'discover' && (activeCategory !== 'All' || Boolean(activeSiteFilter)));

  const clearAllFilters = () => {
    setFilterCategories([]);
    setFilterMediaTypes([]);
    setFilterSources([]);
    setFilterTags([]);
    setMediaFilter('all');
    if (activeView === 'discover') {
      setActiveCategory('All');
      setActiveSiteFilter('');
    }
  };

  const gridColsClass =
    cardDensity <= 2
      ? 'columns-1 sm:columns-2'
      : cardDensity === 3
      ? 'columns-1 sm:columns-2 lg:columns-3'
      : cardDensity === 4
      ? 'columns-1 sm:columns-2 lg:columns-3 xl:columns-4'
      : cardDensity === 5
      ? 'columns-2 sm:columns-3 lg:columns-4 xl:columns-5'
      : 'columns-2 sm:columns-3 lg:columns-5 xl:columns-6';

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
          setActiveView={handleSelectView}
          collections={workspaceCollections}
          myItemsCount={workspaceItems.length}
          sites={sites}
          skillsCount={skills.length}
          mcpsCount={mcps.length}
          promptsCount={workspacePrompts.length}
          workspaceName={settings?.workspaceName || 'My Workspace'}
          workspaces={settings?.workspaces || ['My Workspace']}
          onSelectWorkspace={(ws) => {
            const next = { ...settings, workspaceName: ws };
            setSettings(next);
            setActiveCollectionId('');
            fetch('/api/settings', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ workspaceName: ws }),
            }).catch(() => {});
          }}
          onCreateWorkspace={(ws) => {
            const existing = settings?.workspaces || ['My Workspace'];
            const nextList = existing.includes(ws) ? existing : [...existing, ws];
            const next = { ...settings, workspaceName: ws, workspaces: nextList };
            setSettings(next);
            setActiveCollectionId('');
            fetch('/api/settings', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ workspaceName: ws, workspaces: nextList }),
            }).catch(() => {});
            showToast(`Switched to "${ws}"`);
          }}
          aiStatus={aiStatus}
          onOpenSearch={() => setShowSearchModal(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenNew={() => setNewModalTab('media')}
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
                <button
                  onClick={() => loadDiscover(true)}
                  disabled={discoverLoading}
                  title="Refresh Discover Feed"
                  className="flex items-center gap-1.5 rounded-md border border-white/[0.08] bg-[#252528] px-2.5 py-1 text-[11px] text-white/80 hover:bg-[#2f2f34]"
                >
                  <RefreshCw className={`size-3 ${discoverLoading ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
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
                  className="kuro-slider hidden w-20 sm:block"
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
              <div className="hidden w-[185px] shrink-0 overflow-y-auto border-r border-white/[0.06] p-3 md:block">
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
              {activeView === 'skills' ? (
                /* Skills View */
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-1 items-center gap-2 min-w-[260px]">
                      <input
                        value={skillUrlInput}
                        onChange={(e) => setSkillUrlInput(e.target.value)}
                        placeholder="Paste SKILL.md URL (e.g. https://monid.ai/SKILL.md)..."
                        className="flex-1 rounded-lg border border-white/10 bg-[#222225] px-3 py-2 font-mono text-[12px] text-white outline-none focus:border-[#22c55e]"
                      />
                      <button
                        disabled={!skillUrlInput.trim()}
                        onClick={async () => {
                          const r = await fetch('/api/skills/install', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ url: skillUrlInput.trim() }),
                          });
                          const d = await r.json();
                          if (d.ok) {
                            setSkillUrlInput('');
                            showToast(`Installed skill "${d.folder}"`);
                            loadVault();
                          } else {
                            showToast(d.error || 'Failed to install skill');
                          }
                        }}
                        className="rounded-lg bg-[#22c55e] px-3.5 py-2 text-[12px] font-semibold text-[#0d1f12] hover:bg-[#16a34a] disabled:opacity-40"
                      >
                        Install Skill
                      </button>
                    </div>
                    <button
                      onClick={() => setCreatingSkill((v) => !v)}
                      className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#252528] px-3 py-2 text-[12px] font-semibold text-white hover:bg-[#2f2f34]"
                    >
                      <Plus className="size-3.5" />
                      <span>Create Skill</span>
                    </button>
                  </div>

                  {creatingSkill && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!newSkillName.trim()) return;
                        const r = await fetch('/api/skills/install', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            name: newSkillName,
                            description: newSkillDesc,
                            instructions: newSkillBody,
                          }),
                        });
                        if (r.ok) {
                          setNewSkillName('');
                          setNewSkillDesc('');
                          setNewSkillBody('');
                          setCreatingSkill(false);
                          showToast('Created custom skill');
                          loadVault();
                        }
                      }}
                      className="space-y-2.5 rounded-xl border border-white/10 bg-[#222225] p-4"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          autoFocus
                          value={newSkillName}
                          onChange={(e) => setNewSkillName(e.target.value)}
                          placeholder="Skill name (e.g. my-design-rules)"
                          className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                        />
                        <input
                          value={newSkillDesc}
                          onChange={(e) => setNewSkillDesc(e.target.value)}
                          placeholder="Short description"
                          className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                        />
                      </div>
                      <textarea
                        rows={3}
                        value={newSkillBody}
                        onChange={(e) => setNewSkillBody(e.target.value)}
                        placeholder="Markdown instructions for the AI..."
                        className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setCreatingSkill(false)}
                          className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded-lg bg-[#22c55e] px-4 py-1.5 text-[12px] font-semibold text-[#0d1f12]"
                        >
                          Save Skill
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {skills.map((sk) => (
                      <div
                        key={sk.id}
                        onClick={() => setSelectedSkill(sk)}
                        className="flex cursor-pointer flex-col justify-between rounded-[12px] border border-white/[0.08] bg-[#222225] p-4 transition-colors hover:border-white/20 hover:bg-[#26262a]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-[14px] font-semibold text-white">
                                {sk.name}
                              </span>
                              <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-white/60">
                                {sk.scope}
                              </span>
                            </div>
                            {sk.scope === 'local' && (
                              <button
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await fetch(`/api/skills/${sk.folder}`, { method: 'DELETE' });
                                  loadVault();
                                }}
                                className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-red-400"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-white/55">
                            {sk.description}
                          </p>
                        </div>
                        <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-white/45">
                          <span className="truncate font-mono text-[10px]">{sk.folder}/SKILL.md</span>
                          <span className="shrink-0 text-[#4ade80]">View →</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : activeView === 'mcps' ? (
                /* MCPs View */
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] text-white/55">
                      Manage your MCP servers and copy ready-to-send setup prompts for Claude, Cursor, or Antigravity.
                    </p>
                    <button
                      onClick={() => setCreatingMcp((v) => !v)}
                      className="flex items-center gap-1.5 rounded-lg bg-[#a855f7] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#9333ea]"
                    >
                      <Plus className="size-3.5" />
                      <span>Add MCP</span>
                    </button>
                  </div>

                  {creatingMcp && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!newMcpName.trim()) return;
                        const r = await fetch('/api/mcps', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            name: newMcpName,
                            transport: newMcpUrl.startsWith('http') ? 'http' : 'stdio',
                            url: newMcpUrl.startsWith('http') ? newMcpUrl : '',
                            command: newMcpUrl.startsWith('http') ? '' : newMcpUrl,
                            description: newMcpDesc,
                          }),
                        });
                        if (r.ok) {
                          const created = await r.json();
                          setMcps((prev) => [...prev, created]);
                          setNewMcpName('');
                          setNewMcpUrl('');
                          setNewMcpDesc('');
                          setCreatingMcp(false);
                          showToast(`Added MCP "${created.name}"`);
                        }
                      }}
                      className="space-y-2.5 rounded-xl border border-white/10 bg-[#222225] p-4"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          autoFocus
                          value={newMcpName}
                          onChange={(e) => setNewMcpName(e.target.value)}
                          placeholder="MCP Name (e.g. Figma MCP)"
                          className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                        />
                        <input
                          value={newMcpUrl}
                          onChange={(e) => setNewMcpUrl(e.target.value)}
                          placeholder="URL (https://...) or stdio command"
                          className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 font-mono text-[12px] text-white outline-none"
                        />
                      </div>
                      <input
                        value={newMcpDesc}
                        onChange={(e) => setNewMcpDesc(e.target.value)}
                        placeholder="Description"
                        className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setCreatingMcp(false)}
                          className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded-lg bg-[#a855f7] px-4 py-1.5 text-[12px] font-semibold text-white"
                        >
                          Save MCP
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {mcps.map((mcp) => {
                      const promptText = mcp.builtin
                        ? `Please configure the "designmedia" MCP server:\n${mcpInfo.configJson}`
                        : mcp.url
                        ? `Please add the "${mcp.name}" MCP server at URL: ${mcp.url}`
                        : `Please add the "${mcp.name}" MCP server with command: ${mcp.command}`;
                      return (
                        <div
                          key={mcp.id}
                          className="flex flex-col justify-between rounded-[14px] border border-white/[0.08] bg-[#222225] p-4"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-[14px] font-semibold text-white">
                                  {mcp.name}
                                </span>
                                <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-[#c084fc] uppercase">
                                  {mcp.transport}
                                </span>
                              </div>
                              {!mcp.builtin && (
                                <button
                                  onClick={async () => {
                                    await fetch(`/api/mcps/${mcp.id}`, { method: 'DELETE' });
                                    setMcps((prev) => prev.filter((m) => m.id !== mcp.id));
                                  }}
                                  className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-red-400"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="mt-1.5 text-[12px] text-white/55">{mcp.description}</p>
                            <div className="mt-2.5 truncate rounded-lg bg-[#141416] px-2.5 py-1.5 font-mono text-[11px] text-white/75">
                              {mcp.url || mcp.command}
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-end border-t border-white/[0.06] pt-3">
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(promptText);
                                setCopiedMcpId(mcp.id);
                                showToast(`Copied AI setup prompt for ${mcp.name}`);
                                setTimeout(() => setCopiedMcpId(''), 2000);
                              }}
                              className="flex items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.15]"
                            >
                              {copiedMcpId === mcp.id ? (
                                <Check className="size-3 text-emerald-400" />
                              ) : (
                                <Copy className="size-3" />
                              )}
                              <span>
                                {copiedMcpId === mcp.id ? 'Prompt Copied!' : 'Copy Setup Prompt'}
                              </span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : activeView === 'prompts' ? (
                /* Prompts View */
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] text-white/55">
                      Save your best UI, landing page, shader, and design-system prompts for 1-click reuse.
                    </p>
                    <button
                      onClick={() => setCreatingPrompt((v) => !v)}
                      className="flex items-center gap-1.5 rounded-lg bg-[#eab308] px-3 py-1.5 text-[12px] font-semibold text-[#1a1505] hover:bg-[#ca8a04]"
                    >
                      <Plus className="size-3.5" />
                      <span>New Prompt</span>
                    </button>
                  </div>

                  {creatingPrompt && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!newPromptTitle.trim() || !newPromptContent.trim()) return;
                        const r = await fetch('/api/prompts', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            title: newPromptTitle,
                            category: newPromptCategory,
                            content: newPromptContent,
                            workspace: activeWorkspace,
                          }),
                        });
                        if (r.ok) {
                          const created = await r.json();
                          setPrompts((prev) => [created, ...prev]);
                          setNewPromptTitle('');
                          setNewPromptContent('');
                          setCreatingPrompt(false);
                          showToast(`Saved prompt "${created.title}"`);
                        }
                      }}
                      className="space-y-2.5 rounded-xl border border-white/10 bg-[#222225] p-4"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <input
                          autoFocus
                          value={newPromptTitle}
                          onChange={(e) => setNewPromptTitle(e.target.value)}
                          placeholder="Prompt title (e.g. Glassmorphic Pricing)"
                          className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none sm:col-span-2"
                        />
                        <select
                          value={newPromptCategory}
                          onChange={(e) => setNewPromptCategory(e.target.value)}
                          className="rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                        >
                          {DISCOVER_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <textarea
                        rows={4}
                        value={newPromptContent}
                        onChange={(e) => setNewPromptContent(e.target.value)}
                        placeholder="Write or paste your design prompt..."
                        className="w-full rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-[12px] text-white outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setCreatingPrompt(false)}
                          className="rounded-lg px-3 py-1.5 text-[12px] text-white/60 hover:bg-white/10"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="rounded-lg bg-[#eab308] px-4 py-1.5 text-[12px] font-semibold text-[#1a1505]"
                        >
                          Save Prompt
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {workspacePrompts.map((p) => (
                      <div
                        key={p.id}
                        className="flex flex-col justify-between rounded-[14px] border border-white/[0.08] bg-[#222225] p-4"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-[14px] font-semibold text-white">{p.title}</div>
                              <span className="mt-1 inline-block rounded bg-white/[0.07] px-2 py-0.5 font-mono text-[10px] text-[#facc15]">
                                {p.category}
                              </span>
                            </div>
                            <button
                              onClick={async () => {
                                await fetch(`/api/prompts/${p.id}`, { method: 'DELETE' });
                                setPrompts((prev) => prev.filter((x) => x.id !== p.id));
                              }}
                              className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-red-400"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                          <p className="mt-2.5 line-clamp-5 text-[12px] leading-relaxed text-white/75">
                            {p.content}
                          </p>
                        </div>

                        <div className="mt-3 flex justify-end border-t border-white/[0.06] pt-3">
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(p.content);
                              setCopiedPromptId(p.id);
                              showToast(`Copied "${p.title}"`);
                              setTimeout(() => setCopiedPromptId(''), 2000);
                            }}
                            className="flex items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/[0.15]"
                          >
                            {copiedPromptId === p.id ? (
                              <Check className="size-3 text-emerald-400" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                            <span>{copiedPromptId === p.id ? 'Copied!' : 'Copy Prompt'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : activeView === 'sites' ? (
                /* Sites Collection View */
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[12px] text-white/55">
                      Every website added here is crawled for components, landing pages, images, and videos to feed your Discover tab.
                    </p>
                    <div className="flex shrink-0 items-center gap-2">
                      {Object.values(crawlCoverage).some((c) => (c?.remainingPagesCount || c?.unvisitedPagesCount || 0) > 0) && (
                        <button
                          onClick={() => handleResumeCrawl(null)}
                          disabled={resumingCrawl}
                          className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[12px] font-medium text-white/85 hover:bg-white/[0.12] disabled:opacity-50"
                          title="Continue incomplete library crawls"
                        >
                          <RefreshCw className={`size-3.5 ${resumingCrawl ? 'animate-spin' : ''}`} />
                          <span>{resumingCrawl ? 'Continuing...' : 'Continue Incomplete'}</span>
                        </button>
                      )}
                      <button
                        onClick={() => setCreatingSite((v) => !v)}
                        className="flex items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#1d4ed8]"
                      >
                        <Plus className="size-3.5" />
                        <span>Add Site</span>
                      </button>
                    </div>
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
                      const pulledCount = siteItemCounts.get(site.id) || 0;
                      const cov = crawlCoverage[site.id];
                      const remaining = cov?.remainingPagesCount ?? cov?.unvisitedPagesCount ?? 0;
                      const isIncomplete = cov && cov.status !== 'completed' && remaining > 0;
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
                            setActiveSiteFilter(site.id);
                            setActiveCategory('All');
                            setActiveView('discover');
                          }}
                          className="group flex cursor-pointer flex-col gap-1.5"
                        >
                          {/* X / Twitter Link Card Banner */}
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

                            {/* Bottom-left dark pill badge (exact X/Twitter link card style) */}
                            <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 flex items-center justify-between gap-2">
                              <span className="truncate rounded-[6px] bg-black/75 px-2.5 py-1 text-[12px] font-medium text-white backdrop-blur-md">
                                {site.name}
                              </span>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {cov?.status && (
                                  <span
                                    title={`Status: ${cov.status}${remaining > 0 ? ` (${remaining} pages remaining)` : ''}${cov.lastCrawlAt ? ` • Last crawl: ${new Date(cov.lastCrawlAt).toLocaleDateString()}` : ''}`}
                                    className={`rounded-[6px] px-1.5 py-1 font-mono text-[9px] backdrop-blur-md ${
                                      cov.status === 'completed'
                                        ? 'bg-emerald-500/25 text-emerald-300'
                                        : cov.status === 'failed'
                                        ? 'bg-red-500/25 text-red-300'
                                        : 'bg-amber-500/25 text-amber-300'
                                    }`}
                                  >
                                    {cov.status === 'completed' ? 'complete' : remaining > 0 ? `${remaining} left` : cov.status.replace(/_/g, ' ')}
                                  </span>
                                )}
                                <span className="rounded-[6px] bg-black/75 px-2 py-1 font-mono text-[10px] text-white/80 opacity-0 backdrop-blur-md transition-opacity group-hover:opacity-100">
                                  {pulledCount} items
                                </span>
                              </div>
                            </div>

                            {/* Top-right hover actions */}
                            <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                              {isIncomplete && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleResumeCrawl(site.id);
                                  }}
                                  disabled={resumingCrawl}
                                  className="rounded-lg bg-[#2563eb]/90 px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#1d4ed8]"
                                  title={`Continue crawling ${remaining} remaining pages`}
                                >
                                  Continue
                                </button>
                              )}
                              <a
                                href={site.url}
                                target="_blank"
                                rel="noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="rounded-lg bg-black/75 p-1.5 text-white/85 hover:bg-black hover:text-white"
                                title="Open website"
                              >
                                <ExternalLink className="size-3.5" />
                              </a>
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

                          <div className="px-1 text-[12px] text-white/45">
                            From {domain}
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
                        <CollectionCover colItems={colItems} />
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
                  <div className={`masonry-grid ${gridColsClass}`}>
                    {visibleItems.map((item) => (
                      <MasonryCard
                        key={item.id}
                        item={item}
                        isSaved={
                          Boolean(item.isDiscover) &&
                          (savedMediaSet.has(item.mediaUrl) ||
                            (item.sourceUrl && savedMediaSet.has(`${item.sourceUrl}::${(item.title || '').toLowerCase()}`)))
                        }
                        onSelect={setSelectedItem}
                        onToggleFavorite={handleToggleFavorite}
                        onCopyHex={handleCopyHex}
                        onContextMenu={handleCardContextMenu}
                        onQuickSave={handleCardContextMenu}
                        onQuickSaveLast={handleQuickSaveLast}
                      />
                    ))}
                  </div>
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

      {/* Floating Bottom Control Pill (Search / • Filter F • Grid Density 2/3/4) */}
      {showVisualControls && !selectedItem && !showSearchModal && !showFilterModal && !showSettings && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
          <div className="pointer-events-auto relative flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#161618]/95 p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.75)] backdrop-blur-xl">
            <button
              onClick={() => setShowSearchModal(true)}
              className="flex items-center gap-2.5 rounded-full bg-white/[0.06] px-3.5 py-1.5 text-[12px] text-white/70 transition-colors hover:bg-white/[0.12] hover:text-white"
            >
              <Search className="size-3.5" />
              <span>Search...</span>
              <kbd className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-white/50">
                /
              </kbd>
            </button>

            <button
              onClick={() => setShowFilterModal(true)}
              className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
                filterCategories.length +
                  filterMediaTypes.length +
                  filterSources.length +
                  filterTags.length >
                0
                  ? 'bg-white text-[#141414]'
                  : 'bg-white/[0.06] text-white/80 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="size-3.5" />
              <span>Filter</span>
              <kbd className="rounded bg-black/20 px-1.5 py-0.5 font-mono text-[10px]">F</kbd>
            </button>

            <div className="relative">
              <button
                onClick={() => setOpenDropdown((d) => (d === 'density' ? null : 'density'))}
                className="flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-[12px] font-semibold text-white/85 transition-colors hover:bg-white/[0.12] hover:text-white"
                title="Grid columns"
              >
                <LayoutGrid className="size-3.5" />
                <span>{cardDensity}</span>
              </button>

              {openDropdown === 'density' && (
                <div className="absolute right-0 bottom-12 flex items-center gap-1.5 rounded-2xl border border-white/[0.12] bg-[#18181b] p-1.5 shadow-2xl">
                  {[2, 3, 4].map((cols) => (
                    <button
                      key={cols}
                      onClick={() => {
                        setCardDensity(cols);
                        setOpenDropdown(null);
                        fetch('/api/settings', {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ cardDensity: cols }),
                        }).catch(() => {});
                      }}
                      className={`flex h-9 w-11 items-center justify-center rounded-xl border transition-colors ${
                        cardDensity === cols
                          ? 'border-white/50 bg-white text-[#141414]'
                          : 'border-transparent bg-white/[0.06] text-white/60 hover:bg-white/[0.12] hover:text-white'
                      }`}
                      title={`${cols} columns`}
                    >
                      <span className="font-mono text-[12px] font-bold">{cols}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Right-Click Context Menu */}
      <ContextMenu
        menu={contextMenu}
        collections={workspaceCollections}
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
        onAnalyzeItem={handleReanalyze}
        onDeleteItem={handleDeleteItem}
        onCopyUrl={(url) => {
          navigator.clipboard.writeText(url);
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
          selectedMediaTypes={filterMediaTypes}
          setSelectedMediaTypes={setFilterMediaTypes}
          selectedSources={filterSources}
          setSelectedSources={setFilterSources}
          selectedTags={filterTags}
          setSelectedTags={setFilterTags}
          filteredCount={filteredItems.length}
          onClose={() => setShowFilterModal(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onSave={handleSaveSettings}
          onRefreshAi={refreshAi}
          onClose={() => setShowSettings(false)}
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

      {toast && (
        <div className="fixed right-4 bottom-4 z-[80] rounded-lg border border-white/10 bg-[#242428] px-3.5 py-2 text-[12px] font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
