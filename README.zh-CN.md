<p align="center">
  <img src="src-tauri/icons/logo.svg" width="92" height="92" alt="NotePadPro Logo" />
</p>

<h1 align="center">NotePadPro</h1>

<p align="center">
  <strong>一个 5 MB 左右的跨平台本地工具：写文本、看代码、管 Markdown 笔记、改 PDF、编 Office、画矢量白板，外加开源极轻插件生态</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a> ·
  <a href="./plugins/README.md">开源插件库（MIT）</a> ·
  <a href="./docs/USER_GUIDE.zh-CN.md">详细使用手册</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-2.3.3-2563eb" alt="Version" />
  <img src="https://img.shields.io/badge/license-MIT-10b981" alt="MIT License" />
  <img src="https://img.shields.io/badge/Tauri-v2-f59e0b" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Native-ea580c" alt="Rust" />
  <img src="https://img.shields.io/badge/官方插件-8款开源极轻_(8~86_KB)-8b5cf6" alt="Plugins" />
  <img src="https://img.shields.io/badge/OS-macOS_%7C_Windows_%7C_麒麟OS-6366f1" alt="OS" />
  <img src="https://img.shields.io/badge/安装包-4.2~5.8_MiB-0ea5e9" alt="Size" />
</p>

---

## 实拍界面一览

### 极轻开源插件生态（v2.2.0 重磅新增）

<p align="center">
  <img src="docs/screenshots/plugin-center.png" alt="插件中心与官方插件市场" width="100%" />
  <br />
  <sub><strong>插件中心（MIT 全开源）</strong>：7 款官方极轻插件（单插件仅 13–86 KB），支持一键安装 / 即时禁用 / 零残留卸载、第三方插件源与本地目录热重载</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/plugin-word.png" alt="Word 文档工作室插件" width="100%" />
      <br />
      <sub><strong>Word 文档工作室（~73 KB）</strong>：开始/插入/页面三标签功能区、左侧实时目录大纲、富文本 <code>.docx</code> 编辑与缩小自动双页并排</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/plugin-excel.png" alt="Excel 表格工作室插件" width="100%" />
      <br />
      <sub><strong>Excel 表格工作室（~71 KB）</strong>：<code>.xlsx</code> / <code>.csv</code> 多工作表读写、常用公式实时计算（<code>=SUM</code> / <code>=AVERAGE</code> / <code>=IF</code>）、格式合并与剪贴板互粘</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/plugin-diff.png" alt="差异对比工作室插件" width="100%" />
  <br />
  <sub><strong>差异对比工作室（~42 KB）</strong>：文件/目录直接拖入左右框、右键一键对比、字符级差异高亮、一键 <code>→</code>/<code>←</code> 差异块合并与双文件夹递归对比</sub>
</p>

### 内置核心工作区

<p align="center">
  <img src="docs/screenshots/markdown-live.png" alt="Markdown 所见即所得实时渲染" width="100%" />
  <br />
  <sub>Markdown 所见即所得实时渲染（标题、提示卡片、待办清单、表格、公式与代码块原地呈现）</sub>
</p>

<p align="center">
  <img src="docs/screenshots/code-split-dark.png" alt="深色护眼主题 · 代码分屏与 Vim 模式" width="100%" />
  <br />
  <sub>深色护眼主题 · Rust 代码阅读（混合相对行号 + Vim Normal 模式）与右侧笔记实时分屏</sub>
</p>

<p align="center">
  <img src="docs/screenshots/whiteboard.png" alt="无限矢量画板" width="100%" />
  <br />
  <sub>无限矢量画板（圆角方框、磁吸箭头、便签、压感红笔批注与底部悬浮笔盒）</sub>
</p>

<table>
  <tr>
    <td width="54%" align="center" valign="top">
      <img src="docs/screenshots/whiteboard-remote.png" alt="电脑端画板与无线扫码配对弹窗" width="100%" />
      <br />
      <sub><strong>电脑端配对</strong>：点手机图标生成局域网二维码（支持多网卡切换与 Windows 一键开热点）</sub>
    </td>
    <td width="46%" align="center" valign="middle">
      <img src="docs/screenshots/mobile-remote.png" alt="手机端扫码进入的无线触摸画板与遥控界面" width="100%" />
      <br />
      <sub><strong>手机端遥控</strong>：微信 / 浏览器扫码直连，手写批注、矢量橡皮擦与双指缩放实时同步电脑画布</sub>
    </td>
  </tr>
</table>

---

## 为什么要写这个工具？

平时写文档、看代码、改几行 PDF、翻一下 Word/PPT 或者画个架构草图，往往要同时开好几个软件——传统轻量编辑器不支持 macOS / 麒麟系统，现代 Electron 软件动辄吃掉几百 MB 磁盘和内存，而稍微顺手一点的 Markdown、导出或 PDF 修改功能又常常需要付费订阅。

**NotePadPro** 就是为了解决这个麻烦写的：用 **Tauri v2 + Rust** 做底层，把平时最高频的文档和开发工具塞进一个 **4.2 ~ 5.8 MiB** 的原生程序里。所有数据只存在你自己的本地硬盘，**没有账号、没有云同步强制绑定、没有广告、没有付费墙**，MIT 协议直接开源。

---

## 和同类工具比，优势在哪里？

| 维度 | NotePadPro | 传统轻量文本编辑器 | 常见 Electron 编辑器 / 笔记软件 |
| :--- | :--- | :--- | :--- |
| **安装包体积** | **4.2 ~ 5.8 MiB** | ~4.5 MB | ~80 ~ 300 MB+ |
| **macOS / Windows / 麒麟 OS** | **全支持（x86_64 & ARM64）** | 多仅限 Windows | 很少适配国产 ARM |
| **开源与费用** | **MIT 协议免费开源** | 免费 | 闭源或部分功能付费 |
| **Markdown 所见即所得实时渲染** | **内置（免费导出 HTML / PDF）** | 无 | 需插件或付费版 |
| **多编码（GBK / GB18030 / UTF-16）** | **自动检测 + 无损转码** | 支持 | 多数仅 UTF-8 或需手动配置 |
| **代码跳转 & 全局正则/模糊搜** | **内置（开目录即用）** | 无定义跳转 | 需安装语言插件 |
| **Vim 键盘模式** | **内置（含相对行号 / `jk`）** | 需插件 | 需插件 |
| **PDF 原地改字 & 涂黑脱敏** | **内置** | 无 | 无或仅阅读 |
| **Word / PPT / Excel 离线读写** | **内置轻量阅读 + Office L2 插件（71~86 KB）** | 无 | 无 |
| **插件生态（差异对比 / Git / SVN / Office）** | **内置 MIT 插件库（13~86 KB/款，支持第三方源）** | 重型 DLL | 臃肿 JS 扩展包 |
| **矢量画板 + 手机扫码远程遥控** | **内置（免装 App，手写 + 视口缩放遥控）** | 无 | 无 |

---

## 核心特色详解

### 1. 极轻开源插件生态与 7 款官方插件（`plugins/`，MIT 开源）
主程序保持 5–8 MB 轻量化体量，按需在「插件中心（🧩）」安装所需功能。首批 7 款官方插件全部采用**纯原生 ES Module + CSS 变量**编写，零框架打包（单插件仅 **13–86 KB**），源码均在 [`plugins/`](./plugins/README.md) 目录 MIT 开源：

| 官方插件 | 体积 | 核心能力 |
| :--- | :---: | :--- |
| **Word 文档工作室（`word-studio`）** | ~73 KB | L2 富文本 `.docx` 编辑器：开始/插入/页面三标签功能区（格式刷、字体字号上下标、标题样式条、空白页/封面/分页、页眉页脚与页码、插表插图）、左侧实时目录大纲与**缩小自动双页并排视图**（启用后自动接管 `.docx`，停用/卸载恢复内置轻量视图） |
| **PPT 演示工作室（`ppt-studio`）** | ~86 KB | 高保真 L2 `.pptx` 编辑器：精准还原逐段/逐字多色富文本、真实 pt 等比字号、`theme1.xml` 主题配色、圆角边框/线条/表格/组合图形，支持左侧大纲与 16:9 缩略图、拖拽缩放、`Ctrl/⌘ + 滚轮`、备注折叠与 **`F5` 全屏放映（含激光笔）** |
| **Excel 表格工作室（`excel-studio`）** | ~71 KB | 支持新建与读写 `.xlsx` / `.csv`、多工作表管理、常用公式实时计算（`SUM` / `AVERAGE` / `COUNT` / `MIN` / `MAX` / `IF` / `ROUND` / `SUMIF` / `COUNTIF` / `CONCAT`）、单元格格式与合并、排序、冻结首行及与 Excel/WPS 剪贴板互粘 |
| **差异对比工作室（`diff-studio`）** | ~42 KB | 专业双栏文件/文本对比：加粗全高中缝分界线、支持从 Finder / 左侧目录树 / 顶部标签**直接拖入左右对比框**或右键对比、字符级差异高亮、一键 `→`/`←` 差异块合并写回与双文件夹递归对比 |
| **JSON / SQL / XML 格式化（`code-formatter`）** | ~13 KB | 零依赖 JSON 美化/压缩、SQL 智能格式化（支持 `CREATE TABLE` DDL 缩进与 `--`/`/* */` 注释保留）及 XML 排版，支持工具栏、右键菜单与 `Shift+Alt+F`（完美支持 `⌘/Ctrl + Z` 撤销） |
| **Git 版本控制（`git-manager`）** | ~35 KB | 支持目录/文件右键直达、内置配置面板（`user.name`/`user.email`/远程地址/代理/自定义 `git` 路径）、分支切换、`init`/`clone`、状态与 Diff 预览、暂存提交、Pull/Push 与日志 |
| **SVN 版本控制（`svn-manager`）** | ~31 KB | 支持目录/文件右键直达、自动扫描 Homebrew / TortoiseSVN / 系统路径并提供友好安装引导、账号密码与内网自签名证书配置、`checkout`、状态与差异预览、`add`/`revert`/`update`/`cleanup`/`commit` 与版本日志 |
| **Vim 键盘编辑风格（`vim-mode`）** | ~8 KB | 极轻 Vim 插件（按需懒加载）：普通/插入/可视/块选模式、混合相对行号、连按 `jk` 退回普通模式、常用 Ex 命令（`:w`/`:q`/`:wq`）与速查面板 |

- **开放多源与自研支持**：内置官方插件市场，同时支持添加**第三方/团队内网插件源（`registry.json`）**、导入本地 `.zip`/`.npplugin` 插件包，或直接加载本地开发目录实现**一键热重载调试**；
- **完整生命周期与安全控制**：所有插件声明所需权限标签；支持在插件市场与已安装页一键**禁用 / 启用**（禁用后立刻隐藏顶部导航栏图标、移除右键菜单并回退内置视图）、**安全模式**与**彻底零残留卸载**；
- **全局右键直调**：已安装插件自动注入到左侧文件/目录树、代码编辑区与顶部标签页右键菜单中，随手即用。

### 2. 真轻量，覆盖 macOS / Windows / 银河麒麟（x86_64 & ARM64）
- 复用了各操作系统自带的系统 WebView，不捆绑 Chromium，整个 Rust 后端 + 前端打包后只有 **4.2 ~ 5.8 MiB**（绿色单文件版约 8 MiB），冷启动基本是秒开。
- 针对个人与国内办公环境做了完整双架构打包：
  - **macOS**：Apple Silicon（M1–M4）与 Intel；
  - **Windows 10/11**：x64 与 ARM64（提供安装版与免安装绿色单文件 `.exe`）；
  - **麒麟 OS / Linux**：`.deb`（银河麒麟桌面版 V10 / OpenKylin / Ubuntu / Debian）与 `.rpm`（银河麒麟服务器版 / openEuler / CentOS），覆盖 **飞腾 / 鲲鹏 ARM64** 与 **海光 / 兆芯 / Intel x86_64**。
- 支持多标签、窗口内左右分屏（`Cmd/Ctrl + \`）、标签页拆出独立新窗口（多窗口共享同一个 Rust 进程）、**关闭重启自动恢复所有已打开文件及精确阅读/编辑位置**（滚动条、光标行列、PDF 页码、PPT 页码、画板视角）、系统右键「打开方式」以及直接把文件/文件夹拖进窗口打开。

### 3. 所见即所得实时渲染 Markdown + 纯本地文档库
- **不做私有数据库**：随便选电脑里一个文件夹就是文档库，存的全是标准 `.md` 文件；换别的编辑器随时能直接打开，不绑架你的笔记。支持多文档库切换、系统磁盘变动实时同步、拖拽调顺序以及把笔记/画板直接拖进子文件夹。
- **默认实时渲染（所见即所得）**：基于 CodeMirror 6 自研装饰引擎，标题（H1–H6）、粗体斜体、删除线、高亮、彩色文字、行内代码、代码块卡片、引用与 Callout 提示块、分割线、可点击的待办复选框、GFM 表格、LaTeX 数学公式（`$` / `$$`）以及本地图片都会在正文里**原地直接渲染**；光标移到哪一行，那一行才展开原始语法方便修改。
- **4 种视图随时切**：右上角一键切换 `实时渲染` / `分屏对照` / `纯预览` / `纯源码`。
- **常用排版与导出全部免费**：内置 `6×6` 可视化插表格、8 种字色、6 种荧光高亮、带一键复制的多语言代码块、专注模式；粘贴截图（`Cmd/Ctrl + V`）自动存进当前目录 `.assets/` 并原地显示（点击图片可放大灯箱查看）；免费导出带图的独立 HTML 和矢量 PDF。

### 4. Notepad++ 的顺手 + VS Code 级代码阅读 + Vim
- **老文件不乱码**：内置 `chardetng` + `encoding_rs`，自动识别并无损转换 `UTF-8`、`UTF-8 BOM`、`GB18030`、`GBK`、`UTF-16 LE/BE`，底部状态栏一键切 `LF / CRLF`。
- **随手草稿箱**：按顶部 `+` 随时开空白纯文本（不强制 Markdown），关闭软件草稿也不会丢；支持多选批量清理、自动过期策略（永久 / 7 天 / 30 天），写好了也能一键转正存入文档库。
- **开目录就能看代码、跳定义**：基于 CodeMirror 6 支持 20+ 门语言高亮与折叠；在「目录」模式下：
  - `Cmd/Ctrl + 左键` 或 `F12` 跳定义 / 声明 / `#include` / `import`（支持 Python / C++ 局部变量作用域、`self`/`this` 类成员和构造函数推导）；
  - `Cmd/Ctrl + 悬停` 直接弹出定义预览卡；`Shift + F12` 查全局引用；**双击变量**直接看推断类型和长度；
  - `Cmd/Ctrl + Shift + F` 调用 Rust 引擎全局搜目录，支持严格大小写、全词、正则、模糊搜索和文件过滤。
- **完整 Vim 模式**：在设置里一键开启，支持 Normal / Insert / Visual / Visual Block 模式、混合相对行号、`jk` 映射 `Esc`，以及 `:w` / `:q` / `:wq` / `:x` 等常用命令。

### 5. PDF 不止能看，还能直接改文字
- 内置 `pdf.js` 渲染 + `pdf-lib` / Rust `lopdf` 写回引擎：
  - **直接点文字原地改**：点击 PDF 页面上的文字块就能直接改字，尽量保留原来的位置、字号和中文字体；也能在空白处新增文字；
  - **批注与脱敏**：支持压感画笔、荧光笔、箭头方框、停顿自动成形，以及涂黑块脱敏；
  - **页面处理**：单页旋转、删除页、多 PDF 合并；支持直接覆盖原文件或另存为新 PDF。

### 6. 内置 Word（`.docx`）和 PPT（`.pptx`）离线阅读 + L1 无损改字
- 自己用 Rust（`zip` + `quick-xml`）解析并定向无损回写 OOXML，不装任何插件或 Office 也能开箱即用：
  - **`.docx`**：内置可折叠**左侧目录导航栏**（标题搜索、滚动实时高亮当前章节、点击跳转闪烁提示），支持常见富文本样式、列表、合并单元格表格、内嵌图片、横纵等比缩放（`Ctrl/⌘ + 滚轮`）、查找上下定位与批量替换，以及**点击段落/表格单元格原地无损改字**；
  - **`.pptx`**：带左侧缩略图、演讲者备注、全屏放映与 `Ctrl/⌘ + 滚轮` 缩放，支持直接点击幻灯片文字原地改字、拖拽/上下移/删除幻灯片以及全稿查找替换；
  - 需要完整的 L2 富文本创建与深度编辑？在插件中心安装 **Word / PPT / Excel 文档工作室** 即可自动接管对应文档，停用或卸载后自动恢复内置轻量视图；老式 97–2003 二进制 `.doc` / `.ppt` / `.xls` 提供友好的兼容性引导提示。

### 7. 无限矢量画板 + 手机微信扫码远程遥控画布（核心亮点）
在电脑上讲方案、画流程图或批注截图时，鼠标不好写字、触控板又不好定位。NotePadPro 把画板做成了「桌面矢量工作室 + 手机扫码无线遥控」双模式：

#### 桌面端矢量画板（`.npdraw`）
- 无限点阵 / 网格 / 纯白画布，悬浮笔盒、4 支快捷笔、压感笔锋、画完停顿自动拉直或变标准方框/圆、磁吸锚点、套索多选整体缩放改色、局部擦 & 整笔擦、演示激光笔、双击写字、5 色便签、`Cmd/Ctrl + V` 贴截图批注；
- 带 **2.5× 手写放大框** 和 **笔记本触控板免按压轻滑**（按住 `Option/Alt` 或 `D` 轻滑即画）；
- 画板是独立可编辑的 `.npdraw` 文件，支持 `Cmd/Ctrl + S` 保存、直接拖进左侧文档库管理，也能导出高清 PNG 和矢量 SVG。

#### 手机 / 平板扫码远程遥控（免装 App，纯局域网）
```text
手机微信 / 浏览器扫码 ──局域网直连（一次性 64 位口令）──▶ 实时同步笔画 & 远程遥控电脑画布视口
```
- **扫码即变无线手写板 + 遥控器**：点画板右上角手机图标弹出二维码，用 iPhone / Android / iPad 的**微信扫一扫或手机浏览器**直接打开——**不需要安装任何手机 App，不走任何云端中转，也不影响电脑和手机正常上网**；
- **手机远程遥控电脑视口**：在手机上**双指捏合缩放、双指拖动**（或点底栏 `✋` 单指拖动）、点击 `⌖` 居中适应画布时，**电脑屏幕上的画布会实时同步跟着平移和缩放**；开会投屏或离开电脑时，拿着手机就能一边走动一边写字圈重点、放大细节、撤销（`↶`）或清空；
- **完整触摸绘图工具**：手机端自带 4 支快捷笔（可调颜色和粗细）、箭头/方框，以及**矢量橡皮擦（支持局部精准擦 / 整笔擦 + 大小调节）**，同时屏蔽了 iOS / 微信长按误触“搜一搜 / 翻译”的干扰；
- **智能网卡与热点支持**：自动绕开 Clash / VPN 等代理虚拟网卡（`utun*`、`198.18.0.x`），多网卡（Wi-Fi + 有线网）可一键切换二维码；**Windows 10/11 版**还支持点「开热点」一键拉起系统移动热点并自动生成连热点码；点「断开」或关闭画板标签页即刻释放端口。

### 8. 字体排版、主题与 8 国语言
- **字体自由**：内置 13 款编辑字体与 7 款阅读字体，包含 **微软雅黑（Microsoft YaHei）**、苹方、思源黑体、宋体、霞鹜文楷、JetBrains Mono、Fira Code、Cascadia Code 等，也支持直接输入本机已安装的任意字体名；Markdown 工具栏可单独给当前笔记切字体。
- **明暗主题 + 8 国语言**：内置浅色 / 深色主题，支持简体中文、繁體中文、English、日本語、Deutsch、Français、Español、العربية 及跟随系统语言。
- **可选的新版本更新提醒**：内置基于 GitHub Releases 的轻量更新检测（可在「设置 → 关于」随时关闭，不影响纯离线/内网使用）；有新版时弹窗展示更新日志，自动匹配当前系统和芯片架构的安装包，由用户自行决定立即下载、稍后提醒或跳过此版本。

---

## 各平台成品包体积一览

| 操作系统 | 架构 | 产物 | 实测体积 |
| :--- | :--- | :--- | ---: |
| **macOS** | Apple Silicon (`aarch64`) | `.dmg` / `.app` | **5.59 MiB**（`.app` 8.17 MiB） |
| **macOS** | Intel (`x86_64`) | `.dmg` / `.app` | **5.75 MiB**（`.app` 8.77 MiB） |
| **Windows 10/11** | x64 (`x86_64`) | 安装版 `-setup.exe` / 绿色单文件 `.exe` | **4.35 MiB** / **8.22 MiB** |
| **Windows 10/11** | ARM64 (`aarch64`) | 安装版 `-setup.exe` / 绿色单文件 `.exe` | **4.16 MiB** / **7.75 MiB** |
| **麒麟 OS / Linux** | x86_64（海光 / 兆芯 / Intel） | `.deb` / `.rpm` | **5.61 MiB** / **5.62 MiB** |
| **麒麟 OS / Linux** | ARM64（飞腾 / 鲲鹏） | `.deb` / `.rpm` | **5.52 MiB** / **5.53 MiB** |

---

## 常用快捷键

| 快捷键 | 说明 |
| :--- | :--- |
| `Cmd / Ctrl + N` | 新建纯文本标签页 |
| `Cmd / Ctrl + S` | 保存当前文件 |
| `Cmd / Ctrl + P` | 快速搜索并打开文档库 / 目录内文件 |
| `Cmd / Ctrl + Shift + F` | 当前目录全局全文搜索 |
| `Cmd / Ctrl + B` | 展开 / 收起左侧栏 |
| `Cmd / Ctrl + \` | 开启 / 关闭左右分屏 |
| `Cmd / Ctrl + ,` | 打开设置（主题 / 语言 / 字体 / Vim / 草稿策略） |
| `Cmd / Ctrl + 左键` / `F12` | 跳转到函数 / 变量定义或头文件 |
| `Shift + F12` | 查找全局引用 |
| `Option / Alt` 或 `D`（画板） | 按住即可在触控板上免按压轻滑画图 |
| `空格拖拽` / 双指滑动（画板） | 平移无限画布 |

---

## 项目结构

```text
NotePadPro/
├── plugins/                          # 7 款 MIT 开源官方极轻插件与官方索引
│   ├── word-studio/                  # Word 文档工作室（~73 KB）
│   ├── ppt-studio/                   # PPT 演示工作室（~86 KB）
│   ├── excel-studio/                 # Excel 表格工作室（~71 KB）
│   ├── diff-studio/                  # 差异对比工作室（~42 KB）
│   ├── code-formatter/               # JSON / SQL / XML 格式化（~13 KB）
│   ├── git-manager/                  # Git 版本控制（~35 KB）
│   ├── svn-manager/                  # SVN 版本控制（~31 KB）
│   ├── registry.json                 # 官方插件市场清单
│   └── README.md                     # 插件库与自研开发指南
├── src/                              # React 19 + TypeScript + Tailwind v4 前端
│   ├── api/tauri.ts                  # 前后端 Tauri IPC 接口封装
│   ├── plugins/                      # 插件运行时、宿主桥接与插件源加载器
│   ├── components/
│   │   ├── PluginCenterModal.tsx     # 插件中心（市场 / 已安装 / 第三方源与本地导入）
│   │   ├── CodeEditor.tsx            # CodeMirror 6 + Vim + 代码跳转与变量检查
│   │   ├── MarkdownWorkspace.tsx     # Markdown 实时渲染 / 分屏 / 预览 / 源码工作区
│   │   ├── PdfWorkspace.tsx          # PDF 阅读与 L1–L3 直接修改
│   │   ├── DocxWorkspace.tsx         # 内置 Word (.docx) 目录导航与 L1 编辑器
│   │   ├── PptxWorkspace.tsx         # 内置 PPT (.pptx) 全屏放映与 L1 编辑器
│   │   ├── WhiteboardWorkspace.tsx   # 无限矢量画板与无线扫码同步面板
│   │   ├── Sidebar.tsx               # 文档库 / 目录 / 草稿三态栏 + 拖拽整理
│   │   ├── QuickSearchModal.tsx      # 文件快搜与全局全文检索
│   │   ├── SettingsModal.tsx         # 统一设置面板
│   │   └── OutlineDrawer.tsx         # Markdown / 代码 / Word 大纲
│   ├── utils/
│   │   ├── markdownLivePlugin.ts     # CM6 实时渲染 Markdown 引擎
│   │   ├── inkEngine.ts              # 压感矢量墨迹、形状矫正、局部擦除与 SVG 导出
│   │   ├── localImages.ts            # 本地图片路径解析与内存缓存
│   │   └── fonts.ts                  # 内置中英文与等宽字体列表
│   └── i18n/index.ts                 # 8 国语言词典
├── src-tauri/                        # Rust + Tauri v2 原生后端
│   └── src/
│       ├── plugin_ops.rs             # 插件生命周期、ZIP/OOXML 读写桥、目录对比与受控 VCS
│       ├── fs_ops.rs                 # 文件读写、目录树、.assets 存图、全文检索
│       ├── encoding.rs               # 多编码自动检测与转换
│       ├── code_intel.rs             # 多语言定义 / 作用域 / 引用分析
│       ├── office_ops.rs             # 纯 Rust .docx / .pptx 解析与无损回写
│       ├── pdf_engine.rs             # lopdf 页面旋转 / 删除 / 合并
│       ├── whiteboard_sync.rs        # 内置局域网 HTTP + SSE 同步与二维码服务
│       ├── mobile_pad.html           # 零依赖手机端触摸画板页面
│       ├── watcher.rs                # 磁盘变更实时监听
│       ├── scratchpad.rs             # 本地草稿箱存储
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
# 安装依赖
npm install

# 启动热重载开发模式
npm run tauri dev

# 类型检查与 Rust 单元测试
npx tsc --noEmit
cargo test --manifest-path src-tauri/Cargo.toml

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

- 所有笔记、草稿、PDF、Office 文档和画板均保存在本地磁盘，不上传任何服务器；
- 无登录、无统计埋点、无广告；可选的 GitHub Releases 版本检测可在「设置 → 关于」中随时关闭，完全满足纯离线或内网环境使用；
- 手机无线画板仅在手动开启时监听一个临时随机端口，使用 64 位一次性口令校验；点「断开」或关闭标签页立即停止服务并释放端口。

---

## 贡献与协议

欢迎提 Issue 反馈 Bug、提需求，或者直接提交 PR。更多操作细节见 [docs/USER_GUIDE.zh-CN.md](./docs/USER_GUIDE.zh-CN.md)。

本项目以 [MIT License](./LICENSE) 开源。
