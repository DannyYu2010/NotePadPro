import {
  getPathKind,
  listenMysqlSqlFileProgress,
  mysqlBrowseTable,
  mysqlCancelQuery,
  mysqlConnect,
  mysqlDeleteRows,
  mysqlDisconnect,
  mysqlExecSqlFile,
  mysqlExecuteSql,
  mysqlInsertRow,
  mysqlListDatabases,
  mysqlListTables,
  mysqlPreviewSqlFile,
  mysqlReadFullCell,
  mysqlTableExactCount,
  mysqlTableSchema,
  mysqlTestConnection,
  mysqlUpdateRow,
  packetClose,
  packetDetail,
  packetFollowTcp,
  packetOpen,
  packetQuery,
  pickFilesDialog,
  pickFolderDialog,
  pluginCompareDirs,
  pluginVcsExec,
  pluginVcsProbe,
  pluginZipReadEntries,
  pluginZipWriteEntries,
  readFileBase64,
  readTextFile,
  saveBinaryBase64,
  saveFileDialog,
  writeTextFile,
  type DirCompareItem,
  type InstalledPluginPayload,
  type MysqlBrowseParams,
  type MysqlColVal,
  type MysqlConnConfig,
  type MysqlExecSqlFileParams,
  type MysqlSqlFileProgress,
  type VcsExecResult,
  type VcsProbeResult,
  type ZipEntryPayload,
  type ZipWriteEntry,
} from "../api/tauri";
import type { OpenTab } from "../types";

export const PLUGIN_SAFE_MODE_KEY = "notepadpro_plugin_safe_mode";

export interface PluginToolbarAction {
  pluginId: string;
  id: string;
  label: string;
  icon?: string;
  onClick: () => void;
}

export type PluginContextScope = "sidebar-file" | "sidebar-dir" | "editor" | "tab";

export interface PluginContextTarget {
  scope: PluginContextScope;
  path?: string;
  name?: string;
  ext?: string;
  isDir?: boolean;
  tabId?: string;
  content?: string;
}

export interface PluginContextMenuAction {
  pluginId: string;
  id: string;
  label: string;
  icon?: string;
  scopes: PluginContextScope[];
  extensions?: string[];
  onClick: (target: PluginContextTarget) => void | Promise<void>;
}

export interface PluginPanelDef {
  pluginId: string;
  id: string;
  title: string;
  render: (container: HTMLElement) => void | (() => void);
}

export interface PluginFileContext {
  tabId: string;
  filePath?: string;
  title: string;
  ext: string;
  setDirty: (dirty: boolean) => void;
  updateFilePath: (newPath: string) => void;
}

export interface PluginFileHandlerDef {
  pluginId: string;
  id: string;
  extensions: string[];
  render: (container: HTMLElement, fileCtx: PluginFileContext) => void | (() => void);
}

export interface PluginVimConfigPatch {
  vimMode?: boolean;
  vimRelativeNumbers?: boolean;
  vimJkEscape?: boolean;
}

export interface PluginHostBridge {
  isZh: () => boolean;
  notify: (msg: string) => void;
  getActiveTab: () => OpenTab | null;
  getOpenTabs: () => OpenTab[];
  updateActiveContent: (next: string) => void;
  getActiveSelection?: () => string;
  replaceActiveSelection?: (next: string) => boolean;
  openFile: (path: string) => Promise<void>;
  createTab: (title: string, content: string, ext?: string) => void;
  openPluginPanelTab: (pluginId: string, panelId: string, title: string) => void;
  closePluginTabs: (pluginId: string) => void;
  getWorkspaceRootDir: () => string | null;
  openWorkspaceFolder?: (dir: string) => void;
  getVimConfig?: () => Required<PluginVimConfigPatch>;
  setVimConfig?: (patch: PluginVimConfigPatch) => void;
}

interface ActivePluginRecord {
  id: string;
  module: { deactivate?: () => void };
  styleEl: HTMLStyleElement | null;
}

export function loadPluginSafeMode(): boolean {
  try {
    return localStorage.getItem(PLUGIN_SAFE_MODE_KEY) === "true";
  } catch {
    return false;
  }
}

export function savePluginSafeMode(enabled: boolean): void {
  try {
    localStorage.setItem(PLUGIN_SAFE_MODE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore
  }
}

export class PluginRuntime {
  private bridge: PluginHostBridge;
  private active = new Map<string, ActivePluginRecord>();
  private actions: PluginToolbarAction[] = [];
  private contextActions: PluginContextMenuAction[] = [];
  private panels = new Map<string, PluginPanelDef>();
  private fileHandlers: PluginFileHandlerDef[] = [];
  private listeners = new Set<() => void>();

  constructor(bridge: PluginHostBridge) {
    this.bridge = bridge;
  }

  public updateBridge(bridge: PluginHostBridge): void {
    this.bridge = bridge;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.listeners.forEach((fn) => fn());
  }

  public getToolbarActions(): PluginToolbarAction[] {
    return [...this.actions];
  }

  public getContextMenuActions(
    scope: PluginContextScope,
    ext?: string
  ): PluginContextMenuAction[] {
    const lowExt = (ext || "").toLowerCase();
    return this.contextActions.filter((a) => {
      if (!a.scopes.includes(scope)) return false;
      if (a.extensions && a.extensions.length > 0) {
        return lowExt !== "" && a.extensions.includes(lowExt);
      }
      return true;
    });
  }

  public getPanel(panelId: string): PluginPanelDef | null {
    return this.panels.get(panelId) ?? null;
  }

  public getPanelsByPlugin(pluginId: string): PluginPanelDef[] {
    return Array.from(this.panels.values()).filter((p) => p.pluginId === pluginId);
  }

  public getFileHandler(ext: string): PluginFileHandlerDef | null {
    const low = (ext || "").toLowerCase().replace(/^\./, "");
    if (!low) return null;
    for (let i = this.fileHandlers.length - 1; i >= 0; i--) {
      if (this.fileHandlers[i].extensions.includes(low)) {
        return this.fileHandlers[i];
      }
    }
    return null;
  }

  public isActive(pluginId: string): boolean {
    return this.active.has(pluginId);
  }

  private requirePerm(pluginId: string, perms: Set<string>, needed: string): void {
    if (!perms.has(needed)) {
      throw new Error(`插件「${pluginId}」未声明所需权限: ${needed}`);
    }
  }

  private createContext(payload: InstalledPluginPayload) {
    const pluginId = payload.manifest.id;
    const perms = new Set(payload.manifest.permissions || []);
    const storagePrefix = `notepadpro_pstore_${pluginId}_`;

    return {
      pluginId,
      manifest: payload.manifest,
      get isZh() {
        return true; // overridden via getter below
      },
      ui: {
        notify: (msg: string) => this.bridge.notify(msg),
        registerToolbarAction: (action: {
          id: string;
          label: string;
          icon?: string;
          onClick: () => void;
        }) => {
          this.requirePerm(pluginId, perms, "ui:action");
          const fullId = `${pluginId}:${action.id}`;
          this.actions = [
            ...this.actions.filter((a) => a.id !== fullId),
            {
              pluginId,
              id: fullId,
              label: action.label,
              icon: action.icon,
              onClick: action.onClick,
            },
          ];
          this.emit();
        },
        registerContextMenuAction: (action: {
          id: string;
          label: string;
          icon?: string;
          scopes: PluginContextScope[];
          extensions?: string[];
          onClick: (target: PluginContextTarget) => void | Promise<void>;
        }) => {
          this.requirePerm(pluginId, perms, "ui:action");
          const fullId = `${pluginId}:${action.id}`;
          this.contextActions = [
            ...this.contextActions.filter((a) => a.id !== fullId),
            {
              pluginId,
              id: fullId,
              label: action.label,
              icon: action.icon,
              scopes: action.scopes,
              extensions: action.extensions?.map((e) => e.toLowerCase()),
              onClick: action.onClick,
            },
          ];
          this.emit();
        },
        registerPanel: (panel: {
          id: string;
          title: string;
          render: (container: HTMLElement) => void | (() => void);
        }) => {
          this.requirePerm(pluginId, perms, "ui:panel");
          this.panels.set(panel.id, {
            pluginId,
            id: panel.id,
            title: panel.title,
            render: panel.render,
          });
          this.emit();
        },
        registerFileHandler: (handler: {
          id: string;
          extensions: string[];
          render: (container: HTMLElement, fileCtx: PluginFileContext) => void | (() => void);
        }) => {
          this.requirePerm(pluginId, perms, "ui:panel");
          const fullId = `${pluginId}:${handler.id}`;
          this.fileHandlers = [
            ...this.fileHandlers.filter((h) => h.id !== fullId),
            {
              pluginId,
              id: fullId,
              extensions: handler.extensions.map((e) => e.toLowerCase().replace(/^\./, "")),
              render: handler.render,
            },
          ];
          this.emit();
        },
        openPanel: (panelId: string) => {
          const def = this.panels.get(panelId);
          if (!def) {
            this.bridge.notify(`未找到插件面板: ${panelId}`);
            return;
          }
          this.bridge.openPluginPanelTab(pluginId, def.id, def.title);
        },
      },
      editor: {
        getActiveTab: () => {
          this.requirePerm(pluginId, perms, "editor:read");
          return this.bridge.getActiveTab();
        },
        getOpenTabs: () => {
          this.requirePerm(pluginId, perms, "editor:read");
          return this.bridge.getOpenTabs();
        },
        getContent: () => {
          this.requirePerm(pluginId, perms, "editor:read");
          return this.bridge.getActiveTab()?.content ?? "";
        },
        setContent: (next: string) => {
          this.requirePerm(pluginId, perms, "editor:write");
          this.bridge.updateActiveContent(next);
        },
        getSelection: () => {
          this.requirePerm(pluginId, perms, "editor:read");
          return this.bridge.getActiveSelection?.() ?? "";
        },
        replaceSelection: (next: string) => {
          this.requirePerm(pluginId, perms, "editor:write");
          return this.bridge.replaceActiveSelection?.(next) ?? false;
        },
        openFile: async (path: string) => {
          this.requirePerm(pluginId, perms, "editor:read");
          await this.bridge.openFile(path);
        },
        createTab: (title: string, content: string, ext = "txt") => {
          this.requirePerm(pluginId, perms, "editor:write");
          this.bridge.createTab(title, content, ext);
        },
        getVimConfig: () => {
          return (
            this.bridge.getVimConfig?.() ?? {
              vimMode: false,
              vimRelativeNumbers: true,
              vimJkEscape: true,
            }
          );
        },
        setVimConfig: (patch: PluginVimConfigPatch) => {
          this.requirePerm(pluginId, perms, "editor:write");
          this.bridge.setVimConfig?.(patch);
        },
      },
      workspace: {
        getRootDir: () => this.bridge.getWorkspaceRootDir(),
        openFolder: (dir: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          this.bridge.openWorkspaceFolder?.(dir);
        },
        getPathKind: async (path: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return getPathKind(path);
        },
        pickFile: async (title = "选择文件", extensions?: string[]) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          const picked = await pickFilesDialog(title, extensions, false);
          return picked?.[0] ?? null;
        },
        pickFiles: async (title = "选择文件", extensions?: string[]) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return (await pickFilesDialog(title, extensions, true)) ?? [];
        },
        saveFile: async (
          title = "保存文件",
          defaultName?: string,
          extensions?: string[]
        ) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return saveFileDialog(title, defaultName, extensions);
        },
        pickFolder: async (title = "选择目录") => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return pickFolderDialog(title);
        },
        readFile: async (path: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          const res = await readTextFile(path);
          return res.content;
        },
        readFileWithMeta: async (path: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return readTextFile(path);
        },
        readFileBase64: async (path: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return readFileBase64(path);
        },
        writeFileBase64: async (path: string, dataUrlOrBase64: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          await saveBinaryBase64(path, dataUrlOrBase64);
        },
        writeFile: async (
          path: string,
          content: string,
          encoding = "UTF-8",
          lineEnding = "LF"
        ) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          await writeTextFile(path, content, encoding, lineEnding, false);
          window.dispatchEvent(new Event("np-workspace-mutated"));
        },
        compareDirs: async (leftDir: string, rightDir: string): Promise<DirCompareItem[]> => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return pluginCompareDirs(leftDir, rightDir);
        },
      },
      office: {
        readZip: async (
          path: string,
          includeBinary = false
        ): Promise<ZipEntryPayload[]> => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return pluginZipReadEntries(path, includeBinary);
        },
        writeZip: async (params: {
          targetPath: string;
          entries: ZipWriteEntry[];
          baseZipPath?: string | null;
          deleteEntries?: string[] | null;
        }): Promise<number> => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return pluginZipWriteEntries(params);
        },
      },
      packet: {
        open: async (path: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return packetOpen(path);
        },
        query: async (params: {
          path: string;
          filter?: string;
          offset?: number;
          limit?: number;
        }) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return packetQuery(params);
        },
        detail: async (path: string, packetNo: number) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return packetDetail(path, packetNo);
        },
        followTcp: async (path: string, packetNo: number) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return packetFollowTcp(path, packetNo);
        },
        close: async (path: string) => {
          this.requirePerm(pluginId, perms, "fs:workspace");
          return packetClose(path);
        },
      },
      mysql: {
        testConnection: async (config: MysqlConnConfig) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlTestConnection(config);
        },
        connect: async (config: MysqlConnConfig) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlConnect(config);
        },
        disconnect: async (connId: string) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlDisconnect(connId);
        },
        listDatabases: async (connId: string) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlListDatabases(connId);
        },
        listTables: async (connId: string, database: string) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlListTables(connId, database);
        },
        tableSchema: async (connId: string, database: string, table: string) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlTableSchema(connId, database, table);
        },
        browseTable: async (params: MysqlBrowseParams) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlBrowseTable(params);
        },
        exactCount: async (params: {
          connId: string;
          database: string;
          table: string;
          whereClause?: string | null;
          cancelId?: string | null;
        }) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlTableExactCount(params);
        },
        readFullCell: async (params: {
          connId: string;
          database: string;
          table: string;
          column: string;
          whereKeys: MysqlColVal[];
        }) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlReadFullCell(params);
        },
        insertRow: async (params: {
          connId: string;
          database: string;
          table: string;
          values: MysqlColVal[];
        }) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlInsertRow(params);
        },
        updateRow: async (params: {
          connId: string;
          database: string;
          table: string;
          updates: MysqlColVal[];
          whereKeys: MysqlColVal[];
          limitOne: boolean;
        }) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlUpdateRow(params);
        },
        deleteRows: async (params: {
          connId: string;
          database: string;
          table: string;
          rowsWhere: MysqlColVal[][];
          limitOne: boolean;
        }) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlDeleteRows(params);
        },
        executeSql: async (params: {
          connId: string;
          database?: string | null;
          sql: string;
          maxRows?: number | null;
          maxCellChars?: number | null;
          stopOnError?: boolean | null;
          cancelId?: string | null;
        }) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlExecuteSql(params);
        },
        cancelQuery: async (cancelId: string) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlCancelQuery(cancelId);
        },
        previewSqlFile: async (path: string) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlPreviewSqlFile(path);
        },
        execSqlFile: async (params: MysqlExecSqlFileParams) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return mysqlExecSqlFile(params);
        },
        onSqlFileProgress: async (callback: (progress: MysqlSqlFileProgress) => void) => {
          this.requirePerm(pluginId, perms, "db:mysql");
          return listenMysqlSqlFileProgress(callback);
        },
      },
      vcs: {
        probe: async (kind: "git" | "svn", customBin?: string | null): Promise<VcsProbeResult> => {
          this.requirePerm(pluginId, perms, kind === "git" ? "vcs:git" : "vcs:svn");
          return pluginVcsProbe(kind, customBin);
        },
        git: async (
          cwd: string,
          subcommand: string,
          args: string[] = [],
          customBin?: string | null
        ): Promise<VcsExecResult> => {
          this.requirePerm(pluginId, perms, "vcs:git");
          const res = await pluginVcsExec("git", cwd, subcommand, args, customBin);
          if (
            ["checkout", "switch", "pull", "reset", "revert", "merge", "stash", "restore"].includes(
              subcommand.toLowerCase()
            )
          ) {
            window.dispatchEvent(new Event("np-workspace-mutated"));
          }
          return res;
        },
        svn: async (
          cwd: string,
          subcommand: string,
          args: string[] = [],
          customBin?: string | null
        ): Promise<VcsExecResult> => {
          this.requirePerm(pluginId, perms, "vcs:svn");
          const res = await pluginVcsExec("svn", cwd, subcommand, args, customBin);
          if (["update", "revert", "checkout", "switch", "merge"].includes(subcommand.toLowerCase())) {
            window.dispatchEvent(new Event("np-workspace-mutated"));
          }
          return res;
        },
      },
      storage: {
        get: (key: string) => {
          try {
            const raw = localStorage.getItem(storagePrefix + key);
            return raw ? JSON.parse(raw) : null;
          } catch {
            return null;
          }
        },
        set: (key: string, val: unknown) => {
          try {
            localStorage.setItem(storagePrefix + key, JSON.stringify(val));
          } catch {
            // ignore
          }
        },
        clear: () => {
          try {
            Object.keys(localStorage)
              .filter((k) => k.startsWith(storagePrefix))
              .forEach((k) => localStorage.removeItem(k));
          } catch {
            // ignore
          }
        },
      },
    };
  }

  public async activatePlugin(payload: InstalledPluginPayload): Promise<void> {
    const id = payload.manifest.id;
    this.deactivatePlugin(id, false);

    // Inject optional CSS scoped cleanly by attribute
    let styleEl: HTMLStyleElement | null = null;
    if (payload.css && payload.css.trim()) {
      styleEl = document.createElement("style");
      styleEl.setAttribute("data-np-plugin", id);
      styleEl.textContent = payload.css;
      document.head.appendChild(styleEl);
    }

    const blob = new Blob([payload.code], { type: "text/javascript" });
    const blobUrl = URL.createObjectURL(blob);
    try {
      const mod = await import(/* @vite-ignore */ blobUrl);
      const ctx = this.createContext(payload);
      Object.defineProperty(ctx, "isZh", {
        get: () => this.bridge.isZh(),
      });
      if (typeof mod.activate === "function") {
        await mod.activate(ctx);
      }
      this.active.set(id, { id, module: mod, styleEl });
      this.emit();
    } catch (err) {
      if (styleEl) styleEl.remove();
      throw err;
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  public deactivatePlugin(pluginId: string, closeTabs = true): void {
    const rec = this.active.get(pluginId);
    if (rec) {
      try {
        rec.module.deactivate?.();
      } catch {
        // ignore plugin cleanup errors
      }
      if (rec.styleEl) {
        rec.styleEl.remove();
      }
      this.active.delete(pluginId);
    }
    this.actions = this.actions.filter((a) => a.pluginId !== pluginId);
    this.contextActions = this.contextActions.filter((a) => a.pluginId !== pluginId);
    this.fileHandlers = this.fileHandlers.filter((h) => h.pluginId !== pluginId);
    for (const [panelId, def] of Array.from(this.panels.entries())) {
      if (def.pluginId === pluginId) {
        this.panels.delete(panelId);
      }
    }
    if (closeTabs) {
      this.bridge.closePluginTabs(pluginId);
    }
    this.emit();
  }

  public deactivateAll(): void {
    for (const id of Array.from(this.active.keys())) {
      this.deactivatePlugin(id, true);
    }
  }

  public clearPluginStorage(pluginId: string): void {
    const prefix = `notepadpro_pstore_${pluginId}_`;
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(prefix))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
  }
}
