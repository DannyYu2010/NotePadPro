import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { EditorState, Compartment, StateEffect, StateField } from "@codemirror/state";
import {
  EditorView,
  Decoration,
  WidgetType,
  type DecorationSet,
  keymap,
  lineNumbers,
  gutter,
  GutterMarker,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  rectangularSelection,
  crosshairCursor,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyField,
  historyKeymap,
  indentWithTab,
  undo,
  redo,
  selectAll,
} from "@codemirror/commands";
import {
  syntaxHighlighting,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  bracketMatching,
  indentOnInput,
  indentUnit,
} from "@codemirror/language";
import {
  searchKeymap,
  highlightSelectionMatches,
  openSearchPanel,
} from "@codemirror/search";
import { autocompletion, closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { oneDark } from "@codemirror/theme-one-dark";
import { markdown } from "@codemirror/lang-markdown";
import { javascript } from "@codemirror/lang-javascript";
import { rust } from "@codemirror/lang-rust";
import { python } from "@codemirror/lang-python";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { cpp } from "@codemirror/lang-cpp";
import { sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { LanguageDescription } from "@codemirror/language";
import { ArrowUpRight, Code2, X } from "lucide-react";
import {
  findSymbolDefinitions,
  findSymbolReferences,
  inspectSymbolInfo,
  openPathExternally,
  readSystemClipboardText,
} from "../api/tauri";
import { createMarkdownLiveExtension } from "../utils/markdownLivePlugin";
import {
  filterSlashItems,
  matchSlashTrigger,
  type SlashCommandItem,
} from "../utils/markdownSlashMenu";
import {
  inspectSelectionText,
  type SelectionInsight,
} from "../utils/selectionInspector";
import { PluginIcon } from "./PluginIcon";
import type {
  PluginContextMenuAction,
  PluginContextTarget,
} from "../plugins/pluginRuntime";
import { getViewPosition, saveViewPosition } from "../utils/viewPosition";
import { useI18n } from "../i18n";
import {
  DEFAULT_EDITOR_SETTINGS,
  type EditorSettings,
} from "../utils/editorSettings";
import type { ReviewComment, SymbolInspectInfo, SymbolLocation, ThemeMode } from "../types";

// Lazy-load @replit/codemirror-vim ONLY when the Vim Mode plugin activates Vim!
type VimModule = typeof import("@replit/codemirror-vim");
let vimModulePromise: Promise<VimModule> | null = null;
let loadedVimModule: VimModule | null = null;

function loadVimModule(): Promise<VimModule> {
  if (!vimModulePromise) {
    vimModulePromise = import("@replit/codemirror-vim").then((mod) => {
      loadedVimModule = mod;
      return mod;
    });
  }
  return vimModulePromise;
}

// Registry so Vim Ex commands (:w, :q, :wq, :x) route to the active CodeEditor instance
const vimActionRegistry = new WeakMap<
  EditorView,
  { onSave?: () => void; onCloseTab?: () => void }
>();
let vimExRegistered = false;
let vimJkCurrentlyMapped = false;

function ensureVimExCommands(VimApi: VimModule["Vim"]) {
  if (vimExRegistered) return;
  vimExRegistered = true;
  const getView = (cm: unknown): EditorView | undefined =>
    (cm as { cm6?: EditorView } | null)?.cm6;

  VimApi.defineEx("write", "w", (cm) => {
    const view = getView(cm);
    if (view) vimActionRegistry.get(view)?.onSave?.();
  });
  VimApi.defineEx("quit", "q", (cm) => {
    const view = getView(cm);
    if (view) vimActionRegistry.get(view)?.onCloseTab?.();
  });
  VimApi.defineEx("wq", "wq", (cm) => {
    const view = getView(cm);
    if (view) {
      const actions = vimActionRegistry.get(view);
      actions?.onSave?.();
      actions?.onCloseTab?.();
    }
  });
  VimApi.defineEx("xit", "x", (cm) => {
    const view = getView(cm);
    if (view) {
      const actions = vimActionRegistry.get(view);
      actions?.onSave?.();
      actions?.onCloseTab?.();
    }
  });
}

class RelativeNumberMarker extends GutterMarker {
  constructor(private readonly text: string) {
    super();
  }
  toDOM() {
    return document.createTextNode(this.text);
  }
}

function hybridRelativeLineNumbers() {
  return gutter({
    class: "cm-lineNumbers cm-relative-ln",
    lineMarker(view, line) {
      const activeLine = view.state.doc.lineAt(view.state.selection.main.head).number;
      const thisLine = view.state.doc.lineAt(line.from).number;
      const label =
        thisLine === activeLine
          ? String(thisLine)
          : String(Math.abs(thisLine - activeLine));
      return new RelativeNumberMarker(label);
    },
    lineMarkerChange(update) {
      return update.selectionSet || update.docChanged;
    },
    initialSpacer(view) {
      return new RelativeNumberMarker(String(Math.max(99, view.state.doc.lines)));
    },
  });
}

function formatVimMode(mode?: string, subMode?: string): string {
  if (mode === "insert") return "INSERT";
  if (mode === "replace") return "REPLACE";
  if (mode === "visual") {
    if (subMode === "linewise") return "V-LINE";
    if (subMode === "blockwise") return "V-BLOCK";
    return "VISUAL";
  }
  return "NORMAL";
}

// Preserve CodeMirror undo/redo history across tab switches (cleaned when tab closes)
const editorHistoryCache = new Map<string, { doc: string; json: unknown }>();
// Track already-executed jumpNonce per tab so tab switches (Ctrl+Tab / click) never re-jump to stale jumpLine!
const consumedJumpNonces = new Map<string, number>();
// Track last focused CodeMirror EditorView so plugins (e.g. Offline Crypto & Codec) can read/replace selections
let lastFocusedEditorView: EditorView | null = null;

export function getActiveEditorSelection(): string {
  const view = lastFocusedEditorView;
  if (!view || !view.dom.isConnected) return "";
  const sel = view.state.selection.main;
  if (sel.empty) return "";
  return view.state.sliceDoc(sel.from, sel.to);
}

export function replaceActiveEditorSelection(nextText: string): boolean {
  const view = lastFocusedEditorView;
  if (!view || !view.dom.isConnected || view.state.readOnly) return false;
  const sel = view.state.selection.main;
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: nextText },
    selection: { anchor: sel.from, head: sel.from + nextText.length },
    scrollIntoView: true,
  });
  view.focus();
  return true;
}

export function clearEditorHistory(persistKey?: string): void {
  if (persistKey) {
    editorHistoryCache.delete(persistKey);
    consumedJumpNonces.delete(persistKey);
  }
}

export interface CodeEditorHandle {
  wrapSelection: (prefix: string, suffix: string, placeholder?: string) => void;
  insertBlock: (snippet: string) => void;
  prefixCurrentLine: (prefix: string) => void;
  focus: () => void;
}

interface CodeEditorProps {
  value: string;
  ext: string;
  theme: ThemeMode;
  filePath?: string;
  persistKey?: string;
  projectRoot?: string | null;
  jumpLine?: number;
  jumpNonce?: number;
  editorSettings?: EditorSettings;
  liveMarkdown?: boolean;
  isSecondary?: boolean;
  proseFontOverride?: string;
  readOnly?: boolean;
  largeFileMode?: boolean;
  reviewComments?: ReviewComment[];
  reviewVisible?: boolean;
  activeReviewCommentId?: string | null;
  onAddLineReview?: (info: { lineStart: number; lineEnd: number; quote: string }) => void;
  onSelectReviewComment?: (commentId: string) => void;
  pluginContextActions?: PluginContextMenuAction[];
  onLiveImageClick?: (src: string) => void;
  onChange: (next: string) => void;
  onSave?: () => void;
  onCloseTab?: () => void;
  onVimModeChange?: (mode: string) => void;
  onCursorChange?: (pos: {
    line: number;
    col: number;
    selectedChars?: number;
    selectedLines?: number;
    selectionCount?: number;
  }) => void;
  onNotify?: (msg: string) => void;
  onNavigateLocation?: (
    path: string,
    line: number,
    origin?: { path?: string; line: number }
  ) => void;
  onPasteImage?: (base64: string, ext: string) => Promise<string | null>;
}

function extractPlainTextFromClipboardHtml(html: string): string {
  if (!html || !html.trim()) return "";
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("style, script, meta, link").forEach((el) => el.remove());
    // Preserve explicit line breaks from rich chat / Electron / Codex HTML blocks
    doc.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    const blockSel = "p, div, pre, li, tr, h1, h2, h3, h4, h5, h6, blockquote";
    doc.querySelectorAll(blockSel).forEach((el) => {
      if (el.lastChild && el.lastChild.nodeType === Node.TEXT_NODE) {
        el.lastChild.textContent = (el.lastChild.textContent || "") + "\n";
      } else {
        el.appendChild(doc.createTextNode("\n"));
      }
    });
    const raw = (doc.body?.textContent || "")
      .replace(/\r\n/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(/\n{3,}/g, "\n\n");
    return raw.replace(/^\n+|\n+$/g, "");
  } catch {
    return "";
  }
}

async function readReliableClipboardText(): Promise<string> {
  try {
    const webTxt = await navigator.clipboard.readText();
    if (webTxt) return webTxt;
  } catch {
    // WebView2 / WKWebView may block navigator.clipboard.readText()
  }
  try {
    return (await readSystemClipboardText()) || "";
  } catch {
    return "";
  }
}

function insertPastedTextIntoView(view: EditorView, text: string): void {
  if (!text || view.state.readOnly) return;
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const { from, to } = view.state.selection.main;
  view.dispatch({
    changes: { from, to, insert: normalized },
    selection: { anchor: from + normalized.length },
    userEvent: "input.paste",
    scrollIntoView: true,
  });
}

const IS_MAC =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

function isJumpModifierEvent(e: {
  metaKey: boolean;
  ctrlKey: boolean;
  altKey?: boolean;
}): boolean {
  if (e.altKey) return false;
  return IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

const CODE_EXTS = new Set([
  "c", "h", "cc", "cpp", "cxx", "hpp", "hh", "hxx",
  "py", "rs", "ts", "tsx", "js", "jsx", "mjs", "cjs",
  "go", "java", "cs", "swift", "kt", "sh", "sql",
]);

const setHoverLinkEffect = StateEffect.define<{ from: number; to: number } | null>();
const setJumpFlashEffect = StateEffect.define<number | null>();

interface ReviewDecoPayload {
  comments: ReviewComment[];
  visible: boolean;
  activeId: string | null;
  isZh: boolean;
  onSelect?: (id: string) => void;
}

const setReviewDecoEffect = StateEffect.define<ReviewDecoPayload>();

const REVIEW_TAG_META: Record<
  ReviewComment["tag"],
  { zh: string; en: string; dot: string }
> = {
  question: { zh: "质疑", en: "Question", dot: "#ef4444" },
  issue: { zh: "问题", en: "Issue", dot: "#f97316" },
  suggestion: { zh: "建议", en: "Suggestion", dot: "#2563eb" },
  note: { zh: "批注", en: "Note", dot: "#10b981" },
};

class ReviewInlineBadgeWidget extends WidgetType {
  constructor(
    private readonly comment: ReviewComment,
    private readonly badgeNum: number,
    private readonly isActive: boolean,
    private readonly isZh: boolean,
    private readonly onSelect?: (id: string) => void
  ) {
    super();
  }
  eq(other: ReviewInlineBadgeWidget) {
    return (
      this.comment.id === other.comment.id &&
      this.comment.text === other.comment.text &&
      this.comment.tag === other.comment.tag &&
      this.comment.resolved === other.comment.resolved &&
      this.badgeNum === other.badgeNum &&
      this.isActive === other.isActive &&
      this.isZh === other.isZh
    );
  }
  toDOM() {
    const meta = REVIEW_TAG_META[this.comment.tag] || REVIEW_TAG_META.note;
    const span = document.createElement("span");
    span.className = `cm-review-pill cm-review-pill-${this.comment.tag}${
      this.comment.resolved ? " cm-review-pill-resolved" : ""
    }${this.isActive ? " cm-review-pill-active" : ""}`;
    span.title = this.comment.text || (this.isZh ? "点击查看或编辑批注" : "Click to inspect/edit");
    const dot = document.createElement("span");
    dot.className = "cm-review-pill-dot";
    dot.style.background = this.comment.resolved ? "#94a3b8" : meta.dot;
    const label = document.createElement("span");
    const preview = (this.comment.text || "").replace(/\s+/g, " ").trim();
    const shortText = preview.length > 34 ? `${preview.slice(0, 34)}…` : preview;
    const tagText = this.isZh ? meta.zh : meta.en;
    label.textContent = `#${this.badgeNum} ${tagText}${shortText ? ` · ${shortText}` : ""}`;
    span.appendChild(dot);
    span.appendChild(label);
    span.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onSelect?.(this.comment.id);
    });
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

function buildReviewDecorations(doc: EditorState["doc"], payload: ReviewDecoPayload): DecorationSet {
  if (!payload.visible || !payload.comments.length) return Decoration.none;
  const lineComments = payload.comments.filter(
    (c) => c.anchorType === "line" && typeof c.lineStart === "number" && c.lineStart >= 1
  );
  if (!lineComments.length) return Decoration.none;

  const ranges: ReturnType<Decoration["range"]>[] = [];
  const totalLines = doc.lines;
  const indexById = new Map<string, number>();
  payload.comments.forEach((c, idx) => indexById.set(c.id, idx + 1));

  for (const c of lineComments) {
    const start = Math.max(1, Math.min(c.lineStart!, totalLines));
    const end = Math.max(start, Math.min(c.lineEnd ?? start, totalLines));
    const isActive = c.id === payload.activeId;
    const cls = [
      "cm-review-line",
      `cm-review-tag-${c.tag}`,
      c.emphasize !== false ? "cm-review-bold" : "",
      c.resolved ? "cm-review-resolved" : "",
      isActive ? "cm-review-active" : "",
    ]
      .filter(Boolean)
      .join(" ");

    for (let ln = start; ln <= end; ln++) {
      const lineObj = doc.line(ln);
      ranges.push(Decoration.line({ class: cls }).range(lineObj.from));
    }

    const firstLine = doc.line(start);
    const num = indexById.get(c.id) ?? 1;
    ranges.push(
      Decoration.widget({
        widget: new ReviewInlineBadgeWidget(c, num, isActive, payload.isZh, payload.onSelect),
        side: 1,
      }).range(firstLine.to)
    );
  }
  return Decoration.set(ranges, true);
}

const reviewDecoField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setReviewDecoEffect)) {
        return buildReviewDecorations(tr.state.doc, e.value);
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const hoverLinkField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setHoverLinkEffect)) {
        if (!e.value || e.value.from >= e.value.to) return Decoration.none;
        return Decoration.set([
          Decoration.mark({ class: "cm-goto-link" }).range(e.value.from, e.value.to),
        ]);
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const jumpFlashField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(deco, tr) {
    for (const e of tr.effects) {
      if (e.is(setJumpFlashEffect)) {
        if (e.value === null || e.value < 0 || e.value > tr.state.doc.length) {
          return Decoration.none;
        }
        return Decoration.set([
          Decoration.line({ class: "cm-jump-flash" }).range(e.value),
        ]);
      }
    }
    return tr.docChanged ? deco.map(tr.changes) : deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// Curated Markdown fenced-code highlighter list (avoids bundling 100+ antique legacy modes)
const MD_CODE_LANGUAGES: LanguageDescription[] = [
  LanguageDescription.of({ name: "JavaScript", alias: ["js", "mjs", "cjs", "node"], support: javascript() }),
  LanguageDescription.of({ name: "TypeScript", alias: ["ts"], support: javascript({ typescript: true }) }),
  LanguageDescription.of({ name: "JSX", alias: ["jsx"], support: javascript({ jsx: true }) }),
  LanguageDescription.of({ name: "TSX", alias: ["tsx"], support: javascript({ typescript: true, jsx: true }) }),
  LanguageDescription.of({ name: "Rust", alias: ["rs"], support: rust() }),
  LanguageDescription.of({ name: "Python", alias: ["py", "python3"], support: python() }),
  LanguageDescription.of({ name: "C++", alias: ["cpp", "c++", "cc", "cxx", "c", "h", "hpp", "java", "go", "csharp", "cs"], support: cpp() }),
  LanguageDescription.of({ name: "SQL", alias: ["sql", "mysql", "postgres", "postgresql", "sqlite"], support: sql() }),
  LanguageDescription.of({ name: "JSON", alias: ["json", "jsonc", "json5"], support: json() }),
  LanguageDescription.of({ name: "HTML", alias: ["html", "htm"], support: html() }),
  LanguageDescription.of({ name: "CSS", alias: ["css", "scss", "less"], support: css() }),
  LanguageDescription.of({ name: "XML", alias: ["xml", "svg", "plist"], support: xml() }),
  LanguageDescription.of({ name: "YAML", alias: ["yaml", "yml"], support: yaml() }),
  LanguageDescription.of({ name: "Markdown", alias: ["md", "markdown"], support: markdown() }),
];

function getLanguageExtension(ext: string) {
  switch (ext.toLowerCase()) {
    case "md":
    case "markdown":
      return markdown({ codeLanguages: MD_CODE_LANGUAGES });
    case "ts":
      return javascript({ typescript: true });
    case "tsx":
      return javascript({ typescript: true, jsx: true });
    case "jsx":
      return javascript({ jsx: true });
    case "js":
    case "mjs":
    case "cjs":
      return javascript();
    case "rs":
      return rust();
    case "py":
      return python();
    case "json":
    case "jsonc":
      return json();
    case "html":
    case "htm":
      return html();
    case "css":
    case "scss":
      return css();
    case "c":
    case "h":
    case "cpp":
    case "cc":
    case "hpp":
      return cpp();
    case "sql":
      return sql();
    case "xml":
    case "svg":
      return xml();
    case "yml":
    case "yaml":
      return yaml();
    default:
      return [];
  }
}

interface SymbolContextAtPos {
  word: string;
  from: number;
  to: number;
  line: number;
  lineText: string;
  qualifier: string | null;
}

const NON_JUMP_KEYWORDS = new Set([
  "if", "elif", "else", "for", "while", "break", "continue", "return", "pass",
  "try", "except", "finally", "raise", "with", "as", "in", "is", "not", "and", "or",
  "def", "class", "lambda", "yield", "async", "await", "import", "from", "global", "nonlocal",
  "None", "True", "False", "true", "false", "null", "nullptr", "undefined",
  "int", "float", "double", "char", "void", "bool", "long", "short", "unsigned", "signed",
  "const", "static", "extern", "inline", "virtual", "override", "struct", "enum", "union",
  "auto", "let", "var", "mut", "pub", "fn", "function", "export", "default", "switch", "case",
  "self", "this", "cls", "super", "new", "delete", "sizeof", "typedef", "using", "namespace",
]);

function getSymbolContextAtPos(state: EditorState, pos: number): SymbolContextAtPos | null {
  const line = state.doc.lineAt(pos);
  const text = line.text;
  const col = pos - line.from;

  // Special VS Code case: hovering/clicking inside `#include "foo.h"`
  const incMatch = /#\s*include\s*["<]([^">]+)[">]/.exec(text);
  if (incMatch && incMatch[1]) {
    const incStart = text.indexOf(incMatch[1]);
    const incEnd = incStart + incMatch[1].length;
    if (col >= incStart - 1 && col <= incEnd + 1) {
      return {
        word: incMatch[1],
        from: line.from + incStart,
        to: line.from + incEnd,
        line: line.number,
        lineText: text,
        qualifier: null,
      };
    }
  }

  const isIdent = (ch: string) => /[A-Za-z0-9_]/.test(ch);
  let start = col;
  while (start > 0 && isIdent(text[start - 1])) start--;
  let end = col;
  while (end < text.length && isIdent(text[end])) end++;
  const word = text.slice(start, end);
  if (word.length < 2 || /^\d+$/.test(word) || NON_JUMP_KEYWORDS.has(word)) return null;

  // Extract qualifier before `.` / `->` / `::` (e.g., `fpga_ins.init` -> qualifier = `fpga_ins`)
  let qualifier: string | null = null;
  const before = text.slice(0, start).trimEnd();
  const qMatch = /([A-Za-z_]\w*)\s*(?:\.|->|::)$/.exec(before);
  if (qMatch) {
    qualifier = qMatch[1];
  }

  return {
    word,
    from: line.from + start,
    to: line.from + end,
    line: line.number,
    lineText: text,
    qualifier,
  };
}

const lightEditorTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--bg-surface)",
    color: "var(--text-primary)",
  },
  ".cm-gutters": {
    backgroundColor: "var(--bg-app)",
    color: "var(--text-muted)",
    borderRight: "1px solid var(--border-subtle)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "var(--bg-hover)",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(59, 130, 246, 0.05)",
  },
});

const darkEditorTheme = [
  oneDark,
  EditorView.theme(
    {
      "&": {
        backgroundColor: "var(--bg-surface)",
      },
      ".cm-gutters": {
        backgroundColor: "var(--bg-app)",
        borderRight: "1px solid var(--border-subtle)",
      },
      ".cm-activeLineGutter": {
        backgroundColor: "var(--bg-hover)",
      },
    },
    { dark: true }
  ),
];

export const CodeEditor = React.forwardRef<CodeEditorHandle, CodeEditorProps>(
  (
    {
      value,
      ext,
      theme,
      filePath,
      persistKey,
      projectRoot,
      jumpLine,
      jumpNonce,
      editorSettings = DEFAULT_EDITOR_SETTINGS,
      liveMarkdown = false,
      isSecondary = false,
      proseFontOverride,
      readOnly = false,
      largeFileMode = false,
      reviewComments,
      reviewVisible = true,
      activeReviewCommentId = null,
      onAddLineReview,
      onSelectReviewComment,
      pluginContextActions = [],
      onLiveImageClick,
      onChange,
      onSave,
      onCloseTab,
      onVimModeChange,
      onCursorChange,
      onNotify,
      onNavigateLocation,
      onPasteImage,
    },
    ref
  ) => {
    const { t, resolvedLang } = useI18n();
    const hostRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef<EditorView | null>(null);
    const isExternalSyncRef = useRef(false);
    const hoverRangeRef = useRef<{ from: number; to: number } | null>(null);
    const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);
    const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const popupRef = useRef<HTMLDivElement | null>(null);
    const langComp = useRef(new Compartment());
    const themeComp = useRef(new Compartment());
    const phrasesComp = useRef(new Compartment());
    const vimComp = useRef(new Compartment());
    const lineNumComp = useRef(new Compartment());
    const foldGutterComp = useRef(new Compartment());
    const wrapComp = useRef(new Compartment());
    const tabSizeComp = useRef(new Compartment());
    const liveMdComp = useRef(new Compartment());
    const liveFontComp = useRef(new Compartment());
    const readOnlyComp = useRef(new Compartment());
    const heavyAssistComp = useRef(new Compartment());
    const isLargeFile = largeFileMode || value.length > 5_000_000;
    const isLargeFileRef = useRef(isLargeFile);
    isLargeFileRef.current = isLargeFile;
    const onLiveImageClickRef = useRef(onLiveImageClick);
    onLiveImageClickRef.current = onLiveImageClick;
    const readOnlyRef = useRef(readOnly);
    readOnlyRef.current = readOnly;
    const editorSettingsRef = useRef(editorSettings);
    editorSettingsRef.current = editorSettings;
    const vimModeRef = useRef<string>("");
    const onAddLineReviewRef = useRef(onAddLineReview);
    onAddLineReviewRef.current = onAddLineReview;
    const onSelectReviewCommentRef = useRef(onSelectReviewComment);
    onSelectReviewCommentRef.current = onSelectReviewComment;
    const [reviewSelPill, setReviewSelPill] = useState<{
      x: number;
      y: number;
      lineStart: number;
      lineEnd: number;
      quote: string;
    } | null>(null);

    const onChangeRef = useRef(onChange);
    const onSaveRef = useRef(onSave);
    const onCloseTabRef = useRef(onCloseTab);
    const onVimModeChangeRef = useRef(onVimModeChange);
    const onCursorChangeRef = useRef(onCursorChange);
    const onNotifyRef = useRef(onNotify);
    const onPasteImageRef = useRef(onPasteImage);
    const onNavRef = useRef(onNavigateLocation);
    const filePathRef = useRef(filePath);
    const persistKeyRef = useRef(persistKey ?? (filePath ? `file:${filePath}` : undefined));
    const projectRootRef = useRef(projectRoot);
    const extRef = useRef(ext);

    onChangeRef.current = onChange;
    onSaveRef.current = onSave;
    onCloseTabRef.current = onCloseTab;
    onVimModeChangeRef.current = onVimModeChange;
    onCursorChangeRef.current = onCursorChange;
    onNotifyRef.current = onNotify;
    onPasteImageRef.current = onPasteImage;
    onNavRef.current = onNavigateLocation;
    filePathRef.current = filePath;
    persistKeyRef.current = persistKey ?? (filePath ? `file:${filePath}` : undefined);
    projectRootRef.current = projectRoot;
    extRef.current = ext;

    const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
    const [hoverPreview, setHoverPreview] = useState<{
      x: number;
      y: number;
      loc: SymbolLocation;
    } | null>(null);
    const [slashMenu, setSlashMenu] = useState<{
      x: number;
      y: number;
      from: number;
      to: number;
      query: string;
      selectedIdx: number;
    } | null>(null);
    const [selectionInsight, setSelectionInsight] = useState<SelectionInsight | null>(null);
    const [copiedField, setCopiedField] = useState<string | null>(null);
    const slashMenuRef = useRef(slashMenu);
    slashMenuRef.current = slashMenu;
    const liveMarkdownRef = useRef(liveMarkdown);
    liveMarkdownRef.current = liveMarkdown;

    const applySlashItem = useCallback((item: SlashCommandItem) => {
      const view = viewRef.current;
      const menu = slashMenuRef.current;
      if (!view || !menu) return;
      const cursorPos = menu.from + (item.cursorOffset ?? item.insert.length);
      view.dispatch({
        changes: { from: menu.from, to: menu.to, insert: item.insert },
        selection: { anchor: cursorPos },
        scrollIntoView: true,
      });
      setSlashMenu(null);
      view.focus();
    }, []);
    const applySlashItemRef = useRef(applySlashItem);
    applySlashItemRef.current = applySlashItem;

    useEffect(() => {
      if (!slashMenu) return;
      const close = () => setSlashMenu(null);
      window.addEventListener("mousedown", close);
      window.addEventListener("blur", close);
      return () => {
        window.removeEventListener("mousedown", close);
        window.removeEventListener("blur", close);
      };
    }, [slashMenu]);
    const [inspectCard, setInspectCard] = useState<{
      x: number;
      y: number;
      info: SymbolInspectInfo;
    } | null>(null);
    const [peekPanel, setPeekPanel] = useState<{
      x: number;
      y: number;
      title: string;
      originLine: number;
      locations: SymbolLocation[];
    } | null>(null);

    const isZh = resolvedLang.startsWith("zh");

    useImperativeHandle(ref, () => ({
      wrapSelection(prefix: string, suffix: string, placeholder = "文本") {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        const selected = view.state.sliceDoc(from, to) || placeholder;
        const insert = `${prefix}${selected}${suffix}`;
        view.dispatch({
          changes: { from, to, insert },
          selection: {
            anchor: from + prefix.length,
            head: from + prefix.length + selected.length,
          },
        });
        view.focus();
      },
      insertBlock(snippet: string) {
        const view = viewRef.current;
        if (!view) return;
        const { from, to } = view.state.selection.main;
        const line = view.state.doc.lineAt(from);
        const leading = line.text.trim().length > 0 ? "\n\n" : "";
        const insert = `${leading}${snippet}\n`;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + insert.length },
        });
        view.focus();
      },
      prefixCurrentLine(prefix: string) {
        const view = viewRef.current;
        if (!view) return;
        const { from } = view.state.selection.main;
        const line = view.state.doc.lineAt(from);
        view.dispatch({
          changes: { from: line.from, to: line.from, insert: prefix },
          selection: { anchor: from + prefix.length },
        });
        view.focus();
      },
      focus() {
        viewRef.current?.focus();
      },
    }));

    const buildPhrases = () =>
      EditorState.phrases.of({
        Find: t.cmFind,
        Replace: t.cmReplace,
        next: t.cmNext,
        previous: t.cmPrev,
        all: t.cmAll,
        "match case": t.cmMatchCase,
        regexp: t.cmRegexp,
        "by word": t.cmByWord,
        replace: t.cmReplace,
        "replace all": t.cmReplaceAll,
        close: t.cmClose,
      });

    const clearHoverUnderline = useCallback(() => {
      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      setHoverPreview(null);
      if (!hoverRangeRef.current) return;
      hoverRangeRef.current = null;
      const view = viewRef.current;
      if (view) {
        view.dispatch({ effects: setHoverLinkEffect.of(null) });
      }
    }, []);

    const updateHoverAtCoords = useCallback(
      (clientX: number, clientY: number) => {
        const view = viewRef.current;
        if (!view || !CODE_EXTS.has(extRef.current.toLowerCase())) {
          clearHoverUnderline();
          return;
        }
        const pos = view.posAtCoords({ x: clientX, y: clientY });
        if (pos === null) {
          clearHoverUnderline();
          return;
        }
        const ctx = getSymbolContextAtPos(view.state, pos);
        if (!ctx) {
          clearHoverUnderline();
          return;
        }
        const prev = hoverRangeRef.current;
        if (prev && prev.from === ctx.from && prev.to === ctx.to) {
          return;
        }
        hoverRangeRef.current = { from: ctx.from, to: ctx.to };
        view.dispatch({
          effects: setHoverLinkEffect.of({ from: ctx.from, to: ctx.to }),
        });

        // VS Code-style quick hover definition preview (debounced 110ms)
        if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
        setHoverPreview(null);
        const snapFrom = ctx.from;
        const snapTo = ctx.to;
        hoverTimerRef.current = setTimeout(async () => {
          try {
            const locs = await findSymbolDefinitions({
              symbol: ctx.word,
              currentFile: filePathRef.current,
              currentContent: view.state.doc.toString(),
              cursorLine: ctx.line,
              rootDir: projectRootRef.current,
              qualifier: ctx.qualifier,
              lineText: ctx.lineText,
            });
            if (
              !hoverRangeRef.current ||
              hoverRangeRef.current.from !== snapFrom ||
              hoverRangeRef.current.to !== snapTo
            ) {
              return;
            }
            const best =
              locs.find(
                (l) => !(l.path === filePathRef.current && l.lineNumber === ctx.line)
              ) ?? locs[0];
            if (best) {
              setHoverPreview({
                x: Math.min(Math.max(16, clientX - 12), window.innerWidth - 380),
                y: Math.max(48, clientY - 54),
                loc: best,
              });
            }
          } catch {
            // ignore
          }
        }, 110);
      },
      [clearHoverUnderline]
    );

    const triggerFindReferences = useCallback(
      async (explicitPos?: number, screenX?: number, screenY?: number) => {
        const view = viewRef.current;
        if (!view) return;
        const pos = explicitPos ?? view.state.selection.main.head;
        const ctx = getSymbolContextAtPos(view.state, pos);
        if (!ctx) return;

        const coords = view.coordsAtPos(pos);
        const px = screenX ?? coords?.left ?? 300;
        const py = (screenY ?? coords?.bottom ?? 200) + 6;

        try {
          const refs = await findSymbolReferences({
            symbol: ctx.word,
            currentFile: filePathRef.current,
            currentContent: view.state.doc.toString(),
            rootDir: projectRootRef.current,
          });
          if (refs.length === 0) {
            onNotifyRef.current?.(
              isZh
                ? `未找到「${ctx.word}」的引用`
                : `No references found for "${ctx.word}"`
            );
            return;
          }
          setInspectCard(null);
          setPeekPanel({
            x: Math.min(px, window.innerWidth - 430),
            y: Math.min(py, window.innerHeight - 280),
            title: isZh
              ? `「${ctx.word}」的所有引用 (${refs.length})`
              : `References to "${ctx.word}" (${refs.length})`,
            originLine: ctx.line,
            locations: refs,
          });
        } catch {
          // ignore
        }
      },
      [isZh]
    );

    const triggerGoToDefinition = useCallback(
      async (explicitPos?: number, screenX?: number, screenY?: number) => {
        const view = viewRef.current;
        if (!view) return;
        const pos = explicitPos ?? view.state.selection.main.head;
        const ctx = getSymbolContextAtPos(view.state, pos);
        if (!ctx) return;

        const coords = view.coordsAtPos(pos);
        const px = screenX ?? coords?.left ?? 300;
        const py = (screenY ?? coords?.bottom ?? 200) + 6;

        try {
          const locs = await findSymbolDefinitions({
            symbol: ctx.word,
            currentFile: filePathRef.current,
            currentContent: view.state.doc.toString(),
            cursorLine: ctx.line,
            rootDir: projectRootRef.current,
            qualifier: ctx.qualifier,
            lineText: ctx.lineText,
          });

          if (locs.length === 0) {
            onNotifyRef.current?.(
              isZh
                ? `未在当前目录中找到「${ctx.word}」的本地定义（可能是标准库或外部依赖）`
                : `No local definition found for "${ctx.word}"`
            );
            return;
          }

          const others = locs.filter(
            (l) => !(l.path === filePathRef.current && l.lineNumber === ctx.line)
          );

          // VS Code behavior: Cmd+Clicking directly ON the definition itself shows all its references!
          if (others.length === 0) {
            await triggerFindReferences(pos, px, py);
            return;
          }

          const origin = { path: filePathRef.current, line: ctx.line };
          // VS Code behavior: if #1 candidate has a strictly higher priority score than #2, jump directly!
          const clearWinner =
            others.length === 1 || others[0].priority < others[1].priority;

          if (clearWinner) {
            setInspectCard(null);
            setPeekPanel(null);
            onNavRef.current?.(others[0].path, others[0].lineNumber, origin);
          } else {
            // Only open Peek Picker when top candidates are genuinely tied
            const topPrio = others[0].priority;
            const tiedAndNear = others.filter((l) => l.priority <= topPrio + 3);
            setInspectCard(null);
            setPeekPanel({
              x: Math.min(px, window.innerWidth - 430),
              y: Math.min(py, window.innerHeight - 280),
              title: isZh
                ? `「${ctx.word}」的声明与定义 (${tiedAndNear.length})`
                : `Definitions for "${ctx.word}" (${tiedAndNear.length})`,
              originLine: ctx.line,
              locations: tiedAndNear,
            });
          }
        } catch {
          // ignore
        }
      },
      [isZh, triggerFindReferences]
    );

    const triggerInspectVariable = useCallback(
      async (explicitPos?: number, screenX?: number, screenY?: number) => {
        const view = viewRef.current;
        if (!view) return;
        if (!CODE_EXTS.has(extRef.current.toLowerCase())) return;
        const pos = explicitPos ?? view.state.selection.main.head;
        const ctx = getSymbolContextAtPos(view.state, pos);
        if (!ctx) return;

        const coords = view.coordsAtPos(pos);
        const px = screenX ?? coords?.left ?? 260;
        const py = (screenY ?? coords?.top ?? 180) - 8;

        try {
          const info = await inspectSymbolInfo({
            symbol: ctx.word,
            currentFile: filePathRef.current,
            currentContent: view.state.doc.toString(),
            cursorLine: ctx.line,
            rootDir: projectRootRef.current,
          });
          if (info) {
            setPeekPanel(null);
            setInspectCard({
              x: Math.min(Math.max(16, px), window.innerWidth - 360),
              y: Math.max(54, py),
              info,
            });
          }
        } catch {
          // ignore
        }
      },
      []
    );

    const triggerGoToDefRef = useRef(triggerGoToDefinition);
    const triggerFindRefsRef = useRef(triggerFindReferences);
    const triggerInspectRef = useRef(triggerInspectVariable);
    triggerGoToDefRef.current = triggerGoToDefinition;
    triggerFindRefsRef.current = triggerFindReferences;
    triggerInspectRef.current = triggerInspectVariable;

    // VS Code feel: pressing Cmd/Ctrl while already hovering over a symbol IMMEDIATELY underlines it!
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if ((IS_MAC && e.key === "Meta") || (!IS_MAC && e.key === "Control")) {
          const pt = lastMousePosRef.current;
          if (pt) {
            updateHoverAtCoords(pt.x, pt.y);
          }
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.key === "Meta" || e.key === "Control") {
          clearHoverUnderline();
        }
      };
      const onBlur = () => {
        lastMousePosRef.current = null;
        clearHoverUnderline();
      };
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      };
    }, [updateHoverAtCoords, clearHoverUnderline]);

    // Dismiss popups on outside click / Escape
    useEffect(() => {
      if (!ctxMenu && !inspectCard && !peekPanel) return;
      const onDown = (e: MouseEvent) => {
        const target = e.target as Node;
        if (ctxMenu && menuRef.current && !menuRef.current.contains(target)) {
          setCtxMenu(null);
        }
        if ((inspectCard || peekPanel) && popupRef.current && !popupRef.current.contains(target)) {
          setInspectCard(null);
          setPeekPanel(null);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setCtxMenu(null);
          setInspectCard(null);
          setPeekPanel(null);
        }
      };
      window.addEventListener("mousedown", onDown, true);
      window.addEventListener("keydown", onKey);
      return () => {
        window.removeEventListener("mousedown", onDown, true);
        window.removeEventListener("keydown", onKey);
      };
    }, [ctxMenu, inspectCard, peekPanel]);

    useEffect(() => {
      if (!hostRef.current) return;

      const customKeymap = keymap.of([
        {
          key: "Mod-s",
          run: () => {
            onSaveRef.current?.();
            return true;
          },
        },
        {
          key: "F12",
          run: () => {
            triggerGoToDefRef.current();
            return true;
          },
        },
        {
          key: "Shift-F12",
          run: () => {
            triggerFindRefsRef.current();
            return true;
          },
        },
      ]);

      let lastDomPasteTs = 0;

      const interactionHandlers = EditorView.domEventHandlers({
        dblclick(event, view) {
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos !== null) {
            triggerInspectRef.current(pos, event.clientX, event.clientY);
          }
          return false;
        },
        keydown(event, view) {
          // Markdown `/` slash quick-insert menu keyboard navigation
          const activeSlash = slashMenuRef.current;
          if (activeSlash) {
            const items = filterSlashItems(activeSlash.query);
            if (event.key === "ArrowDown" && items.length > 0) {
              event.preventDefault();
              setSlashMenu((prev) =>
                prev
                  ? { ...prev, selectedIdx: (prev.selectedIdx + 1) % items.length }
                  : null
              );
              return true;
            }
            if (event.key === "ArrowUp" && items.length > 0) {
              event.preventDefault();
              setSlashMenu((prev) =>
                prev
                  ? {
                      ...prev,
                      selectedIdx: (prev.selectedIdx - 1 + items.length) % items.length,
                    }
                  : null
              );
              return true;
            }
            if ((event.key === "Enter" || event.key === "Tab") && items.length > 0) {
              event.preventDefault();
              const chosen = items[Math.min(activeSlash.selectedIdx, items.length - 1)];
              if (chosen) applySlashItemRef.current(chosen);
              return true;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setSlashMenu(null);
              return true;
            }
          }

          // Safety net: on Windows WebView2 / macOS WKWebView, rich/Electron clipboards (e.g. Codex)
          // can sometimes cause Ctrl+V / Cmd+V to not fire a DOM paste event at all.
          const isPasteKey =
            (IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
            !event.altKey &&
            !event.shiftKey &&
            event.key.toLowerCase() === "v";
          if (isPasteKey && !view.state.readOnly) {
            const triggerTs = Date.now();
            setTimeout(async () => {
              if (lastDomPasteTs >= triggerTs) return;
              // Skip fallback if Vim mode is active in non-insert mode (handled by Vim visual block Ctrl+v)
              if (editorSettingsRef.current.vimMode && vimModeRef.current && vimModeRef.current !== "INSERT") {
                return;
              }
              const txt = await readReliableClipboardText();
              if (txt && lastDomPasteTs < triggerTs && viewRef.current === view) {
                insertPastedTextIntoView(view, txt);
              }
            }, 60);
          }
          return false;
        },
        paste(event, view) {
          lastDomPasteTs = Date.now();
          if (view.state.readOnly) return false;
          const data = event.clipboardData;
          if (!data) return false;

          const plain =
            data.getData("text/plain") ||
            data.getData("Text") ||
            data.getData("text/uri-list") ||
            "";

          // Only intercept image paste into Markdown when clipboard does NOT carry real text
          // (prevents rich chat / Electron copies containing small inline icons from swallowing text!)
          if (onPasteImageRef.current && !plain.trim()) {
            const items = data.items;
            if (items) {
              for (const item of items) {
                if (item.type.startsWith("image/")) {
                  event.preventDefault();
                  const blob = item.getAsFile();
                  if (!blob) return true;
                  const imgExt = item.type.split("/")[1] || "png";
                  const reader = new FileReader();
                  reader.onload = async () => {
                    const result = reader.result;
                    if (typeof result === "string") {
                      const relPath = await onPasteImageRef.current?.(result, imgExt);
                      if (relPath) {
                        const pos = view.state.selection.main.head;
                        const insert = `![](${relPath})`;
                        view.dispatch({
                          changes: { from: pos, to: pos, insert },
                          selection: { anchor: pos + insert.length },
                        });
                      }
                    }
                  };
                  reader.readAsDataURL(blob);
                  return true;
                }
              }
            }
          }

          // If clipboardData.getData("text/plain") is non-empty, let CodeMirror handle standard paste cleanly
          if (plain) return false;

          // Fallback chain for rich/Electron/Codex clipboards where WebView returns empty text/plain:
          // 1) text/markdown -> 2) text/html stripped to clean text -> 3) navigator.clipboard / OS native clipboard!
          event.preventDefault();
          const mdText = data.getData("text/markdown");
          if (mdText) {
            insertPastedTextIntoView(view, mdText);
            return true;
          }
          const htmlText = extractPlainTextFromClipboardHtml(data.getData("text/html"));
          if (htmlText) {
            insertPastedTextIntoView(view, htmlText);
            return true;
          }
          readReliableClipboardText().then((fallbackTxt) => {
            if (fallbackTxt && viewRef.current === view) {
              insertPastedTextIntoView(view, fallbackTxt);
            }
          });
          return true;
        },
      });

      const useRelNums =
        editorSettings.vimMode && editorSettings.vimRelativeNumbers;

      const extensions = [
          vimComp.current.of(
            editorSettings.vimMode && loadedVimModule ? loadedVimModule.vim({ status: true }) : []
          ),
          lineNumComp.current.of(
            useRelNums
              ? hybridRelativeLineNumbers()
              : liveMarkdown
              ? []
              : lineNumbers()
          ),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          history(),
          foldGutterComp.current.of(liveMarkdown || isLargeFile ? [] : foldGutter()),
          EditorState.allowMultipleSelections.of(true),
          EditorView.clickAddsSelectionRange.of((event) => event.altKey),
          drawSelection(),
          rectangularSelection(),
          crosshairCursor(),
          indentOnInput(),
          heavyAssistComp.current.of(
            isLargeFile
              ? []
              : [
                  bracketMatching(),
                  closeBrackets(),
                  autocompletion(),
                  highlightSelectionMatches(),
                ]
          ),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          wrapComp.current.of(
            liveMarkdown || editorSettings.wordWrap ? EditorView.lineWrapping : []
          ),
          tabSizeComp.current.of([
            EditorState.tabSize.of(editorSettings.tabSize),
            indentUnit.of(" ".repeat(editorSettings.tabSize)),
          ]),
          liveMdComp.current.of(
            liveMarkdown
              ? createMarkdownLiveExtension({
                  filePath,
                  isZh,
                  isDark: theme === "dark",
                  onImageClick: (src) => onLiveImageClickRef.current?.(src),
                  onOpenExternalUrl: (url) => {
                    openPathExternally(url).catch(() => {});
                  },
                })
              : []
          ),
          liveFontComp.current.of(
            proseFontOverride
              ? EditorView.theme({ ".cm-scroller": { fontFamily: proseFontOverride } })
              : []
          ),
          readOnlyComp.current.of(
            readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []
          ),
          hoverLinkField,
          jumpFlashField,
          reviewDecoField,
          customKeymap,
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            indentWithTab,
          ]),
          langComp.current.of(isLargeFile ? [] : getLanguageExtension(ext)),
          themeComp.current.of(theme === "dark" ? darkEditorTheme : lightEditorTheme),
          phrasesComp.current.of(buildPhrases()),
          interactionHandlers,
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !isExternalSyncRef.current) {
              setInspectCard(null);
              onChangeRef.current(update.state.doc.toString());
            }
            if (update.focusChanged && update.view.hasFocus) {
              lastFocusedEditorView = update.view;
            }
            if (update.selectionSet || update.docChanged) {
              if (update.view.hasFocus || !lastFocusedEditorView || !lastFocusedEditorView.dom.isConnected) {
                lastFocusedEditorView = update.view;
              }
              const selState = update.state.selection;
              const mainSel = selState.main;
              const head = mainSel.head;
              const ln = update.state.doc.lineAt(head);
              const col = head - ln.from + 1;

              let selectedChars = 0;
              let selectedLines = 0;
              for (const r of selState.ranges) {
                if (!r.empty) {
                  selectedChars += r.to - r.from;
                  const l1 = update.state.doc.lineAt(r.from).number;
                  const l2 = update.state.doc.lineAt(r.to).number;
                  selectedLines += l2 - l1 + 1;
                }
              }

              onCursorChangeRef.current?.({
                line: ln.number,
                col,
                selectedChars,
                selectedLines,
                selectionCount: selState.ranges.length,
              });

              // Non-intrusive Selection Inspector (Math Calculator + Base Converter + Unix Timestamp)
              if (
                !isExternalSyncRef.current &&
                selState.ranges.length === 1 &&
                !mainSel.empty &&
                mainSel.to - mainSel.from <= 160
              ) {
                const selText = update.state.sliceDoc(mainSel.from, mainSel.to);
                setSelectionInsight(inspectSelectionText(selText));
              } else {
                setSelectionInsight(null);
              }

              // Markdown `/` slash quick-insert menu trigger
              const isMdDoc =
                liveMarkdownRef.current ||
                extRef.current === "md" ||
                extRef.current === "markdown" ||
                extRef.current === "mdx";
              if (
                isMdDoc &&
                !update.state.readOnly &&
                !isExternalSyncRef.current &&
                update.state.selection.ranges.length === 1 &&
                update.state.selection.main.empty
              ) {
                const match = matchSlashTrigger(ln.text, head - ln.from);
                if (match && (update.docChanged || slashMenuRef.current)) {
                  const items = filterSlashItems(match.query);
                  if (items.length > 0) {
                    const coords = update.view.coordsAtPos(head);
                    if (coords) {
                      const menuW = 248;
                      const menuH = Math.min(280, items.length * 36 + 34);
                      const x = Math.min(Math.max(12, coords.left), window.innerWidth - menuW - 12);
                      const y =
                        coords.bottom + 6 + menuH > window.innerHeight
                          ? Math.max(12, coords.top - menuH - 6)
                          : coords.bottom + 6;
                      setSlashMenu((prev) => ({
                        x,
                        y,
                        from: ln.from + match.slashOffsetInLine,
                        to: head,
                        query: match.query,
                        selectedIdx:
                          prev && prev.query === match.query
                            ? Math.min(prev.selectedIdx, items.length - 1)
                            : 0,
                      }));
                    }
                  } else if (slashMenuRef.current) {
                    setSlashMenu(null);
                  }
                } else if (slashMenuRef.current) {
                  setSlashMenu(null);
                }
              } else if (slashMenuRef.current) {
                setSlashMenu(null);
              }
              if (posRestored && persistKeyRef.current) {
                const patch: { cursorLine: number; cursorCol: number; scrollTop?: number } = {
                  cursorLine: ln.number,
                  cursorCol: col,
                };
                if (update.view.scrollDOM.isConnected) {
                  lastLiveScrollTop = update.view.scrollDOM.scrollTop;
                  patch.scrollTop = lastLiveScrollTop;
                }
                saveViewPosition(persistKeyRef.current, patch);
              }
              // In Review Mode (readOnly), show a crisp quick-comment pill when user selects text
              if (readOnlyRef.current && onAddLineReviewRef.current) {
                const sel = update.state.selection.main;
                if (!sel.empty) {
                  const startLn = update.state.doc.lineAt(sel.from);
                  const endLn = update.state.doc.lineAt(Math.max(sel.from, sel.to - 1));
                  const coords = update.view.coordsAtPos(sel.from);
                  if (coords) {
                    const quoteLines: string[] = [];
                    for (let i = startLn.number; i <= Math.min(endLn.number, startLn.number + 4); i++) {
                      quoteLines.push(update.state.doc.line(i).text);
                    }
                    setReviewSelPill({
                      x: Math.min(window.innerWidth - 210, Math.max(12, coords.left)),
                      y: Math.max(48, coords.top - 36),
                      lineStart: startLn.number,
                      lineEnd: endLn.number,
                      quote: quoteLines.join("\n").trim().slice(0, 320),
                    });
                  }
                } else {
                  setReviewSelPill(null);
                }
              } else {
                setReviewSelPill(null);
              }
            }
          }),
        ];

      const cachedHistoryKey = persistKeyRef.current;
      const cachedState = cachedHistoryKey ? editorHistoryCache.get(cachedHistoryKey) : undefined;
      let state: EditorState;
      if (cachedState && cachedState.doc === value) {
        try {
          state = EditorState.fromJSON(
            cachedState.json,
            { extensions },
            { history: historyField }
          );
        } catch {
          state = EditorState.create({ doc: value, extensions });
        }
      } else {
        state = EditorState.create({ doc: value, extensions });
      }

      let posRestored = false;
      let lastLiveScrollTop = 0;
      const view = new EditorView({ state, parent: hostRef.current });
      viewRef.current = view;
      vimActionRegistry.set(view, {
        onSave: () => onSaveRef.current?.(),
        onCloseTab: () => onCloseTabRef.current?.(),
      });

      // Restore saved cursor & exact scroll offset (unless a fresh, unconsumed jumpLine was requested)
      let restoreTimer1: ReturnType<typeof setTimeout> | null = null;
      let restoreTimer2: ReturnType<typeof setTimeout> | null = null;
      let userInteracted = false;
      const initialKey = persistKeyRef.current;
      const hasFreshJump = Boolean(
        jumpLine &&
          jumpLine >= 1 &&
          jumpNonce !== undefined &&
          (!initialKey || consumedJumpNonces.get(initialKey) !== jumpNonce)
      );
      const savedPos = !hasFreshJump && initialKey ? getViewPosition(initialKey) : null;
      const scrollerEl = view.scrollDOM;

      const cancelRestore = () => {
        userInteracted = true;
        posRestored = true;
        if (restoreTimer1) {
          clearTimeout(restoreTimer1);
          restoreTimer1 = null;
        }
        if (restoreTimer2) {
          clearTimeout(restoreTimer2);
          restoreTimer2 = null;
        }
      };

      if (savedPos) {
        if (typeof savedPos.cursorLine === "number" && savedPos.cursorLine >= 1) {
          const lineNum = Math.min(savedPos.cursorLine, view.state.doc.lines);
          const lineInfo = view.state.doc.line(lineNum);
          const colOffset = Math.max(0, (savedPos.cursorCol ?? 1) - 1);
          const anchor = Math.min(lineInfo.from + colOffset, lineInfo.to);
          view.dispatch({ selection: { anchor } });
          onCursorChangeRef.current?.({
            line: lineNum,
            col: anchor - lineInfo.from + 1,
          });
        }
        const targetScroll =
          typeof savedPos.scrollTop === "number" && savedPos.scrollTop > 0
            ? savedPos.scrollTop
            : null;
        if (targetScroll !== null) {
          lastLiveScrollTop = targetScroll;
          const applyScroll = () => {
            if (userInteracted) return;
            scrollerEl.scrollTop = targetScroll;
          };
          view.requestMeasure({
            read() {},
            write() {
              applyScroll();
            },
          });
          requestAnimationFrame(() => {
            applyScroll();
            requestAnimationFrame(() => {
              applyScroll();
            });
          });
          restoreTimer1 = setTimeout(() => {
            applyScroll();
          }, 70);
          restoreTimer2 = setTimeout(() => {
            applyScroll();
            posRestored = true;
          }, 170);
        } else {
          posRestored = true;
        }
      } else {
        posRestored = true;
      }

      const onScrollPos = () => {
        if (!posRestored || !persistKeyRef.current || !scrollerEl.isConnected) return;
        lastLiveScrollTop = scrollerEl.scrollTop;
        saveViewPosition(persistKeyRef.current, {
          scrollTop: lastLiveScrollTop,
        });
      };
      scrollerEl.addEventListener("scroll", onScrollPos, { passive: true });
      scrollerEl.addEventListener("wheel", cancelRestore, { passive: true });
      scrollerEl.addEventListener("pointerdown", cancelRestore, { passive: true });

      // Capture-phase DOM handlers so Cmd+Click (macOS) / Ctrl+Click (Win/Linux) ALWAYS beats
      // CodeMirror's built-in multi-cursor click handler and Vim mouse handlers!
      const contentEl = view.contentDOM;
      const onCaptureMouseDown = (e: MouseEvent) => {
        if (
          isJumpModifierEvent(e) &&
          e.button === 0 &&
          CODE_EXTS.has(extRef.current.toLowerCase())
        ) {
          const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
          if (pos !== null) {
            e.preventDefault();
            e.stopPropagation();
            clearHoverUnderline();
            triggerGoToDefRef.current(pos, e.clientX, e.clientY);
          }
        }
      };
      const onMouseMove = (e: MouseEvent) => {
        lastMousePosRef.current = { x: e.clientX, y: e.clientY };
        if (isJumpModifierEvent(e)) {
          updateHoverAtCoords(e.clientX, e.clientY);
        } else if (hoverRangeRef.current) {
          clearHoverUnderline();
        }
      };
      const onMouseLeave = () => {
        lastMousePosRef.current = null;
        clearHoverUnderline();
      };

      const onBeforeInput = (e: InputEvent) => {
        if (e.inputType === "historyUndo") {
          e.preventDefault();
          undo(view);
        } else if (e.inputType === "historyRedo") {
          e.preventDefault();
          redo(view);
        }
      };

      const handleExternalUndo = () => {
        if (readOnlyRef.current) return;
        const activeInside = hostRef.current?.contains(document.activeElement);
        if (!activeInside && isSecondary) return;
        undo(view);
        view.focus();
      };
      const handleExternalRedo = () => {
        if (readOnlyRef.current) return;
        const activeInside = hostRef.current?.contains(document.activeElement);
        if (!activeInside && isSecondary) return;
        redo(view);
        view.focus();
      };
      const handleReviewCurrentLine = () => {
        if (!readOnlyRef.current || !onAddLineReviewRef.current || isSecondary) return;
        const sel = view.state.selection.main;
        const startLn = view.state.doc.lineAt(sel.from);
        const endLn = sel.empty
          ? startLn
          : view.state.doc.lineAt(Math.max(sel.from, sel.to - 1));
        const quoteLines: string[] = [];
        for (let i = startLn.number; i <= Math.min(endLn.number, startLn.number + 4); i++) {
          quoteLines.push(view.state.doc.line(i).text);
        }
        onAddLineReviewRef.current({
          lineStart: startLn.number,
          lineEnd: endLn.number,
          quote: quoteLines.join("\n").trim().slice(0, 320),
        });
        setReviewSelPill(null);
      };

      contentEl.addEventListener("mousedown", onCaptureMouseDown, true);
      contentEl.addEventListener("mousemove", onMouseMove);
      contentEl.addEventListener("mouseleave", onMouseLeave);
      contentEl.addEventListener("beforeinput", onBeforeInput as EventListener);
      window.addEventListener("np-editor-undo", handleExternalUndo);
      window.addEventListener("np-editor-redo", handleExternalRedo);
      window.addEventListener("np-review-add-current-line", handleReviewCurrentLine);

      return () => {
        if (restoreTimer1) clearTimeout(restoreTimer1);
        if (restoreTimer2) clearTimeout(restoreTimer2);
        if (persistKeyRef.current) {
          try {
            editorHistoryCache.set(persistKeyRef.current, {
              doc: view.state.doc.toString(),
              json: view.state.toJSON({ history: historyField }),
            });
          } catch {
            // ignore serialization failure
          }
        }
        if (posRestored && persistKeyRef.current) {
          const head = view.state.selection.main.head;
          const ln = view.state.doc.lineAt(head);
          // React 19 detaches the old DOM subtree before running passive useEffect cleanups,
          // causing scrollerEl.scrollTop to read as 0 when !scrollerEl.isConnected.
          // Always preserve lastLiveScrollTop instead of overwriting with detached 0.
          const finalScrollTop = scrollerEl.isConnected
            ? scrollerEl.scrollTop
            : lastLiveScrollTop;
          saveViewPosition(persistKeyRef.current, {
            cursorLine: ln.number,
            cursorCol: head - ln.from + 1,
            scrollTop: finalScrollTop,
          });
        }
        scrollerEl.removeEventListener("scroll", onScrollPos);
        scrollerEl.removeEventListener("wheel", cancelRestore);
        scrollerEl.removeEventListener("pointerdown", cancelRestore);
        contentEl.removeEventListener("mousedown", onCaptureMouseDown, true);
        contentEl.removeEventListener("mousemove", onMouseMove);
        contentEl.removeEventListener("mouseleave", onMouseLeave);
        contentEl.removeEventListener("beforeinput", onBeforeInput as EventListener);
        window.removeEventListener("np-editor-undo", handleExternalUndo);
        window.removeEventListener("np-editor-redo", handleExternalRedo);
        window.removeEventListener("np-review-add-current-line", handleReviewCurrentLine);
        if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        vimActionRegistry.delete(view);
        view.destroy();
        viewRef.current = null;
      };
    }, []);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const cur = view.state.doc.toString();
      if (cur !== value) {
        // Compute minimal prefix/suffix diff so same-document split-screen editing preserves
        // the sibling pane's exact cursor, selection & scroll position without stealing focus!
        let start = 0;
        const minLen = Math.min(cur.length, value.length);
        while (start < minLen && cur.charCodeAt(start) === value.charCodeAt(start)) {
          start++;
        }
        let endCur = cur.length;
        let endVal = value.length;
        while (
          endCur > start &&
          endVal > start &&
          cur.charCodeAt(endCur - 1) === value.charCodeAt(endVal - 1)
        ) {
          endCur--;
          endVal--;
        }
        isExternalSyncRef.current = true;
        try {
          view.dispatch({
            changes: { from: start, to: endCur, insert: value.slice(start, endVal) },
          });
        } finally {
          isExternalSyncRef.current = false;
        }
      }
    }, [value]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: [
          langComp.current.reconfigure(isLargeFile ? [] : getLanguageExtension(ext)),
          heavyAssistComp.current.reconfigure(
            isLargeFile
              ? []
              : [
                  bracketMatching(),
                  closeBrackets(),
                  autocompletion(),
                  highlightSelectionMatches(),
                ]
          ),
        ],
      });
    }, [ext, isLargeFile]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: themeComp.current.reconfigure(
          theme === "dark" ? darkEditorTheme : lightEditorTheme
        ),
      });
    }, [theme]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: phrasesComp.current.reconfigure(buildPhrases()),
      });
    }, [resolvedLang]);

    // Dynamically lock/unlock CodeMirror readOnly state in Review Mode
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: readOnlyComp.current.reconfigure(
          readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []
        ),
      });
      if (!readOnly) setReviewSelPill(null);
    }, [readOnly]);

    // Dynamically render non-destructive review line bolding/highlights & end-of-line comment pills
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: setReviewDecoEffect.of({
          comments: reviewComments ?? [],
          visible: reviewVisible,
          activeId: activeReviewCommentId ?? null,
          isZh,
          onSelect: (id) => onSelectReviewCommentRef.current?.(id),
        }),
      });
    }, [reviewComments, reviewVisible, activeReviewCommentId, isZh, value]);

    // Dynamically toggle Vim mode (lazy-loaded via Vim plugin), jk->Esc mapping, relative line numbers, wrap & tab size
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      let cancelled = false;
      let detachModeListener: (() => void) | null = null;
      const useRelNums =
        editorSettings.vimMode && editorSettings.vimRelativeNumbers;

      view.dispatch({
        effects: [
          lineNumComp.current.reconfigure(
            useRelNums
              ? hybridRelativeLineNumbers()
              : liveMarkdown
              ? []
              : lineNumbers()
          ),
          foldGutterComp.current.reconfigure(liveMarkdown || isLargeFile ? [] : foldGutter()),
          wrapComp.current.reconfigure(
            liveMarkdown || editorSettings.wordWrap ? EditorView.lineWrapping : []
          ),
          tabSizeComp.current.reconfigure([
            EditorState.tabSize.of(editorSettings.tabSize),
            indentUnit.of(" ".repeat(editorSettings.tabSize)),
          ]),
        ],
      });

      if (!editorSettings.vimMode) {
        view.dispatch({ effects: vimComp.current.reconfigure([]) });
        if (vimJkCurrentlyMapped && loadedVimModule) {
          try {
            loadedVimModule.Vim.unmap("jk", "insert");
          } catch {
            // ignore
          }
          vimJkCurrentlyMapped = false;
        }
        vimModeRef.current = "";
        onVimModeChangeRef.current?.("");
        return;
      }

      loadVimModule()
        .then((mod) => {
          if (cancelled || viewRef.current !== view) return;
          ensureVimExCommands(mod.Vim);
          view.dispatch({
            effects: vimComp.current.reconfigure(mod.vim({ status: true })),
          });

          if (editorSettings.vimJkEscape) {
            if (!vimJkCurrentlyMapped) {
              mod.Vim.map("jk", "<Esc>", "insert");
              vimJkCurrentlyMapped = true;
            }
          } else if (vimJkCurrentlyMapped) {
            try {
              mod.Vim.unmap("jk", "insert");
            } catch {
              // ignore
            }
            vimJkCurrentlyMapped = false;
          }

          const cm = mod.getCM(view);
          if (!cm) {
            vimModeRef.current = "NORMAL";
            onVimModeChangeRef.current?.("NORMAL");
            return;
          }

          const handleModeChange = (e: { mode?: string; subMode?: string }) => {
            const label = formatVimMode(e?.mode, e?.subMode);
            vimModeRef.current = label;
            onVimModeChangeRef.current?.(label);
          };
          const initLabel = formatVimMode(
            cm.state?.vim?.insertMode
              ? "insert"
              : cm.state?.vim?.visualMode
              ? "visual"
              : "normal",
            cm.state?.vim?.visualLine
              ? "linewise"
              : cm.state?.vim?.visualBlock
              ? "blockwise"
              : undefined
          );
          vimModeRef.current = initLabel;
          onVimModeChangeRef.current?.(initLabel);
          cm.on("vim-mode-change", handleModeChange);
          detachModeListener = () => cm.off("vim-mode-change", handleModeChange);
        })
        .catch(() => {
          onVimModeChangeRef.current?.("");
        });

      return () => {
        cancelled = true;
        detachModeListener?.();
      };
    }, [
      editorSettings.vimMode,
      editorSettings.vimRelativeNumbers,
      editorSettings.vimJkEscape,
      editorSettings.wordWrap,
      editorSettings.tabSize,
      liveMarkdown,
    ]);

    // Dynamically toggle Live WYSIWYG Markdown Rendering & per-note Prose font
    const isDarkTheme = theme === "dark";
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: [
          liveMdComp.current.reconfigure(
            liveMarkdown
              ? createMarkdownLiveExtension({
                  filePath,
                  isZh,
                  isDark: isDarkTheme,
                  onImageClick: (src) => onLiveImageClickRef.current?.(src),
                  onOpenExternalUrl: (url) => {
                    openPathExternally(url).catch(() => {});
                  },
                })
              : []
          ),
          liveFontComp.current.reconfigure(
            proseFontOverride
              ? EditorView.theme({ ".cm-scroller": { fontFamily: proseFontOverride } })
              : []
          ),
        ],
      });
    }, [liveMarkdown, filePath, proseFontOverride, isZh, isDarkTheme]);

    useEffect(() => {
      const view = viewRef.current;
      if (!view || !jumpLine || jumpLine < 1) return;
      const key = persistKeyRef.current;
      // Only execute each explicit jumpNonce ONCE so switching tabs (Ctrl+Tab / click) never resets to an old jumpLine!
      if (jumpNonce !== undefined && key && consumedJumpNonces.get(key) === jumpNonce) {
        return;
      }
      if (jumpNonce !== undefined && key) {
        consumedJumpNonces.set(key, jumpNonce);
      }
      const clamped = Math.min(jumpLine, view.state.doc.lines);
      const lineInfo = view.state.doc.line(clamped);
      view.dispatch({
        selection: { anchor: lineInfo.from },
        effects: [
          EditorView.scrollIntoView(lineInfo.from, { y: "center" }),
          setJumpFlashEffect.of(lineInfo.from),
        ],
      });
      if (key) {
        requestAnimationFrame(() => {
          if (viewRef.current) {
            saveViewPosition(key, {
              cursorLine: clamped,
              cursorCol: 1,
              scrollTop: viewRef.current.scrollDOM.scrollTop,
            });
          }
        });
      }
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => {
        viewRef.current?.dispatch({ effects: setJumpFlashEffect.of(null) });
      }, 1300);
      view.focus();
    }, [jumpLine, jumpNonce]);

    const runCopy = async () => {
      const view = viewRef.current;
      setCtxMenu(null);
      if (!view) return;
      const sel = view.state.sliceDoc(
        view.state.selection.main.from,
        view.state.selection.main.to
      );
      if (sel) await navigator.clipboard.writeText(sel);
      view.focus();
    };

    const runCut = async () => {
      const view = viewRef.current;
      setCtxMenu(null);
      if (!view) return;
      const { from, to } = view.state.selection.main;
      if (from !== to) {
        await navigator.clipboard.writeText(view.state.sliceDoc(from, to));
        view.dispatch({ changes: { from, to, insert: "" } });
      }
      view.focus();
    };

    const runPaste = async () => {
      const view = viewRef.current;
      setCtxMenu(null);
      if (!view) return;
      const txt = await readReliableClipboardText();
      if (txt) {
        insertPastedTextIntoView(view, txt);
      } else {
        try {
          document.execCommand("paste");
        } catch {
          // ignore
        }
      }
      view.focus();
    };

    const kindLabel = (k: string) => {
      if (!isZh) return k;
      switch (k) {
        case "definition":
          return "定义";
        case "declaration":
          return "声明";
        case "type":
          return "类型";
        case "macro":
          return "宏";
        case "variable":
          return "变量";
        case "enum":
          return "枚举";
        case "include":
          return "头文件";
        case "reference":
          return "引用";
        default:
          return "符号";
      }
    };

    const isCodeFile = CODE_EXTS.has(ext.toLowerCase());

    return (
      <div
        className="w-full h-full overflow-hidden relative"
        onContextMenu={(e) => {
          e.preventDefault();
          const menuW = 210;
          const menuH = isCodeFile ? 330 : 240;
          setCtxMenu({
            x: Math.min(e.clientX, window.innerWidth - menuW - 8),
            y: Math.min(e.clientY, window.innerHeight - menuH - 8),
          });
        }}
      >
        <div ref={hostRef} className="w-full h-full overflow-hidden" />

        {/* Double-Click Variable Type & Byte Size Card */}
        {inspectCard && (
          <div
            ref={popupRef}
            style={{
              left: inspectCard.x,
              top: inspectCard.y,
              transform: "translateY(-100%)",
            }}
            className="fixed z-50 w-80 max-w-[90vw] rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)] shadow-2xl p-3 text-xs space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Code2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span className="font-mono font-semibold text-[var(--text-primary)] truncate">
                  {inspectCard.info.name}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-mono text-[10px] shrink-0">
                  {inspectCard.info.typeName}
                </span>
              </div>
              <button
                onClick={() => setInspectCard(null)}
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {inspectCard.info.sizeInfo && (
              <div className="px-2 py-1 rounded-md bg-[var(--bg-sidebar)] text-[11px] text-[var(--text-primary)] font-mono flex items-center justify-between">
                <span className="text-[var(--text-muted)]">
                  {isZh ? "大小 / 长度" : "Size / Len"}
                </span>
                <span className="font-semibold text-[var(--success)]">
                  {inspectCard.info.sizeInfo}
                </span>
              </div>
            )}

            <pre className="px-2 py-1.5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] font-mono text-[11px] text-[var(--text-secondary)] overflow-x-auto whitespace-pre-wrap break-all">
              {inspectCard.info.declaration}
            </pre>

            <div className="flex items-center justify-between pt-0.5 text-[11px]">
              <span className="font-mono text-[var(--text-muted)] truncate max-w-[65%]">
                {inspectCard.info.relativePath}:{inspectCard.info.lineNumber}
              </span>
              <button
                onClick={() => {
                  const targetPath = inspectCard.info.path;
                  const targetLine = inspectCard.info.lineNumber;
                  setInspectCard(null);
                  onNavRef.current?.(targetPath, targetLine, {
                    path: filePathRef.current,
                    line: viewRef.current
                      ? viewRef.current.state.doc.lineAt(
                          viewRef.current.state.selection.main.head
                        ).number
                      : 1,
                  });
                }}
                className="flex items-center gap-0.5 text-[var(--accent)] hover:underline font-medium cursor-pointer shrink-0"
              >
                <span>{isZh ? "跳转定义" : "Go to Def"}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* VS Code Peek Definitions / References Picker */}
        {peekPanel && (
          <div
            ref={popupRef}
            style={{ left: peekPanel.x, top: peekPanel.y }}
            className="fixed z-50 w-[420px] max-w-[92vw] max-h-72 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl overflow-hidden flex flex-col text-xs"
          >
            <div className="px-3 py-1.5 bg-[var(--bg-sidebar)] border-b border-[var(--border-subtle)] flex items-center justify-between">
              <span className="font-medium text-[var(--text-primary)] truncate">
                {peekPanel.title}
              </span>
              <button
                onClick={() => setPeekPanel(null)}
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-[var(--border-subtle)]/60">
              {peekPanel.locations.map((loc, i) => (
                <button
                  key={`${loc.path}-${loc.lineNumber}-${i}`}
                  onClick={() => {
                    const originLine = peekPanel.originLine;
                    setPeekPanel(null);
                    onNavRef.current?.(loc.path, loc.lineNumber, {
                      path: filePathRef.current,
                      line: originLine,
                    });
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[var(--bg-hover)] space-y-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[var(--accent)] truncate">
                      {loc.relativePath}:{loc.lineNumber}
                    </span>
                    <span className="px-1.5 py-0.2 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] shrink-0">
                      {kindLabel(loc.kind)}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[var(--text-secondary)] truncate">
                    {loc.preview}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Custom Localized Editor Context Menu */}
        {ctxMenu && (
          <div
            ref={menuRef}
            style={{ left: ctxMenu.x, top: ctxMenu.y }}
            className="fixed z-50 w-52 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl py-1 text-xs select-none"
          >
            {readOnly && onAddLineReview && (
              <>
                <button
                  onClick={() => {
                    setCtxMenu(null);
                    const view = viewRef.current;
                    if (!view) return;
                    const sel = view.state.selection.main;
                    const startLn = view.state.doc.lineAt(sel.from);
                    const endLn = sel.empty
                      ? startLn
                      : view.state.doc.lineAt(Math.max(sel.from, sel.to - 1));
                    const quoteLines: string[] = [];
                    for (
                      let i = startLn.number;
                      i <= Math.min(endLn.number, startLn.number + 4);
                      i++
                    ) {
                      quoteLines.push(view.state.doc.line(i).text);
                    }
                    onAddLineReview({
                      lineStart: startLn.number,
                      lineEnd: endLn.number,
                      quote: quoteLines.join("\n").trim().slice(0, 320),
                    });
                    setReviewSelPill(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold cursor-pointer flex items-center gap-1.5"
                >
                  <span>●</span>
                  <span>{isZh ? "加粗高亮并添加审阅批注" : "Highlight & Add Review Note"}</span>
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
              </>
            )}
            {isCodeFile && (
              <>
                <button
                  onClick={() => {
                    const cx = ctxMenu.x;
                    const cy = ctxMenu.y;
                    setCtxMenu(null);
                    triggerGoToDefinition(undefined, cx, cy);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--accent)] font-medium cursor-pointer flex items-center justify-between"
                >
                  <span>{isZh ? "跳转到声明 / 定义" : "Go to Definition"}</span>
                  <kbd className="font-mono text-[10px] opacity-70">F12</kbd>
                </button>
                <button
                  onClick={() => {
                    const cx = ctxMenu.x;
                    const cy = ctxMenu.y;
                    setCtxMenu(null);
                    triggerFindReferences(undefined, cx, cy);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer flex items-center justify-between"
                >
                  <span>{isZh ? "查找所有引用" : "Find References"}</span>
                  <kbd className="font-mono text-[10px] opacity-70">⇧F12</kbd>
                </button>
                <button
                  onClick={() => {
                    const cx = ctxMenu.x;
                    const cy = ctxMenu.y;
                    setCtxMenu(null);
                    triggerInspectVariable(undefined, cx, cy);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                >
                  {isZh ? "查看变量类型与长度" : "Inspect Type & Size"}
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
              </>
            )}

            <button
              onClick={() => {
                setCtxMenu(null);
                if (viewRef.current) {
                  undo(viewRef.current);
                  viewRef.current.focus();
                }
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              {t.edUndo}
            </button>
            <button
              onClick={() => {
                setCtxMenu(null);
                if (viewRef.current) {
                  redo(viewRef.current);
                  viewRef.current.focus();
                }
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              {t.edRedo}
            </button>

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <button
              onClick={runCut}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              {t.edCut}
            </button>
            <button
              onClick={runCopy}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              {t.edCopy}
            </button>
            <button
              onClick={runPaste}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              {t.edPaste}
            </button>
            <button
              onClick={() => {
                setCtxMenu(null);
                if (viewRef.current) {
                  selectAll(viewRef.current);
                  viewRef.current.focus();
                }
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              {t.edSelectAll}
            </button>

            <div className="my-1 border-t border-[var(--border-subtle)]" />

            <button
              onClick={() => {
                setCtxMenu(null);
                if (viewRef.current) {
                  openSearchPanel(viewRef.current);
                  viewRef.current.focus();
                }
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
            >
              {t.edFindReplace}
            </button>

            {pluginContextActions.length > 0 && (
              <>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
                <div className="px-3 py-0.5 text-[10px] text-[var(--text-muted)]">
                  {isZh ? "插件功能" : "Plugins"}
                </div>
                {pluginContextActions.map((act) => (
                  <button
                    key={act.id}
                    onClick={() => {
                      setCtxMenu(null);
                      const target: PluginContextTarget = {
                        scope: "editor",
                        path: filePath,
                        name: filePath ? filePath.split(/[\\/]/).pop() : undefined,
                        ext,
                        isDir: false,
                        content: viewRef.current?.state.doc.toString() ?? value,
                      };
                      act.onClick(target);
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer flex items-center gap-2"
                  >
                    <PluginIcon icon={act.icon} className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{act.label}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
        {/* Quick floating Review action pill when selecting lines in Review Mode */}
        {readOnly && reviewSelPill && onAddLineReview && (
          <div
            style={{ left: reviewSelPill.x, top: reviewSelPill.y }}
            className="fixed z-50 flex items-center gap-1 rounded-lg bg-rose-600 text-white shadow-lg px-2.5 py-1 text-[11px] font-medium select-none"
          >
            <button
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onAddLineReview({
                  lineStart: reviewSelPill.lineStart,
                  lineEnd: reviewSelPill.lineEnd,
                  quote: reviewSelPill.quote,
                });
                setReviewSelPill(null);
              }}
              className="flex items-center gap-1 cursor-pointer hover:opacity-90"
            >
              <span>🖍</span>
              <span>
                {isZh
                  ? `加粗圈出 L${reviewSelPill.lineStart}${
                      reviewSelPill.lineEnd > reviewSelPill.lineStart
                        ? `-${reviewSelPill.lineEnd}`
                        : ""
                    } + 写批注`
                  : `Bold & Comment L${reviewSelPill.lineStart}${
                      reviewSelPill.lineEnd > reviewSelPill.lineStart
                        ? `-${reviewSelPill.lineEnd}`
                        : ""
                    }`}
              </span>
            </button>
          </div>
        )}
        {/* Markdown `/` Slash Quick-Insert Menu */}
        {slashMenu && (() => {
          const items = filterSlashItems(slashMenu.query);
          if (items.length === 0) return null;
          return (
            <div
              style={{ left: slashMenu.x, top: slashMenu.y }}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="fixed z-50 w-[248px] max-h-[280px] overflow-y-auto rounded-xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1 text-xs select-none"
            >
              <div className="px-2 py-1 text-[10px] font-medium text-[var(--text-muted)] flex items-center justify-between border-b border-[var(--border-subtle)] mb-1">
                <span>{isZh ? "快捷插入" : "Quick Insert"}</span>
                <span className="font-mono opacity-80">↑↓ · Enter · Esc</span>
              </div>
              {items.map((item, idx) => {
                const active = idx === slashMenu.selectedIdx;
                return (
                  <button
                    key={item.id}
                    onMouseEnter={() =>
                      setSlashMenu((prev) => (prev ? { ...prev, selectedIdx: idx } : null))
                    }
                    onClick={() => applySlashItem(item)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-5 rounded flex items-center justify-center text-[10px] font-mono font-semibold shrink-0 ${
                          active
                            ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "bg-[var(--bg-app)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                        }`}
                      >
                        {item.badge}
                      </span>
                      <span className="truncate font-medium">
                        {isZh ? item.labelZh : item.labelEn}
                      </span>
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                      {item.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}
        {/* Non-intrusive Bottom-Right Selection Inspector (Formula Calc / Base Converter / Unix Timestamp) */}
        {selectionInsight && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="absolute right-4 bottom-4 z-40 w-[300px] max-w-[calc(100%-32px)] rounded-xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-strong)] shadow-xl p-2.5 text-xs select-none space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--border-subtle)]">
              <span className="font-semibold text-[11px] text-[var(--accent)]">
                {selectionInsight.kind === "math"
                  ? isZh
                    ? "计算表达式"
                    : "Expression Result"
                  : selectionInsight.kind === "timestamp"
                  ? isZh
                    ? `时间戳解析 (${selectionInsight.timestamp?.unit === "ms" ? "毫秒" : "秒"})`
                    : `Unix Timestamp (${selectionInsight.timestamp?.unit})`
                  : isZh
                  ? "进制转换"
                  : "Base Converter"}
              </span>
              <button
                onClick={() => setSelectionInsight(null)}
                className="text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] px-1 cursor-pointer"
                title={isZh ? "关闭" : "Dismiss"}
              >
                ✕
              </button>
            </div>

            {selectionInsight.mathResult !== undefined && (
              <div className="space-y-1">
                <div className="font-mono text-[11px] text-[var(--text-muted)] truncate">
                  {selectionInsight.input} =
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(selectionInsight.mathResult!).catch(() => {});
                    setCopiedField("math");
                    setTimeout(() => setCopiedField(null), 1200);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[var(--bg-app)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] font-mono text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
                  title={isZh ? "点击复制结果" : "Click to copy"}
                >
                  <span className="truncate">{selectionInsight.mathResult}</span>
                  <span className="text-[10px] font-sans font-normal text-[var(--accent)] shrink-0">
                    {copiedField === "math" ? (isZh ? "已复制" : "Copied") : isZh ? "复制" : "Copy"}
                  </span>
                </button>
              </div>
            )}

            {selectionInsight.timestamp && (
              <div className="space-y-1 font-mono text-[11px]">
                {[
                  { key: "local", label: isZh ? "本地" : "Local", val: selectionInsight.timestamp.local },
                  { key: "utc", label: "UTC", val: selectionInsight.timestamp.utc },
                ].map((row) => (
                  <button
                    key={row.key}
                    onClick={() => {
                      navigator.clipboard?.writeText(row.val).catch(() => {});
                      setCopiedField(row.key);
                      setTimeout(() => setCopiedField(null), 1200);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] text-left cursor-pointer"
                  >
                    <span className="text-[var(--text-muted)] font-sans w-9 shrink-0">{row.label}</span>
                    <span className="text-[var(--text-primary)] truncate flex-1">{row.val}</span>
                    <span className="text-[10px] font-sans text-[var(--accent)] shrink-0">
                      {copiedField === row.key ? "✓" : isZh ? "复制" : "Copy"}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {selectionInsight.bases && (
              <div className="space-y-0.5 font-mono text-[11px]">
                {(
                  [
                    { key: "hex", label: "HEX", val: selectionInsight.bases.hex },
                    { key: "dec", label: "DEC", val: selectionInsight.bases.dec },
                    { key: "oct", label: "OCT", val: selectionInsight.bases.oct },
                    { key: "bin", label: "BIN", val: selectionInsight.bases.bin },
                  ] as const
                ).map((row) => (
                  <button
                    key={row.key}
                    onClick={() => {
                      navigator.clipboard?.writeText(row.val).catch(() => {});
                      setCopiedField(row.key);
                      setTimeout(() => setCopiedField(null), 1200);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] text-left cursor-pointer"
                  >
                    <span className="text-[var(--text-muted)] w-8 shrink-0">{row.label}</span>
                    <span className="text-[var(--text-primary)] truncate flex-1">{row.val}</span>
                    <span className="text-[10px] font-sans text-[var(--accent)] shrink-0">
                      {copiedField === row.key ? "✓" : isZh ? "复制" : "Copy"}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {/* VS Code-style Cmd+Hover Definition Preview Pill */}
        {hoverPreview && (
          <div
            style={{ left: hoverPreview.x, top: hoverPreview.y }}
            className="fixed z-50 max-w-[360px] pointer-events-none rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl px-2.5 py-1.5 text-[11px] space-y-0.5"
          >
            <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
              <span className="font-mono text-[var(--accent)] truncate">
                {hoverPreview.loc.relativePath}:{hoverPreview.loc.lineNumber}
              </span>
              <span className="shrink-0">
                {IS_MAC ? "⌘+点击跳转" : "Ctrl+点击跳转"}
              </span>
            </div>
            <div className="font-mono text-[11px] text-[var(--text-primary)] truncate">
              {hoverPreview.loc.preview}
            </div>
          </div>
        )}
      </div>
    );
  }
);
