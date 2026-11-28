//! Data-ownership commands: backups and restore, export to plain files,
//! unused-attachment cleanup, and downloading web images on request.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::attachments::{is_valid_name, store};
use crate::backup::{self, CreateArgs, Manifest};
use crate::fsutil::{atomic_write, safe_file_name};
use crate::{db, now_ms, AppState};

fn backup_dir(state: &AppState, dir: Option<String>) -> PathBuf {
    match dir.filter(|d| !d.trim().is_empty()) {
        Some(d) => PathBuf::from(d),
        // Personal keeps the original folder; other libraries get their own.
        None if state.lib_id() == "personal" => state.data_dir.join("backups"),
        None => state.data_dir.join("backups").join(state.lib_id()),
    }
}

/// Only digits and dashes, so it can't change the file name's meaning.
fn clean_stamp(stamp: &str) -> String {
    let s: String = stamp.chars().filter(|c| c.is_ascii_digit() || *c == '-').take(20).collect();
    if s.is_empty() { now_ms().to_string() } else { s }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub path: String,
    pub size: u64,
    pub manifest: Manifest,
}

fn run_backup(app: &AppHandle, state: &AppState, dir: &Path, kind: &str, stamp: &str) -> Result<BackupResult, String> {
    fs::create_dir_all(dir).map_err(|e| format!("backup folder: {e}"))?;
    let dest = dir.join(format!("scratch-{kind}-{}.zip", clean_stamp(stamp)));
    let snap = backup::snapshot_path(&dest);
    let (notes, revisions) = {
        let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
        backup::snapshot(&conn, &snap)?
    };
    let manifest = backup::create(CreateArgs {
        snapshot: &snap,
        notes,
        revisions,
        library_dir: &state.lib_dir(),
        settings_file: &state.data_dir.join("settings.json"),
        dest: &dest,
        kind,
        app_version: &app.package_info().version.to_string(),
        now: now_ms(),
    })?;
    let size = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    Ok(BackupResult { path: dest.display().to_string(), size, manifest })
}

/// Create a backup. Automatic ones keep only the newest `keep` files.
#[tauri::command]
pub async fn create_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    dir: Option<String>,
    kind: String,
    keep: usize,
    stamp: String,
) -> Result<BackupResult, String> {
    let kind = if kind == "auto" { "auto" } else { "manual" };
    let dir = backup_dir(&state, dir);
    let result = run_backup(&app, &state, &dir, kind, &stamp)?;
    if kind == "auto" {
        backup::prune_auto(&dir, keep)?;
    }
    let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    db::set_kv(&conn, &format!("last_{kind}_backup"), &now_ms().to_string()).map_err(|e| e.to_string())?;
    Ok(result)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub modified: i64,
    pub kind: String,
}

#[tauri::command]
pub fn list_backups(state: State<'_, AppState>, dir: Option<String>) -> Result<Vec<BackupFile>, String> {
    let dir = backup_dir(&state, dir);
    let Ok(entries) = fs::read_dir(&dir) else { return Ok(vec![]) };
    let mut out: Vec<BackupFile> = entries
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if !(name.starts_with("scratch-") && name.ends_with(".zip")) {
                return None;
            }
            let meta = e.metadata().ok()?;
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as i64;
            let kind = name.trim_start_matches("scratch-").split('-').next().unwrap_or("manual").to_string();
            Some(BackupFile { path: e.path().display().to_string(), name, size: meta.len(), modified, kind })
        })
        .collect();
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    Ok(out)
}

#[tauri::command]
pub async fn inspect_backup(path: String) -> Result<Manifest, String> {
    backup::verify(Path::new(&path))
}

#[tauri::command]
pub async fn pick_backup_file(app: AppHandle) -> Result<Option<String>, String> {
    let picked = app.dialog().file().set_title("Choose a Scratch backup").add_filter("Scratch backup", &["zip"]).blocking_pick_file();
    picked.map(|p| p.into_path().map(|p| p.display().to_string()).map_err(|e| e.to_string())).transpose()
}

#[tauri::command]
pub async fn pick_folder(app: AppHandle, title: String) -> Result<Option<String>, String> {
    let picked = app.dialog().file().set_title(title).blocking_pick_folder();
    picked.map(|p| p.into_path().map(|p| p.display().to_string()).map_err(|e| e.to_string())).transpose()
}

/// Replace the current library with a backup. The current library is backed
/// up first; the swap is rolled back if anything fails.
#[tauri::command]
pub async fn restore_backup(app: AppHandle, state: State<'_, AppState>, path: String, stamp: String) -> Result<Manifest, String> {
    let _operation = state.library_operation.try_lock().map_err(|_| "Wait for the current library operation before restoring a backup.")?;
    let stamp = clean_stamp(&stamp);
    let lib = state.lib_dir();
    let lib_name = lib.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "library".into());
    let staging = lib.with_file_name(format!("{lib_name}.restoring"));
    let _ = fs::remove_dir_all(&staging);
    let manifest = backup::extract_library(Path::new(&path), &staging)?;

    // Safety net: the library being replaced.
    run_backup(&app, &state, &backup_dir(&state, None), "before-restore", &stamp)
        .map_err(|e| format!("Couldn't back up the current library first, so nothing was changed: {e}"))?;

    let old = lib.with_file_name(format!("{lib_name}.replaced-{stamp}"));
    let mut conn = state.db.lock().map_err(|_| "database lock poisoned")?;
    // Close the live database so its files can be moved.
    *conn = rusqlite::Connection::open_in_memory().map_err(|e| e.to_string())?;
    let reopen_old = |conn: &mut rusqlite::Connection| {
        if let Ok(c) = db::open(&lib.join("notes.db")) {
            *conn = c;
        }
    };
    if let Err(e) = fs::rename(&lib, &old) {
        reopen_old(&mut conn);
        return Err(format!("Couldn't move the current library aside: {e}"));
    }
    if let Err(e) = fs::rename(&staging, &lib) {
        let _ = fs::rename(&old, &lib);
        reopen_old(&mut conn);
        return Err(format!("Couldn't put the backup in place: {e}"));
    }
    match db::open(&lib.join("notes.db")) {
        Ok(c) => *conn = c,
        Err(e) => {
            let _ = fs::rename(&lib, &staging);
            let _ = fs::rename(&old, &lib);
            reopen_old(&mut conn);
            return Err(format!("The restored library wouldn't open, so the old one was put back: {e}"));
        }
    }
    drop(conn);
    // The "before-restore" zip holds everything that was here.
    let _ = fs::remove_dir_all(&old);
    Ok(manifest)
}

#[derive(Deserialize)]
pub struct ExportFile {
    pub path: String,
    pub content: String,
}

/// Relative path made only of safe file-name components.
fn safe_rel(path: &str) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for part in path.split('/') {
        if part.is_empty() || part == "." || part == ".." {
            return None;
        }
        out.push(safe_file_name(part));
    }
    Some(out)
}

/// Write a batch of exported notes under `root`.
#[tauri::command]
pub async fn write_export(root: String, files: Vec<ExportFile>) -> Result<usize, String> {
    let root = PathBuf::from(root);
    if !root.is_dir() {
        return Err("export folder doesn't exist".into());
    }
    for f in &files {
        let rel = safe_rel(&f.path).ok_or_else(|| format!("bad export path {}", f.path))?;
        atomic_write(&root.join(rel), f.content.as_bytes()).map_err(|e| format!("{}: {e}", f.path))?;
    }
    Ok(files.len())
}

#[tauri::command]
pub async fn export_attachments(state: State<'_, AppState>, root: String, folder: String, names: Vec<String>) -> Result<usize, String> {
    let dest = PathBuf::from(root).join(safe_rel(&folder).ok_or("bad folder")?);
    fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
    let mut n = 0;
    for name in names.iter().filter(|n| is_valid_name(n)) {
        let src = state.attachments_dir().join(name);
        if src.exists() {
            fs::copy(&src, dest.join(name)).map_err(|e| format!("{name}: {e}"))?;
            n += 1;
        }
    }
    Ok(n)
}

/// Every `att:<file>` reference in a piece of stored content.
pub fn collect_refs(content: &str, out: &mut HashSet<String>) {
    let mut rest = content;
    while let Some(i) = rest.find("att:") {
        rest = &rest[i + 4..];
        let end = rest.find(|c: char| !(c.is_ascii_alphanumeric() || c == '.')).unwrap_or(rest.len());
        let candidate = rest[..end].trim_end_matches('.');
        if is_valid_name(candidate) {
            out.insert(candidate.to_string());
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UnusedFile {
    pub name: String,
    pub size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentReport {
    pub files: usize,
    pub bytes: u64,
    pub unused: Vec<UnusedFile>,
    pub unused_bytes: u64,
}

/// Files nothing refers to: no note and no saved version. Files newer than a
/// day are left alone (a just-pasted image may not be saved into a note yet).
fn report(state: &AppState) -> Result<AttachmentReport, String> {
    let mut used = HashSet::new();
    {
        let conn = state.db.lock().map_err(|_| "database lock poisoned")?;
        let mut stmt = conn
            .prepare("SELECT content FROM notes WHERE content LIKE '%att:%' UNION ALL SELECT content FROM revisions WHERE content LIKE '%att:%'")
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
        for row in rows {
            collect_refs(&row.map_err(|e| e.to_string())?, &mut used);
        }
    }
    let grace = SystemTime::now() - Duration::from_secs(24 * 60 * 60);
    let mut r = AttachmentReport { files: 0, bytes: 0, unused: vec![], unused_bytes: 0 };
    let Ok(entries) = fs::read_dir(state.attachments_dir()) else { return Ok(r) };
    for e in entries.filter_map(|e| e.ok()) {
        let name = e.file_name().to_string_lossy().into_owned();
        let Ok(meta) = e.metadata() else { continue };
        if !meta.is_file() || !is_valid_name(&name) {
            continue;
        }
        r.files += 1;
        r.bytes += meta.len();
        let old_enough = meta.modified().map(|m| m < grace).unwrap_or(false);
        if !used.contains(&name) && old_enough {
            r.unused_bytes += meta.len();
            r.unused.push(UnusedFile { name, size: meta.len() });
        }
    }
    Ok(r)
}

#[tauri::command]
pub async fn attachment_report(state: State<'_, AppState>) -> Result<AttachmentReport, String> {
    report(&state)
}

/// Delete unused attachments (recomputed now, never from a stale list).
#[tauri::command]
pub async fn delete_unused_attachments(state: State<'_, AppState>) -> Result<AttachmentReport, String> {
    let r = report(&state)?;
    for f in &r.unused {
        fs::remove_file(state.attachments_dir().join(&f.name)).map_err(|e| format!("{}: {e}", f.name))?;
    }
    Ok(r)
}

const MAX_IMAGE: u64 = 25 * 1024 * 1024;

/// Download one web image the user asked for and store it as an attachment.
#[tauri::command]
pub async fn fetch_image(state: State<'_, AppState>, url: String) -> Result<String, String> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("only web images can be downloaded".into());
    }
    let (bytes, ext) = tauri::async_runtime::spawn_blocking(move || -> Result<(Vec<u8>, &'static str), String> {
        let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).build().into();
        let mut res = agent.get(&url).call().map_err(|e| format!("download failed: {e}"))?;
        let mime = res.body().mime_type().unwrap_or("").to_ascii_lowercase();
        let ext = match mime.as_str() {
            "image/png" => "png",
            "image/jpeg" | "image/jpg" => "jpg",
            "image/gif" => "gif",
            "image/webp" => "webp",
            "image/bmp" => "bmp",
            "image/avif" => "avif",
            _ => return Err(format!("not a supported image ({})", if mime.is_empty() { "unknown type" } else { &mime })),
        };
        let bytes = res.body_mut().with_config().limit(MAX_IMAGE).read_to_vec().map_err(|e| format!("download failed: {e}"))?;
        Ok((bytes, ext))
    })
    .await
    .map_err(|e| e.to_string())??;
    store(&state, &bytes, ext).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_attachment_references() {
        let h = "c".repeat(64);
        let mut s = HashSet::new();
        collect_refs(&format!(r#"{{"src":"att:{h}.png"}} and ![x](att:{h}.pdf). att:nothing att:{}.png"#, "z".repeat(64)), &mut s);
        assert!(s.contains(&format!("{h}.png")));
        assert!(s.contains(&format!("{h}.pdf")));
        assert_eq!(s.len(), 2);
    }

    #[test]
    fn export_paths_stay_inside_root() {
        assert!(safe_rel("../evil.md").is_none());
        assert!(safe_rel("Library//x.md").is_none());
        assert_eq!(safe_rel("Library/Meal: ideas.md").unwrap(), PathBuf::from("Library").join("Meal  ideas.md"));
    }

    #[test]
    fn stamps_are_sanitised() {
        assert_eq!(clean_stamp("20261126-2234../x"), "20261126-2234");
    }
}
