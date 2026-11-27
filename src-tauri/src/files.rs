//! Working with ordinary files outside the library: saving copies of notes,
//! opening text files, and importing the Notepad++ session.

use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::attachments::{is_image_name, is_valid_name, mime_for};
use crate::fsutil::{atomic_write, decode_text, safe_file_name};
use crate::AppState;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPayload {
    pub suggested_name: String,
    pub default_ext: String,
    pub txt: String,
    pub md: String,
    pub html: String,
    /// Attachment file names referenced as `att:<name>` in md/html.
    pub attachments: Vec<String>,
}

/// Ask where to save, then write a standalone copy in the chosen format.
/// The note itself is unchanged and stays in Scratch.
#[tauri::command]
pub async fn export_note(app: AppHandle, state: State<'_, AppState>, payload: ExportPayload) -> Result<Option<String>, String> {
    let name = safe_file_name(&payload.suggested_name);
    let mut kinds = vec![("Text file", "txt"), ("Markdown", "md"), ("Web page", "html")];
    if let Some(i) = kinds.iter().position(|(_, e)| *e == payload.default_ext) {
        let k = kinds.remove(i);
        kinds.insert(0, k);
    }
    let mut dialog = app
        .dialog()
        .file()
        .set_title("Save a copy")
        .set_file_name(format!("{name}.{}", kinds[0].1));
    for (label, ext) in &kinds {
        dialog = dialog.add_filter(*label, &[*ext]);
    }
    let Some(chosen) = dialog.blocking_save_file() else { return Ok(None) };
    let path = chosen.into_path().map_err(|e| e.to_string())?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("txt").to_ascii_lowercase();
    let attachments: Vec<&String> = payload.attachments.iter().filter(|a| is_valid_name(a)).collect();
    let att_dir = state.attachments_dir();

    let bytes = match ext.as_str() {
        "md" | "markdown" => {
            let mut md = payload.md;
            let used: Vec<&&String> = attachments.iter().filter(|a| md.contains(&format!("att:{a}"))).collect();
            if !used.is_empty() {
                let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("note");
                let folder = format!("{stem}_files");
                let folder_path = path.with_file_name(&folder);
                std::fs::create_dir_all(&folder_path).map_err(|e| e.to_string())?;
                let url_folder = folder.replace(' ', "%20");
                for a in used {
                    std::fs::copy(att_dir.join(a.as_str()), folder_path.join(a.as_str()))
                        .map_err(|e| format!("copy image {a}: {e}"))?;
                    md = md.replace(&format!("att:{a}"), &format!("{url_folder}/{a}"));
                }
            }
            md.into_bytes()
        }
        "html" | "htm" => {
            let mut html = payload.html;
            for a in attachments.iter().filter(|a| is_image_name(a)) {
                let token = format!("att:{a}");
                if html.contains(&token) {
                    let data = std::fs::read(att_dir.join(a.as_str())).map_err(|e| format!("read image {a}: {e}"))?;
                    let b64 = base64::engine::general_purpose::STANDARD.encode(data);
                    html = html.replace(&token, &format!("data:{};base64,{b64}", mime_for(a)));
                }
            }
            html.into_bytes()
        }
        _ => payload.txt.replace('\n', "\r\n").into_bytes(),
    };
    atomic_write(&path, &bytes).map_err(|e| format!("could not write file: {e}"))?;
    Ok(Some(path.display().to_string()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFile {
    pub name: String,
    pub ext: String,
    pub text: String,
}

const MAX_OPEN_BYTES: u64 = 20 * 1024 * 1024;

fn read_text_file(path: &Path) -> Result<OpenedFile, String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_OPEN_BYTES {
        return Err(format!("{} is larger than 20 MB", path.display()));
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    Ok(OpenedFile {
        name: path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
        ext: path.extension().map(|s| s.to_string_lossy().to_ascii_lowercase()).unwrap_or_default(),
        text: decode_text(&bytes),
    })
}

/// Pick text files and return their contents. Nothing is linked: the notes are copies.
#[tauri::command]
pub async fn open_text_files(app: AppHandle) -> Result<Vec<OpenedFile>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title("Open files as notes")
        .add_filter("Text & Markdown", &["txt", "md", "markdown", "log", "json", "csv"])
        .add_filter("All files", &["*"])
        .blocking_pick_files();
    let Some(files) = picked else { return Ok(vec![]) };
    files
        .into_iter()
        .map(|f| f.into_path().map_err(|e| e.to_string()).and_then(|p| read_text_file(&p)))
        .collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NppTab {
    pub title: String,
    pub ext: String,
    pub text: String,
    pub source: String,
    /// True when the content came from Notepad++'s backup of unsaved changes.
    pub unsaved: bool,
}

fn npp_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|p| PathBuf::from(p).join("Notepad++"))
}

/// Read the tabs of the current Notepad++ session, in tab order. Read-only:
/// Notepad++'s files are never modified.
#[tauri::command]
pub async fn scan_notepadpp() -> Result<Option<Vec<NppTab>>, String> {
    let Some(dir) = npp_dir() else { return Ok(None) };
    let session = dir.join("session.xml");
    let Ok(raw) = std::fs::read(&session) else { return Ok(None) };
    let xml = decode_text(&raw);
    let doc = roxmltree::Document::parse(&xml).map_err(|e| format!("session.xml: {e}"))?;
    let mut tabs = Vec::new();
    for view in doc.descendants().filter(|n| n.has_tag_name("mainView") || n.has_tag_name("subView")) {
        for file in view.children().filter(|n| n.has_tag_name("File")) {
            let Some(filename) = file.attribute("filename").filter(|s| !s.is_empty()) else { continue };
            let backup = file.attribute("backupFilePath").filter(|s| !s.is_empty()).map(PathBuf::from);
            let (bytes, unsaved, source) = match backup.as_ref().and_then(|b| std::fs::read(b).ok().map(|d| (d, b))) {
                Some((data, b)) => (data, true, b.display().to_string()),
                None => match std::fs::read(filename) {
                    Ok(data) => (data, false, filename.to_string()),
                    Err(_) => continue, // file no longer exists
                },
            };
            let p = Path::new(filename);
            let has_dir = p.parent().is_some_and(|d| !d.as_os_str().is_empty());
            let title = if has_dir || p.extension().is_some() {
                p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| filename.into())
            } else {
                filename.to_string() // unsaved tab name such as "new 1" or "Meal ideas"
            };
            tabs.push(NppTab {
                title,
                ext: p.extension().map(|s| s.to_string_lossy().to_ascii_lowercase()).unwrap_or_default(),
                text: decode_text(&bytes),
                source,
                unsaved,
            });
        }
    }
    Ok(Some(tabs))
}

#[tauri::command]
pub fn load_settings(state: State<'_, AppState>) -> Option<String> {
    std::fs::read_to_string(state.data_dir.join("settings.json")).ok()
}

#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, json: String) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("invalid settings: {e}"))?;
    atomic_write(&state.data_dir.join("settings.json"), json.as_bytes()).map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataInfo {
    pub data_dir: String,
    pub library_dir: String,
}

#[tauri::command]
pub fn data_info(state: State<'_, AppState>) -> DataInfo {
    DataInfo {
        data_dir: state.data_dir.display().to_string(),
        library_dir: state.library_dir.display().to_string(),
    }
}

/// Show the data folder in Explorer.
#[tauri::command]
pub fn open_data_dir(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(state.data_dir.display().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}
