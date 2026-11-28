//! Separate libraries (e.g. Personal and Work). Each is its own folder with
//! its own database, attachments, sync settings and backups — a real storage
//! boundary, not a tag. `libraries.json` lists them and remembers the active one.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::fsutil::atomic_write;
use crate::{db, AppState};

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LibraryInfo {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Registry {
    pub active: String,
    pub libraries: Vec<LibraryInfo>,
}

impl Default for Registry {
    fn default() -> Self {
        Registry { active: "personal".into(), libraries: vec![LibraryInfo { id: "personal".into(), name: "Personal".into(), color: None }] }
    }
}

fn registry_path(data_dir: &Path) -> PathBuf {
    data_dir.join("libraries.json")
}

pub fn load_registry(data_dir: &Path) -> Registry {
    let mut r: Registry = std::fs::read_to_string(registry_path(data_dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    if !r.libraries.iter().any(|l| l.id == "personal") {
        r.libraries.insert(0, LibraryInfo { id: "personal".into(), name: "Personal".into(), color: None });
    }
    if !r.libraries.iter().any(|l| l.id == r.active) {
        r.active = "personal".into();
    }
    r
}

fn save_registry(data_dir: &Path, r: &Registry) -> Result<(), String> {
    atomic_write(&registry_path(data_dir), serde_json::to_string_pretty(r).map_err(|e| e.to_string())?.as_bytes()).map_err(|e| e.to_string())
}

pub fn library_dir(data_dir: &Path, id: &str) -> PathBuf {
    data_dir.join("libraries").join(id)
}

/// Lowercase letters, digits and dashes only (it becomes a folder name).
fn slug(name: &str) -> String {
    let s: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|p| !p.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    let s: String = s.chars().take(24).collect();
    if s.is_empty() { "library".into() } else { s }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryList {
    pub active: String,
    pub libraries: Vec<LibraryInfo>,
}

#[tauri::command]
pub fn list_libraries(state: State<'_, AppState>) -> LibraryList {
    let r = load_registry(&state.data_dir);
    LibraryList { active: state.lib_id(), libraries: r.libraries }
}

#[tauri::command]
pub fn create_library(state: State<'_, AppState>, name: String) -> Result<LibraryInfo, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Give the library a name".into());
    }
    let mut r = load_registry(&state.data_dir);
    let base = slug(name);
    let mut id = base.clone();
    let mut i = 2;
    while r.libraries.iter().any(|l| l.id == id) || library_dir(&state.data_dir, &id).exists() {
        id = format!("{base}-{i}");
        i += 1;
    }
    let dir = library_dir(&state.data_dir, &id);
    std::fs::create_dir_all(dir.join("attachments")).map_err(|e| e.to_string())?;
    drop(db::open(&dir.join("notes.db"))?);
    let info = LibraryInfo { id, name: name.to_string(), color: None };
    r.libraries.push(info.clone());
    save_registry(&state.data_dir, &r)?;
    Ok(info)
}

#[tauri::command]
pub fn rename_library(state: State<'_, AppState>, id: String, name: String) -> Result<(), String> {
    let mut r = load_registry(&state.data_dir);
    let lib = r.libraries.iter_mut().find(|l| l.id == id).ok_or("no such library")?;
    if !name.trim().is_empty() {
        lib.name = name.trim().to_string();
    }
    save_registry(&state.data_dir, &r)
}

/// Close the current library's database and open another. The UI reloads after.
#[tauri::command]
pub fn switch_library(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<(), String> {
    let _operation = state.library_operation.try_lock().map_err(|_| "Sync is in progress. Wait for it to finish before switching libraries.")?;
    if app.get_webview_window(crate::system::CAPTURE).is_some_and(|window| window.is_visible().unwrap_or(false)) {
        return Err("Save or close Quick Capture before switching libraries.".into());
    }
    let mut r = load_registry(&state.data_dir);
    if !r.libraries.iter().any(|l| l.id == id) {
        return Err("no such library".into());
    }
    let dir = library_dir(&state.data_dir, &id);
    std::fs::create_dir_all(dir.join("attachments")).map_err(|e| e.to_string())?;
    let conn = db::open(&dir.join("notes.db"))?;
    {
        let mut guard = state.db.lock().map_err(|_| "database lock poisoned")?;
        let mut library = state.library.write().map_err(|_| "library lock poisoned")?;
        r.active = id.clone();
        save_registry(&state.data_dir, &r)?;
        *guard = conn;
        *library = (id, dir);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugs_are_folder_safe() {
        assert_eq!(slug("Work"), "work");
        assert_eq!(slug("  FFXIV / Raids!! "), "ffxiv-raids");
        assert_eq!(slug("..\\.."), "library");
    }

    #[test]
    fn registry_always_has_personal() {
        let dir = std::env::temp_dir().join(format!("scratch-reg-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(registry_path(&dir), r#"{"active":"gone","libraries":[{"id":"work","name":"Work"}]}"#).unwrap();
        let r = load_registry(&dir);
        assert_eq!(r.active, "personal");
        assert!(r.libraries.iter().any(|l| l.id == "personal"));
        assert!(r.libraries.iter().any(|l| l.id == "work"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
