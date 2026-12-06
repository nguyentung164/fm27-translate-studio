use crate::consistency::collect_unify_updates;
use crate::csv_io::{read_csv_file, write_csv_file};
use crate::glossary::{default_fm_glossary, GlossaryTerm};
use crate::ltc::{LtcEntry, LtcFile};
use crate::ltf::{export_ltf_file, load_ltf_or_zip};
use crate::patch_merger::PatchApplyPlan;
use crate::qa::{
    analyze_entry, analyze_ui_context, classify_topic, render_live_preview, topic_code_from_str,
    upgrade_legacy_male_tags, QaReport, UiContextReport, TOPIC_CLUB, TOPIC_MATCH, TOPIC_MEDIA,
    TOPIC_OTHER, TOPIC_SQUAD, TOPIC_TRANSFER, TOPIC_UI,
};
use crate::translate::AiSettings;
use chrono::Local;
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub last_ltc_path: Option<String>,
    pub last_en_path: Option<String>,
    pub auto_backup: bool,
    pub ai: AiSettings,
    pub glossary: Vec<GlossaryTerm>,
    pub bookmarks: Vec<u32>,
    #[serde(default)]
    pub game_deploy_dir: Option<String>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            last_ltc_path: None,
            last_en_path: None,
            auto_backup: true,
            ai: AiSettings::default(),
            glossary: default_fm_glossary(),
            bookmarks: Vec::new(),
            game_deploy_dir: None,
        }
    }
}

pub fn config_file_path() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("FM27VietHoaStudio").join("config.json")
}

pub fn load_app_config() -> AppConfig {
    let p = config_file_path();
    if let Ok(raw) = fs::read_to_string(&p) {
        if let Ok(mut cfg) = serde_json::from_str::<AppConfig>(&raw) {
            if cfg.glossary.is_empty() {
                cfg.glossary = default_fm_glossary();
            }
            cfg.ai.ensure_default_profiles();
            return cfg;
        }
    }
    AppConfig::default()
}

pub fn save_app_config(cfg: &AppConfig) -> Result<(), String> {
    let p = config_file_path();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Không tạo được thư mục cấu hình: {e}"))?;
    }
    let json =
        serde_json::to_string_pretty(cfg).map_err(|e| format!("Lỗi tuần tự hóa cấu hình: {e}"))?;
    fs::write(&p, json).map_err(|e| format!("Không lưu được file cấu hình: {e}"))
}

#[derive(Debug, Clone)]
pub struct EntryRecord {
    pub index: usize,
    pub key_id: u32,
    pub raw_key: u32,
    pub flag: u8,
    pub english: String,
    pub comment: String,
    pub original_vi: String,
    pub vietnamese: String,
    pub english_lower: String,
    pub vietnamese_lower: String,
    pub comment_lower: String,
    pub bookmarked: bool,
    pub has_tokens: bool,
    pub untranslated: bool,
    pub broken_token: bool,
    pub legacy_male_tag: bool,
    pub topic: u8,
}

impl EntryRecord {
    pub fn is_modified(&self) -> bool {
        self.vietnamese != self.original_vi
    }

    pub fn recompute_qa(&mut self) {
        let qa = analyze_entry(&self.english, &self.vietnamese);
        self.has_tokens = qa.has_tokens;
        self.untranslated = qa.untranslated;
        self.broken_token = qa.broken_token;
        self.legacy_male_tag = qa.legacy_male_tag;
    }
}

#[derive(Debug, Clone)]
pub struct UndoBatch {
    pub label: String,
    pub changes: Vec<(usize, String, String)>, // (index, old_vi, new_vi)
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct TopicCountsDto {
    pub transfer: usize,
    pub media: usize,
    #[serde(rename = "match")]
    pub match_topic: usize,
    pub squad: usize,
    pub ui: usize,
    pub club: usize,
    pub other: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceStats {
    pub loaded: bool,
    pub ltc_path: String,
    pub en_path: String,
    pub lang_name: String,
    pub total: usize,
    pub translated: usize,
    pub untranslated: usize,
    pub broken_tokens: usize,
    pub legacy_male_tags: usize,
    pub has_tokens: usize,
    pub modified: usize,
    pub bookmarked: usize,
    pub missing_from_ltc: usize,
    pub can_undo: bool,
    pub can_redo: bool,
    pub undo_label: String,
    pub redo_label: String,
    pub topic_counts: TopicCountsDto,
    pub topic_translated_counts: TopicCountsDto,
}

#[derive(Debug, Clone, Serialize)]
pub struct EntryRowDto {
    pub index: usize,
    pub key_id: u32,
    pub english: String,
    pub vietnamese: String,
    pub comment: String,
    pub modified: bool,
    pub bookmarked: bool,
    pub untranslated: bool,
    pub broken_token: bool,
    pub legacy_male_tag: bool,
    pub has_tokens: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct EntryDetailDto {
    pub index: usize,
    pub key_id: u32,
    pub raw_key: u32,
    pub english: String,
    pub comment: String,
    pub original_vi: String,
    pub vietnamese: String,
    pub modified: bool,
    pub bookmarked: bool,
    pub qa: QaReport,
    pub preview_vi: String,
    pub preview_en: String,
    pub ui_context: UiContextReport,
}

#[derive(Debug, Clone, Serialize)]
pub struct QueryResultDto {
    pub total_matched: usize,
    pub rows: Vec<EntryRowDto>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct QueryParams {
    pub filter: String, // "all" | "untranslated" | "broken_tokens" | "legacy_male" | "has_tokens" | "modified" | "bookmarked"
    pub search: String,
    pub search_in: String, // "all" | "vi" | "en" | "key" | "comment"
    pub use_regex: bool,
    pub case_sensitive: bool,
    pub offset: usize,
    pub limit: usize,
    #[serde(default)]
    pub topic: String,
    #[serde(default)]
    pub sort_by: String, // "default" | "key_asc" | "key_desc" | "en_len_asc" | "en_len_desc" | "vi_len_desc" | "ratio_desc"
    #[serde(default)]
    pub max_en_len: usize, // 0 = unlimited
}

#[derive(Debug, Clone, Serialize)]
pub struct TmAutoFillSampleDto {
    pub index: usize,
    pub key_id: u32,
    pub english: String,
    pub suggested_vi: String,
    pub source_key_id: u32,
    pub frequency: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct TmAutoFillPreviewDto {
    pub total_fillable: usize,
    pub samples: Vec<TmAutoFillSampleDto>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DeployInfoDto {
    pub configured_dir: Option<String>,
    pub detected_dir: Option<String>,
    pub cache_dir: Option<String>,
    pub cache_exists: bool,
    pub ltc_filename: String,
    pub same_as_workspace: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DeployResultDto {
    pub deployed_path: String,
    pub backup_path: Option<String>,
    pub same_as_workspace: bool,
    pub cache_files_removed: usize,
    pub stats: WorkspaceStats,
}

#[derive(Debug, Clone, Serialize)]
pub struct TmMatchDto {
    pub index: usize,
    pub key_id: u32,
    pub english: String,
    pub vietnamese: String,
    pub score: u8, // 0..100
}

#[derive(Debug, Clone, Serialize)]
pub struct ReplacePreviewItem {
    pub index: usize,
    pub key_id: u32,
    pub before: String,
    pub after: String,
    pub english: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReplacePreviewDto {
    pub total_matches: usize,
    pub samples: Vec<ReplacePreviewItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetectedPaths {
    pub ltc_path: Option<String>,
    pub en_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JsonPatchItem {
    pub key_id: u32,
    #[serde(default)]
    pub english: String,
    pub vietnamese: String,
}

pub struct WorkspaceState {
    pub loaded: bool,
    pub ltc_path: String,
    pub en_path: String,
    pub ltc_meta: Option<LtcMeta>,
    pub entries: Vec<EntryRecord>,
    pub key_to_index: HashMap<u32, usize>,
    pub missing_en_entries: Vec<(u32, String, String)>, // keys in EN source not yet in LTC
    pub undo_stack: Vec<UndoBatch>,
    pub redo_stack: Vec<UndoBatch>,
    pub config: AppConfig,
}

#[derive(Debug, Clone)]
pub struct LtcMeta {
    pub magic: [u8; 8],
    pub build_stamp: u32,
    pub lang_name: String,
    pub header_flags: u32,
    pub footer_u32: u32,
}

pub struct AppState(pub RwLock<WorkspaceState>);

impl Default for AppState {
    fn default() -> Self {
        let cfg = load_app_config();
        Self(RwLock::new(WorkspaceState {
            loaded: false,
            ltc_path: String::new(),
            en_path: String::new(),
            ltc_meta: None,
            entries: Vec::new(),
            key_to_index: HashMap::new(),
            missing_en_entries: Vec::new(),
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            config: cfg,
        }))
    }
}

pub fn detect_fm27_paths(cfg: &AppConfig) -> DetectedPaths {
    if let Some(ref lp) = cfg.last_ltc_path {
        if Path::new(lp).exists() {
            let ep = cfg
                .last_en_path
                .clone()
                .filter(|p| Path::new(p).exists())
                .or_else(|| find_sibling_en_ref(Path::new(lp)));
            return DetectedPaths {
                ltc_path: Some(lp.clone()),
                en_path: ep,
            };
        }
    }

    let mut candidate_dirs: Vec<PathBuf> = vec![
        PathBuf::from(r"B:\Sport\Football Manager\Football Manager Graphics\languages"),
    ];
    if let Some(doc) = dirs::document_dir() {
        candidate_dirs.push(doc.join("Sports Interactive").join("Football Manager 27").join("languages"));
        candidate_dirs.push(doc.join("Sports Interactive").join("Football Manager 26").join("languages"));
    }

    // Read preferred active language symbol from FM27 preferences if present
    let mut pref_lang: Option<String> = None;
    if let Some(local) = dirs::data_local_dir() {
        let xml_path = local
            .join("Sports Interactive")
            .join("Football Manager 27")
            .join("Preferences")
            .join("version 6")
            .join("current_language.xml");
        if let Ok(xml) = fs::read_to_string(xml_path) {
            if let Some(start) = xml.find("value=\"") {
                let rest = &xml[start + 7..];
                if let Some(end) = rest.find('"') {
                    let v = rest[..end].trim();
                    if !v.is_empty() {
                        pref_lang = Some(v.to_string());
                    }
                }
            }
        }
    }

    for dir in candidate_dirs {
        if !dir.exists() {
            continue;
        }
        // Check preferred language first
        if let Some(ref name) = pref_lang {
            let p = dir.join(format!("{name}.ltc"));
            if p.exists() {
                let ep = find_sibling_en_ref(&p);
                return DetectedPaths {
                    ltc_path: Some(p.to_string_lossy().to_string()),
                    en_path: ep,
                };
            }
        }
        // Otherwise pick first .ltc in directory
        if let Ok(rd) = fs::read_dir(&dir) {
            for ent in rd.flatten() {
                let p = ent.path();
                if p.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("ltc"))
                    .unwrap_or(false)
                {
                    let ep = find_sibling_en_ref(&p);
                    return DetectedPaths {
                        ltc_path: Some(p.to_string_lossy().to_string()),
                        en_path: ep,
                    };
                }
            }
        }
    }

    DetectedPaths {
        ltc_path: None,
        en_path: None,
    }
}

pub fn find_sibling_en_ref(ltc_path: &Path) -> Option<String> {
    let parent = ltc_path.parent()?;
    for name in ["example.zip", "example#2.ltf", "example.ltf", "english.ltf"] {
        let p = parent.join(name);
        if p.exists() {
            return Some(p.to_string_lossy().to_string());
        }
    }
    None
}

impl WorkspaceState {
    pub fn load_workspace(
        &mut self,
        ltc_path_str: &str,
        en_path_opt: Option<&str>,
    ) -> Result<WorkspaceStats, String> {
        let ltc_path = Path::new(ltc_path_str);
        let ltc = LtcFile::from_file(ltc_path)?;

        let resolved_en = en_path_opt
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && Path::new(s).exists())
            .or_else(|| find_sibling_en_ref(ltc_path));

        let en_doc = if let Some(ref ep) = resolved_en {
            match load_ltf_or_zip(Path::new(ep)) {
                Ok(doc) => Some(doc),
                Err(_) => None,
            }
        } else {
            None
        };

        let bookmark_set: HashSet<u32> = self.config.bookmarks.iter().copied().collect();

        let mut entries = Vec::with_capacity(ltc.entries.len());
        let mut key_to_index = HashMap::with_capacity(ltc.entries.len());

        for (idx, e) in ltc.entries.into_iter().enumerate() {
            let kid = e.key_id();
            let (english, comment) = en_doc
                .as_ref()
                .and_then(|d| d.entries.get(&kid))
                .map(|le| (le.english.clone(), le.comment.clone()))
                .unwrap_or_default();

            let english_lower = english.to_lowercase();
            let vietnamese_lower = e.text.to_lowercase();
            let comment_lower = comment.to_lowercase();
            let topic = classify_topic(&english_lower, &comment_lower);

            let mut rec = EntryRecord {
                index: idx,
                key_id: kid,
                raw_key: e.raw_key,
                flag: e.flag,
                english,
                comment,
                original_vi: e.text.clone(),
                vietnamese: e.text,
                english_lower,
                vietnamese_lower,
                comment_lower,
                bookmarked: bookmark_set.contains(&kid),
                has_tokens: false,
                untranslated: false,
                broken_token: false,
                legacy_male_tag: false,
                topic,
            };
            rec.recompute_qa();
            key_to_index.insert(kid, idx);
            entries.push(rec);
        }

        // Collect keys present in English source but missing from LTC
        let mut missing_en_entries = Vec::new();
        if let Some(ref doc) = en_doc {
            for (kid, le) in &doc.entries {
                if !key_to_index.contains_key(kid) {
                    missing_en_entries.push((*kid, le.english.clone(), le.comment.clone()));
                }
            }
            missing_en_entries.sort_by_key(|x| x.0);
        }

        self.loaded = true;
        self.ltc_path = ltc_path_str.to_string();
        self.en_path = resolved_en.clone().unwrap_or_default();
        self.ltc_meta = Some(LtcMeta {
            magic: ltc.magic,
            build_stamp: ltc.build_stamp,
            lang_name: ltc.lang_name,
            header_flags: ltc.header_flags,
            footer_u32: ltc.footer_u32,
        });
        self.entries = entries;
        self.key_to_index = key_to_index;
        self.missing_en_entries = missing_en_entries;
        self.undo_stack.clear();
        self.redo_stack.clear();

        self.config.last_ltc_path = Some(self.ltc_path.clone());
        self.config.last_en_path = resolved_en;
        let _ = save_app_config(&self.config);

        Ok(self.stats())
    }

    pub fn stats(&self) -> WorkspaceStats {
        let mut untranslated = 0usize;
        let mut broken_tokens = 0usize;
        let mut legacy_male_tags = 0usize;
        let mut has_tokens = 0usize;
        let mut modified = 0usize;
        let mut bookmarked = 0usize;
        let mut topic_counts = TopicCountsDto::default();
        let mut topic_translated_counts = TopicCountsDto::default();

        for e in &self.entries {
            if e.untranslated {
                untranslated += 1;
            }
            if e.broken_token {
                broken_tokens += 1;
            }
            if e.legacy_male_tag {
                legacy_male_tags += 1;
            }
            if e.has_tokens {
                has_tokens += 1;
            }
            if e.is_modified() {
                modified += 1;
            }
            if e.bookmarked {
                bookmarked += 1;
            }
            let is_tr = !e.untranslated;
            match e.topic {
                TOPIC_TRANSFER => {
                    topic_counts.transfer += 1;
                    if is_tr {
                        topic_translated_counts.transfer += 1;
                    }
                }
                TOPIC_MEDIA => {
                    topic_counts.media += 1;
                    if is_tr {
                        topic_translated_counts.media += 1;
                    }
                }
                TOPIC_MATCH => {
                    topic_counts.match_topic += 1;
                    if is_tr {
                        topic_translated_counts.match_topic += 1;
                    }
                }
                TOPIC_SQUAD => {
                    topic_counts.squad += 1;
                    if is_tr {
                        topic_translated_counts.squad += 1;
                    }
                }
                TOPIC_UI => {
                    topic_counts.ui += 1;
                    if is_tr {
                        topic_translated_counts.ui += 1;
                    }
                }
                TOPIC_CLUB => {
                    topic_counts.club += 1;
                    if is_tr {
                        topic_translated_counts.club += 1;
                    }
                }
                TOPIC_OTHER => {
                    topic_counts.other += 1;
                    if is_tr {
                        topic_translated_counts.other += 1;
                    }
                }
                _ => {
                    topic_counts.other += 1;
                    if is_tr {
                        topic_translated_counts.other += 1;
                    }
                }
            }
        }

        let total = self.entries.len();
        WorkspaceStats {
            loaded: self.loaded,
            ltc_path: self.ltc_path.clone(),
            en_path: self.en_path.clone(),
            lang_name: self
                .ltc_meta
                .as_ref()
                .map(|m| m.lang_name.clone())
                .unwrap_or_default(),
            total,
            translated: total.saturating_sub(untranslated),
            untranslated,
            broken_tokens,
            legacy_male_tags,
            has_tokens,
            modified,
            bookmarked,
            missing_from_ltc: self.missing_en_entries.len(),
            can_undo: !self.undo_stack.is_empty(),
            can_redo: !self.redo_stack.is_empty(),
            undo_label: self
                .undo_stack
                .last()
                .map(|u| u.label.clone())
                .unwrap_or_default(),
            redo_label: self
                .redo_stack
                .last()
                .map(|u| u.label.clone())
                .unwrap_or_default(),
            topic_counts,
            topic_translated_counts,
        }
    }

    pub fn matches_filter(e: &EntryRecord, filter: &str) -> bool {
        match filter {
            "untranslated" => e.untranslated,
            "broken_tokens" => e.broken_token,
            "legacy_male" => e.legacy_male_tag,
            "has_tokens" => e.has_tokens,
            "modified" => e.is_modified(),
            "bookmarked" => e.bookmarked,
            _ => true,
        }
    }

    pub fn query(&self, params: &QueryParams) -> Result<QueryResultDto, String> {
        let q = params.search.trim();
        let has_q = !q.is_empty();
        let q_lower = q.to_lowercase();
        let q_key: Option<u32> = q.trim_start_matches('#').parse::<u32>().ok();

        let re_opt = if has_q && params.use_regex {
            let re = RegexBuilder::new(q)
                .case_insensitive(!params.case_sensitive)
                .build()
                .map_err(|e| format!("Biểu thức Regex không hợp lệ: {e}"))?;
            Some(re)
        } else {
            None
        };

        let topic_filter = topic_code_from_str(&params.topic);
        let sort_mode = params.sort_by.trim();
        let needs_sort = !sort_mode.is_empty() && sort_mode != "default";
        let max_en_len = params.max_en_len;
        let end = params.offset.saturating_add(params.limit);

        let entry_matches = |e: &EntryRecord| -> bool {
            if !Self::matches_filter(e, &params.filter) {
                return false;
            }
            if let Some(tcode) = topic_filter {
                if e.topic != tcode {
                    return false;
                }
            }
            if max_en_len > 0 {
                let ref_text = if !e.english.is_empty() {
                    &e.english
                } else {
                    &e.vietnamese
                };
                if ref_text.chars().count() > max_en_len {
                    return false;
                }
            }
            // Apply scope presence filter even when search box is empty so clicking scope tabs gives instant feedback
            match params.search_in.as_str() {
                "en" => {
                    if e.english.is_empty() {
                        return false;
                    }
                }
                "vi" => {
                    if e.vietnamese.trim().is_empty() {
                        return false;
                    }
                }
                "comment" => {
                    if e.comment.is_empty() {
                        return false;
                    }
                }
                _ => {}
            }
            if has_q {
                let matched = if let Some(ref re) = re_opt {
                    match params.search_in.as_str() {
                        "vi" => re.is_match(&e.vietnamese),
                        "en" => re.is_match(&e.english),
                        "comment" => re.is_match(&e.comment),
                        "key" => re.is_match(&e.key_id.to_string()),
                        _ => {
                            re.is_match(&e.key_id.to_string())
                                || re.is_match(&e.vietnamese)
                                || re.is_match(&e.english)
                                || re.is_match(&e.comment)
                        }
                    }
                } else if params.case_sensitive {
                    match params.search_in.as_str() {
                        "vi" => e.vietnamese.contains(q),
                        "en" => e.english.contains(q),
                        "comment" => e.comment.contains(q),
                        "key" => {
                            q_key == Some(e.key_id)
                                || e.key_id.to_string().contains(q.trim_start_matches('#'))
                        }
                        _ => {
                            q_key == Some(e.key_id)
                                || e.vietnamese.contains(q)
                                || e.english.contains(q)
                                || e.comment.contains(q)
                        }
                    }
                } else {
                    match params.search_in.as_str() {
                        "vi" => e.vietnamese_lower.contains(&q_lower),
                        "en" => e.english_lower.contains(&q_lower),
                        "comment" => e.comment_lower.contains(&q_lower),
                        "key" => {
                            q_key == Some(e.key_id)
                                || e.key_id.to_string().contains(q.trim_start_matches('#'))
                        }
                        _ => {
                            q_key == Some(e.key_id)
                                || e.vietnamese_lower.contains(&q_lower)
                                || e.english_lower.contains(&q_lower)
                                || e.comment_lower.contains(&q_lower)
                        }
                    }
                };
                if !matched {
                    return false;
                }
            }
            true
        };

        let to_row = |e: &EntryRecord| EntryRowDto {
            index: e.index,
            key_id: e.key_id,
            english: e.english.clone(),
            vietnamese: e.vietnamese.clone(),
            comment: e.comment.clone(),
            modified: e.is_modified(),
            bookmarked: e.bookmarked,
            untranslated: e.untranslated,
            broken_token: e.broken_token,
            legacy_male_tag: e.legacy_male_tag,
            has_tokens: e.has_tokens,
        };

        if !needs_sort {
            let mut total_matched = 0usize;
            let mut rows = Vec::with_capacity(params.limit.min(300));
            for e in &self.entries {
                if !entry_matches(e) {
                    continue;
                }
                if total_matched >= params.offset && total_matched < end {
                    rows.push(to_row(e));
                }
                total_matched += 1;
            }
            return Ok(QueryResultDto {
                total_matched,
                rows,
            });
        }

        // Sorted query path: collect lightweight sort keys for matched entries
        let mut keyed: Vec<(usize, usize)> = Vec::new();
        for e in &self.entries {
            if !entry_matches(e) {
                continue;
            }
            let metric = match sort_mode {
                "key_asc" | "key_desc" => e.key_id as usize,
                "en_len_asc" | "en_len_desc" => {
                    if !e.english.is_empty() {
                        e.english.chars().count()
                    } else {
                        e.vietnamese.chars().count()
                    }
                }
                "vi_len_desc" => e.vietnamese.chars().count(),
                "ratio_desc" => {
                    let en_l = e.english.chars().count();
                    let vi_l = e.vietnamese.chars().count();
                    if en_l == 0 {
                        0
                    } else {
                        (vi_l * 100) / en_l
                    }
                }
                _ => e.index,
            };
            keyed.push((metric, e.index));
        }

        match sort_mode {
            "key_asc" | "en_len_asc" => {
                keyed.sort_unstable_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
            }
            "key_desc" | "en_len_desc" | "vi_len_desc" | "ratio_desc" => {
                keyed.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
            }
            _ => {}
        }

        let total_matched = keyed.len();
        let start = params.offset.min(total_matched);
        let stop = end.min(total_matched);
        let rows = keyed[start..stop]
            .iter()
            .map(|&(_, idx)| to_row(&self.entries[idx]))
            .collect();

        Ok(QueryResultDto {
            total_matched,
            rows,
        })
    }

    pub fn detail(&self, index: usize) -> Result<EntryDetailDto, String> {
        let e = self
            .entries
            .get(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
        let qa = analyze_entry(&e.english, &e.vietnamese);
        let ui_context = analyze_ui_context(&e.english, &e.vietnamese, &e.comment);
        Ok(EntryDetailDto {
            index: e.index,
            key_id: e.key_id,
            raw_key: e.raw_key,
            english: e.english.clone(),
            comment: e.comment.clone(),
            original_vi: e.original_vi.clone(),
            vietnamese: e.vietnamese.clone(),
            modified: e.is_modified(),
            bookmarked: e.bookmarked,
            qa,
            preview_vi: render_live_preview(&e.vietnamese),
            preview_en: render_live_preview(&e.english),
            ui_context,
        })
    }

    pub fn update_entry(&mut self, index: usize, new_vi: String) -> Result<EntryDetailDto, String> {
        let e = self
            .entries
            .get_mut(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
        if e.vietnamese != new_vi {
            let old = e.vietnamese.clone();
            let kid = e.key_id;
            e.vietnamese = new_vi.clone();
            e.vietnamese_lower = new_vi.to_lowercase();
            e.recompute_qa();

            self.undo_stack.push(UndoBatch {
                label: format!("Sửa #{kid}"),
                changes: vec![(index, old, new_vi)],
            });
            if self.undo_stack.len() > 200 {
                self.undo_stack.remove(0);
            }
            self.redo_stack.clear();
        }
        self.detail(index)
    }

    pub fn revert_entry(&mut self, index: usize) -> Result<EntryDetailDto, String> {
        let orig = self
            .entries
            .get(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?
            .original_vi
            .clone();
        self.update_entry(index, orig)
    }

    pub fn toggle_bookmark(&mut self, index: usize) -> Result<bool, String> {
        let (kid, next_state) = {
            let e = self
                .entries
                .get_mut(index)
                .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
            e.bookmarked = !e.bookmarked;
            (e.key_id, e.bookmarked)
        };
        if next_state {
            if !self.config.bookmarks.contains(&kid) {
                self.config.bookmarks.push(kid);
            }
        } else {
            self.config.bookmarks.retain(|&x| x != kid);
        }
        let _ = save_app_config(&self.config);
        Ok(next_state)
    }

    pub fn undo(&mut self) -> Option<(String, Option<usize>)> {
        let batch = self.undo_stack.pop()?;
        let first_idx = batch.changes.first().map(|c| c.0);
        for (idx, old_vi, _) in &batch.changes {
            if let Some(e) = self.entries.get_mut(*idx) {
                e.vietnamese = old_vi.clone();
                e.vietnamese_lower = old_vi.to_lowercase();
                e.recompute_qa();
            }
        }
        let label = batch.label.clone();
        self.redo_stack.push(batch);
        Some((label, first_idx))
    }

    pub fn redo(&mut self) -> Option<(String, Option<usize>)> {
        let batch = self.redo_stack.pop()?;
        let first_idx = batch.changes.first().map(|c| c.0);
        for (idx, _, new_vi) in &batch.changes {
            if let Some(e) = self.entries.get_mut(*idx) {
                e.vietnamese = new_vi.clone();
                e.vietnamese_lower = new_vi.to_lowercase();
                e.recompute_qa();
            }
        }
        let label = batch.label.clone();
        self.undo_stack.push(batch);
        Some((label, first_idx))
    }

    /// Instant Translation Memory search across all 198k entries
    pub fn find_tm_matches(&self, target_index: usize, limit: usize) -> Vec<TmMatchDto> {
        let target = match self.entries.get(target_index) {
            Some(e) => e,
            None => return Vec::new(),
        };
        let en = target.english_lower.trim();
        if en.len() < 3 {
            return Vec::new();
        }

        let target_words: HashSet<&str> = en
            .split(|c: char| !c.is_alphanumeric() && c != '#')
            .filter(|w| w.len() >= 2)
            .collect();
        if target_words.is_empty() {
            return Vec::new();
        }
        let tw_len = target_words.len();

        let mut scored: Vec<(u8, usize)> = Vec::new();
        for e in &self.entries {
            if e.index == target_index || e.untranslated || e.vietnamese.trim().is_empty() {
                continue;
            }
            let cand = e.english_lower.trim();
            if cand.is_empty() {
                continue;
            }
            // Fast length pre-filter to keep scan under ~12ms
            if cand == en {
                scored.push((100, e.index));
                continue;
            }
            let clen = cand.len();
            if clen * 3 < en.len() || en.len() * 3 < clen {
                continue;
            }
            let mut inter = 0usize;
            let mut cand_cnt = 0usize;
            for w in cand
                .split(|c: char| !c.is_alphanumeric() && c != '#')
                .filter(|w| w.len() >= 2)
            {
                cand_cnt += 1;
                if target_words.contains(w) {
                    inter += 1;
                }
            }
            if inter == 0 || cand_cnt == 0 {
                continue;
            }
            let union = (tw_len + cand_cnt - inter).max(1);
            let score = ((inter * 100) / union).min(99) as u8;
            if score >= 45 {
                scored.push((score, e.index));
            }
        }

        scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        let mut seen_vi: HashSet<String> = HashSet::new();
        let mut out = Vec::with_capacity(limit);
        for (score, idx) in scored {
            let e = &self.entries[idx];
            if seen_vi.insert(e.vietnamese.clone()) {
                out.push(TmMatchDto {
                    index: e.index,
                    key_id: e.key_id,
                    english: e.english.clone(),
                    vietnamese: e.vietnamese.clone(),
                    score,
                });
                if out.len() >= limit {
                    break;
                }
            }
        }
        out
    }

    pub fn preview_replace(
        &self,
        find: &str,
        replace: &str,
        filter: &str,
        use_regex: bool,
        case_sensitive: bool,
        sample_limit: usize,
    ) -> Result<ReplacePreviewDto, String> {
        if find.is_empty() {
            return Ok(ReplacePreviewDto {
                total_matches: 0,
                samples: Vec::new(),
            });
        }
        let re = build_find_regex(find, use_regex, case_sensitive)?;
        let mut total_matches = 0usize;
        let mut samples = Vec::new();

        for e in &self.entries {
            if !Self::matches_filter(e, filter) {
                continue;
            }
            if re.is_match(&e.vietnamese) {
                let after = if use_regex {
                    re.replace_all(&e.vietnamese, replace).into_owned()
                } else {
                    re.replace_all(&e.vietnamese, regex::NoExpand(replace))
                        .into_owned()
                };
                if after != e.vietnamese {
                    total_matches += 1;
                    if samples.len() < sample_limit {
                        samples.push(ReplacePreviewItem {
                            index: e.index,
                            key_id: e.key_id,
                            before: e.vietnamese.clone(),
                            after,
                            english: e.english.clone(),
                        });
                    }
                }
            }
        }

        Ok(ReplacePreviewDto {
            total_matches,
            samples,
        })
    }

    pub fn apply_replace(
        &mut self,
        find: &str,
        replace: &str,
        filter: &str,
        use_regex: bool,
        case_sensitive: bool,
    ) -> Result<usize, String> {
        if find.is_empty() {
            return Ok(0);
        }
        let re = build_find_regex(find, use_regex, case_sensitive)?;
        let mut changes = Vec::new();

        for e in &mut self.entries {
            if !Self::matches_filter(e, filter) {
                continue;
            }
            if re.is_match(&e.vietnamese) {
                let after = if use_regex {
                    re.replace_all(&e.vietnamese, replace).into_owned()
                } else {
                    re.replace_all(&e.vietnamese, regex::NoExpand(replace))
                        .into_owned()
                };
                if after != e.vietnamese {
                    let old = e.vietnamese.clone();
                    e.vietnamese = after.clone();
                    e.vietnamese_lower = after.to_lowercase();
                    e.recompute_qa();
                    changes.push((e.index, old, after));
                }
            }
        }

        let count = changes.len();
        if count > 0 {
            self.undo_stack.push(UndoBatch {
                label: format!("Thay thế hàng loạt ({count} dòng)"),
                changes,
            });
            self.redo_stack.clear();
        }
        Ok(count)
    }

    pub fn fix_all_legacy_male_tags(&mut self) -> usize {
        let mut changes = Vec::new();
        for e in &mut self.entries {
            if !e.legacy_male_tag {
                continue;
            }
            let fixed = upgrade_legacy_male_tags(&e.english, &e.vietnamese);
            if fixed != e.vietnamese {
                let old = e.vietnamese.clone();
                e.vietnamese = fixed.clone();
                e.vietnamese_lower = fixed.to_lowercase();
                e.recompute_qa();
                changes.push((e.index, old, fixed));
            }
        }
        let count = changes.len();
        if count > 0 {
            self.undo_stack.push(UndoBatch {
                label: format!("Chuẩn hóa [%male#] → [%person#] ({count} dòng)"),
                changes,
            });
            self.redo_stack.clear();
        }
        count
    }

    pub fn collect_batch_targets(
        &self,
        filter: &str,
        topic: &str,
        max_count: usize,
    ) -> Vec<(usize, u32, String, String)> {
        let topic_filter = topic_code_from_str(topic);
        let mut out = Vec::new();
        for e in &self.entries {
            if !Self::matches_filter(e, filter) {
                continue;
            }
            if let Some(tcode) = topic_filter {
                if e.topic != tcode {
                    continue;
                }
            }
            let src = if !e.english.trim().is_empty() {
                e.english.clone()
            } else if !e.vietnamese.trim().is_empty() {
                e.vietnamese.clone()
            } else {
                continue;
            };
            out.push((e.index, e.key_id, src, e.comment.clone()));
            if max_count > 0 && out.len() >= max_count {
                break;
            }
        }
        out
    }

    pub fn collect_broken_token_targets(
        &self,
        max_count: usize,
    ) -> Vec<(usize, u32, String, String, String, QaReport)> {
        let mut out = Vec::new();
        for e in &self.entries {
            if !e.broken_token {
                continue;
            }
            let qa = analyze_entry(&e.english, &e.vietnamese);
            out.push((
                e.index,
                e.key_id,
                e.english.clone(),
                e.vietnamese.clone(),
                e.comment.clone(),
                qa,
            ));
            if max_count > 0 && out.len() >= max_count {
                break;
            }
        }
        out
    }

    pub fn apply_batch_translations(
        &mut self,
        updates: Vec<(usize, String)>,
        label: String,
    ) -> usize {
        let mut changes = Vec::new();
        for (idx, new_vi) in updates {
            if let Some(e) = self.entries.get_mut(idx) {
                if !new_vi.trim().is_empty() && e.vietnamese != new_vi {
                    let old = e.vietnamese.clone();
                    e.vietnamese = new_vi.clone();
                    e.vietnamese_lower = new_vi.to_lowercase();
                    e.recompute_qa();
                    changes.push((idx, old, new_vi));
                }
            }
        }
        let count = changes.len();
        if count > 0 {
            let final_label = label.replace("{count}", &count.to_string());
            self.undo_stack.push(UndoBatch {
                label: final_label,
                changes,
            });
            self.redo_stack.clear();
        }
        count
    }

    pub fn add_missing_en_keys(&mut self) -> usize {
        if self.missing_en_entries.is_empty() {
            return 0;
        }
        let to_add = std::mem::take(&mut self.missing_en_entries);
        let count = to_add.len();
        for (kid, en, comment) in to_add {
            let idx = self.entries.len();
            let raw_key = 0x1000_0000 | (kid & 0x00FF_FFFF);
            let english_lower = en.to_lowercase();
            let vietnamese_lower = english_lower.clone();
            let comment_lower = comment.to_lowercase();
            let topic = classify_topic(&english_lower, &comment_lower);
            let mut rec = EntryRecord {
                index: idx,
                key_id: kid,
                raw_key,
                flag: 1,
                english_lower,
                vietnamese_lower,
                comment_lower,
                original_vi: String::new(), // marks as modified so user knows it's newly added
                vietnamese: en.clone(),
                english: en,
                comment,
                bookmarked: false,
                has_tokens: false,
                untranslated: false,
                broken_token: false,
                legacy_male_tag: false,
                topic,
            };
            rec.recompute_qa();
            self.key_to_index.insert(kid, idx);
            self.entries.push(rec);
        }
        count
    }

    pub fn apply_patch_plan(&mut self, plan: PatchApplyPlan, new_en_path: &str) -> usize {
        self.en_path = new_en_path.to_string();
        self.config.last_en_path = Some(new_en_path.to_string());

        let mut updated_en_count = 0usize;
        for (idx, new_en, new_comment) in plan.updated_en {
            if let Some(e) = self.entries.get_mut(idx) {
                if e.english != new_en || e.comment != new_comment {
                    e.english = new_en;
                    e.english_lower = e.english.to_lowercase();
                    e.comment = new_comment;
                    e.comment_lower = e.comment.to_lowercase();
                    e.topic = classify_topic(&e.english_lower, &e.comment_lower);
                    e.recompute_qa();
                    updated_en_count += 1;
                }
            }
        }

        let mut added = 0usize;
        for (kid, en, comment, opt_comm_vi) in plan.new_entries {
            if self.key_to_index.contains_key(&kid) {
                continue;
            }
            let idx = self.entries.len();
            let raw_key = 0x1000_0000 | (kid & 0x00FF_FFFF);
            let vi = opt_comm_vi.unwrap_or_else(|| en.clone());
            let english_lower = en.to_lowercase();
            let vietnamese_lower = vi.to_lowercase();
            let comment_lower = comment.to_lowercase();
            let topic = classify_topic(&english_lower, &comment_lower);
            let mut rec = EntryRecord {
                index: idx,
                key_id: kid,
                raw_key,
                flag: 1,
                english: en,
                comment,
                original_vi: String::new(),
                vietnamese: vi,
                english_lower,
                vietnamese_lower,
                comment_lower,
                bookmarked: false,
                has_tokens: false,
                untranslated: false,
                broken_token: false,
                legacy_male_tag: false,
                topic,
            };
            rec.recompute_qa();
            self.key_to_index.insert(kid, idx);
            self.entries.push(rec);
            added += 1;
        }
        if let Ok(doc) = load_ltf_or_zip(Path::new(new_en_path)) {
            let mut missing_en_entries = Vec::new();
            for (kid, le) in &doc.entries {
                if !self.key_to_index.contains_key(kid) {
                    missing_en_entries.push((*kid, le.english.clone(), le.comment.clone()));
                }
            }
            missing_en_entries.sort_by_key(|x| x.0);
            self.missing_en_entries = missing_en_entries;
        } else {
            self.missing_en_entries
                .retain(|(kid, _, _)| !self.key_to_index.contains_key(kid));
        }

        let vi_changed = if !plan.vi_updates.is_empty() {
            let count_hint = plan.vi_updates.len();
            self.apply_batch_translations(
                plan.vi_updates,
                format!("Cập nhật Patch FM27 ({count_hint} dòng)"),
            )
        } else {
            0
        };

        for kid in plan.bookmark_key_ids {
            if let Some(&idx) = self.key_to_index.get(&kid) {
                if let Some(e) = self.entries.get_mut(idx) {
                    e.bookmarked = true;
                }
                if !self.config.bookmarks.contains(&kid) {
                    self.config.bookmarks.push(kid);
                }
            }
        }

        let _ = save_app_config(&self.config);
        added + vi_changed + updated_en_count
    }

    pub fn apply_consistency_unify(
        &mut self,
        english: &str,
        target_vi: &str,
        source: &str,
        from_variants: &[String],
    ) -> usize {
        let updates =
            collect_unify_updates(&self.entries, english, target_vi, source, from_variants);
        self.apply_batch_translations(
            updates,
            format!("Thống nhất thuật ngữ \"{english}\" → \"{target_vi}\""),
        )
    }

    pub fn save_ltc(&mut self, target_path_opt: Option<&str>) -> Result<(String, Option<String>), String> {
        let meta = self
            .ltc_meta
            .as_ref()
            .ok_or_else(|| "Chưa mở file .ltc nào.".to_string())?;
        let save_path_str = target_path_opt
            .map(|s| s.to_string())
            .unwrap_or_else(|| self.ltc_path.clone());
        let save_path = Path::new(&save_path_str);

        let ltc = LtcFile {
            magic: meta.magic,
            build_stamp: meta.build_stamp,
            lang_name: meta.lang_name.clone(),
            header_flags: meta.header_flags,
            entries: self
                .entries
                .iter()
                .map(|e| LtcEntry {
                    raw_key: e.raw_key,
                    flag: e.flag,
                    text: e.vietnamese.clone(),
                })
                .collect(),
            footer_u32: meta.footer_u32,
        };

        let bak = ltc.save_with_backup(save_path, self.config.auto_backup)?;

        // Update baseline original_vi after successful save
        for e in &mut self.entries {
            e.original_vi = e.vietnamese.clone();
        }
        self.ltc_path = save_path_str.clone();
        self.config.last_ltc_path = Some(save_path_str.clone());
        let _ = save_app_config(&self.config);

        Ok((save_path_str, bak))
    }

    pub fn export_ltf(&self, path_str: &str) -> Result<usize, String> {
        let lang_name = self
            .ltc_meta
            .as_ref()
            .map(|m| m.lang_name.as_str())
            .unwrap_or("Tiếng Việt");
        let items: Vec<(u32, &str, &str, &str)> = self
            .entries
            .iter()
            .map(|e| {
                (
                    e.key_id,
                    e.english.as_str(),
                    e.comment.as_str(),
                    e.vietnamese.as_str(),
                )
            })
            .collect();
        export_ltf_file(Path::new(path_str), lang_name, &items)?;
        Ok(items.len())
    }

    pub fn export_json_patch(&self, path_str: &str) -> Result<usize, String> {
        let items: Vec<JsonPatchItem> = self
            .entries
            .iter()
            .filter(|e| e.is_modified())
            .map(|e| JsonPatchItem {
                key_id: e.key_id,
                english: e.english.clone(),
                vietnamese: e.vietnamese.clone(),
            })
            .collect();
        let json = serde_json::to_string_pretty(&items)
            .map_err(|e| format!("Lỗi tạo JSON patch: {e}"))?;
        fs::write(path_str, json).map_err(|e| format!("Không ghi được file JSON: {e}"))?;
        Ok(items.len())
    }

    pub fn import_patch_or_ltf(&mut self, path_str: &str) -> Result<usize, String> {
        let p = Path::new(path_str);
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        let mut incoming: Vec<(u32, String)> = Vec::new();
        if ext == "json" {
            let raw = fs::read_to_string(p).map_err(|e| format!("Không đọc được file JSON: {e}"))?;
            let clean = raw.trim_start_matches('\u{feff}');
            let items: Vec<JsonPatchItem> = serde_json::from_str(clean)
                .map_err(|e| format!("Định dạng JSON patch không hợp lệ: {e}"))?;
            for it in items {
                incoming.push((it.key_id, it.vietnamese));
            }
        } else if ext == "csv" {
            incoming = parse_translation_csv_file(p)?;
        } else {
            let doc = load_ltf_or_zip(p)?;
            for (kid, ent) in doc.entries {
                if !ent.translation.is_empty() {
                    incoming.push((kid, ent.translation));
                }
            }
        }

        let mut changes = Vec::new();
        for (kid, new_vi) in incoming {
            if let Some(&idx) = self.key_to_index.get(&kid) {
                let e = &mut self.entries[idx];
                if e.vietnamese != new_vi {
                    let old = e.vietnamese.clone();
                    e.vietnamese = new_vi.clone();
                    e.vietnamese_lower = new_vi.to_lowercase();
                    e.recompute_qa();
                    changes.push((idx, old, new_vi));
                }
            }
        }
        let count = changes.len();
        if count > 0 {
            self.undo_stack.push(UndoBatch {
                label: format!("Nhập bản dịch ({count} dòng)"),
                changes,
            });
            self.redo_stack.clear();
        }
        Ok(count)
    }

    /// Collects all unsaved manual edits `(key_id, vietnamese)` for autosave recovery.
    pub fn collect_modified_edits(&self) -> Vec<(u32, String)> {
        self.entries
            .iter()
            .filter(|e| e.is_modified())
            .map(|e| (e.key_id, e.vietnamese.clone()))
            .collect()
    }

    /// Computes exact 100% Translation Memory fills from already-translated entries to untranslated entries.
    pub fn compute_exact_tm_fills(
        &self,
        topic: &str,
    ) -> Vec<(usize, u32, String, String, u32, usize)> {
        // Map exact English -> Map<Vietnamese, (frequency, first_source_key_id, has_legacy_male)>
        let mut tm_votes: HashMap<&str, HashMap<&str, (usize, u32, bool)>> = HashMap::new();
        for e in &self.entries {
            if e.untranslated || e.broken_token {
                continue;
            }
            let en = e.english.trim();
            let vi = e.vietnamese.trim();
            if en.is_empty() || vi.is_empty() {
                continue;
            }
            let variants = tm_votes.entry(en).or_default();
            let slot = variants
                .entry(vi)
                .or_insert((0, e.key_id, e.legacy_male_tag));
            slot.0 += 1;
            if !e.legacy_male_tag {
                slot.2 = false;
            }
        }

        // Select winning translation per exact English key (highest frequency, preferring clean non-legacy tags)
        let mut best_tm: HashMap<&str, (&str, u32, usize)> = HashMap::with_capacity(tm_votes.len());
        for (en, variants) in tm_votes {
            let mut winner: Option<(&str, u32, usize, bool)> = None;
            for (vi, (freq, src_kid, legacy)) in variants {
                let replace = match winner {
                    None => true,
                    Some((_, w_kid, w_freq, w_legacy)) => {
                        if legacy != w_legacy {
                            !legacy
                        } else if freq != w_freq {
                            freq > w_freq
                        } else {
                            src_kid < w_kid
                        }
                    }
                };
                if replace {
                    winner = Some((vi, src_kid, freq, legacy));
                }
            }
            if let Some((vi, src_kid, freq, _)) = winner {
                best_tm.insert(en, (vi, src_kid, freq));
            }
        }

        let topic_filter = topic_code_from_str(topic);
        let mut fills = Vec::new();
        for e in &self.entries {
            if !e.untranslated {
                continue;
            }
            if let Some(tcode) = topic_filter {
                if e.topic != tcode {
                    continue;
                }
            }
            let en = e.english.trim();
            if let Some(&(suggested_vi, src_kid, freq)) = best_tm.get(en) {
                if suggested_vi == e.vietnamese || suggested_vi.eq_ignore_ascii_case(en) {
                    continue;
                }
                let qa = analyze_entry(&e.english, suggested_vi);
                if !qa.broken_token && !qa.untranslated {
                    fills.push((
                        e.index,
                        e.key_id,
                        e.english.clone(),
                        suggested_vi.to_string(),
                        src_kid,
                        freq,
                    ));
                }
            }
        }
        fills
    }

    pub fn preview_auto_fill_tm(&self, topic: &str, sample_limit: usize) -> TmAutoFillPreviewDto {
        let fills = self.compute_exact_tm_fills(topic);
        let total_fillable = fills.len();
        let samples = fills
            .into_iter()
            .take(sample_limit)
            .map(
                |(index, key_id, english, suggested_vi, source_key_id, frequency)| {
                    TmAutoFillSampleDto {
                        index,
                        key_id,
                        english,
                        suggested_vi,
                        source_key_id,
                        frequency,
                    }
                },
            )
            .collect();
        TmAutoFillPreviewDto {
            total_fillable,
            samples,
        }
    }

    pub fn apply_auto_fill_tm(&mut self, topic: &str) -> usize {
        let updates: Vec<(usize, String)> = self
            .compute_exact_tm_fills(topic)
            .into_iter()
            .map(|(idx, _, _, vi, _, _)| (idx, vi))
            .collect();
        self.apply_batch_translations(updates, "Tự điền TM 100% ({count} dòng)".to_string())
    }

    /// Exports entries matching `filter` and `topic` to a UTF-8 BOM CSV file (Excel/Google Sheets friendly).
    pub fn export_csv(&self, path_str: &str, filter: &str, topic: &str) -> Result<usize, String> {
        let topic_filter = topic_code_from_str(topic);
        let mut rows: Vec<Vec<String>> = Vec::new();
        for e in &self.entries {
            if !Self::matches_filter(e, filter) {
                continue;
            }
            if let Some(tcode) = topic_filter {
                if e.topic != tcode {
                    continue;
                }
            }
            let topic_str = match e.topic {
                TOPIC_TRANSFER => "transfer",
                TOPIC_MEDIA => "media",
                TOPIC_MATCH => "match",
                TOPIC_SQUAD => "squad",
                TOPIC_UI => "ui",
                TOPIC_CLUB => "club",
                _ => "other",
            };
            let status_str = if e.broken_token {
                "broken_token"
            } else if e.untranslated {
                "untranslated"
            } else if e.is_modified() {
                "modified"
            } else {
                "translated"
            };
            rows.push(vec![
                e.key_id.to_string(),
                topic_str.to_string(),
                status_str.to_string(),
                e.comment.clone(),
                e.english.clone(),
                e.vietnamese.clone(),
            ]);
        }
        write_csv_file(
            Path::new(path_str),
            &["key_id", "topic", "status", "comment", "english", "vietnamese"],
            &rows,
        )?;
        Ok(rows.len())
    }

    pub fn detect_deploy_info(&self) -> DeployInfoDto {
        let ltc_filename = Path::new(&self.ltc_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("ViethoafullFM27.ltc")
            .to_string();

        let configured_dir = self
            .config
            .game_deploy_dir
            .clone()
            .filter(|d| !d.trim().is_empty());

        let detected_dir = configured_dir.clone().or_else(|| {
            let mut candidates: Vec<PathBuf> = Vec::new();
            if let Some(doc) = dirs::document_dir() {
                candidates.push(
                    doc.join("Sports Interactive")
                        .join("Football Manager 27")
                        .join("languages"),
                );
            }
            candidates.push(PathBuf::from(
                r"B:\Sport\Football Manager\Football Manager Graphics\languages",
            ));
            if let Some(parent) = Path::new(&self.ltc_path).parent() {
                if parent
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.eq_ignore_ascii_case("languages"))
                    .unwrap_or(false)
                {
                    candidates.push(parent.to_path_buf());
                }
            }
            candidates
                .into_iter()
                .find(|p| p.exists() && p.is_dir())
                .map(|p| p.to_string_lossy().to_string())
        });

        let cache_path = dirs::data_local_dir().map(|local| {
            local
                .join("Sports Interactive")
                .join("Football Manager 27")
                .join("Caches")
        });
        let cache_exists = cache_path
            .as_ref()
            .map(|p| p.exists() && p.is_dir())
            .unwrap_or(false);
        let cache_dir = cache_path.map(|p| p.to_string_lossy().to_string());

        let same_as_workspace = detected_dir
            .as_ref()
            .map(|dir| {
                let target = Path::new(dir).join(&ltc_filename);
                normalize_win_path(&target) == normalize_win_path(Path::new(&self.ltc_path))
            })
            .unwrap_or(false);

        DeployInfoDto {
            configured_dir,
            detected_dir,
            cache_dir,
            cache_exists,
            ltc_filename,
            same_as_workspace,
        }
    }

    pub fn deploy_to_game(
        &mut self,
        target_dir_opt: Option<&str>,
        clear_cache: bool,
    ) -> Result<DeployResultDto, String> {
        if !self.loaded {
            return Err("Chưa mở file .ltc nào để triển khai.".into());
        }
        let info = self.detect_deploy_info();
        let target_dir_str = target_dir_opt
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .or(info.detected_dir)
            .ok_or_else(|| {
                "Chưa chọn thư mục languages của FM27. Vui lòng chọn thư mục đích trước khi triển khai."
                    .to_string()
            })?;

        let target_dir = Path::new(&target_dir_str);
        fs::create_dir_all(target_dir)
            .map_err(|e| format!("Không tạo/truy cập được thư mục đích FM27: {e}"))?;

        // 1. Save current workspace .ltc first
        let (saved_path, mut backup_path) = self.save_ltc(None)?;
        let ltc_filename = Path::new(&saved_path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("ViethoafullFM27.ltc")
            .to_string();
        let target_file = target_dir.join(&ltc_filename);
        let same_as_workspace =
            normalize_win_path(&target_file) == normalize_win_path(Path::new(&saved_path));

        // 2. If target differs from workspace file, back up existing game file & copy fresh .ltc
        if !same_as_workspace {
            if target_file.exists() {
                let bak_dir = target_dir.join("backups_fm27_studio");
                let _ = fs::create_dir_all(&bak_dir);
                let stamp = Local::now().format("%Y%m%d_%H%M%S");
                let stem = target_file
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("language");
                let bak_file = bak_dir.join(format!("{stem}_deploy_{stamp}.ltc.bak"));
                if fs::copy(&target_file, &bak_file).is_ok() {
                    backup_path = Some(bak_file.to_string_lossy().to_string());
                }
            }
            fs::copy(&saved_path, &target_file)
                .map_err(|e| format!("Không chép được file .ltc vào thư mục FM27: {e}"))?;
        }

        // 3. Optionally clean FM27 Caches directory safely (ONLY inside Caches!)
        let mut cache_files_removed = 0usize;
        if clear_cache {
            if let Some(cache_str) = info.cache_dir {
                let cache_path = Path::new(&cache_str);
                if cache_path.exists()
                    && cache_path.is_dir()
                    && cache_path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(|n| n.eq_ignore_ascii_case("Caches"))
                        .unwrap_or(false)
                {
                    cache_files_removed = clear_dir_contents(cache_path);
                }
            }
        }

        self.config.game_deploy_dir = Some(target_dir_str);
        let _ = save_app_config(&self.config);

        Ok(DeployResultDto {
            deployed_path: target_file.to_string_lossy().to_string(),
            backup_path,
            same_as_workspace,
            cache_files_removed,
            stats: self.stats(),
        })
    }
}

fn normalize_win_path(p: &Path) -> String {
    p.to_string_lossy()
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn clear_dir_contents(dir: &Path) -> usize {
    let mut removed = 0usize;
    if let Ok(rd) = fs::read_dir(dir) {
        for ent in rd.flatten() {
            let p = ent.path();
            if p.is_dir() {
                removed += clear_dir_contents(&p);
                let _ = fs::remove_dir(&p);
            } else if fs::remove_file(&p).is_ok() {
                removed += 1;
            }
        }
    }
    removed
}

pub fn parse_translation_csv_file(path: &Path) -> Result<Vec<(u32, String)>, String> {
    let rows = read_csv_file(path)?;
    if rows.is_empty() {
        return Err("File CSV trống.".into());
    }
    let header_lower: Vec<String> = rows[0].iter().map(|s| s.trim().to_lowercase()).collect();
    let find_col = |names: &[&str]| -> Option<usize> {
        header_lower
            .iter()
            .position(|h| names.iter().any(|n| h == n))
    };
    let has_header = find_col(&["key_id", "key", "id"]).is_some();
    let (key_col, vi_col, start_row) = if has_header {
        let kc = find_col(&["key_id", "key", "id"]).unwrap_or(0);
        let vc = find_col(&["vietnamese", "vi", "translation", "bản dịch"])
            .ok_or_else(|| "File CSV thiếu cột 'vietnamese' (hoặc 'vi' / 'translation').".to_string())?;
        (kc, vc, 1)
    } else {
        // Fallback headerless: col 0 = key_id, last non-empty col = vietnamese
        (0, rows[0].len().saturating_sub(1), 0)
    };

    let mut out = Vec::new();
    for row in rows.iter().skip(start_row) {
        let raw_key = row.get(key_col).map(|s| s.trim().trim_start_matches('#')).unwrap_or("");
        let Ok(kid) = raw_key.parse::<u32>() else {
            continue;
        };
        let Some(vi) = row.get(vi_col) else {
            continue;
        };
        if !vi.is_empty() {
            out.push((kid, vi.clone()));
        }
    }
    if out.is_empty() {
        return Err("Không tìm thấy dòng dịch hợp lệ trong file CSV.".into());
    }
    Ok(out)
}

pub fn open_path_in_explorer(path_str: &str) -> Result<(), String> {
    let p = Path::new(path_str);
    if !p.exists() {
        return Err(format!("Đường dẫn không tồn tại: {path_str}"));
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer.exe");
        if p.is_file() {
            cmd.arg(format!("/select,{}", p.display()));
        } else {
            cmd.arg(p);
        }
        cmd.spawn()
            .map_err(|e| format!("Không mở được Explorer: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = p;
        Err("Chỉ hỗ trợ mở Explorer trên Windows.".into())
    }
}

fn build_find_regex(
    find: &str,
    use_regex: bool,
    case_sensitive: bool,
) -> Result<regex::Regex, String> {
    let pattern = if use_regex {
        find.to_string()
    } else {
        regex::escape(find)
    };
    RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .build()
        .map_err(|e| format!("Lỗi biểu thức tìm kiếm: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_entry(index: usize, key_id: u32, en: &str, vi: &str, topic: u8) -> EntryRecord {
        let mut rec = EntryRecord {
            index,
            key_id,
            raw_key: 0x1000_0000 | key_id,
            flag: 1,
            english: en.to_string(),
            comment: String::new(),
            original_vi: vi.to_string(),
            vietnamese: vi.to_string(),
            english_lower: en.to_lowercase(),
            vietnamese_lower: vi.to_lowercase(),
            comment_lower: String::new(),
            bookmarked: false,
            has_tokens: false,
            untranslated: false,
            broken_token: false,
            legacy_male_tag: false,
            topic,
        };
        rec.recompute_qa();
        rec
    }

    fn make_workspace(entries: Vec<EntryRecord>) -> WorkspaceState {
        let mut key_to_index = HashMap::new();
        for e in &entries {
            key_to_index.insert(e.key_id, e.index);
        }
        WorkspaceState {
            loaded: true,
            ltc_path: String::new(),
            en_path: String::new(),
            ltc_meta: None,
            entries,
            key_to_index,
            missing_en_entries: Vec::new(),
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            config: AppConfig::default(),
        }
    }

    #[test]
    fn exact_tm_autofill_picks_majority_and_supports_undo() {
        let mut ws = make_workspace(vec![
            make_entry(0, 10, "Continue", "Tiếp tục", TOPIC_UI),
            make_entry(1, 11, "Continue", "Tiếp tục", TOPIC_UI),
            make_entry(2, 12, "Continue", "Đi tiếp", TOPIC_UI),
            make_entry(3, 13, "Continue", "Continue", TOPIC_UI), // untranslated!
            make_entry(4, 14, "Confirm Offer", "Confirm Offer", TOPIC_TRANSFER), // no TM
        ]);

        let preview = ws.preview_auto_fill_tm("all", 20);
        assert_eq!(preview.total_fillable, 1);
        assert_eq!(preview.samples[0].key_id, 13);
        assert_eq!(preview.samples[0].suggested_vi, "Tiếp tục");
        assert_eq!(preview.samples[0].frequency, 2);

        let filled = ws.apply_auto_fill_tm("all");
        assert_eq!(filled, 1);
        assert_eq!(ws.entries[3].vietnamese, "Tiếp tục");
        assert!(!ws.entries[3].untranslated);

        // Undo restores cleanly
        assert!(ws.undo().is_some());
        assert_eq!(ws.entries[3].vietnamese, "Continue");
        assert!(ws.entries[3].untranslated);
    }

    #[test]
    fn query_sorts_by_length_and_filters_max_len_and_tracks_topic_progress() {
        let ws = make_workspace(vec![
            make_entry(0, 500, "A very long English sentence for press conference", "Một câu họp báo rất dài", TOPIC_MEDIA),
            make_entry(1, 100, "Save", "Lưu", TOPIC_UI),
            make_entry(2, 300, "Continue", "Continue", TOPIC_UI),
        ]);

        let st = ws.stats();
        assert_eq!(st.topic_counts.ui, 2);
        assert_eq!(st.topic_translated_counts.ui, 1);
        assert_eq!(st.topic_counts.media, 1);
        assert_eq!(st.topic_translated_counts.media, 1);

        let short_sorted = ws
            .query(&QueryParams {
                filter: "all".into(),
                search: String::new(),
                search_in: "all".into(),
                use_regex: false,
                case_sensitive: false,
                offset: 0,
                limit: 10,
                topic: "all".into(),
                sort_by: "en_len_asc".into(),
                max_en_len: 20,
            })
            .expect("query");
        assert_eq!(short_sorted.total_matched, 2);
        assert_eq!(short_sorted.rows[0].key_id, 100); // "Save" (4)
        assert_eq!(short_sorted.rows[1].key_id, 300); // "Continue" (8)
    }

    #[test]
    fn csv_export_and_reimport_roundtrip_updates_entries() {
        let mut ws = make_workspace(vec![
            make_entry(0, 1001, "Continue", "Continue", TOPIC_UI),
            make_entry(1, 1002, "Hello,\nWorld", "Xin chào,\nThế giới", TOPIC_UI),
        ]);
        let tmp = std::env::temp_dir().join("fm27_store_csv_test.csv");
        let exported = ws.export_csv(tmp.to_str().unwrap(), "all", "all").expect("export");
        assert_eq!(exported, 2);

        // Modify exported CSV to simulate translator editing in Excel
        let raw = fs::read_to_string(&tmp).unwrap();
        let edited = raw.replace("1001,ui,untranslated,,Continue,Continue", "1001,ui,untranslated,,Continue,Tiếp tục");
        fs::write(&tmp, edited).unwrap();

        let imported = ws.import_patch_or_ltf(tmp.to_str().unwrap()).expect("import csv");
        assert_eq!(imported, 1);
        assert_eq!(ws.entries[0].vietnamese, "Tiếp tục");
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn real_fm27_full_feature_stress_test() {
        let ltc_path = Path::new(r"B:\Sport\Football Manager\Football Manager Graphics\languages\ViethoafullFM27.ltc");
        let en_path = Path::new(r"B:\Sport\Football Manager\Football Manager Graphics\languages\example.zip");
        if !ltc_path.exists() || !en_path.exists() {
            println!("Skipping real FM27 stress test (real files not present).");
            return;
        }

        let t0 = std::time::Instant::now();
        let mut ws = WorkspaceState {
            loaded: false,
            ltc_path: String::new(),
            en_path: String::new(),
            ltc_meta: None,
            entries: Vec::new(),
            key_to_index: HashMap::new(),
            missing_en_entries: Vec::new(),
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            config: AppConfig::default(),
        };
        let stats = ws
            .load_workspace(ltc_path.to_str().unwrap(), Some(en_path.to_str().unwrap()))
            .expect("load real FM27 workspace");
        println!(
            "[LOAD] {} entries ({} translated, {} untranslated, {} broken) in {:?}",
            stats.total, stats.translated, stats.untranslated, stats.broken_tokens, t0.elapsed()
        );
        println!(
            "[TOPICS] ui={}/{} match={}/{} transfer={}/{} media={}/{} squad={}/{} club={}/{} other={}/{}",
            stats.topic_translated_counts.ui, stats.topic_counts.ui,
            stats.topic_translated_counts.match_topic, stats.topic_counts.match_topic,
            stats.topic_translated_counts.transfer, stats.topic_counts.transfer,
            stats.topic_translated_counts.media, stats.topic_counts.media,
            stats.topic_translated_counts.squad, stats.topic_counts.squad,
            stats.topic_translated_counts.club, stats.topic_counts.club,
            stats.topic_translated_counts.other, stats.topic_counts.other,
        );

        // 1. Exact TM 100% auto-fill preview & apply/undo
        let t1 = std::time::Instant::now();
        let tm_prev = ws.preview_auto_fill_tm("all", 10);
        println!(
            "[TM_AUTOFILL] {} fillable in {:?}",
            tm_prev.total_fillable,
            t1.elapsed()
        );
        for s in tm_prev.samples.iter().take(5) {
            println!("  TM sample #{} (x{}): {:?} -> {:?}", s.key_id, s.frequency, s.english, s.suggested_vi);
        }
        let filled = ws.apply_auto_fill_tm("all");
        assert_eq!(filled, tm_prev.total_fillable);
        if filled > 0 {
            assert!(ws.undo().is_some());
            assert_eq!(ws.stats().untranslated, stats.untranslated);
        }

        // 2. Sorted query + max_en_len
        let t2 = std::time::Instant::now();
        let q_res = ws
            .query(&QueryParams {
                filter: "untranslated".into(),
                search: String::new(),
                search_in: "all".into(),
                use_regex: false,
                case_sensitive: false,
                offset: 0,
                limit: 50,
                topic: "all".into(),
                sort_by: "en_len_asc".into(),
                max_en_len: 30,
            })
            .expect("sorted query");
        println!(
            "[QUERY_SORT] untranslated <=30 chars: {} matched in {:?}",
            q_res.total_matched,
            t2.elapsed()
        );

        // 3. UI Overflow scan
        let t3 = std::time::Instant::now();
        let ov = crate::qa::scan_ui_overflow(&ws.entries, "all", "all", 10);
        println!(
            "[UI_OVERFLOW] high={} warn={} in {:?}",
            ov.total_high,
            ov.total_warn,
            t3.elapsed()
        );
        for it in ov.items.iter().take(5) {
            println!(
                "  OV #{} [{} {}%]: EN={:?} | VI={:?}",
                it.key_id, it.kind, it.ratio_pct, it.english, it.vietnamese
            );
        }

        // 4. Deep QA scan (all 3 categories separately to inspect real samples!)
        let t4 = std::time::Instant::now();
        let dqa_fmt = crate::qa::scan_deep_qa(&ws.entries, &ws.config.glossary, "format_tags", 10);
        println!(
            "[DEEP_QA] format_tags={} mixed_en={} glossary={} in {:?}",
            dqa_fmt.total_format_tags,
            dqa_fmt.total_mixed_en,
            dqa_fmt.total_glossary,
            t4.elapsed()
        );
        for it in dqa_fmt.items.iter().take(8) {
            println!("  FMT #{} [{}]: {} | EN={:?} | VI={:?}", it.key_id, it.severity, it.detail, it.english, it.vietnamese);
        }
        let dqa_mix = crate::qa::scan_deep_qa(&ws.entries, &ws.config.glossary, "mixed_en", 10);
        for it in dqa_mix.items.iter().take(8) {
            println!("  MIX #{}: {} | EN={:?} | VI={:?}", it.key_id, it.detail, it.english, it.vietnamese);
        }
        let dqa_glo = crate::qa::scan_deep_qa(&ws.entries, &ws.config.glossary, "glossary", 10);
        for it in dqa_glo.items.iter().take(8) {
            println!("  GLO #{}: {} | EN={:?} | VI={:?}", it.key_id, it.detail, it.english, it.vietnamese);
        }

        // 5. CSV export & re-import (temp file)
        let t5 = std::time::Instant::now();
        let tmp_csv = std::env::temp_dir().join("fm27_real_stress_ui.csv");
        let csv_rows = ws
            .export_csv(tmp_csv.to_str().unwrap(), "all", "ui")
            .expect("export real ui csv");
        println!("[CSV_EXPORT] ui={} rows in {:?}", csv_rows, t5.elapsed());
        let parsed = parse_translation_csv_file(&tmp_csv).expect("parse real ui csv");
        assert_eq!(parsed.len(), csv_rows);
        let _ = fs::remove_file(&tmp_csv);
    }
}
