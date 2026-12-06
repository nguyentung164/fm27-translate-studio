mod backup;
mod consistency;
mod csv_io;
mod glossary;
mod ltc;
mod ltf;
mod patch_merger;
mod qa;
mod recovery;
#[cfg(test)]
mod release_qa_tests;
mod store;
mod translate;

use crate::backup::{
    collect_backup_restore_updates, delete_backup_file, diff_backup_against_entries,
    list_backups_for_ltc, BackupDiffDto, BackupEntryDto,
};
use crate::consistency::{scan_consistency as scan_consistency_groups, ConsistencyGroupDto};
use crate::glossary::{
    export_glossary_to_file, import_glossary_from_file, merge_glossary_terms,
    GlossaryImportResultDto, GlossaryTerm,
};
use crate::patch_merger::{analyze_patch, build_patch_apply_plan, PatchAnalysisDto};
use crate::qa::{
    analyze_ui_context, render_live_preview, scan_deep_qa as run_deep_qa_scan,
    scan_ui_overflow as run_ui_overflow_scan, upgrade_legacy_male_tags, DeepQaScanDto,
    UiOverflowScanDto,
};
use crate::recovery::{
    clear_recovery_edits_keep_drafts, delete_recovery_snapshot, load_recovery_snapshot,
    write_recovery_snapshot, PersistedBatchDraft, RecoverySummaryDto,
};
use crate::store::{
    detect_fm27_paths, open_path_in_explorer as open_explorer_path, save_app_config, AppConfig,
    AppState, DeployInfoDto, DeployResultDto, DetectedPaths, EntryDetailDto, QueryParams,
    QueryResultDto, ReplacePreviewDto, TmAutoFillPreviewDto, TmMatchDto, WorkspaceStats,
};
use crate::translate::{
    clear_profile_cooldown, create_isolated_profile_dir, detect_subscription_clis,
    get_profiles_status, launch_cli_login_terminal, launch_install_cli_terminal,
    pick_worker_profile_ids, polish_entry_with_pool, repair_broken_tokens_with_pool,
    shorten_ui_text_with_pool, translate_chunk_for_worker, translate_with_pool_glossary,
    translate_with_single_profile, AiProfile, AiSettings, AiTranslateResultDto, CliToolStatus,
    PolishResultDto, ProfileStatusDto,
};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, State};

fn batch_cancel_flag() -> &'static AtomicBool {
    static FLAG: OnceLock<AtomicBool> = OnceLock::new();
    FLAG.get_or_init(|| AtomicBool::new(false))
}

fn batch_pause_flag() -> &'static AtomicBool {
    static FLAG: OnceLock<AtomicBool> = OnceLock::new();
    FLAG.get_or_init(|| AtomicBool::new(false))
}

fn token_repair_cancel_flag() -> &'static AtomicBool {
    static FLAG: OnceLock<AtomicBool> = OnceLock::new();
    FLAG.get_or_init(|| AtomicBool::new(false))
}

#[derive(Serialize)]
struct RestoreRecoveryResultDto {
    restored_edits: usize,
    batch_drafts: Vec<PersistedBatchDraft>,
    stats: WorkspaceStats,
}

#[derive(Serialize)]
struct UiShortenResultDto {
    shortened_vi: String,
    profile_name: String,
    qa_passed: bool,
    en_len: usize,
    vi_len: usize,
    ratio_pct: u32,
    overflow_risk: String,
}

#[derive(Serialize)]
struct SaveResultDto {
    saved_path: String,
    backup_path: Option<String>,
    stats: WorkspaceStats,
}

#[derive(Serialize)]
struct UndoRedoResultDto {
    applied: bool,
    label: String,
    focus_index: Option<usize>,
    stats: WorkspaceStats,
}

#[derive(Serialize)]
struct UpdateResultDto {
    detail: EntryDetailDto,
    stats: WorkspaceStats,
}

#[derive(Serialize)]
struct BatchActionResultDto {
    affected: usize,
    stats: WorkspaceStats,
}

#[derive(Clone, Serialize)]
struct BatchDraftItemDto {
    index: usize,
    key_id: u32,
    english: String,
    before_vi: String,
    after_vi: String,
    comment: String,
    qa_passed: bool,
    missing_tokens: Vec<String>,
    extra_tokens: Vec<String>,
    syntax_errors: Vec<String>,
    profile_name: String,
    worker_id: usize,
    error: Option<String>,
}

#[derive(Clone, Serialize)]
struct BatchProgressEvent {
    done: usize,
    total: usize,
    succeeded: usize,
    failed: usize,
    active_profile: String,
    rotated_note: Option<String>,
    last_key_id: Option<u32>,
    last_vi: Option<String>,
    last_error: Option<String>,
    finished: bool,
    cancelled: bool,
    worker_id: usize,
    worker_profile: String,
    worker_state: String, // "translating" | "rotated" | "done" | "error"
    new_items: Vec<BatchDraftItemDto>,
}

#[derive(Clone, Serialize)]
struct TokenRepairProposalDto {
    index: usize,
    key_id: u32,
    english: String,
    before_vi: String,
    after_vi: String,
    qa_passed: bool,
    missing_before: Vec<String>,
    extra_before: Vec<String>,
    profile_name: String,
    error: Option<String>,
}

#[derive(Clone, Serialize)]
struct TokenRepairProgressEvent {
    done: usize,
    total: usize,
    fixed: usize,
    failed: usize,
    key_id: Option<u32>,
    profile_name: String,
    finished: bool,
}

fn read_ws<'a>(
    state: &'a State<'_, AppState>,
) -> std::sync::RwLockReadGuard<'a, crate::store::WorkspaceState> {
    state.0.read().unwrap_or_else(|e| e.into_inner())
}

fn write_ws<'a>(
    state: &'a State<'_, AppState>,
) -> std::sync::RwLockWriteGuard<'a, crate::store::WorkspaceState> {
    state.0.write().unwrap_or_else(|e| e.into_inner())
}

#[tauri::command]
fn detect_paths(state: State<'_, AppState>) -> DetectedPaths {
    let ws = read_ws(&state);
    detect_fm27_paths(&ws.config)
}

#[tauri::command]
fn open_workspace(
    ltc_path: String,
    en_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<WorkspaceStats, String> {
    let mut ws = write_ws(&state);
    ws.load_workspace(&ltc_path, en_path.as_deref())
}

#[tauri::command]
fn get_stats(state: State<'_, AppState>) -> WorkspaceStats {
    let ws = read_ws(&state);
    ws.stats()
}

#[tauri::command]
fn query_entries(
    params: QueryParams,
    state: State<'_, AppState>,
) -> Result<QueryResultDto, String> {
    let ws = read_ws(&state);
    ws.query(&params)
}

#[tauri::command]
fn get_entry_detail(
    index: usize,
    state: State<'_, AppState>,
) -> Result<EntryDetailDto, String> {
    let ws = read_ws(&state);
    ws.detail(index)
}

#[tauri::command]
fn update_entry(
    index: usize,
    vietnamese: String,
    state: State<'_, AppState>,
) -> Result<UpdateResultDto, String> {
    let mut ws = write_ws(&state);
    let detail = ws.update_entry(index, vietnamese)?;
    let stats = ws.stats();
    Ok(UpdateResultDto { detail, stats })
}

#[tauri::command]
fn revert_entry(
    index: usize,
    state: State<'_, AppState>,
) -> Result<UpdateResultDto, String> {
    let mut ws = write_ws(&state);
    let detail = ws.revert_entry(index)?;
    let stats = ws.stats();
    Ok(UpdateResultDto { detail, stats })
}

#[tauri::command]
fn toggle_bookmark(
    index: usize,
    state: State<'_, AppState>,
) -> Result<(bool, WorkspaceStats), String> {
    let mut ws = write_ws(&state);
    let b = ws.toggle_bookmark(index)?;
    let stats = ws.stats();
    Ok((b, stats))
}

#[tauri::command]
fn undo_action(state: State<'_, AppState>) -> UndoRedoResultDto {
    let mut ws = write_ws(&state);
    let res = ws.undo();
    let stats = ws.stats();
    match res {
        Some((label, focus_index)) => UndoRedoResultDto {
            applied: true,
            label,
            focus_index,
            stats,
        },
        None => UndoRedoResultDto {
            applied: false,
            label: String::new(),
            focus_index: None,
            stats,
        },
    }
}

#[tauri::command]
fn redo_action(state: State<'_, AppState>) -> UndoRedoResultDto {
    let mut ws = write_ws(&state);
    let res = ws.redo();
    let stats = ws.stats();
    match res {
        Some((label, focus_index)) => UndoRedoResultDto {
            applied: true,
            label,
            focus_index,
            stats,
        },
        None => UndoRedoResultDto {
            applied: false,
            label: String::new(),
            focus_index: None,
            stats,
        },
    }
}

#[tauri::command]
fn find_tm_matches(index: usize, state: State<'_, AppState>) -> Vec<TmMatchDto> {
    let ws = read_ws(&state);
    ws.find_tm_matches(index, 5)
}

#[tauri::command]
fn preview_live(text: String) -> String {
    render_live_preview(&text)
}

#[tauri::command]
fn fix_entry_legacy_male(
    index: usize,
    state: State<'_, AppState>,
) -> Result<UpdateResultDto, String> {
    let mut ws = write_ws(&state);
    let (en, vi) = {
        let e = ws
            .entries
            .get(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
        (e.english.clone(), e.vietnamese.clone())
    };
    let fixed = upgrade_legacy_male_tags(&en, &vi);
    let detail = ws.update_entry(index, fixed)?;
    let stats = ws.stats();
    Ok(UpdateResultDto { detail, stats })
}

#[tauri::command]
fn fix_all_legacy_male(state: State<'_, AppState>) -> BatchActionResultDto {
    let mut ws = write_ws(&state);
    let affected = ws.fix_all_legacy_male_tags();
    let stats = ws.stats();
    BatchActionResultDto { affected, stats }
}

#[tauri::command]
fn add_missing_keys(state: State<'_, AppState>) -> BatchActionResultDto {
    let mut ws = write_ws(&state);
    let affected = ws.add_missing_en_keys();
    let stats = ws.stats();
    BatchActionResultDto { affected, stats }
}

#[tauri::command]
fn preview_batch_replace(
    find: String,
    replace: String,
    filter: String,
    use_regex: bool,
    case_sensitive: bool,
    state: State<'_, AppState>,
) -> Result<ReplacePreviewDto, String> {
    let ws = read_ws(&state);
    ws.preview_replace(&find, &replace, &filter, use_regex, case_sensitive, 40)
}

#[tauri::command]
fn apply_batch_replace(
    find: String,
    replace: String,
    filter: String,
    use_regex: bool,
    case_sensitive: bool,
    state: State<'_, AppState>,
) -> Result<BatchActionResultDto, String> {
    let mut ws = write_ws(&state);
    let affected = ws.apply_replace(&find, &replace, &filter, use_regex, case_sensitive)?;
    let stats = ws.stats();
    Ok(BatchActionResultDto { affected, stats })
}

#[tauri::command]
fn save_ltc_file(
    target_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResultDto, String> {
    let mut ws = write_ws(&state);
    let (saved_path, backup_path) = ws.save_ltc(target_path.as_deref())?;
    clear_recovery_edits_keep_drafts(&saved_path);
    let stats = ws.stats();
    Ok(SaveResultDto {
        saved_path,
        backup_path,
        stats,
    })
}

#[tauri::command]
fn export_csv_file(
    path: String,
    filter: Option<String>,
    topic: Option<String>,
    state: State<'_, AppState>,
) -> Result<usize, String> {
    let ws = read_ws(&state);
    ws.export_csv(
        &path,
        filter.as_deref().unwrap_or("all"),
        topic.as_deref().unwrap_or("all"),
    )
}

#[tauri::command]
fn export_ltf_file(path: String, state: State<'_, AppState>) -> Result<usize, String> {
    let ws = read_ws(&state);
    ws.export_ltf(&path)
}

#[tauri::command]
fn export_json_patch(path: String, state: State<'_, AppState>) -> Result<usize, String> {
    let ws = read_ws(&state);
    ws.export_json_patch(&path)
}

#[tauri::command]
fn import_translations(
    path: String,
    state: State<'_, AppState>,
) -> Result<BatchActionResultDto, String> {
    let mut ws = write_ws(&state);
    let affected = ws.import_patch_or_ltf(&path)?;
    let stats = ws.stats();
    Ok(BatchActionResultDto { affected, stats })
}

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> AppConfig {
    let ws = read_ws(&state);
    ws.config.clone()
}

#[tauri::command]
fn save_settings(
    auto_backup: bool,
    mut ai: AiSettings,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    ai.ensure_default_profiles();
    let mut ws = write_ws(&state);
    ws.config.auto_backup = auto_backup;
    ws.config.ai = ai;
    save_app_config(&ws.config)?;
    Ok(ws.config.clone())
}

#[tauri::command]
fn set_active_profile(
    profile_id: String,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let mut ws = write_ws(&state);
    if ws.config.ai.profiles.iter().any(|p| p.id == profile_id) {
        ws.config.ai.active_profile_id = profile_id;
        save_app_config(&ws.config)?;
    }
    Ok(ws.config.clone())
}

#[tauri::command]
fn set_pool_options(
    auto_rotate: bool,
    round_robin: bool,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let mut ws = write_ws(&state);
    ws.config.ai.auto_rotate = auto_rotate;
    ws.config.ai.round_robin = round_robin;
    save_app_config(&ws.config)?;
    Ok(ws.config.clone())
}

#[tauri::command]
fn save_glossary(
    terms: Vec<GlossaryTerm>,
    state: State<'_, AppState>,
) -> Result<Vec<GlossaryTerm>, String> {
    let mut ws = write_ws(&state);
    ws.config.glossary = terms.clone();
    save_app_config(&ws.config)?;
    Ok(terms)
}

#[tauri::command]
fn detect_cli_tools() -> Vec<CliToolStatus> {
    detect_subscription_clis()
}

#[tauri::command]
fn get_ai_profiles_status(state: State<'_, AppState>) -> Vec<ProfileStatusDto> {
    let ws = read_ws(&state);
    get_profiles_status(&ws.config.ai)
}

#[tauri::command]
fn create_ai_profile_dir(provider: String, profile_id: String) -> Result<String, String> {
    create_isolated_profile_dir(&provider, &profile_id)
}

#[tauri::command]
fn launch_ai_profile_login(profile: AiProfile) -> Result<String, String> {
    launch_cli_login_terminal(&profile)
}

#[tauri::command]
fn install_ai_cli(provider: String) -> Result<String, String> {
    launch_install_cli_terminal(&provider)
}

#[tauri::command]
fn reset_ai_profile_cooldown(profile_id: String) {
    clear_profile_cooldown(&profile_id);
}

#[tauri::command]
async fn test_profile_translate(
    profile: AiProfile,
    custom_prompt: String,
) -> Result<String, String> {
    translate_with_single_profile(
        "[%person#1-surname] has agreed to join [%team#1-short] on loan.",
        "transfer news headline",
        &profile,
        &custom_prompt,
    )
    .await
}

#[tauri::command]
async fn ai_translate_entry(
    index: usize,
    state: State<'_, AppState>,
) -> Result<AiTranslateResultDto, String> {
    let (english, context, ai, glossary) = {
        let ws = read_ws(&state);
        let e = ws
            .entries
            .get(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
        let src = if !e.english.trim().is_empty() {
            e.english.clone()
        } else {
            e.vietnamese.clone()
        };
        (
            src,
            e.comment.clone(),
            ws.config.ai.clone(),
            ws.config.glossary.clone(),
        )
    };
    translate_with_pool_glossary(&english, &context, &ai, &glossary).await
}

#[tauri::command]
fn cancel_batch_translate() {
    batch_cancel_flag().store(true, Ordering::SeqCst);
    batch_pause_flag().store(false, Ordering::SeqCst);
}

#[tauri::command]
fn pause_batch_translate() {
    batch_pause_flag().store(true, Ordering::SeqCst);
}

#[tauri::command]
fn resume_batch_translate() {
    batch_pause_flag().store(false, Ordering::SeqCst);
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn run_batch_translate(
    app: AppHandle,
    filter: String,
    limit: usize,
    chunk_size: usize,
    concurrency: Option<usize>,
    topic: Option<String>,
    auto_apply: Option<bool>,
    state: State<'_, AppState>,
) -> Result<BatchActionResultDto, String> {
    batch_cancel_flag().store(false, Ordering::SeqCst);
    batch_pause_flag().store(false, Ordering::SeqCst);

    let (targets, meta_lookup, ai, glossary) = {
        let ws = read_ws(&state);
        let targets =
            ws.collect_batch_targets(&filter, topic.as_deref().unwrap_or("all"), limit);
        let meta_lookup: HashMap<usize, (u32, String, String, String)> = targets
            .iter()
            .map(|(idx, kid, src, comment)| {
                let (en, before_vi) = ws
                    .entries
                    .get(*idx)
                    .map(|e| (e.english.clone(), e.vietnamese.clone()))
                    .unwrap_or_else(|| (src.clone(), String::new()));
                (*idx, (*kid, en, before_vi, comment.clone()))
            })
            .collect();
        (
            targets,
            meta_lookup,
            ws.config.ai.clone(),
            ws.config.glossary.clone(),
        )
    };

    let total = targets.len();
    if total == 0 {
        let stats = read_ws(&state).stats();
        return Ok(BatchActionResultDto { affected: 0, stats });
    }

    let eff_chunk = chunk_size.clamp(1, 15);
    type BatchChunk = Vec<(usize, u32, String, String)>;
    let chunks: VecDeque<BatchChunk> = targets.chunks(eff_chunk).map(|c| c.to_vec()).collect();
    let eff_workers = concurrency.unwrap_or(1).clamp(1, 6).min(chunks.len().max(1));
    let worker_profile_ids = pick_worker_profile_ids(&ai, eff_workers);

    let meta_lookup = Arc::new(meta_lookup);
    let queue: Arc<Mutex<VecDeque<BatchChunk>>> = Arc::new(Mutex::new(chunks));
    let collected_updates: Arc<Mutex<Vec<(usize, String)>>> =
        Arc::new(Mutex::new(Vec::with_capacity(total)));
    let done_counter = Arc::new(AtomicUsize::new(0));
    let succeeded_counter = Arc::new(AtomicUsize::new(0));
    let failed_counter = Arc::new(AtomicUsize::new(0));
    let ai_arc = Arc::new(ai);
    let glossary_arc = Arc::new(glossary);

    let mut handles = Vec::with_capacity(eff_workers);
    for w_idx in 0..eff_workers {
        let worker_id = w_idx + 1;
        let preferred_id = worker_profile_ids.get(w_idx).cloned();
        let queue_c = Arc::clone(&queue);
        let updates_c = Arc::clone(&collected_updates);
        let meta_lookup_c = Arc::clone(&meta_lookup);
        let done_c = Arc::clone(&done_counter);
        let succ_c = Arc::clone(&succeeded_counter);
        let fail_c = Arc::clone(&failed_counter);
        let ai_c = Arc::clone(&ai_arc);
        let glossary_c = Arc::clone(&glossary_arc);
        let app_c = app.clone();

        let handle = tokio::spawn(async move {
            let initial_profile_name = preferred_id
                .as_deref()
                .and_then(|pid| ai_c.profiles.iter().find(|p| p.id == pid))
                .or_else(|| ai_c.active_profile())
                .map(|p| p.name.clone())
                .unwrap_or_default();

            loop {
                if batch_cancel_flag().load(Ordering::SeqCst) {
                    break;
                }
                let mut emitted_paused = false;
                while batch_pause_flag().load(Ordering::SeqCst) {
                    if batch_cancel_flag().load(Ordering::SeqCst) {
                        break;
                    }
                    if !emitted_paused {
                        emitted_paused = true;
                        let _ = app_c.emit(
                            "batch-translate-progress",
                            BatchProgressEvent {
                                done: done_c.load(Ordering::SeqCst),
                                total,
                                succeeded: succ_c.load(Ordering::SeqCst),
                                failed: fail_c.load(Ordering::SeqCst),
                                active_profile: initial_profile_name.clone(),
                                rotated_note: None,
                                last_key_id: None,
                                last_vi: None,
                                last_error: None,
                                finished: false,
                                cancelled: false,
                                worker_id,
                                worker_profile: initial_profile_name.clone(),
                                worker_state: "paused".to_string(),
                                new_items: Vec::new(),
                            },
                        );
                    }
                    tokio::time::sleep(std::time::Duration::from_millis(160)).await;
                }
                if batch_cancel_flag().load(Ordering::SeqCst) {
                    break;
                }
                let chunk = {
                    let mut q = queue_c.lock().unwrap();
                    q.pop_front()
                };
                let Some(chunk) = chunk else {
                    break;
                };

                let _ = app_c.emit(
                    "batch-translate-progress",
                    BatchProgressEvent {
                        done: done_c.load(Ordering::SeqCst),
                        total,
                        succeeded: succ_c.load(Ordering::SeqCst),
                        failed: fail_c.load(Ordering::SeqCst),
                        active_profile: initial_profile_name.clone(),
                        rotated_note: None,
                        last_key_id: None,
                        last_vi: None,
                        last_error: None,
                        finished: false,
                        cancelled: false,
                        worker_id,
                        worker_profile: initial_profile_name.clone(),
                        worker_state: "translating".to_string(),
                        new_items: Vec::new(),
                    },
                );

                let payload: Vec<(usize, String, String)> = chunk
                    .iter()
                    .map(|(idx, _, src, ctx)| (*idx, src.clone(), ctx.clone()))
                    .collect();

                match translate_chunk_for_worker(
                    &payload,
                    &ai_c,
                    &glossary_c,
                    preferred_id.as_deref(),
                )
                .await
                {
                    Ok((translated_pairs, _pid, pname, rotated_from)) => {
                        let mut last_kid = None;
                        let mut last_vi = None;
                        let pair_count = translated_pairs.len();
                        let mut chunk_draft_items = Vec::with_capacity(pair_count);
                        for (idx, vi) in &translated_pairs {
                            if let Some((kid, en, before_vi, comment)) = meta_lookup_c.get(idx) {
                                last_kid = Some(*kid);
                                let qa = crate::qa::analyze_entry(en, vi);
                                chunk_draft_items.push(BatchDraftItemDto {
                                    index: *idx,
                                    key_id: *kid,
                                    english: en.clone(),
                                    before_vi: before_vi.clone(),
                                    after_vi: vi.clone(),
                                    comment: comment.clone(),
                                    qa_passed: !qa.broken_token,
                                    missing_tokens: qa.missing_tokens,
                                    extra_tokens: qa.extra_tokens,
                                    syntax_errors: qa.syntax_errors,
                                    profile_name: pname.clone(),
                                    worker_id,
                                    error: None,
                                });
                            }
                            last_vi = Some(vi.clone());
                        }
                        {
                            let mut out = updates_c.lock().unwrap();
                            out.extend(translated_pairs);
                        }
                        let missing_in_chunk = chunk.len().saturating_sub(pair_count);
                        if missing_in_chunk > 0 {
                            fail_c.fetch_add(missing_in_chunk, Ordering::SeqCst);
                        }
                        let cur_succ = succ_c.fetch_add(pair_count, Ordering::SeqCst) + pair_count;
                        let cur_done =
                            done_c.fetch_add(chunk.len(), Ordering::SeqCst) + chunk.len();
                        let cur_fail = fail_c.load(Ordering::SeqCst);
                        let worker_state = if rotated_from.is_some() {
                            "rotated"
                        } else {
                            "done"
                        };
                        let _ = app_c.emit(
                            "batch-translate-progress",
                            BatchProgressEvent {
                                done: cur_done,
                                total,
                                succeeded: cur_succ,
                                failed: cur_fail,
                                active_profile: pname.clone(),
                                rotated_note: rotated_from
                                    .map(|from| format!("Tự chuyển từ {from}")),
                                last_key_id: last_kid,
                                last_vi,
                                last_error: None,
                                finished: false,
                                cancelled: false,
                                worker_id,
                                worker_profile: pname,
                                worker_state: worker_state.to_string(),
                                new_items: chunk_draft_items,
                            },
                        );
                    }
                    Err(err) => {
                        let mut chunk_draft_items = Vec::with_capacity(chunk.len());
                        for (idx, kid, src, comment) in &chunk {
                            let (en, before_vi, cmt) = meta_lookup_c
                                .get(idx)
                                .map(|(_, en, bvi, c)| (en.clone(), bvi.clone(), c.clone()))
                                .unwrap_or_else(|| (src.clone(), String::new(), comment.clone()));
                            chunk_draft_items.push(BatchDraftItemDto {
                                index: *idx,
                                key_id: *kid,
                                english: en,
                                before_vi: before_vi.clone(),
                                after_vi: before_vi,
                                comment: cmt,
                                qa_passed: false,
                                missing_tokens: Vec::new(),
                                extra_tokens: Vec::new(),
                                syntax_errors: Vec::new(),
                                profile_name: initial_profile_name.clone(),
                                worker_id,
                                error: Some(err.clone()),
                            });
                        }
                        let cur_fail =
                            fail_c.fetch_add(chunk.len(), Ordering::SeqCst) + chunk.len();
                        let cur_done =
                            done_c.fetch_add(chunk.len(), Ordering::SeqCst) + chunk.len();
                        let cur_succ = succ_c.load(Ordering::SeqCst);
                        let _ = app_c.emit(
                            "batch-translate-progress",
                            BatchProgressEvent {
                                done: cur_done,
                                total,
                                succeeded: cur_succ,
                                failed: cur_fail,
                                active_profile: String::new(),
                                rotated_note: None,
                                last_key_id: chunk.first().map(|c| c.1),
                                last_vi: None,
                                last_error: Some(err),
                                finished: false,
                                cancelled: false,
                                worker_id,
                                worker_profile: initial_profile_name.clone(),
                                worker_state: "error".to_string(),
                                new_items: chunk_draft_items,
                            },
                        );
                    }
                }
            }
        });
        handles.push(handle);
    }

    for handle in handles {
        let _ = handle.await;
    }

    let cancelled = batch_cancel_flag().load(Ordering::SeqCst);
    let done = done_counter.load(Ordering::SeqCst);
    let succeeded = succeeded_counter.load(Ordering::SeqCst);
    let failed = failed_counter.load(Ordering::SeqCst);

    let (affected, stats) = if auto_apply.unwrap_or(false) {
        let mut final_updates = std::mem::take(&mut *collected_updates.lock().unwrap());
        final_updates.sort_by_key(|(idx, _)| *idx);
        let mut ws = write_ws(&state);
        let aff = ws.apply_batch_translations(
            final_updates,
            "Dịch hàng loạt AI ({count} dòng)".to_string(),
        );
        let st = ws.stats();
        (aff, st)
    } else {
        (0, read_ws(&state).stats())
    };

    let _ = app.emit(
        "batch-translate-progress",
        BatchProgressEvent {
            done,
            total,
            succeeded,
            failed,
            active_profile: String::new(),
            rotated_note: None,
            last_key_id: None,
            last_vi: None,
            last_error: None,
            finished: true,
            cancelled,
            worker_id: 0,
            worker_profile: String::new(),
            worker_state: "done".to_string(),
            new_items: Vec::new(),
        },
    );

    Ok(BatchActionResultDto { affected, stats })
}

#[tauri::command]
fn apply_batch_drafts(
    updates: Vec<(usize, String)>,
    label: Option<String>,
    state: State<'_, AppState>,
) -> BatchActionResultDto {
    let mut ws = write_ws(&state);
    let affected = ws.apply_batch_translations(
        updates,
        label.unwrap_or_else(|| "Dịch hàng loạt AI ({count} dòng)".to_string()),
    );
    let stats = ws.stats();
    BatchActionResultDto { affected, stats }
}

#[tauri::command]
fn check_qa_text(english: String, vietnamese: String) -> crate::qa::QaReport {
    crate::qa::analyze_entry(&english, &vietnamese)
}

#[tauri::command]
async fn ai_polish_entry(
    index: usize,
    state: State<'_, AppState>,
) -> Result<PolishResultDto, String> {
    let (english, current_vi, context, ai, glossary) = {
        let ws = read_ws(&state);
        let e = ws
            .entries
            .get(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
        (
            e.english.clone(),
            e.vietnamese.clone(),
            e.comment.clone(),
            ws.config.ai.clone(),
            ws.config.glossary.clone(),
        )
    };
    polish_entry_with_pool(&english, &current_vi, &context, &ai, &glossary).await
}

#[tauri::command]
fn cancel_token_repair() {
    token_repair_cancel_flag().store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn ai_repair_broken_tokens(
    app: AppHandle,
    limit: usize,
    state: State<'_, AppState>,
) -> Result<Vec<TokenRepairProposalDto>, String> {
    token_repair_cancel_flag().store(false, Ordering::SeqCst);

    let (targets, ai, glossary) = {
        let ws = read_ws(&state);
        (
            ws.collect_broken_token_targets(limit),
            ws.config.ai.clone(),
            ws.config.glossary.clone(),
        )
    };

    let total = targets.len();
    if total == 0 {
        let _ = app.emit(
            "token-repair-progress",
            TokenRepairProgressEvent {
                done: 0,
                total: 0,
                fixed: 0,
                failed: 0,
                key_id: None,
                profile_name: String::new(),
                finished: true,
            },
        );
        return Ok(Vec::new());
    }

    let mut done = 0usize;
    let mut fixed = 0usize;
    let mut failed = 0usize;
    let mut proposals = Vec::with_capacity(total);

    for (index, key_id, english, before_vi, comment, qa) in targets {
        if token_repair_cancel_flag().load(Ordering::SeqCst) {
            break;
        }

        match repair_broken_tokens_with_pool(
            &english,
            &before_vi,
            &comment,
            &qa.missing_tokens,
            &qa.extra_tokens,
            &qa.syntax_errors,
            &ai,
            &glossary,
        )
        .await
        {
            Ok(outcome) => {
                done += 1;
                if outcome.qa_passed {
                    fixed += 1;
                } else {
                    failed += 1;
                }
                let pname = outcome.profile_name.clone();
                proposals.push(TokenRepairProposalDto {
                    index,
                    key_id,
                    english,
                    before_vi,
                    after_vi: outcome.repaired_vi,
                    qa_passed: outcome.qa_passed,
                    missing_before: qa.missing_tokens,
                    extra_before: qa.extra_tokens,
                    profile_name: outcome.profile_name,
                    error: None,
                });
                let _ = app.emit(
                    "token-repair-progress",
                    TokenRepairProgressEvent {
                        done,
                        total,
                        fixed,
                        failed,
                        key_id: Some(key_id),
                        profile_name: pname,
                        finished: false,
                    },
                );
            }
            Err(err) => {
                done += 1;
                failed += 1;
                proposals.push(TokenRepairProposalDto {
                    index,
                    key_id,
                    english,
                    before_vi: before_vi.clone(),
                    after_vi: before_vi,
                    qa_passed: false,
                    missing_before: qa.missing_tokens,
                    extra_before: qa.extra_tokens,
                    profile_name: String::new(),
                    error: Some(err),
                });
                let _ = app.emit(
                    "token-repair-progress",
                    TokenRepairProgressEvent {
                        done,
                        total,
                        fixed,
                        failed,
                        key_id: Some(key_id),
                        profile_name: String::new(),
                        finished: false,
                    },
                );
            }
        }
    }

    let _ = app.emit(
        "token-repair-progress",
        TokenRepairProgressEvent {
            done,
            total,
            fixed,
            failed,
            key_id: None,
            profile_name: String::new(),
            finished: true,
        },
    );

    Ok(proposals)
}

#[tauri::command]
fn apply_token_repairs(
    updates: Vec<(usize, String)>,
    state: State<'_, AppState>,
) -> BatchActionResultDto {
    let mut ws = write_ws(&state);
    let affected = ws.apply_batch_translations(
        updates,
        "AI vá lỗi thẻ biến ({count} dòng)".to_string(),
    );
    let stats = ws.stats();
    BatchActionResultDto { affected, stats }
}

#[tauri::command]
fn analyze_fm_patch(
    new_en_path: String,
    community_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<PatchAnalysisDto, String> {
    let ws = read_ws(&state);
    if !ws.loaded {
        return Err("Chưa mở file .ltc nào để so sánh bản cập nhật.".into());
    }
    analyze_patch(
        &ws.entries,
        &ws.key_to_index,
        &new_en_path,
        community_path.as_deref(),
    )
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn apply_fm_patch(
    new_en_path: String,
    community_path: Option<String>,
    add_new_keys: bool,
    auto_merge_safe: bool,
    conflict_choices: Vec<(u32, String)>,
    bookmark_changed_en: bool,
    state: State<'_, AppState>,
) -> Result<BatchActionResultDto, String> {
    let mut ws = write_ws(&state);
    if !ws.loaded {
        return Err("Chưa mở file .ltc nào để áp dụng bản cập nhật.".into());
    }
    let plan = build_patch_apply_plan(
        &ws.entries,
        &ws.key_to_index,
        &new_en_path,
        community_path.as_deref(),
        add_new_keys,
        auto_merge_safe,
        &conflict_choices,
        bookmark_changed_en,
    )?;
    let affected = ws.apply_patch_plan(plan, &new_en_path);
    let stats = ws.stats();
    Ok(BatchActionResultDto { affected, stats })
}

#[tauri::command]
fn scan_consistency(
    max_groups: Option<usize>,
    state: State<'_, AppState>,
) -> Vec<ConsistencyGroupDto> {
    let ws = read_ws(&state);
    scan_consistency_groups(&ws.entries, &ws.config.glossary, max_groups.unwrap_or(80))
}

#[tauri::command]
fn unify_consistency_group(
    english: String,
    target_vi: String,
    source: String,
    from_variants: Vec<String>,
    state: State<'_, AppState>,
) -> BatchActionResultDto {
    let mut ws = write_ws(&state);
    let affected = ws.apply_consistency_unify(&english, &target_vi, &source, &from_variants);
    let stats = ws.stats();
    BatchActionResultDto { affected, stats }
}

#[tauri::command]
fn list_backups(state: State<'_, AppState>) -> Result<Vec<BackupEntryDto>, String> {
    let ws = read_ws(&state);
    list_backups_for_ltc(&ws.ltc_path)
}

#[tauri::command]
fn diff_backup(
    backup_path: String,
    state: State<'_, AppState>,
) -> Result<BackupDiffDto, String> {
    let ws = read_ws(&state);
    diff_backup_against_entries(&ws.ltc_path, &backup_path, &ws.entries, &ws.key_to_index)
}

#[tauri::command]
fn restore_backup(
    backup_path: String,
    state: State<'_, AppState>,
) -> Result<BatchActionResultDto, String> {
    let mut ws = write_ws(&state);
    let updates = collect_backup_restore_updates(
        &ws.ltc_path,
        &backup_path,
        &ws.entries,
        &ws.key_to_index,
    )?;
    let file_name = Path::new(&backup_path)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&backup_path)
        .to_string();
    let affected = ws.apply_batch_translations(
        updates,
        format!("Khôi phục bản sao lưu {file_name}"),
    );
    let stats = ws.stats();
    Ok(BatchActionResultDto { affected, stats })
}

#[tauri::command]
fn delete_backup(backup_path: String, state: State<'_, AppState>) -> Result<(), String> {
    let ws = read_ws(&state);
    delete_backup_file(&ws.ltc_path, &backup_path)
}

#[tauri::command]
fn save_recovery_snapshot(
    batch_drafts: Vec<PersistedBatchDraft>,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let (ltc_path, edits) = {
        let ws = read_ws(&state);
        if !ws.loaded {
            return Ok(String::new());
        }
        (ws.ltc_path.clone(), ws.collect_modified_edits())
    };
    write_recovery_snapshot(&ltc_path, edits, batch_drafts)
}

#[tauri::command]
fn check_recovery_snapshot(state: State<'_, AppState>) -> RecoverySummaryDto {
    let ws = read_ws(&state);
    if !ws.loaded {
        return RecoverySummaryDto {
            exists: false,
            saved_at: String::new(),
            edit_count: 0,
            batch_draft_count: 0,
        };
    }
    let Some(snap) = load_recovery_snapshot(&ws.ltc_path) else {
        return RecoverySummaryDto {
            exists: false,
            saved_at: String::new(),
            edit_count: 0,
            batch_draft_count: 0,
        };
    };
    let effective_edits = snap
        .edits
        .iter()
        .filter(|(kid, vi)| {
            ws.key_to_index
                .get(kid)
                .and_then(|&idx| ws.entries.get(idx))
                .map(|e| e.vietnamese != *vi)
                .unwrap_or(false)
        })
        .count();
    let effective_drafts = snap.batch_drafts.iter().filter(|d| !d.applied).count();
    if effective_edits == 0 && effective_drafts == 0 {
        let _ = delete_recovery_snapshot(&ws.ltc_path);
        return RecoverySummaryDto {
            exists: false,
            saved_at: String::new(),
            edit_count: 0,
            batch_draft_count: 0,
        };
    }
    RecoverySummaryDto {
        exists: true,
        saved_at: snap.saved_at,
        edit_count: effective_edits,
        batch_draft_count: effective_drafts,
    }
}

#[tauri::command]
fn restore_recovery_snapshot(
    state: State<'_, AppState>,
) -> Result<RestoreRecoveryResultDto, String> {
    let mut ws = write_ws(&state);
    if !ws.loaded {
        return Err("Chưa mở file .ltc nào.".into());
    }
    let snap = load_recovery_snapshot(&ws.ltc_path)
        .ok_or_else(|| "Không tìm thấy bản lưu tạm để khôi phục.".to_string())?;

    let mut updates: Vec<(usize, String)> = Vec::new();
    for (kid, vi) in snap.edits {
        if let Some(&idx) = ws.key_to_index.get(&kid) {
            if ws.entries[idx].vietnamese != vi {
                updates.push((idx, vi));
            }
        }
    }
    let restored_edits = ws.apply_batch_translations(
        updates,
        "Khôi phục phiên làm việc ({count} dòng)".to_string(),
    );

    let mut resolved_drafts = Vec::new();
    for mut d in snap.batch_drafts {
        if d.applied {
            continue;
        }
        if let Some(&idx) = ws.key_to_index.get(&d.key_id) {
            d.index = idx;
            resolved_drafts.push(d);
        }
    }

    let stats = ws.stats();
    Ok(RestoreRecoveryResultDto {
        restored_edits,
        batch_drafts: resolved_drafts,
        stats,
    })
}

#[tauri::command]
fn discard_recovery_snapshot(state: State<'_, AppState>) -> Result<(), String> {
    let ws = read_ws(&state);
    delete_recovery_snapshot(&ws.ltc_path)
}

#[tauri::command]
fn get_deploy_info(state: State<'_, AppState>) -> DeployInfoDto {
    let ws = read_ws(&state);
    ws.detect_deploy_info()
}

#[tauri::command]
fn set_game_deploy_dir(
    dir: Option<String>,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    let mut ws = write_ws(&state);
    ws.config.game_deploy_dir = dir.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    save_app_config(&ws.config)?;
    Ok(ws.config.clone())
}

#[tauri::command]
fn deploy_to_game(
    target_dir: Option<String>,
    clear_cache: bool,
    state: State<'_, AppState>,
) -> Result<DeployResultDto, String> {
    let mut ws = write_ws(&state);
    let res = ws.deploy_to_game(target_dir.as_deref(), clear_cache)?;
    clear_recovery_edits_keep_drafts(&ws.ltc_path);
    Ok(res)
}

#[tauri::command]
fn open_path_in_explorer(path: String) -> Result<(), String> {
    open_explorer_path(&path)
}

#[tauri::command]
fn preview_auto_fill_tm(
    topic: Option<String>,
    state: State<'_, AppState>,
) -> TmAutoFillPreviewDto {
    let ws = read_ws(&state);
    ws.preview_auto_fill_tm(topic.as_deref().unwrap_or("all"), 60)
}

#[tauri::command]
fn apply_auto_fill_tm(
    topic: Option<String>,
    state: State<'_, AppState>,
) -> BatchActionResultDto {
    let mut ws = write_ws(&state);
    let affected = ws.apply_auto_fill_tm(topic.as_deref().unwrap_or("all"));
    let stats = ws.stats();
    BatchActionResultDto { affected, stats }
}

#[tauri::command]
fn scan_ui_overflow(
    kind_filter: Option<String>,
    risk_filter: Option<String>,
    max_items: Option<usize>,
    state: State<'_, AppState>,
) -> UiOverflowScanDto {
    let ws = read_ws(&state);
    run_ui_overflow_scan(
        &ws.entries,
        kind_filter.as_deref().unwrap_or("all"),
        risk_filter.as_deref().unwrap_or("all"),
        max_items.unwrap_or(250),
    )
}

#[tauri::command]
async fn ai_shorten_ui_entry(
    index: usize,
    state: State<'_, AppState>,
) -> Result<UiShortenResultDto, String> {
    let (english, current_vi, comment, ui_label, target_max_chars, ai, glossary) = {
        let ws = read_ws(&state);
        let e = ws
            .entries
            .get(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
        let rep = analyze_ui_context(&e.english, &e.vietnamese, &e.comment);
        let target_max = match rep.kind.as_str() {
            "button" => ((rep.en_len * 135) / 100).max(rep.en_len + 4).max(10),
            "headline" => ((rep.en_len * 130) / 100).max(rep.en_len + 6).max(20),
            _ => ((rep.en_len * 135) / 100).max(rep.en_len + 8).max(24),
        };
        (
            e.english.clone(),
            e.vietnamese.clone(),
            e.comment.clone(),
            rep.label,
            target_max,
            ws.config.ai.clone(),
            ws.config.glossary.clone(),
        )
    };

    let outcome = shorten_ui_text_with_pool(
        &english,
        &current_vi,
        &comment,
        &ui_label,
        target_max_chars,
        &ai,
        &glossary,
    )
    .await?;
    let next_ui = analyze_ui_context(&english, &outcome.repaired_vi, &comment);
    Ok(UiShortenResultDto {
        shortened_vi: outcome.repaired_vi,
        profile_name: outcome.profile_name,
        qa_passed: outcome.qa_passed,
        en_len: next_ui.en_len,
        vi_len: next_ui.vi_len,
        ratio_pct: next_ui.ratio_pct,
        overflow_risk: next_ui.overflow_risk,
    })
}

#[tauri::command]
fn scan_deep_qa(
    category: Option<String>,
    max_items: Option<usize>,
    state: State<'_, AppState>,
) -> DeepQaScanDto {
    let ws = read_ws(&state);
    run_deep_qa_scan(
        &ws.entries,
        &ws.config.glossary,
        category.as_deref().unwrap_or("all"),
        max_items.unwrap_or(250),
    )
}

#[tauri::command]
fn export_glossary_file(path: String, state: State<'_, AppState>) -> Result<usize, String> {
    let ws = read_ws(&state);
    export_glossary_to_file(&ws.config.glossary, Path::new(&path))
}

#[tauri::command]
fn import_glossary_file(
    path: String,
    replace: Option<bool>,
    state: State<'_, AppState>,
) -> Result<GlossaryImportResultDto, String> {
    let incoming = import_glossary_from_file(Path::new(&path))?;
    let mut ws = write_ws(&state);
    let merged = merge_glossary_terms(&ws.config.glossary, incoming, replace.unwrap_or(false));
    ws.config.glossary = merged.terms.clone();
    save_app_config(&ws.config)?;
    Ok(merged)
}

#[cfg(target_os = "windows")]
fn apply_windows_borderless_dwm(window: &tauri::WebviewWindow, dark: bool) {
    use std::ffi::c_void;

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: *mut c_void,
            dw_attribute: u32,
            pv_attribute: *const c_void,
            cb_attribute: u32,
        ) -> i32;
    }

    // DWMWA_USE_IMMERSIVE_DARK_MODE = 20
    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    // DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWCP_ROUND = 2
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_ROUND: u32 = 2;
    // DWMWA_BORDER_COLOR = 34, DWMWA_COLOR_NONE = 0xFFFFFFFE
    // Removes Windows 11's 1px DWM window outline while preserving rounded corners,
    // soft drop shadow, resize handles, and Aero Snap.
    const DWMWA_BORDER_COLOR: u32 = 34;
    const DWMWA_COLOR_NONE: u32 = 0xFFFFFFFE;
    // DWMWA_CAPTION_COLOR = 35 (Win32 COLORREF = 0x00BBGGRR)
    // Blends Tauri/Tao's 1px top non-client strip seamlessly into --bg-chrome.
    const DWMWA_CAPTION_COLOR: u32 = 35;
    const CHROME_DARK_COLORREF: u32 = 0x0012_0C09; // #090c12
    const CHROME_LIGHT_COLORREF: u32 = 0x00F4_EBE5; // #e5ebf4

    if let Ok(hwnd) = window.hwnd() {
        let raw_hwnd: *mut c_void = hwnd.0;
        unsafe {
            let dark_val: u32 = if dark { 1 } else { 0 };
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_USE_IMMERSIVE_DARK_MODE,
                (&dark_val as *const u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            );

            let corner_pref = DWMWCP_ROUND;
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                (&corner_pref as *const u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            );

            let border_color = DWMWA_COLOR_NONE;
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_BORDER_COLOR,
                (&border_color as *const u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            );

            let caption_color = if dark {
                CHROME_DARK_COLORREF
            } else {
                CHROME_LIGHT_COLORREF
            };
            let _ = DwmSetWindowAttribute(
                raw_hwnd,
                DWMWA_CAPTION_COLOR,
                (&caption_color as *const u32).cast::<c_void>(),
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

#[tauri::command]
fn sync_window_theme(dark: bool, app: AppHandle) {
    #[cfg(target_os = "windows")]
    {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            apply_windows_borderless_dwm(&window, dark);
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (dark, app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|_app| {
            #[cfg(target_os = "windows")]
            {
                use tauri::Manager;
                if let Some(win) = _app.get_webview_window("main") {
                    apply_windows_borderless_dwm(&win, true);
                }
            }
            Ok(())
        })
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            detect_paths,
            open_workspace,
            get_stats,
            query_entries,
            get_entry_detail,
            update_entry,
            revert_entry,
            toggle_bookmark,
            undo_action,
            redo_action,
            find_tm_matches,
            preview_live,
            fix_entry_legacy_male,
            fix_all_legacy_male,
            add_missing_keys,
            preview_batch_replace,
            apply_batch_replace,
            save_ltc_file,
            export_ltf_file,
            export_json_patch,
            export_csv_file,
            import_translations,
            get_config,
            save_settings,
            set_active_profile,
            set_pool_options,
            save_glossary,
            export_glossary_file,
            import_glossary_file,
            detect_cli_tools,
            get_ai_profiles_status,
            create_ai_profile_dir,
            launch_ai_profile_login,
            install_ai_cli,
            reset_ai_profile_cooldown,
            test_profile_translate,
            ai_translate_entry,
            cancel_batch_translate,
            pause_batch_translate,
            resume_batch_translate,
            run_batch_translate,
            apply_batch_drafts,
            check_qa_text,
            ai_polish_entry,
            cancel_token_repair,
            ai_repair_broken_tokens,
            apply_token_repairs,
            analyze_fm_patch,
            apply_fm_patch,
            scan_consistency,
            unify_consistency_group,
            list_backups,
            diff_backup,
            restore_backup,
            delete_backup,
            save_recovery_snapshot,
            check_recovery_snapshot,
            restore_recovery_snapshot,
            discard_recovery_snapshot,
            get_deploy_info,
            set_game_deploy_dir,
            deploy_to_game,
            open_path_in_explorer,
            preview_auto_fill_tm,
            apply_auto_fill_tm,
            scan_ui_overflow,
            ai_shorten_ui_entry,
            scan_deep_qa,
            sync_window_theme,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
