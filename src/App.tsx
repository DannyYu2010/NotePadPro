import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PanelLeft,
  PanelRight,
  Columns2,
  ExternalLink,
  Search,
  Save,
  X,
  Plus,
  FileCode2,
  FileText,
  FileType2,
  StickyNote,
  FolderOpen,
  Sparkles,
  Upload,
  PenTool,
  Copy,
  FilePlus,
  ArrowLeft,
  ArrowRight,
  Settings,
  Presentation,
  Puzzle,
  MessageSquareQuote,
  ChevronDown,
  MoreHorizontal,
  Pin,
  PinOff,
  GripVertical,
  Wrench,
  RotateCcw,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";
import { PluginIcon } from "./components/PluginIcon";
import { Tooltip } from "./components/Tooltip";
import { useI18n } from "./i18n";
import {
  applyTypographyToDom,
  loadTypography,
  type TypographySettings,
} from "./utils/fonts";
import {
  loadEditorSettings,
  saveEditorSettings,
  type EditorSettings,
} from "./utils/editorSettings";
import { Sidebar, type ScratchRetention } from "./components/Sidebar";
import type { SettingsTabId } from "./components/SettingsModal";
import { PluginPanelHost } from "./components/PluginPanelHost";
import { PluginFileHost } from "./components/PluginFileHost";
import type { PendingLineReview } from "./components/ReviewLayer";
import { UpdateModal } from "./components/UpdateModal";
import {
  PluginRuntime,
  loadPluginSafeMode,
  savePluginSafeMode,
  type PluginContextScope,
  type PluginHostBridge,
} from "./plugins/pluginRuntime";
import {
  getBuiltinOfficialBundle,
  getBuiltinOfficialVersion,
  isNewerSemver,
} from "./plugins/officialCatalog";
import {
  checkForAppUpdate,
  loadAutoCheckUpdates,
  loadSkippedVersion,
  saveAutoCheckUpdates,
  saveSkippedVersion,
  type UpdateReleaseInfo,
} from "./utils/updater";
import {
  CodeEditor,
  clearEditorHistory,
  getActiveEditorSelection,
  replaceActiveEditorSelection,
} from "./components/CodeEditor";
import { invalidateLocalImageCache } from "./utils/localImages";
import { OutlineDrawer } from "./components/OutlineDrawer";

// Lazy-load non-plain-text workspaces & infrequent modals so cold start stays ultra-lightweight!
const MarkdownWorkspace = React.lazy(() =>
  import("./components/MarkdownWorkspace").then((m) => ({ default: m.MarkdownWorkspace }))
);
const WhiteboardWorkspace = React.lazy(() =>
  import("./components/WhiteboardWorkspace").then((m) => ({ default: m.WhiteboardWorkspace }))
);
const DocxWorkspace = React.lazy(() =>
  import("./components/DocxWorkspace").then((m) => ({ default: m.DocxWorkspace }))
);
const PptxWorkspace = React.lazy(() =>
  import("./components/PptxWorkspace").then((m) => ({ default: m.PptxWorkspace }))
);
const PdfReadOnlyWorkspace = React.lazy(() =>
  import("./components/PdfReadOnlyWorkspace").then((m) => ({ default: m.PdfReadOnlyWorkspace }))
);
const XlsxReadOnlyWorkspace = React.lazy(() =>
  import("./components/XlsxReadOnlyWorkspace").then((m) => ({ default: m.XlsxReadOnlyWorkspace }))
);
const HugeFileWorkspace = React.lazy(() =>
  import("./components/HugeFileWorkspace").then((m) => ({ default: m.HugeFileWorkspace }))
);
const SettingsModal = React.lazy(() =>
  import("./components/SettingsModal").then((m) => ({ default: m.SettingsModal }))
);
const PluginCenterModal = React.lazy(() =>
  import("./components/PluginCenterModal").then((m) => ({ default: m.PluginCenterModal }))
);
const QuickSearchModal = React.lazy(() =>
  import("./components/QuickSearchModal").then((m) => ({ default: m.QuickSearchModal }))
);
const ReviewLayer = React.lazy(() =>
  import("./components/ReviewLayer").then((m) => ({ default: m.ReviewLayer }))
);

function hasEditableSvgPayload(raw: string): boolean {
  return /<metadata\s+id="np-whiteboard-data">[A-Za-z0-9+/=\s]+<\/metadata>/.test(raw);
}

const DOC_STUDIO_PLUGIN_IDS = new Set([
  "word-studio",
  "ppt-studio",
  "excel-studio",
  "pdf-studio",
]);
const PINNED_PLUGINS_KEY = "notepadpro_pinned_plugins";
const TOOLBOX_ORDER_KEY = "notepadpro_toolbox_order";
const SIDEBAR_OPEN_KEY = "notepadpro_sidebar_open";
const MAX_PINNED_PLUGINS = 6;
const MAX_CLEAN_KEEPALIVE = 2;

function loadPinnedPlugins(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_PLUGINS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr)
      ? arr.filter((x): x is string => typeof x === "string").slice(0, MAX_PINNED_PLUGINS)
      : [];
  } catch {
    return [];
  }
}

function loadToolboxOrder(): string[] {
  try {
    const raw = localStorage.getItem(TOOLBOX_ORDER_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
import {
  confirmDialog,
  createFile,
  createFolder,
  deleteEntry,
  deleteScratchpadItems,
  deleteUnsavedWhiteboard,
  getAppRuntimeInfo,
  getFileStat,
  getPathKind,
  isTauriRuntime,
  listenFileDrop,
  listenFsChanges,
  listenMenuUndoRedo,
  listenPendingFiles,
  listenScratchpadsUpdated,
  loadScratchpads,
  loadUnsavedWhiteboard,
  moveEntry,
  onWindowCloseRequested,
  openNewWindow,
  openPathExternally,
  pickFilesDialog,
  pickFolderDialog,
  pluginInstallFiles,
  pluginListInstalled,
  pluginReloadLocal,
  pluginSetEnabled,
  pluginUninstall,
  promoteScratchToVault,
  readDirTree,
  readTextFile,
  renameEntry,
  revealInFolder,
  reviewDelete,
  reviewFileFingerprint,
  reviewListSummaries,
  reviewLoad,
  reviewSave,
  saveFileDialog,
  savePastedImage,
  saveScratchpads,
  saveUnsavedWhiteboard,
  takePendingFiles,
  upsertScratchpadItem,
  watchDirectory,
  writeTextFile,
  type InstalledPluginPayload,
} from "./api/tauri";
import { basename, extname, extractOutline } from "./utils/outline";
import {
  getThemePolarity,
  resolveThemePreset,
  type ThemePresetId,
} from "./utils/themes";
import type {
  OfficeOutlineItem,
  OpenTab,
  ReviewDocument,
  ReviewSummary,
  ScratchItem,
  SidebarMode,
  ThemeMode,
  TreeNode,
  VaultRecord,
} from "./types";

const RICH_VIEWER_EXTS = new Set(["pdf", "docx", "pptx", "xlsx", "doc", "ppt", "xls", "pcap", "pcapng", "expcap"]);
const PACKET_CAPTURE_EXTS = new Set(["pcap", "pcapng", "expcap"]);
const LEGACY_OFFICE_EXTS = new Set(["doc", "ppt", "xls"]);
const isRichViewerTab = (tab: OpenTab | null) =>
  !!tab &&
  (tab.kind === "draw" || tab.kind === "plugin" || RICH_VIEWER_EXTS.has(tab.ext));
const EMPTY_WHITEBOARD_JSON = JSON.stringify({
  version: 2,
  type: "notepadpro-whiteboard",
  paper: "dots",
  camera: { x: 0, y: 0, zoom: 1 },
  strokes: [],
  texts: [],
  stickies: [],
  images: [],
});

const ENCODING_OPTIONS = [
  "UTF-8",
  "UTF-8 BOM",
  "GB18030",
  "GBK",
  "UTF-16 LE",
  "UTF-16 BE",
];

const FORMAT_OPTIONS: { ext: string; label: string }[] = [
  { ext: "txt", label: "纯文本 (TXT)" },
  { ext: "md", label: "Markdown (MD)" },
  { ext: "json", label: "JSON" },
  { ext: "js", label: "JavaScript" },
  { ext: "ts", label: "TypeScript" },
  { ext: "py", label: "Python" },
  { ext: "rs", label: "Rust" },
  { ext: "cpp", label: "C / C++" },
  { ext: "html", label: "HTML" },
  { ext: "css", label: "CSS" },
  { ext: "xml", label: "XML" },
  { ext: "yaml", label: "YAML" },
  { ext: "sql", label: "SQL" },
];

function getFormatLabel(ext: string): string {
  const lower = (ext || "txt").toLowerCase();
  const found = FORMAT_OPTIONS.find((f) => f.ext === lower);
  if (found) return found.label;
  if (lower === "markdown") return "Markdown (MD)";
  if (lower === "tsx") return "TypeScript JSX";
  if (lower === "jsx") return "JavaScript JSX";
  return lower.toUpperCase();
}

const SESSION_STORAGE_KEY = "notepadpro_session_v1";

interface PersistedSessionTab {
  id: string;
  kind: "file" | "scratch" | "draw";
  path?: string;
  scratchId?: string;
  title?: string;
  ext?: string;
  content?: string;
  diskBoardId?: string;
}

const isStatefulKeepAliveTab = (tab: OpenTab): boolean =>
  tab.kind === "plugin" ||
  tab.ext === "docx" ||
  tab.ext === "pptx" ||
  tab.ext === "xlsx" ||
  tab.ext === "pdf" ||
  PACKET_CAPTURE_EXTS.has(tab.ext);

interface PersistedSession {
  tabs: PersistedSessionTab[];
  activeTabId: string | null;
  splitOpen: boolean;
  secondaryTabId: string | null;
  sidebarMode?: SidebarMode;
}

function loadSavedVaults(): VaultRecord[] {
  try {
    const raw = localStorage.getItem("notepadpro_vaults");
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const { t, resolvedLang } = useI18n();
  const formatOptions = useMemo(
    () => [
      { ext: "txt", label: t.fmtPlainText },
      { ext: "md", label: t.fmtMarkdown },
      { ext: "json", label: t.fmtJson },
      { ext: "js", label: t.fmtJavascript },
      { ext: "ts", label: t.fmtTypescript },
      { ext: "py", label: t.fmtPython },
      { ext: "rs", label: t.fmtRust },
      { ext: "cpp", label: t.fmtCpp },
      { ext: "html", label: t.fmtHtml },
      { ext: "css", label: t.fmtCss },
      { ext: "xml", label: t.fmtXml },
      { ext: "yaml", label: t.fmtYaml },
      { ext: "sql", label: t.fmtSql },
    ],
    [t]
  );

  const getLocalizedFormatLabel = useCallback(
    (ext: string) => {
      const lower = (ext || "txt").toLowerCase();
      const hit = formatOptions.find((f) => f.ext === lower);
      if (hit) return hit.label;
      if (lower === "markdown") return t.fmtMarkdown;
      return getFormatLabel(lower);
    },
    [formatOptions, t]
  );

  const [themePreset, setThemePreset] = useState<ThemePresetId>(() =>
    resolveThemePreset(localStorage.getItem("notepadpro_theme"))
  );
  const theme: ThemeMode = getThemePolarity(themePreset);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem(SIDEBAR_OPEN_KEY);
    return saved === null ? true : saved !== "0";
  });
  useEffect(() => {
    localStorage.setItem(SIDEBAR_OPEN_KEY, sidebarOpen ? "1" : "0");
  }, [sidebarOpen]);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [sidebarMode, setSidebarMode] = useState<SidebarMode>(() => {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedSession;
        if (
          parsed.sidebarMode === "vault" ||
          parsed.sidebarMode === "code" ||
          parsed.sidebarMode === "scratch"
        ) {
          return parsed.sidebarMode;
        }
      }
    } catch {
      // ignore corrupted session
    }
    return "vault";
  });

  // Vault state
  const [vaults, setVaults] = useState<VaultRecord[]>(loadSavedVaults);
  const [activeVault, setActiveVault] = useState<VaultRecord | null>(() => {
    const list = loadSavedVaults();
    const last = localStorage.getItem("notepadpro_active_vault");
    return list.find((v) => v.path === last) ?? list[0] ?? null;
  });
  const [vaultTree, setVaultTree] = useState<TreeNode[]>([]);

  // Code project state
  const [codeRoot, setCodeRoot] = useState<string | null>(() =>
    localStorage.getItem("notepadpro_code_root")
  );
  const [codeTree, setCodeTree] = useState<TreeNode[]>([]);

  // Scratchpad state & retention policy
  const [scratchpads, setScratchpads] = useState<ScratchItem[]>([]);
  const [scratchSaveError, setScratchSaveError] = useState<string | null>(null);
  const scratchSaveErrorRef = useRef<string | null>(null);
  scratchSaveErrorRef.current = scratchSaveError;
  const [scratchRetention, setScratchRetention] = useState<ScratchRetention>(() => {
    const saved = localStorage.getItem("notepadpro_scratch_retention");
    return saved === "7d" || saved === "30d" ? saved : "forever";
  });

  // Navigation history (VS Code Back / Forward for Go-to-Definition)
  const [navBack, setNavBack] = useState<{ path: string; line: number }[]>([]);
  const [navForward, setNavForward] = useState<{ path: string; line: number }[]>([]);
  const jumpNonceRef = useRef(1);

  // Tabs & Split screen
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const tabsRef = useRef<OpenTab[]>([]);
  tabsRef.current = tabs;
  const saveQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const externalWarnedRef = useRef<Map<string, number>>(new Map());
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [secondaryTabId, setSecondaryTabId] = useState<string | null>(null);
  const drawCounterRef = useRef(1);

  // Popovers, Settings, Context Menu & Drag-drop
  const [searchModal, setSearchModal] = useState<{
    open: boolean;
    tab: "files" | "content";
  }>({ open: false, tab: "files" });
  const [settingsModal, setSettingsModal] = useState<{
    open: boolean;
    tab: SettingsTabId;
  }>({ open: false, tab: "general" });
  const [pluginModalOpen, setPluginModalOpen] = useState(false);
  const [installedPlugins, setInstalledPlugins] = useState<InstalledPluginPayload[]>([]);
  const [pluginSafeMode, setPluginSafeMode] = useState<boolean>(loadPluginSafeMode);
  const [pluginRuntimeRev, setPluginRuntimeRev] = useState(0);
  const pluginSafeModeRef = useRef(pluginSafeMode);
  pluginSafeModeRef.current = pluginSafeMode;
  const loadedPluginSigRef = useRef<Map<string, string>>(new Map());
  const [encodingMenuOpen, setEncodingMenuOpen] = useState(false);
  const [formatMenuOpen, setFormatMenuOpen] = useState(false);
  const [newFileMenuOpen, setNewFileMenuOpen] = useState(false);
  const [openMenuOpen, setOpenMenuOpen] = useState(false);
  const [toolboxOpen, setToolboxOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [pinnedPlugins, setPinnedPlugins] = useState<string[]>(loadPinnedPlugins);
  const [toolboxOrder, setToolboxOrder] = useState<string[]>(loadToolboxOrder);
  const [pluginDrag, setPluginDrag] = useState<{
    actionId: string;
    label: string;
    icon?: string;
    from: "toolbox" | "pinned";
    startX: number;
    startY: number;
    x: number;
    y: number;
    active: boolean;
    hoverTarget:
      | null
      | { kind: "toolbox-row"; targetId: string; place: "before" | "after" }
      | { kind: "pinned-slot"; targetId: string; place: "before" | "after" }
      | { kind: "pinned-zone" };
  } | null>(null);
  const pluginDragRef = useRef(pluginDrag);
  pluginDragRef.current = pluginDrag;
  const suppressPluginClickRef = useRef<number>(0);
  const [sessionReady, setSessionReady] = useState(false);
  const [userClosedAllTabs, setUserClosedAllTabs] = useState(false);
  const [blankDraftText, setBlankDraftText] = useState("");
  const blankComposingRef = useRef(false);
  const [keepAliveMru, setKeepAliveMru] = useState<string[]>([]);
  const closedTabsRef = useRef<
    Array<{ kind: "file" | "scratch"; path?: string; scratchId?: string; title: string; ext: string }>
  >([]);
  const [closedTabCount, setClosedTabCount] = useState(0);
  const [statusHint, setStatusHint] = useState<string | null>(null);
  const statusHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [typography, setTypography] = useState<TypographySettings>(loadTypography);
  const [editorSettings, setEditorSettings] =
    useState<EditorSettings>(loadEditorSettings);
  const [vimModeLabel, setVimModeLabel] = useState<string>("");
  const [cursorPos, setCursorPos] = useState<{
    line: number;
    col: number;
    selectedChars?: number;
    selectedLines?: number;
    selectionCount?: number;
  }>({
    line: 1,
    col: 1,
  });
  const [docxOutlines, setDocxOutlines] = useState<
    Record<string, OfficeOutlineItem[]>
  >({});
  const [docxJumpAnchor, setDocxJumpAnchor] = useState<{
    path: string;
    id: string;
    nonce: number;
  } | null>(null);
  const [tabContextMenu, setTabContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);
  const tabMruRef = useRef<string[]>([]);
  const [tabSwitcher, setTabSwitcher] = useState<{
    orderedIds: string[];
    selectedIndex: number;
  } | null>(null);
  const tabSwitcherRef = useRef<{
    orderedIds: string[];
    selectedIndex: number;
  } | null>(null);
  tabSwitcherRef.current = tabSwitcher;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const [draggingTab, setDraggingTab] = useState<{
    tab: OpenTab;
    x: number;
    y: number;
    targetDir: string | null;
    targetExternalKey: string | null;
    targetName: string;
  } | null>(null);
  const pendingTabDragRef = useRef<{
    tab: OpenTab;
    startX: number;
    startY: number;
  } | null>(null);
  const draggingTabRef = useRef<{
    tab: OpenTab;
    targetDir: string | null;
    targetExternalKey: string | null;
    targetName: string;
  } | null>(null);
  const suppressTabClickRef = useRef(false);
  const [fileDragActive, setFileDragActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // In-app optional GitHub Releases update checker
  const [appVersion, setAppVersion] = useState<string>("2.6.3");
  const [autoCheckUpdates, setAutoCheckUpdates] = useState<boolean>(loadAutoCheckUpdates);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [updateStatusMessage, setUpdateStatusMessage] = useState<string | null>(null);
  const [updateRelease, setUpdateRelease] = useState<UpdateReleaseInfo | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  // Quiet status-bar micro-feedback (1.8s) for routine success operations (replaces noisy Toasts!)
  const flashStatus = useCallback((msg: string) => {
    setStatusHint(msg);
    if (statusHintTimerRef.current) clearTimeout(statusHintTimerRef.current);
    statusHintTimerRef.current = setTimeout(() => {
      setStatusHint(null);
      statusHintTimerRef.current = null;
    }, 1800);
  }, []);

  const togglePinPlugin = useCallback((actionId: string) => {
    setPinnedPlugins((prev) => {
      const next = prev.includes(actionId)
        ? prev.filter((id) => id !== actionId)
        : [...prev, actionId].slice(0, MAX_PINNED_PLUGINS);
      localStorage.setItem(PINNED_PLUGINS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const startPluginDrag = useCallback(
    (
      e: React.PointerEvent,
      act: { id: string; label: string; icon?: string },
      from: "toolbox" | "pinned"
    ) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-no-plugin-drag]")) return;
      setPluginDrag({
        actionId: act.id,
        label: act.label,
        icon: act.icon,
        from,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false,
        hoverTarget: null,
      });
    },
    []
  );

  // Universal Non-Destructive Review Layer (built into core app; zero modification to original files)
  const [reviewTabIds, setReviewTabIds] = useState<Set<string>>(() => new Set());
  const reviewTabIdsRef = useRef(reviewTabIds);
  reviewTabIdsRef.current = reviewTabIds;
  const [reviewDocs, setReviewDocs] = useState<Record<string, ReviewDocument>>({});
  const [reviewFingerprintDrift, setReviewFingerprintDrift] = useState<Record<string, boolean>>({});
  const [reviewVisibleMap, setReviewVisibleMap] = useState<Record<string, boolean>>({});
  const [activeReviewCommentMap, setActiveReviewCommentMap] = useState<Record<string, string | null>>({});
  const [pendingLineReviewMap, setPendingLineReviewMap] = useState<Record<string, PendingLineReview | null>>({});
  const [reviewSummaryMap, setReviewSummaryMap] = useState<Record<string, ReviewSummary>>({});
  const reviewSaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const getReviewTargetKey = useCallback((tab: OpenTab) => tab.path || tab.id, []);

  // Load saved review summaries on startup so tabs with existing reviews show a subtle indicator
  useEffect(() => {
    reviewListSummaries()
      .then((list) => {
        const next: Record<string, ReviewSummary> = {};
        for (const item of list) next[item.targetKey] = item;
        setReviewSummaryMap(next);
      })
      .catch(() => {});
  }, []);

  const ensureReviewLoaded = useCallback(
    async (tab: OpenTab) => {
      const key = getReviewTargetKey(tab);
      const curFp = tab.path ? await reviewFileFingerprint(tab.path) : null;
      const raw = await reviewLoad(key).catch(() => null);
      let doc: ReviewDocument;
      let drifted = false;
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as Partial<ReviewDocument>;
          doc = {
            version: 1,
            targetKey: key,
            targetName: tab.title,
            sourceFingerprint: parsed.sourceFingerprint ?? curFp ?? undefined,
            refWidth: parsed.refWidth,
            updatedAt: parsed.updatedAt ?? Date.now(),
            strokes: Array.isArray(parsed.strokes) ? parsed.strokes : [],
            comments: Array.isArray(parsed.comments) ? parsed.comments : [],
          };
          if (curFp && parsed.sourceFingerprint && parsed.sourceFingerprint !== curFp) {
            drifted = true;
          }
        } catch {
          doc = {
            version: 1,
            targetKey: key,
            targetName: tab.title,
            sourceFingerprint: curFp ?? undefined,
            updatedAt: Date.now(),
            strokes: [],
            comments: [],
          };
        }
      } else {
        doc = {
          version: 1,
          targetKey: key,
          targetName: tab.title,
          sourceFingerprint: curFp ?? undefined,
          updatedAt: Date.now(),
          strokes: [],
          comments: [],
        };
      }
      setReviewDocs((prev) => ({ ...prev, [key]: doc }));
      setReviewFingerprintDrift((prev) => ({ ...prev, [key]: drifted }));
    },
    [getReviewTargetKey]
  );

  const handleToggleReviewMode = useCallback(
    async (tab: OpenTab | null) => {
      if (!tab) return;
      const isZhUi = resolvedLang.startsWith("zh");
      const currentlyOn = reviewTabIdsRef.current.has(tab.id);
      if (currentlyOn) {
        setReviewTabIds((prev) => {
          const next = new Set(prev);
          next.delete(tab.id);
          return next;
        });
        flashStatus(
          isZhUi
            ? "已退出审阅模式（批注已保存）"
            : "Exited Review Mode (notes saved)"
        );
      } else {
        await ensureReviewLoaded(tab);
        setReviewTabIds((prev) => {
          const next = new Set(prev);
          next.add(tab.id);
          return next;
        });
        flashStatus(
          isZhUi
            ? "审阅模式已开启（原文件只读保护）"
            : "Review Mode active (read-only)"
        );
      }
    },
    [ensureReviewLoaded, flashStatus, resolvedLang]
  );

  const handleUpdateReviewDoc = useCallback(
    (tab: OpenTab, updater: (prev: ReviewDocument) => ReviewDocument) => {
      const key = getReviewTargetKey(tab);
      setReviewDocs((prev) => {
        const base: ReviewDocument = prev[key] ?? {
          version: 1,
          targetKey: key,
          targetName: tab.title,
          updatedAt: Date.now(),
          strokes: [],
          comments: [],
        };
        const next = updater(base);
        // Update summary map immediately
        setReviewSummaryMap((sPrev) => {
          const sNext = { ...sPrev };
          if (next.strokes.length === 0 && next.comments.length === 0) {
            delete sNext[key];
          } else {
            sNext[key] = {
              targetKey: key,
              targetName: next.targetName,
              strokeCount: next.strokes.length,
              commentCount: next.comments.length,
              unresolvedCount: next.comments.filter((c) => !c.resolved).length,
              updatedAt: next.updatedAt,
            };
          }
          return sNext;
        });
        // Debounced atomic persistence to local app_data/reviews/
        if (reviewSaveTimersRef.current[key]) {
          clearTimeout(reviewSaveTimersRef.current[key]);
        }
        reviewSaveTimersRef.current[key] = setTimeout(() => {
          reviewSave(key, JSON.stringify(next)).catch(() => {});
        }, 240);
        return { ...prev, [key]: next };
      });
    },
    [getReviewTargetKey]
  );

  const handleClearTabReview = useCallback(
    (tab: OpenTab) => {
      const key = getReviewTargetKey(tab);
      const empty: ReviewDocument = {
        version: 1,
        targetKey: key,
        targetName: tab.title,
        updatedAt: Date.now(),
        strokes: [],
        comments: [],
      };
      setReviewDocs((prev) => ({ ...prev, [key]: empty }));
      setReviewFingerprintDrift((prev) => ({ ...prev, [key]: false }));
      setActiveReviewCommentMap((prev) => ({ ...prev, [key]: null }));
      setReviewSummaryMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      reviewDelete(key).catch(() => {});
      flashStatus(resolvedLang.startsWith("zh") ? "已清空当前文档审阅记录" : "Cleared review notes");
    },
    [getReviewTargetKey, flashStatus, resolvedLang]
  );

  const formatMenuRef = useRef<HTMLDivElement | null>(null);
  const encodingMenuRef = useRef<HTMLDivElement | null>(null);
  const tabMenuRef = useRef<HTMLDivElement | null>(null);
  const newFileMenuRef = useRef<HTMLDivElement | null>(null);
  const openMenuRef = useRef<HTMLDivElement | null>(null);
  const toolboxRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const sidebarModeRef = useRef(sidebarMode);
  sidebarModeRef.current = sidebarMode;
  const sessionRestoredRef = useRef(false);
  const isTearOffWindowRef = useRef(
    typeof window !== "undefined" &&
      Boolean(
        new URLSearchParams(window.location.search).get("file") ||
          new URLSearchParams(window.location.search).get("vault")
      )
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    applyTypographyToDom(typography);
    localStorage.setItem("notepadpro_typography", JSON.stringify(typography));
  }, [typography]);

  useEffect(() => {
    saveEditorSettings(editorSettings);
    if (!editorSettings.vimMode) setVimModeLabel("");
  }, [editorSettings]);

  // Load runtime version and perform non-blocking silent update check if enabled
  useEffect(() => {
    let cancelled = false;
    getAppRuntimeInfo()
      .then((info) => {
        if (!cancelled && info.version) {
          setAppVersion(info.version);
        }
      })
      .catch(() => {});

    if (!autoCheckUpdates || !isTauriRuntime()) return () => { cancelled = true; };

    const timer = setTimeout(async () => {
      if (cancelled) return;
      const res = await checkForAppUpdate({ timeoutMs: 15000 });
      if (cancelled) return;
      if (res.status === "update-available") {
        const skipped = loadSkippedVersion();
        if (skipped && skipped === res.release.latestVersion) return;
        setUpdateRelease(res.release);
      }
    }, 3500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [autoCheckUpdates]);

  const handleToggleAutoCheckUpdates = useCallback((enabled: boolean) => {
    setAutoCheckUpdates(enabled);
    saveAutoCheckUpdates(enabled);
  }, []);

  const handleCheckUpdatesNow = useCallback(async () => {
    const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";
    setCheckingUpdate(true);
    setUpdateStatusMessage(isZh ? "正在连接 GitHub 检查新版本..." : "Checking GitHub Releases...");
    const res = await checkForAppUpdate({ timeoutMs: 15000 });
    setCheckingUpdate(false);

    if (res.status === "update-available") {
      setUpdateStatusMessage(
        isZh
          ? `发现新版本 ${res.release.tagName}`
          : `New version ${res.release.tagName} available`
      );
      setUpdateRelease(res.release);
    } else if (res.status === "up-to-date" || res.status === "no-release") {
      const msg = isZh
        ? `当前已是最新版本 (v${res.currentVersion})`
        : `You are up to date (v${res.currentVersion})`;
      setUpdateStatusMessage(msg);
      notify(msg);
    } else {
      const detail = res.message ? ` (${res.message})` : "";
      const msg = isZh
        ? `应用内更新检查失败，请检查网络后重试${detail}`
        : `In-app update check failed. Please retry${detail}`;
      setUpdateStatusMessage(msg);
      notify(msg);
    }
  }, [resolvedLang, notify]);

  const handleSkipUpdateVersion = useCallback(
    (version: string) => {
      const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";
      saveSkippedVersion(version);
      setUpdateRelease(null);
      notify(isZh ? `已跳过 v${version}，下次发版再提醒` : `Skipped v${version}`);
    },
    [resolvedLang, notify]
  );

  // Global click-outside & Escape handler for ALL popovers and context menus
  // Uses capture phase (true) so clicking anywhere inside CodeMirror / PDF canvas dismisses cleanly!
  useEffect(() => {
    if (
      !formatMenuOpen &&
      !encodingMenuOpen &&
      !tabContextMenu &&
      !newFileMenuOpen &&
      !openMenuOpen &&
      !toolboxOpen &&
      !moreMenuOpen
    )
      return;

    const handleGlobalDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (formatMenuOpen && formatMenuRef.current && !formatMenuRef.current.contains(target)) {
        setFormatMenuOpen(false);
      }
      if (encodingMenuOpen && encodingMenuRef.current && !encodingMenuRef.current.contains(target)) {
        setEncodingMenuOpen(false);
      }
      if (tabContextMenu && tabMenuRef.current && !tabMenuRef.current.contains(target)) {
        setTabContextMenu(null);
      }
      if (newFileMenuOpen && newFileMenuRef.current && !newFileMenuRef.current.contains(target)) {
        setNewFileMenuOpen(false);
      }
      if (openMenuOpen && openMenuRef.current && !openMenuRef.current.contains(target)) {
        setOpenMenuOpen(false);
      }
      if (!pluginDragRef.current && toolboxOpen && toolboxRef.current && !toolboxRef.current.contains(target)) {
        setToolboxOpen(false);
      }
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    };

    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFormatMenuOpen(false);
        setEncodingMenuOpen(false);
        setTabContextMenu(null);
        setNewFileMenuOpen(false);
        setOpenMenuOpen(false);
        setToolboxOpen(false);
        setMoreMenuOpen(false);
      }
    };

    window.addEventListener("mousedown", handleGlobalDown, true);
    window.addEventListener("keydown", handleGlobalKey);
    return () => {
      window.removeEventListener("mousedown", handleGlobalDown, true);
      window.removeEventListener("keydown", handleGlobalKey);
    };
  }, [
    formatMenuOpen,
    encodingMenuOpen,
    tabContextMenu,
    newFileMenuOpen,
    openMenuOpen,
    toolboxOpen,
    moreMenuOpen,
  ]);

  // Apply active theme preset & light/dark polarity class
  useEffect(() => {
    document.documentElement.dataset.theme = themePreset;
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("notepadpro_theme", themePreset);
  }, [themePreset, theme]);

  const pruneScratchpads = useCallback(
    (list: ScratchItem[], policy: ScratchRetention): { kept: ScratchItem[]; removed: number } => {
      if (policy === "forever") return { kept: list, removed: 0 };
      const maxAgeMs = (policy === "7d" ? 7 : 30) * 24 * 60 * 60 * 1000;
      const now = Date.now();
      const kept = list.filter((item) => {
        if (!item.updatedAtMs) return true;
        return now - item.updatedAtMs <= maxAgeMs;
      });
      return { kept, removed: list.length - kept.length };
    },
    []
  );

  // Load scratchpads on startup, apply retention pruning, and restore previously open tabs
  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      let keptScratch: ScratchItem[] = [];
      try {
        const list = await loadScratchpads();
        const policy =
          (localStorage.getItem("notepadpro_scratch_retention") as ScratchRetention) ||
          "forever";
        const { kept, removed } = pruneScratchpads(list, policy);
        keptScratch = kept;
        if (!cancelled) {
          setScratchpads(kept);
          setScratchSaveError(null);
          if (removed > 0) {
            saveScratchpads(kept).catch((err) => {
              setScratchSaveError(String(err));
              notify(`草稿箱保存失败: ${err}`);
            });
            notify(`已按保留策略自动清理 ${removed} 条过期草稿`);
          }
        }
      } catch (err) {
        const msg = String(err);
        if (!cancelled) {
          setScratchSaveError(msg);
          if (msg.startsWith("CORRUPT_BACKUP:")) {
            const parts = msg.split(":");
            const bakPath = parts[1] || "";
            notify(`草稿箱 JSON 损坏，已自动备份原文件至 ${basename(bakPath)}，请检查恢复`);
          } else {
            notify(`读取草稿箱失败: ${msg}`);
          }
        }
      }

      if (cancelled || isTearOffWindowRef.current) {
        sessionRestoredRef.current = true;
        setSessionReady(true);
        return;
      }

      try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) {
          sessionRestoredRef.current = true;
          setSessionReady(true);
          return;
        }
        const saved = JSON.parse(raw) as PersistedSession;
        if (!Array.isArray(saved.tabs) || saved.tabs.length === 0) {
          sessionRestoredRef.current = true;
          setSessionReady(true);
          return;
        }

        const restoredTabs: OpenTab[] = [];
        const scratchById = new Map(keptScratch.map((s) => [s.id, s]));
        let unsavedDrawCount = 0;

        for (const item of saved.tabs) {
          if (cancelled) return;

          if (item.kind === "scratch" && item.scratchId) {
            const sc = scratchById.get(item.scratchId);
            if (!sc) continue;
            restoredTabs.push({
              id: `scratch:${sc.id}`,
              kind: "scratch",
              scratchId: sc.id,
              title: sc.title,
              ext: item.ext || "txt",
              content: sc.content,
              encoding: "UTF-8",
              lineEnding: "LF",
              dirty: false,
            });
            continue;
          }

          if (item.kind === "draw" && !item.path) {
            unsavedDrawCount += 1;
            const boardId = item.id || `draw:restored-${unsavedDrawCount}`;
            let boardContent = item.content || "";
            if (item.diskBoardId) {
              const fromDisk = await loadUnsavedWhiteboard(item.diskBoardId).catch(() => null);
              if (fromDisk) boardContent = fromDisk;
            }
            restoredTabs.push({
              id: boardId,
              kind: "draw",
              title: item.title || `画板 ${unsavedDrawCount}`,
              ext: "npdraw",
              content: boardContent || EMPTY_WHITEBOARD_JSON,
              encoding: "UTF-8",
              lineEnding: "LF",
              dirty: true,
              editRev: 0,
            });
            continue;
          }

          if (item.path) {
            const kind = await getPathKind(item.path).catch(() => "missing" as const);
            if (kind !== "file") continue;

            const tabId = `file:${item.path}`;
            const ext = extname(item.path);
            const isNpDrawSvg = item.path.toLowerCase().endsWith(".npdraw.svg");
            const title =
              (ext === "md" || ext === "npdraw") && sidebarModeRef.current === "vault"
                ? basename(item.path).replace(/\.(md|npdraw)$/i, "")
                : basename(item.path);

            if (ext === "npdraw" || isNpDrawSvg || ext === "svg") {
              try {
                const res = await readTextFile(item.path, "UTF-8");
                const isEditableSvg =
                  isNpDrawSvg || (ext === "svg" && hasEditableSvgPayload(res.content));
                if (ext === "npdraw" || isEditableSvg) {
                  restoredTabs.push({
                    id: tabId,
                    kind: "draw",
                    title,
                    path: item.path,
                    ext: isEditableSvg ? "npdraw.svg" : "npdraw",
                    content: res.content || EMPTY_WHITEBOARD_JSON,
                    encoding: "UTF-8",
                    lineEnding: "LF",
                    dirty: false,
                    diskMtimeMs: res.mtimeMs,
                    diskSizeBytes: res.sizeBytes,
                    editRev: 0,
                  });
                  continue;
                }
              } catch {
                // skip unreadable file
                continue;
              }
            }
            if (RICH_VIEWER_EXTS.has(ext)) {
              restoredTabs.push({
                id: tabId,
                kind: "file",
                title: basename(item.path),
                path: item.path,
                ext,
                content: "",
                encoding: ext.toUpperCase(),
                lineEnding: "LF",
                dirty: false,
              });
            } else {
              try {
                const res = await readTextFile(item.path);
                restoredTabs.push({
                  id: tabId,
                  kind: "file",
                  title,
                  path: item.path,
                  ext: ext || "txt",
                  content: res.content,
                  encoding: res.encoding,
                  lineEnding: res.lineEnding,
                  dirty: false,
                  isBinary: res.isBinary,
                  diskMtimeMs: res.mtimeMs,
                  diskSizeBytes: res.sizeBytes,
                  editRev: 0,
                });
              } catch {
                // skip unreadable file
              }
            }
          }
        }

        if (unsavedDrawCount > 0) {
          drawCounterRef.current = Math.max(
            drawCounterRef.current,
            unsavedDrawCount + 1
          );
        }

        if (!cancelled && restoredTabs.length > 0) {
          const restoredIds = new Set(restoredTabs.map((t) => t.id));
          setTabs((prev) => {
            // Preserve any Finder/CLI-opened tabs that arrived earlier, appended on top
            const extra = prev.filter((t) => !restoredIds.has(t.id));
            return [...restoredTabs, ...extra];
          });
          setActiveTabId((prev) => {
            if (prev) return prev; // Keep Finder/CLI-opened file focused
            if (saved.activeTabId && restoredIds.has(saved.activeTabId)) {
              return saved.activeTabId;
            }
            return restoredTabs[0].id;
          });
          if (
            saved.splitOpen &&
            saved.secondaryTabId &&
            restoredIds.has(saved.secondaryTabId)
          ) {
            setSplitOpen(true);
            setSecondaryTabId(saved.secondaryTabId);
          }
        }
      } catch {
        // ignore corrupted session payload
      } finally {
        sessionRestoredRef.current = true;
        setSessionReady(true);
      }
    };

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [pruneScratchpads, notify]);

  // Sync scratchpad updates across multiple open windows in real time
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listenScratchpadsUpdated(() => {
      loadScratchpads()
        .then((list) => {
          setScratchpads(list);
          setScratchSaveError(null);
        })
        .catch(() => {});
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // Persist open tabs & workspace layout so reopening the app restores the session.
  // Large unnamed whiteboards (> 1,500,000 chars or localStorage overflow) are automatically persisted to disk in app_data_dir/unsaved_boards/.
  const persistSessionSnapshot = useCallback(() => {
    if (!sessionRestoredRef.current || isTearOffWindowRef.current) return;
    const curTabs = tabsRef.current;
    const buildEntries = (forceSpillAllBoards: boolean): PersistedSessionTab[] => {
      const persistedTabs: PersistedSessionTab[] = [];
      for (const tab of curTabs) {
        if (tab.kind === "plugin") continue;
        if (tab.kind === "scratch" && tab.scratchId) {
          persistedTabs.push({
            id: tab.id,
            kind: "scratch",
            scratchId: tab.scratchId,
            title: tab.title,
            ext: tab.ext,
          });
        } else if (tab.kind === "draw" && !tab.path) {
          const raw = tab.content || "";
          if (!forceSpillAllBoards && raw.length <= 1_500_000) {
            persistedTabs.push({
              id: tab.id,
              kind: "draw",
              title: tab.title,
              ext: "npdraw",
              content: raw,
            });
          } else {
            // Spill large unnamed whiteboard atomically to app_data_dir/unsaved_boards/ so it is NEVER silently dropped!
            saveUnsavedWhiteboard(tab.id, raw).catch((err) => {
              notify(`大画板临时快照保存失败（请尽快 ⌘S 保存到本地）: ${err}`);
            });
            persistedTabs.push({
              id: tab.id,
              kind: "draw",
              title: tab.title,
              ext: "npdraw",
              diskBoardId: tab.id,
            });
          }
        } else if (tab.path) {
          persistedTabs.push({
            id: tab.id,
            kind: tab.kind,
            path: tab.path,
            title: tab.title,
            ext: tab.ext,
          });
        }
      }
      return persistedTabs;
    };

    try {
      const payload: PersistedSession = {
        tabs: buildEntries(false),
        activeTabId,
        splitOpen,
        secondaryTabId,
        sidebarMode,
      };
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // localStorage quota exceeded: spill all unnamed whiteboards to disk and retry metadata snapshot
      try {
        const fallbackPayload: PersistedSession = {
          tabs: buildEntries(true),
          activeTabId,
          splitOpen,
          secondaryTabId,
          sidebarMode,
        };
        localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(fallbackPayload));
      } catch {
        notify("工作区快照写入失败，请手动保存当前未命名画板");
      }
    }
  }, [tabs, activeTabId, splitOpen, secondaryTabId, sidebarMode, notify]);

  useEffect(() => {
    if (!sessionRestoredRef.current || isTearOffWindowRef.current) return;
    const timer = setTimeout(persistSessionSnapshot, 180);
    return () => clearTimeout(timer);
  }, [persistSessionSnapshot]);

  // Unified exit / window-close / tear-off-window / update-relaunch unsaved changes guard!
  const confirmDiscardUnsavedBeforeExit = useCallback(async (actionLabel: string): Promise<boolean> => {
    persistSessionSnapshot();
    const dirtyTabs = tabsRef.current.filter((t) => t.dirty);
    if (dirtyTabs.length === 0) return true;
    const names = dirtyTabs
      .slice(0, 5)
      .map((t) => `「${t.title}」`)
      .join("、");
    const more = dirtyTabs.length > 5 ? ` 等共 ${dirtyTabs.length} 个标签页` : "";
    return confirmDialog(
      `当前有未保存的修改：${names}${more}。\n确定放弃这些修改并${actionLabel}吗？\n\n（点击「取消」返回保存）`,
      { title: "NotePadPro", kind: "warning" }
    );
  }, [persistSessionSnapshot]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      persistSessionSnapshot();
      // In Tauri desktop runtime, native onWindowCloseRequested handles confirmation & closing;
      // preventing beforeunload inside WKWebView can block programmatic destroy().
      if (!isTauriRuntime() && tabsRef.current.some((t) => t.dirty)) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    let unlistenClose: (() => void) | undefined;
    let confirmInFlight = false;
    onWindowCloseRequested(async (event) => {
      if (confirmInFlight) {
        event.preventDefault();
        return;
      }
      persistSessionSnapshot();
      const dirtyTabs = tabsRef.current.filter((t) => t.dirty);
      if (dirtyTabs.length === 0) {
        return;
      }
      confirmInFlight = true;
      try {
        const ok = await confirmDiscardUnsavedBeforeExit("关闭窗口");
        if (!ok) {
          event.preventDefault();
        }
      } finally {
        confirmInFlight = false;
      }
    }).then((fn) => {
      unlistenClose = fn;
    });

    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      unlistenClose?.();
    };
  }, [persistSessionSnapshot, confirmDiscardUnsavedBeforeExit]);

  // Load Vault tree & start watcher
  const refreshVault = useCallback(async () => {
    if (!activeVault) {
      setVaultTree([]);
      return;
    }
    try {
      const tree = await readDirTree(activeVault.path, "vault");
      setVaultTree(tree);
      await watchDirectory(activeVault.path);
    } catch (err) {
      notify(`读取文档库失败: ${err}`);
    }
  }, [activeVault, notify]);

  useEffect(() => {
    refreshVault();
  }, [refreshVault]);

  // Load Code project tree
  const refreshCode = useCallback(async () => {
    if (!codeRoot) {
      setCodeTree([]);
      return;
    }
    try {
      const tree = await readDirTree(codeRoot, "code");
      setCodeTree(tree);
      if (sidebarMode === "code") {
        await watchDirectory(codeRoot);
      }
    } catch (err) {
      notify(`读取代码目录失败: ${err}`);
    }
  }, [codeRoot, sidebarMode, notify]);

  useEffect(() => {
    refreshCode();
  }, [refreshCode]);

  // Check open disk-backed tabs for external disk modifications (auto-refresh clean tabs, warn on dirty tabs)
  const checkOpenTabsExternalChanges = useCallback(async () => {
    const snapshot = tabsRef.current;
    for (const tab of snapshot) {
      if (!tab.path || tab.kind === "scratch" || tab.kind === "plugin") continue;
      if (RICH_VIEWER_EXTS.has(tab.ext) || tab.isBinary) continue;
      try {
        const stat = await getFileStat(tab.path);
        if (!stat.exists) {
          if (!tab.dirty) {
            setTabs((prev) =>
              prev.map((t) =>
                t.id === tab.id && !t.dirty
                  ? { ...t, dirty: true, diskMtimeMs: 0, diskSizeBytes: 0 }
                  : t
              )
            );
            notify(`文件「${tab.title}」已在外部被删除或移动（已保留内存内容并标为未保存）`);
          }
          continue;
        }
        const changed =
          (typeof tab.diskMtimeMs === "number" && tab.diskMtimeMs > 0 && stat.mtimeMs !== tab.diskMtimeMs) ||
          (typeof tab.diskSizeBytes === "number" && stat.sizeBytes !== tab.diskSizeBytes);
        if (!changed) continue;

        if (!tab.dirty) {
          // Clean tab: auto-reload fresh disk content seamlessly!
          const fresh = await readTextFile(tab.path, tab.kind === "draw" ? "UTF-8" : undefined);
          setTabs((prev) =>
            prev.map((t) =>
              t.id === tab.id && !t.dirty
                ? {
                    ...t,
                    content: fresh.content,
                    encoding: tab.kind === "draw" ? "UTF-8" : fresh.encoding,
                    lineEnding: tab.kind === "draw" ? "LF" : fresh.lineEnding,
                    diskMtimeMs: fresh.mtimeMs ?? stat.mtimeMs,
                    diskSizeBytes: fresh.sizeBytes ?? stat.sizeBytes,
                  }
                : t
            )
          );
          flashStatus(`已自动刷新外部修改：${tab.title}`);
        } else {
          // Dirty tab: warn once per disk mtime so user is aware before saving
          const lastWarned = externalWarnedRef.current.get(tab.id);
          if (lastWarned !== stat.mtimeMs) {
            externalWarnedRef.current.set(tab.id, stat.mtimeMs);
            notify(`「${tab.title}」在磁盘上已被外部修改，保存时将触发冲突保护`);
          }
        }
      } catch {
        // Ignore transient stat/read errors during external writes
      }
    }
  }, [notify]);

  // Listen to real-time FS change events from Rust notify watcher, window focus, and VCS/Diff mutations
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        refreshVault();
        refreshCode();
        checkOpenTabsExternalChanges();
      }, 280);
    };
    listenFsChanges(scheduleRefresh).then((fn) => {
      unlisten = fn;
    });
    const onFocus = () => {
      checkOpenTabsExternalChanges();
    };
    const onWorkspaceMutated = () => {
      scheduleRefresh();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("np-workspace-mutated", onWorkspaceMutated);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unlisten?.();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("np-workspace-mutated", onWorkspaceMutated);
    };
  }, [refreshVault, refreshCode, checkOpenTabsExternalChanges]);

  // Open a file from disk into a tab (supports optional maxBytes: undefined = 2MB preview for >20MB, 0 = full load)
  const openFileByPath = useCallback(
    async (
      filePath: string,
      jumpLine?: number,
      forceEncoding?: string,
      maxBytes?: number
    ) => {
      setUserClosedAllTabs(false);
      const tabId = `file:${filePath}`;
      const ext = extname(filePath);
      const isNpDrawSvg = filePath.toLowerCase().endsWith(".npdraw.svg");
      const title =
        (ext === "md" || ext === "npdraw") && sidebarModeRef.current === "vault"
          ? basename(filePath).replace(/\.(md|npdraw)$/i, "")
          : basename(filePath);

      if (ext === "npdraw" || isNpDrawSvg || ext === "svg") {
        try {
          const res = await readTextFile(filePath, "UTF-8", 0);
          const isEditableDiagramSvg =
            isNpDrawSvg || (ext === "svg" && hasEditableSvgPayload(res.content));
          if (ext === "npdraw" || isEditableDiagramSvg) {
            const tab: OpenTab = {
              id: tabId,
              kind: "draw",
              title,
              path: filePath,
              ext: isEditableDiagramSvg ? "npdraw.svg" : "npdraw",
              content: res.content || EMPTY_WHITEBOARD_JSON,
              encoding: "UTF-8",
              lineEnding: "LF",
              dirty: false,
              diskMtimeMs: res.mtimeMs,
              diskSizeBytes: res.sizeBytes,
              editRev: 0,
            };
            setTabs((prev) =>
              prev.some((t) => t.id === tabId) ? prev : [...prev, tab]
            );
            setActiveTabId(tabId);
            return;
          }
          // Normal non-NotePadPro .svg falls through to regular text/code editor
        } catch (err) {
          notify(`打开画板失败: ${err}`);
          return;
        }
      }

      if (RICH_VIEWER_EXTS.has(ext)) {
        const tab: OpenTab = {
          id: tabId,
          kind: "file",
          title: basename(filePath),
          path: filePath,
          ext,
          content: "",
          encoding: ext.toUpperCase(),
          lineEnding: "LF",
          dirty: false,
        };
        setTabs((prev) =>
          prev.some((t) => t.id === tabId) ? prev : [...prev, tab]
        );
        setActiveTabId(tabId);
        if (LEGACY_OFFICE_EXTS.has(ext)) {
          notify(
            `暂不支持旧版 .${ext} 格式，建议通过 Microsoft Office 或 WPS 等专业软件打开，或另存为 .${ext}x 后查看`
          );
        }
        return;
      }

      try {
        // Files > 20 MiB open directly in Rust native GB-scale streaming viewer (0ms JS buffer allocation!)
        if (maxBytes === undefined) {
          const stat = await getFileStat(filePath).catch(() => null);
          if (stat && stat.exists && !stat.isDir && stat.sizeBytes > 20 * 1024 * 1024) {
            const tab: OpenTab = {
              id: tabId,
              kind: "file",
              title,
              path: filePath,
              ext: ext || "txt",
              content: "",
              encoding: forceEncoding || "UTF-8",
              lineEnding: "LF",
              dirty: false,
              isBinary: false,
              truncated: true,
              diskMtimeMs: stat.mtimeMs,
              diskSizeBytes: stat.sizeBytes,
              editRev: 0,
            };
            setTabs((prev) => {
              const exists = prev.find((t) => t.id === tabId);
              if (exists && !forceEncoding) return prev;
              if (exists) return prev.map((t) => (t.id === tabId ? tab : t));
              return [...prev, tab];
            });
            setActiveTabId(tabId);
            return;
          }
        }

        const res = await readTextFile(filePath, forceEncoding, maxBytes);
        const nonce = jumpLine ? ++jumpNonceRef.current : undefined;
        const tab: OpenTab = {
          id: tabId,
          kind: "file",
          title,
          path: filePath,
          ext: ext || "txt",
          content: res.content,
          encoding: res.encoding,
          lineEnding: res.lineEnding,
          dirty: false,
          isBinary: res.isBinary,
          truncated: res.truncated,
          jumpLine,
          jumpNonce: nonce,
          diskMtimeMs: res.mtimeMs,
          diskSizeBytes: res.sizeBytes,
          editRev: 0,
        };
        setTabs((prev) => {
          const exists = prev.find((t) => t.id === tabId);
          if (exists && !forceEncoding && maxBytes === undefined) {
            return jumpLine
              ? prev.map((t) =>
                  t.id === tabId ? { ...t, jumpLine, jumpNonce: nonce } : t
                )
              : prev;
          }
          if (exists) {
            return prev.map((t) => (t.id === tabId ? tab : t));
          }
          return [...prev, tab];
        });
        setActiveTabId(tabId);
      } catch (err) {
        notify(`打开文件失败: ${err}`);
      }
    },
    [notify]
  );

  // Open external paths (Finder "打开方式" or Drag & Drop)
  const openExternalPaths = useCallback(
    async (paths: string[]) => {
      let openedFiles = 0;
      for (const p of paths) {
        const kind = await getPathKind(p);
        if (kind === "dir") {
          setCodeRoot(p);
          localStorage.setItem("notepadpro_code_root", p);
          setSidebarMode("code");
          setSidebarOpen(true);
          flashStatus(`已打开目录：${basename(p)}`);
        } else if (kind === "file") {
          await openFileByPath(p);
          openedFiles += 1;
        }
      }
      if (openedFiles > 1) {
        flashStatus(`已打开 ${openedFiles} 个文件`);
      }
    },
    [openFileByPath, flashStatus]
  );

  // 1) Handle Finder "打开方式" & CLI arguments
  useEffect(() => {
    const drain = async () => {
      const pending = await takePendingFiles();
      if (pending.length > 0) {
        await openExternalPaths(pending);
      }
    };
    drain();

    let unlisten: (() => void) | undefined;
    listenPendingFiles(() => {
      drain();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, [openExternalPaths]);

  // 2) Handle Native OS File Drag-and-Drop onto NotePadPro window (with plugin drop-zone targeting!)
  useEffect(() => {
    const clearDropHighlights = () => {
      document
        .querySelectorAll("[data-np-drop-hover]")
        .forEach((el) => el.removeAttribute("data-np-drop-hover"));
    };

    const findTargetAt = (pos?: { x: number; y: number }) => {
      if (!pos) return null;
      const dpr = window.devicePixelRatio || 1;
      const pts =
        dpr !== 1
          ? [
              { x: pos.x / dpr, y: pos.y / dpr },
              { x: pos.x, y: pos.y },
            ]
          : [{ x: pos.x, y: pos.y }];
      for (const pt of pts) {
        if (pt.x < 0 || pt.y < 0 || pt.x > window.innerWidth || pt.y > window.innerHeight) {
          continue;
        }
        const els = document.elementsFromPoint(pt.x, pt.y);
        for (const el of els) {
          const key = el.getAttribute("data-np-file-drop");
          if (key) return { el, key };
        }
      }
      return null;
    };

    const handleMove = (pos?: { x: number; y: number }) => {
      const hit = findTargetAt(pos);
      if (hit) {
        setFileDragActive(false);
        clearDropHighlights();
        hit.el.setAttribute("data-np-drop-hover", "1");
      } else {
        clearDropHighlights();
        setFileDragActive(true);
      }
    };

    let unlisten: (() => void) | undefined;
    listenFileDrop({
      onEnter: handleMove,
      onOver: handleMove,
      onLeave: () => {
        setFileDragActive(false);
        clearDropHighlights();
      },
      onDrop: (paths, pos) => {
        setFileDragActive(false);
        clearDropHighlights();
        const hit = findTargetAt(pos);
        if (hit) {
          window.dispatchEvent(
            new CustomEvent("np-file-drop-target", {
              detail: { targetKey: hit.key, paths },
            })
          );
          return;
        }
        openExternalPaths(paths);
      },
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      clearDropHighlights();
      unlisten?.();
    };
  }, [openExternalPaths]);

  // Handle URL query params when spawned as a new tear-off window
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initialVault = params.get("vault");
    const initialFile = params.get("file");
    if (initialVault) {
      const rec: VaultRecord = { name: basename(initialVault), path: initialVault };
      setActiveVault(rec);
    }
    if (initialFile) {
      openFileByPath(initialFile);
    }
  }, []);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? null,
    [tabs, activeTabId]
  );

  const secondaryTab = useMemo(
    () => tabs.find((t) => t.id === secondaryTabId) ?? null,
    [tabs, secondaryTabId]
  );

  const outlineItems = useMemo(() => {
    if (!activeTab) return [];
    if (activeTab.ext === "docx" && activeTab.path) {
      return (docxOutlines[activeTab.path] ?? []).map((item, idx) => ({
        label: item.label,
        level: item.level,
        line: idx + 1,
        kind: "heading" as const,
        anchorId: item.id,
      }));
    }
    if (isRichViewerTab(activeTab) || activeTab.isBinary) return [];
    return extractOutline(activeTab.content, activeTab.ext);
  }, [activeTab, docxOutlines]);

  // Vault management
  const handlePickVaultFolder = async () => {
    const dir = await pickFolderDialog("选择本地目录作为文档库根目录");
    if (!dir) return;
    const rec: VaultRecord = { name: basename(dir), path: dir };
    setVaults((prev) => {
      const exists = prev.some((v) => v.path === dir);
      const next = exists ? prev : [rec, ...prev];
      localStorage.setItem("notepadpro_vaults", JSON.stringify(next));
      return next;
    });
    setActiveVault(rec);
    localStorage.setItem("notepadpro_active_vault", dir);
    setSidebarMode("vault");
    notify(`已选定「${rec.name}」为文档库根目录`);
  };

  const handleSelectVault = (v: VaultRecord) => {
    setActiveVault(v);
    localStorage.setItem("notepadpro_active_vault", v.path);
  };

  const handleRemoveVaultRecord = (path: string) => {
    setVaults((prev) => {
      const next = prev.filter((v) => v.path !== path);
      localStorage.setItem("notepadpro_vaults", JSON.stringify(next));
      if (activeVault?.path === path) {
        setActiveVault(next[0] ?? null);
      }
      return next;
    });
  };

  const handlePickCodeFolder = async () => {
    const dir = await pickFolderDialog(t.openFolderTooltip);
    if (!dir) return;
    setCodeRoot(dir);
    localStorage.setItem("notepadpro_code_root", dir);
    setSidebarMode("code");
    setSidebarOpen(true);
  };

  const handleOpenSingleFile = async () => {
    const files = await pickFilesDialog("打开本地文件或 PDF", undefined, true);
    if (files && files.length > 0) {
      await openExternalPaths(files);
    }
  };

  // Tree CRUD
  const handleCreateNote = async (parentDir: string, name: string) => {
    try {
      const initial = name.endsWith(".md")
        ? `# ${name.replace(/\.md$/i, "")}\n\n`
        : "";
      const created = await createFile(parentDir, name, initial);
      await (sidebarMode === "vault" ? refreshVault() : refreshCode());
      await openFileByPath(created);
    } catch (err) {
      notify(`创建失败: ${err}`);
    }
  };

  // Direct-tab Vault note creation (no sidebar title modal — opens right-pane tab immediately)
  const handleQuickCreateNote = async (parentDir: string) => {
    const base = "未命名笔记";
    for (let i = 1; i <= 99; i++) {
      const candidate = i === 1 ? `${base}.md` : `${base} ${i}.md`;
      try {
        const created = await createFile(parentDir, candidate, "");
        await refreshVault();
        await openFileByPath(created);
        return;
      } catch {
        // File exists, try next suffix
      }
    }
    notify("创建笔记失败：未命名笔记数量过多，请先整理目录");
  };

  const handleCreateFolder = async (parentDir: string, name: string) => {
    try {
      await createFolder(parentDir, name);
      await (sidebarMode === "vault" ? refreshVault() : refreshCode());
    } catch (err) {
      notify(`创建目录失败: ${err}`);
    }
  };

  const handleRenameEntry = async (oldPath: string, newName: string) => {
    try {
      const newPath = await renameEntry(oldPath, newName);
      setTabs((prev) =>
        prev.map((t) =>
          t.path === oldPath
            ? {
                ...t,
                id: `file:${newPath}`,
                path: newPath,
                title:
                  newName.endsWith(".md") && sidebarMode === "vault"
                    ? newName.replace(/\.md$/i, "")
                    : newName,
                ext: extname(newPath) || "txt",
              }
            : t
        )
      );
      if (activeTabId === `file:${oldPath}`) setActiveTabId(`file:${newPath}`);
      await (sidebarMode === "vault" ? refreshVault() : refreshCode());
    } catch (err) {
      notify(`重命名失败: ${err}`);
    }
  };

  const handleDeleteEntry = async (
    path: string,
    isDir: boolean,
    displayName: string
  ) => {
    const isAffected = (p?: string) =>
      Boolean(
        p &&
          (p === path ||
            (isDir && (p.startsWith(`${path}/`) || p.startsWith(`${path}\\`))))
      );
    const affectedTabs = tabsRef.current.filter((t) => isAffected(t.path));
    const dirtyAffected = affectedTabs.filter((t) => t.dirty);
    const dirtyWarning =
      dirtyAffected.length > 0
        ? `\n\n⚠️ 注意：以下 ${dirtyAffected.length} 个已打开文件包含未保存修改，删除后这些修改将一并丢弃：\n${dirtyAffected
            .slice(0, 4)
            .map((t) => `· ${t.title}`)
            .join("\n")}`
        : "";
    const ok = window.confirm(
      `确定将${isDir ? "目录" : "文件"}「${displayName}」移入系统回收站吗？${dirtyWarning}`
    );
    if (!ok) return;
    try {
      let mode: string;
      try {
        mode = await deleteEntry(path, false);
      } catch (trashErr) {
        const msg = String(trashErr);
        if (msg.startsWith("TRASH_UNAVAILABLE:")) {
          const forcePerm = window.confirm(
            `当前路径不支持移入系统回收站（${msg.replace("TRASH_UNAVAILABLE:", "")}）。\n是否【永久删除】「${displayName}」？此操作不可撤销！`
          );
          if (!forcePerm) return;
          mode = await deleteEntry(path, true);
        } else {
          throw trashErr;
        }
      }
      const affectedIds = new Set(affectedTabs.map((t) => t.id));
      affectedIds.forEach((id) => clearEditorHistory(id));
      setTabs((prev) => prev.filter((t) => !isAffected(t.path)));
      if (activeTabId && affectedIds.has(activeTabId)) setActiveTabId(null);
      if (secondaryTabId && affectedIds.has(secondaryTabId)) {
        setSecondaryTabId(null);
        setSplitOpen(false);
      }
      await (sidebarMode === "vault" ? refreshVault() : refreshCode());
      notify(
        mode === "trashed"
          ? `已将「${displayName}」移入系统回收站`
          : `已永久删除「${displayName}」`
      );
    } catch (err) {
      notify(`删除失败: ${err}`);
    }
  };

  const handleMoveEntry = async (srcPath: string, targetDir: string) => {
    try {
      const newPath = await moveEntry(srcPath, targetDir);
      if (newPath === srcPath) return;
      const remapPath = (p?: string) => {
        if (!p) return p;
        if (p === srcPath) return newPath;
        if (p.startsWith(`${srcPath}/`) || p.startsWith(`${srcPath}\\`)) {
          return `${newPath}${p.slice(srcPath.length)}`;
        }
        return p;
      };
      setTabs((prev) =>
        prev.map((tabItem) => {
          const updated = remapPath(tabItem.path);
          if (updated && updated !== tabItem.path) {
            return { ...tabItem, id: `file:${updated}`, path: updated };
          }
          return tabItem;
        })
      );
      if (activeTabId?.startsWith("file:")) {
        const mapped = remapPath(activeTabId.slice(5));
        if (mapped && `file:${mapped}` !== activeTabId) {
          setActiveTabId(`file:${mapped}`);
        }
      }
      if (secondaryTabId?.startsWith("file:")) {
        const mapped = remapPath(secondaryTabId.slice(5));
        if (mapped && `file:${mapped}` !== secondaryTabId) {
          setSecondaryTabId(`file:${mapped}`);
        }
      }
      await (sidebarMode === "vault" ? refreshVault() : refreshCode());
      notify(`已移动到「${basename(targetDir)}」`);
    } catch (err) {
      notify(`移动失败: ${err}`);
    }
  };

  // Create pure Plain Text tab
  const persistScratchpads = useCallback(
    (next: ScratchItem[]) => {
      setScratchpads(next);
      saveScratchpads(next)
        .then(() => setScratchSaveError(null))
        .catch((err) => {
          const msg = String(err);
          setScratchSaveError(msg);
          notify(`草稿保存失败（请及时另存为本地文件）: ${msg}`);
        });
    },
    [notify]
  );

  const persistSingleScratchpad = useCallback(
    (item: ScratchItem) => {
      upsertScratchpadItem(item)
        .then((merged) => {
          setScratchpads(merged);
          setScratchSaveError(null);
        })
        .catch((err) => {
          const msg = String(err);
          setScratchSaveError(msg);
          notify(`草稿自动保存失败（请及时另存）: ${msg}`);
        });
    },
    [notify]
  );

  const handleCreatePlainTextTab = useCallback(
    (extArg?: unknown, initialContent?: string) => {
      setUserClosedAllTabs(false);
      const ext = typeof extArg === "string" && extArg.trim() ? extArg.trim().toLowerCase() : "txt";
      const content = typeof initialContent === "string" ? initialContent : "";
      const id = `scratch_${Date.now()}`;
      const idx = scratchpads.length + 1;
      const item: ScratchItem = {
        id,
        title: `${t.untitledPrefix} ${idx}`,
        content,
        language: ext,
        updatedAt: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        updatedAtMs: Date.now(),
      };
      setScratchpads((prev) => [item, ...prev]);
      persistSingleScratchpad(item);

      const tab: OpenTab = {
        id: `scratch:${id}`,
        kind: "scratch",
        scratchId: id,
        title: item.title,
        ext,
        content,
        encoding: "UTF-8",
        lineEnding: "LF",
        dirty: false,
      };
      setTabs((prev) => [...prev, tab]);
      setActiveTabId(tab.id);
    },
    [scratchpads.length, persistSingleScratchpad, t.untitledPrefix]
  );

  // Create standalone Tablet-Feel Whiteboard tab
  const handleCreateWhiteboardTab = useCallback(() => {
    setUserClosedAllTabs(false);
    const n = drawCounterRef.current++;
    const tab: OpenTab = {
      id: `draw:${Date.now()}_${n}`,
      kind: "draw",
      title: `${t.wbUntitledPrefix} ${n}`,
      ext: "npdraw",
      content: EMPTY_WHITEBOARD_JSON,
      encoding: "UTF-8",
      lineEnding: "LF",
      dirty: false,
    };
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
  }, [t.wbUntitledPrefix]);

  const handleOpenScratch = (item: ScratchItem) => {
    const tabId = `scratch:${item.id}`;
    const existing = tabs.find((t) => t.id === tabId);
    if (existing) {
      setActiveTabId(existing.id);
      return;
    }
    const tab: OpenTab = {
      id: tabId,
      kind: "scratch",
      scratchId: item.id,
      title: item.title,
      ext: item.language || "txt",
      content: item.content,
      encoding: "UTF-8",
      lineEnding: "LF",
      dirty: false,
    };
    setTabs((prev) => [...prev, tab]);
    setActiveTabId(tab.id);
  };

  const handleDeleteScratch = (id: string) => {
    setScratchpads((prev) => prev.filter((s) => s.id !== id));
    deleteScratchpadItems([id])
      .then((merged) => {
        setScratchpads(merged);
        setScratchSaveError(null);
      })
      .catch((err) => {
        setScratchSaveError(String(err));
        notify(`删除草稿失败: ${err}`);
      });
    setTabs((prev) => prev.filter((t) => t.scratchId !== id));
    if (activeTabId === `scratch:${id}`) setActiveTabId(null);
  };

  const handleBatchDeleteScratch = (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    setScratchpads((prev) => prev.filter((s) => !idSet.has(s.id)));
    deleteScratchpadItems(ids)
      .then((merged) => {
        setScratchpads(merged);
        setScratchSaveError(null);
      })
      .catch((err) => {
        setScratchSaveError(String(err));
        notify(`批量清理草稿失败: ${err}`);
      });
    setTabs((prev) => prev.filter((t) => !t.scratchId || !idSet.has(t.scratchId)));
    if (activeTabId && idSet.has(activeTabId.replace("scratch:", ""))) {
      setActiveTabId(null);
    }
    flashStatus(`已批量清理 ${ids.length} 条草稿`);
  };

  const handleClearAllScratch = () => {
    if (scratchpads.length === 0) return;
    const ok = window.confirm(
      `确定清空全部 ${scratchpads.length} 条未保存草稿吗？此操作无法撤销。`
    );
    if (!ok) return;
    const count = scratchpads.length;
    persistScratchpads([]);
    setTabs((prev) => prev.filter((t) => t.kind !== "scratch"));
    if (activeTabId?.startsWith("scratch:")) setActiveTabId(null);
    flashStatus(`已清空全部 ${count} 条草稿`);
  };

  const handleChangeScratchRetention = (val: ScratchRetention) => {
    setScratchRetention(val);
    localStorage.setItem("notepadpro_scratch_retention", val);
    const { kept, removed } = pruneScratchpads(scratchpads, val);
    if (removed > 0) {
      persistScratchpads(kept);
      const removedIds = new Set(
        scratchpads.filter((s) => !kept.some((k) => k.id === s.id)).map((s) => s.id)
      );
      setTabs((prev) =>
        prev.filter((t) => !t.scratchId || !removedIds.has(t.scratchId))
      );
      flashStatus(`保留策略已更新，并清理 ${removed} 条过期草稿`);
    } else {
      const label =
        val === "forever"
          ? "永久本地保存"
          : val === "7d"
          ? "自动清理 7 天前草稿"
          : "自动清理 30 天前草稿";
      flashStatus(`草稿保留策略：${label}`);
    }
  };

  // Code navigation history (VS Code Back / Forward)
  const handleNavigateLocation = useCallback(
    (targetPath: string, line?: number, origin?: { path?: string; line: number }) => {
      if (origin?.path) {
        setNavBack((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.path === origin.path && last.line === origin.line) {
            return prev;
          }
          return [...prev.slice(-59), { path: origin.path!, line: origin.line }];
        });
        setNavForward([]);
      }
      openFileByPath(targetPath, line);
    },
    [openFileByPath]
  );

  const handleNavBack = useCallback(() => {
    if (navBack.length === 0) return;
    const target = navBack[navBack.length - 1];
    setNavBack((prev) => prev.slice(0, -1));
    if (activeTab?.path) {
      const curLine = cursorPos.line > 0 ? cursorPos.line : activeTab.jumpLine || 1;
      setNavForward((prev) => [
        ...prev.slice(-59),
        { path: activeTab.path!, line: curLine },
      ]);
    }
    openFileByPath(target.path, target.line);
  }, [navBack, activeTab, cursorPos.line, openFileByPath]);

  const handleNavForward = useCallback(() => {
    if (navForward.length === 0) return;
    const target = navForward[navForward.length - 1];
    setNavForward((prev) => prev.slice(0, -1));
    if (activeTab?.path) {
      const curLine = cursorPos.line > 0 ? cursorPos.line : activeTab.jumpLine || 1;
      setNavBack((prev) => [
        ...prev.slice(-59),
        { path: activeTab.path!, line: curLine },
      ]);
    }
    openFileByPath(target.path, target.line);
  }, [navForward, activeTab, cursorPos.line, openFileByPath]);

  const handlePromoteScratch = async (item: ScratchItem) => {
    const targetDir =
      activeVault?.path ?? (await pickFolderDialog("选择要归档到的本地文档库目录"));
    if (!targetDir) return;
    try {
      const created = await promoteScratchToVault(item.title, item.content, targetDir);
      handleDeleteScratch(item.id);
      setSidebarMode("vault");
      await refreshVault();
      await openFileByPath(created);
      notify(`「${item.title}」已归档为文档库笔记`);
    } catch (err) {
      notify(`归档失败: ${err}`);
    }
  };

  // Change format/language of active tab
  const handleChangeTabFormat = (newExt: string) => {
    setFormatMenuOpen(false);
    if (
      !activeTab ||
      activeTab.ext === "pdf" ||
      activeTab.kind === "draw" ||
      activeTab.kind === "plugin"
    )
      return;
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, ext: newExt } : t))
    );
    if (activeTab.kind === "scratch" && activeTab.scratchId) {
      setScratchpads((prev) => {
        const target = prev.find((s) => s.id === activeTab.scratchId);
        if (target) {
          persistSingleScratchpad({ ...target, language: newExt });
        }
        return prev.map((s) =>
          s.id === activeTab.scratchId ? { ...s, language: newExt } : s
        );
      });
    }
    flashStatus(`已切换为「${getFormatLabel(newExt)}」`);
  };

  // Editing & saving
  const handleContentChange = useCallback(
    (tabId: string, nextContent: string) => {
      if (reviewTabIdsRef.current.has(tabId)) return;
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId
            ? {
                ...t,
                content: nextContent,
                dirty: t.kind === "file" || t.kind === "draw",
                editRev: (t.editRev ?? 0) + 1,
              }
            : t
        )
      );

      if (tabId.startsWith("scratch:")) {
        const sid = tabId.replace("scratch:", "");
        const updatedAt = new Date().toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
        });
        const updatedAtMs = Date.now();
        setScratchpads((prev) => {
          let updatedItem: ScratchItem | null = null;
          const next = prev.map((s) => {
            if (s.id === sid) {
              updatedItem = {
                ...s,
                content: nextContent,
                updatedAt,
                updatedAtMs,
              };
              return updatedItem;
            }
            return s;
          });
          if (updatedItem) {
            persistSingleScratchpad(updatedItem);
          }
          return next;
        });
      }
    },
    [persistSingleScratchpad]
  );

  const handleSaveWhiteboardToDir = useCallback(
    async (tab: OpenTab, targetDir: string) => {
      const payload = tab.content && tab.content.trim() ? tab.content : EMPTY_WHITEBOARD_JSON;
      // If already saved on disk, persist latest edits first and move if target dir differs
      if (tab.path) {
        const curParent = tab.path.slice(
          0,
          Math.max(tab.path.lastIndexOf("/"), tab.path.lastIndexOf("\\"))
        );
        try {
          await writeTextFile(tab.path, payload, "UTF-8", "LF");
          setTabs((prev) =>
            prev.map((item) =>
              item.id === tab.id ? { ...item, content: payload, dirty: false } : item
            )
          );
          if (curParent !== targetDir) {
            await handleMoveEntry(tab.path, targetDir);
          } else {
            notify(`画板已保存在「${basename(targetDir)}」`);
          }
        } catch (err) {
          notify(`保存画板失败: ${err}`);
        }
        return;
      }

      const rawBase = tab.title
        .replace(/\.npdraw$/i, "")
        .replace(/[\\/:*?"<>|]/g, "")
        .trim() || "画板";
      for (let i = 1; i <= 99; i++) {
        const candidate = i === 1 ? `${rawBase}.npdraw` : `${rawBase} ${i}.npdraw`;
        try {
          const created = await createFile(targetDir, candidate, payload);
          const newId = `file:${created}`;
          const displayTitle =
            sidebarModeRef.current === "vault"
              ? candidate.replace(/\.npdraw$/i, "")
              : candidate;
          setTabs((prev) =>
            prev.map((item) =>
              item.id === tab.id
                ? {
                    ...item,
                    id: newId,
                    path: created,
                    title: displayTitle,
                    ext: "npdraw",
                    content: payload,
                    dirty: false,
                  }
                : item
            )
          );
          if (activeTabId === tab.id) setActiveTabId(newId);
          if (secondaryTabId === tab.id) setSecondaryTabId(newId);
          await refreshVault();
          await refreshCode();
          notify(`画板已保存到「${basename(targetDir)}」`);
          return;
        } catch {
          // Name exists, try next suffix
        }
      }
      notify("保存画板失败：目录中同名画板过多");
    },
    [activeTabId, secondaryTabId, refreshVault, refreshCode, notify]
  );

  const handleSaveWhiteboardToVault = useCallback(
    async (tab: OpenTab) => {
      const targetDir =
        activeVault?.path ?? (await pickFolderDialog("选择要保存画板的本地文档库目录"));
      if (!targetDir) return;
      if (!activeVault) {
        const rec: VaultRecord = { name: basename(targetDir), path: targetDir };
        setVaults((prev) => {
          const exists = prev.some((v) => v.path === targetDir);
          const next = exists ? prev : [rec, ...prev];
          localStorage.setItem("notepadpro_vaults", JSON.stringify(next));
          return next;
        });
        setActiveVault(rec);
        localStorage.setItem("notepadpro_active_vault", targetDir);
      }
      setSidebarMode("vault");
      setSidebarOpen(true);
      await handleSaveWhiteboardToDir(tab, targetDir);
    },
    [activeVault, handleSaveWhiteboardToDir]
  );

  // Pre-write external conflict / deletion guard shared by text & whiteboard save paths
  const ensureSafeToOverwrite = useCallback(
    async (
      tab: OpenTab,
      payload: string,
      encoding: string,
      lineEnding: string
    ): Promise<"proceed" | "saved-copy" | "cancel"> => {
      if (!tab.path) return "proceed";
      try {
        const stat = await getFileStat(tab.path);
        if (!stat.exists) {
          const recreate = window.confirm(
            `文件「${tab.title}」在磁盘上已被外部删除或移动。\n\n点击「确定」重新创建并保存到原路径；\n点击「取消」中止保存（保留当前编辑内容，可另存副本）。`
          );
          return recreate ? "proceed" : "cancel";
        }
        const externallyChanged =
          (typeof tab.diskMtimeMs === "number" &&
            tab.diskMtimeMs > 0 &&
            stat.mtimeMs !== tab.diskMtimeMs) ||
          (typeof tab.diskSizeBytes === "number" && stat.sizeBytes !== tab.diskSizeBytes);
        if (externallyChanged) {
          const overwrite = window.confirm(
            `⚠️ 冲突警告：「${tab.title}」已在外部或其他窗口被修改！\n\n点击「确定」使用当前内容覆盖磁盘版本；\n点击「取消」中止覆盖（接下来可选择另存为新副本保留双方内容）。`
          );
          if (overwrite) return "proceed";
          const saveCopy = window.confirm(
            `是否将您当前的本地修改另存为新副本（不覆盖磁盘上的外部新版本）？`
          );
          if (saveCopy) {
            const copyDest = await saveFileDialog(
              "另存冲突副本",
              `copy_${basename(tab.path)}`,
              tab.ext ? [tab.ext.replace(/^\./, "")] : undefined
            );
            if (copyDest) {
              await writeTextFile(copyDest, payload, encoding, lineEnding, false);
              notify(`已另存冲突副本至 ${basename(copyDest)}，外部文件保持未动`);
              return "saved-copy";
            }
          }
          return "cancel";
        }
      } catch {
        // Proceed if stat unavailable
      }
      return "proceed";
    },
    [notify]
  );

  // Write text file with lossless encoding guard (prompts on LOSSY_ENCODING instead of corrupting!)
  const writeTextWithLossyGuard = useCallback(
    async (
      filePath: string,
      content: string,
      encoding: string,
      lineEnding: string
    ): Promise<{ saved: boolean; finalEncoding: string }> => {
      try {
        await writeTextFile(filePath, content, encoding, lineEnding, false);
        return { saved: true, finalEncoding: encoding };
      } catch (err) {
        const msg = String(err);
        if (!msg.startsWith("LOSSY_ENCODING:")) {
          throw err;
        }
        const detail = msg.replace("LOSSY_ENCODING:", "");
        const switchUtf8 = window.confirm(
          `⚠️ 编码有损提醒：\n${detail}\n\n点击「确定」改用 UTF-8 无损保存（推荐）；\n点击「取消」决定是否强行按 ${encoding} 有损保存或取消。`
        );
        if (switchUtf8) {
          await writeTextFile(filePath, content, "UTF-8", lineEnding, false);
          return { saved: true, finalEncoding: "UTF-8" };
        }
        const forceLossy = window.confirm(
          `确定强行按 ${encoding} 有损保存吗？\n不可映射的字符将被替换且无法恢复；点击「取消」中止保存，不修改原文件。`
        );
        if (!forceLossy) {
          return { saved: false, finalEncoding: encoding };
        }
        await writeTextFile(filePath, content, encoding, lineEnding, true);
        return { saved: true, finalEncoding: encoding };
      }
    },
    []
  );

  const handleSaveTab = useCallback(
    async (tab: OpenTab | null) => {
      if (!tab) return;
      if (reviewTabIdsRef.current.has(tab.id)) {
        notify(
          resolvedLang.startsWith("zh")
            ? "审阅模式下原文件已锁定只读，所有圈画和批注已自动独立保存"
            : "Review Mode locks the original file; annotations are auto-saved separately"
        );
        return;
      }
      if (tab.kind === "plugin") return;

      if ((tab.ext === "docx" || tab.ext === "pptx" || tab.ext === "xlsx" || tab.ext === "pdf") && tab.path) {
        window.dispatchEvent(
          new CustomEvent("np-office-save", { detail: { path: tab.path } })
        );
        return;
      }

      if (isRichViewerTab(tab) && tab.kind !== "draw") return;

      // Serialize concurrent saves per tab so rapid Cmd+S calls NEVER complete out of order!
      const queueKey = tab.path || tab.id;
      const prevTask = saveQueueRef.current.get(queueKey) ?? Promise.resolve();
      const nextTask = prevTask
        .catch(() => {})
        .then(async () => {
          // Always read the latest tab snapshot at execution time!
          const latestTab = tabsRef.current.find((t) => t.id === tab.id) ?? tab;
          if (latestTab.truncated) {
            notify("当前为大文件安全预览模式，禁止保存以免截断原文件；请先点击顶部「完整加载」后再编辑保存");
            return;
          }
          const savedRev = latestTab.editRev ?? 0;

          // 1. Save or Save-As editable vector whiteboard (.npdraw / .npdraw.svg / renamed editable .svg)
          if (latestTab.kind === "draw") {
            const payload =
              latestTab.content && latestTab.content.trim()
                ? latestTab.content
                : EMPTY_WHITEBOARD_JSON;
            if (latestTab.path) {
              const guard = await ensureSafeToOverwrite(latestTab, payload, "UTF-8", "LF");
              if (guard !== "proceed") return;
              try {
                await writeTextFile(latestTab.path, payload, "UTF-8", "LF", false);
                const freshStat = await getFileStat(latestTab.path).catch(() => null);
                invalidateLocalImageCache(latestTab.path);
                setTabs((prev) =>
                  prev.map((t) =>
                    t.id === latestTab.id
                      ? {
                          ...t,
                          // Never overwrite t.content with stale payload and only clear dirty if no newer edits arrived!
                          dirty: (t.editRev ?? 0) === savedRev ? false : true,
                          diskMtimeMs: freshStat?.mtimeMs ?? t.diskMtimeMs,
                          diskSizeBytes: freshStat?.sizeBytes ?? t.diskSizeBytes,
                        }
                      : t
                  )
                );
                flashStatus(`已保存 ${latestTab.title}`);
              } catch (err) {
                notify(`保存画板失败: ${err}`);
              }
              return;
            }
            const defaultName = `${latestTab.title.replace(/\.npdraw$/i, "")}.npdraw`;
            const picked = await saveFileDialog("保存画板到本地目录", defaultName, ["npdraw"]);
            if (!picked) return;
            try {
              await writeTextFile(picked, payload, "UTF-8", "LF", false);
              const freshStat = await getFileStat(picked).catch(() => null);
              deleteUnsavedWhiteboard(latestTab.id).catch(() => {});
              const newId = `file:${picked}`;
              const displayTitle =
                sidebarModeRef.current === "vault"
                  ? basename(picked).replace(/\.npdraw$/i, "")
                  : basename(picked);
              setTabs((prev) =>
                prev.map((t) =>
                  t.id === latestTab.id
                    ? {
                        ...t,
                        id: newId,
                        path: picked,
                        title: displayTitle,
                        ext: "npdraw",
                        dirty: (t.editRev ?? 0) === savedRev ? false : true,
                        diskMtimeMs: freshStat?.mtimeMs,
                        diskSizeBytes: freshStat?.sizeBytes,
                      }
                    : t
                )
              );
              if (activeTabId === latestTab.id) setActiveTabId(newId);
              if (secondaryTabId === latestTab.id) setSecondaryTabId(newId);
              await refreshVault();
              await refreshCode();
              notify(`画板已保存到 ${basename(picked)}`);
            } catch (err) {
              notify(`保存画板失败: ${err}`);
            }
            return;
          }

          // 2. Save Scratchpad to disk
          if (latestTab.kind === "scratch") {
            const ext = latestTab.ext || "txt";
            const defaultName = `${latestTab.title}.${ext}`;
            const picked = await saveFileDialog("保存文本文档到磁盘", defaultName, [ext]);
            if (!picked) {
              if (scratchSaveErrorRef.current) {
                notify(`未选择路径，且后台草稿箱保存异常（${scratchSaveErrorRef.current}），请尽快另存！`);
              } else {
                notify("未选择路径（草稿已自动保存在后台，不会丢失）");
              }
              return;
            }
            try {
              const res = await writeTextWithLossyGuard(
                picked,
                latestTab.content,
                latestTab.encoding,
                latestTab.lineEnding
              );
              if (!res.saved) {
                notify("已取消保存，原文件未修改");
                return;
              }
              const freshStat = await getFileStat(picked).catch(() => null);
              if (latestTab.scratchId) {
                const sid = latestTab.scratchId;
                setScratchpads((prev) => prev.filter((s) => s.id !== sid));
                deleteScratchpadItems([sid]).catch(() => {});
              }
              const newId = `file:${picked}`;
              const newExt = extname(picked) || ext;
              setTabs((prev) =>
                prev.map((t) =>
                  t.id === latestTab.id
                    ? {
                        ...t,
                        id: newId,
                        kind: "file",
                        scratchId: undefined,
                        path: picked,
                        title: basename(picked),
                        ext: newExt,
                        encoding: res.finalEncoding,
                        dirty: (t.editRev ?? 0) === savedRev ? false : true,
                        diskMtimeMs: freshStat?.mtimeMs,
                        diskSizeBytes: freshStat?.sizeBytes,
                      }
                    : t
                )
              );
              setActiveTabId(newId);
              notify(`已保存到 ${basename(picked)} (${res.finalEncoding})`);
            } catch (err) {
              notify(`保存失败: ${err}`);
            }
            return;
          }

          // 3. Save disk-backed text / code / Markdown file
          if (!latestTab.path) return;
          const guard = await ensureSafeToOverwrite(
            latestTab,
            latestTab.content,
            latestTab.encoding,
            latestTab.lineEnding
          );
          if (guard !== "proceed") return;
          try {
            const res = await writeTextWithLossyGuard(
              latestTab.path,
              latestTab.content,
              latestTab.encoding,
              latestTab.lineEnding
            );
            if (!res.saved) {
              notify("已取消保存，原文件未修改");
              return;
            }
            const freshStat = await getFileStat(latestTab.path).catch(() => null);
            setTabs((prev) =>
              prev.map((t) =>
                t.id === latestTab.id
                  ? {
                      ...t,
                      encoding: res.finalEncoding,
                      dirty: (t.editRev ?? 0) === savedRev ? false : true,
                      diskMtimeMs: freshStat?.mtimeMs ?? t.diskMtimeMs,
                      diskSizeBytes: freshStat?.sizeBytes ?? t.diskSizeBytes,
                    }
                  : t
              )
            );
            flashStatus(`已保存 ${latestTab.title} (${res.finalEncoding})`);
          } catch (err) {
            notify(`保存失败: ${err}`);
          }
        });
      saveQueueRef.current.set(queueKey, nextTask);
      await nextTask;
    },
    [
      activeTabId,
      secondaryTabId,
      resolvedLang,
      refreshVault,
      refreshCode,
      notify,
      flashStatus,
      ensureSafeToOverwrite,
      writeTextWithLossyGuard,
    ]
  );

  // Track MRU order for smart keep-alive LRU eviction of clean stateful tabs
  useEffect(() => {
    const activeIds = [activeTabId, splitOpen ? secondaryTabId : null].filter(
      (id): id is string => Boolean(id)
    );
    if (activeIds.length === 0) return;
    setKeepAliveMru((prev) => {
      const next = [...activeIds, ...prev.filter((id) => !activeIds.includes(id))].slice(0, 32);
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) return prev;
      return next;
    });
  }, [activeTabId, secondaryTabId, splitOpen]);

  // Batch tab closing helpers (for Tab Context Menu!)
  const closeTabIds = (idsToClose: Set<string>) => {
    const dirtyNames = tabs
      .filter((t) => idsToClose.has(t.id) && t.dirty)
      .map((t) => t.title);
    if (
      dirtyNames.length > 0 &&
      !window.confirm(
        `以下 ${dirtyNames.length} 个文件有未保存修改：${dirtyNames.slice(0, 3).join("、")}，确定关闭吗？`
      )
    ) {
      return;
    }
    // Push reopenable saved files / existing scratchpads onto closed-tab stack (Cmd/Ctrl+Shift+T)
    const closedItems = tabs.filter((t) => idsToClose.has(t.id));
    for (const item of closedItems) {
      if (item.kind === "file" && item.path) {
        closedTabsRef.current = [
          { kind: "file" as const, path: item.path, title: item.title, ext: item.ext },
          ...closedTabsRef.current.filter((c) => c.path !== item.path),
        ].slice(0, 20);
      } else if (item.kind === "scratch" && item.scratchId) {
        closedTabsRef.current = [
          { kind: "scratch" as const, scratchId: item.scratchId, title: item.title, ext: item.ext },
          ...closedTabsRef.current.filter((c) => c.scratchId !== item.scratchId),
        ].slice(0, 20);
      }
    }
    setClosedTabCount(closedTabsRef.current.length);

    idsToClose.forEach((id) => {
      clearEditorHistory(id);
      if (id.startsWith("draw:")) deleteUnsavedWhiteboard(id).catch(() => {});
    });
    const nextTabs = tabs.filter((t) => !idsToClose.has(t.id));
    setTabs(nextTabs);
    if (nextTabs.length === 0) {
      setUserClosedAllTabs(true);
    }
    if (activeTabId && idsToClose.has(activeTabId)) {
      setActiveTabId(nextTabs[nextTabs.length - 1]?.id ?? null);
    }
    if (secondaryTabId && idsToClose.has(secondaryTabId)) {
      setSecondaryTabId(null);
      setSplitOpen(false);
    }
  };

  const handleReopenClosedTab = useCallback(async () => {
    while (closedTabsRef.current.length > 0) {
      const entry = closedTabsRef.current.shift()!;
      setClosedTabCount(closedTabsRef.current.length);
      if (entry.kind === "file" && entry.path) {
        await openFileByPath(entry.path);
        flashStatus(
          resolvedLang.startsWith("zh")
            ? `已重新打开 ${entry.title}`
            : `Reopened ${entry.title}`
        );
        return;
      }
      if (entry.kind === "scratch" && entry.scratchId) {
        const sc = scratchpads.find((s) => s.id === entry.scratchId);
        if (sc) {
          setUserClosedAllTabs(false);
          const tabId = `scratch:${sc.id}`;
          const existing = tabsRef.current.find((t) => t.id === tabId);
          if (existing) {
            setActiveTabId(existing.id);
          } else {
            const tab: OpenTab = {
              id: tabId,
              kind: "scratch",
              scratchId: sc.id,
              title: sc.title,
              ext: sc.language || "txt",
              content: sc.content,
              encoding: "UTF-8",
              lineEnding: "LF",
              dirty: false,
            };
            setTabs((prev) => [...prev, tab]);
            setActiveTabId(tab.id);
          }
          flashStatus(
            resolvedLang.startsWith("zh")
              ? `已重新打开 ${sc.title}`
              : `Reopened ${sc.title}`
          );
          return;
        }
      }
    }
    flashStatus(
      resolvedLang.startsWith("zh")
        ? "没有可恢复的最近关闭标签页"
        : "No recently closed tabs"
    );
  }, [openFileByPath, scratchpads, flashStatus, resolvedLang]);

  const handleCloseTab = (tabId: string) => closeTabIds(new Set([tabId]));

  const handleCloseOtherTabs = (keepId: string) => {
    const toClose = new Set(tabs.filter((t) => t.id !== keepId).map((t) => t.id));
    closeTabIds(toClose);
    setActiveTabId(keepId);
  };

  const handleCloseLeftTabs = (targetId: string) => {
    const idx = tabs.findIndex((t) => t.id === targetId);
    if (idx <= 0) return;
    closeTabIds(new Set(tabs.slice(0, idx).map((t) => t.id)));
  };

  const handleCloseRightTabs = (targetId: string) => {
    const idx = tabs.findIndex((t) => t.id === targetId);
    if (idx < 0 || idx >= tabs.length - 1) return;
    closeTabIds(new Set(tabs.slice(idx + 1).map((t) => t.id)));
  };

  const handleCloseAllTabs = () => {
    closeTabIds(new Set(tabs.map((t) => t.id)));
  };

  const handleToggleSplit = () => {
    if (splitOpen) {
      setSplitOpen(false);
      return;
    }
    const other = tabs.find((t) => t.id !== activeTabId) ?? activeTab;
    if (other) {
      setSecondaryTabId(other.id);
      setSplitOpen(true);
    } else {
      notify("请先打开至少一个文档再开启分屏");
    }
  };

  const handleTearOffWindow = async () => {
    try {
      await openNewWindow({
        filePath: activeTab?.path,
        vaultPath: activeVault?.path,
        title: activeTab ? `NotePadPro — ${activeTab.title}` : "NotePadPro",
      });
      flashStatus("已打开新窗口");
    } catch (err) {
      notify(`打开新窗口失败: ${err}`);
    }
  };

  // ==================== Ultra-Lightweight Plugin Ecosystem ====================
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const codeRootRef = useRef(codeRoot);
  codeRootRef.current = codeRoot;
  const activeVaultRef = useRef(activeVault);
  activeVaultRef.current = activeVault;
  const resolvedLangRef = useRef(resolvedLang);
  resolvedLangRef.current = resolvedLang;
  const openFileByPathRef = useRef(openFileByPath);
  openFileByPathRef.current = openFileByPath;

  // Allow embedded editable .npdraw.svg widgets in Markdown to reopen directly in Whiteboard
  useEffect(() => {
    const onOpenFile = (ev: Event) => {
      const targetPath = (ev as CustomEvent<string>).detail;
      if (typeof targetPath === "string" && targetPath) {
        openFileByPathRef.current(targetPath);
      }
    };
    window.addEventListener("np-open-file", onOpenFile);
    return () => window.removeEventListener("np-open-file", onOpenFile);
  }, []);
  const handleContentChangeRef = useRef(handleContentChange);
  handleContentChangeRef.current = handleContentChange;
  const editorSettingsRef = useRef(editorSettings);
  editorSettingsRef.current = editorSettings;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const buildPluginBridge = useCallback(
    (): PluginHostBridge => ({
      isZh: () =>
        resolvedLangRef.current === "zh-CN" || resolvedLangRef.current === "zh-TW",
      notify: (msg: string) => notifyRef.current(msg),
      getActiveTab: () => activeTabRef.current,
      getOpenTabs: () => tabsRef.current,
      updateActiveContent: (next: string) => {
        const cur = activeTabRef.current;
        if (cur && !isRichViewerTab(cur)) {
          handleContentChangeRef.current(cur.id, next);
        }
      },
      getActiveSelection: () => getActiveEditorSelection(),
      replaceActiveSelection: (next: string) => replaceActiveEditorSelection(next),
      openFile: async (path: string) => {
        await openFileByPathRef.current(path);
      },
      createTab: (title: string, content: string, ext = "txt") => {
        const id = `scratch_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
        const tab: OpenTab = {
          id: `scratch:${id}`,
          kind: "scratch",
          scratchId: id,
          title,
          ext,
          content,
          encoding: "UTF-8",
          lineEnding: "LF",
          dirty: false,
        };
        setTabs((prev) => [...prev, tab]);
        setActiveTabId(tab.id);
      },
      openPluginPanelTab: (pluginId: string, panelId: string, title: string) => {
        const tabId = `plugin:${pluginId}:${panelId}`;
        setTabs((prev) => {
          const exists = prev.some((item) => item.id === tabId);
          if (exists) {
            return prev.map((item) =>
              item.id === tabId ? { ...item, title } : item
            );
          }
          const nextTab: OpenTab = {
            id: tabId,
            kind: "plugin",
            pluginId,
            pluginPanelId: panelId,
            title,
            ext: "plugin",
            content: "",
            encoding: "UTF-8",
            lineEnding: "LF",
            dirty: false,
          };
          return [...prev, nextTab];
        });
        setActiveTabId(tabId);
      },
      closePluginTabs: (pluginId: string) => {
        const prefix = `plugin:${pluginId}:`;
        setTabs((prev) =>
          prev.filter((item) => !(item.kind === "plugin" && item.pluginId === pluginId))
        );
        setActiveTabId((cur) => (cur && cur.startsWith(prefix) ? null : cur));
        setSecondaryTabId((cur) => (cur && cur.startsWith(prefix) ? null : cur));
      },
      getWorkspaceRootDir: () =>
        codeRootRef.current ?? activeVaultRef.current?.path ?? null,
      openWorkspaceFolder: (dir: string) => {
        setCodeRoot(dir);
        localStorage.setItem("notepadpro_code_root", dir);
        setSidebarMode("code");
        setSidebarOpen(true);
      },
      getVimConfig: () => ({
        vimMode: editorSettingsRef.current.vimMode,
        vimRelativeNumbers: editorSettingsRef.current.vimRelativeNumbers,
        vimJkEscape: editorSettingsRef.current.vimJkEscape,
      }),
      setVimConfig: (patch) => {
        setEditorSettings((prev) => ({
          ...prev,
          ...(patch.vimMode !== undefined ? { vimMode: patch.vimMode } : {}),
          ...(patch.vimRelativeNumbers !== undefined
            ? { vimRelativeNumbers: patch.vimRelativeNumbers }
            : {}),
          ...(patch.vimJkEscape !== undefined ? { vimJkEscape: patch.vimJkEscape } : {}),
        }));
      },
    }),
    []
  );

  const pluginRuntimeRef = useRef<PluginRuntime | null>(null);
  if (!pluginRuntimeRef.current) {
    pluginRuntimeRef.current = new PluginRuntime(buildPluginBridge());
  }
  pluginRuntimeRef.current.updateBridge(buildPluginBridge());

  useEffect(() => {
    const rt = pluginRuntimeRef.current;
    if (!rt) return;
    return rt.subscribe(() => setPluginRuntimeRev((v) => v + 1));
  }, []);

  const syncInstalledPlugins = useCallback(
    async (safeOverride?: boolean) => {
      const rt = pluginRuntimeRef.current;
      if (!rt) return;
      const isSafe = safeOverride ?? pluginSafeModeRef.current;
      try {
        let list = await pluginListInstalled();
        // Auto-upgrade bundled official plugins ONLY when bundled version is strictly newer (never downgrade online-updated plugins!)
        let upgradedAny = false;
        for (const item of list) {
          if (item.source === "official") {
            const bundledVer = getBuiltinOfficialVersion(item.manifest.id);
            if (bundledVer && isNewerSemver(bundledVer, item.manifest.version)) {
              try {
                const bundled = await getBuiltinOfficialBundle(item.manifest.id);
                if (!bundled) continue;
                const wasEnabled = item.enabled;
                await pluginInstallFiles({
                  manifestJson: bundled.manifestJson,
                  code: bundled.code,
                  css: bundled.css ?? null,
                  source: "official",
                });
                if (!wasEnabled) {
                  await pluginSetEnabled(item.manifest.id, false);
                }
                upgradedAny = true;
              } catch {
                // ignore auto-upgrade error
              }
            }
          }
        }
        if (upgradedAny) {
          list = await pluginListInstalled();
        }
        setInstalledPlugins(list);
        if (isSafe) {
          rt.deactivateAll();
          loadedPluginSigRef.current.clear();
          setEditorSettings((prev) => (prev.vimMode ? { ...prev, vimMode: false } : prev));
          return;
        }
        const enabledIds = new Set(
          list.filter((p) => p.enabled).map((p) => p.manifest.id)
        );
        // Vim mode is now controlled strictly by the official vim-mode plugin
        if (!enabledIds.has("vim-mode")) {
          setEditorSettings((prev) => (prev.vimMode ? { ...prev, vimMode: false } : prev));
        }
        // Deactivate plugins that were disabled or removed
        for (const [id] of Array.from(loadedPluginSigRef.current.entries())) {
          if (!enabledIds.has(id)) {
            rt.deactivatePlugin(id, true);
            loadedPluginSigRef.current.delete(id);
          }
        }
        // Activate or hot-update enabled plugins (re-activates cleanly when UI language switches!)
        for (const item of list) {
          if (!item.enabled) continue;
          const sig = `${item.manifest.version}:${item.code.length}:${item.css?.length ?? 0}:${item.installedAt}:${resolvedLangRef.current}`;
          const prevSig = loadedPluginSigRef.current.get(item.manifest.id);
          if (!rt.isActive(item.manifest.id) || prevSig !== sig) {
            try {
              await rt.activatePlugin(item);
              loadedPluginSigRef.current.set(item.manifest.id, sig);
            } catch (err) {
              notify(`插件「${item.manifest.name}」启动失败: ${err}`);
            }
          }
        }
      } catch {
        // ignore in browser preview without Tauri backend
      }
    },
    [notify]
  );

  useEffect(() => {
    syncInstalledPlugins();
  }, [syncInstalledPlugins, resolvedLang]);

  const handleTogglePluginSafeMode = useCallback(
    async (enabled: boolean) => {
      setPluginSafeMode(enabled);
      savePluginSafeMode(enabled);
      pluginSafeModeRef.current = enabled;
      await syncInstalledPlugins(enabled);
      notify(
        enabled
          ? "已开启插件安全模式，所有插件已暂停"
          : "已退出安全模式，已恢复启用插件"
      );
    },
    [syncInstalledPlugins, notify]
  );

  const handleTogglePluginEnabled = useCallback(
    async (pluginId: string, enabled: boolean) => {
      try {
        await pluginSetEnabled(pluginId, enabled);
        if (!enabled) {
          pluginRuntimeRef.current?.deactivatePlugin(pluginId, true);
          loadedPluginSigRef.current.delete(pluginId);
        }
        await syncInstalledPlugins();
        notify(
          enabled
            ? "插件已启用并恢复导航栏入口"
            : "插件已禁用，已从导航栏与右键菜单移除"
        );
      } catch (err) {
        notify(`切换插件状态失败: ${err}`);
      }
    },
    [syncInstalledPlugins, notify]
  );

  const handleReloadLocalPlugin = useCallback(
    async (pluginId: string) => {
      try {
        const reloaded = await pluginReloadLocal(pluginId);
        pluginRuntimeRef.current?.deactivatePlugin(pluginId, false);
        loadedPluginSigRef.current.delete(pluginId);
        if (!pluginSafeModeRef.current && reloaded.enabled) {
          await pluginRuntimeRef.current?.activatePlugin(reloaded);
          loadedPluginSigRef.current.set(
            reloaded.manifest.id,
            `${reloaded.manifest.version}:${reloaded.code.length}:${reloaded.css?.length ?? 0}:${reloaded.installedAt}`
          );
        }
        await syncInstalledPlugins();
        notify(`已热重载本地插件「${reloaded.manifest.name}」`);
      } catch (err) {
        notify(`热重载失败: ${err}`);
      }
    },
    [syncInstalledPlugins, notify]
  );

  const handleUninstallPlugin = useCallback(
    async (pluginId: string, clearStorage: boolean) => {
      try {
        pluginRuntimeRef.current?.deactivatePlugin(pluginId, true);
        if (clearStorage) {
          pluginRuntimeRef.current?.clearPluginStorage(pluginId);
        }
        loadedPluginSigRef.current.delete(pluginId);
        await pluginUninstall(pluginId);
        await syncInstalledPlugins();
        notify("插件已彻底卸载");
      } catch (err) {
        notify(`卸载插件失败: ${err}`);
      }
    },
    [syncInstalledPlugins, notify]
  );

  const handleOpenPlugin = useCallback(
    (pluginId: string) => {
      const rt = pluginRuntimeRef.current;
      if (!rt) return;
      const action = rt.getToolbarActions().find((a) => a.pluginId === pluginId);
      if (action) {
        action.onClick();
        return;
      }
      const panel = rt.getPanelsByPlugin(pluginId)[0];
      if (panel) {
        buildPluginBridge().openPluginPanelTab(pluginId, panel.id, panel.title);
      } else {
        notify("该插件未注册可打开的面板");
      }
    },
    [buildPluginBridge, notify]
  );

  const pluginToolbarActions = useMemo(() => {
    void pluginRuntimeRev;
    return pluginRuntimeRef.current?.getToolbarActions() ?? [];
  }, [pluginRuntimeRev]);

  const getPluginContextActions = useCallback(
    (scope: PluginContextScope, ext?: string) => {
      void pluginRuntimeRev;
      return pluginRuntimeRef.current?.getContextMenuActions(scope, ext) ?? [];
    },
    [pluginRuntimeRev]
  );

  // Route macOS native Edit -> Undo / Redo menu events cleanly to active input or CodeMirror!
  useEffect(() => {
    const dispatchUndoRedo = (kind: "undo" | "redo") => {
      if (!document.hasFocus()) return;
      const el = document.activeElement as HTMLElement | null;
      const isNativeField =
        el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
      if (isNativeField) {
        document.execCommand(kind);
        return;
      }
      window.dispatchEvent(
        new CustomEvent(kind === "undo" ? "np-editor-undo" : "np-editor-redo")
      );
    };
    let unlisten: (() => void) | undefined;
    listenMenuUndoRedo(
      () => dispatchUndoRedo("undo"),
      () => dispatchUndoRedo("redo")
    ).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const renderPluginActionIcon = (icon?: string) => (
    <PluginIcon icon={icon} className="w-4 h-4" />
  );

  const handleConvertEncoding = async (newEnc: string) => {
    setEncodingMenuOpen(false);
    if (!activeTab) return;
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, encoding: newEnc, dirty: t.kind === "file" }
          : t
      )
    );
    flashStatus(`目标编码已切换为 ${newEnc}（⌘S 保存生效）`);
  };

  const handleReloadWithEncoding = async (enc: string) => {
    setEncodingMenuOpen(false);
    if (!activeTab?.path) return;
    if (activeTab.dirty) {
      const ok = window.confirm(
        `当前文档「${activeTab.title}」有未保存修改。\n按 ${enc} 重新读取将丢弃当前未保存内容，确定继续吗？`
      );
      if (!ok) return;
    }
    await openFileByPath(activeTab.path, undefined, enc);
    flashStatus(`已按 ${enc} 重新解码`);
  };

  // Drag a top tab (especially Whiteboard / Scratch / File) directly into Sidebar Vault or any folder!
  const tabDropActionRef = useRef<(tab: OpenTab, targetDir: string) => void>(() => {});
  tabDropActionRef.current = async (tab: OpenTab, targetDir: string) => {
    if (tab.kind === "plugin") return;

    if (tab.kind === "draw") {
      await handleSaveWhiteboardToDir(tab, targetDir);
      return;
    }
    if (tab.kind === "scratch") {
      const ext = tab.ext || "txt";
      const base =
        tab.title.replace(/[\\/:*?"<>|]/g, "").trim() || "未命名";
      for (let i = 1; i <= 99; i++) {
        const candidate = i === 1 ? `${base}.${ext}` : `${base} ${i}.${ext}`;
        try {
          const created = await createFile(targetDir, candidate, tab.content);
          if (tab.scratchId) handleDeleteScratch(tab.scratchId);
          await refreshVault();
          await refreshCode();
          await openFileByPath(created);
          notify(`已保存到「${basename(targetDir)}」`);
          return;
        } catch {
          // try next suffix
        }
      }
      return;
    }
    if (tab.path) {
      await handleMoveEntry(tab.path, targetDir);
    }
  };

  useEffect(() => {
    const resolveTabDropTarget = (
      clientX: number,
      clientY: number
    ): { dir: string | null; externalKey: string | null; name: string } | null => {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        const dir = el.getAttribute("data-drop-dir");
        if (dir) {
          return {
            dir,
            externalKey: null,
            name: el.getAttribute("data-drop-name") || basename(dir),
          };
        }
        const extKey = el.getAttribute("data-np-file-drop");
        if (extKey) {
          return {
            dir: null,
            externalKey: extKey,
            name: el.getAttribute("data-np-drop-label") || extKey,
          };
        }
      }
      return null;
    };

    const setExternalHover = (key: string | null) => {
      document.querySelectorAll("[data-np-drop-hover]").forEach((el) => {
        if (el.getAttribute("data-np-file-drop") !== key) {
          el.removeAttribute("data-np-drop-hover");
        }
      });
      if (key) {
        document
          .querySelectorAll(`[data-np-file-drop="${CSS.escape(key)}"]`)
          .forEach((el) => el.setAttribute("data-np-drop-hover", "1"));
      }
    };

    const clearTabDrag = () => {
      pendingTabDragRef.current = null;
      draggingTabRef.current = null;
      setDraggingTab(null);
      setExternalHover(null);
      document.body.style.userSelect = "";
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingTabDragRef.current;
      if (pending && !draggingTabRef.current) {
        if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) < 8) {
          return;
        }
        draggingTabRef.current = {
          tab: pending.tab,
          targetDir: null,
          targetExternalKey: null,
          targetName: "",
        };
        document.body.style.userSelect = "none";
      }
      const active = draggingTabRef.current;
      if (!active) return;
      const hit = resolveTabDropTarget(e.clientX, e.clientY);
      active.targetDir = hit?.dir ?? null;
      active.targetExternalKey = hit?.externalKey ?? null;
      active.targetName = hit?.name ?? "";
      setExternalHover(active.targetExternalKey);
      setDraggingTab({
        tab: active.tab,
        x: e.clientX,
        y: e.clientY,
        targetDir: active.targetDir,
        targetExternalKey: active.targetExternalKey,
        targetName: active.targetName,
      });
    };

    const onPointerUp = () => {
      const active = draggingTabRef.current;
      if (active) {
        suppressTabClickRef.current = true;
        setTimeout(() => {
          suppressTabClickRef.current = false;
        }, 60);
        if (active.targetExternalKey && active.tab.kind !== "plugin") {
          window.dispatchEvent(
            new CustomEvent("np-file-drop-target", {
              detail: {
                targetKey: active.targetExternalKey,
                paths: active.tab.path ? [active.tab.path] : [],
                tab: {
                  title: active.tab.title,
                  path: active.tab.path || null,
                  content: active.tab.content || "",
                },
              },
            })
          );
        } else if (active.targetDir) {
          tabDropActionRef.current(active.tab, active.targetDir);
        }
      }
      clearTabDrag();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (draggingTabRef.current || pendingTabDragRef.current)) {
        clearTabDrag();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", clearTabDrag);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", clearTabDrag);
      window.removeEventListener("keydown", onKeyDown);
      clearTabDrag();
    };
  }, []);

  // Maintain MRU (Most Recently Used) tab order for VS Code-style Ctrl+Tab / Ctrl+Shift+Tab switching
  useEffect(() => {
    const validIds = new Set(tabs.map((t) => t.id));
    let next = tabMruRef.current.filter((id) => validIds.has(id));
    for (const t of tabs) {
      if (!next.includes(t.id)) next.push(t.id);
    }
    if (activeTabId && validIds.has(activeTabId)) {
      next = [activeTabId, ...next.filter((id) => id !== activeTabId)];
    }
    tabMruRef.current = next;
  }, [tabs, activeTabId]);

  // Capture-phase Ctrl+Tab / Ctrl+Shift+Tab MRU tab switcher (explicitly excludes Cmd+Tab on macOS!)
  useEffect(() => {
    const commitSwitcher = () => {
      const cur = tabSwitcherRef.current;
      if (!cur) return;
      const targetId = cur.orderedIds[cur.selectedIndex];
      tabSwitcherRef.current = null;
      setTabSwitcher(null);
      if (targetId && targetId !== activeTabIdRef.current) {
        setActiveTabId(targetId);
      }
    };

    const onCaptureKeyDown = (e: KeyboardEvent) => {
      // Strictly Ctrl+Tab / Ctrl+Shift+Tab (never Cmd+Tab so macOS OS app switching is unaffected)
      if (e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "Tab" || e.code === "Tab")) {
        e.preventDefault();
        e.stopPropagation();

        const openTabs = tabsRef.current;
        if (openTabs.length < 2) return;

        const existing = tabSwitcherRef.current;
        if (!existing) {
          const validIds = new Set(openTabs.map((t) => t.id));
          const ordered = tabMruRef.current.filter((id) => validIds.has(id));
          for (const t of openTabs) {
            if (!ordered.includes(t.id)) ordered.push(t.id);
          }
          if (ordered.length < 2) return;
          const nextIdx = e.shiftKey ? ordered.length - 1 : 1;
          const nextState = { orderedIds: ordered, selectedIndex: nextIdx };
          tabSwitcherRef.current = nextState;
          setTabSwitcher(nextState);
        } else {
          const len = existing.orderedIds.length;
          const nextIdx = (existing.selectedIndex + (e.shiftKey ? -1 : 1) + len) % len;
          const nextState = { ...existing, selectedIndex: nextIdx };
          tabSwitcherRef.current = nextState;
          setTabSwitcher(nextState);
        }
        return;
      }

      if (tabSwitcherRef.current && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        tabSwitcherRef.current = null;
        setTabSwitcher(null);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (tabSwitcherRef.current && (e.key === "Control" || !e.ctrlKey)) {
        commitSwitcher();
      }
    };

    const onBlur = () => {
      if (tabSwitcherRef.current) {
        tabSwitcherRef.current = null;
        setTabSwitcher(null);
      }
    };

    window.addEventListener("keydown", onCaptureKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onCaptureKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Mouse side buttons (Button 3 = Back / 下侧键, Button 4 = Forward / 上侧键)
  // & multimedia BrowserBack / BrowserForward keys for VS Code-style navigation history
  useEffect(() => {
    const onMouseNavDown = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        handleNavBack();
      } else if (e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
        handleNavForward();
      }
    };
    const suppressMouseNavDefault = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("mousedown", onMouseNavDown, true);
    window.addEventListener("mouseup", suppressMouseNavDefault, true);
    window.addEventListener("auxclick", suppressMouseNavDefault, true);
    return () => {
      window.removeEventListener("mousedown", onMouseNavDown, true);
      window.removeEventListener("mouseup", suppressMouseNavDefault, true);
      window.removeEventListener("auxclick", suppressMouseNavDefault, true);
    };
  }, [handleNavBack, handleNavForward]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "BrowserBack" || e.key === "GoBack") {
        e.preventDefault();
        handleNavBack();
        return;
      }
      if (e.key === "BrowserForward" || e.key === "GoForward") {
        e.preventDefault();
        handleNavForward();
        return;
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.key === "ArrowLeft") {
        e.preventDefault();
        handleNavBack();
        return;
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && e.key === "ArrowRight") {
        e.preventDefault();
        handleNavForward();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key === ",") {
        e.preventDefault();
        setSettingsModal((s) => ({ open: !s.open, tab: s.tab }));
      } else if (e.key === "[") {
        e.preventDefault();
        handleNavBack();
      } else if (e.key === "]") {
        e.preventDefault();
        handleNavForward();
      } else if (e.key.toLowerCase() === "z" && !e.altKey) {
        // Fallback Cmd/Ctrl+Z when focus is on toolbar button or outside CodeMirror/input
        const el = document.activeElement as HTMLElement | null;
        const inEditable =
          el &&
          (el.tagName === "INPUT" ||
            el.tagName === "TEXTAREA" ||
            Boolean(el.closest(".cm-editor")));
        if (!inEditable) {
          e.preventDefault();
          window.dispatchEvent(
            new CustomEvent(e.shiftKey ? "np-editor-redo" : "np-editor-undo")
          );
        }
      } else if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSaveTab(activeTab);
      } else if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (e.key.toLowerCase() === "p" && !e.shiftKey) {
        e.preventDefault();
        setSearchModal({ open: true, tab: "files" });
      } else if (e.key.toLowerCase() === "f" && e.shiftKey) {
        e.preventDefault();
        setSearchModal({ open: true, tab: "content" });
      } else if (e.key === "\\") {
        e.preventDefault();
        handleToggleSplit();
      } else if (e.key.toLowerCase() === "t" && e.shiftKey) {
        e.preventDefault();
        handleReopenClosedTab();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        handleCreatePlainTextTab();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, handleSaveTab, handleCreatePlainTextTab, handleReopenClosedTab, handleNavBack, handleNavForward]);

  const renderTabPane = (tab: OpenTab | null, isSecondary = false) => {
    const isZhUi = resolvedLang.startsWith("zh");
    const lazyFallback = (
      <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)] bg-[var(--bg-surface)]">
        {isZhUi ? "正在按需加载工作区..." : "Loading workspace..."}
      </div>
    );

    if (!tab) {
      // Zero-Click Virtual Blank Paper on cold start (ONLY when no restored tabs and user didn't explicitly close all tabs!)
      if (!isSecondary && sessionReady && !userClosedAllTabs && tabs.length === 0) {
        const materializeDraft = (raw: string) => {
          if (!raw) return;
          setBlankDraftText("");
          handleCreatePlainTextTab("txt", raw);
        };
        return (
          <div className="h-full flex flex-col bg-[var(--bg-surface)] relative">
            <textarea
              autoFocus
              value={blankDraftText}
              onCompositionStart={() => {
                blankComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                blankComposingRef.current = false;
                const val = (e.target as HTMLTextAreaElement).value;
                if (val.length > 0) materializeDraft(val);
              }}
              onChange={(e) => {
                const val = e.target.value;
                if (blankComposingRef.current) {
                  setBlankDraftText(val);
                  return;
                }
                if (val.length > 0) {
                  materializeDraft(val);
                } else {
                  setBlankDraftText("");
                }
              }}
              placeholder={
                isZhUi
                  ? "直接开始输入即可记录，或按 ⌘P 搜索文件、将文件拖入此处打开..."
                  : "Start typing right away, press ⌘P to search files, or drop files here..."
              }
              className="flex-1 w-full resize-none bg-transparent px-10 py-8 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/65 outline-none font-mono"
            />
            <div className="px-6 py-2.5 border-t border-[var(--border-subtle)]/60 bg-[var(--bg-app)]/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] select-none">
              <span>
                {isZhUi
                  ? "输入首字后自动转为草稿页（空页不产生垃圾记录）"
                  : "Automatically becomes a scratchpad on your first character"}
              </span>
              <div className="flex items-center gap-3">
                <button
                  onClick={handleOpenSingleFile}
                  className="hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  {isZhUi ? "打开文件" : "Open File"}
                </button>
                <button
                  onClick={handlePickCodeFolder}
                  className="hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  {isZhUi ? "打开目录" : "Open Folder"}
                </button>
                <button
                  onClick={() => handleCreatePlainTextTab("md")}
                  className="hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  Markdown
                </button>
                <button
                  onClick={handleCreateWhiteboardTab}
                  className="hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  {isZhUi ? "白板 / 架构图" : "Whiteboard"}
                </button>
              </div>
            </div>
          </div>
        );
      }

      // Quiet minimal empty state (when user explicitly closed all tabs or empty split pane)
      return (
        <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-4 bg-[var(--bg-app)] select-none">
          <div className="text-sm font-medium text-[var(--text-secondary)]">
            {isSecondary
              ? isZhUi
                ? "在左侧标签栏右键任一标签选择「在分屏中打开」"
                : "Right-click any tab to open in split view"
              : t.welcomeTitle}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <button
              onClick={() => handleCreatePlainTextTab("txt")}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] font-medium hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t.welcomeNewText}
            </button>
            <button
              onClick={handleOpenSingleFile}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {t.welcomeOpenFile}
            </button>
            <button
              onClick={handlePickCodeFolder}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              {t.welcomeOpenFolder}
            </button>
            <button
              onClick={handleCreateWhiteboardTab}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)] cursor-pointer"
            >
              <PenTool className="w-3.5 h-3.5 text-[var(--accent)]" />
              {t.welcomeNewBoard}
            </button>
            {closedTabCount > 0 && (
              <button
                onClick={handleReopenClosedTab}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent)] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {isZhUi ? "恢复最近关闭 (⌘⇧T)" : "Reopen Closed (⌘⇧T)"}
              </button>
            )}
          </div>
        </div>
      );
    }

    const isReviewing = !isSecondary && reviewTabIds.has(tab.id);
    const reviewKey = getReviewTargetKey(tab);
    const currentReviewDoc: ReviewDocument = reviewDocs[reviewKey] ?? {
      version: 1,
      targetKey: reviewKey,
      targetName: tab.title,
      updatedAt: Date.now(),
      strokes: [],
      comments: [],
    };
    const isReviewVisible = reviewVisibleMap[reviewKey] !== false;
    const activeReviewCid = activeReviewCommentMap[reviewKey] ?? null;
    const isTextBasedDoc =
      tab.kind !== "draw" &&
      tab.kind !== "plugin" &&
      !tab.isBinary &&
      !RICH_VIEWER_EXTS.has(tab.ext);

    // Only mount lazy ReviewLayer when Review Mode is actually active (0 KB overhead on cold start!)
    const wrapWithReview = (node: React.ReactNode) => {
      if (isSecondary || !isReviewing) return node;
      return (
        <Suspense fallback={node}>
          <ReviewLayer
            active={isReviewing}
            isZh={isZhUi}
            isTextBased={isTextBasedDoc}
            targetName={tab.title}
            targetPath={tab.path}
            reviewDoc={currentReviewDoc}
            fingerprintChanged={Boolean(reviewFingerprintDrift[reviewKey])}
            visible={isReviewVisible}
            activeCommentId={activeReviewCid}
            pendingLineReview={pendingLineReviewMap[reviewKey] ?? null}
            onClearPendingLineReview={() =>
              setPendingLineReviewMap((prev) => ({ ...prev, [reviewKey]: null }))
            }
            onChangeDoc={(updater) => handleUpdateReviewDoc(tab, updater)}
            onToggleVisible={() =>
              setReviewVisibleMap((prev) => ({
                ...prev,
                [reviewKey]: prev[reviewKey] === false ? true : false,
              }))
            }
            onSelectComment={(cid) =>
              setActiveReviewCommentMap((prev) => ({ ...prev, [reviewKey]: cid }))
            }
            onJumpToLine={(line) => {
              setTabs((prev) =>
                prev.map((item) =>
                  item.id === tab.id
                    ? { ...item, jumpLine: line, jumpNonce: (item.jumpNonce ?? 0) + 1 }
                    : item
                )
              );
            }}
            onClearAll={() => handleClearTabReview(tab)}
            onExit={() => handleToggleReviewMode(tab)}
            onNotify={notify}
          >
            {node}
          </ReviewLayer>
        </Suspense>
      );
    };

    if (tab.kind === "plugin" && tab.pluginId && tab.pluginPanelId && pluginRuntimeRef.current) {
      return wrapWithReview(
        <PluginPanelHost
          key={tab.id}
          runtime={pluginRuntimeRef.current}
          pluginId={tab.pluginId}
          panelId={tab.pluginPanelId}
          revision={pluginRuntimeRev}
        />
      );
    }

    if (tab.kind === "draw") {
      // Find open Markdown tab (prefer split secondary tab if it's .md, else most recent .md tab with a path)
      const targetMdTab =
        (secondaryTab && secondaryTab.kind === "file" && secondaryTab.ext === "md" && secondaryTab.path
          ? secondaryTab
          : [...tabs]
              .reverse()
              .find((item) => item.kind === "file" && item.ext === "md" && Boolean(item.path))) ??
        null;

      return wrapWithReview(
        <Suspense fallback={lazyFallback}>
          <WhiteboardWorkspace
            key={tab.id}
            title={tab.title}
            filePath={tab.path}
            fileExt={tab.ext}
            persistKey={tab.id}
            initialContent={tab.content}
            dirty={tab.dirty}
            activeMarkdownPath={targetMdTab?.path}
            onChangeContent={(json) => handleContentChange(tab.id, json)}
            onSave={() => handleSaveTab(tab)}
            onSaveToVault={() => handleSaveWhiteboardToVault(tab)}
            onInsertIntoMarkdown={(mdSnippet, savedPath) => {
              invalidateLocalImageCache(savedPath);
              if (!targetMdTab) {
                notify(`已保存到 ${basename(savedPath)}，Markdown 语法已复制`);
                return;
              }
              const alreadyLinked = targetMdTab.content.includes(mdSnippet);
              if (!alreadyLinked) {
                const sep = targetMdTab.content.endsWith("\n") ? "\n" : "\n\n";
                const nextMd = `${targetMdTab.content}${sep}${mdSnippet}\n`;
                handleContentChange(targetMdTab.id, nextMd);
                notify(`已保存架构图到 .assets/ 并插入「${targetMdTab.title}」（同时已复制引用）`);
              } else {
                flashStatus(`已更新「${targetMdTab.title}」中的架构图`);
              }
              refreshVault().catch(() => {});
              refreshCode().catch(() => {});
            }}
            onNotify={notify}
          />
        </Suspense>
      );
    }

    // Active plugin file-handler override: e.g. pdf-studio (.pdf), excel-studio (.xlsx), word-studio (.docx), ppt-studio (.pptx).
    // Automatically takes over when plugin is installed & enabled; cleanly falls back to ultra-light built-in read-only viewer when disabled/uninstalled!
    const pluginFileHandler =
      tab.kind === "file" && tab.path && pluginRuntimeRef.current
        ? pluginRuntimeRef.current.getFileHandler(tab.ext)
        : null;
    if (pluginFileHandler && tab.path) {
      const tid = tab.id;
      return wrapWithReview(
        <PluginFileHost
          key={`${tab.id}:${pluginFileHandler.id}`}
          handler={pluginFileHandler}
          tabId={tab.id}
          filePath={tab.path}
          title={tab.title}
          ext={tab.ext}
          revision={pluginRuntimeRev}
          onDirtyChange={(dirty) =>
            setTabs((prev) =>
              prev.map((item) =>
                item.id === tid && item.dirty !== dirty ? { ...item, dirty } : item
              )
            )
          }
          onFilePathChange={(newPath) => {
            const newId = `file:${newPath}`;
            setTabs((prev) =>
              prev.map((item) =>
                item.id === tid
                  ? {
                      ...item,
                      id: newId,
                      path: newPath,
                      title: basename(newPath),
                      dirty: false,
                    }
                  : item
              )
            );
            if (activeTabId === tid) setActiveTabId(newId);
            if (secondaryTabId === tid) setSecondaryTabId(newId);
            refreshVault();
            refreshCode();
          }}
        />
      );
    }

    if (tab.ext === "pdf" && tab.path) {
      return wrapWithReview(
        <Suspense fallback={lazyFallback}>
          <PdfReadOnlyWorkspace
            key={tab.id}
            filePath={tab.path}
            title={tab.title}
            onOpenPluginCenter={() => setPluginModalOpen(true)}
            onNotify={notify}
          />
        </Suspense>
      );
    }

    if (tab.ext === "xlsx" && tab.path) {
      return wrapWithReview(
        <Suspense fallback={lazyFallback}>
          <XlsxReadOnlyWorkspace
            key={tab.id}
            filePath={tab.path}
            title={tab.title}
            onOpenPluginCenter={() => setPluginModalOpen(true)}
            onNotify={notify}
          />
        </Suspense>
      );
    }

    if (tab.ext === "docx" && tab.path) {
      const fp = tab.path;
      const tid = tab.id;
      return wrapWithReview(
        <Suspense fallback={lazyFallback}>
          <DocxWorkspace
            key={tab.id}
            filePath={fp}
            jumpHeadingId={
              docxJumpAnchor && docxJumpAnchor.path === fp
                ? docxJumpAnchor.id
                : undefined
            }
            onOutlineChange={(items) =>
              setDocxOutlines((prev) => ({ ...prev, [fp]: items }))
            }
            onDirtyChange={(dirty) =>
              setTabs((prev) =>
                prev.map((t) => (t.id === tid && t.dirty !== dirty ? { ...t, dirty } : t))
              )
            }
            onNotify={notify}
          />
        </Suspense>
      );
    }

    if (tab.ext === "pptx" && tab.path) {
      const fp = tab.path;
      const tid = tab.id;
      return wrapWithReview(
        <Suspense fallback={lazyFallback}>
          <PptxWorkspace
            key={tab.id}
            filePath={fp}
            onDirtyChange={(dirty) =>
              setTabs((prev) =>
                prev.map((t) => (t.id === tid && t.dirty !== dirty ? { ...t, dirty } : t))
              )
            }
            onNotify={notify}
          />
        </Suspense>
      );
    }

    if (PACKET_CAPTURE_EXTS.has(tab.ext) && tab.path) {
      return (
        <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3.5 bg-[var(--bg-app)]">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            {isZhUi
              ? `网络抓包文件（.${tab.ext}）需要启用「抓包分析工作室」插件`
              : `Network capture (.${tab.ext}) requires Packet Studio plugin`}
          </div>
          <p className="text-xs text-[var(--text-muted)] max-w-md leading-relaxed">
            {isZhUi
              ? "安装官方极轻插件「抓包分析工作室（~24 KB）」后即可离线解析 PCAP / PCAPNG / Exablaze EXPCAP（皮秒硬件时间戳、协议树、Hex 联动高亮与追踪 TCP 流）。"
              : "Install the lightweight official Packet Studio plugin (~24 KB) for offline PCAP / PCAPNG / Exablaze EXPCAP dissection, filtering, and Follow TCP Stream."}
          </p>
          <button
            onClick={() => setPluginModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer"
          >
            <Puzzle className="w-3.5 h-3.5" />
            {isZhUi ? "打开插件中心一键安装" : "Open Plugin Center to Install"}
          </button>
        </div>
      );
    }

    if (LEGACY_OFFICE_EXTS.has(tab.ext) && tab.path) {
      const fp = tab.path;
      const modernExt = `${tab.ext}x`;
      return (
        <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3.5 bg-[var(--bg-app)]">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            暂不支持旧版 Office 格式（<code className="font-mono">.{tab.ext}</code>）
          </div>
          <p className="text-xs text-[var(--text-muted)] max-w-md leading-relaxed">
            很抱歉，为了保持 NotePadPro 的轻巧与快速启动，目前仅支持现代开放格式（<code className="font-mono">.docx</code> / <code className="font-mono">.pptx</code> / <code className="font-mono">.xlsx</code>），暂不兼容早期 97–2003 二进制 <code className="font-mono">.{tab.ext}</code> 文档。<br />
            建议您先使用 Microsoft Office、WPS 等专业办公软件打开，或将其另存为 <code className="font-mono">.{modernExt}</code> 格式后再用 NotePadPro 查看与编辑。
          </p>
          <button
            onClick={() => openPathExternally(fp).catch((e) => notify(String(e)))}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            交给系统默认专业软件打开
          </button>
        </div>
      );
    }

    if (tab.isBinary) {
      return (
        <div className="h-full flex flex-col items-center justify-center text-xs text-[var(--text-muted)] space-y-2">
          <p>{t.binaryWarningTitle}: {tab.title}</p>
          <p>{t.binaryWarningDesc}</p>
        </div>
      );
    }

    if ((tab.ext === "md" || tab.ext === "markdown") && !tab.truncated && tab.content.length <= 5_000_000) {
      return wrapWithReview(
        <Suspense fallback={lazyFallback}>
          <MarkdownWorkspace
            key={tab.id}
            title={tab.title}
            value={tab.content}
            filePath={tab.path}
            persistKey={tab.id}
            theme={theme}
            jumpLine={tab.jumpLine}
            jumpNonce={tab.jumpNonce}
            editorSettings={editorSettings}
            isSecondary={isSecondary}
            readOnly={isReviewing}
            reviewComments={isReviewing ? currentReviewDoc.comments : undefined}
            reviewVisible={isReviewVisible}
            activeReviewCommentId={activeReviewCid}
            onAddLineReview={(info) =>
              setPendingLineReviewMap((prev) => ({ ...prev, [reviewKey]: info }))
            }
            onSelectReviewComment={(cid) =>
              setActiveReviewCommentMap((prev) => ({ ...prev, [reviewKey]: cid }))
            }
            pluginContextActions={getPluginContextActions("editor", tab.ext)}
            focusMode={!sidebarOpen}
            onToggleFocusMode={() => setSidebarOpen((v) => !v)}
            onRenameTitle={
              tab.path
                ? (newTitle) => {
                    const cleaned = newTitle.replace(/[\\/:*?"<>|]/g, "").trim();
                    if (!cleaned) return;
                    const finalName = cleaned.toLowerCase().endsWith(".md")
                      ? cleaned
                      : `${cleaned}.md`;
                    handleRenameEntry(tab.path!, finalName);
                  }
                : undefined
            }
            onChange={(next) => handleContentChange(tab.id, next)}
            onSave={() => handleSaveTab(tab)}
            onCloseTab={() => handleCloseTab(tab.id)}
            onVimModeChange={isSecondary ? undefined : setVimModeLabel}
            onCursorChange={isSecondary ? undefined : setCursorPos}
            onNotify={notify}
            onPasteImage={
              tab.path
                ? async (b64, imgExt) => {
                    try {
                      const rel = await savePastedImage(tab.path!, b64, imgExt);
                      flashStatus("截图已存入 .assets");
                      return rel;
                    } catch (err) {
                      notify(`保存截图失败: ${err}`);
                      return null;
                    }
                  }
                : undefined
            }
          />
        </Suspense>
      );
    }

    if (tab.truncated && tab.path) {
      return wrapWithReview(
        <div className="h-full flex flex-col min-h-0">
          {isSecondary && (
            <div className="h-8 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs text-[var(--text-muted)] shrink-0">
              <span className="truncate font-mono">{tab.path || tab.title}</span>
              <span className="shrink-0">{isZhUi ? "分屏视图" : "Split"}</span>
            </div>
          )}
          <div className="flex-1 min-h-0">
            <Suspense fallback={lazyFallback}>
              <HugeFileWorkspace
                key={isSecondary ? `huge-sec:${tab.id}` : `huge-pri:${tab.id}`}
                filePath={tab.path}
                initialEncoding={tab.encoding}
                initialSizeBytes={tab.diskSizeBytes}
                onForceFullEdit={() => openFileByPath(tab.path!, undefined, tab.encoding, 0)}
                onEncodingChange={(enc) =>
                  setTabs((prev) =>
                    prev.map((t) => (t.id === tab.id ? { ...t, encoding: enc } : t))
                  )
                }
                onNotify={notify}
              />
            </Suspense>
          </div>
        </div>
      );
    }

    const isLargeFile = tab.content.length > 5_000_000;
    const isSameDocSync = Boolean(isSecondary && activeTab && activeTab.id === tab.id);

    return wrapWithReview(
      <div className="h-full flex flex-col min-h-0">
        {isSecondary && (
          <div className="h-8 px-2.5 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs text-[var(--text-muted)] shrink-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <select
                value={tab.id}
                onChange={(e) => setSecondaryTabId(e.target.value)}
                aria-label={isZhUi ? "选择右侧分屏文档" : "Choose split pane tab"}
                className="max-w-[260px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-mono text-[var(--text-primary)] outline-none cursor-pointer truncate"
              >
                {tabs.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.title}
                    {candidate.id === activeTab?.id
                      ? isZhUi
                        ? "（同文档同步）"
                        : " (Same-Doc Sync)"
                      : ""}
                  </option>
                ))}
              </select>
              {isSameDocSync && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-medium shrink-0">
                  {isZhUi ? "同文档同步编辑" : "Synced Split"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {activeTab && activeTab.id !== tab.id && (
                <button
                  onClick={() => setSecondaryTabId(activeTab.id)}
                  className="px-1.5 py-0.5 rounded hover:bg-[var(--bg-hover)] text-[10px] text-[var(--accent)] cursor-pointer"
                  title={isZhUi ? "切换到与左侧相同文档同步编辑" : "Sync with left document"}
                >
                  {isZhUi ? "同步左侧文档" : "Sync Left"}
                </button>
              )}
              <button
                onClick={() => setSplitOpen(false)}
                className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                title={isZhUi ? "关闭分屏" : "Close split"}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
        {isLargeFile && (
          <div className="px-3 py-1 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] shrink-0">
            {isZhUi
              ? "大文件轻量模式：已自动关闭语法高亮与代码折叠以保持流畅编辑"
              : "Large-file lightweight mode: syntax highlighting & folding disabled for speed"}
          </div>
        )}
        <div className="flex-1 min-h-0">
          <CodeEditor
            key={isSecondary ? `sec:${tab.id}` : `pri:${tab.id}`}
            value={tab.content}
            ext={tab.ext}
            theme={theme}
            filePath={tab.path}
            persistKey={isSecondary ? `${tab.id}:split` : tab.id}
            projectRoot={codeRoot ?? activeVault?.path ?? null}
            jumpLine={isSecondary ? undefined : tab.jumpLine}
            jumpNonce={isSecondary ? undefined : tab.jumpNonce}
            editorSettings={editorSettings}
            isSecondary={isSecondary}
            readOnly={isReviewing}
            largeFileMode={isLargeFile}
            reviewComments={isReviewing ? currentReviewDoc.comments : undefined}
            reviewVisible={isReviewVisible}
            activeReviewCommentId={activeReviewCid}
            onAddLineReview={(info) =>
              setPendingLineReviewMap((prev) => ({ ...prev, [reviewKey]: info }))
            }
            onSelectReviewComment={(cid) =>
              setActiveReviewCommentMap((prev) => ({ ...prev, [reviewKey]: cid }))
            }
            pluginContextActions={getPluginContextActions("editor", tab.ext)}
            onChange={(next) => handleContentChange(tab.id, next)}
            onSave={() => handleSaveTab(tab)}
            onCloseTab={() => handleCloseTab(tab.id)}
            onVimModeChange={isSecondary ? undefined : setVimModeLabel}
            onCursorChange={setCursorPos}
            onNotify={notify}
            onNavigateLocation={handleNavigateLocation}
          />
        </div>
      </div>
    );
  };

  const currentSearchRoot =
    sidebarMode === "code" ? codeRoot : activeVault?.path ?? codeRoot;
  const currentSearchTree = sidebarMode === "code" ? codeTree : vaultTree;

  const ctxTab = tabContextMenu
    ? tabs.find((t) => t.id === tabContextMenu.tabId) ?? null
    : null;
  const ctxTabIndex = ctxTab ? tabs.findIndex((t) => t.id === ctxTab.id) : -1;

  // Group Toolbox plugins cleanly into Tools & Document Studios, honoring user drag-sort order; allow pinning up to 6 to top bar
  const orderedPluginToolbarActions = useMemo(() => {
    if (toolboxOrder.length === 0) return pluginToolbarActions;
    const rank = new Map<string, number>();
    toolboxOrder.forEach((id, idx) => rank.set(id, idx));
    return [...pluginToolbarActions].sort((a, b) => {
      const ra = rank.has(a.id) ? rank.get(a.id)! : 10000;
      const rb = rank.has(b.id) ? rank.get(b.id)! : 10000;
      return ra - rb;
    });
  }, [pluginToolbarActions, toolboxOrder]);

  const utilityToolbarActions = useMemo(
    () => orderedPluginToolbarActions.filter((a) => !DOC_STUDIO_PLUGIN_IDS.has(a.pluginId)),
    [orderedPluginToolbarActions]
  );
  const studioToolbarActions = useMemo(
    () => orderedPluginToolbarActions.filter((a) => DOC_STUDIO_PLUGIN_IDS.has(a.pluginId)),
    [orderedPluginToolbarActions]
  );
  const pinnedToolbarActions = useMemo(() => {
    const byId = new Map(orderedPluginToolbarActions.map((a) => [a.id, a]));
    return pinnedPlugins
      .map((id) => byId.get(id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .slice(0, MAX_PINNED_PLUGINS);
  }, [orderedPluginToolbarActions, pinnedPlugins]);

  // Global pointer drag-and-drop for Toolbox ordering & dragging plugins onto/along the Top Header Shortcut Bar
  useEffect(() => {
    if (!pluginDrag) return;
    const isZhLocal = resolvedLang.startsWith("zh");

    const computeHoverTarget = (clientX: number, clientY: number) => {
      const els = document.elementsFromPoint(clientX, clientY);
      for (const el of els) {
        if (!(el instanceof HTMLElement)) continue;
        const pinnedSlot = el.closest("[data-pinned-slot-id]") as HTMLElement | null;
        if (pinnedSlot) {
          const targetId = pinnedSlot.getAttribute("data-pinned-slot-id") || "";
          if (targetId) {
            const rect = pinnedSlot.getBoundingClientRect();
            const place: "before" | "after" = clientX < rect.left + rect.width / 2 ? "before" : "after";
            return { kind: "pinned-slot" as const, targetId, place };
          }
        }
        const pinnedZone = el.closest("[data-pinned-dropzone]");
        if (pinnedZone) {
          return { kind: "pinned-zone" as const };
        }
        const tbRow = el.closest("[data-toolbox-row-id]") as HTMLElement | null;
        if (tbRow) {
          const targetId = tbRow.getAttribute("data-toolbox-row-id") || "";
          if (targetId) {
            const rect = tbRow.getBoundingClientRect();
            const place: "before" | "after" = clientY < rect.top + rect.height / 2 ? "before" : "after";
            return { kind: "toolbox-row" as const, targetId, place };
          }
        }
      }
      return null;
    };

    const onMove = (ev: PointerEvent) => {
      const cur = pluginDragRef.current;
      if (!cur) return;
      const dist = Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY);
      const nextActive = cur.active || dist >= 5;
      if (!nextActive) return;
      const hoverTarget = computeHoverTarget(ev.clientX, ev.clientY);
      setPluginDrag((prev) =>
        prev
          ? {
              ...prev,
              active: true,
              x: ev.clientX,
              y: ev.clientY,
              hoverTarget,
            }
          : null
      );
    };

    const onUp = () => {
      const cur = pluginDragRef.current;
      setPluginDrag(null);
      if (!cur || !cur.active) return;

      suppressPluginClickRef.current = Date.now();
      const hover = cur.hoverTarget;
      if (!hover) return;

      if (hover.kind === "toolbox-row") {
        if (cur.from === "pinned") {
          setPinnedPlugins((prev) => {
            const next = prev.filter((id) => id !== cur.actionId);
            localStorage.setItem(PINNED_PLUGINS_KEY, JSON.stringify(next));
            return next;
          });
          flashStatus(isZhLocal ? "已从顶栏快捷位移除" : "Unpinned from header");
          return;
        }
        if (hover.targetId === cur.actionId) return;
        const baseIds = orderedPluginToolbarActions.map((a) => a.id);
        const without = baseIds.filter((id) => id !== cur.actionId);
        const idx = without.indexOf(hover.targetId);
        if (idx < 0) return;
        const insertAt = hover.place === "after" ? idx + 1 : idx;
        without.splice(insertAt, 0, cur.actionId);
        setToolboxOrder(without);
        try {
          localStorage.setItem(TOOLBOX_ORDER_KEY, JSON.stringify(without));
        } catch {
          // ignore
        }
        return;
      }

      if (hover.kind === "pinned-slot") {
        setPinnedPlugins((prev) => {
          const without = prev.filter((id) => id !== cur.actionId);
          const idx = without.indexOf(hover.targetId);
          if (idx < 0) {
            const next = [...without, cur.actionId].slice(0, MAX_PINNED_PLUGINS);
            localStorage.setItem(PINNED_PLUGINS_KEY, JSON.stringify(next));
            return next;
          }
          const insertAt = hover.place === "after" ? idx + 1 : idx;
          without.splice(insertAt, 0, cur.actionId);
          const next = without.slice(0, MAX_PINNED_PLUGINS);
          localStorage.setItem(PINNED_PLUGINS_KEY, JSON.stringify(next));
          return next;
        });
        if (cur.from === "toolbox") {
          flashStatus(isZhLocal ? `已固定「${cur.label}」到顶栏快捷位` : `Pinned "${cur.label}" to header`);
        }
        return;
      }

      if (hover.kind === "pinned-zone") {
        setPinnedPlugins((prev) => {
          if (prev.includes(cur.actionId)) return prev;
          if (prev.length >= MAX_PINNED_PLUGINS) {
            flashStatus(
              isZhLocal
                ? `顶栏最多固定 ${MAX_PINNED_PLUGINS} 个快捷插件`
                : `Up to ${MAX_PINNED_PLUGINS} pinned plugins allowed`
            );
            return prev;
          }
          const next = [...prev, cur.actionId];
          localStorage.setItem(PINNED_PLUGINS_KEY, JSON.stringify(next));
          flashStatus(isZhLocal ? `已固定「${cur.label}」到顶栏快捷位` : `Pinned "${cur.label}" to header`);
          return next;
        });
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [Boolean(pluginDrag), orderedPluginToolbarActions, resolvedLang, flashStatus]);

  // Smart Keep-Alive LRU: ALWAYS keep dirty + visible stateful tabs; cap clean background stateful tabs to 2!
  const mountedStatefulIds = useMemo(() => {
    const keep = new Set<string>();
    const statefulTabs = tabs.filter((t) => isStatefulKeepAliveTab(t));
    for (const st of statefulTabs) {
      if (st.dirty || st.id === activeTab?.id || (splitOpen && st.id === secondaryTab?.id)) {
        keep.add(st.id);
      }
    }
    let cleanCount = 0;
    const byId = new Map(statefulTabs.map((st) => [st.id, st]));
    for (const id of keepAliveMru) {
      if (keep.has(id)) continue;
      const st = byId.get(id);
      if (st && !st.dirty) {
        if (cleanCount < MAX_CLEAN_KEEPALIVE) {
          keep.add(id);
          cleanCount += 1;
        }
      }
    }
    return keep;
  }, [tabs, activeTab?.id, secondaryTab?.id, splitOpen, keepAliveMru]);

  const isZhHeader = resolvedLang.startsWith("zh");

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] overflow-hidden relative">
      {/* Minimalist 7-Anchor Top Header (Zero Layout Jump, Progressive Disclosure) */}
      <header className="h-10 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs select-none shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Tooltip label={t.toggleSidebar}>
            <button
              onClick={() => setSidebarOpen((v) => !v)}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          </Tooltip>
          <span className="font-semibold tracking-tight text-sm text-[var(--text-primary)] mr-1">
            {t.appTitle}
          </span>

          {/* Split [+ | ▾] New Button: click + for instant TXT, click ▾ for format picker */}
          <div ref={newFileMenuRef} className="relative flex items-center">
            <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
              <Tooltip label={isZhHeader ? "新建纯文本 (⌘N)" : "New Plain Text (⌘N)"}>
                <button
                  onClick={() => {
                    setNewFileMenuOpen(false);
                    handleCreatePlainTextTab("txt");
                  }}
                  className="px-1.5 py-1 hover:bg-[var(--bg-hover)] text-[var(--accent)] cursor-pointer flex items-center"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <span className="w-px h-3.5 bg-[var(--border-subtle)]" />
              <Tooltip label={isZhHeader ? "新建其他格式…" : "New other format..."}>
                <button
                  onClick={() => {
                    setOpenMenuOpen(false);
                    setToolboxOpen(false);
                    setMoreMenuOpen(false);
                    setNewFileMenuOpen((v) => !v);
                  }}
                  className={`px-1 py-1 cursor-pointer flex items-center transition-colors ${
                    newFileMenuOpen
                      ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
                  }`}
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              </Tooltip>
            </div>
            {newFileMenuOpen && (() => {
              const isZhUi = isZhHeader;
              const rt = pluginRuntimeRef.current;
              const officeItems = [
                {
                  pluginId: "word-studio",
                  panelId: "word-studio-blank",
                  label: isZhUi ? "Word 文档 (.docx)" : "Word Document (.docx)",
                  icon: "word",
                },
                {
                  pluginId: "ppt-studio",
                  panelId: "ppt-studio-blank",
                  label: isZhUi ? "PPT 演示文稿 (.pptx)" : "PowerPoint (.pptx)",
                  icon: "ppt",
                },
                {
                  pluginId: "excel-studio",
                  panelId: "excel-studio-blank",
                  label: isZhUi ? "Excel 表格 (.xlsx)" : "Excel Sheet (.xlsx)",
                  icon: "excel",
                },
              ].filter((o) => Boolean(rt?.getPanel(o.panelId)));

              const codeFormats = [
                { ext: "json", label: "JSON" },
                { ext: "sql", label: "SQL" },
                { ext: "yaml", label: "YAML" },
                { ext: "xml", label: "XML" },
                { ext: "cpp", label: "C / C++" },
                { ext: "py", label: "Python" },
                { ext: "rs", label: "Rust" },
                { ext: "ts", label: "TypeScript" },
                { ext: "js", label: "JavaScript" },
                { ext: "html", label: "HTML" },
                { ext: "css", label: "CSS" },
              ];

              return (
                <div className="absolute left-0 top-9 z-50 w-64 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-1 text-xs">
                  <div className="px-2 py-1 text-[10px] font-medium text-[var(--text-muted)]">
                    {isZhUi ? "新建文档（默认纯文本）" : "New Document (Default Plain Text)"}
                  </div>
                  <button
                    autoFocus
                    onClick={() => {
                      setNewFileMenuOpen(false);
                      handleCreatePlainTextTab("txt");
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] text-[var(--accent)] font-medium transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span>{isZhUi ? "纯文本 (.txt)" : "Plain Text (.txt)"}</span>
                    </span>
                    <span className="text-[10px] opacity-80 font-mono">
                      {isZhUi ? "默认 · ⌘N" : "Default · ⌘N"}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setNewFileMenuOpen(false);
                      handleCreatePlainTextTab("md");
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                      <span>{isZhUi ? "Markdown 笔记 (.md)" : "Markdown (.md)"}</span>
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono">MD</span>
                  </button>
                  <button
                    onClick={() => {
                      setNewFileMenuOpen(false);
                      handleCreateWhiteboardTab();
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <PenTool className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                      <span>{isZhUi ? "矢量白板 / 架构图" : "Whiteboard / Diagram"}</span>
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] font-mono">NPDRAW</span>
                  </button>

                  {officeItems.length > 0 && (
                    <>
                      <div className="h-px bg-[var(--border-subtle)] my-1" />
                      <div className="px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                        {isZhUi ? "Office 文档（已启用工作室）" : "Office (Active Studios)"}
                      </div>
                      {officeItems.map((o) => (
                        <button
                          key={o.panelId}
                          onClick={() => {
                            setNewFileMenuOpen(false);
                            const panel = rt?.getPanel(o.panelId);
                            if (panel) {
                              buildPluginBridge().openPluginPanelTab(
                                o.pluginId,
                                panel.id,
                                panel.title
                              );
                            }
                          }}
                          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] transition-colors cursor-pointer"
                        >
                          <PluginIcon icon={o.icon} className="w-3.5 h-3.5 shrink-0" />
                          <span>{o.label}</span>
                        </button>
                      ))}
                    </>
                  )}

                  <div className="h-px bg-[var(--border-subtle)] my-1" />
                  <div className="px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                    {isZhUi ? "代码与结构化文本" : "Code & Structured Data"}
                  </div>
                  <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                    {codeFormats.map((cf) => (
                      <button
                        key={cf.ext}
                        onClick={() => {
                          setNewFileMenuOpen(false);
                          handleCreatePlainTextTab(cf.ext);
                        }}
                        className="px-2 py-1 rounded-md text-center text-[11px] font-mono bg-[var(--bg-app)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                      >
                        {cf.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Split [Open | ▾] Button: click main icon to Open File, click ▾ for Folder / Vault */}
          <div ref={openMenuRef} className="relative flex items-center">
            <div className="flex items-center rounded-md border border-transparent hover:border-[var(--border-subtle)] hover:bg-[var(--bg-surface)] overflow-hidden transition-colors">
              <Tooltip label={t.openFileBtn}>
                <button
                  onClick={() => {
                    setOpenMenuOpen(false);
                    handleOpenSingleFile();
                  }}
                  className="px-1.5 py-1 hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer flex items-center"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip label={isZhHeader ? "打开目录或文档库…" : "Open Folder or Vault..."}>
                <button
                  onClick={() => {
                    setNewFileMenuOpen(false);
                    setToolboxOpen(false);
                    setMoreMenuOpen(false);
                    setOpenMenuOpen((v) => !v);
                  }}
                  className={`px-1 py-1 cursor-pointer flex items-center transition-colors ${
                    openMenuOpen
                      ? "bg-[var(--bg-active)] text-[var(--accent)]"
                      : "hover:bg-[var(--bg-hover)] text-[var(--text-muted)]"
                  }`}
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              </Tooltip>
            </div>
            {openMenuOpen && (
              <div className="absolute left-0 top-9 z-50 w-48 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1 text-xs">
                <button
                  onClick={() => {
                    setOpenMenuOpen(false);
                    handleOpenSingleFile();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <FilePlus className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>{t.openFileBtn}</span>
                </button>
                <button
                  onClick={() => {
                    setOpenMenuOpen(false);
                    handlePickCodeFolder();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>{isZhHeader ? "打开代码 / 文件夹" : "Open Folder"}</span>
                </button>
                <button
                  onClick={() => {
                    setOpenMenuOpen(false);
                    handlePickVaultFolder();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                  <span>{isZhHeader ? "打开 / 切换文档库" : "Open Vault"}</span>
                </button>
              </div>
            )}
          </div>

          {/* Conditional Back/Forward Jump History (shown only when jump history exists) */}
          {(navBack.length > 0 || navForward.length > 0) && (
            <div className="flex items-center gap-0.5 pl-1 ml-0.5 border-l border-[var(--border-subtle)]">
              <Tooltip label="后退到上一个跳转位置 (Alt+← / ⌘[)">
                <button
                  disabled={navBack.length === 0}
                  onClick={handleNavBack}
                  className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip label="前进到下一个跳转位置 (Alt+→ / ⌘])">
                <button
                  disabled={navForward.length === 0}
                  onClick={handleNavForward}
                  className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>
          )}
        </div>

        {/* Center Quick Search Bar */}
        <button
          onClick={() => setSearchModal({ open: true, tab: "files" })}
          className="hidden sm:flex items-center justify-between gap-6 px-3 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-muted)] transition-colors cursor-pointer min-w-[210px]"
        >
          <span className="flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" />
            {t.quickSearchPlaceholder}
          </span>
          <kbd className="font-mono text-[10px] opacity-70">⌘P</kbd>
        </button>

        {/* Right Minimal Controls: Conditional (Review / Save / max 2 pinned plugins) + Stable (Split / Toolbox / More) */}
        <div className="flex items-center gap-1">
          {activeTab && (() => {
            const reviewingNow = reviewTabIds.has(activeTab.id);
            const summary = reviewSummaryMap[getReviewTargetKey(activeTab)];
            const badgeCount = summary ? summary.commentCount + summary.strokeCount : 0;
            return (
              <Tooltip
                label={
                  reviewingNow
                    ? isZhHeader
                      ? "退出审阅模式（原文件恢复编辑）"
                      : "Exit Review Mode"
                    : isZhHeader
                    ? "开启无损审阅层：锁定原文件只读，叠透明画布圈画与写批注"
                    : "Start Non-Destructive Review Mode"
                }
              >
                <button
                  onClick={() => handleToggleReviewMode(activeTab)}
                  className={`relative px-2 py-1 rounded-md border text-xs flex items-center gap-1 cursor-pointer transition-colors ${
                    reviewingNow
                      ? "bg-rose-600 border-rose-600 text-white font-medium shadow-xs"
                      : badgeCount > 0
                      ? "bg-rose-500/10 border-rose-400/50 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 font-medium"
                      : "border-transparent hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-rose-600"
                  }`}
                >
                  <MessageSquareQuote className="w-3.5 h-3.5" />
                  {(reviewingNow || badgeCount > 0) && (
                    <span>
                      {reviewingNow
                        ? isZhHeader
                          ? "审阅中"
                          : "Reviewing"
                        : summary.commentCount || badgeCount}
                    </span>
                  )}
                </button>
              </Tooltip>
            );
          })()}

          {activeTab &&
            !activeTab.truncated &&
            ((!isRichViewerTab(activeTab) &&
              (activeTab.dirty || activeTab.kind === "scratch")) ||
              (activeTab.kind === "draw" && (activeTab.dirty || !activeTab.path))) && (
              <Tooltip
                label={
                  activeTab.kind === "draw"
                    ? activeTab.path
                      ? "保存画板 (⌘S)"
                      : "保存画板到本地目录 (⌘S)"
                    : activeTab.kind === "scratch"
                    ? t.saveAsBtn
                    : t.saveBtn
                }
              >
                <button
                  onClick={() => handleSaveTab(activeTab)}
                  className={`p-1.5 rounded-md cursor-pointer ${
                    activeTab.dirty || (activeTab.kind === "draw" && !activeTab.path)
                      ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent)]"
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            )}

          {(pinnedToolbarActions.length > 0 || (pluginDrag?.active && pluginDrag.from === "toolbox")) && (
            <div
              data-pinned-dropzone="1"
              className={`flex items-center gap-0.5 pr-1 mr-0.5 border-r border-[var(--border-subtle)] rounded-md transition-colors ${
                pluginDrag?.active && pluginDrag.from === "toolbox"
                  ? pluginDrag.hoverTarget?.kind === "pinned-zone" ||
                    pluginDrag.hoverTarget?.kind === "pinned-slot"
                    ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent)] px-1.5 py-0.5"
                    : "border border-dashed border-[var(--accent)]/60 bg-[var(--accent-soft)]/40 px-1.5 py-0.5"
                  : ""
              }`}
            >
              {pinnedToolbarActions.map((act) => {
                const isDraggingThis = pluginDrag?.active && pluginDrag.actionId === act.id;
                const isSlotHover =
                  pluginDrag?.active &&
                  pluginDrag.hoverTarget?.kind === "pinned-slot" &&
                  pluginDrag.hoverTarget.targetId === act.id;
                const slotIndicator = isSlotHover
                  ? pluginDrag.hoverTarget?.kind === "pinned-slot" &&
                    pluginDrag.hoverTarget.place === "before"
                    ? "border-l-2 border-[var(--accent)]"
                    : "border-r-2 border-[var(--accent)]"
                  : "";
                return (
                  <Tooltip key={act.id} label={`${act.label} (${isZhHeader ? "可拖拽排序" : "Drag to reorder"})`}>
                    <button
                      data-pinned-slot-id={act.id}
                      onPointerDown={(e) => startPluginDrag(e, act, "pinned")}
                      onClick={() => {
                        if (Date.now() - suppressPluginClickRef.current < 180) return;
                        act.onClick();
                      }}
                      className={`p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer select-none ${
                        isDraggingThis ? "opacity-35" : ""
                      } ${slotIndicator}`}
                    >
                      {renderPluginActionIcon(act.icon)}
                    </button>
                  </Tooltip>
                );
              })}
              {pluginDrag?.active && pluginDrag.from === "toolbox" && (
                <span className="text-[10px] font-medium text-[var(--accent)] px-1 whitespace-nowrap select-none">
                  {isZhHeader ? "松开固定到顶栏" : "Drop to pin"}
                </span>
              )}
            </div>
          )}

          <Tooltip label={t.splitTooltip}>
            <button
              onClick={handleToggleSplit}
              className={`p-1.5 rounded-md border cursor-pointer ${
                splitOpen
                  ? "bg-[var(--bg-active)] border-[var(--accent)] text-[var(--accent)]"
                  : "border-transparent hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Columns2 className="w-4 h-4" />
            </button>
          </Tooltip>

          {/* Plugin Toolbox Popover (Replaces 6-8 flat plugin buttons with 1 clean anchor + max 2 user-pinned!) */}
          <div ref={toolboxRef} className="relative">
            <Tooltip label={isZhHeader ? "工具箱（已安装插件）" : "Toolbox (Plugins)"}>
              <button
                onClick={() => {
                  setNewFileMenuOpen(false);
                  setOpenMenuOpen(false);
                  setMoreMenuOpen(false);
                  setToolboxOpen((v) => !v);
                }}
                className={`relative p-1.5 rounded-md cursor-pointer ${
                  toolboxOpen
                    ? "bg-[var(--bg-active)] text-[var(--accent)]"
                    : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                }`}
              >
                <Wrench className="w-4 h-4" />
                {pluginToolbarActions.length > 0 && !pluginSafeMode && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-emerald-500" />
                )}
              </button>
            </Tooltip>
            {toolboxOpen && (() => {
              const renderToolboxRow = (act: (typeof pluginToolbarActions)[number]) => {
                const isPinned = pinnedPlugins.includes(act.id);
                const isDraggingThis = pluginDrag?.active && pluginDrag.actionId === act.id;
                const isHoverRow =
                  pluginDrag?.active &&
                  pluginDrag.hoverTarget?.kind === "toolbox-row" &&
                  pluginDrag.hoverTarget.targetId === act.id;
                const dropLineCls = isHoverRow
                  ? pluginDrag.hoverTarget?.kind === "toolbox-row" &&
                    pluginDrag.hoverTarget.place === "before"
                    ? "border-t-2 border-[var(--accent)]"
                    : "border-b-2 border-[var(--accent)]"
                  : "border-t-2 border-b-2 border-transparent";
                return (
                  <div
                    key={act.id}
                    data-toolbox-row-id={act.id}
                    onPointerDown={(e) => startPluginDrag(e, act, "toolbox")}
                    className={`flex items-center gap-1 rounded-lg hover:bg-[var(--bg-hover)] pr-1 select-none ${dropLineCls} ${
                      isDraggingThis ? "opacity-40 bg-[var(--accent-soft)]/50" : ""
                    }`}
                  >
                    <span
                      className="pl-1.5 text-[var(--text-muted)]/60 hover:text-[var(--text-secondary)] cursor-grab active:cursor-grabbing shrink-0"
                      title={isZhHeader ? "按住拖动排序，或拖到顶栏固定" : "Drag to reorder or drop onto top bar to pin"}
                    >
                      <GripVertical className="w-3 h-3" />
                    </span>
                    <button
                      onClick={() => {
                        if (Date.now() - suppressPluginClickRef.current < 180) return;
                        setToolboxOpen(false);
                        act.onClick();
                      }}
                      className="flex-1 flex items-center gap-2 px-1 py-1 text-left text-[var(--text-primary)] cursor-pointer min-w-0"
                    >
                      {renderPluginActionIcon(act.icon)}
                      <span className="truncate">{act.label}</span>
                    </button>
                    <button
                      data-no-plugin-drag="1"
                      onClick={() => togglePinPlugin(act.id)}
                      title={
                        isPinned
                          ? isZhHeader
                            ? "从顶栏取消固定"
                            : "Unpin from header"
                          : isZhHeader
                          ? "固定到顶栏快捷位"
                          : "Pin to header"
                      }
                      className={`p-1 rounded cursor-pointer shrink-0 ${
                        isPinned
                          ? "text-[var(--accent)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {isPinned ? (
                        <PinOff className="w-3 h-3" />
                      ) : (
                        <Pin className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                );
              };

              return (
              <div className="absolute right-0 top-9 z-50 w-72 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-1.5 text-xs">
                <div className="px-2 py-1 flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span className="font-medium">
                    {isZhHeader ? "工具箱 · 可拖拽排序" : "Toolbox · Drag to reorder"}
                  </span>
                  <span>
                    {isZhHeader
                      ? `可固定 ${MAX_PINNED_PLUGINS} 个到顶栏`
                      : `Pin up to ${MAX_PINNED_PLUGINS}`}
                  </span>
                </div>
                {pluginToolbarActions.length === 0 ? (
                  <div className="px-2.5 py-3 text-[11px] text-[var(--text-muted)] text-center">
                    {isZhHeader
                      ? "暂无已启用的插件"
                      : "No plugins enabled"}
                  </div>
                ) : (
                  <div className="space-y-0.5 max-h-[340px] overflow-y-auto">
                    {utilityToolbarActions.map(renderToolboxRow)}
                    {studioToolbarActions.length > 0 && (
                      <>
                        {utilityToolbarActions.length > 0 && (
                          <div className="h-px bg-[var(--border-subtle)] my-1" />
                        )}
                        <div className="px-2 pt-0.5 pb-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                          {isZhHeader ? "文档工作室" : "Document Studios"}
                        </div>
                        {studioToolbarActions.map(renderToolboxRow)}
                      </>
                    )}
                  </div>
                )}
                <div className="h-px bg-[var(--border-subtle)] my-1" />
                <button
                  onClick={() => {
                    setToolboxOpen(false);
                    setPluginModalOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--accent)] font-medium cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isZhHeader ? "安装 / 管理更多插件…" : "Install / Manage Plugins..."}</span>
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {installedPlugins.filter((p) => p.enabled).length}
                  </span>
                </button>
              </div>
              );
            })()}
          </div>

          {/* ⋯ More Popover: Outline, New Window, Reopen Closed Tab, Plugin Center, Settings, Updates */}
          <div ref={moreMenuRef} className="relative">
            <Tooltip label={isZhHeader ? "更多操作与设置" : "More & Settings"}>
              <button
                onClick={() => {
                  setNewFileMenuOpen(false);
                  setOpenMenuOpen(false);
                  setToolboxOpen(false);
                  setMoreMenuOpen((v) => !v);
                }}
                className={`p-1.5 rounded-md cursor-pointer ${
                  moreMenuOpen
                    ? "bg-[var(--bg-active)] text-[var(--accent)]"
                    : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                }`}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </Tooltip>
            {moreMenuOpen && (
              <div className="absolute right-0 top-9 z-50 w-52 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-1 text-xs">
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setOutlineOpen((v) => !v);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <PanelRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>{isZhHeader ? "文档大纲面板" : "Outline Panel"}</span>
                  </span>
                  {outlineOpen && (
                    <span className="text-[10px] text-[var(--accent)] font-medium">ON</span>
                  )}
                </button>
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleTearOffWindow();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>{isZhHeader ? "独立新窗口打开" : "Open in New Window"}</span>
                </button>
                <button
                  disabled={closedTabCount === 0}
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleReopenClosedTab();
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <RotateCcw className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>{isZhHeader ? "恢复最近关闭" : "Reopen Closed Tab"}</span>
                  </span>
                  <kbd className="font-mono text-[10px] text-[var(--text-muted)]">⌘⇧T</kbd>
                </button>
                <div className="h-px bg-[var(--border-subtle)] my-1" />
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setPluginModalOpen(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <Puzzle className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>{isZhHeader ? "插件中心" : "Plugin Center"}</span>
                </button>
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    setSettingsModal({ open: true, tab: "general" });
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Settings className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>{isZhHeader ? "偏好设置" : "Settings"}</span>
                  </span>
                  <kbd className="font-mono text-[10px] text-[var(--text-muted)]">⌘,</kbd>
                </button>
                <button
                  onClick={() => {
                    setMoreMenuOpen(false);
                    handleCheckUpdatesNow();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>{isZhHeader ? "检查更新…" : "Check for Updates..."}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main 3-Pane Body */}
      <div className="flex-1 flex min-h-0">
        {sidebarOpen && (
          <Sidebar
            mode={sidebarMode}
            onModeChange={setSidebarMode}
            vaults={vaults}
            activeVault={activeVault}
            vaultTree={vaultTree}
            onPickVaultFolder={handlePickVaultFolder}
            onSelectVault={handleSelectVault}
            onRemoveVaultRecord={handleRemoveVaultRecord}
            onRefreshVault={refreshVault}
            codeRoot={codeRoot}
            codeTree={codeTree}
            onPickCodeFolder={handlePickCodeFolder}
            onRefreshCode={refreshCode}
            activeFilePath={activeTab?.path}
            onOpenFile={(node) => openFileByPath(node.path)}
            onCreateNote={handleCreateNote}
            onQuickCreateNote={handleQuickCreateNote}
            onCreateFolder={handleCreateFolder}
            onRenameEntry={handleRenameEntry}
            onDeleteEntry={handleDeleteEntry}
            onMoveEntry={handleMoveEntry}
            onRevealInFolder={(p) => revealInFolder(p).catch((e) => notify(String(e)))}
            onNotify={notify}
            getPluginContextActions={getPluginContextActions}
            scratchpads={scratchpads}
            activeScratchId={activeTab?.scratchId}
            onCreateScratch={handleCreatePlainTextTab}
            onOpenScratch={handleOpenScratch}
            onDeleteScratch={handleDeleteScratch}
            onBatchDeleteScratch={handleBatchDeleteScratch}
            onClearAllScratch={handleClearAllScratch}
            scratchRetention={scratchRetention}
            onChangeScratchRetention={handleChangeScratchRetention}
            onPromoteScratch={handlePromoteScratch}
          />
        )}

        {/* Center Multi-Tab + Split Workspace */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Always-visible top tab strip with direct '+' button & proper right-click context menu */}
          <div className="h-9 px-2 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center gap-1 overflow-x-auto select-none shrink-0">
            {tabs.map((tab) => {
              const isPrimary = tab.id === activeTabId;
              const isSecondary = splitOpen && tab.id === secondaryTabId;
              return (
                <div
                  key={tab.id}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    if ((e.target as HTMLElement).closest("button")) return;
                    pendingTabDragRef.current = {
                      tab,
                      startX: e.clientX,
                      startY: e.clientY,
                    };
                  }}
                  onClick={() => {
                    if (suppressTabClickRef.current) return;
                    setActiveTabId(tab.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const menuW = 196;
                    const menuH = 260;
                    const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
                    const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
                    setTabContextMenu({ tabId: tab.id, x, y });
                  }}
                  title={tab.path || tab.title}
                  className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs cursor-pointer shrink-0 border transition-colors ${
                    isPrimary
                      ? "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] font-medium shadow-2xs"
                      : isSecondary
                      ? "bg-[var(--bg-app)] border-[var(--accent)] text-[var(--text-primary)]"
                      : "border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {tab.kind === "plugin" ? (
                    <PluginIcon
                      icon={
                        installedPlugins.find((p) => p.manifest.id === tab.pluginId)
                          ?.manifest.icon
                      }
                      className="w-3.5 h-3.5"
                    />
                  ) : tab.kind === "draw" ? (
                    <PenTool className="w-3.5 h-3.5 text-[var(--accent)]" />
                  ) : tab.kind === "scratch" ? (
                    <StickyNote className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  ) : tab.ext === "pdf" ? (
                    <FileType2 className="w-3.5 h-3.5 text-[var(--warning)]" />
                  ) : tab.ext === "docx" || tab.ext === "doc" ? (
                    <FileText className="w-3.5 h-3.5 text-blue-500" />
                  ) : tab.ext === "pptx" || tab.ext === "ppt" ? (
                    <Presentation className="w-3.5 h-3.5 text-orange-500" />
                  ) : tab.ext === "xlsx" || tab.ext === "xls" ? (
                    <PluginIcon icon="excel" className="w-3.5 h-3.5" />
                  ) : tab.ext === "md" ? (
                    <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                  ) : tab.ext === "txt" ? (
                    <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  ) : (
                    <FileCode2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  )}
                  <span className="max-w-[160px] truncate">{tab.title}</span>
                  {reviewTabIds.has(tab.id) ? (
                    <span className="px-1 py-0.2 rounded bg-rose-600 text-white text-[9px] font-semibold leading-tight shrink-0">
                      {resolvedLang.startsWith("zh") ? "审阅" : "REV"}
                    </span>
                  ) : reviewSummaryMap[getReviewTargetKey(tab)] ? (
                    <span
                      title={
                        resolvedLang.startsWith("zh")
                          ? "该文档存在已保存的审阅批注"
                          : "Saved review notes"
                      }
                      className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"
                    />
                  ) : null}
                  {tab.dirty && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseTab(tab.id);
                    }}
                    className="opacity-60 hover:opacity-100 p-0.5 rounded hover:bg-[var(--bg-hover)]"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Split or Single Editor Pane (Smart LRU Keep-Alive: dirty & visible stateful tabs ALWAYS stay mounted, clean background ones capped to 2!) */}
          <div className="flex-1 flex min-h-0">
            {tabs
              .filter((t) => isStatefulKeepAliveTab(t) && mountedStatefulIds.has(t.id))
              .map((t) => {
                const isPrimaryActive = activeTab?.id === t.id;
                const isSecondaryActive =
                  splitOpen && secondaryTab?.id === t.id && !isPrimaryActive;
                const paneCls = isPrimaryActive
                  ? splitOpen
                    ? "h-full min-w-0 w-1/2 border-r border-[var(--border-subtle)] order-1"
                    : "h-full min-w-0 w-full order-1"
                  : isSecondaryActive
                  ? "h-full min-w-0 w-1/2 order-2"
                  : "hidden";
                return (
                  <div key={`keepalive:${t.id}`} className={paneCls}>
                    {renderTabPane(t, isSecondaryActive)}
                  </div>
                );
              })}
            {(!activeTab || !isStatefulKeepAliveTab(activeTab)) && (
              <div
                className={`h-full min-w-0 order-1 ${
                  splitOpen ? "w-1/2 border-r border-[var(--border-subtle)]" : "w-full"
                }`}
              >
                {renderTabPane(activeTab, false)}
              </div>
            )}
            {splitOpen &&
              (!secondaryTab ||
                !isStatefulKeepAliveTab(secondaryTab) ||
                secondaryTab.id === activeTab?.id) && (
                <div className="w-1/2 h-full min-w-0 order-2">
                  {renderTabPane(secondaryTab, true)}
                </div>
              )}
          </div>
        </main>

        {outlineOpen && (
          <OutlineDrawer
            items={outlineItems}
            onSelectLine={(line, anchorId) => {
              if (!activeTab) return;
              if (anchorId && activeTab.path) {
                setDocxJumpAnchor({
                  path: activeTab.path,
                  id: anchorId,
                  nonce: ++jumpNonceRef.current,
                });
                return;
              }
              setTabs((prev) =>
                prev.map((t) =>
                  t.id === activeTab.id
                    ? { ...t, jumpLine: line, jumpNonce: ++jumpNonceRef.current }
                    : t
                )
              );
            }}
          />
        )}
      </div>

      {/* Minimal Bottom Status Bar */}
      <footer className="h-7 px-3 bg-[var(--bg-sidebar)] border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)] select-none shrink-0">
        <div className="flex items-center gap-3 min-w-0 truncate">
          {editorSettings.vimMode && activeTab && !isRichViewerTab(activeTab) && (
              <button
                onClick={() => handleOpenPlugin("vim-mode")}
                title={isZhHeader ? "点击打开 Vim 插件面板（可随时关闭）" : "Open Vim Plugin Panel"}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold tracking-wide cursor-pointer shrink-0 ${
                  vimModeLabel === "INSERT"
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : vimModeLabel.startsWith("V")
                    ? "bg-purple-500/15 text-purple-600 dark:text-purple-400"
                    : vimModeLabel === "REPLACE"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : "bg-[var(--accent-soft)] text-[var(--accent)]"
                }`}
              >
                VIM · {vimModeLabel || "NORMAL"}
              </button>
            )}
          <span className="font-medium text-[var(--text-secondary)]">
            {sidebarMode === "vault"
              ? t.statusVault
              : sidebarMode === "code"
              ? t.statusCode
              : t.statusScratch}
          </span>
          <span className="truncate font-mono opacity-80">
            {activeTab?.path || activeTab?.title || t.statusReady}
          </span>
          {statusHint && (
            <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-sans text-[10px] shrink-0">
              {statusHint}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0 font-mono relative">
          {activeTab && !isRichViewerTab(activeTab) && !activeTab.truncated && (
            <>
              {(cursorPos.selectionCount ?? 1) > 1 && (
                <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-sans text-[10px]">
                  {resolvedLang.startsWith("zh")
                    ? `${cursorPos.selectionCount} 光标`
                    : `${cursorPos.selectionCount} cursors`}
                </span>
              )}
              {(cursorPos.selectedChars ?? 0) > 0 && (
                <span className="font-sans text-[var(--accent)]">
                  {resolvedLang.startsWith("zh")
                    ? `选中 ${cursorPos.selectedChars} 字符 · ${cursorPos.selectedLines ?? 1} 行`
                    : `Sel ${cursorPos.selectedChars} chars · ${cursorPos.selectedLines ?? 1} ln`}
                </span>
              )}
              <span className="font-sans">
                {resolvedLang.startsWith("zh")
                  ? `行 ${cursorPos.line}, 列 ${cursorPos.col}`
                  : `Ln ${cursorPos.line}, Col ${cursorPos.col}`}
              </span>
              <span>
                {activeTab.content.length} {t.statusChars}
              </span>

              {/* Clickable Plain Text / Markdown / Code Language Switcher */}
              <div ref={formatMenuRef} className="relative">
                <button
                  onClick={() => {
                    setFormatMenuOpen((v) => !v);
                    setEncodingMenuOpen(false);
                  }}
                  className="hover:text-[var(--text-primary)] text-[var(--text-secondary)] cursor-pointer font-sans"
                  title={t.statusFormatTitle}
                >
                  {getLocalizedFormatLabel(activeTab.ext)} ▾
                </button>
                {formatMenuOpen && (
                  <div className="absolute right-0 bottom-7 z-40 w-48 max-h-64 overflow-y-auto rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1.5 space-y-0.5 text-xs font-sans">
                    <div className="px-2 py-1 text-[10px] text-[var(--text-muted)]">
                      {t.statusFormatTitle}
                    </div>
                    {formatOptions.map((opt) => (
                      <button
                        key={opt.ext}
                        onClick={() => handleChangeTabFormat(opt.ext)}
                        className={`w-full text-left px-2 py-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer ${
                          activeTab.ext.toLowerCase() === opt.ext
                            ? "text-[var(--accent)] font-medium bg-[var(--accent-soft)]"
                            : "text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                onClick={() => {
                  const nextLe = activeTab.lineEnding === "LF" ? "CRLF" : "LF";
                  setTabs((prev) =>
                    prev.map((tabItem) =>
                      tabItem.id === activeTab.id
                        ? { ...tabItem, lineEnding: nextLe, dirty: tabItem.kind === "file" }
                        : tabItem
                    )
                  );
                }}
                className="hover:text-[var(--text-primary)] cursor-pointer"
                title={t.statusLineEndingTip}
              >
                {activeTab.lineEnding}
              </button>

              <div ref={encodingMenuRef} className="relative">
                <button
                  onClick={() => {
                    setEncodingMenuOpen((v) => !v);
                    setFormatMenuOpen(false);
                  }}
                  className="hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {activeTab.encoding}
                </button>
                {encodingMenuOpen && (
                  <div className="absolute right-0 bottom-7 z-40 w-48 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1.5 space-y-0.5 text-xs font-sans">
                    <div className="px-2 py-1 text-[10px] text-[var(--text-muted)]">
                      {t.statusEncodingConvertTitle}
                    </div>
                    {ENCODING_OPTIONS.map((enc) => (
                      <button
                        key={enc}
                        onClick={() => handleConvertEncoding(enc)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                      >
                        {enc}
                      </button>
                    ))}
                    {activeTab.path && (
                      <>
                        <div className="border-t border-[var(--border-subtle)] my-1" />
                        <div className="px-2 py-1 text-[10px] text-[var(--text-muted)]">
                          {t.statusEncodingReloadTitle}
                        </div>
                        {["UTF-8", "GB18030", "GBK"].map((enc) => (
                          <button
                            key={`reload-${enc}`}
                            onClick={() => handleReloadWithEncoding(enc)}
                            className="w-full text-left px-2 py-1 rounded hover:bg-[var(--bg-hover)] text-[var(--accent)] cursor-pointer"
                          >
                            {t.statusReloadWith} ({enc})
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </footer>

      {/* Proper Tab Right-Click Context Menu */}
      {tabContextMenu && ctxTab && (
        <div
          ref={tabMenuRef}
          style={{ left: tabContextMenu.x, top: tabContextMenu.y }}
          className="fixed z-50 w-48 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl py-1 text-xs select-none"
        >
          <button
            onClick={() => {
              setTabContextMenu(null);
              handleCloseTab(ctxTab.id);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
          >
            {t.ctxCloseCurrent}
          </button>
          <button
            disabled={tabs.length <= 1}
            onClick={() => {
              setTabContextMenu(null);
              handleCloseOtherTabs(ctxTab.id);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
          >
            {t.ctxCloseOthers}
          </button>
          <button
            disabled={ctxTabIndex <= 0}
            onClick={() => {
              setTabContextMenu(null);
              handleCloseLeftTabs(ctxTab.id);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
          >
            {t.ctxCloseLeft}
          </button>
          <button
            disabled={ctxTabIndex < 0 || ctxTabIndex >= tabs.length - 1}
            onClick={() => {
              setTabContextMenu(null);
              handleCloseRightTabs(ctxTab.id);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer"
          >
            {t.ctxCloseRight}
          </button>
          <button
            onClick={() => {
              setTabContextMenu(null);
              handleCloseAllTabs();
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--danger)] cursor-pointer"
          >
            {t.ctxCloseAll}
          </button>

          <div className="my-1 border-t border-[var(--border-subtle)]" />

          <button
            onClick={() => {
              setTabContextMenu(null);
              setSecondaryTabId(ctxTab.id);
              setSplitOpen(true);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
          >
            <Columns2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>{t.ctxOpenInSplit}</span>
          </button>

          <button
            onClick={() => {
              const target = ctxTab;
              setTabContextMenu(null);
              handleToggleReviewMode(target);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 font-medium flex items-center gap-2 cursor-pointer"
          >
            <MessageSquareQuote className="w-3.5 h-3.5" />
            <span>
              {reviewTabIds.has(ctxTab.id)
                ? resolvedLang.startsWith("zh")
                  ? "退出审阅模式"
                  : "Exit Review Mode"
                : resolvedLang.startsWith("zh")
                ? "开启无损审阅模式"
                : "Start Review Mode"}
            </span>
          </button>

          {ctxTab.path && (
            <>
              <button
                onClick={async () => {
                  const p = ctxTab.path!;
                  setTabContextMenu(null);
                  try {
                    await revealInFolder(p);
                  } catch (err) {
                    notify(`${err}`);
                  }
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>{t.ctxRevealInFolder}</span>
              </button>
              <button
                onClick={async () => {
                  const p = ctxTab.path!;
                  setTabContextMenu(null);
                  await navigator.clipboard.writeText(p);
                  flashStatus(t.toastPathCopied);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>{t.ctxCopyPath}</span>
              </button>
            </>
          )}

          {ctxTab.kind !== "plugin" && (() => {
            const tabPluginActs = getPluginContextActions("tab", ctxTab.ext);
            if (tabPluginActs.length === 0) return null;
            return (
              <>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <div className="px-3 py-0.5 text-[10px] text-[var(--text-muted)]">
                  {resolvedLang.startsWith("zh") ? "插件功能" : "Plugins"}
                </div>
                {tabPluginActs.map((act) => (
                  <button
                    key={act.id}
                    onClick={() => {
                      setTabContextMenu(null);
                      act.onClick({
                        scope: "tab",
                        path: ctxTab.path,
                        name: ctxTab.title,
                        ext: ctxTab.ext,
                        isDir: false,
                        tabId: ctxTab.id,
                        content: ctxTab.content,
                      });
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                  >
                    <PluginIcon icon={act.icon} className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{act.label}</span>
                  </button>
                ))}
              </>
            );
          })()}
        </div>
      )}

      {/* Native OS File Drag-and-Drop Overlay */}
      {fileDragActive && (
        <div className="fixed inset-0 z-50 bg-[var(--accent)]/12 backdrop-blur-[2px] border-2 border-dashed border-[var(--accent)] m-2 rounded-xl flex flex-col items-center justify-center pointer-events-none select-none">
          <div className="px-6 py-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)] shadow-2xl flex items-center gap-3">
            <Upload className="w-6 h-6 text-[var(--accent)]" />
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                {t.dropTitle}
              </div>
              <div className="text-xs text-[var(--text-muted)]">{t.dropDesc}</div>
            </div>
          </div>
        </div>
      )}

      {/* Global Quick File & Full-Text Regex Search Modal (lazy-loaded on first open) */}
      {searchModal.open && (
        <Suspense fallback={null}>
          <QuickSearchModal
            open={searchModal.open}
            initialTab={searchModal.tab}
            rootPath={currentSearchRoot}
            treeNodes={currentSearchTree}
            onClose={() => setSearchModal((s) => ({ ...s, open: false }))}
            onSelectFile={(path, line) =>
              handleNavigateLocation(
                path,
                line,
                activeTab?.path
                  ? {
                      path: activeTab.path,
                      line: cursorPos.line > 0 ? cursorPos.line : activeTab.jumpLine || 1,
                    }
                  : undefined
              )
            }
          />
        </Suspense>
      )}

      {/* Plugin Center Modal (lazy-loaded on first open) */}
      {pluginModalOpen && (
        <Suspense fallback={null}>
          <PluginCenterModal
            open={pluginModalOpen}
            onClose={() => setPluginModalOpen(false)}
            installed={installedPlugins}
            safeMode={pluginSafeMode}
            onToggleSafeMode={handleTogglePluginSafeMode}
            onInstalledChanged={() => syncInstalledPlugins()}
            onToggleEnabled={handleTogglePluginEnabled}
            onReloadLocal={handleReloadLocalPlugin}
            onUninstall={handleUninstallPlugin}
            onOpenPlugin={handleOpenPlugin}
            onNotify={notify}
          />
        </Suspense>
      )}

      {/* Unified Settings Modal (lazy-loaded on first open) */}
      {settingsModal.open && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsModal.open}
            initialTab={settingsModal.tab}
            onClose={() => setSettingsModal((s) => ({ ...s, open: false }))}
            themePreset={themePreset}
            onChangeThemePreset={setThemePreset}
            typography={typography}
            onChangeTypography={setTypography}
            editorSettings={editorSettings}
            onChangeEditorSettings={setEditorSettings}
            scratchCount={scratchpads.length}
            scratchRetention={scratchRetention}
            onChangeScratchRetention={handleChangeScratchRetention}
            onClearAllScratch={handleClearAllScratch}
            onOpenPlugins={() => setPluginModalOpen(true)}
            appVersion={appVersion}
            autoCheckUpdates={autoCheckUpdates}
            onChangeAutoCheckUpdates={handleToggleAutoCheckUpdates}
            checkingUpdate={checkingUpdate}
            updateStatusMessage={updateStatusMessage}
            onCheckUpdatesNow={handleCheckUpdatesNow}
          />
        </Suspense>
      )}

      {/* Optional In-App Update Prompt Modal */}
      <UpdateModal
        release={updateRelease}
        onClose={() => setUpdateRelease(null)}
        onSkipVersion={handleSkipUpdateVersion}
        onBeforeRelaunch={() => confirmDiscardUnsavedBeforeExit("重启并应用更新")}
      />

      {/* Floating Tab-to-Sidebar Drag Pill (Drag Whiteboard/Note tab into any Vault folder!) */}
      {draggingTab && (
        <div
          style={{ left: draggingTab.x + 12, top: draggingTab.y + 12 }}
          className="fixed z-[9999] pointer-events-none flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent)] shadow-xl text-xs text-[var(--text-primary)]"
        >
          {draggingTab.tab.kind === "draw" ? (
            <PenTool className="w-3.5 h-3.5 text-violet-500 shrink-0" />
          ) : (
            <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          )}
          <span className="font-medium max-w-[160px] truncate">
            {draggingTab.tab.title}
          </span>
          {draggingTab.targetExternalKey ? (
            <span className="ml-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-medium shrink-0">
              {`→ 放入「${draggingTab.targetName}」`}
            </span>
          ) : draggingTab.targetDir ? (
            <span className="ml-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-medium shrink-0">
              {draggingTab.tab.path
                ? `→ 移入「${draggingTab.targetName}」`
                : `→ 保存到「${draggingTab.targetName}」`}
            </span>
          ) : (
            <span className="ml-1 text-[10px] text-[var(--text-muted)] shrink-0">
              拖到左侧目录或对比框
            </span>
          )}
        </div>
      )}

      {/* MRU Ctrl+Tab Quick Tab Switcher HUD (never uses Cmd+Tab) */}
      {tabSwitcher && (
        <div className="fixed inset-0 z-[9998] flex items-start justify-center pt-20 pointer-events-none select-none">
          <div className="pointer-events-auto w-[420px] max-w-[90vw] max-h-[60vh] rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-2xl overflow-hidden flex flex-col">
            <div className="px-3 py-1.5 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="font-medium text-[var(--text-secondary)]">
                {resolvedLang.startsWith("zh") ? "最近打开的标签页" : "Recently Used Tabs"}
              </span>
              <span className="font-mono text-[10px]">
                Ctrl+Tab / Ctrl+⇧+Tab
              </span>
            </div>
            <div className="overflow-y-auto py-1">
              {tabSwitcher.orderedIds.map((tid, idx) => {
                const item = tabs.find((t) => t.id === tid);
                if (!item) return null;
                const isSel = idx === tabSwitcher.selectedIndex;
                return (
                  <button
                    key={tid}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      tabSwitcherRef.current = null;
                      setTabSwitcher(null);
                      setActiveTabId(tid);
                    }}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2.5 text-xs cursor-pointer transition-colors ${
                      isSel
                        ? "bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.kind === "draw" ? (
                        <PenTool className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      ) : item.kind === "scratch" ? (
                        <StickyNote className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      ) : item.ext === "pdf" ? (
                        <FileType2 className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      ) : item.ext === "pptx" || item.ext === "ppt" ? (
                        <Presentation className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      ) : item.ext === "md" || item.ext === "docx" || item.ext === "txt" ? (
                        <FileText className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      ) : (
                        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-85" />
                      )}
                      <span className="truncate">{item.title}</span>
                      {reviewTabIds.has(item.id) && (
                        <span
                          className={`px-1 rounded text-[9px] font-semibold shrink-0 ${
                            isSel
                              ? "bg-white/25 text-white"
                              : "bg-rose-600 text-white"
                          }`}
                        >
                          {resolvedLang.startsWith("zh") ? "审阅" : "REV"}
                        </span>
                      )}
                    </div>
                    {item.path && (
                      <span
                        className={`font-mono text-[10px] truncate max-w-[170px] shrink-0 ${
                          isSel ? "opacity-80" : "text-[var(--text-muted)]"
                        }`}
                      >
                        {item.path.split(/[\\/]/).slice(-2, -1)[0] || ""}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Floating Drag Pill for Toolbox / Pinned Shortcut Reorder */}
      {pluginDrag?.active && (
        <div
          className="fixed z-[120] pointer-events-none flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)]/95 border border-[var(--accent)] shadow-2xl text-xs font-medium text-[var(--text-primary)] backdrop-blur-sm"
          style={{ left: pluginDrag.x + 12, top: pluginDrag.y + 10 }}
        >
          {renderPluginActionIcon(pluginDrag.icon)}
          <span className="max-w-[180px] truncate">{pluginDrag.label}</span>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-10 right-4 z-50 px-3.5 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent)] shadow-lg text-xs text-[var(--text-primary)]">
          {toast}
        </div>
      )}
    </div>
  );
}
