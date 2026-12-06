use regex::Regex;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::OnceLock;

fn fm_token_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[%[^\]]+\]").unwrap())
}

fn brace_tag_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\{[a-zA-Z0-9_#-]+\}").unwrap())
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct QaReport {
    pub has_tokens: bool,
    pub untranslated: bool,
    pub broken_token: bool,
    pub legacy_male_tag: bool,
    pub missing_tokens: Vec<String>,
    pub extra_tokens: Vec<String>,
    pub syntax_errors: Vec<String>,
}

/// Normalize FM24 `[%male#...]` / `[%female#...]` to FM27 `[%person#...]` for structural token comparison
pub fn normalize_fm_token(tok: &str) -> String {
    if let Some(rest) = tok.strip_prefix("[%male#") {
        format!("[%person#{rest}")
    } else if let Some(rest) = tok.strip_prefix("[%female#") {
        format!("[%person#{rest}")
    } else {
        tok.to_string()
    }
}

pub fn extract_tokens(text: &str) -> Vec<String> {
    fm_token_re()
        .find_iter(text)
        .map(|m| m.as_str().to_string())
        .collect()
}

pub fn has_unclosed_fm_token(text: &str) -> bool {
    let mut search = text;
    while let Some(pos) = search.find("[%") {
        let after = &search[pos + 2..];
        match after.find(']') {
            None => return true,
            Some(end) => {
                // Another "[%" before "]" means unclosed token
                if after[..end].contains("[%") {
                    return true;
                }
                search = &after[end + 1..];
            }
        }
    }
    false
}

pub fn is_untranslated(english: &str, vietnamese: &str) -> bool {
    let vi = vietnamese.trim();
    if vi.is_empty() {
        return !english.trim().is_empty();
    }
    let en = english.trim();
    if en.is_empty() {
        return false;
    }
    if vi != en {
        return false;
    }
    // Strip tokens and check if meaningful English text remains (> 2 alpha chars)
    let stripped = fm_token_re().replace_all(en, "");
    let stripped = brace_tag_re().replace_all(&stripped, "");
    let alpha_count = stripped.chars().filter(|c| c.is_alphabetic()).count();
    if alpha_count <= 2 {
        return false;
    }
    // Common universal short codes that stay identical in Vietnamese (U18, U21, VAR, FIFA, UEFA, GK, etc.)
    let upper = stripped.trim().to_ascii_uppercase();
    if matches!(
        upper.as_str(),
        "VAR" | "FIFA" | "UEFA" | "AFC" | "CAF" | "CONMEBOL" | "CONCACAF" | "OFC" | "FPS" | "HDR" | "URL" | "OK" | "XML" | "PNG" | "JPG" | "RGB" | "HEX"
    ) {
        return false;
    }
    true
}

/// Extracts canonical FM base variable `entity#num` (normalizing male/female -> person)
fn base_var_id(tok: &str) -> String {
    let norm = normalize_fm_token(tok);
    let inner = norm.trim_start_matches("[%").trim_end_matches(']');
    if let Some(hash_pos) = inner.find('#') {
        let after = &inner[hash_pos + 1..];
        let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            return format!("{}#{}", inner[..hash_pos].to_ascii_lowercase(), digits);
        }
    }
    inner.to_ascii_lowercase()
}

/// Pronoun/grammar-only FM tokens that Vietnamese naturally expresses with words ("bạn", "anh ấy", "tôi", "của họ")
fn is_pronoun_or_hidden_token(tok: &str) -> bool {
    let tl = tok.to_ascii_lowercase();
    const SUFFIXES: &[&str] = &[
        "-he]", "-his]", "-him]", "-himself]",
        "-she]", "-her]", "-hers]", "-herself]",
        "-they]", "-them]", "-their]", "-theirs]", "-themselves]",
        "-you]", "-your]", "-yours]", "-yourself]", "-yourselves]",
        "-i]", "-me]", "-my]", "-mine]", "-myself]",
        "-we]", "-us]", "-our]", "-ours]", "-ourselves]",
        "-it]", "-its]", "-itself]",
        "-hidden]",
    ];
    SUFFIXES.iter().any(|s| tl.ends_with(s))
}

pub fn analyze_entry(english: &str, vietnamese: &str) -> QaReport {
    let en_tokens = extract_tokens(english);
    let vi_tokens = extract_tokens(vietnamese);
    let has_tokens = !en_tokens.is_empty() || !vi_tokens.is_empty();
    let untranslated = is_untranslated(english, vietnamese);

    let mut syntax_errors = Vec::new();
    if has_unclosed_fm_token(vietnamese) {
        syntax_errors.push("Thẻ biến [%...] chưa đóng dấu ']' hoặc bị lồng sai.".into());
    }

    // Detect FM24 legacy [%male#...] / [%female#...] when EN uses [%person#...]
    let legacy_male_tag = !english.is_empty()
        && en_tokens.iter().any(|t| t.starts_with("[%person#"))
        && vi_tokens
            .iter()
            .any(|t| t.starts_with("[%male#") || t.starts_with("[%female#"));

    let mut missing_tokens = Vec::new();
    let mut extra_tokens = Vec::new();

    if !english.is_empty() && has_tokens {
        let mut en_all_bases: HashMap<String, String> = HashMap::new();
        let mut en_req_bases: HashMap<String, String> = HashMap::new();
        for t in &en_tokens {
            let b = base_var_id(t);
            en_all_bases.entry(b.clone()).or_insert_with(|| t.clone());
            if !is_pronoun_or_hidden_token(t) {
                en_req_bases.entry(b).or_insert_with(|| t.clone());
            }
        }

        let mut vi_all_bases: HashMap<String, String> = HashMap::new();
        for t in &vi_tokens {
            let b = base_var_id(t);
            vi_all_bases.entry(b).or_insert_with(|| t.clone());
        }

        for (b, orig) in &en_req_bases {
            if !vi_all_bases.contains_key(b) {
                missing_tokens.push(orig.clone());
            }
        }
        for (b, orig) in &vi_all_bases {
            if !en_all_bases.contains_key(b) {
                extra_tokens.push(orig.clone());
            }
        }
        missing_tokens.sort();
        extra_tokens.sort();
    }

    let broken_token =
        !syntax_errors.is_empty() || !missing_tokens.is_empty() || !extra_tokens.is_empty();

    QaReport {
        has_tokens,
        untranslated,
        broken_token,
        legacy_male_tag,
        missing_tokens,
        extra_tokens,
        syntax_errors,
    }
}

/// Converts legacy FM24 `[%male#...]` / `[%female#...]` tags to FM27 `[%person#...]` where EN uses `[%person#...]`
pub fn upgrade_legacy_male_tags(english: &str, vietnamese: &str) -> String {
    if !english.contains("[%person#") {
        return vietnamese.to_string();
    }
    vietnamese
        .replace("[%male#", "[%person#")
        .replace("[%female#", "[%person#")
}

/// Renders an instant realistic FM27 in-game preview by replacing `[%...]` tokens with sample football values
pub fn render_live_preview(text: &str) -> String {
    let replaced = fm_token_re().replace_all(text, |caps: &regex::Captures| {
        let tok = caps.get(0).map(|m| m.as_str()).unwrap_or("");
        let inner = tok.trim_start_matches("[%").trim_end_matches(']').to_ascii_lowercase();

        if inner.starts_with("team#2") || inner.starts_with("club#2") {
            "Arsenal"
        } else if inner.starts_with("team#") || inner.starts_with("club#") {
            "Man Utd"
        } else if inner.starts_with("person#2") || inner.starts_with("male#2") || inner.starts_with("female#2") {
            if inner.contains("surname") { "Fernandes" } else { "Bruno Fernandes" }
        } else if inner.starts_with("person#") || inner.starts_with("male#") || inner.starts_with("female#") {
            if inner.contains("surname") { "Mbeumo" } else if inner.contains("first") { "Bryan" } else { "Bryan Mbeumo" }
        } else if inner.starts_with("comp#") {
            if inner.contains("short") { "NHA" } else { "Ngoại Hạng Anh" }
        } else if inner.starts_with("award#") {
            "Cầu thủ xuất sắc nhất tháng"
        } else if inner.starts_with("nation#") {
            if inner.contains("nationality") { "Anh" } else { "Vương quốc Anh" }
        } else if inner.starts_with("cash#") || inner.starts_with("money#") || inner.starts_with("wage#") {
            "£45M"
        } else if inner.starts_with("number#2") {
            "3"
        } else if inner.starts_with("number#3") {
            "2026"
        } else if inner.starts_with("number#") {
            "18"
        } else if inner.starts_with("date#") {
            "15/08/2026"
        } else if inner.starts_with("stadium#") {
            "Old Trafford"
        } else if inner.starts_with("city#") {
            "Manchester"
        } else if inner.starts_with("position#") {
            "Tiền đạo cánh phải"
        } else if inner.starts_with("fraction#") {
            "3/5"
        } else if inner.starts_with("score#") {
            "2-1"
        } else if inner.starts_with("month#") {
            "Tháng 8"
        } else if inner.starts_with("year#") {
            "2026"
        } else {
            "〈Dữ liệu〉"
        }
    });

    // Clean common FM inline modifiers for preview
    replaced
        .replace("{upper}", "")
        .replace("{lower}", "")
        .replace("{s}", "'s")
        .to_string()
}
