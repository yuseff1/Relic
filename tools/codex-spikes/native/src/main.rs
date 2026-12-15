use tauri::{Manager, LogicalPosition, LogicalSize, WebviewUrl, webview::WebviewBuilder};

#[tauri::command]
async fn surfaces(webview: tauri::Webview, active: bool) -> Result<(), String> {
    if webview.label() != "main" { return Err("Wrong caller".into()); }
    let window = webview.window();
    for (i, kind) in ["input", "video"].iter().enumerate() {
        let label = format!("slot{i}");
        if let Some(child) = window.get_webview(&label) {
            child.close().map_err(|e| e.to_string())?;
        }
        if active {
            let url = WebviewUrl::App("surface.html".into());
            let builder = WebviewBuilder::new(label, url)
                .initialization_script(format!("location.hash = '{kind}';"));
            window.add_child(builder, LogicalPosition::new(i as f64 * 440.0, 0.0),
                LogicalSize::new(400.0, 300.0)).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![surfaces])
        .run(tauri::generate_context!())
        .expect("surface probe failed");
}
