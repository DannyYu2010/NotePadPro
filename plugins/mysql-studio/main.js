// MySQL Studio v1.0.0 — High-performance MySQL / MariaDB / OceanBase plugin for NotePadPro (MIT)

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtBytes(n) {
  if (n == null || Number.isNaN(n)) return "";
  if (n >= 1024 * 1024 * 1024) return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
  if (n >= 1024) return (n / 1024).toFixed(1) + " KB";
  return n + " B";
}

function fmtApproxRows(n) {
  if (n == null || Number.isNaN(n)) return "";
  if (n >= 100_000_000) return "~" + (n / 100_000_000).toFixed(2) + "亿";
  if (n >= 1_000_000) return "~" + (n / 1_000_000).toFixed(1) + "M";
  if (n >= 10_000) return "~" + (n / 1000).toFixed(1) + "K";
  return "~" + n.toLocaleString();
}

function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function csvEscape(v) {
  const s = String(v ?? "");
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function sqlLiteral(cell) {
  if (!cell || cell.isNull) return "NULL";
  if (cell.isBinary) return cell.value;
  return `'${String(cell.value).replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
}

function exportResultText(res, format, tableName = "query_result") {
  const cols = res.columns || [];
  const rows = res.rows || [];
  if (format === "csv") {
    const header = cols.map((c) => csvEscape(c.name)).join(",");
    const lines = rows.map((r) => r.map((c) => (c.isNull ? "" : csvEscape(c.value))).join(","));
    return [header, ...lines].join("\n");
  }
  if (format === "json") {
    const objs = rows.map((r) => {
      const o = {};
      cols.forEach((c, idx) => {
        const cell = r[idx];
        o[c.name] = !cell || cell.isNull ? null : cell.value;
      });
      return o;
    });
    return JSON.stringify(objs, null, 2);
  }
  // SQL INSERT
  const colList = cols.map((c) => `\`${c.name.replace(/`/g, "``")}\``).join(", ");
  const tbl = `\`${tableName.replace(/`/g, "``")}\``;
  return rows
    .map((r) => `INSERT INTO ${tbl} (${colList}) VALUES (${r.map((c) => sqlLiteral(c)).join(", ")});`)
    .join("\n");
}

// Pending external SQL file dropped or launched via context menu before panel mounts
let pendingExternalSqlFiles = [];
let activePanelController = null;

function mountMysqlStudio(ctx, container) {
  const isZh = () => ctx.isZh;
  const T = (zh, en) => (isZh() ? zh : en);

  if (!ctx.mysql) {
    container.innerHTML = `
      <div class="np-my-root">
        <div class="np-my-empty">
          <div style="font-size:28px">🗄️</div>
          <div style="font-size:14px;font-weight:700;color:var(--text-primary)">
            ${escHtml(T("需要更新 NotePadPro 主程序以启用原生 MySQL 引擎", "NotePadPro Update Required for Native MySQL Engine"))}
          </div>
          <div style="max-width:440px;line-height:1.6">
            ${escHtml(
              T(
                "当前版本的主程序尚未包含原生 Rust MySQL/MariaDB/OceanBase 驱动接口（db:mysql）。请升级至最新版 NotePadPro 后重新打开本插件。",
                "This host build does not yet include the native Rust MySQL/MariaDB/OceanBase bridge (db:mysql). Please update NotePadPro to the latest version."
              )
            )}
          </div>
        </div>
      </div>`;
    return;
  }

  let destroyed = false;
  let unlistenProgress = null;

  const loadProfiles = () => {
    const raw = ctx.storage.get("profiles");
    return Array.isArray(raw) ? raw : [];
  };
  const saveProfiles = (list) => ctx.storage.set("profiles", list);

  const loadHistory = () => {
    const raw = ctx.storage.get("sql_history");
    return Array.isArray(raw) ? raw : [];
  };
  const pushHistory = (sqlText) => {
    const trimmed = String(sqlText || "").trim();
    if (!trimmed) return;
    const prev = loadHistory().filter((s) => s !== trimmed);
    prev.unshift(trimmed);
    ctx.storage.set("sql_history", prev.slice(0, 30));
  };

  const state = {
    profiles: loadProfiles(),
    activeProfileId: null,
    connectedInfo: null, // MysqlConnectResult
    connectingId: null,
    databases: [],
    selectedDb: "",
    tables: [],
    tableFilter: "",
    loadingTables: false,
    selectedTable: "",

    // Tabs: 'data' | 'schema' | 'query' | 'sqlfile'
    activeTab: "data",

    // Table schema & browse state
    schema: null,
    browseResult: null,
    browseLoading: false,
    browseError: "",
    browseCancelId: null,
    page: 1,
    pageSize: 100,
    whereClause: "",
    orderBy: "",
    orderDir: "ASC",
    selectedRows: new Set(),
    exactCount: null, // { count, elapsedMs }
    exactCountLoading: false,
    exactCountCancelId: null,

    // SQL Console
    sqlText: "SELECT VERSION() AS version, DATABASE() AS current_db, NOW() AS server_time;",
    sqlMaxRows: 2000,
    sqlStopOnError: true,
    sqlRunning: false,
    sqlCancelId: null,
    sqlBatch: null,
    sqlError: "",
    sqlResultIdx: 0,

    // Drag & Drop SQL File Runner
    sqlFilesQueue: [], // Array of MysqlSqlFilePreview
    sqlFileStopOnError: true,
    sqlFileUseTx: false,
    autoRunOnDrop: Boolean(ctx.storage.get("auto_run_drop")),
    sqlFileRunning: false,
    sqlFileCancelId: null,
    sqlFileProgress: null,
    sqlFileResults: [], // Array of MysqlSqlFileResult
    sqlFileError: "",

    // Modal: null | { type: 'conn', draft, testing, testMsg, testOk } | { type: 'insert', values, nulls, saving, error } | { type: 'editRow', rowIdx, values, nulls, loadingCol, saving, error } | { type: 'cell', rowIdx, colIdx, colName, isNull, isBinary, byteLen, value, loading, editable, saving, error } | { type: 'confirmDelete', count }
    modal: null,
  };

  const getActiveProfile = () =>
    state.profiles.find((p) => p.id === state.activeProfileId) || null;

  const getSinglePk = () => {
    if (state.schema && state.schema.primaryKeys && state.schema.primaryKeys.length === 1) {
      return state.schema.primaryKeys[0];
    }
    return null;
  };

  const buildRowWhereKeys = (rowIdx) => {
    const res = state.browseResult;
    if (!res || !res.rows[rowIdx]) return { keys: [], limitOne: true };
    const row = res.rows[rowIdx];
    const colIndexByName = new Map();
    res.columns.forEach((c, idx) => colIndexByName.set(c.name, idx));

    const pks = state.schema?.primaryKeys || [];
    if (pks.length > 0 && pks.every((pk) => colIndexByName.has(pk))) {
      const keys = pks.map((pk) => {
        const cell = row[colIndexByName.get(pk)];
        return { column: pk, value: cell.isNull ? null : cell.value };
      });
      return { keys, limitOne: false };
    }

    // Fallback for tables without PK: use all non-truncated, non-binary columns + LIMIT 1
    const keys = [];
    res.columns.forEach((col, idx) => {
      const cell = row[idx];
      if (!cell.truncated && !cell.isBinary) {
        keys.push({ column: col.name, value: cell.isNull ? null : cell.value });
      }
    });
    return { keys, limitOne: true };
  };

  // ==================== Actions ====================

  async function connectProfile(profile) {
    if (!profile) return;
    state.connectingId = profile.id;
    state.browseError = "";
    render();
    try {
      const res = await ctx.mysql.connect({
        id: profile.id,
        host: profile.host,
        port: Number(profile.port) || 3306,
        user: profile.user,
        password: profile.password || "",
        database: profile.database || null,
        sslMode: profile.sslMode || "disabled",
        caCertPath: profile.caCertPath || null,
        connectTimeoutSecs: Number(profile.connectTimeoutSecs) || 8,
        readTimeoutSecs: Number(profile.readTimeoutSecs) || 60,
        writeTimeoutSecs: Number(profile.writeTimeoutSecs) || 60,
      });
      if (destroyed) return;
      state.activeProfileId = profile.id;
      state.connectedInfo = res;
      state.databases = res.databases || [];
      state.selectedDb =
        res.currentDb ||
        profile.database ||
        state.databases.find((d) => !["information_schema", "mysql", "performance_schema", "sys"].includes(d)) ||
        state.databases[0] ||
        "";
      state.selectedTable = "";
      state.schema = null;
      state.browseResult = null;
      state.exactCount = null;
      state.connectingId = null;
      ctx.ui.notify(res.message);
      render();
      if (state.selectedDb) {
        await loadTables(state.selectedDb);
      }
    } catch (err) {
      if (destroyed) return;
      state.connectingId = null;
      ctx.ui.notify(T(`连接失败：${err}`, `Connect failed: ${err}`));
      render();
    }
  }

  async function disconnectCurrent() {
    if (!state.activeProfileId) return;
    const id = state.activeProfileId;
    await ctx.mysql.disconnect(id).catch(() => {});
    state.activeProfileId = null;
    state.connectedInfo = null;
    state.databases = [];
    state.selectedDb = "";
    state.tables = [];
    state.selectedTable = "";
    state.schema = null;
    state.browseResult = null;
    state.exactCount = null;
    state.selectedRows.clear();
    render();
  }

  async function refreshDatabases() {
    if (!state.activeProfileId) return;
    try {
      state.databases = await ctx.mysql.listDatabases(state.activeProfileId);
      if (state.selectedDb && !state.databases.includes(state.selectedDb)) {
        state.selectedDb = state.databases[0] || "";
      }
      render();
      if (state.selectedDb) await loadTables(state.selectedDb);
    } catch (err) {
      ctx.ui.notify(String(err));
    }
  }

  async function loadTables(dbName) {
    if (!state.activeProfileId || !dbName) return;
    state.selectedDb = dbName;
    state.loadingTables = true;
    render();
    try {
      const list = await ctx.mysql.listTables(state.activeProfileId, dbName);
      if (destroyed || state.selectedDb !== dbName) return;
      state.tables = list;
      state.loadingTables = false;
      render();
    } catch (err) {
      if (destroyed) return;
      state.loadingTables = false;
      ctx.ui.notify(T(`加载表列表失败：${err}`, `Failed to list tables: ${err}`));
      render();
    }
  }

  async function openTable(tableName) {
    if (!state.activeProfileId || !state.selectedDb || !tableName) return;
    state.selectedTable = tableName;
    state.page = 1;
    state.whereClause = "";
    state.orderBy = "";
    state.orderDir = "ASC";
    state.selectedRows.clear();
    state.exactCount = null;
    state.browseError = "";
    state.schema = null;
    state.browseResult = null;
    if (state.activeTab !== "schema") {
      state.activeTab = "data";
    }
    state.browseLoading = true;
    render();

    const cid = uid("browse");
    state.browseCancelId = cid;
    try {
      // Load schema and first page in parallel for minimum latency!
      const [schema, data] = await Promise.all([
        ctx.mysql.tableSchema(state.activeProfileId, state.selectedDb, tableName),
        ctx.mysql.browseTable({
          connId: state.activeProfileId,
          database: state.selectedDb,
          table: tableName,
          page: 1,
          pageSize: state.pageSize,
          maxCellChars: 512,
          cancelId: cid,
        }),
      ]);
      if (destroyed || state.selectedTable !== tableName) return;
      state.schema = schema;
      state.browseResult = data;
      state.browseLoading = false;
      state.browseCancelId = null;
      render();
    } catch (err) {
      if (destroyed) return;
      state.browseLoading = false;
      state.browseCancelId = null;
      state.browseError = String(err);
      render();
    }
  }

  async function fetchBrowsePage(opts = {}) {
    if (!state.activeProfileId || !state.selectedDb || !state.selectedTable) return;
    const targetPage = Math.max(1, opts.page ?? state.page);
    const pkCol = getSinglePk();
    let seekCursor = opts.seekCursor ?? null;
    let seekDir = opts.seekDir ?? null;

    // Only use keyset seek if single PK and no non-PK sort column
    const canSeek = pkCol && (!state.orderBy || state.orderBy === pkCol);
    if (!canSeek) {
      seekCursor = null;
      seekDir = null;
    }

    state.browseLoading = true;
    state.browseError = "";
    state.selectedRows.clear();
    const cid = uid("browse");
    state.browseCancelId = cid;
    render();

    try {
      const data = await ctx.mysql.browseTable({
        connId: state.activeProfileId,
        database: state.selectedDb,
        table: state.selectedTable,
        page: targetPage,
        pageSize: state.pageSize,
        whereClause: state.whereClause || null,
        orderBy: state.orderBy || null,
        orderDir: state.orderDir,
        pkCol,
        seekCursor,
        seekDir,
        maxCellChars: 512,
        cancelId: cid,
      });
      if (destroyed) return;
      state.page = targetPage;
      state.browseResult = data;
      state.browseLoading = false;
      state.browseCancelId = null;
      render();
    } catch (err) {
      if (destroyed) return;
      state.browseLoading = false;
      state.browseCancelId = null;
      state.browseError = String(err);
      render();
    }
  }

  function goNextPage() {
    if (!state.browseResult || !state.browseResult.hasMore) return;
    const pkCol = getSinglePk();
    let seekCursor = null;
    if (pkCol && (!state.orderBy || state.orderBy === pkCol) && state.browseResult.rows.length > 0) {
      const pkIdx = state.browseResult.columns.findIndex((c) => c.name === pkCol);
      if (pkIdx >= 0) {
        const lastRow = state.browseResult.rows[state.browseResult.rows.length - 1];
        if (lastRow[pkIdx] && !lastRow[pkIdx].isNull && !lastRow[pkIdx].truncated) {
          seekCursor = lastRow[pkIdx].value;
        }
      }
    }
    fetchBrowsePage({
      page: state.page + 1,
      seekCursor,
      seekDir: seekCursor ? "next" : null,
    });
  }

  function goPrevPage() {
    if (state.page <= 1) return;
    if (state.page === 2) {
      fetchBrowsePage({ page: 1 });
      return;
    }
    const pkCol = getSinglePk();
    let seekCursor = null;
    if (pkCol && (!state.orderBy || state.orderBy === pkCol) && state.browseResult && state.browseResult.rows.length > 0) {
      const pkIdx = state.browseResult.columns.findIndex((c) => c.name === pkCol);
      if (pkIdx >= 0) {
        const firstRow = state.browseResult.rows[0];
        if (firstRow[pkIdx] && !firstRow[pkIdx].isNull && !firstRow[pkIdx].truncated) {
          seekCursor = firstRow[pkIdx].value;
        }
      }
    }
    fetchBrowsePage({
      page: state.page - 1,
      seekCursor,
      seekDir: seekCursor ? "prev" : null,
    });
  }

  async function runExactCount() {
    if (!state.activeProfileId || !state.selectedDb || !state.selectedTable) return;
    if (state.exactCountLoading && state.exactCountCancelId) {
      await ctx.mysql.cancelQuery(state.exactCountCancelId).catch(() => {});
      return;
    }
    const cid = uid("cnt");
    state.exactCountLoading = true;
    state.exactCountCancelId = cid;
    render();
    try {
      const res = await ctx.mysql.exactCount({
        connId: state.activeProfileId,
        database: state.selectedDb,
        table: state.selectedTable,
        whereClause: state.whereClause || null,
        cancelId: cid,
      });
      if (destroyed) return;
      state.exactCount = res;
      state.exactCountLoading = false;
      state.exactCountCancelId = null;
      render();
    } catch (err) {
      if (destroyed) return;
      state.exactCountLoading = false;
      state.exactCountCancelId = null;
      ctx.ui.notify(T(`精确统计失败：${err}`, `Exact count failed: ${err}`));
      render();
    }
  }

  async function openCellModal(rowIdx, colIdx) {
    const res = state.browseResult;
    if (!res || !res.rows[rowIdx] || !res.columns[colIdx]) return;
    const col = res.columns[colIdx];
    const cell = res.rows[rowIdx][colIdx];
    const { keys } = buildRowWhereKeys(rowIdx);
    const editable = keys.length > 0 && !cell.isBinary;

    state.modal = {
      type: "cell",
      rowIdx,
      colIdx,
      colName: col.name,
      colType: col.colType,
      isNull: cell.isNull,
      isBinary: cell.isBinary,
      byteLen: cell.byteLen,
      value: cell.value,
      loading: Boolean(cell.truncated && keys.length > 0),
      editable,
      saving: false,
      error: "",
    };
    render();

    if (cell.truncated && keys.length > 0) {
      try {
        const full = await ctx.mysql.readFullCell({
          connId: state.activeProfileId,
          database: state.selectedDb,
          table: state.selectedTable,
          column: col.name,
          whereKeys: keys,
        });
        if (!destroyed && state.modal && state.modal.type === "cell" && state.modal.rowIdx === rowIdx && state.modal.colIdx === colIdx) {
          state.modal.loading = false;
          state.modal.isNull = full.isNull;
          state.modal.isBinary = full.isBinary;
          state.modal.byteLen = full.byteLen;
          state.modal.value = full.value;
          state.modal.editable = !full.isBinary && !full.truncated;
          render();
        }
      } catch (err) {
        if (!destroyed && state.modal && state.modal.type === "cell") {
          state.modal.loading = false;
          state.modal.error = String(err);
          render();
        }
      }
    }
  }

  function openInsertModal() {
    if (!state.schema) return;
    const values = {};
    const nulls = {};
    for (const col of state.schema.columns) {
      if (col.isAutoIncrement) {
        values[col.name] = "";
        nulls[col.name] = false;
      } else if (col.defaultValue != null) {
        values[col.name] = col.defaultValue;
        nulls[col.name] = false;
      } else {
        values[col.name] = "";
        nulls[col.name] = col.nullable;
      }
    }
    state.modal = { type: "insert", values, nulls, saving: false, error: "" };
    render();
  }

  async function submitInsertModal() {
    const m = state.modal;
    if (!m || m.type !== "insert" || !state.schema) return;
    const payload = [];
    for (const col of state.schema.columns) {
      const isNull = Boolean(m.nulls[col.name]);
      const val = m.values[col.name] ?? "";
      // Skip empty auto_increment or untouched default columns so MySQL generates them
      if (!isNull && val === "" && (col.isAutoIncrement || col.defaultValue != null)) {
        continue;
      }
      payload.push({ column: col.name, value: isNull ? null : String(val) });
    }
    m.saving = true;
    m.error = "";
    render();
    try {
      const res = await ctx.mysql.insertRow({
        connId: state.activeProfileId,
        database: state.selectedDb,
        table: state.selectedTable,
        values: payload,
      });
      if (destroyed) return;
      state.modal = null;
      ctx.ui.notify(
        T(
          `新增成功（影响 ${res.affectedRows} 行${res.lastInsertId ? `，ID=${res.lastInsertId}` : ""}，${res.elapsedMs} ms）`,
          `Inserted (${res.affectedRows} row, ${res.elapsedMs} ms)`
        )
      );
      await fetchBrowsePage({ page: state.page });
    } catch (err) {
      if (destroyed) return;
      m.saving = false;
      m.error = String(err);
      render();
    }
  }

  async function submitCellModal() {
    const m = state.modal;
    if (!m || m.type !== "cell") return;
    const { keys, limitOne } = buildRowWhereKeys(m.rowIdx);
    if (keys.length === 0) {
      m.error = T("缺少定位条件，无法更新", "Missing row keys for UPDATE");
      render();
      return;
    }
    m.saving = true;
    m.error = "";
    render();
    try {
      const res = await ctx.mysql.updateRow({
        connId: state.activeProfileId,
        database: state.selectedDb,
        table: state.selectedTable,
        updates: [{ column: m.colName, value: m.isNull ? null : m.value }],
        whereKeys: keys,
        limitOne,
      });
      if (destroyed) return;
      state.modal = null;
      ctx.ui.notify(T(`更新成功（影响 ${res.affectedRows} 行，${res.elapsedMs} ms）`, `Updated (${res.affectedRows} row, ${res.elapsedMs} ms)`));
      await fetchBrowsePage({ page: state.page });
    } catch (err) {
      if (destroyed) return;
      m.saving = false;
      m.error = String(err);
      render();
    }
  }

  async function executeDeleteSelected() {
    const indices = Array.from(state.selectedRows).sort((a, b) => a - b);
    if (indices.length === 0) return;
    const rowsWhere = [];
    let limitOne = false;
    for (const idx of indices) {
      const { keys, limitOne: lo } = buildRowWhereKeys(idx);
      if (keys.length === 0) {
        ctx.ui.notify(T("部分选中行缺少可定位列，已取消删除", "Some selected rows lack locator keys"));
        return;
      }
      if (lo) limitOne = true;
      rowsWhere.push(keys);
    }
    state.modal = null;
    state.browseLoading = true;
    render();
    try {
      const res = await ctx.mysql.deleteRows({
        connId: state.activeProfileId,
        database: state.selectedDb,
        table: state.selectedTable,
        rowsWhere,
        limitOne,
      });
      if (destroyed) return;
      state.selectedRows.clear();
      ctx.ui.notify(T(`已删除 ${res.affectedRows} 行（${res.elapsedMs} ms）`, `Deleted ${res.affectedRows} rows (${res.elapsedMs} ms)`));
      await fetchBrowsePage({ page: state.page });
    } catch (err) {
      if (destroyed) return;
      state.browseLoading = false;
      state.browseError = String(err);
      render();
    }
  }

  // ==================== SQL Console ====================

  async function runSqlConsole(customSql) {
    if (!state.activeProfileId) {
      ctx.ui.notify(T("请先连接一个数据库", "Please connect to a database first"));
      return;
    }
    const sqlToRun = String(customSql ?? state.sqlText ?? "").trim();
    if (!sqlToRun) {
      ctx.ui.notify(T("请输入要执行的 SQL", "Please enter SQL to execute"));
      return;
    }
    pushHistory(sqlToRun);
    const cid = uid("sql");
    state.sqlRunning = true;
    state.sqlCancelId = cid;
    state.sqlError = "";
    state.sqlBatch = null;
    state.sqlResultIdx = 0;
    render();

    try {
      const batch = await ctx.mysql.executeSql({
        connId: state.activeProfileId,
        database: state.selectedDb || null,
        sql: sqlToRun,
        maxRows: Number(state.sqlMaxRows) || 2000,
        maxCellChars: 1024,
        stopOnError: state.sqlStopOnError,
        cancelId: cid,
      });
      if (destroyed) return;
      state.sqlBatch = batch;
      state.sqlRunning = false;
      state.sqlCancelId = null;
      // Default to last result set that has columns, or index 0
      const lastWithCols = [...batch.statements]
        .map((s, idx) => ({ s, idx }))
        .reverse()
        .find((x) => x.s.result && x.s.result.columns && x.s.result.columns.length > 0);
      state.sqlResultIdx = lastWithCols ? lastWithCols.idx : 0;

      if (batch.currentDb && batch.currentDb !== state.selectedDb) {
        state.selectedDb = batch.currentDb;
        loadTables(batch.currentDb);
      } else if (/\b(create|drop|alter)\s+(table|database|view)\b/i.test(sqlToRun)) {
        refreshDatabases();
      }
      render();
    } catch (err) {
      if (destroyed) return;
      state.sqlRunning = false;
      state.sqlCancelId = null;
      state.sqlError = String(err);
      render();
    }
  }

  // ==================== Drag & Drop SQL File Execution ====================

  async function enqueueSqlFiles(paths, triggerAutoRun = true) {
    const cleanPaths = (paths || []).filter((p) => typeof p === "string" && p.trim());
    if (cleanPaths.length === 0) return;

    state.activeTab = "sqlfile";
    state.sqlFileError = "";
    render();

    const added = [];
    for (const p of cleanPaths) {
      try {
        const preview = await ctx.mysql.previewSqlFile(p);
        if (destroyed) return;
        // Deduplicate by path
        state.sqlFilesQueue = state.sqlFilesQueue.filter((x) => x.path !== preview.path);
        state.sqlFilesQueue.push(preview);
        added.push(preview);
      } catch (err) {
        state.sqlFileError = String(err);
      }
    }
    render();

    if (
      triggerAutoRun &&
      state.autoRunOnDrop &&
      added.length > 0 &&
      state.activeProfileId &&
      !state.sqlFileRunning
    ) {
      const anyDestructive = added.some((a) => a.hasDestructiveOps);
      if (anyDestructive) {
        ctx.ui.notify(
          T(
            "检测到 DROP / TRUNCATE / 无条件 DELETE，已暂停自动执行，请核对后手动点击执行",
            "Destructive SQL detected (DROP/TRUNCATE/DELETE). Auto-run paused for safety."
          )
        );
      } else {
        await runSqlFilesQueue();
      }
    }
  }

  async function runSqlFilesQueue(onlyPath = null) {
    if (!state.activeProfileId) {
      ctx.ui.notify(T("请先连接一个数据库，再执行 SQL 文件", "Please connect to a database before running SQL files"));
      return;
    }
    const targets = onlyPath
      ? state.sqlFilesQueue.filter((f) => f.path === onlyPath)
      : [...state.sqlFilesQueue];
    if (targets.length === 0) return;

    state.sqlFileRunning = true;
    state.sqlFileError = "";
    state.sqlFileResults = [];
    render();

    for (const fileItem of targets) {
      if (destroyed) break;
      const cid = uid("sqlfile");
      state.sqlFileCancelId = cid;
      state.sqlFileProgress = {
        cancelId: cid,
        path: fileItem.path,
        doneStatements: 0,
        totalStatements: fileItem.statementCount,
        succeeded: 0,
        failed: 0,
        affectedRows: 0,
        elapsedMs: 0,
        currentSql: "",
        finished: false,
      };
      render();

      try {
        const res = await ctx.mysql.execSqlFile({
          connId: state.activeProfileId,
          database: state.selectedDb || null,
          path: fileItem.path,
          stopOnError: state.sqlFileStopOnError,
          useTransaction: state.sqlFileUseTx,
          cancelId: cid,
        });
        if (destroyed) break;
        state.sqlFileResults.push(res);
        if (res.cancelled) break;
      } catch (err) {
        if (destroyed) break;
        state.sqlFileError = String(err);
        if (state.sqlFileStopOnError) break;
      }
    }

    state.sqlFileRunning = false;
    state.sqlFileCancelId = null;
    state.sqlFileProgress = null;
    render();
    // Refresh DB/table metadata after running SQL scripts
    refreshDatabases();
  }

  // ==================== Connection Modal ====================

  function openConnModal(existing = null) {
    const draft = existing
      ? { ...existing }
      : {
          id: uid("conn"),
          name: "",
          host: "127.0.0.1",
          port: 3306,
          user: "root",
          password: "",
          database: "",
          sslMode: "disabled",
          caCertPath: "",
          readTimeoutSecs: 60,
        };
    state.modal = {
      type: "conn",
      isNew: !existing,
      draft,
      testing: false,
      testMsg: "",
      testOk: false,
    };
    render();
  }

  async function testConnModal() {
    const m = state.modal;
    if (!m || m.type !== "conn") return;
    m.testing = true;
    m.testMsg = "";
    render();
    try {
      const res = await ctx.mysql.testConnection({
        id: m.draft.id,
        host: m.draft.host,
        port: Number(m.draft.port) || 3306,
        user: m.draft.user,
        password: m.draft.password || "",
        database: m.draft.database || null,
        sslMode: m.draft.sslMode || "disabled",
        caCertPath: m.draft.caCertPath || null,
        connectTimeoutSecs: 8,
        readTimeoutSecs: Number(m.draft.readTimeoutSecs) || 60,
      });
      if (destroyed) return;
      m.testing = false;
      m.testOk = true;
      m.testMsg = res.message;
      render();
    } catch (err) {
      if (destroyed) return;
      m.testing = false;
      m.testOk = false;
      m.testMsg = String(err);
      render();
    }
  }

  async function saveConnModal(andConnect = false) {
    const m = state.modal;
    if (!m || m.type !== "conn") return;
    const d = m.draft;
    if (!d.host.trim()) {
      m.testOk = false;
      m.testMsg = T("请填写主机地址", "Host is required");
      render();
      return;
    }
    const clean = {
      id: d.id || uid("conn"),
      name: d.name.trim() || `${d.user || "root"}@${d.host.trim()}:${Number(d.port) || 3306}`,
      host: d.host.trim(),
      port: Number(d.port) || 3306,
      user: d.user,
      password: d.password || "",
      database: (d.database || "").trim(),
      sslMode: d.sslMode || "disabled",
      caCertPath: (d.caCertPath || "").trim(),
      readTimeoutSecs: Number(d.readTimeoutSecs) || 60,
    };
    const idx = state.profiles.findIndex((p) => p.id === clean.id);
    if (idx >= 0) {
      state.profiles[idx] = clean;
    } else {
      state.profiles.push(clean);
    }
    saveProfiles(state.profiles);
    state.modal = null;
    render();
    if (andConnect) {
      await connectProfile(clean);
    }
  }

  // ==================== Rendering ====================

  function renderDataTab() {
    if (!state.activeProfileId) {
      return `<div class="np-my-empty">
        <div style="font-size:28px">⚡</div>
        <div style="font-size:14px;font-weight:700;color:var(--text-primary)">${escHtml(T("MySQL / MariaDB / OceanBase 极速工作台", "MySQL / MariaDB / OceanBase Studio"))}</div>
        <div style="max-width:420px;line-height:1.6">${escHtml(T("点击左侧「+ 新建连接」即可直连数据库，支持百万级大表主键游标毫秒级翻页、可视化增删改查，以及直接将 .sql 文件拖到窗口执行。", "Click '+ New' on the left to connect. Features O(log N) keyset pagination for huge tables, visual CRUD, and drag-and-drop .sql file execution."))}</div>
        <button class="np-my-btn np-my-btn-primary" data-act="new-conn">+ ${escHtml(T("新建数据库连接", "New Connection"))}</button>
      </div>`;
    }

    if (!state.selectedTable) {
      return `<div class="np-my-empty">
        <div style="font-size:24px">📋</div>
        <div style="font-weight:600;color:var(--text-primary)">${escHtml(T("请在左侧选择一张表进行浏览与增删改查", "Select a table from the left sidebar to browse & edit"))}</div>
        <div style="font-size:11.5px">${escHtml(T("也可以切换到「SQL 控制台」，或直接将 .sql 文件拖到当前窗口执行", "Or switch to SQL Console, or drop .sql files anywhere onto this panel"))}</div>
      </div>`;
    }

    const res = state.browseResult;
    const pkSet = new Set(state.schema?.primaryKeys || []);
    const tableInfo = state.tables.find((t) => t.name === state.selectedTable);
    const approxRows = state.schema?.approxRows ?? tableInfo?.approxRows;
    const selCount = state.selectedRows.size;

    const toolbar = `
      <div class="np-my-toolbar">
        <span class="np-my-meta" style="font-weight:600;color:var(--text-primary)">WHERE</span>
        <input class="np-my-input np-my-where-input" data-field="where" value="${escHtml(state.whereClause)}"
          placeholder="${escHtml(T("输入筛选条件，如 id > 1000 AND status = 1（回车执行）", "Filter condition, e.g. id > 1000 AND status = 1 (Enter)"))}" />
        <button class="np-my-btn np-my-btn-primary" data-act="apply-where">${escHtml(T("筛选", "Filter"))}</button>
        ${state.whereClause ? `<button class="np-my-btn" data-act="clear-where">${escHtml(T("清空", "Clear"))}</button>` : ""}
        <button class="np-my-btn" data-act="refresh-browse" ${state.browseLoading ? "disabled" : ""}>↻ ${escHtml(T("刷新", "Refresh"))}</button>
        ${state.browseLoading && state.browseCancelId ? `<button class="np-my-btn np-my-btn-danger" data-act="cancel-browse">■ ${escHtml(T("中止", "Stop"))}</button>` : ""}
        <button class="np-my-btn np-my-btn-primary" data-act="open-insert" ${!state.schema ? "disabled" : ""}>+ ${escHtml(T("新增行", "Insert"))}</button>
        <button class="np-my-btn np-my-btn-danger" data-act="confirm-delete" ${selCount === 0 ? "disabled" : ""}>🗑 ${escHtml(T(`删除(${selCount})`, `Delete(${selCount})`))}</button>
        <select class="np-my-select" data-act="export-browse" style="max-width:110px">
          <option value="">${escHtml(T("导出当前页...", "Export Page..."))}</option>
          <option value="csv">CSV</option>
          <option value="json">JSON</option>
          <option value="sql">INSERT SQL</option>
        </select>
      </div>`;

    let gridHtml = "";
    if (state.browseError) {
      gridHtml = `<div style="padding:14px"><div class="np-my-error-banner">${escHtml(state.browseError)}</div></div>`;
    } else if (state.browseLoading && !res) {
      gridHtml = `<div class="np-my-empty">${escHtml(T("正在极速读取表数据...", "Loading table rows..."))}</div>`;
    } else if (res) {
      const allSelected = res.rows.length > 0 && state.selectedRows.size === res.rows.length;
      const ths = res.columns
        .map((c) => {
          const isSorted = state.orderBy === c.name;
          const arrow = isSorted ? (state.orderDir === "DESC" ? " ▼" : " ▲") : "";
          const pkTag = pkSet.has(c.name) ? `<span class="np-my-pk-tag">PK</span>` : "";
          return `<th class="sortable" data-sort-col="${escHtml(c.name)}" title="${escHtml(c.name + " (" + c.colType + ")")}">${pkTag}${escHtml(c.name)}<span class="np-my-col-type">${escHtml(c.colType)}${arrow}</span></th>`;
        })
        .join("");

      const trs =
        res.rows.length === 0
          ? `<tr><td colspan="${res.columns.length + 1}" style="text-align:center;padding:24px;color:var(--text-muted)">${escHtml(T("当前页无数据", "No rows on this page"))}</td></tr>`
          : res.rows
              .map((row, rIdx) => {
                const checked = state.selectedRows.has(rIdx);
                const tds = row
                  .map((cell, cIdx) => {
                    const col = res.columns[cIdx];
                    const cls = `editable${col.isNumeric ? " num" : ""}`;
                    let inner = "";
                    if (cell.isNull) {
                      inner = `<span class="np-my-null">NULL</span>`;
                    } else if (cell.isBinary) {
                      inner = `<span class="np-my-bin-tag">BIN ${fmtBytes(cell.byteLen)}</span> ${escHtml(cell.value)}`;
                    } else if (cell.truncated) {
                      inner = `${escHtml(cell.value)}<span class="np-my-trunc-tag">… ${fmtBytes(cell.byteLen)}</span>`;
                    } else {
                      inner = escHtml(cell.value);
                    }
                    return `<td class="${cls}" data-cell-r="${rIdx}" data-cell-c="${cIdx}" title="${escHtml(T("双击查看 / 编辑单元格", "Double-click to inspect / edit"))}">${inner}</td>`;
                  })
                  .join("");
                return `<tr class="${checked ? "selected" : ""}">
                  <td style="width:28px;text-align:center"><input type="checkbox" data-row-chk="${rIdx}" ${checked ? "checked" : ""} /></td>
                  ${tds}
                </tr>`;
              })
              .join("");

      gridHtml = `
        <div class="np-my-grid-wrap">
          <table class="np-my-table">
            <thead>
              <tr>
                <th style="width:28px;text-align:center"><input type="checkbox" data-chk-all="1" ${allSelected ? "checked" : ""} /></th>
                ${ths}
              </tr>
            </thead>
            <tbody>${trs}</tbody>
          </table>
        </div>`;
    }

    const modeBadge = res?.usedSeek
      ? `<span class="np-my-badge np-my-badge-ok" title="${escHtml(T("已启用单主键游标翻页 O(log N)", "O(log N) Keyset Seek Pagination active"))}">⚡ Seek</span>`
      : res?.usedDeferredJoin
      ? `<span class="np-my-badge np-my-badge-ok" title="${escHtml(T("深分页自动启用主键延迟关联优化", "Deferred-join index optimization active"))}">⚡ ${escHtml(T("延迟关联", "Deferred Join"))}</span>`
      : "";

    const countInfo = state.exactCount
      ? `<span class="np-my-badge np-my-badge-ok">${escHtml(T(`精确 ${state.exactCount.count.toLocaleString()} 行 (${state.exactCount.elapsedMs}ms)`, `Exact ${state.exactCount.count.toLocaleString()} rows (${state.exactCount.elapsedMs}ms)`))}</span>`
      : approxRows != null
      ? `<span class="np-my-meta">${escHtml(T(`估算 ${approxRows.toLocaleString()} 行`, `Est. ${approxRows.toLocaleString()} rows`))}</span>`
      : "";

    const footer = `
      <div class="np-my-footer">
        <div class="np-my-footer-group">
          <button class="np-my-btn np-my-btn-sm" data-act="page-first" ${state.page <= 1 || state.browseLoading ? "disabled" : ""}>«</button>
          <button class="np-my-btn np-my-btn-sm" data-act="page-prev" ${state.page <= 1 || state.browseLoading ? "disabled" : ""}>‹ ${escHtml(T("上一页", "Prev"))}</button>
          <span class="np-my-meta">${escHtml(T("第", "Page"))}</span>
          <input class="np-my-input np-my-mono" data-field="page-jump" type="number" min="1" value="${state.page}" style="width:62px;padding:2px 6px" />
          <span class="np-my-meta">${escHtml(T("页", ""))}</span>
          <button class="np-my-btn np-my-btn-sm" data-act="page-next" ${!res?.hasMore || state.browseLoading ? "disabled" : ""}>${escHtml(T("下一页", "Next"))} ›</button>
          <select class="np-my-select" data-field="page-size" style="padding:2px 6px">
            ${[50, 100, 200, 500, 1000]
              .map((sz) => `<option value="${sz}" ${state.pageSize === sz ? "selected" : ""}>${sz} ${T("行/页", "/page")}</option>`)
              .join("")}
          </select>
        </div>
        <div class="np-my-footer-group">
          ${modeBadge}
          ${res ? `<span class="np-my-meta">${res.rows.length} ${T("行", "rows")} · ${res.elapsedMs} ms</span>` : ""}
          ${countInfo}
          <button class="np-my-btn np-my-btn-sm" data-act="exact-count">
            ${state.exactCountLoading ? escHtml(T("中止统计", "Cancel Count")) : escHtml(T("精确统计", "Exact Count"))}
          </button>
        </div>
      </div>`;

    return `${toolbar}${gridHtml}${footer}`;
  }

  function renderSchemaTab() {
    if (!state.selectedTable || !state.schema) {
      return `<div class="np-my-empty">${escHtml(T("请先在左侧选择一张表查看结构与 DDL", "Select a table from the sidebar to view schema & DDL"))}</div>`;
    }
    const sc = state.schema;
    const colRows = sc.columns
      .map(
        (c) => `<tr>
          <td>${c.isPrimary ? `<span class="np-my-pk-tag">PK</span>` : ""}${escHtml(c.name)}</td>
          <td>${escHtml(c.columnType)}</td>
          <td>${c.nullable ? "YES" : "NO"}</td>
          <td>${escHtml(c.key)}</td>
          <td>${c.defaultValue == null ? `<span class="np-my-null">NULL</span>` : escHtml(c.defaultValue)}</td>
          <td>${escHtml(c.extra)}</td>
          <td>${escHtml(c.comment)}</td>
        </tr>`
      )
      .join("");

    const idxRows = sc.indexes
      .map(
        (ix) => `<tr>
          <td>${escHtml(ix.name)}</td>
          <td>${ix.unique ? "UNIQUE" : "INDEX"}</td>
          <td>${escHtml(ix.columns.join(", "))}</td>
          <td>${escHtml(ix.indexType)}</td>
        </tr>`
      )
      .join("");

    return `
      <div class="np-my-schema-pane">
        <div class="np-my-card">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
            <div style="font-weight:700">${escHtml(sc.database + "." + sc.table)}</div>
            <div class="np-my-meta">
              ${sc.engine ? `Engine: ${escHtml(sc.engine)} · ` : ""}
              ${sc.approxRows != null ? `${T("估算行数", "Est. rows")}: ${sc.approxRows.toLocaleString()} · ` : ""}
              ${sc.dataBytes != null ? `${T("数据大小", "Data")}: ${fmtBytes(sc.dataBytes)}` : ""}
            </div>
          </div>
          <div style="overflow:auto">
            <table class="np-my-table">
              <thead><tr>
                <th>${escHtml(T("字段名", "Column"))}</th>
                <th>${escHtml(T("类型", "Type"))}</th>
                <th>Null</th>
                <th>Key</th>
                <th>${escHtml(T("默认值", "Default"))}</th>
                <th>Extra</th>
                <th>${escHtml(T("注释", "Comment"))}</th>
              </tr></thead>
              <tbody>${colRows}</tbody>
            </table>
          </div>
        </div>
        ${
          sc.indexes.length > 0
            ? `<div class="np-my-card">
                <div style="font-weight:700">${escHtml(T("索引信息", "Indexes"))} (${sc.indexes.length})</div>
                <div style="overflow:auto">
                  <table class="np-my-table">
                    <thead><tr>
                      <th>${escHtml(T("索引名", "Index Name"))}</th>
                      <th>${escHtml(T("唯一性", "Uniqueness"))}</th>
                      <th>${escHtml(T("字段", "Columns"))}</th>
                      <th>${escHtml(T("结构", "Type"))}</th>
                    </tr></thead>
                    <tbody>${idxRows}</tbody>
                  </table>
                </div>
              </div>`
            : ""
        }
        <div class="np-my-card">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <div style="font-weight:700">SHOW CREATE TABLE</div>
            <button class="np-my-btn np-my-btn-sm" data-act="open-ddl-tab">${escHtml(T("在新标签页打开 DDL", "Open DDL in Tab"))}</button>
          </div>
          <pre class="np-my-code-box">${escHtml(sc.createSql)}</pre>
        </div>
      </div>`;
  }

  function renderQueryTab() {
    const history = loadHistory();
    const batch = state.sqlBatch;
    const activeStmt = batch?.statements?.[state.sqlResultIdx] || null;
    const qres = activeStmt?.result || null;

    let resultHtml = "";
    if (state.sqlError) {
      resultHtml = `<div style="padding:12px"><div class="np-my-error-banner">${escHtml(state.sqlError)}</div></div>`;
    } else if (state.sqlRunning) {
      resultHtml = `<div class="np-my-empty">${escHtml(T("正在执行 SQL...", "Executing SQL..."))}</div>`;
    } else if (batch) {
      const pills = batch.statements
        .map((st, idx) => {
          const active = idx === state.sqlResultIdx ? " active" : "";
          const errCls = st.ok ? "" : " err";
          const label = st.ok
            ? st.result && st.result.columns.length > 0
              ? `#${st.index} (${st.result.rows.length}${T("行", "r")} · ${st.result.elapsedMs}ms)`
              : `#${st.index} OK (${st.result?.affectedRows ?? 0} · ${st.result?.elapsedMs ?? 0}ms)`
            : `#${st.index} ERR`;
          return `<button class="np-my-stmt-pill${active}${errCls}" data-stmt-idx="${idx}" title="${escHtml(st.sqlPreview)}">${escHtml(label)}</button>`;
        })
        .join("");

      let body = "";
      if (activeStmt && !activeStmt.ok) {
        body = `<div style="padding:12px">
          <div class="np-my-meta" style="margin-bottom:6px">${escHtml(activeStmt.sqlPreview)}</div>
          <div class="np-my-error-banner">${escHtml(activeStmt.error)}</div>
        </div>`;
      } else if (qres && qres.columns.length > 0) {
        const ths = qres.columns
          .map((c) => `<th>${escHtml(c.name)}<span class="np-my-col-type">${escHtml(c.colType)}</span></th>`)
          .join("");
        const trs = qres.rows
          .map(
            (r) =>
              `<tr>${r
                .map((cell, cIdx) => {
                  const numCls = qres.columns[cIdx]?.isNumeric ? ' class="num"' : "";
                  if (cell.isNull) return `<td${numCls}><span class="np-my-null">NULL</span></td>`;
                  if (cell.isBinary)
                    return `<td${numCls}><span class="np-my-bin-tag">BIN ${fmtBytes(cell.byteLen)}</span> ${escHtml(cell.value)}</td>`;
                  return `<td${numCls} title="${escHtml(cell.value)}">${escHtml(cell.value)}${
                    cell.truncated ? `<span class="np-my-trunc-tag">… ${fmtBytes(cell.byteLen)}</span>` : ""
                  }</td>`;
                })
                .join("")}</tr>`
          )
          .join("");

        body = `
          ${
            qres.truncatedRows
              ? `<div style="padding:5px 10px;background:rgba(245,158,11,0.14);color:#d97706;font-size:11px;border-bottom:1px solid var(--border-subtle)">
                  ⚡ ${escHtml(T(`大结果集保护：已流式截取前 ${qres.rows.length} 行以保持界面极速响应（可在上方调大上限或加 LIMIT）`, `Large result guard: streamed first ${qres.rows.length} rows to keep UI fast`))}
                </div>`
              : ""
          }
          <div class="np-my-grid-wrap">
            <table class="np-my-table">
              <thead><tr>${ths}</tr></thead>
              <tbody>${trs || `<tr><td colspan="${qres.columns.length}" style="text-align:center;padding:20px;color:var(--text-muted)">${escHtml(T("查询返回 0 行", "0 rows returned"))}</td></tr>`}</tbody>
            </table>
          </div>`;
      } else if (qres) {
        body = `<div style="padding:14px">
          <div class="np-my-ok-banner">
            ✓ ${escHtml(T(`执行成功：影响 ${qres.affectedRows} 行`, `Success: ${qres.affectedRows} rows affected`))}
            ${qres.lastInsertId ? ` · Last Insert ID: ${qres.lastInsertId}` : ""}
            · ${qres.elapsedMs} ms
            ${qres.info ? ` · ${escHtml(qres.info)}` : ""}
          </div>
          <pre class="np-my-code-box" style="margin-top:8px">${escHtml(qres.executedSql)}</pre>
        </div>`;
      }

      resultHtml = `
        <div class="np-my-stmt-tabs">
          ${pills}
          <span style="flex:1"></span>
          <span class="np-my-meta">${escHtml(T(`总耗时 ${batch.totalElapsedMs} ms`, `Total ${batch.totalElapsedMs} ms`))}${batch.cancelled ? ` · ${T("已中止", "Cancelled")}` : ""}</span>
          ${
            qres && qres.columns.length > 0
              ? `<select class="np-my-select" data-act="export-query" style="padding:2px 6px;font-size:11px">
                  <option value="">${escHtml(T("导出结果...", "Export..."))}</option>
                  <option value="csv">CSV</option>
                  <option value="json">JSON</option>
                  <option value="sql">INSERT SQL</option>
                </select>`
              : ""
          }
        </div>
        ${body}`;
    } else {
      resultHtml = `<div class="np-my-empty">${escHtml(T("按 Ctrl/⌘ + Enter 执行 SQL（支持多语句、选中部分执行）", "Press Ctrl/Cmd + Enter to run SQL (supports multi-statement & selection)"))}</div>`;
    }

    return `
      <div class="np-my-sql-editor-wrap">
        <div class="np-my-toolbar">
          <button class="np-my-btn np-my-btn-primary" data-act="run-sql" ${state.sqlRunning || !state.activeProfileId ? "disabled" : ""}>▶ ${escHtml(T("执行 (⌘↵)", "Run (⌘↵)"))}</button>
          ${state.sqlRunning ? `<button class="np-my-btn np-my-btn-danger" data-act="cancel-sql">■ ${escHtml(T("停止", "Stop"))}</button>` : ""}
          <button class="np-my-btn" data-act="import-editor-sql">${escHtml(T("读取当前编辑器", "From Active Tab"))}</button>
          <select class="np-my-select" data-field="sql-max-rows" title="${escHtml(T("大结果集安全行数上限", "Max rows safety cap"))}">
            ${[500, 2000, 5000, 20000]
              .map((n) => `<option value="${n}" ${state.sqlMaxRows === n ? "selected" : ""}>${T("上限", "Max")} ${n} ${T("行", "rows")}</option>`)
              .join("")}
          </select>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted);cursor:pointer">
            <input type="checkbox" data-field="sql-stop-err" ${state.sqlStopOnError ? "checked" : ""} />
            ${escHtml(T("出错即停", "Stop on error"))}
          </label>
          ${
            history.length > 0
              ? `<select class="np-my-select" data-act="pick-history" style="max-width:190px">
                  <option value="">${escHtml(T("历史 SQL...", "History..."))}</option>
                  ${history.map((h, i) => `<option value="${i}">${escHtml(h.replace(/\s+/g, " ").slice(0, 60))}</option>`).join("")}
                </select>`
              : ""
          }
        </div>
        <textarea class="np-my-sql-textarea" data-field="sql-text" spellcheck="false" placeholder="SELECT * FROM your_table LIMIT 100;">${escHtml(state.sqlText)}</textarea>
      </div>
      <div class="np-my-sql-results">${resultHtml}</div>`;
  }

  function renderSqlFileTab() {
    const p = state.sqlFileProgress;
    const pct = p && p.totalStatements > 0 ? Math.min(100, Math.round((p.doneStatements / p.totalStatements) * 100)) : 0;

    return `
      <div class="np-my-sqlfile-pane">
        <div class="np-my-dropzone" data-act="pick-sql-files" data-np-file-drop="mysql-sql-file" data-np-drop-label="${escHtml(T("拖入 .sql 文件执行", "Drop .sql file to execute"))}">
          <div style="font-size:24px;margin-bottom:4px">📥</div>
          <div style="font-size:13px;font-weight:700;color:var(--text-primary)">
            ${escHtml(T("将 .sql 文件直接拖到这里（或拖到插件任意位置），也可点击选择文件", "Drag & drop .sql file(s) anywhere onto MySQL Studio, or click to browse"))}
          </div>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px">
            ${escHtml(T("原生 Rust 流式拆分执行 · 自动识别 UTF-8 / GBK · 完整支持 DELIMITER 存储过程/触发器与注释", "Native Rust streaming SQL splitter · Auto UTF-8 / GBK detection · Full DELIMITER & comment support"))}
          </div>
        </div>

        <div class="np-my-toolbar" style="border:1px solid var(--border-subtle);border-radius:8px">
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" data-field="file-stop-err" ${state.sqlFileStopOnError ? "checked" : ""} />
            ${escHtml(T("出错即停", "Stop on error"))}
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" data-field="file-use-tx" ${state.sqlFileUseTx ? "checked" : ""} />
            ${escHtml(T("事务包裹 (仅 DML)", "Wrap in transaction (DML)"))}
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" data-field="auto-run-drop" ${state.autoRunOnDrop ? "checked" : ""} />
            ${escHtml(T("拖入后直接执行（危操仍会拦截）", "Auto-run on drop (destructive ops paused)"))}
          </label>
          <span style="flex:1"></span>
          ${
            state.sqlFileRunning
              ? `<button class="np-my-btn np-my-btn-danger" data-act="cancel-sqlfile">■ ${escHtml(T("立即停止", "Stop Execution"))}</button>`
              : `<button class="np-my-btn np-my-btn-primary" data-act="run-all-sqlfiles" ${state.sqlFilesQueue.length === 0 || !state.activeProfileId ? "disabled" : ""}>▶ ${escHtml(T(`执行全部 (${state.sqlFilesQueue.length})`, `Run All (${state.sqlFilesQueue.length})`))}</button>
                 ${state.sqlFilesQueue.length > 0 ? `<button class="np-my-btn" data-act="clear-sqlfiles">${escHtml(T("清空队列", "Clear"))}</button>` : ""}`
          }
        </div>

        ${
          !state.activeProfileId
            ? `<div class="np-my-badge np-my-badge-warn" style="align-self:flex-start">${escHtml(T("⚠ 尚未连接数据库：请先在左侧连接目标库，再执行已拖入的 SQL 文件", "⚠ Not connected: connect to a database on the left first"))}</div>`
            : `<div class="np-my-meta">${escHtml(T(`目标数据库：${state.selectedDb || "(未选默认库，按脚本内 USE 执行)"}`, `Target DB: ${state.selectedDb || "(none, using script USE statements)"}`))}</div>`
        }

        ${state.sqlFileError ? `<div class="np-my-error-banner">${escHtml(state.sqlFileError)}</div>` : ""}

        ${
          p
            ? `<div class="np-my-card" id="np-my-progress-card">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                  <div style="font-weight:700">${escHtml(T("正在执行：", "Running: ") + p.path.split(/[\\/]/).pop())}</div>
                  <div class="np-my-meta">${p.doneStatements} / ${p.totalStatements} (${pct}%) · ${p.elapsedMs} ms</div>
                </div>
                <div class="np-my-progress-track"><div class="np-my-progress-bar" style="width:${pct}%"></div></div>
                <div class="np-my-meta">✓ ${p.succeeded} · ✗ ${p.failed} · ${T("影响行数", "Affected")}: ${p.affectedRows}</div>
                ${p.currentSql ? `<div class="np-my-meta np-my-mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(p.currentSql)}</div>` : ""}
              </div>`
            : ""
        }

        ${state.sqlFilesQueue
          .map(
            (f, idx) => `
          <div class="np-my-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                <span style="font-weight:700" class="np-my-mono">${escHtml(f.fileName)}</span>
                <span class="np-my-badge">${fmtBytes(f.sizeBytes)}</span>
                <span class="np-my-badge">${escHtml(f.encoding)}</span>
                <span class="np-my-badge">${f.statementCount} ${escHtml(T("条语句", "stmts"))}</span>
                ${f.hasDestructiveOps ? `<span class="np-my-badge np-my-badge-err">⚠ ${escHtml(T("含高危删表/清表语句", "Destructive SQL"))}</span>` : ""}
              </div>
              <div style="display:flex;gap:6px">
                <button class="np-my-btn np-my-btn-primary np-my-btn-sm" data-run-one-file="${idx}" ${state.sqlFileRunning || !state.activeProfileId ? "disabled" : ""}>▶ ${escHtml(T("执行此文件", "Run"))}</button>
                <button class="np-my-btn np-my-btn-sm" data-open-file-tab="${idx}">${escHtml(T("打开源码", "Open"))}</button>
                <button class="np-my-btn np-my-btn-sm" data-rm-file="${idx}" ${state.sqlFileRunning ? "disabled" : ""}>✕</button>
              </div>
            </div>
            <div class="np-my-meta" style="word-break:break-all">${escHtml(f.path)}</div>
            <pre class="np-my-code-box">${escHtml(f.previewLines || T("(空文件)", "(empty file)"))}</pre>
          </div>`
          )
          .join("")}

        ${state.sqlFileResults
          .map(
            (r) => `
          <div class="np-my-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <div style="font-weight:700">${escHtml(T("执行报告：", "Execution Report: ") + r.path.split(/[\\/]/).pop())}</div>
              <span class="np-my-badge ${r.failed > 0 || r.cancelled ? "np-my-badge-err" : "np-my-badge-ok"}">
                ${r.cancelled ? T("已中止", "Cancelled") : r.failed > 0 ? T(`完成（${r.failed} 条失败）`, `Done (${r.failed} failed)`) : T("全部成功", "All Succeeded")}
              </span>
            </div>
            <div class="np-my-meta">
              ${T("执行", "Executed")}: ${r.executedStatements}/${r.totalStatements} ·
              ${T("成功", "OK")}: ${r.succeeded} ·
              ${T("失败", "Failed")}: ${r.failed} ·
              ${T("影响行数", "Affected")}: ${r.affectedRows} ·
              ${T("编码", "Encoding")}: ${escHtml(r.encoding)} ·
              ${T("耗时", "Time")}: ${r.elapsedMs} ms
            </div>
            ${
              r.errors.length > 0
                ? `<div style="display:flex;flex-direction:column;gap:6px;margin-top:4px">
                    ${r.errors
                      .map(
                        (e) => `<div class="np-my-error-banner">
                          <div><b>#${e.index} (Line ${e.line})</b>: ${escHtml(e.message)}</div>
                          <div style="opacity:0.85;margin-top:2px">${escHtml(e.sqlPreview)}</div>
                        </div>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
          </div>`
          )
          .join("")}
      </div>`;
  }

  function renderModal() {
    const m = state.modal;
    if (!m) return "";

    if (m.type === "conn") {
      const d = m.draft;
      return `
        <div class="np-my-modal-backdrop" data-modal-bg="1">
          <div class="np-my-modal">
            <div class="np-my-modal-head">
              <span>${escHtml(m.isNew ? T("新建数据库连接 (MySQL / MariaDB / OceanBase)", "New Connection (MySQL / MariaDB / OceanBase)") : T("编辑数据库连接", "Edit Connection"))}</span>
              <button class="np-my-icon-btn" data-act="close-modal">✕</button>
            </div>
            <div class="np-my-modal-body">
              <div class="np-my-form-grid">
                <div class="np-my-field full">
                  <label>${escHtml(T("连接名称（可选）", "Connection Name (optional)"))}</label>
                  <input class="np-my-input" data-mfield="name" value="${escHtml(d.name)}" placeholder="${escHtml(T("如：生产只读库 / 本地 MariaDB / OceanBase 测试", "e.g. Local MariaDB / OceanBase Dev"))}" />
                </div>
                <div class="np-my-field">
                  <label>${escHtml(T("主机地址 Host", "Host"))}</label>
                  <input class="np-my-input np-my-mono" data-mfield="host" value="${escHtml(d.host)}" placeholder="127.0.0.1" />
                </div>
                <div class="np-my-field">
                  <label>${escHtml(T("端口 Port (MySQL 3306 / OB 2881)", "Port (MySQL 3306 / OB 2881)"))}</label>
                  <input class="np-my-input np-my-mono" data-mfield="port" type="number" value="${escHtml(d.port)}" />
                </div>
                <div class="np-my-field">
                  <label>${escHtml(T("用户名（OceanBase 支持 user@tenant#cluster）", "User (supports user@tenant#cluster)"))}</label>
                  <input class="np-my-input np-my-mono" data-mfield="user" value="${escHtml(d.user)}" placeholder="root" />
                </div>
                <div class="np-my-field">
                  <label>${escHtml(T("密码", "Password"))}</label>
                  <input class="np-my-input np-my-mono" data-mfield="password" type="password" value="${escHtml(d.password)}" />
                </div>
                <div class="np-my-field">
                  <label>${escHtml(T("默认数据库（可选）", "Default Database (optional)"))}</label>
                  <input class="np-my-input np-my-mono" data-mfield="database" value="${escHtml(d.database || "")}" placeholder="${escHtml(T("留空则列出全部库", "Leave blank for all DBs"))}" />
                </div>
                <div class="np-my-field">
                  <label>${escHtml(T("查询超时（秒）", "Read Timeout (sec)"))}</label>
                  <input class="np-my-input np-my-mono" data-mfield="readTimeoutSecs" type="number" min="5" max="3600" value="${escHtml(d.readTimeoutSecs || 60)}" />
                </div>
                <div class="np-my-field full">
                  <label>${escHtml(T("TLS / SSL 模式", "TLS / SSL Mode"))}</label>
                  <select class="np-my-select" data-mfield="sslMode">
                    <option value="disabled" ${d.sslMode === "disabled" ? "selected" : ""}>${escHtml(T("关闭（默认，本地/内网直连最快）", "Disabled (fastest for local/LAN)"))}</option>
                    <option value="skip_verify" ${d.sslMode === "skip_verify" ? "selected" : ""}>${escHtml(T("TLS 加密（允许自签名证书 / IP 直连）", "TLS Encrypted (Skip Cert Verify / Self-signed)"))}</option>
                    <option value="verify_ca" ${d.sslMode === "verify_ca" ? "selected" : ""}>${escHtml(T("TLS 严格校验 CA 证书（云数据库 RDS）", "TLS Strict Verify CA (Cloud RDS)"))}</option>
                  </select>
                </div>
                ${
                  d.sslMode === "verify_ca"
                    ? `<div class="np-my-field full">
                        <label>
                          <span>${escHtml(T("自定义 CA 证书 (.pem，可选，留空使用内置根证书)", "Custom CA Cert (.pem, optional)"))}</span>
                          <button class="np-my-btn np-my-btn-sm" data-act="pick-ca-cert">${escHtml(T("浏览...", "Browse..."))}</button>
                        </label>
                        <input class="np-my-input np-my-mono" data-mfield="caCertPath" value="${escHtml(d.caCertPath || "")}" placeholder="/path/to/ca.pem" />
                      </div>`
                    : ""
                }
              </div>
              ${
                m.testMsg
                  ? `<div class="${m.testOk ? "np-my-ok-banner" : "np-my-error-banner"}">${escHtml(m.testMsg)}</div>`
                  : ""
              }
            </div>
            <div class="np-my-modal-foot">
              <button class="np-my-btn" data-act="test-conn" ${m.testing ? "disabled" : ""}>${m.testing ? escHtml(T("测试中...", "Testing...")) : escHtml(T("测试连接", "Test Connection"))}</button>
              <span style="flex:1"></span>
              <button class="np-my-btn" data-act="close-modal">${escHtml(T("取消", "Cancel"))}</button>
              <button class="np-my-btn" data-act="save-conn">${escHtml(T("仅保存", "Save"))}</button>
              <button class="np-my-btn np-my-btn-primary" data-act="save-and-connect">${escHtml(T("保存并连接", "Save & Connect"))}</button>
            </div>
          </div>
        </div>`;
    }

    if (m.type === "cell") {
      return `
        <div class="np-my-modal-backdrop" data-modal-bg="1">
          <div class="np-my-modal" style="width:620px">
            <div class="np-my-modal-head">
              <span class="np-my-mono">${escHtml(m.colName)} <span class="np-my-meta">(${escHtml(m.colType)} · ${fmtBytes(m.byteLen)})</span></span>
              <button class="np-my-icon-btn" data-act="close-modal">✕</button>
            </div>
            <div class="np-my-modal-body">
              ${
                m.loading
                  ? `<div class="np-my-empty" style="padding:20px">${escHtml(T("正在按主键拉取完整单元格内容...", "Loading full cell value..."))}</div>`
                  : `<div style="display:flex;align-items:center;justify-content:space-between">
                      <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer">
                        <input type="checkbox" data-cell-null="1" ${m.isNull ? "checked" : ""} ${!m.editable ? "disabled" : ""} />
                        <span>${escHtml(T("设为 NULL", "Set as NULL"))}</span>
                      </label>
                      ${!m.editable ? `<span class="np-my-badge np-my-badge-warn">${escHtml(T("只读预览（二进制或无定位列）", "Read-only preview"))}</span>` : ""}
                    </div>
                    <textarea class="np-my-input np-my-mono" data-cell-val="1" rows="10" style="width:100%;box-sizing:border-box;resize:vertical;line-height:1.5" ${m.isNull || !m.editable ? "disabled" : ""}>${escHtml(m.value)}</textarea>`
              }
              ${m.error ? `<div class="np-my-error-banner">${escHtml(m.error)}</div>` : ""}
            </div>
            <div class="np-my-modal-foot">
              <button class="np-my-btn" data-act="copy-cell-val">${escHtml(T("复制值", "Copy"))}</button>
              <span style="flex:1"></span>
              <button class="np-my-btn" data-act="close-modal">${escHtml(T("关闭", "Close"))}</button>
              ${
                m.editable
                  ? `<button class="np-my-btn np-my-btn-primary" data-act="save-cell" ${m.saving || m.loading ? "disabled" : ""}>${m.saving ? escHtml(T("保存中...", "Saving...")) : escHtml(T("保存修改 (UPDATE)", "Save (UPDATE)"))}</button>`
                  : ""
              }
            </div>
          </div>
        </div>`;
    }

    if (m.type === "insert" && state.schema) {
      const fields = state.schema.columns
        .map((col) => {
          const isNull = Boolean(m.nulls[col.name]);
          const val = m.values[col.name] ?? "";
          const hint = col.isAutoIncrement
            ? T("自增（留空自动生成）", "AUTO_INCREMENT (leave blank)")
            : col.defaultValue != null
            ? `${T("默认", "Default")}: ${col.defaultValue}`
            : col.columnType;
          return `
            <div class="np-my-field full">
              <label>
                <span>${col.isPrimary ? `<span class="np-my-pk-tag">PK</span>` : ""}<b class="np-my-mono">${escHtml(col.name)}</b> <span style="font-weight:400">(${escHtml(col.columnType)})</span></span>
                ${
                  col.nullable
                    ? `<span style="display:inline-flex;align-items:center;gap:4px;font-weight:400"><input type="checkbox" data-ins-null="${escHtml(col.name)}" ${isNull ? "checked" : ""} />NULL</span>`
                    : `<span style="color:#d97706;font-size:10px">NOT NULL</span>`
                }
              </label>
              <input class="np-my-input np-my-mono" data-ins-val="${escHtml(col.name)}" value="${escHtml(val)}" placeholder="${escHtml(hint)}" ${isNull ? "disabled" : ""} />
            </div>`;
        })
        .join("");

      return `
        <div class="np-my-modal-backdrop" data-modal-bg="1">
          <div class="np-my-modal" style="width:580px">
            <div class="np-my-modal-head">
              <span>+ ${escHtml(T(`新增记录 → ${state.selectedTable}`, `Insert Row → ${state.selectedTable}`))}</span>
              <button class="np-my-icon-btn" data-act="close-modal">✕</button>
            </div>
            <div class="np-my-modal-body">
              <div class="np-my-form-grid">${fields}</div>
              ${m.error ? `<div class="np-my-error-banner">${escHtml(m.error)}</div>` : ""}
            </div>
            <div class="np-my-modal-foot">
              <button class="np-my-btn" data-act="close-modal">${escHtml(T("取消", "Cancel"))}</button>
              <button class="np-my-btn np-my-btn-primary" data-act="submit-insert" ${m.saving ? "disabled" : ""}>${m.saving ? escHtml(T("提交中...", "Inserting...")) : escHtml(T("确认新增 (INSERT)", "Insert Row"))}</button>
            </div>
          </div>
        </div>`;
    }

    if (m.type === "confirmDelete") {
      return `
        <div class="np-my-modal-backdrop" data-modal-bg="1">
          <div class="np-my-modal" style="width:420px">
            <div class="np-my-modal-head">
              <span>⚠ ${escHtml(T("确认删除数据", "Confirm Delete"))}</span>
              <button class="np-my-icon-btn" data-act="close-modal">✕</button>
            </div>
            <div class="np-my-modal-body">
              <div style="line-height:1.6">
                ${escHtml(T(`即将从表「${state.selectedDb}.${state.selectedTable}」中永久删除选中的 ${m.count} 行记录（事务原子执行）。确定继续吗？`, `Permanently delete ${m.count} selected row(s) from ${state.selectedDb}.${state.selectedTable} in a transaction?`))}
              </div>
            </div>
            <div class="np-my-modal-foot">
              <button class="np-my-btn" data-act="close-modal">${escHtml(T("取消", "Cancel"))}</button>
              <button class="np-my-btn np-my-btn-danger" data-act="do-delete">🗑 ${escHtml(T("确认删除", "Delete"))}</button>
            </div>
          </div>
        </div>`;
    }

    return "";
  }

  function render() {
    if (destroyed) return;
    const activeProf = getActiveProfile();
    const filterQ = state.tableFilter.trim().toLowerCase();
    const visibleTables = filterQ
      ? state.tables.filter((t) => t.name.toLowerCase().includes(filterQ))
      : state.tables;

    container.innerHTML = `
      <div class="np-my-root" data-np-file-drop="mysql-sql-file" data-np-drop-label="${escHtml(T("拖入 .sql 文件执行", "Drop .sql file to execute"))}">
        <div class="np-my-topbar">
          <div class="np-my-top-left">
            <span class="np-my-badge">MySQL Studio</span>
            ${
              state.connectedInfo && activeProf
                ? `<span class="np-my-badge np-my-badge-ok">● ${escHtml(state.connectedInfo.serverKind)} ${escHtml(state.connectedInfo.serverVersion.split("-")[0])}</span>
                   <span class="np-my-meta">${escHtml(activeProf.name)} (${escHtml(activeProf.host)}:${activeProf.port})</span>
                   ${activeProf.sslMode !== "disabled" ? `<span class="np-my-badge">TLS</span>` : ""}`
                : `<span class="np-my-meta">${escHtml(T("未连接", "Disconnected"))}</span>`
            }
          </div>
          <div class="np-my-top-right">
            <span class="np-my-meta" style="opacity:0.85">${escHtml(T("支持直接拖入 .sql 文件执行", "Drop .sql files anywhere to run"))}</span>
            ${
              state.activeProfileId
                ? `<button class="np-my-btn np-my-btn-sm" data-act="refresh-dbs">↻ ${escHtml(T("刷新库表", "Refresh"))}</button>
                   <button class="np-my-btn np-my-btn-sm np-my-btn-danger" data-act="disconnect">${escHtml(T("断开", "Disconnect"))}</button>`
                : ""
            }
          </div>
        </div>

        <div class="np-my-body">
          <aside class="np-my-sidebar">
            <div class="np-my-side-section">
              <div class="np-my-side-title">
                <span>${escHtml(T("连接配置", "Connections"))}</span>
                <button class="np-my-btn np-my-btn-sm" data-act="new-conn">+ ${escHtml(T("新建", "New"))}</button>
              </div>
              <div class="np-my-conn-list">
                ${
                  state.profiles.length === 0
                    ? `<div class="np-my-meta" style="padding:4px 2px">${escHtml(T("暂无连接，点击右上角新建", "No saved connections"))}</div>`
                    : state.profiles
                        .map((p) => {
                          const isOn = p.id === state.activeProfileId;
                          const isBusy = p.id === state.connectingId;
                          return `<div class="np-my-conn-item${isOn ? " active" : ""}" data-connect-id="${escHtml(p.id)}" title="${escHtml(`${p.user}@${p.host}:${p.port}`)}">
                            <span class="np-my-conn-dot${isOn ? " on" : ""}"></span>
                            <span class="np-my-conn-name">${escHtml(isBusy ? T("连接中...", "Connecting...") : p.name)}</span>
                            <span class="np-my-conn-actions">
                              <button class="np-my-icon-btn" data-edit-conn="${escHtml(p.id)}" title="${escHtml(T("编辑", "Edit"))}">✎</button>
                              <button class="np-my-icon-btn" data-del-conn="${escHtml(p.id)}" title="${escHtml(T("删除", "Delete"))}">✕</button>
                            </span>
                          </div>`;
                        })
                        .join("")
                }
              </div>
            </div>

            ${
              state.activeProfileId
                ? `<div class="np-my-side-section">
                    <div class="np-my-side-title">
                      <span>${escHtml(T("数据库", "Database"))} (${state.databases.length})</span>
                    </div>
                    <select class="np-my-select np-my-mono" data-field="db-select" style="width:100%">
                      ${state.databases
                        .map((db) => `<option value="${escHtml(db)}" ${db === state.selectedDb ? "selected" : ""}>${escHtml(db)}</option>`)
                        .join("")}
                    </select>
                    <input class="np-my-input" data-field="table-filter" value="${escHtml(state.tableFilter)}" placeholder="${escHtml(T(`过滤表名 (${state.tables.length})...`, `Filter tables (${state.tables.length})...`))}" />
                  </div>
                  <div class="np-my-table-list">
                    ${
                      state.loadingTables
                        ? `<div class="np-my-meta" style="padding:10px">${escHtml(T("加载中...", "Loading..."))}</div>`
                        : visibleTables.length === 0
                        ? `<div class="np-my-meta" style="padding:10px">${escHtml(T("无匹配的表", "No tables found"))}</div>`
                        : visibleTables
                            .map((t) => {
                              const active = t.name === state.selectedTable ? " active" : "";
                              const isView = String(t.tableType || "").toUpperCase().includes("VIEW");
                              const rowsHint = t.approxRows != null ? fmtApproxRows(t.approxRows) : "";
                              const tip = `${t.name}${t.engine ? " · " + t.engine : ""}${t.approxRows != null ? " · ~" + t.approxRows.toLocaleString() + " rows" : ""}${t.dataBytes != null ? " · " + fmtBytes(t.dataBytes) : ""}${t.comment ? "\n" + t.comment : ""}`;
                              return `<div class="np-my-table-item${active}" data-open-table="${escHtml(t.name)}" title="${escHtml(tip)}">
                                <span class="np-my-table-name">${isView ? "👁 " : "▤ "}${escHtml(t.name)}</span>
                                ${rowsHint ? `<span class="np-my-table-rows">${escHtml(rowsHint)}</span>` : ""}
                              </div>`;
                            })
                            .join("")
                    }
                  </div>`
                : `<div class="np-my-empty" style="font-size:11.5px;padding:16px">${escHtml(T("点击上方连接项建立连接", "Click a connection above to connect"))}</div>`
            }
          </aside>

          <main class="np-my-main">
            <div class="np-my-tabs">
              <div class="np-my-tab-group">
                <button class="np-my-tab${state.activeTab === "data" ? " active" : ""}" data-tab="data">▤ ${escHtml(T("表数据 (CRUD)", "Table Data"))}</button>
                <button class="np-my-tab${state.activeTab === "schema" ? " active" : ""}" data-tab="schema">⚙ ${escHtml(T("表结构 / DDL", "Schema / DDL"))}</button>
                <button class="np-my-tab${state.activeTab === "query" ? " active" : ""}" data-tab="query">❯_ ${escHtml(T("SQL 控制台", "SQL Console"))}</button>
                <button class="np-my-tab${state.activeTab === "sqlfile" ? " active" : ""}" data-tab="sqlfile">📥 ${escHtml(T("拖拽执行 .sql", "Run .sql File"))}${state.sqlFilesQueue.length > 0 ? ` (${state.sqlFilesQueue.length})` : ""}</button>
              </div>
              ${state.selectedTable ? `<span class="np-my-meta np-my-mono">${escHtml(state.selectedDb + "." + state.selectedTable)}</span>` : ""}
            </div>
            <div class="np-my-pane">
              ${
                state.activeTab === "data"
                  ? renderDataTab()
                  : state.activeTab === "schema"
                  ? renderSchemaTab()
                  : state.activeTab === "query"
                  ? renderQueryTab()
                  : renderSqlFileTab()
              }
            </div>
          </main>
        </div>

        ${renderModal()}
      </div>`;
  }

  // ==================== Event Delegation (No Leak, Keeps Typing Fast) ====================

  const onClick = async (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;

    // Close modal if clicking backdrop
    if (target.dataset.modalBg === "1") {
      state.modal = null;
      render();
      return;
    }

    // Edit/Delete connection buttons inside connection item
    const editConnBtn = target.closest("[data-edit-conn]");
    if (editConnBtn) {
      e.stopPropagation();
      const id = editConnBtn.getAttribute("data-edit-conn");
      const prof = state.profiles.find((p) => p.id === id);
      if (prof) openConnModal(prof);
      return;
    }
    const delConnBtn = target.closest("[data-del-conn]");
    if (delConnBtn) {
      e.stopPropagation();
      const id = delConnBtn.getAttribute("data-del-conn");
      if (id === state.activeProfileId) await disconnectCurrent();
      state.profiles = state.profiles.filter((p) => p.id !== id);
      saveProfiles(state.profiles);
      render();
      return;
    }

    const connItem = target.closest("[data-connect-id]");
    if (connItem) {
      const id = connItem.getAttribute("data-connect-id");
      const prof = state.profiles.find((p) => p.id === id);
      if (prof) await connectProfile(prof);
      return;
    }

    const tableItem = target.closest("[data-open-table]");
    if (tableItem) {
      const tbl = tableItem.getAttribute("data-open-table");
      if (tbl) await openTable(tbl);
      return;
    }

    const tabBtn = target.closest("[data-tab]");
    if (tabBtn) {
      state.activeTab = tabBtn.getAttribute("data-tab");
      render();
      return;
    }

    const sortTh = target.closest("[data-sort-col]");
    if (sortTh) {
      const col = sortTh.getAttribute("data-sort-col");
      if (state.orderBy === col) {
        if (state.orderDir === "ASC") state.orderDir = "DESC";
        else {
          state.orderBy = "";
          state.orderDir = "ASC";
        }
      } else {
        state.orderBy = col;
        state.orderDir = "ASC";
      }
      await fetchBrowsePage({ page: 1 });
      return;
    }

    const stmtPill = target.closest("[data-stmt-idx]");
    if (stmtPill) {
      state.sqlResultIdx = Number(stmtPill.getAttribute("data-stmt-idx")) || 0;
      render();
      return;
    }

    const runOneBtn = target.closest("[data-run-one-file]");
    if (runOneBtn) {
      const idx = Number(runOneBtn.getAttribute("data-run-one-file"));
      const item = state.sqlFilesQueue[idx];
      if (item) await runSqlFilesQueue(item.path);
      return;
    }

    const openFileBtn = target.closest("[data-open-file-tab]");
    if (openFileBtn) {
      const idx = Number(openFileBtn.getAttribute("data-open-file-tab"));
      const item = state.sqlFilesQueue[idx];
      if (item) await ctx.editor.openFile(item.path);
      return;
    }

    const rmFileBtn = target.closest("[data-rm-file]");
    if (rmFileBtn) {
      const idx = Number(rmFileBtn.getAttribute("data-rm-file"));
      state.sqlFilesQueue.splice(idx, 1);
      render();
      return;
    }

    const actEl = target.closest("[data-act]");
    if (!actEl) return;
    const act = actEl.getAttribute("data-act");

    switch (act) {
      case "new-conn":
        openConnModal(null);
        break;
      case "close-modal":
        state.modal = null;
        render();
        break;
      case "test-conn":
        await testConnModal();
        break;
      case "save-conn":
        await saveConnModal(false);
        break;
      case "save-and-connect":
        await saveConnModal(true);
        break;
      case "pick-ca-cert": {
        const picked = await ctx.workspace.pickFile(T("选择 CA 证书 (.pem / .crt)", "Select CA Certificate"), ["pem", "crt", "cer"]);
        if (picked && state.modal && state.modal.type === "conn") {
          state.modal.draft.caCertPath = picked;
          render();
        }
        break;
      }
      case "disconnect":
        await disconnectCurrent();
        break;
      case "refresh-dbs":
        await refreshDatabases();
        break;
      case "apply-where":
        state.exactCount = null;
        await fetchBrowsePage({ page: 1 });
        break;
      case "clear-where":
        state.whereClause = "";
        state.exactCount = null;
        await fetchBrowsePage({ page: 1 });
        break;
      case "refresh-browse":
        await fetchBrowsePage({ page: state.page });
        break;
      case "cancel-browse":
        if (state.browseCancelId) await ctx.mysql.cancelQuery(state.browseCancelId).catch(() => {});
        break;
      case "page-first":
        await fetchBrowsePage({ page: 1 });
        break;
      case "page-prev":
        goPrevPage();
        break;
      case "page-next":
        goNextPage();
        break;
      case "exact-count":
        await runExactCount();
        break;
      case "open-insert":
        openInsertModal();
        break;
      case "submit-insert":
        await submitInsertModal();
        break;
      case "save-cell":
        await submitCellModal();
        break;
      case "copy-cell-val":
        if (state.modal && state.modal.type === "cell") {
          try {
            await navigator.clipboard.writeText(state.modal.isNull ? "NULL" : state.modal.value);
            ctx.ui.notify(T("已复制到剪贴板", "Copied to clipboard"));
          } catch {
            // ignore
          }
        }
        break;
      case "confirm-delete":
        if (state.selectedRows.size > 0) {
          state.modal = { type: "confirmDelete", count: state.selectedRows.size };
          render();
        }
        break;
      case "do-delete":
        await executeDeleteSelected();
        break;
      case "open-ddl-tab":
        if (state.schema?.createSql) {
          ctx.editor.createTab(`${state.selectedTable}_ddl.sql`, state.schema.createSql + ";\n", "sql");
        }
        break;
      case "run-sql": {
        const ta = container.querySelector('[data-field="sql-text"]');
        let sel = "";
        if (ta instanceof HTMLTextAreaElement && ta.selectionStart !== ta.selectionEnd) {
          sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        }
        await runSqlConsole(sel.trim() || state.sqlText);
        break;
      }
      case "cancel-sql":
        if (state.sqlCancelId) await ctx.mysql.cancelQuery(state.sqlCancelId).catch(() => {});
        break;
      case "import-editor-sql": {
        const content = ctx.editor.getContent();
        if (content && content.trim()) {
          state.sqlText = content;
          render();
          ctx.ui.notify(T("已载入当前编辑器 SQL", "Loaded SQL from active tab"));
        } else {
          ctx.ui.notify(T("当前编辑器没有文本内容", "Active editor tab is empty"));
        }
        break;
      }
      case "pick-sql-files": {
        const picked = await ctx.workspace.pickFiles(T("选择要执行的 SQL 文件", "Select SQL File(s)"), ["sql", "txt"]);
        if (picked && picked.length > 0) {
          await enqueueSqlFiles(picked, false);
        }
        break;
      }
      case "run-all-sqlfiles":
        await runSqlFilesQueue(null);
        break;
      case "clear-sqlfiles":
        state.sqlFilesQueue = [];
        state.sqlFileResults = [];
        state.sqlFileError = "";
        render();
        break;
      case "cancel-sqlfile":
        if (state.sqlFileCancelId) await ctx.mysql.cancelQuery(state.sqlFileCancelId).catch(() => {});
        break;
    }
  };

  const onDblClick = async (e) => {
    const td = e.target instanceof HTMLElement ? e.target.closest("[data-cell-r]") : null;
    if (!td) return;
    const rIdx = Number(td.getAttribute("data-cell-r"));
    const cIdx = Number(td.getAttribute("data-cell-c"));
    await openCellModal(rIdx, cIdx);
  };

  const onInput = (e) => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;

    const field = t.getAttribute("data-field");
    if (field === "where") {
      state.whereClause = t.value;
      return;
    }
    if (field === "sql-text") {
      state.sqlText = t.value;
      return;
    }
    if (field === "table-filter") {
      state.tableFilter = t.value;
      // Targeted table list filter update without losing input focus!
      const listEl = container.querySelector(".np-my-table-list");
      if (listEl) {
        const q = state.tableFilter.trim().toLowerCase();
        const filtered = q ? state.tables.filter((tb) => tb.name.toLowerCase().includes(q)) : state.tables;
        listEl.innerHTML =
          filtered.length === 0
            ? `<div class="np-my-meta" style="padding:10px">${escHtml(T("无匹配的表", "No tables found"))}</div>`
            : filtered
                .map((tb) => {
                  const active = tb.name === state.selectedTable ? " active" : "";
                  const isView = String(tb.tableType || "").toUpperCase().includes("VIEW");
                  const rowsHint = tb.approxRows != null ? fmtApproxRows(tb.approxRows) : "";
                  return `<div class="np-my-table-item${active}" data-open-table="${escHtml(tb.name)}">
                    <span class="np-my-table-name">${isView ? "👁 " : "▤ "}${escHtml(tb.name)}</span>
                    ${rowsHint ? `<span class="np-my-table-rows">${escHtml(rowsHint)}</span>` : ""}
                  </div>`;
                })
                .join("");
      }
      return;
    }

    const mfield = t.getAttribute("data-mfield");
    if (mfield && state.modal && state.modal.type === "conn") {
      state.modal.draft[mfield] = t.value;
      if (mfield === "sslMode") render();
      return;
    }

    if (t.getAttribute("data-cell-val") === "1" && state.modal && state.modal.type === "cell") {
      state.modal.value = t.value;
      return;
    }

    const insCol = t.getAttribute("data-ins-val");
    if (insCol && state.modal && state.modal.type === "insert") {
      state.modal.values[insCol] = t.value;
    }
  };

  const onChange = async (e) => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;

    if (t.getAttribute("data-chk-all") === "1" && state.browseResult) {
      if (t.checked) {
        state.browseResult.rows.forEach((_, idx) => state.selectedRows.add(idx));
      } else {
        state.selectedRows.clear();
      }
      render();
      return;
    }

    const rowChk = t.getAttribute("data-row-chk");
    if (rowChk !== null) {
      const idx = Number(rowChk);
      if (t.checked) state.selectedRows.add(idx);
      else state.selectedRows.delete(idx);
      render();
      return;
    }

    if (t.getAttribute("data-cell-null") === "1" && state.modal && state.modal.type === "cell") {
      state.modal.isNull = t.checked;
      render();
      return;
    }

    const insNull = t.getAttribute("data-ins-null");
    if (insNull && state.modal && state.modal.type === "insert") {
      state.modal.nulls[insNull] = t.checked;
      render();
      return;
    }

    const field = t.getAttribute("data-field");
    if (field === "db-select") {
      state.selectedTable = "";
      state.schema = null;
      state.browseResult = null;
      await loadTables(t.value);
      return;
    }
    if (field === "page-size") {
      state.pageSize = Number(t.value) || 100;
      await fetchBrowsePage({ page: 1 });
      return;
    }
    if (field === "page-jump") {
      const p = Math.max(1, parseInt(t.value, 10) || 1);
      await fetchBrowsePage({ page: p });
      return;
    }
    if (field === "sql-max-rows") {
      state.sqlMaxRows = Number(t.value) || 2000;
      return;
    }
    if (field === "sql-stop-err") {
      state.sqlStopOnError = t.checked;
      return;
    }
    if (field === "file-stop-err") {
      state.sqlFileStopOnError = t.checked;
      return;
    }
    if (field === "file-use-tx") {
      state.sqlFileUseTx = t.checked;
      return;
    }
    if (field === "auto-run-drop") {
      state.autoRunOnDrop = t.checked;
      ctx.storage.set("auto_run_drop", state.autoRunOnDrop);
      return;
    }

    const act = t.getAttribute("data-act");
    if (act === "export-browse" && t.value && state.browseResult) {
      const fmt = t.value;
      t.value = "";
      const text = exportResultText(state.browseResult, fmt, state.selectedTable || "table");
      ctx.editor.createTab(`${state.selectedTable || "export"}_p${state.page}.${fmt}`, text, fmt);
      return;
    }
    if (act === "export-query" && t.value && state.sqlBatch) {
      const fmt = t.value;
      t.value = "";
      const res = state.sqlBatch.statements[state.sqlResultIdx]?.result;
      if (res) {
        const text = exportResultText(res, fmt, "query_result");
        ctx.editor.createTab(`query_result.${fmt}`, text, fmt);
      }
      return;
    }
    if (act === "pick-history" && t.value !== "") {
      const idx = Number(t.value);
      const hist = loadHistory();
      if (hist[idx]) {
        state.sqlText = hist[idx];
        render();
      }
    }
  };

  const onKeyDown = async (e) => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;

    if (t.getAttribute("data-field") === "where" && e.key === "Enter") {
      e.preventDefault();
      state.exactCount = null;
      await fetchBrowsePage({ page: 1 });
      return;
    }

    if (t.getAttribute("data-field") === "page-jump" && e.key === "Enter") {
      e.preventDefault();
      const p = Math.max(1, parseInt(t.value, 10) || 1);
      await fetchBrowsePage({ page: p });
      return;
    }

    if (t.getAttribute("data-field") === "sql-text" && e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      let sel = "";
      if (t instanceof HTMLTextAreaElement && t.selectionStart !== t.selectionEnd) {
        sel = t.value.slice(t.selectionStart, t.selectionEnd);
      }
      await runSqlConsole(sel.trim() || state.sqlText);
      return;
    }

    if (e.key === "Escape" && state.modal) {
      state.modal = null;
      render();
    }
  };

  // Global NotePadPro Drag-and-Drop bridge (both OS Finder/Explorer & Sidebar tree!)
  const onExternalDrop = (ev) => {
    const detail = ev.detail || {};
    if (detail.key !== "mysql-sql-file") return;
    const paths = Array.isArray(detail.paths) ? detail.paths : [];
    if (paths.length === 0) return;
    enqueueSqlFiles(paths, true);
  };

  container.addEventListener("click", onClick);
  container.addEventListener("dblclick", onDblClick);
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  container.addEventListener("keydown", onKeyDown);
  window.addEventListener("np-file-drop-target", onExternalDrop);

  // Subscribe to real-time SQL file execution progress
  ctx.mysql
    .onSqlFileProgress((prog) => {
      if (destroyed || !state.sqlFileRunning) return;
      if (state.sqlFileCancelId && prog.cancelId !== state.sqlFileCancelId) return;
      state.sqlFileProgress = prog;
      // Fast targeted DOM update of progress bar to avoid full re-render overhead
      const card = container.querySelector("#np-my-progress-card");
      if (card) {
        const pct =
          prog.totalStatements > 0
            ? Math.min(100, Math.round((prog.doneStatements / prog.totalStatements) * 100))
            : 0;
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <div style="font-weight:700">${escHtml(T("正在执行：", "Running: ") + prog.path.split(/[\\/]/).pop())}</div>
            <div class="np-my-meta">${prog.doneStatements} / ${prog.totalStatements} (${pct}%) · ${prog.elapsedMs} ms</div>
          </div>
          <div class="np-my-progress-track"><div class="np-my-progress-bar" style="width:${pct}%"></div></div>
          <div class="np-my-meta">✓ ${prog.succeeded} · ✗ ${prog.failed} · ${T("影响行数", "Affected")}: ${prog.affectedRows}</div>
          ${prog.currentSql ? `<div class="np-my-meta np-my-mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(prog.currentSql)}</div>` : ""}`;
      } else {
        render();
      }
    })
    .then((fn) => {
      if (destroyed) fn();
      else unlistenProgress = fn;
    })
    .catch(() => {});

  activePanelController = {
    enqueueSqlFiles: (paths) => enqueueSqlFiles(paths, false),
  };

  render();

  if (pendingExternalSqlFiles.length > 0) {
    const batch = [...pendingExternalSqlFiles];
    pendingExternalSqlFiles = [];
    enqueueSqlFiles(batch, false);
  }

  return () => {
    destroyed = true;
    activePanelController = null;
    container.removeEventListener("click", onClick);
    container.removeEventListener("dblclick", onDblClick);
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
    container.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("np-file-drop-target", onExternalDrop);
    if (unlistenProgress) {
      try {
        unlistenProgress();
      } catch {
        // ignore
      }
    }
  };
}

export function activate(ctx) {
  const PANEL_ID = "mysql-studio:main";

  ctx.ui.registerPanel({
    id: PANEL_ID,
    title: ctx.isZh ? "MySQL 工作室" : "MySQL Studio",
    render(container) {
      return mountMysqlStudio(ctx, container);
    },
  });

  ctx.ui.registerToolbarAction({
    id: "open",
    label: ctx.isZh ? "MySQL 工作室" : "MySQL Studio",
    icon: "mysql",
    onClick: () => ctx.ui.openPanel(PANEL_ID),
  });

  ctx.ui.registerContextMenuAction({
    id: "run-sql-file",
    label: ctx.isZh ? "在 MySQL 工作室中执行 SQL 文件" : "Run SQL File in MySQL Studio",
    icon: "mysql",
    scopes: ["sidebar-file", "editor", "tab"],
    extensions: ["sql"],
    onClick: (target) => {
      if (target?.path) {
        if (activePanelController) {
          ctx.ui.openPanel(PANEL_ID);
          activePanelController.enqueueSqlFiles([target.path]);
        } else {
          pendingExternalSqlFiles.push(target.path);
          ctx.ui.openPanel(PANEL_ID);
        }
      } else {
        ctx.ui.openPanel(PANEL_ID);
      }
    },
  });
}

export function deactivate() {
  activePanelController = null;
  pendingExternalSqlFiles = [];
}
