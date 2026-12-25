import React, { useEffect, useRef } from "react";
import type { PluginFileHandlerDef } from "../plugins/pluginRuntime";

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
    return () => {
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
