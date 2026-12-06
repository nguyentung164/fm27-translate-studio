mod backup;
mod consistency;
mod glossary;
mod ltc;
mod ltf;
mod patch_merger;
mod qa;
mod store;
mod translate;

use crate::backup::{
    collect_backup_restore_updates, delete_backup_file, diff_backup_against_entries,
    list_backups_for_ltc, BackupDiffDto, BackupEntryDto,
};
use crate::consistency::{scan_consistency as scan_consistency_groups, ConsistencyGroupDto};
use crate::glossary::GlossaryTerm;
use crate::patch_merger::{analyze_patch, build_patch_apply_plan, PatchAnalysisDto};
use crate::qa::{render_live_preview, upgrade_legacy_male_tags};
use crate::store::{
    detect_fm27_paths, save_app_config, AppConfig, AppState, DetectedPaths, EntryDetailDto,
    QueryParams, QueryResultDto, ReplacePreviewDto, TmMatchDto, WorkspaceStats,
};
use crate::translate::{
    clear_profile_cooldown, create_isolated_profile_dir, detect_subscription_clis,
    get_profiles_status, launch_cli_login_terminal, launch_install_cli_terminal,
    pick_worker_profile_ids, polish_entry_with_pool, repair_broken_tokens_with_pool,
    translate_chunk_for_worker, translate_with_pool_glossary, translate_with_single_profile,
    AiProfile, AiSettings, AiTranslateResultDto, CliToolStatus, PolishResultDto, ProfileStatusDto,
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

fn token_repair_cancel_flag() -> &'static AtomicBool {
    static FLAG: OnceLock<AtomicBool> = OnceLock::new();
    FLAG.get_or_init(|| AtomicBool::new(false))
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
    let stats = ws.stats();
    Ok(SaveResultDto {
        saved_path,
        backup_path,
        stats,
    })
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
    let chunks: VecDeque<Vec<(usize, u32, String, String)>> =
        targets.chunks(eff_chunk).map(|c| c.to_vec()).collect();
    let eff_workers = concurrency.unwrap_or(1).clamp(1, 6).min(chunks.len().max(1));
    let worker_profile_ids = pick_worker_profile_ids(&ai, eff_workers);

    let meta_lookup = Arc::new(meta_lookup);
    let queue: Arc<Mutex<VecDeque<Vec<(usize, u32, String, String)>>>> =
        Arc::new(Mutex::new(chunks));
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
    state: State<'_, AppState>,
) -> BatchActionResultDto {
    let mut ws = write_ws(&state);
    let affected = ws.apply_batch_translations(
        updates,
        "Dịch hàng loạt AI ({count} dòng)".to_string(),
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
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
            import_translations,
            get_config,
            save_settings,
            set_active_profile,
            set_pool_options,
            save_glossary,
            detect_cli_tools,
            get_ai_profiles_status,
            create_ai_profile_dir,
            launch_ai_profile_login,
            install_ai_cli,
            reset_ai_profile_cooldown,
            test_profile_translate,
            ai_translate_entry,
            cancel_batch_translate,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
