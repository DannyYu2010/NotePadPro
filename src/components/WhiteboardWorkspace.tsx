import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MousePointer2,
  Lasso,
  Hand,
  PenTool,
  Pencil,
  Highlighter,
  Sparkles,
  Minus,
  ArrowUpRight,
  Square,
  Circle,
  Eraser,
  Type,
  StickyNote,
  ImagePlus,
  Undo2,
  Redo2,
  Trash2,
  Download,
  Copy,
  Grid,
  ZoomIn,
  ZoomOut,
  Crosshair,
  FileCode,
  Save,
  FolderInput,
  Shapes,
  CopyPlus,
  Flame,
  ScanSearch,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  X,
  Smartphone,
  Wifi,
  WifiOff,
  RefreshCw,
} from "lucide-react";
import {
  appendStabilizedPoint,
  eraseStrokePartially,
  exportStrokesToSvg,
  getRectBBox,
  getStrokeBBox,
  getTextBBox,
  hitTestStroke,
  isBBoxInLasso,
  isStrokeInLasso,
  mergeBBoxes,
  recognizeHoldShape,
  renderInkStroke,
  renderStickyOnCanvas,
  renderTextOnCanvas,
  scaleStrokeFromBox,
  STICKY_COLORS,
  translateStroke,
  type BBox,
  type DrawableBrush,
  type InkBrushType,
  type InkStroke,
  type WhiteboardImage,
  type WhiteboardSnapshot,
  type WhiteboardSticky,
  type WhiteboardText,
} from "../utils/inkEngine";
import {
  listenWhiteboardSyncClients,
  listenWhiteboardSyncEvents,
  openSystemHotspot,
  pickFilesDialog,
  pushWhiteboardSyncState,
  readFileBase64,
  refreshWhiteboardSyncCandidates,
  saveBinaryBase64,
  saveFileDialog,
  startWhiteboardSync,
  stopWhiteboardSync,
  writeTextFile,
  type HotspotActionResult,
  type WhiteboardSyncInfo,
} from "../api/tauri";
import { Tooltip } from "./Tooltip";
import { useI18n } from "../i18n";
import { getViewPosition, saveViewPosition } from "../utils/viewPosition";

interface WhiteboardWorkspaceProps {
  title: string;
  filePath?: string;
  persistKey?: string;
  initialContent?: string;
  dirty?: boolean;
  onChangeContent?: (json: string) => void;
  onSave?: () => void;
  onSaveToVault?: () => void;
  onNotify: (msg: string) => void;
}

type PaperStyle = "dots" | "grid" | "blank";
type ResizeHandle = "nw" | "ne" | "sw" | "se" | "move";
type ShapeKind = "line" | "arrow" | "rect" | "ellipse";
type PenSlotId = "pen1" | "pen2" | "pen3" | "hl";

interface PenSlot {
  id: PenSlotId;
  label: string;
  brush: "fountain" | "pen" | "highlighter";
  color: string;
  size: number;
}

interface LaserPoint {
  x: number;
  y: number;
  t: number;
}

const DEFAULT_PEN_SLOTS: PenSlot[] = [
  { id: "pen1", label: "黑钢笔（压感笔锋）", brush: "fountain", color: "#0f172a", size: 4.5 },
  { id: "pen2", label: "红批注笔（压感笔锋）", brush: "fountain", color: "#dc2626", size: 4 },
  { id: "pen3", label: "蓝细笔（均匀矢量）", brush: "pen", color: "#2563eb", size: 3 },
  { id: "hl", label: "荧光笔（底层高亮不遮字）", brush: "highlighter", color: "#fde047", size: 5.5 },
];

const PALETTE = [
  "#0f172a",
  "#2563eb",
  "#dc2626",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#ec4899",
  "#fde047",
];

function parseInitialWhiteboard(raw?: string): {
  strokes: InkStroke[];
  texts: WhiteboardText[];
  stickies: WhiteboardSticky[];
  images: WhiteboardImage[];
  paper: PaperStyle;
  camera: { x: number; y: number; zoom: number };
} {
  const empty = {
    strokes: [],
    texts: [],
    stickies: [],
    images: [],
    paper: "dots" as PaperStyle,
    camera: { x: 0, y: 0, zoom: 1 },
  };
  if (!raw || !raw.trim()) return empty;
  try {
    const parsed = JSON.parse(raw);
    const strokes = Array.isArray(parsed?.strokes) ? (parsed.strokes as InkStroke[]) : [];
    const texts = Array.isArray(parsed?.texts) ? (parsed.texts as WhiteboardText[]) : [];
    const stickies = Array.isArray(parsed?.stickies)
      ? (parsed.stickies as WhiteboardSticky[])
      : [];
    const images = Array.isArray(parsed?.images) ? (parsed.images as WhiteboardImage[]) : [];
    const paper: PaperStyle =
      parsed?.paper === "grid" || parsed?.paper === "blank" ? parsed.paper : "dots";
    const cam = parsed?.camera;
    const camera =
      cam &&
      typeof cam.x === "number" &&
      typeof cam.y === "number" &&
      typeof cam.zoom === "number" &&
      cam.zoom > 0.05
        ? { x: cam.x, y: cam.y, zoom: cam.zoom }
        : { x: 0, y: 0, zoom: 1 };
    return { strokes, texts, stickies, images, paper, camera };
  } catch {
    return empty;
  }
}

export const WhiteboardWorkspace: React.FC<WhiteboardWorkspaceProps> = ({
  title,
  filePath,
  persistKey,
  initialContent,
  dirty,
  onChangeContent,
  onSave,
  onSaveToVault,
  onNotify,
}) => {
  const { t, resolvedLang } = useI18n();
  const isZh = resolvedLang.startsWith("zh");
  const posKey = persistKey ?? (filePath ? `file:${filePath}` : undefined);
  const initialDataRef = useRef(parseInitialWhiteboard(initialContent));
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hydratedRef = useRef(false);
  const onChangeContentRef = useRef(onChangeContent);
  onChangeContentRef.current = onChangeContent;

  // Tool & Preset Pens
  const [penSlots, setPenSlots] = useState<PenSlot[]>(DEFAULT_PEN_SLOTS);
  const [activePenId, setActivePenId] = useState<PenSlotId>("pen1");
  const [tool, setTool] = useState<InkBrushType>("fountain");
  const [lastShape, setLastShape] = useState<ShapeKind>("arrow");
  const [eraserMode, setEraserMode] = useState<"eraser-partial" | "eraser-stroke">(
    "eraser-partial"
  );
  const [eraserSize, setEraserSize] = useState(18);
  const [holdSnap, setHoldSnap] = useState(true);
  const [paper, setPaper] = useState<PaperStyle>("dots");
  const [openPopover, setOpenPopover] = useState<
    "pen" | "shape" | "eraser" | "export" | "mobile" | null
  >(null);

  // Wireless Mobile / Tablet LAN Sync state
  const [syncInfo, setSyncInfo] = useState<WhiteboardSyncInfo | null>(null);
  const [syncAdapterIdx, setSyncAdapterIdx] = useState(0);
  const [syncClients, setSyncClients] = useState(0);
  const [syncStarting, setSyncStarting] = useState(false);
  const [hotspotInfo, setHotspotInfo] = useState<HotspotActionResult | null>(null);
  const [hotspotLoading, setHotspotLoading] = useState(false);
  const [showWifiQr, setShowWifiQr] = useState(false);
  const remotePreviewStrokeRef = useRef<InkStroke | null>(null);

  // Infinite Camera (prefer saved viewport position if available)
  const [camera, setCamera] = useState(
    () => getViewPosition(posKey)?.wbCamera ?? initialDataRef.current.camera
  );
  const cameraRef = useRef(camera);
  cameraRef.current = camera;

  useEffect(() => {
    if (!posKey) return;
    saveViewPosition(posKey, { wbCamera: camera });
  }, [posKey, camera]);

  // Board Entities
  const [strokes, setStrokes] = useState<InkStroke[]>(initialDataRef.current.strokes);
  const [texts, setTexts] = useState<WhiteboardText[]>(initialDataRef.current.texts);
  const [stickies, setStickies] = useState<WhiteboardSticky[]>(
    initialDataRef.current.stickies
  );
  const [images, setImages] = useState<WhiteboardImage[]>(initialDataRef.current.images);

  // Unified Undo / Redo
  const [historyPast, setHistoryPast] = useState<WhiteboardSnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<WhiteboardSnapshot[]>([]);

  // Multi-selection (works for single click AND Lasso loop across strokes/texts/stickies/images!)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Inline editing state for Text or Sticky Note
  const [editingItem, setEditingItem] = useState<{
    kind: "text" | "sticky";
    id: string;
  } | null>(null);

  // Ephemeral Visual States
  const [panModActive, setPanModActive] = useState(false);
  const [glideActive, setGlideActive] = useState(false);
  const [penDownVisual, setPenDownVisual] = useState(false);
  const [detectedInput, setDetectedInput] = useState<"trackpad" | "mouse">("trackpad");
  const [cursorScreen, setCursorScreen] = useState<{ x: number; y: number } | null>(null);
  const [canvasDim, setCanvasDim] = useState({ w: 1200, h: 800 });

  // Magnetic snap target for arrows & lines
  const snapAnchorRef = useRef<{ x: number; y: number } | null>(null);

  // GoodNotes-style Bottom Zoom Writing Box (2.5x precision handwriting on trackpad/mouse!)
  const [zoomBoxOpen, setZoomBoxOpen] = useState(false);
  const [zoomBoxMag, setZoomBoxMag] = useState<2 | 2.5 | 3>(2.5);
  const [zoomBox, setZoomBox] = useState<{
    wx: number;
    wy: number;
    ww: number;
    wh: number;
    lineStartX: number;
  }>({ wx: 120, wy: 140, ww: 300, wh: 92, lineStartX: 120 });
  const zoomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoomCursor, setZoomCursor] = useState<{ x: number; y: number } | null>(null);
  const zoomLastPosRef = useRef<{ zx: number; zy: number } | null>(null);
  const zoomPointerDownRef = useRef(false);
  const zoomActiveStrokeRef = useRef<InkStroke | null>(null);
  const zoomFrameDragRef = useRef<{
    startWx: number;
    startWy: number;
    origWx: number;
    origWy: number;
  } | null>(null);

  // Refs for smooth 60fps interaction
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const lassoPointsRef = useRef<{ x: number; y: number }[]>([]);
  const laserPointsRef = useRef<LaserPoint[]>([]);
  const laserRafRef = useRef<number | null>(null);
  const imgDomCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const isPointerDownRef = useRef(false);
  const glideKeyDownRef = useRef(false);
  const lastCursorPosRef = useRef<{ sx: number; sy: number } | null>(null);
  const forcePressureRef = useRef<number>(0);
  const panStartRef = useRef<{ sx: number; sy: number; cx: number; cy: number } | null>(
    null
  );
  const transformRef = useRef<{
    handle: ResizeHandle;
    origBox: BBox;
    startWx: number;
    startWy: number;
    origStrokes: InkStroke[];
    origTexts: WhiteboardText[];
    origStickies: WhiteboardSticky[];
    origImages: WhiteboardImage[];
  } | null>(null);
  const eraserSnapshotSavedRef = useRef(false);

  const activePen = useMemo(
    () => penSlots.find((p) => p.id === activePenId) ?? penSlots[0],
    [penSlots, activePenId]
  );

  const stateRef = useRef({ strokes, texts, stickies, images });
  stateRef.current = { strokes, texts, stickies, images };

  const makeSnapshot = useCallback((): WhiteboardSnapshot => {
    const s = stateRef.current;
    return {
      strokes: s.strokes,
      texts: s.texts,
      stickies: s.stickies,
      images: s.images,
    };
  }, []);

  const pushHistory = useCallback((snap?: WhiteboardSnapshot) => {
    const s = snap ?? makeSnapshot();
    setHistoryPast((p) => [...p.slice(-50), s]);
    setHistoryFuture([]);
  }, [makeSnapshot]);

  // Sync serialized .npdraw v2 JSON back to App.tsx for Cmd+S / Vault saving
  useEffect(() => {
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      return;
    }
    const payload = JSON.stringify({
      version: 2,
      type: "notepadpro-whiteboard",
      paper,
      camera: cameraRef.current,
      strokes,
      texts,
      stickies,
      images,
    });
    onChangeContentRef.current?.(payload);
  }, [strokes, texts, stickies, images, paper]);

  // Push latest board snapshot to connected phones/tablets over LAN SSE
  useEffect(() => {
    if (!syncInfo) return;
    const timer = setTimeout(() => {
      const payload = JSON.stringify({
        paper,
        strokes,
        texts,
        stickies,
        images,
      });
      pushWhiteboardSyncState(payload).catch(() => {});
    }, 85);
    return () => clearTimeout(timer);
  }, [syncInfo, strokes, texts, stickies, images, paper]);

  // Listen for mobile client count & live touch strokes from Phone / Tablet
  const handleRemoteEventRef = useRef<(raw: string) => void>(() => {});
  handleRemoteEventRef.current = (raw: string) => {
    try {
      const ev = JSON.parse(raw);
      if (ev.kind === "camera") {
        const nextZoom = Math.min(Math.max(Number(ev.zoom) || 1, 0.15), 8);
        const cx = Number(ev.cx);
        const cy = Number(ev.cy);
        if (Number.isFinite(cx) && Number.isFinite(cy)) {
          setCamera({
            zoom: nextZoom,
            x: canvasDim.w / 2 - cx * nextZoom,
            y: canvasDim.h / 2 - cy * nextZoom,
          });
        }
      } else if (ev.kind === "preview") {
        remotePreviewStrokeRef.current = ev.stroke || null;
        redraw();
      } else if (ev.kind === "add_stroke" && ev.stroke) {
        remotePreviewStrokeRef.current = null;
        pushHistory();
        setStrokes((prev) => [...prev, ev.stroke as InkStroke]);
      } else if (ev.kind === "erase_ids" && Array.isArray(ev.ids)) {
        const idSet = new Set<string>(ev.ids);
        pushHistory();
        setStrokes((prev) => prev.filter((s) => !idSet.has(s.id)));
      } else if (ev.kind === "erase_patch" && Array.isArray(ev.removeIds)) {
        const idSet = new Set<string>(ev.removeIds);
        const added = Array.isArray(ev.addStrokes) ? (ev.addStrokes as InkStroke[]) : [];
        pushHistory();
        setStrokes((prev) => [...prev.filter((s) => !idSet.has(s.id)), ...added]);
      } else if (ev.kind === "undo") {
        handleUndo();
      } else if (ev.kind === "clear") {
        pushHistory();
        setStrokes([]);
        setTexts([]);
        setStickies([]);
        setImages([]);
        setSelectedIds(new Set());
      }
    } catch {
      // ignore malformed remote event
    }
  };

  useEffect(() => {
    if (!syncInfo) return;
    let unlistenClients: (() => void) | undefined;
    let unlistenEvents: (() => void) | undefined;
    listenWhiteboardSyncClients((count) => {
      setSyncClients((prev) => {
        if (count > prev) {
          onNotify(`已连接 ${count} 台设备`);
        }
        return count;
      });
    }).then((fn) => {
      unlistenClients = fn;
    });
    listenWhiteboardSyncEvents((raw) => {
      handleRemoteEventRef.current(raw);
    }).then((fn) => {
      unlistenEvents = fn;
    });
    return () => {
      unlistenClients?.();
      unlistenEvents?.();
    };
  }, [syncInfo, onNotify]);

  // Ensure temporary LAN port is cleanly released when whiteboard tab closes
  useEffect(() => {
    return () => {
      stopWhiteboardSync().catch(() => {});
    };
  }, []);

  const handleToggleMobileSync = async () => {
    if (syncInfo) {
      setOpenPopover((p) => (p === "mobile" ? null : "mobile"));
      return;
    }
    setSyncStarting(true);
    try {
      const initial = JSON.stringify({
        paper,
        strokes,
        texts,
        stickies,
        images,
      });
      const info = await startWhiteboardSync(initial);
      setSyncInfo(info);
      setSyncAdapterIdx(0);
      setSyncClients(0);
      setOpenPopover("mobile");
    } catch (err) {
      onNotify(`开启手机联动失败: ${err}`);
    } finally {
      setSyncStarting(false);
    }
  };

  // Auto-refresh LAN & hotspot adapters while QR popover is open (auto-picks newly enabled Hotspot!)
  const refreshSyncAdapters = useCallback(async (autoSelectHotspot = true) => {
    try {
      const next = await refreshWhiteboardSyncCandidates();
      if (!next || next.length === 0) return;
      setSyncInfo((prev) => {
        if (!prev) return prev;
        const hadHotspot = prev.candidates.some((c) => c.isHotspot);
        const newHotspotIdx = next.findIndex((c) => c.isHotspot);
        if (autoSelectHotspot && !hadHotspot && newHotspotIdx >= 0) {
          setSyncAdapterIdx(newHotspotIdx);
        }
        return {
          ...prev,
          ip: next[0].ip,
          url: next[0].url,
          qrSvg: next[0].qrSvg,
          candidates: next,
        };
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (openPopover !== "mobile" || !syncInfo) return;
    const timer = setInterval(() => {
      refreshSyncAdapters(true);
    }, 2500);
    return () => clearInterval(timer);
  }, [openPopover, Boolean(syncInfo), refreshSyncAdapters]);

  const handleOpenHotspot = async () => {
    setHotspotLoading(true);
    try {
      const res = await openSystemHotspot();
      setHotspotInfo(res);
      if (res.wifiQrSvg) setShowWifiQr(true);
      onNotify(res.message);
      setTimeout(() => refreshSyncAdapters(true), 1200);
    } catch (err) {
      onNotify(`${err}`);
    } finally {
      setHotspotLoading(false);
    }
  };

  const handleStopMobileSync = async () => {
    remotePreviewStrokeRef.current = null;
    setSyncInfo(null);
    setHotspotInfo(null);
    setShowWifiQr(false);
    setSyncClients(0);
    setOpenPopover(null);
    await stopWhiteboardSync().catch(() => {});
    redraw();
    onNotify("已断开无线画板");
  };

  // Preload pasted images into HTMLImageElement cache for crisp 60fps canvas rendering
  useEffect(() => {
    for (const im of images) {
      if (!imgDomCacheRef.current.has(im.id)) {
        const el = new Image();
        el.onload = () => {
          setCanvasDim((d) => ({ ...d })); // trigger repaint once decoded
        };
        el.src = im.dataUrl;
        imgDomCacheRef.current.set(im.id, el);
      }
    }
  }, [images]);

  const screenToWorld = useCallback((sx: number, sy: number) => {
    const cam = cameraRef.current;
    return {
      wx: (sx - cam.x) / cam.zoom,
      wy: (sy - cam.y) / cam.zoom,
    };
  }, []);

  const worldToScreen = useCallback((wx: number, wy: number) => {
    const cam = cameraRef.current;
    return {
      sx: wx * cam.zoom + cam.x,
      sy: wy * cam.zoom + cam.y,
    };
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 50 && rect.height > 50) {
        setCanvasDim({ w: Math.floor(rect.width), h: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute combined bounding box of all currently selected objects
  const selectionBox = useMemo<BBox | null>(() => {
    if (selectedIds.size === 0) return null;
    const boxes: BBox[] = [];
    for (const s of strokes) {
      if (selectedIds.has(s.id)) boxes.push(getStrokeBBox(s));
    }
    for (const tx of texts) {
      if (selectedIds.has(tx.id)) boxes.push(getTextBBox(tx));
    }
    for (const st of stickies) {
      if (selectedIds.has(st.id)) boxes.push(getRectBBox(st.x, st.y, st.w, st.h));
    }
    for (const im of images) {
      if (selectedIds.has(im.id)) boxes.push(getRectBBox(im.x, im.y, im.w, im.h));
    }
    return mergeBBoxes(boxes);
  }, [selectedIds, strokes, texts, stickies, images]);

  const drawInfinitePaper = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      w: number,
      h: number,
      cam: { x: number; y: number; zoom: number }
    ) => {
      ctx.fillStyle = "#fafbfc";
      ctx.fillRect(0, 0, w, h);
      if (paper === "blank") return;

      let stepWorld = 28;
      while (stepWorld * cam.zoom < 16) stepWorld *= 2;
      while (stepWorld * cam.zoom > 72) stepWorld /= 2;

      const stepPx = stepWorld * cam.zoom;
      const startX = ((cam.x % stepPx) + stepPx) % stepPx;
      const startY = ((cam.y % stepPx) + stepPx) % stepPx;

      if (paper === "dots") {
        ctx.fillStyle = "#cbd5e1";
        const r = Math.min(Math.max(1.05, cam.zoom * 1.15), 2.1);
        for (let x = startX; x < w; x += stepPx) {
          for (let y = startY; y < h; y += stepPx) {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = startX; x < w; x += stepPx) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, h);
        }
        for (let y = startY; y < h; y += stepPx) {
          ctx.moveTo(0, y);
          ctx.lineTo(w, y);
        }
        ctx.stroke();
      }
    },
    [paper]
  );

  const redraw = useCallback(
    (
      overrideStrokes?: InkStroke[],
      previewStroke?: InkStroke | null
    ) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const { w, h } = canvasDim;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const cam = cameraRef.current;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawInfinitePaper(ctx, w, h, cam);

      ctx.save();
      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      // Layer 1: Embedded Screenshots / Images
      for (const im of images) {
        const el = imgDomCacheRef.current.get(im.id);
        if (el && el.complete && el.naturalWidth > 0) {
          ctx.save();
          ctx.shadowColor = "rgba(15, 23, 42, 0.10)";
          ctx.shadowBlur = 12;
          ctx.shadowOffsetY = 4;
          ctx.drawImage(el, im.x, im.y, im.w, im.h);
          ctx.restore();
        } else {
          ctx.fillStyle = "#e2e8f0";
          ctx.fillRect(im.x, im.y, im.w, im.h);
        }
      }

      // Layer 2: Sticky Notes (skip currently inline-edited sticky text? render box, overlay textarea!)
      for (const st of stickies) {
        renderStickyOnCanvas(
          ctx,
          editingItem?.kind === "sticky" && editingItem.id === st.id
            ? { ...st, text: "" }
            : st
        );
      }

      const list = overrideStrokes ?? strokes;
      const allStrokes: InkStroke[] = [...list];
      if (previewStroke) allStrokes.push(previewStroke);
      if (remotePreviewStrokeRef.current) {
        allStrokes.push(remotePreviewStrokeRef.current);
      }

      // Layer 3: Highlighters (rendered UNDER opaque ink so black strokes stay crisp!)
      for (const s of allStrokes) {
        if (s.brush === "highlighter") renderInkStroke(ctx, s);
      }

      // Layer 4: Opaque Ink & Vector Shapes
      for (const s of allStrokes) {
        if (s.brush !== "highlighter") renderInkStroke(ctx, s);
      }

      // Layer 5: Text Boxes
      for (const tx of texts) {
        if (editingItem?.kind === "text" && editingItem.id === tx.id) continue;
        renderTextOnCanvas(ctx, tx);
      }

      // Layer 6: Active Lasso Loop
      const lasso = lassoPointsRef.current;
      if (lasso.length > 1) {
        ctx.save();
        ctx.strokeStyle = "#2563eb";
        ctx.fillStyle = "rgba(59, 130, 246, 0.08)";
        ctx.lineWidth = 1.6 / cam.zoom;
        ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
        ctx.beginPath();
        ctx.moveTo(lasso[0].x, lasso[0].y);
        for (let i = 1; i < lasso.length; i++) ctx.lineTo(lasso[i].x, lasso[i].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Layer 7: Ephemeral Laser Pointer Trail (fades over 1.35s!)
      const now = performance.now();
      const laser = laserPointsRef.current;
      if (laser.length > 1) {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (let i = 1; i < laser.length; i++) {
          const p0 = laser[i - 1];
          const p1 = laser[i];
          const age = now - p1.t;
          if (age > 1350) continue;
          const alpha = Math.max(0, 1 - age / 1350);
          // Outer soft glow
          ctx.strokeStyle = `rgba(239, 68, 68, ${(alpha * 0.35).toFixed(3)})`;
          ctx.lineWidth = (12 * alpha) / cam.zoom;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
          // Crisp hot core
          ctx.strokeStyle = `rgba(254, 226, 226, ${(alpha * 0.95).toFixed(3)})`;
          ctx.lineWidth = (4 * alpha) / cam.zoom;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Layer 8: Magnetic Snap Anchor Highlight (when drawing arrows / lines near shapes!)
      if (snapAnchorRef.current) {
        const a = snapAnchorRef.current;
        ctx.save();
        ctx.fillStyle = "rgba(37, 99, 235, 0.22)";
        ctx.beginPath();
        ctx.arc(a.x, a.y, 10 / cam.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#2563eb";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2 / cam.zoom;
        ctx.beginPath();
        ctx.arc(a.x, a.y, 5 / cam.zoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Layer 9: GoodNotes-Style Zoom Writing Box Viewfinder Frame on Main Canvas
      if (zoomBoxOpen) {
        const zb = zoomBox;
        ctx.save();
        ctx.fillStyle = "rgba(37, 99, 235, 0.05)";
        ctx.fillRect(zb.wx, zb.wy, zb.ww, zb.wh);
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 1.8 / cam.zoom;
        ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
        ctx.strokeRect(zb.wx, zb.wy, zb.ww, zb.wh);
        ctx.setLineDash([]);
        // Top-left drag handle pill
        const hW = 78 / cam.zoom;
        const hH = 18 / cam.zoom;
        ctx.fillStyle = "#2563eb";
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(zb.wx, zb.wy - hH - 2 / cam.zoom, hW, hH, 5 / cam.zoom);
        } else {
          ctx.rect(zb.wx, zb.wy - hH - 2 / cam.zoom, hW, hH);
        }
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = `600 ${10 / cam.zoom}px -apple-system, "PingFang SC", sans-serif`;
        ctx.textBaseline = "middle";
        ctx.fillText("拖动书写框", zb.wx + 8 / cam.zoom, zb.wy - hH / 2 - 2 / cam.zoom);
        ctx.restore();
      }

      // Layer 10: Selection Group Bounding Box & Corner Handles
      if (selectionBox) {
        const b = selectionBox;
        ctx.save();
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 1.5 / cam.zoom;
        ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
        ctx.strokeRect(b.minX, b.minY, b.width, b.height);
        ctx.setLineDash([]);

        const hs = 9 / cam.zoom;
        const corners = [
          { x: b.minX, y: b.minY },
          { x: b.maxX, y: b.minY },
          { x: b.minX, y: b.maxY },
          { x: b.maxX, y: b.maxY },
        ];
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 1.8 / cam.zoom;
        for (const c of corners) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, hs / 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.restore();
      ctx.restore();
    },
    [canvasDim, drawInfinitePaper, strokes, texts, stickies, images, selectionBox, editingItem, zoomBoxOpen, zoomBox]
  );

  // Render the GoodNotes-style magnified bottom Zoom Writing Pad
  const redrawZoomCanvas = useCallback(
    (previewStroke?: InkStroke | null) => {
      if (!zoomBoxOpen) return;
      const canvas = zoomCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.floor(rect.width);
      const ch = Math.floor(rect.height);
      if (canvas.width !== Math.floor(cw * dpr) || canvas.height !== Math.floor(ch * dpr)) {
        canvas.width = Math.floor(cw * dpr);
        canvas.height = Math.floor(ch * dpr);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const scaleX = cw / Math.max(zoomBox.ww, 1);
      const scaleY = ch / Math.max(zoomBox.wh, 1);
      const scale = Math.min(scaleX, scaleY);

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Warm comfortable writing pad background
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cw, ch);

      // Subtle ruled handwriting guide lines (baseline + midline + cap line)
      ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
      ctx.lineWidth = 1;
      [0.24, 0.52, 0.8].forEach((ratio, idx) => {
        ctx.save();
        if (idx === 1) ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(0, ch * ratio);
        ctx.lineTo(cw, ch * ratio);
        ctx.stroke();
        ctx.restore();
      });

      // Right 20% auto-advance zone tint
      ctx.fillStyle = "rgba(59, 130, 246, 0.055)";
      ctx.fillRect(cw * 0.8, 0, cw * 0.2, ch);
      ctx.strokeStyle = "rgba(59, 130, 246, 0.25)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cw * 0.8, 0);
      ctx.lineTo(cw * 0.8, ch);
      ctx.stroke();
      ctx.setLineDash([]);

      // Render magnified world content inside viewfinder
      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(-zoomBox.wx, -zoomBox.wy);

      for (const im of images) {
        const el = imgDomCacheRef.current.get(im.id);
        if (el && el.complete && el.naturalWidth > 0) {
          ctx.drawImage(el, im.x, im.y, im.w, im.h);
        }
      }
      for (const st of stickies) renderStickyOnCanvas(ctx, st);
      const all = previewStroke ? [...strokes, previewStroke] : strokes;
      for (const s of all) if (s.brush === "highlighter") renderInkStroke(ctx, s);
      for (const s of all) if (s.brush !== "highlighter") renderInkStroke(ctx, s);
      for (const tx of texts) renderTextOnCanvas(ctx, tx);

      ctx.restore();
      ctx.restore();
    },
    [zoomBoxOpen, zoomBox, strokes, texts, stickies, images]
  );

  useEffect(() => {
    redraw();
    redrawZoomCanvas(zoomActiveStrokeRef.current);
  }, [redraw, redrawZoomCanvas, camera]);

  // Laser animation loop while points are alive
  const ensureLaserLoop = useCallback(() => {
    if (laserRafRef.current !== null) return;
    const tick = () => {
      const now = performance.now();
      laserPointsRef.current = laserPointsRef.current.filter((pt) => now - pt.t < 1350);
      redraw();
      if (laserPointsRef.current.length > 0) {
        laserRafRef.current = requestAnimationFrame(tick);
      } else {
        laserRafRef.current = null;
      }
    };
    laserRafRef.current = requestAnimationFrame(tick);
  }, [redraw]);

  useEffect(() => {
    return () => {
      if (laserRafRef.current !== null) cancelAnimationFrame(laserRafRef.current);
    };
  }, []);

  // Insert an image (from Clipboard Cmd+V or File Picker) centered on viewport
  const addImageFromDataUrl = useCallback(
    (dataUrl: string) => {
      const el = new Image();
      el.onload = () => {
        const natW = el.naturalWidth || 400;
        const natH = el.naturalHeight || 300;
        const maxW = Math.min(540, (canvasDim.w * 0.65) / cameraRef.current.zoom);
        const scale = natW > maxW ? maxW / natW : 1;
        const w = Math.round(natW * scale);
        const h = Math.round(natH * scale);
        const center = screenToWorld(canvasDim.w / 2, canvasDim.h / 2);
        const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        imgDomCacheRef.current.set(id, el);
        pushHistory();
        setImages((prev) => [
          ...prev,
          { id, x: center.wx - w / 2, y: center.wy - h / 2, w, h, dataUrl },
        ]);
        setSelectedIds(new Set([id]));
        setTool("select");
        onNotify("图片已贴入画布");
      };
      el.src = dataUrl;
    },
    [canvasDim, screenToWorld, pushHistory, onNotify]
  );

  const handleInsertImageFile = async () => {
    const picked = await pickFilesDialog(
      "插入图片到画板",
      ["png", "jpg", "jpeg", "webp", "gif"],
      false
    );
    if (!picked || picked.length === 0) return;
    try {
      const fp = picked[0];
      const b64 = await readFileBase64(fp);
      const ext = fp.split(".").pop()?.toLowerCase() || "png";
      const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
      addImageFromDataUrl(`data:${mime};base64,${b64}`);
    } catch (err) {
      onNotify(`插入图片失败: ${err}`);
    }
  };

  // Paste screenshot directly via Cmd/Ctrl+V
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const blob = item.getAsFile();
          if (!blob) return;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") {
              addImageFromDataUrl(reader.result);
            }
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addImageFromDataUrl]);

  // Undo / Redo / Delete / Duplicate / Pan Modifiers
  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const prevSnap = past[past.length - 1];
      setHistoryFuture((f) => [makeSnapshot(), ...f.slice(0, 50)]);
      setStrokes(prevSnap.strokes);
      setTexts(prevSnap.texts);
      setStickies(prevSnap.stickies);
      setImages(prevSnap.images);
      setSelectedIds(new Set());
      return past.slice(0, -1);
    });
  }, [makeSnapshot]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const [nextSnap, ...rest] = future;
      setHistoryPast((p) => [...p.slice(-50), makeSnapshot()]);
      setStrokes(nextSnap.strokes);
      setTexts(nextSnap.texts);
      setStickies(nextSnap.stickies);
      setImages(nextSnap.images);
      setSelectedIds(new Set());
      return rest;
    });
  }, [makeSnapshot]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    pushHistory();
    setStrokes((prev) => prev.filter((s) => !selectedIds.has(s.id)));
    setTexts((prev) => prev.filter((x) => !selectedIds.has(x.id)));
    setStickies((prev) => prev.filter((x) => !selectedIds.has(x.id)));
    setImages((prev) => prev.filter((x) => !selectedIds.has(x.id)));
    setSelectedIds(new Set());
  }, [selectedIds, pushHistory]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    pushHistory();
    const offset = 26 / cameraRef.current.zoom;
    const newSel = new Set<string>();

    const dupStrokes: InkStroke[] = [];
    for (const s of strokes) {
      if (selectedIds.has(s.id)) {
        const nid = `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        newSel.add(nid);
        dupStrokes.push({ ...translateStroke(s, offset, offset), id: nid });
      }
    }
    const dupTexts: WhiteboardText[] = [];
    for (const tx of texts) {
      if (selectedIds.has(tx.id)) {
        const nid = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        newSel.add(nid);
        dupTexts.push({ ...tx, id: nid, x: tx.x + offset, y: tx.y + offset });
      }
    }
    const dupStickies: WhiteboardSticky[] = [];
    for (const st of stickies) {
      if (selectedIds.has(st.id)) {
        const nid = `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        newSel.add(nid);
        dupStickies.push({ ...st, id: nid, x: st.x + offset, y: st.y + offset });
      }
    }
    const dupImages: WhiteboardImage[] = [];
    for (const im of images) {
      if (selectedIds.has(im.id)) {
        const nid = `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        newSel.add(nid);
        dupImages.push({ ...im, id: nid, x: im.x + offset, y: im.y + offset });
      }
    }
    if (dupStrokes.length) setStrokes((p) => [...p, ...dupStrokes]);
    if (dupTexts.length) setTexts((p) => [...p, ...dupTexts]);
    if (dupStickies.length) setStickies((p) => [...p, ...dupStickies]);
    if (dupImages.length) setImages((p) => [...p, ...dupImages]);
    setSelectedIds(newSel);
  }, [selectedIds, strokes, texts, stickies, images, pushHistory]);

  const handleRecolorSelected = useCallback(
    (newColor: string) => {
      if (selectedIds.size === 0) return;
      pushHistory();
      setStrokes((prev) =>
        prev.map((s) => (selectedIds.has(s.id) ? { ...s, color: newColor } : s))
      );
      setTexts((prev) =>
        prev.map((tx) => (selectedIds.has(tx.id) ? { ...tx, color: newColor } : tx))
      );
    },
    [selectedIds, pushHistory]
  );

  // MacBook Force Touch real hardware pressure support (zero-cost enhancement on macOS)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onForce = (ev: Event) => {
      const f = (ev as unknown as { webkitForce?: number }).webkitForce;
      if (typeof f === "number" && f > 0) {
        setDetectedInput("trackpad");
        forcePressureRef.current = Math.min(Math.max((f - 0.55) / 1.45, 0.25), 1.0);
      } else {
        forcePressureRef.current = 0;
      }
    };
    canvas.addEventListener("webkitmouseforcechanged", onForce);
    return () => {
      canvas.removeEventListener("webkitmouseforcechanged", onForce);
    };
  }, []);

  const beginDrawRef = useRef<(sx: number, sy: number, pressure: number, isPan: boolean) => void>(
    () => {}
  );
  const finishDrawRef = useRef<() => void>(() => {});
  const beginZoomDrawRef = useRef<(zx: number, zy: number, pressure: number) => void>(() => {});
  const finishZoomDrawRef = useRef<() => void>(() => {});

  useEffect(() => {
    const isGlideKey = (e: KeyboardEvent) =>
      (e.key === "Alt" && !e.metaKey && !e.ctrlKey) ||
      (e.code === "KeyD" && !e.metaKey && !e.ctrlKey && !e.altKey);

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;

      // Scheme B: Hold Option/Alt or D to lightly glide on ANY laptop trackpad without clicking!
      if (isGlideKey(e)) {
        e.preventDefault();
        if (!glideKeyDownRef.current) {
          glideKeyDownRef.current = true;
          setGlideActive(true);
          setDetectedInput("trackpad");
          const zcur = zoomLastPosRef.current;
          if (zcur && !zoomPointerDownRef.current) {
            beginZoomDrawRef.current(zcur.zx, zcur.zy, 0.5);
          } else {
            const cur = lastCursorPosRef.current;
            if (cur && !isPointerDownRef.current) {
              beginDrawRef.current(cur.sx, cur.sy, 0.5, false);
            }
          }
        }
        return;
      }

      if (e.code === "Space" || e.key === "Control" || e.key === "Shift") {
        setPanModActive(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d" && selectedIds.size > 0) {
        e.preventDefault();
        handleDuplicateSelected();
      } else if ((e.key === "Backspace" || e.key === "Delete") && selectedIds.size > 0) {
        e.preventDefault();
        handleDeleteSelected();
      } else if (e.key === "Escape") {
        setOpenPopover(null);
        setSelectedIds(new Set());
        setEditingItem(null);
        if (glideKeyDownRef.current) {
          glideKeyDownRef.current = false;
          setGlideActive(false);
          finishDrawRef.current();
          finishZoomDrawRef.current();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt" || e.code === "KeyD") {
        if (glideKeyDownRef.current) {
          glideKeyDownRef.current = false;
          setGlideActive(false);
          finishDrawRef.current();
          finishZoomDrawRef.current();
        }
      }
      if (e.code === "Space" || e.key === "Control" || e.key === "Shift") {
        setPanModActive(false);
      }
    };
    const onBlur = () => {
      setPanModActive(false);
      if (glideKeyDownRef.current) {
        glideKeyDownRef.current = false;
        setGlideActive(false);
        finishDrawRef.current();
        finishZoomDrawRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [handleUndo, handleRedo, handleDeleteSelected, handleDuplicateSelected, selectedIds]);

  const getLocalPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  };

  // Smart Mac Trackpad Two-Finger Pan + Pinch-to-Zoom + Mouse Wheel Zoom!
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // 1. Trackpad pinch-to-zoom (browser sets ctrlKey=true) OR Cmd/Ctrl+Wheel OR discrete external mouse wheel
    const isPinchOrModZoom = e.ctrlKey || e.metaKey;
    const isDiscreteMouseWheel =
      e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 48);

    if (isDiscreteMouseWheel && !isPinchOrModZoom) {
      setDetectedInput("mouse");
    } else {
      setDetectedInput("trackpad");
    }

    if (isPinchOrModZoom || isDiscreteMouseWheel) {
      const factor = isPinchOrModZoom
        ? Math.exp(-e.deltaY * 0.01)
        : e.deltaY < 0
        ? 1.12
        : 1 / 1.12;
      setCamera((cam) => {
        const nextZoom = Math.min(Math.max(cam.zoom * factor, 0.15), 8);
        const wx = (sx - cam.x) / cam.zoom;
        const wy = (sy - cam.y) / cam.zoom;
        return {
          zoom: nextZoom,
          x: sx - wx * nextZoom,
          y: sy - wy * nextZoom,
        };
      });
      return;
    }

    // 2. Smooth Mac Trackpad two-finger 2D pan (just like sliding on an iPad screen!)
    setCamera((cam) => ({
      ...cam,
      x: cam.x - e.deltaX,
      y: cam.y - e.deltaY,
    }));
  };

  const hitTestSelectionHandle = (wx: number, wy: number): ResizeHandle | null => {
    if (!selectionBox) return null;
    const b = selectionBox;
    const tol = 11 / cameraRef.current.zoom;
    const handles: { id: ResizeHandle; x: number; y: number }[] = [
      { id: "nw", x: b.minX, y: b.minY },
      { id: "ne", x: b.maxX, y: b.minY },
      { id: "sw", x: b.minX, y: b.maxY },
      { id: "se", x: b.maxX, y: b.maxY },
    ];
    for (const h of handles) {
      if (Math.hypot(wx - h.x, wy - h.y) <= tol) return h.id;
    }
    if (wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY) {
      return "move";
    }
    return null;
  };

  const hitTestTopObject = (
    wx: number,
    wy: number
  ): { kind: "text" | "stroke" | "sticky" | "image"; id: string } | null => {
    const tol = 12 / cameraRef.current.zoom;
    for (let i = texts.length - 1; i >= 0; i--) {
      const b = getTextBBox(texts[i]);
      if (wx >= b.minX && wx <= b.maxX && wy >= b.minY && wy <= b.maxY) {
        return { kind: "text", id: texts[i].id };
      }
    }
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (hitTestStroke(strokes[i], wx, wy, tol)) {
        return { kind: "stroke", id: strokes[i].id };
      }
    }
    for (let i = stickies.length - 1; i >= 0; i--) {
      const st = stickies[i];
      if (wx >= st.x && wx <= st.x + st.w && wy >= st.y && wy <= st.y + st.h) {
        return { kind: "sticky", id: st.id };
      }
    }
    for (let i = images.length - 1; i >= 0; i--) {
      const im = images[i];
      if (wx >= im.x && wx <= im.x + im.w && wy >= im.y && wy <= im.y + im.h) {
        return { kind: "image", id: im.id };
      }
    }
    return null;
  };

  const applyEraserAt = (wx: number, wy: number) => {
    const worldRadius = eraserSize / cameraRef.current.zoom;
    let changed = false;
    const next: InkStroke[] = [];
    for (const s of strokes) {
      if (tool === "eraser-stroke") {
        if (hitTestStroke(s, wx, wy, worldRadius)) changed = true;
        else next.push(s);
      } else {
        const res = eraseStrokePartially(s, wx, wy, worldRadius);
        if (res.length !== 1 || res[0] !== s) changed = true;
        next.push(...res);
      }
    }
    if (changed) {
      if (!eraserSnapshotSavedRef.current) {
        pushHistory();
        eraserSnapshotSavedRef.current = true;
      }
      setStrokes(next);
    }
  };

  const spawnTextAt = (wx: number, wy: number) => {
    const id = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    pushHistory();
    setTexts((prev) => [
      ...prev,
      { id, x: wx, y: wy, text: "", color: activePen.color === "#fde047" ? "#0f172a" : activePen.color, fontSize: 18 },
    ]);
    setSelectedIds(new Set([id]));
    setEditingItem({ kind: "text", id });
  };

  const spawnStickyAt = (wx: number, wy: number) => {
    const id = `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    pushHistory();
    const w = 210;
    const h = 150;
    setStickies((prev) => [
      ...prev,
      { id, x: wx - w / 2, y: wy - h / 2, w, h, text: "", bgColor: STICKY_COLORS[0].bg },
    ]);
    setSelectedIds(new Set([id]));
    setEditingItem({ kind: "sticky", id });
    setTool("select");
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const { wx, wy } = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
    const hit = hitTestTopObject(wx, wy);
    if (hit && (hit.kind === "text" || hit.kind === "sticky")) {
      setSelectedIds(new Set([hit.id]));
      setEditingItem({ kind: hit.kind, id: hit.id });
      return;
    }
    // Double-click blank canvas to immediately type (Apple Freeform feel!)
    if (!hit) {
      spawnTextAt(wx, wy);
    }
  };

  // Magnetic anchor finder for arrows & lines (snaps to shape/sticky/image edge midpoints!)
  const findMagneticAnchor = useCallback(
    (wx: number, wy: number): { x: number; y: number } | null => {
      const tol = 18 / cameraRef.current.zoom;
      const anchors: { x: number; y: number }[] = [];
      const addBoxAnchors = (minX: number, minY: number, maxX: number, maxY: number) => {
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        anchors.push(
          { x: cx, y: minY },
          { x: maxX, y: cy },
          { x: cx, y: maxY },
          { x: minX, y: cy }
        );
      };
      for (const s of strokes) {
        if (s.snappedShape && (s.snappedShape.kind === "rect" || s.snappedShape.kind === "ellipse")) {
          const { x1, y1, x2, y2 } = s.snappedShape;
          addBoxAnchors(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
        }
      }
      for (const st of stickies) addBoxAnchors(st.x, st.y, st.x + st.w, st.y + st.h);
      for (const im of images) addBoxAnchors(im.x, im.y, im.x + im.w, im.y + im.h);

      let best: { x: number; y: number } | null = null;
      let bestDist = tol;
      for (const a of anchors) {
        const d = Math.hypot(wx - a.x, wy - a.y);
        if (d < bestDist) {
          bestDist = d;
          best = a;
        }
      }
      return best;
    },
    [strokes, stickies, images]
  );

  const beginInteractionAt = (
    sx: number,
    sy: number,
    rawPressure: number,
    forcePan: boolean
  ) => {
    setOpenPopover(null);
    if (editingItem) setEditingItem(null);

    setCursorScreen({ x: sx, y: sy });
    lastCursorPosRef.current = { sx, sy };
    isPointerDownRef.current = true;
    setPenDownVisual(true);

    if (tool === "pan" || forcePan || panModActive) {
      panStartRef.current = {
        sx,
        sy,
        cx: cameraRef.current.x,
        cy: cameraRef.current.y,
      };
      return;
    }

    const { wx: rawWx, wy: rawWy } = screenToWorld(sx, sy);

    // Dragging the GoodNotes Zoom Box viewfinder handle on main canvas!
    if (zoomBoxOpen) {
      const zb = zoomBox;
      const hH = 22 / cameraRef.current.zoom;
      const hW = 86 / cameraRef.current.zoom;
      const onHandle =
        rawWx >= zb.wx - 4 / cameraRef.current.zoom &&
        rawWx <= zb.wx + hW &&
        rawWy >= zb.wy - hH - 4 / cameraRef.current.zoom &&
        rawWy <= zb.wy + 4 / cameraRef.current.zoom;
      if (onHandle) {
        zoomFrameDragRef.current = {
          startWx: rawWx,
          startWy: rawWy,
          origWx: zb.wx,
          origWy: zb.wy,
        };
        return;
      }
    }

    const anchor =
      tool === "arrow" || tool === "line" ? findMagneticAnchor(rawWx, rawWy) : null;
    snapAnchorRef.current = anchor;
    const wx = anchor ? anchor.x : rawWx;
    const wy = anchor ? anchor.y : rawWy;

    // Laser pointer (ephemeral glowing presentation beam)
    if (tool === "laser") {
      laserPointsRef.current.push({ x: wx, y: wy, t: performance.now() });
      ensureLaserLoop();
      return;
    }

    // Text / Sticky placement tools
    if (tool === "text") {
      const hit = hitTestTopObject(wx, wy);
      if (hit && hit.kind === "text") {
        setEditingItem({ kind: "text", id: hit.id });
      } else {
        spawnTextAt(wx, wy);
      }
      isPointerDownRef.current = false;
      return;
    }
    if (tool === "sticky") {
      spawnStickyAt(wx, wy);
      isPointerDownRef.current = false;
      return;
    }

    // Select OR Lasso: first check if dragging inside current selection group or handle!
    if (tool === "select" || tool === "lasso") {
      const handle = hitTestSelectionHandle(wx, wy);
      if (handle && selectionBox) {
        pushHistory();
        transformRef.current = {
          handle,
          origBox: selectionBox,
          startWx: wx,
          startWy: wy,
          origStrokes: strokes,
          origTexts: texts,
          origStickies: stickies,
          origImages: images,
        };
        return;
      }

      if (tool === "select") {
        const hit = hitTestTopObject(wx, wy);
        if (hit) {
          const nextSel = new Set([hit.id]);
          setSelectedIds(nextSel);
          const box =
            hit.kind === "stroke"
              ? getStrokeBBox(strokes.find((s) => s.id === hit.id)!)
              : hit.kind === "text"
              ? getTextBBox(texts.find((x) => x.id === hit.id)!)
              : hit.kind === "sticky"
              ? (() => {
                  const st = stickies.find((x) => x.id === hit.id)!;
                  return getRectBBox(st.x, st.y, st.w, st.h);
                })()
              : (() => {
                  const im = images.find((x) => x.id === hit.id)!;
                  return getRectBBox(im.x, im.y, im.w, im.h);
                })();
          pushHistory();
          transformRef.current = {
            handle: "move",
            origBox: box,
            startWx: wx,
            startWy: wy,
            origStrokes: strokes,
            origTexts: texts,
            origStickies: stickies,
            origImages: images,
          };
        } else {
          setSelectedIds(new Set());
        }
        return;
      }

      // Lasso freeform selection loop
      setSelectedIds(new Set());
      lassoPointsRef.current = [{ x: wx, y: wy }];
      return;
    }

    // Eraser
    if (tool === "eraser-partial" || tool === "eraser-stroke") {
      eraserSnapshotSavedRef.current = false;
      applyEraserAt(wx, wy);
      return;
    }

    // Drawing pen / highlighter / shape
    setSelectedIds(new Set());
    const drawBrush = tool as DrawableBrush;
    const isShape =
      drawBrush === "line" ||
      drawBrush === "arrow" ||
      drawBrush === "rect" ||
      drawBrush === "ellipse";

    const curColor =
      isShape && activePen.color === "#fde047" ? "#2563eb" : activePen.color;
    const baseSize = isShape ? Math.max(2.5, activePen.size * 0.8) : activePen.size;
    const worldSize = baseSize / Math.max(cameraRef.current.zoom, 0.35);

    const effPressure =
      forcePressureRef.current > 0 ? forcePressureRef.current : rawPressure;
    const pt = appendStabilizedPoint([], wx, wy, effPressure, 0.62)!;
    const newStroke: InkStroke = {
      id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      brush: drawBrush,
      color: curColor,
      size: worldSize,
      opacity: drawBrush === "highlighter" ? 0.38 : 1,
      points: [pt],
      snappedShape: isShape
        ? { kind: drawBrush, x1: wx, y1: wy, x2: wx, y2: wy }
        : undefined,
    };
    activeStrokeRef.current = newStroke;
    redraw(strokes, newStroke);
  };

  beginDrawRef.current = beginInteractionAt;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    const { sx, sy } = getLocalPos(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    beginInteractionAt(
      sx,
      sy,
      e.pressure,
      e.button === 1 || e.ctrlKey || e.shiftKey
    );
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { sx, sy } = getLocalPos(e);
    setCursorScreen({ x: sx, y: sy });
    lastCursorPosRef.current = { sx, sy };

    // If user is already holding Option/Alt or D and glides into the canvas, start drawing immediately!
    if (glideKeyDownRef.current && !isPointerDownRef.current) {
      beginInteractionAt(sx, sy, e.pressure, false);
      return;
    }

    // Live magnetic anchor preview while hovering with arrow / line tool
    if (!isPointerDownRef.current) {
      if (tool === "arrow" || tool === "line") {
        const { wx: hwx, wy: hwy } = screenToWorld(sx, sy);
        const hitAnchor = findMagneticAnchor(hwx, hwy);
        const prev = snapAnchorRef.current;
        if (prev?.x !== hitAnchor?.x || prev?.y !== hitAnchor?.y) {
          snapAnchorRef.current = hitAnchor;
          redraw();
        }
      } else if (snapAnchorRef.current) {
        snapAnchorRef.current = null;
        redraw();
      }
      return;
    }

    if (panStartRef.current) {
      const dx = sx - panStartRef.current.sx;
      const dy = sy - panStartRef.current.sy;
      setCamera({
        x: panStartRef.current.cx + dx,
        y: panStartRef.current.cy + dy,
        zoom: cameraRef.current.zoom,
      });
      return;
    }

    const { wx: rawWx, wy: rawWy } = screenToWorld(sx, sy);

    if (zoomFrameDragRef.current) {
      const zf = zoomFrameDragRef.current;
      const nextWx = zf.origWx + (rawWx - zf.startWx);
      const nextWy = zf.origWy + (rawWy - zf.startWy);
      setZoomBox((prev) => ({
        ...prev,
        wx: nextWx,
        wy: nextWy,
        lineStartX: nextWx,
      }));
      return;
    }

    const activeAnchor =
      tool === "arrow" || tool === "line" ? findMagneticAnchor(rawWx, rawWy) : null;
    snapAnchorRef.current = activeAnchor;
    const wx = activeAnchor ? activeAnchor.x : rawWx;
    const wy = activeAnchor ? activeAnchor.y : rawWy;

    if (tool === "laser") {
      laserPointsRef.current.push({ x: wx, y: wy, t: performance.now() });
      ensureLaserLoop();
      return;
    }

    if (transformRef.current) {
      const tr = transformRef.current;
      const dx = wx - tr.startWx;
      const dy = wy - tr.startWy;

      if (tr.handle === "move") {
        setStrokes(
          tr.origStrokes.map((s) => (selectedIds.has(s.id) ? translateStroke(s, dx, dy) : s))
        );
        setTexts(
          tr.origTexts.map((tx) =>
            selectedIds.has(tx.id) ? { ...tx, x: tx.x + dx, y: tx.y + dy } : tx
          )
        );
        setStickies(
          tr.origStickies.map((st) =>
            selectedIds.has(st.id) ? { ...st, x: st.x + dx, y: st.y + dy } : st
          )
        );
        setImages(
          tr.origImages.map((im) =>
            selectedIds.has(im.id) ? { ...im, x: im.x + dx, y: im.y + dy } : im
          )
        );
      } else {
        let minX = tr.origBox.minX;
        let minY = tr.origBox.minY;
        let maxX = tr.origBox.maxX;
        let maxY = tr.origBox.maxY;
        if (tr.handle.includes("w")) minX = Math.min(maxX - 18, tr.origBox.minX + dx);
        if (tr.handle.includes("e")) maxX = Math.max(minX + 18, tr.origBox.maxX + dx);
        if (tr.handle.includes("n")) minY = Math.min(maxY - 18, tr.origBox.minY + dy);
        if (tr.handle.includes("s")) maxY = Math.max(minY + 18, tr.origBox.maxY + dy);
        const newBox: BBox = {
          minX,
          minY,
          maxX,
          maxY,
          width: maxX - minX,
          height: maxY - minY,
        };
        const scaleX = newBox.width / Math.max(tr.origBox.width, 1);
        const scaleY = newBox.height / Math.max(tr.origBox.height, 1);

        setStrokes(
          tr.origStrokes.map((s) =>
            selectedIds.has(s.id) ? scaleStrokeFromBox(s, tr.origBox, newBox) : s
          )
        );
        setTexts(
          tr.origTexts.map((tx) =>
            selectedIds.has(tx.id)
              ? {
                  ...tx,
                  x: newBox.minX + (tx.x - tr.origBox.minX) * scaleX,
                  y: newBox.minY + (tx.y - tr.origBox.minY) * scaleY,
                  fontSize: Math.max(10, Math.min(72, tx.fontSize * ((scaleX + scaleY) / 2))),
                }
              : tx
          )
        );
        setStickies(
          tr.origStickies.map((st) =>
            selectedIds.has(st.id)
              ? {
                  ...st,
                  x: newBox.minX + (st.x - tr.origBox.minX) * scaleX,
                  y: newBox.minY + (st.y - tr.origBox.minY) * scaleY,
                  w: Math.max(90, st.w * scaleX),
                  h: Math.max(60, st.h * scaleY),
                }
              : st
          )
        );
        setImages(
          tr.origImages.map((im) =>
            selectedIds.has(im.id)
              ? {
                  ...im,
                  x: newBox.minX + (im.x - tr.origBox.minX) * scaleX,
                  y: newBox.minY + (im.y - tr.origBox.minY) * scaleY,
                  w: Math.max(36, im.w * scaleX),
                  h: Math.max(36, im.h * scaleY),
                }
              : im
          )
        );
      }
      return;
    }

    if (tool === "lasso" && lassoPointsRef.current.length > 0) {
      lassoPointsRef.current.push({ x: wx, y: wy });
      redraw();
      return;
    }

    if (tool === "eraser-partial" || tool === "eraser-stroke") {
      applyEraserAt(wx, wy);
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
        x2: wx,
        y2: wy,
      };
      redraw(strokes, active);
      return;
    }

    if (active.snappedShape) {
      active.snappedShape = { ...active.snappedShape, x2: wx, y2: wy };
      redraw(strokes, active);
      return;
    }

    const effPressure =
      forcePressureRef.current > 0 ? forcePressureRef.current : e.pressure;
    const nextPt = appendStabilizedPoint(active.points, wx, wy, effPressure, 0.62);
    if (nextPt) {
      active.points.push(nextPt);
      redraw(strokes, active);

      if (holdSnap && (active.brush === "fountain" || active.brush === "pen")) {
        if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
        holdTimerRef.current = setTimeout(() => {
          if (!activeStrokeRef.current || activeStrokeRef.current.snappedShape) return;
          const shape = recognizeHoldShape(activeStrokeRef.current.points);
          if (shape) {
            activeStrokeRef.current.snappedShape = shape;
            redraw(strokes, activeStrokeRef.current);
          }
        }, 360);
      }
    }
  };

  const handlePointerUp = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    isPointerDownRef.current = false;
    setPenDownVisual(false);
    panStartRef.current = null;
    transformRef.current = null;
    zoomFrameDragRef.current = null;
    snapAnchorRef.current = null;
    eraserSnapshotSavedRef.current = false;

    // Commit Lasso selection across ALL board objects
    if (lassoPointsRef.current.length > 3) {
      const poly = lassoPointsRef.current;
      const found = new Set<string>();
      for (const s of strokes) {
        if (isStrokeInLasso(s, poly)) found.add(s.id);
      }
      for (const tx of texts) {
        if (isBBoxInLasso(getTextBBox(tx), poly)) found.add(tx.id);
      }
      for (const st of stickies) {
        if (isBBoxInLasso(getRectBBox(st.x, st.y, st.w, st.h), poly)) found.add(st.id);
      }
      for (const im of images) {
        if (isBBoxInLasso(getRectBBox(im.x, im.y, im.w, im.h), poly)) found.add(im.id);
      }
      setSelectedIds(found);
      lassoPointsRef.current = [];
      redraw();
      return;
    }
    lassoPointsRef.current = [];

    const active = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (!active) return;

    pushHistory();
    setStrokes((prev) => [...prev, active]);
  };

  finishDrawRef.current = handlePointerUp;

  // ==================== GoodNotes Zoom Box Pointer Handlers ====================
  const openOrToggleZoomBox = () => {
    setZoomBoxOpen((prev) => {
      if (!prev) {
        const center = screenToWorld(canvasDim.w / 2, canvasDim.h * 0.36);
        const ww = 300 / (zoomBoxMag / 2.5);
        const wh = 92 / (zoomBoxMag / 2.5);
        const startX = center.wx - ww / 2;
        setZoomBox({
          wx: startX,
          wy: center.wy - wh / 2,
          ww,
          wh,
          lineStartX: startX,
        });
        if (tool === "select" || tool === "pan" || tool === "text" || tool === "sticky") {
          setTool(activePen.brush);
        }
      }
      return !prev;
    });
  };

  const zoomCoordToWorld = (zx: number, zy: number) => {
    const canvas = zoomCanvasRef.current;
    if (!canvas) return { wx: zoomBox.wx, wy: zoomBox.wy };
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(
      rect.width / Math.max(zoomBox.ww, 1),
      rect.height / Math.max(zoomBox.wh, 1)
    );
    return {
      wx: zoomBox.wx + zx / scale,
      wy: zoomBox.wy + zy / scale,
    };
  };

  const beginZoomDraw = (zx: number, zy: number, rawPressure: number) => {
    zoomPointerDownRef.current = true;
    setPenDownVisual(true);
    const { wx, wy } = zoomCoordToWorld(zx, zy);

    if (tool === "eraser-partial" || tool === "eraser-stroke") {
      eraserSnapshotSavedRef.current = false;
      applyEraserAt(wx, wy);
      return;
    }

    const drawBrush: DrawableBrush =
      tool === "highlighter" || tool === "pen" || tool === "fountain"
        ? tool
        : activePen.brush;
    const worldSize = Math.max(1.6, activePen.size * 0.72);
    const effP = forcePressureRef.current > 0 ? forcePressureRef.current : rawPressure;
    const pt = appendStabilizedPoint([], wx, wy, effP, 0.58)!;
    const stroke: InkStroke = {
      id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      brush: drawBrush,
      color: activePen.color,
      size: worldSize,
      opacity: drawBrush === "highlighter" ? 0.38 : 1,
      points: [pt],
    };
    zoomActiveStrokeRef.current = stroke;
    redraw(strokes, stroke);
    redrawZoomCanvas(stroke);
  };

  const finishZoomDraw = () => {
    zoomPointerDownRef.current = false;
    setPenDownVisual(false);
    eraserSnapshotSavedRef.current = false;
    const active = zoomActiveStrokeRef.current;
    zoomActiveStrokeRef.current = null;
    if (!active) return;

    pushHistory();
    const nextStrokes = [...strokes, active];
    setStrokes(nextStrokes);

    // GoodNotes auto-advance: if stroke reached the right 20% blue zone, smoothly slide viewfinder right!
    const b = getStrokeBBox(active);
    if (b.maxX > zoomBox.wx + zoomBox.ww * 0.8) {
      setZoomBox((prev) => ({ ...prev, wx: prev.wx + prev.ww * 0.55 }));
    }
  };

  beginZoomDrawRef.current = beginZoomDraw;
  finishZoomDrawRef.current = finishZoomDraw;

  const handleZoomPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const zx = e.clientX - rect.left;
    const zy = e.clientY - rect.top;
    setZoomCursor({ x: zx, y: zy });
    zoomLastPosRef.current = { zx, zy };
    e.currentTarget.setPointerCapture(e.pointerId);
    beginZoomDraw(zx, zy, e.pressure);
  };

  const handleZoomPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const zx = e.clientX - rect.left;
    const zy = e.clientY - rect.top;
    setZoomCursor({ x: zx, y: zy });
    zoomLastPosRef.current = { zx, zy };

    if (glideKeyDownRef.current && !zoomPointerDownRef.current) {
      beginZoomDraw(zx, zy, e.pressure);
      return;
    }
    if (!zoomPointerDownRef.current) return;

    const { wx, wy } = zoomCoordToWorld(zx, zy);
    if (tool === "eraser-partial" || tool === "eraser-stroke") {
      applyEraserAt(wx, wy);
      return;
    }
    const active = zoomActiveStrokeRef.current;
    if (!active) return;
    const effP = forcePressureRef.current > 0 ? forcePressureRef.current : e.pressure;
    const nextPt = appendStabilizedPoint(active.points, wx, wy, effP, 0.58);
    if (nextPt) {
      active.points.push(nextPt);
      redraw(strokes, active);
      redrawZoomCanvas(active);
    }
  };

  const zoomAtCenter = (factor: number) => {
    const cx = canvasDim.w / 2;
    const cy = canvasDim.h / 2;
    setCamera((cam) => {
      const nextZoom = Math.min(Math.max(cam.zoom * factor, 0.15), 8);
      const wx = (cx - cam.x) / cam.zoom;
      const wy = (cy - cam.y) / cam.zoom;
      return { zoom: nextZoom, x: cx - wx * nextZoom, y: cy - wy * nextZoom };
    });
  };

  const resetViewToFit = () => {
    const boxes: BBox[] = [
      ...strokes.map(getStrokeBBox),
      ...texts.map(getTextBBox),
      ...stickies.map((s) => getRectBBox(s.x, s.y, s.w, s.h)),
      ...images.map((im) => getRectBBox(im.x, im.y, im.w, im.h)),
    ];
    const b = mergeBBoxes(boxes);
    if (!b) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const pad = 64;
    const zoom = Math.min(
      Math.max(
        Math.min(
          (canvasDim.w - pad * 2) / Math.max(b.width, 1),
          (canvasDim.h - pad * 2) / Math.max(b.height, 1)
        ),
        0.25
      ),
      2.5
    );
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    setCamera({
      zoom,
      x: canvasDim.w / 2 - cx * zoom,
      y: canvasDim.h / 2 - cy * zoom,
    });
  };

  // High-DPI full-content PNG renderer
  const renderExportPngCanvas = (): HTMLCanvasElement | null => {
    const boxes: BBox[] = [
      ...strokes.map(getStrokeBBox),
      ...texts.map(getTextBBox),
      ...stickies.map((s) => getRectBBox(s.x, s.y, s.w, s.h)),
      ...images.map((im) => getRectBBox(im.x, im.y, im.w, im.h)),
    ];
    const b = mergeBBoxes(boxes);
    if (!b) return null;

    const pad = 40;
    const scale = 2;
    const vw = Math.max(300, Math.ceil(b.width + pad * 2));
    const vh = Math.max(200, Math.ceil(b.height + pad * 2));
    const out = document.createElement("canvas");
    out.width = vw * scale;
    out.height = vh * scale;
    const ctx = out.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, vw, vh);
    ctx.translate(-(b.minX - pad), -(b.minY - pad));

    for (const im of images) {
      const el = imgDomCacheRef.current.get(im.id);
      if (el && el.complete && el.naturalWidth > 0) {
        ctx.drawImage(el, im.x, im.y, im.w, im.h);
      }
    }
    for (const st of stickies) renderStickyOnCanvas(ctx, st);
    for (const s of strokes) if (s.brush === "highlighter") renderInkStroke(ctx, s);
    for (const s of strokes) if (s.brush !== "highlighter") renderInkStroke(ctx, s);
    for (const tx of texts) renderTextOnCanvas(ctx, tx);
    return out;
  };

  const handleExportPng = async () => {
    setOpenPopover(null);
    const out = renderExportPngCanvas();
    if (!out) {
      onNotify("画板还是空的");
      return;
    }
    const picked = await saveFileDialog(t.wbExportPng, `${title}.png`, ["png"]);
    if (!picked) return;
    try {
      await saveBinaryBase64(picked, out.toDataURL("image/png"));
      onNotify(`${t.wbExportPng}: ${picked}`);
    } catch (err) {
      onNotify(`${err}`);
    }
  };

  const handleExportSvg = async () => {
    setOpenPopover(null);
    const svg = exportStrokesToSvg(strokes, 36, { texts, stickies, images });
    const picked = await saveFileDialog(t.wbExportSvg, `${title}.svg`, ["svg"]);
    if (!picked) return;
    try {
      await writeTextFile(picked, svg, "UTF-8", "LF");
      onNotify(`${t.wbExportSvg}: ${picked}`);
    } catch (err) {
      onNotify(`${err}`);
    }
  };

  const handleCopyPng = async () => {
    setOpenPopover(null);
    const out = renderExportPngCanvas();
    if (!out) return;
    try {
      const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/png"));
      if (blob && navigator.clipboard && "ClipboardItem" in window) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        onNotify(t.wbCopyPng);
      }
    } catch {
      onNotify(t.wbExportPng);
    }
  };

  const updateActivePen = (patch: Partial<PenSlot>) => {
    setPenSlots((prev) =>
      prev.map((slot) => (slot.id === activePenId ? { ...slot, ...patch } : slot))
    );
  };

  const isEmpty =
    strokes.length === 0 &&
    texts.length === 0 &&
    stickies.length === 0 &&
    images.length === 0;
  const isEraser = tool === "eraser-partial" || tool === "eraser-stroke";
  const isShapeTool =
    tool === "line" || tool === "arrow" || tool === "rect" || tool === "ellipse";
  const useCustomHoverNib =
    !panModActive &&
    !editingItem &&
    tool !== "pan" &&
    tool !== "select" &&
    tool !== "text" &&
    tool !== "sticky" &&
    !isEraser;

  const activeEditingText =
    editingItem?.kind === "text"
      ? texts.find((x) => x.id === editingItem.id) ?? null
      : null;
  const activeEditingSticky =
    editingItem?.kind === "sticky"
      ? stickies.find((x) => x.id === editingItem.id) ?? null
      : null;

  const selBarPos = selectionBox
    ? worldToScreen((selectionBox.minX + selectionBox.maxX) / 2, selectionBox.minY)
    : null;

  return (
    <div
      ref={wrapRef}
      onContextMenu={(e) => e.preventDefault()}
      className="h-full w-full relative overflow-hidden bg-[#fafbfc] select-none"
    >
      {/* 100% Full-Bleed Infinite Vector Canvas */}
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          setCursorScreen(null);
          lastCursorPosRef.current = null;
        }}
        style={{ width: canvasDim.w, height: canvasDim.h, touchAction: "none" }}
        className={`block ${
          panModActive || tool === "pan"
            ? "cursor-grab active:cursor-grabbing"
            : tool === "select"
            ? "cursor-default"
            : tool === "text"
            ? "cursor-text"
            : isEraser || useCustomHoverNib
            ? "cursor-none"
            : "cursor-crosshair"
        }`}
      />

      {/* Custom High-Visibility Hover Pen Nib + Precision Alignment Crosshairs (Apple Pencil Hover feel!) */}
      {useCustomHoverNib && cursorScreen && (() => {
        const nibColor =
          tool === "laser"
            ? "#ef4444"
            : tool === "lasso"
            ? "#2563eb"
            : activePen.color === "#fde047"
            ? "#eab308"
            : activePen.color;
        const dotSize = Math.min(20, Math.max(5, activePen.size * (tool === "highlighter" ? 2.2 : 1.15)));
        const ringSize = penDownVisual || glideActive ? Math.max(dotSize + 6, 14) : Math.max(dotSize + 18, 26);
        return (
          <div
            style={{
              left: cursorScreen.x,
              top: cursorScreen.y,
            }}
            className="pointer-events-none fixed-like absolute z-30 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
          >
            {/* Delicate alignment ticks shown while hovering (disappear cleanly once pen touches down!) */}
            {!(penDownVisual || glideActive) && (
              <>
                <span className="absolute -top-4 w-[1.5px] h-2.5 bg-slate-500/45 rounded-full" />
                <span className="absolute -bottom-4 w-[1.5px] h-2.5 bg-slate-500/45 rounded-full" />
                <span className="absolute -left-4 h-[1.5px] w-2.5 bg-slate-500/45 rounded-full" />
                <span className="absolute -right-4 h-[1.5px] w-2.5 bg-slate-500/45 rounded-full" />
              </>
            )}
            {/* Tactile outer ring that contracts when pen touches down */}
            <div
              style={{
                width: ringSize,
                height: ringSize,
                borderColor: nibColor,
              }}
              className="rounded-full border-[1.5px] bg-white/25 transition-all duration-75 flex items-center justify-center shadow-xs"
            >
              {/* Crisp real-size colored ink tip with white contrast halo */}
              <div
                style={{
                  width: dotSize,
                  height: dotSize,
                  backgroundColor: nibColor,
                  boxShadow: "0 0 0 1.5px #ffffff, 0 1px 4px rgba(15,23,42,0.35)",
                }}
                className="rounded-full"
              />
            </div>
          </div>
        );
      })()}

      {/* Subtle Active Glide Banner */}
      {glideActive && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium shadow-lg">
          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
          <span>轻滑落笔中</span>
        </div>
      )}

      {/* Custom Eraser Ring Cursor */}
      {isEraser && cursorScreen && (
        <div
          style={{
            left: cursorScreen.x - eraserSize,
            top: cursorScreen.y - eraserSize,
            width: eraserSize * 2,
            height: eraserSize * 2,
          }}
          className={`pointer-events-none absolute rounded-full border-2 ${
            tool === "eraser-stroke"
              ? "border-rose-500 bg-rose-500/10"
              : "border-slate-700 bg-slate-500/10"
          }`}
        />
      )}

      {/* Inline Text Editor Overlay */}
      {activeEditingText && (() => {
        const pos = worldToScreen(activeEditingText.x, activeEditingText.y);
        return (
          <textarea
            autoFocus
            value={activeEditingText.text}
            placeholder="输入文字（Esc 完成）..."
            onChange={(e) => {
              const val = e.target.value;
              setTexts((prev) =>
                prev.map((tx) =>
                  tx.id === activeEditingText.id ? { ...tx, text: val } : tx
                )
              );
            }}
            onBlur={() => {
              if (!activeEditingText.text.trim()) {
                setTexts((prev) => prev.filter((tx) => tx.id !== activeEditingText.id));
              }
              setEditingItem(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.currentTarget.blur();
              }
            }}
            style={{
              left: pos.sx,
              top: pos.sy,
              fontSize: `${Math.max(12, activeEditingText.fontSize * camera.zoom)}px`,
              color: activeEditingText.color,
              lineHeight: 1.42,
            }}
            className="absolute z-30 min-w-[180px] min-h-[38px] bg-white/85 backdrop-blur-xs border border-[var(--accent)] rounded-md px-1.5 py-0.5 outline-none resize shadow-md font-medium"
          />
        );
      })()}

      {/* Inline Sticky Note Editor Overlay */}
      {activeEditingSticky && (() => {
        const pos = worldToScreen(activeEditingSticky.x, activeEditingSticky.y);
        return (
          <div
            style={{
              left: pos.sx,
              top: pos.sy,
              width: activeEditingSticky.w * camera.zoom,
              height: activeEditingSticky.h * camera.zoom,
              backgroundColor: activeEditingSticky.bgColor,
            }}
            className="absolute z-30 rounded-xl shadow-lg border border-blue-500/70 flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-2 py-1 border-b border-black/10 bg-black/[0.03]">
              <div className="flex items-center gap-1">
                {STICKY_COLORS.map((sc) => (
                  <button
                    key={sc.bg}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      setStickies((prev) =>
                        prev.map((st) =>
                          st.id === activeEditingSticky.id
                            ? { ...st, bgColor: sc.bg }
                            : st
                        )
                      )
                    }
                    style={{ backgroundColor: sc.bg, borderColor: sc.border }}
                    className="w-3.5 h-3.5 rounded-full border cursor-pointer"
                  />
                ))}
              </div>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setEditingItem(null)}
                className="text-[10px] text-slate-600 hover:text-slate-900 cursor-pointer px-1"
              >
                完成
              </button>
            </div>
            <textarea
              autoFocus
              value={activeEditingSticky.text}
              placeholder="输入便签内容..."
              onChange={(e) => {
                const val = e.target.value;
                setStickies((prev) =>
                  prev.map((st) =>
                    st.id === activeEditingSticky.id ? { ...st, text: val } : st
                  )
                );
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") setEditingItem(null);
              }}
              className="flex-1 w-full bg-transparent p-2.5 text-sm text-slate-800 outline-none resize-none leading-relaxed"
            />
          </div>
        );
      })()}

      {/* Floating Selection Group Action Bar (appears right above Lasso / Selected items!) */}
      {selBarPos && selectedIds.size > 0 && !editingItem && (
        <div
          style={{
            left: Math.min(Math.max(120, selBarPos.sx), canvasDim.w - 140),
            top: Math.max(54, selBarPos.sy - 46),
          }}
          className="absolute -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] shadow-xl backdrop-blur-md"
        >
          {PALETTE.slice(0, 6).map((c) => (
            <button
              key={c}
              onClick={() => handleRecolorSelected(c)}
              style={{ backgroundColor: c }}
              title="一键改色"
              className="w-4 h-4 rounded-full border border-black/15 hover:scale-115 transition-transform cursor-pointer"
            />
          ))}
          <span className="w-px h-3.5 bg-[var(--border-subtle)] mx-0.5" />
          <Tooltip label="复制一份 (⌘D)" placement="top">
            <button
              onClick={handleDuplicateSelected}
              className="p-1 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <CopyPlus className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label="删除所选 (Delete)" placement="top">
            <button
              onClick={handleDeleteSelected}
              className="p-1 rounded-full hover:bg-rose-500/15 text-rose-500 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      )}

      {/* Top-Right Compact Floating Frosted Action Pill */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1 px-2 py-1 rounded-2xl bg-[var(--bg-surface)]/90 border border-[var(--border-subtle)] shadow-lg backdrop-blur-md text-[var(--text-primary)]">
        <Tooltip label={`${t.wbUndo} (⌘Z)`}>
          <button
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            className="p-1.5 rounded-xl hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="w-4 h-4" />
          </button>
        </Tooltip>
        <Tooltip label={`${t.wbRedo} (⇧⌘Z)`}>
          <button
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            className="p-1.5 rounded-xl hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="w-4 h-4" />
          </button>
        </Tooltip>

        <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

        {/* Wireless Mobile / Tablet Touchpad Sync Button + QR Popover */}
        <div className="relative">
          <Tooltip
            label={
              syncInfo
                ? syncClients > 0
                  ? isZh
                    ? `已连接 ${syncClients} 台`
                    : `${syncClients} connected`
                  : isZh
                  ? "无线画板（等待扫码）"
                  : "Wireless Touchpad (Waiting)"
                : isZh
                ? "无线画板"
                : "Wireless Touchpad"
            }
          >
            <button
              disabled={syncStarting}
              onClick={handleToggleMobileSync}
              className={`relative p-1.5 rounded-xl cursor-pointer ${
                syncInfo
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)]"
              }`}
            >
              <Smartphone className="w-4 h-4" />
              {syncInfo && (
                <span
                  className={`absolute top-1 right-1 w-2 h-2 rounded-full ${
                    syncClients > 0
                      ? "bg-emerald-500 animate-pulse"
                      : "bg-amber-400"
                  }`}
                />
              )}
            </button>
          </Tooltip>

          {openPopover === "mobile" && syncInfo && (() => {
            const activeEndpoint =
              syncInfo.candidates?.[syncAdapterIdx] ?? {
                label: "局域网",
                iface: "lan",
                ip: syncInfo.ip,
                url: syncInfo.url,
                qrSvg: syncInfo.qrSvg,
                recommended: true,
              };
            return (
            <div className="absolute right-0 top-10 z-40 w-76 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-3.5 space-y-3 text-xs select-none">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-[var(--accent)]" />
                  {isZh ? "无线画板" : "Wireless Touchpad"}
                </span>
                <button
                  onClick={() => setOpenPopover(null)}
                  className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[11px]">
                <span className="flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      syncClients > 0
                        ? "bg-emerald-500 animate-pulse"
                        : "bg-amber-400"
                    }`}
                  />
                  <span className="text-[var(--text-primary)] font-medium">
                    {syncClients > 0
                      ? isZh
                        ? `已连接 ${syncClients} 台`
                        : `${syncClients} device connected`
                      : isZh
                      ? "等待扫码..."
                      : "Waiting for scan..."}
                  </span>
                </span>
                <div className="flex items-center gap-1">
                  {syncInfo.supportsAutoHotspot && (
                    <Tooltip label={isZh ? "一键开启 Windows 移动热点" : "Start Windows Mobile Hotspot"}>
                      <button
                        disabled={hotspotLoading}
                        onClick={handleOpenHotspot}
                        className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[10px] text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                      >
                        <Wifi className="w-3 h-3 text-[var(--accent)]" />
                        <span>{isZh ? "开热点" : "Hotspot"}</span>
                      </button>
                    </Tooltip>
                  )}
                  <Tooltip label={isZh ? "刷新网卡" : "Refresh LAN adapters"}>
                    <button
                      onClick={() => refreshSyncAdapters(true)}
                      className="p-1 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </Tooltip>
                </div>
              </div>

              {/* Windows auto-hotspot 2-step QR tabs (only shown after Windows hotspot starts) */}
              {syncInfo.supportsAutoHotspot && hotspotInfo?.wifiQrSvg && (
                <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-app)] p-0.5 border border-[var(--border-subtle)] text-[11px]">
                  <button
                    onClick={() => setShowWifiQr(true)}
                    className={`flex-1 py-1 rounded-md cursor-pointer transition-colors ${
                      showWifiQr
                        ? "bg-[var(--bg-surface)] text-[var(--accent)] font-medium shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {isZh ? "1. 扫码连热点" : "1. Join Hotspot"}
                  </button>
                  <button
                    onClick={() => setShowWifiQr(false)}
                    className={`flex-1 py-1 rounded-md cursor-pointer transition-colors ${
                      !showWifiQr
                        ? "bg-[var(--bg-surface)] text-[var(--accent)] font-medium shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {isZh ? "2. 扫码进画板" : "2. Open Canvas"}
                  </button>
                </div>
              )}

              {syncInfo.candidates && syncInfo.candidates.length > 1 && !showWifiQr && (
                <div className="flex flex-wrap gap-1.5">
                  {syncInfo.candidates.map((cand, idx) => (
                    <button
                      key={cand.ip}
                      onClick={() => setSyncAdapterIdx(idx)}
                      className={`px-2 py-1 rounded-lg text-[10px] border transition-colors cursor-pointer ${
                        idx === syncAdapterIdx
                          ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)] font-medium"
                          : "bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--accent)]"
                      }`}
                    >
                      {cand.label} · {cand.ip}
                    </button>
                  ))}
                </div>
              )}

              {/* Scannable QR Code SVG */}
              <div className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-white border border-slate-200">
                <div
                  className="w-[176px] h-[176px] [&>svg]:w-full [&>svg]:h-full"
                  dangerouslySetInnerHTML={{
                    __html:
                      showWifiQr && hotspotInfo?.wifiQrSvg
                        ? hotspotInfo.wifiQrSvg
                        : activeEndpoint.qrSvg,
                  }}
                />
                <div className="text-[11px] text-slate-600 text-center">
                  {showWifiQr && hotspotInfo?.ssid
                    ? isZh
                      ? `热点：${hotspotInfo.ssid}${hotspotInfo.password ? ` · 密码：${hotspotInfo.password}` : ""}`
                      : `SSID: ${hotspotInfo.ssid}${hotspotInfo.password ? ` · Pass: ${hotspotInfo.password}` : ""}`
                    : isZh
                    ? "同 Wi-Fi 微信 / 浏览器扫码连接"
                    : "Scan with phone browser on same Wi-Fi"}
                </div>
              </div>

              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)]">
                <span className="truncate flex-1">{activeEndpoint.url}</span>
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(activeEndpoint.url);
                    onNotify(isZh ? "链接已复制" : "URL copied");
                  }}
                  className="text-[var(--accent)] hover:underline shrink-0 font-sans cursor-pointer"
                >
                  {isZh ? "复制" : "Copy"}
                </button>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  onClick={() => setOpenPopover(null)}
                  className="flex-1 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[var(--text-primary)] font-medium cursor-pointer"
                >
                  {isZh ? "收起" : "Hide"}
                </button>
                <button
                  onClick={handleStopMobileSync}
                  className="flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 font-medium cursor-pointer"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  {isZh ? "断开" : "Stop"}
                </button>
              </div>
            </div>
            );
          })()}
        </div>

        <Tooltip label="手写放大框">
          <button
            onClick={openOrToggleZoomBox}
            className={`p-1.5 rounded-xl cursor-pointer ${
              zoomBoxOpen
                ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
            }`}
          >
            <ScanSearch className="w-4 h-4" />
          </button>
        </Tooltip>

        <Tooltip label="切换纸张背景">
          <button
            onClick={() =>
              setPaper((p) => (p === "dots" ? "grid" : p === "grid" ? "blank" : "dots"))
            }
            className="p-1.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <Grid className="w-4 h-4" />
          </button>
        </Tooltip>

        <Tooltip label="插入图片 (⌘V)">
          <button
            onClick={handleInsertImageFile}
            className="p-1.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
          >
            <ImagePlus className="w-4 h-4" />
          </button>
        </Tooltip>

        <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

        <Tooltip label="保存画板 (⌘S)">
          <button
            onClick={() => onSave?.()}
            className={`p-1.5 rounded-xl cursor-pointer ${
              dirty || !filePath
                ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
            }`}
          >
            <Save className="w-4 h-4" />
          </button>
        </Tooltip>

        {onSaveToVault && (
          <Tooltip label="存入文档库">
            <button
              onClick={onSaveToVault}
              className="p-1.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
            >
              <FolderInput className="w-4 h-4" />
            </button>
          </Tooltip>
        )}

        {/* Export Popover */}
        <div className="relative">
          <Tooltip label="导出或复制画板">
            <button
              onClick={() =>
                setOpenPopover((p) => (p === "export" ? null : "export"))
              }
              className="p-1.5 rounded-xl hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Download className="w-4 h-4" />
            </button>
          </Tooltip>
          {openPopover === "export" && (
            <div className="absolute right-0 top-10 w-40 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl p-1.5 space-y-0.5 text-xs">
              <button
                onClick={handleCopyPng}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>复制为图片</span>
              </button>
              <button
                onClick={handleExportPng}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>导出高清 PNG</span>
              </button>
              <button
                onClick={handleExportSvg}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <FileCode className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>导出矢量 SVG</span>
              </button>
            </div>
          )}
        </div>

        <Tooltip label={t.wbClear}>
          <button
            disabled={isEmpty}
            onClick={() => {
              if (!isEmpty) {
                pushHistory();
                setStrokes([]);
                setTexts([]);
                setStickies([]);
                setImages([]);
                setSelectedIds(new Set());
              }
            }}
            className="p-1.5 rounded-xl hover:bg-rose-500/10 hover:text-rose-500 text-[var(--text-secondary)] disabled:opacity-35 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </Tooltip>
      </div>

      {/* Bottom-Center Floating Apple Freeform / iPad Pencil Glass Dock */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 transition-all ${
          zoomBoxOpen ? "bottom-[232px]" : "bottom-4"
        }`}
      >
        {/* Contextual Mini Popover Above Dock (Pen Color/Size, Shapes, or Eraser Mode) */}
        {openPopover === "pen" && (
          <div className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] shadow-2xl backdrop-blur-md text-xs">
            <div className="flex items-center gap-1.5">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  onClick={() => updateActivePen({ color: c })}
                  style={{ backgroundColor: c }}
                  className={`w-5 h-5 rounded-full cursor-pointer transition-transform border border-black/15 ${
                    activePen.color === c
                      ? "ring-2 ring-offset-2 ring-[var(--accent)] scale-110"
                      : "hover:scale-110"
                  }`}
                />
              ))}
            </div>
            <span className="w-px h-4 bg-[var(--border-subtle)]" />
            <input
              type="range"
              min={1.5}
              max={14}
              step={0.5}
              value={activePen.size}
              onChange={(e) => updateActivePen({ size: Number(e.target.value) })}
              className="w-20 accent-[var(--accent)] cursor-pointer"
            />
            <span className="font-mono text-[11px] text-[var(--text-muted)] w-6">
              {activePen.size}
            </span>
            <span className="w-px h-4 bg-[var(--border-subtle)]" />
            <Tooltip label="停顿自动成形" placement="top">
              <button
                onClick={() => setHoldSnap((v) => !v)}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg border cursor-pointer ${
                  holdSnap
                    ? "bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--accent)]"
                    : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>自动成形</span>
              </button>
            </Tooltip>
          </div>
        )}

        {openPopover === "shape" && (
          <div className="flex items-center gap-1 px-2 py-1.5 rounded-2xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] shadow-2xl backdrop-blur-md text-xs">
            {(
              [
                { id: "arrow", label: "箭头", icon: <ArrowUpRight className="w-4 h-4" /> },
                { id: "line", label: "直线", icon: <Minus className="w-4 h-4" /> },
                { id: "rect", label: "圆角方框", icon: <Square className="w-4 h-4" /> },
                { id: "ellipse", label: "圆形 / 椭圆", icon: <Circle className="w-4 h-4" /> },
              ] as const
            ).map((sh) => (
              <Tooltip key={sh.id} label={sh.label} placement="top">
                <button
                  onClick={() => {
                    setLastShape(sh.id);
                    setTool(sh.id);
                    setOpenPopover(null);
                  }}
                  className={`p-2 rounded-xl cursor-pointer ${
                    tool === sh.id
                      ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                  }`}
                >
                  {sh.icon}
                </button>
              </Tooltip>
            ))}
          </div>
        )}

        {openPopover === "eraser" && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-[var(--bg-surface)]/95 border border-[var(--border-strong)] shadow-2xl backdrop-blur-md text-xs">
            <button
              onClick={() => {
                setEraserMode("eraser-partial");
                setTool("eraser-partial");
              }}
              className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                tool === "eraser-partial"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              局部精准擦
            </button>
            <button
              onClick={() => {
                setEraserMode("eraser-stroke");
                setTool("eraser-stroke");
              }}
              className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                tool === "eraser-stroke"
                  ? "bg-rose-500 text-white"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              整笔速擦
            </button>
            <span className="w-px h-4 bg-[var(--border-subtle)]" />
            <input
              type="range"
              min={8}
              max={48}
              step={2}
              value={eraserSize}
              onChange={(e) => setEraserSize(Number(e.target.value))}
              className="w-20 accent-[var(--accent)] cursor-pointer"
            />
          </div>
        )}

        {/* Main Floating Glass Tool Capsule */}
        <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--bg-surface)]/92 border border-[var(--border-strong)]/80 shadow-2xl backdrop-blur-md text-[var(--text-primary)]">
          {/* Select & Lasso */}
          <Tooltip label="点选 / 移动缩放" placement="top">
            <button
              onClick={() => {
                setTool("select");
                setOpenPopover(null);
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                tool === "select"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <MousePointer2 className="w-4 h-4" />
            </button>
          </Tooltip>
          <Tooltip label="套索圈选" placement="top">
            <button
              onClick={() => {
                setTool("lasso");
                setOpenPopover(null);
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                tool === "lasso"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Lasso className="w-4 h-4" />
            </button>
          </Tooltip>

          <span className="w-px h-5 bg-[var(--border-subtle)] mx-1" />

          {/* 4 Quick Apple Pencil Preset Slots (Click to switch; click active again for palette/size!) */}
          {penSlots.map((slot) => {
            const isSelected =
              activePenId === slot.id &&
              (tool === "fountain" || tool === "pen" || tool === "highlighter");
            return (
              <Tooltip
                key={slot.id}
                label={slot.label}
                placement="top"
              >
                <button
                  onClick={() => {
                    if (isSelected) {
                      setOpenPopover((p) => (p === "pen" ? null : "pen"));
                    } else {
                      setActivePenId(slot.id);
                      setTool(slot.brush);
                      setOpenPopover(null);
                    }
                  }}
                  className={`relative p-2 rounded-full transition-all cursor-pointer ${
                    isSelected
                      ? "bg-[var(--accent-soft)] ring-2 ring-[var(--accent)] -translate-y-1 shadow-sm"
                      : "hover:bg-[var(--bg-hover)] hover:-translate-y-0.5"
                  }`}
                >
                  {slot.brush === "fountain" ? (
                    <PenTool
                      className="w-4 h-4"
                      style={{ color: slot.color }}
                    />
                  ) : slot.brush === "pen" ? (
                    <Pencil
                      className="w-4 h-4"
                      style={{ color: slot.color }}
                    />
                  ) : (
                    <Highlighter
                      className="w-4 h-4"
                      style={{
                        color: slot.color === "#fde047" ? "#ca8a04" : slot.color,
                      }}
                    />
                  )}
                  <span
                    style={{ backgroundColor: slot.color }}
                    className="absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full border border-white shadow-xs"
                  />
                </button>
              </Tooltip>
            );
          })}

          {/* Eraser */}
          <Tooltip label="橡皮擦" placement="top">
            <button
              onClick={() => {
                if (isEraser) {
                  setOpenPopover((p) => (p === "eraser" ? null : "eraser"));
                } else {
                  setTool(eraserMode);
                  setOpenPopover(null);
                }
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                isEraser
                  ? "bg-rose-500 text-white shadow-sm -translate-y-0.5"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Eraser className="w-4 h-4" />
            </button>
          </Tooltip>

          <span className="w-px h-5 bg-[var(--border-subtle)] mx-1" />

          {/* Shapes, Text, Sticky Note, Laser, Hand */}
          <Tooltip label="图形" placement="top">
            <button
              onClick={() => {
                if (isShapeTool) {
                  setOpenPopover((p) => (p === "shape" ? null : "shape"));
                } else {
                  setTool(lastShape);
                  setOpenPopover("shape");
                }
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                isShapeTool
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Shapes className="w-4 h-4" />
            </button>
          </Tooltip>

          <Tooltip label="文字" placement="top">
            <button
              onClick={() => {
                setTool("text");
                setOpenPopover(null);
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                tool === "text"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Type className="w-4 h-4" />
            </button>
          </Tooltip>

          <Tooltip label="便签" placement="top">
            <button
              onClick={() => {
                setTool("sticky");
                setOpenPopover(null);
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                tool === "sticky"
                  ? "bg-amber-400 text-slate-900 shadow-sm"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <StickyNote className="w-4 h-4" />
            </button>
          </Tooltip>

          <Tooltip label="激光笔" placement="top">
            <button
              onClick={() => {
                setTool("laser");
                setOpenPopover(null);
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                tool === "laser"
                  ? "bg-rose-500 text-white shadow-sm"
                  : "hover:bg-[var(--bg-hover)] text-rose-500"
              }`}
            >
              <Flame className="w-4 h-4" />
            </button>
          </Tooltip>

          <Tooltip label="平移画布" placement="top">
            <button
              onClick={() => {
                setTool("pan");
                setOpenPopover(null);
              }}
              className={`p-2 rounded-full transition-all cursor-pointer ${
                tool === "pan"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              <Hand className="w-4 h-4" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Bottom-Left Compact Zoom Pill */}
      <div
        className={`absolute bottom-4 left-3 z-20 flex items-center gap-1.5 transition-opacity ${
          zoomBoxOpen ? "opacity-0 pointer-events-none" : ""
        }`}
      >
        <div className="flex items-center gap-0.5 px-2 py-1 rounded-full bg-[var(--bg-surface)]/92 border border-[var(--border-subtle)] shadow-lg text-xs text-[var(--text-primary)] backdrop-blur-md">
          <Tooltip label={t.pdfZoomOut} placement="top">
            <button
              onClick={() => zoomAtCenter(1 / 1.2)}
              className="p-1 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t.wbZoomReset100} placement="top">
            <button
              onClick={() => setCamera((c) => ({ ...c, zoom: 1 }))}
              className="font-mono w-11 text-center rounded-full hover:bg-[var(--bg-hover)] py-0.5 cursor-pointer"
            >
              {Math.round(camera.zoom * 100)}%
            </button>
          </Tooltip>
          <Tooltip label={t.pdfZoomIn} placement="top">
            <button
              onClick={() => zoomAtCenter(1.2)}
              className="p-1 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <span className="w-px h-3.5 bg-[var(--border-subtle)] mx-0.5" />
          <Tooltip label={t.wbResetView} placement="top">
            <button
              onClick={resetViewToFit}
              className="p-1 rounded-full hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>

      {/* Magnified Handwriting Zoom Box */}
      {zoomBoxOpen && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-[min(760px,calc(100%-24px))] h-[210px] rounded-2xl bg-[var(--bg-surface)]/96 border-2 border-[var(--accent)]/75 shadow-2xl backdrop-blur-md flex flex-col overflow-hidden">
          <div className="h-8 px-3 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between text-[11px] shrink-0">
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--accent)]">
                放大框 {zoomBoxMag}×
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Tooltip label="切换放大倍率 (2× / 2.5× / 3×)" placement="top">
                <button
                  onClick={() => {
                    const nextMag: 2 | 2.5 | 3 =
                      zoomBoxMag === 2 ? 2.5 : zoomBoxMag === 2.5 ? 3 : 2;
                    setZoomBoxMag(nextMag);
                    setZoomBox((prev) => ({
                      ...prev,
                      ww: 300 / (nextMag / 2.5),
                      wh: 92 / (nextMag / 2.5),
                    }));
                  }}
                  className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px] hover:border-[var(--accent)] cursor-pointer"
                >
                  {zoomBoxMag}×
                </button>
              </Tooltip>
              <Tooltip label="取景框左移" placement="top">
                <button
                  onClick={() =>
                    setZoomBox((prev) => ({ ...prev, wx: prev.wx - prev.ww * 0.5 }))
                  }
                  className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip label="取景框右移" placement="top">
                <button
                  onClick={() =>
                    setZoomBox((prev) => ({ ...prev, wx: prev.wx + prev.ww * 0.5 }))
                  }
                  className="p-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip label="换行（回到行首并下移一行）" placement="top">
                <button
                  onClick={() =>
                    setZoomBox((prev) => ({
                      ...prev,
                      wx: prev.lineStartX,
                      wy: prev.wy + prev.wh * 0.88,
                    }))
                  }
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer"
                >
                  <CornerDownLeft className="w-3 h-3" />
                  <span>换行</span>
                </button>
              </Tooltip>
              <button
                onClick={() => setZoomBoxOpen(false)}
                className="p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer ml-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 relative overflow-hidden bg-white">
            <canvas
              ref={zoomCanvasRef}
              onPointerDown={handleZoomPointerDown}
              onPointerMove={handleZoomPointerMove}
              onPointerUp={finishZoomDraw}
              onPointerCancel={finishZoomDraw}
              onPointerLeave={() => {
                setZoomCursor(null);
                zoomLastPosRef.current = null;
              }}
              style={{ touchAction: "none" }}
              className="w-full h-full block cursor-none"
            />
            {zoomCursor && (
              <div
                style={{ left: zoomCursor.x, top: zoomCursor.y }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
              >
                {!(penDownVisual || glideActive) && (
                  <>
                    <span className="absolute -top-4 w-[1.5px] h-2.5 bg-slate-500/45 rounded-full" />
                    <span className="absolute -bottom-4 w-[1.5px] h-2.5 bg-slate-500/45 rounded-full" />
                    <span className="absolute -left-4 h-[1.5px] w-2.5 bg-slate-500/45 rounded-full" />
                    <span className="absolute -right-4 h-[1.5px] w-2.5 bg-slate-500/45 rounded-full" />
                  </>
                )}
                <div
                  style={{
                    width: penDownVisual || glideActive ? 16 : 26,
                    height: penDownVisual || glideActive ? 16 : 26,
                    borderColor: isEraser ? "#f43f5e" : activePen.color === "#fde047" ? "#eab308" : activePen.color,
                  }}
                  className="rounded-full border-[1.5px] bg-white/25 transition-all duration-75 flex items-center justify-center"
                >
                  <div
                    style={{
                      width: Math.min(18, Math.max(6, activePen.size * 1.4)),
                      height: Math.min(18, Math.max(6, activePen.size * 1.4)),
                      backgroundColor: isEraser ? "#f43f5e" : activePen.color === "#fde047" ? "#eab308" : activePen.color,
                      boxShadow: "0 0 0 1.5px #ffffff, 0 1px 4px rgba(15,23,42,0.35)",
                    }}
                    className="rounded-full"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      </div>
  );
};
