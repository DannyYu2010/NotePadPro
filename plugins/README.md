# NotePadPro Plugin Ecosystem & Developer Guide / 插件库与开发指南

NotePadPro features an **ultra-lightweight, open-source (MIT License), zero-bloat plugin architecture**:
- All official plugins in [`plugins/`](./) are open-source alongside NotePadPro under the **MIT License**.
- Core app stays **~6.2 MB** (4 MB installer); official plugins are pure ES Modules + CSS variables (plus an offline **Portable ZIP** pre-packed with all 9 official plugins).
- Supports **Official Marketplace**, **Third-Party / Intranet Registry URLs (`registry.json`)**, and **Local Sideload (`.zip` / `.npplugin` or local dev folder with hot-reload)**.
- Clean **Enable / Disable / Uninstall** (removes styles, toolbar buttons, panels, open tabs, disk files, and optional storage) plus **Safe Mode**.

---

## Official Plugins / 首批官方极轻插件

| ID | Name | Size | Capabilities |
| :--- | :--- | :---: | :--- |
| `pdf-studio` | **PDF Studio / PDF 工作室** | ~2.1 MB | Offline PDF editor & annotator: HiDPI rendering, rotate/delete/merge pages, text overlays, whiteout redaction, freehand pen/highlighter markup, and direct PDF saving (overrides 0 KB built-in native read-only viewer when enabled). |
| `word-studio` | **Word Studio / Word 文档工作室** | ~73 KB | L2 rich `.docx` editor: 3-tab Home/Insert/Page ribbon, outline navigation, rich formatting, lists, tables, images, find/replace, 2-page zoom layout (overrides built-in viewer when enabled). |
| `ppt-studio` | **PPT Studio / PPT 演示工作室** | ~86 KB | High-fidelity L2 `.pptx` editor: rich multi-color runs, borders/connectors/tables/groups/themes, outline & thumbnails, drag/resize, `Ctrl/Cmd + Wheel` zoom, fullscreen slideshow + laser pointer (overrides built-in viewer when enabled). |
| `excel-studio` | **Excel Studio / Excel 表格工作室** | ~71 KB | Create/edit/save `.xlsx` & `.csv`, multi-sheet, formula engine, formatting & merge, sort, freeze top row, find/replace, Excel clipboard TSV paste. |
| `diff-studio` | **Diff Studio / 差异对比工作室** | ~42 KB | Side-by-side file/tab/paste diff with drag-and-drop panes, right-click compare, inline char highlights, 1-click `→`/`←` hunk merge, and 2-folder comparison. |
| `packet-studio` | **Packet Studio / 抓包分析工作室** | ~24 KB | Offline Wireshark-style PCAP/PCAPNG/EXPCAP capture analyzer with 3-pane packet list, protocol tree, linked Hex+ASCII dump, display filters & Follow TCP Stream. |
| `mysql-studio` | **MySQL Studio / MySQL 数据库工作室** | ~107 KB | High-performance native MySQL / MariaDB / OceanBase client: multi-connection + TLS/self-signed certs, O(log N) keyset pagination for huge tables, visual CRUD, SQL console & drag-and-drop `.sql` file runner. |
| `code-formatter` | **JSON / SQL / XML Formatter / 格式化** | ~13 KB | Zero-dependency JSON (pretty/minify), SQL (DDL `CREATE TABLE` indentation & comment preservation), and XML formatting via toolbar, right-click menu, or `Shift+Alt+F`. |
| `git-manager` | **Git Manager / Git 版本控制** | ~35 KB | Right-click open, Git config (`user`/`remote`/`proxy`/CLI path), branch switch, `init`/`clone`, status & diff preview, stage/commit, pull/push, and commit log. |
| `svn-manager` | **SVN Manager / SVN 版本控制** | ~31 KB | Right-click open, auto-detected CLI + credentials/self-signed cert config, `checkout`, working-copy status & diff preview, `add`/`revert`/`update`/`cleanup`/`commit`, and log. |
| `vim-mode` | **Vim Mode / Vim 键盘编辑风格** | ~8 KB | Lazy-loaded Vim keybindings plugin: Normal/Insert/Visual/Block modes, hybrid relative line numbers, `jk` → `Esc`, Ex commands (`:w`/`:q`/`:wq`), and quick cheat-sheet panel. |

---

## Quick Start: Write Your Own Plugin / 5 分钟开发自研插件

Create a folder (e.g., `my-plugin/`) containing two files:

### 1. `manifest.json`

```json
{
  "id": "my-plugin",
  "name": "我的插件",
  "nameEn": "My Plugin",
  "version": "1.0.0",
  "author": "Your Name",
  "description": "简短说明插件用途",
  "descriptionEn": "Short description of your plugin",
  "main": "main.js",
  "style": "style.css",
  "icon": "puzzle",
  "minAppVersion": "2.2.0",
  "permissions": ["ui:action", "ui:panel", "editor:read", "editor:write"]
}
```

### 2. `main.js` (Standard ES Module)

```js
export function activate(ctx) {
  ctx.ui.registerPanel({
    id: "my-plugin:main",
    title: ctx.isZh ? "我的插件" : "My Plugin",
    render(container) {
      container.innerHTML = `<div style="padding:16px">Hello from ${ctx.manifest.name}!</div>`;
      return () => {
        // optional cleanup when panel closes
      };
    },
  });

  ctx.ui.registerToolbarAction({
    id: "open",
    label: ctx.isZh ? "打开我的插件" : "Open My Plugin",
    onClick: () => ctx.ui.openPanel("my-plugin:main"),
  });
}

export function deactivate() {
  // optional cleanup on disable/uninstall
}
```

### 3. Test & Package / 调试与分发

- **Local Hot-Reload**: Open **Plugin Center (🧩)** → **Sources & Sideload** → **Load Local Plugin Folder** → pick `my-plugin/`. Edit `main.js` and click the reload button in **Installed** for instant hot-reload.
- **Share as Package**: Zip `manifest.json`, `main.js`, and optional `style.css` into `my-plugin.zip` (or `.npplugin`). Anyone can import it directly.
- **Host a Third-Party Registry**: Serve a `registry.json` following the schema of [`plugins/registry.json`](./registry.json) (supporting either `files: { manifest, main, style }` or `downloadUrl` pointing to a `.zip`), then add its URL in **Sources & Sideload**.

---

## Available `ctx` APIs & Permissions / 权限与接口说明

| Permission | API Surface |
| :--- | :--- |
| `ui:action` | `ctx.ui.registerToolbarAction({ id, label, icon, onClick })`, `ctx.ui.registerContextMenuAction({ id, label, icon, scopes, extensions?, onClick })` |
| `ui:panel` | `ctx.ui.registerPanel({ id, title, render })`, `ctx.ui.openPanel(panelId)` |
| `editor:read` | `ctx.editor.getActiveTab()`, `ctx.editor.getOpenTabs()`, `ctx.editor.getContent()`, `ctx.editor.openFile(path)` |
| `editor:write` | `ctx.editor.setContent(text)`, `ctx.editor.createTab(title, content, ext)` |
| `fs:workspace` | `ctx.workspace.getRootDir()`, `pickFile()`, `pickFolder()`, `readFile()`, `writeFile()`, `compareDirs(leftDir, rightDir)` |
| `vcs:git` | `ctx.vcs.git(cwd, subcommand, args)` (strictly allowlisted subcommands only) |
| `vcs:svn` | `ctx.vcs.svn(cwd, subcommand, args)` (strictly allowlisted subcommands only) |
| `db:mysql` | `ctx.mysql.*` (native pooled MySQL / MariaDB / OceanBase connection, O(log N) browse, CRUD, SQL console & streaming `.sql` file execution) |
| *(always available)* | `ctx.isZh`, `ctx.ui.notify(msg)`, `ctx.storage.get/set/clear` |
