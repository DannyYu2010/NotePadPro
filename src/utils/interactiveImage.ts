// Lightweight interactive hover-zoom & drag-pan enhancer for Markdown images
// Shared by Live WYSIWYG mode (markdownLivePlugin.ts) and Preview/Split mode (MarkdownWorkspace.tsx).

const ICON_ZOOM_IN = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`;
const ICON_ZOOM_OUT = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`;
const ICON_FIT_WIDTH = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 8 21 12 17 16"/><polyline points="7 8 3 12 7 16"/><line x1="3" y1="12" x2="21" y2="12"/></svg>`;
const ICON_RESET = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`;
const ICON_EXPAND = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
const ICON_CODE = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`;
const ICON_PEN = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;

export interface InteractiveImageOptions {
  isZh: boolean;
  onOpenLightbox?: (src: string) => void;
  onEditSource?: () => void;
  onEditDiagram?: () => void;
}

/**
 * Enhances a card container + <img> with VS Code-style hover inline zoom (Ctrl/Cmd + Wheel or pinch,
 * zero clicks required!), drag-to-pan when zoomed, fit-width, reset, and fullscreen lightbox.
 */
export function attachInteractiveImageControls(
  cardEl: HTMLElement,
  imgEl: HTMLImageElement,
  opts: InteractiveImageOptions
): () => void {
  cardEl.classList.add("np-img-card");

  const viewport = document.createElement("div");
  viewport.className = "np-img-viewport";

  const stage = document.createElement("div");
  stage.className = "np-img-stage";

  // Move img into stage
  if (imgEl.parentElement === cardEl) {
    cardEl.insertBefore(viewport, imgEl);
  } else {
    cardEl.appendChild(viewport);
  }
  stage.appendChild(imgEl);
  viewport.appendChild(stage);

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
  let baseWidth = 0;

  const zoomLabel = document.createElement("span");
  zoomLabel.className = "np-mermaid-zoom-label";
  zoomLabel.textContent = "100%";

  const ensureBaseWidth = (): number => {
    if (baseWidth > 40) return baseWidth;
    const rectW = imgEl.getBoundingClientRect().width;
    if (rectW > 40) {
      baseWidth = rectW;
      return baseWidth;
    }
    if (imgEl.naturalWidth > 40) {
      const vpW = Math.max(320, viewport.clientWidth - 24);
      baseWidth = Math.min(imgEl.naturalWidth, vpW);
      return baseWidth;
    }
    return Math.max(320, viewport.clientWidth - 24);
  };

  const applyZoom = (next: number, anchorClient?: { x: number; y: number }) => {
    const prevZoom = zoom;
    zoom = Math.max(0.3, Math.min(4, Math.round(next * 100) / 100));
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;

    const vpRect = viewport.getBoundingClientRect();
    let ratioX = 0.5;
    let ratioY = 0.5;
    if (anchorClient && viewport.scrollWidth > 0 && viewport.scrollHeight > 0) {
      ratioX = (viewport.scrollLeft + (anchorClient.x - vpRect.left)) / viewport.scrollWidth;
      ratioY = (viewport.scrollTop + (anchorClient.y - vpRect.top)) / viewport.scrollHeight;
    }

    if (Math.abs(zoom - 1) < 0.01) {
      zoom = 1;
      zoomLabel.textContent = "100%";
      imgEl.style.width = "";
      imgEl.style.maxWidth = "100%";
      imgEl.style.maxHeight = "";
      imgEl.style.height = "auto";
    } else {
      const bw = ensureBaseWidth();
      imgEl.style.maxWidth = "none";
      imgEl.style.maxHeight = "none";
      imgEl.style.width = `${Math.round(bw * zoom)}px`;
      imgEl.style.height = "auto";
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
    const bw = ensureBaseWidth();
    const targetW = Math.max(200, viewport.clientWidth - 28);
    if (bw > 0) {
      applyZoom(targetW / bw);
    }
  };

  toolbar.appendChild(
    makeBtn(ICON_ZOOM_OUT, opts.isZh ? "缩小 (Ctrl/⌘ + 滚轮)" : "Zoom Out (Ctrl/⌘ + Wheel)", () =>
      applyZoom(zoom - 0.2)
    )
  );
  toolbar.appendChild(zoomLabel);
  toolbar.appendChild(
    makeBtn(ICON_ZOOM_IN, opts.isZh ? "放大 (Ctrl/⌘ + 滚轮)" : "Zoom In (Ctrl/⌘ + Wheel)", () =>
      applyZoom(zoom + 0.2)
    )
  );
  toolbar.appendChild(
    makeBtn(ICON_FIT_WIDTH, opts.isZh ? "适应窗口宽度" : "Fit Width", fitWidth)
  );
  toolbar.appendChild(
    makeBtn(ICON_RESET, opts.isZh ? "重置 100%" : "Reset (100%)", () => {
      baseWidth = 0;
      applyZoom(1);
      viewport.scrollTo({ left: 0, top: 0, behavior: "smooth" });
    })
  );

  if (opts.onEditDiagram) {
    toolbar.appendChild(
      makeBtn(ICON_PEN, opts.isZh ? "在白板中编辑架构图" : "Edit Diagram in Whiteboard", () =>
        opts.onEditDiagram?.()
      )
    );
  }
  if (opts.onOpenLightbox) {
    toolbar.appendChild(
      makeBtn(ICON_EXPAND, opts.isZh ? "全屏查看大图" : "Expand Fullscreen", () => {
        if (imgEl.src) opts.onOpenLightbox?.(imgEl.src);
      })
    );
  }
  if (opts.onEditSource) {
    toolbar.appendChild(
      makeBtn(ICON_CODE, opts.isZh ? "编辑图片源码行" : "Edit Image Markdown", () =>
        opts.onEditSource?.()
      )
    );
  }

  cardEl.insertBefore(toolbar, viewport);

  // Hover + Ctrl/Cmd + Wheel (or macOS Trackpad Pinch) zooms THIS image directly in place!
  const onWheel = (e: WheelEvent) => {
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
  cardEl.addEventListener("wheel", onWheel, { passive: false });

  // Drag-to-pan when zoomed; double-click still opens fullscreen lightbox
  let dragging = false;
  let moved = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let scrollStartX = 0;
  let scrollStartY = 0;

  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    if (e.detail >= 2 && opts.onOpenLightbox && imgEl.src) {
      e.preventDefault();
      e.stopPropagation();
      opts.onOpenLightbox(imgEl.src);
      return;
    }
    const canPan = viewport.scrollWidth > viewport.clientWidth + 4;
    if (canPan) {
      e.preventDefault();
      e.stopPropagation();
      dragging = true;
      moved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      scrollStartX = viewport.scrollLeft;
      scrollStartY = viewport.scrollTop;
      viewport.classList.add("np-mermaid-dragging");
    }
  };

  const onWindowMove = (e: MouseEvent) => {
    if (!dragging) return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    viewport.scrollLeft = scrollStartX - dx;
    viewport.scrollTop = scrollStartY - dy;
  };

  const onWindowUp = () => {
    if (!dragging) return;
    dragging = false;
    viewport.classList.remove("np-mermaid-dragging");
  };

  const onImgClick = (e: MouseEvent) => {
    if (moved) {
      e.preventDefault();
      e.stopPropagation();
      moved = false;
    }
  };

  viewport.addEventListener("mousedown", onMouseDown);
  imgEl.addEventListener("click", onImgClick);
  window.addEventListener("mousemove", onWindowMove);
  window.addEventListener("mouseup", onWindowUp);

  return () => {
    cardEl.removeEventListener("wheel", onWheel);
    viewport.removeEventListener("mousedown", onMouseDown);
    imgEl.removeEventListener("click", onImgClick);
    window.removeEventListener("mousemove", onWindowMove);
    window.removeEventListener("mouseup", onWindowUp);
  };
}
