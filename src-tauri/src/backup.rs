use crate::ltc::LtcFile;
use crate::store::EntryRecord;
use chrono::{DateTime, Local};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Serialize)]
pub struct BackupEntryDto {
    pub file_name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_ts: i64,
    pub modified_label: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupDiffSampleDto {
    pub key_id: u32,
    pub index: usize,
    pub english: String,
    pub backup_vi: String,
    pub current_vi: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupDiffDto {
    pub backup_path: String,
    pub total_backup_entries: usize,
    pub changed_count: usize,
    pub added_in_current: usize,
    pub missing_in_current: usize,
    pub samples: Vec<BackupDiffSampleDto>,
}

pub fn backup_dir_for_ltc(ltc_path: &str) -> Result<PathBuf, String> {
    let trimmed = ltc_path.trim();
    if trimmed.is_empty() {
        return Err("Chưa có đường dẫn file .ltc.".to_string());
    }
    let path = Path::new(trimmed);
    let parent = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    Ok(parent.join("backups_fm27_studio"))
}

fn ensure_within_backup_dir(ltc_path: &str, backup_path: &str) -> Result<PathBuf, String> {
    let backups_dir = backup_dir_for_ltc(ltc_path)?;
    let canon_dir = fs::canonicalize(&backups_dir)
        .map_err(|e| format!("Thư mục sao lưu không tồn tại hoặc không truy cập được: {e}"))?;
    let canon_file = fs::canonicalize(Path::new(backup_path))
        .map_err(|e| format!("File sao lưu không tồn tại hoặc không hợp lệ: {e}"))?;

    if !canon_file.is_file() {
        return Err("Đường dẫn sao lưu không phải là tập tin hợp lệ.".to_string());
    }
    if canon_file == canon_dir || !canon_file.starts_with(&canon_dir) {
        return Err("Từ chối truy cập: tập tin không nằm trong thư mục backups_fm27_studio.".to_string());
    }
    let is_bak = canon_file
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("bak"))
        .unwrap_or(false);
    if !is_bak {
        return Err("Chỉ hỗ trợ thao tác trên file sao lưu có đuôi .bak.".to_string());
    }

    Ok(canon_file)
}

pub fn list_backups_for_ltc(ltc_path: &str) -> Result<Vec<BackupEntryDto>, String> {
    let backups_dir = backup_dir_for_ltc(ltc_path)?;
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }

    let rd = fs::read_dir(&backups_dir)
        .map_err(|e| format!("Không đọc được thư mục sao lưu: {e}"))?;

    let mut items = Vec::new();
    for entry in rd.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let is_bak = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("bak"))
            .unwrap_or(false);
        if !is_bak {
            continue;
        }

        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let size_bytes = meta.len();
        let modified_sys = meta.modified().unwrap_or(UNIX_EPOCH);
        let modified_ts = modified_sys
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        let dt: DateTime<Local> = DateTime::<Local>::from(modified_sys);
        let modified_label = dt.format("%d/%m/%Y %H:%M:%S").to_string();
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default()
            .to_string();

        items.push(BackupEntryDto {
            file_name,
            path: path.to_string_lossy().to_string(),
            size_bytes,
            modified_ts,
            modified_label,
        });
    }

    items.sort_by(|a, b| {
        b.modified_ts
            .cmp(&a.modified_ts)
            .then_with(|| b.file_name.cmp(&a.file_name))
    });

    Ok(items)
}

pub fn diff_backup_against_entries(
    ltc_path: &str,
    backup_path: &str,
    entries: &[EntryRecord],
    key_to_index: &HashMap<u32, usize>,
) -> Result<BackupDiffDto, String> {
    let safe_path = ensure_within_backup_dir(ltc_path, backup_path)?;
    let bytes = fs::read(&safe_path)
        .map_err(|e| format!("Không đọc được file sao lưu: {e}"))?;
    let ltc = LtcFile::from_bytes(&bytes)?;

    let total_backup_entries = ltc.entries.len();
    let mut seen_backup_keys: HashSet<u32> = HashSet::with_capacity(total_backup_entries);
    let mut changed_count = 0usize;
    let mut missing_in_current = 0usize;
    let mut samples = Vec::new();

    for ent in &ltc.entries {
        let kid = ent.key_id();
        seen_backup_keys.insert(kid);
        match key_to_index.get(&kid) {
            None => {
                missing_in_current += 1;
            }
            Some(&idx) => {
                if let Some(rec) = entries.get(idx) {
                    if rec.vietnamese != ent.text {
                        changed_count += 1;
                        if samples.len() < 60 {
                            samples.push(BackupDiffSampleDto {
                                key_id: kid,
                                index: idx,
                                english: rec.english.clone(),
                                backup_vi: ent.text.clone(),
                                current_vi: rec.vietnamese.clone(),
                            });
                        }
                    }
                }
            }
        }
    }

    let added_in_current = entries
        .iter()
        .filter(|e| !seen_backup_keys.contains(&e.key_id))
        .count();

    Ok(BackupDiffDto {
        backup_path: backup_path.to_string(),
        total_backup_entries,
        changed_count,
        added_in_current,
        missing_in_current,
        samples,
    })
}

pub fn collect_backup_restore_updates(
    ltc_path: &str,
    backup_path: &str,
    entries: &[EntryRecord],
    key_to_index: &HashMap<u32, usize>,
) -> Result<Vec<(usize, String)>, String> {
    let safe_path = ensure_within_backup_dir(ltc_path, backup_path)?;
    let bytes = fs::read(&safe_path)
        .map_err(|e| format!("Không đọc được file sao lưu: {e}"))?;
    let ltc = LtcFile::from_bytes(&bytes)?;

    let mut by_index: HashMap<usize, String> = HashMap::new();
    for ent in ltc.entries {
        let kid = ent.key_id();
        if let Some(&idx) = key_to_index.get(&kid) {
            if let Some(rec) = entries.get(idx) {
                if rec.vietnamese != ent.text {
                    by_index.insert(idx, ent.text);
                } else {
                    by_index.remove(&idx);
                }
            }
        }
    }

    let mut updates: Vec<(usize, String)> = by_index.into_iter().collect();
    updates.sort_by_key(|(idx, _)| *idx);
    Ok(updates)
}

pub fn delete_backup_file(ltc_path: &str, backup_path: &str) -> Result<(), String> {
    let safe_path = ensure_within_backup_dir(ltc_path, backup_path)?;
    fs::remove_file(&safe_path).map_err(|e| format!("Không xóa được file sao lưu: {e}"))
}
