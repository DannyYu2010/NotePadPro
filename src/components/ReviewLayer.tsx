import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MousePointer2,
  Highlighter,
  PenTool,
  Square,
  Circle,
  MoveUpRight,
  MapPin,
  Eraser,
  Undo2,
  Redo2,
  Eye,
  EyeOff,
  MessageSquareText,
  Download,
  Upload,
  Copy,
  Trash2,
  X,
  Check,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Sparkles,
  FileText,
} from "lucide-react";
import {
  pickFilesDialog,
  readTextFile,
  saveFileDialog,
  writeTextFile,
} from "../api/tauri";
import type {
  ReviewComment,
  ReviewDocument,
  ReviewStroke,
  ReviewStrokePoint,
  ReviewTag,
  ReviewTool,
} from "../types";

export interface PendingLineReview {
  lineStart: number;
  lineEnd: number;
  quote: string;
}

interface ReviewLayerProps {
  active: boolean;
  isZh: boolean;
  isTextBased: boolean;
  targetName: string;
  targetPath?: string;
  reviewDoc: ReviewDocument;
  fingerprintChanged: boolean;
  visible: boolean;
  activeCommentId: string | null;
  pendingLineReview: PendingLineReview | null;
  onClearPendingLineReview: () => void;
  onChangeDoc: (updater: (prev: ReviewDocument) => ReviewDocument) => void;
  onToggleVisible: () => void;
  onSelectComment: (id: string | null) => void;
  onJumpToLine?: (line: number) => void;
  onClearAll: () => void;
  onExit: () => void;
  onNotify: (msg: string) => void;
  children: React.ReactNode;
}

const PEN_COLORS = [
  { nameZh: "审阅红", nameEn: "Red", value: "#ef4444" },
  { nameZh: "醒目橙", nameEn: "Orange", value: "#f97316" },
  { nameZh: "高亮黄", nameEn: "Amber", value: "#eab308" },
  { nameZh: "批注蓝", nameEn: "Blue", value: "#2563eb" },
  { nameZh: "通过绿", nameEn: "Green", value: "#10b981" },
  { nameZh: "重点紫", nameEn: "Purple", value: "#8b5cf6" },
];

const TAG_CONFIG: Record<
  ReviewTag,
  { zh: string; en: string; color: string; bg: string; border: string }
> = {
  question: {
    zh: "质疑",
    en: "Question",
    color: "#dc2626",
    bg: "rgba(239, 68, 68, 0.12)",
    border: "rgba(239, 68, 68, 0.35)",
  },
  issue: {
    zh: "问题",
    en: "Issue",
    color: "#ea580c",
    bg: "rgba(249, 115, 22, 0.12)",
    border: "rgba(249, 115, 22, 0.35)",
  },
  suggestion: {
    zh: "建议",
    en: "Suggestion",
    color: "#2563eb",
    bg: "rgba(37, 99, 235, 0.12)",
    border: "rgba(37, 99, 235, 0.35)",
  },
  note: {
    zh: "批注",
    en: "Note",
    color: "#059669",
    bg: "rgba(16, 185, 129, 0.12)",
    border: "rgba(16, 185, 129, 0.35)",
  },
};

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildSmoothPath(points: ReviewStrokePoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.1).toFixed(1)} ${p.y.toFixed(1)}`;
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

function pointToSegDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestStroke(s: ReviewStroke, x: number, y: number, radius = 14): boolean {
  if (s.snappedShape) {
    const { kind, x1, y1, x2, y2 } = s.snappedShape;
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    if (kind === "arrow") {
      return pointToSegDist(x, y, x1, y1, x2, y2) <= radius + s.size;
    }
    if (kind === "rect") {
      const nearEdges =
        pointToSegDist(x, y, minX, minY, maxX, minY) <= radius ||
        pointToSegDist(x, y, maxX, minY, maxX, maxY) <= radius ||
        pointToSegDist(x, y, maxX, maxY, minX, maxY) <= radius ||
        pointToSegDist(x, y, minX, maxY, minX, minY) <= radius;
      return nearEdges;
    }
    if (kind === "ellipse") {
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const rx = Math.max(4, (maxX - minX) / 2);
      const ry = Math.max(4, (maxY - minY) / 2);
      const norm = ((x - cx) * (x - cx)) / (rx * rx) + ((y - cy) * (y - cy)) / (ry * ry);
      return Math.abs(Math.sqrt(norm) - 1) <= Math.max(0.18, radius / Math.min(rx, ry));
    }
  }
  for (let i = 0; i < s.points.length; i++) {
    const a = s.points[i];
    if (Math.hypot(x - a.x, y - a.y) <= radius + s.size) return true;
    if (i + 1 < s.points.length) {
      const b = s.points[i + 1];
      if (pointToSegDist(x, y, a.x, a.y, b.x, b.y) <= radius + s.size) return true;
    }
  }
  return false;
}

function findPrimaryScrollElement(root: HTMLElement | null): HTMLElement | null {
  if (!root) return null;
  const prioritySelectors = [
    ".cm-scroller",
    ".np-doc-canvas",
    ".np-xls-grid-wrap",
    ".np-ppt-stage",
    ".docx-canvas-scroll",
    ".pdf-scroll-container",
  ];
  for (const sel of prioritySelectors) {
    const el = root.querySelector<HTMLElement>(sel);
    if (el && el.offsetParent !== null) return el;
  }
  // Fallback: largest visible scrollable descendant
  let best: HTMLElement | null = null;
  let bestArea = 0;
  const all = root.querySelectorAll<HTMLElement>("div, main, section");
  for (const el of all) {
    if (el.offsetParent === null) continue;
    const style = window.getComputedStyle(el);
    const canScrollY =
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      el.scrollHeight > el.clientHeight + 4;
    const canScrollX =
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      el.scrollWidth > el.clientWidth + 4;
    if (canScrollY || canScrollX) {
      const area = el.clientWidth * el.clientHeight;
      if (area > bestArea) {
        bestArea = area;
        best = el;
      }
    }
  }
  return best;
}

function detectCurrentPageKey(root: HTMLElement | null): string {
  if (!root) return "doc";
  // PPT Studio active slide thumbnail
  const activePptThumb = root.querySelector<HTMLElement>(".np-ppt-thumb.active[data-idx]");
  if (activePptThumb?.dataset.idx) {
    return `slide:${Number(activePptThumb.dataset.idx) + 1}`;
  }
  // Built-in PPTX active slide badge (e.g., data-review-page)
  const explicit = root.querySelector<HTMLElement>("[data-review-page]");
  if (explicit?.dataset.reviewPage) {
    return explicit.dataset.reviewPage;
  }
  // Excel Studio active sheet tab
  const activeSheet = root.querySelector<HTMLElement>(".np-xls-sheet-tab.active");
  if (activeSheet?.textContent?.trim()) {
    return `sheet:${activeSheet.textContent.trim()}`;
  }
  return "doc";
}

function renderArrowHead(x1: number, y1: number, x2: number, y2: number, size: number): string {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, size * 3.8);
  const a1 = angle - Math.PI / 6.5;
  const a2 = angle + Math.PI / 6.5;
  const p1x = x2 - headLen * Math.cos(a1);
  const p1y = y2 - headLen * Math.sin(a1);
  const p2x = x2 - headLen * Math.cos(a2);
  const p2y = y2 - headLen * Math.sin(a2);
  return `${x2.toFixed(1)},${y2.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
}

export function buildMarkdownReviewReport(doc: ReviewDocument, isZh: boolean): string {
  const lines: string[] = [];
  const dt = new Date(doc.updatedAt || Date.now()).toLocaleString();
  const unresolved = doc.comments.filter((c) => !c.resolved).length;

  if (isZh) {
    lines.push(`# 文档审阅意见单：${doc.targetName}`);
    lines.push("");
    lines.push(`- **目标文件**：\`${doc.targetKey}\``);
    lines.push(`- **更新时间**：${dt}`);
    lines.push(
      `- **审阅统计**：共 ${doc.comments.length} 条批注（未解决 ${unresolved} 条） · ${doc.strokes.length} 处画布圈画`
    );
    lines.push("");
    if (doc.comments.length === 0) {
      lines.push("> 暂无文字批注（仅包含画布圈画标注）。");
    } else {
      lines.push("## 批注明细");
      lines.push("");
      doc.comments.forEach((c, idx) => {
        const tag = TAG_CONFIG[c.tag]?.zh || "批注";
        const status = c.resolved ? "✅ 已解决" : "🔴 待处理";
        const loc =
          c.anchorType === "line" && c.lineStart
            ? c.lineEnd && c.lineEnd > c.lineStart
              ? `第 ${c.lineStart}–${c.lineEnd} 行`
              : `第 ${c.lineStart} 行`
            : c.pageKey !== "doc"
            ? `${c.pageKey} 画布定位`
            : "画布定位";
        lines.push(`### #${idx + 1} [${tag}] ${loc}（${status}）`);
        if (c.quote) {
          lines.push("");
          lines.push("```");
          lines.push(c.quote);
          lines.push("```");
        }
        lines.push("");
        lines.push(c.text || "（无文字说明）");
        lines.push("");
      });
    }
  } else {
    lines.push(`# Document Review Report: ${doc.targetName}`);
    lines.push("");
    lines.push(`- **Target**: \`${doc.targetKey}\``);
    lines.push(`- **Updated**: ${dt}`);
    lines.push(
      `- **Summary**: ${doc.comments.length} comments (${unresolved} open) · ${doc.strokes.length} canvas annotations`
    );
    lines.push("");
    if (doc.comments.length === 0) {
      lines.push("> No text comments (canvas ink annotations only).");
    } else {
      lines.push("## Review Comments");
      lines.push("");
      doc.comments.forEach((c, idx) => {
        const tag = TAG_CONFIG[c.tag]?.en || "Note";
        const status = c.resolved ? "Resolved" : "Open";
        const loc =
          c.anchorType === "line" && c.lineStart
            ? c.lineEnd && c.lineEnd > c.lineStart
              ? `Lines ${c.lineStart}-${c.lineEnd}`
              : `Line ${c.lineStart}`
            : c.pageKey !== "doc"
            ? `${c.pageKey} Canvas Pin`
            : "Canvas Pin";
        lines.push(`### #${idx + 1} [${tag}] ${loc} (${status})`);
        if (c.quote) {
          lines.push("");
          lines.push("```");
          lines.push(c.quote);
          lines.push("```");
        }
        lines.push("");
        lines.push(c.text || "(No note text)");
        lines.push("");
      });
    }
  }
  return lines.join("\n");
}

export const ReviewLayer: React.FC<ReviewLayerProps> = ({
  active,
  isZh,
  isTextBased,
  targetName,
  targetPath,
  reviewDoc,
  fingerprintChanged,
  visible,
  activeCommentId,
  pendingLineReview,
  onClearPendingLineReview,
  onChangeDoc,
  onToggleVisible,
  onSelectComment,
  onJumpToLine,
  onClearAll,
  onExit,
  onNotify,
  children,
}) => {
  const docHostRef = useRef<HTMLDivElement | null>(null);
  const overlayWrapRef = useRef<HTMLDivElement | null>(null);
  const [tool, setTool] = useState<ReviewTool>("browse");
  const [color, setColor] = useState<string>("#ef4444");
  const [strokeSize, setStrokeSize] = useState<number>(3);
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [filterTag, setFilterTag] = useState<"all" | "open" | ReviewTag>("all");

  // Scroll & page synchronization with underlying workspace
  const [scrollOffset, setScrollOffset] = useState({ left: 0, top: 0 });
  const [pageKey, setPageKey] = useState<string>("doc");
  const scrollTargetRef = useRef<HTMLElement | null>(null);

  // Drawing in-progress stroke + local undo/redo stack for review edits
  const [draftStroke, setDraftStroke] = useState<ReviewStroke | null>(null);
  const drawingRef = useRef(false);
  const erasingRef = useRef(false);
  const [undoStack, setUndoStack] = useState<ReviewStroke[][]>([]);
  const [redoStack, setRedoStack] = useState<ReviewStroke[][]>([]);

  // Composer for creating or editing a comment (line-anchored or canvas pin)
  const [composer, setComposer] = useState<{
    mode: "create" | "edit";
    editId?: string;
    anchorType: "line" | "pin";
    lineStart?: number;
    lineEnd?: number;
    quote?: string;
    x?: number;
    y?: number;
    tag: ReviewTag;
    text: string;
    emphasize: boolean;
  } | null>(null);

  // Open composer whenever CodeEditor triggers a line-review action
  useEffect(() => {
    if (!active || !pendingLineReview) return;
    setComposer({
      mode: "create",
      anchorType: "line",
      lineStart: pendingLineReview.lineStart,
      lineEnd: pendingLineReview.lineEnd,
      quote: pendingLineReview.quote,
      tag: "question",
      text: "",
      emphasize: true,
    });
    setPanelOpen(true);
    onClearPendingLineReview();
  }, [active, pendingLineReview, onClearPendingLineReview]);

  // Reset transient state when leaving Review Mode
  useEffect(() => {
    if (!active) {
      setTool("browse");
      setDraftStroke(null);
      setComposer(null);
      setExportMenuOpen(false);
    }
  }, [active]);

  // Synchronize scroll offset and active pageKey with underlying document workspace
  useEffect(() => {
    if (!active) return;
    const root = docHostRef.current;
    if (!root) return;

    let rafId = 0;
    let boundEl: HTMLElement | null = null;

    const syncNow = () => {
      const target = findPrimaryScrollElement(root);
      if (target !== boundEl) {
        if (boundEl) boundEl.removeEventListener("scroll", onScroll);
        boundEl = target;
        scrollTargetRef.current = target;
        if (boundEl) boundEl.addEventListener("scroll", onScroll, { passive: true });
      }
      const left = boundEl ? boundEl.scrollLeft : 0;
      const top = boundEl ? boundEl.scrollTop : 0;
      setScrollOffset((prev) =>
        prev.left === left && prev.top === top ? prev : { left, top }
      );
      const nextPage = detectCurrentPageKey(root);
      setPageKey((prev) => (prev === nextPage ? prev : nextPage));
    };

    const onScroll = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (!boundEl) return;
        setScrollOffset({ left: boundEl.scrollLeft, top: boundEl.scrollTop });
      });
    };

    syncNow();
    const timer = setInterval(syncNow, 350);
    const mo = new MutationObserver(() => syncNow());
    mo.observe(root, { subtree: true, attributes: true, attributeFilter: ["class", "data-review-page"] });

    return () => {
      clearInterval(timer);
      mo.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      if (boundEl) boundEl.removeEventListener("scroll", onScroll);
    };
  }, [active]);

  // Capture-phase read-only shield for non-CM6 workspaces (Word/PPT/Excel/PDF)
  useEffect(() => {
    if (!active) return;
    const host = docHostRef.current;
    if (!host) return;

    const blockEdit = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Allow find/search inputs inside CodeMirror search panel
      if (target.closest(".cm-panels")) return;
      if (
        target.isContentEditable ||
        target.tagName === "TEXTAREA" ||
        (target.tagName === "INPUT" &&
          (target as HTMLInputElement).type !== "checkbox" &&
          (target as HTMLInputElement).type !== "radio")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const blockMutatingKeys = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest(".cm-panels")) return;
      const isEditable =
        target.isContentEditable ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "INPUT";
      if (!isEditable) return;
      const mod = e.metaKey || e.ctrlKey;
      // Allow copy, select-all, find, navigation arrows
      if (mod && ["c", "a", "f"].includes(e.key.toLowerCase())) return;
      if (
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "PageUp",
          "PageDown",
          "Home",
          "End",
          "Escape",
          "Shift",
          "Control",
          "Meta",
          "Alt",
        ].includes(e.key)
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };

    host.addEventListener("beforeinput", blockEdit, true);
    host.addEventListener("paste", blockEdit, true);
    host.addEventListener("cut", blockEdit, true);
    host.addEventListener("keydown", blockMutatingKeys, true);
    return () => {
      host.removeEventListener("beforeinput", blockEdit, true);
      host.removeEventListener("paste", blockEdit, true);
      host.removeEventListener("cut", blockEdit, true);
      host.removeEventListener("keydown", blockMutatingKeys, true);
    };
  }, [active]);

  // Keyboard shortcuts inside Review Mode: Esc -> browse, Cmd/Ctrl+Z -> undo stroke
  const handleUndoStroke = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const prevStrokes = stack[stack.length - 1];
      setRedoStack((r) => [...r.slice(-29), reviewDoc.strokes]);
      onChangeDoc((doc) => ({ ...doc, strokes: prevStrokes, updatedAt: Date.now() }));
      return stack.slice(0, -1);
    });
  }, [reviewDoc.strokes, onChangeDoc]);

  const handleRedoStroke = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const nextStrokes = stack[stack.length - 1];
      setUndoStack((u) => [...u.slice(-29), reviewDoc.strokes]);
      onChangeDoc((doc) => ({ ...doc, strokes: nextStrokes, updatedAt: Date.now() }));
      return stack.slice(0, -1);
    });
  }, [reviewDoc.strokes, onChangeDoc]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typingInReviewUI =
        target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT") && !docHostRef.current?.contains(target);
      if (e.key === "Escape") {
        if (composer) {
          setComposer(null);
        } else if (exportMenuOpen) {
          setExportMenuOpen(false);
        } else if (tool !== "browse") {
          setTool("browse");
        }
        return;
      }
      if (typingInReviewUI) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedoStroke();
        else handleUndoStroke();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, composer, exportMenuOpen, tool, handleUndoStroke, handleRedoStroke]);

  const pushStrokeHistory = useCallback((current: ReviewStroke[]) => {
    setUndoStack((u) => [...u.slice(-29), current]);
    setRedoStack([]);
  }, []);

  const toDocCoords = (e: React.PointerEvent<SVGSVGElement>): { x: number; y: number } => {
    const rect = overlayWrapRef.current?.getBoundingClientRect();
    const vx = rect ? e.clientX - rect.left : e.clientX;
    const vy = rect ? e.clientY - rect.top : e.clientY;
    return {
      x: vx + scrollOffset.left,
      y: vy + scrollOffset.top,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || tool === "browse" || tool === "line-highlight") return;
    e.preventDefault();
    e.stopPropagation();
    const pt = toDocCoords(e);

    if (tool === "pin") {
      setComposer({
        mode: "create",
        anchorType: "pin",
        x: Math.round(pt.x),
        y: Math.round(pt.y),
        tag: "question",
        text: "",
        emphasize: false,
      });
      setPanelOpen(true);
      return;
    }

    if (tool === "eraser") {
      erasingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      const hit = reviewDoc.strokes.find(
        (s) => s.pageKey === pageKey && hitTestStroke(s, pt.x, pt.y)
      );
      if (hit) {
        pushStrokeHistory(reviewDoc.strokes);
        onChangeDoc((doc) => ({
          ...doc,
          strokes: doc.strokes.filter((s) => s.id !== hit.id),
          updatedAt: Date.now(),
        }));
      }
      return;
    }

    drawingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const isShape = tool === "rect" || tool === "ellipse" || tool === "arrow";
    const isHi = tool === "highlighter";
    const nextStroke: ReviewStroke = {
      id: uid("rs"),
      pageKey,
      brush: tool,
      color,
      size: isHi ? Math.max(14, strokeSize * 5) : strokeSize,
      opacity: isHi ? 0.34 : 0.94,
      points: [{ x: pt.x, y: pt.y, p: e.pressure || 0.7 }],
      snappedShape: isShape
        ? { kind: tool, x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y }
        : undefined,
    };
    setDraftStroke(nextStroke);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = toDocCoords(e);
    if (erasingRef.current && tool === "eraser") {
      const hit = reviewDoc.strokes.find(
        (s) => s.pageKey === pageKey && hitTestStroke(s, pt.x, pt.y)
      );
      if (hit) {
        pushStrokeHistory(reviewDoc.strokes);
        onChangeDoc((doc) => ({
          ...doc,
          strokes: doc.strokes.filter((s) => s.id !== hit.id),
          updatedAt: Date.now(),
        }));
      }
      return;
    }
    if (!drawingRef.current || !draftStroke) return;
    if (draftStroke.snappedShape) {
      setDraftStroke((prev) =>
        prev && prev.snappedShape
          ? {
              ...prev,
              snappedShape: { ...prev.snappedShape, x2: pt.x, y2: pt.y },
            }
          : prev
      );
    } else {
      setDraftStroke((prev) => {
        if (!prev) return prev;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 1.8) return prev;
        return {
          ...prev,
          points: [...prev.points, { x: pt.x, y: pt.y, p: e.pressure || 0.7 }],
        };
      });
    }
  };

  const handlePointerUp = () => {
    if (erasingRef.current) {
      erasingRef.current = false;
      return;
    }
    if (!drawingRef.current || !draftStroke) return;
    drawingRef.current = false;
    const finished = draftStroke;
    setDraftStroke(null);

    const validShape =
      finished.snappedShape &&
      Math.hypot(
        finished.snappedShape.x2 - finished.snappedShape.x1,
        finished.snappedShape.y2 - finished.snappedShape.y1
      ) >= 6;
    const validInk = !finished.snappedShape && finished.points.length >= 2;
    if (!validShape && !validInk) return;

    const currentWidth = overlayWrapRef.current?.clientWidth || undefined;
    pushStrokeHistory(reviewDoc.strokes);
    onChangeDoc((doc) => ({
      ...doc,
      refWidth: doc.refWidth ?? currentWidth,
      strokes: [...doc.strokes, finished],
      updatedAt: Date.now(),
    }));
  };

  // Forward wheel scroll seamlessly to the underlying document even while drawing tools are active
  const handleOverlayWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const target = scrollTargetRef.current || findPrimaryScrollElement(docHostRef.current);
    if (!target) return;
    target.scrollTop += e.deltaY;
    target.scrollLeft += e.deltaX;
  };

  const handleSaveComposer = () => {
    if (!composer) return;
    const text = composer.text.trim();
    const now = Date.now();
    if (composer.mode === "edit" && composer.editId) {
      const editId = composer.editId;
      onChangeDoc((doc) => ({
        ...doc,
        comments: doc.comments.map((c) =>
          c.id === editId
            ? { ...c, tag: composer.tag, text, emphasize: composer.emphasize, updatedAt: now }
            : c
        ),
        updatedAt: now,
      }));
      onSelectComment(editId);
    } else {
      const newComment: ReviewComment = {
        id: uid("rc"),
        pageKey,
        anchorType: composer.anchorType,
        lineStart: composer.lineStart,
        lineEnd: composer.lineEnd,
        quote: composer.quote,
        emphasize: composer.emphasize,
        x: composer.x,
        y: composer.y,
        tag: composer.tag,
        text: text || (isZh ? "重点关注此处" : "Marked for review"),
        resolved: false,
        createdAt: now,
        updatedAt: now,
      };
      onChangeDoc((doc) => ({
        ...doc,
        comments: [...doc.comments, newComment],
        updatedAt: now,
      }));
      onSelectComment(newComment.id);
    }
    setComposer(null);
  };

  const handleJumpComment = (c: ReviewComment) => {
    onSelectComment(c.id);
    if (c.anchorType === "line" && c.lineStart && onJumpToLine) {
      onJumpToLine(c.lineStart);
      return;
    }
    if (c.anchorType === "pin" && typeof c.y === "number") {
      const target = scrollTargetRef.current || findPrimaryScrollElement(docHostRef.current);
      if (target) {
        target.scrollTo({
          top: Math.max(0, c.y - 140),
          left: Math.max(0, (c.x ?? 0) - 200),
          behavior: "smooth",
        });
      }
    }
  };

  const handleCopyMarkdownReport = async () => {
    setExportMenuOpen(false);
    const md = buildMarkdownReviewReport(reviewDoc, isZh);
    try {
      await navigator.clipboard.writeText(md);
      onNotify(isZh ? "已复制 Markdown 审阅意见单到剪贴板" : "Copied Markdown review report");
    } catch {
      onNotify(isZh ? "复制失败，请使用导出文件" : "Clipboard copy failed");
    }
  };

  const handleExportMarkdownReport = async () => {
    setExportMenuOpen(false);
    const md = buildMarkdownReviewReport(reviewDoc, isZh);
    const defaultName = `${targetName.replace(/\.[^.]+$/, "")}-review.md`;
    const savePath = await saveFileDialog(
      isZh ? "导出审阅意见单 (Markdown)" : "Export Review Report (Markdown)",
      targetPath ? targetPath.replace(/[^/\\]+$/, defaultName) : defaultName,
      ["md"]
    );
    if (!savePath) return;
    await writeTextFile(savePath, md, "UTF-8", "LF");
    onNotify(isZh ? "已导出 Markdown 审阅意见单" : "Exported Markdown review report");
  };

  const handleExportPackage = async () => {
    setExportMenuOpen(false);
    const defaultName = `${targetName}.npreview`;
    const savePath = await saveFileDialog(
      isZh ? "导出审阅画布包 (.npreview)" : "Export Review Package (.npreview)",
      targetPath ? `${targetPath}.npreview` : defaultName,
      ["npreview", "json"]
    );
    if (!savePath) return;
    await writeTextFile(savePath, JSON.stringify(reviewDoc, null, 2), "UTF-8", "LF");
    onNotify(isZh ? "已导出 .npreview 审阅包，可直接发给同事导入查看" : "Exported .npreview package");
  };

  const handleImportPackage = async () => {
    setExportMenuOpen(false);
    const picked = await pickFilesDialog(
      isZh ? "导入同事的审阅包 (.npreview)" : "Import Review Package (.npreview)",
      ["npreview", "json"],
      false
    );
    if (!picked?.length) return;
    try {
      const res = await readTextFile(picked[0]);
      const parsed = JSON.parse(res.content) as Partial<ReviewDocument>;
      if (!Array.isArray(parsed.strokes) && !Array.isArray(parsed.comments)) {
        throw new Error(isZh ? "不是有效的审阅包文件" : "Invalid review package");
      }
      const importedStrokes = Array.isArray(parsed.strokes) ? parsed.strokes : [];
      const importedComments = Array.isArray(parsed.comments) ? parsed.comments : [];
      onChangeDoc((doc) => {
        const existingStrokeIds = new Set(doc.strokes.map((s) => s.id));
        const existingCommentIds = new Set(doc.comments.map((c) => c.id));
        return {
          ...doc,
          strokes: [
            ...doc.strokes,
            ...importedStrokes.filter((s) => !existingStrokeIds.has(s.id)),
          ],
          comments: [
            ...doc.comments,
            ...importedComments.filter((c) => !existingCommentIds.has(c.id)),
          ],
          updatedAt: Date.now(),
        };
      });
      onNotify(
        isZh
          ? `已导入审阅包（+${importedComments.length} 条批注，+${importedStrokes.length} 处圈画）`
          : `Imported review (+${importedComments.length} comments, +${importedStrokes.length} annotations)`
      );
    } catch (err) {
      onNotify(`${isZh ? "导入失败" : "Import failed"}: ${err}`);
    }
  };

  const currentPageStrokes = useMemo(
    () => reviewDoc.strokes.filter((s) => s.pageKey === pageKey),
    [reviewDoc.strokes, pageKey]
  );

  const currentPagePins = useMemo(
    () =>
      reviewDoc.comments
        .map((c, idx) => ({ comment: c, num: idx + 1 }))
        .filter((item) => item.comment.anchorType === "pin" && item.comment.pageKey === pageKey),
    [reviewDoc.comments, pageKey]
  );

  const filteredComments = useMemo(() => {
    return reviewDoc.comments
      .map((c, idx) => ({ comment: c, num: idx + 1 }))
      .filter(({ comment }) => {
        if (filterTag === "all") return true;
        if (filterTag === "open") return !comment.resolved;
        return comment.tag === filterTag;
      });
  }, [reviewDoc.comments, filterTag]);

  const unresolvedCount = useMemo(
    () => reviewDoc.comments.filter((c) => !c.resolved).length,
    [reviewDoc.comments]
  );

  const widthDrifted =
    active &&
    reviewDoc.strokes.length > 0 &&
    typeof reviewDoc.refWidth === "number" &&
    overlayWrapRef.current &&
    Math.abs(overlayWrapRef.current.clientWidth - reviewDoc.refWidth) > 120;

  if (!active) {
    return <div className="h-full w-full min-h-0">{children}</div>;
  }

  const isDrawingTool = tool !== "browse" && tool !== "line-highlight";
  const svgCursor =
    tool === "eraser"
      ? "cell"
      : tool === "pin"
      ? "copy"
      : isDrawingTool
      ? "crosshair"
      : "default";

  return (
    <div className="h-full w-full flex flex-col min-h-0 bg-[var(--bg-app)]">
      {/* Top Review Mode Toolbar */}
      <div className="shrink-0 min-h-10 px-2.5 py-1.5 bg-rose-50/90 dark:bg-rose-950/35 border-b border-rose-200 dark:border-rose-900/60 flex items-center justify-between gap-2 flex-wrap select-none z-20">
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Read-Only Lock Pill */}
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-semibold shadow-xs">
            <Lock className="w-3 h-3" />
            <span>{isZh ? "审阅模式 · 原文只读" : "Review · Read-Only"}</span>
          </span>

          <div className="h-4 w-px bg-rose-200 dark:bg-rose-800 mx-0.5" />

          {/* Browse / Select */}
          <button
            onClick={() => setTool("browse")}
            title={isZh ? "浏览 / 选中文字 (Esc)" : "Browse & Select (Esc)"}
            className={`px-2 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer transition-colors ${
              tool === "browse"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            <span>{isZh ? "浏览" : "Browse"}</span>
          </button>

          {/* Line Bold Highlight + Comment (for Code / Markdown) */}
          {isTextBased && (
            <button
              onClick={() => {
                setTool("browse");
                window.dispatchEvent(new CustomEvent("np-review-add-current-line"));
              }}
              title={
                isZh
                  ? "对当前行或选中行加粗高亮并写批注（不改原文件）"
                  : "Bold-highlight current/selected lines and add comment"
              }
              className="px-2 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-medium"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isZh ? "加粗圈行+批注" : "Bold Line + Note"}</span>
            </button>
          )}

          {/* Freehand Pen */}
          <button
            onClick={() => setTool("pen")}
            title={isZh ? "红笔自由圈画" : "Freehand Pen"}
            className={`p-1.5 rounded-md cursor-pointer ${
              tool === "pen"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
          </button>

          {/* Highlighter */}
          <button
            onClick={() => setTool("highlighter")}
            title={isZh ? "荧光笔高亮涂抹" : "Highlighter"}
            className={`p-1.5 rounded-md cursor-pointer ${
              tool === "highlighter"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <Highlighter className="w-3.5 h-3.5" />
          </button>

          {/* Shapes: Rect / Ellipse / Arrow */}
          <button
            onClick={() => setTool("rect")}
            title={isZh ? "方框框选" : "Rectangle"}
            className={`p-1.5 rounded-md cursor-pointer ${
              tool === "rect"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setTool("ellipse")}
            title={isZh ? "椭圆圈出" : "Ellipse / Circle"}
            className={`p-1.5 rounded-md cursor-pointer ${
              tool === "ellipse"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <Circle className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setTool("arrow")}
            title={isZh ? "指示箭头" : "Arrow"}
            className={`p-1.5 rounded-md cursor-pointer ${
              tool === "arrow"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <MoveUpRight className="w-3.5 h-3.5" />
          </button>

          {/* Pin Comment */}
          <button
            onClick={() => setTool("pin")}
            title={isZh ? "在任意位置插批注针" : "Drop Comment Pin Anywhere"}
            className={`px-2 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer ${
              tool === "pin"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>{isZh ? "批注针" : "Pin"}</span>
          </button>

          {/* Eraser */}
          <button
            onClick={() => setTool("eraser")}
            title={isZh ? "擦除圈画" : "Eraser"}
            className={`p-1.5 rounded-md cursor-pointer ${
              tool === "eraser"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40"
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-rose-200 dark:bg-rose-800 mx-0.5" />

          {/* Color Palette */}
          <div className="flex items-center gap-1">
            {PEN_COLORS.map((c) => (
              <button
                key={c.value}
                onClick={() => setColor(c.value)}
                title={isZh ? c.nameZh : c.nameEn}
                className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                  color === c.value ? "ring-2 ring-offset-1 ring-rose-500 scale-110" : "opacity-80 hover:opacity-100"
                }`}
                style={{ background: c.value }}
              />
            ))}
          </div>

          {/* Stroke Width */}
          <div className="flex items-center gap-0.5 bg-[var(--bg-surface)] rounded-md border border-[var(--border-subtle)] p-0.5 ml-0.5">
            {[
              { label: "S", val: 2 },
              { label: "M", val: 3.5 },
              { label: "L", val: 6 },
            ].map((w) => (
              <button
                key={w.label}
                onClick={() => setStrokeSize(w.val)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  strokeSize === w.val
                    ? "bg-rose-600 text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          {/* Undo / Redo */}
          <button
            onClick={handleUndoStroke}
            disabled={undoStack.length === 0}
            title={isZh ? "撤销圈画 (⌘Z)" : "Undo Stroke"}
            className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40 disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={handleRedoStroke}
            disabled={redoStack.length === 0}
            title={isZh ? "重做圈画 (⌘⇧Z)" : "Redo Stroke"}
            className="p-1 rounded-md text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40 disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right Review Actions */}
        <div className="flex items-center gap-1.5 relative">
          {fingerprintChanged && (
            <span
              title={
                isZh
                  ? "原文件在外部或之前被修改过，旧圈画/批注位置可能略有偏移"
                  : "Original file changed since review was saved; positions may shift slightly"
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px]"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{isZh ? "原文已更新" : "File Changed"}</span>
            </span>
          )}
          {widthDrifted && (
            <span
              title={
                isZh
                  ? "当前窗口宽度与绘制圈画时差异较大，自由圈画位置可能轻微偏移"
                  : "Window width changed significantly since strokes were drawn"
              }
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px]"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{isZh ? "宽度变化" : "Width Shift"}</span>
            </span>
          )}

          {/* Show / Hide Layer */}
          <button
            onClick={onToggleVisible}
            title={visible ? (isZh ? "暂时隐藏审阅层" : "Hide Review Layer") : (isZh ? "显示审阅层" : "Show Review Layer")}
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-rose-100 dark:hover:bg-rose-900/40 cursor-pointer"
          >
            {visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          </button>

          {/* Toggle Review List Panel */}
          <button
            onClick={() => setPanelOpen((v) => !v)}
            className={`px-2 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer border ${
              panelOpen
                ? "bg-rose-600/10 border-rose-500/40 text-rose-700 dark:text-rose-300 font-medium"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span>
              {isZh ? "批注" : "Notes"} ({reviewDoc.comments.length})
            </span>
          </button>

          {/* Export / Import Menu */}
          <div className="relative">
            <button
              onClick={() => setExportMenuOpen((v) => !v)}
              className="px-2 py-1 rounded-md text-xs flex items-center gap-1 cursor-pointer border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-rose-400"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isZh ? "导出/分享" : "Export"}</span>
            </button>
            {exportMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-56 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl py-1 text-xs z-50">
                <button
                  onClick={handleCopyMarkdownReport}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>{isZh ? "复制 Markdown 审阅意见单" : "Copy Markdown Report"}</span>
                </button>
                <button
                  onClick={handleExportMarkdownReport}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>{isZh ? "导出 Markdown 审阅报告" : "Save Markdown Report"}</span>
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <button
                  onClick={handleExportPackage}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{isZh ? "导出 .npreview 审阅包" : "Export .npreview Package"}</span>
                </button>
                <button
                  onClick={handleImportPackage}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  <span>{isZh ? "导入同事的 .npreview 包" : "Import .npreview Package"}</span>
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <button
                  onClick={() => {
                    setExportMenuOpen(false);
                    if (
                      reviewDoc.strokes.length === 0 &&
                      reviewDoc.comments.length === 0
                    ) {
                      return;
                    }
                    if (
                      window.confirm(
                        isZh
                          ? "确定清空当前文档的全部审阅圈画与批注吗？（原文件不受任何影响）"
                          : "Clear all review strokes and comments for this document?"
                      )
                    ) {
                      setUndoStack([]);
                      setRedoStack([]);
                      onClearAll();
                    }
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-rose-500/10 text-rose-600 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isZh ? "清空当前文档审阅" : "Clear All Review Notes"}</span>
                </button>
              </div>
            )}
          </div>

          {/* Exit Review Mode */}
          <button
            onClick={onExit}
            className="px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>{isZh ? "退出审阅" : "Exit"}</span>
          </button>
        </div>
      </div>

      {/* Main Content Area: Document + Scroll-Synced Overlay + Collapsible Review Panel */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Left / Main Document Viewport + Transparent Review Canvas */}
        <div
          ref={overlayWrapRef}
          className="flex-1 min-w-0 min-h-0 relative overflow-hidden"
        >
          {/* Underlying Original Document (Read-Only Locked) */}
          <div ref={docHostRef} className="h-full w-full min-h-0">
            {children}
          </div>

          {/* Scroll-Synced Transparent Vector Ink & Pin Layer */}
          {visible && (
            <svg
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleOverlayWheel}
              style={{
                cursor: svgCursor,
                pointerEvents: isDrawingTool ? "auto" : "none",
              }}
              className="absolute inset-0 w-full h-full z-10 select-none touch-none"
            >
              <g transform={`translate(${-scrollOffset.left}, ${-scrollOffset.top})`}>
                {[...currentPageStrokes, ...(draftStroke ? [draftStroke] : [])].map((s) => {
                  if (s.snappedShape) {
                    const { kind, x1, y1, x2, y2 } = s.snappedShape;
                    const minX = Math.min(x1, x2);
                    const minY = Math.min(y1, y2);
                    const w = Math.abs(x2 - x1);
                    const h = Math.abs(y2 - y1);
                    if (kind === "rect") {
                      return (
                        <rect
                          key={s.id}
                          x={minX}
                          y={minY}
                          width={w}
                          height={h}
                          rx={5}
                          fill="none"
                          stroke={s.color}
                          strokeWidth={s.size}
                          strokeOpacity={s.opacity}
                        />
                      );
                    }
                    if (kind === "ellipse") {
                      return (
                        <ellipse
                          key={s.id}
                          cx={minX + w / 2}
                          cy={minY + h / 2}
                          rx={w / 2}
                          ry={h / 2}
                          fill="none"
                          stroke={s.color}
                          strokeWidth={s.size}
                          strokeOpacity={s.opacity}
                        />
                      );
                    }
                    if (kind === "arrow") {
                      return (
                        <g key={s.id} opacity={s.opacity}>
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={s.color}
                            strokeWidth={s.size}
                            strokeLinecap="round"
                          />
                          <polygon
                            points={renderArrowHead(x1, y1, x2, y2, s.size)}
                            fill={s.color}
                          />
                        </g>
                      );
                    }
                  }
                  return (
                    <path
                      key={s.id}
                      d={buildSmoothPath(s.points)}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={s.size}
                      strokeOpacity={s.opacity}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
              </g>
            </svg>
          )}

          {/* Scroll-Synced Pin Markers Layer */}
          {visible && currentPagePins.length > 0 && (
            <div className="absolute inset-0 pointer-events-none z-15 overflow-hidden">
              <div
                style={{
                  transform: `translate3d(${-scrollOffset.left}px, ${-scrollOffset.top}px, 0)`,
                }}
                className="relative w-full h-full"
              >
                {currentPagePins.map(({ comment, num }) => {
                  const meta = TAG_CONFIG[comment.tag] || TAG_CONFIG.note;
                  const isAct = comment.id === activeCommentId;
                  return (
                    <button
                      key={comment.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectComment(comment.id);
                        setPanelOpen(true);
                      }}
                      style={{
                        left: comment.x ?? 40,
                        top: comment.y ?? 40,
                        background: comment.resolved ? "#64748b" : meta.color,
                      }}
                      title={`#${num} ${isZh ? meta.zh : meta.en}: ${comment.text}`}
                      className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 min-w-[24px] h-6 px-1.5 rounded-full text-white text-[11px] font-bold shadow-lg border-2 border-white flex items-center justify-center cursor-pointer transition-transform ${
                        isAct ? "scale-125 ring-4 ring-rose-400/40" : "hover:scale-110"
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Floating Comment Composer Dialog */}
          {composer && (
            <div className="absolute right-4 top-4 z-30 w-80 max-w-[92%] rounded-xl bg-[var(--bg-surface)] border border-rose-300 dark:border-rose-800 shadow-2xl p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                <span>
                  {composer.mode === "edit"
                    ? isZh
                      ? "编辑审阅批注"
                      : "Edit Review Note"
                    : composer.anchorType === "line"
                    ? isZh
                      ? `第 ${composer.lineStart}${
                          composer.lineEnd && composer.lineEnd > (composer.lineStart ?? 0)
                            ? `–${composer.lineEnd}`
                            : ""
                        } 行审阅批注`
                      : `Review Lines ${composer.lineStart}${
                          composer.lineEnd && composer.lineEnd > (composer.lineStart ?? 0)
                            ? `-${composer.lineEnd}`
                            : ""
                        }`
                    : isZh
                    ? "添加画布批注针"
                    : "Add Canvas Pin Note"}
                </span>
                <button
                  onClick={() => setComposer(null)}
                  className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {composer.quote && (
                <pre className="text-[11px] font-mono px-2 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-secondary)] max-h-20 overflow-auto whitespace-pre-wrap break-all">
                  {composer.quote}
                </pre>
              )}

              {/* Tag Selector */}
              <div className="flex items-center gap-1 flex-wrap">
                {(Object.keys(TAG_CONFIG) as ReviewTag[]).map((tk) => {
                  const cfg = TAG_CONFIG[tk];
                  const selected = composer.tag === tk;
                  return (
                    <button
                      key={tk}
                      onClick={() => setComposer((c) => (c ? { ...c, tag: tk } : c))}
                      style={
                        selected
                          ? { background: cfg.color, color: "#fff", borderColor: cfg.color }
                          : { background: cfg.bg, color: cfg.color, borderColor: cfg.border }
                      }
                      className="px-2 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer"
                    >
                      {isZh ? cfg.zh : cfg.en}
                    </button>
                  );
                })}
              </div>

              {composer.anchorType === "line" && (
                <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={composer.emphasize}
                    onChange={(e) =>
                      setComposer((c) => (c ? { ...c, emphasize: e.target.checked } : c))
                    }
                    className="accent-rose-600"
                  />
                  <span>
                    {isZh
                      ? "加粗并圈出高亮该行（仅视觉显示，不改原文件）"
                      : "Bold & highlight line visually (non-destructive)"}
                  </span>
                </label>
              )}

              <textarea
                autoFocus
                rows={3}
                value={composer.text}
                onChange={(e) =>
                  setComposer((c) => (c ? { ...c, text: e.target.value } : c))
                }
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    handleSaveComposer();
                  }
                }}
                placeholder={
                  isZh
                    ? "输入审阅意见或质疑（⌘/Ctrl + Enter 快速保存）..."
                    : "Write your review comment (Cmd/Ctrl+Enter to save)..."
                }
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-rose-500 resize-none"
              />

              <div className="flex items-center justify-end gap-1.5">
                <button
                  onClick={() => setComposer(null)}
                  className="px-2.5 py-1 rounded-md text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  {isZh ? "取消" : "Cancel"}
                </button>
                <button
                  onClick={handleSaveComposer}
                  className="px-3 py-1 rounded-md text-xs font-medium bg-rose-600 text-white hover:bg-rose-700 flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isZh ? "保存批注" : "Save"}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Review Checklist Drawer */}
        {panelOpen && (
          <aside className="w-[300px] shrink-0 border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col min-h-0 select-none">
            <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <MessageSquareText className="w-3.5 h-3.5 text-rose-600" />
                <span>{isZh ? "审阅批注清单" : "Review Notes"}</span>
                <span className="text-[10px] font-normal px-1.5 py-0.2 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300">
                  {unresolvedCount} {isZh ? "待处理" : "open"}
                </span>
              </div>
              <button
                onClick={() => setPanelOpen(false)}
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Filter Pills */}
            <div className="px-2.5 py-1.5 border-b border-[var(--border-subtle)] flex items-center gap-1 flex-wrap">
              {[
                { id: "all" as const, zh: "全部", en: "All" },
                { id: "open" as const, zh: "未解决", en: "Open" },
                { id: "question" as const, zh: "质疑", en: "Question" },
                { id: "issue" as const, zh: "问题", en: "Issue" },
                { id: "suggestion" as const, zh: "建议", en: "Tip" },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilterTag(f.id)}
                  className={`px-2 py-0.5 rounded-md text-[11px] cursor-pointer ${
                    filterTag === f.id
                      ? "bg-rose-600 text-white font-medium"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {isZh ? f.zh : f.en}
                </button>
              ))}
            </div>

            {/* Comment Cards */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {filteredComments.length === 0 ? (
                <div className="py-10 px-3 text-center space-y-2 text-xs text-[var(--text-muted)]">
                  <div className="font-medium text-[var(--text-secondary)]">
                    {isZh ? "还没有审阅批注" : "No review notes yet"}
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    {isTextBased
                      ? isZh
                        ? "拖选任意代码/文字行可一键「加粗圈出 + 写批注」，或使用上方红笔、方框、批注针在文档上直接标记。"
                        : "Select any lines to bold-highlight and comment, or use the pen, shapes, and pin tools above."
                      : isZh
                      ? "使用上方红笔圈画、方框、荧光笔或「批注针」在文档任意位置添加批注，原文件绝对不受影响。"
                      : "Use the pen, shapes, highlighter, or Pin tool above to annotate anywhere without modifying the file."}
                  </p>
                </div>
              ) : (
                filteredComments.map(({ comment, num }) => {
                  const meta = TAG_CONFIG[comment.tag] || TAG_CONFIG.note;
                  const isAct = comment.id === activeCommentId;
                  const locLabel =
                    comment.anchorType === "line" && comment.lineStart
                      ? comment.lineEnd && comment.lineEnd > comment.lineStart
                        ? `L${comment.lineStart}–${comment.lineEnd}`
                        : `L${comment.lineStart}`
                      : comment.pageKey !== "doc"
                      ? comment.pageKey
                      : isZh
                      ? "画布坐标"
                      : "Canvas Pin";
                  return (
                    <div
                      key={comment.id}
                      onClick={() => handleJumpComment(comment)}
                      className={`rounded-xl border p-2.5 space-y-1.5 cursor-pointer transition-all bg-[var(--bg-surface)] ${
                        isAct
                          ? "border-rose-500 ring-2 ring-rose-500/20 shadow-sm"
                          : "border-[var(--border-subtle)] hover:border-rose-300"
                      } ${comment.resolved ? "opacity-65" : ""}`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            style={{
                              background: comment.resolved ? "#64748b" : meta.color,
                            }}
                            className="px-1.5 py-0.2 rounded-full text-white text-[10px] font-bold shrink-0"
                          >
                            #{num}
                          </span>
                          <span
                            style={{
                              background: meta.bg,
                              color: meta.color,
                              borderColor: meta.border,
                            }}
                            className="px-1.5 py-0.2 rounded text-[10px] font-medium border shrink-0"
                          >
                            {isZh ? meta.zh : meta.en}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                            {locLabel}
                          </span>
                        </div>
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            onClick={() =>
                              onChangeDoc((doc) => ({
                                ...doc,
                                comments: doc.comments.map((x) =>
                                  x.id === comment.id
                                    ? { ...x, resolved: !x.resolved, updatedAt: Date.now() }
                                    : x
                                ),
                                updatedAt: Date.now(),
                              }))
                            }
                            title={comment.resolved ? (isZh ? "重新打开" : "Reopen") : (isZh ? "标记已解决" : "Resolve")}
                            className={`p-0.5 rounded cursor-pointer ${
                              comment.resolved
                                ? "text-emerald-600"
                                : "text-[var(--text-muted)] hover:text-emerald-600"
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() =>
                              setComposer({
                                mode: "edit",
                                editId: comment.id,
                                anchorType: comment.anchorType,
                                lineStart: comment.lineStart,
                                lineEnd: comment.lineEnd,
                                quote: comment.quote,
                                x: comment.x,
                                y: comment.y,
                                tag: comment.tag,
                                text: comment.text,
                                emphasize: comment.emphasize !== false,
                              })
                            }
                            title={isZh ? "编辑" : "Edit"}
                            className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <PenTool className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() =>
                              onChangeDoc((doc) => ({
                                ...doc,
                                comments: doc.comments.filter((x) => x.id !== comment.id),
                                updatedAt: Date.now(),
                              }))
                            }
                            title={isZh ? "删除" : "Delete"}
                            className="p-0.5 rounded text-[var(--text-muted)] hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {comment.quote && (
                        <div className="font-mono text-[10px] px-2 py-1 rounded bg-[var(--bg-app)] border-l-2 border-rose-400 text-[var(--text-muted)] line-clamp-2 break-all">
                          {comment.quote}
                        </div>
                      )}

                      <div
                        className={`text-xs text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed ${
                          comment.resolved ? "line-through" : ""
                        }`}
                      >
                        {comment.text}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-3 py-1.5 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] flex items-center justify-between">
              <span>
                {isZh
                  ? `画布圈画：${reviewDoc.strokes.length} 处`
                  : `Canvas strokes: ${reviewDoc.strokes.length}`}
              </span>
              <span>{isZh ? "已自动独立存盘" : "Auto-saved separately"}</span>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
