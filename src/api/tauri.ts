import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { confirm as tauriConfirm, open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  DocxDocument,
  DocxParagraphEdit,
  FileContentResult,
  FileStatInfo,
  PptxPresentation,
  PptxSaveRequest,
  ScratchItem,
  SearchHit,
  SymbolInspectInfo,
  SymbolLocation,
  TreeNode,
} from "../types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export interface AppRuntimeInfo {
  version: string;
  os: string;
  arch: string;
}

export async function getAppRuntimeInfo(): Promise<AppRuntimeInfo> {
  if (!isTauriRuntime()) {
    return { version: "2.6.3", os: "macos", arch: "aarch64" };
  }
  return invoke<AppRuntimeInfo>("get_app_runtime_info");
}

export async function onWindowCloseRequested(
  handler: (event: { preventDefault: () => void }) => void | Promise<void>
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return getCurrentWindow().onCloseRequested(handler);
}

export async function destroyCurrentWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().destroy();
}

export async function confirmDialog(
  message: string,
  options?: { title?: string; okLabel?: string; cancelLabel?: string; kind?: "info" | "warning" | "error" }
): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      return await tauriConfirm(message, {
        title: options?.title ?? "NotePadPro",
        kind: options?.kind ?? "warning",
        okLabel: options?.okLabel,
        cancelLabel: options?.cancelLabel,
      });
    } catch {
      // Fallback if dialog plugin unavailable
    }
  }
  return window.confirm(message);
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export function resolveLocalAssetUrl(filePath: string): string {
  if (isTauriRuntime()) {
    return convertFileSrc(filePath);
  }
  return filePath;
}

export async function pickFolderDialog(title: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return window.prompt(`${title}（请输入本地目录绝对路径）`) || null;
  }
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickFilesDialog(
  title: string,
  extensions?: string[],
  multiple = false
): Promise<string[] | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    directory: false,
    multiple,
    title,
    filters: extensions ? [{ name: "Files", extensions }] : undefined,
  });
  if (!selected) return null;
  return Array.isArray(selected) ? selected : [selected];
}

export async function saveFileDialog(
  title: string,
  defaultPath?: string,
  extensions?: string[]
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await save({
    title,
    defaultPath,
    filters: extensions ? [{ name: "Files", extensions }] : undefined,
  });
  return selected ?? null;
}

export async function readDirTree(rootPath: string, mode: "vault" | "code"): Promise<TreeNode[]> {
  return invoke<TreeNode[]>("read_dir_tree", { rootPath, mode });
}

export async function getPathKind(path: string): Promise<"file" | "dir" | "missing"> {
  if (!isTauriRuntime()) return "file";
  return invoke<"file" | "dir" | "missing">("get_path_kind", { path });
}

export async function revealInFolder(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("reveal_in_folder", { path });
}

export async function saveBinaryBase64(path: string, dataBase64: string): Promise<number> {
  return invoke<number>("save_binary_base64", { path, dataBase64 });
}

export async function takePendingFiles(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>("take_pending_files");
}

export async function listenPendingFiles(callback: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("pending-files-updated", () => {
    callback();
  });
}

export async function listenMenuUndoRedo(
  onUndo: () => void,
  onRedo: () => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  const u1 = await listen("menu-undo", () => onUndo());
  const u2 = await listen("menu-redo", () => onRedo());
  return () => {
    u1();
    u2();
  };
}

export async function listenFileDrop(handlers: {
  onEnter?: (pos?: { x: number; y: number }) => void;
  onOver?: (pos?: { x: number; y: number }) => void;
  onLeave?: () => void;
  onDrop: (paths: string[], pos?: { x: number; y: number }) => void;
}): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === "enter") {
      handlers.onEnter?.(payload.position);
    } else if (payload.type === "over") {
      handlers.onOver?.(payload.position);
    } else if (payload.type === "drop") {
      handlers.onLeave?.();
      if (payload.paths && payload.paths.length > 0) {
        handlers.onDrop(payload.paths, payload.position);
      }
    } else {
      handlers.onLeave?.();
    }
  });
}

export async function getFileStat(path: string): Promise<FileStatInfo> {
  if (!isTauriRuntime()) {
    return { exists: true, isDir: false, sizeBytes: 0, mtimeMs: 0 };
  }
  return invoke<FileStatInfo>("get_file_stat", { path });
}

export async function readTextFile(
  path: string,
  forceEncoding?: string,
  maxBytes?: number
): Promise<FileContentResult> {
  return invoke<FileContentResult>("read_text_file", {
    path,
    forceEncoding: forceEncoding ?? null,
    maxBytes: maxBytes ?? null,
  });
}

export async function writeTextFile(
  path: string,
  content: string,
  encoding?: string,
  lineEnding?: string,
  allowLossy?: boolean
): Promise<number> {
  return invoke<number>("write_text_file", {
    path,
    content,
    encoding: encoding ?? "UTF-8",
    lineEnding: lineEnding ?? "LF",
    allowLossy: allowLossy ?? false,
  });
}

export async function readFileBase64(path: string): Promise<string> {
  return invoke<string>("read_file_base64", { path });
}

export interface HugeFileOpenInfo {
  path: string;
  sizeBytes: number;
  mtimeMs: number;
  encoding: string;
  isBinary: boolean;
  openMs: number;
  indexedBytes: number;
  totalLines: number;
  indexDone: boolean;
  indexMs: number;
}

export interface HugeFileStatus {
  sizeBytes: number;
  indexedBytes: number;
  totalLines: number;
  indexDone: boolean;
  indexMs: number;
}

export interface HugeFileLinesChunk {
  startLine: number;
  byteOffset: number;
  lines: string[];
  totalLines: number;
  indexDone: boolean;
  approximateLine: boolean;
}

export interface HugeFileSearchHit {
  lineNumber: number;
  byteOffset: number;
  preview: string;
}

export interface HugeFileSearchResult {
  hits: HugeFileSearchHit[];
  nextByteOffset: number;
  reachedEof: boolean;
  elapsedMs: number;
  truncatedHits: boolean;
}

export async function hugeFileOpen(
  path: string,
  forceEncoding?: string
): Promise<HugeFileOpenInfo> {
  return invoke<HugeFileOpenInfo>("huge_file_open", {
    path,
    forceEncoding: forceEncoding ?? null,
  });
}

export async function hugeFileStatus(path: string): Promise<HugeFileStatus> {
  return invoke<HugeFileStatus>("huge_file_status", { path });
}

export async function hugeFileReadLines(
  path: string,
  startLine: number,
  lineCount: number,
  encoding?: string
): Promise<HugeFileLinesChunk> {
  return invoke<HugeFileLinesChunk>("huge_file_read_lines", {
    path,
    startLine,
    lineCount,
    encoding: encoding ?? null,
  });
}

export async function hugeFileReadAtByte(
  path: string,
  byteOffset: number,
  lineCount: number,
  encoding?: string
): Promise<HugeFileLinesChunk> {
  return invoke<HugeFileLinesChunk>("huge_file_read_at_byte", {
    path,
    byteOffset,
    lineCount,
    encoding: encoding ?? null,
  });
}

export async function hugeFileSearch(params: {
  path: string;
  query: string;
  startByte?: number;
  caseSensitive?: boolean;
  maxHits?: number;
  encoding?: string;
}): Promise<HugeFileSearchResult> {
  return invoke<HugeFileSearchResult>("huge_file_search", {
    path: params.path,
    query: params.query,
    startByte: params.startByte ?? 0,
    caseSensitive: params.caseSensitive ?? false,
    maxHits: params.maxHits ?? 200,
    encoding: params.encoding ?? null,
  });
}

export async function hugeFileClose(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("huge_file_close", { path }).catch(() => {});
}

export interface PacketOpenSummary {
  path: string;
  format: string;
  hasExpcap: boolean;
  sizeBytes: number;
  totalPackets: number;
  truncatedPackets: boolean;
  openMs: number;
  protoCounts: Record<string, number>;
}

export interface PacketRowDto {
  no: number;
  timeAbs: string;
  deltaStr: string;
  src: string;
  dst: string;
  srcPort?: number | null;
  dstPort?: number | null;
  protocol: string;
  length: number;
  info: string;
  devPort?: string | null;
  expcapFlags?: string | null;
  vlanId?: number | null;
  isError: boolean;
  isTcp: boolean;
}

export interface PacketQueryResult {
  totalMatched: number;
  offset: number;
  rows: PacketRowDto[];
  elapsedMs: number;
}

export interface DissectField {
  name: string;
  value: string;
  startByte: number;
  endByte: number;
}

export interface DissectLayer {
  name: string;
  summary: string;
  startByte: number;
  endByte: number;
  fields: DissectField[];
}

export interface PacketDetailDto {
  no: number;
  timeAbs: string;
  wireLen: number;
  capLen: number;
  protocol: string;
  isTcp: boolean;
  layers: DissectLayer[];
  rawBase64: string;
}

export interface TcpStreamSegment {
  packetNo: number;
  direction: "client" | "server";
  timeAbs: string;
  byteLen: number;
  text: string;
  hex: string;
}

export interface TcpStreamResult {
  clientEndpoint: string;
  serverEndpoint: string;
  totalPackets: number;
  totalBytes: number;
  segments: TcpStreamSegment[];
}

export async function packetOpen(path: string): Promise<PacketOpenSummary> {
  return invoke<PacketOpenSummary>("packet_open", { path });
}

export async function packetQuery(params: {
  path: string;
  filter?: string;
  offset?: number;
  limit?: number;
}): Promise<PacketQueryResult> {
  return invoke<PacketQueryResult>("packet_query", {
    path: params.path,
    filter: params.filter ?? null,
    offset: params.offset ?? 0,
    limit: params.limit ?? 300,
  });
}

export async function packetDetail(path: string, packetNo: number): Promise<PacketDetailDto> {
  return invoke<PacketDetailDto>("packet_detail", { path, packetNo });
}

export async function packetFollowTcp(path: string, packetNo: number): Promise<TcpStreamResult> {
  return invoke<TcpStreamResult>("packet_follow_tcp", { path, packetNo });
}

export async function packetClose(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("packet_close", { path }).catch(() => {});
}

// ==================== Native MySQL / MariaDB / OceanBase Engine ====================

export interface MysqlConnConfig {
  id: string;
  host: string;
  port: number;
  user: string;
  password: string;
  database?: string | null;
  sslMode: "disabled" | "skip_verify" | "verify_ca" | string;
  caCertPath?: string | null;
  connectTimeoutSecs?: number | null;
  readTimeoutSecs?: number | null;
  writeTimeoutSecs?: number | null;
}

export interface MysqlConnectResult {
  ok: boolean;
  serverVersion: string;
  serverKind: string;
  latencyMs: number;
  currentDb?: string | null;
  databases: string[];
  message: string;
}

export interface MysqlTableSummary {
  name: string;
  tableType: string;
  engine: string;
  approxRows?: number | null;
  dataBytes?: number | null;
  indexBytes?: number | null;
  comment: string;
}

export interface MysqlColumnMeta {
  name: string;
  columnType: string;
  nullable: boolean;
  key: string;
  defaultValue?: string | null;
  extra: string;
  comment: string;
  isPrimary: boolean;
  isAutoIncrement: boolean;
  isBinary: boolean;
  isLarge: boolean;
}

export interface MysqlIndexMeta {
  name: string;
  columns: string[];
  unique: boolean;
  indexType: string;
}

export interface MysqlTableSchema {
  database: string;
  table: string;
  columns: MysqlColumnMeta[];
  primaryKeys: string[];
  indexes: MysqlIndexMeta[];
  createSql: string;
  approxRows?: number | null;
  dataBytes?: number | null;
  engine?: string | null;
  elapsedMs: number;
}

export interface MysqlResultColumn {
  name: string;
  colType: string;
  isBinary: boolean;
  isNumeric: boolean;
}

export interface MysqlCell {
  isNull: boolean;
  value: string;
  truncated: boolean;
  byteLen: number;
  isBinary: boolean;
}

export interface MysqlQueryResult {
  columns: MysqlResultColumn[];
  rows: MysqlCell[][];
  hasMore: boolean;
  truncatedRows: boolean;
  affectedRows: number;
  lastInsertId?: number | null;
  elapsedMs: number;
  usedSeek: boolean;
  usedDeferredJoin: boolean;
  executedSql: string;
  info: string;
}

export interface MysqlBrowseParams {
  connId: string;
  database: string;
  table: string;
  page: number;
  pageSize: number;
  whereClause?: string | null;
  orderBy?: string | null;
  orderDir?: "ASC" | "DESC" | string | null;
  pkCol?: string | null;
  seekCursor?: string | null;
  seekDir?: "next" | "prev" | string | null;
  maxCellChars?: number | null;
  cancelId?: string | null;
}

export interface MysqlColVal {
  column: string;
  value: string | null;
}

export interface MysqlMutationResult {
  affectedRows: number;
  lastInsertId?: number | null;
  elapsedMs: number;
  executedSql: string;
}

export interface MysqlExecStatementResult {
  index: number;
  sqlPreview: string;
  ok: boolean;
  error?: string | null;
  result?: MysqlQueryResult | null;
}

export interface MysqlBatchResult {
  statements: MysqlExecStatementResult[];
  totalElapsedMs: number;
  cancelled: boolean;
  currentDb?: string | null;
}

export interface MysqlSqlFilePreview {
  path: string;
  fileName: string;
  sizeBytes: number;
  encoding: string;
  statementCount: number;
  previewLines: string;
  hasDestructiveOps: boolean;
}

export interface MysqlExecSqlFileParams {
  connId: string;
  database?: string | null;
  path: string;
  stopOnError: boolean;
  useTransaction: boolean;
  cancelId?: string | null;
}

export interface MysqlSqlFileError {
  index: number;
  line: number;
  sqlPreview: string;
  message: string;
}

export interface MysqlSqlFileProgress {
  cancelId: string;
  path: string;
  doneStatements: number;
  totalStatements: number;
  succeeded: number;
  failed: number;
  affectedRows: number;
  elapsedMs: number;
  currentSql: string;
  finished: boolean;
}

export interface MysqlSqlFileResult {
  path: string;
  encoding: string;
  totalStatements: number;
  executedStatements: number;
  succeeded: number;
  failed: number;
  affectedRows: number;
  elapsedMs: number;
  cancelled: boolean;
  errors: MysqlSqlFileError[];
}

export interface MysqlExactCountResult {
  count: number;
  elapsedMs: number;
}

export interface MysqlFullCellResult {
  isNull: boolean;
  isBinary: boolean;
  byteLen: number;
  value: string;
  truncated: boolean;
}

export async function mysqlTestConnection(config: MysqlConnConfig): Promise<MysqlConnectResult> {
  return invoke<MysqlConnectResult>("mysql_test_connection", { config });
}

export async function mysqlConnect(config: MysqlConnConfig): Promise<MysqlConnectResult> {
  return invoke<MysqlConnectResult>("mysql_connect", { config });
}

export async function mysqlDisconnect(connId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("mysql_disconnect", { connId }).catch(() => {});
}

export async function mysqlListDatabases(connId: string): Promise<string[]> {
  return invoke<string[]>("mysql_list_databases", { connId });
}

export async function mysqlListTables(
  connId: string,
  database: string
): Promise<MysqlTableSummary[]> {
  return invoke<MysqlTableSummary[]>("mysql_list_tables", { connId, database });
}

export async function mysqlTableSchema(
  connId: string,
  database: string,
  table: string
): Promise<MysqlTableSchema> {
  return invoke<MysqlTableSchema>("mysql_table_schema", { connId, database, table });
}

export async function mysqlBrowseTable(params: MysqlBrowseParams): Promise<MysqlQueryResult> {
  return invoke<MysqlQueryResult>("mysql_browse_table", { params });
}

export async function mysqlTableExactCount(params: {
  connId: string;
  database: string;
  table: string;
  whereClause?: string | null;
  cancelId?: string | null;
}): Promise<MysqlExactCountResult> {
  return invoke<MysqlExactCountResult>("mysql_table_exact_count", {
    connId: params.connId,
    database: params.database,
    table: params.table,
    whereClause: params.whereClause ?? null,
    cancelId: params.cancelId ?? null,
  });
}

export async function mysqlReadFullCell(params: {
  connId: string;
  database: string;
  table: string;
  column: string;
  whereKeys: MysqlColVal[];
}): Promise<MysqlFullCellResult> {
  return invoke<MysqlFullCellResult>("mysql_read_full_cell", params);
}

export async function mysqlInsertRow(params: {
  connId: string;
  database: string;
  table: string;
  values: MysqlColVal[];
}): Promise<MysqlMutationResult> {
  return invoke<MysqlMutationResult>("mysql_insert_row", params);
}

export async function mysqlUpdateRow(params: {
  connId: string;
  database: string;
  table: string;
  updates: MysqlColVal[];
  whereKeys: MysqlColVal[];
  limitOne: boolean;
}): Promise<MysqlMutationResult> {
  return invoke<MysqlMutationResult>("mysql_update_row", params);
}

export async function mysqlDeleteRows(params: {
  connId: string;
  database: string;
  table: string;
  rowsWhere: MysqlColVal[][];
  limitOne: boolean;
}): Promise<MysqlMutationResult> {
  return invoke<MysqlMutationResult>("mysql_delete_rows", params);
}

export async function mysqlExecuteSql(params: {
  connId: string;
  database?: string | null;
  sql: string;
  maxRows?: number | null;
  maxCellChars?: number | null;
  stopOnError?: boolean | null;
  cancelId?: string | null;
}): Promise<MysqlBatchResult> {
  return invoke<MysqlBatchResult>("mysql_execute_sql", {
    connId: params.connId,
    database: params.database ?? null,
    sql: params.sql,
    maxRows: params.maxRows ?? null,
    maxCellChars: params.maxCellChars ?? null,
    stopOnError: params.stopOnError ?? null,
    cancelId: params.cancelId ?? null,
  });
}

export async function mysqlCancelQuery(cancelId: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("mysql_cancel_query", { cancelId });
}

export async function mysqlPreviewSqlFile(path: string): Promise<MysqlSqlFilePreview> {
  return invoke<MysqlSqlFilePreview>("mysql_preview_sql_file", { path });
}

export async function mysqlExecSqlFile(
  params: MysqlExecSqlFileParams
): Promise<MysqlSqlFileResult> {
  return invoke<MysqlSqlFileResult>("mysql_exec_sql_file", { params });
}

export async function listenMysqlSqlFileProgress(
  callback: (progress: MysqlSqlFileProgress) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<MysqlSqlFileProgress>("mysql-sql-file-progress", (e) => callback(e.payload));
}

export async function createFile(
  parentDir: string,
  name: string,
  initialContent?: string
): Promise<string> {
  return invoke<string>("create_file", {
    parentDir,
    name,
    initialContent: initialContent ?? "",
  });
}

export async function createFolder(parentDir: string, name: string): Promise<string> {
  return invoke<string>("create_folder", { parentDir, name });
}

export async function renameEntry(oldPath: string, newName: string): Promise<string> {
  return invoke<string>("rename_entry", { oldPath, newName });
}

export async function deleteEntry(path: string, permanent = false): Promise<string> {
  return invoke<string>("delete_entry", { path, permanent });
}

export async function readSystemClipboardText(): Promise<string> {
  if (!isTauriRuntime()) {
    try {
      return await navigator.clipboard.readText();
    } catch {
      return "";
    }
  }
  return invoke<string>("read_system_clipboard_text");
}

export async function moveEntry(srcPath: string, targetDir: string): Promise<string> {
  return invoke<string>("move_entry", { srcPath, targetDir });
}

export async function savePastedImage(
  notePath: string,
  imageBase64: string,
  ext = "png"
): Promise<string> {
  return invoke<string>("save_pasted_image", { notePath, imageBase64, ext });
}

export async function searchInDirectory(
  rootPath: string,
  query: string,
  options?: {
    caseSensitive?: boolean;
    wholeWord?: boolean;
    useRegex?: boolean;
    fuzzy?: boolean;
    fileFilter?: string;
    maxResults?: number;
  }
): Promise<SearchHit[]> {
  return invoke<SearchHit[]>("search_in_directory", {
    rootPath,
    query,
    caseSensitive: options?.caseSensitive ?? false,
    wholeWord: options?.wholeWord ?? false,
    useRegex: options?.useRegex ?? false,
    fuzzy: options?.fuzzy ?? false,
    fileFilter: options?.fileFilter ?? null,
    maxResults: options?.maxResults ?? 400,
  });
}

export async function findSymbolDefinitions(params: {
  symbol: string;
  currentFile?: string;
  currentContent?: string;
  cursorLine?: number;
  rootDir?: string | null;
  qualifier?: string | null;
  lineText?: string | null;
}): Promise<SymbolLocation[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SymbolLocation[]>("find_symbol_definitions", {
    symbol: params.symbol,
    currentFile: params.currentFile ?? null,
    currentContent: params.currentContent ?? null,
    cursorLine: params.cursorLine ?? null,
    rootDir: params.rootDir ?? null,
    qualifier: params.qualifier ?? null,
    lineText: params.lineText ?? null,
  });
}

export async function findSymbolReferences(params: {
  symbol: string;
  currentFile?: string;
  currentContent?: string;
  rootDir?: string | null;
}): Promise<SymbolLocation[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SymbolLocation[]>("find_symbol_references", {
    symbol: params.symbol,
    currentFile: params.currentFile ?? null,
    currentContent: params.currentContent ?? null,
    rootDir: params.rootDir ?? null,
  });
}

export async function inspectSymbolInfo(params: {
  symbol: string;
  currentFile?: string;
  currentContent?: string;
  cursorLine?: number;
  rootDir?: string | null;
}): Promise<SymbolInspectInfo | null> {
  if (!isTauriRuntime()) return null;
  return invoke<SymbolInspectInfo | null>("inspect_symbol_info", {
    symbol: params.symbol,
    currentFile: params.currentFile ?? null,
    currentContent: params.currentContent ?? null,
    cursorLine: params.cursorLine ?? null,
    rootDir: params.rootDir ?? null,
  });
}

export async function watchDirectory(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("watch_directory", { path });
}

export async function listenFsChanges(callback: (root: string) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("fs-changed", (event) => {
    callback(event.payload);
  });
}

export async function loadScratchpads(): Promise<ScratchItem[]> {
  if (!isTauriRuntime()) {
    try {
      const raw = localStorage.getItem("notepadpro_scratchpads");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
  return invoke<ScratchItem[]>("load_scratchpads");
}

export async function saveScratchpads(items: ScratchItem[]): Promise<void> {
  if (!isTauriRuntime()) {
    localStorage.setItem("notepadpro_scratchpads", JSON.stringify(items));
    return;
  }
  return invoke<void>("save_scratchpads", { items });
}

export async function upsertScratchpadItem(item: ScratchItem): Promise<ScratchItem[]> {
  if (!isTauriRuntime()) {
    const cur = await loadScratchpads();
    const idx = cur.findIndex((s) => s.id === item.id);
    const next = idx >= 0 ? cur.map((s) => (s.id === item.id ? item : s)) : [item, ...cur];
    localStorage.setItem("notepadpro_scratchpads", JSON.stringify(next));
    return next;
  }
  return invoke<ScratchItem[]>("upsert_scratchpad_item", { item });
}

export async function deleteScratchpadItems(ids: string[]): Promise<ScratchItem[]> {
  if (!isTauriRuntime()) {
    const cur = await loadScratchpads();
    const idSet = new Set(ids);
    const next = cur.filter((s) => !idSet.has(s.id));
    localStorage.setItem("notepadpro_scratchpads", JSON.stringify(next));
    return next;
  }
  return invoke<ScratchItem[]>("delete_scratchpad_items", { ids });
}

export async function listenScratchpadsUpdated(callback: () => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen("scratchpads-updated", () => callback());
}

export async function saveUnsavedWhiteboard(id: string, content: string): Promise<number> {
  if (!isTauriRuntime()) return content.length;
  return invoke<number>("save_unsaved_whiteboard", { id, content });
}

export async function loadUnsavedWhiteboard(id: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>("load_unsaved_whiteboard", { id });
}

export async function deleteUnsavedWhiteboard(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("delete_unsaved_whiteboard", { id });
}

export async function promoteScratchToVault(
  title: string,
  content: string,
  targetDir: string
): Promise<string> {
  return invoke<string>("promote_scratch_to_vault", { title, content, targetDir });
}

export async function openNewWindow(params: {
  filePath?: string;
  vaultPath?: string;
  title?: string;
}): Promise<string> {
  return invoke<string>("open_new_window", {
    filePath: params.filePath ?? null,
    vaultPath: params.vaultPath ?? null,
    title: params.title ?? null,
  });
}

// Office L1 View & Lossless Edit Engine commands (.docx / .pptx)
export async function readDocxDocument(path: string): Promise<DocxDocument> {
  return invoke<DocxDocument>("read_docx_document", { path });
}

export async function saveDocxEdits(
  sourcePath: string,
  targetPath: string,
  edits: DocxParagraphEdit[]
): Promise<void> {
  return invoke<void>("save_docx_edits", { sourcePath, targetPath, edits });
}

export async function readPptxPresentation(path: string): Promise<PptxPresentation> {
  return invoke<PptxPresentation>("read_pptx_presentation", { path });
}

export async function savePptxEdits(
  sourcePath: string,
  targetPath: string,
  request: PptxSaveRequest
): Promise<void> {
  return invoke<void>("save_pptx_edits", { sourcePath, targetPath, request });
}

export async function openPathExternally(path: string): Promise<void> {
  if (!isTauriRuntime()) return;
  const { openPath } = await import("@tauri-apps/plugin-opener");
  await openPath(path);
}

// Wireless Mobile / Tablet LAN Whiteboard Sync
export interface WhiteboardSyncCandidate {
  label: string;
  iface: string;
  ip: string;
  url: string;
  qrSvg: string;
  recommended: boolean;
  isHotspot: boolean;
}

export interface WhiteboardSyncInfo {
  url: string;
  ip: string;
  port: number;
  token: string;
  qrSvg: string;
  candidates: WhiteboardSyncCandidate[];
  supportsAutoHotspot: boolean;
}

export interface HotspotActionResult {
  started: boolean;
  openedSettings: boolean;
  ssid?: string | null;
  password?: string | null;
  wifiQrSvg?: string | null;
  message: string;
}

export async function startWhiteboardSync(
  initialBoardJson: string
): Promise<WhiteboardSyncInfo> {
  return invoke<WhiteboardSyncInfo>("start_whiteboard_sync", {
    initialBoardJson,
  });
}

export async function refreshWhiteboardSyncCandidates(): Promise<WhiteboardSyncCandidate[]> {
  if (!isTauriRuntime()) return [];
  return invoke<WhiteboardSyncCandidate[]>("refresh_whiteboard_sync_candidates");
}

export async function openSystemHotspot(): Promise<HotspotActionResult> {
  return invoke<HotspotActionResult>("open_system_hotspot");
}

export async function closeSystemHotspot(): Promise<HotspotActionResult> {
  return invoke<HotspotActionResult>("close_system_hotspot");
}

export async function pushWhiteboardSyncState(boardJson: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("push_whiteboard_sync_state", { boardJson });
}

export async function stopWhiteboardSync(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>("stop_whiteboard_sync");
}

export async function listenWhiteboardSyncClients(
  callback: (count: number) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<number>("wb-sync-clients", (e) => callback(e.payload));
}

export async function listenWhiteboardSyncEvents(
  callback: (rawJson: string) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<string>("wb-sync-event", (e) => callback(e.payload));
}

// ==================== Plugin System & Controlled VCS / Diff Bridge ====================

export interface PluginManifest {
  id: string;
  name: string;
  nameEn?: string | null;
  version: string;
  description: string;
  descriptionEn?: string | null;
  author: string;
  entry: string;
  style?: string | null;
  permissions: string[];
  category?: string | null;
  icon?: string | null;
}

export interface InstalledPluginPayload {
  manifest: PluginManifest;
  enabled: boolean;
  source: "official" | "community" | "local" | string;
  devSourcePath?: string | null;
  installedAt: number;
  code: string;
  css?: string | null;
  sizeBytes: number;
}

export interface VcsExecResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
  missingCli: boolean;
}

export interface VcsProbeResult {
  available: boolean;
  resolvedPath?: string | null;
  version?: string | null;
  os: string;
  searchedPaths: string[];
  installCmd: string;
}

export interface DirCompareItem {
  relPath: string;
  status: "same" | "modified" | "left_only" | "right_only" | string;
  leftPath?: string | null;
  rightPath?: string | null;
  leftSize: number;
  rightSize: number;
}

export async function pluginListInstalled(): Promise<InstalledPluginPayload[]> {
  if (!isTauriRuntime()) return [];
  return invoke<InstalledPluginPayload[]>("plugin_list_installed");
}

export async function pluginInstallFiles(params: {
  manifestJson: string;
  code: string;
  css?: string | null;
  source: string;
}): Promise<InstalledPluginPayload> {
  return invoke<InstalledPluginPayload>("plugin_install_files", params);
}

export async function pluginInstallFromZip(
  zipPath: string,
  source = "local"
): Promise<InstalledPluginPayload> {
  return invoke<InstalledPluginPayload>("plugin_install_from_zip", { zipPath, source });
}

export async function pluginInstallFromZipBase64(
  zipBase64: string,
  source = "community"
): Promise<InstalledPluginPayload> {
  return invoke<InstalledPluginPayload>("plugin_install_from_zip_base64", {
    zipBase64,
    source,
  });
}

export async function pluginInstallFromFolder(
  folderPath: string
): Promise<InstalledPluginPayload> {
  return invoke<InstalledPluginPayload>("plugin_install_from_folder", { folderPath });
}

export async function pluginReloadLocal(
  pluginId: string
): Promise<InstalledPluginPayload> {
  return invoke<InstalledPluginPayload>("plugin_reload_local", { pluginId });
}

export async function pluginSetEnabled(
  pluginId: string,
  enabled: boolean
): Promise<void> {
  return invoke<void>("plugin_set_enabled", { pluginId, enabled });
}

export async function pluginUninstall(pluginId: string): Promise<void> {
  return invoke<void>("plugin_uninstall", { pluginId });
}

export async function pluginVcsProbe(
  kind: "git" | "svn",
  customBin?: string | null
): Promise<VcsProbeResult> {
  return invoke<VcsProbeResult>("plugin_vcs_probe", {
    kind,
    customBin: customBin?.trim() ? customBin.trim() : null,
  });
}

export async function pluginVcsExec(
  kind: "git" | "svn",
  cwd: string,
  subcommand: string,
  args: string[] = [],
  customBin?: string | null
): Promise<VcsExecResult> {
  return invoke<VcsExecResult>("plugin_vcs_exec", {
    kind,
    cwd,
    subcommand,
    args,
    customBin: customBin?.trim() ? customBin.trim() : null,
  });
}

export async function pluginCompareDirs(
  leftDir: string,
  rightDir: string
): Promise<DirCompareItem[]> {
  return invoke<DirCompareItem[]>("plugin_compare_dirs", { leftDir, rightDir });
}

export interface ZipEntryPayload {
  name: string;
  isBinary: boolean;
  text?: string | null;
  base64?: string | null;
}

export interface ZipWriteEntry {
  name: string;
  text?: string | null;
  base64?: string | null;
}

export async function pluginZipReadEntries(
  path: string,
  includeBinary = false
): Promise<ZipEntryPayload[]> {
  return invoke<ZipEntryPayload[]>("plugin_zip_read_entries", {
    path,
    includeBinary,
  });
}

export async function pluginZipWriteEntries(params: {
  targetPath: string;
  entries: ZipWriteEntry[];
  baseZipPath?: string | null;
  deleteEntries?: string[] | null;
}): Promise<number> {
  return invoke<number>("plugin_zip_write_entries", {
    targetPath: params.targetPath,
    entries: params.entries,
    baseZipPath: params.baseZipPath ?? null,
    deleteEntries: params.deleteEntries ?? null,
  });
}

// ==================== Universal Non-Destructive Review Layer ====================

const REVIEW_LOCAL_PREFIX = "notepadpro_review_v1:";

export async function reviewLoad(targetKey: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    try {
      return localStorage.getItem(REVIEW_LOCAL_PREFIX + targetKey);
    } catch {
      return null;
    }
  }
  return invoke<string | null>("review_load", { targetKey });
}

export async function reviewSave(targetKey: string, payloadJson: string): Promise<void> {
  if (!isTauriRuntime()) {
    try {
      const parsed = JSON.parse(payloadJson) as { strokes?: unknown[]; comments?: unknown[] };
      if (!parsed.strokes?.length && !parsed.comments?.length) {
        localStorage.removeItem(REVIEW_LOCAL_PREFIX + targetKey);
      } else {
        localStorage.setItem(REVIEW_LOCAL_PREFIX + targetKey, payloadJson);
      }
    } catch {
      // ignore
    }
    return;
  }
  return invoke<void>("review_save", { targetKey, payloadJson });
}

export async function reviewDelete(targetKey: string): Promise<void> {
  if (!isTauriRuntime()) {
    try {
      localStorage.removeItem(REVIEW_LOCAL_PREFIX + targetKey);
    } catch {
      // ignore
    }
    return;
  }
  return invoke<void>("review_delete", { targetKey });
}

export async function reviewListSummaries(): Promise<import("../types").ReviewSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<import("../types").ReviewSummary[]>("review_list_summaries");
}

export async function reviewFileFingerprint(path: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<string>("review_file_fingerprint", { path });
  } catch {
    return null;
  }
}
