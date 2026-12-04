//! Sync between devices (Odin ↔ Bahamut).
//!
//! Every device writes ONE file — its full library state — to a shared place
//! (a folder, or Google Drive), and only ever reads the others'. No two devices
//! write the same file, and the SQLite database itself is never synced.
//!
//! Merging (see `merge`):
//! - title / status / tags / style: per-group last-writer-wins by hybrid clock.
//! - content: three-way using each device's `content_base` (the version last
//!   shared). Concurrent edits keep both: the newer stays, the other becomes a
//!   conflict copy with a deterministic id, so both devices converge.
//! - Before sync replaces local text, the old text is saved as a version.
//! - Permanent deletes travel as tombstones; a note edited here after it was
//!   deleted elsewhere is kept under a new id instead of being lost.

pub mod commands;
pub mod folder;
pub mod gdrive;
pub mod provider;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::{Read, Write};
use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::attachments::is_valid_name;
use crate::db::{self, GROUPS};
use crate::hlc;

pub const FORMAT: &str = "scratch-sync";
pub const VERSION: u32 = 1;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncNote {
    pub id: String,
    pub clocks: BTreeMap<String, String>,
    #[serde(default)]
    pub base: Option<String>,
    pub title: Option<String>,
    pub untitled_number: i64,
    pub format: String,
    pub content: String,
    pub plain_text: String,
    #[serde(default)]
    pub syntax: Option<String>,
    #[serde(default)]
    pub has_images: bool,
    pub status: String,
    #[serde(default)]
    pub prev_status: Option<String>,
    #[serde(default)]
    pub trashed_at: Option<i64>,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub color: Option<String>,
    /// Per-note line numbers (style group). Older versions leave it out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line_numbers: Option<bool>,
    /// Sidebar group (style group). Older versions leave it out.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub conflict_of: Option<String>,
    #[serde(default)]
    pub conflict_device: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncTombstone {
    pub id: String,
    pub deleted_at: i64,
    pub hlc: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncTag {
    pub name: String,
    pub color: Option<String>,
    pub hlc: String,
}

/// A sidebar group's name and colour. Newest wins; `deleted` travels too.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncGroup {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub deleted: bool,
    pub hlc: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFile {
    pub format: String,
    pub version: u32,
    pub device_id: String,
    pub device_name: String,
    pub library_id: String,
    pub schema_version: i64,
    pub generated_at: i64,
    pub notes: Vec<SyncNote>,
    pub tombstones: Vec<SyncTombstone>,
    pub tags: Vec<SyncTag>,
    #[serde(default)]
    pub groups: Vec<SyncGroup>,
    pub attachments: Vec<String>,
}

pub fn device_name(conn: &Connection) -> rusqlite::Result<String> {
    Ok(db::get_kv(conn, "device_name")?
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| std::env::var("COMPUTERNAME").unwrap_or_else(|_| "This PC".into())))
}

pub fn local_attachments(lib_dir: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(lib_dir.join("attachments"))
        .map(|it| it.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| is_valid_name(n)).collect())
        .unwrap_or_default();
    v.sort();
    v
}

/// Snapshot of this device's library for upload.
pub fn export(conn: &Connection, lib_dir: &Path, library_id: &str, now: i64) -> rusqlite::Result<DeviceFile> {
    let mut tags = db::tags_by_note(conn)?;
    let notes = conn
        .prepare(
            "SELECT id, clocks, content_base, title, untitled_number, format, content, plain_text, syntax, has_images,
                    status, prev_status, trashed_at, pinned, color, created_at, updated_at, conflict_of, conflict_device, line_numbers, group_id
             FROM notes ORDER BY id",
        )?
        .query_map([], |r| {
            Ok(SyncNote {
                id: r.get(0)?,
                clocks: serde_json::from_str(&r.get::<_, String>(1)?).unwrap_or_default(),
                base: r.get(2)?,
                title: r.get(3)?,
                untitled_number: r.get(4)?,
                format: r.get(5)?,
                content: r.get(6)?,
                plain_text: r.get(7)?,
                syntax: r.get(8)?,
                has_images: r.get::<_, i64>(9)? != 0,
                status: r.get(10)?,
                prev_status: r.get(11)?,
                trashed_at: r.get(12)?,
                pinned: r.get::<_, i64>(13)? != 0,
                color: r.get(14)?,
                tags: Vec::new(),
                created_at: r.get(15)?,
                updated_at: r.get(16)?,
                conflict_of: r.get(17)?,
                conflict_device: r.get(18)?,
                line_numbers: r.get(19)?,
                group_id: r.get(20)?,
            })
        })?
        .map(|r| {
            r.map(|mut n| {
                n.tags = tags.remove(&n.id).unwrap_or_default();
                n
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    let tombstones = conn
        .prepare("SELECT id, deleted_at, hlc FROM tombstones ORDER BY id")?
        .query_map([], |r| Ok(SyncTombstone { id: r.get(0)?, deleted_at: r.get(1)?, hlc: r.get(2)? }))?
        .collect::<Result<Vec<_>, _>>()?;
    let tag_rows = conn
        .prepare("SELECT name, color, hlc FROM tags WHERE hlc != '' ORDER BY name")?
        .query_map([], |r| Ok(SyncTag { name: r.get(0)?, color: r.get(1)?, hlc: r.get(2)? }))?
        .collect::<Result<Vec<_>, _>>()?;
    let groups = conn
        .prepare("SELECT id, name, color, deleted, hlc FROM note_groups WHERE hlc != '' ORDER BY id")?
        .query_map([], |r| Ok(SyncGroup { id: r.get(0)?, name: r.get(1)?, color: r.get(2)?, deleted: r.get::<_, i64>(3)? != 0, hlc: r.get(4)? }))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(DeviceFile {
        format: FORMAT.into(),
        version: VERSION,
        device_id: db::device_id(conn)?,
        device_name: device_name(conn)?,
        library_id: library_id.into(),
        schema_version: db::SCHEMA_VERSION,
        generated_at: now,
        notes,
        tombstones,
        tags: tag_rows,
        groups,
        attachments: local_attachments(lib_dir),
    })
}

/// Hash of the content that matters (not the timestamp), to skip no-op uploads.
pub fn fingerprint(f: &DeviceFile) -> String {
    let mut g = f.clone();
    g.generated_at = 0;
    g.device_name.clear();
    let bytes = serde_json::to_vec(&g).unwrap_or_default();
    Sha256::digest(&bytes).iter().take(16).map(|b| format!("{b:02x}")).collect()
}

pub fn encode(f: &DeviceFile) -> Result<Vec<u8>, String> {
    let json = serde_json::to_vec(f).map_err(|e| e.to_string())?;
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    gz.write_all(&json).map_err(|e| e.to_string())?;
    gz.finish().map_err(|e| e.to_string())
}

pub fn decode(bytes: &[u8]) -> Result<DeviceFile, String> {
    let mut s = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut s).map_err(|e| format!("unreadable sync file: {e}"))?;
    let f: DeviceFile = serde_json::from_str(&s).map_err(|e| format!("unreadable sync file: {e}"))?;
    if f.format != FORMAT {
        return Err("not a Scratch sync file".into());
    }
    if f.version > VERSION || f.schema_version > db::SCHEMA_VERSION {
        return Err(format!("“{}” runs a newer version of Scratch. Update this PC to sync with it.", f.device_name));
    }
    Ok(f)
}

/// After uploading: everything we published is now the shared starting point.
pub fn mark_published(conn: &mut Connection, f: &DeviceFile) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for n in &f.notes {
        if let Some(h) = n.clocks.get("content") {
            tx.execute(
                "UPDATE notes SET content_base = ?2 WHERE id = ?1 AND json_extract(clocks, '$.content') = ?2",
                params![n.id, h],
            )?;
        }
    }
    tx.commit()
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Decision {
    Same,
    TakeRemote,
    KeepLocal,
    Conflict,
}

/// How to reconcile one note's content. `*_base` is the version each side
/// last shared; a side whose current equals its base hasn't edited since.
pub fn decide(l: &str, l_base: Option<&str>, r: &str, r_base: Option<&str>) -> Decision {
    if l == r {
        return Decision::Same;
    }
    // Relaying a note leaves its content clock intact. Revisions written by
    // the same device are ordered, even if a save raced the publish bookkeeping
    // or the receiving device skipped an intermediate snapshot.
    if hlc::author(l).is_some_and(|author| hlc::author(r) == Some(author)) {
        return if r > l { Decision::TakeRemote } else { Decision::KeepLocal };
    }
    if r_base == Some(l) {
        return Decision::TakeRemote; // remote edited on top of our current text
    }
    if l_base == Some(r) {
        return Decision::KeepLocal; // we edited on top of remote's current text
    }
    let l_edited = l_base != Some(l);
    let r_edited = r_base != Some(r);
    match (l_edited, r_edited) {
        // Neither side has unshared edits: newest shared version wins.
        (false, false) => {
            if r > l {
                Decision::TakeRemote
            } else {
                Decision::KeepLocal
            }
        }
        // Remote edited from a base newer than our version → it saw ours.
        (false, true) => {
            if r_base.is_some_and(|b| b > l) {
                Decision::TakeRemote
            } else {
                Decision::Conflict
            }
        }
        // We edited from a base at least as new as remote's version → remote is stale.
        (true, false) => {
            if l_base.is_some_and(|b| b >= r) {
                Decision::KeepLocal
            } else {
                Decision::Conflict
            }
        }
        (true, true) => Decision::Conflict,
    }
}

#[derive(Debug, Default, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MergeReport {
    /// Notes added or changed here.
    pub changed: Vec<String>,
    /// Notes removed here.
    pub deleted: Vec<String>,
    /// Conflict copies created.
    pub conflicts: Vec<String>,
    /// Sidebar groups were added, renamed, recoloured or removed.
    pub groups_changed: bool,
}

fn max_clock(c: &BTreeMap<String, String>) -> String {
    c.values().max().cloned().unwrap_or_default()
}

fn rescue_id(id: &str) -> String {
    let h = Sha256::digest(format!("rescued\u{0}{id}").as_bytes());
    format!("rescued-{}", h.iter().take(8).map(|b| format!("{b:02x}")).collect::<String>())
}

/// Give a note a new id (keeping tags, versions and search entry) with fresh clocks.
fn reid(tx: &Transaction<'_>, old: &str, new: &str, hlc: &str) -> rusqlite::Result<()> {
    let clocks = serde_json::to_string(&GROUPS.iter().map(|g| (g.to_string(), hlc.to_string())).collect::<BTreeMap<_, _>>()).unwrap();
    tx.execute("UPDATE notes SET id = ?2, clocks = ?3, content_base = NULL WHERE id = ?1", params![old, new, clocks])?;
    tx.execute("UPDATE note_tags SET note_id = ?2 WHERE note_id = ?1", params![old, new])?;
    tx.execute("UPDATE revisions SET note_id = ?2 WHERE note_id = ?1", params![old, new])?;
    tx.execute("UPDATE notes_fts SET id = ?2 WHERE id = ?1", params![old, new])?;
    Ok(())
}

fn insert_remote(tx: &Transaction<'_>, r: &SyncNote, id: &str, clocks: &BTreeMap<String, String>, base: Option<&str>, now: i64) -> rusqlite::Result<()> {
    tx.execute(
        "INSERT INTO notes (id, title, untitled_number, format, content, plain_text, status, pinned, color, created_at,
                            updated_at, opened_at, trashed_at, prev_status, has_images, syntax, clocks, content_base,
                            conflict_of, conflict_device, line_numbers, group_id, rev)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, 1)",
        params![
            id,
            r.title,
            r.untitled_number,
            r.format,
            r.content,
            r.plain_text,
            r.status,
            r.pinned as i64,
            r.color,
            r.created_at,
            r.updated_at,
            now.min(r.updated_at.max(r.created_at)),
            r.trashed_at,
            r.prev_status,
            r.has_images as i64,
            r.syntax,
            serde_json::to_string(clocks).unwrap(),
            base,
            r.conflict_of,
            r.conflict_device,
            r.line_numbers,
            r.group_id
        ],
    )?;
    db::set_note_tags(tx, id, &r.tags, now)?;
    let title = r.title.clone().unwrap_or_else(|| r.plain_text.lines().find(|l| !l.trim().is_empty()).unwrap_or("").chars().take(80).collect());
    db::index_note(tx, id, &title, &r.plain_text, &r.tags.join(" "), Some((&r.format, &r.content)))
}

/// Merge another device's file into this library (one transaction).
pub fn merge(conn: &mut Connection, remote: &DeviceFile, now: i64) -> rusqlite::Result<MergeReport> {
    let my_name = device_name(conn)?;
    let node = db::device_id(conn)?;
    let tx = conn.transaction()?;
    let mut rep = MergeReport::default();

    let mut tombs: HashMap<String, String> = tx
        .prepare("SELECT id, hlc FROM tombstones")?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<Result<_, _>>()?;

    // Deletions made elsewhere.
    for t in &remote.tombstones {
        hlc::observe(&tx, &t.hlc)?;
        if tombs.contains_key(&t.id) {
            continue;
        }
        if let Some(local) = db::load_stored(&tx, &t.id)? {
            if max_clock(&local.clocks) > t.hlc {
                // Edited here after it was deleted there: keep it, as a new note.
                let fresh = hlc::tick(&tx, &node, now)?;
                let new_id = rescue_id(&t.id);
                reid(&tx, &t.id, &new_id, &fresh)?;
                rep.changed.push(new_id);
            } else {
                db::purge_note(&tx, &t.id)?;
            }
            rep.deleted.push(t.id.clone());
        }
        tx.execute(
            "INSERT OR REPLACE INTO tombstones (id, kind, deleted_at, hlc) VALUES (?1, 'note', ?2, ?3)",
            params![t.id, t.deleted_at, t.hlc],
        )?;
        tombs.insert(t.id.clone(), t.hlc.clone());
    }

    for r in &remote.notes {
        for c in r.clocks.values() {
            hlc::observe(&tx, c)?;
        }
        if let Some(th) = tombs.get(&r.id) {
            // We deleted it; bring it back only if it was edited there afterwards.
            if max_clock(&r.clocks) > *th {
                let new_id = rescue_id(&r.id);
                if db::load_stored(&tx, &new_id)?.is_none() {
                    let fresh = hlc::tick(&tx, &node, now)?;
                    let clocks = GROUPS.iter().map(|g| (g.to_string(), fresh.clone())).collect();
                    insert_remote(&tx, r, &new_id, &clocks, None, now)?;
                    rep.changed.push(new_id);
                }
            }
            continue;
        }
        let Some(l) = db::load_stored(&tx, &r.id)? else {
            let base = r.clocks.get("content").map(String::as_str);
            insert_remote(&tx, r, &r.id, &r.clocks, base, now)?;
            rep.changed.push(r.id.clone());
            continue;
        };

        let mut clocks = l.clocks.clone();
        let mut changed = false;
        let newer = |g: &str| r.clocks.get(g).map(String::as_str).unwrap_or("") > l.clocks.get(g).map(String::as_str).unwrap_or("");

        // Metadata groups: newest wins, independently.
        let mut title = l.title.clone();
        let mut untitled = l.untitled_number;
        if newer("title") {
            title = r.title.clone();
            untitled = r.untitled_number;
            clocks.insert("title".into(), r.clocks["title"].clone());
            changed = true;
        }
        let (mut status, mut prev_status, mut trashed_at) = (l.status.clone(), l.prev_status.clone(), l.trashed_at);
        if newer("status") {
            status = r.status.clone();
            prev_status = r.prev_status.clone();
            trashed_at = r.trashed_at;
            clocks.insert("status".into(), r.clocks["status"].clone());
            changed = true;
        }
        let mut tags_changed = false;
        if newer("tags") {
            db::set_note_tags(&tx, &r.id, &r.tags, now)?;
            clocks.insert("tags".into(), r.clocks["tags"].clone());
            tags_changed = true;
            changed = true;
        }
        let (mut pinned, mut color, mut line_numbers, mut group_id) = (l.pinned, l.color.clone(), l.line_numbers, l.group_id.clone());
        if newer("style") {
            pinned = r.pinned;
            color = r.color.clone();
            line_numbers = r.line_numbers;
            group_id = r.group_id.clone();
            clocks.insert("style".into(), r.clocks["style"].clone());
            changed = true;
        }

        // Content: three-way.
        let lh = l.clocks.get("content").cloned().unwrap_or_default();
        let rh = r.clocks.get("content").cloned().unwrap_or_default();
        let (mut content, mut plain, mut format, mut syntax, mut has_images) =
            (l.content.clone(), l.plain_text.clone(), l.format.clone(), l.syntax.clone(), l.has_images);
        let mut base = l.content_base.clone();
        let take_remote = |content: &mut String, plain: &mut String, format: &mut String, syntax: &mut Option<String>, has_images: &mut bool| {
            *content = r.content.clone();
            *plain = r.plain_text.clone();
            *format = r.format.clone();
            *syntax = r.syntax.clone();
            *has_images = r.has_images;
        };
        match decide(&lh, l.content_base.as_deref(), &rh, r.base.as_deref()) {
            Decision::Same => base = Some(lh.clone()),
            Decision::KeepLocal => {}
            Decision::TakeRemote => {
                if l.content != r.content && !l.plain_text.trim().is_empty() {
                    db::insert_revision(&tx, &r.id, now, "before-sync", None, l.title.as_deref(), &l.format, &l.content, &l.plain_text)?;
                }
                take_remote(&mut content, &mut plain, &mut format, &mut syntax, &mut has_images);
                clocks.insert("content".into(), rh.clone());
                base = Some(rh.clone());
                changed = true;
            }
            Decision::Conflict => {
                // Both edited: the newer text stays; the other is kept as a copy.
                // Both devices make the same choice and the same copy id.
                let remote_wins = rh > lh;
                let shown = r.title.clone().or(l.title.clone()).unwrap_or_else(|| plain.lines().find(|x| !x.trim().is_empty()).unwrap_or("Note").chars().take(60).collect());
                let (lc, lp, lf, lhlc, ldev) = if remote_wins {
                    (l.content.clone(), l.plain_text.clone(), l.format.clone(), lh.clone(), my_name.clone())
                } else {
                    (r.content.clone(), r.plain_text.clone(), r.format.clone(), rh.clone(), remote.device_name.clone())
                };
                let copy_id = db::conflict_id(&r.id, &lc);
                let copy_title = format!("{shown} (conflict copy from {ldev})");
                if db::insert_conflict_copy(&tx, &copy_id, &r.id, &ldev, &copy_title, &lf, &lc, &lp, &lhlc, now)? {
                    rep.conflicts.push(copy_id.clone());
                    rep.changed.push(copy_id);
                }
                if remote_wins {
                    db::insert_revision(&tx, &r.id, now, "before-sync", None, l.title.as_deref(), &l.format, &l.content, &l.plain_text)?;
                    take_remote(&mut content, &mut plain, &mut format, &mut syntax, &mut has_images);
                    clocks.insert("content".into(), rh.clone());
                    base = Some(rh.clone());
                } else {
                    base = Some(lh.clone());
                }
                changed = true;
            }
        }

        if changed || base != l.content_base {
            tx.execute(
                "UPDATE notes SET title = ?2, untitled_number = ?3, status = ?4, prev_status = ?5, trashed_at = ?6,
                        pinned = ?7, color = ?8, content = ?9, plain_text = ?10, format = ?11, syntax = ?12,
                        has_images = ?13, clocks = ?14, content_base = ?15,
                        updated_at = MAX(updated_at, ?16), line_numbers = ?17, group_id = ?18, rev = rev + 1
                 WHERE id = ?1",
                params![
                    r.id,
                    title,
                    untitled,
                    status,
                    prev_status,
                    trashed_at,
                    pinned as i64,
                    color,
                    content,
                    plain,
                    format,
                    syntax,
                    has_images as i64,
                    serde_json::to_string(&clocks).unwrap(),
                    base,
                    if changed { r.updated_at } else { 0 },
                    line_numbers,
                    group_id
                ],
            )?;
        }
        if changed {
            let tags: Vec<String> = if tags_changed { r.tags.clone() } else { l.tags.clone() };
            let shown = title.clone().unwrap_or_else(|| plain.lines().find(|x| !x.trim().is_empty()).unwrap_or("").chars().take(80).collect());
            let changed_content = (format != l.format || content != l.content).then_some((format.as_str(), content.as_str()));
            db::index_note(&tx, &r.id, &shown, &plain, &tags.join(" "), changed_content)?;
            rep.changed.push(r.id.clone());
        }
    }

    // Tag colours: newest wins.
    for t in &remote.tags {
        let local: Option<String> = tx.query_row("SELECT hlc FROM tags WHERE name = ?1", [&t.name], |r| r.get(0)).optional()?;
        match local {
            Some(h) if h >= t.hlc => {}
            Some(_) => {
                tx.execute("UPDATE tags SET color = ?2, hlc = ?3 WHERE name = ?1", params![t.name, t.color, t.hlc])?;
            }
            None => {
                let id = format!("t{}", Sha256::digest(t.name.to_lowercase().as_bytes()).iter().take(10).map(|b| format!("{b:02x}")).collect::<String>());
                tx.execute(
                    "INSERT OR IGNORE INTO tags (id, name, color, created_at, hlc) VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![id, t.name, t.color, now, t.hlc],
                )?;
            }
        }
    }

    // Sidebar groups: newest wins (including deletes).
    for g in &remote.groups {
        hlc::observe(&tx, &g.hlc)?;
        let local: Option<String> = tx.query_row("SELECT hlc FROM note_groups WHERE id = ?1", [&g.id], |r| r.get(0)).optional()?;
        if local.as_ref().is_some_and(|h| *h >= g.hlc) {
            continue;
        }
        tx.execute(
            "INSERT INTO note_groups (id, name, color, created_at, deleted, hlc) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, deleted = excluded.deleted, hlc = excluded.hlc",
            params![g.id, g.name, g.color, now, g.deleted as i64, g.hlc],
        )?;
        rep.groups_changed = true;
    }

    tx.commit()?;
    rep.changed.sort();
    rep.changed.dedup();
    Ok(rep)
}

/// Attachments referenced by notes or versions that aren't on disk here.
pub fn missing_attachments(conn: &Connection, lib_dir: &Path) -> rusqlite::Result<Vec<String>> {
    let mut used = HashSet::new();
    let mut stmt = conn.prepare("SELECT content FROM notes WHERE content LIKE '%att:%' UNION ALL SELECT content FROM revisions WHERE content LIKE '%att:%'")?;
    for row in stmt.query_map([], |r| r.get::<_, String>(0))? {
        crate::datacmd::collect_refs(&row?, &mut used);
    }
    let have: HashSet<String> = local_attachments(lib_dir).into_iter().collect();
    let mut v: Vec<String> = used.into_iter().filter(|n| !have.contains(n)).collect();
    v.sort();
    Ok(v)
}

/// A downloaded attachment must hash to its own name.
pub fn attachment_matches(name: &str, bytes: &[u8]) -> bool {
    let stem = name.split('.').next().unwrap_or("");
    let h: String = Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect();
    h == stem
}

#[cfg(test)]
mod tests;
