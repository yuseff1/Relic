#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent_server;
mod board_store;
mod credentials;
mod media_fetch;
mod net_guard;
mod transfer;

use agent_server::AgentServerState;
use std::path::PathBuf;
use tauri::{Manager, RunEvent, WebviewWindowBuilder};

struct Profile(Option<PathBuf>);

#[tauri::command]
fn verification_active(
    profile: tauri::State<Profile>,
    started: tauri::State<std::time::Instant>,
) -> Option<u64> {
    profile
        .0
        .as_ref()
        .map(|_| started.elapsed().as_millis() as u64)
}

#[tauri::command]
fn verification_idle(profile: tauri::State<Profile>) -> Result<bool, String> {
    let dir = profile.0.as_ref().ok_or("Verification profile required")?;
    if !std::env::args().any(|a| a == "--measure-idle") {
        return Ok(false);
    }
    std::fs::write(dir.join("idle"), b"ready").map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn desktop_report(
    app: tauri::AppHandle,
    profile: tauri::State<Profile>,
    report: serde_json::Value,
) -> Result<(), String> {
    let dir = profile.0.as_ref().ok_or("Verification profile required")?;
    std::fs::write(dir.join("report.json"), report.to_string()).map_err(|e| e.to_string())?;
    app.exit(if report["ok"] == true { 0 } else { 1 });
    Ok(())
}

#[cfg(windows)]
fn blend_caption(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
    };

    let hwnd = window.hwnd()?;
    // Keep the OS caption, snap menu and system hit testing. Older Windows
    // versions ignore unsupported color attributes and retain their theme.
    for (attribute, color) in [
        (DWMWA_CAPTION_COLOR, 0x101010u32),
        (DWMWA_BORDER_COLOR, 0x101010),
        (DWMWA_TEXT_COLOR, 0xf2f2f2),
    ] {
        // SAFETY: the live window owns hwnd and each COLORREF lives through this call.
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                attribute,
                std::ptr::from_ref(&color).cast(),
                std::mem::size_of_val(&color) as u32,
            );
        }
    }
    Ok(())
}

fn default_manifest_path() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .map(|p| p.join("Relic").join("runtime-endpoint.json"))
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .map(|p| p.join(".local").join("share").join("relic").join("runtime-endpoint.json"))
    }
}

fn main() {
    // Built-in stdio MCP bridge mode: `Relic.exe --mcp-stdio` (zero Node.js required).
    if std::env::args().any(|a| a == "--mcp-stdio") {
        let code = agent_server::run_stdio_bridge(default_manifest_path());
        std::process::exit(code);
    }

    let started = std::time::Instant::now();
    // The test runner supplies a fresh 128-bit identifier, never an arbitrary path.
    let probe = std::env::args().find_map(|s| s.strip_prefix("--verify-relic=").map(str::to_owned));
    let isolated = probe.map(|id| {
        assert!(id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()));
        std::env::temp_dir().join(format!("RelicTest-{id}"))
    });
    let is_verify = isolated.is_some();

    let app = tauri::Builder::default()
        .manage(transfer::Transfers::default())
        .manage(started)
        .manage(Profile(isolated.clone()))
        .invoke_handler(tauri::generate_handler![
            transfer::begin,
            transfer::append,
            transfer::finish,
            transfer::cancel,
            verification_active,
            verification_idle,
            desktop_report,
            media_fetch::capture_url,
            credentials::ai_credentials_status,
            credentials::ai_set_credential,
            credentials::ai_delete_credential,
            credentials::ai_structured_request,
            agent_server::mcp_runtime_info,
            agent_server::mcp_create_client,
            agent_server::mcp_revoke_client,
            agent_server::mcp_cancel_op,
            agent_server::mcp_rpc_response,
            agent_server::board_publish,
            agent_server::board_load
        ])
        .setup(move |app| {
            let app_data_dir = if let Some(ref dir) = isolated {
                dir.join("data")
            } else {
                app.path()
                    .app_local_data_dir()
                    .unwrap_or_else(|_| std::env::temp_dir().join("Relic"))
            };
            let boards_dir = app_data_dir.join("boards");
            let manifest = if is_verify {
                Some(app_data_dir.join("runtime-endpoint.json"))
            } else {
                default_manifest_path().or_else(|| Some(app_data_dir.join("runtime-endpoint.json")))
            };

            let agent_state = AgentServerState::new(Some(app.handle().clone()), boards_dir, manifest);
            app.manage(agent_state.clone());

            let prefer_fixed = !is_verify;
            tauri::async_runtime::spawn(async move {
                let _ = agent_state.start(prefer_fixed).await;
            });

            let config = &app.config().app.windows[0];
            let mut builder =
                WebviewWindowBuilder::from_config(app, config)?.on_navigation(|url| {
                    url.host_str() == Some("tauri.localhost") || url.scheme() == "tauri"
                });
            if let Some(dir) = isolated {
                std::fs::create_dir_all(&dir)?;
                builder = builder
                    .visible(false)
                    .data_directory(dir.join("profile"))
                    .initialization_script(if std::env::args().any(|a| a == "--atlas-bench") {
                        "window.__RELIC_VERIFY__ = true; window.__ATLAS_BENCH__ = true;"
                    } else {
                        "window.__RELIC_VERIFY__ = true;"
                    });
            }
            let _window = builder.build()?;
            #[cfg(windows)]
            blend_caption(&_window)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Relic failed to build");

    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            if let Some(agent) = handle.try_state::<AgentServerState>() {
                agent.shutdown();
            }
        }
    });
}
