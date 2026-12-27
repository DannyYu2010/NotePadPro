import React, { useEffect, useState } from "react";
import { ExternalLink, FileText, Puzzle } from "lucide-react";
import { openPathExternally, readFileBase64 } from "../api/tauri";
import { useI18n } from "../i18n";

interface PdfReadOnlyWorkspaceProps {
  filePath: string;
  title: string;
  onOpenPluginCenter: () => void;
  onNotify: (msg: string) => void;
}

function base64ToBlobUrl(b64: string): string {
  const clean = b64.includes(",") ? b64.split(",")[1] : b64;
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: "application/pdf" });
  return URL.createObjectURL(blob);
}

/**
 * Zero-dependency Native PDF Read-Only Viewer:
 * - macOS (WKWebView / Apple PDFKit) & Windows (Edge WebView2) render PDF natively at 0 KB bundle cost.
 * - Installing the optional "PDF Studio" plugin automatically takes over with full editing, redaction, ink & merge!
 */
export const PdfReadOnlyWorkspace: React.FC<PdfReadOnlyWorkspaceProps> = ({
  filePath,
  title,
  onOpenPluginCenter,
  onNotify,
}) => {
  const { resolvedLang } = useI18n();
  const isZh = resolvedLang.startsWith("zh");
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isLinux =
    typeof navigator !== "undefined" &&
    /Linux/i.test(navigator.userAgent) &&
    !/Android/i.test(navigator.userAgent);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);

    readFileBase64(filePath)
      .then((b64) => {
        if (!active) return;
        createdUrl = base64ToBlobUrl(b64);
        setBlobUrl(createdUrl);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(String(err));
        setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [filePath]);

  return (
    <div className="h-full w-full flex flex-col bg-[var(--bg-app)]">
      {/* Compact Top Bar */}
      <div className="h-10 shrink-0 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="font-medium text-[var(--text-primary)] truncate">{title}</span>
          <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)] shrink-0">
            {isZh ? "原生只读" : "Read-Only"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={onOpenPluginCenter}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] font-medium transition-colors cursor-pointer"
          >
            <Puzzle className="w-3.5 h-3.5" />
            <span>{isZh ? "安装 PDF 工作室（编辑/批注/合并）" : "Install PDF Studio"}</span>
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

      {/* Viewer Body */}
      <div className="flex-1 min-h-0 relative">
        {loading && (
          <div className="h-full flex items-center justify-center text-xs text-[var(--text-muted)]">
            {isZh ? "正在加载 PDF..." : "Loading PDF..."}
          </div>
        )}

        {!loading && error && (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3">
            <div className="text-xs text-rose-500 max-w-md">{error}</div>
            <button
              onClick={() => openPathExternally(filePath).catch((e) => onNotify(String(e)))}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs cursor-pointer"
            >
              {isZh ? "用系统默认程序打开" : "Open with System Viewer"}
            </button>
          </div>
        )}

        {!loading && !error && isLinux && (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3.5">
            <FileText className="w-10 h-10 text-rose-500/80" />
            <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
            <p className="text-xs text-[var(--text-muted)] max-w-md leading-relaxed">
              {isZh
                ? "当前 Linux / 麒麟系统内置 WebView 不支持原生 PDF 渲染。你可以一键安装官方「PDF 工作室」插件在应用内阅读和直改，或直接调用系统文档查看器打开。"
                : "WebKitGTK does not embed native PDF rendering. Install the PDF Studio plugin or open with your system viewer."}
            </p>
            <div className="flex items-center gap-2">
              <button
                onClick={onOpenPluginCenter}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer"
              >
                <Puzzle className="w-3.5 h-3.5" />
                {isZh ? "安装 PDF 工作室插件" : "Install PDF Studio"}
              </button>
              <button
                onClick={() => openPathExternally(filePath).catch((e) => onNotify(String(e)))}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] text-xs cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {isZh ? "系统打开" : "Open External"}
              </button>
            </div>
          </div>
        )}

        {!loading && !error && !isLinux && blobUrl && (
          <iframe
            src={blobUrl}
            title={title}
            className="w-full h-full border-0 bg-[#525659]"
          />
        )}
      </div>
    </div>
  );
};
