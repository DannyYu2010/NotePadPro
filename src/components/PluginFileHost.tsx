import React, { useEffect, useRef } from "react";
import type { PluginFileHandlerDef } from "../plugins/pluginRuntime";
import { getViewPosition, saveViewPosition } from "../utils/viewPosition";

interface PluginFileHostProps {
  handler: PluginFileHandlerDef;
  tabId: string;
  filePath?: string;
  title: string;
  ext: string;
  revision: number;
  onDirtyChange: (dirty: boolean) => void;
  onFilePathChange: (newPath: string) => void;
}

function findPluginScroller(root: HTMLElement): HTMLElement | null {
  return (
    root.querySelector<HTMLElement>(".np-doc-canvas") ||
    root.querySelector<HTMLElement>(".np-xls-grid-wrap") ||
    root.querySelector<HTMLElement>(".np-ppt-stage")
  );
}

export const PluginFileHost: React.FC<PluginFileHostProps> = ({
  handler,
  tabId,
  filePath,
  title,
  ext,
  revision,
  onDirtyChange,
  onFilePathChange,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onDirtyRef = useRef(onDirtyChange);
  onDirtyRef.current = onDirtyChange;
  const onPathRef = useRef(onFilePathChange);
  onPathRef.current = onFilePathChange;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    const posKey = filePath ? `file:${filePath}` : tabId;
    container.innerHTML = "";
    let cleanup: void | (() => void);
    try {
      cleanup = handler.render(container, {
        tabId,
        filePath,
        title,
        ext,
        setDirty: (d) => onDirtyRef.current(d),
        updateFilePath: (p) => onPathRef.current(p),
      });
    } catch (err) {
      container.innerHTML = `<div style="padding:24px;color:var(--danger);font-size:12px">插件视图渲染异常 (${handler.pluginId}): ${String(err)}</div>`;
    }

    // Restore saved scroll position / PPT slide after async plugin document load
    const saved = getViewPosition(posKey);
    let restoredScroll = false;
    let restoredSlide = false;
    let userScrolled = false;
    let lastLiveScrollTop = saved?.scrollTop ?? 0;
    let lastLiveSlideIdx: number | undefined = saved?.pptSlideIdx;
    let boundScroller: HTMLElement | null = null;

    const onUserScroll = () => {
      if (!boundScroller || !boundScroller.isConnected) return;
      userScrolled = true;
      lastLiveScrollTop = boundScroller.scrollTop;
      saveViewPosition(posKey, { scrollTop: lastLiveScrollTop });
    };

    const syncLiveSlide = () => {
      const activeThumb = container.querySelector<HTMLElement>(".np-ppt-thumb.active[data-idx]");
      if (activeThumb?.dataset.idx) {
        const idx = Number(activeThumb.dataset.idx);
        if (Number.isFinite(idx)) {
          lastLiveSlideIdx = idx;
          saveViewPosition(posKey, { pptSlideIdx: idx });
        }
      }
    };

    const tryRestore = () => {
      const scroller = findPluginScroller(container);
      if (scroller && scroller !== boundScroller) {
        if (boundScroller) boundScroller.removeEventListener("scroll", onUserScroll);
        boundScroller = scroller;
        boundScroller.addEventListener("scroll", onUserScroll, { passive: true });
      }
      if (
        !restoredScroll &&
        !userScrolled &&
        boundScroller &&
        saved &&
        typeof saved.scrollTop === "number" &&
        saved.scrollTop > 0 &&
        boundScroller.scrollHeight > boundScroller.clientHeight + 20
      ) {
        boundScroller.scrollTop = saved.scrollTop;
        if (Math.abs(boundScroller.scrollTop - saved.scrollTop) < 30) {
          restoredScroll = true;
        }
      }
      if (!restoredSlide && saved && typeof saved.pptSlideIdx === "number" && saved.pptSlideIdx > 0) {
        const targetThumb = container.querySelector<HTMLElement>(
          `.np-ppt-thumb[data-idx="${saved.pptSlideIdx}"]`
        );
        if (targetThumb) {
          restoredSlide = true;
          targetThumb.click();
        }
      }
      if (restoredSlide || !saved?.pptSlideIdx) {
        syncLiveSlide();
      }
    };

    const mo = new MutationObserver(() => tryRestore());
    mo.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    const timers = [80, 220, 500].map((ms) => setTimeout(tryRestore, ms));
    tryRestore();

    return () => {
      mo.disconnect();
      timers.forEach((t) => clearTimeout(t));
      // React 19 detaches DOM before passive useEffect cleanup, so never read scrollTop=0 from detached nodes!
      const scroller = boundScroller || findPluginScroller(container);
      const patch: { scrollTop?: number; pptSlideIdx?: number } = {};
      if (scroller && scroller.isConnected) {
        patch.scrollTop = scroller.scrollTop;
      } else if (lastLiveScrollTop > 0) {
        patch.scrollTop = lastLiveScrollTop;
      }
      if (lastLiveSlideIdx !== undefined) {
        patch.pptSlideIdx = lastLiveSlideIdx;
      }
      if (patch.scrollTop !== undefined || patch.pptSlideIdx !== undefined) {
        saveViewPosition(posKey, patch);
      }
      if (boundScroller) {
        boundScroller.removeEventListener("scroll", onUserScroll);
      }
      try {
        if (typeof cleanup === "function") cleanup();
      } catch {
        // ignore
      }
      container.innerHTML = "";
    };
  }, [handler, tabId, filePath, ext, revision]);

  return <div ref={hostRef} className="h-full w-full min-h-0 overflow-hidden" />;
};
