mod attachments;
mod backup;
mod capture_append;
mod clipper;
mod content_index;
mod datacmd;
mod db;
mod files;
mod fsutil;
mod hlc;
mod libraries;
mod ocr;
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
    pub library_operation: Mutex<()>,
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
fn save_notes(state: State<'_, AppState>, notes: Vec<db::NoteSave>, library_id: Option<String>) -> Result<db::SaveOutcome, String> {
    let mut conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    check_library(&state, library_id.as_deref())?;
    db::save_notes(&mut conn, &notes, now_ms()).map_err(|err| err.to_string())
}

#[tauri::command]
fn delete_notes(state: State<'_, AppState>, ids: Vec<String>, library_id: Option<String>) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    check_library(&state, library_id.as_deref())?;
    db::delete_notes(&mut conn, &ids, now_ms()).map_err(|err| err.to_string())
}

#[tauri::command]
fn get_kv(state: State<'_, AppState>, key: String) -> Result<Option<String>, String> {
    with_db(&state, |c| db::get_kv(c, &key))
}

#[tauri::command]
fn set_kv(state: State<'_, AppState>, key: String, value: String, library_id: Option<String>) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    check_library(&state, library_id.as_deref())?;
    db::set_kv(&conn, &key, &value).map_err(|err| err.to_string())
}

/// Check while the active database connection is locked.
fn check_library(state: &AppState, expected: Option<&str>) -> Result<(), String> {
    if expected.is_some_and(|id| state.lib_id() != id) {
        return Err("The active library changed. Switch back to retry.".into());
    }
    Ok(())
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
fn list_groups(state: State<'_, AppState>) -> Result<Vec<db::GroupInfo>, String> {
    with_db(&state, |c| db::list_groups(c))
}

#[tauri::command]
fn save_groups(state: State<'_, AppState>, groups: Vec<db::GroupInfo>) -> Result<(), String> {
    with_db(&state, |c| db::save_groups(c, &groups, now_ms()))
}

#[tauri::command]
fn delete_groups(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    with_db(&state, |c| db::delete_groups(c, &ids, now_ms()))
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

#[tauri::command]
fn list_backlinks(state: State<'_, AppState>, ids: Vec<String>) -> Result<Vec<String>, String> {
    with_db(&state, |c| {
        let library = state.lib_id();
        let targets = ids.into_iter().map(|id| format!("scratch-note://{library}/{id}"))
            .filter(|uri| content_index::valid_note_link(uri))
            .collect::<Vec<_>>();
        db::list_backlinks(c, &targets)
    })
}

#[tauri::command]
fn append_capture(state: State<'_, AppState>, source_id: String, destination_id: String, library_id: String) -> Result<(), String> {
    let mut conn = state.db.lock().map_err(|_| "database lock poisoned".to_string())?;
    check_library(&state, Some(&library_id))?;
    capture_append::append(&mut conn, &source_id, &destination_id, now_ms())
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
    // Started by a browser for the web clipper: hand over the clip and exit (no window).
    if clipper::host_requested() {
        std::process::exit(clipper::run_host());
    }
    // Test runs keep WebView2's browser data with their throwaway library, so they
    // can run next to an installed, running Scratch (sharing it fails with 0x8007139F).
    if let Some(dir) = std::env::var_os("SCRATCH_DATA_DIR") {
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            // SAFETY: first thing in main, before any other thread exists.
            unsafe { std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", PathBuf::from(dir).join("webview")) };
        }
    }
    let mut builder = tauri::Builder::default();
    // Must be first: a second launch focuses the running window instead. Test runs
    // (SCRATCH_DATA_DIR) skip it so they never reach a real, running Scratch.
    if std::env::var_os("SCRATCH_DATA_DIR").is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // The clipper starts Scratch quietly; if it was already running, stay put.
            if args.iter().any(|a| a == "--from-clipper") {
                return;
            }
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }));
    }
    builder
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
            // Web clipper: "Scratch is running" marker, browser registration
            // (installed builds only, never test data), and the queue watcher.
            static RUNNING: std::sync::OnceLock<Option<std::fs::File>> = std::sync::OnceLock::new();
            RUNNING.get_or_init(|| clipper::hold_lock(&data_dir));
            if !cfg!(debug_assertions) && std::env::var_os("SCRATCH_DATA_DIR").is_none() {
                let result = clipper::register(&data_dir);
                if let Err(e) = &result {
                    eprintln!("web clipper registration failed: {e}");
                }
                let _ = clipper::REGISTERED.set(result);
            }
            clipper::start_watcher(app.handle().clone(), data_dir.clone());
            app.manage(AppState { db: Mutex::new(conn), data_dir, library: std::sync::RwLock::new((active, library_dir)), library_operation: Mutex::new(()) });
            system::setup_tray(app.handle())?;
            system::ensure_capture(app.handle())?;
            // Started by Windows at login with --hidden: stay in the tray.
            if !std::env::args().any(|a| a == "--hidden") {
                system::show_main(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ocr::ocr_languages,
            ocr::install_ocr,
            ocr::remove_ocr,
            ocr::read_ocr_asset,
            ocr::read_ocr_image,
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
            list_groups,
            save_groups,
            delete_groups,
            search_notes,
            list_backlinks,
            append_capture,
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
            clipper::take_clips,
            clipper::ack_clips,
            clipper::clipper_info,
            clipper::open_clipper_folder,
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
