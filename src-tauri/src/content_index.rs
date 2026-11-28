//! Derive searchable attachment names and outbound note links from stored content.

use std::collections::BTreeSet;

use serde_json::Value;

const NOTE_LINK_PREFIX: &str = "scratch-note://";

pub(crate) fn valid_note_link(link: &str) -> bool {
    let Some((library, id)) = link.strip_prefix(NOTE_LINK_PREFIX).and_then(|path| path.split_once('/')) else { return false };
    [library, id].into_iter().all(|part| {
        !part.is_empty() && part.len() <= 128 && part.bytes().all(id_byte)
    })
}

fn id_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'
}

pub(crate) fn plain_link_spans(content: &str) -> impl Iterator<Item = (usize, usize)> + '_ {
    content.match_indices(NOTE_LINK_PREFIX).filter_map(|(start, _)| {
        if start > 0 && id_byte(content.as_bytes()[start - 1]) { return None; }
        let path_start = start + NOTE_LINK_PREFIX.len();
        let path = &content[path_start..];
        let library_len = path.bytes().take_while(|&byte| id_byte(byte)).count();
        if path.as_bytes().get(library_len) != Some(&b'/') { return None; }
        let id_start = path_start + library_len + 1;
        let id_len = content[id_start..].bytes().take_while(|&byte| id_byte(byte)).count();
        let end = id_start + id_len;
        (!matches!(content.as_bytes().get(end), Some(b'/' | b'?' | b'#'))
            && valid_note_link(&content[start..end])).then_some((start, end))
    })
}

#[derive(Default)]
pub(crate) struct ContentIndex {
    pub links: BTreeSet<String>,
    pub filenames: BTreeSet<String>,
    pub has_media: bool,
}

fn visit_node(node: &Value, index: &mut ContentIndex) {
    if matches!(node["type"].as_str(), Some("image" | "fileAttachment")) {
        index.has_media = true;
    }
    if node["type"] == "fileAttachment" {
        if let Some(name) = node["attrs"]["name"].as_str().filter(|name| !name.trim().is_empty()) {
            index.filenames.insert(name.to_string());
        }
    }
    if let Some(marks) = node["marks"].as_array() {
        for mark in marks.iter().filter(|mark| mark["type"] == "link") {
            if let Some(link) = mark["attrs"]["href"].as_str().filter(|link| valid_note_link(link)) {
                index.links.insert(link.to_string());
            }
        }
    }
    if let Some(children) = node["content"].as_array() {
        for child in children {
            visit_node(child, index);
        }
    }
}

pub(crate) fn extract(format: &str, content: &str) -> ContentIndex {
    let mut index = ContentIndex::default();
    if format == "rich" {
        if !content.contains(NOTE_LINK_PREFIX) && !content.contains("fileAttachment") && !content.contains("\"image\"") {
            return index;
        }
        if let Ok(doc) = serde_json::from_str::<Value>(content) {
            visit_node(&doc, &mut index);
        }
    } else {
        for (start, end) in plain_link_spans(content) {
            index.links.insert(content[start..end].to_string());
        }
    }
    index
}
