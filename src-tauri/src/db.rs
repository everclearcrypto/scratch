//! Local note storage: one SQLite database per library.
//!
//! The database is the source of truth on this device. It is never placed in a
//! sync folder; synchronisation (later) exchanges records, not the db file.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

pub const SCHEMA_VERSION: i64 = 3;

const MINUTE: i64 = 60 * 1000;
const HOUR: i64 = 60 * MINUTE;
const DAY: i64 = 24 * HOUR;
const WEEK: i64 = 7 * DAY;

/// Minimum gap between time-based snapshots of one note while editing.
pub const REVISION_INTERVAL_MS: i64 = 10 * MINUTE;
/// A big deletion snapshots unless one was taken this recently.
const LARGE_CHANGE_GAP_MS: i64 = 30 * 1000;
/// Hard cap on automatic revisions per note (named/manual ones don't count).
const MAX_AUTO_REVISIONS: usize = 300;

const SCHEMA_V1: &str = r#"
CREATE TABLE notes (
    id               TEXT PRIMARY KEY,
    title            TEXT,
    untitled_number  INTEGER NOT NULL DEFAULT 1,
    format           TEXT NOT NULL CHECK (format IN ('rich', 'plain')),
    content          TEXT NOT NULL,
    plain_text       TEXT NOT NULL,
    status           TEXT NOT NULL CHECK (status IN ('scratch', 'library', 'archived', 'trashed')),
    pinned           INTEGER NOT NULL DEFAULT 0,
    color            TEXT,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL,
    opened_at        INTEGER NOT NULL,
    rev              INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX notes_status ON notes(status, updated_at);

CREATE TABLE revisions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    note_id     TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    reason      TEXT NOT NULL,
    title       TEXT,
    format      TEXT NOT NULL,
    content     TEXT NOT NULL
);
CREATE INDEX revisions_note ON revisions(note_id, created_at);

CREATE TABLE tombstones (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL,
    deleted_at  INTEGER NOT NULL
);

CREATE TABLE kv (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);
"#;

/// v2: tags, trash bookkeeping, full-text search, richer revisions.
const SCHEMA_V2: &str = r#"
ALTER TABLE notes ADD COLUMN trashed_at INTEGER;
ALTER TABLE notes ADD COLUMN prev_status TEXT;
ALTER TABLE notes ADD COLUMN has_images INTEGER NOT NULL DEFAULT 0;

CREATE TABLE tags (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color       TEXT,
    created_at  INTEGER NOT NULL
);
CREATE TABLE note_tags (
    note_id  TEXT NOT NULL,
    tag_id   TEXT NOT NULL,
    PRIMARY KEY (note_id, tag_id)
);
CREATE INDEX note_tags_tag ON note_tags(tag_id);

ALTER TABLE revisions ADD COLUMN label TEXT;
ALTER TABLE revisions ADD COLUMN plain_text TEXT NOT NULL DEFAULT '';

CREATE VIRTUAL TABLE notes_fts USING fts5(
    id UNINDEXED, title, body, tags,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO notes_fts (id, title, body, tags)
    SELECT id, COALESCE(title, ''), plain_text, '' FROM notes;
"#;

/// v3: per-note syntax mode for plain-text notes.
const SCHEMA_V3: &str = "ALTER TABLE notes ADD COLUMN syntax TEXT;";

pub fn open(path: &Path) -> Result<Connection, String> {
    let conn = Connection::open(path).map_err(|e| format!("open database: {e}"))?;
    configure(&conn)?;
    migrate(&conn, Some(path))?;
    Ok(conn)
}

fn configure(conn: &Connection) -> Result<(), String> {
    conn.pragma_update_and_check(None, "journal_mode", "WAL", |r| r.get::<_, String>(0))
        .map_err(|e| format!("journal_mode: {e}"))?;
    // FULL: a committed save survives power loss, not just an app crash.
    conn.pragma_update(None, "synchronous", "FULL").map_err(|e| e.to_string())?;
    conn.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
    conn.busy_timeout(Duration::from_secs(5)).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn migrate(conn: &Connection, path: Option<&Path>) -> Result<(), String> {
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if version > SCHEMA_VERSION {
        return Err(format!(
            "This library was written by a newer version of Scratch (schema {version}, this app supports {SCHEMA_VERSION}). Update Scratch to open it."
        ));
    }
    if version == SCHEMA_VERSION {
        return Ok(());
    }
    if let (true, Some(path)) = (version > 0, path) {
        // Consistent copy (includes WAL contents) before changing an existing schema.
        let backup = path.with_extension(format!("pre-v{SCHEMA_VERSION}.bak"));
        let _ = std::fs::remove_file(&backup);
        conn.execute("VACUUM INTO ?1", [backup.to_string_lossy()])
            .map_err(|e| format!("pre-migration backup: {e}"))?;
    }
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    if version < 1 {
        tx.execute_batch(SCHEMA_V1).map_err(|e| format!("schema v1: {e}"))?;
    }
    if version < 2 {
        tx.execute_batch(SCHEMA_V2).map_err(|e| format!("schema v2: {e}"))?;
    }
    if version < 3 {
        tx.execute_batch(SCHEMA_V3).map_err(|e| format!("schema v3: {e}"))?;
    }
    tx.pragma_update(None, "user_version", SCHEMA_VERSION).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}

// ───────────────────────────── Notes ─────────────────────────────

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NoteMeta {
    pub id: String,
    pub title: Option<String>,
    pub untitled_number: i64,
    pub format: String,
    pub plain_text: String,
    pub status: String,
    pub pinned: bool,
    pub color: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub opened_at: i64,
    pub trashed_at: Option<i64>,
    pub prev_status: Option<String>,
    pub has_images: bool,
    pub tags: Vec<String>,
    pub syntax: Option<String>,
}

#[derive(Debug, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct NoteSave {
    pub id: String,
    pub title: Option<String>,
    pub untitled_number: i64,
    pub format: String,
    /// None = content not loaded in the UI; keep what is stored.
    pub content: Option<String>,
    pub plain_text: String,
    pub status: String,
    pub pinned: bool,
    pub color: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub opened_at: i64,
    #[serde(default)]
    pub trashed_at: Option<i64>,
    #[serde(default)]
    pub prev_status: Option<String>,
    #[serde(default)]
    pub has_images: bool,
    #[serde(default)]
    pub tags: Vec<String>,
    /// Title as displayed (manual or first line); indexed for search.
    #[serde(default)]
    pub search_title: String,
    #[serde(default)]
    pub syntax: Option<String>,
}

fn tags_by_note(conn: &Connection) -> rusqlite::Result<HashMap<String, Vec<String>>> {
    let mut stmt = conn.prepare(
        "SELECT nt.note_id, t.name FROM note_tags nt JOIN tags t ON t.id = nt.tag_id ORDER BY t.name COLLATE NOCASE",
    )?;
    let mut map: HashMap<String, Vec<String>> = HashMap::new();
    for row in stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
        let (id, name) = row?;
        map.entry(id).or_default().push(name);
    }
    Ok(map)
}

pub fn load_index(conn: &Connection) -> rusqlite::Result<Vec<NoteMeta>> {
    let mut tags = tags_by_note(conn)?;
    let mut stmt = conn.prepare(
        "SELECT id, title, untitled_number, format, plain_text, status, pinned, color,
                created_at, updated_at, opened_at, trashed_at, prev_status, has_images, syntax
         FROM notes ORDER BY updated_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(NoteMeta {
            id: r.get(0)?,
            title: r.get(1)?,
            untitled_number: r.get(2)?,
            format: r.get(3)?,
            plain_text: r.get(4)?,
            status: r.get(5)?,
            pinned: r.get::<_, i64>(6)? != 0,
            color: r.get(7)?,
            created_at: r.get(8)?,
            updated_at: r.get(9)?,
            opened_at: r.get(10)?,
            trashed_at: r.get(11)?,
            prev_status: r.get(12)?,
            has_images: r.get::<_, i64>(13)? != 0,
            tags: Vec::new(),
            syntax: r.get(14)?,
        })
    })?;
    rows.map(|r| {
        r.map(|mut m| {
            m.tags = tags.remove(&m.id).unwrap_or_default();
            m
        })
    })
    .collect()
}

pub fn load_contents(conn: &Connection, ids: &[String]) -> rusqlite::Result<HashMap<String, String>> {
    let mut stmt = conn.prepare("SELECT content FROM notes WHERE id = ?1")?;
    let mut out = HashMap::new();
    for id in ids {
        if let Some(c) = stmt.query_row([id], |r| r.get::<_, String>(0)).optional()? {
            out.insert(id.clone(), c);
        }
    }
    Ok(out)
}

fn new_tag_id(name: &str, now: i64) -> String {
    use sha2::{Digest, Sha256};
    let seed = format!("{}|{now}|{}", name.to_lowercase(), std::process::id());
    let h = Sha256::digest(seed.as_bytes());
    format!("t{}", h.iter().take(10).map(|b| format!("{b:02x}")).collect::<String>())
}

fn ensure_tag(tx: &Transaction<'_>, name: &str, now: i64) -> rusqlite::Result<String> {
    if let Some(id) = tx.query_row("SELECT id FROM tags WHERE name = ?1", [name], |r| r.get(0)).optional()? {
        return Ok(id);
    }
    let id = new_tag_id(name, now);
    tx.execute("INSERT INTO tags (id, name, created_at) VALUES (?1, ?2, ?3)", params![id, name, now])?;
    Ok(id)
}

fn set_note_tags(tx: &Transaction<'_>, note_id: &str, tags: &[String], now: i64) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM note_tags WHERE note_id = ?1", [note_id])?;
    for name in tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        let tag_id = ensure_tag(tx, name, now)?;
        tx.execute("INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?1, ?2)", params![note_id, tag_id])?;
    }
    Ok(())
}

fn index_note(tx: &Transaction<'_>, id: &str, title: &str, body: &str, tags: &str) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM notes_fts WHERE id = ?1", [id])?;
    tx.execute(
        "INSERT INTO notes_fts (id, title, body, tags) VALUES (?1, ?2, ?3, ?4)",
        params![id, title, body, tags],
    )?;
    Ok(())
}

fn reindex_tags_for(tx: &Transaction<'_>, note_ids: &[String]) -> rusqlite::Result<()> {
    for id in note_ids {
        let tags: String = tx.query_row(
            "SELECT COALESCE(group_concat(t.name, ' '), '') FROM note_tags nt JOIN tags t ON t.id = nt.tag_id WHERE nt.note_id = ?1",
            [id],
            |r| r.get(0),
        )?;
        tx.execute("UPDATE notes_fts SET tags = ?2 WHERE id = ?1", params![id, tags])?;
    }
    Ok(())
}

/// Upsert a batch of notes in one transaction, keep tags and the search index
/// in step, and take a revision snapshot when the rules say so.
pub fn save_notes(conn: &mut Connection, notes: &[NoteSave], now: i64) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for n in notes {
        if let Some(new_content) = &n.content {
            auto_snapshot(&tx, n, new_content, now)?;
        }
        tx.execute(
            "INSERT INTO notes (id, title, untitled_number, format, content, plain_text, status, pinned,
                                color, created_at, updated_at, opened_at, trashed_at, prev_status, has_images, syntax, rev)
             VALUES (?1, ?2, ?3, ?4, COALESCE(?5, ''), ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, 1)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                untitled_number = excluded.untitled_number,
                format = excluded.format,
                content = COALESCE(?5, notes.content),
                plain_text = excluded.plain_text,
                status = excluded.status,
                pinned = excluded.pinned,
                color = excluded.color,
                updated_at = excluded.updated_at,
                opened_at = excluded.opened_at,
                trashed_at = excluded.trashed_at,
                prev_status = excluded.prev_status,
                has_images = CASE WHEN ?5 IS NULL THEN notes.has_images ELSE excluded.has_images END,
                syntax = excluded.syntax,
                rev = notes.rev + 1",
            params![
                n.id,
                n.title,
                n.untitled_number,
                n.format,
                n.content,
                n.plain_text,
                n.status,
                n.pinned as i64,
                n.color,
                n.created_at,
                n.updated_at,
                n.opened_at,
                n.trashed_at,
                n.prev_status,
                n.has_images as i64,
                n.syntax
            ],
        )?;
        set_note_tags(&tx, &n.id, &n.tags, now)?;
        let title = if n.search_title.is_empty() { n.title.clone().unwrap_or_default() } else { n.search_title.clone() };
        index_note(&tx, &n.id, &title, &n.plain_text, &n.tags.join(" "))?;
    }
    tx.commit()
}

/// Snapshot the stored content before it is overwritten, when:
/// - the last snapshot is older than REVISION_INTERVAL_MS (first edit after a
///   pause, and periodically during long editing), or
/// - this save deletes a large part of the note.
fn auto_snapshot(tx: &Transaction<'_>, n: &NoteSave, new_content: &str, now: i64) -> rusqlite::Result<()> {
    let prev: Option<(String, String, Option<String>, String)> = tx
        .query_row("SELECT content, format, title, plain_text FROM notes WHERE id = ?1", [&n.id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })
        .optional()?;
    let Some((old, old_format, old_title, old_plain)) = prev else { return Ok(()) };
    if old == new_content || old_plain.trim().is_empty() && !old.contains("\"image\"") {
        return Ok(());
    }
    let last: Option<i64> =
        tx.query_row("SELECT MAX(created_at) FROM revisions WHERE note_id = ?1", [&n.id], |r| r.get(0))?;
    let old_len = old_plain.chars().count() as i64;
    let new_len = n.plain_text.chars().count() as i64;
    let big_drop = (old_len >= 200 && new_len * 10 < old_len * 6) || old_len - new_len >= 1000;

    let reason = if last.is_none_or(|t| now - t >= REVISION_INTERVAL_MS) {
        Some("auto")
    } else if big_drop && last.is_none_or(|t| now - t >= LARGE_CHANGE_GAP_MS) {
        Some("large-change")
    } else {
        None
    };
    if let Some(reason) = reason {
        insert_revision(tx, &n.id, now, reason, None, old_title.as_deref(), &old_format, &old, &old_plain)?;
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn insert_revision(
    tx: &Transaction<'_>,
    note_id: &str,
    now: i64,
    reason: &str,
    label: Option<&str>,
    title: Option<&str>,
    format: &str,
    content: &str,
    plain: &str,
) -> rusqlite::Result<i64> {
    tx.execute(
        "INSERT INTO revisions (note_id, created_at, reason, label, title, format, content, plain_text)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![note_id, now, reason, label, title, format, content, plain],
    )?;
    let id = tx.last_insert_rowid();
    prune_revisions(tx, note_id, now)?;
    Ok(id)
}

/// Tiered retention, newest kept in each bucket:
/// everything < 1 day, hourly < 7 days, daily < 30 days, weekly after.
/// Named and manual versions are always kept.
fn prune_revisions(tx: &Transaction<'_>, note_id: &str, now: i64) -> rusqlite::Result<()> {
    let rows: Vec<(i64, i64, String, Option<String>)> = tx
        .prepare("SELECT id, created_at, reason, label FROM revisions WHERE note_id = ?1 ORDER BY created_at DESC, id DESC")?
        .query_map([note_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
        .collect::<Result<_, _>>()?;
    let mut buckets: HashSet<(u8, i64)> = HashSet::new();
    let mut kept = 0usize;
    for (id, at, reason, label) in rows {
        if label.is_some() || reason == "manual" {
            continue;
        }
        let age = now - at;
        let keep = if age < DAY {
            true
        } else if age < WEEK {
            buckets.insert((1, at.div_euclid(HOUR)))
        } else if age < 30 * DAY {
            buckets.insert((2, at.div_euclid(DAY)))
        } else {
            buckets.insert((3, at.div_euclid(WEEK)))
        };
        if keep && kept < MAX_AUTO_REVISIONS {
            kept += 1;
        } else {
            tx.execute("DELETE FROM revisions WHERE id = ?1", [id])?;
        }
    }
    Ok(())
}

/// Permanent delete (discarded empty scratchpads, Delete forever, Empty trash).
/// Leaves a tombstone so a future sync cannot resurrect it.
pub fn delete_notes(conn: &mut Connection, ids: &[String], now: i64) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for id in ids {
        tx.execute("DELETE FROM notes WHERE id = ?1", [id])?;
        tx.execute("DELETE FROM revisions WHERE note_id = ?1", [id])?;
        tx.execute("DELETE FROM note_tags WHERE note_id = ?1", [id])?;
        tx.execute("DELETE FROM notes_fts WHERE id = ?1", [id])?;
        tx.execute(
            "INSERT OR REPLACE INTO tombstones (id, kind, deleted_at) VALUES (?1, 'note', ?2)",
            params![id, now],
        )?;
    }
    tx.commit()
}

/// Ids of notes that have been in the Trash longer than `older_than_ms`.
pub fn expired_trash(conn: &Connection, older_than_ms: i64, now: i64) -> rusqlite::Result<Vec<String>> {
    conn.prepare("SELECT id FROM notes WHERE status = 'trashed' AND trashed_at IS NOT NULL AND trashed_at < ?1")?
        .query_map([now - older_than_ms], |r| r.get(0))?
        .collect()
}

// ───────────────────────────── Revisions ─────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionMeta {
    pub id: i64,
    pub created_at: i64,
    pub reason: String,
    pub label: Option<String>,
    pub title: Option<String>,
    pub format: String,
    pub chars: i64,
    pub preview: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Revision {
    pub id: i64,
    pub note_id: String,
    pub created_at: i64,
    pub title: Option<String>,
    pub format: String,
    pub content: String,
    pub plain_text: String,
}

pub fn list_revisions(conn: &Connection, note_id: &str) -> rusqlite::Result<Vec<RevisionMeta>> {
    conn.prepare(
        "SELECT id, created_at, reason, label, title, format, length(plain_text), substr(plain_text, 1, 200)
         FROM revisions WHERE note_id = ?1 ORDER BY created_at DESC, id DESC",
    )?
    .query_map([note_id], |r| {
        Ok(RevisionMeta {
            id: r.get(0)?,
            created_at: r.get(1)?,
            reason: r.get(2)?,
            label: r.get(3)?,
            title: r.get(4)?,
            format: r.get(5)?,
            chars: r.get(6)?,
            preview: r.get(7)?,
        })
    })?
    .collect()
}

pub fn get_revision(conn: &Connection, id: i64) -> rusqlite::Result<Option<Revision>> {
    conn.query_row(
        "SELECT id, note_id, created_at, title, format, content, plain_text FROM revisions WHERE id = ?1",
        [id],
        |r| {
            Ok(Revision {
                id: r.get(0)?,
                note_id: r.get(1)?,
                created_at: r.get(2)?,
                title: r.get(3)?,
                format: r.get(4)?,
                content: r.get(5)?,
                plain_text: r.get(6)?,
            })
        },
    )
    .optional()
}

/// Snapshot the note as currently stored (manual "save version", or before a restore).
pub fn snapshot_note(conn: &mut Connection, note_id: &str, reason: &str, label: Option<&str>, now: i64) -> rusqlite::Result<Option<i64>> {
    let tx = conn.transaction()?;
    let row: Option<(String, String, Option<String>, String)> = tx
        .query_row("SELECT content, format, title, plain_text FROM notes WHERE id = ?1", [note_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })
        .optional()?;
    let Some((content, format, title, plain)) = row else { return Ok(None) };
    let id = insert_revision(&tx, note_id, now, reason, label, title.as_deref(), &format, &content, &plain)?;
    tx.commit()?;
    Ok(Some(id))
}

pub fn label_revision(conn: &Connection, id: i64, label: Option<&str>) -> rusqlite::Result<()> {
    conn.execute("UPDATE revisions SET label = ?2 WHERE id = ?1", params![id, label])?;
    Ok(())
}

// ───────────────────────────── Tags ─────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagInfo {
    pub name: String,
    pub color: Option<String>,
    pub count: i64,
}

pub fn list_tags(conn: &Connection) -> rusqlite::Result<Vec<TagInfo>> {
    conn.prepare(
        "SELECT t.name, t.color,
                (SELECT COUNT(*) FROM note_tags nt JOIN notes n ON n.id = nt.note_id
                  WHERE nt.tag_id = t.id AND n.status != 'trashed')
         FROM tags t ORDER BY t.name COLLATE NOCASE",
    )?
    .query_map([], |r| Ok(TagInfo { name: r.get(0)?, color: r.get(1)?, count: r.get(2)? }))?
    .collect()
}

pub fn set_tag_color(conn: &Connection, name: &str, color: Option<&str>) -> rusqlite::Result<()> {
    conn.execute("UPDATE tags SET color = ?2 WHERE name = ?1", params![name, color])?;
    Ok(())
}

/// Rename a tag everywhere. Renaming onto an existing tag merges the two.
pub fn rename_tag(conn: &mut Connection, from: &str, to: &str, now: i64) -> rusqlite::Result<()> {
    let to = to.trim();
    if to.is_empty() || from == to {
        return Ok(());
    }
    let tx = conn.transaction()?;
    let Some(from_id) = tx.query_row("SELECT id FROM tags WHERE name = ?1", [from], |r| r.get::<_, String>(0)).optional()? else {
        return Ok(());
    };
    let affected: Vec<String> = tx
        .prepare("SELECT note_id FROM note_tags WHERE tag_id = ?1")?
        .query_map([&from_id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    let existing: Option<String> = tx
        .query_row("SELECT id FROM tags WHERE name = ?1 AND id != ?2", params![to, from_id], |r| r.get(0))
        .optional()?;
    match existing {
        Some(to_id) => {
            tx.execute(
                "INSERT OR IGNORE INTO note_tags (note_id, tag_id) SELECT note_id, ?2 FROM note_tags WHERE tag_id = ?1",
                params![from_id, to_id],
            )?;
            tx.execute("DELETE FROM note_tags WHERE tag_id = ?1", [&from_id])?;
            tx.execute("DELETE FROM tags WHERE id = ?1", [&from_id])?;
        }
        None => {
            tx.execute("UPDATE tags SET name = ?2 WHERE id = ?1", params![from_id, to])?;
        }
    }
    let _ = now;
    reindex_tags_for(&tx, &affected)?;
    tx.commit()
}

/// Remove a tag from every note and delete it. Notes themselves are untouched.
pub fn delete_tag(conn: &mut Connection, name: &str) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    let Some(id) = tx.query_row("SELECT id FROM tags WHERE name = ?1", [name], |r| r.get::<_, String>(0)).optional()? else {
        return Ok(());
    };
    let affected: Vec<String> = tx
        .prepare("SELECT note_id FROM note_tags WHERE tag_id = ?1")?
        .query_map([&id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    tx.execute("DELETE FROM note_tags WHERE tag_id = ?1", [&id])?;
    tx.execute("DELETE FROM tags WHERE id = ?1", [&id])?;
    reindex_tags_for(&tx, &affected)?;
    tx.commit()
}

// ───────────────────────────── Search ─────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: String,
    /// Body excerpt; matches wrapped in \u{1} … \u{2}.
    pub snippet: String,
}

/// Turn what the user typed into a safe FTS5 query: every word must match,
/// as a prefix (so "subm" finds "Submarines").
pub fn fts_query(input: &str) -> Option<String> {
    let terms: Vec<String> = input
        .split_whitespace()
        .map(|w| w.chars().filter(|c| c.is_alphanumeric() || *c == '#' || *c == '\'' || *c == '-').collect::<String>())
        .map(|w| w.trim_matches(|c| c == '-' || c == '\'').to_string())
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{}\"*", w.replace('"', "")))
        .collect();
    if terms.is_empty() { None } else { Some(terms.join(" ")) }
}

pub fn search(conn: &Connection, query: &str, include_archived: bool, include_trashed: bool, limit: i64) -> rusqlite::Result<Vec<SearchHit>> {
    let Some(q) = fts_query(query) else { return Ok(vec![]) };
    conn.prepare(
        "SELECT f.id, snippet(notes_fts, 2, char(1), char(2), '…', 14)
         FROM notes_fts f JOIN notes n ON n.id = f.id
         WHERE notes_fts MATCH ?1
           AND (n.status != 'archived' OR ?2)
           AND (n.status != 'trashed' OR ?3)
         ORDER BY bm25(notes_fts, 0.0, 8.0, 1.0, 4.0)
         LIMIT ?4",
    )?
    .query_map(params![q, include_archived, include_trashed, limit], |r| {
        Ok(SearchHit { id: r.get(0)?, snippet: r.get(1)? })
    })?
    .collect()
}

// ───────────────────────────── Key/value ─────────────────────────────

pub fn get_kv(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT value FROM kv WHERE key = ?1", [key], |r| r.get(0)).optional()
}

pub fn set_kv(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mem() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn, None).unwrap();
        conn
    }

    fn note(id: &str, content: Option<&str>) -> NoteSave {
        NoteSave {
            id: id.into(),
            title: None,
            untitled_number: 1,
            format: "plain".into(),
            content: content.map(Into::into),
            plain_text: content.unwrap_or("").into(),
            status: "scratch".into(),
            pinned: false,
            color: None,
            created_at: 1,
            updated_at: 1,
            opened_at: 1,
            trashed_at: None,
            prev_status: None,
            has_images: false,
            tags: vec![],
            search_title: String::new(),
            syntax: None,
        }
    }

    fn revs(c: &Connection) -> Vec<(String, String)> {
        c.prepare("SELECT reason, content FROM revisions ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn upsert_and_load() {
        let mut c = mem();
        save_notes(&mut c, &[note("a", Some("hello"))], 1000).unwrap();
        let idx = load_index(&c).unwrap();
        assert_eq!(idx.len(), 1);
        assert_eq!(idx[0].plain_text, "hello");
        let contents = load_contents(&c, &["a".into(), "missing".into()]).unwrap();
        assert_eq!(contents.get("a").map(String::as_str), Some("hello"));
        assert!(!contents.contains_key("missing"));
    }

    #[test]
    fn metadata_only_save_keeps_content() {
        let mut c = mem();
        save_notes(&mut c, &[note("a", Some("body"))], 1000).unwrap();
        let mut meta = note("a", None);
        meta.pinned = true;
        meta.plain_text = "body".into();
        save_notes(&mut c, &[meta], 2000).unwrap();
        assert_eq!(load_contents(&c, &["a".into()]).unwrap()["a"], "body");
        assert!(load_index(&c).unwrap()[0].pinned);
    }

    #[test]
    fn revisions_are_throttled_and_capture_previous_content() {
        let mut c = mem();
        save_notes(&mut c, &[note("a", Some("v1"))], 0).unwrap();
        save_notes(&mut c, &[note("a", Some("v2"))], 1_000).unwrap(); // snapshot of v1
        save_notes(&mut c, &[note("a", Some("v3"))], 2_000).unwrap(); // too soon
        save_notes(&mut c, &[note("a", Some("v4"))], 1_000 + REVISION_INTERVAL_MS).unwrap(); // snapshot of v3
        let contents: Vec<String> = revs(&c).into_iter().map(|r| r.1).collect();
        assert_eq!(contents, vec!["v1", "v3"]);
    }

    #[test]
    fn large_deletion_snapshots_even_soon_after_another() {
        let mut c = mem();
        let long = "x".repeat(500);
        save_notes(&mut c, &[note("a", Some("start"))], 0).unwrap();
        save_notes(&mut c, &[note("a", Some(&long))], 1_000).unwrap(); // auto snapshot of "start"
        save_notes(&mut c, &[note("a", Some("oops"))], 60_000).unwrap(); // big drop → snapshot of long
        let r = revs(&c);
        assert_eq!(r.len(), 2);
        assert_eq!(r[1], ("large-change".to_string(), long));
    }

    #[test]
    fn retention_thins_old_revisions_but_keeps_named_ones() {
        let mut c = mem();
        save_notes(&mut c, &[note("a", Some("seed"))], 0).unwrap();
        let tx = c.transaction().unwrap();
        // 40 snapshots, 5 minutes apart, ten days ago: all in the "daily" tier → one per day survives.
        let base = 0;
        for i in 0..40 {
            tx.execute(
                "INSERT INTO revisions (note_id, created_at, reason, format, content) VALUES ('a', ?1, 'auto', 'plain', 'x')",
                [base + i * 5 * MINUTE],
            )
            .unwrap();
        }
        tx.execute(
            "INSERT INTO revisions (note_id, created_at, reason, label, format, content) VALUES ('a', 1, 'manual', 'keep me', 'plain', 'x')",
            [],
        )
        .unwrap();
        prune_revisions(&tx, "a", base + 10 * DAY).unwrap();
        tx.commit().unwrap();
        let total: i64 = c.query_row("SELECT COUNT(*) FROM revisions", [], |r| r.get(0)).unwrap();
        let named: i64 = c.query_row("SELECT COUNT(*) FROM revisions WHERE label = 'keep me'", [], |r| r.get(0)).unwrap();
        assert_eq!(named, 1);
        assert_eq!(total, 2); // 40 × 5 min fit inside one day bucket + the named one
    }

    #[test]
    fn manual_snapshot_and_fetch() {
        let mut c = mem();
        save_notes(&mut c, &[note("a", Some("keep"))], 0).unwrap();
        let id = snapshot_note(&mut c, "a", "manual", Some("Before edits"), 5).unwrap().unwrap();
        let r = get_revision(&c, id).unwrap().unwrap();
        assert_eq!(r.content, "keep");
        assert_eq!(list_revisions(&c, "a").unwrap()[0].label.as_deref(), Some("Before edits"));
    }

    #[test]
    fn tags_round_trip_rename_merge_delete() {
        let mut c = mem();
        let mut a = note("a", Some("alpha"));
        a.tags = vec!["FFXIV".into(), "Reference".into()];
        let mut b = note("b", Some("beta"));
        b.tags = vec!["ffxiv".into(), "Gaming".into()]; // same tag, different case
        save_notes(&mut c, &[a, b], 0).unwrap();
        let tags = list_tags(&c).unwrap();
        assert_eq!(tags.iter().map(|t| (t.name.as_str(), t.count)).collect::<Vec<_>>(), vec![("FFXIV", 2), ("Gaming", 1), ("Reference", 1)]);

        rename_tag(&mut c, "Gaming", "FFXIV", 1).unwrap(); // merge
        let idx = load_index(&c).unwrap();
        let b = idx.iter().find(|n| n.id == "b").unwrap();
        assert_eq!(b.tags, vec!["FFXIV"]);

        delete_tag(&mut c, "Reference").unwrap();
        let a = load_index(&c).unwrap().into_iter().find(|n| n.id == "a").unwrap();
        assert_eq!(a.tags, vec!["FFXIV"]);
        assert_eq!(load_contents(&c, &["a".into()]).unwrap()["a"], "alpha");
    }

    #[test]
    fn search_finds_prefixes_titles_tags_and_respects_status() {
        let mut c = mem();
        let mut a = note("a", Some("Order groceries for the week"));
        a.search_title = "Meal ideas".into();
        let mut b = note("b", Some("Submarine routes and loot"));
        b.tags = vec!["FFXIV".into()];
        let mut t = note("t", Some("groceries in the trash"));
        t.status = "trashed".into();
        save_notes(&mut c, &[a, b, t], 0).unwrap();

        let ids = |q: &str, tr: bool| search(&c, q, false, tr, 10).unwrap().into_iter().map(|h| h.id).collect::<Vec<_>>();
        assert_eq!(ids("grocer", false), vec!["a"]);
        assert_eq!(ids("meal", false), vec!["a"]);
        assert_eq!(ids("ffxiv subm", false), vec!["b"]);
        assert_eq!(ids("grocer", true).len(), 2);
        assert!(ids("\"; DROP TABLE notes; --", false).is_empty()); // odd input is just text
        assert!(ids("(a OR b) NEAR", false).is_empty());
        assert!(search(&c, "   ", false, false, 10).unwrap().is_empty());
        let snip = &search(&c, "loot", false, false, 10).unwrap()[0].snippet;
        assert!(snip.contains("\u{1}loot\u{2}"));
    }

    #[test]
    fn delete_cleans_up_and_leaves_tombstone() {
        let mut c = mem();
        let mut a = note("a", Some("x"));
        a.tags = vec!["T".into()];
        save_notes(&mut c, &[a], 0).unwrap();
        delete_notes(&mut c, &["a".into()], 5).unwrap();
        assert!(load_index(&c).unwrap().is_empty());
        assert!(search(&c, "x", true, true, 10).unwrap().is_empty());
        let t: i64 = c.query_row("SELECT deleted_at FROM tombstones WHERE id='a'", [], |r| r.get(0)).unwrap();
        assert_eq!(t, 5);
    }

    #[test]
    fn expired_trash_respects_age() {
        let mut c = mem();
        let mut a = note("a", Some("x"));
        a.status = "trashed".into();
        a.trashed_at = Some(1_000);
        save_notes(&mut c, &[a], 0).unwrap();
        assert!(expired_trash(&c, 30 * DAY, 2_000).unwrap().is_empty());
        assert_eq!(expired_trash(&c, 30 * DAY, 1_000 + 31 * DAY).unwrap(), vec!["a"]);
    }

    #[test]
    fn migrates_a_v1_library_with_backup() {
        let dir = std::env::temp_dir().join(format!("scratch-mig-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("notes.db");
        let _ = std::fs::remove_file(&path);
        {
            let c = Connection::open(&path).unwrap();
            c.execute_batch(SCHEMA_V1).unwrap();
            c.pragma_update(None, "user_version", 1).unwrap();
            c.execute(
                "INSERT INTO notes (id, format, content, plain_text, status, created_at, updated_at, opened_at)
                 VALUES ('old', 'plain', 'kept text', 'kept text', 'scratch', 0, 0, 0)",
                [],
            )
            .unwrap();
        }
        let c = open(&path).unwrap();
        let v: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, SCHEMA_VERSION);
        assert_eq!(load_contents(&c, &["old".into()]).unwrap()["old"], "kept text");
        assert_eq!(search(&c, "kept", false, false, 5).unwrap().len(), 1); // backfilled index
        assert!(path.with_extension(format!("pre-v{SCHEMA_VERSION}.bak")).exists());
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
