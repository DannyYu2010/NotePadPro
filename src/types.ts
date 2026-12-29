export type SidebarMode = "vault" | "code" | "scratch";
export type ThemeMode = "light" | "dark";
export type MdViewMode = "live" | "split" | "preview" | "source";

export interface TreeNode {
  name: string;
  displayName: string;
  path: string;
  isDir: boolean;
  ext: string;
  children?: TreeNode[];
}

export interface VaultRecord {
  name: string;
  path: string;
}

export interface FileContentResult {
  path: string;
  content: string;
  encoding: string;
  lineEnding: string;
  sizeBytes: number;
  mtimeMs?: number;
  isBinary: boolean;
  truncated?: boolean;
}

export interface FileStatInfo {
  exists: boolean;
  isDir: boolean;
  sizeBytes: number;
  mtimeMs: number;
}

export interface ScratchItem {
  id: string;
  title: string;
  content: string;
  language: string;
  updatedAt: string;
  updatedAtMs?: number;
}

export interface SearchHit {
  path: string;
  relativePath: string;
  fileName: string;
  lineNumber: number;
  lineText: string;
  matchStart: number;
  matchEnd: number;
}

export interface SymbolLocation {
  path: string;
  relativePath: string;
  fileName: string;
  lineNumber: number;
  preview: string;
  kind: "definition" | "declaration" | "type" | "macro" | "variable" | string;
  priority: number;
}

export interface SymbolInspectInfo {
  name: string;
  kind: string;
  typeName: string;
  sizeInfo?: string | null;
  declaration: string;
  path: string;
  relativePath: string;
  lineNumber: number;
}

export interface OutlineItem {
  label: string;
  level: number;
  line: number;
  kind: "heading" | "symbol";
  anchorId?: string;
}

export interface OpenTab {
  id: string;
  kind: "file" | "scratch" | "draw" | "plugin";
  title: string;
  path?: string;
  scratchId?: string;
  pluginId?: string;
  pluginPanelId?: string;
  ext: string;
  content: string;
  encoding: string;
  lineEnding: string;
  dirty: boolean;
  isBinary?: boolean;
  jumpLine?: number;
  jumpNonce?: number;
  /** Disk baseline metadata for external change / conflict detection */
  diskMtimeMs?: number;
  diskSizeBytes?: number;
  /** Monotonic content edit revision to prevent stale async saves clearing dirty */
  editRev?: number;
  /** True when a >20 MB file was safely opened as a 2 MB read-only preview */
  truncated?: boolean;
}

export interface PdfPageMeta {
  pageNumber: number;
  rotation: number;
}

export interface PdfInfo {
  pageCount: number;
  pages: PdfPageMeta[];
}

export interface PdfEditAction {
  kind: "overlay_image" | "add_text" | "highlight" | "redact" | "replace_text";
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  normalized?: boolean;
  text?: string;
  replaceTarget?: string;
  imageBase64?: string;
  fontSize?: number;
  color?: [number, number, number];
}

// ==================== Office L1 View & Lossless Edit Types ====================

export interface DocxRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  isCode: boolean;
  color?: string | null;
  highlight?: string | null;
  fontSizePt?: number | null;
  link?: string | null;
  isBreak: boolean;
  imageDataUrl?: string | null;
}

export interface DocxParagraph {
  paraIdx: number;
  id?: string | null;
  headingLevel?: number | null;
  align?: string | null;
  listKind?: string | null;
  listLevel: number;
  shading?: string | null;
  isQuote: boolean;
  pageBreakBefore: boolean;
  runs: DocxRun[];
}

export interface DocxTableCell {
  colSpan: number;
  rowSpan: number;
  hidden: boolean;
  bgColor?: string | null;
  paragraphs: DocxParagraph[];
}

export interface DocxTable {
  rows: DocxTableCell[][];
}

export type DocxBlock =
  | ({ kind: "paragraph" } & DocxParagraph)
  | ({ kind: "table" } & DocxTable)
  | { kind: "pageBreak" };

export interface OfficeOutlineItem {
  id: string;
  label: string;
  level: number;
}

export interface DocxDocument {
  title: string;
  blocks: DocxBlock[];
  outline: OfficeOutlineItem[];
  wordCount: number;
  paragraphCount: number;
}

export interface PptxRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color?: string | null;
  fontSizePt?: number | null;
}

export interface PptxParagraph {
  paraIdx: number;
  align?: string | null;
  bullet: boolean;
  level: number;
  runs: PptxRun[];
}

export interface PptxTableCell {
  colSpan: number;
  rowSpan: number;
  hidden: boolean;
  bgColor?: string | null;
  paragraphs: PptxParagraph[];
}

export interface PptxElement {
  kind: "text" | "shape" | "image" | "table" | string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  rotationDeg: number;
  fillColor?: string | null;
  borderColor?: string | null;
  rounded: boolean;
  placeholder?: string | null;
  paragraphs: PptxParagraph[];
  imageDataUrl?: string | null;
  tableRows?: PptxTableCell[][] | null;
}

export interface PptxSlide {
  index: number;
  slidePath: string;
  relId: string;
  notesPath?: string | null;
  title: string;
  bgColor?: string | null;
  bgImageUrl?: string | null;
  elements: PptxElement[];
  notes?: string | null;
}

export interface DocxParagraphEdit {
  paraIdx: number;
  newText: string;
}

export interface PptxTextEdit {
  slidePath: string;
  paraIdx: number;
  newText: string;
}

export interface PptxNotesEdit {
  notesPath: string;
  newNotes: string;
}

export interface PptxSaveRequest {
  orderedRelIds?: string[] | null;
  textEdits: PptxTextEdit[];
  notesEdits: PptxNotesEdit[];
}

export interface PptxPresentation {
  title: string;
  widthPt: number;
  heightPt: number;
  aspectRatio: number;
  slides: PptxSlide[];
}

// ==================== Universal Non-Destructive Review Layer ====================

export type ReviewTag = "question" | "issue" | "suggestion" | "note";

export type ReviewTool =
  | "browse"
  | "line-highlight"
  | "pen"
  | "highlighter"
  | "rect"
  | "ellipse"
  | "arrow"
  | "pin"
  | "eraser";

export interface ReviewStrokePoint {
  x: number;
  y: number;
  p: number;
}

export interface ReviewStroke {
  id: string;
  pageKey: string;
  brush: "pen" | "highlighter" | "rect" | "ellipse" | "arrow";
  color: string;
  size: number;
  opacity: number;
  points: ReviewStrokePoint[];
  snappedShape?: {
    kind: "rect" | "ellipse" | "arrow";
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  };
}

export interface ReviewComment {
  id: string;
  pageKey: string;
  anchorType: "line" | "pin";
  lineStart?: number;
  lineEnd?: number;
  quote?: string;
  emphasize?: boolean;
  highlightColor?: string;
  x?: number;
  y?: number;
  tag: ReviewTag;
  text: string;
  resolved: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ReviewDocument {
  version: 1;
  targetKey: string;
  targetName: string;
  sourceFingerprint?: string;
  refWidth?: number;
  updatedAt: number;
  strokes: ReviewStroke[];
  comments: ReviewComment[];
}

export interface ReviewSummary {
  targetKey: string;
  targetName: string;
  strokeCount: number;
  commentCount: number;
  unresolvedCount: number;
  updatedAt: number;
}
