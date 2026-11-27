//! Web clipper bridge (browser-extension/).
//!
//! Browsers talk to installed apps through "native messaging": the browser starts
//! a program named in a small JSON manifest (found via the registry) and
//! exchanges length-prefixed JSON over stdin/stdout. That program is scratch.exe
//! itself, started with the extension's origin as its argument (see
//! `host_requested`). In that mode it opens no window: it writes each clip into
//! `<data>/clips/` (atomically), makes sure Scratch is running (quietly, in the
//! tray), answers, and exits.
//!
//! The running app polls that folder; the UI turns each clip into a note tab and
//! only then asks for the file to be removed, so a clip is never lost and never
//! imported twice (the note id comes from the clip file name).

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

use crate::AppState;

pub const HOST_NAME: &str = "app.scratchpad.clipper";
/// Fixed by the public key in browser-extension/key.json (Chromium browsers).
pub const CHROMIUM_ID: &str = "jkknammnfeofbbendodfpmaphgckhnde";
/// browser_specific_settings.gecko.id in the Firefox build.
pub const FIREFOX_ID: &str = "clipper@scratch.app";
/// A clip with a few full-size images fits easily; anything bigger is refused.
const MAX_MESSAGE: usize = 64 * 1024 * 1024;

/// Started by a browser? Chromium passes `chrome-extension://<id>/`; Firefox
/// passes the manifest path and the extension id.
pub fn host_requested() -> bool {
    std::env::args().skip(1).any(|a| a.starts_with("chrome-extension://") || a == FIREFOX_ID)
}

/// Same data folder the app uses (SCRATCH_DATA_DIR for tests).
fn data_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("SCRATCH_DATA_DIR") {
        return Some(PathBuf::from(d));
    }
    std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("app.scratchpad.desktop"))
}

pub fn queue_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("clips")
}

// ---------- host mode ----------

fn read_message(r: &mut impl Read) -> std::io::Result<Option<Vec<u8>>> {
    let mut len = [0u8; 4];
    match r.read_exact(&mut len) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let n = u32::from_le_bytes(len) as usize;
    if n > MAX_MESSAGE {
        return Err(std::io::Error::other("clip too large"));
    }
    let mut buf = vec![0u8; n];
    r.read_exact(&mut buf)?;
    Ok(Some(buf))
}

fn write_message(w: &mut impl Write, v: &Value) -> std::io::Result<()> {
    let bytes = serde_json::to_vec(v)?;
    w.write_all(&(bytes.len() as u32).to_le_bytes())?;
    w.write_all(&bytes)?;
    w.flush()
}

/// Check a clip's shape before it is queued. The UI checks again before using it.
pub fn validate(clip: &Value) -> Result<(), String> {
    let kind = clip["kind"].as_str().unwrap_or("");
    if !matches!(kind, "selection" | "image" | "link") {
        return Err("unknown clip kind".into());
    }
    let url = clip["url"].as_str().unwrap_or("");
    if !(url.starts_with("http://") || url.starts_with("https://") || url.starts_with("file://")) {
        return Err("clips need the page address".into());
    }
    if let Some(imgs) = clip.get("images") {
        if !imgs.is_array() {
            return Err("bad images".into());
        }
    }
    Ok(())
}

/// Write a clip into the queue. Returns the file name (its id).
pub fn enqueue(data_dir: &Path, clip: &Value) -> Result<String, String> {
    validate(clip)?;
    let dir = queue_dir(data_dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut rnd = [0u8; 6];
    getrandom::fill(&mut rnd).map_err(|e| e.to_string())?;
    let name = format!("{}-{}.json", crate::now_ms(), rnd.iter().map(|b| format!("{b:02x}")).collect::<String>());
    let bytes = serde_json::to_vec(clip).map_err(|e| e.to_string())?;
    crate::fsutil::atomic_write(&dir.join(&name), &bytes).map_err(|e| e.to_string())?;
    Ok(name)
}

fn handle(data_dir: &Path, msg: &Value) -> Value {
    match msg["type"].as_str() {
        Some("ping") => json!({"ok": true, "version": env!("CARGO_PKG_VERSION")}),
        Some("clip") => match enqueue(data_dir, &msg["clip"]) {
            Ok(_) => {
                let started = ensure_running(data_dir);
                json!({"ok": true, "started": started})
            }
            Err(e) => json!({"ok": false, "error": e}),
        },
        _ => json!({"ok": false, "error": "unknown request"}),
    }
}

/// The native-messaging loop. Returns the process exit code.
pub fn run_host() -> i32 {
    let Some(dir) = data_dir() else { return 1 };
    let mut stdin = std::io::stdin().lock();
    let mut stdout = std::io::stdout().lock();
    loop {
        let reply = match read_message(&mut stdin) {
            Ok(Some(bytes)) => match serde_json::from_slice::<Value>(&bytes) {
                Ok(msg) => handle(&dir, &msg),
                Err(_) => json!({"ok": false, "error": "not JSON"}),
            },
            Ok(None) => return 0, // the browser closed the connection
            Err(e) => json!({"ok": false, "error": e.to_string()}),
        };
        if write_message(&mut stdout, &reply).is_err() {
            return 1;
        }
    }
}

// ---------- is Scratch running? ----------

/// Held open (unshared) by the running app for its data folder.
fn lock_path(data_dir: &Path) -> PathBuf {
    data_dir.join("scratch.lock")
}

#[cfg(windows)]
fn open_exclusive(path: &Path) -> std::io::Result<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).share_mode(0).open(path)
}

/// Called by the app at start; keep the returned handle for the app's lifetime.
#[cfg(windows)]
pub fn hold_lock(data_dir: &Path) -> Option<std::fs::File> {
    open_exclusive(&lock_path(data_dir)).ok()
}

#[cfg(windows)]
fn app_running(data_dir: &Path) -> bool {
    const ERROR_SHARING_VIOLATION: i32 = 32;
    match open_exclusive(&lock_path(data_dir)) {
        Ok(_) => false,
        Err(e) => e.raw_os_error() == Some(ERROR_SHARING_VIOLATION),
    }
}

/// Start Scratch in the tray if it isn't running, so the clip shows up now.
/// Returns whether it was started.
#[cfg(windows)]
fn ensure_running(data_dir: &Path) -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
    if app_running(data_dir) {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else { return false };
    // Don't hand the browser's pipes to Scratch: it would hold them open after
    // this helper exits, and the browser would never see the conversation end.
    unsafe {
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetStdHandle(which: u32) -> *mut std::ffi::c_void;
            fn SetHandleInformation(handle: *mut std::ffi::c_void, mask: u32, flags: u32) -> i32;
        }
        const HANDLE_FLAG_INHERIT: u32 = 1;
        for which in [-10i32, -11, -12] {
            let h = GetStdHandle(which as u32);
            if !h.is_null() && h as isize != -1 {
                SetHandleInformation(h, HANDLE_FLAG_INHERIT, 0);
            }
        }
    }
    let spawn = |flags: u32| {
        Command::new(&exe)
            .args(["--hidden", "--from-clipper"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(flags)
            .spawn()
    };
    // Browsers may run hosts in a job that ends with them; step out of it if allowed.
    spawn(CREATE_BREAKAWAY_FROM_JOB).or_else(|_| spawn(0)).is_ok()
}

#[cfg(not(windows))]
pub fn hold_lock(_: &Path) -> Option<std::fs::File> {
    None
}
#[cfg(not(windows))]
fn ensure_running(_: &Path) -> bool {
    false
}

// ---------- registration ----------

/// Point Brave, Chrome, Edge, Chromium and Firefox at this scratch.exe. Manifests
/// live in `<data>/clipper/`; the registry keys are per-user (no admin).
#[cfg(windows)]
pub fn register(data_dir: &Path) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let dir = data_dir.join("clipper");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let base = json!({"name": HOST_NAME, "description": "Scratch web clipper", "path": exe, "type": "stdio"});
    let mut chromium = base.clone();
    chromium["allowed_origins"] = json!([format!("chrome-extension://{CHROMIUM_ID}/")]);
    let mut firefox = base;
    firefox["allowed_extensions"] = json!([FIREFOX_ID]);
    let chromium_path = dir.join("clipper-chromium.json");
    let firefox_path = dir.join("clipper-firefox.json");
    for (p, v) in [(&chromium_path, &chromium), (&firefox_path, &firefox)] {
        let bytes = serde_json::to_vec_pretty(v).map_err(|e| e.to_string())?;
        if std::fs::read(p).ok().as_deref() != Some(&bytes[..]) {
            crate::fsutil::atomic_write(p, &bytes).map_err(|e| e.to_string())?;
        }
    }
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let keys = [
        ("Software\\Google\\Chrome", &chromium_path),
        ("Software\\Microsoft\\Edge", &chromium_path),
        ("Software\\BraveSoftware\\Brave-Browser", &chromium_path),
        ("Software\\Chromium", &chromium_path),
        ("Software\\Mozilla", &firefox_path),
    ];
    for (browser, manifest) in keys {
        let (key, _) = hkcu
            .create_subkey(format!("{browser}\\NativeMessagingHosts\\{HOST_NAME}"))
            .map_err(|e| e.to_string())?;
        key.set_value("", &manifest.to_string_lossy().to_string()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn register(_: &Path) -> Result<(), String> {
    Ok(())
}

// ---------- app side ----------

/// Outcome of registering with the browsers at start (None: not attempted, e.g. dev or test run).
pub static REGISTERED: std::sync::OnceLock<Result<(), String>> = std::sync::OnceLock::new();

fn extension_dir(app: &AppHandle, which: &str) -> Result<PathBuf, String> {
    use tauri::Manager;
    let which = if which == "firefox" { "firefox" } else { "chromium" };
    let bundled = app.path().resource_dir().map_err(|e| e.to_string())?.join("browser-extension").join(which);
    if bundled.join("manifest.json").exists() {
        return Ok(bundled);
    }
    // Development: the copy built by build.rs.
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("browser-extension").join("dist").join(which);
    if dev.join("manifest.json").exists() {
        return Ok(dev.canonicalize().unwrap_or(dev));
    }
    Err("The web clipper files weren't found. Reinstall Scratch.".into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipperInfo {
    chromium_dir: Option<String>,
    firefox_dir: Option<String>,
    /// true: browsers can reach this Scratch; false + error: registering failed; null: dev/test run.
    registered: Option<bool>,
    error: Option<String>,
}

fn display_path(p: PathBuf) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").map(String::from).unwrap_or(s)
}

#[tauri::command]
pub fn clipper_info(app: AppHandle) -> ClipperInfo {
    let reg = REGISTERED.get();
    ClipperInfo {
        chromium_dir: extension_dir(&app, "chromium").ok().map(display_path),
        firefox_dir: extension_dir(&app, "firefox").ok().map(display_path),
        registered: reg.map(|r| r.is_ok()),
        error: reg.and_then(|r| r.clone().err()),
    }
}

/// Show the extension folder in Explorer (to pick it in "Load unpacked").
#[tauri::command]
pub fn open_clipper_folder(app: AppHandle, which: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = extension_dir(&app, &which)?;
    app.opener().open_path(display_path(dir), None::<&str>).map_err(|e| e.to_string())
}

/// Tell the UI whenever clips are waiting (checked every second; cheap).
pub fn start_watcher(app: AppHandle, data_dir: PathBuf) {
    std::thread::spawn(move || {
        let dir = queue_dir(&data_dir);
        loop {
            let waiting = std::fs::read_dir(&dir)
                .map(|it| it.flatten().any(|e| e.file_name().to_string_lossy().ends_with(".json")))
                .unwrap_or(false);
            if waiting {
                let _ = app.emit_to("main", "clips-pending", ());
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });
}

fn valid_id(id: &str) -> bool {
    id.len() <= 64 && id.ends_with(".json") && id.trim_end_matches(".json").chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

#[derive(Serialize)]
pub struct QueuedClip {
    id: String,
    clip: Value,
}

/// Waiting clips, oldest first. Unreadable files move to `clips/bad/` (kept, not deleted).
#[tauri::command]
pub fn take_clips(state: State<'_, AppState>) -> Result<Vec<QueuedClip>, String> {
    let dir = queue_dir(&state.data_dir);
    let mut names: Vec<String> = match std::fs::read_dir(&dir) {
        Ok(it) => it.flatten().map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| valid_id(n)).collect(),
        Err(_) => return Ok(vec![]),
    };
    names.sort();
    let mut out = Vec::new();
    for name in names {
        let path = dir.join(&name);
        let parsed = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
        match parsed.filter(|v| validate(v).is_ok()) {
            Some(clip) => out.push(QueuedClip { id: name, clip }),
            None => {
                let bad = dir.join("bad");
                let _ = std::fs::create_dir_all(&bad);
                let _ = std::fs::rename(&path, bad.join(&name));
            }
        }
    }
    Ok(out)
}

/// Remove clips the UI has saved as notes.
#[tauri::command]
pub fn ack_clips(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    let dir = queue_dir(&state.data_dir);
    for id in ids.iter().filter(|i| valid_id(i)) {
        let _ = std::fs::remove_file(dir.join(id));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_messages() {
        let mut buf = Vec::new();
        write_message(&mut buf, &json!({"type": "ping"})).unwrap();
        let mut r = &buf[..];
        let got = read_message(&mut r).unwrap().unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&got).unwrap()["type"], "ping");
        assert!(read_message(&mut r).unwrap().is_none(), "EOF ends the loop");
        let huge = ((MAX_MESSAGE + 1) as u32).to_le_bytes();
        assert!(read_message(&mut &huge[..]).is_err());
    }

    #[test]
    fn queues_valid_clips_only() {
        let dir = std::env::temp_dir().join(format!("scratch-clip-test-{}", crate::now_ms()));
        let clip = json!({"kind": "selection", "url": "https://example.com/a", "title": "A", "html": "<p>hi</p>"});
        let name = enqueue(&dir, &clip).unwrap();
        assert!(valid_id(&name));
        assert!(queue_dir(&dir).join(&name).exists());
        assert!(enqueue(&dir, &json!({"kind": "selection", "url": "javascript:alert(1)"})).is_err());
        assert!(enqueue(&dir, &json!({"kind": "nope", "url": "https://x"})).is_err());
        let reply = handle(&dir, &json!({"type": "ping"}));
        assert_eq!(reply["ok"], true);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_odd_ids() {
        assert!(valid_id("1732700000000-0a1b2c3d4e5f.json"));
        assert!(!valid_id("../notes.db"));
        assert!(!valid_id("x.json.exe"));
    }

    #[test]
    fn recognises_browser_launches() {
        // Only checks the matcher itself (args come from the test runner here).
        assert!(!host_requested());
    }
}
