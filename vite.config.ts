import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

/**
 * Modern WKWebView (macOS), WebView2 (Windows), and WebKitGTK (Linux/Kylin)
 * all support WOFF2 natively. Stripping KaTeX's legacy .woff and .ttf fallbacks
 * saves ~876 KB raw (~550 KB compressed) with zero visual difference.
 */
function stripLegacyKatexFonts(): Plugin {
  return {
    name: "strip-legacy-katex-fonts",
    enforce: "pre",
    transform(code, id) {
      if (id.includes("katex") && id.endsWith(".css")) {
        return code.replace(
          /,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)/g,
          ""
        );
      }
      return null;
    },
  };
}

/**
 * NotePadPro renders Mermaid exclusively as SVG (`format: "svg"`).
 * Stripping Mermaid v13's 34 terminal ASCII-art loaders saves ~250 KB raw
 * and ~40 redundant JS chunks while keeping 100% of SVG diagram types.
 */
function stripUnusedMermaidAscii(): Plugin {
  return {
    name: "strip-unused-mermaid-ascii",
    enforce: "pre",
    transform(_code, id) {
      if (id.includes("mermaid") && id.endsWith("/ascii/generated/loaders.js")) {
        return "export const ASCII_LOADERS = {};";
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [stripLegacyKatexFonts(), stripUnusedMermaidAscii(), react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    target: ["es2022", "chrome105", "safari15"],
  },
});
