use std::collections::HashSet;

/// Another device's file as seen in the shared location.
#[derive(Debug, Clone)]
pub struct RemoteDevice {
    pub id: String,
    /// Changes whenever the file changes (mtime+size, or Drive's md5).
    pub tag: String,
    /// Provider-specific handle (Drive file id; unused for folders).
    pub handle: String,
}

/// Where device files and attachments are exchanged. Each device only ever
/// writes its own device file; attachments are immutable and content-named.
pub trait Provider {
    fn list_devices(&self) -> Result<Vec<RemoteDevice>, String>;
    fn download_device(&self, d: &RemoteDevice) -> Result<Vec<u8>, String>;
    fn upload_device(&self, device_id: &str, device_name: &str, bytes: &[u8]) -> Result<(), String>;
    fn list_attachments(&self) -> Result<HashSet<String>, String>;
    fn download_attachment(&self, name: &str) -> Result<Vec<u8>, String>;
    fn upload_attachment(&self, name: &str, bytes: &[u8]) -> Result<(), String>;
    /// Human description for the UI ("Folder D:\…", "Google Drive (you@…)").
    fn describe(&self) -> String;
}
