# Changelog / 需求变更记录

This project follows `MAJOR.MINOR.PATCH` semantic versioning / 本项目遵循 `MAJOR.MINOR.PATCH` 版本规范：
- **Major (第一位)**：Major architecture release / 大版本架构升级或重大里程碑
- **Minor (第二位)**：Feature iteration / 正常功能迭代版本（如 `1.1.0`）
- **Patch (第三位)**：Bug fixes or small in-iteration additions / 缺陷修复或迭代内堆加的小功能（如 `1.1.1`）

> Every release section below is written in **English + 简体中文** so GitHub Releases and in-app update notifications automatically display bilingual release notes.

---

## [2.6.3] - 2026-12-31

### English

#### Kylin V10 / UOS 20 x86_64 Full-Plugins Edition (Zero `libwebkit2gtk-4.1-0` Dependency) + Toolbox Drag-and-Drop
- **Fixes Kylin V10 `.deb` Installer Failure (`libwebkit2gtk-4.1-0` Unmet Dependency)**:
  - Added dedicated **Kylin V10 / UOS 20 x86_64 Full-Plugins** packages with a self-contained private `glibc 2.35 + WebKit2GTK 4.1 + GTK3` runtime and all **12 official MIT plugins** pre-bundled:
    - **`NotePadPro-v2.6.3-Kylin-V10-x86_64-FullPlugins.deb`**: Declares only `Depends: libx11-6`, installs cleanly via Kylin's graphical installer (`安装器`) or `dpkg -i` on Kylin V10 SP1 (Ubuntu 20.04 / glibc 2.31) without requiring `libwebkit2gtk-4.1-0` from system apt repositories, and automatically seeds all 12 official plugins into the user's writable plugin directory on first launch.
    - **`NotePadPro-v2.6.3-Kylin-V10-x86_64-FullPlugins-Portable.tar.gz`**: Zero-install portable archive — extract anywhere and run `./NotePadPro` (with optional `./install-desktop-shortcut.sh`) with all 12 plugins ready out of the box.
  - Lightweight standard `.deb`/`.rpm` (~5.8 MiB) remain available for Ubuntu 22.04+ / openKylin 2.0 / Fedora.
  - Automated CI verification inside clean `ubuntu:20.04` (glibc 2.31, zero `libwebkit2gtk-4.1-0`) confirms both `.deb` and Portable `.tar.gz` install and launch cleanly.
- **Toolbox Drag-and-Drop Reordering & Drag-to-Pin (Up to 6 Shortcuts)**:
  - Drag plugins inside the Toolbox popover to customize their order or drag directly to pin/unpin up to 6 quick shortcuts on the top toolbar.

### 简体中文

#### 银河麒麟 V10 / UOS 20 x86_64 全插件版（彻底解决 `libwebkit2gtk-4.1-0` 依赖报错）& 工具箱拖拽排序
- **彻底解决银河麒麟 V10 安装报错（`note-pad-pro依赖关系不满足libwebkit2gtk-4.1-0`）**：
  - 专为银河麒麟 V10 SP1 / 统信 UOS 20（Ubuntu 20.04 / glibc 2.31 底座）新增 **x86_64 全插件独立版**，内置隔离的私有 `glibc 2.35 + WebKit2GTK 4.1 + GTK3` 运行时与全部 **12 款官方 MIT 插件**：
    - **`NotePadPro-v2.6.3-Kylin-V10-x86_64-FullPlugins.deb`**：仅依赖系统自带的 `libx11-6`，无需 apt 安装 `libwebkit2gtk-4.1-0`，在麒麟图形化「安装器」中可直接双击安装；首次启动自动将 12 款官方插件初始化至用户可写目录，支持离线开箱即用及后续自由启用/禁用/更新。
    - **`NotePadPro-v2.6.3-Kylin-V10-x86_64-FullPlugins-Portable.tar.gz`**：免安装绿色版，解压即运行 `./NotePadPro`（附带 `./install-desktop-shortcut.sh` 一键创建桌面图标），内置全套 12 款官方插件。
  - 现代 Linux / openKylin 2.0 / Ubuntu 22.04+ 依然保留 ~5.8 MiB 极简轻量 `.deb`/`.rpm` 安装包。
  - CI 流水线新增纯净 `ubuntu:20.04`（glibc 2.31、无 `libwebkit2gtk-4.1-0`）Docker 自动化安装与启动实测验证。
- **工具箱插件拖拽排序与快捷固定（最多 6 个）**：
  - 工具箱菜单支持按住拖拽调整插件顺序，并可直接拖拽固定/取消固定最多 6 个常用插件至顶部工具栏。

---

## [2.6.2] - 2026-12-30

### English

#### Strictly In-App Auto-Updater on macOS & Windows + Atomic Release Publishing
- **Direct In-Place Replacement Only (macOS & Windows)**:
  - Removed the silent fallback that launched an external browser download when the signed updater manifest (`latest.json`) timed out or failed transiently; macOS and Windows now strictly use Tauri's signed in-app download, Ed25519 verification, in-place app replacement, and automatic restart, with an extended 15s timeout and automatic retry.
- **Strict OS & Architecture Asset Guard**:
  - Hardened release asset matching to strictly exclude cross-OS and wrong-architecture archives (preventing macOS from ever matching a Windows Portable `.zip`).
- **Atomic Draft-to-Publish CI Releases**:
  - GitHub Actions now creates a single draft release before parallel builds and publishes it atomically only after macOS, Windows, Linux, and `latest.json` are all uploaded.

### 简体中文

#### macOS / Windows 严格应用内直接替换更新 & 原子发布修复
- **严格应用内直接替换（macOS / Windows 不再静默弹浏览器）**：
  - 移除 `latest.json` 超时或瞬时失败时静默降级打开浏览器下载的逻辑；macOS 与 Windows 统一走 Tauri 签名应用内静默下载、Ed25519 验签、原地替换程序并自动重启，并将检查超时提升至 15 秒且支持自动重试 1 次。
- **严格跨系统 / 跨架构包名校验**：
  - 硬排除跨系统及相反架构产物，彻底杜绝 macOS 误匹配 Windows Portable `.zip` 的问题。
- **CI 草稿原子发布**：
  - 发版流程改为先创建单一草稿 Release，待 macOS / Windows / Linux 全平台安装包与 `latest.json` 全部上传完成后一次性公开，不再出现半成品提前推送更新。

---

## [2.6.1] - 2026-12-30

### English

#### Official Plugin #12 — Native High-Performance MySQL / MariaDB / OceanBase Studio (`mysql-studio` v1.0.0)
- **Built-In Native Rust MySQL Engine (`db:mysql`, `mysql_ops.rs`)**:
  - Powered by pure-Rust `mysql` v28 (`rustls-tls-ring` + `buffer-pool` + `client_ed25519`, zero system OpenSSL dependency across macOS, Windows, and Linux/Kylin).
  - Connects directly to **MySQL 5.7/8.0/8.4**, **MariaDB**, and **OceanBase** (`user@tenant#cluster`, port 2881) with 3 selectable TLS modes: **Disabled** (zero handshake overhead for LAN/local), **TLS Skip Verify** (self-signed certs & direct IP), and **TLS Verify CA** (custom `.pem` CA for cloud RDS).
- **Large-Table Instant Responsiveness**:
  - Persistent connection pool with async `spawn_blocking` execution (zero UI jank) and instant `KILL QUERY` cancellation.
  - Never blocks on automatic `SELECT COUNT(*)` — uses `LIMIT (N + 1)` pagination + instant `information_schema` approximate row counts, with optional on-demand **Exact Count**.
  - Automatic **O(log N) Keyset / Seek Pagination** for single-PK tables and **Deferred-Join Optimization** for deep page jumps, plus truncated large-cell previews (`TEXT`/`JSON`/`BLOB`) with on-demand full-cell inspection.
- **Visual CRUD, SQL Console & Drag-and-Drop `.sql` File Runner**:
  - Browse tables, filter with `WHERE`, sort columns, **Insert rows**, **Double-click inline Update** (with explicit `NULL` toggle), **Transactional batch Delete**, inspect table schema/indexes/`SHOW CREATE TABLE` DDL, and export to `CSV` / `JSON` / `INSERT SQL`.
  - Drag and drop `.sql` files anywhere onto the plugin panel (or right-click `.sql` files in the sidebar/editor) for native Rust streaming execution with UTF-8/GBK auto-detection, `DELIMITER` stored procedure/trigger support, real-time progress bar, destructive SQL warning guard, and line-level error reporting.

### 简体中文

#### 官方第 12 款插件：原生高性能 MySQL / MariaDB / OceanBase 数据库工作室（`mysql-studio` v1.0.0）
- **内置原生 Rust 数据库引擎（`db:mysql`，`mysql_ops.rs`）**：
  - 基于纯 Rust `mysql` v28（`rustls-tls-ring` + `buffer-pool` + `client_ed25519`），零宿主机 OpenSSL 动态库依赖，macOS / Windows / 麒麟 Linux 全平台开箱即用。
  - 原生兼容 **MySQL 5.7/8.0/8.4**、**MariaDB** 与 **OceanBase**（支持 `user@tenant#cluster` 与 2881 端口），内置 3 档 TLS/SSL 模式：**关闭**（本地/内网零握手最快）、**TLS 允许自签名证书/IP 直连**、**TLS 严格校验 CA 证书**（支持导入 `.pem`）。
- **百万级大表极速响应优化**：
  - 常驻连接池 + 异步线程执行不卡 UI，慢查询支持一键 `KILL QUERY` 立即中止。
  - 绝不自动阻塞跑 `SELECT COUNT(*)`：打开大表毫秒级出数（`LIMIT N+1` 探下一页 + `information_schema` 估算行数），需要精确总数可按需点击「精确统计」。
  - 单主键表自动启用 **O(log N) 主键游标翻页（Seek Pagination）**，深分页跳转自动启用**主键延迟关联**；超长 `TEXT/JSON/BLOB` 字段列表页轻量预览、双击再按主键拉取完整内容。
- **可视化增删改查（CRUD）、SQL 控制台与拖拽 `.sql` 文件执行**：
  - 支持多连接管理、库表过滤、WHERE 筛选、列排序、**新增行（INSERT）**、**双击编辑单元格（UPDATE / 设 NULL）**、**勾选批量事务删除（DELETE）**、表结构/索引/`SHOW CREATE TABLE` DDL 查看，以及一键导出 `CSV / JSON / INSERT SQL`。
  - 支持将 `.sql` 文件从系统或侧边栏**直接拖到插件窗口执行**（亦支持 `.sql` 文件右键直达）：Rust 原生流式拆分、自动识别 UTF-8/GBK 编码、完整支持 `DELIMITER` 存储过程/触发器、实时进度条、高危删表语句自动拦截与精准行号报错。

---

## [2.6.0] - 2026-12-30

### English

#### Built-In GB-Scale Huge File Streaming, Offline Packet Studio (PCAP / PCAPNG / EXPCAP), Offline Codec & Crypto, Selection Inspector & Synced Split Editing
- **Built-In GB-Scale Huge File Streaming & Full-File Search (`>20 MB`, Zero Plugins Needed)**:
  - Native Rust streaming engine (`huge_file.rs`, zero extra crates) opens multi-GB logs, CSVs, and SQL dumps in milliseconds by reading only the first 64 KB for encoding detection while building a sparse line-offset index in the background (~32 KB RAM per 1 GB).
  - Virtualized viewer supports instant **Jump to Top / Tail**, **Go to Line**, **0%–100% byte/line scrub slider** (works even while indexing), encoding switcher (`UTF-8` / `GB18030` / `GBK` / `UTF-16`), and **Rust streaming full-file search** with instant jump-to-hit.
- **Official Plugin #11 — Packet Studio (`packet-studio` v1.0.0, ~24 KB, MIT)**:
  - Offline lightweight Wireshark-style capture analyzer supporting **PCAP** (µs/ns, LE/BE), **PCAPNG** (`if_tsresol`), and **Exablaze / Cisco SmartNIC EXPCAP (`.expcap`)** with 40-bit **picosecond hardware timestamps**, `exanic{dev}:{port}` hardware port tracking, error/overflow/drop flags, and heuristic auto-detection even on renamed `.pcap` files.
  - Classic 3-pane layout: color-coded packet list, multi-layer protocol dissection tree (Ethernet II / Linux SLL / 802.1Q VLAN / ARP / IPv4 / IPv6 / ICMP / TCP / UDP / DNS / HTTP / TLS SNI / EXPCAP Footer), and synchronized **Hex + ASCII byte-range highlighting**, plus Wireshark-style display filters (`tcp && port == 18201`, `dev == 0`, `vlan == 100`, `rst`, `http || dns`) and **Follow TCP Stream** (UTF-8/ASCII & Hex Dump).
- **Official Plugin #10 — Offline Codec & Crypto (`crypto-codec` v1.0.1, ~18 KB, MIT)**:
  - 100% local offline developer toolkit: Base64 (padding & URL-Safe toggles), URL, Hex, Unicode, HTML Entities, offline JWT decoder (with localized timestamps), MD5 / SHA-1 / SHA-256 / SHA-512 hashes, and AES-256-GCM / AES-256-CBC (PBKDF2) encryption/decryption — with **Pull Selection**, **Copy**, **Replace Editor Selection**, and editor right-click shortcuts.
- **Non-Intrusive Selection Inspector Floating Card**:
  - Selecting a math expression (`1024*768`, `2^16`, `cos(pi/2)`, `0xFF + 16`), integer/hex value (`0x98BD9B`, `10010011`), or Unix timestamp (10-digit s / 13-digit ms) shows a subtle bottom-right card with 1-click Copy results (HEX/DEC/OCT/BIN & local/UTC time).
- **Same-Document Synchronized Split Editing & Status Bar Selection Stats**:
  - Open the **same file** in both left and right split panes with independent scroll positions and live minimal-diff synchronized editing (never steals focus or resets sibling scroll).
  - Status bar displays live selected character/line counts (`Sel X chars · Y ln`) and multi-cursor count; removed redundant approximate character/minute display from the Markdown top toolbar.

### 简体中文

#### 内置 GB 级超大文件流式浏览与搜索、离线抓包分析（含 EXPCAP）、离线编解码加解密、划词计算卡与同文档同步分屏
- **内置 GB 级超大文件流式浏览与全文搜索（>20 MB 自动启用，免插件）**：
  - 纯 Rust 原生流式引擎（`huge_file.rs`，零新增依赖）：仅读头部 64 KB 实现毫秒级秒开，后台以 4,096 行稀疏索引扫描（1 GB 仅占 ~32 KB 内存）。
  - 支持一键**直达开头 / 末尾（Tail）**、**跳至指定行号**、**0%–100% 拖动定位**（后台索引未完成亦可直达文件尾部）、切换编码（`UTF-8` / `GB18030` / `GBK` / `UTF-16`）与 **Rust 流式全文搜索**点击直达命中行。
- **官方第 11 款极轻插件：抓包分析工作室（`packet-studio` v1.0.0，~24 KB，MIT 开源）**：
  - 纯离线轻量 Wireshark 级抓包分析：原生支持 **PCAP**（微秒/纳秒、大小端）、**PCAPNG** 与 **Exablaze / Cisco SmartNIC `EXPCAP`（`.expcap`）**，严格解析 16 字节尾部 **40 位皮秒硬件时间戳**、`exanic{dev}:{port}` 硬件端口与异常/丢包标志（即使 `.expcap` 重命名为 `.pcap` 也能自动识别）。
  - 经典三栏布局（彩色报文列表 + 多层协议树：Ethernet / 802.1Q VLAN / ARP / IPv4 / IPv6 / ICMP / TCP / UDP / DNS / HTTP / TLS SNI / EXPCAP 尾部 + **Hex/ASCII 精准字节区间联动高亮**），支持过滤表达式（`tcp && port == 18201`、`dev == 0`、`vlan == 100`、`rst`、`http || dns`）与 **追踪 TCP 流（Follow TCP Stream，红蓝双向 UTF-8 / Hex 视图）**。
- **官方第 10 款极轻插件：离线编解码与加解密（`crypto-codec` v1.0.1，~18 KB，MIT 开源）**：
  - 100% 本地离线零依赖：支持 Base64（可选 `=` 填充 / URL-Safe）、URL、Hex、Unicode、HTML 实体、JWT 离线解析、MD5 / SHA-1 / SHA-256 / SHA-512 哈希与 AES-256-GCM / CBC（PBKDF2）加解密，支持一键**读取选区**与**替换编辑器选区**及编辑器右键快捷编解码。
- **划词无打扰悬浮卡（公式计算 + 进制互转 + 时间戳解析）**：
  - 选中数学表达式（如 `1024*768`、`cos(pi/2)`、`0xFF + 16`）、整数/十六进制或 10/13 位 Unix 时间戳，右下角自动浮出结果卡片并支持一键复制。
- **同文档双屏同步编辑 & 底栏选中统计**：
  - 支持在左右分屏同时打开**同一个文档**、各自独立滚动并实时增量同步编辑（不抢焦点、不跳滚动条）；底栏实时展示选中字符/行数及多光标数量，并移除了 Markdown 顶部工具栏冗余的近似字数与分钟数显示。

---

## [2.5.0] - 2026-12-29

### English

#### 8 Curated Themes, Markdown Slash Menu, Rich-Text Copy, Multi-Cursor & Window Close Fix
- **8 Curated Built-In Themes (4 Light + 4 Dark)**:
  - Added 8 pure-CSS color palettes with live mini-previews in **Settings → General**: **Pure Light**, **Bean Green**, **Parchment**, **Azure Mist**, **Dark Night**, **Deep Sea**, **Forest Ink**, and **Obsidian**, synced across sidebar, header, tabs, Markdown, and CodeMirror surfaces with ~2 KB overhead.
- **Markdown `/` Slash Quick-Insert Menu**:
  - Type `/` at the start of a line or after whitespace in Markdown to pop up a keyboard-navigable insert menu (H1–H4, Bullet/Ordered/Task lists, Quote, Callout, Code Block, 3×3 Table, Mermaid Diagram, LaTeX Math, Divider) with bilingual keyword filtering (`↑`/`↓`, `Enter`/`Tab`, `Esc`).
- **One-Click "Copy as Rich Text" for Markdown**:
  - Added a toolbar button to copy rendered Markdown with inline typography styles and Mermaid SVGs directly to the system clipboard — ready to paste cleanly into WeChat Official Account editors, email clients, or Word.
- **Multi-Cursor Code Editing**:
  - Enabled CodeMirror 6 multiple selections: press `Cmd/Ctrl + D` to select successive matching occurrences or `Alt/Option + Click` anywhere to place multiple cursors simultaneously.
- **Sidebar File-Type Filter**:
  - Added a compact file-type filter dropdown (**All Files**, **Markdown**, **Code & Text**, **Office & PDF**, **Whiteboard**) in both Vault and Code Directory modes.
- **Fixed Window Close Button (`×`) on macOS & Desktop**:
  - Added the missing `core:window:allow-destroy` capability required by Tauri v2's `onCloseRequested` flow and replaced browser `window.confirm()` with the native OS dialog (`@tauri-apps/plugin-dialog`) so clicking the window close button always works reliably.

### 简体中文

#### 8 套精选主题、Markdown 斜杠菜单、复制富文本、多光标编辑与窗口关闭修复
- **8 套精选配色主题（4 浅色护眼 + 4 深色沉浸）**：
  - 在「设置 → 通用 → 界面主题与配色」新增 **极简白、豆青护眼、暖纸羊皮、青岚晴空、暗夜静谧、深海幽蓝、松烟墨绿、极客纯黑** 8 套纯 CSS 主题（带可视化缩略预览，全窗口 + 代码区 + Markdown 实时联动变色，几乎零体积增加）。
- **Markdown `/` 斜杠快捷插入菜单**：
  - 在 Markdown 行首或空格后输入 `/` 即弹出悬浮快捷插入菜单，覆盖 H1~H4、无序/有序/待办清单、引用、提示卡片、代码块、表格、Mermaid 流程图、LaTeX 公式与分割线，支持中英文关键词实时过滤与键盘操作（`↑`/`↓`、`Enter`/`Tab`、`Esc`）。
- **Markdown 一键「复制为富文本」**：
  - 工具栏新增一键复制富文本按钮，自动将排版样式内联至 HTML 元素并渲染 Mermaid 图表写入系统剪贴板，可直接粘贴至微信公众号后台、邮件或 Word 不丢样式。
- **代码多光标同时编辑**：
  - 开启多光标编辑能力：`Cmd/Ctrl + D` 连续选中同名词同时修改，`Option/Alt + 点击` 任意位置添加多光标，`Esc` 退回单光标。
- **侧边栏文件类型筛选**：
  - 文档库与代码目录搜索框下方新增类型筛选下拉框（所有文件 / Markdown / 代码与文本 / Office 与 PDF / 矢量画板），一键过滤并支持快捷重置。
- **修复 macOS 等桌面端点击左上角关闭按钮（`×`）关不掉窗口的问题**：
  - 补齐 Tauri v2 关闭窗口所需的 `core:window:allow-destroy` 权限，并将未保存修改确认框升级为系统原生对话框（`@tauri-apps/plugin-dialog`），彻底修复点击红叉无响应问题。

---

## [2.4.3] - 2026-12-29

### English

#### Cross-Platform Single-Instance File Opening & Windows Stability Fixes
- **Single-Instance IPC Routing (`tauri-plugin-single-instance`)**:
  - Added lightweight native single-instance protection across Windows, Linux/Kylin, and macOS as the first startup hook (before WebView2/WebKit creation).
  - Double-clicking multiple associated files (or pressing Enter on a batch of files in Windows Explorer) now forwards file paths directly to the running NotePadPro window as new tabs, unminimizes/focuses it, and exits the transient launcher immediately — completely eliminating duplicate `NotePadPro.exe` / `msedgewebview2.exe` process storms, WebView2 user-data-dir lock deadlocks, and system freezes on Windows.
  - Preserves in-process multi-window support via **New Window** without profile contention.
- **Windows Path & Directory Watcher Fixes**:
  - Stripped Windows verbatim `\\?\` / `\\?\UNC\` prefixes produced by `Path::canonicalize()` so externally double-clicked files match in-app paths cleanly without opening duplicate tabs.
  - Fixed recursive directory watcher ignore rules (`.git`, `.notepadpro`, `node_modules`) to match path components on both Windows `\` and POSIX `/` paths, eliminating unnecessary refresh storms on Windows code directories.

### 简体中文

#### 跨平台单实例打开修复与 Windows 稳定性加固
- **单实例拦截与文件转发（接入 `tauri-plugin-single-instance`）**：
  - 在 Windows / 麒麟 Linux / macOS 桌面端启动最早期（创建窗口与 WebView2 之前）接入轻量原生单实例保护。
  - 在 Windows / Linux 设为默认打开方式后，连续双击多个文件（或选中多个文件回车打开）不再新起多个独立进程，而是毫秒级将文件路径转发给已运行的主窗口新开标签页并置顶聚焦，彻底根治多进程争抢 WebView2 数据目录导致的卡死/死机及重复恢复会话问题。
  - 应用内「新建独立窗口」继续保持单进程多窗口模式，不受影响。
- **Windows 路径与目录监听修复**：
  - 规范化 Windows `canonicalize()` 产生的 `\\?\` / `\\?\UNC\` 扩展路径前缀，避免双击打开与程序内打开的同一文件被识别为两个标签页。
  - 修复目录监听器对 `.git`、`node_modules`、`.notepadpro` 的忽略逻辑在 Windows 反斜杠路径下失效的问题，消除 Windows 代码目录变更事件风暴。

---

## [2.4.2] - 2026-12-29

### English

#### High-Fidelity Lightweight Word Engine, Plugin Market Upgrades & Bilingual Toolbox
- **Word Studio v1.3.0 (High-Fidelity OOXML Pagination & Styling, ~112 KB plugin)**:
  - Full `word/styles.xml` cascade (`docDefaults`, default `Normal`/`TableNormal`, `basedOn` inheritance), `word/theme/theme1.xml` theme colors & tint/shade resolution, and `word/numbering.xml` bullet/number rendering.
  - Full cell & paragraph shading (`<w:shd>`), paragraph/table/cell borders (`<w:pBdr>`, `<w:tblBorders>`, `<w:tcBorders>`), real column widths prioritizing `<w:tcW>` over uniform `tblGrid`, `gridSpan` + `vMerge` rowspans, cell padding (`<w:tcMar>`), and dark-background contrast protection.
  - Authentic East-Asian `<w:docGrid w:linePitch>` line-grid snapping, exact image dimensions from `<wp:extent cx/cy>`, first-page-different headers/footers (`<w:titlePg/>`) positioned inside page margins, real DOM-height pagination with cross-page table splitting & repeating `<w:tblHeader/>` headers, and lossless in-place XML text patch saving.
- **Plugin Marketplace Update UX & Strict Semver Upgrade Guard**:
  - Plugin Marketplace clearly highlights available updates (`Update vX → vY`) with cache-busted fetches so users can update any plugin on demand without reinstalling the app.
  - Host plugin auto-sync now enforces strict semver comparison (`isNewerSemver`), preventing older host builds from ever downgrading plugins updated online.
- **Live Plugin Language Switching & Full Toolbox Listing**:
  - Switching UI language (Chinese ↔ English) immediately re-activates enabled plugins so Toolbox, right-click menus, and panel titles switch language live.
  - Toolbox now lists all enabled plugins grouped cleanly into **Tools** and **Document Studios** (any plugin can be pinned up to 2 on the header) with a clear **+ Install / Manage Plugins...** entry.

### 简体中文

#### Word 工作室高保真轻量引擎升级、插件市场更新优化与双语工具箱
- **Word 文档工作室 v1.3.0（约 112 KB 极轻插件，大幅逼近 WPS/Word 排版）**：
  - 完整解析 `word/styles.xml`（`docDefaults`、默认 `Normal`/`TableNormal` 与 `basedOn` 级联继承）、`word/theme/theme1.xml`（主题色及明暗调色）与 `word/numbering.xml` 编号列表。
  - 完整还原单元格与段落底色（`<w:shd>`，如深蓝封面横幅、深蓝表头、斑马纹）、段落/表格/单元格边框（`<w:pBdr>`/`<w:tblBorders>`/`<w:tcBorders>`）、优先读取真实单元格列宽 `<w:tcW>`、纵横合并（`gridSpan`/`vMerge`）与单元格内边距（`<w:tcMar>`）。
  - 支持东亚文档行网格 `<w:docGrid w:linePitch>` 行高对齐、`<wp:extent cx/cy>` 精确图片尺寸占位、`<w:titlePg/>` 首页不同页眉页脚并正确定位于页边距内、基于真实 DOM 高度动态分页（含长表格跨页拆分与表头重复），以及修改文字时的原地 XML 无损保存。
- **插件市场在线更新体验与“只升不降”保护**：
  - 打开插件市场时自动拉取最新清单（带防缓存参数），有新版本时醒目展示 `有更新 v旧 → v新` 徽标与蓝色「更新」按钮，点击即可热更生效。
  - 主程序启动同步内置官方插件改为严格语义化版本比较（只升不降），绝不会将已在线更新的新版插件误降级回旧版。
- **工具箱中英文实时联动与全插件分组展示**：
  - 切换界面中英文后立即热刷新所有已启用插件，工具箱、右键菜单与面板标题同步切换语言。
  - 工具箱按「工具插件」与「文档工作室」分组列出全部已启用插件（均支持固定最多 2 个到顶栏），底部提供醒目的「+ 安装 / 管理更多插件…」入口。

---

## [2.4.1] - 2026-12-29

### English

#### Minimalist UX, Ultra-Lightweight Startup & UML Diagram Upgrades
- **Ultra-Lightweight Cold Start & On-Demand Lazy Loading**:
  - Moved all 8 bundled official plugin sources out of the initial main bundle into dynamic on-demand loaders (`officialCatalog.ts`), checking versions synchronously and loading plugin bundles only during installation or version upgrade.
  - Code-split heavy workspaces (`MarkdownWorkspace`, `WhiteboardWorkspace`, `DocxWorkspace`, `PptxWorkspace`, `PdfReadOnlyWorkspace`, `XlsxReadOnlyWorkspace`) and infrequent modals (`SettingsModal`, `PluginCenterModal`, `QuickSearchModal`, `ReviewLayer`) via `React.lazy`, dramatically cutting initial JS parse/load overhead on plain-text startup.
- **Minimalist 7-Anchor Top Header & Plugin Toolbox**:
  - Redesigned the top bar into 7 stable anchors with zero layout jump: `[Sidebar]`, `[+ | ▾]` Split New button (click `+` for instant TXT, click `▾` for format picker), `[Open | ▾]` Split Open button (File / Folder / Vault), `[Search ⌘P]`, `[Split]`, `[Toolbox]` popover (housing utility plugins with up to 2 user-pinned quick buttons and hiding document-level Office/PDF studios from top-bar clutter), and `[⋯ More]` popover (Outline, New Window, Reopen Closed Tab, Plugin Center, Settings, Check Updates).
  - Removed duplicate standalone Whiteboard and tab-bar `+` buttons; Back/Forward jump buttons appear only when navigation history exists; persisted sidebar collapsed/expanded state across restarts.
- **Zero-Click "Virtual Blank Paper" Cold Start**:
  - Opening NotePadPro with no restored tabs lands directly on an auto-focused, IME-safe blank writing surface — start typing immediately to materialize a scratchpad tab on the first committed character (empty blank paper never creates junk scratchpad records; closing the last tab stays cleanly empty).
- **Quiet-on-Success, Loud-on-Failure Feedback**:
  - Routine success notifications (Save, Format/Encoding switch, Copy Path, Review Mode toggle, auto-refresh) now render as subtle 1.8s status-bar micro-hints instead of distracting floating Toasts, while preserving all error, conflict, lossy-encoding, and save-destination alerts.
- **Smart LRU Keep-Alive & Reopen Closed Tab (`Cmd/Ctrl+Shift+T`)**:
  - Stateful Office / PDF / Plugin tabs with unsaved edits (`dirty`) always stay mounted with zero edit loss, while clean background stateful tabs are capped at the 2 most recently used to keep memory lean.
  - Added `Cmd/Ctrl + Shift + T` (and More menu entry) to reopen up to 20 recently closed files or scratchpads.
- **Large-File Protection (>5 MB Lightweight Mode & >20 MB Safe Preview)**:
  - Files larger than 20 MB automatically open as a fast 2 MB read-only preview (preventing OOM freezes and accidental truncated saves) with a 1-click **Load Full File** override.
  - Files larger than 5 MB automatically enter Lightweight Mode in `CodeEditor`, disabling heavy syntax highlighting, folding, bracket matching, and autocomplete for smooth 60fps scrolling.
- **UML / Architecture Diagram Drag-and-Drop & Live Mobile Projection**:
  - Fixed dragging any of the 47 UML / Architecture / Sequence / Flowchart shapes from the left shape library directly onto the whiteboard canvas using cross-platform pointer drag-and-drop with a live floating ghost preview and exact world-coordinate drop placement (clicking still inserts at canvas center).
  - Fixed mobile LAN whiteboard projection so the complete UML / Architecture diagram layer (all nodes, lifelines, edges, arrows, and labels) renders crisply live on phones/tablets underneath touch ink strokes and auto-fits via `Fit`.
- **Markdown Adaptive Full-Width, Word-Style Whole-Page Zoom & Zero-Click Image/Mermaid Hover Zoom**:
  - Markdown Live WYSIWYG & Preview/Split modes now default to adaptive full-width layout (with a 1-click Wide ↔ Centered toggle), eliminating wasted half-screen side margins, fixing slight H1 top clipping, and letting tall diagrams/images flow naturally on the page without nested vertical scrollbars.
  - Added Word-style whole-page `Ctrl/Cmd + Wheel` (and trackpad pinch) vector zoom (`50%`–`250%`) that scales the entire page uniformly (margins, layout, tables, code blocks, Mermaid diagrams, and images) with `Cmd/Ctrl + 0` / click-to-reset zoom pill.
  - Every Mermaid diagram and Markdown image (`<img>`) also supports zero-click hover zoom (`Ctrl/Cmd + Wheel` or pinch directly over the graphic, anchored at cursor), horizontal drag-to-pan, and a VS Code-style hover toolbar (`−` / `100%` / `+` / Fit Width `↔` / Reset / Fullscreen) in both Live and Preview modes.
- **Vim Plugin Default OFF (`vim-mode` v1.1.0)**:
  - The official `vim-mode` plugin now defaults to **OFF** on install/startup so standard editing is never hijacked into Normal mode until the user explicitly enables it inside the Vim plugin panel.

### 简体中文

#### 极简体验重塑、极致轻量化冷启动与 UML 架构图增强
- **极致轻量化冷启动与按需懒加载**：
  - 将 8 个内置官方插件源码移出主启动包，改为按需动态加载（仅在安装或版本升级时加载），大幅削减冷启动 JS 解析体积。
  - 将 Markdown、白板、Word/PPT/Excel/PDF 工作区及设置/插件中心/快速搜索/审阅层全部改为 `React.lazy` 按需分包加载，日常纯文本打开更轻更快。
- **极简 7 锚点顶栏与插件工具箱**：
  - 顶栏精简为 7 个稳态锚点、零抖动布局：`[侧栏]`、`[+ | ▾]` 分裂新建钮（点 `+` 零确认直接建纯文本，点 `▾` 选全格式）、`[打开 | ▾]`（文件/目录/文档库）、`[搜索 ⌘P]`、`[分屏]`、`[工具箱]` 浮层（收拢工具类插件并支持自定义固定最多 2 个到顶栏，文档级工作室不再挤占顶栏）、`[⋯ 更多]` 浮层（大纲、独立窗口、恢复关闭标签、插件中心、设置、检查更新）。
  - 移除顶栏重复白板按钮与标签栏末尾重复 `+` 按钮；前进/后退跳转按钮仅在产生跳转历史时出现；自动记住侧栏展开/折叠状态。
- **冷启动「虚拟白纸」零点击即写**：
  - 无历史标签启动时直接进入自动聚焦的空白写作区（完整兼容中文输入法），敲下第一个有效字或粘贴内容后自动落盘为草稿页；未输入时不产生任何空草稿垃圾，手动关完所有标签后保持清爽空态。
- **静默成功、醒目报错反馈分级**：
  - 常规成功提示（保存、切换格式/编码、复制路径、切换审阅模式、外部自动刷新等）改为底部状态栏 1.8 秒轻提示，不再频繁弹窗打断；所有失败报错、冲突警告、编码损字拦截与首次另存路径确认仍保持醒目提示。
- **智能 LRU 保活与恢复关闭标签（`⌘⇧T` / `Ctrl+Shift+T`）**：
  - Office / PDF / 插件标签有未保存修改时永久保活（绝不丢修改），干净的后台重标签仅保留最近使用的 2 个以控制内存占用。
  - 新增 `Cmd/Ctrl + Shift + T` 一键恢复最近关闭的文档或草稿（最多记忆 20 条）。
- **大文件分级保护（>5 MB 轻量模式与 >20 MB 安全预览）**：
  - 超过 20 MB 的大文本默认以 2 MB 只读安全预览极速打开（防卡死、防误保存截断原文件），并提供「仍要完整加载」按钮。
  - 超过 5 MB 的大文本自动关闭语法高亮、代码折叠、括号匹配与自动补全，保持丝滑滚动。
- **UML 架构图拖拽落点与手机端实时投屏修复**：
  - 修复 UML 图形库素材无法直接拖拽到画板的问题：改为跨平台指针拖拽，拖出时带半透明悬浮预览卡片，松手精准落点到画板对应坐标（单击仍支持居中插入）。
  - 修复在 UML 架构图界面投屏到手机时手机端只见白板不见 UML 图的问题：现实时同步完整 UML 节点、生命线、连线箭头与文字标签图层至手机端画布底层，并自动纳入一键适配视野（`适应`），手机可直接对照架构图手写圈画批注。
- **Markdown 宽屏自适应、Word 式整页缩放与图片/Mermaid 悬停直缩**：
  - Markdown 实时渲染与预览/分屏模式默认改为全宽自适应布局（对齐 VS Code，并保留一键「宽屏 ↔ 居中窄栏」切换），彻底消除半屏大白边，修复一级标题顶部轻微裁切，并取消超长图片/Mermaid 的高度截断限制，完整平摊在文档流中不再出现嵌套竖向滚动条。
  - 支持在 Markdown 文档任意位置按住 `Ctrl/⌘ + 滚轮`（或触控板双指捏合）实现 **Word 式整页页面缩放**（`50%`–`250%`，页边距、排版换行、表格、代码块、Mermaid 与图片整体等比缩放），支持 `⌘0` 或点击工具栏缩放角标一键还原 `100%`。
  - 所有 Mermaid 图表与 Markdown 图片在实时模式与预览模式下均支持「悬停直接缩放」：鼠标悬停到图上直接 `Ctrl/⌘ + 滚轮`（或触控板捏合）即以鼠标为中心原地缩放（无需点击或双击弹窗），超宽时支持横向拖拽平移，右上角同步提供悬停微工具栏（缩小/比例/放大/适应宽度 `↔`/重置/全屏）。
- **Vim 插件默认关闭（`vim-mode` v1.1.0）**：
  - 官方 `vim-mode` 插件默认保持**关闭**状态，安装或启动后不会再自动切入 Vim 普通模式或显示左下角 `VIM · NORMAL`，仅在用户主动打开 Vim 插件面板点击开关开启后才生效。

---

## [2.4.0] - 2026-12-28

### English

#### Data Safety & Reliability Hardening (Major Release)
- **Unified Exit, Window Close & Update Relaunch Guard**:
  - Intercepts main window close, `Cmd+Q` / app quit, tear-off window close, and in-app updater `relaunch()` whenever any tab has unsaved edits — prompting cleanly instead of silently discarding work.
  - Large unnamed whiteboards exceeding the `1,500,000`-character `localStorage` threshold (or triggering quota limits) now spill atomically to `app_data_dir/unsaved_boards/` and restore seamlessly on restart instead of vanishing silently.
- **Zero-Loss Tab Keep-Alive for Office, PDF & Plugin Workspaces**:
  - Built-in Word/PPT editors and all stateful studio plugins (**Word Studio**, **PPT Studio**, **Excel Studio**, **PDF Studio**, **Diff Studio**) now stay mounted across tab switches and split-view collapse via CSS keep-alive, completely eliminating edit loss when switching tabs or toggling split panes.
  - Added visibility guards to global keyboard shortcuts so hidden background tabs never intercept active shortcuts.
- **Crash-Safe Atomic File Writes & Async Save Serialization**:
  - Upgraded `write_text_file`, `save_binary_base64`, `scratchpad`, `create_file`, and `plugin_zip_write_entries` to a unified crash-safe/ENOSPC-safe atomic writer (sibling temp file + `sync_all()` + atomic rename with Windows backup-swap rollback), eliminating 0-byte truncation on mid-write failures.
  - Added monotonic `editRev` tracking and per-file serialized save queues so typing during an in-flight save never clears `dirty` prematurely or rolls back newly drawn whiteboard strokes.
- **External Modification Detection & Conflict Protection**:
  - Tracks disk `mtime` and byte size on open tabs; listens to filesystem watcher events, window focus, and Git/SVN/Diff mutations to auto-refresh clean tabs and warn on dirty tabs.
  - Pre-save conflict checks prompt clearly before overwriting externally modified files (with a 1-click **Save Conflict Copy** option) or recreating externally deleted/moved files.
- **Lossless Encoding Protection & GB18030 4-Byte Preservation**:
  - `write_text_file` now checks `encoding_rs` `had_errors` before touching disk, prompting with unmappable character samples (and 1-click fallback to lossless UTF-8) instead of silently corrupting characters into `&#128512;`.
  - Promoted `chardetng`-detected `GBK` to its byte-identical superset `GB18030`, preventing silent corruption of 4-byte GB18030 characters during routine edits; reloading a dirty tab with another encoding now requires explicit confirmation.
- **System Trash / Recycle Bin & Cascading Folder Delete**:
  - Deleting files or folders now moves items safely to the OS Trash / Recycle Bin (macOS `/usr/bin/trash`, Windows Recycle Bin, Linux `gio trash` / Freedesktop Trash) with explicit fallback confirmation if trash is unavailable, checks for unsaved dirty edits across nested folders, and closes affected child tabs cleanly.
- **Scratchpad Multi-Window Merge & Corrupt Backup**:
  - Protected `scratchpads.json` with mutex-guarded item-level merge (`upsert_scratchpad_item` / `delete_scratchpad_items`) and cross-window live sync so multiple windows never overwrite each other.
  - Corrupted `scratchpads.json` is automatically backed up to `scratchpads.corrupt.<timestamp>.bak` with visible alerts; save errors are surfaced clearly instead of falsely claiming auto-saved.
- **Renamed Editable SVG Preservation & Plugin Reliability Fixes**:
  - Fixed renamed editable whiteboard `.svg` files (e.g. `b.svg` copied from `a.npdraw.svg`) being serialized as raw JSON on save — they now always preserve valid editable `<svg>` XML.
  - **PDF Studio**: Fixed Save-As hook (`updateFilePath` instead of `setFilePath`) and added host `np-office-save` binding.
  - **Excel Studio**: Fixed leading zeros (`00123`, stock codes) and >15-digit numeric IDs being stripped/rounded on CSV/XLSX evaluation and export; preserved original CSV encoding and line endings on in-place save.
  - **Diff Studio**: Dragging or right-clicking an open dirty tab now compares live in-memory edits instead of stale disk content; added **Compare vs Disk**, **Undo Merge (`↺`)**, original encoding/line-ending preservation on save, and dirty-tab overwrite confirmation.
- **Universal Rich/Electron Clipboard Paste Fix (Codex / Web / Chat Apps)**:
  - Fixed pasting text copied from Electron/web chat apps (e.g. Codex sessions) failing silently in WebView2 / WKWebView when `text/plain` is empty, accompanied by inline icons, or when using the editor right-click Paste menu. Added a full fallback chain (`text/plain` → `text/markdown` → `text/html` text extraction → `navigator.clipboard` → native OS clipboard via Win32 `CF_UNICODETEXT` / macOS `pbpaste` / Linux `wl-paste`·`xclip`) plus a `Ctrl/Cmd+V` safety net and prevented split-view Whiteboards from intercepting CodeMirror paste events.
- **New File Format Picker on Top `+` Button**: Clicking the top-left `+` button now opens a quick format selector with **Plain Text (`.txt`)** highlighted as the default (`Enter` / `⌘N`), alongside Markdown (`.md`), Vector Whiteboard / Architecture Diagram, all natively highlighted code/data formats (`JSON`, `SQL`, `YAML`, `XML`, `C/C++`, `Python`, `Rust`, `TS`, `JS`, `HTML`, `CSS`), and dynamic Office creation entries (`.docx` / `.pptx` / `.xlsx`) matching currently enabled Studio plugins.
- **CI Regression Gate**: Added 5 new Rust reliability unit tests (15/15 total) and wired `cargo test --locked` into GitHub Actions release builds.

### 简体中文

#### 数据安全与可靠性全面加固（2.4.0 重大版本）
- **关窗 / 退出 / 独立窗口 / 更新重启统一拦截 + 大画板磁盘兜底**：
  - 全面接入 Tauri 窗口关闭拦截（`onCloseRequested`）与应用内自动更新重启前校验：只要任意标签页（含后台/分屏/Word/PPT/Excel/PDF）存在未保存修改，关闭窗口、`Cmd+Q`、关闭独立窗口或更新自动重启均会明确提醒，绝不静默丢弃修改。
  - 超过 `1,500,000` 字符（或触发 `localStorage` 配额上限）的未命名大画板自动原子落盘至 `app_data_dir/unsaved_boards/`，重启自动完整恢复，不再静默丢失。
- **Office / PDF / 插件标签常驻保活，彻底根治切标签丢编辑**：
  - 内置 Word/PPT 编辑器与全部有状态插件（**Word 工作室、PPT 工作室、Excel 工作室、PDF 工作室、差异对比工作室**）采用统一 CSS 常驻保活机制，切换标签页、打开/收起分屏均不再卸载组件，编辑内容、公式、批注、页序与未保存标记 100% 保留；并补齐隐藏标签快捷键隔离，杜绝串键。
- **文本/二进制/ZIP 统一原子安全写盘 + 异步保存版本锁**：
  - 统一升级 `write_text_file`、`save_binary_base64`、`scratchpad`、`create_file` 与 `plugin_zip_write_entries` 为「同目录临时文件 + `sync_all()` 刷盘 + 原子替换（含 Windows 备份回滚）」，彻底根除盘满/中断导致原文件截断为 0 字节的问题。
  - 引入单调编辑版本号（`editRev`）与按文件串行保存队列：保存期间继续输入不会再被旧保存误清未保存红点，画板保存不再回滚新笔画。
- **外部文件修改检测与多窗口冲突保护**：
  - 记录每个打开文件的磁盘 `mtime` 与字节大小，联动目录监听、窗口聚焦及 Git/SVN/Diff 变更事件：干净标签自动无感刷新，脏标签及时告警；保存前检测到外部修改或文件已被删改时强制弹窗（支持**取消 / 另存冲突副本 / 覆盖**），绝不静默覆盖他人修改或幽灵重建已删文件。
- **编码无损拦截 + GB18030 四字节字防降级**：
  - 写盘前严格校验 `had_errors`：遇无法映射字符（如 UTF-8 含 `😀` 转 GBK）默认拒绝写盘并列出异常字符样本，引导改存 UTF-8 或明确确认有损保存。
  - 自动探测到的 `GBK` 统一升级为字节完全兼容的超集 `GB18030`，根治含四字节字符的 GB18030 文件仅做局部编辑即被静默损坏的隐患；脏文件「按编码重读」前增加确认拦截。
- **系统回收站 / 废纸篓删除 + 目录删改级联保护**：
  - 删除文件与目录默认安全移入系统废纸篓/回收站（支持 macOS / Windows / 麒麟 Linux），回收站不可用时再二次弹窗明确告知永久删除；删除前校验目标及子目录内未保存修改，删除目录后自动关闭受影响子标签，防止残留子标签保存幽灵重建目录。
- **草稿箱多窗口合并同步 & 损坏自动备份**：
  - 草稿箱采用后端加锁按条目增量合并（`upsert_scratchpad_item` / `delete_scratchpad_items`）与多窗口实时广播同步，杜绝双窗口互相覆盖；`scratchpads.json` 损坏时自动备份为 `scratchpads.corrupt.<时间戳>.bak` 并告警，写入失败显式报错不再误报「已自动保存」。
- **改名可编辑 SVG 保持与三大插件专项修复**：
  - 修复 `a.npdraw.svg` 改名为 `b.svg` 后保存被写成原始 JSON 的问题，改名后依然严格保存为合法可编辑 `<svg>`。
  - **PDF 工作室**：修复另存为路径回调名（`updateFilePath`）并补齐宿主 `Cmd+S` 保存绑定。
  - **Excel 工作室**：修复前导零（如股票代码 `000001`、邮编 `00123`）及超过 15 位长数字 ID 被转成浮点数截断/失真的问题；原路径保存已有 CSV 时保留原有编码与换行符。
  - **差异对比工作室**：拖入或右键已打开脏标签改为优先对比实时内存修改；新增「比磁盘」一键对比与「撤销合并 (`↺`)」按钮；合并保存保留原编码与换行符，并在覆盖已打开脏标签前弹窗确认。
- **彻底修复从 Codex 等富文本/Electron 会话复制内容无法粘贴的问题**：
  - 修复在 Windows WebView2 / macOS WKWebView 中，从 Codex/网页/聊天工具复制的剪贴板带有富文本 HTML/自定义 MIME、附带图标或使用右键「粘贴」菜单时粘贴无反应的问题：新增完整多级兜底链路（`text/plain` → `text/markdown` → `text/html` 纯文本提取 → `navigator.clipboard` → Rust 原生系统剪贴板读取：Windows Win32 `CF_UNICODETEXT` / macOS `pbpaste` / Linux `wl-paste`·`xclip`），并增加 `Ctrl/Cmd+V` 事件缺失兜底及分屏白板防抢占保护。
- **顶部「+」新建按钮支持选择文件格式**：点击左上角 `+` 弹出新建格式菜单，默认高亮「纯文本 (`.txt`)」（回车直接新建），同时按实际支持能力列出 Markdown、矢量白板/架构图、11 种内置代码/数据格式，并根据已启用的插件动态展示 Word / PPT / Excel 空白文档新建入口。
- **工程回归测试与 CI 门禁**：新增 5 项 Rust 数据安全回归单测（共 15/15 项），并将 `cargo test --locked` 纳入 GitHub Actions 发版前置门禁。

---

## [2.3.6] - 2026-12-28

### English

#### What's New
- **Built-In Mermaid Vector Diagram Rendering (`mermaid@13`, Lazy-Loaded & Cached)**:
  - Native pure-SVG Mermaid rendering built directly into **both** Markdown **Live WYSIWYG** mode and **Split / Preview** mode — supporting Flowcharts (`flowchart TB/LR`, nested `subgraph`, `<br/>` multiline CJK labels), Sequence Diagrams, Class Diagrams, State Diagrams, ER Diagrams, Gantt Charts, Pie Charts, Mindmaps, Architecture, GitGraph, and all 25+ Mermaid diagram types.
  - **Interactive Diagram Toolbar**: Every rendered diagram includes floating **Zoom Out / Scale / Zoom In / Reset / Fullscreen Lightbox / Copy SVG / Edit Source (`</>`)** controls, plus `Ctrl/Cmd + Wheel` zoom, click-and-drag panning when zoomed in, double-click fullscreen lightbox, and automatic Light / Dark theme switching.
  - **Zero Startup Overhead & Offline Export**: Mermaid chunks load lazily via dynamic `import("mermaid")` only when a Markdown document actually contains a `mermaid` block, with an LRU SVG cache for flicker-free editing; **Export Standalone HTML** and **Print / PDF** automatically inline crisp vector SVGs for offline viewing.
  - **Lightweight Build**: Trimmed 34 unused terminal ASCII-art loaders via Vite (`stripUnusedMermaidAscii`), keeping the entire macOS `.dmg` installer under **5 MB** (`4.90 MiB`, `.app` `7.09 MiB`).

### 简体中文

#### 新增与优化
- **主程序原生内置 Mermaid 矢量图表渲染（按需懒加载 + 零闪烁缓存）**：
  - Markdown **实时渲染模式**与**分屏 / 预览模式**全面原生支持 ` ```mermaid ` 图表渲染，完美兼容流程图（`flowchart TB/LR`、多层 `subgraph` 嵌套、`<br/>` 中文多行标签）、时序图、类图、状态图、ER 图、甘特图、思维导图、架构图、Git 图等全部 25+ 种 Mermaid 图表。
  - **交互式图表工具栏**：每个渲染图表右上角均内置 **缩小 / 缩放比例 / 放大 / 重置 / 全屏灯箱 / 复制 SVG / 编辑源码（`</>`）** 按钮，支持 `Ctrl/Cmd + 滚轮` 缩放、放大后拖拽平移、双击全屏查看以及浅色/深色主题自动适配；语法错误时优雅展示错误详情与源码，不卡顿不崩页。
  - **零启动开销与离线导出**：采用动态懒加载，普通文本/代码文件 0 毫秒启动开销；工具栏「插入代码块」新增「Mermaid 图表」一键模板；**导出独立 HTML / 打印 PDF** 自动将 Mermaid 内联为纯矢量 SVG，离线打开即看。
  - **极致轻量化**：构建期自动裁剪 34 个桌面端无用的终端 ASCII 艺术字 loader（省去 84 个冗余 chunk），内置完整 Mermaid 引擎后 macOS 安装包依然控制在 **5 MB 以内**（`.dmg` `4.90 MiB`）。

---

## [2.3.5] - 2026-12-28

### English

#### What's New
- **Built-In 1-Tap Landscape Toggle on Wireless Mobile Whiteboard (`mobile_pad.html`)**:
  - Added a dedicated **Landscape / Portrait** toggle button to the mobile whiteboard top bar that rotates the entire canvas, pointer coordinates, pinch-zoom/pan gestures, and toolbar 90° seamlessly — even inside Android WeChat when WeChat's own landscape setting is turned off.
  - Added `orientationchange` and `visualViewport` listeners with automatic safe-area notch clearance and automatic exit from software rotation if the browser rotates natively into landscape.

### 简体中文

#### 新增与优化
- **无线手机画板新增「一键横屏 / 竖屏切换」按钮（[mobile_pad.html](src-tauri/src/mobile_pad.html)）**：
  - 在手机端画板右上角新增横屏切换按钮，即使在默认锁死竖屏的安卓微信内置浏览器里，也能一键将画布、工具栏及单指绘制/双指缩放坐标原地 90° 无缝旋转为横屏，自动避开刘海/挖孔安全区。
  - 补齐 `orientationchange` 与 `visualViewport` 监听，当系统浏览器原生旋转为横屏时自动退出软件旋转并自适应重排，避免重复旋转。

---

## [2.3.4] - 2026-12-28

### English

#### Bug Fixes & Improvements
- **Windows Mobile Hotspot Controls & Smarter LAN Adapter Priority**:
  - Added a 1-click **Stop Hotspot** (`close_system_hotspot` via Windows WinRT `StopTetheringAsync`) button inside the Wireless Touchpad QR popover whenever Windows Mobile Hotspot is active, cleanly turning off the hotspot and switching back to normal LAN Wi-Fi.
  - Fixed hotspot adapters hijacking the default QR code on startup: normal Wi-Fi / Ethernet LAN adapters now stay selected by default so phones on the same LAN connect immediately; the QR code switches to the hotspot IP only when you explicitly click **Hotspot**, and locks your selected adapter by IP across auto-refreshes.
  - Improved the Step-1 Wi-Fi QR view with full ZXing special-character escaping (`\ ; , " :`), a 1-click **Copy Password** button, and clear guidance to scan the Wi-Fi QR with the phone's system Camera / Wi-Fi scanner (instead of WeChat's scanner, which displays raw `WIFI:...` text).
- **Fixed Overly Thick Brush Strokes on Android / Mobile Remote Drawing**:
  - Fixed Android finger touch reporting constant `e.pressure = 1.0` (now hardware pressure is used only for real styluses `pointerType === "pen"`, while finger touch uses smooth velocity pressure clamped to `[0.36, 0.82]`, with defensive clamping on desktop rendering as well).
  - Tightened mobile zoom-compensation floor (`0.85` instead of `0.35`) and tuned default mobile pen sizes (`3.2 / 3.0 / 2.6`) so strokes drawn from small phone screens match desktop pen thickness naturally.

### 简体中文

#### 修复与优化
- **Windows 无线画板热点一键关闭与默认网卡优先级修复**：
  - 新增 **一键「关热点」** 按钮（调用 Windows WinRT `StopTetheringAsync()`）：检测到共享热点开启时可一键关闭热点并自动切回普通局域网 Wi-Fi，不再一直残留热点网卡。
  - 修复共享热点网卡默认霸占二维码首位导致同网段扫码连不上的问题：默认优先展示普通 Wi-Fi / 有线局域网二维码，仅在主动点击「开热点」时自动切换到热点网段，并按 IP 锁定手动选择的网卡不被刷新重置。
  - 完善热点连接码特殊字符转义，并在「1. 连热点 Wi-Fi」页面补充 **一键复制密码** 与明确提示（请用手机系统相机 / Wi-Fi 扫一扫连热点，避免误用微信扫出纯文本）。
- **彻底修复安卓等手机端扫码画图笔迹过粗的问题**：
  - 修复安卓手机手指触控恒定上报满压感（`e.pressure = 1.0`）的问题：改为仅真实手写笔（`pointerType === "pen"`）读取硬件压感，手指触控统一走平滑速度压感并做安全限幅。
  - 收紧手机端小屏缩放补偿下限（从 `0.35` 调整为 `0.85`）并优化默认笔宽（`3.2 / 3.0 / 2.6`），解决窄屏手机缩放到全图时笔迹在电脑端被放大 3 倍变大刷子的问题。

---

## [2.3.3] - 2026-12-27

### English

#### What's New
- **Architecture / UML / Sequence Diagram Studio Integrated into Vector Whiteboard (~22 KB delta, 0 external deps)**:
  - **47 Original MIT Vector Shapes** across 4 filterable categories: **Sequence & Message Flow** (Lifelines with dynamic vertical sliding ports, Actor Lifelines, Activation Bars, `alt/loop/opt` Frames, Destroy `×`, plus a **1-Click 3-Lane Sequence Diagram Starter**), **Architecture & Infra** (Microservices, Gateways, Load Balancers, Clusters, Redis, Kafka/MQ, Event Bus, DB, OSS, Firewall, Swimlanes, VPC Groups), **Flowchart & Basic**, and **UML / State Machine** (Class, Interface, Package, Component, Use Case, Fork/Join, Start/End).
  - **Rich Connectors & Full Typography**: 4 routing modes (**Orthogonal 90° elbow**, **Horizontal Sequence Message + Self-Call Loops**, **Straight**, **Curved Bezier**), 4 line styles (solid/dashed/dotted/double), 7 independent start/end UML markers (filled/open arrow, hollow triangle for extends/implements, hollow/filled diamond for aggregation/composition, circle), 8 quick presets, plus full node typography (Sans/Mono/Serif, font size, Bold/Italic/Underline, Left/Center/Right align, independent text color).
  - **Explicit Dual-Layer Architecture & Uncluttered Dual Mode**: Separate **Base Diagram Layer** and **Top Brush Annotation Layer** with individual eye visibility toggles and **1-Click Clear Brush Layer Only** (eraser & clear-ink never touch diagram nodes). Switching to **Diagram / UML** mode cleanly tucks the bottom pen dock into a compact bottom-right corner rail.
  - **Lossless Markdown Round-Trip (`.npdraw.svg`)**: 1-click **Insert to Markdown** saves self-contained `.npdraw.svg` (embedding editable JSON in `<metadata>`) into `.assets/`, refreshes open Markdown previews live, and reopens cleanly in Whiteboard for lossless re-editing.
- **Major Core App Slimming (-37% Bundle Size: `.app` 9.84 → 6.21 MiB, `.dmg` 6.62 → 4.04 MiB)**:
  - Stripped legacy KaTeX `.ttf`/`.woff` duplicate fonts (keeping modern `.woff2` only), pruned 100+ antique CodeMirror language modes, removed dead Rust `lopdf`/`png`/`flate2` crates, switched Rust release profile to `opt-level = "z"`, and losslessly compressed app icons.
  - **Unified Zero-Bloat Read-Only + On-Demand Studio Plugins for All 4 Office/PDF Formats**: Built-in 0 KB native read-only PDF viewer (macOS PDFKit / Windows WebView2) and ultra-light 5 KB read-only Excel (`.xlsx`) previewer join built-in Word/PPT viewers; full PDF editing/redaction/merge/markup now ships as the standalone official **PDF Studio (`pdf-studio`)** plugin.
- **All-Plugins Offline Portable ZIP Packages (Windows & macOS)**:
  - Upgraded Portable releases to self-contained **`Portable.zip`** archives pre-packaged with all **9 official MIT plugins** (`pdf-studio`, `word-studio`, `ppt-studio`, `excel-studio`, `diff-studio`, `code-formatter`, `git-manager`, `svn-manager`, `vim-mode`) inside a sibling `plugins/` folder.
  - NotePadPro automatically detects a sibling `plugins/` folder next to `NotePadPro.exe` / `NotePadPro.app` on startup — extract and run 100% offline with every plugin ready out of the box.
- **Vim Mode Pluginized (`plugins/vim-mode`, ~8 KB) & 6-Tab Settings Reorganization**:
  - Extracted Vim editing into an official lazy-loaded plugin; moved Light/Dark theme switch into **Settings → General**, and reorganized Settings into 6 standalone tabs (**General**, **Language & Fonts**, **Editor**, **Drafts & Storage**, **Shortcuts**, **About**).

### 简体中文

#### 新增与优化
- **矢量白板升级集成架构图 / UML / 时序消息流程图引擎（零外库依赖，体积仅增 ~22 KB）**：
  - **47 种原创 MIT 矢量图形**（按「时序消息 / 架构 / 流程 / UML」分类与搜索）：原生支持**时序消息流程图**（生命线任意高度滑动磁吸锚点、角色生命线、激活执行条、`alt/loop` 交互片段框、销毁标记、以及**一键生成 3 泳道消息时序图模板**），同时涵盖微服务、网关、负载均衡、集群、缓存、MQ、事件总线、泳道、UML 类图/接口/包/状态机等。
  - **专业 UML 连线体系与完整字体排版**：支持 4 种路由（正交 90° 折线、水平时序消息线含自调用回环、直线、贝塞尔曲线）、4 种线型（实线/虚线/点线/双线通道）、起终点独立 7 种 UML 端头（同步/异步箭头、空心继承三角、聚合/组合菱形、圆点）与 8 个一键预设；节点支持字体切换（无衬线/等宽/衬线）、字号、粗体/斜体/下划线、左中右对齐与独立文字色。
  - **清晰双图层隔离 & 模式切换防误触**：底层「架构/UML 图层」与顶层「画笔批注图层」完全独立，支持单层显隐与 **一键清空画笔层**（橡皮擦与清空画笔绝不误删底层架构图）；切到「架构图 / UML」模式时自动收起底部画笔条，退居右下角极简胶囊按需展开。
  - **无损双向联动 Markdown（`.npdraw.svg`）**：一键「插入 Markdown」自动写入 `.assets/` 并嵌入可编辑元数据，支持从 Markdown 中一键重新打开继续拖拽连线，保存后分屏预览实时刷新。
- **主程序深度瘦身（体积直降 37%：macOS `.app` 9.84 → 6.21 MiB，`.dmg` 6.62 → 4.04 MiB）**：
  - 清理 KaTeX 冗余 `.ttf`/`.woff` 古董字体（保留 `.woff2`）、精简 100+ 冷门 CodeMirror 语言块、移除后端死代码依赖（`lopdf`/`png`/`flate2`）、开启 Rust `opt-level = "z"` 并优化图标体积。
  - **Word / PPT / Excel / PDF 四件套统一「极轻只读 + 按需装工作室插件」**：新增 0 KB 原生 PDF 只读阅读器与 5 KB 极轻 Excel（`.xlsx`）只读表格预览；完整 PDF 编辑/涂改/合并/批注独立为官方 **「PDF 工作室」（`pdf-studio`）** 插件。
- **全量插件绿色便携包（`Portable.zip`，解压即用全离线）**：
  - Windows 与 macOS 的 Portable 便携包升级为 `.zip` 压缩包，内置并默认装好全部 **9 个官方插件**（PDF / Word / PPT / Excel / 差异对比 / 代码格式化 / Git / SVN / Vim）。
  - 程序启动时自动检测可执行文件 / `.app` 同级 `plugins/` 目录并默认指向该路径，公司内网或离线环境解压即可直接全功能使用。
- **Vim 模式独立插件化（`plugins/vim-mode`，~8 KB）与设置页 6 栏重构**：
  - 将 Vim 键盘编辑模式独立为按需懒加载插件；顶栏浅/深色切换移入 **设置 → 通用**，设置拆分为 6 个独立清晰页签（通用、语言与文字、编辑器、草稿与存储、快捷键、关于）。

---

## [2.3.2] - 2026-12-26

### English

#### What's New
- **True In-App Background Auto-Update & Silent Install (`tauri-plugin-updater`)**:
  - Replaced external browser download redirects on macOS and Windows with true in-app background updating: click **Update & Restart** inside the update modal to stream the update with a live progress bar (`%` + MiB), verify its Ed25519 signature automatically, install silently in place (no DMG dragging or manual installer wizard), and automatically relaunch into the new version.
  - Upgraded GitHub Actions release pipeline to automatically sign macOS `.app.tar.gz` and Windows NSIS installers with Ed25519 and publish `latest.json` for zero-config client upgrades (Kylin / Linux `.deb` & `.rpm` retain graceful fallback).

### 简体中文

#### 新增与优化
- **真正的应用内后台自动更新与静默安装重启（`tauri-plugin-updater`）**：
  - 彻底告别点击更新弹网页、手动下载再手动安装的繁琐流程：在 macOS 与 Windows 上点 **「立即自动更新并重启」** 后，直接在弹窗内显示实时下载进度条（百分比 + 已下载 MiB），自动校验 Ed25519 防篡改签名，后台静默覆盖替换安装并自动重启进入新版本；
  - 升级 GitHub Actions 发布流水线，自动签名产出 macOS `.app.tar.gz` 与 Windows 更新包并生成发布 `latest.json`，所有客户端零配置享受自动更新（麒麟 / Linux `.deb` / `.rpm` 保留优雅回退下载）。

---

## [2.3.1] - 2026-12-26

### English

#### What's New
- **Built-In Universal Non-Destructive Review Mode (Core App)**:
  - Works on **any document type** (Code, Plain Text, Markdown, PDF, Word built-in & Word Studio, PPT built-in & PPT Studio, Excel Studio, Whiteboard) without modifying a single byte of the original file or polluting Git/SVN status.
  - **Strict Read-Only Protection**: Enabling **Review** from the top bar or tab right-click menu locks the underlying document against accidental edits and `Cmd/Ctrl+S` overwrites.
  - **Line-Anchored Visual Bold Highlight & Inline Margin Comments (Code / Plain Text / Markdown)**: Select any line(s) (or right-click / click **Bold Line + Note**) to visually bold & color-highlight lines and display clickable `#N` inline comment pills right after the line (`Question`, `Issue`, `Suggestion`, `Note`) — 100% visual decoration with zero file edits.
  - **Scroll-Synced & Page-Aware Transparent Vector Canvas**: Draw freehand red-pen circles, highlighter marks, rectangles, ellipses, arrows, and numbered canvas pin comments (`#1`, `#2`, ...) directly over any document; strokes and pins scroll seamlessly with the document and isolate cleanly per slide (`slide:N`) or worksheet (`sheet:Name`), with eraser and `Cmd/Ctrl+Z` undo/redo.
  - **Collapsible Review Checklist & Sharing**: Right-side review panel with tag/open filters, resolve checkboxes, click-to-jump, independent local persistence (`app_data/reviews/*.npreview.json`) with source-file change detection, plus **Copy/Save Markdown Review Report** and **Export/Import `.npreview` packages**.
- **MRU `Ctrl+Tab` / `Ctrl+Shift+Tab` Quick Tab Switcher & Exact Position Preservation**:
  - Tracks most-recently-used tab history so pressing `Ctrl+Tab` immediately flips back to the previous tab (and holding `Ctrl` while tapping `Tab` / `Shift+Tab` opens a VS Code-style MRU switcher HUD); explicitly uses `Ctrl+Tab` instead of `Cmd+Tab` so macOS app switching is never hijacked.
  - Fixed tab switching resetting scroll position to the top: fixed React 19 detached-DOM `scrollTop === 0` overwrite during `useEffect` unmount cleanup, consumes each `jumpNonce` once so stale `jumpLine` never re-runs on remount, stabilizes CodeMirror scroll restoration after layout measurement, and persists scroll/slide positions for Office plugin tabs (`Word Studio` / `PPT Studio` / `Excel Studio`).
- **Mouse Side Buttons Back / Forward Navigation**:
  - Added capture-phase support for mouse side buttons (`Button 3` Back / `Button 4` Forward) and `BrowserBack`/`BrowserForward` keys to jump backward and forward across code definition & search navigation history, recording exact live cursor lines.

### 简体中文

#### 新增与优化
- **内置全局无损审阅模式（主程序原生功能，非插件）**：
  - 支持对 **任意文档类型**（代码、纯文本、Markdown、PDF、Word 内置与 Word 工作室、PPT 内置与 PPT 工作室、Excel 表格工作室、画板）一键开启审阅，**绝不修改原文件一个字节，不污染 Git / SVN 目录状态**；
  - **底层原文件严格只读锁定**：从顶部工具栏「审阅」按钮或标签页右键开启后，自动锁定原文档禁止误改和 `⌘/Ctrl+S` 覆盖保存，标签页同步展示「审阅」徽章；
  - **代码 / 文本 / Markdown 行级视觉加粗圈出与行尾批注**：选中任意一行或多行会弹出悬浮快捷条「加粗圈出 + 写批注」（也支持右键菜单或审阅栏一键触发），给对应行加上视觉加粗 + 左侧色条高亮，并在行尾原地呈现可点击的 `#N 质疑 / 问题 / 建议 / 批注` 胶囊标签，原文一字不改；
  - **跟随文档滚动 & 按页隔离的透明矢量画布**：支持红笔自由圈画、荧光笔高亮、方框/椭圆/指示箭头、任意坐标「批注针（#1/#2）」与橡皮擦（支持 `⌘/Ctrl+Z` 撤销/重做）；画布与底层文档滚动条实时同步且滚轮穿透不卡手，PPT 按页、Excel 按工作表自动隔离；
  - **右侧审阅清单与独立持久化/分享**：右侧可折叠审阅批注清单支持按状态/标签筛选、标记已解决与一键定位跳转；审阅数据自动独立存盘至软件数据目录（`reviews/*.npreview.json`），带原文件变更检测提醒，支持 **一键复制/导出 Markdown 审阅意见单** 及 **导出/导入 `.npreview` 审阅包** 分享给同事。
- **MRU `Ctrl+Tab` / `Ctrl+Shift+Tab` 最近标签快速切换与切换位置精准保留**：
  - 按最近使用顺序（MRU）记录多标签访问历史：快速轻按 `Ctrl+Tab` 即可一键跳回上一个标签页来回切换；按住 `Ctrl` 连按 `Tab` / `Shift+Tab` 弹出居中悬浮标签切换列表，松开 `Ctrl` 立即跳转（严格使用 `Ctrl+Tab`，绝不占用 macOS 系统 `⌘+Tab` 切程序快捷键）；
  - 修复切换标签时自动跳回文章顶部的根因：修复 React 19 卸载组件时先摘除 DOM 导致 `useEffect` 清理阶段误把 `scrollTop = 0` 覆盖写入位置缓存的问题，同时一次性消费 `jumpNonce` 避免旧 `jumpLine` 重复触发，并为 Office 插件标签（Word / PPT / Excel 工作室）补齐滚动位置与页码记忆。
- **鼠标侧键（下键返回 / 上键前进）代码跳转导航**：
  - 支持鼠标侧键（下侧键 `Button 3` 返回上一个位置、上侧键 `Button 4` 前进到下一个位置）及驱动映射的 `BrowserBack`/`BrowserForward` 按键，并在回退/前进与全局搜索跳转时精准记录当前实时光标行号。

---

## [2.2.0] - 2026-12-25

### English

#### What's New
- **Word (`.docx`) Built-In Left Outline Navigation Panel**:
  - Added a collapsible Feishu/Google Docs-style document outline sidebar on the left side of the Word canvas (auto-shown when headings exist, toggleable via the toolbar outline icon).
  - Supports hierarchical heading indentation, live heading search filter for long documents, real-time scroll-spy highlighting of the active section, and click-to-jump with a smooth highlight flash on the target heading in the document body.
  - Includes a smart numbered-heading fallback for Word documents without formal Heading styles, and reflects L1 in-place heading edits in real time.
- **Reliable Undo / Redo Across Plugin Edits & Tab Switches**:
  - Fixed macOS WKWebView `Cmd+Z` / `Cmd+Shift+Z` routing so programmatic/plugin edits (such as formatting) always undo and redo reliably, and preserved per-tab CodeMirror undo history across tab switches.
- **Ultra-Lightweight Open-Source Plugin Ecosystem, Right-Click Integration & 7 Official Plugins**:
  - Added **Plugin Center (🧩)** supporting Official Marketplace, custom **Third-Party / Intranet Registry URLs (`registry.json`)**, and **Local Sideload (`.zip`/`.npplugin` packages & local dev folders with 1-click hot-reload)**.
  - Added full **Right-Click Context Menu Plugin Integration** across the Left Sidebar file/folder tree (replacing the browser default reload menu), Code Editor, and Top Tab Bar via `ctx.ui.registerContextMenuAction(...)`.
  - Full lifecycle control: declared permission badges, direct **Disable / Enable** buttons in both Marketplace and Installed tabs (disabling immediately removes the plugin's top-bar icon, right-click menu entries, and file-handler override), **Safe Mode**, and **clean Uninstall** with zero residue. All official plugins under `plugins/` are open-sourced under the MIT License.
  - Added **Plugin File-Handler Override & Automatic Fallback** (`registerFileHandler` + Rust generic ZIP/OOXML bridge): installing an Office plugin automatically overrides the built-in lightweight viewer, and disabling/uninstalling cleanly restores the built-in fallback.
  - Added polite compatibility guidance for legacy 97–2003 binary Office files (`.doc`, `.ppt`, `.xls`), recommending professional Office suites or saving to modern OOXML formats.
  - Shipped **7 ultra-lightweight official plugins** (pure ESM JS + CSS, zero bundled frameworks):
    1. **Word Studio (`word-studio`)**: L2 rich `.docx` editor with a 3-tab Home / Insert / Page ribbon (Format Painter, font family & `A+`/`A-` sizing, bold/italic/underline/strike/sub/sup/clear format, color & highlight, lists/indent/line-spacing/4-way align, quick Heading 1–4 / Normal / Quote style strip, Find & Replace; Blank Page / Cover Page / Page Break / Header & Footer & Page Numbers / Tables / Images; Margins / Orientation / Page Color / Layout) and **automatic 2-page side-by-side layout when zooming out** (`Ctrl/Cmd + Wheel`), plus left outline navigation (overrides built-in `.docx` viewer when enabled; restores fallback when disabled/uninstalled).
    2. **PPT Studio (`ppt-studio`)**: high-fidelity L2 `.pptx` editor — preserves per-paragraph/per-run rich colors & typography scaled accurately to slide pt dimensions, theme colors (`theme1.xml`), borders/rounded pills/connectors/tables/grouped shapes (`grpSp`), 3-tab Home/Insert/Design ribbon, Outline & 16:9 Thumbnails sidebar, auto-fit stage with `Ctrl/Cmd + Wheel` zoom, drag-move & resize, speaker notes toggle, and fullscreen slideshow (`F5` + laser pointer) (overrides built-in `.pptx` viewer when enabled; restores fallback when disabled/uninstalled).
    3. **Excel Studio (`excel-studio`)**: create, open, edit, and save `.xlsx` & `.csv` workbooks, multi-sheet tabs, practical formula engine (`SUM`, `AVERAGE`, `COUNT`, `MIN`, `MAX`, `IF`, `ROUND`, `SUMIF`, `COUNTIF`, `CONCAT`, cross-sheet refs), cell formatting & merge, column resize, row/col insert & delete, sort, freeze top row, find & replace, and Excel-compatible clipboard copy/paste.
    4. **Diff Studio (`diff-studio`)**: distinct split-diff icon, bold full-height center divider & dual-pane headers, direct drag-and-drop into left/right panes (from Finder, Sidebar tree, or top tabs), right-click "Set as Left/Right" from Sidebar/Editor/Tabs, inline character highlights, prev/next hunk jump, 1-click `→`/`←` hunk merge & save, plus recursive 2-folder comparison.
    5. **JSON / SQL / XML Formatter (`code-formatter`)**: zero-dependency formatting for JSON (Pretty & Minify), SQL (DDL `CREATE TABLE` column indentation + comment preservation), and XML via toolbar button, right-click menu, or `Shift+Alt+F` (fully undoable with `Cmd/Ctrl+Z`).
    6. **Git Manager (`git-manager`)**: right-click open from any folder/file, built-in Git config panel (custom CLI path, `user.name`/`user.email`, `origin` remote URL, HTTP proxy), branch switcher, 1-click repo folder picker / `git init` / `git clone`, status & inline diff preview, stage/unstage/discard, commit, pull/push, and commit log.
    7. **SVN Manager (`svn-manager`)**: right-click open from any folder/file, automatic Homebrew/TortoiseSVN/system `svn` binary discovery with friendly missing-CLI setup guide & custom path picker, credentials & self-signed cert config, 1-click `svn checkout`, working-copy status & diff preview, `add`/`revert`/`update`/`cleanup`/`commit`, and revision log.

### 简体中文

#### 新增与优化
- **Word（`.docx`）内置左侧目录导航栏**：
  - 在 Word 正文纸张左侧新增可折叠的飞书/WPS 风格目录导航栏（文档有标题时默认展开，工具栏左上角可随时一键收起/展开）；
  - 支持按标题层级缩进展示、长文档目录标题快速筛选、正文滚动实时同步高亮当前章节（Scroll-Spy），以及**点击目录平滑跳转并对正文对应标题高亮闪烁提示**；
  - 针对未规范设置 Word 标题样式的文档提供智能编号标题兜底识别，并实时同步 L1 原地修改后的标题文字。
- **修复程序化/插件修改后 `⌘/Ctrl+Z` 无法撤销及切页丢失撤销栈**：
  - 修复 macOS 原生 Edit 菜单在 WKWebView 中吞掉 `⌘+Z` / `⌘+⇧+Z` 的问题，现无论是手动输入还是通过插件格式化修改内容，均可即时撤销与重做；
  - 切换标签页再切回时自动保留该标签页完整的撤销/重做历史（关闭标签页自动清理）。
- **极轻开源插件生态、全局右键直调插件与 7 款官方插件**：
  - 新增 **插件中心（🧩）**，支持 **官方插件市场一键安装**、**自定义第三方/内网插件源（`registry.json`）**，以及 **本地导入 `.zip`/`.npplugin` 插件包或加载本地开发目录（支持一键热重载）**；
  - **全面支持右键直接调用插件**：彻底替换左侧目录树默认的浏览器「重新加载」菜单，在 **左侧文件/目录树、代码编辑区、顶部标签页** 右键菜单中均自动注入已安装插件的快捷功能（卸载或停用插件后自动消失）；
  - 完整生命周期管理：权限声明标签、插件市场与已安装双列表均提供一键 **禁用 / 启用** 按钮（禁用后立刻从顶部导航栏、右键菜单与文件接管中移除，状态持久化保留）、**安全模式** 及 **彻底卸载**（零残留）；全部官方插件源码均存放于仓库 `plugins/` 目录并随主项目 MIT 开源；
  - 新增 **插件文件接管与自动回退机制**（`registerFileHandler` + Rust 通用 ZIP/OOXML 读写桥接）：安装 Office 插件后自动接管对应文档，停用或卸载后自动恢复主程序内置轻量视图；
  - 针对旧版 97–2003 二进制 Office 文档（`.doc` / `.ppt` / `.xls`）新增委婉友好的提示说明，引导用户使用专业办公软件打开或另存为现代格式；
  - 首批上线 **7 款极轻官方插件**（纯原生 ES Module + CSS 变量，零框架打包）：
    1. **Word 文档工作室（`word-studio`）**：L2 富文本 `.docx` 编辑器，采用「开始 / 插入 / 页面」三标签精简功能区（格式刷、字体/字号/`A+`/`A−`、加粗/斜体/下划线/删除线/上下标/清除格式、文字色与荧光高亮、列表/缩进/行距/四向对齐、一排快捷样式条、查找替换；插入空白页/封面/分页符/页眉页脚与页码/表格/图片；页边距/纸张方向/护眼底色），并支持**分页纸张与缩小自动双页并排视图**（`Ctrl/⌘ + 滚轮`），保留左侧目录大纲联动（启用后自动接管 `.docx`，停用或卸载自动恢复内置轻量视图）；
    2. **PPT 演示工作室（`ppt-studio`）**：高保真 L2 `.pptx` 编辑器，完整还原逐段/逐字多色富文本、真实幻灯片 pt 等比字号、主题配色（`theme1.xml`）、边框/圆角卡片/连接线/表格与组合图形（`grpSp`），采用「开始 / 插入 / 设计」三标签功能区 + 左侧「大纲 / 幻灯片」双视图、自动适应大画布 + `Ctrl/⌘ + 滚轮` 缩放、底部备注折叠与 **`F5` 全屏放映（含激光笔）**（启用后自动接管 `.pptx`，停用或卸载自动恢复内置轻量视图）；
    3. **Excel 表格工作室（`excel-studio`）**：支持新建与读写 `.xlsx` / `.csv`、多工作表切换/增删/重命名、常用公式实时计算（`SUM` / `AVERAGE` / `COUNT` / `MIN` / `MAX` / `IF` / `ROUND` / `SUMIF` / `COUNTIF` / `CONCAT` 等，兼容微软 Excel/WPS 打开）、单元格样式（加粗/斜体/对齐/颜色/数字格式/合并）、增删行列、排序、冻结首行、查找替换与剪贴板多行多列互粘；
    4. **差异对比工作室（`diff-studio`）**：独立双栏对比图标、全高加粗中缝分界线与左右顶栏、支持从 Finder / 左侧目录树 / 顶部标签**直接拖入左右对比框**或**右键设为左/右对比项**、行内字符级差异高亮、一键 `→`/`←` 差异块合并并写回保存，以及双目录递归对比；
    5. **JSON / SQL / XML 格式化（`code-formatter`）**：从主程序剥离为独立极轻插件，支持 JSON 美化/压缩、SQL 智能格式化（保留 `--`/`/* */` 注释与 `CREATE TABLE` 字段分行缩进）及 XML 排版，支持右键菜单、工具栏与 `Shift+Alt+F`，并完美支持 `⌘/Ctrl+Z` 撤销；
    6. **Git 版本控制（`git-manager`）**：支持目录/文件右键直接打开、内置 **⚙ 配置面板**（自定义 `git` 路径、`user.name`/`user.email` 局部或全局配置、`remote origin` 地址、代理配置）、分支切换、切换目录 / `git init` / `git clone`、Diff 预览、暂存/提交/Pull/Push 与日志；
    7. **SVN 版本控制（`svn-manager`）**：支持目录/文件右键直接打开、自动扫描 Homebrew / TortoiseSVN / 系统路径并提供友好未安装引导页（禁用不可用按钮绝不乱报错）、内置 **⚙ 账号/密码/仓库地址/内网自签名证书配置**、支持 `svn checkout` 检出、`add`/`revert`/`update`/`cleanup`/`commit` 与版本日志。

---

## [1.1.0] - 2026-12-25

### English

#### What's New
- **Word (`.docx`) L1 Lossless In-Place Editing**:
  - Click any paragraph, heading, list item, or table cell to edit text directly in place (`Enter` to confirm, `Shift+Enter` for soft line break, `Esc` to cancel).
  - In-document **Find & Replace** (`Cmd/Ctrl + F`) with previous/next navigation (`↑`/`↓`, `Enter`/`Shift+Enter`), orange active-match highlighting, smooth scroll-to-center, and Replace All.
  - Lossless Rust OOXML patching: modifies only targeted `<w:t>` nodes while keeping original formatting, fonts, images, headers/footers, and themes intact via byte-for-byte ZIP `raw_copy_file` + atomic save (`Cmd/Ctrl + S` or Save As).
- **PowerPoint (`.pptx`) L1 Lossless In-Place Editing**:
  - Click any slide title, text box, shape paragraph, or table cell directly on the canvas to edit text in place.
  - Edit speaker notes directly (for slides containing a `notesSlide` part) with lossless write-back.
  - Drag-and-drop or use hover arrows in the thumbnail strip to reorder or delete slides cleanly without breaking masters, layouts, media, or animations.
  - Cross-slide Find & Replace (`Cmd/Ctrl + F`) with automatic slide jumping and active-match highlighting.
- **Session & Exact Reading/Editing Position Restore**:
  - Reopening NotePadPro restores all previously open tabs (text, code, Markdown, PDF, Word, PPT, whiteboards, scratchpads), split-screen layout, and sidebar mode.
  - Automatically remembers and restores exact per-file view positions (LRU-capped at 200 entries, ~10 KB local storage): scroll offset & cursor line/column for text/code/Markdown, page/zoom/scroll for PDF, scroll/zoom for Word, slide/zoom for PPT, and pan/zoom camera for Whiteboard.
- **Proportional Zoom & UI Polish**:
  - Fixed Word zoom so page width, headings, explicit-size text runs, and table cells scale proportionally in both X and Y (`50%–250%`).
  - Added `Ctrl / Cmd + Mouse Wheel` (and trackpad pinch) smooth zoom across Word, PPT, and PDF.
  - Trimmed redundant toolbar labels in Word and PPT views.

### 简体中文

#### 新增与优化
- **Word（`.docx`）L1 无损原地编辑**：
  - 点击正文段落、标题、列表项或表格单元格即可直接原地改字（`Enter` 确认、`Shift+Enter` 换行、`Esc` 取消）；
  - 新增文档内 **查找与批量替换**（`⌘/Ctrl + F`），支持上一个/下一个跳转（`↑`/`↓`、`Enter`/`Shift+Enter`）、当前命中橙色高亮、自动平滑居中定位与全部替换；
  - 纯 Rust 无损定向写回：仅替换目标文本节点，保留原样式、字体、页眉页脚，未改动图片与主题等资源通过 `raw_copy_file` 字节级无损拷贝并采用原子保存（支持 `⌘/Ctrl + S` 覆盖保存与另存为）。
- **PowerPoint（`.pptx`）L1 无损原地编辑**：
  - 支持直接点击幻灯片画布上的标题、文本框、形状段落及表格单元格原地改字；
  - 支持直接编辑演讲者备注（针对原文件包含备注节点的页面，无损写回）；
  - 左侧缩略图栏支持 **拖拽排序 / 上下移页 / 删除幻灯片**，保留原母版、版式、媒体与动画；
  - 新增全稿查找定位（跨页自动切到对应幻灯片并高亮）与批量替换。
- **关闭重启自动恢复文件与精准阅读/编辑位置**：
  - 重启程序自动恢复上次未关闭的所有标签页（文本、代码、Markdown、PDF、Word、PPT、画板、草稿）、分屏布局与侧边栏状态；
  - 轻量化记住每个文件的具体位置（LRU 上限 200 条，仅占约 10 KB 本地缓存）：纯文本/代码/Markdown 恢复滚动位置与光标行列，PDF 恢复页码/缩放/滚动，Word 恢复滚动/缩放，PPT 恢复页码/缩放，矢量画板恢复平移与缩放视角。
- **缩放体验修复与界面精简**：
  - 修复 Word 放大缩小仅纵向拉伸的问题，现纸张宽度、正文、带字号片段、标题及表格按 `50% ~ 250%` 横纵等比同步缩放；
  - Word / PPT / PDF 全部新增 **`Ctrl / ⌘ + 滚轮`**（及触控板捏合）实时等比缩放；
  - 精简 Word / PPT 工具栏冗余提示文字。

- **Release 产物命名规范化**（`.github/workflows/build.yml`、`src/components/UpdateModal.tsx`）：
  - 全平台发行包统一改为一眼看懂系统与架构的清晰命名：`NotePadPro-v{ver}-macOS-AppleSilicon-arm64.dmg`、`NotePadPro-v{ver}-macOS-Intel-x64.dmg`、`NotePadPro-v{ver}-Windows-x64-Setup.exe`、`NotePadPro-v{ver}-Windows-x64-Portable.exe`、`NotePadPro-v{ver}-Windows-arm64-Setup.exe`、`NotePadPro-v{ver}-Windows-arm64-Portable.exe`、`NotePadPro-v{ver}-Kylin-Linux-x86_64.deb/.rpm`、`NotePadPro-v{ver}-Kylin-Linux-arm64.deb/.rpm`；
  - 更新弹窗按当前界面语言自动展示双语 Release Notes 中对应的中文或英文段。

---

## [1.0.0] - 2026-12-24

### English
- Initial open-source release of **NotePadPro** (~5 MB cross-platform native desktop editor built with Tauri v2 + Rust for macOS, Windows x64/ARM64 installer & portable EXE, and Linux/Kylin OS x86_64/ARM64 `.deb`/`.rpm`).
- Plain text with auto CJK encoding detection/conversion (`UTF-8`, `GB18030`, `GBK`, `UTF-16`) and persistent Scratchpad.
- Local folder Markdown vault with CodeMirror 6 live WYSIWYG rendering, 4 view modes, screenshot paste to `.assets/` with lightbox zoom, and free HTML/PDF export.
- Code navigation (20+ languages, Go to Definition, Find References, double-click variable inspection, global regex/fuzzy search) and built-in Vim mode.
- Direct PDF viewing and L1–L3 editing (in-place text edit, annotations, redaction, rotate/delete/merge).
- Pure-Rust offline Word (`.docx`) and PowerPoint (`.pptx`) viewer.
- Infinite vector whiteboard (`.npdraw`) with LAN QR-code wireless phone touchpad & remote viewport controller (plus 1-click Windows Hotspot).
- Built-in optional GitHub Releases update checker, 8 UI languages, light/dark themes, and multi-font support.

### 简体中文
- **NotePadPro** 首个开源正式版（~5 MB，基于 Tauri v2 + Rust，覆盖 macOS、Windows x64/ARM64 安装版与绿色版、麒麟 OS / Linux x86_64 & ARM64 `.deb`/`.rpm`）；
- 纯文本多编码自动检测与无损转码（`UTF-8` / `GB18030` / `GBK` / `UTF-16`）及持久化草稿箱；
- 本地目录 Markdown 文档库 + CodeMirror 6 所见即所得实时渲染、四视图切换、贴图自动落盘 `.assets/` 与灯箱放大、免费导出 HTML / PDF；
- 代码阅读（20+ 语言高亮、定义跳转、引用查找、变量类型检查、Rust 全局正则/模糊搜索）与内置 Vim 模式；
- PDF 阅读与 L1–L3 直接改字、批注、涂黑脱敏、旋转/删页/合并；
- 纯 Rust 离线直读 Word（`.docx`）与 PPT（`.pptx`）；
- 无限矢量画板（`.npdraw`）与局域网手机微信扫码无线手写 + 视口缩放遥控（含 Windows 一键热点）；
- 内置可选的 GitHub Releases 新版本检测、8 国语言界面、明暗主题与多字体支持。
