use std::fs;
use std::path::Path;

/// Escapes a single CSV field according to RFC 4180.
pub fn escape_csv_field(field: &str) -> String {
    if field.contains([',', '"', '\n', '\r']) {
        let mut out = String::with_capacity(field.len() + 4);
        out.push('"');
        for ch in field.chars() {
            if ch == '"' {
                out.push('"');
                out.push('"');
            } else {
                out.push(ch);
            }
        }
        out.push('"');
        out
    } else {
        field.to_string()
    }
}

/// Formats rows into a UTF-8 with BOM CSV string (opens cleanly in Microsoft Excel with Vietnamese accents).
pub fn serialize_csv_utf8_bom(headers: &[&str], rows: &[Vec<String>]) -> String {
    let mut out = String::with_capacity(rows.len() * 64 + 128);
    out.push('\u{feff}');
    for (i, h) in headers.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str(&escape_csv_field(h));
    }
    out.push_str("\r\n");
    for row in rows {
        for (i, col) in row.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&escape_csv_field(col));
        }
        out.push_str("\r\n");
    }
    out
}

/// Parses RFC-4180 CSV text (including UTF-8 BOM, CRLF/LF, and quoted multiline fields).
pub fn parse_csv_rows(raw: &str) -> Vec<Vec<String>> {
    let input = raw.trim_start_matches('\u{feff}');
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    field.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                field.push(ch);
            }
        } else {
            match ch {
                '"' if field.is_empty() => {
                    in_quotes = true;
                }
                ',' => {
                    current_row.push(std::mem::take(&mut field));
                }
                '\r' => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    current_row.push(std::mem::take(&mut field));
                    if !current_row.iter().all(|s| s.trim().is_empty()) {
                        rows.push(std::mem::take(&mut current_row));
                    } else {
                        current_row.clear();
                    }
                }
                '\n' => {
                    current_row.push(std::mem::take(&mut field));
                    if !current_row.iter().all(|s| s.trim().is_empty()) {
                        rows.push(std::mem::take(&mut current_row));
                    } else {
                        current_row.clear();
                    }
                }
                _ => {
                    field.push(ch);
                }
            }
        }
    }

    if !field.is_empty() || !current_row.is_empty() {
        current_row.push(field);
        if !current_row.iter().all(|s| s.trim().is_empty()) {
            rows.push(current_row);
        }
    }

    rows
}

pub fn write_csv_file(path: &Path, headers: &[&str], rows: &[Vec<String>]) -> Result<(), String> {
    let content = serialize_csv_utf8_bom(headers, rows);
    fs::write(path, content).map_err(|e| format!("Không ghi được file CSV: {e}"))
}

pub fn read_csv_file(path: &Path) -> Result<Vec<Vec<String>>, String> {
    let raw = fs::read_to_string(path).map_err(|e| format!("Không đọc được file CSV: {e}"))?;
    Ok(parse_csv_rows(&raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_roundtrip_handles_vietnamese_quotes_commas_and_newlines() {
        let headers = ["key_id", "english", "vietnamese"];
        let rows = vec![
            vec![
                "1001".into(),
                "\"Hello, world\"\nLine 2".into(),
                "\"Xin chào, thế giới\"\nDòng 2".into(),
            ],
            vec![
                "1002".into(),
                "[%person#1-surname] scored!".into(),
                "[%person#1-surname] đã ghi bàn!".into(),
            ],
        ];
        let encoded = serialize_csv_utf8_bom(&headers, &rows);
        assert!(encoded.starts_with('\u{feff}'));
        let parsed = parse_csv_rows(&encoded);
        assert_eq!(parsed.len(), 3);
        assert_eq!(parsed[0], vec!["key_id", "english", "vietnamese"]);
        assert_eq!(parsed[1][1], "\"Hello, world\"\nLine 2");
        assert_eq!(parsed[1][2], "\"Xin chào, thế giới\"\nDòng 2");
        assert_eq!(parsed[2][2], "[%person#1-surname] đã ghi bàn!");
    }
}
