<p align="center">
  <img src="src-tauri/icons/logo.svg" width="92" height="92" alt="NotePadPro Logo" />
</p>

<h1 align="center">NotePadPro</h1>

<p align="center">
  <strong>一个仅 ~4.3 MiB 的原生全能工作台：在一个窗口里搞定代码阅读、Markdown + Mermaid 架构图、高保真 Office 读写、PDF、无损审阅、UML 白板 + 手机手绘投屏，以及 9 款 MIT 开源极轻插件</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a> ·
  <a href="./plugins/README.md">开源插件库（MIT）</a> ·
  <a href="./docs/USER_GUIDE.zh-CN.md">详细使用手册</a> ·
  <a href="https://github.com/DannyYu2010/NotePadPro/releases/latest"><strong>下载最新 v2.6.3</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.6.3-2563eb" alt="Version" />
  <img src="https://img.shields.io/badge/license-MIT-10b981" alt="MIT License" />
  <img src="https://img.shields.io/badge/Tauri-v2-f59e0b" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Native-ea580c" alt="Rust" />
  <img src="https://img.shields.io/badge/官方插件-12款MIT开源-8b5cf6" alt="Plugins" />
  <img src="https://img.shields.io/badge/OS-macOS_%7C_Windows_%7C_麒麟OS-6366f1" alt="OS" />
  <img src="https://img.shields.io/badge/安装包-4.10~5.70_MiB-0ea5e9" alt="Size" />
</p>

---

## 一个 4.3 MiB 窗口，搞定研发与文档评审全流程

平时写方案、看代码、审 Word 评审手册、翻 PDF、画 UML 架构图、对比两个目录差异，往往要同时开 5、6 个动辄上百 MB 的软件。**NotePadPro** 把这些高频场景装进**同一个极致轻量的原生窗口**里：

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│  [📄 架构设计.md]  [📘 评审手册.docx]  [💻 engine.rs]  [🎨 拓扑图.npdraw]  [🔍 差异对比] │
├────────────────────────────────────────────────────────────────────────────────────┤
│  • 自适应全宽 Markdown + 原生 Mermaid 流程图（鼠标悬停 Ctrl+滚轮无点击缩放拖拽）    │
│  • 高保真 Word (.docx) 样式/表格/分页还原 + 原地 XML 无损改字（无需装 Office）       │
│  • Rust 级代码定义跳转、GB18030/GBK 无损识别、全格式无损审阅批注画布（不改原文件）  │
│  • 拖拽式 UML 架构图 + 微信扫码实时投屏到手机手写批注（双图层互不干扰）             │
│  • 左右差异对比、Git/SVN、JSON/SQL 格式化 —— 单实例秒开，全平台零臃肿              │
└────────────────────────────────────────────────────────────────────────────────────┘
```

- **真正的原生轻量**：基于 **Rust + Tauri v2**（复用系统 WebView，不捆绑 Chromium）。Windows 安装包仅 **4.30 MiB**，macOS Apple Silicon DMG 仅 **4.96 MiB**；内置全套 9 款官方插件的**绿色便携压缩包**也仅 **5.58 ~ 5.75 MiB**，解压即用。
- **冷启动减重与大文件保护**：重型工作区与插件全部按需懒加载（首屏主包体积直降 **32%**）；打开 **>20 MB** 大日志自动极速流式预览前 2 MB 绝不卡死；跨平台**单实例拦截**确保在 Windows / Linux 连续双击多个文件永远复用同一主进程。
- **100% 本地优先、MIT 全开源**：所有数据就是硬盘上的普通文件，支持断电防损坏原子写盘、应用内 Ed25519 签名静默更新（纯内网可一键关闭），无登录、无埋点、无收费墙。

---

## 和同类工具实测对比（`v2.6.3`）

| 维度 | **NotePadPro v2.6.3** | 传统轻量文本编辑器 | 纯只读一体化阅读器 | 常见 Electron 编辑器 / 笔记软件 |
| :--- | :--- | :--- | :--- | :--- |
| **安装包体积** | **4.10 ~ 5.70 MiB** | ~4.5 MB | ~50 ~ 150 MB | ~80 ~ 350 MB+ |
| **全量绿色便携包** | **5.58 ~ 5.75 MiB**（解压即带 9 款插件） | 部分支持（仅 Windows） | 较少 | 罕见 / 体积巨大 |
| **跨平台与国产信创** | **macOS / Windows / 麒麟 OS（x86_64 & ARM64）** | 多仅限 Windows | 通常无麒麟 ARM64 | 极少适配国产 ARM |
| **开源与费用** | **100% MIT 免费开源**（主程序 + 9 款插件） | 免费 / 混合 | 闭源 | 闭源或付费订阅 |
| **Word / Excel / PPT / PDF** | **内置只读 + 插件升级可编辑**（Word 原地 XML 无损改字、Excel 公式重算、PDF 改字/脱敏/合并） | 无 | **严格只读**（Excel 不重算公式） | 需插件或付费 |
| **Markdown + Mermaid** | **自适应全宽、`/` 斜杠菜单、一键复制富文本、Mermaid 悬停缩放与整页缩放** | 无 | 基础渲染 | 需插件或付费 |
| **全局无损审阅画布** | **主程序内置**（任意代码/文档加画布圈画批注，不改原文件） | 无 | 无 | 无 |
| **UML 白板 + 手机扫码投屏** | **主程序内置**（拖拽架构图 + 微信扫码无线手绘投屏） | 无 | 无 | 无 |
| **插件生态** | **9 款 MIT 官方插件（16~132 KB + PDF 工作室），支持第三方源与热重载** | 重型 DLL | 无插件系统 | 臃肿 JS 扩展 |
| **老编码与防丢保护** | **GBK / 4 字节 GB18030 无损保护 + 原子写盘 + 单实例路由** | 编码较好 | 多仅 UTF-8 | 多仅 UTF-8 |

---

## 实拍界面一览

### 极轻开源插件生态（`plugins/`，MIT 全开源）

<p align="center">
  <img src="docs/screenshots/plugin-center.png" alt="插件中心与官方插件市场" width="100%" />
  <br />
  <sub><strong>插件中心（MIT 全开源）</strong>：9 款官方插件，内置市场版本更新提醒（<code>有更新 v旧 → v新</code>）、一键安装 / 即时禁用 / 零残留卸载、第三方插件源与本地目录热重载</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/plugin-word.png" alt="Word 文档工作室插件" width="100%" />
      <br />
      <sub><strong>Word 文档工作室 v1.3.0（~132 KB）</strong>：完整样式继承、主题色与单元格底纹/边框、真实列宽与中文行网格对齐、跨页表头重复、双页缩放与原地 XML 无损保存</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/plugin-excel.png" alt="Excel 表格工作室插件" width="100%" />
      <br />
      <sub><strong>Excel 表格工作室（~80 KB）</strong>：<code>.xlsx</code> / <code>.csv</code> 多工作表读写、常用公式实时计算（<code>=SUM</code> / <code>=AVERAGE</code> / <code>=IF</code>）、格式合并与剪贴板互粘</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/plugin-diff.png" alt="差异对比工作室插件" width="100%" />
  <br />
  <sub><strong>差异对比工作室（~52 KB）</strong>：文件/目录直接拖入左右框、右键一键对比、字符级差异高亮、一键 <code>→</code>/<code>←</code> 差异块合并与双文件夹递归对比</sub>
</p>

### 内置核心工作区

<p align="center">
  <img src="docs/screenshots/markdown-live.png" alt="Markdown 所见即所得实时渲染" width="100%" />
  <br />
  <sub>自适应全宽 Markdown 实时渲染 — 标题、提示卡片、待办清单、表格、公式、原生 Mermaid 流程图悬停滚轮缩放与整页缩放</sub>
</p>

<p align="center">
  <img src="docs/screenshots/code-split-dark.png" alt="深色护眼主题 · 代码分屏与 Vim 模式" width="100%" />
  <br />
  <sub>深色护眼主题 · Rust 代码阅读（混合相对行号 + 可选 Vim 模式）与右侧笔记实时分屏</sub>
</p>

<p align="center">
  <img src="docs/screenshots/whiteboard.png" alt="无限矢量画板" width="100%" />
  <br />
  <sub>双图层矢量画板与 UML 架构图 — 拖拽图形与连接线、独立手绘批注图层与悬浮笔盒</sub>
</p>

<table>
  <tr>
    <td width="54%" align="center" valign="top">
      <img src="docs/screenshots/whiteboard-remote.png" alt="电脑端画板与无线扫码配对弹窗" width="100%" />
      <br />
      <sub><strong>电脑端配对</strong>：点手机图标生成局域网二维码（支持 UML 图形实时投屏、多网卡切换与 Windows 一键开关热点）</sub>
    </td>
    <td width="46%" align="center" valign="middle">
      <img src="docs/screenshots/mobile-remote.png" alt="手机端扫码进入的无线触摸画板与遥控界面" width="100%" />
      <br />
      <sub><strong>手机端遥控</strong>：微信 / 浏览器扫码直连，支持横屏按钮、手写批注、矢量橡皮擦与双指缩放实时同步电脑画布</sub>
    </td>
  </tr>
</table>

---

## 核心特色详解

### 1. 极简 7 锚点工作台 & 零点击空白纸
- **打开即写，零干扰**：无恢复标签页时自动落入已聚焦、兼容中文输入法的虚拟空白纸，敲下第一个字自动转为草稿页，不产生垃圾空白草稿。
- **8 套精选配色主题 & 极简 7 锚点顶栏**：内置 4 套浅色护眼（极简白、豆青护眼、暖纸羊皮、青岚晴空）与 4 套深色沉浸（暗夜静谧、深海幽蓝、松烟墨绿、极客纯黑）整窗联动配色；顶栏精简为 7 个固定锚点，侧边栏支持按文件类型一键筛选（全部 / Markdown / 代码与文本 / Office 与 PDF / 画板）。
- **高频顺手交互**：`Ctrl+Tab` 按最近使用顺序切换标签（完美保留滚动条与光标位置）、`Cmd/Ctrl+Shift+T` 恢复误关标签、鼠标侧键（前进/后退）跳回代码阅读位、智能 LRU 内存保活（未保存标签永不卸载），常规成功提示静默显示在底栏不弹窗打扰。
- **单实例保护 & 应用内自动更新**：Windows / Linux / macOS 均已接入原生单实例拦截，双击多文件不再多开进程或卡死；支持基于 Ed25519 签名的后台自动下载安装更新（可在「设置 → 关于」关闭）。

### 2. 极轻开源插件生态与 9 款官方插件（`plugins/`，MIT 开源）
主程序保持 ~4–5 MiB 极小体积，按需在「插件中心」启用扩展；绿色便携包（Portable ZIP）默认全量内置所有 9 款插件，解压即用：

| 官方插件 | 磁盘体积 | 核心能力 |
| :--- | :---: | :--- |
| **Word 文档工作室（`word-studio` v1.3.0）** | ~132 KB | 高保真轻量 OOXML 引擎：完整 `styles.xml` 样式继承、`theme1.xml` 主题配色、单元格/段落底纹与边框、真实 `<w:tcW>` 列宽、纵横合并、中文行网格 `<w:docGrid>` 对齐、首页不同页眉页脚、真实高度动态分页与跨页表头重复、双页并排缩放及**原地 XML 无损改字回写** |
| **PPT 演示工作室（`ppt-studio`）** | ~92 KB | 高保真 `.pptx` 编辑器：逐字富文本配色与 pt 等比字号、`theme1.xml` 配色、线条/表格/组合图形、大纲与 16:9 缩略图、`Ctrl/⌘ + 滚轮` 缩放、演讲备注与 **`F5` 全屏放映（含激光笔）** |
| **Excel 表格工作室（`excel-studio`）** | ~80 KB | 新建与读写 `.xlsx` / `.csv`、多工作表管理、常用公式实时计算（`SUM` / `AVERAGE` / `COUNT` / `MIN` / `MAX` / `IF` / `ROUND` / `SUMIF` / `COUNTIF` / `CONCAT`）、合并排序冻结及剪贴板互粘 |
| **差异对比工作室（`diff-studio`）** | ~52 KB | 双栏文件/文本对比：拖入即比、右键直达对比、字符级差异高亮、一键 `→`/`←` 合并写回与双文件夹递归对比 |
| **Git 版本控制（`git-manager`）** | ~44 KB | 目录/文件右键直达、内置配置面板（用户/远程/代理/自定义 `git` 路径）、分支切换、`init`/`clone`、Diff 预览、暂存提交、Pull/Push 与日志 |
| **SVN 版本控制（`svn-manager`）** | ~40 KB | 右键直达、自动探测 `svn` 路径与安装引导、账号与自签名证书配置、`checkout`、状态与差异预览、`add`/`revert`/`update`/`cleanup`/`commit` 与日志 |
| **JSON / SQL / XML 格式化（`code-formatter`）** | ~20 KB | 零依赖 JSON 美化/压缩、SQL 智能格式化（支持 `CREATE TABLE` DDL 缩进与注释保留）与 XML 排版，支持 `Shift+Alt+F` 与完整撤销 |
| **离线编解码与加解密（`crypto-codec`）** | ~18 KB | 100% 离线零依赖：Base64（可选 `=` / URL-Safe）、URL、Hex、Unicode、HTML 实体、JWT 离线解析、MD5/SHA-256/SHA-512 哈希与 AES-256-GCM/CBC 加解密，支持右键一键替换选区 |
| **抓包分析工作室（`packet-studio`）** | ~24 KB | 离线轻量 Wireshark 级抓包分析：支持 **PCAP / PCAPNG / Exablaze EXPCAP**（40 位皮秒硬件时间戳与 `exanic` 端口），三栏协议树 + Hex/ASCII 联动高亮、过滤表达式与追踪 TCP 流 |
| **Vim 键盘编辑风格（`vim-mode` v1.1.0）** | ~16 KB | 可选 Vim 插件（默认关闭，按需点击开启）：普通/插入/可视/块选模式、混合相对行号、`jk` → `Esc`、Ex 命令（`:w`/`:q`/`:wq`）与速查面板 |
| **PDF 工作室（`pdf-studio`）** | ~2.1 MB（按需加载） | 完整 PDF 编辑器（不装时由主程序内置极轻只读预览兜底，保持主包超小）：原地改字、画笔/荧光笔/涂黑脱敏、单页旋转、删页与多 PDF 合并 |

- **插件市场热更新 & 中英文实时联动**：打开插件市场即可看到官方插件的 `有更新 v旧 → v新` 徽标并一键更新（严格“只升不降”防覆盖）；切换中英文后所有插件名称与右键菜单实时刷新；支持第三方/内网 `registry.json` 源及本地目录热重载。

### 3. 全格式无损审阅模式（主程序内置）
- 打开任意代码、Markdown 或文档，点击顶部「审阅」即可在原文件上方覆盖一层透明批注画布——**绝不修改原文件一个字节**。
- 支持红笔圈画、高亮加粗、批注气泡与审阅列表管理，批注数据独立持久化并与原文件指纹绑定。

### 4. 自适应全宽 Markdown、原生 Mermaid 与本地文档库
- **纯本地文件夹，不绑架数据**：任意目录即文档库，支持拖拽排序、磁盘变动自动同步、`Cmd/Ctrl + V` 自动存图到 `.assets/`。
- **全宽阅读 + 原生 Mermaid 图表**：默认自适应全宽（支持一键切换宽屏/居中），长图片与 Mermaid 架构图完整平铺展示不嵌套小滚动条；鼠标放到任意图片或 Mermaid 图上，**无需点击直接 `Ctrl/Cmd + 滚轮` 缩放与拖拽平移**。
- **`/` 斜杠快捷菜单 & 一键复制富文本**：在任意行输入 `/` 即可键盘直插标题、清单、表格、Mermaid 流程图、LaTeX 公式；右上角一键「复制为富文本」内联样式直接粘贴至微信公众号后台、邮件或 Word。
- **Word 式整页缩放（`50%–250%`）**：文字、表格、公式与图片整体等比缩放，支持 `实时渲染` / `分屏对照` / `纯预览` / `纯源码` 4 态切换及免费导出独立 HTML / 矢量 PDF。

### 5. 代码阅读、老编码无损保护与防崩溃写盘
- **老文件绝不乱码**：自动识别 `UTF-8`、`UTF-8 BOM`、`GB18030`（4 字节字符完整往返无损）、`GBK`、`UTF-16 LE/BE`；发现有损转码主动拦截保护原文件；所有保存采用“临时文件 + `sync_all()` + 原子替换”防断电/磁盘满损坏。
- **内置 GB 级超大文件流式浏览 & 划词悬浮卡**：`>20 MB` 日志/CSV/SQL 通过 Rust 稀疏索引毫秒秒开（直达开头/末尾 Tail、0%–100% 拖动定位、切编码与流式全文搜索）；选中公式、整数/十六进制或 Unix 时间戳时右下角静默弹出计算/进制/时间解析卡并一键复制。
- **同文档双屏同步编辑 & 选中统计**：支持左右分屏同时打开同一个文档、独立滚动并实时增量同步编辑，底栏实时统计选中字符数、行数与多光标数量。
- **免配置代码导航 & 多光标编辑**：20+ 语言高亮与折叠，支持多光标同时编辑（`Cmd/Ctrl + D` / `Option/Alt + 点击`）、`Cmd/Ctrl + 左键` / `F12` 跳定义（支持 Python/C++ 作用域与 `self`/`this` 推导）、`Cmd/Ctrl + 悬停` 定义卡片、`Shift + F12` 查全局引用、双击变量看类型/长度、Rust 全局全文搜索（`Cmd/Ctrl + Shift + F`）。

### 6. 双图层 UML 架构图画板 + 手机微信扫码投屏
- **架构图与手绘双图层分离**：支持拖拽式 UML / 架构图组件与多种连接线，手绘批注位于独立上层图层——橡皮擦只擦笔迹不破坏架构图，支持一键清空笔迹图层。
- **手机扫码无线手绘 & 投屏（免装 App，纯局域网）**：微信或浏览器扫二维码直连，**UML 图形与手绘笔迹同步投屏至手机**，内置一键**横屏按钮**、双指缩放遥控电脑画布、矢量橡皮擦、多网卡切换及 Windows 10/11 一键开关移动热点。

### 7. 内置免插件 Office / PDF 离线兜底
- 即使**一个插件都不装**，主程序也内置 `.pdf`、`.docx`、`.pptx`、`.xlsx` 极轻离线只读视图（含 `.docx` 目录大纲与 `.pptx` 演示视图）；安装工作室插件后自动接管升级为编辑器，停用或卸载即时回退内置视图。

---

## 各平台成品包实测体积（`v2.4.3`）

| 操作系统 | 架构 | 产物 | 实测体积 |
| :--- | :--- | :--- | ---: |
| **macOS** | Apple Silicon (`aarch64`) | `.dmg` / `.app` / **绿色便携包（含 9 插件）** | **4.96 MiB** / **7.17 MiB** / **5.62 MiB** |
| **macOS** | Intel (`x86_64`) | `.dmg` / **绿色便携包（含 9 插件）** | **5.09 MiB** / **5.75 MiB** |
| **Windows 10/11** | x64 (`x86_64`) | 安装版 `Setup.exe` / **绿色便携包（含 9 插件）** | **4.30 MiB** / **5.71 MiB** |
| **Windows 10/11** | ARM64 (`aarch64`) | 安装版 `Setup.exe` / **绿色便携包（含 9 插件）** | **4.10 MiB** / **5.58 MiB** |
| **银河麒麟 V10 / Linux** | x86_64（海光 / 兆芯 / Intel） | **麒麟 V10 全插件版 `.deb`（内置 12 插件 + 私有 WebKit2GTK 4.1 与 Mesa，免 `libwebkit2gtk-4.1-0`）** / 轻量 `.deb` & `.rpm` | **~85 MiB** / **~5.7 MiB** |
| **麒麟 OS / Linux** | ARM64（飞腾 / 鲲鹏） | `.deb` / `.rpm` | **5.67 MiB** / **5.68 MiB** |

---

## 常用快捷键

| 快捷键 | 说明 |
| :--- | :--- |
| `Cmd / Ctrl + N` | 新建纯文本标签页 |
| `Cmd / Ctrl + S` | 保存当前文件 |
| `Cmd / Ctrl + Shift + T` | 恢复最近关闭的标签页 |
| `Ctrl + Tab` | 返回上一个标签页（按最近使用顺序，完整保留光标与滚动位置） |
| `Cmd / Ctrl + P` | 快速搜索并打开文档库 / 目录内文件 |
| `Cmd / Ctrl + Shift + F` | 当前目录全局全文搜索 |
| `Cmd / Ctrl + B` | 展开 / 收起左侧栏 |
| `Cmd / Ctrl + \` | 开启 / 关闭左右分屏 |
| `Cmd / Ctrl + ,` | 打开设置（通用 / 语言与文字 / 存储 / 关于） |
| `Cmd / Ctrl + 左键` / `F12` | 跳转到函数 / 变量定义或头文件 |
| `Shift + F12` | 查找全局引用 |
| `鼠标侧键（下键 / 上键）` | 返回上一个代码跳转位置 / 前进到下一个位置 |
| `Ctrl / Cmd + 滚轮` | 悬停缩放 Mermaid 图表与图片，或对 Markdown / Office 整页缩放 |
| `Option / Alt` 或 `D`（画板） | 按住即可在触控板上免按压轻滑画图 |
| `空格拖拽` / 双指滑动（画板） | 平移无限画布 |

---

## 项目结构

```text
NotePadPro/
├── plugins/                          # 9 款 MIT 开源官方插件与市场清单
│   ├── word-studio/                  # Word 文档工作室 v1.3.0（~132 KB）
│   ├── ppt-studio/                   # PPT 演示工作室（~92 KB）
│   ├── excel-studio/                 # Excel 表格工作室（~80 KB）
│   ├── diff-studio/                  # 差异对比工作室（~52 KB）
│   ├── git-manager/                  # Git 版本控制（~44 KB）
│   ├── svn-manager/                  # SVN 版本控制（~40 KB）
│   ├── code-formatter/               # JSON / SQL / XML 格式化（~20 KB）
│   ├── vim-mode/                     # Vim 键盘模式 v1.1.0（~16 KB）
│   ├── pdf-studio/                   # PDF 工作室（按需加载完整编辑器）
│   ├── registry.json                 # 官方插件市场清单
│   └── README.md                     # 插件库与自研开发指南
├── src/                              # React 19 + TypeScript + Tailwind v4 前端
│   ├── api/tauri.ts                  # 前后端 Tauri IPC 接口封装
│   ├── plugins/                      # 插件运行时、按需懒加载目录与宿主桥接
│   ├── components/
│   │   ├── PluginCenterModal.tsx     # 插件中心（市场 / 已安装 / 更新提示 / 本地导入）
│   │   ├── CodeEditor.tsx            # CodeMirror 6 + 代码跳转 + 变量检查 + 大文件模式
│   │   ├── MarkdownWorkspace.tsx     # 全宽实时 Markdown + Mermaid + 整页缩放
│   │   ├── ReviewLayer.tsx           # 全格式无损审阅画布与批注层
│   │   ├── WhiteboardWorkspace.tsx   # 双图层矢量画板与无线扫码投屏面板
│   │   ├── DiagramWorkspaceOverlay.tsx # 拖拽式 UML 与架构图素材栏
│   │   ├── PdfReadOnlyWorkspace.tsx  # 内置极轻只读 PDF 预览器
│   │   ├── DocxWorkspace.tsx         # 内置 Word (.docx) 目录与兜底视图
│   │   ├── PptxWorkspace.tsx         # 内置 PPT (.pptx) 兜底视图
│   │   ├── XlsxReadOnlyWorkspace.tsx # 内置极轻只读 Excel 预览器
│   │   ├── Sidebar.tsx               # 文档库 / 目录 / 草稿三态栏 + 拖拽整理
│   │   ├── QuickSearchModal.tsx      # 文件快搜与全局全文检索
│   │   ├── SettingsModal.tsx         # 通用 / 语言与文字 / 存储 / 关于设置面板
│   │   └── OutlineDrawer.tsx         # Markdown / 代码 / Word 大纲
│   ├── utils/
│   │   ├── markdownLivePlugin.ts     # CM6 实时渲染 Markdown 引擎
│   │   ├── mermaidRenderer.ts        # 原生 Mermaid 渲染与悬停滚轮缩放平移
│   │   ├── interactiveImage.ts       # Markdown 图片悬停缩放与灯箱
│   │   ├── diagramEngine.ts          # UML / 架构图形、连接线与 SVG 导出引擎
│   │   ├── inkEngine.ts              # 压感矢量墨迹、形状矫正、局部擦除与 SVG 导出
│   │   ├── updater.ts                # Ed25519 签名应用内静默更新客户端
│   │   └── fonts.ts                  # 内置中英文与等宽字体列表
│   └── i18n/index.ts                 # 8 国语言词典
├── src-tauri/                        # Rust + Tauri v2 原生后端
│   └── src/
│       ├── lib.rs                    # 单实例 IPC 转发、原生菜单与命令注册
│       ├── plugin_ops.rs             # 插件生命周期、便携模式自动识别、ZIP/OOXML 与 VCS
│       ├── review_ops.rs             # 无损审阅元数据持久化与文件指纹校验
│       ├── fs_ops.rs                 # 文件读写、目录树、.assets 存图、全文检索
│       ├── encoding.rs               # 多编码无损检测转换、原子写盘与 >20MB 流式预览
│       ├── code_intel.rs             # 多语言定义 / 作用域 / 引用分析
│       ├── office_ops.rs             # 纯 Rust .docx / .pptx 解析与无损回写
│       ├── whiteboard_sync.rs        # 内置局域网 HTTP + SSE 同步与二维码服务
│       ├── mobile_pad.html           # 零依赖手机端触摸画板与 UML 实时投屏页
│       ├── watcher.rs                # 跨平台磁盘变更实时监听
│       ├── scratchpad.rs             # 本地草稿箱与大画板防丢恢复存储
│       └── window_ops.rs             # 共享单内核多窗口管理
└── docs/                             # 中英文详细使用手册与实拍截图
```

---

## 本地开发与自行编译

### 环境准备
- **Node.js** `>= 20` & **npm**
- **Rust** 稳定版（`rustup`）
- 系统原生依赖（详见 [Tauri v2 环境文档](https://v2.tauri.app/start/prerequisites/)）：
  - **macOS**：Xcode Command Line Tools
  - **Windows**：Visual Studio C++ 生成工具 + WebView2 Runtime（Win10/11 自带）
  - **麒麟 OS / Linux**：
    ```bash
    sudo apt-get install -y build-essential pkg-config libssl-dev \
      libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
      librsvg2-dev patchelf rpm
    ```

### 运行与构建
```bash
# 安装依赖并构建 PDF 工作室插件
npm install
node plugins/pdf-studio/build.mjs

# 启动热重载开发模式
npm run tauri dev

# 类型检查与 Rust 单元测试
npx tsc --noEmit
cargo test --manifest-path src-tauri/Cargo.toml --locked

# 打包当前系统安装包
npm run tauri build
```

如需跨平台打包（示例）：
```bash
# macOS 双架构
npx tauri build --target aarch64-apple-darwin --bundles app,dmg
npx tauri build --target x86_64-apple-darwin --bundles app,dmg

# 在 macOS 上交叉编译 Windows x64（需安装 cargo-xwin + llvm + nsis）
npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis

# 麒麟 OS / Linux 打包 .deb 与 .rpm
npx tauri build --bundles deb,rpm
```

---

## 隐私说明

- 所有笔记、草稿、审阅批注、PDF、Office 文档和画板均保存在本地磁盘，不上传任何服务器；
- 无登录、无统计埋点、无广告；可选的 Ed25519 签名版本检测可在「设置 → 关于」中随时关闭，完全满足纯离线或内网环境使用；
- 手机无线画板仅在手动开启时监听一个临时随机端口，使用 64 位一次性口令校验；点「断开」或关闭标签页立即停止服务并释放端口。

---

## 贡献与协议

欢迎提 Issue 反馈 Bug、提需求，或者直接提交 PR。更多操作细节见 [docs/USER_GUIDE.zh-CN.md](./docs/USER_GUIDE.zh-CN.md)。

本项目以 [MIT License](./LICENSE) 开源。
