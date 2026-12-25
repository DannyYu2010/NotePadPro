import React from "react";
import { Download, ExternalLink, Sparkles, X } from "lucide-react";
import { useI18n } from "../i18n";
import { openExternalUrl } from "../api/tauri";
import {
  formatBytes,
  GITHUB_RELEASES_PAGE_URL,
  type UpdateReleaseInfo,
} from "../utils/updater";

interface UpdateModalProps {
  release: UpdateReleaseInfo | null;
  onClose: () => void;
  onSkipVersion: (version: string) => void;
}

function pickLocalizedReleaseNotes(body: string, isZh: boolean): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  const enMarker = /^###\s+English\s*$/im;
  const zhMarker = /^###\s+简体中文\s*$/im;
  const enMatch = trimmed.match(enMarker);
  const zhMatch = trimmed.match(zhMarker);
  if (!enMatch || !zhMatch || enMatch.index === undefined || zhMatch.index === undefined) {
    return trimmed;
  }
  const footerIdx = trimmed.indexOf("\n---\n", Math.max(enMatch.index, zhMatch.index));
  const endPos = footerIdx !== -1 ? footerIdx : trimmed.length;
  if (isZh) {
    const start = zhMatch.index + zhMatch[0].length;
    const stop = enMatch.index > zhMatch.index ? enMatch.index : endPos;
    return trimmed.slice(start, stop).trim();
  }
  const start = enMatch.index + enMatch[0].length;
  const stop = zhMatch.index > enMatch.index ? zhMatch.index : endPos;
  return trimmed.slice(start, stop).trim();
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  release,
  onClose,
  onSkipVersion,
}) => {
  const { resolvedLang } = useI18n();
  if (!release) return null;

  const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";
  const displayNotes = pickLocalizedReleaseNotes(release.body, isZh);
  const publishedDate = release.publishedAt
    ? new Date(release.publishedAt).toLocaleDateString()
    : "";

  const handleDownload = async () => {
    const target = release.recommendedAsset?.downloadUrl || release.releaseUrl;
    await openExternalUrl(target);
    onClose();
  };

  const handleViewReleases = async () => {
    await openExternalUrl(release.releaseUrl || GITHUB_RELEASES_PAGE_URL);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[460px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {isZh
                  ? `发现新版本 ${release.tagName}`
                  : `New Version Available (${release.tagName})`}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {isZh
                  ? `当前 v${release.currentVersion} → 最新 v${release.latestVersion}${publishedDate ? ` · ${publishedDate}` : ""}`
                  : `v${release.currentVersion} → v${release.latestVersion}${publishedDate ? ` · ${publishedDate}` : ""}`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            title={isZh ? "关闭" : "Close"}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-3.5 text-xs">
          {release.recommendedAsset && (
            <div className="px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
              <span className="text-[var(--text-secondary)] truncate font-mono text-[11px]">
                {release.recommendedAsset.name}
              </span>
              {release.recommendedAsset.size > 0 && (
                <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                  {formatBytes(release.recommendedAsset.size)}
                </span>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">
              {isZh ? "更新内容" : "What's New"}
            </div>
            <div className="max-h-[210px] overflow-y-auto rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] p-3 text-[12px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
              {displayNotes ||
                (isZh
                  ? "包含性能优化与问题修复，建议升级到最新版本。"
                  : "Includes improvements and bug fixes.")}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-app)]/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => onSkipVersion(release.latestVersion)}
              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {isZh ? "跳过此版本" : "Skip Version"}
            </button>
            <span className="text-[var(--border-strong)]">·</span>
            <button
              onClick={handleViewReleases}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors cursor-pointer"
            >
              {isZh ? "查看全部" : "All Releases"}
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              {isZh ? "稍后提醒" : "Later"}
            </button>
            <button
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium hover:opacity-95 shadow-sm cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isZh ? "立即下载更新" : "Download Update"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
