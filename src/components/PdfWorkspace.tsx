import React, { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Trash2,
  Type,
  Square,
  Save,
  SaveAll,
  MousePointer2,
  FilePlus2,
  Undo2,
  PenTool,
  Highlighter,
  ArrowUpRight,
  Eraser,
  Sparkles,
  Plus,
} from "lucide-react";
import {
  pickFilesDialog,
  readFileBase64,
  saveBinaryBase64,
  saveFileDialog,
} from "../api/tauri";
import {
  appendStabilizedPoint,
  hitTestStroke,
  recognizeHoldShape,
  renderInkStroke,
  type DrawableBrush,
  type InkBrushType,
  type InkStroke,
} from "../utils/inkEngine";
import { Tooltip } from "./Tooltip";
import { useI18n } from "../i18n";
import { getViewPosition, saveViewPosition } from "../utils/viewPosition";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfWorkspaceProps {
  filePath: string;
  onNotify: (msg: string) => void;
}

type PdfToolMode = "read" | "edit_text" | "draw" | "redact";

type PdfFontStyle = "sans" | "serif" | "kaiti" | "mono";

function resolvePdfFontFamily(style: PdfFontStyle): string {
  switch (style) {
    case "serif":
      return '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", Georgia, serif';
    case "kaiti":
      return '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", serif';
    case "mono":
      return '"SF Mono", Menlo, Consolas, "PingFang SC", monospace';
    default:
      return '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", -apple-system, sans-serif';
  }
}

interface EditableTextBlock {
  id: string;
  pageNumber: number;
  originalText: string;
  text: string;
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  fontSizeRatio: number;
  bold: boolean;
  fontStyle: PdfFontStyle;
  color: string;
  bgColor: string;
  isNew?: boolean;
  modified: boolean;
}

interface RedactBox {
  id: string;
  pageNumber: number;
  nx: number;
  ny: number;
  nw: number;
  nh: number;
}

const INK_COLORS = ["#dc2626", "#2563eb", "#0f172a", "#059669", "#d97706", "#7c3aed"];

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

function sampleColorsFromCanvas(
  canvas: HTMLCanvasElement,
  vx: number,
  vy: number,
  vw: number,
  vh: number
): { bgColor: string; textColor: string } {
  const ctx = canvas.getContext("2d");
  if (!ctx) return { bgColor: "#ffffff", textColor: "#111827" };
  const dpr = canvas.width / Math.max(parseFloat(canvas.style.width) || canvas.width, 1);
  const px = Math.max(0, Math.floor((vx - 2) * dpr));
  const py = Math.max(0, Math.floor((vy - 2) * dpr));
  const pw = Math.min(canvas.width - px, Math.max(4, Math.ceil((vw + 4) * dpr)));
  const ph = Math.min(canvas.height - py, Math.max(4, Math.ceil((vh + 4) * dpr)));
  try {
    const data = ctx.getImageData(px, py, pw, ph).data;
    const r0 = data[0],
      g0 = data[1],
      b0 = data[2];
    const bgColor =
      r0 > 235 && g0 > 235 && b0 > 235 ? "#ffffff" : `rgb(${r0}, ${g0}, ${b0})`;

    let bestLuma = 255;
    let tr = 17,
      tg = 24,
      tb = 39;
    const step = Math.max(1, Math.floor((pw * ph) / 400));
    for (let i = 0; i < data.length; i += 4 * step) {
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma < bestLuma && luma < 170) {
        bestLuma = luma;
        tr = r;
        tg = g;
        tb = b;
      }
    }
    const textColor = bestLuma < 170 ? `rgb(${tr}, ${tg}, ${tb})` : "#111827";
    return { bgColor, textColor };
  } catch {
    return { bgColor: "#ffffff", textColor: "#111827" };
  }
}

export const PdfWorkspace: React.FC<PdfWorkspaceProps> = ({ filePath, onNotify }) => {
  const { t } = useI18n();
  const posKey = `file:${filePath}`;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollRestoreRef = useRef<number | null>(
    getViewPosition(`file:${filePath}`)?.scrollTop ?? null
  );
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const rawPdfBytesRef = useRef<Uint8Array | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const isDrawingRef = useRef(false);

  const [pageNum, setPageNum] = useState(() => getViewPosition(posKey)?.pdfPage ?? 1);
  const [pageCount, setPageCount] = useState(0);
  const [scale, setScale] = useState(() => getViewPosition(posKey)?.pdfScale ?? 1.25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  // Incremented ONLY after pdfDocRef.current is ready so render effect ALWAYS fires!
  const [docVersion, setDocVersion] = useState(0);
  const [canvasSize, setCanvasSize] = useState({ w: 0, h: 0 });

  const [tool, setTool] = useState<PdfToolMode>("read");
  const [textBlocksByPage, setTextBlocksByPage] = useState<
    Record<number, EditableTextBlock[]>
  >({});
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [insertingNewText, setInsertingNewText] = useState(false);

  const [strokesByPage, setStrokesByPage] = useState<Record<number, InkStroke[]>>({});
  const [inkBrush, setInkBrush] = useState<InkBrushType>("fountain");
  const [inkColor, setInkColor] = useState("#dc2626");
  const [inkSize, setInkSize] = useState(3.5);
  const [holdSnap, setHoldSnap] = useState(true);

  const [redacts, setRedacts] = useState<RedactBox[]>([]);
  const [dragRect, setDragRect] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);

  const [saving, setSaving] = useState(false);

  // Persist PDF page & zoom whenever changed
  useEffect(() => {
    if (docVersion === 0 || pageCount === 0) return;
    saveViewPosition(posKey, { pdfPage: pageNum, pdfScale: scale });
  }, [posKey, pageNum, scale, docVersion, pageCount]);

  // Ctrl / Cmd + Wheel (and trackpad pinch) proportional PDF zoom
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const step = Math.abs(e.deltaY) < 15 ? 0.06 : 0.12;
      setScale((s) => {
        const next = e.deltaY < 0 ? s + step : s - step;
        return Number(Math.max(0.5, Math.min(3.0, next)).toFixed(2));
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Restore saved PDF viewport scroll offset once page canvas has sized
  useEffect(() => {
    const targetTop = pendingScrollRestoreRef.current;
    if (targetTop === null || canvasSize.h <= 0) return;
    pendingScrollRestoreRef.current = null;
    requestAnimationFrame(() => {
      if (scrollWrapRef.current) {
        scrollWrapRef.current.scrollTop = targetTop;
      }
    });
  }, [canvasSize.h]);

  // Effect 1: Load PDF bytes from disk (never unmounts canvas!)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const b64 = await readFileBase64(filePath);
        const bytes = base64ToUint8Array(b64);
        rawPdfBytesRef.current = new Uint8Array(bytes);
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
        if (cancelled) return;
        pdfDocRef.current = doc;
        setPageCount(doc.numPages);
        setPageNum((p) => Math.min(Math.max(1, p), doc.numPages));
        setTextBlocksByPage({});
        setStrokesByPage({});
        setRedacts([]);
        setSelectedBlockId(null);
        setDocVersion((v) => v + 1);
      } catch (err) {
        if (!cancelled) setError(String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filePath, reloadTick]);

  // Effect 2: Render active page to permanently-mounted <canvas> + extract clickable text blocks
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const doc = pdfDocRef.current;
      const canvas = canvasRef.current;
      if (!doc || !canvas || docVersion === 0 || pageNum < 1 || pageNum > doc.numPages) {
        return;
      }

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        renderTaskRef.current = null;
      }

      try {
        const page = await doc.getPage(pageNum);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        setCanvasSize({ w: viewport.width, h: viewport.height });

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        const task = page.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
        renderTaskRef.current = null;
        if (cancelled) return;

        const tc = await page.getTextContent();
        if (cancelled) return;

        type RawSpan = {
          str: string;
          x: number;
          y: number;
          w: number;
          h: number;
          fontSize: number;
          fontName: string;
        };
        const spans: RawSpan[] = [];
        for (const item of tc.items) {
          if (!("str" in item)) continue;
          const str = item.str;
          if (!str || !str.trim()) continue;
          const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
          const fontSize = Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12;
          const x = tx[4];
          const baselineY = tx[5];
          const h = fontSize * 1.25;
          const y = baselineY - fontSize * 0.92;
          const w = Math.max(item.width * scale, fontSize * str.length * 0.5);
          spans.push({ str, x, y, w, h, fontSize, fontName: item.fontName || "" });
        }

        spans.sort((a, b) =>
          Math.abs(a.y - b.y) > Math.min(a.fontSize, b.fontSize) * 0.45
            ? a.y - b.y
            : a.x - b.x
        );

        const merged: RawSpan[] = [];
        for (const sp of spans) {
          const prev = merged[merged.length - 1];
          if (
            prev &&
            Math.abs(prev.y - sp.y) < Math.max(prev.fontSize, sp.fontSize) * 0.42 &&
            Math.abs(prev.fontSize - sp.fontSize) < Math.max(prev.fontSize, sp.fontSize) * 0.25 &&
            sp.x - (prev.x + prev.w) < prev.fontSize * 1.6 &&
            sp.x - (prev.x + prev.w) > -prev.fontSize * 0.5
          ) {
            const gap = sp.x - (prev.x + prev.w);
            const needSpace =
              gap > prev.fontSize * 0.22 &&
              /[A-Za-z0-9]$/.test(prev.str) &&
              /^[A-Za-z0-9]/.test(sp.str);
            prev.str = prev.str + (needSpace ? " " : "") + sp.str;
            prev.w = Math.max(prev.w, sp.x + sp.w - prev.x);
            prev.h = Math.max(prev.h, sp.h);
            prev.y = Math.min(prev.y, sp.y);
          } else {
            merged.push({ ...sp });
          }
        }

        const blocks: EditableTextBlock[] = merged.map((m, idx) => {
          const { bgColor, textColor } = sampleColorsFromCanvas(
            canvas,
            m.x,
            m.y,
            m.w,
            m.h
          );
          const fnLower = m.fontName.toLowerCase();
          const fontStyle: PdfFontStyle =
            fnLower.includes("kai") || fnLower.includes("fangsong")
              ? "kaiti"
              : fnLower.includes("mono") || fnLower.includes("courier") || fnLower.includes("consolas")
              ? "mono"
              : fnLower.includes("song") ||
                fnLower.includes("simsun") ||
                fnLower.includes("serif") ||
                fnLower.includes("times") ||
                fnLower.includes("ming")
              ? "serif"
              : "sans";
          const bold =
            fnLower.includes("bold") ||
            fnLower.includes("hei") ||
            fnLower.includes("black") ||
            m.fontSize / scale >= 16;

          const padX = 2;
          const padY = 1;
          return {
            id: `p${pageNum}_t${idx}`,
            pageNumber: pageNum,
            originalText: m.str,
            text: m.str,
            nx: Math.max(0, (m.x - padX) / viewport.width),
            ny: Math.max(0, (m.y - padY) / viewport.height),
            nw: Math.min(1, (m.w + padX * 2) / viewport.width),
            nh: Math.min(1, (m.h + padY * 2) / viewport.height),
            fontSizeRatio: m.fontSize / viewport.height,
            bold,
            fontStyle,
            color: textColor,
            bgColor,
            modified: false,
          };
        });

        setTextBlocksByPage((prev) =>
          prev[pageNum] ? prev : { ...prev, [pageNum]: blocks }
        );
      } catch (err) {
        const msg = String(err);
        if (!cancelled && !msg.includes("RenderingCancelled")) {
          setError(msg);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filePath, docVersion, pageNum, scale]);

  // Redraw ink overlay canvas
  const redrawInkCanvas = useCallback(
    (list: InkStroke[], active: InkStroke | null) => {
      const inkCanvas = inkCanvasRef.current;
      if (!inkCanvas || canvasSize.w === 0 || canvasSize.h === 0) return;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.floor(canvasSize.w * dpr);
      const targetH = Math.floor(canvasSize.h * dpr);
      if (inkCanvas.width !== targetW || inkCanvas.height !== targetH) {
        inkCanvas.width = targetW;
        inkCanvas.height = targetH;
      }
      const ctx = inkCanvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvasSize.w, canvasSize.h);

      const sx = canvasSize.w / 1000;
      const sy = canvasSize.h / 1000;
      for (const s of list) {
        renderInkStroke(ctx, s, sx, sy);
      }
      if (active) {
        renderInkStroke(ctx, active, sx, sy);
      }
    },
    [canvasSize]
  );

  const currentPageStrokes = strokesByPage[pageNum] || [];
  useEffect(() => {
    redrawInkCanvas(currentPageStrokes, activeStrokeRef.current);
  }, [currentPageStrokes, redrawInkCanvas]);

  const clearHoldTimer = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const toNorm1000 = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = inkCanvasRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 1000,
      y: ((e.clientY - rect.top) / rect.height) * 1000,
    };
  };

  const handleInkPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool !== "draw") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = toNorm1000(e);
    isDrawingRef.current = true;

    if (inkBrush === "eraser-stroke" || inkBrush === "eraser-partial") {
      setStrokesByPage((prev) => ({
        ...prev,
        [pageNum]: (prev[pageNum] || []).filter((s) => !hitTestStroke(s, x, y, 16)),
      }));
      return;
    }

    const drawBrush = inkBrush as DrawableBrush;
    const pt = appendStabilizedPoint([], x, y, e.pressure, 0.56)!;
    const isShape =
      drawBrush === "line" ||
      drawBrush === "arrow" ||
      drawBrush === "rect" ||
      drawBrush === "ellipse";
    const s: InkStroke = {
      id: `pdf_s_${Date.now()}_${Math.random()}`,
      brush: drawBrush,
      color: drawBrush === "highlighter" ? "#fde047" : inkColor,
      size: drawBrush === "highlighter" ? Math.max(inkSize * 1.8, 7) : inkSize * 1.15,
      opacity: drawBrush === "highlighter" ? 0.36 : 0.95,
      points: [pt],
      snappedShape: isShape ? { kind: drawBrush, x1: x, y1: y, x2: x, y2: y } : undefined,
    };
    activeStrokeRef.current = s;
    redrawInkCanvas(currentPageStrokes, s);
  };

  const handleInkPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool !== "draw" || !isDrawingRef.current) return;
    const { x, y } = toNorm1000(e);

    if (inkBrush === "eraser-stroke" || inkBrush === "eraser-partial") {
      setStrokesByPage((prev) => ({
        ...prev,
        [pageNum]: (prev[pageNum] || []).filter((s) => !hitTestStroke(s, x, y, 16)),
      }));
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;

    if (
      active.brush === "line" ||
      active.brush === "arrow" ||
      active.brush === "rect" ||
      active.brush === "ellipse"
    ) {
      active.snappedShape = {
        kind: active.brush,
        x1: active.points[0].x,
        y1: active.points[0].y,
        x2: x,
        y2: y,
      };
      redrawInkCanvas(currentPageStrokes, active);
      return;
    }

    if (active.snappedShape) {
      active.snappedShape = { ...active.snappedShape, x2: x, y2: y };
      redrawInkCanvas(currentPageStrokes, active);
      return;
    }

    const nextPt = appendStabilizedPoint(active.points, x, y, e.pressure, 0.56);
    if (nextPt) active.points.push(nextPt);
    redrawInkCanvas(currentPageStrokes, active);

    if (holdSnap && (active.brush === "fountain" || active.brush === "pen" || active.brush === "highlighter")) {
      clearHoldTimer();
      holdTimerRef.current = setTimeout(() => {
        if (!isDrawingRef.current || !activeStrokeRef.current) return;
        const snapped = recognizeHoldShape(activeStrokeRef.current.points);
        if (snapped) {
          activeStrokeRef.current.snappedShape = snapped;
          redrawInkCanvas(currentPageStrokes, activeStrokeRef.current);
          onNotify(`✨ ${t.toastShapeSnapped}`);
        }
      }, 360);
    }
  };

  const handleInkPointerUp = () => {
    clearHoldTimer();
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (finished) {
      setStrokesByPage((prev) => ({
        ...prev,
        [pageNum]: [...(prev[pageNum] || []), finished],
      }));
    }
  };

  const handleOverlayMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (tool === "edit_text" && insertingNewText) {
      const id = `p${pageNum}_new_${Date.now()}`;
      const newBlock: EditableTextBlock = {
        id,
        pageNumber: pageNum,
        originalText: "",
        text: t.pdfClickToType,
        nx: x / rect.width,
        ny: Math.max(0, (y - 10) / rect.height),
        nw: Math.min(0.45, 160 / rect.width),
        nh: 24 / rect.height,
        fontSizeRatio: 16 / rect.height,
        bold: false,
        fontStyle: "sans",
        color: "#111827",
        bgColor: "transparent",
        isNew: true,
        modified: true,
      };
      setTextBlocksByPage((prev) => ({
        ...prev,
        [pageNum]: [...(prev[pageNum] || []), newBlock],
      }));
      setSelectedBlockId(id);
      setInsertingNewText(false);
      return;
    }

    if (tool === "edit_text") {
      setSelectedBlockId(null);
      return;
    }

    if (tool === "redact") {
      setDragRect({ startX: x, startY: y, curX: x, curY: y });
    }
  };

  const handleOverlayMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRect || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    setDragRect({
      ...dragRect,
      curX: Math.min(Math.max(0, e.clientX - rect.left), rect.width),
      curY: Math.min(Math.max(0, e.clientY - rect.top), rect.height),
    });
  };

  const handleOverlayMouseUp = () => {
    if (!dragRect || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const minX = Math.min(dragRect.startX, dragRect.curX);
    const minY = Math.min(dragRect.startY, dragRect.curY);
    const w = Math.max(Math.abs(dragRect.curX - dragRect.startX), 18);
    const h = Math.max(Math.abs(dragRect.curY - dragRect.startY), 14);
    setDragRect(null);

    setRedacts((prev) => [
      ...prev,
      {
        id: `rd_${Date.now()}`,
        pageNumber: pageNum,
        nx: minX / rect.width,
        ny: minY / rect.height,
        nw: w / rect.width,
        nh: h / rect.height,
      },
    ]);
  };

  const updateBlock = (blockId: string, patch: Partial<EditableTextBlock>) => {
    setTextBlocksByPage((prev) => ({
      ...prev,
      [pageNum]: (prev[pageNum] || []).map((b) =>
        b.id === blockId ? { ...b, ...patch, modified: true } : b
      ),
    }));
  };

  const modifiedBlocks = Object.values(textBlocksByPage)
    .flat()
    .filter((b) => b.modified);
  const totalStrokes = Object.values(strokesByPage).reduce(
    (sum, arr) => sum + arr.length,
    0
  );
  const totalChanges = modifiedBlocks.length + totalStrokes + redacts.length;

  const selectedBlock =
    (textBlocksByPage[pageNum] || []).find((b) => b.id === selectedBlockId) || null;

  const renderTextBlockToPngBytes = (
    block: EditableTextBlock,
    aspectRatio: number
  ): { bytes: Uint8Array; nw: number; nh: number } => {
    const basePageW = 1600;
    const basePageH = Math.round(basePageW * aspectRatio);
    const fontPx = Math.max(14, block.fontSizeRatio * basePageH);
    const fontFamily = resolvePdfFontFamily(block.fontStyle);
    const fontSpec = `${block.bold ? "600" : "400"} ${fontPx}px ${fontFamily}`;

    const measureCanvas = document.createElement("canvas");
    const mctx = measureCanvas.getContext("2d")!;
    mctx.font = fontSpec;
    const measuredW = mctx.measureText(block.text || " ").width;

    const origPxW = block.nw * basePageW;
    const origPxH = block.nh * basePageH;
    const padX = Math.max(6, fontPx * 0.18);
    const padY = Math.max(4, fontPx * 0.14);
    const outW = Math.ceil(Math.max(origPxW, measuredW + padX * 2));
    const outH = Math.ceil(Math.max(origPxH, fontPx * 1.32 + padY));

    const c = document.createElement("canvas");
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext("2d")!;

    if (!block.isNew && block.bgColor !== "transparent") {
      ctx.fillStyle = block.bgColor;
      ctx.fillRect(0, 0, outW, outH);
    }

    ctx.font = fontSpec;
    ctx.fillStyle = block.color;
    ctx.textBaseline = "middle";
    ctx.fillText(block.text, padX * 0.5, outH / 2 + fontPx * 0.04);

    return {
      bytes: base64ToUint8Array(c.toDataURL("image/png")),
      nw: outW / basePageW,
      nh: outH / basePageH,
    };
  };

  const renderPageStrokesToPngBytes = (
    strokes: InkStroke[],
    aspectRatio: number
  ): Uint8Array => {
    const outW = 1800;
    const outH = Math.round(outW * aspectRatio);
    const c = document.createElement("canvas");
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext("2d")!;
    const sx = outW / 1000;
    const sy = outH / 1000;
    for (const s of strokes) {
      renderInkStroke(ctx, s, sx, sy);
    }
    return base64ToUint8Array(c.toDataURL("image/png"));
  };

  /**
   * Builds a clean, unencrypted PDFDocument when the source PDF has owner-password encryption
   * (where pdf-lib ignoreEncryption would otherwise output undecryptable blank streams!).
   */
  const rebuildDecryptedPdfViaPdfJs = async (): Promise<PDFDocument> => {
    const jsDoc = pdfDocRef.current;
    if (!jsDoc) throw new Error("PDF 尚未加载完成");
    const rebuilt = await PDFDocument.create();
    for (let i = 1; i <= jsDoc.numPages; i++) {
      const p = await jsDoc.getPage(i);
      const baseVp = p.getViewport({ scale: 1 });
      const renderScale = 2.0; // Crisp 144-200 DPI
      const vp = p.getViewport({ scale: renderScale });
      const c = document.createElement("canvas");
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      await p.render({ canvasContext: ctx, viewport: vp }).promise;
      const jpgBytes = base64ToUint8Array(c.toDataURL("image/jpeg", 0.92));
      const embeddedJpg = await rebuilt.embedJpg(jpgBytes);
      const outPage = rebuilt.addPage([baseVp.width, baseVp.height]);
      outPage.drawImage(embeddedJpg, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      });
    }
    return rebuilt;
  };

  const loadEditablePdfDocument = async (): Promise<PDFDocument> => {
    const sourceBytes =
      rawPdfBytesRef.current ?? base64ToUint8Array(await readFileBase64(filePath));
    try {
      // Load unencrypted PDF and re-pack pages into a fresh PDFDocument via copyPages().
      // This preserves 100% of original vector fonts, links & graphics while eliminating
      // pdf-lib's xref corruption bug on Adobe/C2PA PDFs with generation > 0 objects!
      const src = await PDFDocument.load(sourceBytes);
      const clean = await PDFDocument.create();
      const copied = await clean.copyPages(src, src.getPageIndices());
      copied.forEach((p) => clean.addPage(p));
      return clean;
    } catch {
      // Source PDF uses encryption (e.g. owner password from WPS/Acrobat):
      // Rebuild cleanly from pdf.js decrypted pages so saved file is NEVER blank!
      return await rebuildDecryptedPdfViaPdfJs();
    }
  };

  const handleSaveAllEdits = async (saveAs = false) => {
    if (totalChanges === 0) return;
    setSaving(true);
    try {
      let targetPath = filePath;
      if (saveAs) {
        const picked = await saveFileDialog(t.saveAsBtn, filePath, ["pdf"]);
        if (!picked) {
          setSaving(false);
          return;
        }
        targetPath = picked;
      }

      const pdfDoc = await loadEditablePdfDocument();

      for (const b of modifiedBlocks) {
        const page = pdfDoc.getPage(b.pageNumber - 1);
        const box = page.getCropBox() || page.getMediaBox();
        const aspectRatio = box.height / Math.max(box.width, 1);
        const rendered = renderTextBlockToPngBytes(b, aspectRatio);
        const embedded = await pdfDoc.embedPng(rendered.bytes);

        const drawW = rendered.nw * box.width;
        const drawH = rendered.nh * box.height;
        const drawX = box.x + b.nx * box.width;
        const drawY = box.y + box.height - b.ny * box.height - drawH;
        page.drawImage(embedded, { x: drawX, y: drawY, width: drawW, height: drawH });
      }

      for (const [pStr, strokes] of Object.entries(strokesByPage)) {
        if (!strokes || strokes.length === 0) continue;
        const page = pdfDoc.getPage(Number(pStr) - 1);
        const box = page.getCropBox() || page.getMediaBox();
        const aspectRatio = box.height / Math.max(box.width, 1);
        const pngBytes = renderPageStrokesToPngBytes(strokes, aspectRatio);
        const embedded = await pdfDoc.embedPng(pngBytes);
        page.drawImage(embedded, {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
        });
      }

      for (const rd of redacts) {
        const page = pdfDoc.getPage(rd.pageNumber - 1);
        const box = page.getCropBox() || page.getMediaBox();
        const drawW = rd.nw * box.width;
        const drawH = rd.nh * box.height;
        const drawX = box.x + rd.nx * box.width;
        const drawY = box.y + box.height - rd.ny * box.height - drawH;
        page.drawRectangle({
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
          color: rgb(0, 0, 0),
        });
      }

      const outBytes = await pdfDoc.save();
      const outB64 = uint8ArrayToBase64(outBytes);
      await saveBinaryBase64(targetPath, outB64);

      if (!saveAs) {
        setReloadTick((tick) => tick + 1);
        onNotify(t.toastPdfSaved);
      } else {
        onNotify(`${t.toastPdfSavedAs}: ${targetPath}`);
      }
    } catch (err) {
      onNotify(`${t.toastPdfSaveFailed}: ${err}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRotate = async () => {
    try {
      const pdfDoc = await loadEditablePdfDocument();
      const page = pdfDoc.getPage(pageNum - 1);
      const cur = page.getRotation().angle;
      page.setRotation(degrees((cur + 90) % 360));
      const outBytes = await pdfDoc.save({ useObjectStreams: false });
      await saveBinaryBase64(filePath, uint8ArrayToBase64(outBytes));
      setReloadTick((tick) => tick + 1);
      onNotify(t.toastPdfSaved);
    } catch (err) {
      onNotify(`${t.toastPdfSaveFailed}: ${err}`);
    }
  };

  const handleDeletePage = async () => {
    if (pageCount <= 1) return;
    if (!window.confirm(t.confirmDeletePage)) return;
    try {
      const pdfDoc = await loadEditablePdfDocument();
      pdfDoc.removePage(pageNum - 1);
      const outBytes = await pdfDoc.save({ useObjectStreams: false });
      await saveBinaryBase64(filePath, uint8ArrayToBase64(outBytes));
      setPageNum((p) => Math.min(p, Math.max(1, pageCount - 1)));
      setReloadTick((tick) => tick + 1);
      onNotify(t.toastPdfSaved);
    } catch (err) {
      onNotify(`${t.toastPdfSaveFailed}: ${err}`);
    }
  };

  const handleMergePdf = async () => {
    const picked = await pickFilesDialog(t.pdfMerge, ["pdf"], true);
    if (!picked || picked.length === 0) return;
    const outPath = await saveFileDialog(
      t.saveAsBtn,
      filePath.replace(/\.pdf$/i, "_merged.pdf"),
      ["pdf"]
    );
    if (!outPath) return;
    try {
      const merged = await PDFDocument.create();
      const firstDoc = await loadEditablePdfDocument();
      const firstPages = await merged.copyPages(firstDoc, firstDoc.getPageIndices());
      firstPages.forEach((pg) => merged.addPage(pg));

      for (const p of picked) {
        const b = base64ToUint8Array(await readFileBase64(p));
        const src = await PDFDocument.load(b, { ignoreEncryption: true });
        const copied = await merged.copyPages(src, src.getPageIndices());
        copied.forEach((pg) => merged.addPage(pg));
      }
      const outBytes = await merged.save({ useObjectStreams: false });
      await saveBinaryBase64(outPath, uint8ArrayToBase64(outBytes));
      onNotify(`${t.toastPdfSavedAs}: ${outPath}`);
    } catch (err) {
      onNotify(`${t.toastPdfSaveFailed}: ${err}`);
    }
  };

  const currentPageBlocks = textBlocksByPage[pageNum] || [];
  const currentPageRedacts = redacts.filter((r) => r.pageNumber === pageNum);

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--bg-app)]">
      {/* Ultra-Clean Icon-First PDF Toolbar (Tooltips on hover!) */}
      <div className="px-3 py-1.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 select-none">
        <div className="flex items-center gap-1">
          <Tooltip label={t.pdfPrevPage}>
            <button
              disabled={pageNum <= 1}
              onClick={() => setPageNum((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </Tooltip>
          <span className="font-mono px-1 text-[11px]">
            {pageNum} / {pageCount || "-"}
          </span>
          <Tooltip label={t.pdfNextPage}>
            <button
              disabled={pageNum >= pageCount}
              onClick={() => setPageNum((p) => Math.min(pageCount, p + 1))}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </Tooltip>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-1" />

          <Tooltip label={t.pdfZoomOut}>
            <button
              onClick={() => setScale((s) => Math.max(0.6, +(s - 0.15).toFixed(2)))}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <span className="font-mono w-10 text-center text-[11px]">
            {Math.round(scale * 100)}%
          </span>
          <Tooltip label={t.pdfZoomIn}>
            <button
              onClick={() => setScale((s) => Math.min(2.4, +(s + 0.15).toFixed(2)))}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>

        {/* Pure Icon Mode Switcher */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)]">
          <Tooltip label={t.pdfRead}>
            <button
              onClick={() => {
                setTool("read");
                setSelectedBlockId(null);
              }}
              className={`p-1.5 rounded-md cursor-pointer ${
                tool === "read"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t.pdfDirectEdit}>
            <button
              onClick={() => setTool("edit_text")}
              className={`p-1.5 rounded-md cursor-pointer ${
                tool === "edit_text"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Type className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t.pdfTabletPen}>
            <button
              onClick={() => {
                setTool("draw");
                setSelectedBlockId(null);
              }}
              className={`p-1.5 rounded-md cursor-pointer ${
                tool === "draw"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t.pdfRedact}>
            <button
              onClick={() => {
                setTool("redact");
                setSelectedBlockId(null);
              }}
              className={`p-1.5 rounded-md cursor-pointer ${
                tool === "redact"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          </Tooltip>
        </div>

        {/* Pure Icon Page Actions & Save */}
        <div className="flex items-center gap-1">
          <Tooltip label={t.pdfRotate}>
            <button
              onClick={handleRotate}
              className="p-1.5 rounded border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t.pdfMerge}>
            <button
              onClick={handleMergePdf}
              className="p-1.5 rounded border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t.pdfDeletePage}>
            <button
              onClick={handleDeletePage}
              className="p-1.5 rounded border border-[var(--border-subtle)] hover:text-[var(--danger)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {totalChanges > 0 && (
            <>
              <Tooltip label={`${t.pdfSaveEdits} (${totalChanges})`}>
                <button
                  disabled={saving}
                  onClick={() => handleSaveAllEdits(false)}
                  className="flex items-center gap-1 px-2 py-1.5 rounded bg-[var(--accent)] text-[var(--accent-fg)] font-medium hover:opacity-90 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span className="font-mono text-[11px]">{totalChanges}</span>
                </button>
              </Tooltip>
              <Tooltip label={t.saveAsBtn}>
                <button
                  disabled={saving}
                  onClick={() => handleSaveAllEdits(true)}
                  className="p-1.5 rounded border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <SaveAll className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </>
          )}
        </div>
      </div>

      {/* Minimal Sub-bar: Direct Text Edit */}
      {tool === "edit_text" && (
        <div className="px-3 py-1 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs select-none">
          <div className="flex items-center gap-2">
            <Tooltip label={insertingNewText ? t.pdfInsertTextHint : t.pdfInsertText}>
              <button
                onClick={() => setInsertingNewText((v) => !v)}
                className={`flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${
                  insertingNewText
                    ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]"
                    : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)]"
                }`}
              >
                <Plus className="w-3 h-3" />
                <Type className="w-3 h-3" />
              </button>
            </Tooltip>
            <span className="text-[11px] text-[var(--text-muted)]">
              {insertingNewText ? t.pdfInsertTextHint : t.pdfEditHint}
            </span>
          </div>

          {selectedBlock && (
            <div className="flex items-center gap-1">
              <Tooltip label={t.pdfFontSmaller}>
                <button
                  onClick={() =>
                    updateBlock(selectedBlock.id, {
                      fontSizeRatio: Math.max(0.008, selectedBlock.fontSizeRatio * 0.9),
                    })
                  }
                  className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer"
                >
                  A-
                </button>
              </Tooltip>
              <Tooltip label={t.pdfFontLarger}>
                <button
                  onClick={() =>
                    updateBlock(selectedBlock.id, {
                      fontSizeRatio: Math.min(0.12, selectedBlock.fontSizeRatio * 1.1),
                    })
                  }
                  className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] cursor-pointer"
                >
                  A+
                </button>
              </Tooltip>
              <Tooltip label={t.pdfBold}>
                <button
                  onClick={() =>
                    updateBlock(selectedBlock.id, { bold: !selectedBlock.bold })
                  }
                  className={`px-2 py-0.5 rounded border font-bold cursor-pointer ${
                    selectedBlock.bold
                      ? "bg-[var(--bg-active)] border-[var(--accent)]"
                      : "bg-[var(--bg-surface)] border-[var(--border-subtle)]"
                  }`}
                >
                  B
                </button>
              </Tooltip>
              <select
                value={selectedBlock.fontStyle}
                onChange={(e) =>
                  updateBlock(selectedBlock.id, {
                    fontStyle: e.target.value as PdfFontStyle,
                  })
                }
                className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] outline-none cursor-pointer"
              >
                <option value="sans">黑体 / 苹方</option>
                <option value="serif">宋体 / 衬线</option>
                <option value="kaiti">楷体 / 文楷</option>
                <option value="mono">等宽代码体</option>
              </select>
              <Tooltip label={t.pdfTextColor}>
                <input
                  type="color"
                  value={selectedBlock.color.startsWith("#") ? selectedBlock.color : "#111827"}
                  onChange={(e) => updateBlock(selectedBlock.id, { color: e.target.value })}
                  className="w-6 h-5 rounded cursor-pointer border border-[var(--border-subtle)]"
                />
              </Tooltip>
            </div>
          )}
        </div>
      )}

      {/* Minimal Icon Sub-bar: Tablet Ink Pen on PDF */}
      {tool === "draw" && (
        <div className="px-3 py-1 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs select-none">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "fountain", label: t.pdfFountain, icon: <PenTool className="w-3.5 h-3.5" /> },
                { id: "highlighter", label: t.pdfHighlighter, icon: <Highlighter className="w-3.5 h-3.5" /> },
                { id: "arrow", label: t.pdfArrow, icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
                { id: "rect", label: t.pdfRect, icon: <Square className="w-3.5 h-3.5" /> },
                { id: "eraser-stroke", label: t.pdfEraser, icon: <Eraser className="w-3.5 h-3.5" /> },
              ] as { id: InkBrushType; label: string; icon: React.ReactNode }[]
            ).map((b) => (
              <Tooltip key={b.id} label={b.label}>
                <button
                  onClick={() => setInkBrush(b.id)}
                  className={`p-1.5 rounded border cursor-pointer ${
                    inkBrush === b.id
                      ? "bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]"
                      : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  {b.icon}
                </button>
              </Tooltip>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              {INK_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => setInkColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-4 h-4 rounded-full cursor-pointer ${
                    inkColor === c ? "ring-2 ring-offset-1 ring-[var(--accent)]" : "opacity-80"
                  }`}
                />
              ))}
            </div>
            <Tooltip label={t.wbSize}>
              <input
                type="range"
                min={2}
                max={12}
                step={0.5}
                value={inkSize}
                onChange={(e) => setInkSize(Number(e.target.value))}
                className="w-16 accent-[var(--accent)]"
              />
            </Tooltip>
            <Tooltip label={t.pdfHoldSnapTip}>
              <button
                onClick={() => setHoldSnap((v) => !v)}
                className={`p-1.5 rounded border cursor-pointer ${
                  holdSnap
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t.pdfUndoStroke}>
              <button
                disabled={currentPageStrokes.length === 0}
                onClick={() =>
                  setStrokesByPage((prev) => ({
                    ...prev,
                    [pageNum]: (prev[pageNum] || []).slice(0, -1),
                  }))
                }
                className="p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] disabled:opacity-40 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          </div>
        </div>
      )}

      {/* Permanently Mounted PDF Canvas Viewport (never unmounts on reload!) */}
      <div
        ref={scrollWrapRef}
        onScroll={(e) => {
          if (pendingScrollRestoreRef.current === null && docVersion > 0) {
            saveViewPosition(posKey, { scrollTop: e.currentTarget.scrollTop });
          }
        }}
        className="pdf-scroll-container flex-1 overflow-auto p-6 flex justify-center items-start relative"
      >
        {loading && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-slate-900/80 text-white text-xs">
            {t.pdfLoading}
          </div>
        )}
        {error ? (
          <div className="text-xs text-[var(--danger)] py-12 max-w-md text-center">{error}</div>
        ) : (
          <div
            ref={overlayRef}
            onMouseDown={handleOverlayMouseDown}
            onMouseMove={handleOverlayMouseMove}
            onMouseUp={handleOverlayMouseUp}
            style={{ width: canvasSize.w || "auto", height: canvasSize.h || "auto" }}
            className={`relative shadow-md rounded bg-white border border-[var(--border-subtle)] ${
              tool === "redact" || insertingNewText ? "cursor-crosshair" : ""
            }`}
          >
            <canvas ref={canvasRef} className="block rounded" />

            {currentPageBlocks.map((block) => {
              const isSelected = selectedBlockId === block.id;
              const visible = tool === "edit_text" || block.modified;
              if (!visible) return null;

              const fontPx = Math.max(10, block.fontSizeRatio * canvasSize.h);
              const fontFamily = resolvePdfFontFamily(block.fontStyle);

              return (
                <div
                  key={block.id}
                  onMouseDown={(e) => {
                    if (tool === "edit_text") {
                      e.stopPropagation();
                      setSelectedBlockId(block.id);
                    }
                  }}
                  style={{
                    left: `${block.nx * 100}%`,
                    top: `${block.ny * 100}%`,
                    minWidth: `${block.nw * 100}%`,
                    minHeight: `${block.nh * 100}%`,
                    backgroundColor:
                      isSelected || block.modified ? block.bgColor : "transparent",
                  }}
                  className={`absolute rounded-xs transition-all ${
                    tool === "edit_text"
                      ? isSelected
                        ? "z-20 ring-2 ring-blue-500 shadow-sm"
                        : block.modified
                        ? "z-10 outline-1 outline-dashed outline-emerald-500 cursor-text"
                        : "z-10 hover:outline-1 hover:outline-dashed hover:outline-blue-400 hover:bg-blue-50/20 cursor-text"
                      : "z-10 pointer-events-none"
                  }`}
                >
                  {isSelected || block.modified ? (
                    <input
                      autoFocus={isSelected}
                      value={block.text}
                      readOnly={tool !== "edit_text"}
                      onChange={(e) => updateBlock(block.id, { text: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setSelectedBlockId(null);
                      }}
                      style={{
                        fontSize: `${fontPx}px`,
                        fontFamily,
                        fontWeight: block.bold ? 600 : 400,
                        color: block.color,
                        lineHeight: 1.2,
                        width: `${Math.max(block.text.length + 2, 4)}ch`,
                        minWidth: "100%",
                      }}
                      className="bg-transparent outline-none px-0.5 py-0 m-0"
                    />
                  ) : null}
                </div>
              );
            })}

            <canvas
              ref={inkCanvasRef}
              onPointerDown={handleInkPointerDown}
              onPointerMove={handleInkPointerMove}
              onPointerUp={handleInkPointerUp}
              onPointerCancel={handleInkPointerUp}
              style={{
                width: canvasSize.w || 0,
                height: canvasSize.h || 0,
                touchAction: "none",
              }}
              className={`absolute inset-0 rounded ${
                tool === "draw"
                  ? inkBrush === "eraser-stroke" || inkBrush === "eraser-partial"
                    ? "z-30 cursor-cell"
                    : "z-30 cursor-crosshair"
                  : "z-15 pointer-events-none"
              }`}
            />

            {currentPageRedacts.map((rd) => (
              <div
                key={rd.id}
                style={{
                  left: `${rd.nx * 100}%`,
                  top: `${rd.ny * 100}%`,
                  width: `${rd.nw * 100}%`,
                  height: `${rd.nh * 100}%`,
                }}
                className="absolute z-20 bg-black pointer-events-none"
              />
            ))}

            {dragRect && (
              <div
                style={{
                  left: Math.min(dragRect.startX, dragRect.curX),
                  top: Math.min(dragRect.startY, dragRect.curY),
                  width: Math.abs(dragRect.curX - dragRect.startX),
                  height: Math.abs(dragRect.curY - dragRect.startY),
                }}
                className="absolute z-30 border-2 border-dashed border-slate-900 bg-black/30 pointer-events-none"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
