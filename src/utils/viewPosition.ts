/**
 * Lightweight per-file view/cursor position persistence in localStorage.
 * Keeps an LRU-capped map (max 200 entries, ~10 KB) so closing and reopening
 * NotePadPro (or reopening any file) returns to the exact scroll, cursor,
 * PDF page, Word scroll, PPT slide, or Whiteboard camera position.
 */

const STORAGE_KEY = "notepadpro_view_positions_v1";
const MAX_ENTRIES = 200;

export interface SavedViewPosition {
  /** Text / Code / Markdown / Word / PDF scrollTop in px */
  scrollTop?: number;
  /** Markdown preview pane scrollTop in px */
  previewScrollTop?: number;
  /** CodeMirror cursor line (1-based) */
  cursorLine?: number;
  /** CodeMirror cursor column (1-based) */
  cursorCol?: number;
  /** PDF current page (1-based) */
  pdfPage?: number;
  /** PDF zoom scale */
  pdfScale?: number;
  /** Word zoom percentage */
  docxZoom?: number;
  /** PPT current slide index (0-based) */
  pptSlideIdx?: number;
  /** PPT zoom percentage */
  pptZoom?: number;
  /** Whiteboard infinite camera */
  wbCamera?: { x: number; y: number; zoom: number };
  /** Last updated timestamp (ms) for LRU eviction */
  updatedAt: number;
}

type PositionMap = Record<string, SavedViewPosition>;

let memoryCache: PositionMap | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function loadMap(): PositionMap {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        memoryCache = parsed as PositionMap;
        return memoryCache;
      }
    }
  } catch {
    // ignore corrupted storage
  }
  memoryCache = {};
  return memoryCache;
}

export function flushViewPositionsNow(): void {
  if (!memoryCache) return;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  try {
    const keys = Object.keys(memoryCache);
    if (keys.length > MAX_ENTRIES) {
      keys.sort(
        (a, b) => (memoryCache![b].updatedAt || 0) - (memoryCache![a].updatedAt || 0)
      );
      const trimmed: PositionMap = {};
      for (const k of keys.slice(0, MAX_ENTRIES)) {
        trimmed[k] = memoryCache[k];
      }
      memoryCache = trimmed;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryCache));
  } catch {
    // ignore quota errors
  }
}

function scheduleFlush(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(flushViewPositionsNow, 300);
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", flushViewPositionsNow);
}

export function getViewPosition(key?: string | null): SavedViewPosition | null {
  if (!key) return null;
  const map = loadMap();
  return map[key] ?? null;
}

export function saveViewPosition(
  key: string | null | undefined,
  patch: Omit<SavedViewPosition, "updatedAt">
): void {
  if (!key) return;
  const map = loadMap();
  const prev = map[key] ?? { updatedAt: 0 };
  map[key] = {
    ...prev,
    ...patch,
    updatedAt: Date.now(),
  };
  scheduleFlush();
}
