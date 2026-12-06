use chrono::Local;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersistedBatchDraft {
    pub index: usize,
    pub key_id: u32,
    pub english: String,
    pub before_vi: String,
    pub ai_vi: String,
    pub current_vi: String,
    pub comment: String,
    pub qa_passed: bool,
    pub missing_tokens: Vec<String>,
    pub extra_tokens: Vec<String>,
    pub syntax_errors: Vec<String>,
    pub profile_name: String,
    pub worker_id: usize,
    pub error: Option<String>,
    pub selected: bool,
    pub applied: bool,
    pub applied_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecoverySnapshot {
    pub ltc_path: String,
    pub saved_at: String,
    #[serde(default)]
    pub edits: Vec<(u32, String)>,
    #[serde(default)]
    pub batch_drafts: Vec<PersistedBatchDraft>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RecoverySummaryDto {
    pub exists: bool,
    pub saved_at: String,
    pub edit_count: usize,
    pub batch_draft_count: usize,
}

fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf29ce484222325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    hash
}

fn normalize_path_key(ltc_path: &str) -> String {
    ltc_path.trim().replace('/', "\\").to_lowercase()
}

pub fn recovery_dir() -> PathBuf {
    #[cfg(test)]
    {
        std::env::temp_dir()
            .join("fm27_studio_test_appdata")
            .join("recovery")
    }
    #[cfg(not(test))]
    {
        let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
        base.join("FM27VietHoaStudio").join("recovery")
    }
}

pub fn recovery_file_for(ltc_path: &str) -> PathBuf {
    let key = normalize_path_key(ltc_path);
    let hash = fnv1a_64(key.as_bytes());
    recovery_dir().join(format!("session_{hash:016x}.json"))
}

pub fn write_recovery_snapshot_to(
    path: &Path,
    ltc_path: &str,
    edits: Vec<(u32, String)>,
    batch_drafts: Vec<PersistedBatchDraft>,
) -> Result<String, String> {
    if edits.is_empty() && batch_drafts.is_empty() {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
        return Ok(String::new());
    }

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không tạo được thư mục lưu tạm phiên: {e}"))?;
    }

    let saved_at = Local::now().format("%d/%m/%Y %H:%M:%S").to_string();
    let snap = RecoverySnapshot {
        ltc_path: ltc_path.to_string(),
        saved_at: saved_at.clone(),
        edits,
        batch_drafts,
    };
    let json = serde_json::to_string(&snap)
        .map_err(|e| format!("Lỗi tuần tự hóa bản lưu tạm: {e}"))?;

    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("Không ghi được file lưu tạm: {e}"))?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| format!("Không hoàn tất ghi file lưu tạm: {e}"))?;
    Ok(saved_at)
}

pub fn write_recovery_snapshot(
    ltc_path: &str,
    edits: Vec<(u32, String)>,
    batch_drafts: Vec<PersistedBatchDraft>,
) -> Result<String, String> {
    if ltc_path.trim().is_empty() {
        return Ok(String::new());
    }
    let path = recovery_file_for(ltc_path);
    write_recovery_snapshot_to(&path, ltc_path, edits, batch_drafts)
}

pub fn load_recovery_snapshot_from(path: &Path) -> Option<RecoverySnapshot> {
    let raw = fs::read_to_string(path).ok()?;
    let snap: RecoverySnapshot = serde_json::from_str(raw.trim_start_matches('\u{feff}')).ok()?;
    if snap.edits.is_empty() && snap.batch_drafts.is_empty() {
        None
    } else {
        Some(snap)
    }
}

pub fn load_recovery_snapshot(ltc_path: &str) -> Option<RecoverySnapshot> {
    if ltc_path.trim().is_empty() {
        return None;
    }
    load_recovery_snapshot_from(&recovery_file_for(ltc_path))
}

pub fn delete_recovery_snapshot(ltc_path: &str) -> Result<(), String> {
    if ltc_path.trim().is_empty() {
        return Ok(());
    }
    let path = recovery_file_for(ltc_path);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Không xóa được bản lưu tạm: {e}"))?;
    }
    Ok(())
}

/// Clears saved manual edits after an explicit .ltc save while preserving unapplied AI batch drafts if any.
pub fn clear_recovery_edits_keep_drafts(ltc_path: &str) {
    if let Some(snap) = load_recovery_snapshot(ltc_path) {
        let _ = write_recovery_snapshot(ltc_path, Vec::new(), snap.batch_drafts);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recovery_roundtrip_and_cleanup_work() {
        let tmp_dir = std::env::temp_dir().join("fm27_recovery_unit_test");
        let _ = fs::remove_dir_all(&tmp_dir);
        let file = tmp_dir.join("snap.json");

        let saved_at = write_recovery_snapshot_to(
            &file,
            r"B:\Game\FM27\languages\vi.ltc",
            vec![(101, "Tiền đạo".into()), (202, "Hậu vệ".into())],
            vec![PersistedBatchDraft {
                index: 5,
                key_id: 303,
                english: "Continue".into(),
                before_vi: "Continue".into(),
                ai_vi: "Tiếp tục".into(),
                current_vi: "Tiếp tục".into(),
                comment: "button".into(),
                qa_passed: true,
                missing_tokens: vec![],
                extra_tokens: vec![],
                syntax_errors: vec![],
                profile_name: "Gemini".into(),
                worker_id: 1,
                error: None,
                selected: true,
                applied: false,
                applied_text: None,
            }],
        )
        .expect("write recovery");
        assert!(!saved_at.is_empty());

        let loaded = load_recovery_snapshot_from(&file).expect("load recovery");
        assert_eq!(loaded.edits.len(), 2);
        assert_eq!(loaded.batch_drafts.len(), 1);
        assert_eq!(loaded.batch_drafts[0].key_id, 303);

        // Writing empty removes the file cleanly
        write_recovery_snapshot_to(&file, r"B:\Game\FM27\languages\vi.ltc", vec![], vec![])
            .expect("clear recovery");
        assert!(!file.exists());
        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
