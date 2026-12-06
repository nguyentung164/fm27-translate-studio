use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;
use zip::ZipArchive;

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct LtfEntry {
    pub key_id: u32,
    pub english: String,
    pub comment: String,
    pub translation: String,
}

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct LtfDocument {
    pub lang_name: String,
    pub entries: HashMap<u32, LtfEntry>,
}

/// Loads an .ltf directly or extracts the first .ltf* entry inside a .zip (like example.zip -> example#2.ltf)
pub fn load_ltf_or_zip(path: &Path) -> Result<LtfDocument, String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let text = if ext == "zip" {
        let f = File::open(path).map_err(|e| format!("Không mở được file zip: {e}"))?;
        let mut archive =
            ZipArchive::new(f).map_err(|e| format!("File zip không hợp lệ: {e}"))?;
        let mut chosen_idx = None;
        for i in 0..archive.len() {
            if let Ok(entry) = archive.by_index(i) {
                let name = entry.name().to_ascii_lowercase();
                if name.ends_with(".ltf") || name.contains(".ltf") {
                    chosen_idx = Some(i);
                    break;
                }
            }
        }
        let idx = chosen_idx.ok_or_else(|| "Không tìm thấy file .ltf nào trong gói .zip.".to_string())?;
        let mut entry = archive
            .by_index(idx)
            .map_err(|e| format!("Lỗi giải nén .ltf từ zip: {e}"))?;
        let mut buf = Vec::with_capacity(entry.size() as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("Lỗi đọc dữ liệu .ltf từ zip: {e}"))?;
        String::from_utf8_lossy(&buf).into_owned()
    } else {
        let buf = fs::read(path).map_err(|e| format!("Không đọc được file .ltf: {e}"))?;
        String::from_utf8_lossy(&buf).into_owned()
    };

    Ok(parse_ltf_text(&text))
}

pub fn parse_ltf_text(raw: &str) -> LtfDocument {
    let text = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let mut lang_name = String::new();
    let mut entries: HashMap<u32, LtfEntry> = HashMap::with_capacity(200_000);

    let mut cur_key: Option<u32> = None;
    let mut cur_raw_en = String::new();
    let mut cur_tr = String::new();
    let mut in_str = false;

    let flush = |entries: &mut HashMap<u32, LtfEntry>,
                 cur_key: &mut Option<u32>,
                 cur_raw_en: &mut String,
                 cur_tr: &mut String| {
        if let Some(kid) = cur_key.take() {
            let (english, comment) = split_comment(cur_raw_en);
            let translation = cur_tr.trim_end_matches('\n').to_string();
            entries.insert(
                kid,
                LtfEntry {
                    key_id: kid,
                    english,
                    comment,
                    translation,
                },
            );
            cur_raw_en.clear();
            cur_tr.clear();
        }
    };

    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r');
        if let Some(rest) = line.strip_prefix("KEY-") {
            if let Some((id_str, val)) = rest.split_once(": ") {
                flush(&mut entries, &mut cur_key, &mut cur_raw_en, &mut cur_tr);
                // Only primary numeric keys (e.g. KEY-227312); skip gender/age variant subkeys like KEY-233216-M / -F / -B
                if let Ok(kid) = id_str.parse::<u32>() {
                    cur_key = Some(kid);
                    cur_raw_en.push_str(val);
                    in_str = false;
                } else {
                    in_str = false;
                }
                continue;
            }
        }
        if let Some(rest) = line.strip_prefix("STR-1:") {
            if cur_key.is_some() {
                let val = rest.strip_prefix(' ').unwrap_or(rest);
                cur_tr.push_str(val);
                in_str = true;
                continue;
            }
        }
        if cur_key.is_none() {
            if let Some(ln) = line.strip_prefix("LANGNAME:") {
                lang_name = ln.trim().to_string();
            }
            continue;
        }
        // Empty separator line ends STR-1 cleanly; non-empty continuation appends newline
        if in_str {
            if !line.is_empty() {
                if !cur_tr.is_empty() {
                    cur_tr.push('\n');
                }
                cur_tr.push_str(line);
            }
        } else if !line.is_empty() {
            cur_raw_en.push('\n');
            cur_raw_en.push_str(line);
        }
    }
    flush(&mut entries, &mut cur_key, &mut cur_raw_en, &mut cur_tr);

    LtfDocument { lang_name, entries }
}

/// Splits trailing/embedded `[COMMENT ...]` annotations from English KEY lines
pub fn split_comment(raw: &str) -> (String, String) {
    let mut clean = String::with_capacity(raw.len());
    let mut comments: Vec<String> = Vec::new();
    let bytes = raw.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        if raw[i..].starts_with("[COMMENT") {
            if let Some(end_rel) = raw[i..].find(']') {
                let tag = &raw[i + 8..i + end_rel];
                let trimmed = tag
                    .trim()
                    .trim_start_matches(':')
                    .trim_start_matches('-')
                    .trim();
                if !trimmed.is_empty() {
                    comments.push(trimmed.to_string());
                }
                i += end_rel + 1;
                continue;
            }
        }
        let ch = raw[i..].chars().next().unwrap();
        clean.push(ch);
        i += ch.len_utf8();
    }

    (clean.trim_end().to_string(), comments.join(" · "))
}

pub fn export_ltf_file(
    path: &Path,
    lang_name: &str,
    items: &[(u32, &str, &str, &str)], // (key_id, english, comment, vietnamese)
) -> Result<(), String> {
    let mut out = String::with_capacity(items.len() * 96);
    out.push('\u{feff}');
    out.push_str("# Language Text File Exported by FM27 Viet Hoa Studio\r\n");
    out.push_str(&format!("LANGNAME: {lang_name}\r\n"));
    out.push_str("GENDERS: 0\r\n");
    out.push_str("BASESTRINGS: 0\r\n\r\n");

    for (kid, en, comment, vi) in items {
        out.push_str(&format!("KEY-{kid}: {en}"));
        if !comment.is_empty() {
            out.push_str(&format!("[COMMENT: {comment}]"));
        }
        out.push_str("\r\n");
        out.push_str(&format!("STR-1: {vi}\r\n\r\n"));
    }

    fs::write(path, out.as_bytes()).map_err(|e| format!("Không xuất được file .ltf: {e}"))
}
