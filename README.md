<p align="center">
  <img src="src-tauri/icons/logo.svg" width="92" height="92" alt="NotePadPro Logo" />
</p>

<h1 align="center">NotePadPro</h1>

<p align="center">
  <strong>One ~4.3 MiB native window for your entire engineering &amp; document workflow — Code, Markdown + Mermaid, High-Fidelity Office, PDF, Non-Destructive Review, UML Whiteboard + Phone Projection, and 9 MIT Open-Source Plugins</strong>
</p>

<p align="center">
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./plugins/README.md">Plugin Ecosystem (MIT)</a> ·
  <a href="./docs/USER_GUIDE.md">User Guide</a> ·
  <a href="https://github.com/DannyYu2010/NotePadPro/releases/latest"><strong>Download v2.6.3</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.6.3-2563eb" alt="Version" />
  <img src="https://img.shields.io/badge/license-MIT-10b981" alt="MIT License" />
  <img src="https://img.shields.io/badge/Tauri-v2-f59e0b" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Native-ea580c" alt="Rust" />
  <img src="https://img.shields.io/badge/plugins-12_MIT_Official-8b5cf6" alt="Plugins" />
  <img src="https://img.shields.io/badge/OS-macOS_%7C_Windows_%7C_Linux_%2F_Kylin-6366f1" alt="OS" />
  <img src="https://img.shields.io/badge/installer-4.10~5.70_MiB-0ea5e9" alt="Size" />
</p>

---

## One Window, Zero Bloat: A Real Engineering & Review Workflow

Picture a typical afternoon on an engineering or technical documentation project. Instead of juggling **5 heavy apps** (an IDE, a Markdown app, Office, a PDF tool, a diagramming tool, and a diff tool) eating gigabytes of RAM, you open **one 4.3 MiB NotePadPro window** with side-by-side tabs:

```text
┌───────────────────────────────────────────────────────────────────────────────────┐
│  [📄 arch-design.md]  [📘 spec-v2.docx]  [💻 engine.rs]  [🎨 system.npdraw]  [🔍 Diff] │
├───────────────────────────────────────────────────────────────────────────────────┤
│  • Full-width Markdown with native Mermaid diagrams & hover Ctrl+Wheel zoom       │
│  • High-fidelity Word (.docx) pagination & lossless XML text edits (no Office!)   │
│  • Fast Rust Go-to-Definition, GB18030/GBK auto-detect & non-destructive Review   │
│  • Drag-and-drop UML architecture canvas projected live to your phone via QR      │
│  • Side-by-side Diff, Git/SVN & JSON/SQL formatting — all in one single instance  │
└───────────────────────────────────────────────────────────────────────────────────┘
```

- **True Native Footprint**: Built on **Rust + Tauri v2** (system WebView, zero bundled Chromium). Windows installer is **4.30 MiB**, macOS Apple Silicon DMG is **4.96 MiB**, and the **All-in-One Portable ZIP** (pre-loaded with all 9 official plugins) is only **5.58–5.75 MiB** — extract anywhere and run.
- **Instant Cold Start & Large-File Guard**: Heavy workspaces & plugins lazy-load on demand (`-32%` initial JS payload). Opening a `>20 MB` log streams an instant 2 MB read-only preview with zero UI freeze, and single-instance IPC routes double-clicked files directly into tabs without spawning duplicate processes.
- **100% Local-First & MIT Open Source**: Plain files on your own disk, crash-safe atomic writes, Ed25519-signed in-app auto-updates (optional/disableable for air-gapped networks), no accounts, no telemetry, no paywalls.

---

## How It Compares (Measured `v2.6.3`)

| Capability | **NotePadPro v2.6.3** | Classic Lightweight Text Editors | Read-Only All-in-One Viewers | Typical Electron Apps |
| :--- | :--- | :--- | :--- | :--- |
| **Installer Size** | **4.10 – 5.70 MiB** | ~4.5 MB | ~50 – 150 MB | ~80 – 350 MB+ |
| **All-in-One Portable ZIP** | **5.58 – 5.75 MiB** (all 9 plugins pre-installed) | Partial (Windows only) | Rarely | Rare / huge |
| **OS & CPU Architecture** | **macOS / Windows / Linux & Kylin (`x86_64` & `ARM64`)** | Mostly Windows | Usually no Kylin ARM64 | Rarely ARM Linux/Kylin |
| **License & Source** | **100% MIT Open Source** (app + all 9 plugins) | Free / mixed | Closed-source | Closed or paid tiers |
| **Word / Excel / PPT / PDF** | **Built-in viewer + editable Studio plugins** (lossless `.docx` XML patch, live Excel formulas, PDF edit/redact/merge) | No | Strictly read-only (no Excel formula recalc) | Plugin or paid |
| **Markdown + Mermaid** | **Full-width WYSIWYG, `/` slash menu, Copy as Rich Text, native Mermaid hover zoom & whole-page zoom** | No | Basic / limited | Plugin or paid |
| **Non-Destructive Review Canvas** | **Built-in** (annotate any code/doc without modifying the file) | No | No | No |
| **UML + Whiteboard + Phone QR Remote** | **Built-in** (drag-and-drop UML + live mobile touch projection) | No | No | No |
| **Plugin Ecosystem** | **9 MIT Official Plugins (`16–132 KB` + PDF Studio), 3rd-party registries & local hot-reload** | Heavy DLLs | None | Heavy JS extensions |
| **Legacy CJK & Crash-Safe I/O** | **Auto GBK / 4-byte GB18030 lossless guard + atomic disk writes + single-instance IPC** | Good encoding | Mostly UTF-8 only | Often UTF-8 only |

---

## Screenshots

### Ultra-Lightweight Open-Source Plugin Ecosystem (`plugins/`, MIT)

<p align="center">
  <img src="docs/screenshots/en/plugin-center.png" alt="Plugin Center Marketplace" width="100%" />
  <br />
  <sub><strong>Plugin Center (MIT Open Source)</strong> — 9 official plugins, live marketplace update badges (<code>Update vX → vY</code>), 1-click install / disable / uninstall, third-party registries &amp; local hot-reload sideloading</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/en/plugin-word.png" alt="Word Studio Plugin" width="100%" />
      <br />
      <sub><strong>Word Studio v1.3.0 (~132 KB)</strong> — High-fidelity OOXML styles/theme/shading/borders, East-Asian line grid, real pagination + repeating table headers, 2-page zoom &amp; lossless XML save</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/en/plugin-excel.png" alt="Excel Studio Plugin" width="100%" />
      <br />
      <sub><strong>Excel Studio (~80 KB)</strong> — <code>.xlsx</code> / <code>.csv</code> multi-sheet workbooks, live formula engine (<code>=SUM</code>, <code>=AVERAGE</code>, <code>=IF</code>), formatting &amp; clipboard paste</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/en/plugin-diff.png" alt="Diff Studio Side-by-Side Comparison" width="100%" />
  <br />
  <sub><strong>Diff Studio (~52 KB)</strong> — drag-and-drop panes, right-click compare, inline character highlights, 1-click <code>→</code>/<code>←</code> hunk merge &amp; recursive 2-folder diff</sub>
</p>

### Built-In Core Workspace

<p align="center">
  <img src="docs/screenshots/en/markdown-live.png" alt="Live WYSIWYG Markdown Rendering" width="100%" />
  <br />
  <sub>Full-width Live WYSIWYG Markdown — headings, Callouts, interactive checkboxes, GFM tables, KaTeX math, native Mermaid diagrams with hover <code>Ctrl/Cmd+Wheel</code> zoom &amp; whole-page zoom</sub>
</p>

<p align="center">
  <img src="docs/screenshots/en/code-split-dark.png" alt="Dark Mode Code Editor with Vim and Split Screen" width="100%" />
  <br />
  <sub>Dark theme — Rust code editing with optional Vim mode &amp; hybrid relative line numbers alongside a live Markdown split pane</sub>
</p>

<p align="center">
  <img src="docs/screenshots/en/whiteboard.png" alt="Infinite Vector Whiteboard" width="100%" />
  <br />
  <sub>Dual-layer Vector Whiteboard &amp; UML Architecture Canvas — drag-and-drop diagram shapes, connectors, separate ink markup layer &amp; floating dock</sub>
</p>

<table>
  <tr>
    <td width="54%" align="center" valign="top">
      <img src="docs/screenshots/en/whiteboard-remote.png" alt="Desktop Whiteboard with Wireless Touchpad QR Popover" width="100%" />
      <br />
      <sub><strong>Desktop Pairing</strong> — click the phone icon for a LAN QR code (live UML + ink projection, multi-adapter switching &amp; 1-click Windows Hotspot toggle)</sub>
    </td>
    <td width="46%" align="center" valign="middle">
      <img src="docs/screenshots/en/mobile-remote.png" alt="Mobile Browser Wireless Touchpad and Remote Canvas Controller" width="100%" />
      <br />
      <sub><strong>Phone Remote</strong> — scan with WeChat/Safari/Chrome for live touch ink, landscape mode toggle, vector eraser &amp; pinch/pan viewport sync</sub>
    </td>
  </tr>
</table>

---

## Core Capabilities

### 1. Minimalist 7-Anchor Workspace & Zero-Click Startup
- **Zero-Click "Virtual Blank Paper"**: Launch with no restored tabs and start typing immediately — no modal dialogs, no junk empty scratchpad records.
- **8 Curated Themes & Calm 7-Anchor Bar**: Choose from 4 light eye-care palettes (Pure Light, Bean Green, Parchment, Azure Mist) and 4 dark palettes (Dark Night, Deep Sea, Forest Ink, Obsidian); 7 stable top-bar anchors (`Sidebar`, Split `[+ | ▾]` New, Split `[Open | ▾]`, `Search ⌘P`, `Split`, `Toolbox`, `⋯ More`) plus a sidebar file-type filter (**All / Markdown / Code / Office & PDF / Whiteboard**).
- **Effortless Navigation**: `Ctrl+Tab` MRU tab switching (preserving exact scroll/cursor position), `Cmd/Ctrl+Shift+T` reopen closed tabs, Mouse Back/Forward side-button code navigation, smart LRU memory management, and quiet status-bar micro-hints instead of noisy success toasts.
- **Cross-Platform Single-Instance & Signed Auto-Updates**: Double-clicking multiple files on Windows/Linux/macOS routes cleanly into tabs in one process; built-in Ed25519-signed updater downloads and applies updates directly in-app (can be disabled anytime in Settings for air-gapped environments).

### 2. Ultra-Lightweight Open-Source Plugin Ecosystem (`plugins/`, MIT)
Keep the core app ~4–5 MiB and install only what you need. All 9 official plugins are MIT open-sourced under [`plugins/`](./plugins/README.md) and pre-bundled in every **Portable ZIP**:

| Official Plugin | Disk Size | Highlights |
| :--- | :---: | :--- |
| **Word Studio (`word-studio` v1.3.0)** | ~132 KB | High-fidelity `.docx` engine: full `styles.xml` cascade, `theme1.xml` tint/shade, cell/paragraph shading & borders, real `<w:tcW>` widths, `gridSpan`/`vMerge`, East-Asian `<w:docGrid>` line pitch, `<w:titlePg/>` headers/footers, dynamic pagination with repeating `<w:tblHeader/>`, automatic 2-page zoom & **lossless in-place XML text patch saving** |
| **PPT Studio (`ppt-studio`)** | ~92 KB | High-fidelity `.pptx` editor: per-run rich colors & pt-scaled typography, `theme1.xml` colors, borders/connectors/tables/groups, Outline & 16:9 Thumbnails, `Ctrl/Cmd + Wheel` zoom, speaker notes & `F5` slideshow + laser pointer |
| **Excel Studio (`excel-studio`)** | ~80 KB | Create, edit & save `.xlsx` / `.csv` workbooks, multi-sheet tabs, live formula engine (`SUM`, `AVERAGE`, `COUNT`, `MIN`, `MAX`, `IF`, `ROUND`, `SUMIF`, `COUNTIF`, `CONCAT`), merge/sort/freeze & Excel clipboard paste |
| **Diff Studio (`diff-studio`)** | ~52 KB | Side-by-side file/tab/paste comparison with drag-and-drop panes, right-click compare, inline character highlights, 1-click `→`/`←` hunk merge & recursive 2-folder diff |
| **Git Manager (`git-manager`)** | ~44 KB | Right-click open from any folder/file, built-in config (`user.name`/`email`/remote/proxy/CLI path), branch switcher, `init`/`clone`, status & diff preview, stage/commit, pull/push & log |
| **SVN Manager (`svn-manager`)** | ~40 KB | Right-click open, automatic `svn` discovery + setup guide, credentials & self-signed cert config, `checkout`, status & diff preview, `add`/`revert`/`update`/`cleanup`/`commit` & log |
| **JSON / SQL / XML Formatter (`code-formatter`)** | ~20 KB | Zero-dependency JSON (pretty/minify), SQL (DDL indentation & comment preservation) & XML formatting via toolbar, right-click, or `Shift+Alt+F` (fully undoable with `Cmd/Ctrl + Z`) |
| **Offline Codec & Crypto (`crypto-codec`)** | ~18 KB | 100% offline Base64, URL, Hex, Unicode, HTML Entities, JWT decoder, MD5 / SHA-1 / SHA-256 / SHA-512 hashes & AES-256-GCM/CBC encryption with 1-click Replace Selection & right-click menu |
| **Packet Studio (`packet-studio`)** | ~24 KB | Offline lightweight Wireshark-style analyzer for **PCAP / PCAPNG / Exablaze EXPCAP** (40-bit picosecond timestamps & `exanicX:Y` port tracking), 3-pane protocol tree + linked Hex/ASCII highlight, display filters & Follow TCP Stream |
| **Vim Mode (`vim-mode` v1.1.0)** | ~16 KB | Optional Vim keybindings (defaults to **OFF** until toggled on): Normal/Insert/Visual/Block modes, hybrid relative line numbers, `jk` → `Esc`, Ex commands (`:w`/`:q`/`:wq`) & cheat-sheet |
| **PDF Studio (`pdf-studio`)** | ~2.1 MB (on-demand) | Full PDF editor loaded only when installed (keeps core binary tiny; built-in read-only PDF viewer always works out of the box): inline text edit, ink/highlighter/redaction, page rotate/delete/merge |

- **Marketplace Update Alerts**: Open Plugin Center to see `Update vX → vY` badges for newer official plugins and hot-update in 1 click (strict semver upgrade-only guard never downgrades online-updated plugins).
- **Live Bilingual Sync & Custom Registries**: Switching UI language updates all plugin labels live; supports custom intranet `registry.json` feeds and local `.zip` / folder hot-reload sideloading.

### 3. Non-Destructive Review Mode (Built-In)
- Click **Review** on any open code file, Markdown note, or document to place a transparent annotation canvas over it — **never modifying a single byte of the original file**.
- Circle lines, highlight regions, draw arrows, and attach inline comments stored cleanly in sidecar review metadata keyed by file fingerprint.

### 4. Full-Width Markdown, Native Mermaid & Local Vaults
- **Plain folders, zero lock-in**: Any local directory becomes a Markdown vault with drag-and-drop ordering, real-time disk sync, and automatic `.assets/` screenshot paste (`Cmd/Ctrl + V`).
- **Adaptive Full-Width Layout + Native Mermaid**: Renders Mermaid flowcharts, sequence diagrams, and architecture graphs natively in full height (no cramped nested scrollbars), with **zero-click hover `Ctrl/Cmd + Wheel` zoom & drag-pan** on every diagram and image.
- **Slash (`/`) Quick-Insert Menu & One-Click Copy as Rich Text**: Type `/` on any line to insert headings, lists, task items, tables, Mermaid diagrams, or LaTeX math without leaving the keyboard; click **Copy as Rich Text** to paste styled Markdown + Mermaid directly into WeChat Official Account editors, email, or Word.
- **Word-Style Whole-Page Zoom (`50%–250%`)**: Zoom text, tables, formulas, and images proportionally together, and switch freely across `Live WYSIWYG`, `Split`, `Preview`, and `Source` views + free standalone HTML & vector PDF export.

### 5. Plain Text, Code Intelligence & Crash-Safe Reliability
- **Legacy CJK & Lossless Guard**: Auto-detects `UTF-8`, `UTF-8 BOM`, `GB18030` (4-byte lossless), `GBK`, and `UTF-16 LE/BE`; blocks accidental lossy conversions before writing to disk; atomic temp-file + `sync_all()` + rename writes prevent truncation on crash or full disk.
- **GB-Scale Streaming Huge Files & Selection Inspector**: Files `>20 MB` open in milliseconds via Rust streaming sparse-line indexing (Top/Tail jump, 0%–100% scrub slider, encoding switch & streaming full-file search); selecting a math formula, hex/decimal integer, or Unix timestamp shows a subtle floating inspector card with 1-click Copy.
- **Same-Document Synchronized Split Editing**: View and edit two regions of the same file side by side with independent scroll positions and live minimal-diff synchronization, plus status-bar selection character/line/multi-cursor counts.
- **Zero-Plugin Code Navigation & Multi-Cursor**: Syntax highlighting & folding for 20+ languages, multi-cursor editing (`Cmd/Ctrl + D` / `Alt + Click`), `Cmd/Ctrl + Click` / `F12` Go to Definition (Python/C++ scope & `self`/`this` inference), `Cmd/Ctrl + Hover` preview cards, `Shift + F12` Find References, double-click variable type/size inspection, and Rust global search (`Cmd/Ctrl + Shift + F`).

### 6. Dual-Layer UML Whiteboard + Wireless Phone Projection
- **Structured Diagrams + Freehand Ink**: Drag-and-drop UML / architecture shapes, swimlanes, and connectors onto a dedicated diagram layer, with a **separate freehand ink layer** on top (erase or clear ink in 1 click without touching your diagram).
- **Zero-App Phone Remote & Projection**: Click the phone icon to show a LAN QR code and scan with WeChat, Safari, or Chrome — **both the UML diagram and live ink project to your phone**, with a built-in **Landscape toggle**, pinch/pan desktop viewport control, vector eraser, multi-adapter switcher, and 1-click Windows Hotspot toggle (with clean disconnect/off control).

### 7. Built-In Offline Office & PDF Fallbacks
- Even with **zero plugins installed**, NotePadPro opens `.pdf`, `.docx`, `.pptx`, and `.xlsx` files offline out of the box (with `.docx` outline navigation and `.pptx` presentation view). Installing the optional Studio plugins seamlessly upgrades them to full editors, and disabling/uninstalling cleanly restores the lightweight built-in viewers.

---

## Measured Release Sizes (`v2.4.3`)

| OS | Architecture | Package Format | Measured Size |
| :--- | :--- | :--- | ---: |
| **macOS** | Apple Silicon (`aarch64`) | `.dmg` / `.app` / **Portable ZIP (9 plugins)** | **4.96 MiB** / **7.17 MiB** / **5.62 MiB** |
| **macOS** | Intel (`x86_64`) | `.dmg` / **Portable ZIP (9 plugins)** | **5.09 MiB** / **5.75 MiB** |
| **Windows 10/11** | x64 (`x86_64`) | NSIS `Setup.exe` / **Portable ZIP (9 plugins)** | **4.30 MiB** / **5.71 MiB** |
| **Windows 10/11** | ARM64 (`aarch64`) | NSIS `Setup.exe` / **Portable ZIP (9 plugins)** | **4.10 MiB** / **5.58 MiB** |
| **Linux / Kylin V10** | x86_64 (`amd64` / Hygon / Zhaoxin) | **Kylin V10 Full-Plugins `.deb` (all 12 plugins, bundled WebKit2GTK 4.1 + Mesa EGL, zero `libwebkit2gtk-4.1-0` dep)** / Standard `.deb` & `.rpm` | **~85 MiB** / **~5.7 MiB** |
| **Linux / Kylin OS** | ARM64 (`arm64` / Phytium / Kunpeng) | `.deb` / `.rpm` | **5.67 MiB** / **5.68 MiB** |

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Cmd / Ctrl + N` | New plain-text tab |
| `Cmd / Ctrl + S` | Save current file |
| `Cmd / Ctrl + Shift + T` | Reopen recently closed tab |
| `Ctrl + Tab` | Switch to previous tab (MRU, preserves scroll & cursor position) |
| `Cmd / Ctrl + P` | Quick-open file in Vault or workspace |
| `Cmd / Ctrl + Shift + F` | Global content search (Case / Whole Word / Regex / Fuzzy) |
| `Cmd / Ctrl + B` | Toggle left sidebar |
| `Cmd / Ctrl + \` | Toggle split-screen view |
| `Cmd / Ctrl + ,` | Open Settings (General, Language & Typography, Storage, About) |
| `Cmd / Ctrl + Click` / `F12` | Go to definition / header |
| `Shift + F12` | Find all references |
| `Mouse Back / Forward` | Navigate back / forward across code jump history |
| `Ctrl / Cmd + Wheel` | Hover-zoom Mermaid diagrams & images, or whole-page zoom in Markdown / Office |
| `Option / Alt` or `D` (Whiteboard) | Hold to glide-draw on laptop trackpad without clicking |
| `Space` drag / 2-finger pan (Whiteboard) | Pan infinite canvas |

---

## Project Layout

```text
NotePadPro/
├── plugins/                          # 9 MIT open-source official plugins & registry.json
│   ├── word-studio/                  # Word Studio v1.3.0 (~132 KB)
│   ├── ppt-studio/                   # PPT Studio (~92 KB)
│   ├── excel-studio/                 # Excel Studio (~80 KB)
│   ├── diff-studio/                  # Diff Studio (~52 KB)
│   ├── git-manager/                  # Git Manager (~44 KB)
│   ├── svn-manager/                  # SVN Manager (~40 KB)
│   ├── code-formatter/               # JSON / SQL / XML Formatter (~20 KB)
│   ├── vim-mode/                     # Vim Mode v1.1.0 (~16 KB)
│   ├── pdf-studio/                   # PDF Studio (on-demand full PDF editor)
│   ├── registry.json                 # Official marketplace index
│   └── README.md                     # Plugin developer guide
├── src/                              # React 19 + TypeScript + Tailwind CSS v4
│   ├── api/tauri.ts                  # Typed IPC bridge to Rust backend
│   ├── plugins/                      # Plugin runtime, lazy official catalog & host bridge
│   ├── components/
│   │   ├── PluginCenterModal.tsx     # Marketplace, Installed, Updates & Sideload
│   │   ├── CodeEditor.tsx            # CodeMirror 6 + Go-to-Def + Inspect + Large-File Mode
│   │   ├── MarkdownWorkspace.tsx     # Full-width WYSIWYG + Mermaid + Whole-Page Zoom
│   │   ├── ReviewLayer.tsx           # Non-destructive overlay review & annotation layer
│   │   ├── WhiteboardWorkspace.tsx   # Dual-layer UML/Ink whiteboard + LAN QR projection
│   │   ├── DiagramWorkspaceOverlay.tsx # Drag-and-drop UML & architecture shape palette
│   │   ├── PdfReadOnlyWorkspace.tsx  # Built-in lightweight read-only PDF viewer
│   │   ├── DocxWorkspace.tsx         # Built-in Word (.docx) outline & fallback viewer
│   │   ├── PptxWorkspace.tsx         # Built-in PowerPoint (.pptx) fallback viewer
│   │   ├── XlsxReadOnlyWorkspace.tsx # Built-in lightweight read-only Excel viewer
│   │   ├── Sidebar.tsx               # Vault / Directory / Scratchpad + drag-and-drop
│   │   ├── QuickSearchModal.tsx      # Quick open & global search
│   │   ├── SettingsModal.tsx         # General / Language & Typography / Storage / About
│   │   └── OutlineDrawer.tsx         # Markdown / Code / DOCX outline
│   ├── utils/
│   │   ├── markdownLivePlugin.ts     # CM6 live WYSIWYG Markdown engine
│   │   ├── mermaidRenderer.ts        # Native Mermaid SVG renderer with hover zoom/pan
│   │   ├── interactiveImage.ts       # Hover wheel-zoom & lightbox for Markdown images
│   │   ├── diagramEngine.ts          # UML / architecture shapes, connectors & SVG export
│   │   ├── inkEngine.ts              # Vector ink, shape snap, eraser & SVG export
│   │   ├── updater.ts                # Ed25519-signed in-app updater client
│   │   └── fonts.ts                  # Built-in CJK & monospace font stacks
│   └── i18n/index.ts                 # 8-language UI dictionary
├── src-tauri/                        # Rust + Tauri v2 native core
│   └── src/
│       ├── lib.rs                    # Single-instance IPC routing, menu & command registry
│       ├── plugin_ops.rs             # Plugin lifecycle, portable detection, ZIP/OOXML & VCS
│       ├── review_ops.rs             # Non-destructive review sidecar storage & fingerprints
│       ├── fs_ops.rs                 # File I/O, tree scan, .assets paste, search
│       ├── encoding.rs               # chardetng + encoding_rs, atomic writes & >20MB preview
│       ├── code_intel.rs             # Multi-language definition/scope/reference engine
│       ├── office_ops.rs             # Pure-Rust .docx / .pptx parser & lossless patcher
│       ├── whiteboard_sync.rs        # Embedded HTTP/1.1 + SSE LAN server & QR generator
│       ├── mobile_pad.html           # Zero-dependency mobile touch pad + UML projection
│       ├── watcher.rs                # Cross-platform notify filesystem watcher
│       ├── scratchpad.rs             # Local persistent scratchpad & board recovery store
│       └── window_ops.rs             # Multi-window spawning on shared Rust core
└── docs/                             # Detailed bilingual User Guides & screenshots
```

---

## Building from Source

### Prerequisites
- **Node.js** `>= 20` & **npm**
- **Rust** stable (`rustup`)
- Platform prerequisites ([Tauri v2 docs](https://v2.tauri.app/start/prerequisites/)):
  - **macOS**: Xcode Command Line Tools
  - **Windows**: Visual Studio C++ Build Tools + WebView2 Runtime (built into Win10/11)
  - **Linux / Kylin OS**:
    ```bash
    sudo apt-get install -y build-essential pkg-config libssl-dev \
      libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
      librsvg2-dev patchelf rpm
    ```

### Commands
```bash
# Install dependencies & build PDF Studio plugin
npm install
node plugins/pdf-studio/build.mjs

# Run in dev mode with hot reload
npm run tauri dev

# Typecheck & Rust unit tests
npx tsc --noEmit
cargo test --manifest-path src-tauri/Cargo.toml --locked

# Build native installer for current OS
npm run tauri build
```

Cross-platform build examples:
```bash
# macOS Apple Silicon & Intel
npx tauri build --target aarch64-apple-darwin --bundles app,dmg
npx tauri build --target x86_64-apple-darwin --bundles app,dmg

# Cross-compile Windows x64 from macOS (requires cargo-xwin + llvm + nsis)
npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis

# Linux / Kylin OS (.deb & .rpm)
npx tauri build --bundles deb,rpm
```

---

## Privacy

- All files stay on your local disk; nothing is uploaded anywhere.
- No login, no analytics, no background telemetry. The optional Ed25519-signed GitHub Releases updater can be turned off anytime in Settings → About for strictly offline/air-gapped machines.
- The LAN whiteboard server only runs while enabled, binds an ephemeral local port protected by a random 64-bit session token, and shuts down immediately on disconnect or tab close.

---

## Contributing & License

Bug reports, ideas, translations, and pull requests are welcome. See [docs/USER_GUIDE.md](./docs/USER_GUIDE.md) for a full walkthrough of all features.

Licensed under the [MIT License](./LICENSE).
