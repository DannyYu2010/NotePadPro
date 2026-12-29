export interface SlashCommandItem {
  id: string;
  badge: string;
  labelZh: string;
  labelEn: string;
  hint: string;
  keywords: string[];
  /** Text to insert replacing the `/query` token */
  insert: string;
  /** Optional cursor offset from start of inserted text (defaults to end of insert) */
  cursorOffset?: number;
}

export const MARKDOWN_SLASH_ITEMS: SlashCommandItem[] = [
  {
    id: "h1",
    badge: "H1",
    labelZh: "一级标题",
    labelEn: "Heading 1",
    hint: "#",
    keywords: ["h1", "heading", "title", "biaoti", "一级", "标题"],
    insert: "# ",
  },
  {
    id: "h2",
    badge: "H2",
    labelZh: "二级标题",
    labelEn: "Heading 2",
    hint: "##",
    keywords: ["h2", "heading", "subtitle", "biaoti", "二级", "标题"],
    insert: "## ",
  },
  {
    id: "h3",
    badge: "H3",
    labelZh: "三级标题",
    labelEn: "Heading 3",
    hint: "###",
    keywords: ["h3", "heading", "biaoti", "三级", "标题"],
    insert: "### ",
  },
  {
    id: "h4",
    badge: "H4",
    labelZh: "四级标题",
    labelEn: "Heading 4",
    hint: "####",
    keywords: ["h4", "heading", "biaoti", "四级", "标题"],
    insert: "#### ",
  },
  {
    id: "bullet",
    badge: "•",
    labelZh: "无序列表",
    labelEn: "Bullet List",
    hint: "-",
    keywords: ["ul", "list", "bullet", "liebiao", "无序", "列表"],
    insert: "- ",
  },
  {
    id: "ordered",
    badge: "1.",
    labelZh: "有序列表",
    labelEn: "Numbered List",
    hint: "1.",
    keywords: ["ol", "ordered", "number", "liebiao", "有序", "列表"],
    insert: "1. ",
  },
  {
    id: "todo",
    badge: "☑",
    labelZh: "待办清单",
    labelEn: "Task List",
    hint: "- [ ]",
    keywords: ["todo", "task", "check", "checkbox", "daiban", "待办", "任务"],
    insert: "- [ ] ",
  },
  {
    id: "quote",
    badge: "❝",
    labelZh: "引用块",
    labelEn: "Blockquote",
    hint: ">",
    keywords: ["quote", "blockquote", "yinyong", "引用"],
    insert: "> ",
  },
  {
    id: "callout",
    badge: "💡",
    labelZh: "提示卡片",
    labelEn: "Callout Note",
    hint: "[!NOTE]",
    keywords: ["callout", "note", "tip", "warning", "tishi", "提示", "卡片"],
    insert: "> [!NOTE]\n> ",
  },
  {
    id: "code",
    badge: "</>",
    labelZh: "代码块",
    labelEn: "Code Block",
    hint: "```",
    keywords: ["code", "codeblock", "fence", "daima", "代码"],
    insert: "```\n\n```",
    cursorOffset: 4,
  },
  {
    id: "table",
    badge: "⊞",
    labelZh: "3×3 表格",
    labelEn: "3×3 Table",
    hint: "| | |",
    keywords: ["table", "grid", "biaoge", "表格"],
    insert: "| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |",
    cursorOffset: 2,
  },
  {
    id: "mermaid",
    badge: "◈",
    labelZh: "Mermaid 流程图",
    labelEn: "Mermaid Diagram",
    hint: "mermaid",
    keywords: ["mermaid", "diagram", "flowchart", "chart", "liuchengtu", "流程图", "架构图"],
    insert: '```mermaid\nflowchart LR\n    A["开始"] --> B["处理"] --> C["完成"]\n```',
  },
  {
    id: "math",
    badge: "Σ",
    labelZh: "LaTeX 数学公式",
    labelEn: "Math Block",
    hint: "$$",
    keywords: ["math", "latex", "katex", "formula", "gongshi", "公式", "数学"],
    insert: "$$\nE = mc^2\n$$",
    cursorOffset: 3,
  },
  {
    id: "hr",
    badge: "—",
    labelZh: "分割线",
    labelEn: "Divider",
    hint: "---",
    keywords: ["hr", "divider", "line", "fengexian", "分割线"],
    insert: "---\n",
  },
];

export function filterSlashItems(query: string): SlashCommandItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return MARKDOWN_SLASH_ITEMS;
  return MARKDOWN_SLASH_ITEMS.filter(
    (item) =>
      item.id.includes(q) ||
      item.labelZh.toLowerCase().includes(q) ||
      item.labelEn.toLowerCase().includes(q) ||
      item.keywords.some((k) => k.toLowerCase().includes(q))
  );
}

/**
 * Detect whether the cursor is right after a valid `/` slash trigger on the current line.
 * Valid only at start-of-line or preceded by whitespace (never inside `https://` or `foo/bar`).
 */
export function matchSlashTrigger(
  lineText: string,
  colInLine: number
): { slashOffsetInLine: number; query: string } | null {
  const before = lineText.slice(0, colInLine);
  const m = before.match(/(?:^|[\s])\/([^\s/]{0,20})$/);
  if (!m) return null;
  const query = m[1] ?? "";
  const slashOffsetInLine = before.length - query.length - 1;
  return { slashOffsetInLine, query };
}
