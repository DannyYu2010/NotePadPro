import React from "react";
import { Hash, Code2 } from "lucide-react";
import { useI18n } from "../i18n";
import type { OutlineItem } from "../types";

interface OutlineDrawerProps {
  items: OutlineItem[];
  onSelectLine: (line: number, anchorId?: string) => void;
}

export const OutlineDrawer: React.FC<OutlineDrawerProps> = ({ items, onSelectLine }) => {
  const { t } = useI18n();
  return (
    <aside className="w-56 shrink-0 h-full bg-[var(--bg-sidebar)] border-l border-[var(--border-subtle)] flex flex-col select-none">
      <div className="h-9 px-3 border-b border-[var(--border-subtle)] flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
        <span>{t.outlineTitle}</span>
        <span className="font-mono text-[11px] text-[var(--text-muted)]">{items.length}</span>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5 text-xs">
        {items.length === 0 ? (
          <div className="text-[var(--text-muted)] text-center py-8 px-2">
            {t.outlineEmpty}
          </div>
        ) : (
          items.map((item, idx) => (
            <button
              key={`${item.anchorId ?? item.line}-${idx}`}
              onClick={() => onSelectLine(item.line, item.anchorId)}
              style={{ paddingLeft: `${8 + (item.level - 1) * 10}px` }}
              className="w-full text-left pr-2 py-1.5 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {item.kind === "heading" ? (
                <Hash className="w-3 h-3 text-[var(--accent)] shrink-0" />
              ) : (
                <Code2 className="w-3 h-3 text-[var(--success)] shrink-0" />
              )}
              <span className="truncate flex-1">{item.label}</span>
              {!item.anchorId && (
                <span className="font-mono text-[10px] text-[var(--text-muted)] shrink-0">
                  L{item.line}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    </aside>
  );
};
