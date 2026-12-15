#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod transfer;

use std::path::PathBuf;
use tauri::WebviewWindowBuilder;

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

fn main() {
    let started = std::time::Instant::now();
    // The test runner supplies a fresh 128-bit identifier, never an arbitrary path.
    let probe = std::env::args().find_map(|s| s.strip_prefix("--verify-relic=").map(str::to_owned));
    let isolated = probe.map(|id| {
        assert!(id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()));
        std::env::temp_dir().join(format!("RelicTest-{id}"))
    });
    tauri::Builder::default()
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
            desktop_report
        ])
        .setup(move |app| {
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
        .run(tauri::generate_context!())
        .expect("Relic failed to start");
}
