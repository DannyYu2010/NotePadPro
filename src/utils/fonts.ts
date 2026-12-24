export interface FontOption {
  id: string;
  label: string;
  stack: string;
  sample: string;
}

export const EDITOR_FONTS: FontOption[] = [
  {
    id: "system-mono",
    label: "系统等宽 (System Mono)",
    stack:
      '"SF Mono", Menlo, Monaco, Consolas, "PingFang SC", "Noto Sans SC", monospace',
    sample: "0O 1lI 中文",
  },
  {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    stack:
      '"JetBrains Mono", "SF Mono", Menlo, Consolas, "PingFang SC", monospace',
    sample: "=> != === 中文",
  },
  {
    id: "fira-code",
    label: "Fira Code",
    stack: '"Fira Code", "SF Mono", Menlo, Consolas, "PingFang SC", monospace',
    sample: "-> >= <= 中文",
  },
  {
    id: "sf-mono",
    label: "SF Mono (macOS)",
    stack: '"SF Mono", -apple-system, Menlo, "PingFang SC", monospace',
    sample: "fn main() 中文",
  },
  {
    id: "menlo",
    label: "Menlo",
    stack: 'Menlo, Monaco, Consolas, "PingFang SC", monospace',
    sample: "0xFF 1234 中文",
  },
  {
    id: "monaco",
    label: "Monaco",
    stack: 'Monaco, Menlo, Consolas, "PingFang SC", monospace',
    sample: "int32_t a; 中文",
  },
  {
    id: "cascadia-code",
    label: "Cascadia Code / Consolas",
    stack:
      '"Cascadia Code", "Cascadia Mono", Consolas, Menlo, "Microsoft YaHei", monospace',
    sample: "const x = 1; 中文",
  },
  {
    id: "source-code-pro",
    label: "Source Code Pro",
    stack: '"Source Code Pro", Menlo, Consolas, "Noto Sans SC", monospace',
    sample: "struct Foo {} 中文",
  },
  {
    id: "hack-meslo",
    label: "Hack / Meslo Nerd",
    stack:
      '"MesloLGS NF", "Hack Nerd Font", Hack, Menlo, Consolas, "PingFang SC", monospace',
    sample: "ssh root@host 中文",
  },
  {
    id: "yahei",
    label: "微软雅黑 (Microsoft YaHei)",
    stack:
      '"Microsoft YaHei", "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", sans-serif',
    sample: "微软雅黑清晰排版",
  },
  {
    id: "pingfang",
    label: "苹方 (PingFang SC)",
    stack: '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
    sample: "清爽无衬线文本",
  },
  {
    id: "songti",
    label: "宋体 (Songti / SimSun)",
    stack: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", Georgia, serif',
    sample: "典雅中文宋体排版",
  },
  {
    id: "kaiti",
    label: "楷体 / 霞鹜文楷 (Kaiti)",
    stack: '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", serif',
    sample: "舒朗温润楷书阅读",
  },
];

export const PROSE_FONTS: FontOption[] = [
  {
    id: "system-sans",
    label: "系统无衬线 (System Sans)",
    stack:
      '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
    sample: "清晰现代阅读",
  },
  {
    id: "yahei",
    label: "微软雅黑 (Microsoft YaHei)",
    stack:
      '"Microsoft YaHei", "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", sans-serif',
    sample: "微软雅黑文档排版",
  },
  {
    id: "pingfang",
    label: "苹方 (PingFang SC)",
    stack: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif',
    sample: "苹方黑体文档",
  },
  {
    id: "noto-sans",
    label: "思源黑体 (Noto Sans SC)",
    stack: '"Noto Sans SC", "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", sans-serif',
    sample: "跨平台统一黑体",
  },
  {
    id: "songti",
    label: "宋体 / 衬线 (Songti SC)",
    stack: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", Georgia, serif',
    sample: "书籍报刊风格",
  },
  {
    id: "lxgw-kaiti",
    label: "霞鹜文楷 / 楷体 (WenKai)",
    stack: '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", serif',
    sample: "柔和手写书卷风",
  },
  {
    id: "mono-prose",
    label: "极客等宽 (Monospace)",
    stack: '"JetBrains Mono", "SF Mono", Menlo, Consolas, "PingFang SC", monospace',
    sample: "极客纯等宽笔记",
  },
];

export interface TypographySettings {
  editorFontId: string;
  customEditorFont: string;
  proseFontId: string;
  fontSize: number;
  lineHeight: number;
}

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  editorFontId: "system-mono",
  customEditorFont: "",
  proseFontId: "system-sans",
  fontSize: 14,
  lineHeight: 1.65,
};

export function loadTypography(): TypographySettings {
  try {
    const raw = localStorage.getItem("notepadpro_typography");
    if (!raw) return DEFAULT_TYPOGRAPHY;
    return { ...DEFAULT_TYPOGRAPHY, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_TYPOGRAPHY;
  }
}

export function applyTypographyToDom(settings: TypographySettings) {
  const root = document.documentElement;
  const editorOpt =
    EDITOR_FONTS.find((f) => f.id === settings.editorFontId) ?? EDITOR_FONTS[0];
  const proseOpt =
    PROSE_FONTS.find((f) => f.id === settings.proseFontId) ?? PROSE_FONTS[0];

  const custom = settings.customEditorFont.trim();
  const editorStack = custom
    ? `"${custom.replace(/"/g, "")}", ${editorOpt.stack}`
    : editorOpt.stack;

  root.style.setProperty("--editor-font-family", editorStack);
  root.style.setProperty("--editor-font-size", `${settings.fontSize}px`);
  root.style.setProperty("--editor-line-height", String(settings.lineHeight));
  root.style.setProperty("--prose-font-family", proseOpt.stack);
}
