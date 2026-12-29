// Lazy-loaded, cached Mermaid diagram renderer for NotePadPro
// Uses dynamic import("mermaid") so startup time stays fast when no Mermaid block is present.

export interface MermaidRenderSuccess {
  ok: true;
  svg: string;
  width: number;
  height: number;
}

export interface MermaidRenderFailure {
  ok: false;
  error: string;
}

export type MermaidRenderResult = MermaidRenderSuccess | MermaidRenderFailure;

interface CachedEntry {
  svg: string;
  width: number;
  height: number;
}

const MAX_CACHE_ENTRIES = 240;
const svgCache = new Map<string, CachedEntry>();
const inflightRenders = new Map<string, Promise<MermaidRenderResult>>();

type MermaidModule = typeof import("mermaid");
let mermaidModulePromise: Promise<MermaidModule> | null = null;
let renderSeq = 0;

function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import("mermaid");
  }
  return mermaidModulePromise;
}

function makeCacheKey(code: string, isDark: boolean): string {
  return `${isDark ? "dark" : "light"}::${code.trim()}`;
}

export function getCachedMermaidSvg(code: string, isDark: boolean): CachedEntry | null {
  const key = makeCacheKey(code, isDark);
  const hit = svgCache.get(key);
  if (!hit) return null;
  // Refresh LRU order
  svgCache.delete(key);
  svgCache.set(key, hit);
  return hit;
}

function setCachedMermaidSvg(key: string, entry: CachedEntry): void {
  if (svgCache.has(key)) {
    svgCache.delete(key);
  } else if (svgCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = svgCache.keys().next().value;
    if (oldest !== undefined) svgCache.delete(oldest);
  }
  svgCache.set(key, entry);
}

/**
 * Strip any dangerous script or inline event handler from rendered SVG
 * while preserving pure vector markup (<svg>, <style>, <defs>, <marker>, <tspan>, etc.).
 */
function sanitizeMermaidSvg(rawSvg: string): string {
  return rawSvg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

/**
 * Convert a rendered Mermaid SVG string into a standalone data URL for Lightbox or <img>.
 * Ensures explicit width/height attributes are present so <img> renders cleanly at full resolution.
 */
export function mermaidSvgToDataUrl(svg: string, width?: number, height?: number): string {
  let normalized = svg.trim();
  if (!normalized.includes("xmlns=")) {
    normalized = normalized.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  // Ensure explicit pixel width/height on root <svg> when used inside <img> so WebKit never collapses width="100%"
  if (width && height && width > 0 && height > 0) {
    normalized = normalized.replace(/<svg([^>]*)>/i, (_full, attrs: string) => {
      const cleaned = attrs
        .replace(/\swidth="[^"]*"/gi, "")
        .replace(/\sheight="[^"]*"/gi, "");
      return `<svg${cleaned} width="${Math.ceil(width)}" height="${Math.ceil(height)}">`;
    });
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalized)}`;
}

/**
 * Encode arbitrary UTF-8 Mermaid source safely into an HTML attribute.
 */
export function encodeMermaidSource(source: string): string {
  const bytes = new TextEncoder().encode(source);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Decode UTF-8 Mermaid source stored by encodeMermaidSource.
 */
export function decodeMermaidSource(encoded: string): string {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Render a Mermaid diagram into pure vector SVG (cached by code + theme).
 */
export async function renderMermaidDiagram(
  code: string,
  isDark: boolean
): Promise<MermaidRenderResult> {
  const trimmed = code.trim();
  if (!trimmed) {
    return { ok: false, error: "Empty Mermaid diagram" };
  }

  const cacheKey = makeCacheKey(trimmed, isDark);
  const cached = getCachedMermaidSvg(trimmed, isDark);
  if (cached) {
    return { ok: true, ...cached };
  }

  const existing = inflightRenders.get(cacheKey);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<MermaidRenderResult> => {
    try {
      const mod = await loadMermaid();
      const mermaid = mod.default;
      const id = `np-mmd-${++renderSeq}`;
      const result = await mermaid.render(id, trimmed, {
        format: "svg",
        config: {
          theme: isDark ? "dark" : "default",
          securityLevel: "strict",
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", sans-serif',
        },
      });
      const svg = sanitizeMermaidSvg(result.svg);
      const entry: CachedEntry = {
        svg,
        width: result.width || 0,
        height: result.height || 0,
      };
      setCachedMermaidSvg(cacheKey, entry);
      return { ok: true, ...entry };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Mermaid syntax error";
      return { ok: false, error: msg };
    } finally {
      inflightRenders.delete(cacheKey);
    }
  })();

  inflightRenders.set(cacheKey, promise);
  return promise;
}

export interface MountMermaidOptions {
  isDark: boolean;
  isZh: boolean;
  onEditSource?: () => void;
  onOpenLightbox?: (dataUrl: string) => void;
}

// Inline crisp 14x14 Lucide-style SVG icons (zero React overhead inside CodeMirror/HTML DOM)
const ICON_ZOOM_IN = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`;
const ICON_ZOOM_OUT = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`;
const ICON_FIT_WIDTH = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 8 21 12 17 16"/><polyline points="7 8 3 12 7 16"/><line x1="3" y1="12" x2="21" y2="12"/></svg>`;
const ICON_RESET = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`;
const ICON_EXPAND = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
const ICON_COPY = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const ICON_CHECK = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
const ICON_CODE = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;

/**
 * Mount an interactive Mermaid diagram card into `hostEl` with floating zoom/reset/lightbox/copy/edit controls.
 * Returns a cleanup callback to abort pending async mounts if the host is destroyed.
 */
export function mountInteractiveMermaid(
  hostEl: HTMLElement,
  code: string,
  opts: MountMermaidOptions
): () => void {
  let cancelled = false;
  hostEl.innerHTML = "";
  hostEl.classList.add("np-mermaid-card");

  // Top-right floating toolbar (matches VS Code polish + Edit Source / Copy SVG)
  const toolbar = document.createElement("div");
  toolbar.className = "np-mermaid-toolbar np-no-print";

  const makeBtn = (iconHtml: string, title: string, onClick: () => void): HTMLButtonElement => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "np-mermaid-btn";
    btn.title = title;
    btn.innerHTML = iconHtml;
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return btn;
  };

  let zoom = 1;
  let renderedSvg = "";
  let renderedW = 0;
  let renderedH = 0;
  let baseDisplayW = 0;

  const viewport = document.createElement("div");
  viewport.className = "np-mermaid-viewport";

  const stage = document.createElement("div");
  stage.className = "np-mermaid-stage";
  viewport.appendChild(stage);

  const zoomLabel = document.createElement("span");
  zoomLabel.className = "np-mermaid-zoom-label";
  zoomLabel.textContent = "100%";

  const getNaturalSvgWidth = (svgEl: SVGSVGElement): number => {
    if (renderedW > 20) return renderedW;
    const vb = svgEl.viewBox?.baseVal;
    if (vb && vb.width > 20) return vb.width;
    const attrW = parseFloat(svgEl.getAttribute("width") || "0");
    if (attrW > 20) return attrW;
    const rectW = svgEl.getBoundingClientRect().width;
    return rectW > 20 ? rectW : 680;
  };

  const applyZoom = (next: number, anchorClient?: { x: number; y: number }) => {
    const prevZoom = zoom;
    zoom = Math.max(0.3, Math.min(4.0, Math.round(next * 100) / 100));
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;

    const vpRect = viewport.getBoundingClientRect();
    let ratioX = 0.5;
    let ratioY = 0.5;
    if (anchorClient && viewport.scrollWidth > 0 && viewport.scrollHeight > 0) {
      ratioX = (viewport.scrollLeft + (anchorClient.x - vpRect.left)) / viewport.scrollWidth;
      ratioY = (viewport.scrollTop + (anchorClient.y - vpRect.top)) / viewport.scrollHeight;
    }

    const svgEl = stage.querySelector("svg") as SVGSVGElement | null;
    if (svgEl) {
      if (baseDisplayW <= 20) {
        const natW = getNaturalSvgWidth(svgEl);
        const vpAvail = Math.max(320, viewport.clientWidth - 36);
        baseDisplayW = Math.min(natW, vpAvail);
      }
      if (Math.abs(zoom - 1) < 0.01) {
        zoom = 1;
        zoomLabel.textContent = "100%";
        const natW = getNaturalSvgWidth(svgEl);
        svgEl.style.width = "";
        svgEl.style.maxWidth = natW > 0 ? `min(100%, ${Math.ceil(natW)}px)` : "100%";
        svgEl.style.height = "auto";
      } else {
        svgEl.style.maxWidth = "none";
        svgEl.style.width = `${Math.round(baseDisplayW * zoom)}px`;
        svgEl.style.height = "auto";
      }
    }

    const canPan = viewport.scrollWidth > viewport.clientWidth + 4;
    viewport.classList.toggle("np-mermaid-pannable", canPan);

    if (anchorClient && Math.abs(zoom - prevZoom) > 0.001) {
      const targetLeft = ratioX * viewport.scrollWidth - (anchorClient.x - vpRect.left);
      const targetTop = ratioY * viewport.scrollHeight - (anchorClient.y - vpRect.top);
      viewport.scrollLeft = Math.max(0, targetLeft);
      viewport.scrollTop = Math.max(0, targetTop);
    }
  };

  const fitWidth = () => {
    const svgEl = stage.querySelector("svg") as SVGSVGElement | null;
    if (!svgEl) return;
    if (baseDisplayW <= 20) {
      const natW = getNaturalSvgWidth(svgEl);
      const vpAvail = Math.max(320, viewport.clientWidth - 36);
      baseDisplayW = Math.min(natW, vpAvail);
    }
    const targetW = Math.max(240, viewport.clientWidth - 36);
    if (baseDisplayW > 0) {
      applyZoom(targetW / baseDisplayW);
    }
  };

  const btnZoomOut = makeBtn(
    ICON_ZOOM_OUT,
    opts.isZh ? "缩小 (Ctrl/⌘ + 滚轮)" : "Zoom Out (Ctrl/⌘ + Wheel)",
    () => applyZoom(zoom - 0.2)
  );
  const btnFit = makeBtn(ICON_FIT_WIDTH, opts.isZh ? "适应窗口宽度" : "Fit Width", fitWidth);
  const btnReset = makeBtn(ICON_RESET, opts.isZh ? "重置缩放 (100%)" : "Reset Zoom", () => {
    baseDisplayW = 0;
    applyZoom(1);
    viewport.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  });
  const btnZoomIn = makeBtn(
    ICON_ZOOM_IN,
    opts.isZh ? "放大 (Ctrl/⌘ + 滚轮)" : "Zoom In (Ctrl/⌘ + Wheel)",
    () => applyZoom(zoom + 0.2)
  );

  toolbar.appendChild(btnZoomOut);
  toolbar.appendChild(zoomLabel);
  toolbar.appendChild(btnZoomIn);
  toolbar.appendChild(btnFit);
  toolbar.appendChild(btnReset);

  if (opts.onOpenLightbox) {
    const btnExpand = makeBtn(ICON_EXPAND, opts.isZh ? "全屏查看大图" : "Expand Fullscreen", () => {
      if (!renderedSvg) return;
      opts.onOpenLightbox?.(mermaidSvgToDataUrl(renderedSvg, renderedW, renderedH));
    });
    toolbar.appendChild(btnExpand);
  }

  const btnCopy = makeBtn(ICON_COPY, opts.isZh ? "复制 SVG 代码" : "Copy SVG", () => {
    if (!renderedSvg) return;
    navigator.clipboard
      .writeText(renderedSvg)
      .then(() => {
        btnCopy.innerHTML = ICON_CHECK;
        setTimeout(() => {
          btnCopy.innerHTML = ICON_COPY;
        }, 1400);
      })
      .catch(() => {});
  });
  toolbar.appendChild(btnCopy);

  if (opts.onEditSource) {
    const btnEdit = makeBtn(
      ICON_CODE,
      opts.isZh ? "编辑 Mermaid 源码" : "Edit Mermaid Source",
      () => opts.onEditSource?.()
    );
    toolbar.appendChild(btnEdit);
  }

  // Drag-to-pan inside viewport when zoomed in
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let scrollStartX = 0;
  let scrollStartY = 0;

  viewport.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    // Double click opens fullscreen lightbox
    if (e.detail >= 2 && renderedSvg && opts.onOpenLightbox) {
      e.preventDefault();
      e.stopPropagation();
      opts.onOpenLightbox(mermaidSvgToDataUrl(renderedSvg, renderedW, renderedH));
      return;
    }
    if (viewport.scrollWidth > viewport.clientWidth + 4) {
      e.preventDefault();
      dragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      scrollStartX = viewport.scrollLeft;
      scrollStartY = viewport.scrollTop;
      viewport.classList.add("np-mermaid-dragging");
    }
  });

  const onWindowMove = (e: MouseEvent) => {
    if (!dragging) return;
    viewport.scrollLeft = scrollStartX - (e.clientX - dragStartX);
    viewport.scrollTop = scrollStartY - (e.clientY - dragStartY);
  };
  const onWindowUp = () => {
    if (!dragging) return;
    dragging = false;
    viewport.classList.remove("np-mermaid-dragging");
  };
  window.addEventListener("mousemove", onWindowMove);
  window.addEventListener("mouseup", onWindowUp);

  // Hover anywhere over the diagram card + Ctrl/Cmd + Wheel (or Trackpad Pinch) zooms directly in-place around cursor!
  const onCardWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const step =
      Math.abs(e.deltaY) < 12
        ? Math.max(-0.25, Math.min(0.25, -e.deltaY * 0.015))
        : e.deltaY < 0
          ? 0.16
          : -0.16;
    applyZoom(zoom + step, { x: e.clientX, y: e.clientY });
  };
  hostEl.addEventListener("wheel", onCardWheel, { passive: false });

  hostEl.appendChild(toolbar);
  hostEl.appendChild(viewport);

  const renderSuccess = (entry: CachedEntry) => {
    renderedSvg = entry.svg;
    renderedW = entry.width;
    renderedH = entry.height;
    baseDisplayW = 0;
    stage.innerHTML = entry.svg;
    applyZoom(1);
  };

  const renderError = (errMsg: string) => {
    toolbar.style.display = opts.onEditSource ? "flex" : "none";
    stage.innerHTML = "";
    const box = document.createElement("div");
    box.className = "np-mermaid-error";
    const head = document.createElement("div");
    head.className = "np-mermaid-error-title";
    head.textContent = opts.isZh ? "Mermaid 图表语法解析失败" : "Mermaid Syntax Error";
    const detail = document.createElement("div");
    detail.className = "np-mermaid-error-msg";
    detail.textContent = errMsg;
    const pre = document.createElement("pre");
    pre.className = "np-mermaid-error-code";
    pre.textContent = code;
    box.appendChild(head);
    box.appendChild(detail);
    box.appendChild(pre);
    stage.appendChild(box);
  };

  // Synchronous 0ms render path if already cached (prevents CodeMirror height jump!)
  const cached = getCachedMermaidSvg(code, opts.isDark);
  if (cached) {
    renderSuccess(cached);
  } else {
    const loading = document.createElement("div");
    loading.className = "np-mermaid-loading";
    loading.textContent = opts.isZh ? "正在渲染 Mermaid 图表…" : "Rendering Mermaid diagram…";
    stage.appendChild(loading);

    renderMermaidDiagram(code, opts.isDark).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        renderSuccess(res);
      } else {
        renderError(res.error);
      }
    });
  }

  return () => {
    cancelled = true;
    hostEl.removeEventListener("wheel", onCardWheel);
    window.removeEventListener("mousemove", onWindowMove);
    window.removeEventListener("mouseup", onWindowUp);
  };
}
