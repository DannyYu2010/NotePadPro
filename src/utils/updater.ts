import { check as checkNativeUpdater, type Update as NativeUpdate } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { getAppRuntimeInfo, isTauriRuntime } from "../api/tauri";

export const GITHUB_OWNER = "DannyYu2010";
export const GITHUB_REPO = "NotePadPro";
export const GITHUB_REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;
export const GITHUB_RELEASES_PAGE_URL = `${GITHUB_REPO_URL}/releases`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

const STORAGE_AUTO_CHECK = "notepadpro_auto_check_updates";
const STORAGE_SKIPPED_VERSION = "notepadpro_skipped_version";

export interface ReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
}

export interface UpdateReleaseInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseName: string;
  publishedAt: string;
  body: string;
  releaseUrl: string;
  recommendedAsset: ReleaseAssetInfo | null;
  /** Present on macOS / Windows when signed Tauri updater artifact is available */
  nativeUpdate?: NativeUpdate | null;
}

export type UpdateCheckResult =
  | { status: "update-available"; release: UpdateReleaseInfo }
  | { status: "up-to-date"; currentVersion: string; latestVersion: string }
  | { status: "no-release"; currentVersion: string }
  | { status: "error"; currentVersion: string; message: string };

export async function relaunchApp(): Promise<void> {
  if (isTauriRuntime()) {
    await relaunch();
  }
}

export function loadAutoCheckUpdates(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_AUTO_CHECK);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

export function saveAutoCheckUpdates(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_AUTO_CHECK, enabled ? "true" : "false");
  } catch {
    // ignore storage quota errors
  }
}

export function loadSkippedVersion(): string | null {
  try {
    return localStorage.getItem(STORAGE_SKIPPED_VERSION);
  } catch {
    return null;
  }
}

export function saveSkippedVersion(version: string | null): void {
  try {
    if (!version) {
      localStorage.removeItem(STORAGE_SKIPPED_VERSION);
    } else {
      localStorage.setItem(STORAGE_SKIPPED_VERSION, normalizeVersion(version));
    }
  } catch {
    // ignore
  }
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

/**
 * Returns > 0 if version `a` is newer than `b`, < 0 if older, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const clean = (v: string) => {
    const [core, pre] = normalizeVersion(v).split("-", 2);
    const nums = core.split(".").map((n) => parseInt(n, 10) || 0);
    return {
      major: nums[0] ?? 0,
      minor: nums[1] ?? 0,
      patch: nums[2] ?? 0,
      pre: pre ?? "",
    };
  };
  const va = clean(a);
  const vb = clean(b);
  if (va.major !== vb.major) return va.major - vb.major;
  if (va.minor !== vb.minor) return va.minor - vb.minor;
  if (va.patch !== vb.patch) return va.patch - vb.patch;
  if (va.pre === vb.pre) return 0;
  if (!va.pre) return 1; // stable > prerelease
  if (!vb.pre) return -1;
  return va.pre.localeCompare(vb.pre);
}

interface RawGitHubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface RawGitHubRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: RawGitHubAsset[];
}

export function pickRecommendedAsset(
  assets: RawGitHubAsset[],
  os: string,
  arch: string
): ReleaseAssetInfo | null {
  const valid = assets
    .filter((a): a is Required<Pick<RawGitHubAsset, "name" | "browser_download_url">> & { size?: number } =>
      Boolean(a.name && a.browser_download_url)
    )
    .map((a) => ({
      name: a.name,
      downloadUrl: a.browser_download_url,
      size: a.size ?? 0,
    }));

  if (valid.length === 0) return null;

  const isArm = arch.includes("aarch64") || arch.includes("arm64");
  const isX64 = arch.includes("x86_64") || arch.includes("x64") || arch.includes("amd64");

  const hasArmTag = (lower: string) =>
    lower.includes("aarch64") || lower.includes("arm64") || lower.includes("applesilicon");
  const hasX64Tag = (lower: string) =>
    lower.includes("x64") || lower.includes("x86_64") || lower.includes("amd64") || lower.includes("intel");

  const hasMacTag = (lower: string) =>
    lower.includes("macos") || lower.includes("darwin") || lower.includes("osx") || lower.includes("applesilicon");
  const hasWinTag = (lower: string) =>
    lower.includes("windows") || lower.includes("win64") || lower.includes("win32") || lower.includes("-win-");
  const hasLinuxTag = (lower: string) =>
    lower.includes("linux") || lower.includes("kylin") || lower.includes("ubuntu") || lower.includes("debian");

  const scoreAsset = (a: ReleaseAssetInfo): number => {
    const lower = a.name.toLowerCase();
    if (lower.endsWith(".sig") || lower.endsWith(".json")) return -1;

    // Hard OS exclusion: NEVER recommend an archive/installer belonging to another OS
    if (os === "macos" && (hasWinTag(lower) || hasLinuxTag(lower))) return -1;
    if (os === "windows" && (hasMacTag(lower) || hasLinuxTag(lower))) return -1;
    if (os === "linux" && (hasMacTag(lower) || hasWinTag(lower))) return -1;

    // Hard arch exclusion when opposite arch is explicitly tagged (and not a universal binary)
    if (!lower.includes("universal")) {
      if (isArm && hasX64Tag(lower) && !hasArmTag(lower)) return -1;
      if (isX64 && hasArmTag(lower) && !hasX64Tag(lower)) return -1;
    }

    let score = 0;

    if (os === "macos") {
      if (lower.endsWith(".dmg")) score += 60;
      else if (lower.endsWith(".app.tar.gz")) score += 35;
      else if (lower.endsWith(".zip") && hasMacTag(lower)) score += 20;
      else return -1;
    } else if (os === "windows") {
      if (lower.includes("setup") && lower.endsWith(".exe")) score += 60;
      else if (lower.endsWith(".msi")) score += 50;
      else if (lower.endsWith(".exe")) score += 40;
      else if (lower.endsWith(".zip") && hasWinTag(lower)) score += 20;
      else return -1;
    } else if (os === "linux") {
      if (lower.endsWith(".deb")) score += 50;
      else if (lower.endsWith(".rpm")) score += 45;
      else if (lower.endsWith(".appimage")) score += 35;
      else return -1;
    } else {
      return -1;
    }

    if ((isArm && hasArmTag(lower)) || (isX64 && hasX64Tag(lower))) {
      score += 30;
    } else if (lower.includes("universal")) {
      score += 15;
    }
    return score;
  };

  let best: ReleaseAssetInfo | null = null;
  let bestScore = 0;
  for (const asset of valid) {
    const sc = scoreAsset(asset);
    if (sc > bestScore) {
      bestScore = sc;
      best = asset;
    }
  }
  return best;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  const mib = bytes / (1024 * 1024);
  if (mib >= 1) return `${mib.toFixed(2)} MiB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KiB`;
}

export async function checkForAppUpdate(options?: {
  timeoutMs?: number;
}): Promise<UpdateCheckResult> {
  const runtime = await getAppRuntimeInfo();
  const currentVersion = normalizeVersion(runtime.version);
  const timeoutMs = Math.max(options?.timeoutMs ?? 15000, 12000);
  const supportsInAppUpdate =
    isTauriRuntime() && (runtime.os === "macos" || runtime.os === "windows");

  // 1. On macOS & Windows, ALWAYS use native Tauri signed in-app updater
  //    (background download + Ed25519 verify + direct in-place replacement + auto restart).
  //    NEVER silently fall back to opening a browser for download!
  if (supportsInAppUpdate) {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const nativeUpdate = await checkNativeUpdater({ timeout: timeoutMs });
        if (nativeUpdate && compareSemver(nativeUpdate.version, currentVersion) > 0) {
          const latestVersion = normalizeVersion(nativeUpdate.version);
          const tagName = `v${latestVersion}`;
          return {
            status: "update-available",
            release: {
              currentVersion,
              latestVersion,
              tagName,
              releaseName: `NotePadPro ${tagName}`,
              publishedAt: nativeUpdate.date || "",
              body: (nativeUpdate.body || "").trim(),
              releaseUrl: `${GITHUB_REPO_URL}/releases/tag/${tagName}`,
              recommendedAsset: null,
              nativeUpdate,
            },
          };
        }
        return {
          status: "up-to-date",
          currentVersion,
          latestVersion: currentVersion,
        };
      } catch (err) {
        lastErr = err;
        // Retry once on transient network/redirect hiccup
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 600));
        }
      }
    }

    const rawMsg = lastErr instanceof Error ? lastErr.message : String(lastErr ?? "unknown error");
    return {
      status: "error",
      currentVersion,
      message: rawMsg,
    };
  }

  // 2. Linux / Kylin (.deb / .rpm) or browser dev preview: check GitHub Releases API
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      method: "GET",
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    });

    if (res.status === 404) {
      return { status: "no-release", currentVersion };
    }
    if (!res.ok) {
      return {
        status: "error",
        currentVersion,
        message: `HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as RawGitHubRelease;
    const tagName = (data.tag_name || "").trim();
    if (!tagName) {
      return { status: "no-release", currentVersion };
    }

    const latestVersion = normalizeVersion(tagName);
    if (compareSemver(latestVersion, currentVersion) > 0) {
      const recommendedAsset = pickRecommendedAsset(
        Array.isArray(data.assets) ? data.assets : [],
        runtime.os,
        runtime.arch
      );
      return {
        status: "update-available",
        release: {
          currentVersion,
          latestVersion,
          tagName,
          releaseName: (data.name || tagName).trim(),
          publishedAt: data.published_at || "",
          body: (data.body || "").trim(),
          releaseUrl: data.html_url || GITHUB_RELEASES_PAGE_URL,
          recommendedAsset,
          nativeUpdate: null,
        },
      };
    }

    return {
      status: "up-to-date",
      currentVersion,
      latestVersion,
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? "timeout"
        : String(err);
    return { status: "error", currentVersion, message };
  } finally {
    clearTimeout(timer);
  }
}
