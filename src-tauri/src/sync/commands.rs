use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use super::folder::Folder;
use super::gdrive::{self, GDrive};
use super::provider::Provider;
use super::{attachment_matches, decode, encode, export, fingerprint, local_attachments, mark_published, merge, missing_attachments};
use crate::fsutil::atomic_write;
use crate::{db, now_ms, AppState};

static SYNCING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Serialize, Deserialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncConfig {
    /// "off", "folder" or "gdrive".
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub client_id: Option<String>,
    #[serde(default)]
    pub client_secret: Option<String>,
    #[serde(default)]
    pub account: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SeenDevice {
    pub name: String,
    pub last_seen: i64,
}

fn load_config(conn: &rusqlite::Connection) -> SyncConfig {
    db::get_kv(conn, "sync_config").ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

fn save_config(conn: &rusqlite::Connection, c: &SyncConfig) -> Result<(), String> {
    db::set_kv(conn, "sync_config", &serde_json::to_string(c).unwrap()).map_err(|e| e.to_string())
}

/// Forget what we've seen and published, so the next sync is a full exchange.
fn reset_progress(conn: &rusqlite::Connection) -> Result<(), String> {
    conn.execute("DELETE FROM kv WHERE key LIKE 'sync_seen:%' OR key = 'sync_fingerprint'", []).map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncInfo {
    pub config: SyncConfig,
    pub library_id: String,
    pub device_id: String,
    pub device_name: String,
    pub last_sync: Option<i64>,
    pub last_error: Option<String>,
    pub devices: BTreeMap<String, SeenDevice>,
}

#[tauri::command]
pub fn sync_info(state: State<'_, AppState>) -> Result<SyncInfo, String> {
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    let kv = |k: &str| db::get_kv(&conn, k).ok().flatten();
    Ok(SyncInfo {
        config: load_config(&conn),
        library_id: state.lib_id(),
        device_id: db::device_id(&conn).map_err(|e| e.to_string())?,
        device_name: super::device_name(&conn).map_err(|e| e.to_string())?,
        last_sync: kv("sync_last").and_then(|s| s.parse().ok()),
        last_error: kv("sync_error"),
        devices: kv("sync_devices").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default(),
    })
}

/// Choose "off" or a folder. (Google Drive is set by `google_connect`.)
#[tauri::command]
pub fn sync_set_config(state: State<'_, AppState>, provider: String, folder: Option<String>) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    let mut c = load_config(&conn);
    let changed = c.provider != provider || (provider == "folder" && c.folder != folder);
    match provider.as_str() {
        "off" => c.provider = "off".into(),
        "folder" => {
            let f = folder.filter(|f| !f.trim().is_empty()).ok_or("Choose a folder first")?;
            if !std::path::Path::new(&f).is_dir() {
                return Err("That folder doesn't exist".into());
            }
            c.provider = "folder".into();
            c.folder = Some(f);
        }
        "gdrive" => {
            if c.account.is_none() {
                return Err("Connect your Google account first".into());
            }
            c.provider = "gdrive".into();
        }
        _ => return Err("unknown sync type".into()),
    }
    if changed {
        reset_progress(&conn)?;
    }
    save_config(&conn, &c)
}

#[tauri::command]
pub fn sync_set_device_name(state: State<'_, AppState>, name: String) -> Result<(), String> {
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    db::set_kv(&conn, "device_name", name.trim()).map_err(|e| e.to_string())?;
    // Republish so other devices see the new name.
    conn.execute("DELETE FROM kv WHERE key = 'sync_fingerprint'", []).map_err(|e| e.to_string())?;
    Ok(())
}

/// Sign in to Google in the browser and remember the account for this library.
#[tauri::command]
pub async fn google_connect(app: AppHandle, state: State<'_, AppState>, client_id: String, client_secret: String) -> Result<String, String> {
    let (id, secret) = (client_id.trim().to_string(), client_secret.trim().to_string());
    if id.is_empty() || secret.is_empty() {
        return Err("Paste both the Client ID and the Client secret".into());
    }
    let handle = app.clone();
    let (i2, s2) = (id.clone(), secret.clone());
    let connected = tauri::async_runtime::spawn_blocking(move || {
        gdrive::sign_in(&i2, &s2, |url| {
            use tauri_plugin_opener::OpenerExt;
            handle.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    gdrive::keyring_entry(&state.lib_id())?.set_password(&connected.refresh_token).map_err(|e| format!("Couldn't store the sign-in securely: {e}"))?;
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    let mut c = load_config(&conn);
    c.client_id = Some(id);
    c.client_secret = Some(secret);
    c.account = Some(connected.email.clone());
    c.provider = "gdrive".into();
    reset_progress(&conn)?;
    save_config(&conn, &c)?;
    Ok(connected.email)
}

#[tauri::command]
pub fn google_disconnect(state: State<'_, AppState>) -> Result<(), String> {
    if let Ok(e) = gdrive::keyring_entry(&state.lib_id()) {
        let _ = e.delete_credential();
    }
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    let mut c = load_config(&conn);
    c.account = None;
    if c.provider == "gdrive" {
        c.provider = "off".into();
    }
    save_config(&conn, &c)
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub changed: Vec<String>,
    pub deleted: Vec<String>,
    pub conflicts: Vec<String>,
    /// Sidebar groups changed (the UI reloads them).
    pub groups_changed: bool,
    pub uploaded: bool,
    pub attachments_down: usize,
    pub attachments_up: usize,
    pub devices: usize,
    pub provider: String,
}

fn provider_for(c: &SyncConfig, library_id: &str) -> Result<Box<dyn Provider>, String> {
    match c.provider.as_str() {
        "folder" => Ok(Box::new(Folder::new(c.folder.as_deref().ok_or("no sync folder chosen")?, library_id)?)),
        "gdrive" => {
            let token = gdrive::keyring_entry(library_id)?
                .get_password()
                .map_err(|_| "Google sign-in not found on this PC. Connect again in Settings → Sync.")?;
            Ok(Box::new(GDrive::new(
                c.client_id.as_deref().unwrap_or(""),
                c.client_secret.as_deref().unwrap_or(""),
                &token,
                library_id,
                c.account.as_deref().unwrap_or(""),
            )))
        }
        _ => Err("Sync is off for this library".into()),
    }
}

pub(crate) fn run_sync(state: &AppState) -> Result<SyncReport, String> {
    let lock = || state.db.lock().map_err(|_| "database lock poisoned".to_string());
    let lib_id = state.lib_id();
    let lib_dir = state.lib_dir();
    let (cfg, my_id, my_name) = {
        let c = lock()?;
        (load_config(&c), db::device_id(&c).map_err(|e| e.to_string())?, super::device_name(&c).map_err(|e| e.to_string())?)
    };
    let provider = provider_for(&cfg, &lib_id)?;
    let mut rep = SyncReport { provider: provider.describe(), ..Default::default() };

    // 1. Other devices' changes.
    let devices = provider.list_devices()?;
    let mut seen: BTreeMap<String, SeenDevice> = {
        let c = lock()?;
        db::get_kv(&c, "sync_devices").ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    };
    for d in devices.iter().filter(|d| d.id != my_id) {
        rep.devices += 1;
        let key = format!("sync_seen:{}", d.id);
        if lock().map(|c| db::get_kv(&c, &key).ok().flatten())? == Some(d.tag.clone()) {
            continue;
        }
        let file = match provider.download_device(d).and_then(|b| decode(&b)) {
            Ok(f) if f.library_id == lib_id => f,
            Ok(_) => continue,
            Err(e) => {
                // One bad file shouldn't block the rest; report it.
                let c = lock()?;
                let _ = db::set_kv(&c, "sync_error", &e);
                continue;
            }
        };
        let mut c = lock()?;
        let m = merge(&mut c, &file, now_ms()).map_err(|e| e.to_string())?;
        db::set_kv(&c, &key, &d.tag).map_err(|e| e.to_string())?;
        seen.insert(d.id.clone(), SeenDevice { name: file.device_name.clone(), last_seen: file.generated_at });
        rep.changed.extend(m.changed);
        rep.deleted.extend(m.deleted);
        rep.conflicts.extend(m.conflicts);
        rep.groups_changed |= m.groups_changed;
    }

    // 2. Images and files they refer to.
    let missing = lock().map(|c| missing_attachments(&c, &lib_dir))?.map_err(|e| e.to_string())?;
    if !missing.is_empty() {
        let remote = provider.list_attachments()?;
        for name in missing.iter().filter(|n| remote.contains(*n)) {
            let bytes = provider.download_attachment(name)?;
            if attachment_matches(name, &bytes) {
                atomic_write(&lib_dir.join("attachments").join(name), &bytes).map_err(|e| e.to_string())?;
                rep.attachments_down += 1;
            }
        }
    }

    // 3. Publish ours if anything changed.
    let (file, fp, last_fp) = {
        let c = lock()?;
        let f = export(&c, &lib_dir, &lib_id, now_ms()).map_err(|e| e.to_string())?;
        let fp = fingerprint(&f);
        (f, fp, db::get_kv(&c, "sync_fingerprint").ok().flatten())
    };
    if last_fp.as_deref() != Some(fp.as_str()) {
        provider.upload_device(&my_id, &my_name, &encode(&file)?)?;
        let mut c = lock()?;
        mark_published(&mut c, &file).map_err(|e| e.to_string())?;
        db::set_kv(&c, "sync_fingerprint", &fp).map_err(|e| e.to_string())?;
        rep.uploaded = true;
    }

    // 4. Our attachments the others don't have yet.
    let remote = provider.list_attachments()?;
    for name in local_attachments(&lib_dir).into_iter().filter(|n| !remote.contains(n)) {
        let bytes = std::fs::read(lib_dir.join("attachments").join(&name)).map_err(|e| e.to_string())?;
        provider.upload_attachment(&name, &bytes)?;
        rep.attachments_up += 1;
    }

    let c = lock()?;
    db::set_kv(&c, "sync_last", &now_ms().to_string()).map_err(|e| e.to_string())?;
    db::set_kv(&c, "sync_devices", &serde_json::to_string(&seen).unwrap()).map_err(|e| e.to_string())?;
    let _ = c.execute("DELETE FROM kv WHERE key = 'sync_error'", []);
    Ok(rep)
}

#[tauri::command]
pub async fn sync_now(app: AppHandle) -> Result<SyncReport, String> {
    if SYNCING.swap(true, Ordering::SeqCst) {
        return Err("A sync is already running".into());
    }
    let handle = app.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = handle.state::<AppState>();
        let _operation = state.library_operation.try_lock().map_err(|_| "A library switch is in progress.".to_string())?;
        let r = run_sync(&state);
        if let Err(e) = &r {
            if let Ok(c) = state.db.lock() {
                let _ = db::set_kv(&c, "sync_error", e);
            }
        }
        r
    })
    .await
    .map_err(|e| e.to_string());
    SYNCING.store(false, Ordering::SeqCst);
    result?
}
