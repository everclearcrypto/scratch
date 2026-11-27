mod attachments;
mod backup;
mod datacmd;
mod db;
mod files;
mod fsutil;
mod hlc;
mod libraries;
mod sync;
mod system;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{Manager, State};

/// Shared state. Storage paths are deliberately not tied to the app's name:
/// `<data>/libraries/<library>/` holds everything for one library.
pub struct AppState {
    pub db: Mutex<rusqlite::Connection>,
    pub data_dir: PathBuf,
    /// Active library: (id, folder). Changes when switching libraries.
    pub library: std::sync::RwLock<(String, PathBuf)>,
}

impl AppState {
    pub fn lib_dir(&self) -> PathBuf {
        self.library.read().map(|l| l.1.clone()).unwrap_or_default()
    }
    pub fn lib_id(&self) -> String {
        self.library.read().map(|l| l.0.clone()).unwrap_or_default()
    }
    pub fn attachments_dir(&self) -> PathBuf {
        self.lib_dir().join("attachments")
    }
}

pub(crate) fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn with_db<T>(state: &AppState, f: impl FnOnce(&mut rusqlite::Connection) -> rusqlite::Result<T>) -> Result<T, String> {
    let mut conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    f(&mut conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_index(state: State<'_, AppState>) -> Result<Vec<db::NoteMeta>, String> {
    with_db(&state, |c| db::load_index(c))
}

#[tauri::command]
fn load_contents(state: State<'_, AppState>, ids: Vec<String>) -> Result<HashMap<String, String>, String> {
    with_db(&state, |c| db::load_contents(c, &ids))
}

#[tauri::command]
fn save_notes(state: State<'_, AppState>, notes: Vec<db::NoteSave>) -> Result<db::SaveOutcome, String> {
    with_db(&state, |c| db::save_notes(c, &notes, now_ms()))
}

#[tauri::command]
fn delete_notes(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    with_db(&state, |c| db::delete_notes(c, &ids, now_ms()))
}

#[tauri::command]
fn get_kv(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    with_db(&state, |c| db::get_kv(c, &key))
}

#[tauri::command]
fn set_kv(state: State<'_, AppState>, key: String, value: String) -> Result<(), String> {
    with_db(&state, |c| db::set_kv(c, &key, &value))
}

#[tauri::command]
fn list_revisions(state: State<'_, AppState>, note_id: String) -> Result<Vec<db::RevisionMeta>, String> {
    with_db(&state, |c| db::list_revisions(c, &note_id))
}

#[tauri::command]
fn get_revision(state: State<'_, AppState>, id: i64) -> Result<Option<db::Revision>, String> {
    with_db(&state, |c| db::get_revision(c, id))
}

#[tauri::command]
fn snapshot_note(state: State<'_, AppState>, note_id: String, reason: String, label: Option<String>) -> Result<Option<i64>, String> {
    let reason = match reason.as_str() {
        "before-restore" => "before-restore",
        "before-convert" => "before-convert",
        _ => "manual",
    };
    with_db(&state, |c| db::snapshot_note(c, &note_id, reason, label.as_deref().filter(|l| !l.trim().is_empty()), now_ms()))
}

#[tauri::command]
fn label_revision(state: State<'_, AppState>, id: i64, label: Option<String>) -> Result<(), String> {
    with_db(&state, |c| db::label_revision(c, id, label.as_deref().filter(|l| !l.trim().is_empty())))
}

#[tauri::command]
fn list_tags(state: State<'_, AppState>) -> Result<Vec<db::TagInfo>, String> {
    with_db(&state, |c| db::list_tags(c))
}

#[tauri::command]
fn set_tag_color(state: State<'_, AppState>, name: String, color: Option<String>) -> Result<(), String> {
    with_db(&state, |c| db::set_tag_color(c, &name, color.as_deref(), now_ms()))
}

#[tauri::command]
fn rename_tag(state: State<'_, AppState>, from: String, to: String) -> Result<(), String> {
    with_db(&state, |c| db::rename_tag(c, &from, &to, now_ms()))
}

#[tauri::command]
fn delete_tag(state: State<'_, AppState>, name: String) -> Result<(), String> {
    with_db(&state, |c| db::delete_tag(c, &name, now_ms()))
}

#[tauri::command]
fn search_notes(
    state: State<'_, AppState>,
    query: String,
    include_archived: bool,
    include_trashed: bool,
) -> Result<Vec<db::SearchHit>, String> {
    with_db(&state, |c| db::search(c, &query, include_archived, include_trashed, 200))
}

/// Ids in the Trash longer than `days`. The UI removes them (permanent delete
/// goes through the same path as "Delete forever").
#[tauri::command]
fn expired_trash(state: State<'_, AppState>, days: i64) -> Result<Vec<String>, String> {
    if days <= 0 {
        return Ok(vec![]);
    }
    with_db(&state, |c| db::expired_trash(c, days * 24 * 60 * 60 * 1000, now_ms()))
}

/// One note's metadata and content (used when another window created it).
#[tauri::command]
fn get_note(state: State<'_, AppState>, id: String) -> Result<Option<(db::NoteMeta, String)>, String> {
    with_db(&state, |c| {
        let meta = db::load_index(c)?.into_iter().find(|m| m.id == id);
        let content = db::load_contents(c, &[id.clone()])?.remove(&id);
        Ok(meta.zip(content))
    })
}

/// Open a link from a note in the default browser. Only web and email links.
#[tauri::command]
fn open_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let lower = url.trim().to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("mailto:")) {
        return Err("Only web and email links can be opened.".into());
    }
    app.opener().open_url(url.trim(), None::<&str>).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be first: a second launch focuses the running window instead.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Visibility is decided at startup (tray / --hidden), not restored.
                .with_state_flags(tauri_plugin_window_state::StateFlags::all() - tauri_plugin_window_state::StateFlags::VISIBLE)
                .with_denylist(&[system::CAPTURE])
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        system::show_capture(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .register_uri_scheme_protocol("att", attachments::protocol)
        .setup(|app| {
            // SCRATCH_DATA_DIR lets tests and dev runs use a throwaway library.
            let data_dir = match std::env::var_os("SCRATCH_DATA_DIR") {
                Some(dir) => PathBuf::from(dir),
                None => app.path().app_data_dir()?,
            };
            let active = libraries::load_registry(&data_dir).active;
            let library_dir = libraries::library_dir(&data_dir, &active);
            std::fs::create_dir_all(library_dir.join("attachments"))?;
            let conn = db::open(&library_dir.join("notes.db"))?;
            app.manage(AppState { db: Mutex::new(conn), data_dir, library: std::sync::RwLock::new((active, library_dir)) });
            system::setup_tray(app.handle())?;
            system::ensure_capture(app.handle())?;
            // Started by Windows at login with --hidden: stay in the tray.
            if !std::env::args().any(|a| a == "--hidden") {
                system::show_main(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_index,
            load_contents,
            save_notes,
            delete_notes,
            get_kv,
            set_kv,
            list_revisions,
            get_revision,
            snapshot_note,
            label_revision,
            list_tags,
            set_tag_color,
            rename_tag,
            delete_tag,
            search_notes,
            expired_trash,
            open_url,
            get_note,
            sync::commands::sync_info,
            sync::commands::sync_set_config,
            sync::commands::sync_set_device_name,
            sync::commands::google_connect,
            sync::commands::google_disconnect,
            sync::commands::sync_now,
            libraries::list_libraries,
            libraries::create_library,
            libraries::rename_library,
            libraries::switch_library,
            system::show_main_window,
            system::open_capture,
            system::hide_capture,
            system::hide_main,
            system::quit_app,
            system::prepare_update,
            system::set_tray_daily,
            system::set_capture_shortcut,
            system::read_clipboard,
            datacmd::create_backup,
            datacmd::list_backups,
            datacmd::inspect_backup,
            datacmd::pick_backup_file,
            datacmd::pick_folder,
            datacmd::restore_backup,
            datacmd::write_export,
            datacmd::export_attachments,
            datacmd::attachment_report,
            datacmd::delete_unused_attachments,
            datacmd::fetch_image,
            attachments::save_attachment,
            attachments::pick_attachments,
            attachments::open_attachment,
            attachments::save_attachment_as,
            files::export_note,
            files::open_text_files,
            files::scan_notepadpp,
            files::load_settings,
            files::save_settings,
            files::data_info,
            files::open_data_dir,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Scratch");
}
