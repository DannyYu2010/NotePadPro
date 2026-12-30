import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  X,
  Puzzle,
  Download,
  Trash2,
  FolderOpen,
  FileArchive,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Plus,
  Globe,
  ExternalLink,
  Search,
  Play,
} from "lucide-react";
import { PluginIcon } from "./PluginIcon";
import {
  pickFilesDialog,
  pickFolderDialog,
  pluginInstallFiles,
  pluginInstallFromFolder,
  pluginInstallFromZip,
  pluginInstallFromZipBase64,
  type InstalledPluginPayload,
} from "../api/tauri";
import {
  downloadRegistryPluginFiles,
  fetchAllRegistryPlugins,
  isNewerSemver,
  loadCustomRegistries,
  saveCustomRegistries,
  type CustomRegistrySource,
  type RegistryPluginEntry,
} from "../plugins/officialCatalog";
import { useI18n } from "../i18n";

interface PluginCenterModalProps {
  open: boolean;
  onClose: () => void;
  installed: InstalledPluginPayload[];
  safeMode: boolean;
  onToggleSafeMode: (enabled: boolean) => void;
  onInstalledChanged: () => Promise<void>;
  onToggleEnabled: (pluginId: string, enabled: boolean) => Promise<void>;
  onReloadLocal: (pluginId: string) => Promise<void>;
  onUninstall: (pluginId: string, clearStorage: boolean) => Promise<void>;
  onOpenPlugin: (pluginId: string) => void;
  onNotify: (msg: string) => void;
}

type CenterTab = "market" | "installed" | "sources";

const PERM_LABELS: Record<string, { zh: string; en: string; risk: "low" | "med" }> = {
  "editor:read": { zh: "读取文档", en: "Read Editor", risk: "low" },
  "editor:write": { zh: "修改文档", en: "Write Editor", risk: "low" },
  "ui:action": { zh: "工具栏入口", en: "Toolbar Button", risk: "low" },
  "ui:panel": { zh: "自定义面板", en: "Custom Panel", risk: "low" },
  "fs:workspace": { zh: "读写本地文件/目录", en: "Local Files/Folders", risk: "med" },
  "vcs:git": { zh: "受控 Git 命令", en: "Controlled Git CLI", risk: "med" },
  "vcs:svn": { zh: "受控 SVN 命令", en: "Controlled SVN CLI", risk: "med" },
  "db:mysql": { zh: "原生 MySQL/MariaDB/OB 连接", en: "Native MySQL/MariaDB/OB", risk: "med" },
  "net:fetch": { zh: "访问网络", en: "Network", risk: "med" },
};

function renderPluginIcon(icon?: string | null) {
  return <PluginIcon icon={icon} className="w-4 h-4" />;
}

export const PluginCenterModal: React.FC<PluginCenterModalProps> = ({
  open,
  onClose,
  installed,
  safeMode,
  onToggleSafeMode,
  onInstalledChanged,
  onToggleEnabled,
  onReloadLocal,
  onUninstall,
  onOpenPlugin,
  onNotify,
}) => {
  const { resolvedLang } = useI18n();
  const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";

  const [tab, setTab] = useState<CenterTab>("market");
  const [query, setQuery] = useState("");
  const [marketEntries, setMarketEntries] = useState<RegistryPluginEntry[]>([]);
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearStorageOnUninstall, setClearStorageOnUninstall] = useState(true);

  // Custom third-party registries
  const [customRegistries, setCustomRegistries] =
    useState<CustomRegistrySource[]>(loadCustomRegistries);
  const [newRegName, setNewRegName] = useState("");
  const [newRegUrl, setNewRegUrl] = useState("");

  const installedById = useMemo(
    () => new Map(installed.map((p) => [p.manifest.id, p])),
    [installed]
  );

  const loadMarket = useCallback(async () => {
    setLoadingMarket(true);
    try {
      const { entries } = await fetchAllRegistryPlugins();
      setMarketEntries(entries);
    } finally {
      setLoadingMarket(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      loadMarket();
    }
  }, [open, loadMarket]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filteredMarket = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return marketEntries;
    return marketEntries.filter(
      (e) =>
        e.id.toLowerCase().includes(q) ||
        e.name.toLowerCase().includes(q) ||
        (e.nameEn || "").toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        (e.descriptionEn || "").toLowerCase().includes(q)
    );
  }, [marketEntries, query]);

  if (!open) return null;

  const handleInstallFromMarket = async (entry: RegistryPluginEntry) => {
    setBusyId(entry.id);
    try {
      const downloaded = await downloadRegistryPluginFiles(entry);
      if (downloaded.kind === "zipBase64") {
        await pluginInstallFromZipBase64(downloaded.zipBase64, entry.source);
      } else {
        await pluginInstallFiles({
          manifestJson: downloaded.manifestJson,
          code: downloaded.code,
          css: downloaded.css ?? null,
          source: entry.source,
        });
      }
      await onInstalledChanged();
      onNotify(
        isZh
          ? `已安装并启用插件「${entry.name}」`
          : `Installed & enabled "${entry.nameEn || entry.name}"`
      );
    } catch (err) {
      onNotify(isZh ? `安装插件失败: ${err}` : `Install failed: ${err}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleImportZip = async () => {
    const picked = await pickFilesDialog(
      isZh ? "选择本地插件包 (.zip / .npplugin)" : "Select Plugin Archive (.zip / .npplugin)",
      ["zip", "npplugin"],
      false
    );
    if (!picked || picked.length === 0) return;
    setBusyId("__import_zip__");
    try {
      const res = await pluginInstallFromZip(picked[0], "local");
      await onInstalledChanged();
      onNotify(
        isZh
          ? `已导入本地插件「${res.manifest.name}」`
          : `Imported local plugin "${res.manifest.name}"`
      );
      setTab("installed");
    } catch (err) {
      onNotify(isZh ? `导入插件包失败: ${err}` : `Import failed: ${err}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleImportFolder = async () => {
    const dir = await pickFolderDialog(
      isZh ? "选择本地插件开发目录（需含 manifest.json）" : "Select Plugin Folder (with manifest.json)"
    );
    if (!dir) return;
    setBusyId("__import_dir__");
    try {
      const res = await pluginInstallFromFolder(dir);
      await onInstalledChanged();
      onNotify(
        isZh
          ? `已加载本地开发插件「${res.manifest.name}」（支持热重载）`
          : `Loaded local dev plugin "${res.manifest.name}"`
      );
      setTab("installed");
    } catch (err) {
      onNotify(isZh ? `加载插件目录失败: ${err}` : `Load folder failed: ${err}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleAddRegistry = () => {
    const url = newRegUrl.trim();
    if (!/^https?:\/\/.+/i.test(url)) {
      onNotify(isZh ? "请输入合法的 http/https 插件库 JSON 地址" : "Enter a valid http/https registry JSON URL");
      return;
    }
    const name = newRegName.trim() || new URL(url).hostname;
    const next: CustomRegistrySource[] = [
      ...customRegistries.filter((r) => r.url !== url),
      { id: `reg-${Date.now()}`, name, url },
    ];
    setCustomRegistries(next);
    saveCustomRegistries(next);
    setNewRegName("");
    setNewRegUrl("");
    onNotify(isZh ? `已添加第三方插件源「${name}」` : `Added plugin source "${name}"`);
    loadMarket();
  };

  const handleRemoveRegistry = (id: string) => {
    const next = customRegistries.filter((r) => r.id !== id);
    setCustomRegistries(next);
    saveCustomRegistries(next);
    loadMarket();
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4 select-none"
    >
      <div className="w-full max-w-[760px] h-[560px] max-h-[88vh] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
              <Puzzle className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                {isZh ? "插件中心" : "Plugin Center"}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isZh
                  ? "按需安装极轻官方插件、接入第三方插件库或加载本地自研插件"
                  : "Install lightweight official plugins, add third-party registries, or sideload local plugins"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div className="px-5 py-2 bg-[var(--bg-sidebar)]/60 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0 text-xs">
          <div className="flex items-center gap-1">
            {(
              [
                { id: "market", label: isZh ? `插件市场 (${marketEntries.length})` : `Marketplace (${marketEntries.length})` },
                { id: "installed", label: isZh ? `已安装 (${installed.length})` : `Installed (${installed.length})` },
                { id: "sources", label: isZh ? "第三方源 & 本地导入" : "Sources & Sideload" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  tab === item.id
                    ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === "market" && (
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus-within:border-[var(--accent)]">
                <Search className="w-3 h-3 text-[var(--text-muted)]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={isZh ? "搜索插件..." : "Search plugins..."}
                  className="w-36 bg-transparent text-xs text-[var(--text-primary)] outline-none"
                />
              </div>
              <button
                onClick={loadMarket}
                disabled={loadingMarket}
                title={isZh ? "刷新插件库" : "Refresh"}
                className="p-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMarket ? "animate-spin" : ""}`} />
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs">
          {safeMode && (
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/12 border border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  {isZh
                    ? "当前处于安全模式，所有已安装插件已暂时停用。"
                    : "Safe Mode is active — all plugins are paused."}
                </span>
              </div>
              <button
                onClick={() => onToggleSafeMode(false)}
                className="px-2.5 py-1 rounded-md bg-amber-500 text-white text-[11px] font-medium cursor-pointer shrink-0"
              >
                {isZh ? "退出安全模式" : "Exit Safe Mode"}
              </button>
            </div>
          )}

          {/* TAB 1: MARKETPLACE */}
          {tab === "market" && (
            <div className="space-y-3">
              {filteredMarket.map((entry) => {
                const inst = installedById.get(entry.id);
                const isBusy = busyId === entry.id;
                const displayName = isZh ? entry.name : entry.nameEn || entry.name;
                const displayDesc = isZh
                  ? entry.description
                  : entry.descriptionEn || entry.description;
                const hasUpdate = Boolean(inst && isNewerSemver(entry.version, inst.manifest.version));

                return (
                  <div
                    key={entry.id}
                    className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] flex flex-col gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 mt-0.5">
                          {renderPluginIcon(entry.icon)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                              {displayName}
                            </span>
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                              v{entry.version}
                            </span>
                            {entry.source === "official" ? (
                              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium">
                                <ShieldCheck className="w-3 h-3" />
                                {isZh ? "官方极轻" : "Official"}
                              </span>
                            ) : (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-500/15 text-[var(--text-muted)]">
                                {entry.registryName}
                              </span>
                            )}
                            {entry.approxSizeKb && (
                              <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                ~{entry.approxSizeKb} KB
                              </span>
                            )}
                            {hasUpdate && inst && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400 font-medium font-mono">
                                {isZh
                                  ? `有更新 v${inst.manifest.version} → v${entry.version}`
                                  : `Update v${inst.manifest.version} → v${entry.version}`}
                              </span>
                            )}
                            {inst && !inst.enabled && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-medium">
                                {isZh ? "已禁用" : "Disabled"}
                              </span>
                            )}
                          </div>
                          <p className="text-[11.5px] text-[var(--text-secondary)] mt-1 leading-relaxed">
                            {displayDesc}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {inst ? (
                          <>
                            {inst.enabled && !safeMode && (
                              <button
                                onClick={() => {
                                  onOpenPlugin(entry.id);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                {isZh ? "打开" : "Open"}
                              </button>
                            )}
                            <button
                              disabled={isBusy}
                              onClick={() => onToggleEnabled(entry.id, !inst.enabled)}
                              title={
                                inst.enabled
                                  ? isZh
                                    ? "禁用后将从顶部导航栏、右键菜单与文件接管中隐藏"
                                    : "Disable plugin and hide from toolbar"
                                  : isZh
                                  ? "重新启用此插件"
                                  : "Enable plugin"
                              }
                              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                                inst.enabled
                                  ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-amber-500 hover:text-amber-600"
                                  : "border-emerald-500/50 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                              }`}
                            >
                              {inst.enabled
                                ? isZh
                                  ? "禁用"
                                  : "Disable"
                                : isZh
                                ? "启用"
                                : "Enable"}
                            </button>
                            {hasUpdate && (
                              <button
                                disabled={isBusy}
                                onClick={() => handleInstallFromMarket(entry)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-medium cursor-pointer shadow-2xs transition-colors"
                              >
                                <Download className="w-3 h-3" />
                                {isZh ? "更新" : "Update"}
                              </button>
                            )}
                            <button
                              disabled={isBusy}
                              onClick={() => onUninstall(entry.id, clearStorageOnUninstall)}
                              className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-red-500 hover:border-red-400 cursor-pointer"
                              title={isZh ? "卸载插件" : "Uninstall"}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            disabled={isBusy}
                            onClick={() => handleInstallFromMarket(entry)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium disabled:opacity-50 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {isBusy
                              ? isZh
                                ? "安装中..."
                                : "Installing..."
                              : isZh
                              ? "安装"
                              : "Install"}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Permissions */}
                    {entry.permissions.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1.5 pl-12">
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {isZh ? "权限：" : "Permissions:"}
                        </span>
                        {entry.permissions.map((p) => {
                          const info = PERM_LABELS[p];
                          return (
                            <span
                              key={p}
                              className={`text-[10px] px-1.5 py-0.5 rounded border ${
                                info?.risk === "med"
                                  ? "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                              }`}
                            >
                              {info ? (isZh ? info.zh : info.en) : p}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 2: INSTALLED */}
          {tab === "installed" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
                <label className="flex items-center gap-2 cursor-pointer text-[11px] text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={clearStorageOnUninstall}
                    onChange={(e) => setClearStorageOnUninstall(e.target.checked)}
                  />
                  {isZh ? "卸载时同步清理该插件的本地配置数据" : "Clear plugin storage when uninstalling"}
                </label>
                <button
                  onClick={() => onToggleSafeMode(!safeMode)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                    safeMode
                      ? "border-amber-500 bg-amber-500/15 text-amber-600 font-medium"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {safeMode
                    ? isZh
                      ? "安全模式：已开启"
                      : "Safe Mode: ON"
                    : isZh
                    ? "安全模式（一键暂停全部）"
                    : "Safe Mode"}
                </button>
              </div>

              {installed.length === 0 ? (
                <div className="py-14 text-center text-[var(--text-muted)] space-y-2">
                  <Puzzle className="w-8 h-8 mx-auto opacity-35" />
                  <div>{isZh ? "尚未安装任何插件" : "No plugins installed yet"}</div>
                  <button
                    onClick={() => setTab("market")}
                    className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs cursor-pointer"
                  >
                    {isZh ? "去插件市场逛逛" : "Browse Marketplace"}
                  </button>
                </div>
              ) : (
                installed.map((item) => {
                  const m = item.manifest;
                  const kb = Math.max(1, Math.round(item.sizeBytes / 1024));
                  return (
                    <div
                      key={m.id}
                      className="p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
                          {renderPluginIcon(m.icon)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {isZh ? m.name : m.nameEn || m.name}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              v{m.version} · {kb} KB
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                              {item.source === "official"
                                ? isZh
                                  ? "官方"
                                  : "Official"
                                : item.devSourcePath
                                ? isZh
                                  ? "本地开发"
                                  : "Local Dev"
                                : isZh
                                ? "第三方/本地"
                                : "Local/3rd"}
                            </span>
                            {!item.enabled && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-medium">
                                {isZh ? "已禁用" : "Disabled"}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                            {isZh ? m.description : m.descriptionEn || m.description}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.enabled && !safeMode && (
                          <button
                            onClick={() => {
                              onOpenPlugin(m.id);
                              onClose();
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-medium cursor-pointer"
                          >
                            {isZh ? "打开" : "Open"}
                          </button>
                        )}
                        {item.devSourcePath && (
                          <button
                            onClick={() => onReloadLocal(m.id)}
                            title={isZh ? "从开发目录热重载" : "Hot Reload"}
                            className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => onToggleEnabled(m.id, !item.enabled)}
                          title={
                            item.enabled
                              ? isZh
                                ? "禁用后将从顶部导航栏、右键菜单与文件接管中移除"
                                : "Disable and hide from toolbar"
                              : isZh
                              ? "重新启用插件"
                              : "Enable plugin"
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                            item.enabled
                              ? "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-amber-500 hover:text-amber-600"
                              : "border-emerald-500/50 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                          }`}
                        >
                          {item.enabled
                            ? isZh
                              ? "禁用"
                              : "Disable"
                            : isZh
                            ? "启用"
                            : "Enable"}
                        </button>
                        <button
                          onClick={() => onUninstall(m.id, clearStorageOnUninstall)}
                          title={isZh ? "彻底卸载" : "Uninstall"}
                          className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-red-500 hover:border-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: THIRD-PARTY REGISTRIES & LOCAL SIDELOAD */}
          {tab === "sources" && (
            <div className="space-y-4">
              {/* Local Sideload / Self-Developed */}
              <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                <div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {isZh ? "导入第三方插件或自研插件" : "Sideload Third-Party or Custom Plugin"}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {isZh
                      ? "支持导入包含 manifest.json + main.js 的 .zip/.npplugin 插件包，或直接加载本地开发文件夹（支持一键热重载）。"
                      : "Import a .zip/.npplugin package containing manifest.json + main.js, or load a local dev folder with hot-reload."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    disabled={busyId !== null}
                    onClick={handleImportZip}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <FileArchive className="w-3.5 h-3.5" />
                    {isZh ? "从本地 .zip / .npplugin 导入" : "Import .zip / .npplugin"}
                  </button>
                  <button
                    disabled={busyId !== null}
                    onClick={handleImportFolder}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    {isZh ? "加载本地插件文件夹（开发模式）" : "Load Local Plugin Folder (Dev)"}
                  </button>
                </div>
              </section>

              {/* Custom Third-Party Registries */}
              <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {isZh ? "第三方插件库源（Registry URLs）" : "Third-Party Plugin Registries"}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {isZh
                        ? "添加团队内网或社区维护的 registry.json 链接，添加后会自动出现在「插件市场」中。"
                        : "Add community or private intranet registry.json URLs to browse & install plugins directly in Marketplace."}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={newRegName}
                    onChange={(e) => setNewRegName(e.target.value)}
                    placeholder={isZh ? "源名称（如：团队插件库）" : "Name (e.g. Team Plugins)"}
                    className="w-40 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent)] text-xs text-[var(--text-primary)] outline-none"
                  />
                  <input
                    value={newRegUrl}
                    onChange={(e) => setNewRegUrl(e.target.value)}
                    placeholder="https://example.com/plugins/registry.json"
                    className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] focus:border-[var(--accent)] text-xs font-mono text-[var(--text-primary)] outline-none"
                  />
                  <button
                    onClick={handleAddRegistry}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {isZh ? "添加源" : "Add"}
                  </button>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Globe className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span className="font-medium text-[var(--text-primary)] shrink-0">
                        {isZh ? "NotePadPro 官方插件库" : "Official Registry"}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                        github.com/DannyYu2010/NotePadPro/plugins/registry.json
                      </span>
                    </div>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-600 shrink-0">
                      {isZh ? "内置默认" : "Default"}
                    </span>
                  </div>

                  {customRegistries.map((reg) => (
                    <div
                      key={reg.id}
                      className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        <span className="font-medium text-[var(--text-primary)] shrink-0">
                          {reg.name}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--text-muted)] truncate">
                          {reg.url}
                        </span>
                      </div>
                      <button
                        onClick={() => handleRemoveRegistry(reg.id)}
                        className="p-1 rounded text-[var(--text-muted)] hover:text-red-500 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
