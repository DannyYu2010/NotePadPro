use mysql::consts::{ColumnFlags, ColumnType};
use mysql::prelude::Queryable;
use mysql::{
    OptsBuilder, Params, Pool, PoolConstraints, PoolOpts, PooledConn, SslOpts, TxOpts, Value,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlConnConfig {
    pub id: String,
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: String,
    #[serde(default)]
    pub database: Option<String>,
    /// "disabled" | "skip_verify" | "verify_ca"
    #[serde(default = "default_ssl_mode")]
    pub ssl_mode: String,
    #[serde(default)]
    pub ca_cert_path: Option<String>,
    #[serde(default)]
    pub connect_timeout_secs: Option<u64>,
    #[serde(default)]
    pub read_timeout_secs: Option<u64>,
    #[serde(default)]
    pub write_timeout_secs: Option<u64>,
}

fn default_ssl_mode() -> String {
    "disabled".to_string()
}

struct CachedPool {
    pool: Pool,
}

struct ActiveQueryEntry {
    conn_profile_id: String,
    mysql_conn_id: u32,
    cancel_flag: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct MysqlState {
    pools: Mutex<HashMap<String, CachedPool>>,
    active_queries: Mutex<HashMap<String, ActiveQueryEntry>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlConnectResult {
    pub ok: bool,
    pub server_version: String,
    pub server_kind: String,
    pub latency_ms: u64,
    pub current_db: Option<String>,
    pub databases: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlTableSummary {
    pub name: String,
    pub table_type: String,
    pub engine: String,
    pub approx_rows: Option<u64>,
    pub data_bytes: Option<u64>,
    pub index_bytes: Option<u64>,
    pub comment: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlColumnMeta {
    pub name: String,
    pub column_type: String,
    pub nullable: bool,
    pub key: String,
    pub default_value: Option<String>,
    pub extra: String,
    pub comment: String,
    pub is_primary: bool,
    pub is_auto_increment: bool,
    pub is_binary: bool,
    pub is_large: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlIndexMeta {
    pub name: String,
    pub columns: Vec<String>,
    pub unique: bool,
    pub index_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlTableSchema {
    pub database: String,
    pub table: String,
    pub columns: Vec<MysqlColumnMeta>,
    pub primary_keys: Vec<String>,
    pub indexes: Vec<MysqlIndexMeta>,
    pub create_sql: String,
    pub approx_rows: Option<u64>,
    pub data_bytes: Option<u64>,
    pub engine: Option<String>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlResultColumn {
    pub name: String,
    pub col_type: String,
    pub is_binary: bool,
    pub is_numeric: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlCell {
    pub is_null: bool,
    pub value: String,
    pub truncated: bool,
    pub byte_len: usize,
    pub is_binary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlQueryResult {
    pub columns: Vec<MysqlResultColumn>,
    pub rows: Vec<Vec<MysqlCell>>,
    pub has_more: bool,
    pub truncated_rows: bool,
    pub affected_rows: u64,
    pub last_insert_id: Option<u64>,
    pub elapsed_ms: u64,
    pub used_seek: bool,
    pub used_deferred_join: bool,
    pub executed_sql: String,
    pub info: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlBrowseParams {
    pub conn_id: String,
    pub database: String,
    pub table: String,
    pub page: u64,
    pub page_size: u32,
    #[serde(default)]
    pub where_clause: Option<String>,
    #[serde(default)]
    pub order_by: Option<String>,
    #[serde(default)]
    pub order_dir: Option<String>,
    /// Single-column primary key name (enables O(log N) keyset seek & deferred join)
    #[serde(default)]
    pub pk_col: Option<String>,
    /// Seek cursor value (last/first PK value from current page)
    #[serde(default)]
    pub seek_cursor: Option<String>,
    /// "next" | "prev"
    #[serde(default)]
    pub seek_dir: Option<String>,
    #[serde(default)]
    pub max_cell_chars: Option<usize>,
    #[serde(default)]
    pub cancel_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlColVal {
    pub column: String,
    pub value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlMutationResult {
    pub affected_rows: u64,
    pub last_insert_id: Option<u64>,
    pub elapsed_ms: u64,
    pub executed_sql: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlExecStatementResult {
    pub index: usize,
    pub sql_preview: String,
    pub ok: bool,
    pub error: Option<String>,
    pub result: Option<MysqlQueryResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlBatchResult {
    pub statements: Vec<MysqlExecStatementResult>,
    pub total_elapsed_ms: u64,
    pub cancelled: bool,
    pub current_db: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlSqlFilePreview {
    pub path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub encoding: String,
    pub statement_count: usize,
    pub preview_lines: String,
    pub has_destructive_ops: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlExecSqlFileParams {
    pub conn_id: String,
    pub database: Option<String>,
    pub path: String,
    pub stop_on_error: bool,
    pub use_transaction: bool,
    #[serde(default)]
    pub cancel_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlSqlFileError {
    pub index: usize,
    pub line: usize,
    pub sql_preview: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlSqlFileProgress {
    pub cancel_id: String,
    pub path: String,
    pub done_statements: usize,
    pub total_statements: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub affected_rows: u64,
    pub elapsed_ms: u64,
    pub current_sql: String,
    pub finished: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlSqlFileResult {
    pub path: String,
    pub encoding: String,
    pub total_statements: usize,
    pub executed_statements: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub affected_rows: u64,
    pub elapsed_ms: u64,
    pub cancelled: bool,
    pub errors: Vec<MysqlSqlFileError>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlExactCountResult {
    pub count: u64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlFullCellResult {
    pub is_null: bool,
    pub is_binary: bool,
    pub byte_len: usize,
    pub value: String,
    pub truncated: bool,
}

fn quote_ident(name: &str) -> String {
    format!("`{}`", name.replace('`', "``"))
}

fn build_opts(config: &MysqlConnConfig) -> Result<OptsBuilder, String> {
    let host = config.host.trim();
    if host.is_empty() {
        return Err("主机地址不能为空".to_string());
    }
    let port = if config.port == 0 { 3306 } else { config.port };
    let connect_timeout = Duration::from_secs(config.connect_timeout_secs.unwrap_or(8).clamp(2, 60));
    let read_timeout = Duration::from_secs(config.read_timeout_secs.unwrap_or(60).clamp(5, 3600));
    let write_timeout = Duration::from_secs(config.write_timeout_secs.unwrap_or(60).clamp(5, 3600));

    let constraints = PoolConstraints::new(1, 6).expect("valid pool constraints");
    let pool_opts = PoolOpts::default()
        .with_constraints(constraints)
        .with_reset_connection(false);

    let db_opt = config
        .database
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let mut builder = OptsBuilder::new()
        .ip_or_hostname(Some(host.to_string()))
        .tcp_port(port)
        .user(Some(config.user.clone()))
        .pass(Some(config.password.clone()))
        .db_name(db_opt)
        .prefer_socket(false)
        .tcp_nodelay(true)
        .tcp_keepalive_time_ms(Some(30_000))
        .tcp_connect_timeout(Some(connect_timeout))
        .read_timeout(Some(read_timeout))
        .write_timeout(Some(write_timeout))
        .pool_opts(pool_opts);

    match config.ssl_mode.as_str() {
        "skip_verify" => {
            let ssl = SslOpts::default()
                .with_danger_accept_invalid_certs(true)
                .with_danger_skip_domain_validation(true);
            builder = builder.ssl_opts(Some(ssl));
        }
        "verify_ca" => {
            let mut ssl = SslOpts::default();
            if let Some(ca) = config
                .ca_cert_path
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                let p = PathBuf::from(ca);
                if !p.is_file() {
                    return Err(format!("CA 证书文件不存在: {}", ca));
                }
                ssl = ssl.with_root_cert_path(Some(p));
            }
            builder = builder.ssl_opts(Some(ssl));
        }
        _ => {
            builder = builder.ssl_opts(None::<SslOpts>);
        }
    }

    Ok(builder)
}

fn friendly_mysql_err(err: &mysql::Error) -> String {
    let raw = err.to_string();
    if raw.contains("Access denied") {
        return format!("认证失败（用户名/密码或来源 IP 无权限）：{}", raw);
    }
    if raw.contains("Connection refused") || raw.contains("actively refused") {
        return format!("连接被拒绝，请检查主机、端口及数据库服务是否已启动：{}", raw);
    }
    if raw.contains("timed out") || raw.contains("Timeout") {
        return format!("连接或查询超时，请检查网络/防火墙或调大超时时间：{}", raw);
    }
    if raw.contains("certificate") || raw.contains("TLS") || raw.contains("SSL") || raw.contains("handshake") {
        return format!("TLS/SSL 握手失败（内网或自签名证书请切换为「TLS 忽略自签名证书」）：{}", raw);
    }
    raw
}

fn detect_server_kind(version_str: &str, comment_str: &str) -> String {
    let combined = format!("{} {}", version_str, comment_str).to_lowercase();
    if combined.contains("oceanbase") {
        "OceanBase".to_string()
    } else if combined.contains("mariadb") {
        "MariaDB".to_string()
    } else if combined.contains("tidb") {
        "TiDB".to_string()
    } else {
        "MySQL".to_string()
    }
}

fn get_pool(state: &MysqlState, conn_id: &str) -> Result<Pool, String> {
    let guard = state.pools.lock().map_err(|_| "状态锁异常".to_string())?;
    guard
        .get(conn_id)
        .map(|c| c.pool.clone())
        .ok_or_else(|| "当前连接未建立或已断开，请先连接数据库".to_string())
}

fn register_active_query(
    state: &MysqlState,
    cancel_id: Option<&str>,
    conn_profile_id: &str,
    mysql_conn_id: u32,
) -> Option<Arc<AtomicBool>> {
    let cid = cancel_id?.trim();
    if cid.is_empty() {
        return None;
    }
    let flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = state.active_queries.lock() {
        guard.insert(
            cid.to_string(),
            ActiveQueryEntry {
                conn_profile_id: conn_profile_id.to_string(),
                mysql_conn_id,
                cancel_flag: flag.clone(),
            },
        );
    }
    Some(flag)
}

fn unregister_active_query(state: &MysqlState, cancel_id: Option<&str>) {
    if let Some(cid) = cancel_id.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(mut guard) = state.active_queries.lock() {
            guard.remove(cid);
        }
    }
}

fn col_type_label(ct: ColumnType) -> String {
    match ct {
        ColumnType::MYSQL_TYPE_TINY => "TINYINT",
        ColumnType::MYSQL_TYPE_SHORT => "SMALLINT",
        ColumnType::MYSQL_TYPE_LONG => "INT",
        ColumnType::MYSQL_TYPE_FLOAT => "FLOAT",
        ColumnType::MYSQL_TYPE_DOUBLE => "DOUBLE",
        ColumnType::MYSQL_TYPE_NULL => "NULL",
        ColumnType::MYSQL_TYPE_TIMESTAMP | ColumnType::MYSQL_TYPE_TIMESTAMP2 => "TIMESTAMP",
        ColumnType::MYSQL_TYPE_LONGLONG => "BIGINT",
        ColumnType::MYSQL_TYPE_INT24 => "MEDIUMINT",
        ColumnType::MYSQL_TYPE_DATE | ColumnType::MYSQL_TYPE_NEWDATE => "DATE",
        ColumnType::MYSQL_TYPE_TIME | ColumnType::MYSQL_TYPE_TIME2 => "TIME",
        ColumnType::MYSQL_TYPE_DATETIME | ColumnType::MYSQL_TYPE_DATETIME2 => "DATETIME",
        ColumnType::MYSQL_TYPE_YEAR => "YEAR",
        ColumnType::MYSQL_TYPE_VARCHAR | ColumnType::MYSQL_TYPE_VAR_STRING => "VARCHAR",
        ColumnType::MYSQL_TYPE_BIT => "BIT",
        ColumnType::MYSQL_TYPE_JSON => "JSON",
        ColumnType::MYSQL_TYPE_DECIMAL | ColumnType::MYSQL_TYPE_NEWDECIMAL => "DECIMAL",
        ColumnType::MYSQL_TYPE_ENUM => "ENUM",
        ColumnType::MYSQL_TYPE_SET => "SET",
        ColumnType::MYSQL_TYPE_TINY_BLOB => "TINYBLOB",
        ColumnType::MYSQL_TYPE_MEDIUM_BLOB => "MEDIUMBLOB",
        ColumnType::MYSQL_TYPE_LONG_BLOB => "LONGBLOB",
        ColumnType::MYSQL_TYPE_BLOB => "BLOB/TEXT",
        ColumnType::MYSQL_TYPE_STRING => "CHAR",
        ColumnType::MYSQL_TYPE_GEOMETRY => "GEOMETRY",
        _ => "UNKNOWN",
    }
    .to_string()
}

fn is_numeric_col_type(ct: ColumnType) -> bool {
    matches!(
        ct,
        ColumnType::MYSQL_TYPE_TINY
            | ColumnType::MYSQL_TYPE_SHORT
            | ColumnType::MYSQL_TYPE_LONG
            | ColumnType::MYSQL_TYPE_LONGLONG
            | ColumnType::MYSQL_TYPE_INT24
            | ColumnType::MYSQL_TYPE_FLOAT
            | ColumnType::MYSQL_TYPE_DOUBLE
            | ColumnType::MYSQL_TYPE_DECIMAL
            | ColumnType::MYSQL_TYPE_NEWDECIMAL
            | ColumnType::MYSQL_TYPE_YEAR
    )
}

fn is_binary_col(ct: ColumnType, flags: ColumnFlags, charset: u16) -> bool {
    // Charset 63 in MySQL is `binary`
    if matches!(
        ct,
        ColumnType::MYSQL_TYPE_BIT | ColumnType::MYSQL_TYPE_GEOMETRY
    ) {
        return true;
    }
    if charset == 63
        && (flags.contains(ColumnFlags::BINARY_FLAG)
            || matches!(
                ct,
                ColumnType::MYSQL_TYPE_BLOB
                    | ColumnType::MYSQL_TYPE_TINY_BLOB
                    | ColumnType::MYSQL_TYPE_MEDIUM_BLOB
                    | ColumnType::MYSQL_TYPE_LONG_BLOB
                    | ColumnType::MYSQL_TYPE_VAR_STRING
                    | ColumnType::MYSQL_TYPE_STRING
            ))
    {
        return true;
    }
    false
}

fn truncate_utf8_chars(s: &str, max_chars: usize) -> (String, bool) {
    if max_chars == 0 {
        return (s.to_string(), false);
    }
    let mut iter = s.char_indices();
    if let Some((byte_idx, _)) = iter.nth(max_chars) {
        (s[..byte_idx].to_string(), true)
    } else {
        (s.to_string(), false)
    }
}

fn bytes_to_hex_preview(bytes: &[u8], max_bytes: usize) -> (String, bool) {
    let take = bytes.len().min(max_bytes);
    let mut out = String::with_capacity(2 + take * 2);
    out.push_str("0x");
    for b in &bytes[..take] {
        use std::fmt::Write;
        let _ = write!(&mut out, "{:02X}", b);
    }
    (out, bytes.len() > take)
}

fn format_mysql_value(val: Value, col_is_binary: bool, max_chars: usize) -> MysqlCell {
    match val {
        Value::NULL => MysqlCell {
            is_null: true,
            value: String::new(),
            truncated: false,
            byte_len: 0,
            is_binary: false,
        },
        Value::Int(v) => {
            let s = v.to_string();
            let byte_len = s.len();
            MysqlCell {
                is_null: false,
                value: s,
                truncated: false,
                byte_len,
                is_binary: false,
            }
        }
        Value::UInt(v) => {
            let s = v.to_string();
            let byte_len = s.len();
            MysqlCell {
                is_null: false,
                value: s,
                truncated: false,
                byte_len,
                is_binary: false,
            }
        }
        Value::Float(v) => {
            let s = v.to_string();
            let byte_len = s.len();
            MysqlCell {
                is_null: false,
                value: s,
                truncated: false,
                byte_len,
                is_binary: false,
            }
        }
        Value::Double(v) => {
            let s = v.to_string();
            let byte_len = s.len();
            MysqlCell {
                is_null: false,
                value: s,
                truncated: false,
                byte_len,
                is_binary: false,
            }
        }
        Value::Date(y, m, d, hh, mm, ss, us) => {
            let s = if hh == 0 && mm == 0 && ss == 0 && us == 0 {
                format!("{:04}-{:02}-{:02}", y, m, d)
            } else if us == 0 {
                format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", y, m, d, hh, mm, ss)
            } else {
                format!(
                    "{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:06}",
                    y, m, d, hh, mm, ss, us
                )
            };
            let byte_len = s.len();
            MysqlCell {
                is_null: false,
                value: s,
                truncated: false,
                byte_len,
                is_binary: false,
            }
        }
        Value::Time(neg, days, hh, mm, ss, us) => {
            let total_h = days * 24 + u32::from(hh);
            let sign = if neg { "-" } else { "" };
            let s = if us == 0 {
                format!("{}{:02}:{:02}:{:02}", sign, total_h, mm, ss)
            } else {
                format!("{}{:02}:{:02}:{:02}.{:06}", sign, total_h, mm, ss, us)
            };
            let byte_len = s.len();
            MysqlCell {
                is_null: false,
                value: s,
                truncated: false,
                byte_len,
                is_binary: false,
            }
        }
        Value::Bytes(bytes) => {
            let byte_len = bytes.len();
            if col_is_binary {
                let (hex, truncated) = bytes_to_hex_preview(&bytes, 64);
                return MysqlCell {
                    is_null: false,
                    value: hex,
                    truncated,
                    byte_len,
                    is_binary: true,
                };
            }
            match String::from_utf8(bytes) {
                Ok(text) => {
                    let (val_str, truncated) = truncate_utf8_chars(&text, max_chars);
                    MysqlCell {
                        is_null: false,
                        value: val_str,
                        truncated,
                        byte_len,
                        is_binary: false,
                    }
                }
                Err(e) => {
                    let raw = e.into_bytes();
                    let (hex, truncated) = bytes_to_hex_preview(&raw, 64);
                    MysqlCell {
                        is_null: false,
                        value: hex,
                        truncated,
                        byte_len,
                        is_binary: true,
                    }
                }
            }
        }
    }
}

fn value_to_string_lossy(val: Value) -> String {
    match val {
        Value::NULL => String::new(),
        Value::Bytes(b) => String::from_utf8_lossy(&b).into_owned(),
        Value::Int(v) => v.to_string(),
        Value::UInt(v) => v.to_string(),
        Value::Float(v) => v.to_string(),
        Value::Double(v) => v.to_string(),
        Value::Date(y, m, d, hh, mm, ss, us) => {
            if hh == 0 && mm == 0 && ss == 0 && us == 0 {
                format!("{:04}-{:02}-{:02}", y, m, d)
            } else if us == 0 {
                format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", y, m, d, hh, mm, ss)
            } else {
                format!(
                    "{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:06}",
                    y, m, d, hh, mm, ss, us
                )
            }
        }
        Value::Time(neg, days, hh, mm, ss, _) => {
            let total_h = days * 24 + u32::from(hh);
            let sign = if neg { "-" } else { "" };
            format!("{}{:02}:{:02}:{:02}", sign, total_h, mm, ss)
        }
    }
}

fn value_to_opt_u64(val: Value) -> Option<u64> {
    match val {
        Value::NULL => None,
        Value::UInt(v) => Some(v),
        Value::Int(v) => u64::try_from(v).ok(),
        Value::Bytes(b) => std::str::from_utf8(&b).ok()?.trim().parse::<u64>().ok(),
        _ => None,
    }
}

fn ensure_selected_db(conn: &mut PooledConn, database: Option<&str>) -> Result<(), String> {
    if let Some(db) = database.map(str::trim).filter(|s| !s.is_empty()) {
        conn.query_drop(format!("USE {}", quote_ident(db)))
            .map_err(|e| friendly_mysql_err(&e))?;
    }
    Ok(())
}

fn fetch_databases(conn: &mut PooledConn) -> Result<Vec<String>, String> {
    let rows: Vec<mysql::Row> = conn
        .query("SHOW DATABASES")
        .map_err(|e| friendly_mysql_err(&e))?;
    let mut dbs = Vec::with_capacity(rows.len());
    for mut r in rows {
        if let Some(v) = r.take(0) {
            let name = value_to_string_lossy(v);
            if !name.is_empty() {
                dbs.push(name);
            }
        }
    }
    Ok(dbs)
}

fn fetch_server_meta(conn: &mut PooledConn) -> (String, String, Option<String>) {
    let mut version = String::new();
    let mut comment = String::new();
    let mut current_db: Option<String> = None;
    if let Ok(Some(mut row)) = conn.query_first::<mysql::Row, _>(
        "SELECT VERSION(), @@version_comment, DATABASE()",
    ) {
        if let Some(v) = row.take(0) {
            version = value_to_string_lossy(v);
        }
        if let Some(v) = row.take(1) {
            comment = value_to_string_lossy(v);
        }
        if let Some(v) = row.take(2) {
            let db = value_to_string_lossy(v);
            if !db.is_empty() {
                current_db = Some(db);
            }
        }
    } else if let Ok(Some(mut row)) = conn.query_first::<mysql::Row, _>("SELECT VERSION()") {
        if let Some(v) = row.take(0) {
            version = value_to_string_lossy(v);
        }
    }
    let kind = detect_server_kind(&version, &comment);
    (version, kind, current_db)
}

fn consume_query_result<P: mysql::prelude::Protocol>(
    qres: &mut mysql::QueryResult<'_, '_, '_, P>,
    row_cap: usize,
    max_cell_chars: usize,
) -> Result<(Vec<MysqlResultColumn>, Vec<Vec<MysqlCell>>, bool, u64, Option<u64>, String), String> {
    let affected_rows = qres.affected_rows();
    let last_insert_id = qres.last_insert_id().filter(|&id| id > 0);
    let info = qres.info_str().into_owned();

    let mut columns = Vec::new();
    let mut col_binary_flags = Vec::new();
    let mut rows: Vec<Vec<MysqlCell>> = Vec::new();
    let mut truncated_rows = false;

    if let Some(result_set) = qres.iter() {
        let cols_ref = result_set.columns();
        for c in cols_ref.as_ref() {
            let ct = c.column_type();
            let is_bin = is_binary_col(ct, c.flags(), c.character_set());
            let is_num = is_numeric_col_type(ct);
            col_binary_flags.push(is_bin);
            columns.push(MysqlResultColumn {
                name: c.name_str().into_owned(),
                col_type: col_type_label(ct),
                is_binary: is_bin,
                is_numeric: is_num,
            });
        }

        for row_res in result_set {
            let row = row_res.map_err(|e| friendly_mysql_err(&e))?;
            if rows.len() >= row_cap {
                truncated_rows = true;
                break;
            }
            let raw_vals = row.unwrap_raw();
            let mut cells = Vec::with_capacity(raw_vals.len());
            for (idx, v) in raw_vals.into_iter().enumerate() {
                let is_bin = col_binary_flags.get(idx).copied().unwrap_or(false);
                cells.push(format_mysql_value(v.unwrap_or(Value::NULL), is_bin, max_cell_chars));
            }
            rows.push(cells);
        }
    }

    Ok((columns, rows, truncated_rows, affected_rows, last_insert_id, info))
}

/// Stream a single SQL query result set with a strict row cap so huge un-limited SELECTs never OOM.
fn run_streaming_query(
    conn: &mut PooledConn,
    sql: &str,
    params: Params,
    max_rows: usize,
    max_cell_chars: usize,
    used_seek: bool,
    used_deferred_join: bool,
    reverse_rows: bool,
    detect_has_more: bool,
) -> Result<MysqlQueryResult, String> {
    let started = Instant::now();
    let row_cap = if detect_has_more {
        max_rows.saturating_add(1)
    } else {
        max_rows
    };

    let (columns, mut rows, truncated_rows, affected_rows, last_insert_id, info) = match params {
        Params::Empty => {
            let mut qres = conn.query_iter(sql).map_err(|e| friendly_mysql_err(&e))?;
            let out = consume_query_result(&mut qres, row_cap, max_cell_chars)?;
            drop(qres);
            out
        }
        other => {
            let mut qres = conn
                .exec_iter(sql, other)
                .map_err(|e| friendly_mysql_err(&e))?;
            let out = consume_query_result(&mut qres, row_cap, max_cell_chars)?;
            drop(qres);
            out
        }
    };

    let mut has_more = false;
    if detect_has_more && rows.len() > max_rows {
        rows.truncate(max_rows);
        has_more = true;
    } else if truncated_rows {
        has_more = true;
    }

    if reverse_rows {
        rows.reverse();
    }

    Ok(MysqlQueryResult {
        columns,
        rows,
        has_more,
        truncated_rows,
        affected_rows,
        last_insert_id,
        elapsed_ms: started.elapsed().as_millis() as u64,
        used_seek,
        used_deferred_join,
        executed_sql: sql.to_string(),
        info,
    })
}

// ==================== High-Accuracy SQL Script Splitter ====================

#[derive(Debug, Clone)]
pub struct SplitSqlStatement {
    pub sql: String,
    pub start_line: usize,
}

fn try_parse_delimiter_directive(line: &str) -> Option<String> {
    let trimmed = line.trim();
    if trimmed.len() < 10 {
        return None;
    }
    let prefix = trimmed.get(0..9)?;
    if !prefix.eq_ignore_ascii_case("delimiter") {
        return None;
    }
    let rest = trimmed[9..].trim_start();
    if rest.len() == trimmed[9..].len() {
        return None; // must have whitespace after DELIMITER
    }
    let delim = rest.split_whitespace().next()?.trim();
    if delim.is_empty() {
        return None;
    }
    Some(delim.to_string())
}

/// Splits a multi-statement MySQL/MariaDB/OceanBase SQL script cleanly, respecting:
/// - Single/double/backtick quotes and backslash/doubled escapes
/// - `-- ` and `#` line comments
/// - `/* ... */` block comments (and MySQL `/*!...*/` conditional comments)
/// - `DELIMITER $$` / `DELIMITER //` / `DELIMITER ;` directives
pub fn split_sql_statements(input: &str) -> Vec<SplitSqlStatement> {
    let mut out = Vec::new();
    let mut delimiter = ";".to_string();
    let bytes = input.as_bytes();
    let len = bytes.len();

    let mut cur = String::new();
    let mut cur_start_line: usize = 1;
    let mut has_non_ws_or_comment = false;

    let mut i: usize = 0;
    let mut line: usize = 1;
    let mut at_line_start = true;
    let mut in_single = false;
    let mut in_double = false;
    let mut in_backtick = false;
    let mut in_line_comment = false;
    let mut in_block_comment = false;
    let mut keep_block_comment = false;

    while i < len {
        let b = bytes[i];

        // Handle DELIMITER directive at line start when outside quotes/comments and buffer is empty
        if at_line_start && !in_single && !in_double && !in_backtick && !in_line_comment && !in_block_comment {
            if !has_non_ws_or_comment {
                // Peek current line
                let mut line_end = i;
                while line_end < len && bytes[line_end] != b'\n' {
                    line_end += 1;
                }
                let line_slice = &input[i..line_end];
                if let Some(new_delim) = try_parse_delimiter_directive(line_slice) {
                    delimiter = new_delim;
                    cur.clear();
                    i = if line_end < len { line_end + 1 } else { line_end };
                    line += 1;
                    at_line_start = true;
                    continue;
                }
            }
        }

        if in_line_comment {
            if b == b'\n' {
                in_line_comment = false;
                cur.push('\n');
                line += 1;
                at_line_start = true;
            }
            i += 1;
            continue;
        }

        if in_block_comment {
            if b == b'*' && i + 1 < len && bytes[i + 1] == b'/' {
                in_block_comment = false;
                if keep_block_comment {
                    cur.push_str("*/");
                }
                keep_block_comment = false;
                i += 2;
                at_line_start = false;
                continue;
            }
            if b == b'\n' {
                line += 1;
                at_line_start = true;
            } else {
                at_line_start = false;
            }
            // Advance one full UTF-8 char
            let ch = input[i..].chars().next().unwrap();
            if keep_block_comment {
                cur.push(ch);
            }
            i += ch.len_utf8();
            continue;
        }

        if in_single {
            if b == b'\\' && i + 1 < len {
                cur.push('\\');
                let next_ch = input[i + 1..].chars().next().unwrap();
                cur.push(next_ch);
                if next_ch == '\n' {
                    line += 1;
                }
                i += 1 + next_ch.len_utf8();
                at_line_start = false;
                continue;
            }
            if b == b'\'' {
                cur.push('\'');
                if i + 1 < len && bytes[i + 1] == b'\'' {
                    cur.push('\'');
                    i += 2;
                } else {
                    in_single = false;
                    i += 1;
                }
                at_line_start = false;
                continue;
            }
            if b == b'\n' {
                line += 1;
            }
            let ch = input[i..].chars().next().unwrap();
            cur.push(ch);
            i += ch.len_utf8();
            at_line_start = false;
            continue;
        }

        if in_double {
            if b == b'\\' && i + 1 < len {
                cur.push('\\');
                let next_ch = input[i + 1..].chars().next().unwrap();
                cur.push(next_ch);
                if next_ch == '\n' {
                    line += 1;
                }
                i += 1 + next_ch.len_utf8();
                at_line_start = false;
                continue;
            }
            if b == b'"' {
                cur.push('"');
                if i + 1 < len && bytes[i + 1] == b'"' {
                    cur.push('"');
                    i += 2;
                } else {
                    in_double = false;
                    i += 1;
                }
                at_line_start = false;
                continue;
            }
            if b == b'\n' {
                line += 1;
            }
            let ch = input[i..].chars().next().unwrap();
            cur.push(ch);
            i += ch.len_utf8();
            at_line_start = false;
            continue;
        }

        if in_backtick {
            if b == b'`' {
                cur.push('`');
                if i + 1 < len && bytes[i + 1] == b'`' {
                    cur.push('`');
                    i += 2;
                } else {
                    in_backtick = false;
                    i += 1;
                }
                at_line_start = false;
                continue;
            }
            if b == b'\n' {
                line += 1;
            }
            let ch = input[i..].chars().next().unwrap();
            cur.push(ch);
            i += ch.len_utf8();
            at_line_start = false;
            continue;
        }

        // Check for delimiter match outside quotes/comments
        let delim_bytes = delimiter.as_bytes();
        if !delim_bytes.is_empty()
            && i + delim_bytes.len() <= len
            && &bytes[i..i + delim_bytes.len()] == delim_bytes
        {
            if has_non_ws_or_comment {
                let stmt = cur.trim().to_string();
                if !stmt.is_empty() {
                    out.push(SplitSqlStatement {
                        sql: stmt,
                        start_line: cur_start_line,
                    });
                }
            }
            cur.clear();
            has_non_ws_or_comment = false;
            i += delim_bytes.len();
            at_line_start = false;
            continue;
        }

        // Start of comments
        if b == b'-' && i + 1 < len && bytes[i + 1] == b'-' {
            let next_ok = i + 2 >= len
                || matches!(bytes[i + 2], b' ' | b'\t' | b'\r' | b'\n');
            if next_ok {
                in_line_comment = true;
                i += 2;
                at_line_start = false;
                continue;
            }
        }
        if b == b'#' {
            in_line_comment = true;
            i += 1;
            at_line_start = false;
            continue;
        }
        if b == b'/' && i + 1 < len && bytes[i + 1] == b'*' {
            let is_conditional = i + 2 < len && bytes[i + 2] == b'!';
            let is_hint = i + 2 < len && bytes[i + 2] == b'+';
            if is_conditional && !has_non_ws_or_comment {
                cur_start_line = line;
                has_non_ws_or_comment = true;
            }
            in_block_comment = true;
            keep_block_comment = is_conditional || is_hint || has_non_ws_or_comment;
            if keep_block_comment {
                cur.push_str("/*");
            }
            i += 2;
            at_line_start = false;
            continue;
        }

        // Quotes
        if b == b'\'' {
            if !has_non_ws_or_comment {
                cur_start_line = line;
                has_non_ws_or_comment = true;
            }
            in_single = true;
            cur.push('\'');
            i += 1;
            at_line_start = false;
            continue;
        }
        if b == b'"' {
            if !has_non_ws_or_comment {
                cur_start_line = line;
                has_non_ws_or_comment = true;
            }
            in_double = true;
            cur.push('"');
            i += 1;
            at_line_start = false;
            continue;
        }
        if b == b'`' {
            if !has_non_ws_or_comment {
                cur_start_line = line;
                has_non_ws_or_comment = true;
            }
            in_backtick = true;
            cur.push('`');
            i += 1;
            at_line_start = false;
            continue;
        }

        // Normal characters
        if b == b'\n' {
            line += 1;
            at_line_start = true;
            if has_non_ws_or_comment {
                cur.push('\n');
            }
            i += 1;
            continue;
        }
        if matches!(b, b' ' | b'\t' | b'\r') {
            if has_non_ws_or_comment {
                cur.push(b as char);
            }
            i += 1;
            continue;
        }

        if !has_non_ws_or_comment {
            cur_start_line = line;
            has_non_ws_or_comment = true;
        }
        at_line_start = false;
        let ch = input[i..].chars().next().unwrap();
        cur.push(ch);
        i += ch.len_utf8();
    }

    if has_non_ws_or_comment {
        let stmt = cur.trim().to_string();
        if !stmt.is_empty() {
            out.push(SplitSqlStatement {
                sql: stmt,
                start_line: cur_start_line,
            });
        }
    }

    out
}

fn decode_sql_file_bytes(bytes: &[u8]) -> (String, String) {
    // Strip UTF-8 BOM if present
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        if let Ok(s) = std::str::from_utf8(&bytes[3..]) {
            return (s.to_string(), "UTF-8 (BOM)".to_string());
        }
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        return (s.to_string(), "UTF-8".to_string());
    }
    // Auto-detect encoding using chardetng (handles GBK/GB18030/UTF-16 SQL dumps cleanly)
    let mut detector = chardetng::EncodingDetector::new();
    let sample_len = bytes.len().min(65536);
    detector.feed(&bytes[..sample_len], bytes.len() <= sample_len);
    let enc = detector.guess(None, true);
    let (decoded, _, _) = enc.decode(bytes);
    (decoded.into_owned(), enc.name().to_string())
}

fn one_line_preview(sql: &str, max_chars: usize) -> String {
    let compact: String = sql
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let (head, trunc) = truncate_utf8_chars(&compact, max_chars);
    if trunc {
        format!("{}...", head)
    } else {
        head
    }
}

fn has_destructive_sql(stmts: &[SplitSqlStatement]) -> bool {
    for st in stmts {
        let upper: String = st
            .sql
            .chars()
            .take(64)
            .collect::<String>()
            .to_uppercase();
        if upper.contains("DROP DATABASE")
            || upper.contains("DROP TABLE")
            || upper.contains("TRUNCATE ")
            || (upper.starts_with("DELETE ") && !st.sql.to_uppercase().contains("WHERE "))
        {
            return true;
        }
    }
    false
}

// ==================== Tauri Commands (All Async / Spawn Blocking) ====================

#[tauri::command]
pub async fn mysql_test_connection(config: MysqlConnConfig) -> Result<MysqlConnectResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let opts = build_opts(&config)?;
        let mut conn = mysql::Conn::new(opts).map_err(|e| friendly_mysql_err(&e))?;
        let (server_version, server_kind, current_db) = {
            let mut version = String::new();
            let mut comment = String::new();
            let mut cur_db = None;
            if let Ok(Some(mut row)) = conn
                .query_first::<mysql::Row, _>("SELECT VERSION(), @@version_comment, DATABASE()")
            {
                if let Some(v) = row.take(0) {
                    version = value_to_string_lossy(v);
                }
                if let Some(v) = row.take(1) {
                    comment = value_to_string_lossy(v);
                }
                if let Some(v) = row.take(2) {
                    let s = value_to_string_lossy(v);
                    if !s.is_empty() {
                        cur_db = Some(s);
                    }
                }
            }
            let kind = detect_server_kind(&version, &comment);
            (version, kind, cur_db)
        };
        let latency_ms = started.elapsed().as_millis() as u64;
        Ok(MysqlConnectResult {
            ok: true,
            server_version: server_version.clone(),
            server_kind: server_kind.clone(),
            latency_ms,
            current_db,
            databases: Vec::new(),
            message: format!("连接成功：{} {} ({} ms)", server_kind, server_version, latency_ms),
        })
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_connect(
    state: State<'_, MysqlState>,
    config: MysqlConnConfig,
) -> Result<MysqlConnectResult, String> {
    let conn_id = config.id.clone();
    let (pool, result, cached) = tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let opts = build_opts(&config)?;
        let pool = Pool::new(opts).map_err(|e| friendly_mysql_err(&e))?;
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;
        let (server_version, server_kind, current_db) = fetch_server_meta(&mut conn);
        let databases = fetch_databases(&mut conn).unwrap_or_else(|_| {
            current_db.iter().cloned().collect()
        });
        let latency_ms = started.elapsed().as_millis() as u64;
        let res = MysqlConnectResult {
            ok: true,
            server_version: server_version.clone(),
            server_kind: server_kind.clone(),
            latency_ms,
            current_db,
            databases,
            message: format!("已连接 {} {} ({} ms)", server_kind, server_version, latency_ms),
        };
        let cached = CachedPool {
            pool: pool.clone(),
        };
        Ok::<_, String>((pool, res, cached))
    })
    .await
    .map_err(|e| format!("连接任务异常: {}", e))??;

    let _ = pool;
    let mut guard = state.pools.lock().map_err(|_| "状态锁异常".to_string())?;
    guard.insert(conn_id, cached);
    Ok(result)
}

#[tauri::command]
pub async fn mysql_disconnect(
    state: State<'_, MysqlState>,
    conn_id: String,
) -> Result<(), String> {
    let removed = {
        let mut guard = state.pools.lock().map_err(|_| "状态锁异常".to_string())?;
        guard.remove(&conn_id)
    };
    if let Some(cached) = removed {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            drop(cached.pool);
        })
        .await;
    }
    Ok(())
}

#[tauri::command]
pub async fn mysql_list_databases(
    state: State<'_, MysqlState>,
    conn_id: String,
) -> Result<Vec<String>, String> {
    let pool = get_pool(&state, &conn_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;
        fetch_databases(&mut conn)
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_list_tables(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: String,
) -> Result<Vec<MysqlTableSummary>, String> {
    let pool = get_pool(&state, &conn_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;

        let sql = "SELECT TABLE_NAME, TABLE_TYPE, IFNULL(ENGINE, ''), TABLE_ROWS, DATA_LENGTH, INDEX_LENGTH, IFNULL(TABLE_COMMENT, '') \
                   FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME";
        if let Ok(rows) = conn.exec::<mysql::Row, _, _>(sql, (database.as_str(),)) {
            let mut out = Vec::with_capacity(rows.len());
            for mut r in rows {
                let name = r.take(0).map(value_to_string_lossy).unwrap_or_default();
                let table_type = r.take(1).map(value_to_string_lossy).unwrap_or_default();
                let engine = r.take(2).map(value_to_string_lossy).unwrap_or_default();
                let approx_rows = r.take(3).and_then(value_to_opt_u64);
                let data_bytes = r.take(4).and_then(value_to_opt_u64);
                let index_bytes = r.take(5).and_then(value_to_opt_u64);
                let comment = r.take(6).map(value_to_string_lossy).unwrap_or_default();
                if !name.is_empty() {
                    out.push(MysqlTableSummary {
                        name,
                        table_type,
                        engine,
                        approx_rows,
                        data_bytes,
                        index_bytes,
                        comment,
                    });
                }
            }
            return Ok(out);
        }

        // Fallback for restricted privileges
        let fb_sql = format!("SHOW FULL TABLES FROM {}", quote_ident(&database));
        let rows: Vec<mysql::Row> = conn.query(&fb_sql).map_err(|e| friendly_mysql_err(&e))?;
        let mut out = Vec::with_capacity(rows.len());
        for mut r in rows {
            let name = r.take(0).map(value_to_string_lossy).unwrap_or_default();
            let table_type = r
                .take(1)
                .map(value_to_string_lossy)
                .unwrap_or_else(|| "BASE TABLE".to_string());
            if !name.is_empty() {
                out.push(MysqlTableSummary {
                    name,
                    table_type,
                    engine: String::new(),
                    approx_rows: None,
                    data_bytes: None,
                    index_bytes: None,
                    comment: String::new(),
                });
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_table_schema(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: String,
    table: String,
) -> Result<MysqlTableSchema, String> {
    let pool = get_pool(&state, &conn_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;
        let fq = format!("{}.{}", quote_ident(&database), quote_ident(&table));

        // 1. Columns
        let col_rows: Vec<mysql::Row> = conn
            .query(format!("SHOW FULL COLUMNS FROM {}", fq))
            .map_err(|e| friendly_mysql_err(&e))?;
        let mut columns = Vec::with_capacity(col_rows.len());
        let mut primary_keys = Vec::new();
        for mut r in col_rows {
            let name = r.take("Field").map(value_to_string_lossy).unwrap_or_default();
            let column_type = r.take("Type").map(value_to_string_lossy).unwrap_or_default();
            let nullable = r
                .take("Null")
                .map(value_to_string_lossy)
                .unwrap_or_default()
                .eq_ignore_ascii_case("YES");
            let key = r.take("Key").map(value_to_string_lossy).unwrap_or_default();
            let default_value = match r.take("Default") {
                Some(Value::NULL) | None => None,
                Some(v) => Some(value_to_string_lossy(v)),
            };
            let extra = r.take("Extra").map(value_to_string_lossy).unwrap_or_default();
            let comment = r.take("Comment").map(value_to_string_lossy).unwrap_or_default();
            let low_type = column_type.to_lowercase();
            let is_primary = key.eq_ignore_ascii_case("PRI");
            if is_primary {
                primary_keys.push(name.clone());
            }
            let is_auto_increment = extra.to_lowercase().contains("auto_increment");
            let is_binary = low_type.contains("blob")
                || low_type.contains("binary")
                || low_type.starts_with("bit")
                || low_type.contains("geometry");
            let is_large = low_type.contains("text")
                || low_type.contains("blob")
                || low_type.contains("json");

            columns.push(MysqlColumnMeta {
                name,
                column_type,
                nullable,
                key,
                default_value,
                extra,
                comment,
                is_primary,
                is_auto_increment,
                is_binary,
                is_large,
            });
        }

        // 2. Indexes
        let mut index_map: HashMap<String, (bool, String, Vec<(u32, String)>)> = HashMap::new();
        if let Ok(idx_rows) = conn.query::<mysql::Row, _>(format!("SHOW INDEX FROM {}", fq)) {
            for mut r in idx_rows {
                let key_name = r
                    .take("Key_name")
                    .map(value_to_string_lossy)
                    .unwrap_or_default();
                let non_unique = r
                    .take("Non_unique")
                    .and_then(value_to_opt_u64)
                    .unwrap_or(1);
                let seq = r
                    .take("Seq_in_index")
                    .and_then(value_to_opt_u64)
                    .unwrap_or(0) as u32;
                let col_name = r
                    .take("Column_name")
                    .map(value_to_string_lossy)
                    .unwrap_or_default();
                let index_type = r
                    .take("Index_type")
                    .map(value_to_string_lossy)
                    .unwrap_or_default();
                if !key_name.is_empty() {
                    let entry = index_map
                        .entry(key_name)
                        .or_insert_with(|| (non_unique == 0, index_type, Vec::new()));
                    entry.2.push((seq, col_name));
                }
            }
        }
        let mut indexes: Vec<MysqlIndexMeta> = index_map
            .into_iter()
            .map(|(name, (unique, index_type, mut cols))| {
                cols.sort_by_key(|(s, _)| *s);
                MysqlIndexMeta {
                    name,
                    columns: cols.into_iter().map(|(_, c)| c).collect(),
                    unique,
                    index_type,
                }
            })
            .collect();
        indexes.sort_by(|a, b| {
            if a.name == "PRIMARY" {
                std::cmp::Ordering::Less
            } else if b.name == "PRIMARY" {
                std::cmp::Ordering::Greater
            } else {
                a.name.cmp(&b.name)
            }
        });

        // 3. SHOW CREATE TABLE
        let create_sql = conn
            .query_first::<mysql::Row, _>(format!("SHOW CREATE TABLE {}", fq))
            .ok()
            .flatten()
            .and_then(|mut r| r.take(1).map(value_to_string_lossy))
            .unwrap_or_default();

        // 4. Instant approximate stats from information_schema
        let mut approx_rows = None;
        let mut data_bytes = None;
        let mut engine = None;
        if let Ok(Some(mut r)) = conn.exec_first::<mysql::Row, _, _>(
            "SELECT TABLE_ROWS, DATA_LENGTH, ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
            (database.as_str(), table.as_str()),
        ) {
            approx_rows = r.take(0).and_then(value_to_opt_u64);
            data_bytes = r.take(1).and_then(value_to_opt_u64);
            engine = r.take(2).map(value_to_string_lossy).filter(|s| !s.is_empty());
        }

        Ok(MysqlTableSchema {
            database,
            table,
            columns,
            primary_keys,
            indexes,
            create_sql,
            approx_rows,
            data_bytes,
            engine,
            elapsed_ms: started.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_browse_table(
    state: State<'_, MysqlState>,
    params: MysqlBrowseParams,
) -> Result<MysqlQueryResult, String> {
    let pool = get_pool(&state, &params.conn_id)?;
    let page_size = params.page_size.clamp(1, 2000) as usize;
    let page = params.page.max(1);
    let offset = (page - 1).saturating_mul(page_size as u64);
    let max_cell_chars = params.max_cell_chars.unwrap_or(512).clamp(32, 65536);

    let where_clean = params
        .where_clause
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let order_by_clean = params
        .order_by
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());
    let order_dir = if params
        .order_dir
        .as_deref()
        .map(|d| d.eq_ignore_ascii_case("DESC"))
        .unwrap_or(false)
    {
        "DESC"
    } else {
        "ASC"
    };
    let pk_col_clean = params
        .pk_col
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let cancel_id = params.cancel_id.clone();
    let conn_profile_id = params.conn_id.clone();

    // Register query handle only while executing
    let state_ptr = state.inner() as *const MysqlState as usize;
    let _ = state_ptr;

    let fq = format!(
        "{}.{}",
        quote_ident(&params.database),
        quote_ident(&params.table)
    );
    let limit_plus_one = page_size + 1;

    // Strategy 1: O(log N) Keyset / Seek Pagination when browsing along single PK
    let can_seek = pk_col_clean.is_some()
        && params.seek_cursor.is_some()
        && params.seek_dir.is_some()
        && (order_by_clean.is_none() || order_by_clean == pk_col_clean);

    let (sql, sql_params, used_seek, used_deferred_join, reverse_rows) = if can_seek {
        let pk = pk_col_clean.as_ref().unwrap();
        let pk_q = quote_ident(pk);
        let cursor_val = params.seek_cursor.clone().unwrap();
        let is_prev = params
            .seek_dir
            .as_deref()
            .map(|d| d.eq_ignore_ascii_case("prev"))
            .unwrap_or(false);

        let (cmp_op, effective_dir, rev) = match (order_dir, is_prev) {
            ("ASC", false) => (">", "ASC", false),
            ("ASC", true) => ("<", "DESC", true),
            ("DESC", false) => ("<", "DESC", false),
            ("DESC", true) => (">", "ASC", true),
            _ => (">", "ASC", false),
        };

        let where_sql = match &where_clean {
            Some(w) => format!("WHERE ({}) AND {} {} ?", w, pk_q, cmp_op),
            None => format!("WHERE {} {} ?", pk_q, cmp_op),
        };
        let q = format!(
            "SELECT * FROM {} {} ORDER BY {} {} LIMIT {}",
            fq, where_sql, pk_q, effective_dir, limit_plus_one
        );
        (
            q,
            Params::Positional(vec![Value::Bytes(cursor_val.into_bytes())]),
            true,
            false,
            rev,
        )
    } else if offset >= 500 && pk_col_clean.is_some() {
        // Strategy 2: Deferred Join for deep OFFSET jumps on wide tables with a single PK
        let pk = pk_col_clean.as_ref().unwrap();
        let pk_q = quote_ident(pk);
        let where_sql = where_clean
            .as_ref()
            .map(|w| format!("WHERE {}", w))
            .unwrap_or_default();
        let inner_order = match &order_by_clean {
            Some(col) => format!("ORDER BY {} {}", quote_ident(col), order_dir),
            None => format!("ORDER BY {} {}", pk_q, order_dir),
        };
        let outer_order = match &order_by_clean {
            Some(col) => format!("ORDER BY _np_t.{} {}", quote_ident(col), order_dir),
            None => format!("ORDER BY _np_t.{} {}", pk_q, order_dir),
        };
        let q = format!(
            "SELECT _np_t.* FROM {} _np_t INNER JOIN (SELECT {} FROM {} {} {} LIMIT {} OFFSET {}) _np_sub ON _np_t.{} = _np_sub.{} {}",
            fq, pk_q, fq, where_sql, inner_order, limit_plus_one, offset, pk_q, pk_q, outer_order
        );
        (q, Params::Empty, false, true, false)
    } else {
        // Strategy 3: Direct LIMIT (N+1) OFFSET M (page 1..5 or composite/no PK)
        let where_sql = where_clean
            .as_ref()
            .map(|w| format!("WHERE {}", w))
            .unwrap_or_default();
        let order_sql = match &order_by_clean {
            Some(col) => format!("ORDER BY {} {}", quote_ident(col), order_dir),
            None => match &pk_col_clean {
                Some(pk) => format!("ORDER BY {} {}", quote_ident(pk), order_dir),
                None => String::new(),
            },
        };
        let q = if offset == 0 {
            format!(
                "SELECT * FROM {} {} {} LIMIT {}",
                fq, where_sql, order_sql, limit_plus_one
            )
        } else {
            format!(
                "SELECT * FROM {} {} {} LIMIT {} OFFSET {}",
                fq, where_sql, order_sql, limit_plus_one, offset
            )
        };
        (q, Params::Empty, false, false, false)
    };

    // Execute on blocking thread while registering connection_id for cancellation
    let mut conn = tauri::async_runtime::spawn_blocking(move || {
        pool.get_conn().map_err(|e| friendly_mysql_err(&e))
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))??;

    let mysql_cid = conn.connection_id();
    let _flag = register_active_query(&state, cancel_id.as_deref(), &conn_profile_id, mysql_cid);

    let res = tauri::async_runtime::spawn_blocking(move || {
        run_streaming_query(
            &mut conn,
            &sql,
            sql_params,
            page_size,
            max_cell_chars,
            used_seek,
            used_deferred_join,
            reverse_rows,
            true,
        )
    })
    .await
    .map_err(|e| format!("查询任务异常: {}", e));

    unregister_active_query(&state, cancel_id.as_deref());
    res?
}

#[tauri::command]
pub async fn mysql_table_exact_count(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: String,
    table: String,
    where_clause: Option<String>,
    cancel_id: Option<String>,
) -> Result<MysqlExactCountResult, String> {
    let pool = get_pool(&state, &conn_id)?;
    let mut conn = tauri::async_runtime::spawn_blocking(move || {
        pool.get_conn().map_err(|e| friendly_mysql_err(&e))
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))??;

    let mysql_cid = conn.connection_id();
    let _flag = register_active_query(&state, cancel_id.as_deref(), &conn_id, mysql_cid);

    let res = tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let fq = format!("{}.{}", quote_ident(&database), quote_ident(&table));
        let sql = match where_clause.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(w) => format!("SELECT COUNT(*) FROM {} WHERE {}", fq, w),
            None => format!("SELECT COUNT(*) FROM {}", fq),
        };
        let count = conn
            .query_first::<mysql::Row, _>(&sql)
            .map_err(|e| friendly_mysql_err(&e))?
            .and_then(|mut r| r.take(0).and_then(value_to_opt_u64))
            .unwrap_or(0);
        Ok(MysqlExactCountResult {
            count,
            elapsed_ms: started.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|e| format!("统计任务异常: {}", e));

    unregister_active_query(&state, cancel_id.as_deref());
    res?
}

#[tauri::command]
pub async fn mysql_read_full_cell(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: String,
    table: String,
    column: String,
    where_keys: Vec<MysqlColVal>,
) -> Result<MysqlFullCellResult, String> {
    if where_keys.is_empty() {
        return Err("缺少行定位条件，无法读取完整单元格".to_string());
    }
    let pool = get_pool(&state, &conn_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;
        let fq = format!("{}.{}", quote_ident(&database), quote_ident(&table));
        let (where_sql, params) = build_where_clause(&where_keys);
        let sql = format!(
            "SELECT {} FROM {} WHERE {} LIMIT 1",
            quote_ident(&column),
            fq,
            where_sql
        );
        let row = conn
            .exec_first::<mysql::Row, _, _>(&sql, Params::Positional(params))
            .map_err(|e| friendly_mysql_err(&e))?
            .ok_or_else(|| "未找到对应行（可能已被修改或删除）".to_string())?;
        let is_bin = row
            .columns_ref()
            .first()
            .map(|c| is_binary_col(c.column_type(), c.flags(), c.character_set()))
            .unwrap_or(false);
        let val = row
            .unwrap_raw()
            .into_iter()
            .next()
            .flatten()
            .unwrap_or(Value::NULL);
        // Cap full cell read at 1 MB text / 16 KB hex preview so WebView stays snappy
        match val {
            Value::NULL => Ok(MysqlFullCellResult {
                is_null: true,
                is_binary: false,
                byte_len: 0,
                value: String::new(),
                truncated: false,
            }),
            Value::Bytes(bytes) => {
                let byte_len = bytes.len();
                if is_bin {
                    let (hex, truncated) = bytes_to_hex_preview(&bytes, 16_384);
                    return Ok(MysqlFullCellResult {
                        is_null: false,
                        is_binary: true,
                        byte_len,
                        value: hex,
                        truncated,
                    });
                }
                match String::from_utf8(bytes) {
                    Ok(s) => {
                        let (val_str, truncated) = truncate_utf8_chars(&s, 262_144);
                        Ok(MysqlFullCellResult {
                            is_null: false,
                            is_binary: false,
                            byte_len,
                            value: val_str,
                            truncated,
                        })
                    }
                    Err(e) => {
                        let raw = e.into_bytes();
                        let (hex, truncated) = bytes_to_hex_preview(&raw, 16_384);
                        Ok(MysqlFullCellResult {
                            is_null: false,
                            is_binary: true,
                            byte_len,
                            value: hex,
                            truncated,
                        })
                    }
                }
            }
            other => {
                let s = value_to_string_lossy(other);
                let byte_len = s.len();
                Ok(MysqlFullCellResult {
                    is_null: false,
                    is_binary: false,
                    byte_len,
                    value: s,
                    truncated: false,
                })
            }
        }
    })
    .await
    .map_err(|e| format!("读取单元格失败: {}", e))?
}

fn build_where_clause(keys: &[MysqlColVal]) -> (String, Vec<Value>) {
    let mut parts = Vec::with_capacity(keys.len());
    let mut params = Vec::with_capacity(keys.len());
    for k in keys {
        let col_q = quote_ident(&k.column);
        match &k.value {
            None => parts.push(format!("{} IS NULL", col_q)),
            Some(v) => {
                parts.push(format!("{} = ?", col_q));
                params.push(Value::Bytes(v.as_bytes().to_vec()));
            }
        }
    }
    (parts.join(" AND "), params)
}

#[tauri::command]
pub async fn mysql_insert_row(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: String,
    table: String,
    values: Vec<MysqlColVal>,
) -> Result<MysqlMutationResult, String> {
    let pool = get_pool(&state, &conn_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;
        let fq = format!("{}.{}", quote_ident(&database), quote_ident(&table));
        let (sql, params) = if values.is_empty() {
            (format!("INSERT INTO {} () VALUES ()", fq), Vec::new())
        } else {
            let mut cols = Vec::with_capacity(values.len());
            let mut placeholders = Vec::with_capacity(values.len());
            let mut params = Vec::with_capacity(values.len());
            for item in &values {
                cols.push(quote_ident(&item.column));
                match &item.value {
                    None => placeholders.push("NULL"),
                    Some(v) => {
                        placeholders.push("?");
                        params.push(Value::Bytes(v.as_bytes().to_vec()));
                    }
                }
            }
            (
                format!(
                    "INSERT INTO {} ({}) VALUES ({})",
                    fq,
                    cols.join(", "),
                    placeholders.join(", ")
                ),
                params,
            )
        };

        conn.exec_drop(&sql, Params::Positional(params))
            .map_err(|e| friendly_mysql_err(&e))?;
        let affected_rows = conn.affected_rows();
        let lid = conn.last_insert_id();
        Ok(MysqlMutationResult {
            affected_rows,
            last_insert_id: if lid > 0 { Some(lid) } else { None },
            elapsed_ms: started.elapsed().as_millis() as u64,
            executed_sql: sql,
        })
    })
    .await
    .map_err(|e| format!("插入失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_update_row(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: String,
    table: String,
    updates: Vec<MysqlColVal>,
    where_keys: Vec<MysqlColVal>,
    limit_one: bool,
) -> Result<MysqlMutationResult, String> {
    if updates.is_empty() {
        return Err("没有需要更新的字段".to_string());
    }
    if where_keys.is_empty() {
        return Err("安全保护：缺少 WHERE 定位条件，拒绝执行全表更新".to_string());
    }
    let pool = get_pool(&state, &conn_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;
        let fq = format!("{}.{}", quote_ident(&database), quote_ident(&table));

        let mut set_parts = Vec::with_capacity(updates.len());
        let mut params = Vec::with_capacity(updates.len() + where_keys.len());
        for u in &updates {
            let col_q = quote_ident(&u.column);
            match &u.value {
                None => set_parts.push(format!("{} = NULL", col_q)),
                Some(v) => {
                    set_parts.push(format!("{} = ?", col_q));
                    params.push(Value::Bytes(v.as_bytes().to_vec()));
                }
            }
        }
        let (where_sql, where_params) = build_where_clause(&where_keys);
        params.extend(where_params);

        let limit_sql = if limit_one { " LIMIT 1" } else { "" };
        let sql = format!(
            "UPDATE {} SET {} WHERE {}{}",
            fq,
            set_parts.join(", "),
            where_sql,
            limit_sql
        );

        conn.exec_drop(&sql, Params::Positional(params))
            .map_err(|e| friendly_mysql_err(&e))?;
        let affected_rows = conn.affected_rows();
        Ok(MysqlMutationResult {
            affected_rows,
            last_insert_id: None,
            elapsed_ms: started.elapsed().as_millis() as u64,
            executed_sql: sql,
        })
    })
    .await
    .map_err(|e| format!("更新失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_delete_rows(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: String,
    table: String,
    rows_where: Vec<Vec<MysqlColVal>>,
    limit_one: bool,
) -> Result<MysqlMutationResult, String> {
    if rows_where.is_empty() {
        return Err("未选择要删除的行".to_string());
    }
    let pool = get_pool(&state, &conn_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let mut conn = pool.get_conn().map_err(|e| friendly_mysql_err(&e))?;
        let fq = format!("{}.{}", quote_ident(&database), quote_ident(&table));
        let limit_sql = if limit_one { " LIMIT 1" } else { "" };

        let mut tx = conn
            .start_transaction(TxOpts::default())
            .map_err(|e| friendly_mysql_err(&e))?;
        let mut total_affected = 0u64;
        let mut last_sql = String::new();
        for keys in &rows_where {
            if keys.is_empty() {
                let _ = tx.rollback();
                return Err("安全保护：存在空 WHERE 条件，已回滚删除".to_string());
            }
            let (where_sql, params) = build_where_clause(keys);
            let sql = format!("DELETE FROM {} WHERE {}{}", fq, where_sql, limit_sql);
            tx.exec_drop(&sql, Params::Positional(params))
                .map_err(|e| friendly_mysql_err(&e))?;
            total_affected += tx.affected_rows();
            last_sql = sql;
        }
        tx.commit().map_err(|e| friendly_mysql_err(&e))?;

        Ok(MysqlMutationResult {
            affected_rows: total_affected,
            last_insert_id: None,
            elapsed_ms: started.elapsed().as_millis() as u64,
            executed_sql: last_sql,
        })
    })
    .await
    .map_err(|e| format!("删除失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_execute_sql(
    state: State<'_, MysqlState>,
    conn_id: String,
    database: Option<String>,
    sql: String,
    max_rows: Option<usize>,
    max_cell_chars: Option<usize>,
    stop_on_error: Option<bool>,
    cancel_id: Option<String>,
) -> Result<MysqlBatchResult, String> {
    let pool = get_pool(&state, &conn_id)?;
    let row_limit = max_rows.unwrap_or(2000).clamp(1, 50_000);
    let cell_limit = max_cell_chars.unwrap_or(1024).clamp(64, 65536);
    let stop_err = stop_on_error.unwrap_or(true);

    let mut conn = tauri::async_runtime::spawn_blocking(move || {
        pool.get_conn().map_err(|e| friendly_mysql_err(&e))
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))??;

    let mysql_cid = conn.connection_id();
    let cancel_flag = register_active_query(&state, cancel_id.as_deref(), &conn_id, mysql_cid);

    let res = tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        ensure_selected_db(&mut conn, database.as_deref())?;

        let stmts = split_sql_statements(&sql);
        if stmts.is_empty() {
            return Err("没有可执行的 SQL 语句".to_string());
        }

        let mut results = Vec::with_capacity(stmts.len());
        let mut cancelled = false;

        for (idx, st) in stmts.iter().enumerate() {
            if let Some(ref flag) = cancel_flag {
                if flag.load(Ordering::Relaxed) {
                    cancelled = true;
                    break;
                }
            }
            let preview = one_line_preview(&st.sql, 120);
            match run_streaming_query(
                &mut conn,
                &st.sql,
                Params::Empty,
                row_limit,
                cell_limit,
                false,
                false,
                false,
                false,
            ) {
                Ok(qres) => {
                    results.push(MysqlExecStatementResult {
                        index: idx + 1,
                        sql_preview: preview,
                        ok: true,
                        error: None,
                        result: Some(qres),
                    });
                }
                Err(err_msg) => {
                    results.push(MysqlExecStatementResult {
                        index: idx + 1,
                        sql_preview: preview,
                        ok: false,
                        error: Some(err_msg),
                        result: None,
                    });
                    if stop_err {
                        break;
                    }
                }
            }
        }

        let current_db = conn
            .query_first::<mysql::Row, _>("SELECT DATABASE()")
            .ok()
            .flatten()
            .and_then(|mut r| r.take(0).map(value_to_string_lossy))
            .filter(|s| !s.is_empty());

        Ok(MysqlBatchResult {
            statements: results,
            total_elapsed_ms: started.elapsed().as_millis() as u64,
            cancelled,
            current_db,
        })
    })
    .await
    .map_err(|e| format!("SQL 执行异常: {}", e));

    unregister_active_query(&state, cancel_id.as_deref());
    res?
}

#[tauri::command]
pub async fn mysql_cancel_query(
    state: State<'_, MysqlState>,
    cancel_id: String,
) -> Result<bool, String> {
    let entry = {
        let guard = state.active_queries.lock().map_err(|_| "状态锁异常".to_string())?;
        guard.get(cancel_id.trim()).map(|e| {
            e.cancel_flag.store(true, Ordering::Relaxed);
            (e.conn_profile_id.clone(), e.mysql_conn_id)
        })
    };

    let Some((conn_profile_id, mysql_conn_id)) = entry else {
        return Ok(false);
    };

    let pool = get_pool(&state, &conn_profile_id)?;
    let _ = tauri::async_runtime::spawn_blocking(move || {
        if let Ok(mut kill_conn) = pool.get_conn() {
            let _ = kill_conn.query_drop(format!("KILL QUERY {}", mysql_conn_id));
        }
    })
    .await;

    Ok(true)
}

#[tauri::command]
pub async fn mysql_preview_sql_file(path: String) -> Result<MysqlSqlFilePreview, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let p = PathBuf::from(&path);
        if !p.is_file() {
            return Err(format!("文件不存在或不是普通文件: {}", path));
        }
        let meta = std::fs::metadata(&p).map_err(|e| format!("读取文件信息失败: {}", e))?;
        let size_bytes = meta.len();
        let file_name = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&path)
            .to_string();

        // For files <= 20 MB count exact statements; for very large files scan preview fast
        let mut f = File::open(&p).map_err(|e| format!("无法打开文件: {}", e))?;
        let read_cap = (size_bytes as usize).min(20 * 1024 * 1024);
        let mut buf = Vec::with_capacity(read_cap);
        f.by_ref()
            .take(read_cap as u64)
            .read_to_end(&mut buf)
            .map_err(|e| format!("读取文件失败: {}", e))?;

        let (text, encoding) = decode_sql_file_bytes(&buf);
        let preview_lines: String = text.lines().take(24).collect::<Vec<_>>().join("\n");
        let stmts = split_sql_statements(&text);
        let has_destructive_ops = has_destructive_sql(&stmts);
        let statement_count = if size_bytes as usize > read_cap {
            // Estimate proportionally for huge dumps > 20 MB
            let ratio = (size_bytes as f64) / (read_cap as f64);
            ((stmts.len() as f64) * ratio).round() as usize
        } else {
            stmts.len()
        };

        Ok(MysqlSqlFilePreview {
            path,
            file_name,
            size_bytes,
            encoding,
            statement_count,
            preview_lines,
            has_destructive_ops,
        })
    })
    .await
    .map_err(|e| format!("预览 SQL 文件失败: {}", e))?
}

#[tauri::command]
pub async fn mysql_exec_sql_file(
    app: AppHandle,
    state: State<'_, MysqlState>,
    params: MysqlExecSqlFileParams,
) -> Result<MysqlSqlFileResult, String> {
    let pool = get_pool(&state, &params.conn_id)?;
    let mut conn = tauri::async_runtime::spawn_blocking(move || {
        pool.get_conn().map_err(|e| friendly_mysql_err(&e))
    })
    .await
    .map_err(|e| format!("后台任务失败: {}", e))??;

    let cancel_id_str = params
        .cancel_id
        .clone()
        .unwrap_or_else(|| format!("sqlfile-{}", chrono::Utc::now().timestamp_millis()));
    let mysql_cid = conn.connection_id();
    let cancel_flag = register_active_query(&state, Some(&cancel_id_str), &params.conn_id, mysql_cid);

    let app_clone = app.clone();
    let cancel_id_for_task = cancel_id_str.clone();

    let res = tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let bytes = std::fs::read(&params.path)
            .map_err(|e| format!("读取 SQL 文件失败 ({}): {}", params.path, e))?;
        let (text, encoding) = decode_sql_file_bytes(&bytes);
        let stmts = split_sql_statements(&text);
        let total_statements = stmts.len();

        if total_statements == 0 {
            return Ok(MysqlSqlFileResult {
                path: params.path,
                encoding,
                total_statements: 0,
                executed_statements: 0,
                succeeded: 0,
                failed: 0,
                affected_rows: 0,
                elapsed_ms: started.elapsed().as_millis() as u64,
                cancelled: false,
                errors: Vec::new(),
            });
        }

        ensure_selected_db(&mut conn, params.database.as_deref())?;

        if params.use_transaction {
            conn.query_drop("START TRANSACTION")
                .map_err(|e| friendly_mysql_err(&e))?;
        }

        let mut succeeded = 0usize;
        let mut failed = 0usize;
        let mut executed = 0usize;
        let mut affected_rows = 0u64;
        let mut errors: Vec<MysqlSqlFileError> = Vec::new();
        let mut cancelled = false;
        let mut last_emit = Instant::now();

        for (idx, st) in stmts.iter().enumerate() {
            if let Some(ref flag) = cancel_flag {
                if flag.load(Ordering::Relaxed) {
                    cancelled = true;
                    break;
                }
            }

            executed += 1;
            match conn.query_iter(&st.sql) {
                Ok(mut qres) => {
                    affected_rows += qres.affected_rows();
                    // Drain any returned result sets (e.g. SELECT inside a .sql script)
                    while let Some(rs) = qres.iter() {
                        for _ in rs {}
                    }
                    drop(qres);
                    succeeded += 1;
                }
                Err(e) => {
                    failed += 1;
                    if errors.len() < 200 {
                        errors.push(MysqlSqlFileError {
                            index: idx + 1,
                            line: st.start_line,
                            sql_preview: one_line_preview(&st.sql, 160),
                            message: friendly_mysql_err(&e),
                        });
                    }
                    if params.stop_on_error {
                        break;
                    }
                }
            }

            if last_emit.elapsed() >= Duration::from_millis(120) || executed == total_statements {
                last_emit = Instant::now();
                let _ = app_clone.emit(
                    "mysql-sql-file-progress",
                    MysqlSqlFileProgress {
                        cancel_id: cancel_id_for_task.clone(),
                        path: params.path.clone(),
                        done_statements: executed,
                        total_statements,
                        succeeded,
                        failed,
                        affected_rows,
                        elapsed_ms: started.elapsed().as_millis() as u64,
                        current_sql: one_line_preview(&st.sql, 100),
                        finished: false,
                    },
                );
            }
        }

        if params.use_transaction {
            if cancelled || (failed > 0 && params.stop_on_error) {
                let _ = conn.query_drop("ROLLBACK");
            } else {
                conn.query_drop("COMMIT")
                    .map_err(|e| friendly_mysql_err(&e))?;
            }
        }

        let elapsed_ms = started.elapsed().as_millis() as u64;
        let _ = app_clone.emit(
            "mysql-sql-file-progress",
            MysqlSqlFileProgress {
                cancel_id: cancel_id_for_task,
                path: params.path.clone(),
                done_statements: executed,
                total_statements,
                succeeded,
                failed,
                affected_rows,
                elapsed_ms,
                current_sql: String::new(),
                finished: true,
            },
        );

        Ok(MysqlSqlFileResult {
            path: params.path,
            encoding,
            total_statements,
            executed_statements: executed,
            succeeded,
            failed,
            affected_rows,
            elapsed_ms,
            cancelled,
            errors,
        })
    })
    .await
    .map_err(|e| format!("执行 SQL 文件异常: {}", e));

    unregister_active_query(&state, Some(&cancel_id_str));
    res?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_quote_ident() {
        assert_eq!(quote_ident("users"), "`users`");
        assert_eq!(quote_ident("my`table"), "`my``table`");
    }

    #[test]
    fn test_split_basic_and_quotes_and_comments() {
        let script = r#"
            -- leading comment; with semicolon
            # hash comment;
            CREATE TABLE `t;1` (id INT PRIMARY KEY, note VARCHAR(64));
            INSERT INTO `t;1` VALUES (1, 'hello; world\'s; end');
            /* multi-line
               comment; ignored */
            /*!40101 SET NAMES utf8mb4 */;
            SELECT * FROM `t;1` WHERE note <> "a;b""c";
        "#;
        let stmts = split_sql_statements(script);
        assert_eq!(stmts.len(), 4);
        assert!(stmts[0].sql.starts_with("CREATE TABLE `t;1`"));
        assert!(stmts[1].sql.contains("'hello; world\\'s; end'"));
        assert!(stmts[2].sql.starts_with("/*!40101 SET NAMES utf8mb4 */"));
        assert!(stmts[3].sql.contains("\"a;b\"\"c\""));
    }

    #[test]
    fn test_split_delimiter_procedure() {
        let script = r#"
            DELIMITER $$
            CREATE PROCEDURE p_test()
            BEGIN
                SELECT 1;
                SELECT 2;
            END$$
            DELIMITER ;
            CALL p_test();
        "#;
        let stmts = split_sql_statements(script);
        assert_eq!(stmts.len(), 2);
        assert!(stmts[0].sql.contains("SELECT 1;") && stmts[0].sql.contains("END"));
        assert_eq!(stmts[1].sql, "CALL p_test()");
    }
}
