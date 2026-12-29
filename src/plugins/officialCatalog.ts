import officialRegistryRaw from "../../plugins/registry.json?raw";

export const OFFICIAL_REGISTRY_URL =
  "https://raw.githubusercontent.com/DannyYu2010/NotePadPro/main/plugins/registry.json";

const CUSTOM_REGISTRIES_KEY = "notepadpro_plugin_registries_v1";

export interface RegistryPluginEntry {
  id: string;
  name: string;
  nameEn?: string;
  version: string;
  description: string;
  descriptionEn?: string;
  author: string;
  category?: string;
  icon?: string;
  permissions: string[];
  manifestPath?: string;
  entryPath?: string;
  stylePath?: string;
  zipUrl?: string;
  approxSizeKb?: number;
  // Populated by catalog loader
  source: "official" | "community";
  registryName: string;
  baseUrl: string;
}

interface RawRegistryJson {
  name?: string;
  nameZh?: string;
  baseUrl?: string;
  plugins?: Omit<RegistryPluginEntry, "source" | "registryName" | "baseUrl">[];
}

export interface CustomRegistrySource {
  id: string;
  name: string;
  url: string;
}

interface BundledPluginFiles {
  manifestJson: string;
  code: string;
  css?: string;
}

type LazyPluginLoader = () => Promise<BundledPluginFiles>;

// Lazy dynamic raw-import loaders keep ~369 KB of official plugin source completely out of the cold-start JS bundle!
const BUILTIN_OFFICIAL_LOADERS: Record<string, LazyPluginLoader> = {
  "diff-studio": async () => {
    const [m, c, s] = await Promise.all([
      import("../../plugins/diff-studio/manifest.json?raw"),
      import("../../plugins/diff-studio/main.js?raw"),
      import("../../plugins/diff-studio/style.css?raw"),
    ]);
    return { manifestJson: m.default, code: c.default, css: s.default };
  },
  "git-manager": async () => {
    const [m, c, s] = await Promise.all([
      import("../../plugins/git-manager/manifest.json?raw"),
      import("../../plugins/git-manager/main.js?raw"),
      import("../../plugins/git-manager/style.css?raw"),
    ]);
    return { manifestJson: m.default, code: c.default, css: s.default };
  },
  "svn-manager": async () => {
    const [m, c, s] = await Promise.all([
      import("../../plugins/svn-manager/manifest.json?raw"),
      import("../../plugins/svn-manager/main.js?raw"),
      import("../../plugins/svn-manager/style.css?raw"),
    ]);
    return { manifestJson: m.default, code: c.default, css: s.default };
  },
  "code-formatter": async () => {
    const [m, c] = await Promise.all([
      import("../../plugins/code-formatter/manifest.json?raw"),
      import("../../plugins/code-formatter/main.js?raw"),
    ]);
    return { manifestJson: m.default, code: c.default };
  },
  "excel-studio": async () => {
    const [m, c, s] = await Promise.all([
      import("../../plugins/excel-studio/manifest.json?raw"),
      import("../../plugins/excel-studio/main.js?raw"),
      import("../../plugins/excel-studio/style.css?raw"),
    ]);
    return { manifestJson: m.default, code: c.default, css: s.default };
  },
  "word-studio": async () => {
    const [m, c, s] = await Promise.all([
      import("../../plugins/word-studio/manifest.json?raw"),
      import("../../plugins/word-studio/main.js?raw"),
      import("../../plugins/word-studio/style.css?raw"),
    ]);
    return { manifestJson: m.default, code: c.default, css: s.default };
  },
  "ppt-studio": async () => {
    const [m, c, s] = await Promise.all([
      import("../../plugins/ppt-studio/manifest.json?raw"),
      import("../../plugins/ppt-studio/main.js?raw"),
      import("../../plugins/ppt-studio/style.css?raw"),
    ]);
    return { manifestJson: m.default, code: c.default, css: s.default };
  },
  "vim-mode": async () => {
    const [m, c, s] = await Promise.all([
      import("../../plugins/vim-mode/manifest.json?raw"),
      import("../../plugins/vim-mode/main.js?raw"),
      import("../../plugins/vim-mode/style.css?raw"),
    ]);
    return { manifestJson: m.default, code: c.default, css: s.default };
  },
};

export function getBuiltinOfficialVersion(pluginId: string): string | null {
  if (!BUILTIN_OFFICIAL_LOADERS[pluginId]) return null;
  const entry = getBuiltinOfficialEntries().find((e) => e.id === pluginId);
  return entry?.version ?? null;
}

export async function getBuiltinOfficialBundle(
  pluginId: string
): Promise<(BundledPluginFiles & { version: string }) | null> {
  const loader = BUILTIN_OFFICIAL_LOADERS[pluginId];
  if (!loader) return null;
  const b = await loader();
  try {
    const parsed = JSON.parse(b.manifestJson) as { version?: string };
    return { ...b, version: parsed.version || "1.0.0" };
  } catch {
    return { ...b, version: "1.0.0" };
  }
}

export function loadCustomRegistries(): CustomRegistrySource[] {
  try {
    const raw = localStorage.getItem(CUSTOM_REGISTRIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomRegistries(list: CustomRegistrySource[]): void {
  try {
    localStorage.setItem(CUSTOM_REGISTRIES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5000): Promise<T | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextWithTimeout(url: string, timeoutMs = 7000): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function resolveRelativeUrl(baseUrl: string, rel: string): string {
  if (/^https?:\/\//i.test(rel)) return rel;
  return `${baseUrl.replace(/\/+$/, "")}/${rel.replace(/^\/+/, "")}`;
}

export function getBuiltinOfficialEntries(): RegistryPluginEntry[] {
  try {
    const parsed = JSON.parse(officialRegistryRaw) as RawRegistryJson;
    const baseUrl = parsed.baseUrl || OFFICIAL_REGISTRY_URL.replace(/\/registry\.json$/i, "");
    return (parsed.plugins || []).map((p) => ({
      ...p,
      source: "official",
      registryName: parsed.nameZh || parsed.name || "Official",
      baseUrl,
    }));
  } catch {
    return [];
  }
}

export async function fetchAllRegistryPlugins(): Promise<{
  entries: RegistryPluginEntry[];
  onlineOfficial: boolean;
}> {
  const entries: RegistryPluginEntry[] = [];
  const seen = new Set<string>();
  let onlineOfficial = false;

  // 1. Official registry (try live GitHub first, AND merge any newer/local built-in official entries)
  const remoteOfficial = await fetchJsonWithTimeout<RawRegistryJson>(OFFICIAL_REGISTRY_URL, 4500);
  if (remoteOfficial && Array.isArray(remoteOfficial.plugins) && remoteOfficial.plugins.length > 0) {
    onlineOfficial = true;
    const baseUrl =
      remoteOfficial.baseUrl || OFFICIAL_REGISTRY_URL.replace(/\/registry\.json$/i, "");
    for (const p of remoteOfficial.plugins) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        entries.push({
          ...p,
          source: "official",
          registryName: remoteOfficial.nameZh || remoteOfficial.name || "Official",
          baseUrl,
        });
      }
    }
  }
  // Always merge built-in official entries missing from remote (e.g. local dev/unreleased official plugins)
  for (const p of getBuiltinOfficialEntries()) {
    if (!seen.has(p.id)) {
      seen.add(p.id);
      entries.push(p);
    }
  }

  // 2. User-configured custom third-party registries
  const customs = loadCustomRegistries();
  for (const src of customs) {
    const data = await fetchJsonWithTimeout<RawRegistryJson>(src.url, 5500);
    if (!data || !Array.isArray(data.plugins)) continue;
    const fallbackBase = src.url.replace(/\/[^/]+$/, "");
    const baseUrl = data.baseUrl || fallbackBase;
    for (const p of data.plugins) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        entries.push({
          ...p,
          source: "community",
          registryName: src.name || data.name || "Community",
          baseUrl,
        });
      }
    }
  }

  return { entries, onlineOfficial };
}

export async function downloadRegistryPluginFiles(
  entry: RegistryPluginEntry
): Promise<
  | { kind: "files"; manifestJson: string; code: string; css?: string }
  | { kind: "zipBase64"; zipBase64: string }
> {
  // 1. Remote zipUrl if provided
  if (entry.zipUrl) {
    const url = resolveRelativeUrl(entry.baseUrl, entry.zipUrl);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
    const arr = new Uint8Array(await res.arrayBuffer());
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < arr.length; i += chunk) {
      bin += String.fromCharCode(...arr.subarray(i, i + chunk));
    }
    return { kind: "zipBase64", zipBase64: btoa(bin) };
  }

  // 2. Remote manifest + entry + optional style
  if (entry.manifestPath && entry.entryPath) {
    const manifestUrl = resolveRelativeUrl(entry.baseUrl, entry.manifestPath);
    const entryUrl = resolveRelativeUrl(entry.baseUrl, entry.entryPath);
    const [mTxt, cTxt, sTxt] = await Promise.all([
      fetchTextWithTimeout(manifestUrl, 5000),
      fetchTextWithTimeout(entryUrl, 6000),
      entry.stylePath
        ? fetchTextWithTimeout(resolveRelativeUrl(entry.baseUrl, entry.stylePath), 5000)
        : Promise.resolve(null),
    ]);
    if (mTxt && cTxt) {
      return { kind: "files", manifestJson: mTxt, code: cTxt, css: sTxt ?? undefined };
    }
  }

  // 3. Built-in official fallback (lazy-loaded on demand; works offline & before pushing new plugins)
  if (entry.source === "official" && BUILTIN_OFFICIAL_LOADERS[entry.id]) {
    const b = await BUILTIN_OFFICIAL_LOADERS[entry.id]();
    return { kind: "files", manifestJson: b.manifestJson, code: b.code, css: b.css };
  }

  throw new Error(
    `在线插件源暂未找到 ${entry.id}（若为本地未推送的新插件，可在「第三方源 & 本地导入」中选择本地 plugins/${entry.id} 目录安装）`
  );
}
