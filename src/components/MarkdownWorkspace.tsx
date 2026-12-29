import React, { useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import katex from "katex";
import DOMPurify from "dompurify";
import {
  Eye,
  Columns2,
  Code,
  Heading,
  Bold,
  Italic,
  Strikethrough,
  Code2,
  Palette,
  Highlighter,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  Table,
  Sigma,
  Link2,
  Minus,
  Info,
  FileCode2,
  FileDown,
  ClipboardCopy,
  Printer,
  Maximize2,
  Type,
  Sparkles,
  UnfoldHorizontal,
  FoldHorizontal,
} from "lucide-react";
import { CodeEditor, type CodeEditorHandle } from "./CodeEditor";
import type { PluginContextMenuAction } from "../plugins/pluginRuntime";
import { Tooltip } from "./Tooltip";
import { resolveLocalAssetUrl, saveFileDialog, writeTextFile } from "../api/tauri";
import {
  getCachedLocalImage,
  loadLocalImageBase64,
  resolveLocalImageAbsPath,
} from "../utils/localImages";
import { PROSE_FONTS } from "../utils/fonts";
import {
  decodeMermaidSource,
  encodeMermaidSource,
  mountInteractiveMermaid,
  renderMermaidDiagram,
} from "../utils/mermaidRenderer";
import { attachInteractiveImageControls } from "../utils/interactiveImage";
import { getViewPosition, saveViewPosition } from "../utils/viewPosition";
import type { EditorSettings } from "../utils/editorSettings";
import { useI18n } from "../i18n";
import type { MdViewMode, ReviewComment, ThemeMode } from "../types";

interface MarkdownWorkspaceProps {
  title: string;
  value: string;
  filePath?: string;
  persistKey?: string;
  theme: ThemeMode;
  jumpLine?: number;
  jumpNonce?: number;
  editorSettings?: EditorSettings;
  isSecondary?: boolean;
  readOnly?: boolean;
  reviewComments?: ReviewComment[];
  reviewVisible?: boolean;
  activeReviewCommentId?: string | null;
  onAddLineReview?: (info: { lineStart: number; lineEnd: number; quote: string }) => void;
  onSelectReviewComment?: (commentId: string) => void;
  pluginContextActions?: PluginContextMenuAction[];
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onRenameTitle?: (newTitle: string) => void;
  onChange: (next: string) => void;
  onSave: () => void;
  onCloseTab?: () => void;
  onVimModeChange?: (mode: string) => void;
  onCursorChange?: (pos: { line: number; col: number }) => void;
  onNotify?: (msg: string) => void;
  onPasteImage?: (base64: string, ext: string) => Promise<string | null>;
}

const TEXT_COLORS = [
  { name: "默认", val: "" },
  { name: "红色", val: "#dc2626" },
  { name: "橙色", val: "#ea580c" },
  { name: "绿色", val: "#059669" },
  { name: "蓝色", val: "#2563eb" },
  { name: "紫色", val: "#7c3aed" },
  { name: "粉色", val: "#db2777" },
  { name: "灰色", val: "#64748b" },
];

const HIGHLIGHT_COLORS = [
  { name: "暖黄", val: "#fef08a" },
  { name: "浅绿", val: "#bbf7d0" },
  { name: "天蓝", val: "#bfdbfe" },
  { name: "淡紫", val: "#e9d5ff" },
  { name: "柔粉", val: "#fbcfe8" },
  { name: "浅灰", val: "#e2e8f0" },
];

const CODE_LANGS = [
  { id: "mermaid", label: "Mermaid 图表" },
  { id: "cpp", label: "C / C++" },
  { id: "python", label: "Python" },
  { id: "rust", label: "Rust" },
  { id: "typescript", label: "TypeScript" },
  { id: "javascript", label: "JavaScript" },
  { id: "bash", label: "Bash / Shell" },
  { id: "sql", label: "SQL" },
  { id: "json", label: "JSON" },
];

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, "&");
}

const CALLOUT_TYPES = [
  { tag: "NOTE", label: "💡 提示卡片 (NOTE)", cls: "np-callout" },
  { tag: "TIP", label: "✨ 技巧卡片 (TIP)", cls: "np-callout np-callout-tip" },
  { tag: "IMPORTANT", label: "📌 重要提示 (IMPORTANT)", cls: "np-callout np-callout-important" },
  { tag: "WARNING", label: "⚠️ 警告提醒 (WARNING)", cls: "np-callout np-callout-warning" },
];

function renderMarkdownPro(md: string, filePath?: string): { html: string; localImages: string[] } {
  const localImages: string[] = [];
  // 1. Protect display & inline KaTeX formulas
  let processed = md.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr: string) => {
    try {
      return `<div class="my-3 overflow-x-auto">${katex.renderToString(expr.trim(), {
        displayMode: true,
        throwOnError: false,
      })}</div>`;
    } catch {
      return `$$${expr}$$`;
    }
  });

  processed = processed.replace(/(?<!\$)\$([^\n$]+?)\$(?!\$)/g, (_, expr: string) => {
    try {
      return katex.renderToString(expr.trim(), {
        displayMode: false,
        throwOnError: false,
      });
    } catch {
      return `$${expr}$`;
    }
  });

  const rawHtml = marked.parse(processed, { gfm: true, breaks: true }) as string;

  // 2. Transform GitHub/Obsidian Callout blockquotes (> [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING])
  let enhanced = rawHtml.replace(
    /<blockquote>\s*<p>\[!(NOTE|TIP|IMPORTANT|WARNING)\]\s*(?:<br\s*\/?>)?([\s\S]*?)<\/blockquote>/gi,
    (_m, rawType: string, inner: string) => {
      const type = rawType.toUpperCase();
      const map: Record<string, { cls: string; title: string }> = {
        NOTE: { cls: "np-callout", title: "💡 提示" },
        TIP: { cls: "np-callout np-callout-tip", title: "✨ 技巧" },
        IMPORTANT: { cls: "np-callout np-callout-important", title: "📌 重要" },
        WARNING: { cls: "np-callout np-callout-warning", title: "⚠️ 注意" },
      };
      const cfg = map[type] || map.NOTE;
      return `<div class="${cfg.cls}"><div class="np-callout-title">${cfg.title}</div><p>${inner}</div>`;
    }
  );

  // 3. Wrap fenced code blocks (and extract ```mermaid diagrams into interactive SVG hosts!)
  enhanced = enhanced.replace(
    /<pre><code(?: class="language-([^"]+)")?>([\s\S]*?)<\/code><\/pre>/gi,
    (_m, lang: string | undefined, codeInner: string) => {
      if (lang && lang.trim().toLowerCase() === "mermaid") {
        const rawMermaid = decodeHtmlEntities(codeInner).trim();
        const encoded = encodeMermaidSource(rawMermaid);
        return `<div class="np-mermaid-host" data-mermaid-b64="${encoded}"></div>`;
      }
      const label = (lang || "code").toUpperCase();
      return `<div class="np-code-wrap"><div class="np-code-header"><span>${label}</span><button type="button" class="np-copy-btn" data-copy-code="1">复制</button></div><pre><code${
        lang ? ` class="language-${lang}"` : ""
      }>${codeInner}</code></pre></div>`;
    }
  );

  // 4. Enable interactive task list checkboxes with sequential index for two-way sync!
  let todoIdx = 0;
  enhanced = enhanced.replace(
    /<input([^>]*?)type="checkbox"([^>]*?)disabled=""([^>]*?)>/gi,
    (_m, a: string, b: string, c: string) => {
      const idx = todoIdx++;
      return `<input${a}type="checkbox" data-todo-idx="${idx}"${b}${c}>`;
    }
  );

  // 5. Resolve relative & absolute local image paths (.assets/...) via cached data URL + asset:// fallback
  if (filePath) {
    enhanced = enhanced.replace(
      /<img([^>]*?)src="(?!https?:\/\/|data:|blob:|asset:)([^"]+)"/gi,
      (_m, attrs: string, relSrc: string) => {
        const abs = resolveLocalImageAbsPath(filePath, relSrc);
        localImages.push(abs);
        const cached = getCachedLocalImage(abs);
        const finalSrc = cached ?? resolveLocalAssetUrl(abs);
        return `<img${attrs}src="${finalSrc}"`;
      }
    );
  }

  const sanitized = DOMPurify.sanitize(enhanced, {
    ADD_ATTR: ["style", "data-copy-code", "data-todo-idx", "data-mermaid-b64", "checked"],
    ADD_TAGS: ["mark"],
    ALLOWED_URI_REGEXP:
      /^(?:(?:https?|mailto|tel|data|blob|asset|tauri):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i,
  });

  return { html: sanitized, localImages };
}

export const MarkdownWorkspace: React.FC<MarkdownWorkspaceProps> = ({
  title,
  value,
  filePath,
  persistKey,
  theme,
  jumpLine,
  jumpNonce,
  editorSettings,
  isSecondary = false,
  readOnly = false,
  reviewComments,
  reviewVisible = true,
  activeReviewCommentId = null,
  onAddLineReview,
  onSelectReviewComment,
  pluginContextActions = [],
  focusMode,
  onToggleFocusMode,
  onRenameTitle,
  onChange,
  onSave,
  onCloseTab,
  onVimModeChange,
  onCursorChange,
  onNotify,
  onPasteImage,
}) => {
  const { t, resolvedLang } = useI18n();
  const posKey = persistKey ?? (filePath ? `file:${filePath}` : undefined);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [paneWidth, setPaneWidth] = useState<number>(1100);
  const editorRef = useRef<CodeEditorHandle | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const previewRestoredRef = useRef(false);
  const [viewMode, setViewMode] = useState<MdViewMode>("live");
  const [wideMode, setWideMode] = useState<boolean>(() => {
    const saved = localStorage.getItem("notepadpro_md_wide");
    return saved === null ? true : saved !== "0";
  });
  const [mdZoom, setMdZoom] = useState<number>(() => {
    const saved = parseFloat(localStorage.getItem("notepadpro_md_zoom") || "1");
    return Number.isFinite(saved) && saved >= 0.5 && saved <= 2.5 ? saved : 1;
  });
  const [titleDraft, setTitleDraft] = useState(title);
  const [noteFontId, setNoteFontId] = useState<string>("default");
  const [imgCacheRev, setImgCacheRev] = useState(0);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);

  const [openMenu, setOpenMenu] = useState<
    "heading" | "color" | "highlight" | "table" | "code" | "callout" | "font" | null
  >(null);
  const [tableHover, setTableHover] = useState({ r: 3, c: 3 });

  const isZh = resolvedLang.startsWith("zh");

  useEffect(() => {
    setTitleDraft(title);
  }, [title]);

  useEffect(() => {
    localStorage.setItem("notepadpro_md_wide", wideMode ? "1" : "0");
  }, [wideMode]);

  useEffect(() => {
    localStorage.setItem("notepadpro_md_zoom", String(mdZoom));
  }, [mdZoom]);

  // Track available Markdown pane width so Word-style whole-page zoom locks logical page width cleanly
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 200) {
        setPaneWidth(viewMode === "split" ? Math.floor(w / 2) : w);
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  // Whole-document Ctrl/Cmd + Wheel (and Trackpad Pinch) zoom for Markdown!
  // Events over .np-mermaid-card / .np-img-card zoom that specific diagram/image independently.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.(".np-mermaid-card, .np-img-card")) return;
      e.preventDefault();
      const step =
        Math.abs(e.deltaY) < 12
          ? Math.max(-0.18, Math.min(0.18, -e.deltaY * 0.01))
          : e.deltaY < 0
            ? 0.08
            : -0.08;
      setMdZoom((z) => Math.max(0.5, Math.min(2.5, Math.round((z + step) * 100) / 100)));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        setMdZoom(1);
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("keydown", onKeyDown);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (!lightboxSrc) return;
    setLightboxZoom(1);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxSrc(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxSrc]);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const rendered = useMemo(
    () =>
      viewMode === "source" || viewMode === "live"
        ? { html: "", localImages: [] as string[] }
        : renderMarkdownPro(value, filePath),
    [value, filePath, viewMode, imgCacheRev]
  );
  const renderedHtml = rendered.html;

  // Hydrate any uncached local Markdown images via Rust base64 reader (shared with live WYSIWYG mode)
  useEffect(() => {
    const missing = rendered.localImages.filter((abs) => !getCachedLocalImage(abs));
    if (missing.length === 0) return;
    let cancelled = false;
    for (const abs of missing) {
      loadLocalImageBase64(abs).then((dataUrl) => {
        if (dataUrl && !cancelled) setImgCacheRev((n) => n + 1);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [rendered.localImages]);

  // Refresh local embedded images (e.g. .npdraw.svg diagrams) live when saved in another tab/split!
  useEffect(() => {
    const onImgUpdated = () => setImgCacheRev((n) => n + 1);
    window.addEventListener("np-local-image-updated", onImgUpdated);
    return () => window.removeEventListener("np-local-image-updated", onImgUpdated);
  }, []);

  // Hydrate Mermaid diagram blocks & regular images in Split / Preview mode with inline hover zoom & pan
  useEffect(() => {
    if (viewMode !== "preview" && viewMode !== "split") return;
    const container = previewScrollRef.current;
    if (!container) return;

    const cleanups: Array<() => void> = [];
    const isDark = theme === "dark";

    const hosts = container.querySelectorAll<HTMLElement>(".np-mermaid-host[data-mermaid-b64]");
    hosts.forEach((host) => {
      const b64 = host.getAttribute("data-mermaid-b64");
      if (!b64) return;
      try {
        const code = decodeMermaidSource(b64);
        cleanups.push(
          mountInteractiveMermaid(host, code, {
            isDark,
            isZh,
            onOpenLightbox: (dataUrl) => setLightboxSrc(dataUrl),
          })
        );
      } catch {
        // Ignore malformed base64
      }
    });

    const imgs = container.querySelectorAll<HTMLImageElement>("article img");
    imgs.forEach((img) => {
      if (img.closest(".np-img-card, .np-mermaid-card")) return;
      const card = document.createElement("div");
      card.className = "np-preview-img-wrap";
      img.parentNode?.insertBefore(card, img);
      card.appendChild(img);
      cleanups.push(
        attachInteractiveImageControls(card, img, {
          isZh,
          onOpenLightbox: (src) => setLightboxSrc(src),
        })
      );
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [renderedHtml, theme, viewMode, isZh]);

  // Word count & reading time estimate
  const stats = useMemo(() => {
    const clean = value.replace(/[#>*`~\-\[\]()]/g, "").trim();
    const chars = clean.length;
    const mins = Math.max(1, Math.ceil(chars / 400));
    return { chars, mins };
  }, [value]);

  const commitTitleRename = () => {
    const cleaned = titleDraft.trim();
    if (!cleaned || cleaned === title || !onRenameTitle) {
      setTitleDraft(title);
      return;
    }
    onRenameTitle(cleaned);
  };

  // Interactive preview click: copy code blocks & toggle Todo checkboxes back into source!
  const handlePreviewClick = async (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.dataset.copyCode === "1") {
      const wrap = target.closest(".np-code-wrap");
      const codeEl = wrap?.querySelector("pre code");
      if (codeEl?.textContent) {
        await navigator.clipboard.writeText(codeEl.textContent);
        target.textContent = isZh ? "已复制" : "Copied";
        setTimeout(() => {
          target.textContent = isZh ? "复制" : "Copy";
        }, 1500);
      }
      return;
    }

    if (target instanceof HTMLImageElement && target.src && !target.closest(".np-img-card")) {
      setLightboxSrc(target.src);
      return;
    }

    if (target instanceof HTMLInputElement && target.dataset.todoIdx !== undefined) {
      const idx = Number(target.dataset.todoIdx);
      let cur = 0;
      const updated = value.replace(/^(\s*[-*+]\s+\[)([ xX])(\])/gm, (m, p1, mark, p3) => {
        if (cur++ === idx) {
          return `${p1}${mark === " " ? "x" : " "}${p3}`;
        }
        return m;
      });
      if (updated !== value) {
        onChange(updated);
      }
    }
  };

  const insertTable = (rows: number, cols: number) => {
    const header = `| ${Array.from({ length: cols }, (_, i) => `列 ${i + 1}`).join(" | ")} |`;
    const sep = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
    const body = Array.from(
      { length: rows },
      () => `| ${Array.from({ length: cols }, () => " ").join(" | ")} |`
    ).join("\n");
    editorRef.current?.insertBlock(`${header}\n${sep}\n${body}`);
    setOpenMenu(null);
  };

  const handleCopyRichText = async () => {
    try {
      let htmlBody = renderMarkdownPro(value, filePath).html;
      // Render any Mermaid blocks to inline SVGs so pasted rich text keeps diagrams intact
      const mermaidHostRe = /<div class="np-mermaid-host" data-mermaid-b64="([^"]+)"><\/div>/g;
      const matches = Array.from(htmlBody.matchAll(mermaidHostRe));
      for (const m of matches) {
        try {
          const code = decodeMermaidSource(m[1]);
          const res = await renderMermaidDiagram(code, false);
          if (res.ok) {
            htmlBody = htmlBody.replace(
              m[0],
              `<section style="margin:16px 0;padding:14px;border:1px solid #e2e8f0;border-radius:8px;background:#ffffff;text-align:center;">${res.svg}</section>`
            );
          }
        } catch {
          // ignore
        }
      }

      // Inline clean typography styles directly on elements (WeChat Official Account / Mail strip <style> tags)
      const doc = new DOMParser().parseFromString(`<div id="np-rich-root">${htmlBody}</div>`, "text/html");
      const root = doc.getElementById("np-rich-root")!;
      root.querySelectorAll(".np-copy-btn").forEach((el) => el.remove());

      const applyInline = (selector: string, css: string) => {
        root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
          const prev = el.getAttribute("style") || "";
          el.setAttribute("style", prev ? `${css};${prev}` : css);
        });
      };

      applyInline(
        "h1",
        "font-size:24px;font-weight:700;line-height:1.35;margin:22px 0 12px;padding-bottom:6px;border-bottom:1px solid #e2e8f0;color:#0f172a"
      );
      applyInline(
        "h2",
        "font-size:20px;font-weight:700;line-height:1.4;margin:20px 0 10px;color:#0f172a"
      );
      applyInline(
        "h3",
        "font-size:17px;font-weight:600;line-height:1.45;margin:16px 0 8px;color:#1e293b"
      );
      applyInline(
        "h4",
        "font-size:15px;font-weight:600;line-height:1.5;margin:14px 0 6px;color:#334155"
      );
      applyInline("p", "font-size:15px;line-height:1.8;margin:10px 0;color:#1e293b");
      applyInline("ul, ol", "margin:10px 0;padding-left:24px;font-size:15px;line-height:1.8;color:#1e293b");
      applyInline("li", "margin:4px 0");
      applyInline(
        "blockquote",
        "margin:14px 0;padding:10px 14px;border-left:4px solid #3b82f6;background:#f8fafc;color:#334155;border-radius:0 6px 6px 0"
      );
      applyInline(
        ".np-callout",
        "margin:14px 0;padding:10px 14px;border-left:4px solid #3b82f6;background:#eff6ff;color:#1e293b;border-radius:0 6px 6px 0"
      );
      applyInline(
        "pre",
        "margin:14px 0;padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;overflow-x:auto;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.6;color:#0f172a"
      );
      applyInline(
        "code",
        "font-family:Menlo,Consolas,monospace;font-size:0.9em;background:#f1f5f9;padding:1px 5px;border-radius:4px;color:#be123c"
      );
      applyInline("pre code", "background:transparent;padding:0;color:#0f172a");
      applyInline("table", "border-collapse:collapse;width:100%;margin:14px 0;font-size:14px");
      applyInline(
        "th",
        "border:1px solid #cbd5e1;padding:8px 10px;background:#f1f5f9;font-weight:600;text-align:left;color:#0f172a"
      );
      applyInline("td", "border:1px solid #cbd5e1;padding:8px 10px;text-align:left;color:#1e293b");
      applyInline("hr", "border:none;border-top:1px solid #e2e8f0;margin:18px 0");
      applyInline("a", "color:#2563eb;text-decoration:underline");
      applyInline("img", "max-width:100%;height:auto;border-radius:6px;display:block;margin:12px auto");

      const richHtml = `<section style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;font-size:15px;line-height:1.8;color:#1e293b;">${root.innerHTML}</section>`;
      const plainText = root.innerText || value;

      let copied = false;
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([
            new ClipboardItem({
              "text/html": new Blob([richHtml], { type: "text/html" }),
              "text/plain": new Blob([plainText], { type: "text/plain" }),
            }),
          ]);
          copied = true;
        } catch {
          copied = false;
        }
      }

      if (!copied) {
        const holder = document.createElement("div");
        holder.setAttribute("contenteditable", "true");
        holder.style.position = "fixed";
        holder.style.left = "-99999px";
        holder.style.top = "0";
        holder.style.opacity = "0";
        holder.innerHTML = richHtml;
        document.body.appendChild(holder);
        const sel = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(holder);
        sel?.removeAllRanges();
        sel?.addRange(range);
        document.execCommand("copy");
        sel?.removeAllRanges();
        document.body.removeChild(holder);
      }

      onNotify?.(
        isZh
          ? "已复制为富文本（可直接粘贴至公众号 / 邮件 / Word）"
          : "Copied as Rich Text (ready for WeChat / Email / Word)"
      );
    } catch (err) {
      onNotify?.(isZh ? `复制富文本失败：${err}` : `Failed to copy rich text: ${err}`);
    }
  };

  const handleExportHtml = async () => {
    let htmlBody = renderMarkdownPro(value, filePath).html;
    // Inline rendered Mermaid vector SVGs so exported standalone HTML renders diagrams 100% offline!
    const mermaidHostRe = /<div class="np-mermaid-host" data-mermaid-b64="([^"]+)"><\/div>/g;
    const matches = Array.from(htmlBody.matchAll(mermaidHostRe));
    for (const m of matches) {
      try {
        const code = decodeMermaidSource(m[1]);
        const res = await renderMermaidDiagram(code, false);
        if (res.ok) {
          htmlBody = htmlBody.replace(
            m[0],
            `<div style="margin:16px 0;padding:16px;border:1px solid #e2e8f0;border-radius:10px;text-align:center;overflow-x:auto">${res.svg}</div>`
          );
        }
      } catch {
        // Keep placeholder if rendering fails
      }
    }
    const fullHtml = `<!doctype html>
<html lang="${resolvedLang}">
<head>
<meta charset="UTF-8" />
<title>${title}</title>
<style>
  body { max-width: 820px; margin: 40px auto; padding: 0 24px; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; line-height: 1.8; color: #0f172a; }
  h1 { border-bottom: 1px solid #e2e8f0; padding-bottom: 8px; }
  pre { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; overflow-x: auto; }
  code { font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 0.9em; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 12px; text-align: left; }
  th { background: #f1f5f9; }
  blockquote, .np-callout { border-left: 4px solid #3b82f6; background: #eff6ff; padding: 10px 16px; border-radius: 0 8px 8px 0; margin: 14px 0; }
  .np-callout-tip { border-left-color: #10b981; background: #ecfdf5; }
  .np-callout-warning { border-left-color: #f59e0b; background: #fffbeb; }
  .np-copy-btn { display: none; }
</style>
</head>
<body><h1>${title}</h1>${htmlBody}</body>
</html>`;
    const dest = await saveFileDialog(
      isZh ? "导出独立 HTML 文档" : "Export Standalone HTML",
      `${title}.html`,
      ["html"]
    );
    if (!dest) return;
    try {
      await writeTextFile(dest, fullHtml, "UTF-8", "LF");
      onNotify?.(isZh ? `已免费导出独立 HTML：${dest}` : `Exported HTML: ${dest}`);
    } catch (err) {
      onNotify?.(`${err}`);
    }
  };

  const handlePrintPdf = () => {
    if (viewMode === "source") {
      setViewMode("preview");
      setTimeout(() => window.print(), 200);
    } else {
      window.print();
    }
  };

  const proseFontOverride =
    noteFontId === "default"
      ? undefined
      : PROSE_FONTS.find((f) => f.id === noteFontId)?.stack;

  const isZoomed = Math.abs(mdZoom - 1) > 0.01;
  const isZoomedOut = mdZoom < 0.99;
  const lockedPageWidthPx = wideMode
    ? Math.max(480, paneWidth - (isZoomedOut ? 48 : 0))
    : Math.min(820, Math.max(480, paneWidth - 32));

  return (
    <div
      ref={rootRef}
      style={
        {
          "--md-content-max-width": wideMode ? "100%" : "820px",
          "--md-zoom": String(mdZoom),
          "--md-page-width": isZoomed ? `${lockedPageWidthPx}px` : wideMode ? "100%" : "820px",
          "--md-page-flex": isZoomed ? "0 0 auto" : "1 1 auto",
          "--md-page-margin-x": isZoomed && !isZoomedOut ? "0px" : "auto",
          "--md-page-margin-y": isZoomedOut ? "16px" : "0px",
          "--md-page-radius": isZoomedOut ? "10px" : "0px",
          "--md-page-shadow": isZoomedOut
            ? "0 2px 14px rgba(15, 23, 42, 0.08), 0 0 0 1px var(--border-subtle)"
            : "none",
          "--md-desk-bg": isZoomedOut ? "var(--bg-app)" : "var(--bg-surface)",
        } as React.CSSProperties
      }
      className="flex flex-col h-full min-h-0 bg-[var(--bg-surface)]"
    >
      {/* Pro Markdown Pure-Icon Formatting Toolbar */}
      <div
        ref={toolbarRef}
        className="np-no-print px-2.5 py-1.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-1.5 text-xs shrink-0 select-none"
      >
        <div className="flex items-center gap-0.5 flex-wrap relative">
          {/* Heading Levels H1-H4 */}
          <div className="relative">
            <Tooltip label={isZh ? "标题层级 (H1 ~ H4)" : "Headings (H1–H4)"}>
              <button
                onClick={() => setOpenMenu((m) => (m === "heading" ? null : "heading"))}
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <Heading className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {openMenu === "heading" && (
              <div className="absolute left-0 top-8 z-40 w-36 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1 space-y-0.5">
                {[1, 2, 3, 4].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => {
                      editorRef.current?.prefixCurrentLine(`${"#".repeat(lvl)} `);
                      setOpenMenu(null);
                    }}
                    className="w-full text-left px-2.5 py-1 rounded hover:bg-[var(--bg-hover)] font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    H{lvl} {isZh ? `${lvl} 级标题` : `Heading ${lvl}`}
                  </button>
                ))}
              </div>
            )}
          </div>

          <Tooltip label={isZh ? "粗体" : "Bold"}>
            <button
              onClick={() => editorRef.current?.wrapSelection("**", "**", "加粗文字")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "斜体" : "Italic"}>
            <button
              onClick={() => editorRef.current?.wrapSelection("*", "*", "斜体文字")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "删除线" : "Strikethrough"}>
            <button
              onClick={() => editorRef.current?.wrapSelection("~~", "~~", "删除文字")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "行内代码" : "Inline Code"}>
            <button
              onClick={() => editorRef.current?.wrapSelection("`", "`", "code")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {/* Text Color Picker */}
          <div className="relative">
            <Tooltip label={isZh ? "文字颜色" : "Text Color"}>
              <button
                onClick={() => setOpenMenu((m) => (m === "color" ? null : "color"))}
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {openMenu === "color" && (
              <div className="absolute left-0 top-8 z-40 p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl flex items-center gap-1.5">
                {TEXT_COLORS.filter((c) => c.val).map((c) => (
                  <button
                    key={c.val}
                    title={c.name}
                    onClick={() => {
                      editorRef.current?.wrapSelection(
                        `<span style="color:${c.val}">`,
                        "</span>",
                        "彩色文字"
                      );
                      setOpenMenu(null);
                    }}
                    style={{ backgroundColor: c.val }}
                    className="w-5 h-5 rounded-full cursor-pointer hover:scale-110 transition-transform"
                  />
                ))}
              </div>
            )}
          </div>

          {/* Highlight Background Picker */}
          <div className="relative">
            <Tooltip label={isZh ? "文字荧光高亮底色" : "Highlight Color"}>
              <button
                onClick={() => setOpenMenu((m) => (m === "highlight" ? null : "highlight"))}
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <Highlighter className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {openMenu === "highlight" && (
              <div className="absolute left-0 top-8 z-40 p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl flex items-center gap-1.5">
                {HIGHLIGHT_COLORS.map((c) => (
                  <button
                    key={c.val}
                    title={c.name}
                    onClick={() => {
                      editorRef.current?.wrapSelection(
                        `<mark style="background:${c.val};padding:0 3px;border-radius:3px">`,
                        "</mark>",
                        "重点高亮"
                      );
                      setOpenMenu(null);
                    }}
                    style={{ backgroundColor: c.val }}
                    className="w-5 h-5 rounded border border-slate-300 cursor-pointer hover:scale-110 transition-transform"
                  />
                ))}
              </div>
            )}
          </div>

          <span className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

          {/* Lists & Todo */}
          <Tooltip label={isZh ? "无序列表" : "Bullet List"}>
            <button
              onClick={() => editorRef.current?.prefixCurrentLine("- ")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "有序列表" : "Numbered List"}>
            <button
              onClick={() => editorRef.current?.prefixCurrentLine("1. ")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "待办清单" : "Checklist"}>
            <button
              onClick={() => editorRef.current?.prefixCurrentLine("- [ ] ")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ListTodo className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "引用块" : "Blockquote"}>
            <button
              onClick={() => editorRef.current?.prefixCurrentLine("> ")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Quote className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {/* Callout Card Picker */}
          <div className="relative">
            <Tooltip label={isZh ? "插入彩色提示卡片 (Callout)" : "Insert Callout Card"}>
              <button
                onClick={() => setOpenMenu((m) => (m === "callout" ? null : "callout"))}
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {openMenu === "callout" && (
              <div className="absolute left-0 top-8 z-40 w-48 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1 space-y-0.5">
                {CALLOUT_TYPES.map((c) => (
                  <button
                    key={c.tag}
                    onClick={() => {
                      editorRef.current?.insertBlock(`> [!${c.tag}]\n> 在此处输入提示内容`);
                      setOpenMenu(null);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-primary)] cursor-pointer"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Code Block Language Picker */}
          <div className="relative">
            <Tooltip label={isZh ? "插入多语言代码块" : "Insert Code Block"}>
              <button
                onClick={() => setOpenMenu((m) => (m === "code" ? null : "code"))}
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <FileCode2 className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {openMenu === "code" && (
              <div className="absolute left-0 top-8 z-40 w-36 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1 space-y-0.5">
                {CODE_LANGS.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => {
                      if (l.id === "mermaid") {
                        editorRef.current?.insertBlock(
                          "```mermaid\nflowchart LR\n    A[\"开始\"] --> B[\"处理\"] --> C[\"完成\"]\n```"
                        );
                      } else {
                        editorRef.current?.insertBlock(`\`\`\`${l.id}\n// code\n\`\`\``);
                      }
                      setOpenMenu(null);
                    }}
                    className="w-full text-left px-2.5 py-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-primary)] font-mono cursor-pointer"
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Visual M x N Table Grid Picker */}
          <div className="relative">
            <Tooltip label={isZh ? "可视化插入表格" : "Insert Table Grid"}>
              <button
                onClick={() => setOpenMenu((m) => (m === "table" ? null : "table"))}
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <Table className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {openMenu === "table" && (
              <div className="absolute left-0 top-8 z-40 p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl space-y-1.5">
                <div className="text-[11px] text-[var(--text-muted)] text-center font-mono">
                  {tableHover.r} × {tableHover.c}
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {Array.from({ length: 36 }, (_, idx) => {
                    const r = Math.floor(idx / 6) + 1;
                    const c = (idx % 6) + 1;
                    const active = r <= tableHover.r && c <= tableHover.c;
                    return (
                      <div
                        key={idx}
                        onMouseEnter={() => setTableHover({ r, c })}
                        onClick={() => insertTable(r, c)}
                        className={`w-4 h-4 rounded-xs border cursor-pointer ${
                          active
                            ? "bg-[var(--accent)] border-[var(--accent)]"
                            : "bg-[var(--bg-app)] border-[var(--border-subtle)]"
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <Tooltip label={isZh ? "插入 LaTeX 数学公式" : "Insert Math Formula"}>
            <button
              onClick={() =>
                editorRef.current?.insertBlock("$$\nE = mc^2\n$$")
              }
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Sigma className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "插入超链接" : "Insert Link"}>
            <button
              onClick={() => editorRef.current?.wrapSelection("[", "](https://)", "链接文字")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "插入分割线" : "Horizontal Rule"}>
            <button
              onClick={() => editorRef.current?.insertBlock("---")}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          </Tooltip>

          {/* Per-Note Quick Reading Font Picker */}
          <div className="relative">
            <Tooltip label={isZh ? "切换当前笔记阅读字体" : "Note Reading Font"}>
              <button
                onClick={() => setOpenMenu((m) => (m === "font" ? null : "font"))}
                className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
              >
                <Type className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            {openMenu === "font" && (
              <div className="absolute left-0 top-8 z-40 w-48 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-xl p-1 space-y-0.5">
                <button
                  onClick={() => {
                    setNoteFontId("default");
                    setOpenMenu(null);
                  }}
                  className={`w-full text-left px-2.5 py-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer ${
                    noteFontId === "default" ? "text-[var(--accent)] font-medium" : ""
                  }`}
                >
                  {isZh ? "跟随全局设置" : "Follow Global"}
                </button>
                {PROSE_FONTS.map((pf) => (
                  <button
                    key={pf.id}
                    style={{ fontFamily: pf.stack }}
                    onClick={() => {
                      setNoteFontId(pf.id);
                      setOpenMenu(null);
                    }}
                    className={`w-full text-left px-2.5 py-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer ${
                      noteFontId === pf.id ? "text-[var(--accent)] font-medium" : ""
                    }`}
                  >
                    {pf.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Zoom Pill + Stats + Wide Mode + Export HTML/PDF + Focus Mode + View Switcher */}
        <div className="flex items-center gap-1.5 shrink-0">
          {Math.abs(mdZoom - 1) > 0.01 && (
            <Tooltip label={isZh ? "点击重置缩放 100% (⌘0)" : "Click to reset zoom 100% (⌘0)"}>
              <button
                onClick={() => setMdZoom(1)}
                className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] font-mono text-[11px] font-medium hover:opacity-85 cursor-pointer"
              >
                {Math.round(mdZoom * 100)}%
              </button>
            </Tooltip>
          )}
          <span className="hidden lg:inline text-[11px] text-[var(--text-muted)] font-mono">
            {stats.chars} {t.statusChars} · ~{stats.mins}m
          </span>

          <Tooltip
            label={
              wideMode
                ? isZh
                  ? "宽屏自适应（点击切换居中窄栏）"
                  : "Full Width (click for centered column)"
                : isZh
                  ? "居中窄栏（点击切换宽屏自适应）"
                  : "Centered Column (click for full width)"
            }
          >
            <button
              onClick={() => setWideMode((v) => !v)}
              className={`p-1.5 rounded cursor-pointer ${
                wideMode
                  ? "bg-[var(--bg-active)] text-[var(--accent)]"
                  : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
              }`}
            >
              {wideMode ? (
                <FoldHorizontal className="w-3.5 h-3.5" />
              ) : (
                <UnfoldHorizontal className="w-3.5 h-3.5" />
              )}
            </button>
          </Tooltip>

          <Tooltip label={isZh ? "一键复制为富文本（适配公众号 / 邮件 / Word）" : "Copy as Rich Text (WeChat / Email / Word)"}>
            <button
              onClick={handleCopyRichText}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "免费导出独立 HTML 网页" : "Export Standalone HTML"}>
            <button
              onClick={handleExportHtml}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={isZh ? "免费打印 / 导出矢量 PDF" : "Print / Export PDF"}>
            <button
              onClick={handlePrintPdf}
              className="p-1.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
          </Tooltip>
          {onToggleFocusMode && (
            <Tooltip label={isZh ? "专注写作模式" : "Focus Mode"}>
              <button
                onClick={onToggleFocusMode}
                className={`p-1.5 rounded cursor-pointer ${
                  focusMode
                    ? "bg-[var(--bg-active)] text-[var(--accent)]"
                    : "hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]"
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          )}

          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] shrink-0">
            <Tooltip label={isZh ? "实时渲染" : "Live WYSIWYG"}>
              <button
                onClick={() => setViewMode("live")}
                className={`p-1 rounded transition cursor-pointer ${
                  viewMode === "live"
                    ? "bg-[var(--bg-surface)] text-[var(--accent)] shadow-2xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t.mdSplit}>
              <button
                onClick={() => setViewMode("split")}
                className={`p-1 rounded transition cursor-pointer ${
                  viewMode === "split"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t.mdPreview}>
              <button
                onClick={() => setViewMode("preview")}
                className={`p-1 rounded transition cursor-pointer ${
                  viewMode === "preview"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={t.mdSource}>
              <button
                onClick={() => setViewMode("source")}
                className={`p-1 rounded transition cursor-pointer ${
                  viewMode === "source"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Code className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>

      {/* Optional Editable Title Bar (Adapts seamlessly to full-width, centered & Word-style page zoom) */}
      {onRenameTitle && (
        <div
          className={`np-no-print pt-3 pb-2 border-b border-[var(--border-subtle)]/60 shrink-0 ${
            isZoomedOut ? "bg-[var(--bg-app)]" : "bg-[var(--bg-surface)]"
          }`}
        >
          <div
            style={
              isZoomed
                ? {
                    zoom: mdZoom,
                    width: `${lockedPageWidthPx}px`,
                    marginLeft: isZoomedOut ? "auto" : "0px",
                    marginRight: isZoomedOut ? "auto" : "0px",
                  }
                : undefined
            }
            className={
              isZoomed
                ? "px-9"
                : viewMode === "live" && !wideMode
                  ? "max-w-[820px] mx-auto px-9"
                  : "px-9"
            }
          >
            <input
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitleRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  commitTitleRename();
                  editorRef.current?.focus();
                }
              }}
              placeholder={isZh ? "无标题" : "Untitled"}
              style={proseFontOverride ? { fontFamily: proseFontOverride } : undefined}
              className="w-full bg-transparent text-2xl font-bold text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/50 outline-none"
            />
          </div>
        </div>
      )}

      {/* Editor & Preview Area */}
      <div ref={bodyRef} className="flex-1 min-h-0 flex">
        {(viewMode === "live" || viewMode === "source" || viewMode === "split") && (
          <div
            className={`${viewMode === "live" ? "np-print-article" : "np-no-print"} h-full min-w-0 ${
              viewMode === "split"
                ? "w-1/2 border-r border-[var(--border-subtle)]"
                : "w-full"
            }`}
          >
            <CodeEditor
              ref={editorRef}
              value={value}
              ext="md"
              theme={theme}
              filePath={filePath}
              persistKey={posKey}
              jumpLine={jumpLine}
              jumpNonce={jumpNonce}
              editorSettings={editorSettings}
              isSecondary={isSecondary}
              readOnly={readOnly}
              reviewComments={reviewComments}
              reviewVisible={reviewVisible}
              activeReviewCommentId={activeReviewCommentId}
              onAddLineReview={onAddLineReview}
              onSelectReviewComment={onSelectReviewComment}
              pluginContextActions={pluginContextActions}
              liveMarkdown={viewMode === "live"}
              proseFontOverride={proseFontOverride}
              onLiveImageClick={setLightboxSrc}
              onChange={onChange}
              onSave={onSave}
              onCloseTab={onCloseTab}
              onVimModeChange={onVimModeChange}
              onCursorChange={onCursorChange}
              onPasteImage={onPasteImage}
            />
          </div>
        )}

        {(viewMode === "preview" || viewMode === "split") && (
          <div
            ref={(el) => {
              previewScrollRef.current = el;
              if (el && !previewRestoredRef.current) {
                previewRestoredRef.current = true;
                const saved = getViewPosition(posKey);
                if (saved && typeof saved.previewScrollTop === "number" && saved.previewScrollTop > 0) {
                  const targetTop = saved.previewScrollTop;
                  requestAnimationFrame(() => {
                    if (previewScrollRef.current) {
                      previewScrollRef.current.scrollTop = targetTop;
                    }
                  });
                }
              }
            }}
            onScroll={(e) => {
              if (previewRestoredRef.current && posKey) {
                saveViewPosition(posKey, { previewScrollTop: e.currentTarget.scrollTop });
              }
            }}
            onClick={handlePreviewClick}
            className={`np-print-article h-full overflow-auto ${
              isZoomedOut ? "bg-[var(--bg-app)]" : "bg-[var(--bg-surface)]"
            } ${viewMode === "split" ? "w-1/2 px-6 py-5" : "w-full px-8 py-6"}`}
          >
            <article
              style={{
                ...(proseFontOverride ? { fontFamily: proseFontOverride } : {}),
                ...(isZoomed
                  ? {
                      zoom: mdZoom,
                      width: `${lockedPageWidthPx}px`,
                      marginLeft: isZoomedOut ? "auto" : "0px",
                      marginRight: isZoomedOut ? "auto" : "0px",
                      ...(isZoomedOut
                        ? {
                            backgroundColor: "var(--bg-surface)",
                            padding: "28px 36px 64px 36px",
                            borderRadius: "10px",
                            boxShadow:
                              "0 2px 14px rgba(15, 23, 42, 0.08), 0 0 0 1px var(--border-subtle)",
                          }
                        : {}),
                    }
                  : {}),
              }}
              className={
                isZoomed
                  ? "np-prose"
                  : wideMode
                    ? "np-prose w-full"
                    : "np-prose max-w-3xl mx-auto"
              }
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          </div>
        )}
      </div>

      {/* Click-to-zoom Image / Mermaid Diagram Lightbox */}
      {lightboxSrc && (
        <div
          onClick={() => setLightboxSrc(null)}
          onWheel={(e) => {
            if (!e.ctrlKey && !e.metaKey) return;
            e.preventDefault();
            setLightboxZoom((z) =>
              Math.max(0.4, Math.min(4, Math.round((z + (e.deltaY < 0 ? 0.2 : -0.2)) * 100) / 100))
            );
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex flex-col items-center justify-center p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="mb-3 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-lg text-xs text-[var(--text-primary)] select-none"
          >
            <button
              type="button"
              onClick={() => setLightboxZoom((z) => Math.max(0.4, Math.round((z - 0.25) * 100) / 100))}
              className="px-2 py-0.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => setLightboxZoom(1)}
              className="px-2 py-0.5 rounded hover:bg-[var(--bg-hover)] font-mono cursor-pointer"
            >
              {Math.round(lightboxZoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setLightboxZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}
              className="px-2 py-0.5 rounded hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              +
            </button>
            <span className="w-px h-3.5 bg-[var(--border-subtle)] mx-1" />
            <button
              type="button"
              onClick={() => setLightboxSrc(null)}
              className="px-2 py-0.5 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
            >
              {isZh ? "关闭 (Esc)" : "Close (Esc)"}
            </button>
          </div>
          <div
            onClick={(e) => e.stopPropagation()}
            className={`max-w-[94vw] max-h-[84vh] overflow-auto rounded-xl shadow-2xl ${
              lightboxSrc.startsWith("data:image/svg+xml")
                ? "bg-[var(--bg-surface)] border border-[var(--border-strong)] p-6"
                : ""
            }`}
          >
            <img
              src={lightboxSrc}
              alt=""
              style={{
                transform: lightboxZoom === 1 ? undefined : `scale(${lightboxZoom})`,
                transformOrigin: "top left",
              }}
              className="max-w-full max-h-[78vh] rounded-lg object-contain transition-transform duration-100"
            />
          </div>
        </div>
      )}
    </div>
  );
};
