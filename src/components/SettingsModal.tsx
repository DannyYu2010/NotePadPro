import React, { useEffect, useState } from "react";
import {
  X,
  SlidersHorizontal,
  Languages,
  Code2,
  HardDrive,
  Keyboard,
  Info,
  Sun,
  Moon,
  RotateCcw,
  Trash2,
  Check,
  RefreshCw,
  ExternalLink,
  Puzzle,
} from "lucide-react";
import { useI18n, type LangSetting } from "../i18n";
import { openExternalUrl } from "../api/tauri";
import { GITHUB_REPO_URL } from "../utils/updater";
import {
  DEFAULT_TYPOGRAPHY,
  EDITOR_FONTS,
  PROSE_FONTS,
  type TypographySettings,
} from "../utils/fonts";
import type { EditorSettings } from "../utils/editorSettings";
import type { ScratchRetention } from "./Sidebar";
import { THEME_PRESETS, type ThemePresetId } from "../utils/themes";

export type SettingsTabId =
  | "general"
  | "language"
  | "editor"
  | "storage"
  | "shortcuts"
  | "about";

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabId;
  onClose: () => void;
  // Theme & Language
  themePreset: ThemePresetId;
  onChangeThemePreset: (t: ThemePresetId) => void;
  // Typography
  typography: TypographySettings;
  onChangeTypography: React.Dispatch<React.SetStateAction<TypographySettings>>;
  // Editor
  editorSettings: EditorSettings;
  onChangeEditorSettings: React.Dispatch<React.SetStateAction<EditorSettings>>;
  // Scratchpad retention & cleanup
  scratchCount: number;
  scratchRetention: ScratchRetention;
  onChangeScratchRetention: (val: ScratchRetention) => void;
  onClearAllScratch: () => void;
  // Plugin Center jump
  onOpenPlugins?: () => void;
  // App updates
  appVersion: string;
  autoCheckUpdates: boolean;
  onChangeAutoCheckUpdates: (enabled: boolean) => void;
  checkingUpdate: boolean;
  updateStatusMessage: string | null;
  onCheckUpdatesNow: () => void;
}

const LANG_OPTIONS: { id: LangSetting; label: string }[] = [
  { id: "system", label: "" },
  { id: "zh-CN", label: "简体中文" },
  { id: "zh-TW", label: "繁體中文" },
  { id: "en", label: "English" },
  { id: "ja", label: "日本語" },
  { id: "de", label: "Deutsch" },
  { id: "fr", label: "Français" },
  { id: "es", label: "Español" },
  { id: "ar", label: "العربية" },
];

const APP_SHORTCUTS_ZH: { keys: string; desc: string }[] = [
  { keys: "⌘ / Ctrl + ,", desc: "打开设置菜单" },
  { keys: "Ctrl + Tab / ⇧+Tab", desc: "在最近打开的标签页间快速来回切换" },
  { keys: "⌘ / Ctrl + P", desc: "快速搜索文件名" },
  { keys: "⇧ + ⌘ / Ctrl + F", desc: "全局多文件正则 / 模糊搜索" },
  { keys: "⌘ / Ctrl + N", desc: "新建纯文本草稿标签" },
  { keys: "⌘ / Ctrl + S", desc: "保存当前文档" },
  { keys: "⌘ / Ctrl + \\", desc: "开启 / 关闭左右分屏" },
  { keys: "⌘ / Ctrl + B", desc: "展开 / 收起左侧边栏" },
  { keys: "⌘/Ctrl + 点击 / F12", desc: "跳转到变量/函数定义或头文件" },
  { keys: "⇧ + F12", desc: "查找符号全部引用" },
  { keys: "鼠标侧键 / Alt+←/→", desc: "代码跳转历史后退 / 前进" },
];

const APP_SHORTCUTS_EN: { keys: string; desc: string }[] = [
  { keys: "⌘ / Ctrl + ,", desc: "Open Settings" },
  { keys: "Ctrl + Tab / ⇧+Tab", desc: "Switch between recently used tabs (MRU)" },
  { keys: "⌘ / Ctrl + P", desc: "Quick open file" },
  { keys: "⇧ + ⌘ / Ctrl + F", desc: "Global regex / fuzzy search across files" },
  { keys: "⌘ / Ctrl + N", desc: "New plain-text scratchpad tab" },
  { keys: "⌘ / Ctrl + S", desc: "Save current document" },
  { keys: "⌘ / Ctrl + \\", desc: "Toggle split-screen view" },
  { keys: "⌘ / Ctrl + B", desc: "Toggle left sidebar" },
  { keys: "⌘/Ctrl + Click / F12", desc: "Go to definition / header" },
  { keys: "⇧ + F12", desc: "Find all references" },
  { keys: "Mouse Side / Alt+←/→", desc: "Navigate code history back / forward" },
];

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
      checked ? "bg-[var(--accent)]" : "bg-[var(--border-strong)]"
    }`}
  >
    <span
      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
        checked ? "translate-x-[18px]" : "translate-x-[3px]"
      }`}
    />
  </button>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = "general",
  onClose,
  themePreset,
  onChangeThemePreset,
  typography,
  onChangeTypography,
  editorSettings,
  onChangeEditorSettings,
  scratchCount,
  scratchRetention,
  onChangeScratchRetention,
  onClearAllScratch,
  onOpenPlugins,
  appVersion,
  autoCheckUpdates,
  onChangeAutoCheckUpdates,
  checkingUpdate,
  updateStatusMessage,
  onCheckUpdatesNow,
}) => {
  const { t, langSetting, setLangSetting, resolvedLang } = useI18n();
  const isZh = resolvedLang === "zh-CN" || resolvedLang === "zh-TW";
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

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

  if (!open) return null;

  const navItems: { id: SettingsTabId; label: string; icon: React.ReactNode }[] = [
    {
      id: "general",
      label: isZh ? "通用" : "General",
      icon: <SlidersHorizontal className="w-4 h-4" />,
    },
    {
      id: "language",
      label: isZh ? "语言与文字" : "Language & Fonts",
      icon: <Languages className="w-4 h-4" />,
    },
    {
      id: "editor",
      label: isZh ? "编辑器" : "Editor",
      icon: <Code2 className="w-4 h-4" />,
    },
    {
      id: "storage",
      label: isZh ? "草稿与存储" : "Drafts & Storage",
      icon: <HardDrive className="w-4 h-4" />,
    },
    {
      id: "shortcuts",
      label: isZh ? "快捷键" : "Shortcuts",
      icon: <Keyboard className="w-4 h-4" />,
    },
    {
      id: "about",
      label: isZh ? "关于" : "About",
      icon: <Info className="w-4 h-4" />,
    },
  ];

  const shortcutsList = isZh ? APP_SHORTCUTS_ZH : APP_SHORTCUTS_EN;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4 select-none"
    >
      <div className="w-full max-w-[740px] h-[560px] max-h-[86vh] rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] shadow-2xl flex overflow-hidden text-xs">
        {/* Left Navigation Rail */}
        <div className="w-48 shrink-0 bg-[var(--bg-sidebar)] border-r border-[var(--border-subtle)] p-3 flex flex-col">
          <div className="px-2 py-1.5 mb-2 text-sm font-semibold text-[var(--text-primary)]">
            {isZh ? "设置" : "Settings"}
          </div>
          <nav className="space-y-1 flex-1">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                </button>
              );
            })}
          </nav>
          <div className="px-2 pt-2 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
            {isZh ? "快捷键" : "Shortcut"}{" "}
            <kbd className="font-mono px-1 py-0.5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              ⌘,
            </kbd>{" "}
            {isZh ? "随时唤出" : "to toggle"}
          </div>
        </div>

        {/* Right Detail Panel */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="h-12 px-5 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {navItems.find((i) => i.id === activeTab)?.label}
            </span>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* TAB 1: General (Theme Background, Startup Updates, Plugins Shortcut) */}
            {activeTab === "general" && (
              <>
                {/* Theme / Background Color (8 Curated Presets) */}
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      {isZh ? "界面主题与配色" : "Theme & Color Palette"}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {isZh
                        ? "8 套精选浅色护眼与深色沉浸主题，整窗配色实时同步"
                        : "8 curated light and dark palettes synced across the entire workspace"}
                    </div>
                  </div>
                  {(["light", "dark"] as const).map((group) => {
                    const presets = THEME_PRESETS.filter((p) => p.polarity === group);
                    return (
                      <div key={group} className="space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                          {group === "light" ? (
                            <Sun className="w-3.5 h-3.5" />
                          ) : (
                            <Moon className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {group === "light"
                              ? isZh
                                ? "浅色与护眼"
                                : "Light & Eye-Care"
                              : isZh
                              ? "深色沉浸"
                              : "Dark Themes"}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {presets.map((p) => {
                            const active = themePreset === p.id;
                            return (
                              <button
                                key={p.id}
                                onClick={() => onChangeThemePreset(p.id)}
                                className={`p-2 rounded-xl border text-left transition-all cursor-pointer space-y-1.5 ${
                                  active
                                    ? "border-[var(--accent)] ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                                }`}
                              >
                                <div
                                  className="h-9 rounded-lg border border-black/10 overflow-hidden flex"
                                  style={{ backgroundColor: p.swatches.surface }}
                                >
                                  <div
                                    className="w-1/3 h-full flex flex-col gap-1 p-1.5"
                                    style={{ backgroundColor: p.swatches.sidebar }}
                                  >
                                    <span
                                      className="h-1 w-full rounded-full opacity-55"
                                      style={{ backgroundColor: p.swatches.text }}
                                    />
                                    <span
                                      className="h-1 w-2/3 rounded-full"
                                      style={{ backgroundColor: p.swatches.accent }}
                                    />
                                  </div>
                                  <div className="flex-1 p-1.5 flex flex-col justify-between">
                                    <span
                                      className="h-1.5 w-3/4 rounded-full opacity-75"
                                      style={{ backgroundColor: p.swatches.text }}
                                    />
                                    <div className="flex items-center justify-between">
                                      <span
                                        className="h-1 w-1/2 rounded-full opacity-35"
                                        style={{ backgroundColor: p.swatches.text }}
                                      />
                                      <span
                                        className="w-2.5 h-2.5 rounded-full shrink-0"
                                        style={{ backgroundColor: p.swatches.accent }}
                                      />
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-1">
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                                      {isZh ? p.nameZh : p.nameEn}
                                    </div>
                                    <div className="text-[10px] text-[var(--text-muted)] truncate">
                                      {isZh ? p.descZh : p.descEn}
                                    </div>
                                  </div>
                                  {active && (
                                    <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </section>

                {/* Startup & Updates */}
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {isZh ? "启动与更新" : "Startup & Updates"}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">
                        {isZh ? "启动时自动检查新版本" : "Check for updates on startup"}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {isZh
                          ? "发现新版本时支持应用内一键静默更新；纯内网或离线环境可关闭"
                          : "Supports 1-click in-app auto-update when online; disable anytime for offline use"}
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={autoCheckUpdates}
                      onChange={onChangeAutoCheckUpdates}
                    />
                  </div>
                </section>

                {/* Plugin Ecosystem Quick Entry */}
                {onOpenPlugins && (
                  <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {isZh ? "功能插件扩展" : "Plugin Extensions"}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {isZh
                          ? "Word / PPT / Excel、差异对比、格式化、Git / SVN、Vim 风格均可按需安装与停用"
                          : "Install or disable Word/PPT/Excel, Diff, Formatter, Git/SVN, and Vim Mode on demand"}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPlugins();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer shrink-0"
                    >
                      <Puzzle className="w-3.5 h-3.5" />
                      {isZh ? "打开插件中心" : "Plugin Center"}
                    </button>
                  </section>
                )}
              </>
            )}

            {/* TAB 2: Language & Typography */}
            {activeTab === "language" && (
              <>
                {/* Language */}
                <section className="space-y-2">
                  <div className="font-semibold text-[var(--text-primary)]">{t.langTitle}</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {LANG_OPTIONS.map((opt) => {
                      const active = langSetting === opt.id;
                      return (
                        <button
                          key={opt.id}
                          onClick={() => setLangSetting(opt.id)}
                          className={`px-2.5 py-1.5 rounded-lg border text-left truncate transition-colors cursor-pointer ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                              : "border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          {opt.id === "system" ? t.langSystem : opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Typography */}
                <section className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {t.fontPanelTitle}
                    </span>
                    <button
                      onClick={() => onChangeTypography(DEFAULT_TYPOGRAPHY)}
                      className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {t.fontResetBtn}
                    </button>
                  </div>

                  {/* Size & Line height */}
                  <div className="grid grid-cols-2 gap-4 p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>{t.fontSizeLabel}</span>
                        <span className="font-mono text-[var(--text-primary)] font-medium">
                          {typography.fontSize}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={11}
                        max={24}
                        step={1}
                        value={typography.fontSize}
                        onChange={(e) =>
                          onChangeTypography((prev) => ({
                            ...prev,
                            fontSize: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[var(--accent)] cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>{t.lineHeightLabel}</span>
                        <span className="font-mono text-[var(--text-primary)] font-medium">
                          {typography.lineHeight.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.3}
                        max={2.2}
                        step={0.05}
                        value={typography.lineHeight}
                        onChange={(e) =>
                          onChangeTypography((prev) => ({
                            ...prev,
                            lineHeight: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[var(--accent)] cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Editor Fonts */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      {t.fontEditorLabel}
                    </div>
                    <input
                      value={typography.customEditorFont}
                      onChange={(e) =>
                        onChangeTypography((prev) => ({
                          ...prev,
                          customEditorFont: e.target.value,
                        }))
                      }
                      placeholder={t.fontCustomPlaceholder}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] focus:border-[var(--accent)] outline-none text-[var(--text-primary)]"
                    />
                    <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto p-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)]">
                      {EDITOR_FONTS.map((f) => {
                        const active =
                          !typography.customEditorFont.trim() &&
                          typography.editorFontId === f.id;
                        return (
                          <button
                            key={f.id}
                            onClick={() =>
                              onChangeTypography((prev) => ({
                                ...prev,
                                editorFontId: f.id,
                                customEditorFont: "",
                              }))
                            }
                            className={`text-left px-2 py-1.5 rounded-md flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              active
                                ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                                : "hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                            }`}
                          >
                            <span className="truncate">{f.label}</span>
                            <span
                              style={{ fontFamily: f.stack }}
                              className="text-[10px] opacity-70 shrink-0"
                            >
                              {f.sample}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Prose Fonts */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      {t.fontProseLabel}
                    </div>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)]">
                      {PROSE_FONTS.map((f) => {
                        const active = typography.proseFontId === f.id;
                        return (
                          <button
                            key={f.id}
                            onClick={() =>
                              onChangeTypography((prev) => ({ ...prev, proseFontId: f.id }))
                            }
                            className={`text-left px-2 py-1.5 rounded-md flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                              active
                                ? "bg-[var(--accent-soft)] text-[var(--accent)] font-medium"
                                : "hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
                            }`}
                          >
                            <span className="truncate">{f.label}</span>
                            <span
                              style={{ fontFamily: f.stack }}
                              className="text-[10px] opacity-70 shrink-0"
                            >
                              {f.sample}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* TAB 3: Editor (Clean core editor behavior; Vim moved to official plugin) */}
            {activeTab === "editor" && (
              <>
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {isZh ? "通用编辑行为" : "Editing Behavior"}
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">
                        {isZh ? "自动折行 (Word Wrap)" : "Word Wrap"}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {isZh
                          ? "超长文本行自动按窗口宽度换行，无需横向滚动"
                          : "Wrap long lines automatically to fit editor width"}
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={editorSettings.wordWrap}
                      onChange={(next) =>
                        onChangeEditorSettings((prev) => ({ ...prev, wordWrap: next }))
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2.5 border-t border-[var(--border-subtle)]">
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">
                        {isZh ? "缩进宽度 (Tab Size)" : "Tab Size"}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {isZh
                          ? "制表符与自动缩进使用的空格数量"
                          : "Number of spaces per indentation level"}
                      </div>
                    </div>
                    <div className="inline-flex rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-0.5">
                      {([2, 4] as const).map((sz) => (
                        <button
                          key={sz}
                          onClick={() =>
                            onChangeEditorSettings((prev) => ({ ...prev, tabSize: sz }))
                          }
                          className={`px-3 py-1 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                            editorSettings.tabSize === sz
                              ? "bg-[var(--accent)] text-[var(--accent-fg)] font-medium"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {isZh ? `${sz} 空格` : `${sz} spaces`}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Vim Plugin Pointer */}
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[var(--text-primary)] flex items-center gap-2">
                      <span>{isZh ? "Vim 键盘编辑风格" : "Vim Keybindings"}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 font-medium">
                        {isZh ? "官方插件" : "Official Plugin"}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {isZh
                        ? "Vim 模式（含相对行号、jk 退回、Ex 命令与速查表）已独立为极轻插件，可在插件中心按需安装或停用。"
                        : "Vim mode (relative numbers, jk->Esc, Ex commands & reference) is available as a lightweight plugin in Plugin Center."}
                    </div>
                  </div>
                  {onOpenPlugins && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPlugins();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer shrink-0"
                    >
                      <Puzzle className="w-3.5 h-3.5" />
                      {isZh ? "去插件中心" : "Plugins"}
                    </button>
                  )}
                </section>
              </>
            )}

            {/* TAB 4: Drafts & Local Storage */}
            {activeTab === "storage" && (
              <>
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {isZh ? "草稿箱自动保留策略" : "Scratchpad Auto-Retention"}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {isZh
                      ? "草稿仅存于本地，可按周期自动清理："
                      : "Drafts stay local on disk and can auto-expire:"}
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: "forever",
                          title: isZh ? "永久本地保存" : "Keep Forever",
                          sub: isZh ? "永不自动删除" : "Never auto-delete",
                        },
                        {
                          id: "7d",
                          title: isZh ? "保留 7 天" : "7 Days",
                          sub: isZh ? "自动清理 7 天前草稿" : "Prune older than 7d",
                        },
                        {
                          id: "30d",
                          title: isZh ? "保留 30 天" : "30 Days",
                          sub: isZh ? "自动清理 30 天前草稿" : "Prune older than 30d",
                        },
                      ] as const
                    ).map((opt) => {
                      const active = scratchRetention === opt.id;
                      return (
                        <button
                          key={opt.id}
                          onClick={() => onChangeScratchRetention(opt.id)}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="font-medium">{opt.title}</div>
                          <div className="text-[10px] opacity-75 mt-0.5">{opt.sub}</div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        {isZh
                          ? `手动清理草稿箱（当前 ${scratchCount} 条）`
                          : `Clear Scratchpad (${scratchCount} items)`}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {isZh
                          ? "左侧草稿栏也支持多选删除"
                          : "You can also multi-select drafts in the sidebar"}
                      </div>
                    </div>
                    <button
                      disabled={scratchCount === 0}
                      onClick={onClearAllScratch}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--danger)] text-white font-medium disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {isZh ? "一键清空" : "Clear All"}
                    </button>
                  </div>
                  <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                    {isZh ? "本地存储位置：" : "Local storage:"}
                    <code className="font-mono text-[10px] ml-1 break-all">
                      ~/Library/Application Support/dev.notepadpro.editor/scratchpads.json
                    </code>
                  </div>
                </section>
              </>
            )}

            {/* TAB 5: Dedicated Keyboard Shortcuts */}
            {activeTab === "shortcuts" && (
              <section className="space-y-2.5">
                <div className="font-semibold text-[var(--text-primary)]">
                  {isZh ? "全局快捷键一览" : "Global Keyboard Shortcuts"}
                </div>
                <div className="space-y-1.5">
                  {shortcutsList.map((sc) => (
                    <div
                      key={sc.keys}
                      className="px-3 py-2 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                    >
                      <span className="text-[var(--text-secondary)]">{sc.desc}</span>
                      <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] shrink-0">
                        {sc.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* TAB 6: Standalone About & Updates */}
            {activeTab === "about" && (
              <>
                <section className="p-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-[var(--text-primary)]">
                          NotePadPro
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[var(--accent-soft)] text-[var(--accent)] font-semibold">
                          v{appVersion} · Rust Core
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {isZh
                          ? "轻量跨平台编辑器（macOS / Windows / 麒麟 OS · x86_64 & ARM64 · MIT 开源）"
                          : "Lightweight cross-platform editor (macOS / Windows / Linux & Kylin · x86_64 & ARM64 · MIT)"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openExternalUrl(GITHUB_REPO_URL)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer shrink-0"
                    >
                      GitHub
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Software Update Controls */}
                  <div className="pt-3.5 border-t border-[var(--border-subtle)] space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[var(--text-primary)]">
                          {isZh ? "启动时自动检查新版本" : "Check for updates on startup"}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                          {isZh
                            ? "支持应用内 Ed25519 验签静默更新与自动重启；内网/离线可关闭"
                            : "Supports signed in-app auto-update & restart; disable anytime for air-gapped use"}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={autoCheckUpdates}
                        onChange={onChangeAutoCheckUpdates}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        {updateStatusMessage ||
                          (isZh
                            ? "通过 GitHub Releases 检测并静默更新"
                            : "Checks GitHub Releases for signed updates")}
                      </span>
                      <button
                        type="button"
                        disabled={checkingUpdate}
                        onClick={onCheckUpdatesNow}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--accent-fg)] text-[11px] font-medium hover:opacity-95 disabled:opacity-50 transition-opacity cursor-pointer shrink-0"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
                        />
                        {checkingUpdate
                          ? isZh
                            ? "检查中..."
                            : "Checking..."
                          : isZh
                          ? "检查更新"
                          : "Check for Updates"}
                      </button>
                    </div>
                  </div>
                </section>

                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-1.5 text-[11px] text-[var(--text-muted)] leading-relaxed">
                  <div className="font-semibold text-[var(--text-primary)]">
                    {isZh ? "隐私与开源协议" : "Privacy & Open-Source License"}
                  </div>
                  <p>
                    {isZh
                      ? "所有文档、草稿、审阅批注与插件均保存在本地磁盘，无账号绑定、无统计埋点、无广告。主程序与全部官方插件均基于 MIT License 免费开源。"
                      : "All files, drafts, review annotations, and plugins stay on your local disk with zero accounts, telemetry, or ads. Core app and all official plugins are open-source under MIT."}
                  </p>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
