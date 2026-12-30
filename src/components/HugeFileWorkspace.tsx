import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Lock,
  Search,
  ArrowUpToLine,
  ArrowDownToLine,
  CornerDownRight,
  Loader2,
  X,
  FileWarning,
} from "lucide-react";
import {
  hugeFileOpen,
  hugeFileStatus,
  hugeFileReadLines,
  hugeFileReadAtByte,
  hugeFileSearch,
  hugeFileClose,
  type HugeFileOpenInfo,
  type HugeFileSearchHit,
} from "../api/tauri";
import { useI18n } from "../i18n";

interface HugeFileWorkspaceProps {
  filePath: string;
  initialEncoding?: string;
  initialSizeBytes?: number;
  onForceFullEdit?: () => void;
  onEncodingChange?: (enc: string) => void;
  onNotify?: (msg: string) => void;
}

const ROW_HEIGHT = 22;
const WINDOW_LINES = 160;
const ENCODING_OPTIONS = ["UTF-8", "GB18030", "GBK", "UTF-16 LE", "UTF-16 BE", "Windows-1252"];

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export const HugeFileWorkspace: React.FC<HugeFileWorkspaceProps> = ({
  filePath,
  initialEncoding,
  initialSizeBytes = 0,
  onForceFullEdit,
  onEncodingChange,
  onNotify,
}) => {
  const { resolvedLang } = useI18n();
  const isZh = resolvedLang.startsWith("zh");

  const [info, setInfo] = useState<HugeFileOpenInfo | null>(null);
  const [encoding, setEncoding] = useState<string>(initialEncoding || "UTF-8");
  const [lines, setLines] = useState<string[]>([]);
  const [windowStartLine, setWindowStartLine] = useState<number>(0);
  const [windowByteOffset, setWindowByteOffset] = useState<number>(0);
  const [approxLine, setApproxLine] = useState<boolean>(false);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Navigation controls
  const [jumpLineInput, setJumpLineInput] = useState<string>("");
  const [sliderPct, setSliderPct] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [caseSensitive, setCaseSensitive] = useState<boolean>(false);
  const [searching, setSearching] = useState<boolean>(false);
  const [searchHits, setSearchHits] = useState<HugeFileSearchHit[]>([]);
  const [searchNextByte, setSearchNextByte] = useState<number>(0);
  const [searchReachedEof, setSearchReachedEof] = useState<boolean>(true);
  const [searchElapsedMs, setSearchElapsedMs] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fetchSeqRef = useRef(0);
  const wheelAccumRef = useRef(0);
  const wheelRafRef = useRef<number | null>(null);

  const totalLines = Math.max(1, info?.totalLines ?? 1);
  const sizeBytes = info?.sizeBytes ?? initialSizeBytes;
  const indexDone = info?.indexDone ?? false;

  const loadLineWindow = useCallback(
    async (targetLine: number, encOverride?: string) => {
      const seq = ++fetchSeqRef.current;
      const safeLine = Math.max(0, Math.floor(targetLine));
      try {
        const chunk = await hugeFileReadLines(
          filePath,
          safeLine,
          WINDOW_LINES,
          encOverride ?? encoding
        );
        if (seq !== fetchSeqRef.current) return;
        setLines(chunk.lines);
        setWindowStartLine(chunk.startLine);
        setWindowByteOffset(chunk.byteOffset);
        setApproxLine(chunk.approximateLine);
        if (sizeBytes > 0) {
          setSliderPct(Math.min(100, Math.round((chunk.byteOffset / sizeBytes) * 1000) / 10));
        }
        setInfo((prev) =>
          prev
            ? { ...prev, totalLines: chunk.totalLines, indexDone: chunk.indexDone }
            : prev
        );
      } catch (err) {
        if (seq === fetchSeqRef.current) setError(String(err));
      }
    },
    [filePath, encoding, sizeBytes]
  );

  const loadByteWindow = useCallback(
    async (byteOff: number, encOverride?: string) => {
      const seq = ++fetchSeqRef.current;
      const safeOff = Math.max(0, Math.floor(byteOff));
      try {
        const chunk = await hugeFileReadAtByte(
          filePath,
          safeOff,
          WINDOW_LINES,
          encOverride ?? encoding
        );
        if (seq !== fetchSeqRef.current) return;
        setLines(chunk.lines);
        setWindowStartLine(chunk.startLine);
        setWindowByteOffset(chunk.byteOffset);
        setApproxLine(chunk.approximateLine);
        if (sizeBytes > 0) {
          setSliderPct(Math.min(100, Math.round((chunk.byteOffset / sizeBytes) * 1000) / 10));
        }
        setInfo((prev) =>
          prev
            ? { ...prev, totalLines: chunk.totalLines, indexDone: chunk.indexDone }
            : prev
        );
      } catch (err) {
        if (seq === fetchSeqRef.current) setError(String(err));
      }
    },
    [filePath, encoding, sizeBytes]
  );

  // Open huge file session on mount / path change
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setHighlightLine(null);
    setSearchHits([]);
    setSearchOpen(false);

    hugeFileOpen(filePath, initialEncoding)
      .then((res) => {
        if (cancelled) return;
        setInfo(res);
        setEncoding(res.encoding);
        onEncodingChange?.(res.encoding);
        if (!res.isBinary) {
          hugeFileReadLines(filePath, 0, WINDOW_LINES, res.encoding)
            .then((chunk) => {
              if (cancelled) return;
              setLines(chunk.lines);
              setWindowStartLine(chunk.startLine);
              setWindowByteOffset(chunk.byteOffset);
              setApproxLine(chunk.approximateLine);
            })
            .catch((e) => !cancelled && setError(String(e)));
        }
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });

    return () => {
      cancelled = true;
      hugeFileClose(filePath);
    };
  }, [filePath]);

  // Poll indexing progress while background line indexer is running
  useEffect(() => {
    if (!info || info.indexDone || info.isBinary) return;
    const timer = window.setInterval(async () => {
      try {
        const st = await hugeFileStatus(filePath);
        setInfo((prev) =>
          prev
            ? {
                ...prev,
                indexedBytes: st.indexedBytes,
                totalLines: st.totalLines,
                indexDone: st.indexDone,
                indexMs: st.indexMs,
              }
            : prev
        );
      } catch {
        // ignore
      }
    }, 220);
    return () => window.clearInterval(timer);
  }, [filePath, info?.indexDone, info?.isBinary]);

  // Smooth wheel scrolling across GB-scale virtual lines
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
    e.preventDefault();
    const deltaLines = Math.round(e.deltaY / ROW_HEIGHT) * 3;
    wheelAccumRef.current += deltaLines;
    if (wheelRafRef.current === null) {
      wheelRafRef.current = requestAnimationFrame(() => {
        wheelRafRef.current = null;
        const shift = wheelAccumRef.current;
        wheelAccumRef.current = 0;
        if (shift === 0) return;
        const maxStart = Math.max(0, totalLines - 25);
        const nextLine = Math.max(0, Math.min(maxStart, windowStartLine + shift));
        if (nextLine !== windowStartLine) {
          loadLineWindow(nextLine);
        } else if (shift > 0 && !indexDone && sizeBytes > 0) {
          // Allow scrolling forward even before full index completes
          loadByteWindow(Math.min(sizeBytes, windowByteOffset + 16384));
        }
      });
    }
  };

  // Keyboard navigation (PageUp / PageDown / Home / End / ArrowUp / ArrowDown / Cmd+F)
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      setSearchOpen(true);
      return;
    }
    const maxStart = Math.max(0, totalLines - 25);
    if (e.key === "PageDown") {
      e.preventDefault();
      loadLineWindow(Math.min(maxStart, windowStartLine + 40));
    } else if (e.key === "PageUp") {
      e.preventDefault();
      loadLineWindow(Math.max(0, windowStartLine - 40));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      loadLineWindow(Math.min(maxStart, windowStartLine + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      loadLineWindow(Math.max(0, windowStartLine - 1));
    } else if (e.key === "Home" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      loadLineWindow(0);
    } else if (e.key === "End" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleJumpTail();
    }
  };

  const handleJumpTail = () => {
    if (indexDone) {
      loadLineWindow(Math.max(0, totalLines - 45));
    } else if (sizeBytes > 0) {
      loadByteWindow(Math.max(0, sizeBytes - 32 * 1024));
    }
  };

  const handleJumpLine = (e?: React.FormEvent) => {
    e?.preventDefault();
    const target = parseInt(jumpLineInput.trim(), 10);
    if (!Number.isFinite(target) || target < 1) return;
    const zeroBased = Math.max(0, target - 1);
    setHighlightLine(target);
    loadLineWindow(Math.max(0, zeroBased - 5));
  };

  const handleSliderChange = (pct: number) => {
    setSliderPct(pct);
    if (indexDone) {
      const targetLine = Math.floor((pct / 100) * Math.max(0, totalLines - 20));
      loadLineWindow(targetLine);
    } else if (sizeBytes > 0) {
      const targetByte = Math.floor((pct / 100) * Math.max(0, sizeBytes - 4096));
      loadByteWindow(targetByte);
    }
  };

  const runSearch = async (appendFromByte?: number) => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchOpen(true);
    try {
      const res = await hugeFileSearch({
        path: filePath,
        query: q,
        startByte: appendFromByte ?? 0,
        caseSensitive,
        maxHits: 200,
        encoding,
      });
      setSearchHits((prev) => (appendFromByte ? [...prev, ...res.hits] : res.hits));
      setSearchNextByte(res.nextByteOffset);
      setSearchReachedEof(res.reachedEof);
      setSearchElapsedMs(res.elapsedMs);
      if (!appendFromByte && res.hits.length > 0) {
        const first = res.hits[0];
        setHighlightLine(first.lineNumber);
        loadByteWindow(first.byteOffset);
      } else if (!appendFromByte && res.hits.length === 0) {
        onNotify?.(isZh ? `未在文件中找到「${q}」` : `No matches found for "${q}"`);
      }
    } catch (err) {
      onNotify?.(String(err));
    } finally {
      setSearching(false);
    }
  };

  const handleChangeEncoding = async (nextEnc: string) => {
    setEncoding(nextEnc);
    onEncodingChange?.(nextEnc);
    try {
      const res = await hugeFileOpen(filePath, nextEnc);
      setInfo(res);
      loadLineWindow(windowStartLine, nextEnc);
    } catch (err) {
      onNotify?.(String(err));
    }
  };

  if (info?.isBinary) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center text-[var(--text-muted)] space-y-2">
        <FileWarning className="w-8 h-8 text-amber-500" />
        <div className="text-sm font-medium text-[var(--text-primary)]">
          {isZh ? "该超大文件为二进制格式，无法作为文本预览" : "Binary large file cannot be previewed as text"}
        </div>
        <div className="text-xs font-mono">
          {formatBytes(sizeBytes)} · {filePath}
        </div>
      </div>
    );
  }

  const indexPct =
    sizeBytes > 0 ? Math.min(100, Math.round(((info?.indexedBytes ?? 0) / sizeBytes) * 100)) : 100;

  return (
    <div
      className="h-full flex flex-col min-h-0 bg-[var(--bg-surface)] text-[var(--text-primary)]"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      {/* Compact Streaming Control Bar */}
      <div className="px-3 py-1.5 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium text-[11px] shrink-0">
            <Lock className="w-3 h-3" />
            {isZh ? "流式只读" : "Streaming Read-Only"}
          </span>
          <span className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
            {formatBytes(sizeBytes)}
            {info && (
              <>
                {" · "}
                {isZh ? `打开 ${info.openMs}ms` : `Open ${info.openMs}ms`}
                {" · "}
                {indexDone
                  ? isZh
                    ? `共 ${totalLines.toLocaleString()} 行 (索引 ${info.indexMs}ms)`
                    : `${totalLines.toLocaleString()} lines (indexed ${info.indexMs}ms)`
                  : isZh
                  ? `后台索引 ${indexPct}% (${totalLines.toLocaleString()}+ 行)`
                  : `Indexing ${indexPct}% (${totalLines.toLocaleString()}+ lines)`}
              </>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => loadLineWindow(0)}
            title={isZh ? "直达文件开头" : "Jump to Top"}
            className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <ArrowUpToLine className="w-3 h-3" />
            <span>{isZh ? "开头" : "Top"}</span>
          </button>
          <button
            onClick={handleJumpTail}
            title={isZh ? "直达文件末尾（查最新日志）" : "Jump to Tail"}
            className="px-2 py-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-[11px] flex items-center gap-1 cursor-pointer"
          >
            <ArrowDownToLine className="w-3 h-3" />
            <span>{isZh ? "末尾" : "Tail"}</span>
          </button>

          <form onSubmit={handleJumpLine} className="flex items-center gap-1">
            <input
              value={jumpLineInput}
              onChange={(e) => setJumpLineInput(e.target.value)}
              placeholder={isZh ? "跳至行号" : "Line #"}
              className="w-20 px-2 py-1 text-[11px] font-mono rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none"
            />
            <button
              type="submit"
              className="p-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer"
              title={isZh ? "跳转" : "Go"}
            >
              <CornerDownRight className="w-3 h-3" />
            </button>
          </form>

          <select
            value={encoding}
            onChange={(e) => handleChangeEncoding(e.target.value)}
            className="px-1.5 py-1 text-[11px] font-mono rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] outline-none cursor-pointer"
          >
            {ENCODING_OPTIONS.map((enc) => (
              <option key={enc} value={enc}>
                {enc}
              </option>
            ))}
          </select>

          <button
            onClick={() => setSearchOpen((v) => !v)}
            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1 cursor-pointer ${
              searchOpen
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--accent)]"
            }`}
          >
            <Search className="w-3 h-3" />
            <span>{isZh ? "全文搜索" : "Search"}</span>
          </button>

          {onForceFullEdit && sizeBytes <= 100 * 1024 * 1024 && (
            <button
              onClick={onForceFullEdit}
              className="px-2 py-1 rounded bg-amber-600/90 hover:bg-amber-700 text-white text-[11px] cursor-pointer"
              title={isZh ? "全量载入内存以便编辑（仅建议 <100MB）" : "Load entire file for editing"}
            >
              {isZh ? "载入编辑" : "Edit Full"}
            </button>
          )}
        </div>
      </div>

      {/* Streaming Search Bar & Results Drawer */}
      {searchOpen && (
        <div className="px-3 py-2 bg-[var(--bg-app)] border-b border-[var(--border-subtle)] space-y-2 shrink-0">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") runSearch(0);
                  if (e.key === "Escape") setSearchOpen(false);
                }}
                placeholder={isZh ? "在超大文件中流式全文搜索（支持回车搜索）..." : "Stream search entire huge file..."}
                className="w-full pl-8 pr-2 py-1 text-xs rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none"
              />
            </div>
            <button
              onClick={() => setCaseSensitive((v) => !v)}
              className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                caseSensitive
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
              }`}
              title={isZh ? "区分大小写" : "Case sensitive"}
            >
              Aa
            </button>
            <button
              disabled={searching || !searchQuery.trim()}
              onClick={() => runSearch(0)}
              className="px-3 py-1 rounded bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium disabled:opacity-50 flex items-center gap-1 cursor-pointer"
            >
              {searching && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>{isZh ? "搜索" : "Find"}</span>
            </button>
            <button
              onClick={() => setSearchOpen(false)}
              className="p-1 rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {searchElapsedMs !== null && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>
                  {isZh
                    ? `找到 ${searchHits.length} 条命中（耗时 ${searchElapsedMs}ms）`
                    : `${searchHits.length} matches (${searchElapsedMs}ms)`}
                </span>
                {!searchReachedEof && (
                  <button
                    disabled={searching}
                    onClick={() => runSearch(searchNextByte)}
                    className="text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    {isZh ? "继续向后搜索更多…" : "Search more..."}
                  </button>
                )}
              </div>
              {searchHits.length > 0 && (
                <div className="max-h-36 overflow-y-auto rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]/60">
                  {searchHits.map((hit, idx) => (
                    <button
                      key={`${hit.byteOffset}-${idx}`}
                      onClick={() => {
                        setHighlightLine(hit.lineNumber);
                        loadByteWindow(hit.byteOffset);
                      }}
                      className="w-full px-2.5 py-1 text-left hover:bg-[var(--bg-hover)] flex items-center gap-2 text-[11px] font-mono cursor-pointer"
                    >
                      <span className="text-[var(--accent)] shrink-0 w-20 text-right">
                        L{hit.lineNumber.toLocaleString()}
                      </span>
                      <span className="truncate text-[var(--text-primary)]">{hit.preview}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Position Scrub Slider (works instantly across 0%..100% even for multi-GB files) */}
      <div className="px-3 py-1 bg-[var(--bg-app)] border-b border-[var(--border-subtle)] flex items-center gap-2.5 text-[11px] text-[var(--text-muted)] shrink-0">
        <span className="font-mono shrink-0">
          {approxLine ? "~" : ""}L{(windowStartLine + 1).toLocaleString()}
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={0.1}
          value={sliderPct}
          onChange={(e) => handleSliderChange(parseFloat(e.target.value))}
          className="flex-1 accent-[var(--accent)] h-1.5 cursor-pointer"
          aria-label={isZh ? "文件浏览进度" : "File position"}
        />
        <span className="font-mono shrink-0 w-12 text-right">{sliderPct.toFixed(1)}%</span>
      </div>

      {/* Virtualized Line Viewport */}
      {error ? (
        <div className="p-6 text-xs text-rose-500 font-mono">{error}</div>
      ) : (
        <div
          ref={viewportRef}
          onWheel={handleWheel}
          className="flex-1 overflow-auto font-mono select-text"
          style={{
            fontFamily: "var(--editor-font-family)",
            fontSize: "var(--editor-font-size)",
            lineHeight: `${ROW_HEIGHT}px`,
          }}
        >
          <div className="min-w-max py-1">
            {lines.map((text, idx) => {
              const lineNo = windowStartLine + idx + 1;
              const isHit = highlightLine !== null && lineNo === highlightLine;
              return (
                <div
                  key={`${windowStartLine}-${idx}`}
                  style={{ height: `${ROW_HEIGHT}px` }}
                  className={`flex items-baseline whitespace-pre px-2 ${
                    isHit ? "bg-[var(--accent-soft)]" : "hover:bg-[var(--bg-hover)]/45"
                  }`}
                >
                  <span className="select-none text-right pr-3 mr-3 text-[var(--text-muted)] border-r border-[var(--border-subtle)]/70 shrink-0 min-w-[68px] text-[12px]">
                    {approxLine ? `~${lineNo}` : lineNo}
                  </span>
                  <span className="text-[var(--text-primary)]">{text || " "}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
