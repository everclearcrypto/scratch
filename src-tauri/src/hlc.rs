//! Hybrid logical clocks: `<wall ms, 13 digits>:<counter, 4 digits>:<device>`.
//! Zero-padded so plain string comparison orders them; the device id breaks
//! ties, so two devices never produce the same clock.

use rusqlite::{Connection, OptionalExtension};

pub fn format(wall: i64, counter: u32, node: &str) -> String {
    format!("{wall:013}:{counter:04}:{node}")
}

pub fn parse(s: &str) -> Option<(i64, u32)> {
    let mut it = s.splitn(3, ':');
    let wall = it.next()?.parse().ok()?;
    let counter = it.next()?.parse().ok()?;
    Some((wall, counter))
}

/// The device that wrote this revision, even when another device relays it.
pub fn author(clock: &str) -> Option<&str> {
    parse(clock)?;
    let node = clock.splitn(3, ':').nth(2)?;
    (!node.is_empty()).then_some(node)
}

/// Next clock for a local change, persisted in `kv` so it only moves forward.
pub fn tick(conn: &Connection, node: &str, now: i64) -> rusqlite::Result<String> {
    let last: Option<String> = conn.query_row("SELECT value FROM kv WHERE key = 'hlc_last'", [], |r| r.get(0)).optional()?;
    let (lw, lc) = last.as_deref().and_then(parse).unwrap_or((0, 0));
    let (wall, counter) = if now > lw { (now, 0) } else { (lw, lc + 1) };
    let next = format(wall, counter, node);
    conn.execute(
        "INSERT INTO kv (key, value) VALUES ('hlc_last', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [&next],
    )?;
    Ok(next)
}

/// Move our clock past a clock seen from another device.
pub fn observe(conn: &Connection, remote: &str) -> rusqlite::Result<()> {
    let last: Option<String> = conn.query_row("SELECT value FROM kv WHERE key = 'hlc_last'", [], |r| r.get(0)).optional()?;
    if last.as_deref().is_none_or(|l| remote > l) && parse(remote).is_some() {
        conn.execute(
            "INSERT INTO kv (key, value) VALUES ('hlc_last', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [remote],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordering_and_monotonicity() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)").unwrap();
        let a = tick(&c, "aaa", 100).unwrap();
        let b = tick(&c, "aaa", 100).unwrap(); // same ms → counter
        let d = tick(&c, "aaa", 50).unwrap(); // clock went backwards → still increases
        assert!(a < b && b < d);
        observe(&c, &format(9_000, 3, "bbb")).unwrap();
        let e = tick(&c, "aaa", 200).unwrap();
        assert!(e > format(9_000, 3, "bbb"));
        assert!(format(10, 0, "zzz") < format(11, 0, "aaa"));
    }
}
