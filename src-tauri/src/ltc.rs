use chrono::Local;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct LtcEntry {
    pub raw_key: u32,
    pub flag: u8,
    pub text: String,
}

impl LtcEntry {
    #[inline]
    pub fn key_id(&self) -> u32 {
        self.raw_key & 0x00FF_FFFF
    }
}

#[derive(Debug, Clone)]
pub struct LtcFile {
    pub magic: [u8; 8],
    pub build_stamp: u32,
    pub lang_name: String,
    pub header_flags: u32,
    pub entries: Vec<LtcEntry>,
    pub footer_u32: u32,
}

impl LtcFile {
    pub fn from_file(path: &Path) -> Result<Self, String> {
        let bytes = fs::read(path).map_err(|e| format!("Không đọc được file .ltc: {e}"))?;
        Self::from_bytes(&bytes)
    }

    pub fn from_bytes(data: &[u8]) -> Result<Self, String> {
        if data.len() < 28 {
            return Err("File .ltc quá nhỏ hoặc bị hỏng.".into());
        }
        if &data[2..6] != b"ctl." {
            return Err("File không đúng định dạng FM .ltc (thiếu chữ ký 'ctl.').".into());
        }

        let mut magic = [0u8; 8];
        magic.copy_from_slice(&data[0..8]);

        let tbl_rel = u32::from_le_bytes(data[8..12].try_into().unwrap()) as usize;
        let build_stamp = u32::from_le_bytes(data[12..16].try_into().unwrap());
        let lang_len = u32::from_le_bytes(data[16..20].try_into().unwrap()) as usize;

        if 20 + lang_len + 4 > data.len() {
            return Err("Header ngôn ngữ trong file .ltc không hợp lệ.".into());
        }
        let lang_name = String::from_utf8_lossy(&data[20..20 + lang_len]).to_string();
        let header_flags =
            u32::from_le_bytes(data[20 + lang_len..24 + lang_len].try_into().unwrap());

        let tbl_pos = tbl_rel + 8;
        if tbl_pos + 4 > data.len() {
            return Err(format!(
                "Vị trí bảng chỉ mục .ltc ({tbl_pos}) vượt quá kích thước file ({}).",
                data.len()
            ));
        }

        let count = u32::from_le_bytes(data[tbl_pos..tbl_pos + 4].try_into().unwrap()) as usize;
        let idx_end = tbl_pos + 4 + count * 8;
        if idx_end > data.len() {
            return Err(format!(
                "Bảng chỉ mục .ltc bị cắt cụt (cần {idx_end} byte, file có {} byte).",
                data.len()
            ));
        }

        let footer_u32 = if idx_end + 4 <= data.len() {
            u32::from_le_bytes(data[idx_end..idx_end + 4].try_into().unwrap())
        } else {
            0
        };

        let mut entries = Vec::with_capacity(count);
        for i in 0..count {
            let rec_pos = tbl_pos + 4 + i * 8;
            let raw_key = u32::from_le_bytes(data[rec_pos..rec_pos + 4].try_into().unwrap());
            let rel_off = u32::from_le_bytes(data[rec_pos + 4..rec_pos + 8].try_into().unwrap())
                as usize;
            let abs_off = rel_off + 8;
            if abs_off + 5 > tbl_pos {
                return Err(format!("Offset mục #{i} ({abs_off}) không hợp lệ."));
            }
            let flag = data[abs_off];
            let slen = u32::from_le_bytes(data[abs_off + 1..abs_off + 5].try_into().unwrap())
                as usize;
            if abs_off + 5 + slen > tbl_pos {
                return Err(format!("Độ dài chuỗi mục #{i} ({slen}) vượt phạm vi."));
            }
            let text =
                String::from_utf8_lossy(&data[abs_off + 5..abs_off + 5 + slen]).into_owned();
            entries.push(LtcEntry {
                raw_key,
                flag,
                text,
            });
        }

        Ok(Self {
            magic,
            build_stamp,
            lang_name,
            header_flags,
            entries,
            footer_u32,
        })
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let lang_bytes = self.lang_name.as_bytes();
        let approx_str_bytes: usize = self.entries.iter().map(|e| 5 + e.text.len()).sum();
        let total_cap = 24 + lang_bytes.len() + approx_str_bytes + 4 + self.entries.len() * 8 + 4;
        let mut out = Vec::with_capacity(total_cap);

        // Header: 8-byte magic + placeholder tbl_rel + build_stamp + lang_name + header_flags
        out.extend_from_slice(&self.magic);
        out.extend_from_slice(&0u32.to_le_bytes()); // patched after writing strings
        out.extend_from_slice(&self.build_stamp.to_le_bytes());
        out.extend_from_slice(&(lang_bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(lang_bytes);
        out.extend_from_slice(&self.header_flags.to_le_bytes());

        // Write string payloads and collect (raw_key, rel_offset)
        let mut index = Vec::with_capacity(self.entries.len());
        for entry in &self.entries {
            let rel_off = (out.len() - 8) as u32;
            index.push((entry.raw_key, rel_off));
            out.push(entry.flag);
            let tb = entry.text.as_bytes();
            out.extend_from_slice(&(tb.len() as u32).to_le_bytes());
            out.extend_from_slice(tb);
        }

        // Patch table relative offset at bytes 8..12
        let tbl_rel = (out.len() - 8) as u32;
        out[8..12].copy_from_slice(&tbl_rel.to_le_bytes());

        // Write index table + footer
        out.extend_from_slice(&(index.len() as u32).to_le_bytes());
        for (raw_key, rel_off) in index {
            out.extend_from_slice(&raw_key.to_le_bytes());
            out.extend_from_slice(&rel_off.to_le_bytes());
        }
        out.extend_from_slice(&self.footer_u32.to_le_bytes());

        out
    }

    pub fn save_with_backup(&self, path: &Path, create_backup: bool) -> Result<Option<String>, String> {
        let mut backup_path_str = None;

        if create_backup && path.exists() {
            let parent = path.parent().unwrap_or_else(|| Path::new("."));
            let backups_dir = parent.join("backups_fm27_studio");
            fs::create_dir_all(&backups_dir)
                .map_err(|e| format!("Không tạo được thư mục sao lưu: {e}"))?;
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("language");
            let stamp = Local::now().format("%Y%m%d_%H%M%S");
            let bak = backups_dir.join(format!("{stem}_{stamp}.ltc.bak"));
            fs::copy(path, &bak).map_err(|e| format!("Không sao lưu được file gốc: {e}"))?;
            backup_path_str = Some(bak.to_string_lossy().to_string());
        }

        let bytes = self.to_bytes();
        let tmp_path = path.with_extension("ltc.tmp");
        fs::write(&tmp_path, &bytes).map_err(|e| format!("Không ghi được file tạm: {e}"))?;

        if path.exists() {
            // Atomic replace on Windows via rename fallback
            if fs::rename(&tmp_path, path).is_err() {
                fs::copy(&tmp_path, path)
                    .map_err(|e| format!("Không ghi đè được file .ltc (hãy đóng game trước nếu file đang khóa): {e}"))?;
                let _ = fs::remove_file(&tmp_path);
            }
        } else {
            fs::rename(&tmp_path, path)
                .map_err(|e| format!("Không lưu được file .ltc: {e}"))?;
        }

        Ok(backup_path_str)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_real_fm27_ltc_byte_for_byte() {
        let p = Path::new(
            r"B:\Sport\Football Manager\Football Manager Graphics\languages\ViethoafullFM27.ltc",
        );
        if !p.exists() {
            return;
        }
        let orig = fs::read(p).expect("read original ltc");
        let parsed = LtcFile::from_bytes(&orig).expect("parse ltc");
        assert_eq!(parsed.entries.len(), 198_363);
        assert_eq!(parsed.lang_name, "Tiếng Việt");

        let rebuilt = parsed.to_bytes();
        assert_eq!(
            orig.len(),
            rebuilt.len(),
            "Rebuilt byte length must match original exactly"
        );
        assert_eq!(orig, rebuilt, "Rebuilt .ltc must be 100% byte-for-byte identical!");

        // Also test modifying string lengths (shorter and longer) and re-parsing cleanly
        let mut modified = parsed.clone();
        modified.entries[1].text = "Toàn cầu (Thử nghiệm độ dài dài hơn nhiều lần 1234567890)".into();
        modified.entries[2].text = "CL".into();
        let mod_bytes = modified.to_bytes();
        let reparsed = LtcFile::from_bytes(&mod_bytes).expect("reparse modified ltc");
        assert_eq!(reparsed.entries.len(), 198_363);
        assert_eq!(
            reparsed.entries[1].text,
            "Toàn cầu (Thử nghiệm độ dài dài hơn nhiều lần 1234567890)"
        );
        assert_eq!(reparsed.entries[2].text, "CL");
        assert_eq!(reparsed.entries[198_362].text, parsed.entries[198_362].text);
    }
}
