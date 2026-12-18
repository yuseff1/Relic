//! Embedded loopback MCP & live agent runtime server for Relic Desktop.
//!
//! Architecture:
//! - Binds strictly to `127.0.0.1` (default port `43127`, automatic fallback to
//!   ephemeral `127.0.0.1:0` so multiple instances or occupied ports never fail).
//! - Enforces MCP Streamable HTTP security in Rust before requests reach the
//!   WebView: strict `Host` check, `Origin` check (anti-DNS-rebinding -> HTTP 403),
//!   constant-time per-client Bearer token verification, scope enforcement
//!   (`read` | `write` | `admin`), rate limiting, and instant operation cancellation.
//! - Bridges authorized JSON-RPC tool calls to the authoritative WebView workspace
//!   over Tauri IPC (`relic://mcp-rpc-request` -> `mcp_rpc_response`), preserving
//!   zero duplicated CAD/Taste/Frame/Canvas logic and keeping CSP locked down.
//! - Writes a secret-free discovery manifest (`runtime-endpoint.json`) on startup
//!   and removes it cleanly on graceful shutdown (zero orphaned processes).
//! - Also powers `Relic.exe --mcp-stdio` so stdio-only MCP clients work with zero
//!   Node.js, Bun, Python, or repository checkout installed.

use crate::board_store::{load_board_from_dir, publish_board_to_dir};
use axum::extract::{Path as AxumPath, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::io::{BufRead, Write};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use tokio::net::TcpListener;
use tokio::sync::{oneshot, watch};

pub const MCP_PROTOCOL_VERSION: &str = "2025-03-26";
pub const DEFAULT_LOOPBACK_PORT: u16 = 43127;
const RPC_TIMEOUT_SECS: u64 = 25;
const MAX_RATE_PER_MIN: u32 = 120;
const MAX_JOURNAL_EVENTS: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentScope {
    Read,
    Write,
    Admin,
}

impl AgentScope {
    pub fn allows_tool(self, tool_name: &str) -> bool {
        let is_read_only = matches!(
            tool_name,
            "relic_get_canvas"
                | "relic_get_workspace_summary"
                | "relic_get_selection"
                | "relic_query_region"
                | "relic_search_items"
                | "relic_get_item_details"
                | "relic_get_comments"
                | "relic_get_taste_profile"
                | "relic_find_similar"
                | "relic_export_cad"
        );
        let is_destructive = matches!(tool_name, "relic_delete_items" | "relic_disconnect");
        match self {
            AgentScope::Read => is_read_only,
            AgentScope::Write => !is_destructive,
            AgentScope::Admin => true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredAgentClient {
    pub id: String,
    pub name: String,
    pub scope: AgentScope,
    pub created_at: u64,
    pub last_seen_at: Option<u64>,
    pub revoked: bool,
    pub request_count: u64,
    pub token_preview: String,
}

#[derive(Debug, Clone)]
struct StoredAgentToken {
    client: RegisteredAgentClient,
    token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IssuedClientToken {
    pub client: RegisteredAgentClient,
    pub token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveAgentOp {
    pub op_id: String,
    pub client_id: String,
    pub agent: String,
    pub method: String,
    pub tool: Option<String>,
    pub started_at: u64,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentRuntimeInfo {
    pub running: bool,
    pub endpoint: String,
    pub port: u16,
    pub protocol_version: String,
    pub auth_required: bool,
    pub default_token: String,
    pub manifest_path: Option<String>,
    pub clients: Vec<RegisteredAgentClient>,
    pub active_ops: Vec<ActiveAgentOp>,
    pub journal_seq: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PendingRpcEnvelope {
    request_id: String,
    op_id: String,
    client_id: String,
    agent_name: String,
    scope: AgentScope,
    payload: Value,
}

struct PendingRpcWaiter {
    tx: oneshot::Sender<Value>,
    cancelled: Arc<AtomicBool>,
    op: ActiveAgentOp,
}

struct RateBucket {
    count: u32,
    window_start: Instant,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct JournalEntry {
    seq: u64,
    timestamp: u64,
    agent: String,
    summary: String,
}

struct InnerState {
    port: u16,
    endpoint: String,
    default_token: String,
    manifest_path: Option<PathBuf>,
    boards_dir: PathBuf,
    tokens: HashMap<String, StoredAgentToken>,
    pending_rpcs: HashMap<String, PendingRpcWaiter>,
    rate_buckets: HashMap<String, RateBucket>,
    journal: VecDeque<JournalEntry>,
    shutdown_tx: Option<watch::Sender<bool>>,
}

#[derive(Clone)]
pub struct AgentServerState {
    app: Option<AppHandle>,
    inner: Arc<Mutex<InnerState>>,
    seq: Arc<AtomicU64>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn random_token(prefix: &str, bytes_len: usize) -> String {
    let mut rng = rand::thread_rng();
    let hex: String = (0..bytes_len)
        .map(|_| format!("{:02x}", rng.gen::<u8>()))
        .collect();
    format!("{prefix}_{hex}")
}

fn token_preview(token: &str) -> String {
    if token.len() <= 12 {
        return "••••••••".to_string();
    }
    format!("{}…{}", &token[..8], &token[token.len() - 4..])
}

/// Constant-time string comparison to avoid timing side channels on Bearer tokens.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Validates `Host` and `Origin` headers to prevent DNS rebinding and cross-origin attacks.
pub fn validate_loopback_headers(headers: &HeaderMap, port: u16) -> Result<(), (StatusCode, &'static str)> {
    if let Some(host_val) = headers.get("host").and_then(|v| v.to_str().ok()) {
        let host = host_val.trim().to_ascii_lowercase();
        let allowed_ip = format!("127.0.0.1:{port}");
        let allowed_lh = format!("localhost:{port}");
        if host != allowed_ip && host != allowed_lh && host != "127.0.0.1" && host != "localhost" {
            return Err((StatusCode::FORBIDDEN, "Rejected non-loopback Host header."));
        }
    }

    if let Some(origin_val) = headers.get("origin").and_then(|v| v.to_str().ok()) {
        let origin = origin_val.trim().to_ascii_lowercase();
        let allowed = [
            format!("http://127.0.0.1:{port}"),
            format!("http://localhost:{port}"),
            "tauri://localhost".to_string(),
            "http://tauri.localhost".to_string(),
            "https://tauri.localhost".to_string(),
        ];
        if !allowed.iter().any(|ok| ok == &origin) {
            return Err((
                StatusCode::FORBIDDEN,
                "Rejected untrusted Origin header (MCP loopback protection).",
            ));
        }
    }
    Ok(())
}

impl AgentServerState {
    pub fn new(app: Option<AppHandle>, boards_dir: PathBuf, manifest_path: Option<PathBuf>) -> Self {
        let default_token = random_token("rlc", 20);
        let default_client_id = "cli-default".to_string();
        let default_client = RegisteredAgentClient {
            id: default_client_id.clone(),
            name: "Local Studio Default".to_string(),
            scope: AgentScope::Admin,
            created_at: now_ms(),
            last_seen_at: None,
            revoked: false,
            request_count: 0,
            token_preview: token_preview(&default_token),
        };
        let mut tokens = HashMap::new();
        tokens.insert(
            default_client_id,
            StoredAgentToken {
                client: default_client,
                token: default_token.clone(),
            },
        );
        Self {
            app,
            inner: Arc::new(Mutex::new(InnerState {
                port: 0,
                endpoint: String::new(),
                default_token,
                manifest_path,
                boards_dir,
                tokens,
                pending_rpcs: HashMap::new(),
                rate_buckets: HashMap::new(),
                journal: VecDeque::new(),
                shutdown_tx: None,
            })),
            seq: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn info(&self) -> AgentRuntimeInfo {
        let guard = self.inner.lock().expect("agent state poisoned");
        let clients = guard.tokens.values().map(|t| t.client.clone()).collect();
        let active_ops = guard.pending_rpcs.values().map(|w| w.op.clone()).collect();
        AgentRuntimeInfo {
            running: guard.port > 0,
            endpoint: guard.endpoint.clone(),
            port: guard.port,
            protocol_version: MCP_PROTOCOL_VERSION.to_string(),
            auth_required: true,
            default_token: guard.default_token.clone(),
            manifest_path: guard
                .manifest_path
                .as_ref()
                .map(|p| p.to_string_lossy().to_string()),
            clients,
            active_ops,
            journal_seq: self.seq.load(Ordering::Relaxed),
        }
    }

    pub fn create_client(&self, name: &str, scope: AgentScope) -> IssuedClientToken {
        let clean = name.trim();
        let label = if clean.is_empty() {
            "External Agent".to_string()
        } else {
            clean.chars().take(60).collect()
        };
        let id = format!("cli-{}", &random_token("a", 5)[2..]);
        let token = random_token("rlc", 20);
        let client = RegisteredAgentClient {
            id: id.clone(),
            name: label,
            scope,
            created_at: now_ms(),
            last_seen_at: None,
            revoked: false,
            request_count: 0,
            token_preview: token_preview(&token),
        };
        let mut guard = self.inner.lock().expect("agent state poisoned");
        guard.tokens.insert(
            id,
            StoredAgentToken {
                client: client.clone(),
                token: token.clone(),
            },
        );
        IssuedClientToken { client, token }
    }

    pub fn revoke_client(&self, client_id: &str) -> bool {
        let mut guard = self.inner.lock().expect("agent state poisoned");
        let mut found = false;
        if let Some(entry) = guard.tokens.get_mut(client_id) {
            entry.client.revoked = true;
            found = true;
        }
        // Cancel any in-flight operations for the revoked client immediately.
        for waiter in guard.pending_rpcs.values_mut() {
            if waiter.op.client_id == client_id {
                waiter.cancelled.store(true, Ordering::SeqCst);
                waiter.op.cancelled = true;
            }
        }
        found
    }

    pub fn cancel_operation(&self, op_id: Option<&str>) -> usize {
        let mut guard = self.inner.lock().expect("agent state poisoned");
        let mut cancelled_ids = Vec::new();
        for (req_id, waiter) in guard.pending_rpcs.iter_mut() {
            if op_id.is_none() || op_id == Some(waiter.op.op_id.as_str()) {
                waiter.cancelled.store(true, Ordering::SeqCst);
                waiter.op.cancelled = true;
                cancelled_ids.push(req_id.clone());
            }
        }
        for req_id in &cancelled_ids {
            if let Some(waiter) = guard.pending_rpcs.remove(req_id) {
                let _ = waiter.tx.send(json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": {
                        "code": -32049,
                        "message": "Operation cancelled by Relic user."
                    }
                }));
            }
        }
        cancelled_ids.len()
    }

    pub fn complete_rpc(&self, request_id: &str, response: Value) -> bool {
        let mut guard = self.inner.lock().expect("agent state poisoned");
        if let Some(waiter) = guard.pending_rpcs.remove(request_id) {
            if !waiter.cancelled.load(Ordering::SeqCst) {
                let _ = waiter.tx.send(response);
                return true;
            }
        }
        false
    }

    fn record_journal(&self, agent: &str, summary: &str) -> u64 {
        let seq = self.seq.fetch_add(1, Ordering::SeqCst) + 1;
        let mut guard = self.inner.lock().expect("agent state poisoned");
        guard.journal.push_back(JournalEntry {
            seq,
            timestamp: now_ms(),
            agent: agent.to_string(),
            summary: summary.to_string(),
        });
        while guard.journal.len() > MAX_JOURNAL_EVENTS {
            guard.journal.pop_front();
        }
        seq
    }

    fn authenticate(&self, headers: &HeaderMap) -> Option<(String, String, AgentScope)> {
        let auth = headers.get("authorization")?.to_str().ok()?;
        let provided = auth.strip_prefix("Bearer ")?.trim();
        if provided.is_empty() {
            return None;
        }
        let mut guard = self.inner.lock().expect("agent state poisoned");
        for entry in guard.tokens.values_mut() {
            if !entry.client.revoked && constant_time_eq(provided, &entry.token) {
                entry.client.last_seen_at = Some(now_ms());
                entry.client.request_count = entry.client.request_count.saturating_add(1);
                return Some((
                    entry.client.id.clone(),
                    entry.client.name.clone(),
                    entry.client.scope,
                ));
            }
        }
        None
    }

    fn check_rate(&self, client_id: &str) -> bool {
        let mut guard = self.inner.lock().expect("agent state poisoned");
        let now = Instant::now();
        let entry = guard
            .rate_buckets
            .entry(client_id.to_string())
            .or_insert(RateBucket {
                count: 0,
                window_start: now,
            });
        if now.duration_since(entry.window_start) >= Duration::from_secs(60) {
            entry.count = 0;
            entry.window_start = now;
        }
        if entry.count >= MAX_RATE_PER_MIN {
            return false;
        }
        entry.count += 1;
        true
    }

    pub fn shutdown(&self) {
        let mut guard = self.inner.lock().expect("agent state poisoned");
        if let Some(tx) = guard.shutdown_tx.take() {
            let _ = tx.send(true);
        }
        if let Some(path) = &guard.manifest_path {
            let _ = std::fs::remove_file(path);
        }
    }

    pub async fn start(&self, prefer_fixed_port: bool) -> Result<u16, String> {
        let preferred = std::env::var("RELIC_MCP_PORT")
            .ok()
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(DEFAULT_LOOPBACK_PORT);

        let listener = if prefer_fixed_port {
            match TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], preferred))).await {
                Ok(l) => l,
                Err(_) => TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0)))
                    .await
                    .map_err(|e| format!("Could not bind loopback MCP port: {e}"))?,
            }
        } else {
            TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0)))
                .await
                .map_err(|e| format!("Could not bind ephemeral loopback MCP port: {e}"))?
        };

        let port = listener
            .local_addr()
            .map_err(|e| e.to_string())?
            .port();
        let endpoint = format!("http://127.0.0.1:{port}/api/mcp");
        let (shutdown_tx, mut shutdown_rx) = watch::channel(false);

        let manifest_path = {
            let mut guard = self.inner.lock().expect("agent state poisoned");
            guard.port = port;
            guard.endpoint = endpoint.clone();
            guard.shutdown_tx = Some(shutdown_tx);
            guard.manifest_path.clone()
        };

        if let Some(path) = manifest_path {
            if let Some(parent) = path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            // Write ONLY non-secret runtime discovery metadata (never write Bearer tokens to disk).
            let manifest = json!({
                "endpoint": endpoint,
                "port": port,
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "authRequired": true,
                "pid": std::process::id(),
                "startedAt": now_ms(),
            });
            let _ = std::fs::write(&path, manifest.to_string());
        }

        let router = Router::new()
            .route("/api/mcp", post(handle_mcp_post).options(handle_mcp_options))
            .route("/api/mcp/status", get(handle_mcp_status))
            .route("/api/boards/publish", post(handle_board_publish))
            .route("/api/boards/{slug}", get(handle_board_get))
            .with_state(self.clone());

        tauri::async_runtime::spawn(async move {
            let _ = axum::serve(listener, router)
                .with_graceful_shutdown(async move {
                    let _ = shutdown_rx.changed().await;
                })
                .await;
        });

        Ok(port)
    }
}

async fn handle_mcp_options(
    State(state): State<AgentServerState>,
    headers: HeaderMap,
) -> Response {
    let port = state.inner.lock().expect("agent state poisoned").port;
    if let Err((status, msg)) = validate_loopback_headers(&headers, port) {
        return (status, msg).into_response();
    }
    let mut res = StatusCode::NO_CONTENT.into_response();
    let h = res.headers_mut();
    h.insert(
        "access-control-allow-methods",
        HeaderValue::from_static("POST, OPTIONS"),
    );
    h.insert(
        "access-control-allow-headers",
        HeaderValue::from_static("Content-Type, Authorization, MCP-Protocol-Version"),
    );
    res
}

async fn handle_mcp_status(
    State(state): State<AgentServerState>,
    headers: HeaderMap,
) -> Response {
    let port = state.inner.lock().expect("agent state poisoned").port;
    if let Err((status, msg)) = validate_loopback_headers(&headers, port) {
        return (status, Json(json!({ "ok": false, "error": msg }))).into_response();
    }
    let info = state.info();
    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "protocolVersion": info.protocol_version,
            "authRequired": true,
            "port": info.port,
            "endpoint": info.endpoint,
            "activeOpsCount": info.active_ops.len(),
            "journalSeq": info.journal_seq,
        })),
    )
        .into_response()
}

async fn handle_mcp_post(
    State(state): State<AgentServerState>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> Response {
    let port = state.inner.lock().expect("agent state poisoned").port;
    if let Err((status, msg)) = validate_loopback_headers(&headers, port) {
        return (
            status,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32003, "message": msg }
            })),
        )
            .into_response();
    }

    let Some((client_id, agent_name, scope)) = state.authenticate(&headers) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": {
                    "code": -32001,
                    "message": "Unauthorized. Provide a valid Bearer token from Relic's MCP panel."
                }
            })),
        )
            .into_response();
    };

    if !state.check_rate(&client_id) {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32029, "message": "Rate limit exceeded for Relic MCP." }
            })),
        )
            .into_response();
    }

    let method = payload
        .get("method")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let req_rpc_id = payload.get("id").cloned().unwrap_or(Value::Null);

    // Enforce client permission scope in Rust before forwarding to WebView.
    let tool_name = if method == "tools/call" {
        payload
            .pointer("/params/name")
            .and_then(Value::as_str)
            .map(String::from)
    } else {
        None
    };

    if let Some(ref tool) = tool_name {
        if !scope.allows_tool(tool) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({
                    "jsonrpc": "2.0",
                    "id": req_rpc_id,
                    "error": {
                        "code": -32003,
                        "message": format!("FORBIDDEN_SCOPE: Client '{}' ({:?}) is not permitted to invoke '{}'.", agent_name, scope, tool)
                    }
                })),
            )
                .into_response();
        }
    }

    // Notifications without an id return HTTP 202 immediately per MCP Streamable HTTP.
    if method == "notifications/initialized" || method == "notifications/cancelled" {
        return StatusCode::ACCEPTED.into_response();
    }

    if method == "ping" {
        return (
            StatusCode::OK,
            Json(json!({ "jsonrpc": "2.0", "id": req_rpc_id, "result": {} })),
        )
            .into_response();
    }

    let Some(app) = state.app.clone() else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "jsonrpc": "2.0",
                "id": req_rpc_id,
                "error": { "code": -32010, "message": "Relic canvas window is not attached." }
            })),
        )
            .into_response();
    };

    let request_id = random_token("rpc", 8);
    let op_id = random_token("op", 6);
    let cancelled = Arc::new(AtomicBool::new(false));
    let (tx, rx) = oneshot::channel::<Value>();
    let active_op = ActiveAgentOp {
        op_id: op_id.clone(),
        client_id: client_id.clone(),
        agent: agent_name.clone(),
        method: method.clone(),
        tool: tool_name.clone(),
        started_at: now_ms(),
        cancelled: false,
    };

    {
        let mut guard = state.inner.lock().expect("agent state poisoned");
        guard.pending_rpcs.insert(
            request_id.clone(),
            PendingRpcWaiter {
                tx,
                cancelled: cancelled.clone(),
                op: active_op,
            },
        );
    }

    let envelope = PendingRpcEnvelope {
        request_id: request_id.clone(),
        op_id: op_id.clone(),
        client_id: client_id.clone(),
        agent_name: agent_name.clone(),
        scope,
        payload,
    };

    if app.emit("relic://mcp-rpc-request", &envelope).is_err() {
        state
            .inner
            .lock()
            .expect("agent state poisoned")
            .pending_rpcs
            .remove(&request_id);
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "jsonrpc": "2.0",
                "id": req_rpc_id,
                "error": { "code": -32010, "message": "Could not dispatch request to live Relic canvas." }
            })),
        )
            .into_response();
    }

    let result = tokio::time::timeout(Duration::from_secs(RPC_TIMEOUT_SECS), rx).await;
    state
        .inner
        .lock()
        .expect("agent state poisoned")
        .pending_rpcs
        .remove(&request_id);

    match result {
        Ok(Ok(val)) => {
            if let Some(ref tool) = tool_name {
                state.record_journal(&agent_name, &format!("Executed {tool}"));
            }
            let mut res = (StatusCode::OK, Json(val)).into_response();
            res.headers_mut().insert(
                "mcp-protocol-version",
                HeaderValue::from_static(MCP_PROTOCOL_VERSION),
            );
            res
        }
        Ok(Err(_)) => (
            StatusCode::CONFLICT,
            Json(json!({
                "jsonrpc": "2.0",
                "id": req_rpc_id,
                "error": { "code": -32049, "message": "Operation cancelled." }
            })),
        )
            .into_response(),
        Err(_) => (
            StatusCode::GATEWAY_TIMEOUT,
            Json(json!({
                "jsonrpc": "2.0",
                "id": req_rpc_id,
                "error": { "code": -32054, "message": "Timed out waiting for Relic canvas response." }
            })),
        )
            .into_response(),
    }
}

async fn handle_board_publish(
    State(state): State<AgentServerState>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> Response {
    let (port, boards_dir) = {
        let g = state.inner.lock().expect("agent state poisoned");
        (g.port, g.boards_dir.clone())
    };
    if let Err((status, msg)) = validate_loopback_headers(&headers, port) {
        return (status, Json(json!({ "ok": false, "error": msg }))).into_response();
    }
    if state.authenticate(&headers).is_none() {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "ok": false, "error": "Unauthorized." })),
        )
            .into_response();
    }
    match publish_board_to_dir(&boards_dir, payload) {
        Ok(snap) => (
            StatusCode::OK,
            Json(json!({ "ok": true, "slug": snap.slug, "snapshot": snap })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
    }
}

async fn handle_board_get(
    State(state): State<AgentServerState>,
    headers: HeaderMap,
    AxumPath(slug): AxumPath<String>,
) -> Response {
    let (port, boards_dir) = {
        let g = state.inner.lock().expect("agent state poisoned");
        (g.port, g.boards_dir.clone())
    };
    if let Err((status, msg)) = validate_loopback_headers(&headers, port) {
        return (status, Json(json!({ "ok": false, "error": msg }))).into_response();
    }
    match load_board_from_dir(&boards_dir, &slug) {
        Ok(Some(board)) => (StatusCode::OK, Json(json!({ "ok": true, "board": board }))).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "ok": false, "error": "Shared board not found." })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(json!({ "ok": false, "error": err })),
        )
            .into_response(),
    }
}

/// Native stdio-to-loopback-HTTP MCP bridge (`Relic.exe --mcp-stdio`).
/// Allows Claude Desktop or any stdio MCP client to connect to the running
/// Relic Desktop app with zero Node.js / Bun / Python dependencies.
pub fn run_stdio_bridge(default_manifest_path: Option<PathBuf>) -> i32 {
    let endpoint = std::env::var("RELIC_MCP_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let path = default_manifest_path?;
            let raw = std::fs::read_to_string(path).ok()?;
            let val: Value = serde_json::from_str(&raw).ok()?;
            val.get("endpoint").and_then(Value::as_str).map(String::from)
        })
        .unwrap_or_else(|| format!("http://127.0.0.1:{DEFAULT_LOOPBACK_PORT}/api/mcp"));

    let token = std::env::var("RELIC_MCP_TOKEN")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let rt = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(r) => r,
        Err(_) => return 1,
    };
    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
    {
        Ok(c) => c,
        Err(_) => return 1,
    };

    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines().map_while(Result::ok) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let res = rt.block_on(async {
            let mut req = client
                .post(&endpoint)
                .header("content-type", "application/json")
                .body(trimmed.to_string());
            if let Some(ref tok) = token {
                req = req.bearer_auth(tok);
            }
            req.send().await
        });
        match res {
            Ok(resp) => {
                if resp.status() == reqwest::StatusCode::ACCEPTED
                    || resp.status() == reqwest::StatusCode::NO_CONTENT
                {
                    continue;
                }
                if let Ok(text) = rt.block_on(resp.text()) {
                    let clean = text.trim();
                    if !clean.is_empty() {
                        let _ = writeln!(stdout, "{clean}");
                        let _ = stdout.flush();
                    }
                }
            }
            Err(err) => {
                if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                    if let Some(id) = val.get("id") {
                        let err_json = json!({
                            "jsonrpc": "2.0",
                            "id": id,
                            "error": {
                                "code": -32000,
                                "message": format!("Could not reach Relic Desktop at {endpoint}: {err}")
                            }
                        });
                        let _ = writeln!(stdout, "{err_json}");
                        let _ = stdout.flush();
                    }
                }
            }
        }
    }
    0
}

// ---------- Tauri IPC Commands ----------

#[tauri::command]
pub fn mcp_runtime_info(state: tauri::State<AgentServerState>) -> AgentRuntimeInfo {
    state.info()
}

#[tauri::command]
pub fn mcp_create_client(
    state: tauri::State<AgentServerState>,
    name: String,
    scope: AgentScope,
) -> IssuedClientToken {
    state.create_client(&name, scope)
}

#[tauri::command]
pub fn mcp_revoke_client(state: tauri::State<AgentServerState>, client_id: String) -> bool {
    state.revoke_client(&client_id)
}

#[tauri::command]
pub fn mcp_cancel_op(state: tauri::State<AgentServerState>, op_id: Option<String>) -> usize {
    state.cancel_operation(op_id.as_deref())
}

#[tauri::command]
pub fn mcp_rpc_response(
    state: tauri::State<AgentServerState>,
    request_id: String,
    response: Value,
) -> bool {
    state.complete_rpc(&request_id, response)
}

#[tauri::command]
pub fn board_publish(
    state: tauri::State<AgentServerState>,
    payload: Value,
) -> Result<crate::board_store::StoredBoardSnapshot, String> {
    let dir = state.inner.lock().expect("agent state poisoned").boards_dir.clone();
    publish_board_to_dir(&dir, payload)
}

#[tauri::command]
pub fn board_load(
    state: tauri::State<AgentServerState>,
    slug: String,
) -> Result<Option<crate::board_store::StoredBoardSnapshot>, String> {
    let dir = state.inner.lock().expect("agent state poisoned").boards_dir.clone();
    load_board_from_dir(&dir, &slug)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_origin_and_host_dns_rebinding_guards() {
        let mut h = HeaderMap::new();
        h.insert("host", HeaderValue::from_static("evil.attacker.test:43127"));
        assert!(validate_loopback_headers(&h, 43127).is_err());

        let mut h2 = HeaderMap::new();
        h2.insert("host", HeaderValue::from_static("127.0.0.1:43127"));
        h2.insert("origin", HeaderValue::from_static("https://evil.site"));
        assert!(validate_loopback_headers(&h2, 43127).is_err());

        let mut h3 = HeaderMap::new();
        h3.insert("host", HeaderValue::from_static("127.0.0.1:43127"));
        assert!(validate_loopback_headers(&h3, 43127).is_ok());
    }

    #[test]
    fn enforces_scopes_and_revocation() {
        let dir = tempfile::tempdir().unwrap();
        let state = AgentServerState::new(None, dir.path().to_path_buf(), None);
        let ro = state.create_client("Reader Bot", AgentScope::Read);
        assert!(AgentScope::Read.allows_tool("relic_get_workspace_summary"));
        assert!(!AgentScope::Read.allows_tool("relic_create_cad"));
        assert!(AgentScope::Write.allows_tool("relic_create_cad"));
        assert!(!AgentScope::Write.allows_tool("relic_delete_items"));
        assert!(AgentScope::Admin.allows_tool("relic_delete_items"));

        let mut h = HeaderMap::new();
        h.insert(
            "authorization",
            HeaderValue::from_str(&format!("Bearer {}", ro.token)).unwrap(),
        );
        assert!(state.authenticate(&h).is_some());
        assert!(state.revoke_client(&ro.client.id));
        assert!(state.authenticate(&h).is_none());
    }

    #[test]
    fn constant_time_eq_checks_exact_equality() {
        assert!(constant_time_eq("rlc_abc123", "rlc_abc123"));
        assert!(!constant_time_eq("rlc_abc123", "rlc_abc124"));
        assert!(!constant_time_eq("rlc_abc123", "rlc_abc12"));
    }
}
