import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ZoomIn,
  ZoomOut,
  Search,
  Replace,
  Printer,
  ExternalLink,
  BookOpen,
  X,
  AlignJustify,
  Maximize2,
  Save,
  SaveAll,
  RotateCcw,
  ChevronUp,
  ChevronDown,
  ListTree,
} from "lucide-react";
import {
  openPathExternally,
  readDocxDocument,
  saveDocxEdits,
  saveFileDialog,
} from "../api/tauri";
import { useI18n } from "../i18n";
import { getViewPosition, saveViewPosition } from "../utils/viewPosition";
import { Tooltip } from "./Tooltip";
import type {
  DocxDocument,
  DocxParagraph,
  DocxRun,
  OfficeOutlineItem,
} from "../types";

interface DocxWorkspaceProps {
  filePath: string;
  jumpHeadingId?: string;
  onOutlineChange?: (items: OfficeOutlineItem[]) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onNotify?: (msg: string) => void;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getParagraphPlainText(para: DocxParagraph): string {
  return para.runs
    .map((r) => (r.isBreak ? "\n" : r.text))
    .join("");
}

function hasInlineImage(para: DocxParagraph): boolean {
  return para.runs.some((r) => Boolean(r.imageDataUrl));
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(q)})`, "gi"));
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        data-np-search-match="true"
        className="bg-amber-300/80 text-slate-900 rounded-xs px-0.5 transition-colors"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

const RenderRun: React.FC<{
  run: DocxRun;
  searchQuery: string;
  zoomScale: number;
}> = ({ run, searchQuery, zoomScale }) => {
  if (run.isBreak) return <br />;
  if (run.imageDataUrl) {
    return (
      <img
        src={run.imageDataUrl}
        alt=""
        className="max-w-full h-auto my-2 rounded-md border border-slate-200/70 inline-block"
      />
    );
  }

  const style: React.CSSProperties = {};
  if (run.color) style.color = run.color;
  if (run.highlight) {
    style.backgroundColor = run.highlight;
    style.padding = "0 2px";
    style.borderRadius = "3px";
  }
  if (run.fontSizePt && run.fontSizePt >= 7 && run.fontSizePt <= 64) {
    style.fontSize = `${(run.fontSizePt * 1.333 * zoomScale).toFixed(1)}px`;
  }

  const cls = [
    run.bold ? "font-semibold" : "",
    run.italic ? "italic" : "",
    run.underline ? "underline underline-offset-2" : "",
    run.strike ? "line-through" : "",
    run.isCode
      ? "font-mono text-[0.9em] px-1 py-0.5 rounded bg-slate-100 text-slate-800"
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const content = renderHighlightedText(run.text, searchQuery);

  if (run.link) {
    return (
      <a
        href={run.link}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
        style={style}
        className={`${cls} text-blue-600 hover:underline`}
      >
        {content}
      </a>
    );
  }

  return (
    <span style={style} className={cls || undefined}>
      {content}
    </span>
  );
};

interface EditableParagraphProps {
  para: DocxParagraph;
  anchorId?: string;
  isHighlightedHeading?: boolean;
  searchQuery: string;
  zoomScale: number;
  listIndex?: number;
  editedText?: string;
  isEditing: boolean;
  onStartEdit: (paraIdx: number, initialText: string) => void;
  onCommitEdit: (paraIdx: number, originalText: string, nextText: string) => void;
  onCancelEdit: () => void;
  isZh: boolean;
}

const RenderParagraph: React.FC<EditableParagraphProps> = ({
  para,
  anchorId,
  isHighlightedHeading,
  searchQuery,
  zoomScale,
  listIndex,
  editedText,
  isEditing,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  isZh,
}) => {
  const originalText = useMemo(() => getParagraphPlainText(para), [para]);
  const displayText = editedText !== undefined ? editedText : originalText;
  const isModified = editedText !== undefined && editedText !== originalText;
  const canEdit = !hasInlineImage(para);
  const [draft, setDraft] = useState(displayText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isEditing) {
      setDraft(displayText);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.style.height = "auto";
          el.style.height = `${el.scrollHeight}px`;
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
    }
  }, [isEditing, displayText]);

  const isEmpty =
    !isEditing &&
    editedText === undefined &&
    (para.runs.length === 0 ||
      para.runs.every((r) => !r.imageDataUrl && !r.isBreak && !r.text));

  if (isEmpty) {
    return (
      <div
        onClick={() => canEdit && onStartEdit(para.paraIdx, "")}
        title={canEdit ? (isZh ? "点击输入文字" : "Click to edit") : undefined}
        className="h-3.5 rounded hover:bg-blue-50/70 transition-colors cursor-text"
      />
    );
  }

  const alignCls =
    para.align === "center"
      ? "text-center"
      : para.align === "right"
      ? "text-right"
      : para.align === "justify"
      ? "text-justify"
      : "text-left";

  const headingCls =
    para.headingLevel === 1
      ? "text-[1.6em] font-bold mt-[1.4em] mb-[0.7em] pb-[0.35em] border-b border-slate-200/80"
      : para.headingLevel === 2
      ? "text-[1.35em] font-bold mt-[1.2em] mb-[0.6em]"
      : para.headingLevel === 3
      ? "text-[1.18em] font-semibold mt-[1em] mb-[0.5em]"
      : para.headingLevel === 4
      ? "text-[1.06em] font-semibold mt-[0.9em] mb-[0.4em]"
      : para.headingLevel
      ? "text-[0.96em] font-semibold mt-[0.8em] mb-[0.3em]"
      : "my-[0.55em] leading-[1.78]";

  const wrapperStyle: React.CSSProperties = {};
  if (para.shading) {
    wrapperStyle.backgroundColor = para.shading;
    wrapperStyle.padding = `${(8 * zoomScale).toFixed(1)}px ${(12 * zoomScale).toFixed(1)}px`;
    wrapperStyle.borderRadius = "8px";
  }
  if (para.listKind) {
    wrapperStyle.paddingLeft = `${(para.listLevel + 1) * 1.4}em`;
  }

  // First non-break/non-image run supplies base visual style for edited text preview
  const primaryRun = para.runs.find((r) => !r.isBreak && !r.imageDataUrl);
  const editedInlineStyle: React.CSSProperties = {};
  if (primaryRun?.color) editedInlineStyle.color = primaryRun.color;
  if (primaryRun?.fontSizePt && primaryRun.fontSizePt >= 7 && primaryRun.fontSizePt <= 64) {
    editedInlineStyle.fontSize = `${(primaryRun.fontSizePt * 1.333 * zoomScale).toFixed(1)}px`;
  }
  const editedRunCls = [
    primaryRun?.bold ? "font-semibold" : "",
    primaryRun?.italic ? "italic" : "",
    primaryRun?.underline ? "underline underline-offset-2" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const resolvedAnchorId = anchorId || para.id || undefined;

  if (isEditing) {
    return (
      <div
        id={resolvedAnchorId}
        style={wrapperStyle}
        className={`${headingCls} ${alignCls} scroll-mt-6 relative rounded-md ring-2 ring-blue-500/70 bg-blue-50/40 px-1.5 py-0.5 -mx-1.5`}
      >
        <textarea
          ref={textareaRef}
          value={draft}
          rows={1}
          onChange={(e) => {
            setDraft(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = `${e.target.scrollHeight}px`;
          }}
          onBlur={() => onCommitEdit(para.paraIdx, originalText, draft)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              onCancelEdit();
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onCommitEdit(para.paraIdx, originalText, draft);
            }
          }}
          style={editedInlineStyle}
          className={`w-full bg-transparent outline-none resize-none overflow-hidden whitespace-pre-wrap ${alignCls} ${editedRunCls}`}
        />
      </div>
    );
  }

  return (
    <div
      id={resolvedAnchorId}
      style={wrapperStyle}
      onClick={() => canEdit && onStartEdit(para.paraIdx, displayText)}
      title={canEdit ? (isZh ? "点击原地修改文字（保留原排版）" : "Click to edit text in place") : undefined}
      className={`${headingCls} ${alignCls} scroll-mt-6 ${
        para.isQuote
          ? "border-l-[3.5px] border-blue-500 pl-3.5 py-1 bg-slate-50/80 rounded-r-md"
          : ""
      } ${para.listKind ? "relative" : ""} ${
        canEdit
          ? "cursor-text rounded-md transition-colors hover:bg-blue-50/55 px-1 -mx-1"
          : ""
      } ${
        isModified
          ? "border-l-2 border-blue-500 pl-2 bg-blue-50/35"
          : ""
      } ${isHighlightedHeading ? "np-heading-flash" : ""} break-words`}
    >
      {para.listKind && (
        <span
          style={{ left: `${para.listLevel * 1.4 + 0.3}em` }}
          className="absolute text-slate-500 select-none font-medium"
        >
          {para.listKind === "number" ? `${listIndex ?? 1}.` : "•"}
        </span>
      )}
      {isModified ? (
        <span style={editedInlineStyle} className={`whitespace-pre-wrap ${editedRunCls}`}>
          {renderHighlightedText(displayText, searchQuery)}
        </span>
      ) : (
        para.runs.map((run, idx) => (
          <RenderRun
            key={idx}
            run={run}
            searchQuery={searchQuery}
            zoomScale={zoomScale}
          />
        ))
      )}
    </div>
  );
};

export const DocxWorkspace: React.FC<DocxWorkspaceProps> = ({
  filePath,
  jumpHeadingId,
  onOutlineChange,
  onDirtyChange,
  onNotify,
}) => {
  const { resolvedLang } = useI18n();
  const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";

  const [doc, setDoc] = useState<DocxDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const posKey = `file:${filePath}`;
  const [zoom, setZoom] = useState(() => getViewPosition(posKey)?.docxZoom ?? 100);
  const [widePage, setWidePage] = useState(false);
  const restoredScrollRef = useRef(false);

  // Find & Replace
  const [searchOpen, setSearchOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [domMatchCount, setDomMatchCount] = useState(0);

  // Left Outline Navigation Panel (Scroll-spy + click-to-jump + heading flash)
  const [showNav, setShowNav] = useState(true);
  const [navFilter, setNavFilter] = useState("");
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [flashedHeadingId, setFlashedHeadingId] = useState<string | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // L1 lossless text edits keyed by paraIdx
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [editingParaIdx, setEditingParaIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const editCount = Object.keys(edits).length;
  const isDirty = editCount > 0;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty]);

  const loadDocument = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await readDocxDocument(filePath);
      setDoc(res);
      setEdits({});
      setEditingParaIdx(null);
      onOutlineChange?.(res.outline);
    } catch (err) {
      setError(String(err));
      onOutlineChange?.([]);
    } finally {
      setLoading(false);
    }
  }, [filePath]);

  useEffect(() => {
    restoredScrollRef.current = false;
    const savedZoom = getViewPosition(posKey)?.docxZoom;
    if (typeof savedZoom === "number") setZoom(savedZoom);
    loadDocument();
  }, [loadDocument, posKey]);

  // Restore last reading scroll position after Word document loads
  useEffect(() => {
    if (loading || !doc || restoredScrollRef.current || jumpHeadingId) return;
    restoredScrollRef.current = true;
    const saved = getViewPosition(posKey);
    if (saved && typeof saved.scrollTop === "number" && saved.scrollTop > 0) {
      const targetTop = saved.scrollTop;
      requestAnimationFrame(() => {
        if (containerRef.current) containerRef.current.scrollTop = targetTop;
        setTimeout(() => {
          if (containerRef.current && Math.abs(containerRef.current.scrollTop - targetTop) > 4) {
            containerRef.current.scrollTop = targetTop;
          }
        }, 60);
      });
    }
  }, [loading, doc, posKey, jumpHeadingId]);

  useEffect(() => {
    saveViewPosition(posKey, { docxZoom: zoom });
  }, [posKey, zoom]);

  // Ctrl / Cmd + Wheel (and trackpad pinch) proportional zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const step = Math.abs(e.deltaY) < 15 ? 5 : 10;
      setZoom((z) => {
        const next = e.deltaY < 0 ? z + step : z - step;
        return Math.max(50, Math.min(250, next));
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [loading, doc]);

  // Build live heading outline (prefers native Word heading styles, with smart numbered-heading fallback)
  const { navItems, fallbackAnchorByParaIdx } = useMemo(() => {
    const items: (OfficeOutlineItem & { paraIdx: number })[] = [];
    const fallbackMap: Record<number, string> = {};
    if (!doc) return { navItems: items, fallbackAnchorByParaIdx: fallbackMap };

    // 1. Native headings parsed from Word styles / outlineLvl
    for (const b of doc.blocks) {
      if (b.kind === "paragraph" && b.id && b.headingLevel) {
        const txt = (
          edits[b.paraIdx] !== undefined ? edits[b.paraIdx] : getParagraphPlainText(b)
        ).trim();
        if (txt) {
          items.push({
            id: b.id,
            label: txt,
            level: b.headingLevel,
            paraIdx: b.paraIdx,
          });
        }
      }
    }

    // 2. Smart fallback when a Word document didn't apply formal Heading styles
    if (items.length === 0) {
      let seq = 0;
      const cnTopRe = /^([一二三四五六七八九十]+、|第[一二三四五六七八九十\d]+[章节部分])/;
      const numHeadingRe = /^(\d+(?:\.\d+){0,3})[\s、.]+(.+)$/;
      for (const b of doc.blocks) {
        if (b.kind !== "paragraph") continue;
        const txt = (
          edits[b.paraIdx] !== undefined ? edits[b.paraIdx] : getParagraphPlainText(b)
        ).trim();
        if (!txt || txt.length > 72 || txt.includes("\n")) continue;
        const firstRun = b.runs.find((r) => !r.isBreak && !r.imageDataUrl && r.text.trim());
        const looksEmphasized = Boolean(
          firstRun &&
            (firstRun.bold ||
              (firstRun.fontSizePt && firstRun.fontSizePt >= 12.5) ||
              (firstRun.color && firstRun.color !== "#000000" && firstRun.color !== "#111827"))
        );
        if (!looksEmphasized) continue;

        let level: number | null = null;
        if (cnTopRe.test(txt)) {
          level = 1;
        } else {
          const m = txt.match(numHeadingRe);
          if (m) {
            const depth = m[1].split(".").length;
            level = Math.min(4, depth);
          }
        }
        if (level !== null) {
          seq += 1;
          const hid = `docx-auto-h-${seq}`;
          fallbackMap[b.paraIdx] = hid;
          items.push({ id: hid, label: txt, level, paraIdx: b.paraIdx });
        }
      }
    }

    return { navItems: items, fallbackAnchorByParaIdx: fallbackMap };
  }, [doc, edits]);

  const minHeadingLevel = useMemo(
    () => (navItems.length > 0 ? Math.min(...navItems.map((i) => i.level)) : 1),
    [navItems]
  );

  const filteredNavItems = useMemo(() => {
    const q = navFilter.trim().toLowerCase();
    if (!q) return navItems;
    return navItems.filter((item) => item.label.toLowerCase().includes(q));
  }, [navItems, navFilter]);

  const jumpToHeading = useCallback((headingId: string) => {
    const el = document.getElementById(headingId);
    if (!el) return;
    setActiveHeadingId(headingId);
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setFlashedHeadingId(null);
    requestAnimationFrame(() => {
      setFlashedHeadingId(headingId);
    });
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => {
      setFlashedHeadingId(null);
    }, 1700);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Scroll-spy: highlight the heading corresponding to the current reading position
  const updateActiveHeadingFromScroll = useCallback(() => {
    const root = containerRef.current;
    if (!root || navItems.length === 0) return;
    const rootTop = root.getBoundingClientRect().top;
    const threshold = rootTop + 120;
    let currentId = navItems[0].id;
    for (const item of navItems) {
      const el = document.getElementById(item.id);
      if (!el) continue;
      if (el.getBoundingClientRect().top <= threshold) {
        currentId = item.id;
      } else {
        break;
      }
    }
    setActiveHeadingId((prev) => (prev === currentId ? prev : currentId));
  }, [navItems]);

  useEffect(() => {
    if (!loading && doc && navItems.length > 0) {
      requestAnimationFrame(updateActiveHeadingFromScroll);
    }
  }, [loading, doc, navItems, updateActiveHeadingFromScroll]);

  // Keep active outline item visible inside the left navigation rail
  useEffect(() => {
    if (!activeHeadingId || !showNav) return;
    const btn = navItemRefs.current[activeHeadingId];
    if (btn) {
      btn.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activeHeadingId, showNav]);

  useEffect(() => {
    if (!jumpHeadingId) return;
    jumpToHeading(jumpHeadingId);
  }, [jumpHeadingId, jumpToHeading]);

  const handleSave = useCallback(
    async (saveAs = false) => {
      if (!doc || saving) return;
      if (!saveAs && editCount === 0) {
        onNotify?.(isZh ? "文档暂无修改" : "No pending edits");
        return;
      }

      let targetPath = filePath;
      if (saveAs) {
        const defaultName = filePath.split(/[\\/]/).pop() || "document.docx";
        const picked = await saveFileDialog(
          isZh ? "另存为 Word 文档" : "Save Word Document As",
          defaultName,
          ["docx"]
        );
        if (!picked) return;
        targetPath = picked.toLowerCase().endsWith(".docx") ? picked : `${picked}.docx`;
      }

      setSaving(true);
      try {
        const payload = Object.entries(edits).map(([idxStr, newText]) => ({
          paraIdx: Number(idxStr),
          newText,
        }));
        await saveDocxEdits(filePath, targetPath, payload);
        if (targetPath === filePath) {
          const refreshed = await readDocxDocument(filePath);
          setDoc(refreshed);
          setEdits({});
          setEditingParaIdx(null);
          onOutlineChange?.(refreshed.outline);
          onNotify?.(
            isZh
              ? `已无损保存 ${payload.length} 处修改到原 Word 文档`
              : `Saved ${payload.length} edit(s) losslessly`
          );
        } else {
          onNotify?.(
            isZh
              ? `已另存为 ${targetPath.split(/[\\/]/).pop()}`
              : `Saved copy as ${targetPath.split(/[\\/]/).pop()}`
          );
        }
      } catch (err) {
        onNotify?.(isZh ? `保存 Word 失败: ${err}` : `Save failed: ${err}`);
      } finally {
        setSaving(false);
      }
    },
    [doc, saving, editCount, edits, filePath, isZh, onNotify, onOutlineChange]
  );

  // Listen for global Cmd/Ctrl+S or top header Save button
  useEffect(() => {
    const onSaveEvt = (e: Event) => {
      const detail = (e as CustomEvent<{ path?: string }>).detail;
      if (detail?.path === filePath) {
        handleSave(false);
      }
    };
    window.addEventListener("np-office-save", onSaveEvt);
    return () => window.removeEventListener("np-office-save", onSaveEvt);
  }, [filePath, handleSave]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!containerRef.current || containerRef.current.offsetParent === null) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 30);
      } else if (e.key === "Escape" && searchOpen) {
        setSearchOpen(false);
        setReplaceOpen(false);
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen]);

  const allEditableParagraphs = useMemo(() => {
    if (!doc) return [] as DocxParagraph[];
    const list: DocxParagraph[] = [];
    for (const b of doc.blocks) {
      if (b.kind === "paragraph") list.push(b);
      else if (b.kind === "table") {
        for (const row of b.rows) {
          for (const cell of row) {
            if (!cell.hidden) list.push(...cell.paragraphs);
          }
        }
      }
    }
    return list;
  }, [doc]);

  const matchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !doc) return 0;
    let total = 0;
    for (const p of allEditableParagraphs) {
      const currentTxt = (
        edits[p.paraIdx] !== undefined ? edits[p.paraIdx] : getParagraphPlainText(p)
      ).toLowerCase();
      let pos = 0;
      while ((pos = currentTxt.indexOf(q, pos)) !== -1) {
        total += 1;
        pos += q.length;
      }
    }
    return total;
  }, [doc, allEditableParagraphs, edits, searchQuery]);

  const totalMatches = domMatchCount > 0 ? domMatchCount : matchCount;

  // Reset to first match when search query changes
  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  // Highlight active match & scroll it smoothly into the center of the viewport
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const marks = Array.from(
      root.querySelectorAll<HTMLElement>('mark[data-np-search-match="true"]')
    );
    setDomMatchCount(marks.length);
    if (marks.length === 0) return;

    const clamped = ((activeMatchIdx % marks.length) + marks.length) % marks.length;
    marks.forEach((m, idx) => {
      if (idx === clamped) {
        m.style.backgroundColor = "#f97316";
        m.style.color = "#ffffff";
        m.style.boxShadow = "0 0 0 2px rgba(249, 115, 22, 0.45)";
      } else {
        m.style.backgroundColor = "";
        m.style.color = "";
        m.style.boxShadow = "";
      }
    });
    marks[clamped].scrollIntoView({ behavior: "smooth", block: "center" });
  }, [searchQuery, activeMatchIdx, edits, doc, editingParaIdx]);

  const jumpMatch = useCallback(
    (delta: number) => {
      if (totalMatches <= 0) return;
      setActiveMatchIdx((prev) => (prev + delta + totalMatches) % totalMatches);
    },
    [totalMatches]
  );

  const handleReplaceAll = () => {
    const q = searchQuery.trim();
    if (!q || !doc) return;
    const regex = new RegExp(escapeRegExp(q), "gi");
    const nextEdits = { ...edits };
    let replacedParas = 0;
    let replacedHits = 0;

    for (const p of allEditableParagraphs) {
      if (hasInlineImage(p)) continue;
      const orig = getParagraphPlainText(p);
      const cur = nextEdits[p.paraIdx] !== undefined ? nextEdits[p.paraIdx] : orig;
      const matches = cur.match(regex);
      if (!matches || matches.length === 0) continue;
      const updated = cur.replace(regex, replaceQuery);
      if (updated === orig) {
        delete nextEdits[p.paraIdx];
      } else {
        nextEdits[p.paraIdx] = updated;
      }
      replacedParas += 1;
      replacedHits += matches.length;
    }

    if (replacedHits === 0) {
      onNotify?.(isZh ? "未找到可替换的内容" : "No matches to replace");
      return;
    }
    setEdits(nextEdits);
    onNotify?.(
      isZh
        ? `已替换 ${replacedHits} 处（${replacedParas} 段），按 ⌘/Ctrl+S 保存生效`
        : `Replaced ${replacedHits} occurrence(s) across ${replacedParas} paragraph(s)`
    );
  };

  const handleStartEdit = useCallback((paraIdx: number) => {
    setEditingParaIdx(paraIdx);
  }, []);

  const handleCommitEdit = useCallback(
    (paraIdx: number, originalText: string, nextText: string) => {
      setEditingParaIdx(null);
      setEdits((prev) => {
        const next = { ...prev };
        if (nextText === originalText) {
          delete next[paraIdx];
        } else {
          next[paraIdx] = nextText;
        }
        return next;
      });
    },
    []
  );

  const handleCancelEdit = useCallback(() => {
    setEditingParaIdx(null);
  }, []);

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-xs text-[var(--text-muted)] gap-2 bg-[var(--bg-app)]">
        <BookOpen className="w-6 h-6 animate-pulse text-[var(--accent)]" />
        <span>{isZh ? "正在极速解析 Word 文档..." : "Opening Word document..."}</span>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3 bg-[var(--bg-app)]">
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          {isZh ? "无法直接打开此 Word 文件" : "Cannot open this Word document"}
        </div>
        <p className="text-xs text-[var(--text-muted)] max-w-md">{error}</p>
        <button
          onClick={() => openPathExternally(filePath).catch((e) => onNotify?.(String(e)))}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          {isZh ? "用系统默认程序打开" : "Open with System App"}
        </button>
      </div>
    );
  }

  const listCounters: Record<number, number> = {};

  return (
    <div className="h-full flex flex-col bg-[var(--bg-app)] min-h-0">
      {/* Toolbar */}
      <div className="np-no-print h-9 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs shrink-0 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          {navItems.length > 0 && (
            <>
              <Tooltip
                label={
                  showNav
                    ? isZh
                      ? "收起文档目录导航"
                      : "Hide document outline"
                    : isZh
                    ? "展开文档目录导航"
                    : "Show document outline"
                }
              >
                <button
                  onClick={() => setShowNav((v) => !v)}
                  className={`p-1.5 rounded-md cursor-pointer ${
                    showNav
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                  }`}
                >
                  <ListTree className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <span className="w-px h-4 bg-[var(--border-subtle)]" />
            </>
          )}
          <span className="text-[11px] text-[var(--text-muted)] truncate">
            {isZh
              ? `${doc.wordCount} 字 · ${doc.paragraphCount} 段`
              : `${doc.wordCount} chars · ${doc.paragraphCount} paragraphs`}
          </span>
          {isDirty && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-semibold shrink-0">
              {isZh ? `待保存 ${editCount} 处` : `${editCount} unsaved`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isDirty && (
            <Tooltip label={isZh ? "撤销全部未保存修改" : "Discard all edits"}>
              <button
                onClick={() => {
                  setEdits({});
                  setEditingParaIdx(null);
                  onNotify?.(isZh ? "已撤销全部修改" : "Discarded edits");
                }}
                className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          )}

          <Tooltip label={isZh ? "无损保存到原文件 (⌘S)" : "Save losslessly (⌘S)"}>
            <button
              disabled={saving || !isDirty}
              onClick={() => handleSave(false)}
              className={`p-1.5 rounded-md transition-colors cursor-pointer disabled:opacity-40 ${
                isDirty
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Save className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={isZh ? "另存为新 Word (.docx)" : "Save As (.docx)"}>
            <button
              disabled={saving}
              onClick={() => handleSave(true)}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
            >
              <SaveAll className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

          <Tooltip label={isZh ? "查找与替换 (⌘F)" : "Find & Replace (⌘F)"}>
            <button
              onClick={() => {
                setSearchOpen((v) => !v);
                setTimeout(() => searchInputRef.current?.focus(), 30);
              }}
              className={`p-1.5 rounded-md cursor-pointer ${
                searchOpen
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={isZh ? "缩小 (Ctrl/⌘ + 滚轮)" : "Zoom out (Ctrl/⌘ + Wheel)"}>
            <button
              onClick={() => setZoom((z) => Math.max(50, z - 10))}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <button
            onClick={() => setZoom(100)}
            className="px-1.5 py-0.5 rounded text-[11px] font-mono text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {zoom}%
          </button>
          <Tooltip label={isZh ? "放大 (Ctrl/⌘ + 滚轮)" : "Zoom in (Ctrl/⌘ + Wheel)"}>
            <button
              onClick={() => setZoom((z) => Math.min(250, z + 10))}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={widePage ? (isZh ? "标准纸张宽度" : "Standard width") : (isZh ? "宽屏阅读" : "Wide view")}>
            <button
              onClick={() => setWidePage((v) => !v)}
              className={`p-1.5 rounded-md cursor-pointer ${
                widePage
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              {widePage ? (
                <AlignJustify className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </Tooltip>

          <Tooltip label={isZh ? "打印 / 导出 PDF" : "Print / Export PDF"}>
            <button
              onClick={() => window.print()}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={isZh ? "用系统默认程序打开原文件" : "Open with System App"}>
            <button
              onClick={() => openPathExternally(filePath).catch((e) => onNotify?.(String(e)))}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Find & Replace Strip */}
      {searchOpen && (
        <div className="np-no-print px-3 py-1.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5 text-xs shrink-0">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] focus-within:border-[var(--accent)]">
            <Search className="w-3 h-3 text-[var(--text-muted)]" />
            <input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  jumpMatch(e.shiftKey ? -1 : 1);
                }
              }}
              placeholder={isZh ? "查找文字..." : "Find text..."}
              className="w-40 bg-transparent text-xs text-[var(--text-primary)] outline-none"
            />
            {searchQuery.trim() && (
              <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                {totalMatches > 0
                  ? `${((activeMatchIdx % totalMatches) + totalMatches) % totalMatches + 1} / ${totalMatches}`
                  : "0 / 0"}
              </span>
            )}
          </div>

          <Tooltip label={isZh ? "上一个 (Shift+Enter)" : "Previous (Shift+Enter)"}>
            <button
              disabled={totalMatches === 0}
              onClick={() => jumpMatch(-1)}
              className="p-1 rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "下一个 (Enter)" : "Next (Enter)"}>
            <button
              disabled={totalMatches === 0}
              onClick={() => jumpMatch(1)}
              className="p-1 rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <button
            onClick={() => setReplaceOpen((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] cursor-pointer ${
              replaceOpen
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Replace className="w-3 h-3" />
            {isZh ? "替换" : "Replace"}
          </button>

          {replaceOpen && (
            <>
              <input
                value={replaceQuery}
                onChange={(e) => setReplaceQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleReplaceAll();
                }}
                placeholder={isZh ? "替换为..." : "Replace with..."}
                className="w-40 px-2 py-1 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] focus:border-[var(--accent)] text-xs text-[var(--text-primary)] outline-none"
              />
              <button
                disabled={!searchQuery.trim() || matchCount === 0}
                onClick={handleReplaceAll}
                className="px-2.5 py-1 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium disabled:opacity-40 cursor-pointer"
              >
                {isZh ? "全部替换" : "Replace All"}
              </button>
            </>
          )}

          <button
            onClick={() => {
              setSearchOpen(false);
              setReplaceOpen(false);
              setSearchQuery("");
            }}
            className="ml-auto p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Body: Left Document Outline Navigation + Paper-Sheet Canvas */}
      <div className="flex-1 flex min-h-0">
        {showNav && navItems.length > 0 && (
          <aside className="np-no-print w-60 shrink-0 bg-[var(--bg-sidebar)]/65 border-r border-[var(--border-subtle)] flex flex-col min-h-0 select-none">
            <div className="px-3 pt-2.5 pb-2 border-b border-[var(--border-subtle)]/70 flex flex-col gap-2 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--text-secondary)] tracking-wide">
                  {isZh ? "目录" : "Outline"}
                </span>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {navItems.length}
                </span>
              </div>
              {navItems.length >= 8 && (
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus-within:border-[var(--accent)]">
                  <Search className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
                  <input
                    value={navFilter}
                    onChange={(e) => setNavFilter(e.target.value)}
                    placeholder={isZh ? "筛选标题..." : "Filter headings..."}
                    className="w-full bg-transparent text-[11px] text-[var(--text-primary)] outline-none"
                  />
                  {navFilter && (
                    <button
                      onClick={() => setNavFilter("")}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <nav className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
              {filteredNavItems.length === 0 ? (
                <div className="px-2 py-6 text-center text-[11px] text-[var(--text-muted)]">
                  {isZh ? "无匹配标题" : "No matching headings"}
                </div>
              ) : (
                filteredNavItems.map((item) => {
                  const active = activeHeadingId === item.id;
                  const depth = Math.max(0, item.level - minHeadingLevel);
                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        navItemRefs.current[item.id] = el;
                      }}
                      onClick={() => jumpToHeading(item.id)}
                      title={item.label}
                      style={{ paddingLeft: `${10 + depth * 12}px` }}
                      className={`group relative w-full text-left pr-2.5 py-1.5 rounded-md text-[12px] leading-snug transition-colors cursor-pointer flex items-center ${
                        active
                          ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                          : depth === 0
                          ? "text-[var(--text-primary)] font-medium hover:bg-[var(--bg-hover)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-[var(--accent)]" />
                      )}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })
              )}
            </nav>
          </aside>
        )}

        {/* Paper-Sheet Canvas (proportional horizontal + vertical zoom) */}
        <div
          ref={containerRef}
          onScroll={(e) => {
            if (restoredScrollRef.current) {
              saveViewPosition(posKey, { scrollTop: e.currentTarget.scrollTop });
            }
            updateActiveHeadingFromScroll();
          }}
          className="docx-canvas-scroll flex-1 overflow-auto px-4 sm:px-8 py-6 bg-[var(--bg-app)]"
        >
        <article
          style={{
            fontFamily: "var(--prose-font-family)",
            fontSize: `${(15 * zoom) / 100}px`,
            width: `${Math.round((widePage ? 1160 : 820) * (zoom / 100))}px`,
            padding: `${Math.round(40 * (zoom / 100))}px ${Math.round(56 * (zoom / 100))}px`,
          }}
          className="np-print-article mx-auto rounded-xl bg-white text-slate-900 shadow-sm border border-[var(--border-subtle)] transition-[width,padding] duration-150"
        >
          {doc.blocks.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-400">
              {isZh ? "空白 Word 文档" : "Empty Word document"}
            </div>
          ) : (
            doc.blocks.map((block, bIdx) => {
              if (block.kind === "pageBreak") {
                return (
                  <div
                    key={bIdx}
                    className="my-8 flex items-center gap-3 select-none"
                  >
                    <div className="flex-1 border-t border-dashed border-slate-300" />
                    <span className="text-[10px] font-mono text-slate-400">
                      {isZh ? "分页符" : "Page Break"}
                    </span>
                    <div className="flex-1 border-t border-dashed border-slate-300" />
                  </div>
                );
              }

              if (block.kind === "paragraph") {
                let listNum: number | undefined;
                if (block.listKind === "number") {
                  listCounters[block.listLevel] =
                    (listCounters[block.listLevel] ?? 0) + 1;
                  listNum = listCounters[block.listLevel];
                  Object.keys(listCounters).forEach((k) => {
                    if (Number(k) > block.listLevel) delete listCounters[Number(k)];
                  });
                } else if (!block.listKind) {
                  Object.keys(listCounters).forEach((k) => delete listCounters[Number(k)]);
                }
                const paraAnchorId = block.id || fallbackAnchorByParaIdx[block.paraIdx];
                return (
                  <RenderParagraph
                    key={block.paraIdx}
                    para={block}
                    anchorId={paraAnchorId}
                    isHighlightedHeading={Boolean(paraAnchorId && flashedHeadingId === paraAnchorId)}
                    searchQuery={searchQuery}
                    zoomScale={zoom / 100}
                    listIndex={listNum}
                    editedText={edits[block.paraIdx]}
                    isEditing={editingParaIdx === block.paraIdx}
                    onStartEdit={handleStartEdit}
                    onCommitEdit={handleCommitEdit}
                    onCancelEdit={handleCancelEdit}
                    isZh={isZh}
                  />
                );
              }

              // Table block
              Object.keys(listCounters).forEach((k) => delete listCounters[Number(k)]);
              return (
                <div key={bIdx} className="my-5 overflow-x-auto">
                  <table className="w-full border-collapse text-[0.92em]">
                    <tbody>
                      {block.rows.map((row, rIdx) => (
                        <tr key={rIdx}>
                          {row.map((cell, cIdx) => {
                            if (cell.hidden) return null;
                            const isHeaderRow = rIdx === 0;
                            return (
                              <td
                                key={cIdx}
                                colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                                rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                                style={
                                  cell.bgColor
                                    ? { backgroundColor: cell.bgColor }
                                    : undefined
                                }
                                className={`border border-slate-300 px-[0.8em] py-[0.5em] align-top ${
                                  isHeaderRow && !cell.bgColor
                                    ? "bg-slate-50 font-semibold"
                                    : ""
                                }`}
                              >
                                {cell.paragraphs.map((p) => (
                                  <RenderParagraph
                                    key={p.paraIdx}
                                    para={p}
                                    searchQuery={searchQuery}
                                    zoomScale={zoom / 100}
                                    editedText={edits[p.paraIdx]}
                                    isEditing={editingParaIdx === p.paraIdx}
                                    onStartEdit={handleStartEdit}
                                    onCommitEdit={handleCommitEdit}
                                    onCancelEdit={handleCancelEdit}
                                    isZh={isZh}
                                  />
                                ))}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })
          )}
        </article>
        </div>
      </div>
    </div>
  );
};
