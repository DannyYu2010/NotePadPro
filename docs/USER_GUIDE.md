# NotePadPro User Guide

[English](./USER_GUIDE.md) · [简体中文](./USER_GUIDE.zh-CN.md) · [Back to README](../README.md)

This guide walks through every workspace and power feature in **NotePadPro**.

---

## 1. Three-Mode Sidebar

Toggle the left sidebar anytime with `Cmd/Ctrl + B`:

1. **Vault (`文档库`)**:
   - Click **Select Local Folder** to turn any local directory into a hierarchical Markdown knowledge base.
   - Supports multiple vaults with 1-click switching; removing a vault from the list never deletes files on disk.
   - Click `+` to create a new Markdown note directly in a new tab. Type an optional Notion-style title at the top of the editor and press `Enter` to automatically sync the `.md` filename.
   - **Drag & Drop**: Drag any note, PDF, or whiteboard tab vertically to reorder items (order persists locally), or drop directly onto a folder (or back onto the root header) to move files on disk.
2. **Directory (`目录`)**:
   - Open any project directory to browse all files and subdirectories like VS Code.
   - Supports quick filename filtering, creating/renaming/deleting files and folders, and real-time external filesystem sync.
3. **Scratchpad (`草稿`)**:
   - Quick plain-text drafts saved automatically to your local app data directory.
   - Use multi-select batch cleanup or 1-click Clear All, configure auto-retention (`Forever` / `7 days` / `30 days`) in **Settings → Storage**, or promote any draft into a Vault `.md` note.

---

## 2. Markdown Studio & Live WYSIWYG Rendering

NotePadPro opens `.md` files in **Live WYSIWYG mode** by default, with 4 switchable modes in the top-right corner of the note toolbar:

| Mode | Best For |
| :--- | :--- |
| **Live (`✨`)** | Distraction-free WYSIWYG writing — syntax hides automatically outside the active cursor line |
| **Split (`◫`)** | Side-by-side raw Markdown + rendered preview |
| **Preview (`👁`)** | Pure reading & interactive checkbox/code-copy view |
| **Source (`</>`)** | Raw Markdown source editing with line numbers & folding |

### Rich Formatting & Assets
- **Screenshots & Local Images**: Copy any screenshot or image and press `Cmd/Ctrl + V` inside a Markdown note. NotePadPro saves it into `.assets/` next to your note and renders it immediately inline. Click an image (or its **Zoom** button) to inspect full-screen; press `Esc` or click anywhere to close.
- **Tables**: Click the Table icon and hover over the `6×6` grid to insert a Markdown table. In Live mode, moving the cursor outside the table renders a clean HTML table; click anywhere on the table to jump back into editing.
- **Math (`KaTeX`)**: Use `$E=mc^2$` for inline formulas or `$$ ... $$` for centered display equations.
- **Callouts**: Use standard GitHub/Obsidian callouts (`> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`).
- **Per-Note Font**: Click the `T` icon on the Markdown toolbar to pick a reading font for the current note (including **Microsoft YaHei**, PingFang SC, Noto Sans SC, Songti, or LXGW WenKai).
- **Free Export**: Export standalone HTML (with embedded local images) or print directly to vector PDF.

---

## 3. Code Editing, Navigation & Vim Mode

### Code Intelligence
When a project directory is open in **Directory** mode:
- **Go to Definition**: `Cmd + Click` (macOS) / `Ctrl + Click` (Windows & Linux) or press `F12` on any function, class, method, variable, `#include`, or `import`.
- **Hover Preview**: Hold `Cmd` (macOS) or `Ctrl` (Windows/Linux) and hover over a symbol to preview its declaration without leaving your line.
- **Find All References**: Press `Shift + F12` (or `Cmd/Ctrl + Click` while already on a definition).
- **Inspect Variable**: Double-click a variable to display its inferred type, size/length (when determinable), and declaration line.
- **History Back / Forward**: Use the top toolbar `←` / `→` buttons to jump back after exploring definitions.

### Vim Mode
Open **Settings (`Cmd/Ctrl + ,`) → Editor** to enable **Vim Mode**:
- Supports Normal, Insert, Visual, and Visual Block modes with a live mode badge in the bottom status bar.
- Optional **Hybrid Relative Line Numbers** (`5j` / `3k` jumping) and **`jk` → `Esc`** quick exit from Insert mode.
- Supported Ex commands: `:w` (save), `:q` (close tab), `:wq` / `:x` (save & close), `/search`, `:%s/a/b/g`.

### Encodings & Line Endings
Click the encoding badge (`UTF-8`, `GBK`, `GB18030`, `UTF-16 LE`, etc.) in the bottom status bar to:
- **Reopen with Encoding**: Re-decode a misdetected legacy file without modifying it.
- **Convert Encoding**: Switch target encoding, then press `Cmd/Ctrl + S` to write back losslessly.
- Click `LF` / `CRLF` to toggle line endings.

---

## 4. PDF Direct Editing (L1–L3)

Open any `.pdf` by clicking Open File, dragging it into the window, or choosing **Open With → NotePadPro**:
- **Read Mode**: Smooth zoom and page navigation.
- **Direct Text Edit (`T`)**: Click directly on any existing text block on the page to edit it in place while preserving original position, size, and CJK fonts; or click `+ T` to insert new text anywhere.
- **Tablet Ink Pen**: Draw pressure-sensitive freehand annotations, highlights, arrows, and boxes with optional hold-to-snap shape straightening.
- **Redact**: Draw opaque black redaction bars over sensitive content.
- **Page Ops**: Rotate current page, delete current page, or merge additional PDFs into a new file.
- **Save / Save As**: Click the Save badge to apply all pending edits non-destructively to the original file or export a new PDF.

---

## 5. Word (`.docx`) & PowerPoint (`.pptx`) Read-Only Viewer

- Open `.docx` or `.pptx` files directly via drag-and-drop, Open File, or Vault/Directory tree.
- **Word (`.docx`)**: Headings automatically populate the right-hand Outline Drawer (`Cmd/Ctrl + Shift + O` or top-right Outline button). Toggle between standard page width and wide reading width.
- **PowerPoint (`.pptx`)**: Browse via left thumbnail strip or arrow keys, view speaker notes, or enter Fullscreen Presentation Mode (`Esc` to exit).
- **Legacy `.doc` / `.ppt`**: Click **Open with System Default App** to launch Word / WPS / LibreOffice.

---

## 6. Vector Whiteboard (`.npdraw`) & Wireless Phone Touchpad

### Desktop Whiteboard
- Click the Whiteboard icon in the top bar (or open any `.npdraw` file).
- **4 Quick Pen Slots**: Fountain pen, fine pen, highlighter — click an active slot again to adjust color, stroke width, and hold-to-snap shape correction.
- **Trackpad No-Click Glide**: Hold `Option/Alt` or `D` on any laptop and lightly glide your finger on the trackpad to write smoothly without pressing down; release to lift the pen. Two-finger drag pans, pinch zooms.
- **Magnified Handwriting Box**: Click the Zoom Box icon (top-right pill) for a 2× / 2.5× / 3× GoodNotes-style writing strip that auto-advances as you write.
- **Objects**: Double-click blank canvas to type text, add 5-color sticky notes, press `Cmd/Ctrl + V` to paste screenshots for red-pen markup, use Lasso to move/scale/recolor/duplicate groups, or switch to Laser Pointer for presentations.
- **Saving**: Press `Cmd/Ctrl + S` to save as editable `.npdraw`, click **Save to Vault** (or drag the whiteboard tab straight into any Vault folder), or export PNG / vector SVG.

### Wireless Phone / Tablet Touchpad
1. Click the **Phone icon** in the whiteboard's top-right action pill.
2. Make sure your phone and computer are on the **same Wi-Fi / reachable LAN**.
   - If your computer has multiple network adapters (e.g., Wi-Fi + wired Ethernet), click the adapter pills above the QR code to switch instantly.
   - VPN / Clash / Mihomo virtual TUN adapters (`198.18.0.x`) are automatically skipped.
   - On **Windows 10/11**, click **Start Hotspot (`开热点`)** to enable Windows Mobile Hotspot directly and display a 2-step QR (`1. Join Hotspot` → `2. Open Whiteboard`).
3. Scan the QR code with **WeChat** or any **mobile browser**:
   - **1 finger**: Write, draw arrows/boxes, or erase (tap the Eraser icon again to switch between **Partial Eraser** and **Whole-Stroke Eraser** and adjust size).
   - **2 fingers** (or 1 finger with the Hand tool `✋`): Pan and pinch-zoom — the desktop whiteboard follows your phone viewport in real time!
4. Click **Disconnect (`断开`)** (or close the tab) to immediately shut down the temporary LAN server.

---

## 7. Settings, Fonts & Themes

Press `Cmd/Ctrl + ,` (or click the Gear icon in the top-right):
- **Appearance & Language**: Switch Light / Dark theme, pick from 8 UI languages (or Follow System), and customize Editor font, Reading font (including **Microsoft YaHei**), font size, and line height.
- **Editor & Vim**: Enable/disable Vim mode, hybrid relative line numbers, `jk` escape, word wrap, and tab size (`2` or `4` spaces).
- **Storage & Drafts**: Set automatic draft retention period or clear scratchpads in one click.
