use crate::csv_io::{read_csv_file, write_csv_file};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GlossaryTerm {
    pub en: String,
    pub vi: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GlossaryImportResultDto {
    pub terms: Vec<GlossaryTerm>,
    pub added: usize,
    pub updated: usize,
    pub total: usize,
}

pub fn export_glossary_to_file(terms: &[GlossaryTerm], path: &Path) -> Result<usize, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext == "csv" {
        let rows: Vec<Vec<String>> = terms
            .iter()
            .map(|t| vec![t.en.clone(), t.vi.clone(), t.category.clone(), t.note.clone()])
            .collect();
        write_csv_file(path, &["en", "vi", "category", "note"], &rows)?;
    } else {
        let json = serde_json::to_string_pretty(terms)
            .map_err(|e| format!("Lỗi tuần tự hóa từ điển JSON: {e}"))?;
        fs::write(path, json).map_err(|e| format!("Không ghi được file từ điển: {e}"))?;
    }
    Ok(terms.len())
}

pub fn import_glossary_from_file(path: &Path) -> Result<Vec<GlossaryTerm>, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if ext == "csv" {
        let rows = read_csv_file(path)?;
        if rows.is_empty() {
            return Err("File CSV từ điển trống.".into());
        }
        let header_lower: Vec<String> = rows[0].iter().map(|s| s.trim().to_lowercase()).collect();
        let has_header = header_lower.iter().any(|h| matches!(h.as_str(), "en" | "english" | "thuật ngữ"));
        let (en_col, vi_col, cat_col, note_col, start_row) = if has_header {
            let find_col = |names: &[&str]| -> Option<usize> {
                header_lower
                    .iter()
                    .position(|h| names.iter().any(|n| h == n))
            };
            let en_i = find_col(&["en", "english", "term", "thuật ngữ"]).unwrap_or(0);
            let vi_i = find_col(&["vi", "vietnamese", "translation", "bản dịch"]).unwrap_or(1);
            let cat_i = find_col(&["category", "cat", "nhóm"]);
            let note_i = find_col(&["note", "notes", "ghi chú"]);
            (en_i, vi_i, cat_i, note_i, 1)
        } else {
            (0, 1, Some(2), Some(3), 0)
        };

        let mut out = Vec::new();
        for row in rows.iter().skip(start_row) {
            let en = row.get(en_col).map(|s| s.trim()).unwrap_or("");
            let vi = row.get(vi_col).map(|s| s.trim()).unwrap_or("");
            if en.is_empty() || vi.is_empty() {
                continue;
            }
            let category = cat_col
                .and_then(|i| row.get(i))
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("Thuật ngữ")
                .to_string();
            let note = note_col
                .and_then(|i| row.get(i))
                .map(|s| s.trim().to_string())
                .unwrap_or_default();
            out.push(GlossaryTerm {
                en: en.to_string(),
                vi: vi.to_string(),
                category,
                note,
            });
        }
        if out.is_empty() {
            return Err("Không tìm thấy thuật ngữ hợp lệ trong file CSV.".into());
        }
        Ok(out)
    } else {
        let raw = fs::read_to_string(path)
            .map_err(|e| format!("Không đọc được file từ điển JSON: {e}"))?;
        let clean = raw.trim_start_matches('\u{feff}');
        let terms: Vec<GlossaryTerm> = serde_json::from_str(clean)
            .map_err(|e| format!("Định dạng JSON từ điển không hợp lệ: {e}"))?;
        let valid: Vec<GlossaryTerm> = terms
            .into_iter()
            .filter(|t| !t.en.trim().is_empty() && !t.vi.trim().is_empty())
            .map(|mut t| {
                t.en = t.en.trim().to_string();
                t.vi = t.vi.trim().to_string();
                if t.category.trim().is_empty() {
                    t.category = "Thuật ngữ".into();
                }
                t
            })
            .collect();
        if valid.is_empty() {
            return Err("File JSON không chứa thuật ngữ hợp lệ.".into());
        }
        Ok(valid)
    }
}

pub fn merge_glossary_terms(
    existing: &[GlossaryTerm],
    incoming: Vec<GlossaryTerm>,
    replace: bool,
) -> GlossaryImportResultDto {
    if replace {
        let mut seen: HashMap<String, usize> = HashMap::new();
        let mut result: Vec<GlossaryTerm> = Vec::new();
        for t in incoming {
            let k = t.en.trim().to_lowercase();
            if let Some(&idx) = seen.get(&k) {
                result[idx] = t;
            } else {
                seen.insert(k, result.len());
                result.push(t);
            }
        }
        let total = result.len();
        return GlossaryImportResultDto {
            terms: result,
            added: total,
            updated: 0,
            total,
        };
    }

    let mut result = existing.to_vec();
    let mut by_key: HashMap<String, usize> = HashMap::new();
    for (idx, t) in result.iter().enumerate() {
        by_key.insert(t.en.trim().to_lowercase(), idx);
    }
    let mut added = 0usize;
    let mut updated = 0usize;
    let mut prepends: Vec<GlossaryTerm> = Vec::new();
    let mut prepend_key: HashMap<String, usize> = HashMap::new();
    for t in incoming {
        let k = t.en.trim().to_lowercase();
        if let Some(&idx) = by_key.get(&k) {
            if result[idx].vi != t.vi || result[idx].category != t.category || result[idx].note != t.note {
                result[idx] = t;
                updated += 1;
            }
        } else if let Some(&pidx) = prepend_key.get(&k) {
            prepends[pidx] = t;
        } else {
            prepend_key.insert(k, prepends.len());
            prepends.push(t);
            added += 1;
        }
    }
    if !prepends.is_empty() {
        prepends.extend(result);
        result = prepends;
    }
    let total = result.len();
    GlossaryImportResultDto {
        terms: result,
        added,
        updated,
        total,
    }
}

pub fn default_fm_glossary() -> Vec<GlossaryTerm> {
    let raw: &[(&str, &str, &str, &str)] = &[
        // Player Attributes - Technical
        ("Finishing", "Dứt điểm", "Chỉ số", "Chỉ số dứt điểm"),
        ("First Touch", "Đỡ bước một", "Chỉ số", "Khả năng khống chế bóng"),
        ("Dribbling", "Rê bóng", "Chỉ số", ""),
        ("Passing", "Chuyền bóng", "Chỉ số", ""),
        ("Crossing", "Tạt bóng", "Chỉ số", ""),
        ("Heading", "Đánh đầu", "Chỉ số", ""),
        ("Long Shots", "Sút xa", "Chỉ số", ""),
        ("Marking", "Kèm người", "Chỉ số", ""),
        ("Tackling", "Xoạc bóng", "Chỉ số", ""),
        ("Technique", "Kỹ thuật", "Chỉ số", ""),
        ("Free Kick Taking", "Đá phạt", "Chỉ số", ""),
        ("Penalty Taking", "Đá phạt đền", "Chỉ số", ""),
        ("Corners", "Phạt góc", "Chỉ số", ""),
        // Player Attributes - Mental
        ("Aggression", "Quyết liệt", "Chỉ số", ""),
        ("Anticipation", "Phán đoán", "Chỉ số", ""),
        ("Bravery", "Dũng cảm", "Chỉ số", ""),
        ("Composure", "Bình tĩnh", "Chỉ số", ""),
        ("Concentration", "Tập trung", "Chỉ số", ""),
        ("Decisions", "Ra quyết định", "Chỉ số", ""),
        ("Determination", "Quyết tâm", "Chỉ số", ""),
        ("Flair", "Ngẫu hứng", "Chỉ số", ""),
        ("Leadership", "Lãnh đạo", "Chỉ số", ""),
        ("Off The Ball", "Di chuyển không bóng", "Chỉ số", ""),
        ("Positioning", "Chọn vị trí", "Chỉ số", "Phòng ngự"),
        ("Teamwork", "Đồng đội", "Chỉ số", ""),
        ("Vision", "Tầm nhìn", "Chỉ số", ""),
        ("Work Rate", "Tỷ lệ hoạt động", "Chỉ số", ""),
        // Player Attributes - Physical
        ("Acceleration", "Tăng tốc", "Chỉ số", ""),
        ("Agility", "Khéo léo", "Chỉ số", ""),
        ("Balance", "Thăng bằng", "Chỉ số", ""),
        ("Jumping Reach", "Khả năng bật cao", "Chỉ số", ""),
        ("Natural Fitness", "Thể lực tự nhiên", "Chỉ số", ""),
        ("Pace", "Tốc độ", "Chỉ số", ""),
        ("Stamina", "Sức bền", "Chỉ số", ""),
        ("Strength", "Sức mạnh", "Chỉ số", ""),
        // Tactics & Roles
        ("Set Pieces", "Tình huống cố định", "Chiến thuật", ""),
        ("Squad Planner", "Hoạch định đội hình", "Chiến thuật", ""),
        ("Counter-Press", "Phản công ngay lập tức", "Chiến thuật", "Gegenpress"),
        ("Transition", "Chuyển trạng thái", "Chiến thuật", ""),
        ("In Possession", "Khi có bóng", "Chiến thuật", ""),
        ("Out of Possession", "Khi mất bóng", "Chiến thuật", ""),
        ("Mentality", "Tâm lý thi đấu", "Chiến thuật", ""),
        ("Inverted Wing-Back", "Hậu vệ biên bó vào trong", "Vai trò", "IWB"),
        ("Inside Forward", "Tiền đạo cánh bó vào trong", "Vai trò", "IF"),
        ("Deep-Lying Playmaker", "Tiền vệ kiến thiết lùi sâu", "Vai trò", "DLP"),
        ("Box-to-Box Midfielder", "Tiền vệ con thoi", "Vai trò", "BBM"),
        ("Sweeper Keeper", "Thủ môn quét", "Vai trò", "SK"),
        ("Ball Playing Defender", "Trung vệ chơi chân", "Vai trò", "BPD"),
        ("Advanced Forward", "Tiền đạo cắm dâng cao", "Vai trò", "AF"),
        ("Pressing Forward", "Tiền đạo áp sát", "Vai trò", "PF"),
        // Transfers & Contracts
        ("Release Clause", "Điều khoản giải phóng", "Chuyển nhượng", ""),
        ("Transfer Budget", "Ngân quỹ chuyển nhượng", "Tài chính", ""),
        ("Wage Budget", "Quỹ lương", "Tài chính", ""),
        ("Shortlist", "Danh sách theo dõi", "Chuyển nhượng", ""),
        ("On Loan", "Đang được cho mượn", "Chuyển nhượng", ""),
        ("Loaned Out", "Cho mượn đi", "Chuyển nhượng", ""),
        ("Loaned In", "Mượn về", "Chuyển nhượng", ""),
        ("Work Permit", "Giấy phép lao động", "Chuyển nhượng", ""),
        ("Homegrown", "Cây nhà lá vườn", "Đăng ký", "HG"),
        ("Squad Registration", "Đăng ký đội hình", "Đăng ký", ""),
        ("Playing Time", "Thời lượng thi đấu", "Hợp đồng", ""),
        ("Star Player", "Cầu thủ ngôi sao", "Hợp đồng", ""),
        ("Important Player", "Cầu thủ trụ cột", "Hợp đồng", ""),
        ("Regular Starter", "Đá chính thường xuyên", "Hợp đồng", ""),
        ("Squad Player", "Cầu thủ xoay tua", "Hợp đồng", ""),
        ("Impact Sub", "Dự bị chiến lược", "Hợp đồng", ""),
        ("Breakthrough Prospect", "Tài năng đột phá", "Hợp đồng", ""),
        // Club & UI
        ("Data Hub", "Trung tâm Dữ liệu", "Giao diện", ""),
        ("Dynamics", "Nội bộ đội bóng", "Giao diện", ""),
        ("Youth Intake", "Lứa cầu thủ trẻ mới", "CLB", ""),
        ("Board Confidence", "Niềm tin ban lãnh đạo", "CLB", ""),
        ("Supporter Confidence", "Niềm tin người hâm mộ", "CLB", ""),
        ("Match Sharpness", "Cảm giác bóng", "Thể trạng", ""),
        ("Condition", "Thể lực", "Thể trạng", ""),
        ("Morale", "Tinh thần", "Tâm lý", ""),
        ("Clean Sheet", "Giữ sạch lưới", "Trận đấu", ""),
        ("Expected Goals", "Bàn thắng kỳ vọng (xG)", "Dữ liệu", ""),
    ];

    raw.iter()
        .map(|(en, vi, cat, note)| GlossaryTerm {
            en: (*en).to_string(),
            vi: (*vi).to_string(),
            category: (*cat).to_string(),
            note: (*note).to_string(),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn glossary_export_import_csv_json_and_merge_dedup_work() {
        let tmp_dir = std::env::temp_dir().join("fm27_glossary_io_test");
        let _ = fs::remove_dir_all(&tmp_dir);
        fs::create_dir_all(&tmp_dir).unwrap();

        let base = vec![
            GlossaryTerm {
                en: "Finishing".into(),
                vi: "Dứt điểm".into(),
                category: "Chỉ số".into(),
                note: String::new(),
            },
            GlossaryTerm {
                en: "Shortlist".into(),
                vi: "Danh sách theo dõi".into(),
                category: "Chuyển nhượng".into(),
                note: String::new(),
            },
        ];

        let csv_path = tmp_dir.join("glossary.csv");
        export_glossary_to_file(&base, &csv_path).expect("export csv");
        let loaded_csv = import_glossary_from_file(&csv_path).expect("import csv");
        assert_eq!(loaded_csv.len(), 2);
        assert_eq!(loaded_csv[0].en, "Finishing");
        assert_eq!(loaded_csv[0].vi, "Dứt điểm");

        let json_path = tmp_dir.join("glossary.json");
        export_glossary_to_file(&base, &json_path).expect("export json");
        let loaded_json = import_glossary_from_file(&json_path).expect("import json");
        assert_eq!(loaded_json.len(), 2);

        // Merge with duplicate incoming new key + updated existing key
        let incoming = vec![
            GlossaryTerm {
                en: "finishing".into(),
                vi: "Dứt điểm chuẩn".into(),
                category: "Chỉ số".into(),
                note: "updated".into(),
            },
            GlossaryTerm {
                en: "Gegenpress".into(),
                vi: "Áp sát tầm cao".into(),
                category: "Chiến thuật".into(),
                note: String::new(),
            },
            GlossaryTerm {
                en: "gegenpress".into(),
                vi: "Phản công tức thì".into(),
                category: "Chiến thuật".into(),
                note: "latest wins".into(),
            },
        ];
        let merged = merge_glossary_terms(&base, incoming, false);
        assert_eq!(merged.added, 1);
        assert_eq!(merged.updated, 1);
        assert_eq!(merged.total, 3);
        assert_eq!(merged.terms[0].vi, "Phản công tức thì");

        let _ = fs::remove_dir_all(&tmp_dir);
    }
}
