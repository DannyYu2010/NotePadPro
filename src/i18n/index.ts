import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

export type LangSetting =
  | "system"
  | "zh-CN"
  | "zh-TW"
  | "en"
  | "ja"
  | "de"
  | "fr"
  | "es"
  | "ar";
export type ResolvedLang = "zh-CN" | "zh-TW" | "en" | "ja" | "de" | "fr" | "es" | "ar";

export interface Messages {
  langSystem: string;
  langTitle: string;

  appTitle: string;
  toggleSidebar: string;
  newTextBtn: string;
  newTextTooltip: string;
  whiteboardBtn: string;
  whiteboardTooltip: string;
  openFileBtn: string;
  openFolderBtn: string;
  openFolderTooltip: string;
  quickSearchPlaceholder: string;
  formatJsonBtn: string;
  saveBtn: string;
  saveAsBtn: string;
  splitBtn: string;
  splitTooltip: string;
  newWindowBtn: string;
  newWindowTooltip: string;
  outlineTooltip: string;
  fontTooltip: string;
  fontPanelTitle: string;
  fontEditorLabel: string;
  fontProseLabel: string;
  fontCustomPlaceholder: string;
  fontSizeLabel: string;
  lineHeightLabel: string;
  fontResetBtn: string;
  themeTooltip: string;

  modeVault: string;
  modeCode: string;
  modeScratch: string;
  vaultEmptyTitle: string;
  vaultEmptyDesc: string;
  pickVaultBtn: string;
  pickOtherVault: string;
  removeVaultTip: string;
  filterTreePlaceholder: string;
  newNoteTip: string;
  newFolderTip: string;
  refreshTip: string;
  renameTip: string;
  deleteTip: string;
  inputNoteTitle: string;
  inputFileName: string;
  inputFolderName: string;
  vaultNoNotes: string;
  createFirstNote: string;
  codeEmptyTitle: string;
  codeEmptyDesc: string;
  openCodeDirBtn: string;
  filterFilePlaceholder: string;
  scratchHeader: string;
  newPlainText: string;
  scratchEmptyDesc: string;
  createFirstPlainText: string;
  blankDraftPreview: string;
  archiveToVault: string;
  deleteDraftTip: string;

  welcomeTitle: string;
  welcomeDesc: string;
  welcomeNewText: string;
  welcomeNewBoard: string;
  welcomePickVault: string;
  welcomeOpenFolder: string;
  welcomeOpenFile: string;
  binaryWarningTitle: string;
  binaryWarningDesc: string;
  splitPaneLabel: string;

  ctxCloseCurrent: string;
  ctxCloseOthers: string;
  ctxCloseLeft: string;
  ctxCloseRight: string;
  ctxCloseAll: string;
  ctxOpenInSplit: string;
  ctxRevealInFolder: string;
  ctxCopyPath: string;

  edUndo: string;
  edRedo: string;
  edCut: string;
  edCopy: string;
  edPaste: string;
  edSelectAll: string;
  edFindReplace: string;
  cmFind: string;
  cmReplace: string;
  cmNext: string;
  cmPrev: string;
  cmAll: string;
  cmMatchCase: string;
  cmRegexp: string;
  cmByWord: string;
  cmReplaceAll: string;
  cmClose: string;

  statusVault: string;
  statusCode: string;
  statusScratch: string;
  statusReady: string;
  statusChars: string;
  statusFormatTitle: string;
  statusEncodingConvertTitle: string;
  statusEncodingReloadTitle: string;
  statusReloadWith: string;
  statusLineEndingTip: string;
  statusCoreLabel: string;
  fmtPlainText: string;
  fmtMarkdown: string;
  fmtJson: string;
  fmtJavascript: string;
  fmtTypescript: string;
  fmtPython: string;
  fmtRust: string;
  fmtCpp: string;
  fmtHtml: string;
  fmtCss: string;
  fmtXml: string;
  fmtYaml: string;
  fmtSql: string;

  mdDocLabel: string;
  mdPreview: string;
  mdSplit: string;
  mdSource: string;

  outlineTitle: string;
  outlineEmpty: string;
  searchFilesPlaceholder: string;
  searchContentPlaceholder: string;
  searchTabFiles: string;
  searchTabContent: string;
  searchRegexTip: string;
  searchPickRootFirst: string;
  searchNoFiles: string;
  searchSearching: string;
  searchNoHits: string;
  searchTypeToStart: string;
  searchLinePrefix: string;

  dropTitle: string;
  dropDesc: string;

  pdfLoading: string;
  pdfPrevPage: string;
  pdfNextPage: string;
  pdfRead: string;
  pdfDirectEdit: string;
  pdfTabletPen: string;
  pdfRedact: string;
  pdfRotate: string;
  pdfMerge: string;
  pdfDeletePage: string;
  pdfSaving: string;
  pdfSaveEdits: string;
  pdfEditHint: string;
  pdfInsertText: string;
  pdfInsertTextHint: string;
  pdfClickToType: string;
  pdfFontSmaller: string;
  pdfFontLarger: string;
  pdfBold: string;
  pdfSerif: string;
  pdfSans: string;
  pdfTextColor: string;
  pdfFountain: string;
  pdfHighlighter: string;
  pdfArrow: string;
  pdfRect: string;
  pdfEraser: string;
  pdfHoldSnap: string;
  pdfHoldSnapTip: string;
  pdfUndoStroke: string;
  pdfZoomIn: string;
  pdfZoomOut: string;

  wbSelect: string;
  wbPan: string;
  wbFountain: string;
  wbPen: string;
  wbHighlighter: string;
  wbLine: string;
  wbArrow: string;
  wbRect: string;
  wbEllipse: string;
  wbEraserPartial: string;
  wbEraserStroke: string;
  wbSize: string;
  wbHoldSnap: string;
  wbPaperDots: string;
  wbPaperGrid: string;
  wbPaperBlank: string;
  wbUndo: string;
  wbRedo: string;
  wbClear: string;
  wbDeleteSelected: string;
  wbCopyPng: string;
  wbExportPng: string;
  wbExportSvg: string;
  wbZoomReset100: string;
  wbResetView: string;
  wbHint: string;
  wbUntitledPrefix: string;

  untitledPrefix: string;
  toastSaved: string;
  toastSavedAs: string;
  toastSaveFailed: string;
  toastPathCopied: string;
  toastPdfSaved: string;
  toastPdfSavedAs: string;
  toastPdfSaveFailed: string;
  toastShapeSnapped: string;
  toastCopiedPng: string;
  toastExportedPng: string;
  toastExportedSvg: string;
  confirmDeletePage: string;
  confirmCloseDirty: string;
}

const zhCN: Messages = {
  langSystem: "跟随系统",
  langTitle: "界面语言",

  appTitle: "NotePadPro",
  toggleSidebar: "显示 / 隐藏侧边栏",
  newTextBtn: "新建",
  newTextTooltip: "新建空白普通文本文档 (⌘N)",
  whiteboardBtn: "画板",
  whiteboardTooltip: "新建无限矢量平板画板",
  openFileBtn: "打开文件",
  openFolderBtn: "打开目录",
  openFolderTooltip: "打开本地目录浏览完整文件树",
  quickSearchPlaceholder: "搜索笔记、代码或全文...",
  formatJsonBtn: "美化排版 (JSON)",
  saveBtn: "保存 (⌘S)",
  saveAsBtn: "另存为",
  splitBtn: "分屏",
  splitTooltip: "开启 / 关闭左右分屏 (⌘\\)",
  newWindowBtn: "新窗口",
  newWindowTooltip: "拆出独立轻量化窗口",
  outlineTooltip: "显示 / 隐藏右侧大纲",
  fontTooltip: "字体与排版设置",
  fontPanelTitle: "字体与排版",
  fontEditorLabel: "编辑区字体（代码 / 纯文本）",
  fontProseLabel: "笔记阅读字体（Markdown）",
  fontCustomPlaceholder: "输入本机任意字体名（如 Maple Mono）...",
  fontSizeLabel: "字号",
  lineHeightLabel: "行高",
  fontResetBtn: "恢复默认",
  themeTooltip: "切换明暗主题",

  modeVault: "文档库",
  modeCode: "目录",
  modeScratch: "草稿",
  vaultEmptyTitle: "选定本地目录作为文档库",
  vaultEmptyDesc: "选择文件夹以管理本地 Markdown 与 PDF",
  pickVaultBtn: "选择本地文档目录...",
  pickOtherVault: "+ 选择其他本地目录...",
  removeVaultTip: "从列表移除（不删除本地文件）",
  filterTreePlaceholder: "过滤当前目录树...",
  newNoteTip: "新建笔记",
  newFolderTip: "新建子目录",
  refreshTip: "刷新目录",
  renameTip: "重命名",
  deleteTip: "删除",
  inputNoteTitle: "输入笔记标题...",
  inputFileName: "输入文件名...",
  inputFolderName: "输入子目录名称...",
  vaultNoNotes: "当前目录还没有笔记",
  createFirstNote: "+ 创建第一篇笔记",
  codeEmptyTitle: "打开目录浏览全部文件",
  codeEmptyDesc: "打开文件夹浏览全部文件",
  openCodeDirBtn: "打开本地目录...",
  filterFilePlaceholder: "过滤文件名...",
  scratchHeader: "临时纯文本草稿",
  newPlainText: "新建文本",
  scratchEmptyDesc: "点击顶部「+」新建纯文本草稿",
  createFirstPlainText: "+ 新建空白文本文档",
  blankDraftPreview: "（空白文本）",
  archiveToVault: "归档到文档库",
  deleteDraftTip: "删除草稿",

  welcomeTitle: "欢迎使用 NotePadPro",
  welcomeDesc: "拖入文件即可打开",
  welcomeNewText: "新建纯文本",
  welcomeNewBoard: "新建矢量画板",
  welcomePickVault: "选定文档库",
  welcomeOpenFolder: "打开本地目录",
  welcomeOpenFile: "打开文件 / PDF",
  binaryWarningTitle: "检测到二进制文件",
  binaryWarningDesc: "当前文本模式已保护只读，防止损坏原始二进制数据。",
  splitPaneLabel: "分屏视图",

  ctxCloseCurrent: "关闭当前标签",
  ctxCloseOthers: "关闭其他标签",
  ctxCloseLeft: "关闭左侧标签",
  ctxCloseRight: "关闭右侧标签",
  ctxCloseAll: "关闭全部标签",
  ctxOpenInSplit: "在右侧分屏打开",
  ctxRevealInFolder: "打开文件所在目录",
  ctxCopyPath: "复制文件路径",

  edUndo: "撤销",
  edRedo: "重做",
  edCut: "剪切",
  edCopy: "复制",
  edPaste: "粘贴",
  edSelectAll: "全选",
  edFindReplace: "查找与替换",
  cmFind: "查找",
  cmReplace: "替换",
  cmNext: "下一个",
  cmPrev: "上一个",
  cmAll: "全部",
  cmMatchCase: "区分大小写",
  cmRegexp: "正则 (RegExp)",
  cmByWord: "全词匹配",
  cmReplaceAll: "全部替换",
  cmClose: "关闭",

  statusVault: "本地文档库",
  statusCode: "目录浏览",
  statusScratch: "随手草稿",
  statusReady: "就绪",
  statusChars: "字符",
  statusFormatTitle: "切换编辑格式 / 语法模式",
  statusEncodingConvertTitle: "转换为以下编码保存",
  statusEncodingReloadTitle: "按指定编码重新读取",
  statusReloadWith: "重新读取",
  statusLineEndingTip: "点击切换换行符 (LF / CRLF)",
  statusCoreLabel: "极速内核 (Rust)",
  fmtPlainText: "纯文本 (TXT)",
  fmtMarkdown: "Markdown",
  fmtJson: "JSON",
  fmtJavascript: "JavaScript",
  fmtTypescript: "TypeScript",
  fmtPython: "Python",
  fmtRust: "Rust",
  fmtCpp: "C / C++",
  fmtHtml: "HTML",
  fmtCss: "CSS",
  fmtXml: "XML",
  fmtYaml: "YAML",
  fmtSql: "SQL",

  mdDocLabel: "标记文档 (Markdown)",
  mdPreview: "纯阅读预览",
  mdSplit: "分屏对照预览",
  mdSource: "仅源码编辑",

  outlineTitle: "文档大纲",
  outlineEmpty: "暂无标题或代码符号",
  searchFilesPlaceholder: "快速跳转文件...",
  searchContentPlaceholder: "全局全文检索（支持正则）...",
  searchTabFiles: "搜文件",
  searchTabContent: "全文搜",
  searchRegexTip: "启用正则表达式",
  searchPickRootFirst: "请先打开一个目录或文档库",
  searchNoFiles: "未找到匹配文件",
  searchSearching: "检索中...",
  searchNoHits: "无匹配结果",
  searchTypeToStart: "输入关键词开始检索",
  searchLinePrefix: "第",

  dropTitle: "松开即可打开",
  dropDesc: "支持文本、代码、标记文档 (Markdown)、便携文档 (PDF) 及目录",

  pdfLoading: "正在加载页面...",
  pdfPrevPage: "上一页",
  pdfNextPage: "下一页",
  pdfRead: "阅读模式",
  pdfDirectEdit: "直接点击文字修改",
  pdfTabletPen: "平板手绘批注",
  pdfRedact: "框选涂黑脱敏",
  pdfRotate: "顺时针旋转 90°",
  pdfMerge: "合并其他便携文档 (PDF)",
  pdfDeletePage: "删除当前页",
  pdfSaving: "保存中...",
  pdfSaveEdits: "保存修改",
  pdfEditHint: "点击任意文字直接修改",
  pdfInsertText: "空白处插字",
  pdfInsertTextHint: "点击页面空白处放置文字",
  pdfClickToType: "点击输入文字",
  pdfFontSmaller: "缩小字号",
  pdfFontLarger: "增大字号",
  pdfBold: "加粗",
  pdfSerif: "切换宋体 / 黑体",
  pdfSans: "黑体",
  pdfTextColor: "文字颜色",
  pdfFountain: "压感钢笔",
  pdfHighlighter: "半透明荧光笔",
  pdfArrow: "箭头标注",
  pdfRect: "方框标注",
  pdfEraser: "整笔橡皮擦",
  pdfHoldSnap: "停顿 0.35 秒自动成形",
  pdfHoldSnapTip: "画直线/圆/方框停顿 0.35 秒自动吸附拉直",
  pdfUndoStroke: "撤销上一笔",
  pdfZoomIn: "放大",
  pdfZoomOut: "缩小",

  wbSelect: "选择 / 移动 / 拉伸图形",
  wbPan: "拖动画布（支持 Ctrl / Shift / 空格+左键向四方扩张）",
  wbFountain: "压感钢笔（模拟平板粗细变化）",
  wbPen: "均匀矢量细笔",
  wbHighlighter: "半透明荧光笔",
  wbLine: "直线",
  wbArrow: "箭头",
  wbRect: "矩形方框",
  wbEllipse: "圆形 / 椭圆",
  wbEraserPartial: "局部橡皮擦（切段精准擦除）",
  wbEraserStroke: "整笔橡皮擦（划过整根擦除）",
  wbSize: "笔触 / 橡皮粗细",
  wbHoldSnap: "停顿 0.35 秒自动成形开关",
  wbPaperDots: "画纸背景：点阵纸",
  wbPaperGrid: "画纸背景：方格纸",
  wbPaperBlank: "画纸背景：纯白纸",
  wbUndo: "撤销 (⌘Z)",
  wbRedo: "重做 (⌘⇧Z)",
  wbClear: "清空画布",
  wbDeleteSelected: "删除选中图形",
  wbCopyPng: "复制图像到剪贴板",
  wbExportPng: "导出高清图 (PNG)",
  wbExportSvg: "导出纯矢量图 (SVG)",
  wbZoomReset100: "当前缩放比例（点击重置为 100%）",
  wbResetView: "居中适应全部图形",
  wbHint: "滚轮缩放 · 按住 Ctrl / Shift / 空格 + 左键向四方无限扩张画布",
  wbUntitledPrefix: "画板",

  untitledPrefix: "无标题",
  toastSaved: "已保存",
  toastSavedAs: "已另存为",
  toastSaveFailed: "保存失败",
  toastPathCopied: "已复制路径",
  toastPdfSaved: "便携文档 (PDF) 修改已安全保存",
  toastPdfSavedAs: "已安全另存便携文档 (PDF)",
  toastPdfSaveFailed: "保存失败（原文件已受保护未受损）",
  toastShapeSnapped: "已自动吸附成形",
  toastCopiedPng: "已复制图像到剪贴板",
  toastExportedPng: "已导出高清图 (PNG)",
  toastExportedSvg: "已导出矢量图 (SVG)",
  confirmDeletePage: "确定永久删除当前这一页吗？",
  confirmCloseDirty: "有未保存修改，确定关闭吗？",
};

const zhTW: Messages = {
  ...zhCN,
  langSystem: "跟隨系統",
  langTitle: "介面語言",
  toggleSidebar: "顯示 / 隱藏側邊欄",
  newTextBtn: "新增",
  newTextTooltip: "新增空白純文字文件 (⌘N)",
  whiteboardBtn: "畫板",
  whiteboardTooltip: "新增無限向量平板畫板",
  openFileBtn: "開啟檔案",
  openFolderBtn: "開啟目錄",
  openFolderTooltip: "開啟本機目錄瀏覽完整檔案樹",
  quickSearchPlaceholder: "搜尋筆記、程式碼或全文...",
  saveBtn: "儲存 (⌘S)",
  saveAsBtn: "另存新檔",
  splitBtn: "分割",
  splitTooltip: "開啟 / 關閉左右分割",
  newWindowBtn: "新視窗",
  newWindowTooltip: "拆出獨立輕量化視窗",
  outlineTooltip: "顯示 / 隱藏右側大綱",
  themeTooltip: "切換明暗主題",
  modeVault: "文件庫",
  modeCode: "目錄",
  modeScratch: "草稿",
  ctxCloseCurrent: "關閉目前分頁",
  ctxCloseOthers: "關閉其他分頁",
  ctxCloseLeft: "關閉左側分頁",
  ctxCloseRight: "關閉右側分頁",
  ctxCloseAll: "關閉全部分頁",
  ctxOpenInSplit: "在右側分割開啟",
  ctxRevealInFolder: "開啟檔案所在目錄",
  ctxCopyPath: "複製檔案路徑",
  edUndo: "復原",
  edRedo: "重做",
  edCut: "剪下",
  edCopy: "複製",
  edPaste: "貼上",
  edSelectAll: "全選",
  edFindReplace: "尋找與取代",
  statusVault: "本機文件庫",
  statusCode: "目錄瀏覽",
  statusScratch: "隨手草稿",
  statusReady: "就緒",
  statusChars: "字元",
  statusCoreLabel: "極速核心 (Rust)",
  wbUntitledPrefix: "畫板",
  untitledPrefix: "未命名",
};

const enUS: Messages = {
  langSystem: "Follow System",
  langTitle: "Language",

  appTitle: "NotePadPro",
  toggleSidebar: "Toggle Sidebar",
  newTextBtn: "New",
  newTextTooltip: "New Plain Text (⌘N)",
  whiteboardBtn: "Canvas",
  whiteboardTooltip: "New Infinite Vector Canvas",
  openFileBtn: "Open File",
  openFolderBtn: "Open Folder",
  openFolderTooltip: "Open Local Folder Tree",
  quickSearchPlaceholder: "Search files or text...",
  formatJsonBtn: "Format JSON",
  saveBtn: "Save (⌘S)",
  saveAsBtn: "Save As",
  splitBtn: "Split",
  splitTooltip: "Toggle Split View",
  newWindowBtn: "Window",
  newWindowTooltip: "New Lightweight Window",
  outlineTooltip: "Toggle Outline",
  fontTooltip: "Font & Typography",
  fontPanelTitle: "Font & Typography",
  fontEditorLabel: "Editor Font (Code / Plain Text)",
  fontProseLabel: "Reading Font (Markdown)",
  fontCustomPlaceholder: "Custom system font name (e.g. Maple Mono)...",
  fontSizeLabel: "Size",
  lineHeightLabel: "Line Height",
  fontResetBtn: "Reset",
  themeTooltip: "Toggle Theme",

  modeVault: "Vault",
  modeCode: "Folder",
  modeScratch: "Drafts",
  vaultEmptyTitle: "Select Local Folder as Vault",
  vaultEmptyDesc: "Point to any folder to browse hierarchical Markdown notes and PDFs.",
  pickVaultBtn: "Choose Folder...",
  pickOtherVault: "+ Add Local Folder...",
  removeVaultTip: "Remove from list",
  filterTreePlaceholder: "Filter tree...",
  newNoteTip: "New Note",
  newFolderTip: "New Subfolder",
  refreshTip: "Refresh",
  renameTip: "Rename",
  deleteTip: "Delete",
  inputNoteTitle: "Note title...",
  inputFileName: "File name...",
  inputFolderName: "Folder name...",
  vaultNoNotes: "No notes yet",
  createFirstNote: "+ Create first note",
  codeEmptyTitle: "Open Folder Explorer",
  codeEmptyDesc: "Open any directory tree and click any file to view or edit.",
  openCodeDirBtn: "Open Folder...",
  filterFilePlaceholder: "Filter files...",
  scratchHeader: "Plain Text Drafts",
  newPlainText: "New Text",
  scratchEmptyDesc: "Click '+' above to create plain text drafts anytime.",
  createFirstPlainText: "+ New Plain Text",
  blankDraftPreview: "(Empty)",
  archiveToVault: "Move to Vault",
  deleteDraftTip: "Delete",

  welcomeTitle: "Welcome to NotePadPro",
  welcomeDesc: "Drop files or PDFs here, or pick an action below.",
  welcomeNewText: "New Plain Text",
  welcomeNewBoard: "New Vector Canvas",
  welcomePickVault: "Select Vault",
  welcomeOpenFolder: "Open Folder",
  welcomeOpenFile: "Open File / PDF",
  binaryWarningTitle: "Binary file detected",
  binaryWarningDesc: "Read-only protection active.",
  splitPaneLabel: "Split View",

  ctxCloseCurrent: "Close Tab",
  ctxCloseOthers: "Close Others",
  ctxCloseLeft: "Close Left",
  ctxCloseRight: "Close Right",
  ctxCloseAll: "Close All",
  ctxOpenInSplit: "Open in Split",
  ctxRevealInFolder: "Reveal in Folder",
  ctxCopyPath: "Copy Path",

  edUndo: "Undo",
  edRedo: "Redo",
  edCut: "Cut",
  edCopy: "Copy",
  edPaste: "Paste",
  edSelectAll: "Select All",
  edFindReplace: "Find & Replace",
  cmFind: "Find",
  cmReplace: "Replace",
  cmNext: "Next",
  cmPrev: "Previous",
  cmAll: "All",
  cmMatchCase: "Match case",
  cmRegexp: "Regexp",
  cmByWord: "Whole word",
  cmReplaceAll: "Replace all",
  cmClose: "Close",

  statusVault: "Vault",
  statusCode: "Folder",
  statusScratch: "Drafts",
  statusReady: "Ready",
  statusChars: "chars",
  statusFormatTitle: "Switch Syntax / Mode",
  statusEncodingConvertTitle: "Save Encoding",
  statusEncodingReloadTitle: "Reopen with Encoding",
  statusReloadWith: "Reopen",
  statusLineEndingTip: "Toggle Line Ending (LF / CRLF)",
  statusCoreLabel: "Rust Core",
  fmtPlainText: "Plain Text (TXT)",
  fmtMarkdown: "Markdown (MD)",
  fmtJson: "JSON",
  fmtJavascript: "JavaScript",
  fmtTypescript: "TypeScript",
  fmtPython: "Python",
  fmtRust: "Rust",
  fmtCpp: "C / C++",
  fmtHtml: "HTML",
  fmtCss: "CSS",
  fmtXml: "XML",
  fmtYaml: "YAML",
  fmtSql: "SQL",

  mdDocLabel: "Markdown",
  mdPreview: "Read Preview",
  mdSplit: "Split Preview",
  mdSource: "Source Only",

  outlineTitle: "Outline",
  outlineEmpty: "No headings or symbols",
  searchFilesPlaceholder: "Quick open file...",
  searchContentPlaceholder: "Search across folder...",
  searchTabFiles: "Files",
  searchTabContent: "Content",
  searchRegexTip: "Regex",
  searchPickRootFirst: "Open a folder or vault first",
  searchNoFiles: "No matching files",
  searchSearching: "Searching...",
  searchNoHits: "No matches",
  searchTypeToStart: "Type to search",
  searchLinePrefix: "Line",

  dropTitle: "Drop to Open",
  dropDesc: "Text, code, Markdown, PDF, or folders",

  pdfLoading: "Loading page...",
  pdfPrevPage: "Previous Page",
  pdfNextPage: "Next Page",
  pdfRead: "Read Mode",
  pdfDirectEdit: "Click Text to Edit",
  pdfTabletPen: "Smooth Ink Annotate",
  pdfRedact: "Redact Box",
  pdfRotate: "Rotate 90°",
  pdfMerge: "Merge PDFs",
  pdfDeletePage: "Delete Page",
  pdfSaving: "Saving...",
  pdfSaveEdits: "Save Edits",
  pdfEditHint: "Click any text to edit inline",
  pdfInsertText: "Add Text",
  pdfInsertTextHint: "Click page to place text",
  pdfClickToType: "Type here",
  pdfFontSmaller: "Decrease Font Size",
  pdfFontLarger: "Increase Font Size",
  pdfBold: "Bold",
  pdfSerif: "Toggle Serif / Sans",
  pdfSans: "Sans",
  pdfTextColor: "Text Color",
  pdfFountain: "Pressure Pen",
  pdfHighlighter: "Highlighter",
  pdfArrow: "Arrow",
  pdfRect: "Box",
  pdfEraser: "Stroke Eraser",
  pdfHoldSnap: "Hold-to-Snap (0.35s)",
  pdfHoldSnapTip: "Hold 0.35s to snap shapes",
  pdfUndoStroke: "Undo Stroke",
  pdfZoomIn: "Zoom In",
  pdfZoomOut: "Zoom Out",

  wbSelect: "Select / Move / Resize",
  wbPan: "Pan Canvas (Ctrl / Shift / Space + Drag)",
  wbFountain: "Pressure Fountain Pen",
  wbPen: "Uniform Vector Pen",
  wbHighlighter: "Translucent Highlighter",
  wbLine: "Straight Line",
  wbArrow: "Arrow",
  wbRect: "Rectangle",
  wbEllipse: "Circle / Ellipse",
  wbEraserPartial: "Precision Partial Eraser",
  wbEraserStroke: "Whole-Stroke Eraser",
  wbSize: "Brush / Eraser Size",
  wbHoldSnap: "Toggle Hold-to-Snap",
  wbPaperDots: "Background: Dots",
  wbPaperGrid: "Background: Grid",
  wbPaperBlank: "Background: Blank",
  wbUndo: "Undo (⌘Z)",
  wbRedo: "Redo (⌘⇧Z)",
  wbClear: "Clear Canvas",
  wbDeleteSelected: "Delete Selected",
  wbCopyPng: "Copy PNG to Clipboard",
  wbExportPng: "Export PNG",
  wbExportSvg: "Export Vector SVG",
  wbZoomReset100: "Zoom Level (Click to Reset 100%)",
  wbResetView: "Center & Fit All",
  wbHint: "Scroll to zoom · Hold Ctrl / Shift / Space + Drag to expand infinitely",
  wbUntitledPrefix: "Canvas",

  untitledPrefix: "Untitled",
  toastSaved: "Saved",
  toastSavedAs: "Saved as",
  toastSaveFailed: "Save failed",
  toastPathCopied: "Path copied",
  toastPdfSaved: "PDF saved safely",
  toastPdfSavedAs: "Saved PDF as",
  toastPdfSaveFailed: "Save failed (original preserved)",
  toastShapeSnapped: "Shape snapped",
  toastCopiedPng: "Copied PNG",
  toastExportedPng: "Exported PNG",
  toastExportedSvg: "Exported SVG",
  confirmDeletePage: "Delete this page permanently?",
  confirmCloseDirty: "has unsaved changes. Close?",
};

const jaJP: Messages = {
  ...enUS,
  langSystem: "システムに従う",
  langTitle: "表示言語",
  toggleSidebar: "サイドバー切替",
  newTextBtn: "新規",
  newTextTooltip: "新規テキスト (⌘N)",
  whiteboardBtn: "ボード",
  whiteboardTooltip: "無限ベクター描画ボード",
  openFileBtn: "ファイルを開く",
  openFolderBtn: "フォルダを開く",
  openFolderTooltip: "フォルダツリーを開く",
  quickSearchPlaceholder: "ファイルや全文を検索...",
  formatJsonBtn: "整形 (JSON)",
  saveBtn: "保存 (⌘S)",
  saveAsBtn: "名前を付けて保存",
  splitBtn: "分割",
  splitTooltip: "左右分割を切替",
  newWindowBtn: "新ウィンドウ",
  newWindowTooltip: "独立軽量ウィンドウを開く",
  outlineTooltip: "アウトライン表示",
  themeTooltip: "ライト / ダーク切替",
  modeVault: "ドキュメント",
  modeCode: "フォルダ",
  modeScratch: "下書き",
  ctxCloseCurrent: "現在のタブを閉じる",
  ctxCloseOthers: "他のタブを閉じる",
  ctxCloseLeft: "左側のタブを閉じる",
  ctxCloseRight: "右側のタブを閉じる",
  ctxCloseAll: "すべてのタブを閉じる",
  ctxOpenInSplit: "右側で分割して開く",
  ctxRevealInFolder: "フォルダで表示",
  ctxCopyPath: "パスをコピー",
  edUndo: "元に戻す",
  edRedo: "やり直す",
  edCut: "切り取り",
  edCopy: "コピー",
  edPaste: "貼り付け",
  edSelectAll: "すべて選択",
  edFindReplace: "検索と置換",
  statusVault: "ドキュメント",
  statusCode: "フォルダ",
  statusScratch: "下書き",
  statusReady: "準備完了",
  statusChars: "文字",
  statusCoreLabel: "高速コア (Rust)",
  pdfRead: "閲覧",
  pdfDirectEdit: "直接文字編集",
  pdfTabletPen: "手書き注釈",
  pdfRedact: "墨消し",
  pdfRotate: "90°回転",
  pdfMerge: "PDF結合",
  pdfDeletePage: "ページ削除",
  pdfSaveEdits: "変更を保存",
  pdfZoomIn: "拡大",
  pdfZoomOut: "縮小",
  wbSelect: "選択・拡大縮小",
  wbPan: "キャンバス移動 (Ctrl / Shift + ドラッグ)",
  wbFountain: "筆圧ペン",
  wbPen: "均一ペン",
  wbHighlighter: "蛍光ペン",
  wbEraserPartial: "部分消しゴム",
  wbEraserStroke: "ストローク消し",
  wbUndo: "元に戻す",
  wbRedo: "やり直す",
  wbClear: "クリア",
  wbCopyPng: "画像をコピー",
  wbExportPng: "画像書出 (PNG)",
  wbExportSvg: "ベクター書出 (SVG)",
  wbZoomReset100: "ズーム（クリックで100%）",
  wbResetView: "全体を表示",
  wbUntitledPrefix: "ボード",
  untitledPrefix: "無題",
};

const deDE: Messages = {
  ...enUS,
  langSystem: "Systemsprache",
  langTitle: "Sprache",
  toggleSidebar: "Seitenleiste umschalten",
  newTextBtn: "Neu",
  newTextTooltip: "Neues Textdokument (⌘N)",
  whiteboardBtn: "Zeichenfläche",
  whiteboardTooltip: "Neue unendliche Vektor-Zeichenfläche",
  openFileBtn: "Datei öffnen",
  openFolderBtn: "Ordner öffnen",
  openFolderTooltip: "Lokalen Ordnerbaum öffnen",
  quickSearchPlaceholder: "Dateien oder Text suchen...",
  formatJsonBtn: "Formatieren (JSON)",
  saveBtn: "Speichern (⌘S)",
  saveAsBtn: "Speichern unter",
  splitBtn: "Teilen",
  splitTooltip: "Geteilte Ansicht umschalten",
  newWindowBtn: "Neues Fenster",
  newWindowTooltip: "Neues leichtes Fenster öffnen",
  outlineTooltip: "Gliederung umschalten",
  themeTooltip: "Design umschalten",
  modeVault: "Notizen",
  modeCode: "Ordner",
  modeScratch: "Entwürfe",
  vaultEmptyTitle: "Lokalen Ordner als Bibliothek wählen",
  vaultEmptyDesc: "Wählen Sie einen Ordner für Markdown-Notizen und PDF-Dokumente.",
  pickVaultBtn: "Ordner auswählen...",
  openCodeDirBtn: "Ordner öffnen...",
  welcomeTitle: "Willkommen bei NotePadPro",
  welcomeDesc: "Dateien oder PDFs hierher ziehen oder Aktion wählen.",
  welcomeNewText: "Neuer Text",
  welcomeNewBoard: "Neue Zeichenfläche",
  welcomePickVault: "Bibliothek wählen",
  welcomeOpenFolder: "Ordner öffnen",
  welcomeOpenFile: "Datei / PDF öffnen",
  ctxCloseCurrent: "Tab schließen",
  ctxCloseOthers: "Andere schließen",
  ctxCloseLeft: "Links schließen",
  ctxCloseRight: "Rechts schließen",
  ctxCloseAll: "Alle schließen",
  ctxOpenInSplit: "Geteilt öffnen",
  ctxRevealInFolder: "Im Ordner anzeigen",
  ctxCopyPath: "Pfad kopieren",
  edUndo: "Rückgängig",
  edRedo: "Wiederholen",
  edCut: "Ausschneiden",
  edCopy: "Kopieren",
  edPaste: "Einfügen",
  edSelectAll: "Alles auswählen",
  edFindReplace: "Suchen & Ersetzen",
  cmFind: "Suchen",
  cmReplace: "Ersetzen",
  cmNext: "Weiter",
  cmPrev: "Zurück",
  cmAll: "Alle",
  cmMatchCase: "Groß-/Kleinschreibung",
  cmReplaceAll: "Alle ersetzen",
  cmClose: "Schließen",
  statusVault: "Bibliothek",
  statusCode: "Ordner",
  statusScratch: "Entwürfe",
  statusReady: "Bereit",
  statusChars: "Zeichen",
  statusCoreLabel: "Schnellkern (Rust)",
  fmtPlainText: "Klartext (TXT)",
  pdfRead: "Lesen",
  pdfDirectEdit: "Text direkt bearbeiten",
  pdfTabletPen: "Zeichenstift",
  pdfRedact: "Schwärzen",
  pdfRotate: "90° drehen",
  pdfMerge: "PDFs zusammenführen",
  pdfDeletePage: "Seite löschen",
  pdfSaveEdits: "Speichern",
  pdfZoomIn: "Vergrößern",
  pdfZoomOut: "Verkleinern",
  wbSelect: "Auswählen / Skalieren",
  wbPan: "Verschieben (Strg / Umschalt + Ziehen)",
  wbFountain: "Druckstift",
  wbPen: "Vektorstift",
  wbHighlighter: "Textmarker",
  wbLine: "Linie",
  wbArrow: "Pfeil",
  wbRect: "Rechteck",
  wbEllipse: "Kreis / Ellipse",
  wbEraserPartial: "Teil-Radierer",
  wbEraserStroke: "Strich-Radierer",
  wbUndo: "Rückgängig",
  wbRedo: "Wiederholen",
  wbClear: "Leeren",
  wbCopyPng: "Bild kopieren",
  wbExportPng: "Exportieren (PNG)",
  wbExportSvg: "Vektor exportieren (SVG)",
  wbZoomReset100: "Zoom (Klick = 100%)",
  wbResetView: "Ansicht zentrieren",
  wbUntitledPrefix: "Skizze",
  untitledPrefix: "Unbenannt",
  toastSaved: "Gespeichert",
  toastPdfSaved: "PDF sicher gespeichert",
};

const frFR: Messages = {
  ...enUS,
  langSystem: "Langue du système",
  langTitle: "Langue",
  toggleSidebar: "Afficher / Masquer le panneau",
  newTextBtn: "Nouveau",
  newTextTooltip: "Nouveau texte brut (⌘N)",
  whiteboardBtn: "Tableau",
  whiteboardTooltip: "Nouveau tableau vectoriel infini",
  openFileBtn: "Ouvrir un fichier",
  openFolderBtn: "Ouvrir un dossier",
  openFolderTooltip: "Ouvrir l'arborescence d'un dossier",
  quickSearchPlaceholder: "Rechercher fichiers ou texte...",
  formatJsonBtn: "Formater (JSON)",
  saveBtn: "Enregistrer (⌘S)",
  saveAsBtn: "Enregistrer sous",
  splitBtn: "Diviser",
  splitTooltip: "Basculer la vue scindée",
  newWindowBtn: "Nouvelle fenêtre",
  newWindowTooltip: "Ouvrir une fenêtre légère",
  outlineTooltip: "Afficher le plan",
  themeTooltip: "Changer de thème",
  modeVault: "Notes",
  modeCode: "Dossier",
  modeScratch: "Brouillons",
  vaultEmptyTitle: "Choisir un dossier local",
  vaultEmptyDesc: "Sélectionnez un dossier pour organiser vos notes Markdown et fichiers PDF.",
  pickVaultBtn: "Choisir un dossier...",
  openCodeDirBtn: "Ouvrir un dossier...",
  welcomeTitle: "Bienvenue dans NotePadPro",
  welcomeDesc: "Glissez des fichiers ou PDF ici, ou choisissez une action.",
  welcomeNewText: "Nouveau texte",
  welcomeNewBoard: "Nouveau tableau",
  welcomePickVault: "Bibliothèque",
  welcomeOpenFolder: "Ouvrir un dossier",
  welcomeOpenFile: "Ouvrir fichier / PDF",
  ctxCloseCurrent: "Fermer l'onglet",
  ctxCloseOthers: "Fermer les autres",
  ctxCloseLeft: "Fermer à gauche",
  ctxCloseRight: "Fermer à droite",
  ctxCloseAll: "Tout fermer",
  ctxOpenInSplit: "Ouvrir en vue scindée",
  ctxRevealInFolder: "Afficher dans le dossier",
  ctxCopyPath: "Copier le chemin",
  edUndo: "Annuler",
  edRedo: "Rétablir",
  edCut: "Couper",
  edCopy: "Copier",
  edPaste: "Coller",
  edSelectAll: "Tout sélectionner",
  edFindReplace: "Rechercher & Remplacer",
  cmFind: "Rechercher",
  cmReplace: "Remplacer",
  cmNext: "Suivant",
  cmPrev: "Précédent",
  cmAll: "Tous",
  cmMatchCase: "Respecter la casse",
  cmReplaceAll: "Tout remplacer",
  cmClose: "Fermer",
  statusVault: "Bibliothèque",
  statusCode: "Dossier",
  statusScratch: "Brouillons",
  statusReady: "Prêt",
  statusChars: "car.",
  statusCoreLabel: "Noyau rapide (Rust)",
  fmtPlainText: "Texte brut (TXT)",
  pdfRead: "Lecture",
  pdfDirectEdit: "Modifier le texte",
  pdfTabletPen: "Stylet",
  pdfRedact: "Biffer",
  pdfRotate: "Pivoter 90°",
  pdfMerge: "Fusionner PDF",
  pdfDeletePage: "Supprimer la page",
  pdfSaveEdits: "Enregistrer",
  pdfZoomIn: "Zoom avant",
  pdfZoomOut: "Zoom arrière",
  wbSelect: "Sélectionner / Redimensionner",
  wbPan: "Déplacer (Ctrl / Maj + Glisser)",
  wbFountain: "Plume sensible",
  wbPen: "Stylo vectoriel",
  wbHighlighter: "Surligneur",
  wbLine: "Ligne",
  wbArrow: "Flèche",
  wbRect: "Rectangle",
  wbEllipse: "Cercle / Ellipse",
  wbEraserPartial: "Gomme partielle",
  wbEraserStroke: "Gomme de trait",
  wbUndo: "Annuler",
  wbRedo: "Rétablir",
  wbClear: "Effacer tout",
  wbCopyPng: "Copier l'image",
  wbExportPng: "Exporter (PNG)",
  wbExportSvg: "Exporter vecteur (SVG)",
  wbZoomReset100: "Zoom (Cliquer = 100%)",
  wbResetView: "Centrer la vue",
  wbUntitledPrefix: "Tableau",
  untitledPrefix: "Sans titre",
  toastSaved: "Enregistré",
  toastPdfSaved: "PDF enregistré en toute sécurité",
};

const esES: Messages = {
  ...enUS,
  langSystem: "Seguir al sistema",
  langTitle: "Idioma",
  toggleSidebar: "Mostrar / Ocultar barra lateral",
  newTextBtn: "Nuevo",
  newTextTooltip: "Nuevo texto sin formato (⌘N)",
  whiteboardBtn: "Pizarra",
  whiteboardTooltip: "Nueva pizarra vectorial infinita",
  openFileBtn: "Abrir archivo",
  openFolderBtn: "Abrir carpeta",
  openFolderTooltip: "Abrir árbol de carpeta local",
  quickSearchPlaceholder: "Buscar archivos o texto...",
  formatJsonBtn: "Formatear (JSON)",
  saveBtn: "Guardar (⌘S)",
  saveAsBtn: "Guardar como",
  splitBtn: "Dividir",
  splitTooltip: "Alternar vista dividida",
  newWindowBtn: "Nueva ventana",
  newWindowTooltip: "Abrir ventana ligera",
  outlineTooltip: "Mostrar esquema",
  themeTooltip: "Cambiar tema",
  modeVault: "Notas",
  modeCode: "Carpeta",
  modeScratch: "Borradores",
  vaultEmptyTitle: "Elegir carpeta local",
  vaultEmptyDesc: "Selecciona una carpeta para organizar tus notas Markdown y archivos PDF.",
  pickVaultBtn: "Elegir carpeta...",
  openCodeDirBtn: "Abrir carpeta...",
  welcomeTitle: "Bienvenido a NotePadPro",
  welcomeDesc: "Arrastra archivos o PDF aquí, o elige una acción.",
  welcomeNewText: "Nuevo texto",
  welcomeNewBoard: "Nueva pizarra",
  welcomePickVault: "Elegir biblioteca",
  welcomeOpenFolder: "Abrir carpeta",
  welcomeOpenFile: "Abrir archivo / PDF",
  ctxCloseCurrent: "Cerrar pestaña",
  ctxCloseOthers: "Cerrar las demás",
  ctxCloseLeft: "Cerrar a la izquierda",
  ctxCloseRight: "Cerrar a la derecha",
  ctxCloseAll: "Cerrar todas",
  ctxOpenInSplit: "Abrir en vista dividida",
  ctxRevealInFolder: "Mostrar en carpeta",
  ctxCopyPath: "Copiar ruta",
  edUndo: "Deshacer",
  edRedo: "Rehacer",
  edCut: "Cortar",
  edCopy: "Copiar",
  edPaste: "Pegar",
  edSelectAll: "Seleccionar todo",
  edFindReplace: "Buscar y reemplazar",
  cmFind: "Buscar",
  cmReplace: "Reemplazar",
  cmNext: "Siguiente",
  cmPrev: "Anterior",
  cmAll: "Todos",
  cmMatchCase: "Coincidir mayúsculas",
  cmReplaceAll: "Reemplazar todo",
  cmClose: "Cerrar",
  statusVault: "Biblioteca",
  statusCode: "Carpeta",
  statusScratch: "Borradores",
  statusReady: "Listo",
  statusChars: "car.",
  statusCoreLabel: "Núcleo rápido (Rust)",
  fmtPlainText: "Texto plano (TXT)",
  pdfRead: "Leer",
  pdfDirectEdit: "Editar texto directamente",
  pdfTabletPen: "Lápiz suave",
  pdfRedact: "Censurar",
  pdfRotate: "Rotar 90°",
  pdfMerge: "Combinar PDF",
  pdfDeletePage: "Eliminar página",
  pdfSaveEdits: "Guardar",
  pdfZoomIn: "Acercar",
  pdfZoomOut: "Alejar",
  wbSelect: "Seleccionar / Redimensionar",
  wbPan: "Mover lienzo (Ctrl / Mayús + Arrastrar)",
  wbFountain: "Pluma con presión",
  wbPen: "Bolígrafo vectorial",
  wbHighlighter: "Resaltador",
  wbLine: "Línea",
  wbArrow: "Flecha",
  wbRect: "Rectángulo",
  wbEllipse: "Círculo / Elipse",
  wbEraserPartial: "Borrador parcial",
  wbEraserStroke: "Borrador de trazo",
  wbUndo: "Deshacer",
  wbRedo: "Rehacer",
  wbClear: "Limpiar",
  wbCopyPng: "Copiar imagen",
  wbExportPng: "Exportar (PNG)",
  wbExportSvg: "Exportar vector (SVG)",
  wbZoomReset100: "Zoom (Clic = 100%)",
  wbResetView: "Centrar vista",
  wbUntitledPrefix: "Pizarra",
  untitledPrefix: "Sin título",
  toastSaved: "Guardado",
  toastPdfSaved: "PDF guardado de forma segura",
};

const arSA: Messages = {
  ...enUS,
  langSystem: "لغة النظام",
  langTitle: "اللغة",
  toggleSidebar: "إظهار / إخفاء الشريط الجانبي",
  newTextBtn: "جديد",
  newTextTooltip: "مستند نصي عادي جديد (⌘N)",
  whiteboardBtn: "لوحة رسم",
  whiteboardTooltip: "لوحة رسم متجهية لا نهائية",
  openFileBtn: "فتح ملف",
  openFolderBtn: "فتح مجلد",
  openFolderTooltip: "فتح شجرة مجلد محلي",
  quickSearchPlaceholder: "بحث في الملفات أو النص...",
  formatJsonBtn: "تنسيق (JSON)",
  saveBtn: "حفظ (⌘S)",
  saveAsBtn: "حفظ باسم",
  splitBtn: "تقسيم",
  splitTooltip: "تبديل العرض المقسم",
  newWindowBtn: "نافذة جديدة",
  newWindowTooltip: "فتح نافذة خفيفة مستقلة",
  outlineTooltip: "إظهار المخطط",
  themeTooltip: "تبديل المظهر الفاتح / الداكن",
  modeVault: "المكتبة",
  modeCode: "المجلد",
  modeScratch: "مسودات",
  vaultEmptyTitle: "اختر مجلداً محلياً كمكتبة",
  vaultEmptyDesc: "اختر أي مجلد لعرض ملاحظات Markdown وملفات PDF بشكل هرمي.",
  pickVaultBtn: "اختيار مجلد...",
  openCodeDirBtn: "فتح مجلد...",
  welcomeTitle: "مرحباً بك في NotePadPro",
  welcomeDesc: "اسحب الملفات أو ملفات PDF إلى هنا، أو اختر إجراءً أدناه.",
  welcomeNewText: "نص عادي جديد",
  welcomeNewBoard: "لوحة رسم جديدة",
  welcomePickVault: "اختيار المكتبة",
  welcomeOpenFolder: "فتح مجلد",
  welcomeOpenFile: "فتح ملف / PDF",
  ctxCloseCurrent: "إغلاق التبويب",
  ctxCloseOthers: "إغلاق الأخرى",
  ctxCloseLeft: "إغلاق ما على اليسار",
  ctxCloseRight: "إغلاق ما على اليمين",
  ctxCloseAll: "إغلاق الكل",
  ctxOpenInSplit: "فتح في عرض مقسم",
  ctxRevealInFolder: "إظهار في المجلد",
  ctxCopyPath: "نسخ المسار",
  edUndo: "تراجع",
  edRedo: "إعادة",
  edCut: "قص",
  edCopy: "نسخ",
  edPaste: "لصق",
  edSelectAll: "تحديد الكل",
  edFindReplace: "بحث واستبدال",
  cmFind: "بحث",
  cmReplace: "استبدال",
  cmNext: "التالي",
  cmPrev: "السابق",
  cmAll: "الكل",
  cmMatchCase: "مطابقة الحالة",
  cmReplaceAll: "استبدال الكل",
  cmClose: "إغلاق",
  statusVault: "المكتبة",
  statusCode: "المجلد",
  statusScratch: "مسودات",
  statusReady: "جاهز",
  statusChars: "حرف",
  statusCoreLabel: "نواة سريعة (Rust)",
  fmtPlainText: "نص عادي (TXT)",
  pdfRead: "قراءة",
  pdfDirectEdit: "تعديل النص مباشرة",
  pdfTabletPen: "قلم الرسم",
  pdfRedact: "طمس",
  pdfRotate: "تدوير 90°",
  pdfMerge: "دمج PDF",
  pdfDeletePage: "حذف الصفحة",
  pdfSaveEdits: "حفظ التعديلات",
  pdfZoomIn: "تكبير",
  pdfZoomOut: "تصغير",
  wbSelect: "تحديد وتحجيم",
  wbPan: "تحريك اللوحة (Ctrl / Shift + سحب)",
  wbFountain: "قلم حبر بضغط",
  wbPen: "قلم متجهي",
  wbHighlighter: "قلم تمييز",
  wbLine: "خط مستقيم",
  wbArrow: "سهم",
  wbRect: "مستطيل",
  wbEllipse: "دائرة",
  wbEraserPartial: "ممحاة جزئية",
  wbEraserStroke: "ممحاة خط كامل",
  wbUndo: "تراجع",
  wbRedo: "إعادة",
  wbClear: "مسح الكل",
  wbCopyPng: "نسخ الصورة",
  wbExportPng: "تصدير (PNG)",
  wbExportSvg: "تصدير متجهي (SVG)",
  wbZoomReset100: "التكبير (انقر لإعادة 100%)",
  wbResetView: "توسيط العرض",
  wbUntitledPrefix: "لوحة",
  untitledPrefix: "بدون عنوان",
  toastSaved: "تم الحفظ",
  toastPdfSaved: "تم حفظ ملف PDF بأمان",
};

const DICT: Record<ResolvedLang, Messages> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  en: enUS,
  ja: jaJP,
  de: deDE,
  fr: frFR,
  es: esES,
  ar: arSA,
};

export function detectSystemLang(): ResolvedLang {
  const nav = (typeof navigator !== "undefined" ? navigator.language : "zh-CN").toLowerCase();
  if (nav.startsWith("zh-tw") || nav.startsWith("zh-hk") || nav.startsWith("zh-hant")) {
    return "zh-TW";
  }
  if (nav.startsWith("zh")) return "zh-CN";
  if (nav.startsWith("ja")) return "ja";
  if (nav.startsWith("de")) return "de";
  if (nav.startsWith("fr")) return "fr";
  if (nav.startsWith("es")) return "es";
  if (nav.startsWith("ar")) return "ar";
  return "en";
}

interface I18nContextValue {
  langSetting: LangSetting;
  resolvedLang: ResolvedLang;
  setLangSetting: (next: LangSetting) => void;
  t: Messages;
}

const I18nContext = createContext<I18nContextValue>({
  langSetting: "system",
  resolvedLang: "zh-CN",
  setLangSetting: () => {},
  t: zhCN,
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [langSetting, setLangSettingState] = useState<LangSetting>(() => {
    const saved = localStorage.getItem("notepadpro_lang") as LangSetting | null;
    if (
      saved &&
      ["system", "zh-CN", "zh-TW", "en", "ja", "de", "fr", "es", "ar"].includes(saved)
    ) {
      return saved;
    }
    return "system";
  });

  const resolvedLang: ResolvedLang = useMemo(
    () => (langSetting === "system" ? detectSystemLang() : langSetting),
    [langSetting]
  );

  useEffect(() => {
    document.documentElement.lang = resolvedLang;
    document.documentElement.dir = resolvedLang === "ar" ? "rtl" : "ltr";
  }, [resolvedLang]);

  const setLangSetting = (next: LangSetting) => {
    setLangSettingState(next);
    localStorage.setItem("notepadpro_lang", next);
  };

  const value = useMemo(
    () => ({
      langSetting,
      resolvedLang,
      setLangSetting,
      t: DICT[resolvedLang],
    }),
    [langSetting, resolvedLang]
  );

  return React.createElement(I18nContext.Provider, { value }, children);
};

export function useI18n() {
  return useContext(I18nContext);
}
