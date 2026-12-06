use crate::glossary::GlossaryTerm;
use crate::store::EntryRecord;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Serialize)]
pub struct ConsistencyVariantDto {
    pub text: String,
    pub count: usize,
    pub sample_indices: Vec<usize>,
    pub sample_key_ids: Vec<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConsistencyGroupDto {
    pub id: String,
    pub english: String,
    pub source: String, // "glossary" | "repeated_phrase"
    pub recommended_vi: String,
    pub total_entries: usize,
    pub variants: Vec<ConsistencyVariantDto>,
}

struct VariantAcc {
    count: usize,
    sample_indices: Vec<usize>,
    sample_key_ids: Vec<u32>,
}

struct PhraseAcc<'a> {
    display_en: &'a str,
    total_entries: usize,
    variants: HashMap<&'a str, VariantAcc>,
}

impl<'a> PhraseAcc<'a> {
    fn new(display_en: &'a str) -> Self {
        Self {
            display_en,
            total_entries: 0,
            variants: HashMap::new(),
        }
    }

    fn record(&mut self, vi_text: &'a str, index: usize, key_id: u32) {
        self.total_entries += 1;
        let acc = self.variants.entry(vi_text).or_insert_with(|| VariantAcc {
            count: 0,
            sample_indices: Vec::new(),
            sample_key_ids: Vec::new(),
        });
        acc.count += 1;
        if acc.sample_indices.len() < 5 {
            acc.sample_indices.push(index);
            acc.sample_key_ids.push(key_id);
        }
    }
}

pub fn scan_consistency(
    entries: &[EntryRecord],
    glossary: &[GlossaryTerm],
    max_groups: usize,
) -> Vec<ConsistencyGroupDto> {
    let limit = max_groups.clamp(10, 200);

    let mut glossary_map: HashMap<String, &GlossaryTerm> = HashMap::new();
    for term in glossary {
        let en_trim = term.en.trim();
        let vi_trim = term.vi.trim();
        if en_trim.len() >= 3 && !vi_trim.is_empty() {
            glossary_map
                .entry(en_trim.to_lowercase())
                .or_insert(term);
        }
    }

    let mut glossary_buckets: HashMap<&str, PhraseAcc<'_>> = HashMap::new();
    let mut phrase_buckets: HashMap<&str, PhraseAcc<'_>> = HashMap::new();

    for e in entries {
        let en_trim = e.english.trim();
        if en_trim.is_empty() {
            continue;
        }
        let vi_trim = e.vietnamese.trim();
        if vi_trim.is_empty() {
            continue;
        }
        let en_key = e.english_lower.trim();
        if en_key.is_empty() {
            continue;
        }

        if glossary_map.contains_key(en_key) {
            glossary_buckets
                .entry(en_key)
                .or_insert_with(|| PhraseAcc::new(en_trim))
                .record(vi_trim, e.index, e.key_id);
        }

        if !e.untranslated {
            let char_len = en_trim.chars().count();
            if (3..=48).contains(&char_len) {
                phrase_buckets
                    .entry(en_key)
                    .or_insert_with(|| PhraseAcc::new(en_trim))
                    .record(vi_trim, e.index, e.key_id);
            }
        }
    }

    // 1. Glossary exact-match mismatches (prioritized at top)
    let mut emitted_glossary_keys: HashSet<String> = HashSet::new();
    let mut glossary_ranked: Vec<(usize, ConsistencyGroupDto)> = Vec::new();

    for (en_key, acc) in glossary_buckets {
        let Some(term) = glossary_map.get(en_key) else {
            continue;
        };
        let recommended = term.vi.trim();
        let rec_lower = recommended.to_lowercase();

        let non_conforming: usize = acc
            .variants
            .iter()
            .filter(|(vi, _)| vi.to_lowercase() != rec_lower)
            .map(|(_, v)| v.count)
            .sum();

        if non_conforming == 0 {
            continue;
        }

        let mut variants: Vec<ConsistencyVariantDto> = acc
            .variants
            .into_iter()
            .map(|(text, v)| ConsistencyVariantDto {
                text: text.to_string(),
                count: v.count,
                sample_indices: v.sample_indices,
                sample_key_ids: v.sample_key_ids,
            })
            .collect();
        variants.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.text.cmp(&b.text)));

        emitted_glossary_keys.insert(en_key.to_string());
        glossary_ranked.push((
            non_conforming,
            ConsistencyGroupDto {
                id: format!("glossary:{en_key}"),
                english: term.en.trim().to_string(),
                source: "glossary".to_string(),
                recommended_vi: recommended.to_string(),
                total_entries: acc.total_entries,
                variants,
            },
        ));
    }

    glossary_ranked.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.total_entries.cmp(&a.1.total_entries))
            .then_with(|| a.1.english.cmp(&b.1.english))
    });

    // 2. Repeated exact short EN phrases with >= 2 distinct non-empty Vietnamese translations
    let mut phrase_ranked: Vec<(usize, ConsistencyGroupDto)> = Vec::new();

    for (en_key, acc) in phrase_buckets {
        if emitted_glossary_keys.contains(en_key) {
            continue;
        }
        if acc.total_entries < 2 || acc.variants.len() < 2 {
            continue;
        }

        let mut variants: Vec<ConsistencyVariantDto> = acc
            .variants
            .into_iter()
            .map(|(text, v)| ConsistencyVariantDto {
                text: text.to_string(),
                count: v.count,
                sample_indices: v.sample_indices,
                sample_key_ids: v.sample_key_ids,
            })
            .collect();
        variants.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.text.cmp(&b.text)));

        let recommended_vi = variants[0].text.clone();
        let minority_count = acc.total_entries.saturating_sub(variants[0].count);

        phrase_ranked.push((
            minority_count,
            ConsistencyGroupDto {
                id: format!("phrase:{en_key}"),
                english: acc.display_en.to_string(),
                source: "repeated_phrase".to_string(),
                recommended_vi,
                total_entries: acc.total_entries,
                variants,
            },
        ));
    }

    phrase_ranked.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.total_entries.cmp(&a.1.total_entries))
            .then_with(|| a.1.english.cmp(&b.1.english))
    });

    let mut out = Vec::with_capacity(limit);
    for (_, group) in glossary_ranked.into_iter().chain(phrase_ranked) {
        if out.len() >= limit {
            break;
        }
        out.push(group);
    }
    out
}

pub fn collect_unify_updates(
    entries: &[EntryRecord],
    english: &str,
    target_vi: &str,
    source: &str,
    from_variants: &[String],
) -> Vec<(usize, String)> {
    let en_target = english.trim().to_lowercase();
    let target_clean = target_vi.trim();
    if en_target.is_empty() || target_clean.is_empty() {
        return Vec::new();
    }

    let filter_variants: Vec<&str> = from_variants
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    let require_translated = source == "repeated_phrase" && filter_variants.is_empty();

    let mut updates = Vec::new();
    for e in entries {
        if e.english_lower.trim() != en_target {
            continue;
        }
        let vi_trim = e.vietnamese.trim();
        if vi_trim.is_empty() || vi_trim == target_clean {
            continue;
        }
        if require_translated && e.untranslated {
            continue;
        }
        if !filter_variants.is_empty() && !filter_variants.iter().any(|&v| v == vi_trim) {
            continue;
        }
        updates.push((e.index, target_clean.to_string()));
    }

    updates
}
