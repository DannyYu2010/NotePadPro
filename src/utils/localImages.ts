import { readFileBase64, resolveLocalAssetUrl } from "../api/tauri";
import { dirname } from "./outline";

const LOCAL_IMG_CACHE = new Map<string, string>();
const LOCAL_IMG_INFLIGHT = new Map<string, Promise<string | null>>();

export function inferImageMime(pathStr: string): string {
  const lower = pathStr.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".avif")) return "image/avif";
  return "image/png";
}

export function resolveLocalImageAbsPath(noteFilePath: string, rawSrc: string): string {
  let decoded = rawSrc.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw if malformed percent encoding
  }
  const clean = decoded.replace(/^file:\/\//i, "");
  if (clean.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(clean)) {
    return clean;
  }
  const baseDir = dirname(noteFilePath);
  const sep = baseDir.includes("\\") ? "\\" : "/";
  const parts = baseDir.replace(/[\\/]+$/, "").split(/[\\/]/);
  for (const seg of clean.split(/[\\/]/)) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (parts.length > 1) parts.pop();
    } else {
      parts.push(seg);
    }
  }
  const joined = parts.join(sep);
  return baseDir.startsWith("/") && !joined.startsWith("/") ? `/${joined}` : joined;
}

export function getCachedLocalImage(absPath: string): string | undefined {
  return LOCAL_IMG_CACHE.get(absPath);
}

export function invalidateLocalImageCache(absPath: string): void {
  LOCAL_IMG_CACHE.delete(absPath);
  LOCAL_IMG_INFLIGHT.delete(absPath);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("np-local-image-updated", { detail: absPath }));
  }
}

export function resolveImageDisplaySrc(rawSrc: string, noteFilePath?: string): {
  src: string;
  absPath?: string;
  needsLoad: boolean;
} {
  const trimmed = rawSrc.trim();
  if (/^(https?:\/\/|data:|blob:|asset:)/i.test(trimmed)) {
    return { src: trimmed, needsLoad: false };
  }
  if (!noteFilePath) {
    return { src: trimmed, needsLoad: false };
  }
  const abs = resolveLocalImageAbsPath(noteFilePath, trimmed);
  const cached = LOCAL_IMG_CACHE.get(abs);
  if (cached) {
    return { src: cached, absPath: abs, needsLoad: false };
  }
  return { src: resolveLocalAssetUrl(abs), absPath: abs, needsLoad: true };
}

export function loadLocalImageBase64(absPath: string): Promise<string | null> {
  const existing = LOCAL_IMG_CACHE.get(absPath);
  if (existing) return Promise.resolve(existing);
  const inflight = LOCAL_IMG_INFLIGHT.get(absPath);
  if (inflight) return inflight;

  const p = readFileBase64(absPath)
    .then((b64) => {
      const dataUrl = `data:${inferImageMime(absPath)};base64,${b64}`;
      LOCAL_IMG_CACHE.set(absPath, dataUrl);
      return dataUrl;
    })
    .catch(() => null)
    .finally(() => {
      LOCAL_IMG_INFLIGHT.delete(absPath);
    });

  LOCAL_IMG_INFLIGHT.set(absPath, p);
  return p;
}
