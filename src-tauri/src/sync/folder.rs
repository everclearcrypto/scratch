//! Sync through an ordinary folder — e.g. one that Proton Drive, OneDrive or
//! a NAS keeps in step between PCs. Layout:
//!   <chosen folder>/Scratch Sync/<library id>/devices/<device id>.json.gz
//!   <chosen folder>/Scratch Sync/<library id>/attachments/<sha256>.<ext>
//! Files are written to a temp name and renamed, so a syncing client never
//! picks up a half-written file.

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

use super::provider::{Provider, RemoteDevice};
use crate::attachments::is_valid_name;
use crate::fsutil::atomic_write;

pub struct Folder {
    root: PathBuf,
}

impl Folder {
    pub fn new(chosen: &str, library_id: &str) -> Result<Self, String> {
        let base = PathBuf::from(chosen);
        if !base.is_dir() {
            return Err(format!("The sync folder {chosen} isn't available (is the drive connected?)"));
        }
        let root = base.join("Scratch Sync").join(library_id);
        std::fs::create_dir_all(root.join("devices")).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(root.join("attachments")).map_err(|e| e.to_string())?;
        Ok(Folder { root })
    }
}

fn valid_device_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

impl Provider for Folder {
    fn list_devices(&self) -> Result<Vec<RemoteDevice>, String> {
        let mut out = Vec::new();
        for e in std::fs::read_dir(self.root.join("devices")).map_err(|e| e.to_string())?.filter_map(|e| e.ok()) {
            let name = e.file_name().to_string_lossy().into_owned();
            let Some(id) = name.strip_suffix(".json.gz") else { continue };
            if !valid_device_id(id) {
                continue;
            }
            let meta = e.metadata().map_err(|e| e.to_string())?;
            let mtime = meta.modified().ok().and_then(|m| m.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0);
            out.push(RemoteDevice { id: id.to_string(), tag: format!("{mtime}-{}", meta.len()), handle: String::new() });
        }
        Ok(out)
    }

    fn download_device(&self, d: &RemoteDevice) -> Result<Vec<u8>, String> {
        std::fs::read(self.root.join("devices").join(format!("{}.json.gz", d.id))).map_err(|e| e.to_string())
    }

    fn upload_device(&self, device_id: &str, _name: &str, bytes: &[u8]) -> Result<(), String> {
        if !valid_device_id(device_id) {
            return Err("bad device id".into());
        }
        atomic_write(&self.root.join("devices").join(format!("{device_id}.json.gz")), bytes).map_err(|e| e.to_string())
    }

    fn list_attachments(&self) -> Result<HashSet<String>, String> {
        Ok(std::fs::read_dir(self.root.join("attachments"))
            .map_err(|e| e.to_string())?
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| is_valid_name(n))
            .collect())
    }

    fn download_attachment(&self, name: &str) -> Result<Vec<u8>, String> {
        if !is_valid_name(name) {
            return Err("bad attachment name".into());
        }
        std::fs::read(self.root.join("attachments").join(name)).map_err(|e| e.to_string())
    }

    fn upload_attachment(&self, name: &str, bytes: &[u8]) -> Result<(), String> {
        if !is_valid_name(name) {
            return Err("bad attachment name".into());
        }
        let path = self.root.join("attachments").join(name);
        if path.exists() {
            return Ok(());
        }
        atomic_write(&path, bytes).map_err(|e| e.to_string())
    }

    fn describe(&self) -> String {
        format!("Folder {}", self.root.display())
    }
}
