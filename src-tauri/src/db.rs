//! Local note storage: one SQLite database per library.
//!
//! The database is the source of truth on this device. It is never placed in a
//! sync folder; synchronisation (later) exchanges records, not the db file.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

pub const SCHEMA_VERSION: i64 = 7;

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

/// v4: sync. Per-field-group clocks, sync ancestry, conflict copies.
/// Existing data gets clocks derived from its timestamps.
const SCHEMA_V4: &str = r#"
ALTER TABLE notes ADD COLUMN clocks TEXT NOT NULL DEFAULT '{}';
ALTER TABLE notes ADD COLUMN content_base TEXT;
ALTER TABLE notes ADD COLUMN conflict_of TEXT;
ALTER TABLE notes ADD COLUMN conflict_device TEXT;
ALTER TABLE tags ADD COLUMN hlc TEXT NOT NULL DEFAULT '';
ALTER TABLE tombstones ADD COLUMN hlc TEXT NOT NULL DEFAULT '';
UPDATE notes SET clocks = json_object(
    'content', printf('%013d:0000:legacy', updated_at),
    'title',   printf('%013d:0000:legacy', updated_at),
    'status',  printf('%013d:0000:legacy', updated_at),
    'tags',    printf('%013d:0000:legacy', updated_at),
    'style',   printf('%013d:0000:legacy', updated_at));
UPDATE tags SET hlc = printf('%013d:0000:legacy', created_at);
UPDATE tombstones SET hlc = printf('%013d:0000:legacy', deleted_at);
"#;

/// v5: per-note line numbers (NULL = follow the setting, 0 off, 1 on).
const SCHEMA_V5: &str = "ALTER TABLE notes ADD COLUMN line_numbers INTEGER;";

/// v6: sidebar groups. A note's group (style clock) and the groups themselves
/// (name/colour, newest wins by `hlc`; deletes are kept as `deleted = 1` so
/// they sync). Where a group sits in the sidebar is per-PC workspace state.
const SCHEMA_V6: &str = r#"
ALTER TABLE notes ADD COLUMN group_id TEXT;
CREATE TABLE note_groups (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    color      TEXT,
    created_at INTEGER NOT NULL,
    deleted    INTEGER NOT NULL DEFAULT 0,
    hlc        TEXT NOT NULL DEFAULT ''
);
"#;

/// v7: searchable attachment names and a derived index of outbound note links.
const SCHEMA_V7: &str = r#"
CREATE TABLE note_links (
    source_id TEXT NOT NULL REFERENCES notes(id) ON UPDATE CASCADE ON DELETE CASCADE,
    target_link TEXT NOT NULL,
    PRIMARY KEY (source_id, target_link)
);
CREATE INDEX note_links_target ON note_links(target_link, source_id);
CREATE TABLE capture_appends (
    source_id TEXT PRIMARY KEY,
    destination_id TEXT NOT NULL
);

ALTER TABLE notes_fts RENAME TO notes_fts_v6;
CREATE VIRTUAL TABLE notes_fts USING fts5(
    id UNINDEXED, title, body, tags, attachments,
    tokenize = 'unicode61 remove_diacritics 2'
);
INSERT INTO notes_fts (id, title, body, tags, attachments)
    SELECT id, title, body, tags, '' FROM notes_fts_v6;
DROP TABLE notes_fts_v6;
"#;

/// Field groups that merge independently during sync.
pub const GROUPS: [&str; 5] = ["content", "title", "status", "tags", "style"];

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
    if version < 4 {
        tx.execute_batch(SCHEMA_V4).map_err(|e| format!("schema v4: {e}"))?;
    }
    if version < 5 {
        tx.execute_batch(SCHEMA_V5).map_err(|e| format!("schema v5: {e}"))?;
    }
    if version < 6 {
        tx.execute_batch(SCHEMA_V6).map_err(|e| format!("schema v6: {e}"))?;
    }
    if version < 7 {
        tx.execute_batch(SCHEMA_V7).map_err(|e| format!("schema v7: {e}"))?;
        backfill_content_index(&tx).map_err(|e| format!("schema v7 index: {e}"))?;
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
    /// Line numbers for this note: None follows the setting.
    pub line_numbers: Option<bool>,
    /// Sidebar group (None = loose).
    pub group_id: Option<String>,
    /// Clock of the current content; the UI sends it back as `baseHlc`.
    pub content_hlc: Option<String>,
    /// Set on conflict copies: the note this copy came from, and where.
    pub conflict_of: Option<String>,
    pub conflict_device: Option<String>,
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
    #[serde(default)]
    pub line_numbers: Option<bool>,
    #[serde(default)]
    pub group_id: Option<String>,
    /// Content clock the editor started from. A save whose base is older than
    /// what's stored (e.g. sync changed the note meanwhile) becomes a conflict copy.
    #[serde(default)]
    pub base_hlc: Option<String>,
}

pub(crate) fn tags_by_note(conn: &Connection) -> rusqlite::Result<HashMap<String, Vec<String>>> {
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
                created_at, updated_at, opened_at, trashed_at, prev_status, has_images, syntax,
                json_extract(clocks, '$.content'), conflict_of, conflict_device, line_numbers, group_id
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
            content_hlc: r.get(15)?,
            conflict_of: r.get(16)?,
            conflict_device: r.get(17)?,
            line_numbers: r.get(18)?,
            group_id: r.get(19)?,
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

pub(crate) fn set_note_tags(tx: &Transaction<'_>, note_id: &str, tags: &[String], now: i64) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM note_tags WHERE note_id = ?1", [note_id])?;
    for name in tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
        let tag_id = ensure_tag(tx, name, now)?;
        tx.execute("INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?1, ?2)", params![note_id, tag_id])?;
    }
    Ok(())
}

fn index_note_links(tx: &Transaction<'_>, id: &str, links: &std::collections::BTreeSet<String>) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM note_links WHERE source_id = ?1", [id])?;
    let mut insert = tx.prepare_cached("INSERT INTO note_links (source_id, target_link) VALUES (?1, ?2)")?;
    for link in links {
        insert.execute(params![id, link])?;
    }
    Ok(())
}

fn backfill_content_index(tx: &Transaction<'_>) -> rusqlite::Result<()> {
    let mut stmt = tx.prepare(
        "SELECT id, format, content FROM notes
         WHERE instr(content, 'scratch-note://') > 0 OR (format = 'rich' AND instr(content, 'fileAttachment') > 0)",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let (id, format, content): (String, String, String) = (row.get(0)?, row.get(1)?, row.get(2)?);
        let index = crate::content_index::extract(&format, &content);
        index_note_links(tx, &id, &index.links)?;
        let names = index.filenames.into_iter().collect::<Vec<_>>().join("\n");
        tx.execute("UPDATE notes_fts SET attachments = ?2 WHERE id = ?1", params![id, names])?;
    }
    Ok(())
}

pub(crate) fn index_note(
    tx: &Transaction<'_>, id: &str, title: &str, body: &str, tags: &str, changed_content: Option<(&str, &str)>,
) -> rusqlite::Result<()> {
    let attachments = if let Some((format, content)) = changed_content {
        let index = crate::content_index::extract(format, content);
        index_note_links(tx, id, &index.links)?;
        index.filenames.into_iter().collect::<Vec<_>>().join("\n")
    } else {
        tx.query_row("SELECT attachments FROM notes_fts WHERE id = ?1", [id], |r| r.get(0)).optional()?.unwrap_or_default()
    };
    tx.execute("DELETE FROM notes_fts WHERE id = ?1", [id])?;
    tx.execute(
        "INSERT INTO notes_fts (id, title, body, tags, attachments) VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, title, body, tags, attachments],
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

/// This device's id (created once, stored in the library).
pub fn device_id(conn: &Connection) -> rusqlite::Result<String> {
    if let Some(id) = get_kv(conn, "device_id")? {
        return Ok(id);
    }
    use sha2::{Digest, Sha256};
    let seed = format!(
        "{}|{}|{:?}",
        std::env::var("COMPUTERNAME").unwrap_or_default(),
        std::process::id(),
        std::time::SystemTime::now()
    );
    let id: String = Sha256::digest(seed.as_bytes()).iter().take(6).map(|b| format!("{b:02x}")).collect();
    set_kv(conn, "device_id", &id)?;
    Ok(id)
}

/// What the stored row looks like before a save (for change detection).
pub(crate) struct StoredNote {
    pub content: String,
    pub plain_text: String,
    pub format: String,
    pub syntax: Option<String>,
    pub has_images: bool,
    pub title: Option<String>,
    pub untitled_number: i64,
    pub status: String,
    pub prev_status: Option<String>,
    pub trashed_at: Option<i64>,
    pub pinned: bool,
    pub color: Option<String>,
    pub clocks: std::collections::BTreeMap<String, String>,
    pub tags: Vec<String>,
    /// Content clock last shared through sync (common ancestor).
    pub content_base: Option<String>,
    pub line_numbers: Option<bool>,
    pub group_id: Option<String>,
}

pub(crate) fn load_stored(conn: &Connection, id: &str) -> rusqlite::Result<Option<StoredNote>> {
    let row = conn
        .query_row(
            "SELECT content, plain_text, format, syntax, has_images, title, untitled_number, status, prev_status,
                    trashed_at, pinned, color, clocks, content_base, line_numbers, group_id FROM notes WHERE id = ?1",
            [id],
            |r| {
                Ok(StoredNote {
                    content: r.get(0)?,
                    plain_text: r.get(1)?,
                    format: r.get(2)?,
                    syntax: r.get(3)?,
                    has_images: r.get::<_, i64>(4)? != 0,
                    title: r.get(5)?,
                    untitled_number: r.get(6)?,
                    status: r.get(7)?,
                    prev_status: r.get(8)?,
                    trashed_at: r.get(9)?,
                    pinned: r.get::<_, i64>(10)? != 0,
                    color: r.get(11)?,
                    clocks: serde_json::from_str(&r.get::<_, String>(12)?).unwrap_or_default(),
                    tags: Vec::new(),
                    content_base: r.get(13)?,
                    line_numbers: r.get(14)?,
                    group_id: r.get(15)?,
                })
            },
        )
        .optional()?;
    let Some(mut s) = row else { return Ok(None) };
    s.tags = conn
        .prepare("SELECT t.name FROM note_tags nt JOIN tags t ON t.id = nt.tag_id WHERE nt.note_id = ?1 ORDER BY t.name COLLATE NOCASE")?
        .query_map([id], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    Ok(Some(s))
}

pub(crate) fn norm_tags(tags: &[String]) -> Vec<String> {
    let mut v: Vec<String> = tags.iter().map(|t| t.trim().to_lowercase()).filter(|t| !t.is_empty()).collect();
    v.sort();
    v.dedup();
    v
}

/// Same incoming text always maps to the same copy id, so a copy is never duplicated.
pub(crate) fn conflict_id(note_id: &str, content: &str) -> String {
    use sha2::{Digest, Sha256};
    let h = Sha256::digest(format!("{note_id}\u{0}{content}").as_bytes());
    format!("conflict-{}", h.iter().take(8).map(|b| format!("{b:02x}")).collect::<String>())
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn insert_conflict_copy(
    tx: &Transaction<'_>,
    copy_id: &str,
    of: &str,
    device: &str,
    title: &str,
    format: &str,
    content: &str,
    plain: &str,
    hlc: &str,
    now: i64,
) -> rusqlite::Result<bool> {
    let clocks = serde_json::to_string(&GROUPS.iter().map(|g| (g.to_string(), hlc.to_string())).collect::<std::collections::BTreeMap<_, _>>())
        .unwrap_or_else(|_| "{}".into());
    let n = tx.execute(
        "INSERT OR IGNORE INTO notes (id, title, untitled_number, format, content, plain_text, status, pinned, color,
                                      created_at, updated_at, opened_at, has_images, clocks, conflict_of, conflict_device, rev)
         VALUES (?1, ?2, 1, ?3, ?4, ?5, 'scratch', 0, 'orange', ?6, ?6, ?6, ?7, ?8, ?9, ?10, 1)",
        params![copy_id, title, format, content, plain, now, content.contains("\"type\":\"image\"") as i64, clocks, of, device],
    )?;
    if n > 0 {
        index_note(tx, copy_id, title, plain, "", Some((format, content)))?;
    }
    Ok(n > 0)
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveOutcome {
    /// Content clock of each saved note (the UI's next `baseHlc`).
    pub hlcs: HashMap<String, String>,
    /// Conflict copies created because a save was based on outdated text.
    pub conflicts: Vec<String>,
}

/// Upsert a batch of notes in one transaction, keep tags and the search index
/// in step, stamp clocks on changed field groups, and take a revision snapshot
/// when the rules say so.
pub fn save_notes(conn: &mut Connection, notes: &[NoteSave], now: i64) -> rusqlite::Result<SaveOutcome> {
    let node = device_id(conn)?;
    let tx = conn.transaction()?;
    let hlc = crate::hlc::tick(&tx, &node, now)?;
    let mut out = SaveOutcome::default();
    for original in notes {
        let mut n = original.clone();
        let prev = load_stored(&tx, &n.id)?;

        // A save from an editor that started from older text than what is stored
        // (sync or another window changed it meanwhile): keep the stored text and
        // save this one as a conflict copy, so neither is lost.
        if let (Some(p), Some(new_c), Some(base)) = (&prev, &n.content, &n.base_hlc) {
            let current = p.clocks.get("content").cloned().unwrap_or_default();
            if !current.is_empty() && &current != base && new_c != &p.content {
                let copy_id = conflict_id(&n.id, new_c);
                let title = format!("{} (conflict copy)", if n.search_title.is_empty() { "Note" } else { &n.search_title });
                if insert_conflict_copy(&tx, &copy_id, &n.id, "this PC", &title, &n.format, new_c, &n.plain_text, &hlc, now)? {
                    out.conflicts.push(copy_id);
                }
                n.content = None;
                n.plain_text = p.plain_text.clone();
                n.format = p.format.clone();
                n.syntax = p.syntax.clone();
                n.has_images = p.has_images;
            }
        }

        if let Some(new_content) = &n.content {
            auto_snapshot(&tx, &n, new_content, now)?;
        }

        let mut clocks = prev.as_ref().map(|p| p.clocks.clone()).unwrap_or_default();
        let mut bump = |g: &str| {
            clocks.insert(g.to_string(), hlc.clone());
        };
        match &prev {
            None => GROUPS.iter().for_each(|g| bump(g)),
            Some(p) => {
                if n.content.as_ref().is_some_and(|c| c != &p.content) || n.format != p.format || n.syntax != p.syntax {
                    bump("content");
                }
                if n.title != p.title || n.untitled_number != p.untitled_number {
                    bump("title");
                }
                if n.status != p.status || n.prev_status != p.prev_status || n.trashed_at != p.trashed_at {
                    bump("status");
                }
                if norm_tags(&n.tags) != norm_tags(&p.tags) {
                    bump("tags");
                }
                if n.pinned != p.pinned || n.color != p.color || n.line_numbers != p.line_numbers || n.group_id != p.group_id {
                    bump("style");
                }
            }
        }
        let clocks_json = serde_json::to_string(&clocks).unwrap_or_else(|_| "{}".into());

        tx.execute(
            "INSERT INTO notes (id, title, untitled_number, format, content, plain_text, status, pinned,
                                color, created_at, updated_at, opened_at, trashed_at, prev_status, has_images, syntax, clocks, line_numbers, group_id, rev)
             VALUES (?1, ?2, ?3, ?4, COALESCE(?5, ''), ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, 1)
             ON CONFLICT(id) DO UPDATE SET
                clocks = excluded.clocks,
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
                line_numbers = excluded.line_numbers,
                group_id = excluded.group_id,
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
                n.syntax,
                clocks_json,
                n.line_numbers,
                n.group_id
            ],
        )?;
        set_note_tags(&tx, &n.id, &n.tags, now)?;
        let title = if n.search_title.is_empty() { n.title.clone().unwrap_or_default() } else { n.search_title.clone() };
        let changed_content = n.content.as_deref()
            .filter(|content| prev.as_ref().is_none_or(|old| *content != old.content || n.format != old.format))
            .map(|content| (n.format.as_str(), content));
        index_note(&tx, &n.id, &title, &n.plain_text, &n.tags.join(" "), changed_content)?;
        out.hlcs.insert(n.id.clone(), clocks.get("content").cloned().unwrap_or_default());
    }
    tx.commit()?;
    Ok(out)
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
pub(crate) fn insert_revision(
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
    let node = device_id(conn)?;
    let tx = conn.transaction()?;
    let hlc = crate::hlc::tick(&tx, &node, now)?;
    for id in ids {
        purge_note(&tx, id)?;
        tx.execute(
            "INSERT OR REPLACE INTO tombstones (id, kind, deleted_at, hlc) VALUES (?1, 'note', ?2, ?3)",
            params![id, now, hlc],
        )?;
    }
    tx.commit()
}

/// Remove a note and everything hanging off it (no tombstone).
pub(crate) fn purge_note(tx: &Transaction<'_>, id: &str) -> rusqlite::Result<()> {
    tx.execute("DELETE FROM notes WHERE id = ?1", [id])?;
    tx.execute("DELETE FROM revisions WHERE note_id = ?1", [id])?;
    tx.execute("DELETE FROM note_tags WHERE note_id = ?1", [id])?;
    tx.execute("DELETE FROM notes_fts WHERE id = ?1", [id])?;
    Ok(())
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

// ───────────────────────────── Groups ─────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GroupInfo {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
}

pub fn list_groups(conn: &Connection) -> rusqlite::Result<Vec<GroupInfo>> {
    conn.prepare("SELECT id, name, color FROM note_groups WHERE deleted = 0 ORDER BY created_at, id")?
        .query_map([], |r| Ok(GroupInfo { id: r.get(0)?, name: r.get(1)?, color: r.get(2)? }))?
        .collect()
}

/// Create or update groups. Unchanged ones keep their clock, so saving what
/// sync just delivered doesn't send it straight back.
pub fn save_groups(conn: &mut Connection, groups: &[GroupInfo], now: i64) -> rusqlite::Result<()> {
    let node = device_id(conn)?;
    let tx = conn.transaction()?;
    for g in groups {
        let name = g.name.trim();
        let name = if name.is_empty() { "Group" } else { name };
        let prev: Option<(String, Option<String>, i64)> = tx
            .query_row("SELECT name, color, deleted FROM note_groups WHERE id = ?1", [&g.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .optional()?;
        if prev.as_ref().is_some_and(|(n, c, d)| n == name && *c == g.color && *d == 0) {
            continue;
        }
        let hlc = crate::hlc::tick(&tx, &node, now)?;
        tx.execute(
            "INSERT INTO note_groups (id, name, color, created_at, deleted, hlc) VALUES (?1, ?2, ?3, ?4, 0, ?5)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, deleted = 0, hlc = excluded.hlc",
            params![g.id, name, g.color, now, hlc],
        )?;
    }
    tx.commit()
}

/// Remove groups. Notes are untouched here: the UI moves them out first (and
/// those saves sync as ordinary note changes). The row stays as a marker so
/// the delete reaches other PCs.
pub fn delete_groups(conn: &mut Connection, ids: &[String], now: i64) -> rusqlite::Result<()> {
    let node = device_id(conn)?;
    let tx = conn.transaction()?;
    for id in ids {
        let hlc = crate::hlc::tick(&tx, &node, now)?;
        tx.execute("UPDATE note_groups SET deleted = 1, hlc = ?2 WHERE id = ?1 AND deleted = 0", params![id, hlc])?;
    }
    tx.commit()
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

pub fn set_tag_color(conn: &Connection, name: &str, color: Option<&str>, now: i64) -> rusqlite::Result<()> {
    let hlc = crate::hlc::tick(conn, &device_id(conn)?, now)?;
    conn.execute("UPDATE tags SET color = ?2, hlc = ?3 WHERE name = ?1", params![name, color, hlc])?;
    Ok(())
}

/// Mark the tag lists of these notes as changed (so renames/deletes sync).
fn bump_tags(tx: &Transaction<'_>, ids: &[String], now: i64) -> rusqlite::Result<()> {
    let hlc = crate::hlc::tick(tx, &device_id(tx)?, now)?;
    for id in ids {
        tx.execute("UPDATE notes SET clocks = json_set(clocks, '$.tags', ?2) WHERE id = ?1", params![id, hlc])?;
    }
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
    bump_tags(&tx, &affected, now)?;
    reindex_tags_for(&tx, &affected)?;
    tx.commit()
}

/// Remove a tag from every note and delete it. Notes themselves are untouched.
pub fn delete_tag(conn: &mut Connection, name: &str, now: i64) -> rusqlite::Result<()> {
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
    bump_tags(&tx, &affected, now)?;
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
    pub attachment_match: bool,
}

/// Turn what the user typed into a safe FTS5 query: every word must match,
/// as a prefix (so "subm" finds "Submarines").
pub fn fts_query(input: &str) -> Option<String> {
    let terms: Vec<String> = input
        .split_whitespace()
        .map(|w| w.chars().filter(|c| c.is_alphanumeric() || matches!(*c, '#' | '\'' | '-' | '.' | '_')).collect::<String>())
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .map(|w| format!("\"{}\"*", w.replace('"', "")))
        .collect();
    if terms.is_empty() { None } else { Some(terms.join(" ")) }
}

pub fn search(conn: &Connection, query: &str, include_archived: bool, include_trashed: bool, limit: i64) -> rusqlite::Result<Vec<SearchHit>> {
    let Some(q) = fts_query(query) else { return Ok(vec![]) };
    conn.prepare(
        "SELECT f.id,
                CASE WHEN instr(highlight(notes_fts, 4, char(1), char(2)), char(1)) > 0
                     THEN snippet(notes_fts, 4, char(1), char(2), '…', 16)
                     ELSE snippet(notes_fts, 2, char(1), char(2), '…', 14) END,
                instr(highlight(notes_fts, 4, char(1), char(2)), char(1)) > 0
         FROM notes_fts f JOIN notes n ON n.id = f.id
         WHERE notes_fts MATCH ?1
           AND (n.status != 'archived' OR ?2)
           AND (n.status != 'trashed' OR ?3)
         ORDER BY bm25(notes_fts, 0.0, 8.0, 1.0, 4.0, 3.0)
         LIMIT ?4",
    )?
    .query_map(params![q, include_archived, include_trashed, limit], |r| {
        Ok(SearchHit { id: r.get(0)?, snippet: r.get(1)?, attachment_match: r.get(2)? })
    })?
    .collect()
}

/// One source per matching note, even if it links to more than one target.
pub fn list_backlinks(conn: &Connection, targets: &[String]) -> rusqlite::Result<Vec<String>> {
    let targets = serde_json::to_string(targets).map_err(|err| rusqlite::Error::ToSqlConversionFailure(Box::new(err)))?;
    conn.prepare(
        "SELECT DISTINCT n.id
         FROM json_each(?1) AS wanted
         JOIN note_links l ON l.target_link = wanted.value
         JOIN notes n ON n.id = l.source_id
         WHERE n.status != 'trashed'
         ORDER BY n.updated_at DESC, n.id",
    )?.query_map([targets], |row| row.get(0))?.collect()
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
            line_numbers: None,
            group_id: None,
            base_hlc: None,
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
    fn indexes_links_and_attachment_filenames_and_updates_them_with_content() {
        let mut c = mem();
        c.pragma_update(None, "foreign_keys", "ON").unwrap();
        let target = "scratch-note://personal/target".to_string();
        let other = "scratch-note://work/target".to_string();
        let document = r#"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Brief","marks":[{"type":"link","attrs":{"href":"scratch-note://personal/target"}}]}]},{"type":"fileAttachment","attrs":{"name":"Budget.Q4_Review.xlsx"}}]}"#;
        let mut rich = note("rich", Some(document));
        rich.format = "rich".into();
        rich.plain_text = "Brief".into();
        save_notes(&mut c, &[note("target", Some("Target")), rich.clone(), note("plain", Some("(scratch-note://personal/target)"))], 2_000).unwrap();

        assert_eq!(list_backlinks(&c, &[target.clone(), other]).unwrap(), vec!["plain", "rich"]);
        let found = search(&c, "Budget.Q4_Review.xlsx", false, false, 5).unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].id, "rich");
        assert!(found[0].attachment_match);
        assert!(found[0].snippet.contains("Budget.Q4_Review.xlsx"));

        rich.content = None; // metadata-only save keeps derived fields
        rich.title = Some("Renamed".into());
        save_notes(&mut c, &[rich.clone()], 3_000).unwrap();
        assert_eq!(search(&c, "Review.xlsx", false, false, 5).unwrap().len(), 1);
        delete_notes(&mut c, &["target".into()], 3_500).unwrap();
        assert_eq!(list_backlinks(&c, &[target.clone()]).unwrap().len(), 2);

        rich.content = Some(r#"{"type":"doc","content":[{"type":"paragraph"}]}"#.into());
        rich.plain_text.clear();
        save_notes(&mut c, &[rich], 4_000).unwrap();
        assert!(search(&c, "Budget", false, false, 5).unwrap().is_empty());
        assert_eq!(list_backlinks(&c, &[target.clone()]).unwrap(), vec!["plain"]);
        delete_notes(&mut c, &["plain".into()], 5_000).unwrap();
        assert!(list_backlinks(&c, &[target]).unwrap().is_empty());
    }

    #[test]
    fn migrates_v6_and_backfills_derived_content() {
        let c = Connection::open_in_memory().unwrap();
        for schema in [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5, SCHEMA_V6] {
            c.execute_batch(schema).unwrap();
        }
        c.pragma_update(None, "user_version", 6).unwrap();
        let body = "scratch-note://personal/old-target";
        c.execute(
            "INSERT INTO notes (id, format, content, plain_text, status, created_at, updated_at, opened_at)
             VALUES ('old', 'plain', ?1, ?1, 'scratch', 0, 0, 0)", [body],
        ).unwrap();
        c.execute("INSERT INTO notes_fts (id, title, body, tags) VALUES ('old', 'Old title', ?1, '')", [body]).unwrap();
        migrate(&c, None).unwrap();
        assert_eq!(list_backlinks(&c, &[body.into()]).unwrap(), vec!["old"]);
        assert_eq!(search(&c, "old title", false, false, 5).unwrap().len(), 1);
    }

    #[test]
    fn appending_is_atomic_and_a_retry_does_not_duplicate_content() {
        let mut c = mem();
        save_notes(&mut c, &[note("capture", Some("new text")), note("destination", Some("old text"))], 1_000).unwrap();
        assert!(crate::capture_append::append(&mut c, "capture", "missing", 1_100).is_err());
        assert_eq!(load_stored(&c, "capture").unwrap().unwrap().status, "scratch");

        crate::capture_append::append(&mut c, "capture", "destination", 2_000).unwrap();
        crate::capture_append::append(&mut c, "capture", "destination", 3_000).unwrap();
        assert_eq!(load_stored(&c, "destination").unwrap().unwrap().content, "old text\n\nnew text");
        assert_eq!(load_stored(&c, "capture").unwrap().unwrap().status, "trashed");
        assert_eq!(revs(&c), vec![("before-append".into(), "old text".into())]);
    }

    #[test]
    fn media_capture_keeps_its_file_and_does_not_modify_a_plain_destination() {
        let mut c = mem();
        let attachment = r#"{"type":"doc","content":[{"type":"fileAttachment","attrs":{"name":"Spec Sheet.pdf"}}]}"#;
        let mut source = note("capture", Some(attachment));
        source.format = "rich".into();
        source.plain_text.clear();
        let mut rich = note("rich", Some(r#"{"type":"doc","content":[{"type":"paragraph"}]}"#));
        rich.format = "rich".into();
        rich.plain_text.clear();
        save_notes(&mut c, &[source, rich, note("plain", Some("notes"))], 1_000).unwrap();

        assert!(crate::capture_append::append(&mut c, "capture", "plain", 2_000).is_err());
        assert_eq!(load_stored(&c, "plain").unwrap().unwrap().content, "notes");
        assert_eq!(load_stored(&c, "capture").unwrap().unwrap().content, attachment);
        crate::capture_append::append(&mut c, "capture", "rich", 3_000).unwrap();
        let matches = search(&c, "Spec Sheet.pdf", false, false, 5).unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].id, "rich");
        assert!(matches[0].attachment_match);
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

        delete_tag(&mut c, "Reference", 2).unwrap();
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
    fn migrates_v4_to_v5_keeping_notes() {
        let dir = std::env::temp_dir().join(format!("scratch-mig5-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("notes.db");
        let _ = std::fs::remove_file(&path);
        {
            let c = Connection::open(&path).unwrap();
            for s in [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4] {
                c.execute_batch(s).unwrap();
            }
            c.pragma_update(None, "user_version", 4).unwrap();
            c.execute(
                "INSERT INTO notes (id, format, content, plain_text, status, created_at, updated_at, opened_at)
                 VALUES ('old', 'plain', 'kept text', 'kept text', 'scratch', 0, 0, 0)",
                [],
            )
            .unwrap();
        }
        let c = open(&path).unwrap();
        let idx = load_index(&c).unwrap();
        assert_eq!(idx[0].line_numbers, None, "existing notes follow the setting");
        assert_eq!(load_contents(&c, &["old".into()]).unwrap()["old"], "kept text");
        assert!(path.with_extension(format!("pre-v{SCHEMA_VERSION}.bak")).exists());
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrates_v5_to_v6_keeping_notes() {
        let dir = std::env::temp_dir().join(format!("scratch-mig6-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("notes.db");
        let _ = std::fs::remove_file(&path);
        {
            let c = Connection::open(&path).unwrap();
            for s in [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5] {
                c.execute_batch(s).unwrap();
            }
            c.pragma_update(None, "user_version", 5).unwrap();
            c.execute(
                "INSERT INTO notes (id, format, content, plain_text, status, created_at, updated_at, opened_at, line_numbers)
                 VALUES ('old', 'plain', 'kept text', 'kept text', 'scratch', 0, 0, 0, 1)",
                [],
            )
            .unwrap();
        }
        let c = open(&path).unwrap();
        let idx = load_index(&c).unwrap();
        assert_eq!(idx[0].group_id, None, "existing notes start loose");
        assert_eq!(idx[0].line_numbers, Some(true));
        assert_eq!(load_contents(&c, &["old".into()]).unwrap()["old"], "kept text");
        assert!(list_groups(&c).unwrap().is_empty());
        assert!(path.with_extension(format!("pre-v{SCHEMA_VERSION}.bak")).exists());
        drop(c);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn groups_save_rename_and_delete() {
        let mut c = mem();
        let g = GroupInfo { id: "g1".into(), name: "  Projects ".into(), color: Some("teal".into()) };
        save_groups(&mut c, &[g.clone()], 1_000).unwrap();
        assert_eq!(list_groups(&c).unwrap()[0].name, "Projects", "trimmed");
        let clock = |c: &Connection| c.query_row("SELECT hlc FROM note_groups WHERE id = 'g1'", [], |r| r.get::<_, String>(0)).unwrap();
        let first = clock(&c);
        save_groups(&mut c, &[GroupInfo { name: "Projects".into(), ..g.clone() }], 2_000).unwrap();
        assert_eq!(clock(&c), first, "no change, no new clock");
        save_groups(&mut c, &[GroupInfo { color: None, ..g.clone() }], 3_000).unwrap();
        assert_ne!(clock(&c), first);

        // Membership is a style change on the note, so it syncs.
        save_notes(&mut c, &[note("a", Some("x"))], 1_000).unwrap();
        let before = load_stored(&c, "a").unwrap().unwrap().clocks["style"].clone();
        let mut n = note("a", None);
        n.group_id = Some("g1".into());
        save_notes(&mut c, &[n], 4_000).unwrap();
        let s = load_stored(&c, "a").unwrap().unwrap();
        assert_eq!(s.group_id.as_deref(), Some("g1"));
        assert_ne!(s.clocks["style"], before);
        assert_eq!(load_index(&c).unwrap()[0].group_id.as_deref(), Some("g1"));

        delete_groups(&mut c, &["g1".into()], 5_000).unwrap();
        assert!(list_groups(&c).unwrap().is_empty());
        assert_eq!(load_contents(&c, &["a".into()]).unwrap()["a"], "x", "deleting a group never touches notes");
    }

    #[test]
    fn saves_per_note_line_numbers() {
        let mut c = mem();
        save_notes(&mut c, &[note("a", Some("x"))], 1_000).unwrap();
        let before = load_stored(&c, "a").unwrap().unwrap().clocks["style"].clone();
        let mut n = note("a", None);
        n.line_numbers = Some(true);
        save_notes(&mut c, &[n], 2_000).unwrap();
        let s = load_stored(&c, "a").unwrap().unwrap();
        assert_eq!(s.line_numbers, Some(true));
        assert_ne!(s.clocks["style"], before, "a style change, so it syncs");
        assert_eq!(load_index(&c).unwrap()[0].line_numbers, Some(true));
        let mut off = note("a", None);
        off.line_numbers = Some(false);
        save_notes(&mut c, &[off], 3_000).unwrap();
        assert_eq!(load_stored(&c, "a").unwrap().unwrap().line_numbers, Some(false));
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
