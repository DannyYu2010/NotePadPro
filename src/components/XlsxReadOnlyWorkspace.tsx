import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, Puzzle, Search, Table2 } from "lucide-react";
import { openPathExternally, pluginZipReadEntries } from "../api/tauri";
import { useI18n } from "../i18n";

interface XlsxReadOnlyWorkspaceProps {
  filePath: string;
  title: string;
  onOpenPluginCenter: () => void;
  onNotify: (msg: string) => void;
}

interface ParsedSheet {
  name: string;
  rows: string[][];
  colCount: number;
}

function colLettersToIndex(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, n - 1);
}

function indexToColLetters(idx: number): string {
  let n = idx + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function parseXlsxEntries(
  entries: { name: string; text?: string | null }[]
): ParsedSheet[] {
  const byPath = new Map<string, string>();
  for (const e of entries) {
    if (typeof e.text === "string") {
      byPath.set(e.name.replace(/^\/+/, ""), e.text);
    }
  }

  const parser = new DOMParser();

  // 1. Shared Strings Table
  const sharedStrings: string[] = [];
  const sstXml = byPath.get("xl/sharedStrings.xml");
  if (sstXml) {
    const doc = parser.parseFromString(sstXml, "application/xml");
    const sis = doc.getElementsByTagName("si");
    for (let i = 0; i < sis.length; i++) {
      const ts = sis[i].getElementsByTagName("t");
      let text = "";
      for (let j = 0; j < ts.length; j++) text += ts[j].textContent || "";
      sharedStrings.push(text);
    }
  }

  // 2. Workbook sheet list + relationships
  const relMap = new Map<string, string>();
  const relsXml = byPath.get("xl/_rels/workbook.xml.rels");
  if (relsXml) {
    const doc = parser.parseFromString(relsXml, "application/xml");
    const rels = doc.getElementsByTagName("Relationship");
    for (let i = 0; i < rels.length; i++) {
      const id = rels[i].getAttribute("Id");
      const target = rels[i].getAttribute("Target");
      if (id && target) {
        const clean = target.replace(/^\/+/, "");
        relMap.set(id, clean.startsWith("xl/") ? clean : `xl/${clean}`);
      }
    }
  }

  const sheetSpecs: { name: string; path: string }[] = [];
  const wbXml = byPath.get("xl/workbook.xml");
  if (wbXml) {
    const doc = parser.parseFromString(wbXml, "application/xml");
    const sheets = doc.getElementsByTagName("sheet");
    for (let i = 0; i < sheets.length; i++) {
      const name = sheets[i].getAttribute("name") || `Sheet${i + 1}`;
      const rid =
        sheets[i].getAttribute("r:id") ||
        sheets[i].getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "id"
        );
      const target = (rid && relMap.get(rid)) || `xl/worksheets/sheet${i + 1}.xml`;
      sheetSpecs.push({ name, path: target });
    }
  }

  if (sheetSpecs.length === 0) {
    for (const key of Array.from(byPath.keys()).sort()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) {
        sheetSpecs.push({ name: `Sheet${sheetSpecs.length + 1}`, path: key });
      }
    }
  }

  // 3. Parse each worksheet (cap at 5000 rows for ultra-snappy read-only viewing)
  const MAX_ROWS = 5000;
  const result: ParsedSheet[] = [];
  for (const spec of sheetSpecs) {
    const xml = byPath.get(spec.path);
    if (!xml) continue;
    const doc = parser.parseFromString(xml, "application/xml");
    const rowEls = doc.getElementsByTagName("row");
    const rowMap = new Map<number, string[]>();
    let maxRow = 0;
    let maxCol = 0;

    for (let i = 0; i < Math.min(rowEls.length, MAX_ROWS); i++) {
      const rEl = rowEls[i];
      const rIdx = Math.max(0, (parseInt(rEl.getAttribute("r") || "", 10) || i + 1) - 1);
      if (rIdx >= MAX_ROWS) continue;
      if (rIdx > maxRow) maxRow = rIdx;
      const cells = rEl.getElementsByTagName("c");
      const arr = rowMap.get(rIdx) ?? [];
      for (let j = 0; j < cells.length; j++) {
        const cEl = cells[j];
        const ref = cEl.getAttribute("r") || "";
        const colMatch = ref.match(/^([A-Z]+)/i);
        const cIdx = colMatch ? colLettersToIndex(colMatch[1].toUpperCase()) : j;
        if (cIdx > maxCol) maxCol = cIdx;

        const tAttr = cEl.getAttribute("t");
        let val = "";
        if (tAttr === "inlineStr") {
          const ts = cEl.getElementsByTagName("t");
          for (let k = 0; k < ts.length; k++) val += ts[k].textContent || "";
        } else {
          const vEl = cEl.getElementsByTagName("v")[0];
          const raw = vEl?.textContent ?? "";
          if (tAttr === "s") {
            const si = parseInt(raw, 10);
            val = Number.isFinite(si) ? sharedStrings[si] ?? "" : "";
          } else if (tAttr === "b") {
            val = raw === "1" ? "TRUE" : "FALSE";
          } else {
            val = raw;
          }
        }
        arr[cIdx] = val;
      }
      rowMap.set(rIdx, arr);
    }

    const colCount = Math.max(6, Math.min(maxCol + 1, 100));
    const rowCount = rowMap.size > 0 ? Math.min(maxRow + 1, MAX_ROWS) : 0;
    const rows: string[][] = [];
    for (let r = 0; r < rowCount; r++) {
      const raw = rowMap.get(r) ?? [];
      const row = new Array<string>(colCount).fill("");
      for (let c = 0; c < Math.min(raw.length, colCount); c++) {
        if (raw[c] !== undefined) row[c] = raw[c];
      }
      rows.push(row);
    }
    result.push({ name: spec.name, rows, colCount });
  }

  return result;
}

/**
 * Ultra-lightweight (~5 KB, zero extra npm deps) Read-Only Excel (.xlsx) Previewer.
 * Automatically hands off to "Excel Studio" plugin when installed & enabled!
 */
export const XlsxReadOnlyWorkspace: React.FC<XlsxReadOnlyWorkspaceProps> = ({
  filePath,
  title,
  onOpenPluginCenter,
  onNotify,
}) => {
  const { resolvedLang } = useI18n();
  const isZh = resolvedLang.startsWith("zh");
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setActiveIdx(0);

    pluginZipReadEntries(filePath, false)
      .then((entries) => {
        if (!alive) return;
        const parsed = parseXlsxEntries(entries);
        setSheets(parsed);
        setLoading(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(String(err));
        setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [filePath]);

  const activeSheet = sheets[activeIdx] ?? null;

  const visibleRows = useMemo(() => {
    if (!activeSheet) return [];
    const q = query.trim().toLowerCase();
    const mapped = activeSheet.rows.map((cells, idx) => ({ rowNo: idx + 1, cells }));
    if (!q) return mapped;
    return mapped.filter((r) => r.cells.some((c) => c.toLowerCase().includes(q)));
  }, [activeSheet, query]);

  return (
    <div className="h-full w-full flex flex-col bg-[var(--bg-app)]">
      {/* Compact Top Bar */}
      <div className="h-10 shrink-0 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <Table2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-medium text-[var(--text-primary)] truncate">{title}</span>
          <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] shrink-0">
            {isZh ? "极轻只读" : "Read-Only"}
          </span>
          {activeSheet && (
            <span className="text-[11px] text-[var(--text-muted)] shrink-0 hidden sm:inline">
              {activeSheet.rows.length} × {activeSheet.colCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <Search className="w-3 h-3 text-[var(--text-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isZh ? "筛选行..." : "Filter rows..."}
              className="w-28 bg-transparent text-[11px] text-[var(--text-primary)] outline-none"
            />
          </div>
          <button
            onClick={onOpenPluginCenter}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] font-medium transition-colors cursor-pointer"
          >
            <Puzzle className="w-3.5 h-3.5" />
            <span>{isZh ? "安装 Excel 工作室（编辑/公式）" : "Install Excel Studio"}</span>
          </button>
          <button
            onClick={() => openPathExternally(filePath).catch((e) => onNotify(String(e)))}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] hover:border-[var(--accent)] cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{isZh ? "系统打开" : "Open External"}</span>
          </button>
        </div>
      </div>

      {/* Grid Body */}
      <div className="flex-1 min-h-0 overflow-auto">
        {loading && (
          <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
            {isZh ? "正在读取工作簿..." : "Reading workbook..."}
          </div>
        )}
        {!loading && error && (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3">
            <div className="text-xs text-rose-500 max-w-md">{error}</div>
            <button
              onClick={() => openPathExternally(filePath).catch((e) => onNotify(String(e)))}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs cursor-pointer"
            >
              {isZh ? "用系统软件打开" : "Open External"}
            </button>
          </div>
        )}
        {!loading && !error && activeSheet && (
          <table className="border-collapse text-xs min-w-full bg-[var(--bg-surface)]">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="w-11 min-w-11 px-2 py-1.5 text-center font-mono text-[10px] font-medium text-[var(--text-muted)] bg-[var(--bg-sidebar)] border-b border-r border-[var(--border-subtle)]">
                  #
                </th>
                {Array.from({ length: activeSheet.colCount }).map((_, cIdx) => (
                  <th
                    key={cIdx}
                    className="min-w-[100px] px-2.5 py-1.5 text-left font-mono text-[10px] font-semibold text-[var(--text-muted)] bg-[var(--bg-sidebar)] border-b border-r border-[var(--border-subtle)]"
                  >
                    {indexToColLetters(cIdx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ rowNo, cells }) => (
                <tr key={rowNo} className="hover:bg-[var(--bg-hover)]/45">
                  <td className="px-2 py-1 text-center font-mono text-[10px] text-[var(--text-muted)] bg-[var(--bg-sidebar)]/60 border-b border-r border-[var(--border-subtle)] select-none">
                    {rowNo}
                  </td>
                  {cells.map((val, cIdx) => (
                    <td
                      key={cIdx}
                      onDoubleClick={() => {
                        if (!val) return;
                        navigator.clipboard.writeText(val).catch(() => {});
                        onNotify(isZh ? `已复制单元格：${val.slice(0, 32)}` : "Cell copied");
                      }}
                      title={val || undefined}
                      className="max-w-[320px] truncate px-2.5 py-1 border-b border-r border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      {val}
                    </td>
                  ))}
                </tr>
              ))}
              {visibleRows.length === 0 && (
                <tr>
                  <td
                    colSpan={activeSheet.colCount + 1}
                    className="py-10 text-center text-[var(--text-muted)]"
                  >
                    {isZh ? "该工作表暂无匹配数据" : "No matching rows"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Bottom Sheet Tabs */}
      {sheets.length > 0 && (
        <div className="h-8 shrink-0 px-2 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex items-center gap-1 overflow-x-auto text-xs">
          {sheets.map((sh, idx) => (
            <button
              key={`${sh.name}_${idx}`}
              onClick={() => setActiveIdx(idx)}
              className={`px-3 py-1 rounded-t-md border-x border-t text-[11px] cursor-pointer transition-colors shrink-0 ${
                idx === activeIdx
                  ? "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--accent)] font-semibold"
                  : "bg-transparent border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {sh.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
