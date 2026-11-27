//! Windows integration: tray icon, global quick-capture hotkey, the floating
//! capture window, and quitting cleanly (the UI flushes saves first).

use std::time::Duration;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

pub const CAPTURE: &str = "capture";

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// Ask the windows to save, then exit. Exits anyway after a few seconds so a
/// stuck page can never keep the app alive.
pub fn request_quit(app: &AppHandle) {
    let _ = app.emit("app-quit", ());
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(4));
        handle.exit(0);
    });
}

/// The tray menu. `daily` adds the today's-scratchpad entries (off in Settings → Layout).
fn tray_menu(app: &AppHandle, daily: bool) -> tauri::Result<Menu<tauri::Wry>> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let open = item("open", "Open Scratch")?;
    let new_note = item("new-note", "New note")?;
    let capture = item("quick-capture", "Quick capture")?;
    let clip = item("clipboard-note", "New note from clipboard")?;
    let append = item("append-clipboard", "Append clipboard to today's note")?;
    let today = item("daily", "Today's scratchpad")?;
    let reopen = item("reopen", "Reopen last closed note")?;
    let settings = item("settings", "Settings")?;
    let quit = item("quit", "Exit Scratch")?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    if daily {
        Menu::with_items(app, &[&open, &sep1, &new_note, &capture, &clip, &append, &today, &reopen, &sep2, &settings, &quit])
    } else {
        Menu::with_items(app, &[&open, &sep1, &new_note, &capture, &clip, &reopen, &sep2, &settings, &quit])
    }
}

/// Called by the UI at start and when the Today setting changes.
#[tauri::command]
pub fn set_tray_daily(app: AppHandle, enabled: bool) -> Result<(), String> {
    let menu = tray_menu(&app, enabled).map_err(|e| e.to_string())?;
    if let Some(tray) = app.tray_by_id("scratch") {
        tray.set_menu(Some(menu)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = tray_menu(app, true)?;

    let mut tray = TrayIconBuilder::with_id("scratch")
        .tooltip("Scratch")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "quick-capture" => show_capture(app),
            "quit" => request_quit(app),
            other => {
                show_main(app);
                let _ = app.emit_to("main", "tray-action", other.to_string());
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// The capture window is created hidden at startup and reused, so the hotkey
/// shows it instantly.
pub fn ensure_capture(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(w) = app.get_webview_window(CAPTURE) {
        return Ok(w);
    }
    let w = WebviewWindowBuilder::new(app, CAPTURE, WebviewUrl::App("index.html".into()))
        .title("Quick capture")
        .inner_size(560.0, 380.0)
        .min_inner_size(340.0, 200.0)
        .decorations(false)
        .shadow(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .disable_drag_drop_handler()
        .build()?;
    let handle = w.clone();
    w.on_window_event(move |e| {
        // Alt+F4 / close: save and hide instead of destroying the window.
        if let WindowEvent::CloseRequested { api, .. } = e {
            api.prevent_close();
            let _ = handle.emit_to(CAPTURE, "capture-close", ());
        }
    });
    Ok(w)
}

pub fn show_capture(app: &AppHandle) {
    let Ok(w) = ensure_capture(app) else { return };
    // Centre on the monitor under the mouse, a little above the middle.
    if let (Ok(p), Ok(size)) = (app.cursor_position(), w.outer_size()) {
        if let Ok(Some(m)) = app.monitor_from_point(p.x, p.y) {
            let (mp, ms) = (m.position(), m.size());
            let x = mp.x + (ms.width as i32 - size.width as i32) / 2;
            let y = mp.y + (ms.height as i32 / 3) - size.height as i32 / 2;
            let _ = w.set_position(PhysicalPosition::new(x, y.max(mp.y)));
        }
    }
    let _ = w.show();
    let _ = w.unminimize();
    let _ = w.set_focus();
    let _ = w.emit_to(CAPTURE, "capture-open", ());
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    show_main(&app);
}

#[tauri::command]
pub fn open_capture(app: AppHandle) {
    show_capture(&app);
}

#[tauri::command]
pub fn hide_capture(app: AppHandle) {
    if let Some(w) = app.get_webview_window(CAPTURE) {
        let _ = w.hide();
    }
}

#[tauri::command]
pub fn hide_main(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
}

/// Called by the UI once everything is saved.
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// Before an update installs: the updater ends the process abruptly, so save what
/// a normal quit would (window position; the capture window's text). The main
/// window flushes its own notes before calling this.
#[tauri::command]
pub fn prepare_update(app: AppHandle) {
    use tauri_plugin_window_state::{AppHandleExt, StateFlags};
    let _ = app.emit_to(CAPTURE, "flush-now", ());
    let _ = app.save_window_state(StateFlags::all() - StateFlags::VISIBLE);
}

/// (Re)register the quick-capture hotkey. Errors when another app owns it.
#[tauri::command]
pub fn set_capture_shortcut(app: AppHandle, shortcut: String, enabled: bool) -> Result<(), String> {
    let gs = app.global_shortcut();
    gs.unregister_all().map_err(|e| e.to_string())?;
    if !enabled || shortcut.trim().is_empty() {
        return Ok(());
    }
    gs.register(shortcut.as_str()).map_err(|e| {
        let msg = e.to_string();
        if msg.to_lowercase().contains("already") || msg.to_lowercase().contains("registered") {
            format!("{shortcut} is already used by another app. Pick a different shortcut.")
        } else if msg.contains("recognize") {
            format!("{shortcut} uses a key that can't be a global shortcut. Try letters, numbers, Space or F-keys.")
        } else {
            format!("Couldn't use {shortcut}: {msg}")
        }
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardContent {
    pub text: Option<String>,
    /// Attachment file name of a copied picture (stored as PNG).
    pub image: Option<String>,
}

fn encode_png(rgba: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, width, height);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(rgba).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

/// Read the clipboard natively (works even when the window isn't focused,
/// e.g. from the tray). A copied picture is saved as an attachment.
#[tauri::command]
pub async fn read_clipboard(app: AppHandle, state: tauri::State<'_, crate::AppState>) -> Result<ClipboardContent, String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let clip = app.clipboard();
    let image = match clip.read_image() {
        Ok(img) if img.width() > 0 && img.height() > 0 => {
            let png = encode_png(img.rgba(), img.width(), img.height())?;
            Some(crate::attachments::store(&state, &png, "png").map_err(|e| e.to_string())?)
        }
        _ => None,
    };
    let text = clip.read_text().ok().filter(|t| !t.is_empty());
    Ok(ClipboardContent { text, image })
}

#[cfg(test)]
mod tests {
    #[test]
    fn encodes_rgba_as_png() {
        let png = super::encode_png(&[255, 0, 255, 255, 0, 0, 0, 0], 2, 1).unwrap();
        assert_eq!(&png[1..4], b"PNG");
    }
}
