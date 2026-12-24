import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ZoomIn,
  ZoomOut,
  Search,
  Printer,
  ExternalLink,
  BookOpen,
  X,
  AlignJustify,
  Maximize2,
  Eye,
} from "lucide-react";
import { openPathExternally, readDocxDocument } from "../api/tauri";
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
  onNotify?: (msg: string) => void;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
        className="bg-amber-300/80 text-slate-900 rounded-xs px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

const RenderRun: React.FC<{ run: DocxRun; searchQuery: string }> = ({
  run,
  searchQuery,
}) => {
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
    style.fontSize = `${(run.fontSizePt * 1.333).toFixed(1)}px`;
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

const RenderParagraph: React.FC<{
  para: DocxParagraph;
  searchQuery: string;
  listIndex?: number;
}> = ({ para, searchQuery, listIndex }) => {
  const isEmpty =
    para.runs.length === 0 ||
    para.runs.every((r) => !r.imageDataUrl && !r.isBreak && !r.text);

  if (isEmpty) {
    return <div className="h-3" />;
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
      ? "text-2xl font-bold mt-6 mb-3 pb-1.5 border-b border-slate-200/80"
      : para.headingLevel === 2
      ? "text-xl font-bold mt-5 mb-2.5"
      : para.headingLevel === 3
      ? "text-lg font-semibold mt-4 mb-2"
      : para.headingLevel === 4
      ? "text-base font-semibold mt-3.5 mb-1.5"
      : para.headingLevel
      ? "text-sm font-semibold mt-3 mb-1"
      : "my-2 leading-[1.78]";

  const wrapperStyle: React.CSSProperties = {};
  if (para.shading) {
    wrapperStyle.backgroundColor = para.shading;
    wrapperStyle.padding = "8px 12px";
    wrapperStyle.borderRadius = "8px";
  }
  if (para.listKind) {
    wrapperStyle.paddingLeft = `${(para.listLevel + 1) * 1.4}rem`;
  }

  return (
    <div
      id={para.id || undefined}
      style={wrapperStyle}
      className={`${headingCls} ${alignCls} ${
        para.isQuote
          ? "border-l-[3.5px] border-blue-500 pl-3.5 py-1 bg-slate-50/80 rounded-r-md"
          : ""
      } ${para.listKind ? "relative" : ""} break-words`}
    >
      {para.listKind && (
        <span
          style={{ left: `${para.listLevel * 1.4 + 0.3}rem` }}
          className="absolute text-slate-500 select-none font-medium"
        >
          {para.listKind === "number" ? `${listIndex ?? 1}.` : "•"}
        </span>
      )}
      {para.runs.map((run, idx) => (
        <RenderRun key={idx} run={run} searchQuery={searchQuery} />
      ))}
    </div>
  );
};

export const DocxWorkspace: React.FC<DocxWorkspaceProps> = ({
  filePath,
  jumpHeadingId,
  onOutlineChange,
  onNotify,
}) => {
  const [doc, setDoc] = useState<DocxDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(100);
  const [widePage, setWidePage] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    readDocxDocument(filePath)
      .then((res) => {
        if (cancelled) return;
        setDoc(res);
        onOutlineChange?.(res.outline);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(String(err));
        onOutlineChange?.([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filePath]);

  useEffect(() => {
    if (!jumpHeadingId) return;
    const el = document.getElementById(jumpHeadingId);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [jumpHeadingId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 30);
      } else if (e.key === "Escape" && searchOpen) {
        setSearchOpen(false);
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen]);

  const matchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !doc) return 0;
    let total = 0;
    const countInPara = (p: DocxParagraph) => {
      const txt = p.runs.map((r) => r.text).join("").toLowerCase();
      let pos = 0;
      while ((pos = txt.indexOf(q, pos)) !== -1) {
        total += 1;
        pos += q.length;
      }
    };
    for (const b of doc.blocks) {
      if (b.kind === "paragraph") countInPara(b);
      else if (b.kind === "table") {
        for (const row of b.rows) {
          for (const cell of row) {
            if (!cell.hidden) cell.paragraphs.forEach(countInPara);
          }
        }
      }
    }
    return total;
  }, [doc, searchQuery]);

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-xs text-[var(--text-muted)] gap-2 bg-[var(--bg-app)]">
        <BookOpen className="w-6 h-6 animate-pulse text-[var(--accent)]" />
        <span>正在极速解析 Word 文档...</span>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3 bg-[var(--bg-app)]">
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          无法直接预览此 Word 文件
        </div>
        <p className="text-xs text-[var(--text-muted)] max-w-md">{error}</p>
        <button
          onClick={() => openPathExternally(filePath).catch((e) => onNotify?.(String(e)))}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          用系统默认程序打开
        </button>
      </div>
    );
  }

  // Track numbered list counters per indent level
  const listCounters: Record<number, number> = {};

  return (
    <div className="h-full flex flex-col bg-[var(--bg-app)] min-h-0">
      {/* Clean Icon-First Read-Only Toolbar */}
      <div className="np-no-print h-9 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs shrink-0 select-none">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/12 text-blue-600 dark:text-blue-400 text-[11px] font-medium">
            <Eye className="w-3 h-3" />
            Word 只读阅读
          </span>
          <span className="text-[11px] text-[var(--text-muted)] ml-1">
            {doc.wordCount} 字 · {doc.paragraphCount} 段
          </span>
        </div>

        <div className="flex items-center gap-1">
          {searchOpen && (
            <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--accent)] mr-1">
              <Search className="w-3 h-3 text-[var(--text-muted)]" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="页内搜索..."
                className="w-32 bg-transparent text-xs text-[var(--text-primary)] outline-none"
              />
              {searchQuery.trim() && (
                <span className="text-[10px] font-mono text-[var(--text-muted)]">
                  {matchCount} 处
                </span>
              )}
              <button
                onClick={() => {
                  setSearchOpen(false);
                  setSearchQuery("");
                }}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <Tooltip label="文档内搜索 (⌘F)">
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

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

          <Tooltip label="缩小文字">
            <button
              onClick={() => setZoom((z) => Math.max(70, z - 10))}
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
          <Tooltip label="放大文字">
            <button
              onClick={() => setZoom((z) => Math.min(180, z + 10))}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip label={widePage ? "切换标准纸张宽度" : "切换宽屏阅读"}>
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

          <Tooltip label="打印 / 导出 PDF">
            <button
              onClick={() => window.print()}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <Tooltip label="用系统默认程序打开原文件">
            <button
              onClick={() => openPathExternally(filePath).catch((e) => onNotify?.(String(e)))}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Crisp Paper-Sheet Reading Canvas */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 bg-[var(--bg-app)]"
      >
        <article
          style={{
            fontFamily: "var(--prose-font-family)",
            fontSize: `${(15 * zoom) / 100}px`,
          }}
          className={`np-print-article mx-auto rounded-xl bg-white text-slate-900 shadow-sm border border-[var(--border-subtle)] px-8 sm:px-14 py-10 transition-all ${
            widePage ? "max-w-[1160px]" : "max-w-[820px]"
          }`}
        >
          {doc.blocks.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-400">
              空白 Word 文档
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
                      分页符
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
                  // Reset deeper levels
                  Object.keys(listCounters).forEach((k) => {
                    if (Number(k) > block.listLevel) delete listCounters[Number(k)];
                  });
                } else if (!block.listKind) {
                  Object.keys(listCounters).forEach((k) => delete listCounters[Number(k)]);
                }
                return (
                  <RenderParagraph
                    key={bIdx}
                    para={block}
                    searchQuery={searchQuery}
                    listIndex={listNum}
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
                                className={`border border-slate-300 px-3 py-2 align-top ${
                                  isHeaderRow && !cell.bgColor
                                    ? "bg-slate-50 font-semibold"
                                    : ""
                                }`}
                              >
                                {cell.paragraphs.map((p, pIdx) => (
                                  <RenderParagraph
                                    key={pIdx}
                                    para={p}
                                    searchQuery={searchQuery}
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
  );
};
