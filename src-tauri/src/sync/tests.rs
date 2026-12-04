//! Two simulated devices ("odin", "bahamut") syncing through a shared folder,
//! exercising the full pipeline: export, upload, list, download, merge,
//! attachments, publish bookkeeping.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};

use super::commands::{run_sync, SyncConfig};
use super::folder::Folder;
use super::provider::Provider;
use super::{decide, Decision};
use crate::db::{self, NoteSave};
use crate::AppState;

fn root(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("scratch-sync-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(d.join("shared")).unwrap();
    d
}

fn device(root: &Path, id: &str, library: &str) -> AppState {
    let lib = root.join(id).join(library);
    std::fs::create_dir_all(lib.join("attachments")).unwrap();
    let conn = db::open(&lib.join("notes.db")).unwrap();
    db::set_kv(&conn, "device_id", id).unwrap();
    db::set_kv(&conn, "device_name", &id.to_uppercase()).unwrap();
    let cfg = SyncConfig { provider: "folder".into(), folder: Some(root.join("shared").display().to_string()), ..Default::default() };
    db::set_kv(&conn, "sync_config", &serde_json::to_string(&cfg).unwrap()).unwrap();
    AppState { db: Mutex::new(conn), data_dir: root.join(id), library: RwLock::new((library.to_string(), lib)), library_operation: Mutex::new(()) }
}

fn note(id: &str, text: &str, now: i64) -> NoteSave {
    NoteSave {
        id: id.into(),
        title: None,
        untitled_number: 1,
        format: "plain".into(),
        content: Some(text.into()),
        plain_text: text.into(),
        status: "scratch".into(),
        pinned: false,
        color: None,
        created_at: now,
        updated_at: now,
        opened_at: now,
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

fn save(s: &AppState, n: NoteSave, now: i64) {
    db::save_notes(&mut s.db.lock().unwrap(), &[n], now).unwrap();
}

fn stored(s: &AppState, id: &str) -> Option<db::StoredNote> {
    db::load_stored(&s.db.lock().unwrap(), id).unwrap()
}

fn content(s: &AppState, id: &str) -> Option<String> {
    stored(s, id).map(|n| n.content)
}

fn ids(s: &AppState) -> Vec<String> {
    let mut v: Vec<String> = db::load_index(&s.db.lock().unwrap()).unwrap().into_iter().map(|m| m.id).collect();
    v.sort();
    v
}

fn sync(s: &AppState) -> super::commands::SyncReport {
    run_sync(s).unwrap()
}

/// Edit a note as the UI would: starting from what's stored.
fn edit(s: &AppState, id: &str, text: &str, now: i64) {
    let mut n = note(id, text, now);
    let st = stored(s, id).unwrap();
    n.title = st.title.clone();
    n.status = st.status.clone();
    n.tags = st.tags.clone();
    n.base_hlc = st.clocks.get("content").cloned();
    save(s, n, now);
}

#[test]
fn decisions() {
    use Decision::*;
    assert_eq!(decide("5", Some("5"), "5", Some("5")), Same);
    assert_eq!(decide("1", Some("1"), "2", Some("1")), TakeRemote); // remote built on ours
    assert_eq!(decide("2", Some("1"), "1", Some("1")), KeepLocal); // we built on remote's
    assert_eq!(decide("1", Some("1"), "2", Some("2")), TakeRemote); // both published: newest
    assert_eq!(decide("2", Some("2"), "1", Some("1")), KeepLocal); // stale remote never regresses us
    assert_eq!(decide("3", Some("1"), "4", Some("1")), Conflict); // both edited from the same base
    assert_eq!(decide("3", None, "4", None), Conflict);
    assert_eq!(decide("3", Some("2"), "1", Some("1")), KeepLocal); // remote older than our base
}

#[test]
fn new_notes_and_edits_travel_both_ways() {
    let r = root("travel");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    save(&odin, note("a", "meal ideas", 1_000), 1_000);
    sync(&odin);
    let rep = sync(&baha);
    assert_eq!(rep.changed, vec!["a"]);
    assert_eq!(content(&baha, "a").as_deref(), Some("meal ideas"));

    edit(&baha, "a", "meal ideas + teriyaki", 2_000);
    sync(&baha);
    sync(&odin);
    assert_eq!(content(&odin, "a").as_deref(), Some("meal ideas + teriyaki"));
    // The text that sync replaced on Odin was kept as a version.
    let reasons: Vec<String> = odin.db.lock().unwrap().prepare("SELECT reason FROM revisions WHERE note_id='a'").unwrap()
        .query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap();
    assert!(reasons.contains(&"before-sync".to_string()));

    // Nothing changed → after one bookkeeping round, no more uploads.
    sync(&odin);
    assert!(!sync(&odin).uploaded);
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn concurrent_edits_keep_both_and_converge() {
    let r = root("conflict");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    save(&odin, note("a", "base", 1_000), 1_000);
    sync(&odin);
    sync(&baha);
    // Both edit offline from the same version; Bahamut's edit is later.
    edit(&odin, "a", "odin version", 2_000);
    edit(&baha, "a", "bahamut version", 3_000);
    sync(&odin);
    let rep = sync(&baha);
    assert_eq!(rep.conflicts.len(), 1);
    sync(&odin);
    sync(&baha);

    for dev in [&odin, &baha] {
        assert_eq!(content(dev, "a").as_deref(), Some("bahamut version"), "newer edit wins on both");
        let all = ids(dev);
        assert_eq!(all.len(), 2, "one conflict copy, not duplicated: {all:?}");
        let copy = all.iter().find(|i| i.starts_with("conflict-")).unwrap();
        let c = stored(dev, copy).unwrap();
        assert_eq!(c.content, "odin version");
        assert!(c.title.unwrap().contains("conflict copy from ODIN"));
    }
    assert_eq!(ids(&odin), ids(&baha));
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn a_relayed_revision_does_not_conflict_with_a_newer_edit_from_its_author() {
    let r = root("relayed-while-editing");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    save(&odin, note("a", "first draft", 1_000), 1_000);
    sync(&odin);
    sync(&baha);

    edit(&odin, "a", "second draft is being uploaded", 2_000);
    let in_flight = super::export(&odin.db.lock().unwrap(), &odin.lib_dir(), "personal", 2_000).unwrap();
    let previous_base = stored(&odin, "a").unwrap().content_base;
    let second_clock = in_flight.notes[0].clocks["content"].clone();
    let latest = "third draft typed while uploading the previous one";
    edit(&odin, "a", latest, 3_000);
    let folder = Folder::new(r.join("shared").to_str().unwrap(), "personal").unwrap();
    folder.upload_device("odin", "ODIN", &super::encode(&in_flight).unwrap()).unwrap();
    super::mark_published(&mut odin.db.lock().unwrap(), &in_flight).unwrap();
    assert_eq!(stored(&odin, "a").unwrap().content_base, previous_base);

    // Bahamut only downloads and relays the second Odin revision.
    assert!(sync(&baha).uploaded);
    assert_eq!(stored(&baha, "a").unwrap().clocks["content"], second_clock);
    assert!(sync(&odin).conflicts.is_empty());
    assert!(sync(&baha).conflicts.is_empty());
    for dev in [&odin, &baha] {
        assert_eq!(ids(dev), vec!["a"]);
        assert_eq!(content(dev, "a").as_deref(), Some(latest));
    }
}

#[test]
fn line_numbers_travel_with_the_note() {
    let r = root("lines");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    save(&odin, note("a", "one\ntwo", 1_000), 1_000);
    sync(&odin);
    sync(&baha);
    assert_eq!(stored(&baha, "a").unwrap().line_numbers, None);
    let mut on = note("a", "one\ntwo", 2_000);
    on.content = None;
    on.line_numbers = Some(true);
    save(&odin, on, 2_000);
    edit(&baha, "a", "one\ntwo\nthree", 3_000);
    sync(&odin);
    sync(&baha);
    sync(&odin);
    for dev in [&odin, &baha] {
        let n = stored(dev, "a").unwrap();
        assert_eq!(n.line_numbers, Some(true));
        assert_eq!(n.content, "one\ntwo\nthree", "text edit on the other PC kept too");
        assert_eq!(ids(dev).len(), 1, "no conflict copy");
    }
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn title_and_content_changes_merge_without_conflict() {
    let r = root("groups");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    save(&odin, note("a", "text", 1_000), 1_000);
    sync(&odin);
    sync(&baha);
    let mut renamed = note("a", "text", 2_000);
    renamed.title = Some("Dyes".into());
    renamed.tags = vec!["FFXIV".into()];
    renamed.content = None;
    save(&odin, renamed, 2_000);
    edit(&baha, "a", "text with #8D99AE", 3_000);
    sync(&odin);
    sync(&baha);
    sync(&odin);
    for dev in [&odin, &baha] {
        let n = stored(dev, "a").unwrap();
        assert_eq!(n.title.as_deref(), Some("Dyes"));
        assert_eq!(n.tags, vec!["FFXIV"]);
        assert_eq!(n.content, "text with #8D99AE");
        assert_eq!(ids(dev).len(), 1, "no conflict copy");
    }
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn rebuilds_backlinks_after_remote_edits() {
    let r = root("backlinks");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    let link = "scratch-note://personal/target";
    save(&odin, note("source", link, 1_000), 1_000);
    sync(&odin);
    sync(&baha);
    assert_eq!(db::list_backlinks(&baha.db.lock().unwrap(), &[link.into()]).unwrap(), vec!["source"]);
    edit(&odin, "source", "link removed", 2_000);
    sync(&odin);
    sync(&baha);
    assert!(db::list_backlinks(&baha.db.lock().unwrap(), &[link.into()]).unwrap().is_empty());
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn deletes_travel_but_never_eat_newer_edits() {
    let r = root("delete");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    save(&odin, note("gone", "delete me", 1_000), 1_000);
    save(&odin, note("kept", "edit me", 1_000), 1_000);
    sync(&odin);
    sync(&baha);

    db::delete_notes(&mut odin.db.lock().unwrap(), &["gone".into(), "kept".into()], 2_000).unwrap();
    edit(&baha, "kept", "edited after the delete", 3_000);
    sync(&odin);
    sync(&baha);
    sync(&odin);

    for dev in [&odin, &baha] {
        assert!(content(dev, "gone").is_none(), "permanent delete travels");
        assert!(content(dev, "kept").is_none());
        let rescued: Vec<String> = ids(dev).into_iter().filter(|i| i.starts_with("rescued-")).collect();
        assert_eq!(rescued.len(), 1, "the later edit survives as a new note");
        assert_eq!(content(dev, &rescued[0]).as_deref(), Some("edited after the delete"));
    }
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn attachments_follow_their_notes() {
    let r = root("att");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    let bytes = b"fake png bytes";
    let name = crate::attachments::store(&odin, bytes, "png").unwrap();
    let mut n = note("img", &format!("{{\"type\":\"image\",\"attrs\":{{\"src\":\"att:{name}\"}}}}"), 1_000);
    n.format = "rich".into();
    save(&odin, n, 1_000);
    let up = sync(&odin);
    assert_eq!(up.attachments_up, 1);
    let down = sync(&baha);
    assert_eq!(down.attachments_down, 1);
    assert_eq!(std::fs::read(baha.attachments_dir().join(&name)).unwrap(), bytes);
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn stale_editor_saves_become_conflict_copies() {
    let r = root("stale");
    let odin = device(&r, "odin", "personal");
    save(&odin, note("a", "v1", 1_000), 1_000);
    let base = stored(&odin, "a").unwrap().clocks["content"].clone();
    edit(&odin, "a", "v2 (e.g. arrived by sync)", 2_000);
    // An editor that still had v1 saves its own change:
    let mut stale = note("a", "v1 plus my typing", 3_000);
    stale.base_hlc = Some(base);
    let out = db::save_notes(&mut odin.db.lock().unwrap(), &[stale], 3_000).unwrap();
    assert_eq!(out.conflicts.len(), 1);
    assert_eq!(content(&odin, "a").as_deref(), Some("v2 (e.g. arrived by sync)"));
    assert_eq!(content(&odin, &out.conflicts[0]).as_deref(), Some("v1 plus my typing"));
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn libraries_never_mix() {
    let r = root("libs");
    let personal = device(&r, "odin", "personal");
    let work = device(&r, "odin-w", "work");
    save(&personal, note("p", "personal note", 1_000), 1_000);
    save(&work, note("w", "work note", 1_000), 1_000);
    sync(&personal);
    sync(&work);
    let other_personal = device(&r, "bahamut", "personal");
    sync(&other_personal);
    assert_eq!(ids(&other_personal), vec!["p"]);
    let _ = std::fs::remove_dir_all(&r);
}

#[test]
fn groups_and_membership_follow_the_notes() {
    let r = root("sidebar-groups");
    let (odin, baha) = (device(&r, "odin", "personal"), device(&r, "bahamut", "personal"));
    let g = |name: &str, color: Option<&str>| db::GroupInfo { id: "g1".into(), name: name.into(), color: color.map(Into::into) };
    db::save_groups(&mut odin.db.lock().unwrap(), &[g("Projects", Some("teal"))], 1_000).unwrap();
    let mut a = note("a", "job notes", 1_000);
    a.group_id = Some("g1".into());
    save(&odin, a, 1_000);
    sync(&odin);
    let rep = sync(&baha);
    assert!(rep.groups_changed);
    assert_eq!(db::list_groups(&baha.db.lock().unwrap()).unwrap(), vec![g("Projects", Some("teal"))]);
    assert_eq!(stored(&baha, "a").unwrap().group_id.as_deref(), Some("g1"));

    // Renamed on Bahamut → Odin. Saving the same thing again changes nothing.
    db::save_groups(&mut baha.db.lock().unwrap(), &[g("Project plans", Some("teal"))], 2_000).unwrap();
    sync(&baha);
    assert!(sync(&odin).groups_changed);
    assert_eq!(db::list_groups(&odin.db.lock().unwrap()).unwrap()[0].name, "Project plans");
    db::save_groups(&mut odin.db.lock().unwrap(), &[g("Project plans", Some("teal"))], 3_000).unwrap();
    sync(&odin);
    assert!(!sync(&baha).groups_changed, "an unchanged save doesn't bounce back");

    // Ungrouped on Odin: the note leaves the group and the group goes everywhere.
    let mut loose = note("a", "job notes", 4_000);
    loose.content = None;
    save(&odin, loose, 4_000);
    db::delete_groups(&mut odin.db.lock().unwrap(), &["g1".into()], 4_000).unwrap();
    sync(&odin);
    sync(&baha);
    assert!(db::list_groups(&baha.db.lock().unwrap()).unwrap().is_empty());
    let b = stored(&baha, "a").unwrap();
    assert_eq!(b.group_id, None);
    assert_eq!(b.content, "job notes", "the note itself is untouched");
    let _ = std::fs::remove_dir_all(&r);
}
