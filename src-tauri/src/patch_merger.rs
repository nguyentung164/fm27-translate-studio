use crate::ltc::LtcFile;
use crate::ltf::{load_ltf_or_zip, LtfEntry};
use crate::store::EntryRecord;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct PatchAddedSampleDto {
    pub key_id: u32,
    pub english: String,
    pub comment: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PatchChangedEnSampleDto {
    pub key_id: u32,
    pub index: usize,
    pub old_en: String,
    pub new_en: String,
    pub current_vi: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PatchConflictDto {
    pub key_id: u32,
    pub index: usize,
    pub english: String,
    pub local_vi: String,
    pub community_vi: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PatchAnalysisDto {
    pub new_en_path: String,
    pub community_path: Option<String>,
    pub new_en_total: usize,
    pub added_count: usize,
    pub changed_en_count: usize,
    pub safe_community_count: usize,
    pub conflict_count: usize,
    pub added_samples: Vec<PatchAddedSampleDto>,
    pub changed_en_samples: Vec<PatchChangedEnSampleDto>,
    pub conflicts: Vec<PatchConflictDto>,
}

#[derive(Debug, Clone)]
pub struct PatchApplyPlan {
    pub new_entries: Vec<(u32, String, String, Option<String>)>, // (key_id, en, comment, optional_community_vi)
    pub updated_en: Vec<(usize, String, String)>,                // (index, new_en, new_comment)
    pub vi_updates: Vec<(usize, String)>,                        // (index, new_vi)
    pub bookmark_key_ids: Vec<u32>,
}

#[derive(Debug, Deserialize)]
struct CommunityJsonItem {
    key_id: u32,
    vietnamese: String,
}

#[inline]
fn resolve_en_text(ent: &LtfEntry) -> &str {
    if !ent.english.is_empty() {
        &ent.english
    } else {
        &ent.translation
    }
}

/// Loads a community Vietnamese translation map (`key_id -> vietnamese`) from `.ltc`, `.ltf`/`.ltf1`/`.zip`, or `.json`.
pub fn load_community_map(path_str: &str) -> Result<HashMap<u32, String>, String> {
    let path = Path::new(path_str);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let mut map = HashMap::new();
    if ext == "ltc" {
        let bytes = fs::read(path)
            .map_err(|e| format!("Không đọc được file bản dịch cộng đồng .ltc: {e}"))?;
        let ltc = LtcFile::from_bytes(&bytes)?;
        map.reserve(ltc.entries.len());
        for ent in ltc.entries {
            if !ent.text.trim().is_empty() {
                map.insert(ent.key_id(), ent.text);
            }
        }
    } else if ext == "json" {
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("Không đọc được file JSON cộng đồng: {e}"))?;
        let clean = raw.strip_prefix('\u{feff}').unwrap_or(&raw);
        let items: Vec<CommunityJsonItem> = serde_json::from_str(clean)
            .map_err(|e| format!("Định dạng JSON bản dịch cộng đồng không hợp lệ: {e}"))?;
        map.reserve(items.len());
        for item in items {
            if !item.vietnamese.trim().is_empty() {
                map.insert(item.key_id, item.vietnamese);
            }
        }
    } else if ext == "zip" || ext == "ltf" || ext.starts_with("ltf") {
        let doc = load_ltf_or_zip(path)?;
        map.reserve(doc.entries.len());
        for (kid, ent) in doc.entries {
            if !ent.translation.trim().is_empty() {
                map.insert(kid, ent.translation);
            }
        }
    } else {
        return Err(format!(
            "Định dạng file bản dịch cộng đồng không được hỗ trợ (.{ext}). Hãy chọn .ltc, .ltf, .zip hoặc .json."
        ));
    }

    Ok(map)
}

pub fn analyze_patch(
    entries: &[EntryRecord],
    key_to_index: &HashMap<u32, usize>,
    new_en_path: &str,
    community_path: Option<&str>,
) -> Result<PatchAnalysisDto, String> {
    let new_en_doc = load_ltf_or_zip(Path::new(new_en_path))?;

    let community_clean = community_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let community_map = match community_clean.as_deref() {
        Some(p) => Some(load_community_map(p)?),
        None => None,
    };

    let mut en_keys: Vec<u32> = new_en_doc.entries.keys().copied().collect();
    en_keys.sort_unstable();

    let mut added_count = 0usize;
    let mut changed_en_count = 0usize;
    let mut added_samples = Vec::new();
    let mut changed_en_samples = Vec::new();

    for kid in en_keys {
        let ent = &new_en_doc.entries[&kid];
        let new_en = resolve_en_text(ent);

        match key_to_index.get(&kid) {
            None => {
                added_count += 1;
                if added_samples.len() < 40 {
                    added_samples.push(PatchAddedSampleDto {
                        key_id: kid,
                        english: new_en.to_string(),
                        comment: ent.comment.clone(),
                    });
                }
            }
            Some(&idx) => {
                if let Some(rec) = entries.get(idx) {
                    if !rec.english.is_empty() && rec.english != new_en {
                        changed_en_count += 1;
                        if changed_en_samples.len() < 40 {
                            changed_en_samples.push(PatchChangedEnSampleDto {
                                key_id: kid,
                                index: idx,
                                old_en: rec.english.clone(),
                                new_en: new_en.to_string(),
                                current_vi: rec.vietnamese.clone(),
                            });
                        }
                    }
                }
            }
        }
    }

    let mut safe_community_count = 0usize;
    let mut conflict_count = 0usize;
    let mut conflicts = Vec::new();

    if let Some(ref cmap) = community_map {
        let mut comm_keys: Vec<u32> = cmap.keys().copied().collect();
        comm_keys.sort_unstable();

        for kid in comm_keys {
            let comm_vi = &cmap[&kid];
            if comm_vi.trim().is_empty() {
                continue;
            }
            if let Some(&idx) = key_to_index.get(&kid) {
                if let Some(rec) = entries.get(idx) {
                    if comm_vi == &rec.vietnamese {
                        continue;
                    }
                    if !rec.is_modified() {
                        safe_community_count += 1;
                    } else {
                        conflict_count += 1;
                        if conflicts.len() < 200 {
                            let english = if !rec.english.is_empty() {
                                rec.english.clone()
                            } else {
                                new_en_doc
                                    .entries
                                    .get(&kid)
                                    .map(|e| resolve_en_text(e).to_string())
                                    .unwrap_or_default()
                            };
                            conflicts.push(PatchConflictDto {
                                key_id: kid,
                                index: idx,
                                english,
                                local_vi: rec.vietnamese.clone(),
                                community_vi: comm_vi.clone(),
                            });
                        }
                    }
                }
            }
        }
    }

    Ok(PatchAnalysisDto {
        new_en_path: new_en_path.to_string(),
        community_path: community_clean,
        new_en_total: new_en_doc.entries.len(),
        added_count,
        changed_en_count,
        safe_community_count,
        conflict_count,
        added_samples,
        changed_en_samples,
        conflicts,
    })
}

#[allow(clippy::too_many_arguments)]
pub fn build_patch_apply_plan(
    entries: &[EntryRecord],
    key_to_index: &HashMap<u32, usize>,
    new_en_path: &str,
    community_path: Option<&str>,
    add_new_keys: bool,
    auto_merge_safe: bool,
    conflict_choices: &[(u32, String)],
    bookmark_changed_en: bool,
) -> Result<PatchApplyPlan, String> {
    let new_en_doc = load_ltf_or_zip(Path::new(new_en_path))?;

    let community_clean = community_path
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let community_map = match community_clean {
        Some(p) => Some(load_community_map(p)?),
        None => None,
    };

    let mut en_keys: Vec<u32> = new_en_doc.entries.keys().copied().collect();
    en_keys.sort_unstable();

    let mut new_entries = Vec::new();
    let mut updated_en = Vec::new();
    let mut bookmark_key_ids = Vec::new();

    for kid in en_keys {
        let ent = &new_en_doc.entries[&kid];
        let new_en = resolve_en_text(ent);

        match key_to_index.get(&kid) {
            None => {
                if add_new_keys {
                    let opt_comm_vi = community_map
                        .as_ref()
                        .and_then(|m| m.get(&kid))
                        .filter(|s| !s.trim().is_empty())
                        .cloned();
                    new_entries.push((kid, new_en.to_string(), ent.comment.clone(), opt_comm_vi));
                }
            }
            Some(&idx) => {
                if let Some(rec) = entries.get(idx) {
                    let en_changed_from_existing = !rec.english.is_empty() && rec.english != new_en;
                    if rec.english != new_en || rec.comment != ent.comment {
                        updated_en.push((idx, new_en.to_string(), ent.comment.clone()));
                    }
                    if bookmark_changed_en && en_changed_from_existing {
                        bookmark_key_ids.push(kid);
                    }
                }
            }
        }
    }

    let mut vi_map: HashMap<usize, String> = HashMap::new();

    if auto_merge_safe {
        if let Some(ref cmap) = community_map {
            for (&kid, comm_vi) in cmap {
                if comm_vi.trim().is_empty() {
                    continue;
                }
                if let Some(&idx) = key_to_index.get(&kid) {
                    if let Some(rec) = entries.get(idx) {
                        if !rec.is_modified() && comm_vi != &rec.vietnamese {
                            vi_map.insert(idx, comm_vi.clone());
                        }
                    }
                }
            }
        }
    }

    for (kid, chosen_vi) in conflict_choices {
        if let Some(&idx) = key_to_index.get(kid) {
            if let Some(rec) = entries.get(idx) {
                if chosen_vi.trim().is_empty() || chosen_vi == &rec.vietnamese {
                    vi_map.remove(&idx);
                } else {
                    vi_map.insert(idx, chosen_vi.clone());
                }
            }
        }
    }

    let mut vi_updates: Vec<(usize, String)> = vi_map.into_iter().collect();
    vi_updates.sort_by_key(|(idx, _)| *idx);

    Ok(PatchApplyPlan {
        new_entries,
        updated_en,
        vi_updates,
        bookmark_key_ids,
    })
}
