#!/usr/bin/env node
/**
 * Stages all official NotePadPro plugins (runtime files only: manifest.json, entry JS, optional CSS)
 * into a target `plugins/` directory for Portable ZIP bundles, with pre-installed `.np-meta.json`.
 *
 * Usage: node scripts/stage-portable-plugins.mjs <target-plugins-dir>
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const pluginsSrcDir = path.join(rootDir, "plugins");
const targetDir = process.argv[2];

if (!targetDir) {
  console.error("Usage: node scripts/stage-portable-plugins.mjs <target-plugins-dir>");
  process.exit(1);
}

const registryPath = path.join(pluginsSrcDir, "registry.json");
const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
const entries = Array.isArray(registry.plugins) ? registry.plugins : [];

fs.mkdirSync(targetDir, { recursive: true });

let stagedCount = 0;
const now = Date.now();

for (const item of entries) {
  const id = item.id;
  if (!id || !item.manifestPath || !item.entryPath) continue;
  const srcManifest = path.join(pluginsSrcDir, item.manifestPath);
  const srcEntry = path.join(pluginsSrcDir, item.entryPath);
  if (!fs.existsSync(srcManifest) || !fs.existsSync(srcEntry)) {
    console.warn(`[stage-portable-plugins] Skipping ${id}: missing manifest or entry`);
    continue;
  }

  const manifest = JSON.parse(fs.readFileSync(srcManifest, "utf8"));
  const outPluginDir = path.join(targetDir, id);
  fs.mkdirSync(outPluginDir, { recursive: true });

  fs.copyFileSync(srcManifest, path.join(outPluginDir, "manifest.json"));

  const entryRel = String(manifest.entry || "main.js").replace(/^\/+/, "");
  const outEntry = path.join(outPluginDir, entryRel);
  fs.mkdirSync(path.dirname(outEntry), { recursive: true });
  fs.copyFileSync(srcEntry, outEntry);

  if (item.stylePath && manifest.style) {
    const srcStyle = path.join(pluginsSrcDir, item.stylePath);
    if (fs.existsSync(srcStyle)) {
      const styleRel = String(manifest.style).replace(/^\/+/, "");
      const outStyle = path.join(outPluginDir, styleRel);
      fs.mkdirSync(path.dirname(outStyle), { recursive: true });
      fs.copyFileSync(srcStyle, outStyle);
    }
  }

  const meta = {
    enabled: true,
    source: "official",
    devSourcePath: null,
    installedAt: now,
  };
  fs.writeFileSync(
    path.join(outPluginDir, ".np-meta.json"),
    JSON.stringify(meta, null, 2),
    "utf8"
  );
  stagedCount += 1;
}

console.log(`Staged ${stagedCount} official plugins into ${targetDir}`);
