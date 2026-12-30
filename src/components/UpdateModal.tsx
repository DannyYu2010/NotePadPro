import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useI18n } from "../i18n";
import { openExternalUrl } from "../api/tauri";
import {
  formatBytes,
  GITHUB_RELEASES_PAGE_URL,
  relaunchApp,
  type UpdateReleaseInfo,
} from "../utils/updater";

interface UpdateModalProps {
  release: UpdateReleaseInfo | null;
  onClose: () => void;
  onSkipVersion: (version: string) => void;
  onBeforeRelaunch?: () => Promise<boolean>;
}

type InstallPhase = "idle" | "downloading" | "installing" | "restarting" | "error";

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
  onBeforeRelaunch,
}) => {
  const { resolvedLang } = useI18n();
  const [phase, setPhase] = useState<InstallPhase>("idle");
  const [downloadedBytes, setDownloadedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setPhase("idle");
    setDownloadedBytes(0);
    setTotalBytes(null);
    setErrorMsg(null);
  }, [release?.latestVersion]);

  if (!release) return null;

  const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";
  const displayNotes = pickLocalizedReleaseNotes(release.body, isZh);
  const publishedDate = release.publishedAt
    ? new Date(release.publishedAt).toLocaleDateString()
    : "";
  const canAutoInstall = Boolean(release.nativeUpdate);
  const busy = phase === "downloading" || phase === "installing" || phase === "restarting";
  const pct =
    totalBytes && totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : null;

  const handleAutoUpdate = async () => {
    const updater = release.nativeUpdate;
    if (!updater) {
      const target = release.recommendedAsset?.downloadUrl || release.releaseUrl;
      await openExternalUrl(target);
      onClose();
      return;
    }

    setPhase("downloading");
    setDownloadedBytes(0);
    setTotalBytes(null);
    setErrorMsg(null);

    try {
      let acc = 0;
      await updater.downloadAndInstall((event) => {
        if (event.event === "Started") {
          setTotalBytes(event.data.contentLength ?? null);
          acc = 0;
          setDownloadedBytes(0);
        } else if (event.event === "Progress") {
          acc += event.data.chunkLength;
          setDownloadedBytes(acc);
        } else if (event.event === "Finished") {
          setPhase("installing");
        }
      });

      setPhase("restarting");
      setTimeout(async () => {
        if (onBeforeRelaunch) {
          const ok = await onBeforeRelaunch();
          if (!ok) return;
        }
        relaunchApp().catch(() => {
          // If auto-relaunch is blocked by OS, the manual Restart button remains visible
        });
      }, 450);
    } catch (err) {
      setPhase("error");
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleManualFallback = async () => {
    const target = release.recommendedAsset?.downloadUrl || release.releaseUrl || GITHUB_RELEASES_PAGE_URL;
    await openExternalUrl(target);
  };

  const handleViewReleases = async () => {
    await openExternalUrl(release.releaseUrl || GITHUB_RELEASES_PAGE_URL);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-[470px] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden flex flex-col">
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
          {!busy && (
            <button
              onClick={onClose}
              className="p-1 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              title={isZh ? "关闭" : "Close"}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 space-y-3.5 text-xs">
          {canAutoInstall && phase === "idle" && (
            <div className="px-3 py-2 rounded-xl bg-emerald-500/8 border border-emerald-500/25 flex items-center gap-2 text-[11px] text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {isZh
                  ? "支持应用内静默后台更新：自动下载、Ed25519 校验签名、自动替换安装并重启，无需跳网页或手动安装。"
                  : "In-app auto-update ready: background download, Ed25519 verification, silent install & restart."}
              </span>
            </div>
          )}

          {!canAutoInstall && release.recommendedAsset && phase === "idle" && (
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

          {!canAutoInstall && !release.recommendedAsset && phase === "idle" && (
            <div className="px-3 py-2 rounded-xl bg-amber-500/8 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300">
              {isZh
                ? "当前系统/架构的安装包可能仍在构建上传中，请稍后重试或点击下方前往发布页手动选择。"
                : "Installer for your OS/architecture may still be uploading. Retry shortly or open the Releases page."}
            </div>
          )}

          {/* Live Download / Install Progress Box */}
          {phase !== "idle" && (
            <div className="px-3.5 py-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] space-y-2">
              {phase === "downloading" && (
                <>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" />
                      {isZh ? "正在后台下载更新包..." : "Downloading update..."}
                    </span>
                    <span className="font-mono text-[var(--text-muted)]">
                      {pct !== null ? `${pct}%` : ""}
                      {downloadedBytes > 0
                        ? ` · ${formatBytes(downloadedBytes)}${
                            totalBytes ? ` / ${formatBytes(totalBytes)}` : ""
                          }`
                        : ""}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--border-subtle)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
                      style={{ width: `${pct !== null ? pct : 35}%` }}
                    />
                  </div>
                </>
              )}

              {phase === "installing" && (
                <div className="flex items-center gap-2 text-[11px] font-medium text-[var(--text-primary)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] shrink-0" />
                  <span>
                    {isZh
                      ? "下载完成，正在校验签名并自动替换安装..."
                      : "Verifying signature & installing silently..."}
                  </span>
                </div>
              )}

              {phase === "restarting" && (
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-2 font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {isZh
                      ? `已安装 ${release.tagName}，正在自动重启...`
                      : `Installed ${release.tagName}, restarting...`}
                  </span>
                  <button
                    onClick={async () => {
                      if (onBeforeRelaunch) {
                        const ok = await onBeforeRelaunch();
                        if (!ok) return;
                      }
                      relaunchApp().catch(() => {});
                    }}
                    className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-medium cursor-pointer"
                  >
                    {isZh ? "立即重启" : "Restart Now"}
                  </button>
                </div>
              )}

              {phase === "error" && (
                <div className="space-y-2">
                  <div className="flex items-start gap-2 text-[11px] text-rose-600 dark:text-rose-400">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-all">
                      {isZh
                        ? `后台更新失败：${errorMsg || "网络异常"}`
                        : `Auto-update failed: ${errorMsg || "Network error"}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleAutoUpdate}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {isZh ? "重试自动更新" : "Retry Auto-Update"}
                    </button>
                    <button
                      onClick={handleManualFallback}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] text-[11px] cursor-pointer hover:text-[var(--accent)]"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {isZh ? "手动下载备用" : "Manual Download"}
                    </button>
                  </div>
                </div>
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
            {!busy && (
              <>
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
              </>
            )}
            {busy && (
              <span className="text-[11px] text-[var(--text-muted)]">
                {isZh ? "更新期间请勿关闭程序" : "Please keep the app open during update"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!busy && (
              <button
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                {isZh ? "稍后提醒" : "Later"}
              </button>
            )}
            {phase !== "restarting" && (
              <button
                onClick={handleAutoUpdate}
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium hover:opacity-95 shadow-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {busy
                  ? isZh
                    ? "正在更新..."
                    : "Updating..."
                  : canAutoInstall
                  ? isZh
                    ? "立即自动更新并重启"
                    : "Update & Restart"
                  : isZh
                  ? "立即下载更新"
                  : "Download Update"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
