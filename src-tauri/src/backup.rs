//! Library backups: one zip holding a consistent database snapshot (notes,
//! tags, versions), every attachment, the settings file, and a manifest with a
//! SHA-256 checksum per entry so damaged backups are detected.
//!
//! Layout (format "scratch-backup", version 1):
//!   manifest.json
//!   notes.db
//!   attachments/<sha256>.<ext>
//!   settings.json            (optional)

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::attachments::is_valid_name;
use crate::db;

pub const FORMAT: &str = "scratch-backup";
pub const FORMAT_VERSION: u32 = 1;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub format: String,
    pub format_version: u32,
    pub schema_version: i64,
    pub app_version: String,
    pub created_at: i64,
    pub library: String,
    /// "manual", "auto" or "before-restore".
    pub kind: String,
    pub notes: i64,
    pub revisions: i64,
    pub attachments: usize,
    /// Entry path → lowercase hex SHA-256.
    pub files: BTreeMap<String, String>,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn err<E: std::fmt::Display>(ctx: &str) -> impl FnOnce(E) -> String + '_ {
    move |e| format!("{ctx}: {e}")
}

/// Stream a file into the zip, returning its checksum.
fn add_file<W: Write + std::io::Seek>(zip: &mut ZipWriter<W>, name: &str, path: &Path, store_only: bool) -> Result<String, String> {
    let method = if store_only { CompressionMethod::Stored } else { CompressionMethod::Deflated };
    zip.start_file(name, SimpleFileOptions::default().compression_method(method).large_file(true))
        .map_err(err("zip"))?;
    let mut f = File::open(path).map_err(err("read"))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = f.read(&mut buf).map_err(err("read"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        zip.write_all(&buf[..n]).map_err(err("zip write"))?;
    }
    Ok(hex(&hasher.finalize()))
}

/// Consistent copy of the live database (includes anything still in the WAL).
/// Done under the database lock; packaging afterwards is not.
pub fn snapshot(conn: &Connection, dest: &Path) -> Result<(i64, i64), String> {
    let _ = fs::remove_file(dest);
    conn.execute("VACUUM INTO ?1", [dest.to_string_lossy()]).map_err(err("snapshot"))?;
    let notes: i64 = conn.query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0)).map_err(err("count"))?;
    let revisions: i64 = conn.query_row("SELECT COUNT(*) FROM revisions", [], |r| r.get(0)).map_err(err("count"))?;
    Ok((notes, revisions))
}

pub fn snapshot_path(dest: &Path) -> PathBuf {
    dest.with_extension("snapshot.db")
}

pub struct CreateArgs<'a> {
    /// From `snapshot()`; deleted when done.
    pub snapshot: &'a Path,
    pub notes: i64,
    pub revisions: i64,
    pub library_dir: &'a Path,
    pub settings_file: &'a Path,
    pub dest: &'a Path,
    pub kind: &'a str,
    pub app_version: &'a str,
    pub now: i64,
}

/// Write a backup to `dest` (atomically: temp file, then rename) and verify it.
pub fn create(a: CreateArgs<'_>) -> Result<Manifest, String> {
    let dir = a.dest.parent().ok_or("invalid backup path")?;
    fs::create_dir_all(dir).map_err(err("create backup folder"))?;
    let snapshot = a.snapshot;
    let partial = a.dest.with_extension("zip.partial");
    let (notes, revisions) = (a.notes, a.revisions);

    let result = (|| -> Result<Manifest, String> {
        let mut zip = ZipWriter::new(BufWriter::new(File::create(&partial).map_err(err("create backup"))?));
        let mut files = BTreeMap::new();
        files.insert("notes.db".to_string(), add_file(&mut zip, "notes.db", snapshot, false)?);

        let att_dir = a.library_dir.join("attachments");
        let mut attachments = 0;
        if let Ok(entries) = fs::read_dir(&att_dir) {
            let mut names: Vec<String> = entries
                .filter_map(|e| e.ok())
                .map(|e| e.file_name().to_string_lossy().into_owned())
                .filter(|n| is_valid_name(n))
                .collect();
            names.sort();
            for name in names {
                let entry = format!("attachments/{name}");
                // Images and archives are already compressed.
                let stored = name.ends_with(".png") || name.ends_with(".jpg") || name.ends_with(".jpeg") || name.ends_with(".zip") || name.ends_with(".webp");
                let sum = add_file(&mut zip, &entry, &att_dir.join(&name), stored)?;
                files.insert(entry, sum);
                attachments += 1;
            }
        }
        if a.settings_file.exists() {
            files.insert("settings.json".to_string(), add_file(&mut zip, "settings.json", a.settings_file, false)?);
        }

        let manifest = Manifest {
            format: FORMAT.into(),
            format_version: FORMAT_VERSION,
            schema_version: db::SCHEMA_VERSION,
            app_version: a.app_version.into(),
            created_at: a.now,
            library: a.library_dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            kind: a.kind.into(),
            notes,
            revisions,
            attachments,
            files,
        };
        zip.start_file("manifest.json", SimpleFileOptions::default()).map_err(err("zip"))?;
        zip.write_all(serde_json::to_string_pretty(&manifest).map_err(err("manifest"))?.as_bytes())
            .map_err(err("zip write"))?;
        let mut out = zip.finish().map_err(err("finish zip"))?;
        out.flush().map_err(err("flush"))?;
        out.get_ref().sync_all().map_err(err("sync"))?;
        drop(out);
        fs::rename(&partial, a.dest).map_err(err("finalise backup"))?;
        verify(a.dest)?;
        Ok(manifest)
    })();

    let _ = fs::remove_file(snapshot);
    if result.is_err() {
        let _ = fs::remove_file(&partial);
    }
    result
}

/// Read the manifest and check every entry's checksum.
pub fn verify(path: &Path) -> Result<Manifest, String> {
    let mut zip = ZipArchive::new(File::open(path).map_err(err("open backup"))?).map_err(|_| "This file isn't a Scratch backup (not a valid zip).".to_string())?;
    let manifest: Manifest = {
        let mut m = zip.by_name("manifest.json").map_err(|_| "This file isn't a Scratch backup (no manifest).".to_string())?;
        let mut s = String::new();
        m.read_to_string(&mut s).map_err(err("read manifest"))?;
        serde_json::from_str(&s).map_err(err("manifest"))?
    };
    if manifest.format != FORMAT {
        return Err("This file isn't a Scratch backup.".into());
    }
    if manifest.format_version > FORMAT_VERSION {
        return Err("This backup was made by a newer version of Scratch.".into());
    }
    for (name, expected) in &manifest.files {
        let mut entry = zip.by_name(name).map_err(|_| format!("Backup is incomplete: {name} is missing."))?;
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 256 * 1024];
        loop {
            let n = entry.read(&mut buf).map_err(|e| format!("Backup is damaged ({name}): {e}"))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        if &hex(&hasher.finalize()) != expected {
            return Err(format!("Backup is damaged: {name} doesn't match its checksum."));
        }
    }
    if !manifest.files.contains_key("notes.db") {
        return Err("Backup is incomplete: no notes database.".into());
    }
    Ok(manifest)
}

/// Extract a verified backup's library (database + attachments) into `dest_dir`.
/// Only expected entry names are written, so a crafted zip can't escape the folder.
pub fn extract_library(path: &Path, dest_dir: &Path) -> Result<Manifest, String> {
    let manifest = verify(path)?;
    if manifest.schema_version > db::SCHEMA_VERSION {
        return Err("This backup was made by a newer version of Scratch. Update Scratch to restore it.".into());
    }
    fs::create_dir_all(dest_dir.join("attachments")).map_err(err("create folder"))?;
    let mut zip = ZipArchive::new(File::open(path).map_err(err("open backup"))?).map_err(err("open backup"))?;
    for name in manifest.files.keys() {
        let target: PathBuf = if name == "notes.db" {
            dest_dir.join("notes.db")
        } else if let Some(file) = name.strip_prefix("attachments/") {
            if !is_valid_name(file) {
                continue;
            }
            dest_dir.join("attachments").join(file)
        } else {
            continue; // settings.json and anything else stays in the zip
        };
        let mut entry = zip.by_name(name).map_err(err("read backup"))?;
        let mut out = File::create(&target).map_err(err("write"))?;
        std::io::copy(&mut entry, &mut out).map_err(err("write"))?;
        out.sync_all().map_err(err("sync"))?;
    }
    // Opening runs migrations if the backup is from an older version.
    let conn = db::open(&dest_dir.join("notes.db"))?;
    drop(conn);
    Ok(manifest)
}

/// Delete the oldest automatic backups beyond `keep`. Manual ones are never touched.
pub fn prune_auto(dir: &Path, keep: usize) -> Result<usize, String> {
    let mut autos: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(err("read backups"))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("scratch-auto-") && n.ends_with(".zip")))
        .collect();
    autos.sort(); // names embed a sortable timestamp
    let excess = autos.len().saturating_sub(keep.max(1));
    for p in autos.iter().take(excess) {
        fs::remove_file(p).map_err(err("remove old backup"))?;
    }
    Ok(excess)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("scratch-bk-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    fn library(root: &Path) -> (PathBuf, Connection) {
        let lib = root.join("lib");
        fs::create_dir_all(lib.join("attachments")).unwrap();
        let mut conn = db::open(&lib.join("notes.db")).unwrap();
        let n = db::NoteSave {
            id: "n1".into(),
            title: Some("Kept".into()),
            untitled_number: 1,
            format: "plain".into(),
            content: Some("backup me".into()),
            plain_text: "backup me".into(),
            status: "library".into(),
            pinned: false,
            color: None,
            created_at: 1,
            updated_at: 1,
            opened_at: 1,
            trashed_at: None,
            prev_status: None,
            has_images: false,
            tags: vec!["T".into()],
            search_title: "Kept".into(),
            syntax: None,
            line_numbers: None,
            group_id: None,
            base_hlc: None,
        };
        db::save_notes(&mut conn, &[n], 1).unwrap();
        fs::write(lib.join("attachments").join(format!("{}.png", "b".repeat(64))), b"img").unwrap();
        (lib, conn)
    }

    #[test]
    fn create_verify_extract_round_trip() {
        let root = temp("rt");
        let (lib, conn) = library(&root);
        let dest = root.join("out").join("scratch-manual-1.zip");
        let snap = snapshot_path(&dest);
        fs::create_dir_all(dest.parent().unwrap()).unwrap();
        let (notes, revisions) = snapshot(&conn, &snap).unwrap();
        let m = create(CreateArgs {
            snapshot: &snap,
            notes,
            revisions,
            library_dir: &lib,
            settings_file: &root.join("nope.json"),
            dest: &dest,
            kind: "manual",
            app_version: "test",
            now: 5,
        })
        .unwrap();
        assert_eq!((m.notes, m.attachments), (1, 1));
        verify(&dest).unwrap();

        let restored = root.join("restored");
        extract_library(&dest, &restored).unwrap();
        let c2 = db::open(&restored.join("notes.db")).unwrap();
        assert_eq!(db::load_contents(&c2, &["n1".into()]).unwrap()["n1"], "backup me");
        assert_eq!(db::load_index(&c2).unwrap()[0].tags, vec!["T"]);
        assert!(restored.join("attachments").join(format!("{}.png", "b".repeat(64))).exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn detects_damage_and_non_backups() {
        let root = temp("dmg");
        let (lib, conn) = library(&root);
        let dest = root.join("b.zip");
        let snap = snapshot_path(&dest);
        let (notes, revisions) = snapshot(&conn, &snap).unwrap();
        create(CreateArgs { snapshot: &snap, notes, revisions, library_dir: &lib, settings_file: &root.join("x"), dest: &dest, kind: "manual", app_version: "t", now: 1 }).unwrap();
        // Flip bytes in the middle of the file: either the zip or a checksum must fail.
        let mut bytes = fs::read(&dest).unwrap();
        let mid = bytes.len() / 3;
        for b in &mut bytes[mid..mid + 64] {
            *b ^= 0xff;
        }
        let damaged = root.join("damaged.zip");
        fs::write(&damaged, &bytes).unwrap();
        assert!(verify(&damaged).is_err());
        fs::write(root.join("text.zip"), b"hello").unwrap();
        assert!(verify(&root.join("text.zip")).is_err());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn prune_keeps_newest_autos_and_all_manual() {
        let root = temp("prune");
        for n in ["scratch-auto-20260101-000000.zip", "scratch-auto-20260102-000000.zip", "scratch-auto-20260103-000000.zip", "scratch-manual-20250101-000000.zip"] {
            fs::write(root.join(n), b"x").unwrap();
        }
        assert_eq!(prune_auto(&root, 2).unwrap(), 1);
        assert!(!root.join("scratch-auto-20260101-000000.zip").exists());
        assert!(root.join("scratch-auto-20260103-000000.zip").exists());
        assert!(root.join("scratch-manual-20250101-000000.zip").exists());
        let _ = fs::remove_dir_all(&root);
    }
}
