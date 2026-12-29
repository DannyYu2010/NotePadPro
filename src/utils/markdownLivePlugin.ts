import {
  EditorState,
  Range,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view";
import katex from "katex";
import { loadLocalImageBase64, resolveImageDisplaySrc } from "./localImages";
import { mountInteractiveMermaid } from "./mermaidRenderer";
import { attachInteractiveImageControls } from "./interactiveImage";

export interface MarkdownLiveOptions {
  filePath?: string;
  isZh?: boolean;
  isDark?: boolean;
  onImageClick?: (src: string) => void;
  onOpenExternalUrl?: (url: string) => void;
}

export const refreshLiveMarkdownEffect = StateEffect.define<void>();

class BulletWidget extends WidgetType {
  constructor(private readonly level: number) {
    super();
  }
  eq(other: BulletWidget) {
    return other.level === this.level;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-md-bullet";
    span.textContent = this.level >= 1 ? "◦ " : "• ";
    return span;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly checkCharPos: number
  ) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.checkCharPos === this.checkCharPos;
  }
  toDOM(view: EditorView) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = this.checked;
    input.className = "cm-md-checkbox";
    input.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const pos = this.checkCharPos;
      if (pos >= 0 && pos < view.state.doc.length) {
        view.dispatch({
          changes: { from: pos, to: pos + 1, insert: this.checked ? " " : "x" },
        });
      }
    });
    return input;
  }
  ignoreEvent() {
    return true;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-hr-wrap";
    const hr = document.createElement("hr");
    hr.className = "cm-md-hr";
    wrap.appendChild(hr);
    return wrap;
  }
}

class CodeLangBadgeWidget extends WidgetType {
  constructor(private readonly lang: string) {
    super();
  }
  eq(other: CodeLangBadgeWidget) {
    return other.lang === this.lang;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-md-code-lang";
    span.textContent = (this.lang || "code").toUpperCase();
    return span;
  }
}

class CalloutBadgeWidget extends WidgetType {
  constructor(private readonly label: string) {
    super();
  }
  eq(other: CalloutBadgeWidget) {
    return other.label === this.label;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-md-callout-badge";
    span.textContent = this.label;
    return span;
  }
}

class MathWidget extends WidgetType {
  constructor(
    private readonly tex: string,
    private readonly displayMode: boolean,
    private readonly editPos: number
  ) {
    super();
  }
  eq(other: MathWidget) {
    return (
      other.tex === this.tex &&
      other.displayMode === this.displayMode &&
      other.editPos === this.editPos
    );
  }
  toDOM(view: EditorView) {
    const el = document.createElement(this.displayMode ? "div" : "span");
    el.className = this.displayMode ? "cm-md-math-block" : "cm-md-math-inline";
    try {
      el.innerHTML = katex.renderToString(this.tex.trim(), {
        displayMode: this.displayMode,
        throwOnError: false,
      });
    } catch {
      el.textContent = this.tex;
    }
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const targetPos = Math.min(this.editPos, view.state.doc.length);
      view.dispatch({ selection: { anchor: targetPos } });
      view.focus();
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

class LiveImageWidget extends WidgetType {
  constructor(
    private readonly rawSrc: string,
    private readonly alt: string,
    private readonly filePath: string | undefined,
    private readonly editPos: number,
    private readonly isZh: boolean,
    private readonly onImageClick?: (src: string) => void
  ) {
    super();
  }
  eq(other: LiveImageWidget) {
    return (
      other.rawSrc === this.rawSrc &&
      other.alt === this.alt &&
      other.filePath === this.filePath &&
      other.editPos === this.editPos &&
      other.isZh === this.isZh
    );
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-img-wrap";

    const resolved = resolveImageDisplaySrc(this.rawSrc, this.filePath);
    const img = document.createElement("img");
    img.className = "cm-md-img";
    img.alt = this.alt;
    img.src = resolved.src;

    const reloadImg = () => {
      if (!resolved.absPath) return;
      loadLocalImageBase64(resolved.absPath).then((dataUrl) => {
        if (dataUrl) {
          img.src = dataUrl;
        }
      });
    };

    if (resolved.needsLoad && resolved.absPath) {
      reloadImg();
    }

    let imgUpdateCleanup: (() => void) | undefined;
    if (resolved.absPath) {
      const targetAbs = resolved.absPath;
      const onImgUpdated = (ev: Event) => {
        const updatedPath = (ev as CustomEvent<string>).detail;
        if (!updatedPath || updatedPath === targetAbs) {
          reloadImg();
        }
      };
      window.addEventListener("np-local-image-updated", onImgUpdated);
      imgUpdateCleanup = () => {
        window.removeEventListener("np-local-image-updated", onImgUpdated);
      };
    }

    const isEditableDiagram = Boolean(
      resolved.absPath && resolved.absPath.toLowerCase().endsWith(".npdraw.svg")
    );
    const absTarget = resolved.absPath;

    const controlsCleanup = attachInteractiveImageControls(wrap, img, {
      isZh: this.isZh,
      onOpenLightbox: this.onImageClick,
      onEditDiagram:
        isEditableDiagram && absTarget
          ? () => {
              window.dispatchEvent(new CustomEvent("np-open-file", { detail: absTarget }));
            }
          : undefined,
      onEditSource: () => {
        const pos = Math.min(this.editPos, view.state.doc.length);
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      },
    });

    if (this.alt) {
      const cap = document.createElement("div");
      cap.className = "cm-md-img-cap";
      cap.textContent = this.alt;
      wrap.appendChild(cap);
    }

    (wrap as unknown as { _npCleanup?: () => void })._npCleanup = () => {
      controlsCleanup();
      imgUpdateCleanup?.();
    };
    return wrap;
  }
  destroy(dom: HTMLElement) {
    (dom as unknown as { _npCleanup?: () => void })._npCleanup?.();
  }
  ignoreEvent() {
    return true;
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSimpleCellHtml(cell: string): string {
  let s = escapeHtml(cell.trim());
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return s;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const t = line.trim();
  if (!t.includes("-")) return false;
  const cells = splitTableRow(t);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

class LiveMermaidWidget extends WidgetType {
  constructor(
    private readonly code: string,
    private readonly isDark: boolean,
    private readonly isZh: boolean,
    private readonly editPos: number,
    private readonly onImageClick?: (src: string) => void
  ) {
    super();
  }
  eq(other: LiveMermaidWidget) {
    return (
      other.code === this.code &&
      other.isDark === this.isDark &&
      other.isZh === this.isZh &&
      other.editPos === this.editPos
    );
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-mermaid-wrap";
    const cleanup = mountInteractiveMermaid(wrap, this.code, {
      isDark: this.isDark,
      isZh: this.isZh,
      onOpenLightbox: this.onImageClick,
      onEditSource: () => {
        const pos = Math.min(this.editPos, view.state.doc.length);
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
      },
    });
    (wrap as unknown as { _npCleanup?: () => void })._npCleanup = cleanup;
    return wrap;
  }
  destroy(dom: HTMLElement) {
    (dom as unknown as { _npCleanup?: () => void })._npCleanup?.();
  }
  ignoreEvent() {
    return true;
  }
}

class TableWidget extends WidgetType {
  constructor(
    private readonly rawLines: string[],
    private readonly editPos: number
  ) {
    super();
  }
  eq(other: TableWidget) {
    return (
      other.editPos === this.editPos &&
      other.rawLines.length === this.rawLines.length &&
      other.rawLines.every((l, i) => l === this.rawLines[i])
    );
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-table-wrap";

    const headers = splitTableRow(this.rawLines[0] || "");
    const aligns = splitTableRow(this.rawLines[1] || "").map((c) => {
      if (c.startsWith(":") && c.endsWith(":")) return "center";
      if (c.endsWith(":")) return "right";
      return "left";
    });
    const bodyRows = this.rawLines.slice(2).map(splitTableRow);

    const table = document.createElement("table");
    table.className = "cm-md-table";

    const thead = document.createElement("thead");
    const trHead = document.createElement("tr");
    headers.forEach((h, i) => {
      const th = document.createElement("th");
      th.style.textAlign = aligns[i] || "left";
      th.innerHTML = renderSimpleCellHtml(h);
      trHead.appendChild(th);
    });
    thead.appendChild(trHead);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    bodyRows.forEach((row) => {
      const tr = document.createElement("tr");
      headers.forEach((_, i) => {
        const td = document.createElement("td");
        td.style.textAlign = aligns[i] || "left";
        td.innerHTML = renderSimpleCellHtml(row[i] || "");
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    wrap.appendChild(table);
    wrap.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const pos = Math.min(this.editPos, view.state.doc.length);
      view.dispatch({ selection: { anchor: pos } });
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

function buildLiveDecorations(
  state: EditorState,
  opts: MarkdownLiveOptions
): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const doc = state.doc;
  const selRanges = state.selection.ranges;

  const touchesSelection = (from: number, to: number): boolean => {
    for (const r of selRanges) {
      if (r.from <= to && r.to >= from) return true;
    }
    return false;
  };

  let inCodeBlock = false;
  let lineNo = 1;

  while (lineNo <= doc.lines) {
    const line = doc.line(lineNo);
    const text = line.text;
    const trimmed = text.trim();

    // 1. Fenced code blocks ```lang ... ```
    const fenceMatch = /^(\s*)(`{3,}|~{3,})(.*)$/.exec(text);
    if (fenceMatch) {
      // 1a. Live Mermaid diagram block ```mermaid ... ``` (renders inline SVG when cursor is outside)
      if (!inCodeBlock && fenceMatch[3].trim().toLowerCase() === "mermaid") {
        const fenceChar = fenceMatch[2][0];
        const fenceLen = fenceMatch[2].length;
        const closeRe = new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`);
        let endLineNo = lineNo + 1;
        while (endLineNo <= doc.lines && !closeRe.test(doc.line(endLineNo).text)) {
          endLineNo++;
        }
        if (endLineNo <= doc.lines) {
          const endLine = doc.line(endLineNo);
          if (!touchesSelection(line.from, endLine.to)) {
            const codeLines: string[] = [];
            for (let i = lineNo + 1; i < endLineNo; i++) {
              codeLines.push(doc.line(i).text);
            }
            const firstCodePos =
              lineNo + 1 < endLineNo ? doc.line(lineNo + 1).from : line.from;
            decos.push(
              Decoration.replace({
                widget: new LiveMermaidWidget(
                  codeLines.join("\n"),
                  !!opts.isDark,
                  !!opts.isZh,
                  firstCodePos,
                  opts.onImageClick
                ),
                block: true,
              }).range(line.from, endLine.to)
            );
            lineNo = endLineNo + 1;
            continue;
          }
        }
      }

      const isOpening = !inCodeBlock;
      inCodeBlock = !inCodeBlock;
      const active = touchesSelection(line.from, line.to);
      decos.push(
        Decoration.line({
          class: isOpening ? "cm-md-code-open" : "cm-md-code-close",
        }).range(line.from)
      );
      if (!active) {
        if (isOpening) {
          const lang = fenceMatch[3].trim();
          decos.push(
            Decoration.replace({
              widget: new CodeLangBadgeWidget(lang),
            }).range(line.from, line.to)
          );
        } else {
          decos.push(Decoration.replace({}).range(line.from, line.to));
        }
      }
      lineNo++;
      continue;
    }

    if (inCodeBlock) {
      decos.push(Decoration.line({ class: "cm-md-code-line" }).range(line.from));
      lineNo++;
      continue;
    }

    // 2. Display math block $$ ... $$
    if (trimmed === "$$") {
      let endLineNo = lineNo + 1;
      while (endLineNo <= doc.lines && doc.line(endLineNo).text.trim() !== "$$") {
        endLineNo++;
      }
      if (endLineNo <= doc.lines) {
        const endLine = doc.line(endLineNo);
        if (!touchesSelection(line.from, endLine.to)) {
          const texLines: string[] = [];
          for (let i = lineNo + 1; i < endLineNo; i++) {
            texLines.push(doc.line(i).text);
          }
          decos.push(
            Decoration.replace({
              widget: new MathWidget(texLines.join("\n"), true, line.from + 2),
              block: true,
            }).range(line.from, endLine.to)
          );
          lineNo = endLineNo + 1;
          continue;
        }
      }
    }

    // 3. GFM Table block (header + separator + 0..N rows)
    if (
      text.includes("|") &&
      lineNo + 1 <= doc.lines &&
      isTableSeparatorLine(doc.line(lineNo + 1).text)
    ) {
      let endLineNo = lineNo + 1;
      while (
        endLineNo + 1 <= doc.lines &&
        doc.line(endLineNo + 1).text.trim().includes("|")
      ) {
        endLineNo++;
      }
      const endLine = doc.line(endLineNo);
      if (!touchesSelection(line.from, endLine.to)) {
        const tableLines: string[] = [];
        for (let i = lineNo; i <= endLineNo; i++) {
          tableLines.push(doc.line(i).text);
        }
        decos.push(
          Decoration.replace({
            widget: new TableWidget(tableLines, line.from),
            block: true,
          }).range(line.from, endLine.to)
        );
        lineNo = endLineNo + 1;
        continue;
      }
    }

    const lineActive = touchesSelection(line.from, line.to);

    // 4. Standalone Image line: ![alt](src)
    const standaloneImg = /^\s*!\[([^\]]*)\]\(([^)\n]+)\)\s*$/.exec(text);
    if (standaloneImg) {
      const alt = standaloneImg[1];
      const rawSrc = standaloneImg[2];
      if (!lineActive) {
        decos.push(
          Decoration.replace({
            widget: new LiveImageWidget(
              rawSrc,
              alt,
              opts.filePath,
              line.from,
              opts.isZh !== false,
              opts.onImageClick
            ),
            block: true,
          }).range(line.from, line.to)
        );
      } else {
        // Live WYSIWYG: while cursor is on the image line, keep image visible right below!
        decos.push(
          Decoration.widget({
            widget: new LiveImageWidget(
              rawSrc,
              alt,
              opts.filePath,
              line.from,
              opts.isZh !== false,
              opts.onImageClick
            ),
            block: true,
            side: 1,
          }).range(line.to)
        );
      }
      lineNo++;
      continue;
    }

    // 5. Horizontal Rule: --- / *** / ___
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
      if (!lineActive) {
        decos.push(
          Decoration.replace({
            widget: new HrWidget(),
            block: true,
          }).range(line.from, line.to)
        );
      }
      lineNo++;
      continue;
    }

    const occupied: Array<[number, number]> = [];
    const canReplace = (a: number, b: number) =>
      b > a && !occupied.some(([x, y]) => a < y && b > x);
    const markOccupied = (a: number, b: number) => occupied.push([a, b]);

    // 6. Headings (# .. ######)
    const headingMatch = /^(#{1,6})(\s+)/.exec(text);
    if (headingMatch) {
      const level = headingMatch[1].length;
      decos.push(Decoration.line({ class: `cm-md-h${level}` }).range(line.from));
      const mEnd = line.from + headingMatch[0].length;
      if (!lineActive && canReplace(line.from, mEnd)) {
        decos.push(Decoration.replace({}).range(line.from, mEnd));
        markOccupied(line.from, mEnd);
      }
    }

    // 7. Blockquotes & Callouts (> [!NOTE] ...)
    const quoteMatch = /^(\s*>\s?)/.exec(text);
    if (quoteMatch) {
      const rest = text.slice(quoteMatch[0].length);
      const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING)\]\s*/i.exec(rest);
      const qClass = calloutMatch
        ? `cm-md-quote cm-md-callout-${calloutMatch[1].toLowerCase()}`
        : "cm-md-quote";
      decos.push(Decoration.line({ class: qClass }).range(line.from));
      const mEnd = line.from + quoteMatch[0].length;
      if (!lineActive && canReplace(line.from, mEnd)) {
        decos.push(Decoration.replace({}).range(line.from, mEnd));
        markOccupied(line.from, mEnd);
      }
      if (calloutMatch && !lineActive) {
        const cStart = mEnd;
        const cEnd = cStart + calloutMatch[0].length;
        const labels: Record<string, string> = opts.isZh
          ? {
              NOTE: "💡 提示 ",
              TIP: "✨ 技巧 ",
              IMPORTANT: "📌 重要 ",
              WARNING: "⚠️ 注意 ",
            }
          : {
              NOTE: "💡 NOTE ",
              TIP: "✨ TIP ",
              IMPORTANT: "📌 IMPORTANT ",
              WARNING: "⚠️ WARNING ",
            };
        if (canReplace(cStart, cEnd)) {
          decos.push(
            Decoration.replace({
              widget: new CalloutBadgeWidget(
                labels[calloutMatch[1].toUpperCase()] || (opts.isZh ? "💡 提示 " : "💡 NOTE ")
              ),
            }).range(cStart, cEnd)
          );
          markOccupied(cStart, cEnd);
        }
      }
    }

    // 8. Task List Checkboxes (- [ ] / - [x])
    const taskMatch = /^(\s*)([-*+]\s+\[([ xX])\]\s)/.exec(text);
    if (taskMatch) {
      const indentLen = taskMatch[1].length;
      const boxStart = line.from + indentLen;
      const boxEnd = line.from + taskMatch[0].length;
      const checked = taskMatch[3].toLowerCase() === "x";
      const checkCharPos = line.from + text.indexOf("[", indentLen) + 1;
      if (checked) {
        decos.push(Decoration.line({ class: "cm-md-task-done" }).range(line.from));
      }
      if (!touchesSelection(boxStart, boxEnd) && canReplace(boxStart, boxEnd)) {
        decos.push(
          Decoration.replace({
            widget: new CheckboxWidget(checked, checkCharPos),
          }).range(boxStart, boxEnd)
        );
        markOccupied(boxStart, boxEnd);
      }
    } else {
      // 9. Unordered bullet list (- / * / +)
      const bulletMatch = /^(\s*)([-*+])(\s+)/.exec(text);
      if (bulletMatch) {
        const indentLen = bulletMatch[1].length;
        const bStart = line.from + indentLen;
        const bEnd = line.from + bulletMatch[0].length;
        if (!touchesSelection(bStart, bEnd) && canReplace(bStart, bEnd)) {
          decos.push(
            Decoration.replace({
              widget: new BulletWidget(Math.floor(indentLen / 2)),
            }).range(bStart, bEnd)
          );
          markOccupied(bStart, bEnd);
        }
      }
    }

    // 10. Inline formatting (hidden syntax unless cursor is touching that specific token!)
    const applyInline = (
      regex: RegExp,
      handler: (m: RegExpExecArray, mFrom: number, mTo: number) => void
    ) => {
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        const mFrom = line.from + m.index;
        const mTo = mFrom + m[0].length;
        if (touchesSelection(mFrom, mTo)) continue;
        handler(m, mFrom, mTo);
      }
    };

    // Inline code `code`
    applyInline(/`([^`\n]+)`/g, (_m, f, t) => {
      if (canReplace(f, f + 1) && canReplace(t - 1, t)) {
        decos.push(Decoration.replace({}).range(f, f + 1));
        decos.push(Decoration.mark({ class: "cm-md-inline-code" }).range(f + 1, t - 1));
        decos.push(Decoration.replace({}).range(t - 1, t));
        markOccupied(f, t);
      }
    });

    // Inline math $...$
    applyInline(/(?<!\$)\$([^\n$]+?)\$(?!\$)/g, (m, f, t) => {
      if (canReplace(f, t)) {
        decos.push(
          Decoration.replace({
            widget: new MathWidget(m[1], false, f + 1),
          }).range(f, t)
        );
        markOccupied(f, t);
      }
    });

    // Links [text](url) (not images!)
    applyInline(/(?<!!)\[([^\]]+)\]\(([^)\n]+)\)/g, (m, f, t) => {
      const labelEnd = f + 1 + m[1].length;
      if (canReplace(f, f + 1) && canReplace(labelEnd, t)) {
        decos.push(Decoration.replace({}).range(f, f + 1));
        decos.push(
          Decoration.mark({
            class: "cm-md-link",
            attributes: { "data-md-href": m[2] },
          }).range(f + 1, labelEnd)
        );
        decos.push(Decoration.replace({}).range(labelEnd, t));
        markOccupied(f, f + 1);
        markOccupied(labelEnd, t);
      }
    });

    // Bold **text** or __text__
    applyInline(/(\*\*|__)(?!\s)(.+?)(?<!\s)\1/g, (_m, f, t) => {
      if (canReplace(f, f + 2) && canReplace(t - 2, t)) {
        decos.push(Decoration.replace({}).range(f, f + 2));
        decos.push(Decoration.mark({ class: "cm-md-bold" }).range(f + 2, t - 2));
        decos.push(Decoration.replace({}).range(t - 2, t));
        markOccupied(f, f + 2);
        markOccupied(t - 2, t);
      }
    });

    // Italic *text* (single asterisk, not **)
    applyInline(/(?<!\*)\*(?!\*|\s)([^*\n]+?)(?<!\s)\*(?!\*)/g, (_m, f, t) => {
      if (canReplace(f, f + 1) && canReplace(t - 1, t)) {
        decos.push(Decoration.replace({}).range(f, f + 1));
        decos.push(Decoration.mark({ class: "cm-md-italic" }).range(f + 1, t - 1));
        decos.push(Decoration.replace({}).range(t - 1, t));
        markOccupied(f, f + 1);
        markOccupied(t - 1, t);
      }
    });

    // Strikethrough ~~text~~
    applyInline(/~~([^~\n]+)~~/g, (_m, f, t) => {
      if (canReplace(f, f + 2) && canReplace(t - 2, t)) {
        decos.push(Decoration.replace({}).range(f, f + 2));
        decos.push(Decoration.mark({ class: "cm-md-strike" }).range(f + 2, t - 2));
        decos.push(Decoration.replace({}).range(t - 2, t));
        markOccupied(f, f + 2);
        markOccupied(t - 2, t);
      }
    });

    // Highlight <mark style="background-color:...">text</mark>
    applyInline(/<mark(?:\s+style="([^"]*)")?>([\s\S]*?)<\/mark>/gi, (m, f, t) => {
      const openLen = m[0].indexOf(">") + 1;
      const closeLen = "</mark>".length;
      const innerStart = f + openLen;
      const innerEnd = t - closeLen;
      if (innerEnd > innerStart && canReplace(f, innerStart) && canReplace(innerEnd, t)) {
        decos.push(Decoration.replace({}).range(f, innerStart));
        decos.push(
          Decoration.mark({
            class: "cm-md-mark",
            attributes: m[1] ? { style: m[1] } : undefined,
          }).range(innerStart, innerEnd)
        );
        decos.push(Decoration.replace({}).range(innerEnd, t));
        markOccupied(f, innerStart);
        markOccupied(innerEnd, t);
      }
    });

    // Colored text <span style="color:...">text</span>
    applyInline(/<span\s+style="([^"]*)">([\s\S]*?)<\/span>/gi, (m, f, t) => {
      const openLen = m[0].indexOf(">") + 1;
      const closeLen = "</span>".length;
      const innerStart = f + openLen;
      const innerEnd = t - closeLen;
      if (innerEnd > innerStart && canReplace(f, innerStart) && canReplace(innerEnd, t)) {
        decos.push(Decoration.replace({}).range(f, innerStart));
        decos.push(
          Decoration.mark({
            attributes: { style: m[1] },
          }).range(innerStart, innerEnd)
        );
        decos.push(Decoration.replace({}).range(innerEnd, t));
        markOccupied(f, innerStart);
        markOccupied(innerEnd, t);
      }
    });

    lineNo++;
  }

  return Decoration.set(decos, true);
}

export function createMarkdownLiveExtension(opts: MarkdownLiveOptions): Extension {
  const field = StateField.define<DecorationSet>({
    create(state) {
      return buildLiveDecorations(state, opts);
    },
    update(decos, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        tr.effects.some((e) => e.is(refreshLiveMarkdownEffect))
      ) {
        return buildLiveDecorations(tr.state, opts);
      }
      return decos;
    },
    provide: (f) => EditorView.decorations.from(f),
  });

  const linkClickHandler = EditorView.domEventHandlers({
    click(e) {
      const target = e.target as HTMLElement | null;
      const linkEl = target?.closest?.("[data-md-href]") as HTMLElement | null;
      if (linkEl && (e.metaKey || e.ctrlKey)) {
        const href = linkEl.getAttribute("data-md-href");
        if (href && /^https?:\/\//i.test(href)) {
          e.preventDefault();
          opts.onOpenExternalUrl?.(href);
          return true;
        }
      }
      return false;
    },
  });

  const liveTheme = EditorView.theme({
    "&": {
      backgroundColor: "var(--md-desk-bg, var(--bg-surface))",
    },
    ".cm-scroller": {
      fontFamily: "var(--prose-font-family)",
      lineHeight: "1.82",
      fontSize: "calc(var(--editor-font-size) + 1px)",
    },
    ".cm-content": {
      backgroundColor: "var(--bg-surface)",
      zoom: "var(--md-zoom, 1)",
      width: "var(--md-page-width, auto)",
      maxWidth: "var(--md-content-max-width, 100%)",
      flex: "var(--md-page-flex, 1 1 auto)",
      marginLeft: "var(--md-page-margin-x, auto)",
      marginRight: "var(--md-page-margin-x, auto)",
      marginTop: "var(--md-page-margin-y, 0px)",
      marginBottom: "var(--md-page-margin-y, 0px)",
      borderRadius: "var(--md-page-radius, 0px)",
      boxShadow: "var(--md-page-shadow, none)",
      padding: "28px 36px 96px 36px",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(59, 130, 246, 0.035)",
      borderRadius: "4px",
    },
  });

  return [field, linkClickHandler, liveTheme];
}
