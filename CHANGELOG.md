# Changelog / 需求变更记录

本项目遵循 `MAJOR.MINOR.PATCH` 版本规范：
- **第一位（Major）**：大版本架构升级或重大里程碑；
- **第二位（Minor）**：正常功能迭代版本（如 `1.1.0`）；
- **第三位（Patch）**：缺陷修复或迭代内堆加的小功能改进（如 `1.1.1`）。

> 约定：所有需求变更均记录在此文档；本地迭代在用户确认前不主动提交代码、不推送至 GitHub。

---

## [1.1.0] - 2026-12-25

### 新增功能（Word / PPT L1 无损原地编辑）
- **Word（`.docx`）L1 无损编辑**（`src-tauri/src/office_ops.rs`、`src/components/DocxWorkspace.tsx`）：
  - 支持点击正文段落、标题、列表项及表格单元格直接原地修改文字（`Enter` 确认、`Shift+Enter` 软换行、`Esc` 取消）；
  - 新增文档内**查找与批量替换**（`⌘/Ctrl + F` → 替换 / 全部替换）；
  - 新增待保存变更计数、一键撤销全部未保存修改、覆盖保存到原文件（`⌘/Ctrl + S`）与另存为新 `.docx`；
  - 底层采用纯 Rust 流式 XML 定向改写（仅替换目标 `<w:t>` 节点，保留原 `<w:pPr>` / `<w:rPr>` 样式与中文字体）+ `zip::raw_copy_file` 无损字节级拷贝未改动资源（图片、主题、页眉页脚、图表等）+ 原子临时文件替换保存，**零新增外部依赖**。
- **PowerPoint（`.pptx`）L1 无损编辑**（`src-tauri/src/office_ops.rs`、`src/components/PptxWorkspace.tsx`）：
  - 支持直接点击幻灯片画布上的标题、文本框、形状段落及表格单元格原地改字；
  - 支持直接编辑演讲者备注（针对原文件含 `notesSlide` 节点的页面，无损写回对应 `notesSlideN.xml`）；
  - 支持左侧缩略图栏**拖拽排序 / 上下移页 / 删除幻灯片**（通过无损改写 `ppt/presentation.xml` 的 `<p:sldIdLst>` 实现，保留原母版、版式、媒体与动画）；
  - 新增全演示文稿**查找与批量替换**（`⌘/Ctrl + F`）、一键撤销全部未保存修改、覆盖保存（`⌘/Ctrl + S`）与另存为新 `.pptx`；
  - 顺手修复 `read_pptx_presentation` 中 `<p:sldId id="..." r:id="..."/>` 优先解析 `r:id` 属性的问题，确保复杂多页 PPT 的原始页序与重排完全准确。
- **关闭重启自动恢复已打开文件与阅读/编辑位置（会话记忆 + 精准定位恢复）**（`src/App.tsx`、`src/utils/viewPosition.ts`、全工作区组件）：
  - 主窗口自动持久化当前打开的全部标签页（文本、代码、Markdown、PDF、Word、PPT、已保存/未保存画板、草稿箱标签）、当前激活标签、分屏状态及侧边栏模式到 `localStorage`（并在 `beforeunload` 退出前同步落盘）；
  - 新增轻量化每文件阅读/编辑位置记忆（LRU 上限 200 条，仅占约 10 KB 本地缓存，零新增依赖）：
    - **纯文本 / 代码 / Markdown**：精准恢复滚动像素位置与光标所在行、列（Markdown 预览/分屏同时记忆预览区滚动位置）；
    - **PDF**：精准恢复上次翻到的页码、缩放比例与页内滚动偏移；
    - **Word（`.docx`）**：精准恢复滚动阅读位置与缩放比例；
    - **PPT（`.pptx`）**：精准恢复上次停留的幻灯片页码与缩放比例；
    - **矢量画板（`.npdraw`）**：精准恢复无限画布的平移与缩放视角；
  - 切换标签页、重开已关闭文件或彻底关闭重启软件均可直接回到原位；已删除或移动的磁盘文件自动静默跳过；
  - 通过 Finder「打开方式」启动时，会在恢复历史会话的同时优先聚焦新打开的文件；独立拆出的子窗口不会覆盖主窗口会话。
- **Word / PPT 工具栏精简与搜索结果定位导航**（`src/components/DocxWorkspace.tsx`、`src/components/PptxWorkspace.tsx`）：
  - 移除工具栏冗余提示文字（「Word 无损编辑」「点击文字可直接改」「PPT 无损编辑」），界面更清爽；
  - Word / PPT 页内搜索新增 **上一个（`↑` / `Shift+Enter`）**、**下一个（`↓` / `Enter`）**、`当前/总数` 计数，当前命中项以橙色高亮并自动平滑滚动居中定位（PPT 跨页自动切换到对应幻灯片）。
- **Word 等比例缩放修复 + Word / PPT / PDF 支持 `Ctrl/⌘ + 滚轮` 缩放**（`src/components/DocxWorkspace.tsx`、`src/components/PptxWorkspace.tsx`、`src/components/PdfWorkspace.tsx`）：
  - 修复 Word 缩放时纸张宽度与带字号文字未同步横纵等比放大的问题：现在纸张宽度、正文/带显式字号片段、各级标题、表格内边距均随缩放比例（`50% ~ 250%`）横纵等比缩放，超出视口支持横向平滑滚动；
  - Word / PPT / PDF 全部新增 **`Ctrl / Cmd + 鼠标滚轮`**（及 Mac 触控板双指捏合）实时等比缩放。
- **工作区联动与系统关联**（`src/App.tsx`、`src-tauri/tauri.conf.json`）：
  - 标签栏实时同步 Word / PPT 未保存状态红/蓝点；顶部保存按钮与 `⌘/Ctrl + S` 快捷键直接触发当前 Word / PPT 无损保存；
  - `.docx` / `.pptx` 系统文件关联角色由 `Viewer` 升级为 `Editor`。

### 单元测试
- 扩展 `office_ops::tests::test_read_minimal_docx_and_pptx`：增加 DOCX 原地改字 + `<w:b/>` 原样式保留 + 二进制媒体条目无损保留校验，以及 PPTX 改标题 + 改多行演讲者备注 + 幻灯片顺序交换回读校验。

---

## [1.0.0] - 2026-12-24（已发布至 GitHub Release）

### 初始开源正式版
- 跨平台 Tauri v2 + Rust 轻量架构（macOS Apple Silicon/Intel、Windows x64/ARM64 安装版与绿色免安装单文件版、麒麟 OS / Linux x86_64 & ARM64 `.deb` / `.rpm`）；
- 纯文本多编码自动检测与转换（`UTF-8` / `UTF-8 BOM` / `GB18030` / `GBK` / `UTF-16`）、持久化草稿箱；
- 本地文件夹 Markdown 文档库 + 基于 CodeMirror 6 的所见即所得实时渲染、四视图切换、贴图自动落盘 `.assets/` 与灯箱放大、免费导出 HTML / PDF；
- 代码阅读（20+ 语言高亮、定义跳转、引用查找、变量类型检查、Rust 全局正则/模糊搜索）与内置 Vim 模式；
- PDF 阅读与 L1–L3 直接改字、批注、涂黑脱敏、旋转/删页/合并；
- Word（`.docx`）与 PPT（`.pptx`）纯 Rust 离线只读查看；
- 无限矢量画板（`.npdraw`）与局域网手机微信扫码无线手写 + 视口缩放遥控（含 Windows 一键热点）；
- 内置可选的 GitHub Releases 新版本检测与弹窗自选更新机制；
- 8 国语言界面、明暗主题、多字体支持（含微软雅黑）与中英文开源文档 + 实拍图。
