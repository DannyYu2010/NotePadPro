import React, { useEffect, useState } from "react";
import {
  X,
  Palette,
  Terminal,
  HardDrive,
  Info,
  Sun,
  Moon,
  RotateCcw,
  Trash2,
  Check,
  Keyboard,
  RefreshCw,
  ExternalLink,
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
import type { ThemeMode } from "../types";

export type SettingsTabId = "appearance" | "editor" | "storage" | "about";

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabId;
  onClose: () => void;
  // Theme & Language
  theme: ThemeMode;
  onChangeTheme: (t: ThemeMode) => void;
  // Typography
  typography: TypographySettings;
  onChangeTypography: React.Dispatch<React.SetStateAction<TypographySettings>>;
  // Editor & Vim
  editorSettings: EditorSettings;
  onChangeEditorSettings: React.Dispatch<React.SetStateAction<EditorSettings>>;
  // Scratchpad retention & cleanup
  scratchCount: number;
  scratchRetention: ScratchRetention;
  onChangeScratchRetention: (val: ScratchRetention) => void;
  onClearAllScratch: () => void;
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

const VIM_CHEATSHEET: { keys: string; desc: string }[] = [
  { keys: "i / a / o", desc: "光标前 / 后 / 下行进入插入模式" },
  { keys: "Esc / jk", desc: "返回普通模式 (Normal)" },
  { keys: "h j k l", desc: "左 / 下 / 上 / 右移动光标" },
  { keys: "w / b / 0 / $", desc: "按词跳动 / 行首 / 行尾" },
  { keys: "gg / G / :行号", desc: "文档首行 / 末行 / 跳转指定行" },
  { keys: "dd / yy / p", desc: "剪切整行 / 复制整行 / 粘贴" },
  { keys: "ciw / di\"", desc: "快速修改单词 / 删除引号内文本" },
  { keys: "v / V / Ctrl+v", desc: "字符 / 整行 / 矩形块可视选择" },
  { keys: "u / Ctrl+r", desc: "撤销 / 重做" },
  { keys: "/关键词 + n/N", desc: "搜索文本并切换下/上一个" },
  { keys: ":w / :q / :wq", desc: "保存文件 / 关闭标签 / 保存并关闭" },
  { keys: ":%s/旧/新/g", desc: "全文正则批量替换" },
];

const APP_SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: "⌘ / Ctrl + ,", desc: "打开设置菜单" },
  { keys: "⌘ / Ctrl + P", desc: "快速搜索文件名" },
  { keys: "⇧ + ⌘ / Ctrl + F", desc: "全局多文件正则 / 模糊搜索" },
  { keys: "⌘ / Ctrl + N", desc: "新建纯文本草稿标签" },
  { keys: "⌘ / Ctrl + S", desc: "保存当前文档" },
  { keys: "⌘ / Ctrl + \\", desc: "开启 / 关闭左右分屏" },
  { keys: "⌘ / Ctrl + B", desc: "展开 / 收起左侧边栏" },
  { keys: "⌘/Ctrl + 点击 / F12", desc: "跳转到变量/函数定义或头文件" },
  { keys: "⇧ + F12", desc: "查找符号全部引用" },
  { keys: "Alt + ← / →", desc: "代码跳转历史后退 / 前进" },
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
  initialTab = "appearance",
  onClose,
  theme,
  onChangeTheme,
  typography,
  onChangeTypography,
  editorSettings,
  onChangeEditorSettings,
  scratchCount,
  scratchRetention,
  onChangeScratchRetention,
  onClearAllScratch,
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

  const navItems: { id: SettingsTabId; label: string; icon: React.ReactNode; badge?: string }[] = [
    { id: "appearance", label: "外观与语言", icon: <Palette className="w-4 h-4" /> },
    {
      id: "editor",
      label: "编辑器与 Vim",
      icon: <Terminal className="w-4 h-4" />,
      badge: editorSettings.vimMode ? "VIM" : undefined,
    },
    { id: "storage", label: "草稿与存储", icon: <HardDrive className="w-4 h-4" /> },
    { id: "about", label: "快捷键与关于", icon: <Info className="w-4 h-4" /> },
  ];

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
            设置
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
                  {item.badge && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-[var(--accent)] text-[var(--accent-fg)]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className="px-2 pt-2 border-t border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
            快捷键 <kbd className="font-mono px-1 py-0.5 rounded bg-[var(--bg-app)] border border-[var(--border-subtle)]">⌘,</kbd> 随时唤出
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
            {/* TAB 1: Appearance, Language & Fonts */}
            {activeTab === "appearance" && (
              <>
                {/* Theme */}
                <section className="space-y-2">
                  <div className="font-semibold text-[var(--text-primary)]">界面主题</div>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => onChangeTheme("light")}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                        theme === "light"
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <Sun className="w-4 h-4" />
                        浅色明亮
                      </span>
                      {theme === "light" && <Check className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => onChangeTheme("dark")}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                        theme === "dark"
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <Moon className="w-4 h-4" />
                        深色护眼
                      </span>
                      {theme === "dark" && <Check className="w-4 h-4" />}
                    </button>
                  </div>
                </section>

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

            {/* TAB 2: Editor & Vim Style */}
            {activeTab === "editor" && (
              <>
                {/* Vim Hero Toggle Card */}
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          Vim 键盘编辑风格
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                            editorSettings.vimMode
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "bg-[var(--bg-surface)] text-[var(--text-muted)] border border-[var(--border-subtle)]"
                          }`}
                        >
                          {editorSettings.vimMode ? "已开启" : "未开启"}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        支持普通 / 插入 / 可视模式与常用 Ex 命令（<code className="font-mono">:w</code> / <code className="font-mono">:q</code> / <code className="font-mono">:wq</code>）
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={editorSettings.vimMode}
                      onChange={(next) =>
                        onChangeEditorSettings((prev) => ({ ...prev, vimMode: next }))
                      }
                    />
                  </div>

                  {/* Vim Sub-options */}
                  <div
                    className={`space-y-2.5 pt-3 border-t border-[var(--border-subtle)] transition-opacity ${
                      editorSettings.vimMode ? "opacity-100" : "opacity-50 pointer-events-none"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[var(--text-primary)]">
                          混合相对行号 (Hybrid Relative Numbers)
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          显示相对行距，便于 <code className="font-mono">5j</code> / <code className="font-mono">3k</code> 跳转
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={editorSettings.vimRelativeNumbers}
                        onChange={(next) =>
                          onChangeEditorSettings((prev) => ({
                            ...prev,
                            vimRelativeNumbers: next,
                          }))
                        }
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[var(--text-primary)]">
                          连按 <code className="font-mono px-1 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)]">jk</code> 退出插入模式
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          插入模式下快按 <code className="font-mono">jk</code> 等同 <code className="font-mono">Esc</code>
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={editorSettings.vimJkEscape}
                        onChange={(next) =>
                          onChangeEditorSettings((prev) => ({
                            ...prev,
                            vimJkEscape: next,
                          }))
                        }
                      />
                    </div>
                  </div>
                </section>

                {/* General Editor Settings */}
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                  <div className="font-semibold text-[var(--text-primary)]">通用编辑行为</div>

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">自动折行 (Word Wrap)</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        超长文本行自动按窗口宽度换行，无需横向滚动
                      </div>
                    </div>
                    <ToggleSwitch
                      checked={editorSettings.wordWrap}
                      onChange={(next) =>
                        onChangeEditorSettings((prev) => ({ ...prev, wordWrap: next }))
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
                    <div>
                      <div className="font-medium text-[var(--text-primary)]">缩进宽度 (Tab Size)</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        制表符与自动缩进使用的空格数量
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
                          {sz} 空格
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Vim Quick Cheat Sheet */}
                <section className="space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <Keyboard className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Vim 常用指令速查</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {VIM_CHEATSHEET.map((item) => (
                      <div
                        key={item.keys}
                        className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                      >
                        <code className="font-mono text-[11px] text-[var(--accent)] font-semibold shrink-0">
                          {item.keys}
                        </code>
                        <span className="text-[11px] text-[var(--text-muted)] truncate">
                          {item.desc}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}

            {/* TAB 3: Drafts & Local Storage */}
            {activeTab === "storage" && (
              <>
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                  <div className="font-semibold text-[var(--text-primary)]">草稿箱自动保留策略</div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    草稿仅存于本地，可按周期自动清理：
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: "forever", title: "永久本地保存", sub: "永不自动删除" },
                        { id: "7d", title: "保留 7 天", sub: "自动清理 7 天前草稿" },
                        { id: "30d", title: "保留 30 天", sub: "自动清理 30 天前草稿" },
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
                        手动清理草稿箱（当前 {scratchCount} 条）
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        左侧草稿栏也支持多选删除
                      </div>
                    </div>
                    <button
                      disabled={scratchCount === 0}
                      onClick={onClearAllScratch}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--danger)] text-white font-medium disabled:opacity-40 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      一键清空
                    </button>
                  </div>
                  <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                    本地存储位置：
                    <code className="font-mono text-[10px] ml-1 break-all">
                      ~/Library/Application Support/dev.notepadpro.editor/scratchpads.json
                    </code>
                  </div>
                </section>
              </>
            )}

            {/* TAB 4: Shortcuts & About */}
            {activeTab === "about" && (
              <>
                <section className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        NotePadPro
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[var(--accent-soft)] text-[var(--accent)] font-semibold">
                        v{appVersion} · Rust Core
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openExternalUrl(GITHUB_REPO_URL)}
                      className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                    >
                      GitHub
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {isZh
                      ? "轻量跨平台编辑器（macOS / Windows / 麒麟 OS · x86_64 & ARM64 · MIT 开源）"
                      : "Lightweight cross-platform editor (macOS / Windows / Linux & Kylin · x86_64 & ARM64 · MIT)"}
                  </p>

                  {/* Software Update Row */}
                  <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="font-medium text-[var(--text-primary)]">
                          {isZh ? "启动时自动检查新版本" : "Check for updates on startup"}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {isZh
                            ? "发现新版本时弹窗由你决定是否更新；内网或离线环境可随时关闭"
                            : "Prompts you when a newer GitHub release is available; disable anytime for offline use"}
                        </div>
                      </div>
                      <ToggleSwitch
                        checked={autoCheckUpdates}
                        onChange={onChangeAutoCheckUpdates}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--text-muted)] truncate">
                        {updateStatusMessage ||
                          (isZh
                            ? "通过 GitHub Releases 检测更新"
                            : "Checks GitHub Releases for newer builds")}
                      </span>
                      <button
                        type="button"
                        disabled={checkingUpdate}
                        onClick={onCheckUpdatesNow}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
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

                <section className="space-y-2">
                  <div className="font-semibold text-[var(--text-primary)]">全局快捷键一览</div>
                  <div className="space-y-1">
                    {APP_SHORTCUTS.map((sc) => (
                      <div
                        key={sc.keys}
                        className="px-3 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] flex items-center justify-between"
                      >
                        <span className="text-[var(--text-secondary)]">{sc.desc}</span>
                        <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                          {sc.keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
