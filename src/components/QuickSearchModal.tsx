import React, { useEffect, useMemo, useState } from "react";
import { Search, FileText, X, Regex, Filter } from "lucide-react";
import { searchInDirectory } from "../api/tauri";
import { Tooltip } from "./Tooltip";
import { useI18n } from "../i18n";
import type { SearchHit, TreeNode } from "../types";

interface QuickSearchModalProps {
  open: boolean;
  initialTab: "files" | "content";
  rootPath: string | null;
  treeNodes: TreeNode[];
  onClose: () => void;
  onSelectFile: (path: string, line?: number) => void;
}

function flattenFiles(nodes: TreeNode[]): TreeNode[] {
  const out: TreeNode[] = [];
  for (const n of nodes) {
    if (n.isDir) {
      if (n.children) out.push(...flattenFiles(n.children));
    } else {
      out.push(n);
    }
  }
  return out;
}

function fuzzyMatchFile(target: string, query: string): boolean {
  let ti = 0;
  const lt = target.toLowerCase();
  const lq = query.toLowerCase();
  for (let qi = 0; qi < lq.length; qi++) {
    const ch = lq[qi];
    if (ch === " ") continue;
    ti = lt.indexOf(ch, ti);
    if (ti === -1) return false;
    ti += 1;
  }
  return true;
}

function renderHighlightedLine(text: string, start: number, end: number) {
  const chars = Array.from(text);
  const s = Math.max(0, Math.min(start, chars.length));
  const e = Math.max(s, Math.min(end, chars.length));
  // Trim leading whitespace neatly while preserving highlight indices
  const leading = text.length - text.trimStart().length;
  const adjS = Math.max(0, s - leading);
  const adjE = Math.max(adjS, e - leading);
  const trimmedChars = Array.from(text.trimStart());
  if (adjS >= trimmedChars.length || adjE <= adjS) {
    return <span>{text.trim()}</span>;
  }
  const before = trimmedChars.slice(0, adjS).join("");
  const match = trimmedChars.slice(adjS, adjE).join("");
  const after = trimmedChars.slice(adjE).join("");
  return (
    <>
      <span>{before}</span>
      <mark className="px-0.5 rounded bg-amber-300/60 dark:bg-amber-500/40 text-[var(--text-primary)] font-semibold">
        {match}
      </mark>
      <span>{after}</span>
    </>
  );
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  open,
  initialTab,
  rootPath,
  treeNodes,
  onClose,
  onSelectFile,
}) => {
  const { t, resolvedLang } = useI18n();
  const [tab, setTab] = useState<"files" | "content">(initialTab);
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [fuzzy, setFuzzy] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [fileFilter, setFileFilter] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
    setQuery("");
    setHits([]);
    setSearchErr(null);
  }, [open, initialTab]);

  const allFiles = useMemo(() => flattenFiles(treeNodes), [treeNodes]);
  const matchedFiles = useMemo(() => {
    const q = query.trim();
    if (!q) return allFiles.slice(0, 40);
    return allFiles
      .filter((f) => {
        if (fuzzy) {
          return fuzzyMatchFile(f.displayName, q) || fuzzyMatchFile(f.path, q);
        }
        if (caseSensitive) {
          return f.displayName.includes(q) || f.path.includes(q);
        }
        const lq = q.toLowerCase();
        return (
          f.displayName.toLowerCase().includes(lq) ||
          f.path.toLowerCase().includes(lq)
        );
      })
      .slice(0, 60);
  }, [allFiles, query, caseSensitive, fuzzy]);

  useEffect(() => {
    if (!open || tab !== "content" || !rootPath || !query.trim()) {
      setHits([]);
      setSearchErr(null);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchErr(null);
      try {
        const res = await searchInDirectory(rootPath, query, {
          caseSensitive,
          wholeWord,
          useRegex,
          fuzzy,
          fileFilter,
          maxResults: 400,
        });
        setHits(res);
      } catch (err) {
        setHits([]);
        setSearchErr(String(err));
      } finally {
        setSearching(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [open, tab, rootPath, query, caseSensitive, wholeWord, useRegex, fuzzy, fileFilter]);

  // Group content hits by relative file path just like VS Code Search!
  const groupedHits = useMemo(() => {
    const map = new Map<string, { path: string; relativePath: string; items: SearchHit[] }>();
    for (const h of hits) {
      let group = map.get(h.path);
      if (!group) {
        group = { path: h.path, relativePath: h.relativePath, items: [] };
        map.set(h.path, group);
      }
      group.items.push(h);
    }
    return Array.from(map.values());
  }, [hits]);

  if (!open) return null;

  const isZh = resolvedLang.startsWith("zh");

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-start justify-center pt-[10vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
      >
        {/* Main Search Input + VS Code Match Toggles */}
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-2">
          <Search className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "Enter" && tab === "files" && matchedFiles[0]) {
                onSelectFile(matchedFiles[0].path);
                onClose();
              }
            }}
            placeholder={
              tab === "files" ? t.searchFilesPlaceholder : t.searchContentPlaceholder
            }
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] outline-none min-w-0"
          />

          <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs shrink-0">
            <button
              onClick={() => setTab("files")}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                tab === "files"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "text-[var(--text-muted)]"
              }`}
            >
              {t.searchTabFiles}
            </button>
            <button
              onClick={() => setTab("content")}
              className={`px-2 py-0.5 rounded cursor-pointer ${
                tab === "content"
                  ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "text-[var(--text-muted)]"
              }`}
            >
              {t.searchTabContent}
            </button>
          </div>

          {/* VS Code-style Match Mode Toggles */}
          <div className="flex items-center gap-1 shrink-0">
            <Tooltip label={t.cmMatchCase}>
              <button
                onClick={() => setCaseSensitive((v) => !v)}
                className={`px-1.5 py-0.5 rounded border text-xs font-mono cursor-pointer ${
                  caseSensitive
                    ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
                    : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Aa
              </button>
            </Tooltip>

            {tab === "content" && (
              <>
                <Tooltip label={t.cmByWord}>
                  <button
                    onClick={() => {
                      setWholeWord((v) => !v);
                      if (!wholeWord) setFuzzy(false);
                    }}
                    className={`px-1.5 py-0.5 rounded border text-xs font-mono cursor-pointer ${
                      wholeWord
                        ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
                        : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    ab
                  </button>
                </Tooltip>
                <Tooltip label={t.searchRegexTip}>
                  <button
                    onClick={() => {
                      setUseRegex((v) => !v);
                      if (!useRegex) setFuzzy(false);
                    }}
                    className={`p-1 rounded border cursor-pointer ${
                      useRegex
                        ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Regex className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </>
            )}

            <Tooltip label={isZh ? "模糊匹配（跳过中间字符，如 rmrt → remote_restart）" : "Fuzzy Search"}>
              <button
                onClick={() => {
                  setFuzzy((v) => !v);
                  if (!fuzzy) {
                    setUseRegex(false);
                    setWholeWord(false);
                  }
                }}
                className={`px-1.5 py-0.5 rounded border text-xs font-mono cursor-pointer ${
                  fuzzy
                    ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)] font-semibold"
                    : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                ≈
              </button>
            </Tooltip>

            {tab === "content" && (
              <Tooltip label={isZh ? "按文件名或后缀过滤（如 *.cpp, *.py）" : "Filter files (*.cpp, *.py)"}>
                <button
                  onClick={() => setShowFilter((v) => !v)}
                  className={`p-1 rounded border cursor-pointer ${
                    showFilter || fileFilter
                      ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]"
                      : "border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Filter className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            )}
          </div>

          <button
            onClick={onClose}
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Optional File Extension Filter Bar */}
        {tab === "content" && showFilter && (
          <div className="px-3.5 py-1.5 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center gap-2 text-xs">
            <Filter className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <input
              value={fileFilter}
              onChange={(e) => setFileFilter(e.target.value)}
              placeholder={isZh ? "过滤包含文件，例如: *.cpp, *.h, *.py" : "Files to include, e.g. *.cpp, *.h, *.py"}
              className="flex-1 bg-transparent text-[var(--text-primary)] outline-none font-mono"
            />
          </div>
        )}

        {/* Result Summary Bar */}
        {tab === "content" && hits.length > 0 && (
          <div className="px-3.5 py-1 bg-[var(--bg-app)] border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] flex items-center justify-between">
            <span>
              {isZh
                ? `在 ${groupedHits.length} 个文件中找到 ${hits.length} 处匹配`
                : `${hits.length} matches across ${groupedHits.length} files`}
            </span>
            <span className="font-mono opacity-80">
              {[
                caseSensitive && "Aa",
                wholeWord && "ab",
                useRegex && ".*",
                fuzzy && "≈",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        )}

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1 text-xs">
          {!rootPath ? (
            <div className="text-center py-8 text-[var(--text-muted)]">
              {t.searchPickRootFirst}
            </div>
          ) : tab === "files" ? (
            matchedFiles.length === 0 ? (
              <div className="text-center py-8 text-[var(--text-muted)]">
                {t.searchNoFiles}
              </div>
            ) : (
              matchedFiles.map((f) => (
                <button
                  key={f.path}
                  onClick={() => {
                    onSelectFile(f.path);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-2 rounded-lg hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    <span className="font-medium text-[var(--text-primary)] truncate">
                      {f.displayName}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] truncate max-w-[50%]">
                    {f.path.replace(rootPath, "").replace(/^[\\/]/, "")}
                  </span>
                </button>
              ))
            )
          ) : searching ? (
            <div className="text-center py-8 text-[var(--text-muted)]">
              {t.searchSearching}
            </div>
          ) : searchErr ? (
            <div className="text-center py-8 text-[var(--danger)]">{searchErr}</div>
          ) : groupedHits.length === 0 ? (
            <div className="text-center py-8 text-[var(--text-muted)]">
              {query.trim() ? t.searchNoHits : t.searchTypeToStart}
            </div>
          ) : (
            groupedHits.map((group) => (
              <div
                key={group.path}
                className="rounded-lg border border-[var(--border-subtle)] overflow-hidden mb-1.5"
              >
                <div className="px-3 py-1.5 bg-[var(--bg-sidebar)] flex items-center justify-between text-[11px] font-medium">
                  <span className="text-[var(--accent)] truncate">{group.relativePath}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-muted)]">
                    {group.items.length}
                  </span>
                </div>
                <div className="divide-y divide-[var(--border-subtle)]/50">
                  {group.items.map((h, i) => (
                    <button
                      key={`${h.lineNumber}-${i}`}
                      onClick={() => {
                        onSelectFile(h.path, h.lineNumber);
                        onClose();
                      }}
                      className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] flex items-baseline gap-2.5 cursor-pointer"
                    >
                      <span className="font-mono text-[10px] text-[var(--text-muted)] w-10 shrink-0 text-right">
                        {h.lineNumber}
                      </span>
                      <div className="font-mono text-[var(--text-secondary)] truncate flex-1">
                        {renderHighlightedLine(h.lineText, h.matchStart, h.matchEnd)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
