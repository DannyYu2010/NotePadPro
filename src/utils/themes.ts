import type { ThemeMode } from "../types";

export type ThemePresetId =
  | "light"
  | "bean-green"
  | "parchment"
  | "azure"
  | "dark"
  | "deep-sea"
  | "forest-night"
  | "obsidian";

export interface ThemePresetMeta {
  id: ThemePresetId;
  polarity: ThemeMode;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  swatches: {
    sidebar: string;
    surface: string;
    accent: string;
    text: string;
  };
}

export const THEME_PRESETS: ThemePresetMeta[] = [
  {
    id: "light",
    polarity: "light",
    nameZh: "极简白",
    nameEn: "Pure Light",
    descZh: "通透清爽",
    descEn: "Crisp white",
    swatches: {
      sidebar: "#f1f5f9",
      surface: "#ffffff",
      accent: "#3b82f6",
      text: "#0f172a",
    },
  },
  {
    id: "bean-green",
    polarity: "light",
    nameZh: "豆青护眼",
    nameEn: "Bean Green",
    descZh: "柔绿护眼",
    descEn: "Eye-care celadon",
    swatches: {
      sidebar: "#e3efe6",
      surface: "#f3faf5",
      accent: "#16a34a",
      text: "#143022",
    },
  },
  {
    id: "parchment",
    polarity: "light",
    nameZh: "暖纸羊皮",
    nameEn: "Parchment",
    descZh: "温润纸感",
    descEn: "Warm paper",
    swatches: {
      sidebar: "#efe7d6",
      surface: "#fbf7ee",
      accent: "#b45309",
      text: "#2c2219",
    },
  },
  {
    id: "azure",
    polarity: "light",
    nameZh: "青岚晴空",
    nameEn: "Azure Mist",
    descZh: "静谧浅蓝",
    descEn: "Serene sky mist",
    swatches: {
      sidebar: "#e6f0fa",
      surface: "#f5f9fe",
      accent: "#0284c7",
      text: "#0f2537",
    },
  },
  {
    id: "dark",
    polarity: "dark",
    nameZh: "暗夜静谧",
    nameEn: "Dark Night",
    descZh: "经典深灰",
    descEn: "Classic slate dark",
    swatches: {
      sidebar: "#161922",
      surface: "#1b1f2a",
      accent: "#60a5fa",
      text: "#f1f5f9",
    },
  },
  {
    id: "deep-sea",
    polarity: "dark",
    nameZh: "深海幽蓝",
    nameEn: "Deep Sea",
    descZh: "午夜靛蓝",
    descEn: "Midnight ocean",
    swatches: {
      sidebar: "#0c1929",
      surface: "#102236",
      accent: "#38bdf8",
      text: "#e2f1ff",
    },
  },
  {
    id: "forest-night",
    polarity: "dark",
    nameZh: "松烟墨绿",
    nameEn: "Forest Ink",
    descZh: "沉静墨绿",
    descEn: "Calm dark pine",
    swatches: {
      sidebar: "#101c17",
      surface: "#15251e",
      accent: "#34d399",
      text: "#e4f5ec",
    },
  },
  {
    id: "obsidian",
    polarity: "dark",
    nameZh: "极客纯黑",
    nameEn: "Obsidian",
    descZh: "高对比深黑",
    descEn: "High-contrast OLED",
    swatches: {
      sidebar: "#09090d",
      surface: "#111118",
      accent: "#818cf8",
      text: "#f4f4f8",
    },
  },
];

const VALID_THEME_IDS = new Set<string>(THEME_PRESETS.map((p) => p.id));

export function resolveThemePreset(raw: string | null | undefined): ThemePresetId {
  if (raw && VALID_THEME_IDS.has(raw)) {
    return raw as ThemePresetId;
  }
  return "light";
}

export function getThemePolarity(preset: ThemePresetId): ThemeMode {
  const found = THEME_PRESETS.find((p) => p.id === preset);
  return found ? found.polarity : "light";
}

export function isDarkThemePreset(preset: ThemePresetId): boolean {
  return getThemePolarity(preset) === "dark";
}
