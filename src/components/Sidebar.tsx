import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Code2,
  StickyNote,
  FolderOpen,
  Folder,
  FileText,
  FileCode2,
  FileType2,
  Presentation,
  PenTool,
  Plus,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  RefreshCw,
  Trash2,
  Pencil,
  ArchiveRestore,
  Search,
  Check,
  X,
  CheckSquare,
  Square,
  Clock,
  Copy,
} from "lucide-react";
import { Tooltip } from "./Tooltip";
import { PluginIcon } from "./PluginIcon";
import { useI18n } from "../i18n";
import type {
  PluginContextMenuAction,
  PluginContextScope,
} from "../plugins/pluginRuntime";
import type { ScratchItem, SidebarMode, TreeNode, VaultRecord } from "../types";

export type ScratchRetention = "forever" | "7d" | "30d";
type SidebarTypeFilter = "all" | "md" | "code" | "office" | "draw";

const MD_FILTER_EXTS = new Set(["md", "markdown", "mdx"]);
const OFFICE_FILTER_EXTS = new Set(["pdf", "docx", "doc", "pptx", "ppt", "xlsx", "xls", "csv"]);
const DRAW_FILTER_EXTS = new Set(["npdraw", "svg"]);
const CODE_FILTER_EXTS = new Set([
  "txt", "log", "ini", "cfg", "conf", "env", "properties", "tsv",
  "json", "jsonc", "yaml", "yml", "toml", "xml", "html", "htm", "css", "scss",
  "js", "jsx", "mjs", "cjs", "ts", "tsx", "rs", "py", "go", "java",
  "c", "h", "cpp", "cc", "hpp", "sh", "zsh", "bash", "sql", "vue", "svelte",
]);

function matchesTypeFilter(node: TreeNode, typeFilter: SidebarTypeFilter): boolean {
  if (typeFilter === "all") return true;
  const lowerName = node.name.toLowerCase();
  const ext = (node.ext || "").toLowerCase();
  if (typeFilter === "md") return MD_FILTER_EXTS.has(ext);
  if (typeFilter === "office") return OFFICE_FILTER_EXTS.has(ext);
  if (typeFilter === "draw") {
    return DRAW_FILTER_EXTS.has(ext) || lowerName.endsWith(".npdraw.svg");
  }
  if (typeFilter === "code") return CODE_FILTER_EXTS.has(ext);
  return true;
}

interface SidebarProps {
  mode: SidebarMode;
  onModeChange: (mode: SidebarMode) => void;
  // Vault state
  vaults: VaultRecord[];
  activeVault: VaultRecord | null;
  vaultTree: TreeNode[];
  onPickVaultFolder: () => void;
  onSelectVault: (vault: VaultRecord) => void;
  onRemoveVaultRecord: (path: string) => void;
  onRefreshVault: () => void;
  // Code project state
  codeRoot: string | null;
  codeTree: TreeNode[];
  onPickCodeFolder: () => void;
  onRefreshCode: () => void;
  // Tree operations
  activeFilePath?: string;
  onOpenFile: (node: TreeNode) => void;
  onCreateNote: (parentDir: string, name: string) => Promise<void>;
  onQuickCreateNote: (parentDir: string) => Promise<void>;
  onCreateFolder: (parentDir: string, name: string) => Promise<void>;
  onRenameEntry: (oldPath: string, newName: string) => Promise<void>;
  onDeleteEntry: (path: string, isDir: boolean, displayName: string) => Promise<void>;
  onMoveEntry: (srcPath: string, targetDir: string) => Promise<void>;
  onRevealInFolder?: (path: string) => void;
  onNotify?: (msg: string) => void;
  getPluginContextActions?: (
    scope: PluginContextScope,
    ext?: string
  ) => PluginContextMenuAction[];
  // Scratchpads
  scratchpads: ScratchItem[];
  activeScratchId?: string;
  onCreateScratch: () => void;
  onOpenScratch: (item: ScratchItem) => void;
  onDeleteScratch: (id: string) => void;
  onBatchDeleteScratch: (ids: string[]) => void;
  onClearAllScratch: () => void;
  scratchRetention: ScratchRetention;
  onChangeScratchRetention: (val: ScratchRetention) => void;
  onPromoteScratch: (item: ScratchItem) => void;
}

function filterTree(
  nodes: TreeNode[],
  query: string,
  typeFilter: SidebarTypeFilter = "all"
): TreeNode[] {
  const q = query.trim().toLowerCase();
  if (!q && typeFilter === "all") return nodes;
  const out: TreeNode[] = [];
  for (const n of nodes) {
    if (n.isDir) {
      const filteredChildren = filterTree(n.children ?? [], q, typeFilter);
      const dirNameHit = typeFilter === "all" && !!q && n.displayName.toLowerCase().includes(q);
      if (dirNameHit || filteredChildren.length > 0) {
        out.push({ ...n, children: filteredChildren });
      }
    } else {
      if (!matchesTypeFilter(n, typeFilter)) continue;
      if (
        !q ||
        n.displayName.toLowerCase().includes(q) ||
        n.name.toLowerCase().includes(q)
      ) {
        out.push(n);
      }
    }
  }
  return out;
}

const TREE_ORDER_STORAGE_KEY = "notepadpro_tree_order";

function loadTreeOrders(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(TREE_ORDER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function applyTreeOrder(
  nodes: TreeNode[],
  parentDir: string | null,
  orders: Record<string, string[]>
): TreeNode[] {
  const custom = parentDir ? orders[parentDir] : undefined;
  const sorted =
    custom && custom.length > 0
      ? [...nodes].sort((a, b) => {
          const ia = custom.indexOf(a.name);
          const ib = custom.indexOf(b.name);
          if (ia === -1 && ib === -1) return 0;
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        })
      : nodes;
  return sorted.map((n) =>
    n.isDir && n.children
      ? { ...n, children: applyTreeOrder(n.children, n.path, orders) }
      : n
  );
}

function findDirChildrenNames(
  nodes: TreeNode[],
  rootDir: string | null,
  targetDir: string
): string[] {
  if (rootDir && targetDir === rootDir) {
    return nodes.map((n) => n.name);
  }
  for (const n of nodes) {
    if (n.isDir) {
      if (n.path === targetDir) {
        return (n.children ?? []).map((c) => c.name);
      }
      if (n.children) {
        const found = findDirChildrenNames(n.children, null, targetDir);
        if (found.length > 0) return found;
      }
    }
  }
  return [];
}

type TreeDropTarget =
  | {
      mode: "before" | "after";
      targetPath: string;
      targetName: string;
      targetDisplay: string;
      targetParent: string;
    }
  | {
      mode: "inside";
      targetDir: string;
      targetDisplay: string;
    }
  | {
      mode: "external";
      targetKey: string;
      targetDisplay: string;
    };

function getFileIcon(node: TreeNode) {
  if (node.ext === "pdf") {
    return <FileType2 className="w-3.5 h-3.5 text-[var(--warning)] shrink-0" />;
  }
  if (node.ext === "npdraw") {
    return <PenTool className="w-3.5 h-3.5 text-violet-500 shrink-0" />;
  }
  if (node.ext === "docx" || node.ext === "doc") {
    return <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
  }
  if (node.ext === "pptx" || node.ext === "ppt") {
    return <Presentation className="w-3.5 h-3.5 text-orange-500 shrink-0" />;
  }
  if (node.ext === "xlsx" || node.ext === "xls") {
    return <PluginIcon icon="excel" className="w-3.5 h-3.5 shrink-0" />;
  }
  if (node.ext === "md" || node.ext === "markdown" || node.ext === "txt") {
    return <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />;
  }
  return <FileCode2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />;
}

export const Sidebar: React.FC<SidebarProps> = ({
  mode,
  onModeChange,
  vaults,
  activeVault,
  vaultTree,
  onPickVaultFolder,
  onSelectVault,
  onRemoveVaultRecord,
  onRefreshVault,
  codeRoot,
  codeTree,
  onPickCodeFolder,
  onRefreshCode,
  activeFilePath,
  onOpenFile,
  onCreateNote,
  onQuickCreateNote,
  onCreateFolder,
  onRenameEntry,
  onDeleteEntry,
  onMoveEntry,
  onRevealInFolder,
  onNotify,
  getPluginContextActions,
  scratchpads,
  activeScratchId,
  onCreateScratch,
  onOpenScratch,
  onDeleteScratch,
  onBatchDeleteScratch,
  onClearAllScratch,
  scratchRetention,
  onChangeScratchRetention,
  onPromoteScratch,
}) => {
  const { t, resolvedLang } = useI18n();
  const isZh = resolvedLang.startsWith("zh");
  const [vaultDropdownOpen, setVaultDropdownOpen] = useState(false);
  const [batchMode, setBatchMode] = useState(false);
  const [selectedScratchIds, setSelectedScratchIds] = useState<Set<string>>(new Set());
  const vaultMenuRef = useRef<HTMLDivElement | null>(null);
  const nodeMenuRef = useRef<HTMLDivElement | null>(null);
  const [nodeCtxMenu, setNodeCtxMenu] = useState<{
    node: TreeNode;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!nodeCtxMenu) return;
    const onDown = (e: MouseEvent) => {
      if (nodeMenuRef.current && !nodeMenuRef.current.contains(e.target as Node)) {
        setNodeCtxMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNodeCtxMenu(null);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [nodeCtxMenu]);

  useEffect(() => {
    if (scratchpads.length === 0) {
      setBatchMode(false);
      setSelectedScratchIds(new Set());
    } else {
      setSelectedScratchIds((prev) => {
        const valid = new Set(scratchpads.map((s) => s.id));
        const next = new Set([...prev].filter((id) => valid.has(id)));
        return next.size === prev.size ? prev : next;
      });
    }
  }, [scratchpads]);

  const toggleScratchSelect = (id: string) => {
    setSelectedScratchIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    if (!vaultDropdownOpen) return;
    const onDown = (e: MouseEvent) => {
      if (vaultMenuRef.current && !vaultMenuRef.current.contains(e.target as Node)) {
        setVaultDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setVaultDropdownOpen(false);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [vaultDropdownOpen]);
  const [filterText, setFilterText] = useState("");
  const [typeFilter, setTypeFilter] = useState<SidebarTypeFilter>("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [creatingIn, setCreatingIn] = useState<{
    dir: string;
    kind: "file" | "folder";
  } | null>(null);
  const [createInput, setCreateInput] = useState("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [treeOrders, setTreeOrders] =
    useState<Record<string, string[]>>(loadTreeOrders);
  const [dropTarget, setDropTarget] = useState<TreeDropTarget | null>(null);
  const [draggingNode, setDraggingNode] = useState<{
    path: string;
    name: string;
    displayName: string;
    isDir: boolean;
    x: number;
    y: number;
  } | null>(null);

  const currentRoot = mode === "vault" ? activeVault?.path ?? null : codeRoot;
  const rawTree = mode === "vault" ? vaultTree : codeTree;
  const orderedTree = useMemo(
    () => applyTreeOrder(rawTree, currentRoot, treeOrders),
    [rawTree, currentRoot, treeOrders]
  );
  const displayTree = useMemo(
    () => filterTree(orderedTree, filterText, typeFilter),
    [orderedTree, filterText, typeFilter]
  );

  const pendingDragRef = useRef<{
    node: TreeNode;
    startX: number;
    startY: number;
  } | null>(null);
  const draggingNodeRef = useRef<{
    path: string;
    name: string;
    displayName: string;
    isDir: boolean;
  } | null>(null);
  const dropTargetRef = useRef<TreeDropTarget | null>(null);
  const suppressNextClickRef = useRef(false);
  const autoExpandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMoveEntryRef = useRef(onMoveEntry);
  onMoveEntryRef.current = onMoveEntry;
  const orderedTreeRef = useRef(orderedTree);
  orderedTreeRef.current = orderedTree;
  const currentRootRef = useRef(currentRoot);
  currentRootRef.current = currentRoot;

  const parentDirOf = (p: string) => {
    const idx = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
    return idx > 0 ? p.slice(0, idx) : "";
  };

  useEffect(() => {
    const isDescendantOf = (candidate: string, ancestor: string) =>
      candidate === ancestor ||
      candidate.startsWith(`${ancestor}/`) ||
      candidate.startsWith(`${ancestor}\\`);

    const resolveDropTarget = (
      clientX: number,
      clientY: number,
      drag: { path: string; isDir: boolean }
    ): TreeDropTarget | null => {
      const els = document.elementsFromPoint(clientX, clientY);
      const srcParent = parentDirOf(drag.path);

      // 1. Check specific tree row first for precise before / inside / after targeting
      for (const el of els) {
        const nodePath = el.getAttribute("data-node-path");
        if (!nodePath) continue;
        if (nodePath === drag.path) return null;
        if (drag.isDir && isDescendantOf(nodePath, drag.path)) return null;

        const nodeParent = el.getAttribute("data-node-parent") || parentDirOf(nodePath);
        const nodeName = el.getAttribute("data-node-name") || "";
        const nodeDisplay = el.getAttribute("data-node-display") || nodeName;
        const nodeIsDir = el.getAttribute("data-node-isdir") === "1";

        const rect = el.getBoundingClientRect();
        const ratio = (clientY - rect.top) / Math.max(1, rect.height);

        if (nodeIsDir) {
          if (ratio < 0.25) {
            return {
              mode: "before",
              targetPath: nodePath,
              targetName: nodeName,
              targetDisplay: nodeDisplay,
              targetParent: nodeParent,
            };
          }
          if (ratio > 0.75) {
            return {
              mode: "after",
              targetPath: nodePath,
              targetName: nodeName,
              targetDisplay: nodeDisplay,
              targetParent: nodeParent,
            };
          }
          if (nodePath !== srcParent) {
            return {
              mode: "inside",
              targetDir: nodePath,
              targetDisplay: nodeDisplay,
            };
          }
          return null;
        }

        // File row: top half = before, bottom half = after
        return {
          mode: ratio < 0.5 ? "before" : "after",
          targetPath: nodePath,
          targetName: nodeName,
          targetDisplay: nodeDisplay,
          targetParent: nodeParent,
        };
      }

      // 2. Fallback: empty area of a folder / root tree container
      for (const el of els) {
        const dir = el.getAttribute("data-drop-dir");
        if (!dir) continue;
        if (dir === drag.path) return null;
        if (drag.isDir && isDescendantOf(dir, drag.path)) return null;
        if (dir === srcParent) return null;
        return {
          mode: "inside",
          targetDir: dir,
          targetDisplay: el.getAttribute("data-drop-name") || dir.split(/[\\/]/).pop() || "",
        };
      }

      // 3. Plugin / workspace external drop zones (e.g. Diff Studio left/right panes)
      for (const el of els) {
        const key = el.getAttribute("data-np-file-drop");
        if (!key) continue;
        return {
          mode: "external",
          targetKey: key,
          targetDisplay: el.getAttribute("data-np-drop-label") || key,
        };
      }
      return null;
    };

    const sameTarget = (a: TreeDropTarget | null, b: TreeDropTarget | null) => {
      if (a === b) return true;
      if (!a || !b || a.mode !== b.mode) return false;
      if (a.mode === "inside" && b.mode === "inside") return a.targetDir === b.targetDir;
      if (a.mode === "external" && b.mode === "external") return a.targetKey === b.targetKey;
      if (a.mode !== "inside" && a.mode !== "external" && b.mode !== "inside" && b.mode !== "external") {
        return a.targetPath === b.targetPath;
      }
      return false;
    };

    const updateExternalHoverHighlight = (targetKey: string | null) => {
      document.querySelectorAll("[data-np-drop-hover]").forEach((el) => {
        if (el.getAttribute("data-np-file-drop") !== targetKey) {
          el.removeAttribute("data-np-drop-hover");
        }
      });
      if (targetKey) {
        document
          .querySelectorAll(`[data-np-file-drop="${CSS.escape(targetKey)}"]`)
          .forEach((el) => el.setAttribute("data-np-drop-hover", "1"));
      }
    };

    const clearDrag = () => {
      pendingDragRef.current = null;
      draggingNodeRef.current = null;
      dropTargetRef.current = null;
      setDraggingNode(null);
      setDropTarget(null);
      updateExternalHoverHighlight(null);
      document.body.style.userSelect = "";
      if (autoExpandTimerRef.current) {
        clearTimeout(autoExpandTimerRef.current);
        autoExpandTimerRef.current = null;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (pending && !draggingNodeRef.current) {
        const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
        if (dist < 5) return;
        draggingNodeRef.current = {
          path: pending.node.path,
          name: pending.node.name,
          displayName: pending.node.displayName,
          isDir: pending.node.isDir,
        };
        document.body.style.userSelect = "none";
      }

      const active = draggingNodeRef.current;
      if (!active) return;

      setDraggingNode({
        ...active,
        x: e.clientX,
        y: e.clientY,
      });

      const hit = resolveDropTarget(e.clientX, e.clientY, active);
      if (!sameTarget(hit, dropTargetRef.current)) {
        dropTargetRef.current = hit;
        setDropTarget(hit);
        updateExternalHoverHighlight(hit && hit.mode === "external" ? hit.targetKey : null);
        if (autoExpandTimerRef.current) {
          clearTimeout(autoExpandTimerRef.current);
          autoExpandTimerRef.current = null;
        }
        if (hit && hit.mode === "inside") {
          const dirToOpen = hit.targetDir;
          autoExpandTimerRef.current = setTimeout(() => {
            setExpanded((prev) => (prev[dirToOpen] ? prev : { ...prev, [dirToOpen]: true }));
          }, 450);
        }
      }
    };

    const onPointerUp = () => {
      const active = draggingNodeRef.current;
      const hit = dropTargetRef.current;
      if (active) {
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 60);

        if (hit) {
          if (hit.mode === "external") {
            window.dispatchEvent(
              new CustomEvent("np-file-drop-target", {
                detail: {
                  targetKey: hit.targetKey,
                  paths: [active.path],
                  isDir: active.isDir,
                },
              })
            );
          } else {
          const srcParent = parentDirOf(active.path);
          if (hit.mode === "inside") {
            setExpanded((prev) => ({ ...prev, [hit.targetDir]: true }));
            onMoveEntryRef.current(active.path, hit.targetDir);
          } else {
            // Compute exact sibling order inside targetParent
            const siblings = findDirChildrenNames(
              orderedTreeRef.current,
              currentRootRef.current,
              hit.targetParent
            ).filter((n) => n !== active.name);

            const idx = siblings.indexOf(hit.targetName);
            if (idx >= 0) {
              const insertAt = hit.mode === "before" ? idx : idx + 1;
              siblings.splice(insertAt, 0, active.name);
            } else {
              siblings.push(active.name);
            }

            setTreeOrders((prev) => {
              const next = { ...prev, [hit.targetParent]: siblings };
              localStorage.setItem(TREE_ORDER_STORAGE_KEY, JSON.stringify(next));
              return next;
            });

            if (hit.targetParent !== srcParent) {
              setExpanded((prev) => ({ ...prev, [hit.targetParent]: true }));
              onMoveEntryRef.current(active.path, hit.targetParent);
            }
          }
          }
        }
      }
      clearDrag();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (draggingNodeRef.current || pendingDragRef.current)) {
        clearDrag();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", clearDrag);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", clearDrag);
      window.removeEventListener("keydown", onKeyDown);
      clearDrag();
    };
  }, []);

  const toggleExpand = (path: string) => {
    setExpanded((prev) => ({ ...prev, [path]: !(prev[path] ?? false) }));
  };

  const startCreate = (dir: string, kind: "file" | "folder") => {
    setExpanded((prev) => ({ ...prev, [dir]: true }));
    setCreatingIn({ dir, kind });
    setCreateInput("");
  };

  const commitCreate = async () => {
    if (!creatingIn) return;
    const raw = createInput.trim();
    if (!raw) {
      setCreatingIn(null);
      return;
    }
    if (creatingIn.kind === "file") {
      const finalName =
        mode === "vault" && !raw.includes(".") ? `${raw}.md` : raw;
      await onCreateNote(creatingIn.dir, finalName);
    } else {
      await onCreateFolder(creatingIn.dir, raw);
    }
    setCreatingIn(null);
    setCreateInput("");
  };

  const startRename = (node: TreeNode) => {
    setRenamingPath(node.path);
    setRenameInput(node.name);
  };

  const commitRename = async (oldPath: string) => {
    const val = renameInput.trim();
    setRenamingPath(null);
    if (!val) return;
    const parentDir = parentDirOf(oldPath);
    const oldName = oldPath.split(/[\\/]/).pop() || "";
    await onRenameEntry(oldPath, val);
    if (parentDir && oldName && oldName !== val) {
      setTreeOrders((prev) => {
        const list = prev[parentDir];
        if (!list) return prev;
        const nextList = list.map((n) => (n === oldName ? val : n));
        const next = { ...prev, [parentDir]: nextList };
        localStorage.setItem(TREE_ORDER_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
    }
  };

  const renderNodes = (nodes: TreeNode[], depth = 0, parentDir = currentRoot ?? "") => {
    return nodes.map((node) => {
      const isOpen = filterText.trim().length > 0 ? true : !!expanded[node.path];
      const isActive = activeFilePath === node.path;
      const isRenaming = renamingPath === node.path;
      const isInsideTarget =
        dropTarget?.mode === "inside" && dropTarget.targetDir === node.path;
      const isBeforeTarget =
        dropTarget?.mode === "before" && dropTarget.targetPath === node.path;
      const isAfterTarget =
        dropTarget?.mode === "after" && dropTarget.targetPath === node.path;
      const isBeingDragged = draggingNode?.path === node.path;

      return (
        <div
          key={node.path}
          data-drop-dir={node.isDir ? node.path : undefined}
          data-drop-name={node.isDir ? node.displayName : undefined}
          className={
            node.isDir && isInsideTarget
              ? "rounded-md ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]/50"
              : undefined
          }
        >
          <div
            data-node-path={node.path}
            data-node-parent={parentDir}
            data-node-name={node.name}
            data-node-display={node.displayName}
            data-node-isdir={node.isDir ? "1" : "0"}
            onPointerDown={(e) => {
              if (e.button !== 0 || isRenaming) return;
              const target = e.target as HTMLElement;
              if (target.closest("button, input")) return;
              pendingDragRef.current = {
                node,
                startX: e.clientX,
                startY: e.clientY,
              };
            }}
            onClick={() => {
              if (suppressNextClickRef.current || isRenaming) return;
              if (node.isDir) toggleExpand(node.path);
              else onOpenFile(node);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const menuW = 220;
              const menuH = 340;
              setNodeCtxMenu({
                node,
                x: Math.min(e.clientX, window.innerWidth - menuW - 8),
                y: Math.min(e.clientY, window.innerHeight - menuH - 8),
              });
            }}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`relative group flex items-center justify-between pr-1.5 py-1.5 rounded-md cursor-pointer text-[13px] transition-colors ${
              isBeingDragged
                ? "opacity-45 bg-[var(--bg-hover)]"
                : isInsideTarget
                ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                : isActive
                ? "bg-[var(--bg-active)] text-[var(--text-primary)] font-medium"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            {isBeforeTarget && (
              <div
                style={{ left: `${8 + depth * 14}px` }}
                className="pointer-events-none absolute right-1 -top-[1px] h-[2px] bg-[var(--accent)] rounded-full z-20"
              >
                <span className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full bg-[var(--accent)]" />
              </div>
            )}
            {isAfterTarget && (
              <div
                style={{ left: `${8 + depth * 14}px` }}
                className="pointer-events-none absolute right-1 -bottom-[1px] h-[2px] bg-[var(--accent)] rounded-full z-20"
              >
                <span className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full bg-[var(--accent)]" />
              </div>
            )}
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {node.isDir ? (
                <>
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  )}
                  {isOpen ? (
                    <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  )}
                </>
              ) : (
                <>
                  <span className="w-3.5 shrink-0" />
                  {getFileIcon(node)}
                </>
              )}

              {isRenaming ? (
                <input
                  autoFocus
                  value={renameInput}
                  onChange={(e) => setRenameInput(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename(node.path);
                    if (e.key === "Escape") setRenamingPath(null);
                  }}
                  onBlur={() => commitRename(node.path)}
                  className="flex-1 min-w-0 px-1 py-0.5 text-xs rounded bg-[var(--bg-surface)] border border-[var(--accent)] text-[var(--text-primary)] outline-none"
                />
              ) : (
                <span className="truncate">{node.displayName}</span>
              )}

              {!node.isDir && node.ext === "pdf" && (
                <span className="px-1 py-0.2 rounded text-[10px] font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--warning)] shrink-0">
                  PDF
                </span>
              )}
              {!node.isDir && (node.ext === "docx" || node.ext === "doc") && (
                <span className="px-1 py-0.2 rounded text-[10px] font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-blue-500 shrink-0">
                  DOC
                </span>
              )}
              {!node.isDir && (node.ext === "pptx" || node.ext === "ppt") && (
                <span className="px-1 py-0.2 rounded text-[10px] font-mono bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-orange-500 shrink-0">
                  PPT
                </span>
              )}
              {!node.isDir && node.ext === "npdraw" && (
                <span className="px-1 py-0.2 rounded text-[10px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-violet-500 shrink-0">
                  画板
                </span>
              )}
            </div>

            {!isRenaming && (
              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0 ml-1">
                {node.isDir && (
                  <>
                    <button
                      title={t.newNoteTip}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (mode === "vault") {
                          setExpanded((prev) => ({ ...prev, [node.path]: true }));
                          onQuickCreateNote(node.path);
                        } else {
                          startCreate(node.path, "file");
                        }
                      }}
                      className="p-0.5 rounded hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      title={t.newFolderTip}
                      onClick={(e) => {
                        e.stopPropagation();
                        startCreate(node.path, "folder");
                      }}
                      className="p-0.5 rounded hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <FolderPlus className="w-3 h-3" />
                    </button>
                  </>
                )}
                <button
                  title={t.renameTip}
                  onClick={(e) => {
                    e.stopPropagation();
                    startRename(node);
                  }}
                  className="p-0.5 rounded hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  title={t.deleteTip}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteEntry(node.path, node.isDir, node.displayName);
                  }}
                  className="p-0.5 rounded hover:bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

          {node.isDir && isOpen && (
            <div>
              {creatingIn?.dir === node.path && (
                <div
                  style={{ paddingLeft: `${22 + depth * 14}px` }}
                  className="pr-2 py-1 flex items-center gap-1"
                >
                  <input
                    autoFocus
                    value={createInput}
                    onChange={(e) => setCreateInput(e.target.value)}
                    placeholder={
                      creatingIn.kind === "file"
                        ? mode === "vault"
                          ? t.inputNoteTitle
                          : t.inputFileName
                        : t.inputFolderName
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitCreate();
                      if (e.key === "Escape") setCreatingIn(null);
                    }}
                    className="flex-1 min-w-0 px-2 py-1 text-xs rounded bg-[var(--bg-surface)] border border-[var(--accent)] text-[var(--text-primary)] outline-none"
                  />
                  <button
                    onClick={commitCreate}
                    className="p-1 text-[var(--success)] hover:bg-[var(--bg-hover)] rounded"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setCreatingIn(null)}
                    className="p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] rounded"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {node.children && renderNodes(node.children, depth + 1, node.path)}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <aside className="w-64 shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] flex flex-col select-none">
      {/* Top 3-mode segmented capsule */}
      <div className="p-2.5 border-b border-[var(--border-subtle)]">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)]">
          <button
            onClick={() => onModeChange("vault")}
            className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
              mode === "vault"
                ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{t.modeVault}</span>
          </button>
          <button
            onClick={() => onModeChange("code")}
            className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
              mode === "code"
                ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{t.modeCode}</span>
          </button>
          <button
            onClick={() => onModeChange("scratch")}
            className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-md text-xs font-medium transition-all cursor-pointer ${
              mode === "scratch"
                ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <StickyNote className="w-3.5 h-3.5" />
            <span>{t.modeScratch}</span>
          </button>
        </div>
      </div>

      {/* Mode 1: Local Hierarchical Vault */}
      {mode === "vault" && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 space-y-2 border-b border-[var(--border-subtle)]">
            {activeVault ? (
              <div ref={vaultMenuRef} className="relative">
                <button
                  onClick={() => setVaultDropdownOpen((v) => !v)}
                  className="w-full p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                      {activeVault.name}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5">
                    {activeVault.path}
                  </div>
                </button>

                {vaultDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-lg p-1.5 space-y-1 text-xs">
                    {vaults.map((v) => (
                      <div
                        key={v.path}
                        onClick={() => {
                          setVaultDropdownOpen(false);
                          onSelectVault(v);
                        }}
                        className={`flex items-center justify-between px-2 py-1.5 rounded-md cursor-pointer ${
                          v.path === activeVault.path
                            ? "bg-[var(--bg-active)] text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{v.name}</div>
                          <div className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                            {v.path}
                          </div>
                        </div>
                        {vaults.length > 1 && (
                          <button
                            title={t.removeVaultTip}
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveVaultRecord(v.path);
                            }}
                            className="p-1 text-[var(--text-muted)] hover:text-[var(--danger)]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="border-t border-[var(--border-subtle)] pt-1 mt-1">
                      <button
                        onClick={() => {
                          setVaultDropdownOpen(false);
                          onPickVaultFolder();
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-md text-[var(--accent)] hover:bg-[var(--bg-hover)] font-medium cursor-pointer"
                      >
                        {t.pickOtherVault}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {activeVault && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      value={filterText}
                      onChange={(e) => setFilterText(e.target.value)}
                      placeholder={t.filterTreePlaceholder}
                      className="w-full pl-7 pr-2 py-1 text-xs rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none text-[var(--text-primary)]"
                    />
                  </div>
                  <Tooltip label={t.newNoteTip}>
                    <button
                      onClick={() => onQuickCreateNote(activeVault.path)}
                      className="p-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip label={t.newFolderTip}>
                    <button
                      onClick={() => startCreate(activeVault.path, "folder")}
                      className="p-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                  <Tooltip label={t.refreshTip}>
                    <button
                      onClick={onRefreshVault}
                      className="p-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </Tooltip>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as SidebarTypeFilter)}
                    aria-label={isZh ? "按文件类型筛选" : "Filter by file type"}
                    className={`flex-1 px-2 py-1 text-[11px] rounded-md bg-[var(--bg-surface)] border outline-none cursor-pointer ${
                      typeFilter !== "all"
                        ? "border-[var(--accent)] text-[var(--accent)] font-medium"
                        : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <option value="all">{isZh ? "所有文件" : "All Files"}</option>
                    <option value="md">Markdown (.md)</option>
                    <option value="office">{isZh ? "Office 与 PDF" : "Office & PDF"}</option>
                    <option value="code">{isZh ? "代码与文本" : "Code & Text"}</option>
                    <option value="draw">{isZh ? "矢量画板 (.npdraw)" : "Whiteboard"}</option>
                  </select>
                  {typeFilter !== "all" && (
                    <button
                      onClick={() => setTypeFilter("all")}
                      title={isZh ? "重置筛选" : "Reset filter"}
                      className="px-1.5 py-1 text-[11px] rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Vault Tree or Empty Onboarding */}
          <div
            data-drop-dir={activeVault?.path}
            data-drop-name={activeVault?.name}
            className={`flex-1 overflow-y-auto p-2 space-y-0.5 transition-colors ${
              dropTarget?.mode === "inside" && dropTarget.targetDir === activeVault?.path
                ? "bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent)]"
                : ""
            }`}
          >
            {!activeVault ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-3">
                <div className="w-11 h-11 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent)]">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {t.vaultEmptyTitle}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    {t.vaultEmptyDesc}
                  </p>
                </div>
                <button
                  onClick={onPickVaultFolder}
                  className="px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium hover:opacity-90 transition cursor-pointer"
                >
                  {t.pickVaultBtn}
                </button>
              </div>
            ) : (
              <>
                {creatingIn?.dir === activeVault.path && (
                  <div className="px-2 py-1 flex items-center gap-1">
                    <input
                      autoFocus
                      value={createInput}
                      onChange={(e) => setCreateInput(e.target.value)}
                      placeholder={
                        creatingIn.kind === "file" ? t.inputNoteTitle : t.inputFolderName
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitCreate();
                        if (e.key === "Escape") setCreatingIn(null);
                      }}
                      className="flex-1 min-w-0 px-2 py-1 text-xs rounded bg-[var(--bg-surface)] border border-[var(--accent)] text-[var(--text-primary)] outline-none"
                    />
                    <button
                      onClick={commitCreate}
                      className="p-1 text-[var(--success)] hover:bg-[var(--bg-hover)] rounded"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setCreatingIn(null)}
                      className="p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] rounded"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {displayTree.length === 0 ? (
                  <div className="text-center py-8 px-3 text-xs text-[var(--text-muted)] space-y-2">
                    <p>{t.vaultNoNotes}</p>
                    <button
                      onClick={() => onQuickCreateNote(activeVault.path)}
                      className="text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      {t.createFirstNote}
                    </button>
                  </div>
                ) : (
                  renderNodes(displayTree)
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Mode 2: Code Explorer */}
      {mode === "code" && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 space-y-2 border-b border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-1">
              <button
                onClick={onPickCodeFolder}
                className="flex-1 px-2.5 py-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-xs font-medium text-[var(--text-primary)] truncate text-left cursor-pointer"
              >
                {codeRoot ? `📁 ${codeRoot.split(/[\\/]/).pop()}` : t.openCodeDirBtn}
              </button>
              {codeRoot && (
                <>
                  <button
                    title={t.newNoteTip}
                    onClick={() => startCreate(codeRoot, "file")}
                    className="p-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    title={t.refreshTip}
                    onClick={onRefreshCode}
                    className="p-1.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
            {codeRoot && (
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder={t.filterFilePlaceholder}
                    className="w-full pl-7 pr-2 py-1 text-xs rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none text-[var(--text-primary)]"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value as SidebarTypeFilter)}
                    aria-label={isZh ? "按文件类型筛选" : "Filter by file type"}
                    className={`flex-1 px-2 py-1 text-[11px] rounded-md bg-[var(--bg-surface)] border outline-none cursor-pointer ${
                      typeFilter !== "all"
                        ? "border-[var(--accent)] text-[var(--accent)] font-medium"
                        : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <option value="all">{isZh ? "所有文件" : "All Files"}</option>
                    <option value="code">{isZh ? "代码与文本" : "Code & Text"}</option>
                    <option value="md">Markdown (.md)</option>
                    <option value="office">{isZh ? "Office 与 PDF" : "Office & PDF"}</option>
                    <option value="draw">{isZh ? "矢量画板 (.npdraw)" : "Whiteboard"}</option>
                  </select>
                  {typeFilter !== "all" && (
                    <button
                      onClick={() => setTypeFilter("all")}
                      title={isZh ? "重置筛选" : "Reset filter"}
                      className="px-1.5 py-1 text-[11px] rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          <div
            data-drop-dir={codeRoot ?? undefined}
            data-drop-name={codeRoot ? codeRoot.split(/[\\/]/).pop() : undefined}
            className={`flex-1 overflow-y-auto p-2 space-y-0.5 transition-colors ${
              dropTarget?.mode === "inside" && dropTarget.targetDir === codeRoot
                ? "bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent)]"
                : ""
            }`}
          >
            {!codeRoot ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-3">
                <div className="w-11 h-11 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--accent)]">
                  <Code2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {t.codeEmptyTitle}
                  </div>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    {t.codeEmptyDesc}
                  </p>
                </div>
                <button
                  onClick={onPickCodeFolder}
                  className="px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium hover:opacity-90 transition cursor-pointer"
                >
                  {t.openCodeDirBtn}
                </button>
              </div>
            ) : (
              <>
                {creatingIn?.dir === codeRoot && (
                  <div className="px-2 py-1 flex items-center gap-1">
                    <input
                      autoFocus
                      value={createInput}
                      onChange={(e) => setCreateInput(e.target.value)}
                      placeholder={t.inputFileName}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitCreate();
                        if (e.key === "Escape") setCreatingIn(null);
                      }}
                      className="flex-1 min-w-0 px-2 py-1 text-xs rounded bg-[var(--bg-surface)] border border-[var(--accent)] text-[var(--text-primary)] outline-none"
                    />
                    <button onClick={commitCreate} className="p-1 text-[var(--success)]">
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {renderNodes(displayTree)}
              </>
            )}
          </div>
        </div>
      )}

      {/* Mode 3: Scratchpad */}
      {mode === "scratch" && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 border-b border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-medium text-[var(--text-muted)] truncate">
                {t.scratchHeader} ({scratchpads.length})
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <Tooltip label={batchMode ? "退出多选管理" : "多选批量清理"}>
                  <button
                    disabled={scratchpads.length === 0}
                    onClick={() => {
                      setBatchMode((v) => !v);
                      setSelectedScratchIds(new Set());
                    }}
                    className={`p-1 rounded-md border cursor-pointer disabled:opacity-40 ${
                      batchMode
                        ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]"
                        : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent)]"
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
                <Tooltip label="一键清空全部草稿">
                  <button
                    disabled={scratchpads.length === 0}
                    onClick={onClearAllScratch}
                    className="p-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--danger)] hover:border-[var(--danger)] cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
                <Tooltip label={t.newPlainText}>
                  <button
                    onClick={onCreateScratch}
                    className="p-1 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </div>
            </div>

            {/* Retention policy bar */}
            <div className="flex items-center justify-between gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span className="flex items-center gap-1 shrink-0">
                <Clock className="w-3 h-3" />
                <span>保留策略</span>
              </span>
              <select
                value={scratchRetention}
                onChange={(e) =>
                  onChangeScratchRetention(e.target.value as ScratchRetention)
                }
                className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)] cursor-pointer"
              >
                <option value="forever">永久本地保存</option>
                <option value="7d">自动清理 7 天前</option>
                <option value="30d">自动清理 30 天前</option>
              </select>
            </div>

            {/* Batch selection bar */}
            {batchMode && scratchpads.length > 0 && (
              <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[var(--border-subtle)] text-[11px]">
                <button
                  onClick={() => {
                    if (selectedScratchIds.size === scratchpads.length) {
                      setSelectedScratchIds(new Set());
                    } else {
                      setSelectedScratchIds(new Set(scratchpads.map((s) => s.id)));
                    }
                  }}
                  className="text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {selectedScratchIds.size === scratchpads.length ? "取消全选" : "全选"}
                </button>
                <button
                  disabled={selectedScratchIds.size === 0}
                  onClick={() => {
                    onBatchDeleteScratch([...selectedScratchIds]);
                    setSelectedScratchIds(new Set());
                    setBatchMode(false);
                  }}
                  className="px-2 py-0.5 rounded bg-[var(--danger)] text-white font-medium disabled:opacity-40 cursor-pointer"
                >
                  删除已选 ({selectedScratchIds.size})
                </button>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {scratchpads.length === 0 ? (
              <div className="text-center py-10 px-4 text-xs text-[var(--text-muted)] space-y-2">
                <p>{t.scratchEmptyDesc}</p>
                <button
                  onClick={onCreateScratch}
                  className="text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {t.createFirstPlainText}
                </button>
              </div>
            ) : (
              scratchpads.map((item) => {
                const isActive = activeScratchId === item.id;
                const isChecked = selectedScratchIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (batchMode) toggleScratchSelect(item.id);
                      else onOpenScratch(item);
                    }}
                    className={`p-2.5 rounded-lg border cursor-pointer transition-colors space-y-1.5 ${
                      batchMode && isChecked
                        ? "bg-[var(--accent-soft)] border-[var(--accent)]"
                        : isActive
                        ? "bg-[var(--bg-active)] border-[var(--accent)]"
                        : "bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        {batchMode && (
                          <span className="text-[var(--accent)] shrink-0">
                            {isChecked ? (
                              <CheckSquare className="w-3.5 h-3.5" />
                            ) : (
                              <Square className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            )}
                          </span>
                        )}
                        <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {item.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="px-1 py-0.2 rounded text-[10px] font-mono bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-muted)] uppercase">
                          {item.language || "txt"}
                        </span>
                        {!batchMode && (
                          <button
                            title={t.deleteDraftTip}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteScratch(item.id);
                            }}
                            className="text-[var(--text-muted)] hover:text-[var(--danger)] p-0.5"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] line-clamp-2 font-mono">
                      {item.content.trim() || t.blankDraftPreview}
                    </p>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {item.updatedAt}
                      </span>
                      {!batchMode && (
                        <button
                          title={t.archiveToVault}
                          onClick={(e) => {
                            e.stopPropagation();
                            onPromoteScratch(item);
                          }}
                          className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-[var(--accent)] hover:bg-[var(--bg-hover)] font-medium cursor-pointer"
                        >
                          <ArchiveRestore className="w-3 h-3" />
                          {t.archiveToVault}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
      {/* Sidebar File/Folder Right-Click Context Menu (with Direct Plugin Actions!) */}
      {nodeCtxMenu && (() => {
        const node = nodeCtxMenu.node;
        const pluginActs = getPluginContextActions
          ? getPluginContextActions(node.isDir ? "sidebar-dir" : "sidebar-file", node.ext)
          : [];
        return (
          <div
            ref={nodeMenuRef}
            style={{ left: nodeCtxMenu.x, top: nodeCtxMenu.y }}
            className="fixed z-50 w-56 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl py-1 text-xs select-none"
          >
            {node.isDir ? (
              <>
                <button
                  onClick={() => {
                    setNodeCtxMenu(null);
                    setExpanded((prev) => ({ ...prev, [node.path]: true }));
                    if (mode === "vault") {
                      onQuickCreateNote(node.path);
                    } else {
                      setCreatingIn({ dir: node.path, kind: "file" });
                      setCreateInput("");
                    }
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>{mode === "vault" ? (isZh ? "新建笔记" : "New Note") : (isZh ? "新建文件" : "New File")}</span>
                </button>
                <button
                  onClick={() => {
                    setNodeCtxMenu(null);
                    setExpanded((prev) => ({ ...prev, [node.path]: true }));
                    setCreatingIn({ dir: node.path, kind: "folder" });
                    setCreateInput("");
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>{isZh ? "新建子目录" : "New Folder"}</span>
                </button>
              </>
            ) : (
              <button
                onClick={() => {
                  setNodeCtxMenu(null);
                  onOpenFile(node);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>{isZh ? "打开文件" : "Open File"}</span>
              </button>
            )}

            <button
              onClick={() => {
                setNodeCtxMenu(null);
                setRenamingPath(node.path);
                setRenameInput(node.name);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>{isZh ? "重命名" : "Rename"}</span>
            </button>

            {onRevealInFolder && (
              <button
                onClick={() => {
                  setNodeCtxMenu(null);
                  onRevealInFolder(node.path);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>{t.ctxRevealInFolder}</span>
              </button>
            )}

            <button
              onClick={async () => {
                setNodeCtxMenu(null);
                await navigator.clipboard.writeText(node.path);
                onNotify?.(t.toastPathCopied);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>{t.ctxCopyPath}</span>
            </button>

            <button
              onClick={() => {
                setNodeCtxMenu(null);
                onDeleteEntry(node.path, node.isDir, node.displayName);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--danger)] flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isZh ? "删除" : "Delete"}</span>
            </button>

            {pluginActs.length > 0 && (
              <>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <div className="px-3 py-0.5 text-[10px] text-[var(--text-muted)]">
                  {isZh ? "插件功能" : "Plugins"}
                </div>
                {pluginActs.map((act) => (
                  <button
                    key={act.id}
                    onClick={() => {
                      setNodeCtxMenu(null);
                      act.onClick({
                        scope: node.isDir ? "sidebar-dir" : "sidebar-file",
                        path: node.path,
                        name: node.name,
                        ext: node.ext,
                        isDir: node.isDir,
                      });
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                  >
                    <PluginIcon icon={act.icon} className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{act.label}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        );
      })()}

      {/* Floating Pointer-Drag Ghost Pill */}
      {draggingNode && (
        <div
          style={{ left: draggingNode.x + 12, top: draggingNode.y + 12 }}
          className="fixed z-[9999] pointer-events-none flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--accent)] shadow-xl text-xs text-[var(--text-primary)]"
        >
          {draggingNode.isDir ? (
            <Folder className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          ) : (
            <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
          )}
          <span className="font-medium max-w-[160px] truncate">
            {draggingNode.displayName}
          </span>
          {dropTarget && (
            <span className="ml-1 px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-[10px] font-medium shrink-0">
              {dropTarget.mode === "external"
                ? `→ 放入「${dropTarget.targetDisplay}」`
                : dropTarget.mode === "inside"
                ? `→ 移入「${dropTarget.targetDisplay || "..."}」`
                : dropTarget.mode === "before"
                ? `↑ 移到「${dropTarget.targetDisplay}」上方`
                : `↓ 移到「${dropTarget.targetDisplay}」下方`}
            </span>
          )}
        </div>
      )}
    </aside>
  );
};
