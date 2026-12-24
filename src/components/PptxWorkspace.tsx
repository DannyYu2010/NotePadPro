import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  PanelLeft,
  StickyNote,
  ExternalLink,
  Presentation,
  Eye,
} from "lucide-react";
import { openPathExternally, readPptxPresentation } from "../api/tauri";
import { Tooltip } from "./Tooltip";
import type { PptxElement, PptxPresentation, PptxSlide } from "../types";

interface PptxWorkspaceProps {
  filePath: string;
  onNotify?: (msg: string) => void;
}

/**
 * Renders a single PPTX slide at any pixel width with exact proportional typography & coordinates.
 */
const SlideCanvas: React.FC<{
  slide: PptxSlide;
  widthPt: number;
  aspectRatio: number;
  pixelWidth: number;
  interactive?: boolean;
}> = ({ slide, widthPt, aspectRatio, pixelWidth, interactive = true }) => {
  const pixelHeight = pixelWidth / (aspectRatio || 16 / 9);
  // 1 pt in original slide maps to (pixelWidth / widthPt) CSS px
  const ptScale = pixelWidth / (widthPt || 960);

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
                        {cell.paragraphs.map((p, pIdx) => (
                          <div
                            key={pIdx}
                            style={{
                              textAlign:
                                (p.align as React.CSSProperties["textAlign"]) ||
                                "left",
                            }}
                          >
                            {p.runs.map((r, runIdx) => (
                              <span
                                key={runIdx}
                                style={{
                                  color: r.color || undefined,
                                  fontSize: r.fontSizePt
                                    ? `${Math.max(5, r.fontSizePt * ptScale)}px`
                                    : undefined,
                                }}
                                className={`${r.bold ? "font-bold" : ""} ${
                                  r.italic ? "italic" : ""
                                }`}
                              >
                                {r.text}
                              </span>
                            ))}
                          </div>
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
    }

    // Text box or decorative shape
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
        className={`overflow-hidden ${interactive ? "select-text" : "select-none"}`}
      >
        {el.paragraphs.map((p, pIdx) => {
          const defaultFontPt =
            el.placeholder === "title" || el.placeholder === "ctrTitle"
              ? 32
              : el.placeholder === "subTitle"
              ? 20
              : 16;
          return (
            <div
              key={pIdx}
              style={{
                textAlign:
                  (p.align as React.CSSProperties["textAlign"]) ||
                  (el.placeholder === "ctrTitle" ? "center" : "left"),
                paddingLeft: p.bullet
                  ? `${Math.max(4, (p.level + 1) * 14 * ptScale)}px`
                  : p.level > 0
                  ? `${p.level * 12 * ptScale}px`
                  : undefined,
                marginBottom: `${Math.max(1, 5 * ptScale)}px`,
                lineHeight: 1.32,
              }}
              className="relative break-words whitespace-pre-wrap"
            >
              {p.bullet && (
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
              {p.runs.map((r, rIdx) => {
                const fontPx = Math.max(
                  4,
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
                    {r.text}
                  </span>
                );
              })}
            </div>
          );
        })}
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
  onNotify,
}) => {
  const [pres, setPres] = useState<PptxPresentation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [showThumbs, setShowThumbs] = useState(true);
  const [showNotes, setShowNotes] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [fullscreen, setFullscreen] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ w: 860, h: 520 });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSlideIdx(0);
    readPptxPresentation(filePath)
      .then((res) => {
        if (!cancelled) setPres(res);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filePath]);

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

  // Keyboard slide navigation (Left/Right/Up/Down/Space + Esc to exit fullscreen)
  useEffect(() => {
    if (!pres) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || (fullscreen && e.key === " ")) {
        e.preventDefault();
        setSlideIdx((i) => Math.min(pres.slides.length - 1, i + 1));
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
  }, [pres, fullscreen]);

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-xs text-[var(--text-muted)] gap-2 bg-[var(--bg-app)]">
        <Presentation className="w-6 h-6 animate-pulse text-orange-500" />
        <span>正在极速解析 PPT 演示文稿...</span>
      </div>
    );
  }

  if (error || !pres || pres.slides.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3 bg-[var(--bg-app)]">
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          无法直接预览此 PPT 文件
        </div>
        <p className="text-xs text-[var(--text-muted)] max-w-md">
          {error || "演示文稿中没有可显示的幻灯片"}
        </p>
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

  const currentSlide = pres.slides[Math.min(slideIdx, pres.slides.length - 1)];
  const ratio = pres.aspectRatio || 16 / 9;

  // Fit slide neatly inside stage while respecting user zoom
  const fitWidth = Math.min(stageSize.w, stageSize.h * ratio);
  const renderWidth = Math.max(260, (fitWidth * zoom) / 100);

  if (fullscreen) {
    const fsW = Math.min(window.innerWidth - 40, (window.innerHeight - 64) * ratio);
    return (
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setSlideIdx((i) => Math.min(pres.slides.length - 1, i + 1));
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
        />
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/65 text-white/90 text-xs backdrop-blur-md border border-white/15">
          <button
            disabled={slideIdx <= 0}
            onClick={(e) => {
              e.stopPropagation();
              setSlideIdx((i) => Math.max(0, i - 1));
            }}
            className="p-1 hover:bg-white/15 rounded disabled:opacity-30 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono px-1">
            {slideIdx + 1} / {pres.slides.length}
          </span>
          <button
            disabled={slideIdx >= pres.slides.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              setSlideIdx((i) => Math.min(pres.slides.length - 1, i + 1));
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
            退出放映 (Esc)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[var(--bg-app)] min-h-0">
      {/* Clean Icon-First Toolbar */}
      <div className="h-9 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs shrink-0 select-none">
        <div className="flex items-center gap-1.5">
          <Tooltip label={showThumbs ? "收起缩略图栏" : "展开缩略图栏"}>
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
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-500/12 text-orange-600 dark:text-orange-400 text-[11px] font-medium">
            <Eye className="w-3 h-3" />
            PPT 只读阅读
          </span>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-1" />

          <Tooltip label="上一页 (←)">
            <button
              disabled={slideIdx <= 0}
              onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </Tooltip>
          <span className="font-mono text-[11px] text-[var(--text-primary)] px-1">
            {slideIdx + 1} / {pres.slides.length}
          </span>
          <Tooltip label="下一页 (→)">
            <button
              disabled={slideIdx >= pres.slides.length - 1}
              onClick={() => setSlideIdx((i) => Math.min(pres.slides.length - 1, i + 1))}
              className="p-1 rounded hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>

        <div className="flex items-center gap-1">
          <Tooltip label="缩小">
            <button
              onClick={() => setZoom((z) => Math.max(60, z - 15))}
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
          <Tooltip label="放大">
            <button
              onClick={() => setZoom((z) => Math.min(180, z + 15))}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

          <Tooltip label="演讲者备注">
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

          <Tooltip label="全屏放映">
            <button
              onClick={() => setFullscreen(true)}
              className="p-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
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

      {/* Body: Thumbnail Strip + Scalable Slide Stage + Optional Notes */}
      <div className="flex-1 flex min-h-0">
        {showThumbs && (
          <div className="w-48 shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] overflow-y-auto p-2.5 space-y-2.5 select-none">
            {pres.slides.map((s, idx) => {
              const active = idx === slideIdx;
              return (
                <button
                  key={s.index}
                  onClick={() => setSlideIdx(idx)}
                  className={`w-full flex flex-col items-center gap-1 p-1.5 rounded-lg border transition-all cursor-pointer ${
                    active
                      ? "bg-[var(--accent-soft)] border-[var(--accent)]"
                      : "bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="pointer-events-none">
                    <SlideCanvas
                      slide={s}
                      widthPt={pres.widthPt}
                      aspectRatio={ratio}
                      pixelWidth={148}
                      interactive={false}
                    />
                  </div>
                  <div className="w-full flex items-center justify-between text-[10px] text-[var(--text-muted)] px-0.5">
                    <span className="font-mono">{idx + 1}</span>
                    <span className="truncate ml-1.5">{s.title}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div
            ref={stageRef}
            className="flex-1 overflow-auto flex items-center justify-center p-6 bg-[var(--bg-app)]"
          >
            <SlideCanvas
              slide={currentSlide}
              widthPt={pres.widthPt}
              aspectRatio={ratio}
              pixelWidth={renderWidth}
            />
          </div>

          {showNotes && (
            <div className="h-28 shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 overflow-y-auto text-xs">
              <div className="text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                第 {slideIdx + 1} 页演讲者备注
              </div>
              <div className="text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                {currentSlide.notes || "本页暂无演讲者备注"}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
