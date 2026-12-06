mod glossary;
mod ltc;
mod ltf;
mod qa;
mod store;
mod translate;

use crate::glossary::GlossaryTerm;
use crate::qa::{render_live_preview, upgrade_legacy_male_tags};
use crate::store::{
    detect_fm27_paths, save_app_config, AppConfig, AppState, DetectedPaths, EntryDetailDto,
    QueryParams, QueryResultDto, ReplacePreviewDto, TmMatchDto, WorkspaceStats,
};
use crate::translate::{
    clear_profile_cooldown, create_isolated_profile_dir, detect_subscription_clis,
    get_profiles_status, launch_cli_login_terminal, launch_install_cli_terminal,
    translate_chunk_with_pool, translate_with_pool, translate_with_single_profile, AiProfile,
    AiSettings, AiTranslateResultDto, CliToolStatus, ProfileStatusDto,
};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, State};

fn batch_cancel_flag() -> &'static AtomicBool {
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
}

#[tauri::command]
fn detect_paths(state: State<'_, AppState>) -> DetectedPaths {
    let ws = state.0.read().unwrap();
    detect_fm27_paths(&ws.config)
}

#[tauri::command]
fn open_workspace(
    ltc_path: String,
    en_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<WorkspaceStats, String> {
    let mut ws = state.0.write().unwrap();
    ws.load_workspace(&ltc_path, en_path.as_deref())
}

#[tauri::command]
fn get_stats(state: State<'_, AppState>) -> WorkspaceStats {
    let ws = state.0.read().unwrap();
    ws.stats()
}

#[tauri::command]
fn query_entries(
    params: QueryParams,
    state: State<'_, AppState>,
) -> Result<QueryResultDto, String> {
    let ws = state.0.read().unwrap();
    ws.query(&params)
}

#[tauri::command]
fn get_entry_detail(
    index: usize,
    state: State<'_, AppState>,
) -> Result<EntryDetailDto, String> {
    let ws = state.0.read().unwrap();
    ws.detail(index)
}

#[tauri::command]
fn update_entry(
    index: usize,
    vietnamese: String,
    state: State<'_, AppState>,
) -> Result<UpdateResultDto, String> {
    let mut ws = state.0.write().unwrap();
    let detail = ws.update_entry(index, vietnamese)?;
    let stats = ws.stats();
    Ok(UpdateResultDto { detail, stats })
}

#[tauri::command]
fn revert_entry(
    index: usize,
    state: State<'_, AppState>,
) -> Result<UpdateResultDto, String> {
    let mut ws = state.0.write().unwrap();
    let detail = ws.revert_entry(index)?;
    let stats = ws.stats();
    Ok(UpdateResultDto { detail, stats })
}

#[tauri::command]
fn toggle_bookmark(
    index: usize,
    state: State<'_, AppState>,
) -> Result<(bool, WorkspaceStats), String> {
    let mut ws = state.0.write().unwrap();
    let b = ws.toggle_bookmark(index)?;
    let stats = ws.stats();
    Ok((b, stats))
}

#[tauri::command]
fn undo_action(state: State<'_, AppState>) -> UndoRedoResultDto {
    let mut ws = state.0.write().unwrap();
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
    let mut ws = state.0.write().unwrap();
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
    let ws = state.0.read().unwrap();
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
    let mut ws = state.0.write().unwrap();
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
    let mut ws = state.0.write().unwrap();
    let affected = ws.fix_all_legacy_male_tags();
    let stats = ws.stats();
    BatchActionResultDto { affected, stats }
}

#[tauri::command]
fn add_missing_keys(state: State<'_, AppState>) -> BatchActionResultDto {
    let mut ws = state.0.write().unwrap();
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
    let ws = state.0.read().unwrap();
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
    let mut ws = state.0.write().unwrap();
    let affected = ws.apply_replace(&find, &replace, &filter, use_regex, case_sensitive)?;
    let stats = ws.stats();
    Ok(BatchActionResultDto { affected, stats })
}

#[tauri::command]
fn save_ltc_file(
    target_path: Option<String>,
    state: State<'_, AppState>,
) -> Result<SaveResultDto, String> {
    let mut ws = state.0.write().unwrap();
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
    let ws = state.0.read().unwrap();
    ws.export_ltf(&path)
}

#[tauri::command]
fn export_json_patch(path: String, state: State<'_, AppState>) -> Result<usize, String> {
    let ws = state.0.read().unwrap();
    ws.export_json_patch(&path)
}

#[tauri::command]
fn import_translations(
    path: String,
    state: State<'_, AppState>,
) -> Result<BatchActionResultDto, String> {
    let mut ws = state.0.write().unwrap();
    let affected = ws.import_patch_or_ltf(&path)?;
    let stats = ws.stats();
    Ok(BatchActionResultDto { affected, stats })
}

#[tauri::command]
fn get_config(state: State<'_, AppState>) -> AppConfig {
    let ws = state.0.read().unwrap();
    ws.config.clone()
}

#[tauri::command]
fn save_settings(
    auto_backup: bool,
    mut ai: AiSettings,
    state: State<'_, AppState>,
) -> Result<AppConfig, String> {
    ai.ensure_default_profiles();
    let mut ws = state.0.write().unwrap();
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
    let mut ws = state.0.write().unwrap();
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
    let mut ws = state.0.write().unwrap();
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
    let mut ws = state.0.write().unwrap();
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
    let ws = state.0.read().unwrap();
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
    let (english, context, ai) = {
        let ws = state.0.read().unwrap();
        let e = ws
            .entries
            .get(index)
            .ok_or_else(|| format!("Không tìm thấy dòng #{index}."))?;
        let src = if !e.english.trim().is_empty() {
            e.english.clone()
        } else {
            e.vietnamese.clone()
        };
        (src, e.comment.clone(), ws.config.ai.clone())
    };
    translate_with_pool(&english, &context, &ai).await
}

#[tauri::command]
fn cancel_batch_translate() {
    batch_cancel_flag().store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn run_batch_translate(
    app: AppHandle,
    filter: String,
    limit: usize,
    chunk_size: usize,
    state: State<'_, AppState>,
) -> Result<BatchActionResultDto, String> {
    batch_cancel_flag().store(false, Ordering::SeqCst);

    let (targets, ai) = {
        let ws = state.0.read().unwrap();
        (ws.collect_batch_targets(&filter, limit), ws.config.ai.clone())
    };

    let total = targets.len();
    if total == 0 {
        let stats = state.0.read().unwrap().stats();
        return Ok(BatchActionResultDto { affected: 0, stats });
    }

    let eff_chunk = chunk_size.clamp(1, 15);
    let mut done = 0usize;
    let mut succeeded = 0usize;
    let mut failed = 0usize;
    let mut collected_updates: Vec<(usize, String)> = Vec::with_capacity(total);
    let mut cancelled = false;

    let key_lookup: std::collections::HashMap<usize, u32> =
        targets.iter().map(|(idx, kid, _, _)| (*idx, *kid)).collect();

    for chunk in targets.chunks(eff_chunk) {
        if batch_cancel_flag().load(Ordering::SeqCst) {
            cancelled = true;
            break;
        }

        let payload: Vec<(usize, String, String)> = chunk
            .iter()
            .map(|(idx, _, src, ctx)| (*idx, src.clone(), ctx.clone()))
            .collect();

        match translate_chunk_with_pool(&payload, &ai).await {
            Ok((translated_pairs, _pid, pname, rotated_from)) => {
                let mut last_kid = None;
                let mut last_vi = None;
                for (idx, vi) in translated_pairs {
                    last_kid = key_lookup.get(&idx).copied();
                    last_vi = Some(vi.clone());
                    collected_updates.push((idx, vi));
                    succeeded += 1;
                }
                done += chunk.len();
                let _ = app.emit(
                    "batch-translate-progress",
                    BatchProgressEvent {
                        done,
                        total,
                        succeeded,
                        failed,
                        active_profile: pname,
                        rotated_note: rotated_from.map(|from| format!("Tự chuyển từ {from}")),
                        last_key_id: last_kid,
                        last_vi,
                        last_error: None,
                        finished: false,
                        cancelled: false,
                    },
                );
            }
            Err(err) => {
                failed += chunk.len();
                done += chunk.len();
                let _ = app.emit(
                    "batch-translate-progress",
                    BatchProgressEvent {
                        done,
                        total,
                        succeeded,
                        failed,
                        active_profile: String::new(),
                        rotated_note: None,
                        last_key_id: chunk.first().map(|c| c.1),
                        last_vi: None,
                        last_error: Some(err),
                        finished: false,
                        cancelled: false,
                    },
                );
            }
        }
    }

    let (affected, stats) = {
        let mut ws = state.0.write().unwrap();
        let aff = ws.apply_batch_translations(
            collected_updates,
            format!("Dịch hàng loạt AI ({succeeded} dòng)"),
        );
        let st = ws.stats();
        (aff, st)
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
        },
    );

    Ok(BatchActionResultDto { affected, stats })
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
