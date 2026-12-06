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

// ============================================================================
// Smart Topic Classification (Zero-Allocation)
// ============================================================================

pub const TOPIC_OTHER: u8 = 0;
pub const TOPIC_TRANSFER: u8 = 1;
pub const TOPIC_MEDIA: u8 = 2;
pub const TOPIC_MATCH: u8 = 3;
pub const TOPIC_SQUAD: u8 = 4;
pub const TOPIC_UI: u8 = 5;
pub const TOPIC_CLUB: u8 = 6;

pub fn topic_code_from_str(s: &str) -> Option<u8> {
    let t = s.trim();
    if t.eq_ignore_ascii_case("transfer") {
        Some(TOPIC_TRANSFER)
    } else if t.eq_ignore_ascii_case("media") {
        Some(TOPIC_MEDIA)
    } else if t.eq_ignore_ascii_case("match") {
        Some(TOPIC_MATCH)
    } else if t.eq_ignore_ascii_case("squad") {
        Some(TOPIC_SQUAD)
    } else if t.eq_ignore_ascii_case("ui") {
        Some(TOPIC_UI)
    } else if t.eq_ignore_ascii_case("club") {
        Some(TOPIC_CLUB)
    } else if t.eq_ignore_ascii_case("other") {
        Some(TOPIC_OTHER)
    } else if t.is_empty() || t.eq_ignore_ascii_case("all") {
        None
    } else {
        None
    }
}

/// Zero-allocation ASCII word-prefix check: `needle` must start at a non-ASCII-alphabetic boundary.
#[inline]
fn contains_word_prefix(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    let bytes = haystack.as_bytes();
    let mut offset = 0;
    while let Some(pos) = haystack[offset..].find(needle) {
        let abs = offset + pos;
        if abs == 0 || !bytes[abs - 1].is_ascii_alphabetic() {
            return true;
        }
        offset = abs + 1;
    }
    false
}

/// Zero-allocation ASCII whole-word check: `needle` bounded on both sides by non-ASCII-alphabetic bytes.
#[inline]
fn contains_whole_word(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    let bytes = haystack.as_bytes();
    let nlen = needle.len();
    let mut offset = 0;
    while let Some(pos) = haystack[offset..].find(needle) {
        let abs = offset + pos;
        let left_ok = abs == 0 || !bytes[abs - 1].is_ascii_alphabetic();
        let right_pos = abs + nlen;
        let right_ok = right_pos >= bytes.len() || !bytes[right_pos].is_ascii_alphabetic();
        if left_ok && right_ok {
            return true;
        }
        offset = abs + 1;
    }
    false
}

#[inline]
fn any_word_prefix(text: &str, keywords: &[&str]) -> bool {
    keywords.iter().any(|kw| contains_word_prefix(text, kw))
}

fn classify_topic_keywords(text: &str) -> Option<u8> {
    if text.is_empty() {
        return None;
    }

    // 1. Transfer
    const TRANSFER_PREFIXES: &[&str] = &[
        "transfer",
        "loan",
        "contract",
        "wage",
        "agent",
        "release clause",
        "signing",
        "scout",
        "bidding",
    ];
    if any_word_prefix(text, TRANSFER_PREFIXES)
        || contains_whole_word(text, "bid")
        || contains_whole_word(text, "bids")
    {
        return Some(TOPIC_TRANSFER);
    }

    // 2. Media (use whole-word for "press" so "pressing" -> MATCH and "impressed" is not misclassified)
    const MEDIA_PREFIXES: &[&str] = &[
        "conference",
        "media",
        "journalist",
        "interview",
        "headline",
        "social",
        "rumour",
        "rumor",
        "pundit",
        "news",
    ];
    if contains_whole_word(text, "press") || any_word_prefix(text, MEDIA_PREFIXES) {
        return Some(TOPIC_MEDIA);
    }

    // 3. Match
    const MATCH_PREFIXES: &[&str] = &[
        "match",
        "goal",
        "tactic",
        "formation",
        "pressing",
        "pitch",
        "referee",
        "penalty",
        "commentary",
        "half-time",
        "clean sheet",
        "substitution",
        "kick-off",
        "offside",
        "corner",
        "score",
    ];
    if any_word_prefix(text, MATCH_PREFIXES) {
        return Some(TOPIC_MATCH);
    }

    // 4. Squad
    const SQUAD_PREFIXES: &[&str] = &[
        "morale",
        "training",
        "injury",
        "physio",
        "medical",
        "youth",
        "academy",
        "captain",
        "squad",
        "dressing room",
        "player interaction",
        "playing time",
        "fitness",
    ];
    if any_word_prefix(text, SQUAD_PREFIXES) || text.contains("happiness") {
        return Some(TOPIC_SQUAD);
    }

    // 5. Club & Competition
    const CLUB_PREFIXES: &[&str] = &[
        "board",
        "competition",
        "league",
        "stadium",
        "finance",
        "sponsor",
        "reputation",
        "chairman",
        "budget",
        "champions",
        "relegation",
    ];
    if any_word_prefix(text, CLUB_PREFIXES)
        || contains_whole_word(text, "cup")
        || contains_whole_word(text, "cups")
        || text.contains("[%comp#")
        || text.contains("[%stadium#")
    {
        return Some(TOPIC_CLUB);
    }

    // 6. UI
    const UI_PREFIXES: &[&str] = &[
        "button",
        "menu",
        "screen",
        "column",
        "tooltip",
        "header",
        "panel",
        "dialog",
        "label",
        "dropdown",
        "filter",
        "setting",
    ];
    if any_word_prefix(text, UI_PREFIXES)
        || contains_whole_word(text, "tab")
        || contains_whole_word(text, "tabs")
    {
        return Some(TOPIC_UI);
    }

    None
}

/// Fast zero-allocation topic classifier inspecting `comment_lower` first, then `english_lower`.
pub fn classify_topic(english_lower: &str, comment_lower: &str) -> u8 {
    if let Some(topic) = classify_topic_keywords(comment_lower) {
        return topic;
    }
    if let Some(topic) = classify_topic_keywords(english_lower) {
        return topic;
    }

    let trimmed = english_lower.trim();
    if !trimmed.is_empty()
        && trimmed.chars().count() <= 28
        && !trimmed.contains('.')
        && !trimmed.contains('!')
        && !trimmed.contains('?')
    {
        return TOPIC_UI;
    }

    TOPIC_OTHER
}

// ============================================================================
// FM27 UI Context & Overflow Detector
// ============================================================================

fn any_brace_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\{[^}]+\}").unwrap())
}

fn readable_char_len(text: &str) -> usize {
    let stripped = fm_token_re().replace_all(text, "");
    let stripped = any_brace_re().replace_all(&stripped, "");
    stripped
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .count()
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct UiContextReport {
    pub kind: String,          // "button" | "headline" | "inbox" | "tactics" | "general"
    pub label: String,         // Vietnamese human label
    pub en_len: usize,
    pub vi_len: usize,
    pub ratio_pct: u32,        // 100 when equal; 0 if en_len == 0
    pub overflow_risk: String, // "ok" | "warn" | "high"
    pub warning: Option<String>,
}

pub fn analyze_ui_context(english: &str, vietnamese: &str, comment: &str) -> UiContextReport {
    let en_len = readable_char_len(english);
    let vi_len = readable_char_len(vietnamese);
    let ratio_pct: u32 = if en_len == 0 {
        0
    } else {
        ((vi_len as u64 * 100 + (en_len as u64) / 2) / (en_len as u64)) as u32
    };

    let comment_lower = comment.to_ascii_lowercase();

    const BUTTON_KWS: &[&str] = &["button", "label", "column", "header", "menu"];
    const HEADLINE_KWS: &[&str] = &["headline", "news", "title", "feed"];
    const INBOX_KWS: &[&str] = &["inbox", "email", "message", "letter"];
    const TACTICS_KWS: &[&str] = &["tactic", "match", "role", "pitch"];

    let kind = if any_word_prefix(&comment_lower, BUTTON_KWS)
        || contains_whole_word(&comment_lower, "tab")
        || contains_whole_word(&comment_lower, "tabs")
    {
        "button"
    } else if any_word_prefix(&comment_lower, HEADLINE_KWS) {
        "headline"
    } else if any_word_prefix(&comment_lower, INBOX_KWS) {
        "inbox"
    } else if any_word_prefix(&comment_lower, TACTICS_KWS) {
        "tactics"
    } else if en_len > 0 && en_len <= 24 && !english.contains('.') {
        "button"
    } else if en_len >= 120 {
        "inbox"
    } else {
        "general"
    };

    let label = match kind {
        "button" => "Nút bấm / Nhãn UI",
        "headline" => "Tiêu đề Tin tức",
        "inbox" => "Hộp thư Inbox",
        "tactics" => "Chiến thuật / Trận đấu",
        _ => "Văn bản chung",
    };

    let (overflow_risk, warning) = match kind {
        "button" if (3..=26).contains(&en_len) => {
            if ratio_pct >= 175 && vi_len >= 16 {
                (
                    "high",
                    Some(format!(
                        "Nguy cơ tràn chữ cao trên nút/nhãn UI ({vi_len} vs {en_len} ký tự, {ratio_pct}%). Nên rút gọn súc tích hơn."
                    )),
                )
            } else if ratio_pct >= 145 && vi_len >= 12 {
                (
                    "warn",
                    Some(format!(
                        "Bản dịch hơi dài cho nút/nhãn UI ({vi_len} vs {en_len} ký tự, {ratio_pct}%). Cân nhắc viết gọn hơn."
                    )),
                )
            } else {
                ("ok", None)
            }
        }
        "headline" if en_len >= 10 => {
            if ratio_pct >= 160 && vi_len >= 65 {
                (
                    "high",
                    Some(format!(
                        "Tiêu đề quá dài ({vi_len} vs {en_len} ký tự, {ratio_pct}%), dễ bị cắt chữ trên giao diện tin tức."
                    )),
                )
            } else if ratio_pct >= 140 && vi_len >= 50 {
                (
                    "warn",
                    Some(format!(
                        "Tiêu đề hơi dài ({vi_len} vs {en_len} ký tự, {ratio_pct}%), nên rút gọn để hiển thị đẹp hơn."
                    )),
                )
            } else {
                ("ok", None)
            }
        }
        _ if en_len >= 15 => {
            if ratio_pct >= 165 && vi_len >= 40 {
                (
                    "warn",
                    Some(format!(
                        "Bản dịch dài hơn nhiều so với bản gốc ({vi_len} vs {en_len} ký tự, {ratio_pct}%), nên kiểm tra độ gọn trong game."
                    )),
                )
            } else {
                ("ok", None)
            }
        }
        _ => ("ok", None),
    };

    UiContextReport {
        kind: kind.to_string(),
        label: label.to_string(),
        en_len,
        vi_len,
        ratio_pct,
        overflow_risk: overflow_risk.to_string(),
        warning,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn topic_code_from_str_maps_all_known_values() {
        assert_eq!(topic_code_from_str("transfer"), Some(TOPIC_TRANSFER));
        assert_eq!(topic_code_from_str("media"), Some(TOPIC_MEDIA));
        assert_eq!(topic_code_from_str("match"), Some(TOPIC_MATCH));
        assert_eq!(topic_code_from_str("squad"), Some(TOPIC_SQUAD));
        assert_eq!(topic_code_from_str("ui"), Some(TOPIC_UI));
        assert_eq!(topic_code_from_str("club"), Some(TOPIC_CLUB));
        assert_eq!(topic_code_from_str("other"), Some(TOPIC_OTHER));
        assert_eq!(topic_code_from_str("all"), None);
        assert_eq!(topic_code_from_str(""), None);
        assert_eq!(topic_code_from_str("unknown"), None);
    }

    #[test]
    fn classify_topic_checks_comment_first_and_handles_fm_keywords() {
        // Comment takes priority over English text
        assert_eq!(
            classify_topic("confirm selection", "transfer offer dialog"),
            TOPIC_TRANSFER
        );
        assert_eq!(
            classify_topic("big win today", "press conference quote"),
            TOPIC_MEDIA
        );
        // "pressing" should classify as MATCH, NOT MEDIA ("press")
        assert_eq!(
            classify_topic("use high pressing intensity in midfield.", ""),
            TOPIC_MATCH
        );
        // "impressed" should NOT trigger MEDIA ("press")
        assert_eq!(
            classify_topic("the coach was impressed with training today.", ""),
            TOPIC_SQUAD
        );
        // FM comp/stadium tokens -> CLUB
        assert_eq!(
            classify_topic("played at [%stadium#1] tonight.", ""),
            TOPIC_CLUB
        );
        assert_eq!(
            classify_topic("winners of [%comp#1-short] receive prize money.", ""),
            TOPIC_CLUB
        );
        // Short label without sentence punctuation -> UI
        assert_eq!(classify_topic("continue", ""), TOPIC_UI);
        // Long generic sentence without keywords -> OTHER ("suitable" must not trigger "tab")
        assert_eq!(
            classify_topic("he is a suitable option to consider for now.", ""),
            TOPIC_OTHER
        );
    }

    #[test]
    fn analyze_ui_context_strips_tokens_and_detects_overflow() {
        // Button high overflow
        let btn_high = analyze_ui_context(
            "[%person#1] {upper}Offer",
            "[%person#1] Gửi lời đề nghị chính thức ngay",
            "button label",
        );
        assert_eq!(btn_high.kind, "button");
        assert_eq!(btn_high.label, "Nút bấm / Nhãn UI");
        assert_eq!(btn_high.en_len, 5); // "Offer"
        assert!(btn_high.vi_len >= 16);
        assert!(btn_high.ratio_pct >= 175);
        assert_eq!(btn_high.overflow_risk, "high");
        assert!(btn_high.warning.is_some());

        // Button OK
        let btn_ok = analyze_ui_context("Confirm", "Xác nhận", "");
        assert_eq!(btn_ok.kind, "button");
        assert_eq!(btn_ok.en_len, 7);
        assert_eq!(btn_ok.vi_len, 8);
        assert_eq!(btn_ok.overflow_risk, "ok");
        assert!(btn_ok.warning.is_none());

        // Headline high overflow
        let hl = analyze_ui_context(
            "Manager thrilled with late derby winner",
            "Huấn luyện viên trưởng bày tỏ sự phấn khích tột độ sau bàn thắng quyết định ở phút bù giờ",
            "news headline",
        );
        assert_eq!(hl.kind, "headline");
        assert_eq!(hl.label, "Tiêu đề Tin tức");
        assert_eq!(hl.overflow_risk, "high");
        assert!(hl.warning.is_some());

        // Tactics context
        let tac = analyze_ui_context("Inside Forward", "Tiền đạo cánh bó vào trong", "tactics role");
        assert_eq!(tac.kind, "tactics");
        assert_eq!(tac.label, "Chiến thuật / Trận đấu");
        assert_eq!(tac.overflow_risk, "ok");

        // Inbox auto-detected by length >= 120 and general warn threshold
        let long_en = "This is a long club inbox message informing the manager about upcoming schedule updates and important administrative notes for the week ahead.";
        let inbox = analyze_ui_context(long_en, "Thông báo ngắn gọn.", "");
        assert_eq!(inbox.kind, "inbox");
        assert_eq!(inbox.label, "Hộp thư Inbox");
        assert_eq!(inbox.overflow_risk, "ok");

        // Empty English gives ratio_pct == 0
        let empty = analyze_ui_context("", "Xin chào", "");
        assert_eq!(empty.en_len, 0);
        assert_eq!(empty.ratio_pct, 0);
        assert_eq!(empty.overflow_risk, "ok");

        // Collapsed whitespace runs after stripping tokens match TS readableCharLen
        let ws = analyze_ui_context(
            "Sign [%person#1]   for   [%team#1]",
            "Ký   [%person#1]   cho [%team#1]",
            "button",
        );
        assert_eq!(ws.en_len, "Sign for".chars().count());
        assert_eq!(ws.vi_len, "Ký cho".chars().count());
    }
}
