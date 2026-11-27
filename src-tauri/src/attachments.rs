//! Content-addressed attachment store: `<library>/attachments/<sha256>.<ext>`.
//! Identical files are stored once. Files are never modified after writing.
//! Served to the editor through the `att` URI scheme.

use std::borrow::Cow;

use sha2::{Digest, Sha256};
use tauri::http::{Request, Response};
use tauri::{Manager, Runtime, State, UriSchemeContext};

use crate::fsutil::atomic_write;
use crate::AppState;

const ALLOWED_EXT: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif"];

pub fn is_valid_name(name: &str) -> bool {
    let Some((stem, ext)) = name.split_once('.') else { return false };
    stem.len() == 64
        && stem.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        && ALLOWED_EXT.contains(&ext)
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

pub fn store(state: &AppState, bytes: &[u8], ext: &str) -> std::io::Result<String> {
    let ext = ext.trim_start_matches('.').to_ascii_lowercase();
    let ext = if ALLOWED_EXT.contains(&ext.as_str()) { ext } else { "png".into() };
    let hash: String = Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect();
    let name = format!("{hash}.{ext}");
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
        return Err("expected raw image bytes".into());
    };
    if bytes.is_empty() {
        return Err("empty image".into());
    }
    let ext = request.headers().get("x-ext").and_then(|v| v.to_str().ok()).unwrap_or("png");
    store(&state, bytes, ext).map_err(|e| format!("could not save image: {e}"))
}

pub fn protocol<R: Runtime>(ctx: UriSchemeContext<'_, R>, req: Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let name = req.uri().path().trim_start_matches('/');
    let not_found = || Response::builder().status(404).body(Cow::Borrowed(&[][..])).unwrap();
    if !is_valid_name(name) {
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
        let ok = format!("{}.png", "a".repeat(64));
        assert!(is_valid_name(&ok));
        assert!(!is_valid_name(&format!("{}.svg", "a".repeat(64))));
        assert!(!is_valid_name("../../secret.png"));
        assert!(!is_valid_name(&format!("{}.png", "A".repeat(64))));
    }
}
