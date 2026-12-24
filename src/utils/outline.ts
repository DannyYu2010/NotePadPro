import type { OutlineItem } from "../types";

export function extractOutline(content: string, ext: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const lines = content.split("\n");
  const lower = ext.toLowerCase();

  if (lower === "md" || lower === "markdown") {
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.trim().startsWith("```")) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
      if (match) {
        items.push({
          label: match[2].trim(),
          level: match[1].length,
          line: i + 1,
          kind: "heading",
        });
      }
    }
    return items;
  }

  // Code symbol outline (Rust, TS/JS, Python, Go, C/C++, Java)
  const patterns: RegExp[] = [
    /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([a-zA-Z_]\w*)/,
    /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|impl)\s+([a-zA-Z_]\w*)/,
    /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([a-zA-Z_$]\w*)/,
    /^\s*(?:export\s+)?(?:abstract\s+)?(?:class|interface|type)\s+([a-zA-Z_$]\w*)/,
    /^\s*(?:export\s+)?const\s+([A-Z][a-zA-Z0-9_]*)\s*=\s*(?:\(|async\s*\()/,
    /^\s*(?:async\s+)?def\s+([a-zA-Z_]\w*)/,
    /^\s*func\s+(?:\([^)]+\)\s+)?([a-zA-Z_]\w*)/,
  ];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const pat of patterns) {
      const m = pat.exec(line);
      if (m) {
        const indent = line.length - line.trimStart().length;
        items.push({
          label: m[1],
          level: indent >= 2 ? 2 : 1,
          line: i + 1,
          kind: "symbol",
        });
        break;
      }
    }
  }

  return items;
}

export function basename(fullPath: string): string {
  const clean = fullPath.replace(/[\\/]+$/, "");
  const parts = clean.split(/[\\/]/);
  return parts[parts.length - 1] || fullPath;
}

export function dirname(fullPath: string): string {
  const clean = fullPath.replace(/[\\/]+$/, "");
  const idx = Math.max(clean.lastIndexOf("/"), clean.lastIndexOf("\\"));
  if (idx <= 0) return "/";
  return clean.slice(0, idx);
}

export function extname(fullPath: string): string {
  const base = basename(fullPath);
  const idx = base.lastIndexOf(".");
  if (idx <= 0) return "";
  return base.slice(idx + 1).toLowerCase();
}
