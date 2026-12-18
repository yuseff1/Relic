//! Local filesystem board snapshot store for Relic Desktop.
//!
//! Persists sanitized interactive board snapshots inside the user's app data
//! directory (`<app_data>/boards/<slug>.json`) using atomic temp-file writes
//! and strict slug validation with path confinement.

use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tempfile::NamedTempFile;

const MAX_BOARD_BYTES: usize = 512 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredBoardSnapshot {
    pub version: u32,
    pub slug: String,
    pub title: String,
    pub theme: String,
    pub created_at: u64,
    pub items: Vec<Value>,
    pub connections: Vec<Value>,
    pub comments: Vec<Value>,
}

pub fn is_valid_slug(slug: &str) -> bool {
    let len = slug.len();
    (4..=48).contains(&len)
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

fn generate_slug(title: &str) -> String {
    let prefix: String = title
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-")
        .chars()
        .take(24)
        .collect();
    let suffix: String = rand::thread_rng()
        .sample_iter(&rand::distributions::Alphanumeric)
        .take(8)
        .map(|c| (c as char).to_ascii_lowercase())
        .collect();
    if prefix.len() >= 2 {
        format!("{prefix}-{suffix}")
    } else {
        format!("board-{suffix}")
    }
}

fn board_file_path(dir: &Path, slug: &str) -> Result<PathBuf, String> {
    if !is_valid_slug(slug) {
        return Err("Invalid board slug.".to_string());
    }
    let path = dir.join(format!("{slug}.json"));
    if path.parent() != Some(dir) {
        return Err("Board path escaped storage root.".to_string());
    }
    Ok(path)
}

pub fn publish_board_to_dir(
    dir: &Path,
    payload: Value,
) -> Result<StoredBoardSnapshot, String> {
    fs::create_dir_all(dir).map_err(|_| "Could not create local boards directory.".to_string())?;
    let title = payload
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Untitled Relic Board")
        .chars()
        .take(120)
        .collect::<String>();
    let theme = match payload.get("theme").and_then(Value::as_str) {
        Some("light") => "light".to_string(),
        _ => "dark".to_string(),
    };
    let items = payload
        .get("items")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if items.is_empty() {
        return Err("Add at least one item before publishing a board.".to_string());
    }
    let connections = payload
        .get("connections")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let comments = payload
        .get("comments")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let slug = generate_slug(&title);
    let snapshot = StoredBoardSnapshot {
        version: 1,
        slug: slug.clone(),
        title,
        theme,
        created_at,
        items,
        connections,
        comments,
    };
    let encoded = serde_json::to_vec(&snapshot)
        .map_err(|_| "Could not serialize board snapshot.".to_string())?;
    if encoded.len() > MAX_BOARD_BYTES {
        return Err("Board snapshot exceeds the 512 KB publish limit.".to_string());
    }
    let dest = board_file_path(dir, &slug)?;
    let mut tmp = NamedTempFile::new_in(dir)
        .map_err(|_| "Could not stage board snapshot file.".to_string())?;
    tmp.write_all(&encoded)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| "Could not write board snapshot.".to_string())?;
    tmp.persist(&dest)
        .map_err(|_| "Could not commit board snapshot.".to_string())?;
    Ok(snapshot)
}

pub fn load_board_from_dir(dir: &Path, slug: &str) -> Result<Option<StoredBoardSnapshot>, String> {
    let path = board_file_path(dir, slug)?;
    if !path.exists() {
        return Ok(None);
    }
    let data = fs::read(&path).map_err(|_| "Could not read board snapshot.".to_string())?;
    let parsed: StoredBoardSnapshot =
        serde_json::from_slice(&data).map_err(|_| "Stored board snapshot is corrupted.".to_string())?;
    Ok(Some(parsed))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn publishes_and_reloads_board_snapshot_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let snap = publish_board_to_dir(
            dir.path(),
            json!({
                "title": "Arrakis Study",
                "theme": "dark",
                "items": [{ "id": "i1", "title": "Monolith" }],
                "connections": [],
                "comments": []
            }),
        )
        .unwrap();
        assert!(is_valid_slug(&snap.slug));
        let loaded = load_board_from_dir(dir.path(), &snap.slug).unwrap().unwrap();
        assert_eq!(loaded.title, "Arrakis Study");
        assert_eq!(loaded.items.len(), 1);
    }

    #[test]
    fn rejects_path_traversal_slugs() {
        let dir = tempfile::tempdir().unwrap();
        assert!(load_board_from_dir(dir.path(), "../secret").is_err());
        assert!(load_board_from_dir(dir.path(), "a/b").is_err());
    }
}
