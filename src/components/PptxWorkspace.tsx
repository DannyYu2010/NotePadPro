import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  PanelLeft,
  StickyNote,
  ExternalLink,
  Presentation,
  Save,
  SaveAll,
  RotateCcw,
  Search,
  Replace,
  ArrowUp,
  ArrowDown,
  Trash2,
  X,
} from "lucide-react";
import {
  openPathExternally,
  readPptxPresentation,
  saveFileDialog,
  savePptxEdits,
} from "../api/tauri";
import { useI18n } from "../i18n";
import { getViewPosition, saveViewPosition } from "../utils/viewPosition";
import { Tooltip } from "./Tooltip";
import type {
  PptxElement,
  PptxParagraph,
  PptxPresentation,
  PptxSlide,
} from "../types";

interface PptxWorkspaceProps {
  filePath: string;
  onDirtyChange?: (dirty: boolean) => void;
  onNotify?: (msg: string) => void;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getPptxParaText(p: PptxParagraph): string {
  return p.runs.map((r) => r.text).join("");
}

function makeEditKey(slidePath: string, paraIdx: number): string {
  return `${slidePath}::${paraIdx}`;
}

function renderHighlighted(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(q)})`, "gi"));
  if (parts.length <= 1) return text;
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark
        key={idx}
        data-np-ppt-match="true"
        className="bg-amber-300/85 text-slate-900 rounded-xs px-0.5 transition-colors"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

/**
 * Renders a single PPTX slide at any pixel width with proportional typography & inline L1 editing.
 */
const SlideCanvas: React.FC<{
  slide: PptxSlide;
  widthPt: number;
  aspectRatio: number;
  pixelWidth: number;
  interactive?: boolean;
  textEdits: Record<string, string>;
  searchQuery?: string;
  editingKey?: string | null;
  onStartEdit?: (editKey: string, initialText: string) => void;
  onCommitEdit?: (editKey: string, originalText: string, nextText: string) => void;
  onCancelEdit?: () => void;
  isZh?: boolean;
}> = ({
  slide,
  widthPt,
  aspectRatio,
  pixelWidth,
  interactive = true,
  textEdits,
  searchQuery = "",
  editingKey = null,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  isZh = true,
}) => {
  const pixelHeight = pixelWidth / (aspectRatio || 16 / 9);
  const ptScale = pixelWidth / (widthPt || 960);

  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const beginInlineEdit = (key: string, currentText: string) => {
    if (!interactive || !onStartEdit) return;
    setDraft(currentText);
    onStartEdit(key, currentText);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  };

  const renderEditablePara = (
    p: PptxParagraph,
    defaultFontPt: number,
    defaultAlign: React.CSSProperties["textAlign"],
    isTableCell = false
  ) => {
    const key = makeEditKey(slide.slidePath, p.paraIdx);
    const orig = getPptxParaText(p);
    const edited = textEdits[key];
    const display = edited !== undefined ? edited : orig;
    const isModified = edited !== undefined && edited !== orig;
    const isEditing = interactive && editingKey === key;
    const firstRun = p.runs[0];
    const baseFontPx = Math.max(
      isTableCell ? 5 : 4,
      (firstRun?.fontSizePt ?? defaultFontPt) * ptScale
    );

    if (isEditing) {
      return (
        <div
          key={p.paraIdx}
          onClick={(e) => e.stopPropagation()}
          className="relative rounded ring-2 ring-blue-500 bg-white/90 text-slate-900 px-1 py-0.5 z-20"
        >
          <textarea
            ref={inputRef}
            value={draft}
            rows={1}
            onChange={(e) => {
              setDraft(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${e.target.scrollHeight}px`;
            }}
            onBlur={() => onCommitEdit?.(key, orig, draft)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                onCancelEdit?.();
              } else if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onCommitEdit?.(key, orig, draft);
              }
            }}
            style={{
              fontSize: `${baseFontPx}px`,
              textAlign: (p.align as React.CSSProperties["textAlign"]) || defaultAlign,
              color: firstRun?.color || "#0F172A",
              lineHeight: 1.3,
            }}
            className={`w-full bg-transparent outline-none resize-none overflow-hidden ${
              firstRun?.bold ? "font-bold" : ""
            } ${firstRun?.italic ? "italic" : ""}`}
          />
        </div>
      );
    }

    return (
      <div
        key={p.paraIdx}
        onClick={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          beginInlineEdit(key, display);
        }}
        title={interactive ? (isZh ? "点击原地修改文字" : "Click to edit text") : undefined}
        style={{
          textAlign: (p.align as React.CSSProperties["textAlign"]) || defaultAlign,
          paddingLeft:
            !isTableCell && p.bullet
              ? `${Math.max(4, (p.level + 1) * 14 * ptScale)}px`
              : !isTableCell && p.level > 0
              ? `${p.level * 12 * ptScale}px`
              : undefined,
          marginBottom: isTableCell ? undefined : `${Math.max(1, 5 * ptScale)}px`,
          lineHeight: 1.32,
        }}
        className={`relative break-words whitespace-pre-wrap ${
          interactive
            ? "cursor-text rounded-xs transition-colors hover:ring-1 hover:ring-blue-400/80 hover:bg-blue-500/10"
            : ""
        } ${isModified && interactive ? "ring-1 ring-blue-500/70 bg-blue-500/10" : ""}`}
      >
        {!isTableCell && p.bullet && (
          <span
            style={{
              left: `${Math.max(1, p.level * 14 * ptScale)}px`,
              fontSize: `${Math.max(4, defaultFontPt * 0.85 * ptScale)}px`,
            }}
            className="absolute opacity-75 select-none"
          >
            •
          </span>
        )}
        {isModified ? (
          <span
            style={{
              fontSize: `${baseFontPx}px`,
              color: firstRun?.color || undefined,
            }}
            className={`${firstRun?.bold ? "font-bold" : ""} ${
              firstRun?.italic ? "italic" : ""
            } ${firstRun?.underline ? "underline" : ""}`}
          >
            {renderHighlighted(display, searchQuery)}
          </span>
        ) : (
          p.runs.map((r, rIdx) => {
            const fontPx = Math.max(
              isTableCell ? 5 : 4,
              (r.fontSizePt ?? defaultFontPt) * ptScale
            );
            return (
              <span
                key={rIdx}
                style={{
                  fontSize: `${fontPx}px`,
                  color: r.color || undefined,
                }}
                className={`${r.bold ? "font-bold" : ""} ${
                  r.italic ? "italic" : ""
                } ${r.underline ? "underline" : ""}`}
              >
                {renderHighlighted(r.text, searchQuery)}
              </span>
            );
          })
        )}
      </div>
    );
  };

  const renderElement = (el: PptxElement, idx: number) => {
    const style: React.CSSProperties = {
      position: "absolute",
      left: `${el.xPct}%`,
      top: `${el.yPct}%`,
      width: `${el.wPct}%`,
      height: `${el.hPct}%`,
      transform: el.rotationDeg ? `rotate(${el.rotationDeg}deg)` : undefined,
      transformOrigin: "center center",
    };

    if (el.kind === "image" && el.imageDataUrl) {
      return (
        <div key={idx} style={style} className="overflow-hidden">
          <img
            src={el.imageDataUrl}
            alt=""
            draggable={false}
            className="w-full h-full object-contain"
          />
        </div>
      );
    }

    if (el.kind === "table" && el.tableRows) {
      const baseFontPx = Math.max(6, 12 * ptScale);
      return (
        <div key={idx} style={style} className="overflow-hidden">
          <table
            style={{ fontSize: `${baseFontPx}px` }}
            className="w-full h-full border-collapse table-fixed"
          >
            <tbody>
              {el.tableRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => {
                    if (cell.hidden) return null;
                    return (
                      <td
                        key={cIdx}
                        colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                        rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                        style={{
                          backgroundColor:
                            cell.bgColor ||
                            (rIdx === 0 ? "#E2E8F0" : "#FFFFFF"),
                        }}
                        className="border border-slate-300/90 px-1.5 py-0.5 align-middle text-slate-900 break-words"
                      >
                        {cell.paragraphs.map((p) =>
                          renderEditablePara(p, 12, "left", true)
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    const isDarkFill =
      el.fillColor &&
      (() => {
        const hex = el.fillColor.replace("#", "");
        if (hex.length !== 6) return false;
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        return r * 0.299 + g * 0.587 + b * 0.114 < 128;
      })();

    const defaultFontPt =
      el.placeholder === "title" || el.placeholder === "ctrTitle"
        ? 32
        : el.placeholder === "subTitle"
        ? 20
        : 16;
    const defaultAlign: React.CSSProperties["textAlign"] =
      el.placeholder === "ctrTitle" ? "center" : "left";

    return (
      <div
        key={idx}
        style={{
          ...style,
          backgroundColor: el.fillColor || undefined,
          border: el.borderColor ? `1px solid ${el.borderColor}` : undefined,
          borderRadius: el.rounded ? `${Math.max(3, 10 * ptScale)}px` : undefined,
          padding: `${Math.max(1, 4 * ptScale)}px ${Math.max(2, 6 * ptScale)}px`,
          color: isDarkFill ? "#F8FAFC" : "#0F172A",
        }}
        className={`overflow-visible ${interactive ? "select-text" : "select-none"}`}
      >
        {el.paragraphs.map((p) =>
          renderEditablePara(p, defaultFontPt, defaultAlign, false)
        )}
      </div>
    );
  };

  return (
    <div
      style={{
        width: `${pixelWidth}px`,
        height: `${pixelHeight}px`,
        backgroundColor: slide.bgColor || "#FFFFFF",
        backgroundImage: slide.bgImageUrl
          ? `url(${slide.bgImageUrl})`
          : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
        fontFamily: "var(--prose-font-family)",
      }}
      className="relative overflow-hidden rounded-lg shadow-lg border border-black/10 shrink-0"
    >
      {slide.elements.map(renderElement)}
    </div>
  );
};

export const PptxWorkspace: React.FC<PptxWorkspaceProps> = ({
  filePath,
  onDirtyChange,
  onNotify,
}) => {
  const { resolvedLang } = useI18n();
  const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";

  const posKey = `file:${filePath}`;
  const [pres, setPres] = useState<PptxPresentation | null>(null);
  const [slides, setSlides] = useState<PptxSlide[]>([]);
  const [initialOrderIds, setInitialOrderIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(() => getViewPosition(posKey)?.pptSlideIdx ?? 0);
  const [showThumbs, setShowThumbs] = useState(true);
  const [showNotes, setShowNotes] = useState(false);
  const [zoom, setZoom] = useState(() => getViewPosition(posKey)?.pptZoom ?? 100);
  const [fullscreen, setFullscreen] = useState(false);
  const posReadyRef = useRef(false);

  // L1 lossless editing state
  const [textEdits, setTextEdits] = useState<Record<string, string>>({});
  const [notesEdits, setNotesEdits] = useState<Record<string, string>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragSlideIdx, setDragSlideIdx] = useState<number | null>(null);

  // Find & Replace across slides
  const [searchOpen, setSearchOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ w: 860, h: 520 });

  const orderChanged = useMemo(() => {
    const curIds = slides.map((s) => s.relId);
    if (curIds.length !== initialOrderIds.length) return true;
    return curIds.some((id, i) => id !== initialOrderIds[i]);
  }, [slides, initialOrderIds]);

  const changeCount =
    Object.keys(textEdits).length +
    Object.keys(notesEdits).length +
    (orderChanged ? 1 : 0);
  const isDirty = changeCount > 0;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty]);

  const loadPresentation = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await readPptxPresentation(filePath);
      setPres(res);
      setSlides(res.slides);
      setInitialOrderIds(res.slides.map((s) => s.relId));
      setTextEdits({});
      setNotesEdits({});
      setEditingKey(null);
      setSlideIdx((prev) => Math.min(prev, Math.max(0, res.slides.length - 1)));
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [filePath]);

  useEffect(() => {
    posReadyRef.current = false;
    const saved = getViewPosition(posKey);
    setSlideIdx(saved?.pptSlideIdx ?? 0);
    if (typeof saved?.pptZoom === "number") setZoom(saved.pptZoom);
    loadPresentation().then(() => {
      posReadyRef.current = true;
    });
  }, [loadPresentation, posKey]);

  useEffect(() => {
    if (!posReadyRef.current || slides.length === 0) return;
    saveViewPosition(posKey, { pptSlideIdx: slideIdx, pptZoom: zoom });
  }, [posKey, slideIdx, zoom, slides.length]);

  // Ctrl / Cmd + Wheel (and trackpad pinch) proportional slide zoom
  useEffect(() => {
    const el = stageRef.current;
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
  }, [loading, pres, fullscreen]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setStageSize({
          w: Math.max(320, entry.contentRect.width - 48),
          h: Math.max(220, entry.contentRect.height - 48),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [pres, showThumbs, showNotes, fullscreen]);

  const handleSave = useCallback(
    async (saveAs = false) => {
      if (!pres || saving) return;
      if (!saveAs && !isDirty) {
        onNotify?.(isZh ? "演示文稿暂无修改" : "No pending edits");
        return;
      }

      let targetPath = filePath;
      if (saveAs) {
        const defaultName = filePath.split(/[\\/]/).pop() || "presentation.pptx";
        const picked = await saveFileDialog(
          isZh ? "另存为 PPT 演示文稿" : "Save Presentation As",
          defaultName,
          ["pptx"]
        );
        if (!picked) return;
        targetPath = picked.toLowerCase().endsWith(".pptx") ? picked : `${picked}.pptx`;
      }

      setSaving(true);
      try {
        const textEditList = Object.entries(textEdits).map(([key, newText]) => {
          const splitAt = key.lastIndexOf("::");
          return {
            slidePath: key.slice(0, splitAt),
            paraIdx: Number(key.slice(splitAt + 2)),
            newText,
          };
        });
        const notesEditList = Object.entries(notesEdits).map(([notesPath, newNotes]) => ({
          notesPath,
          newNotes,
        }));
        const canRewriteOrder =
          orderChanged && slides.every((s) => Boolean(s.relId));

        await savePptxEdits(filePath, targetPath, {
          orderedRelIds: canRewriteOrder ? slides.map((s) => s.relId) : null,
          textEdits: textEditList,
          notesEdits: notesEditList,
        });

        if (targetPath === filePath) {
          await loadPresentation();
          onNotify?.(
            isZh ? "已无损保存到原 PPT 文件" : "Saved changes losslessly"
          );
        } else {
          onNotify?.(
            isZh
              ? `已另存为 ${targetPath.split(/[\\/]/).pop()}`
              : `Saved copy as ${targetPath.split(/[\\/]/).pop()}`
          );
        }
      } catch (err) {
        onNotify?.(isZh ? `保存 PPT 失败: ${err}` : `Save failed: ${err}`);
      } finally {
        setSaving(false);
      }
    },
    [
      pres,
      saving,
      isDirty,
      filePath,
      isZh,
      textEdits,
      notesEdits,
      orderChanged,
      slides,
      loadPresentation,
      onNotify,
    ]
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

  // Keyboard navigation & Find shortcut
  useEffect(() => {
    if (!pres) return;
    const onKey = (e: KeyboardEvent) => {
      if (!stageRef.current || stageRef.current.offsetParent === null) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 30);
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || (fullscreen && e.key === " ")) {
        e.preventDefault();
        setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        e.preventDefault();
        setSlideIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Escape" && fullscreen) {
        e.preventDefault();
        setFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pres, slides.length, fullscreen]);

  const moveSlide = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= slides.length || fromIdx === toIdx) return;
    setSlides((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    if (slideIdx === fromIdx) {
      setSlideIdx(toIdx);
    } else if (fromIdx < slideIdx && toIdx >= slideIdx) {
      setSlideIdx(slideIdx - 1);
    } else if (fromIdx > slideIdx && toIdx <= slideIdx) {
      setSlideIdx(slideIdx + 1);
    }
  };

  const deleteSlide = (idx: number) => {
    if (slides.length <= 1) {
      onNotify?.(isZh ? "至少需要保留一页幻灯片" : "Must keep at least one slide");
      return;
    }
    setSlides((prev) => prev.filter((_, i) => i !== idx));
    setSlideIdx((cur) => {
      if (idx < cur) return cur - 1;
      if (cur >= slides.length - 1) return Math.max(0, slides.length - 2);
      return cur;
    });
  };

  const matchLocations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as { slideIdx: number; localIdx: number }[];
    const list: { slideIdx: number; localIdx: number }[] = [];
    for (let sIdx = 0; sIdx < slides.length; sIdx++) {
      const s = slides[sIdx];
      let localIdx = 0;
      const collectText = (t: string) => {
        const low = t.toLowerCase();
        let pos = 0;
        while ((pos = low.indexOf(q, pos)) !== -1) {
          list.push({ slideIdx: sIdx, localIdx });
          localIdx += 1;
          pos += q.length;
        }
      };
      for (const el of s.elements) {
        for (const p of el.paragraphs) {
          const k = makeEditKey(s.slidePath, p.paraIdx);
          collectText(textEdits[k] !== undefined ? textEdits[k] : getPptxParaText(p));
        }
        if (el.tableRows) {
          for (const row of el.tableRows) {
            for (const cell of row) {
              if (!cell.hidden) {
                for (const p of cell.paragraphs) {
                  const k = makeEditKey(s.slidePath, p.paraIdx);
                  collectText(textEdits[k] !== undefined ? textEdits[k] : getPptxParaText(p));
                }
              }
            }
          }
        }
      }
    }
    return list;
  }, [slides, textEdits, searchQuery]);

  const matchCount = matchLocations.length;

  useEffect(() => {
    setActiveMatchIdx(0);
  }, [searchQuery]);

  // Auto-jump to the slide containing the active match & highlight it in orange
  useEffect(() => {
    if (matchLocations.length === 0) return;
    const clamped =
      ((activeMatchIdx % matchLocations.length) + matchLocations.length) %
      matchLocations.length;
    const loc = matchLocations[clamped];
    if (loc.slideIdx !== slideIdx) {
      setSlideIdx(loc.slideIdx);
      return;
    }
    const stage = stageRef.current;
    if (!stage) return;
    const marks = Array.from(
      stage.querySelectorAll<HTMLElement>('mark[data-np-ppt-match="true"]')
    );
    marks.forEach((m, idx) => {
      if (idx === loc.localIdx) {
        m.style.backgroundColor = "#f97316";
        m.style.color = "#ffffff";
        m.style.boxShadow = "0 0 0 2px rgba(249, 115, 22, 0.5)";
        m.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      } else {
        m.style.backgroundColor = "";
        m.style.color = "";
        m.style.boxShadow = "";
      }
    });
  }, [matchLocations, activeMatchIdx, slideIdx]);

  const jumpMatch = useCallback(
    (delta: number) => {
      if (matchLocations.length === 0) return;
      setActiveMatchIdx(
        (prev) => (prev + delta + matchLocations.length) % matchLocations.length
      );
    },
    [matchLocations.length]
  );

  const handleReplaceAll = () => {
    const q = searchQuery.trim();
    if (!q) return;
    const regex = new RegExp(escapeRegExp(q), "gi");
    const nextTextEdits = { ...textEdits };
    let totalHits = 0;

    const processPara = (slidePath: string, p: PptxParagraph) => {
      const k = makeEditKey(slidePath, p.paraIdx);
      const orig = getPptxParaText(p);
      const cur = nextTextEdits[k] !== undefined ? nextTextEdits[k] : orig;
      const hits = cur.match(regex);
      if (!hits || hits.length === 0) return;
      const updated = cur.replace(regex, replaceQuery);
      if (updated === orig) delete nextTextEdits[k];
      else nextTextEdits[k] = updated;
      totalHits += hits.length;
    };

    for (const s of slides) {
      for (const el of s.elements) {
        el.paragraphs.forEach((p) => processPara(s.slidePath, p));
        if (el.tableRows) {
          for (const row of el.tableRows) {
            for (const cell of row) {
              if (!cell.hidden) {
                cell.paragraphs.forEach((p) => processPara(s.slidePath, p));
              }
            }
          }
        }
      }
    }

    if (totalHits === 0) {
      onNotify?.(isZh ? "未找到可替换的内容" : "No matches to replace");
      return;
    }
    setTextEdits(nextTextEdits);
    onNotify?.(
      isZh
        ? `已替换 ${totalHits} 处，按 ⌘/Ctrl+S 无损保存`
        : `Replaced ${totalHits} occurrence(s)`
    );
  };

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-xs text-[var(--text-muted)] gap-2 bg-[var(--bg-app)]">
        <Presentation className="w-6 h-6 animate-pulse text-orange-500" />
        <span>{isZh ? "正在极速解析 PPT 演示文稿..." : "Opening PowerPoint deck..."}</span>
      </div>
    );
  }

  if (error || !pres || slides.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3 bg-[var(--bg-app)]">
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          {isZh ? "无法直接打开此 PPT 文件" : "Cannot open this presentation"}
        </div>
        <p className="text-xs text-[var(--text-muted)] max-w-md">
          {error || (isZh ? "演示文稿中没有可显示的幻灯片" : "No slides found")}
        </p>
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

  const safeIdx = Math.min(slideIdx, slides.length - 1);
  const currentSlide = slides[safeIdx];
  const ratio = pres.aspectRatio || 16 / 9;
  const fitWidth = Math.min(stageSize.w, stageSize.h * ratio);
  const renderWidth = Math.max(260, (fitWidth * zoom) / 100);
  const canReorder = slides.every((s) => Boolean(s.relId));

  const currentNotesValue = currentSlide.notesPath
    ? notesEdits[currentSlide.notesPath] !== undefined
      ? notesEdits[currentSlide.notesPath]
      : currentSlide.notes || ""
    : currentSlide.notes || "";

  if (fullscreen) {
    const fsW = Math.min(window.innerWidth - 40, (window.innerHeight - 64) * ratio);
    return (
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
          }
        }}
        className="fixed inset-0 z-[100] bg-slate-950 flex flex-col items-center justify-center select-none"
      >
        <SlideCanvas
          slide={currentSlide}
          widthPt={pres.widthPt}
          aspectRatio={ratio}
          pixelWidth={Math.max(360, fsW)}
          interactive={false}
          textEdits={textEdits}
          isZh={isZh}
        />
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/65 text-white/90 text-xs backdrop-blur-md border border-white/15">
          <button
            disabled={safeIdx <= 0}
            onClick={(e) => {
              e.stopPropagation();
              setSlideIdx((i) => Math.max(0, i - 1));
            }}
            className="p-1 hover:bg-white/15 rounded disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono px-1">
            {safeIdx + 1} / {slides.length}
          </span>
          <button
            disabled={safeIdx >= slides.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              setSlideIdx((i) => Math.min(slides.length - 1, i + 1));
            }}
            className="p-1 hover:bg-white/15 rounded disabled:opacity-30 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="w-px h-3.5 bg-white/25 mx-0.5" />
          <button
            onClick={(e) => {
              e.stopPropagation();
              setFullscreen(false);
            }}
            className="flex items-center gap-1 px-2 py-0.5 rounded hover:bg-white/15 cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
            {isZh ? "退出放映 (Esc)" : "Exit (Esc)"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[var(--bg-app)] min-h-0">
      {/* Toolbar */}
      <div className="h-9 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs shrink-0 select-none">
        <div className="flex items-center gap-1.5 min-w-0">
          <Tooltip label={showThumbs ? (isZh ? "收起缩略图栏" : "Hide thumbnails") : (isZh ? "展开缩略图栏" : "Show thumbnails")}>
            <button
              onClick={() => setShowThumbs((v) => !v)}
              className={`p-1.5 rounded-md cursor-pointer ${
                showThumbs
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

          <Tooltip label={isZh ? "上一页 (←)" : "Previous (←)"}>
            <button
              disabled={safeIdx <= 0}
              onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </Tooltip>
          <span className="font-mono text-[11px] text-[var(--text-primary)] px-1 shrink-0">
            {safeIdx + 1} / {slides.length}
          </span>
          <Tooltip label={isZh ? "下一页 (→)" : "Next (→)"}>
            <button
              disabled={safeIdx >= slides.length - 1}
              onClick={() => setSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </Tooltip>

          {isDirty && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-semibold shrink-0">
              {isZh ? `待保存 ${changeCount} 项` : `${changeCount} unsaved`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isDirty && (
            <Tooltip label={isZh ? "撤销全部未保存修改" : "Discard all edits"}>
              <button
                onClick={() => {
                  if (pres) setSlides(pres.slides);
                  setTextEdits({});
                  setNotesEdits({});
                  setEditingKey(null);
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

          <Tooltip label={isZh ? "另存为新 PPT (.pptx)" : "Save As (.pptx)"}>
            <button
              disabled={saving}
              onClick={() => handleSave(true)}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] disabled:opacity-40 cursor-pointer"
            >
              <SaveAll className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

          <Tooltip label={isZh ? "全稿查找替换 (⌘F)" : "Find & Replace (⌘F)"}>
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
              onClick={() => setZoom((z) => Math.max(50, z - 15))}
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
              onClick={() => setZoom((z) => Math.min(250, z + 15))}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

          <Tooltip label={isZh ? "演讲者备注（支持直接编辑）" : "Speaker notes (editable)"}>
            <button
              onClick={() => setShowNotes((v) => !v)}
              className={`p-1.5 rounded-md cursor-pointer ${
                showNotes
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <StickyNote className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={isZh ? "全屏放映" : "Fullscreen slideshow"}>
            <button
              onClick={() => setFullscreen(true)}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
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
        <div className="px-3 py-1.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-1.5 text-xs shrink-0">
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
              placeholder={isZh ? "搜索全部幻灯片文字..." : "Find across all slides..."}
              className="w-44 bg-transparent text-xs text-[var(--text-primary)] outline-none"
            />
            {searchQuery.trim() && (
              <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                {matchCount > 0
                  ? `${((activeMatchIdx % matchCount) + matchCount) % matchCount + 1} / ${matchCount}`
                  : "0 / 0"}
              </span>
            )}
          </div>

          <Tooltip label={isZh ? "上一个 (Shift+Enter)" : "Previous (Shift+Enter)"}>
            <button
              disabled={matchCount === 0}
              onClick={() => jumpMatch(-1)}
              className="p-1 rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "下一个 (Enter)" : "Next (Enter)"}>
            <button
              disabled={matchCount === 0}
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

      {/* Body: Reorderable Thumbnail Strip + Editable Slide Stage + Editable Notes */}
      <div className="flex-1 flex min-h-0">
        {showThumbs && (
          <div className="w-52 shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] overflow-y-auto p-2.5 space-y-2.5 select-none">
            {slides.map((s, idx) => {
              const active = idx === safeIdx;
              return (
                <div
                  key={`${s.slidePath}-${s.relId}`}
                  draggable={canReorder}
                  onDragStart={() => setDragSlideIdx(idx)}
                  onDragOver={(e) => {
                    if (canReorder && dragSlideIdx !== null) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragSlideIdx !== null && dragSlideIdx !== idx) {
                      moveSlide(dragSlideIdx, idx);
                    }
                    setDragSlideIdx(null);
                  }}
                  onDragEnd={() => setDragSlideIdx(null)}
                  onClick={() => setSlideIdx(idx)}
                  className={`group relative w-full flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-all cursor-pointer ${
                    active
                      ? "bg-[var(--accent-soft)] border-[var(--accent)]"
                      : "bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                  } ${dragSlideIdx === idx ? "opacity-50" : ""}`}
                >
                  {/* Hover quick slide-order & delete actions */}
                  {canReorder && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute top-1.5 right-1.5 z-10 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity bg-[var(--bg-surface)]/95 border border-[var(--border-subtle)] rounded-md p-0.5 shadow-sm"
                    >
                      <button
                        disabled={idx === 0}
                        onClick={() => moveSlide(idx, idx - 1)}
                        title={isZh ? "上移一页" : "Move up"}
                        className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        disabled={idx === slides.length - 1}
                        onClick={() => moveSlide(idx, idx + 1)}
                        title={isZh ? "下移一页" : "Move down"}
                        className="p-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        disabled={slides.length <= 1}
                        onClick={() => deleteSlide(idx)}
                        title={isZh ? "删除此页" : "Delete slide"}
                        className="p-0.5 rounded hover:bg-red-500/15 text-[var(--text-secondary)] hover:text-red-500 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  <div className="pointer-events-none">
                    <SlideCanvas
                      slide={s}
                      widthPt={pres.widthPt}
                      aspectRatio={ratio}
                      pixelWidth={160}
                      interactive={false}
                      textEdits={textEdits}
                      isZh={isZh}
                    />
                  </div>
                  <div className="w-full flex items-center justify-between text-[10px] text-[var(--text-muted)] px-0.5">
                    <span className="font-mono">{idx + 1}</span>
                    <span className="truncate ml-1.5">{s.title}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div
            ref={stageRef}
            data-review-page={`slide:${currentSlide.index + 1}`}
            onClick={() => setEditingKey(null)}
            className="flex-1 overflow-auto flex flex-col items-center justify-center p-6 bg-[var(--bg-app)]"
          >
            <SlideCanvas
              slide={currentSlide}
              widthPt={pres.widthPt}
              aspectRatio={ratio}
              pixelWidth={renderWidth}
              interactive={true}
              textEdits={textEdits}
              searchQuery={searchQuery}
              editingKey={editingKey}
              onStartEdit={(k) => setEditingKey(k)}
              onCommitEdit={(k, orig, next) => {
                setEditingKey(null);
                setTextEdits((prev) => {
                  const copy = { ...prev };
                  if (next === orig) delete copy[k];
                  else copy[k] = next;
                  return copy;
                });
              }}
              onCancelEdit={() => setEditingKey(null)}
              isZh={isZh}
            />
          </div>

          {showNotes && (
            <div className="h-32 shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 flex flex-col gap-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  {isZh
                    ? `第 ${safeIdx + 1} 页演讲者备注`
                    : `Slide ${safeIdx + 1} Speaker Notes`}
                </span>
                {!currentSlide.notesPath && (
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {isZh
                      ? "此页原文件未包含备注节点（只读）"
                      : "No notes XML in source slide (read-only)"}
                  </span>
                )}
              </div>
              {currentSlide.notesPath ? (
                <textarea
                  value={currentNotesValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    const np = currentSlide.notesPath!;
                    const orig = currentSlide.notes || "";
                    setNotesEdits((prev) => {
                      const next = { ...prev };
                      if (val === orig) delete next[np];
                      else next[np] = val;
                      return next;
                    });
                  }}
                  placeholder={isZh ? "输入演讲者备注..." : "Edit speaker notes..."}
                  className="flex-1 w-full resize-none rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] focus:border-[var(--accent)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none leading-relaxed"
                />
              ) : (
                <div className="flex-1 overflow-y-auto text-[var(--text-muted)] whitespace-pre-wrap leading-relaxed">
                  {currentSlide.notes || (isZh ? "本页暂无演讲者备注" : "No speaker notes")}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
