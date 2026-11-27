//! Content-addressed attachment store: `<library>/attachments/<sha256>.<ext>`.
//! Identical files are stored once. Files are never modified after writing.
//! Images are served to the editor through the `att` URI scheme; other files
//! are only ever opened through `open_attachment` (with safety checks).

use std::borrow::Cow;
use std::path::PathBuf;

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager, Runtime, State, UriSchemeContext};
use tauri_plugin_dialog::DialogExt;

use crate::fsutil::{atomic_write, safe_file_name};
use crate::AppState;

const IMAGE_EXT: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif"];
/// Largest single attachment accepted.
const MAX_BYTES: u64 = 200 * 1024 * 1024;
/// Never launched from a note: anything that runs code when opened.
const BLOCKED_EXT: &[&str] = &[
    "exe", "com", "bat", "cmd", "msi", "msix", "msp", "scr", "pif", "cpl", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh",
    "hta", "lnk", "url", "reg", "jar", "appx", "appxbundle", "application", "gadget", "inf", "sys", "dll", "ocx", "msc", "scf",
    "sh", "py", "pyw",
];

fn split_name(name: &str) -> Option<(&str, &str)> {
    let (stem, ext) = name.split_once('.')?;
    let ok_stem = stem.len() == 64 && stem.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    let ok_ext = (1..=10).contains(&ext.len()) && ext.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    (ok_stem && ok_ext).then_some((stem, ext))
}

/// Any stored attachment name: `<64 hex>.<ext>`. Never contains path separators.
pub fn is_valid_name(name: &str) -> bool {
    split_name(name).is_some()
}

pub fn is_image_name(name: &str) -> bool {
    split_name(name).is_some_and(|(_, ext)| IMAGE_EXT.contains(&ext))
}

pub fn mime_for(name: &str) -> &'static str {
    match name.rsplit('.').next().unwrap_or("") {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

fn normalise_ext(ext: &str) -> String {
    let ext = ext.trim_start_matches('.').to_ascii_lowercase();
    if (1..=10).contains(&ext.len()) && ext.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()) {
        ext
    } else {
        "bin".into()
    }
}

pub fn store(state: &AppState, bytes: &[u8], ext: &str) -> std::io::Result<String> {
    let hash: String = Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect();
    let name = format!("{hash}.{}", normalise_ext(ext));
    let path = state.attachments_dir().join(&name);
    if !path.exists() {
        atomic_write(&path, bytes)?;
    }
    Ok(name)
}

/// Raw-bytes command: body is the file, `x-ext` header the extension.
#[tauri::command]
pub async fn save_attachment(request: tauri::ipc::Request<'_>, state: State<'_, AppState>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected raw file bytes".into());
    };
    if bytes.is_empty() {
        return Err("empty file".into());
    }
    if bytes.len() as u64 > MAX_BYTES {
        return Err("files over 200 MB can't be attached".into());
    }
    let ext = request.headers().get("x-ext").and_then(|v| v.to_str().ok()).unwrap_or("bin");
    store(&state, bytes, ext).map_err(|e| format!("could not save file: {e}"))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredFile {
    pub file: String,
    pub name: String,
    pub size: u64,
}

/// Pick files with the system dialog and store them as attachments.
#[tauri::command]
pub async fn pick_attachments(app: AppHandle, state: State<'_, AppState>) -> Result<Vec<StoredFile>, String> {
    let Some(picked) = app.dialog().file().set_title("Attach files").blocking_pick_files() else { return Ok(vec![]) };
    let mut out = Vec::new();
    for fp in picked {
        let path = fp.into_path().map_err(|e| e.to_string())?;
        let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
        if size > MAX_BYTES {
            return Err(format!("{} is over 200 MB", path.display()));
        }
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("bin");
        let file = store(&state, &bytes, ext).map_err(|e| e.to_string())?;
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| file.clone());
        out.push(StoredFile { file, name, size });
    }
    Ok(out)
}

fn display_copy(state: &AppState, file: &str, display_name: &str) -> Result<PathBuf, String> {
    if !is_valid_name(file) {
        return Err("invalid attachment".into());
    }
    let src = state.attachments_dir().join(file);
    if !src.exists() {
        return Err("This attachment's file is missing from the library.".into());
    }
    // Open a copy named like the original, so apps show a sensible title and
    // edits never touch the stored (content-addressed) file.
    let ext = file.rsplit('.').next().unwrap_or("bin");
    let mut name = safe_file_name(display_name);
    if !name.to_ascii_lowercase().ends_with(&format!(".{ext}")) {
        name = format!("{name}.{ext}");
    }
    let dir = std::env::temp_dir().join("scratch-open").join(&file[..12]);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let dest = dir.join(name);
    std::fs::copy(&src, &dest).map_err(|e| e.to_string())?;
    Ok(dest)
}

/// Open an attachment with its default app. Programs and scripts are refused.
#[tauri::command]
pub fn open_attachment(app: AppHandle, state: State<'_, AppState>, file: String, name: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let ext = file.rsplit('.').next().unwrap_or("");
    let shown_ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if BLOCKED_EXT.contains(&ext) || BLOCKED_EXT.contains(&shown_ext.as_str()) {
        return Err("For safety, Scratch doesn't open programs or scripts. Use “Save as…” and open it yourself if you trust it.".into());
    }
    let path = display_copy(&state, &file, &name)?;
    app.opener().open_path(path.display().to_string(), None::<&str>).map_err(|e| e.to_string())
}

/// Save a copy of an attachment wherever the user picks.
#[tauri::command]
pub async fn save_attachment_as(app: AppHandle, state: State<'_, AppState>, file: String, name: String) -> Result<Option<String>, String> {
    if !is_valid_name(&file) {
        return Err("invalid attachment".into());
    }
    let Some(chosen) = app.dialog().file().set_title("Save a copy").set_file_name(safe_file_name(&name)).blocking_save_file() else {
        return Ok(None);
    };
    let dest = chosen.into_path().map_err(|e| e.to_string())?;
    std::fs::copy(state.attachments_dir().join(&file), &dest).map_err(|e| e.to_string())?;
    Ok(Some(dest.display().to_string()))
}

pub fn protocol<R: Runtime>(ctx: UriSchemeContext<'_, R>, req: Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let name = req.uri().path().trim_start_matches('/');
    let not_found = || Response::builder().status(404).body(Cow::Borrowed(&[][..])).unwrap();
    // Only images are ever served into the web view.
    if !is_image_name(name) {
        return not_found();
    }
    let state = ctx.app_handle().state::<AppState>();
    match std::fs::read(state.attachments_dir().join(name)) {
        Ok(data) => Response::builder()
            .header("Content-Type", mime_for(name))
            .header("Cache-Control", "max-age=31536000, immutable")
            .body(Cow::Owned(data))
            .unwrap(),
        Err(_) => not_found(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_names() {
        let h = "a".repeat(64);
        assert!(is_image_name(&format!("{h}.png")));
        assert!(is_valid_name(&format!("{h}.pdf")));
        assert!(!is_image_name(&format!("{h}.pdf")));
        assert!(!is_image_name(&format!("{h}.svg")));
        assert!(!is_valid_name("../../secret.png"));
        assert!(!is_valid_name(&format!("{}.png", "A".repeat(64))));
        assert!(!is_valid_name(&format!("{h}.p/g")));
    }

    #[test]
    fn extensions_are_normalised() {
        assert_eq!(normalise_ext(".PDF"), "pdf");
        assert_eq!(normalise_ext("tar.gz"), "bin");
        assert_eq!(normalise_ext(""), "bin");
    }
}
