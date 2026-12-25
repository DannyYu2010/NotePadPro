<p align="center">
  <img src="src-tauri/icons/logo.svg" width="92" height="92" alt="NotePadPro Logo" />
</p>

<h1 align="center">NotePadPro</h1>

<p align="center">
  <strong>A ~5 MB local-first desktop app for plain text, code, Markdown vaults, PDF editing, Office viewing, and vector whiteboarding</strong>
</p>

<p align="center">
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./docs/USER_GUIDE.md">User Guide</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-1.1.0-2563eb" alt="Version" />
  <img src="https://img.shields.io/badge/license-MIT-10b981" alt="MIT License" />
  <img src="https://img.shields.io/badge/Tauri-v2-f59e0b" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Native-ea580c" alt="Rust" />
  <img src="https://img.shields.io/badge/OS-macOS_%7C_Windows_%7C_Linux_%2F_Kylin-6366f1" alt="OS" />
  <img src="https://img.shields.io/badge/installer-4.2~5.8_MiB-0ea5e9" alt="Size" />
</p>

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/en/markdown-live.png" alt="Live WYSIWYG Markdown Rendering" width="100%" />
  <br />
  <sub>Live WYSIWYG Markdown rendering — headings, callouts, interactive checkboxes, GFM tables, math &amp; code blocks rendered in place</sub>
</p>

<p align="center">
  <img src="docs/screenshots/en/code-split-dark.png" alt="Dark Mode Code Editor with Vim and Split Screen" width="100%" />
  <br />
  <sub>Dark theme — Rust code editing with built-in Vim mode &amp; hybrid relative line numbers alongside a live Markdown split pane</sub>
</p>

<p align="center">
  <img src="docs/screenshots/en/whiteboard.png" alt="Infinite Vector Whiteboard" width="100%" />
  <br />
  <sub>Infinite vector whiteboard — shapes, arrows, sticky notes, red-pen markup &amp; floating tool dock</sub>
</p>

<table>
  <tr>
    <td width="54%" align="center" valign="top">
      <img src="docs/screenshots/en/whiteboard-remote.png" alt="Desktop Whiteboard with Wireless Touchpad QR Popover" width="100%" />
      <br />
      <sub><strong>Desktop Pairing</strong> — click the phone icon for a LAN QR code (multi-adapter switching &amp; 1-click Hotspot on Windows)</sub>
    </td>
    <td width="46%" align="center" valign="middle">
      <img src="docs/screenshots/en/mobile-remote.png" alt="Mobile Browser Wireless Touchpad and Remote Canvas Controller" width="100%" />
      <br />
      <sub><strong>Phone Remote</strong> — scan with WeChat/Safari/Chrome for live touch ink, vector eraser &amp; pinch/pan viewport sync</sub>
    </td>
  </tr>
</table>

---

## Why This Exists

Day-to-day engineering and writing usually means juggling five separate apps: a fast text editor for logs and legacy encodings, an IDE for reading code, a Markdown editor for notes, a PDF tool for quick text fixes, Office just to glance at a `.docx`/`.pptx`, and a whiteboard tool for rough diagrams. Most modern cross-platform options bundle Electron (100–350 MB each) or lock basic features behind subscriptions.

**NotePadPro** puts all of these into one native **Tauri v2 + Rust** app with a **4.2–5.8 MiB** installer. Everything stays as ordinary files on your own disk — no accounts, no cloud lock-in, no telemetry, and MIT open-source.

---

## How It Compares

| Feature | NotePadPro | Classic Lightweight Editors | Typical Electron Editors / Note Apps |
| :--- | :--- | :--- | :--- |
| **Installer Size** | **4.2 – 5.8 MiB** | ~4.5 MB | ~80 – 300 MB+ |
| **macOS / Windows / Linux & Kylin** | **All (`x86_64` & `ARM64`)** | Mostly Windows only | Rarely supports ARM Linux/Kylin |
| **License / Price** | **MIT Open Source** | Free | Proprietary or paid tiers |
| **Live WYSIWYG Markdown** | **Built-in (free HTML/PDF export)** | No | Plugin or paid |
| **Legacy CJK Encodings (`GBK`/`GB18030`)** | **Auto-detect + lossless convert** | Yes | Often UTF-8 only / manual config |
| **Go to Definition & Global Regex Search** | **Built-in (zero plugins)** | Search only | Requires language extensions |
| **Vim Keybindings** | **Built-in (`jk`, relative lines)** | Plugin | Extension |
| **Direct PDF Text Edit & Redaction** | **Built-in** | No | No or view-only |
| **Offline `.docx` / `.pptx` View & L1 Edit** | **Built-in (lossless XML edit)** | No | No |
| **Vector Whiteboard + Phone QR Remote** | **Built-in (no app; live ink + pan/zoom remote)** | No | No |

---

## What It Does

### 1. Small Binary, Real Cross-Platform Support (`x86_64` & `ARM64`)
- Uses the OS system WebView instead of bundling Chromium, keeping installers at **4.2–5.8 MiB** (portable single-file Windows `.exe` ~8 MiB) with near-instant startup.
- Builds natively for **macOS** (Apple Silicon & Intel), **Windows 10/11** (x64 & ARM64, installer + portable `.exe`), and **Linux / Kylin OS** (`.deb` & `.rpm` for both `x86_64` and `ARM64` including Phytium / Kunpeng / Hygon).
- Multi-tab workspace with split-screen (`Cmd/Ctrl + \`), independent OS windows sharing one Rust process, **automatic session & exact reading/editing position restore on restart** (scroll offset, cursor line/col, PDF page, PPT slide, whiteboard camera), OS "Open With" integration, and drag-and-drop file/folder opening.

### 2. Local Markdown Vault & Live WYSIWYG Editing
- **Plain folders, zero lock-in**: Point NotePadPro at any local directory and it immediately works as a nested Markdown vault. Files stay standard `.md` files on disk, external changes sync automatically, and you can reorder items or move notes/whiteboards into folders via drag-and-drop.
- **Live WYSIWYG by default**: Built directly on CodeMirror 6 (only ~4 KB gzipped overhead). Headings, bold/italic/strikethrough, highlights, colored text, inline code, code blocks, blockquotes, Callouts, dividers, clickable checkboxes, GFM tables, KaTeX math (`$` / `$$`), and local images render **in place** — only the line your cursor is on expands raw Markdown syntax.
- **4 switchable views**: `Live WYSIWYG`, `Split`, `Preview`, and `Source`.
- **Full toolbar & free export**: Visual `6×6` table picker, 8 text colors, 6 highlighters, Callouts (`NOTE`/`TIP`/`IMPORTANT`/`WARNING`), code blocks with 1-click Copy, Focus Mode, `Cmd/Ctrl + V` screenshot paste directly into `.assets/` with click-to-zoom lightbox, standalone HTML export (with images embedded), and vector PDF print.

### 3. Plain Text, Code Reading & Vim Mode
- **No garbled legacy files**: Automatic detection and lossless conversion across `UTF-8`, `UTF-8 BOM`, `GB18030`, `GBK`, and `UTF-16 LE/BE`, plus 1-click `LF / CRLF` switching.
- **Persistent Scratchpad**: Hit `+` anytime for a plain-text draft that saves automatically to local app data (no forced Markdown mode), with multi-select cleanup, auto-retention (`Forever` / `7d` / `30d`), and 1-click archive to Vault.
- **Code navigation without plugin setup**: Syntax highlighting & folding for 20+ languages; open any folder in Directory mode for `Cmd/Ctrl + Click` / `F12` Go to Definition (with Python/C++ local scope, `self`/`this`, and constructor inference), `Cmd/Ctrl + Hover` preview cards, `Shift + F12` Find References, **double-click variable type/size inspection**, and fast Rust global search (`Cmd/Ctrl + Shift + F`: case-sensitive, whole word, regex, fuzzy, file glob).
- **Built-in Vim mode**: Toggle in Settings for Normal / Insert / Visual / Visual Block modes, hybrid relative line numbers, `jk` → `Esc`, and Ex commands (`:w`, `:q`, `:wq`, `:x`).

### 4. Direct PDF Editing (Not Just Viewing)
- Powered by `pdf.js` for sharp HiDPI rendering and `pdf-lib` + Rust `lopdf` for non-destructive saving:
  - **Inline text editing**: Click existing text on any PDF page to edit it in place while keeping position, size, and CJK fonts, or insert new text anywhere;
  - **Annotations & redaction**: Pressure-sensitive ink pen, highlighter, arrows/boxes, hold-to-snap geometry, and permanent black redaction bars;
  - **Page management**: Rotate pages, delete pages, merge multiple PDFs, and save back to the original file or Save As.

### 5. Lightweight Word (`.docx`) & PowerPoint (`.pptx`) Viewer + L1 Lossless Editing
- Hand-written pure-Rust OOXML parser & lossless XML patcher (`zip` + `quick-xml`) so you can inspect and make quick text edits offline without opening Word or PowerPoint:
  - **`.docx`**: Headings feed the Outline Drawer; supports inline formatting, lists, merged tables, embedded images, proportional X/Y zoom (`Ctrl/Cmd + Wheel`), find prev/next with smooth scroll-to-match & batch replace, and **click-to-edit paragraphs/table cells** while preserving all original formatting, styles, and media byte-for-byte;
  - **`.pptx`**: Slide thumbnail strip with **drag/button reorder & delete**, **click-to-edit slide text & table cells**, editable speaker notes, cross-slide find & replace, `Ctrl/Cmd + Wheel` zoom, and fullscreen presentation mode;
  - Legacy `.doc` / `.ppt` files include a 1-click button to open in your system default app.

### 6. Infinite Vector Whiteboard + QR-Code Phone Remote Control (Highlight)
Sketching diagrams or marking up screenshots with a mouse or trackpad is clunky. NotePadPro pairs a full desktop vector whiteboard with a **scan-to-control wireless phone touchpad**:

#### Desktop Vector Whiteboard (`.npdraw`)
- Infinite dot/grid/blank canvas, floating glass tool dock, 4 quick pen slots, pressure/velocity ink, hold-to-snap lines/rectangles/circles, magnetic connector anchors, Lasso group move/scale/recolor/duplicate, partial & whole-stroke eraser, laser pointer, double-click text, 5-color sticky notes, and `Cmd/Ctrl + V` screenshot paste;
- Includes a **2.5× Magnified Handwriting Box** and **no-click trackpad glide** (hold `Option/Alt` or `D` on any laptop to draw without pressing down);
- Saves as editable `.npdraw` files, drags directly into Vault folders, and exports crisp PNG or vector SVG.

#### Scan-to-Draw & Remote Canvas Control from Your Phone (Pure LAN, Zero App)
```text
Phone Browser / WeChat QR Scan ──Direct LAN (One-Time 64-bit Token)──▶ Live Touch Ink & Remote Desktop Viewport Control
```
- **Instant Wireless Touchpad & Remote**: Click the phone icon in the whiteboard toolbar to show a QR code and scan it with **WeChat, Safari, or Chrome** on any iPhone, Android phone, or iPad — **no mobile app to install, no cloud relay, and no impact on your Internet connection**;
- **Remote Pan, Zoom & Actions**: Pinch-to-zoom, two-finger pan (or 1-finger Hand tool `✋`), and Fit-to-Canvas (`⌖`) on your phone **move and zoom the desktop whiteboard in real time** — walk around during a presentation or screen share while zooming into details, annotating by hand, undoing (`↶`), or clearing the board straight from your phone;
- **Full Mobile Drawing Tools**: 4 customizable pen slots, arrows/boxes, and a **vector eraser (Partial & Whole-Stroke modes + adjustable size)**, with iOS/WeChat long-press callouts suppressed for uninterrupted drawing;
- **Smart LAN & Hotspot Handling**: Automatically skips VPN/proxy virtual TUN interfaces (`utun*`, `198.18.0.x`), supports 1-click switching across multiple LAN adapters (Wi-Fi / Ethernet), and includes a **1-click Mobile Hotspot** button on Windows 10/11; clicking Disconnect or closing the tab immediately shuts down the local server.

### 7. Typography, Themes & 8 Languages
- **Fonts**: 13 editor fonts + 7 reading fonts built in, including **Microsoft YaHei (微软雅黑)**, PingFang SC, Noto Sans SC, Songti, LXGW WenKai, JetBrains Mono, Fira Code, and Cascadia Code, plus custom system font name input and per-note reading font switching.
- **Themes & i18n**: Light & Dark themes and 8 UI languages (`简体中文`, `繁體中文`, `English`, `日本語`, `Deutsch`, `Français`, `Español`, `العربية`, plus System Auto-Detect).
- **Optional Update Notifications**: Built-in GitHub Releases update checker (can be toggled off in Settings → About for strict offline/air-gapped use). When a newer release is published, an in-app prompt shows the release notes, matches the right package for your OS & CPU architecture, and lets you choose Download, Later, or Skip Version.

---

## Release Sizes by Platform

| OS | Architecture | Package Format | Measured Size |
| :--- | :--- | :--- | ---: |
| **macOS** | Apple Silicon (`aarch64`) | `.dmg` / `.app` | **5.59 MiB** (`.app` 8.17 MiB) |
| **macOS** | Intel (`x86_64`) | `.dmg` / `.app` | **5.75 MiB** (`.app` 8.77 MiB) |
| **Windows 10/11** | x64 (`x86_64`) | NSIS `-setup.exe` / Portable `.exe` | **4.35 MiB** / **8.22 MiB** |
| **Windows 10/11** | ARM64 (`aarch64`) | NSIS `-setup.exe` / Portable `.exe` | **4.16 MiB** / **7.75 MiB** |
| **Linux / Kylin OS** | x86_64 (`amd64` / Hygon / Zhaoxin) | `.deb` / `.rpm` | **5.61 MiB** / **5.62 MiB** |
| **Linux / Kylin OS** | ARM64 (`arm64` / Phytium / Kunpeng) | `.deb` / `.rpm` | **5.52 MiB** / **5.53 MiB** |

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Cmd / Ctrl + N` | New plain-text tab |
| `Cmd / Ctrl + S` | Save current file |
| `Cmd / Ctrl + P` | Quick-open file in Vault or workspace |
| `Cmd / Ctrl + Shift + F` | Global content search (Case / Whole Word / Regex / Fuzzy) |
| `Cmd / Ctrl + B` | Toggle left sidebar |
| `Cmd / Ctrl + \` | Toggle split-screen view |
| `Cmd / Ctrl + ,` | Open Settings (Theme, Language, Fonts, Vim, Draft Retention) |
| `Cmd / Ctrl + Click` / `F12` | Go to definition / header |
| `Shift + F12` | Find all references |
| `Option / Alt` or `D` (Whiteboard) | Hold to glide-draw on laptop trackpad without clicking |
| `Space` drag / 2-finger pan (Whiteboard) | Pan infinite canvas |

---

## Project Layout

```text
NotePadPro/
├── src/                              # React 19 + TypeScript + Tailwind CSS v4
│   ├── api/tauri.ts                  # Typed IPC bridge to Rust backend
│   ├── components/
│   │   ├── CodeEditor.tsx            # CodeMirror 6 + Vim + Go-to-Def + Inspect
│   │   ├── MarkdownWorkspace.tsx     # Live WYSIWYG / Split / Preview / Source
│   │   ├── PdfWorkspace.tsx          # pdf.js viewer + pdf-lib L1–L3 direct editor
│   │   ├── DocxWorkspace.tsx         # Read-only Word (.docx) viewer
│   │   ├── PptxWorkspace.tsx         # Read-only PowerPoint (.pptx) presenter
│   │   ├── WhiteboardWorkspace.tsx   # Infinite vector whiteboard + LAN QR pairing
│   │   ├── Sidebar.tsx               # Vault / Directory / Scratchpad + drag-and-drop
│   │   ├── QuickSearchModal.tsx      # Quick open & global search
│   │   ├── SettingsModal.tsx         # Settings & Vim configuration
│   │   └── OutlineDrawer.tsx         # Markdown / Code / DOCX outline
│   ├── utils/
│   │   ├── markdownLivePlugin.ts     # CM6 live WYSIWYG Markdown engine
│   │   ├── inkEngine.ts              # Vector ink, shape snap, eraser & SVG export
│   │   ├── localImages.ts            # Local image resolver & base64 cache
│   │   └── fonts.ts                  # Built-in CJK & monospace font stacks
│   └── i18n/index.ts                 # 8-language UI dictionary
├── src-tauri/                        # Rust + Tauri v2 native core
│   └── src/
│       ├── fs_ops.rs                 # File I/O, tree scan, .assets paste, search
│       ├── encoding.rs               # chardetng + encoding_rs detection/conversion
│       ├── code_intel.rs             # Multi-language definition/scope/reference engine
│       ├── office_ops.rs             # Pure-Rust .docx / .pptx parser
│       ├── pdf_engine.rs             # lopdf page rotate/delete/merge
│       ├── whiteboard_sync.rs        # Embedded HTTP/1.1 + SSE LAN server & QR generator
│       ├── mobile_pad.html           # Zero-dependency mobile touch whiteboard page
│       ├── watcher.rs                # notify filesystem watcher
│       ├── scratchpad.rs             # Local persistent scratchpad store
│       └── window_ops.rs             # Multi-window spawning on shared Rust core
└── docs/                             # Detailed bilingual User Guides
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
# Install dependencies
npm install

# Run in dev mode with hot reload
npm run tauri dev

# Typecheck & Rust unit tests
npx tsc --noEmit
cargo test --manifest-path src-tauri/Cargo.toml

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
- No login, no analytics, no background telemetry. The optional GitHub Releases update check can be turned off anytime in Settings → About for strictly offline/air-gapped machines.
- The LAN whiteboard server only runs while enabled, binds an ephemeral local port protected by a random 64-bit session token, and shuts down immediately on disconnect or tab close.

---

## Contributing & License

Bug reports, ideas, translations, and pull requests are welcome. See [docs/USER_GUIDE.md](./docs/USER_GUIDE.md) for a full walkthrough of all features.

Licensed under the [MIT License](./LICENSE).
