use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::{content_index, db, hlc};

fn blocks(content: &str) -> Result<Vec<Value>, String> {
    let document: Value = serde_json::from_str(content).map_err(|_| "This note's rich-text document could not be read.")?;
    if document["type"] != "doc" {
        return Err("This note's rich-text document could not be read.".into());
    }
    Ok(document["content"].as_array().cloned().unwrap_or_default())
}

fn join_text(first: &str, second: &str) -> String {
    if first.is_empty() { return second.into(); }
    if second.is_empty() { return first.into(); }
    format!("{first}\n\n{second}")
}

fn plain_blocks(text: &str) -> Vec<Value> {
    text.lines().map(|line| {
        let mut inline = Vec::new();
        let mut last = 0;
        for (start, end) in content_index::plain_link_spans(line) {
            if start > last { inline.push(json!({ "type": "text", "text": &line[last..start] })); }
            let href = &line[start..end];
            inline.push(json!({ "type": "text", "text": href, "marks": [{ "type": "link", "attrs": { "href": href } }] }));
            last = end;
        }
        if last < line.len() { inline.push(json!({ "type": "text", "text": &line[last..] })); }
        if inline.is_empty() { json!({ "type": "paragraph" }) }
        else { json!({ "type": "paragraph", "content": inline }) }
    }).collect()
}

/// The append result, source Trash status and retry marker commit together.
pub(crate) fn append(conn: &mut Connection, source_id: &str, destination_id: &str, now: i64) -> Result<(), String> {
    if source_id == destination_id {
        return Err("Choose a different destination note.".into());
    }
    let device = db::device_id(conn).map_err(|err| err.to_string())?;
    let tx = conn.transaction().map_err(|err| err.to_string())?;
    let remembered: Option<String> = tx.query_row(
        "SELECT destination_id FROM capture_appends WHERE source_id = ?1", [source_id], |row| row.get(0),
    ).optional().map_err(|err| err.to_string())?;
    if let Some(previous) = remembered {
        return if previous == destination_id { Ok(()) } else { Err("This capture was already appended to another note.".into()) };
    }
    let source = db::load_stored(&tx, source_id).map_err(|err| err.to_string())?
        .filter(|note| note.status == "scratch").ok_or("This capture is no longer an available scratchpad.")?;
    let destination = db::load_stored(&tx, destination_id).map_err(|err| err.to_string())?
        .filter(|note| note.status != "trashed").ok_or("The destination note is unavailable. Your capture is still open.")?;
    let source_index = content_index::extract(&source.format, &source.content);
    if source.plain_text.trim().is_empty() && !source_index.has_media {
        return Err("The capture is empty.".into());
    }

    let mut appended_text = source.plain_text.clone();
    let content = if destination.format == "rich" {
        let mut destination_blocks = blocks(&destination.content)?;
        if destination_blocks.len() == 1 && destination_blocks[0] == json!({ "type": "paragraph" }) {
            destination_blocks.clear();
        }
        if !destination_blocks.is_empty() {
            destination_blocks.push(json!({ "type": "paragraph" }));
        }
        destination_blocks.extend(if source.format == "rich" { blocks(&source.content)? } else { plain_blocks(&source.content) });
        json!({ "type": "doc", "content": destination_blocks }).to_string()
    } else {
        if source_index.has_media {
            return Err("Choose a rich-text note to keep the images and attachments in this capture.".into());
        }
        for link in &source_index.links {
            if !appended_text.contains(link) {
                appended_text = join_text(&appended_text, link);
            }
        }
        join_text(&destination.content, &appended_text)
    };
    let plain = if destination.format == "plain" { content.clone() } else { join_text(&destination.plain_text, &appended_text) };
    let shown = destination.title.clone().unwrap_or_else(|| plain.lines().find(|line| !line.trim().is_empty()).unwrap_or_default().chars().take(80).collect());
    let clock = hlc::tick(&tx, &device, now).map_err(|err| err.to_string())?;
    db::insert_revision(&tx, destination_id, now, "before-append", None, destination.title.as_deref(),
        &destination.format, &destination.content, &destination.plain_text).map_err(|err| err.to_string())?;
    tx.execute(
        "UPDATE notes SET content = ?2, plain_text = ?3, has_images = ?4, updated_at = ?5,
                          clocks = json_set(clocks, '$.content', ?6), rev = rev + 1 WHERE id = ?1",
        params![destination_id, content, plain, destination.has_images || source.has_images, now, clock],
    ).map_err(|err| err.to_string())?;
    db::index_note(&tx, destination_id, &shown, &plain, &destination.tags.join(" "), Some((&destination.format, &content)))
        .map_err(|err| err.to_string())?;
    tx.execute(
        "UPDATE notes SET status = 'trashed', prev_status = 'scratch', trashed_at = ?2,
                          clocks = json_set(clocks, '$.status', ?3), rev = rev + 1 WHERE id = ?1",
        params![source_id, now, clock],
    ).map_err(|err| err.to_string())?;
    tx.execute("INSERT INTO capture_appends (source_id, destination_id) VALUES (?1, ?2)", params![source_id, destination_id])
        .map_err(|err| err.to_string())?;
    tx.commit().map_err(|err| err.to_string())
}
