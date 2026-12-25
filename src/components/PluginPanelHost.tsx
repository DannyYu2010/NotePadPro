import React, { useEffect, useRef } from "react";
import { Puzzle } from "lucide-react";
import type { PluginRuntime } from "../plugins/pluginRuntime";

interface PluginPanelHostProps {
  runtime: PluginRuntime;
  pluginId: string;
  panelId: string;
  revision: number;
}

export const PluginPanelHost: React.FC<PluginPanelHostProps> = ({
  runtime,
  pluginId,
  panelId,
  revision,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const panelDef = runtime.getPanel(panelId);

  useEffect(() => {
    const container = hostRef.current;
    if (!container || !panelDef) return;
    container.innerHTML = "";
    let cleanup: void | (() => void);
    try {
      cleanup = panelDef.render(container);
    } catch (err) {
      container.innerHTML = `<div style="padding:24px;color:var(--danger);font-size:12px">插件渲染异常 (${pluginId}): ${String(err)}</div>`;
    }
    return () => {
      try {
        if (typeof cleanup === "function") cleanup();
      } catch {
        // ignore cleanup error
      }
      container.innerHTML = "";
    };
  }, [panelDef, pluginId, panelId, revision]);

  if (!panelDef) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)] bg-[var(--bg-app)]">
        <Puzzle className="w-7 h-7 opacity-40" />
        <span>插件「{pluginId}」未启用或已被卸载</span>
      </div>
    );
  }

  return <div ref={hostRef} className="h-full w-full min-h-0 overflow-hidden" />;
};
