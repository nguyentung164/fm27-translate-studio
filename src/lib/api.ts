import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  AiProfile,
  AiSettings,
  AiTranslateResultDto,
  AppConfig,
  BackupDiffDto,
  BackupEntryDto,
  BatchActionResultDto,
  CliToolStatus,
  ConsistencyGroupDto,
  DeepQaScanDto,
  DeployInfoDto,
  DeployResultDto,
  DetectedPaths,
  EntryDetailDto,
  FilterKind,
  GlossaryImportResultDto,
  GlossaryTerm,
  PatchAnalysisDto,
  PersistedBatchDraft,
  PolishResultDto,
  ProfileStatusDto,
  QaReport,
  QueryParams,
  QueryResultDto,
  RecoverySummaryDto,
  ReplacePreviewDto,
  RestoreRecoveryResultDto,
  SaveResultDto,
  TmAutoFillPreviewDto,
  TmMatchDto,
  TokenRepairProposalDto,
  TopicKind,
  UiOverflowScanDto,
  UiShortenResultDto,
  UndoRedoResultDto,
  UpdateResultDto,
  WorkspaceStats,
} from "./types";

export const api = {
  detectPaths: () => invoke<DetectedPaths>("detect_paths"),
  openWorkspace: (ltcPath: string, enPath?: string | null) =>
    invoke<WorkspaceStats>("open_workspace", {
      ltcPath,
      enPath: enPath ?? null,
    }),
  getStats: () => invoke<WorkspaceStats>("get_stats"),
  queryEntries: (params: QueryParams) =>
    invoke<QueryResultDto>("query_entries", { params }),
  getEntryDetail: (index: number) =>
    invoke<EntryDetailDto>("get_entry_detail", { index }),
  updateEntry: (index: number, vietnamese: string) =>
    invoke<UpdateResultDto>("update_entry", { index, vietnamese }),
  revertEntry: (index: number) =>
    invoke<UpdateResultDto>("revert_entry", { index }),
  toggleBookmark: (index: number) =>
    invoke<[boolean, WorkspaceStats]>("toggle_bookmark", { index }),
  undo: () => invoke<UndoRedoResultDto>("undo_action"),
  redo: () => invoke<UndoRedoResultDto>("redo_action"),
  findTmMatches: (index: number) =>
    invoke<TmMatchDto[]>("find_tm_matches", { index }),
  previewLive: (text: string) => invoke<string>("preview_live", { text }),
  fixEntryLegacyMale: (index: number) =>
    invoke<UpdateResultDto>("fix_entry_legacy_male", { index }),
  fixAllLegacyMale: () => invoke<BatchActionResultDto>("fix_all_legacy_male"),
  addMissingKeys: () => invoke<BatchActionResultDto>("add_missing_keys"),
  previewBatchReplace: (
    find: string,
    replace: string,
    filter: FilterKind,
    useRegex: boolean,
    caseSensitive: boolean
  ) =>
    invoke<ReplacePreviewDto>("preview_batch_replace", {
      find,
      replace,
      filter,
      useRegex,
      caseSensitive,
    }),
  applyBatchReplace: (
    find: string,
    replace: string,
    filter: FilterKind,
    useRegex: boolean,
    caseSensitive: boolean
  ) =>
    invoke<BatchActionResultDto>("apply_batch_replace", {
      find,
      replace,
      filter,
      useRegex,
      caseSensitive,
    }),
  saveLtc: (targetPath?: string | null) =>
    invoke<SaveResultDto>("save_ltc_file", { targetPath: targetPath ?? null }),
  exportLtf: (path: string) => invoke<number>("export_ltf_file", { path }),
  exportJsonPatch: (path: string) => invoke<number>("export_json_patch", { path }),
  exportCsv: (path: string, filter?: FilterKind, topic?: TopicKind) =>
    invoke<number>("export_csv_file", {
      path,
      filter: filter ?? "all",
      topic: topic ?? "all",
    }),
  importTranslations: (path: string) =>
    invoke<BatchActionResultDto>("import_translations", { path }),
  getConfig: () => invoke<AppConfig>("get_config"),
  saveSettings: (autoBackup: boolean, ai: AiSettings) =>
    invoke<AppConfig>("save_settings", { autoBackup, ai }),
  setActiveProfile: (profileId: string) =>
    invoke<AppConfig>("set_active_profile", { profileId }),
  setPoolOptions: (autoRotate: boolean, roundRobin: boolean) =>
    invoke<AppConfig>("set_pool_options", { autoRotate, roundRobin }),
  saveGlossary: (terms: GlossaryTerm[]) =>
    invoke<GlossaryTerm[]>("save_glossary", { terms }),
  exportGlossaryFile: (path: string) =>
    invoke<number>("export_glossary_file", { path }),
  importGlossaryFile: (path: string, replace = false) =>
    invoke<GlossaryImportResultDto>("import_glossary_file", { path, replace }),
  detectCliTools: () => invoke<CliToolStatus[]>("detect_cli_tools"),
  getAiProfilesStatus: () => invoke<ProfileStatusDto[]>("get_ai_profiles_status"),
  createAiProfileDir: (provider: string, profileId: string) =>
    invoke<string>("create_ai_profile_dir", { provider, profileId }),
  launchAiProfileLogin: (profile: AiProfile) =>
    invoke<string>("launch_ai_profile_login", { profile }),
  installAiCli: (provider: string) =>
    invoke<string>("install_ai_cli", { provider }),
  resetAiProfileCooldown: (profileId: string) =>
    invoke<void>("reset_ai_profile_cooldown", { profileId }),
  testProfileTranslate: (profile: AiProfile, customPrompt: string) =>
    invoke<string>("test_profile_translate", { profile, customPrompt }),
  aiTranslateEntry: (index: number) =>
    invoke<AiTranslateResultDto>("ai_translate_entry", { index }),
  cancelBatchTranslate: () => invoke<void>("cancel_batch_translate"),
  pauseBatchTranslate: () => invoke<void>("pause_batch_translate"),
  resumeBatchTranslate: () => invoke<void>("resume_batch_translate"),
  runBatchTranslate: (
    filter: FilterKind,
    limit: number,
    chunkSize: number,
    concurrency = 1,
    topic: TopicKind = "all",
    autoApply = false
  ) =>
    invoke<BatchActionResultDto>("run_batch_translate", {
      filter,
      limit,
      chunkSize,
      concurrency,
      topic,
      autoApply,
    }),
  applyBatchDrafts: (updates: [number, string][], label?: string) =>
    invoke<BatchActionResultDto>("apply_batch_drafts", {
      updates,
      label: label ?? null,
    }),
  checkQaText: (english: string, vietnamese: string) =>
    invoke<QaReport>("check_qa_text", { english, vietnamese }),
  aiPolishEntry: (index: number) =>
    invoke<PolishResultDto>("ai_polish_entry", { index }),
  aiRepairBrokenTokens: (limit: number) =>
    invoke<TokenRepairProposalDto[]>("ai_repair_broken_tokens", { limit }),
  cancelTokenRepair: () => invoke<void>("cancel_token_repair"),
  applyTokenRepairs: (updates: [number, string][]) =>
    invoke<BatchActionResultDto>("apply_token_repairs", { updates }),
  analyzeFmPatch: (newEnPath: string, communityPath?: string | null) =>
    invoke<PatchAnalysisDto>("analyze_fm_patch", {
      newEnPath,
      communityPath: communityPath ?? null,
    }),
  applyFmPatch: (params: {
    newEnPath: string;
    communityPath: string | null;
    addNewKeys: boolean;
    autoMergeSafe: boolean;
    conflictChoices: [number, string][];
    bookmarkChangedEn: boolean;
  }) => invoke<BatchActionResultDto>("apply_fm_patch", params),
  scanConsistency: (maxGroups = 80) =>
    invoke<ConsistencyGroupDto[]>("scan_consistency", { maxGroups }),
  unifyConsistencyGroup: (
    english: string,
    targetVi: string,
    source: string,
    fromVariants: string[]
  ) =>
    invoke<BatchActionResultDto>("unify_consistency_group", {
      english,
      targetVi,
      source,
      fromVariants,
    }),
  listBackups: () => invoke<BackupEntryDto[]>("list_backups"),
  diffBackup: (backupPath: string) =>
    invoke<BackupDiffDto>("diff_backup", { backupPath }),
  restoreBackup: (backupPath: string) =>
    invoke<BatchActionResultDto>("restore_backup", { backupPath }),
  deleteBackup: (backupPath: string) =>
    invoke<void>("delete_backup", { backupPath }),

  // Session Crash Recovery
  saveRecoverySnapshot: (batchDrafts: PersistedBatchDraft[]) =>
    invoke<string>("save_recovery_snapshot", { batchDrafts }),
  checkRecoverySnapshot: () =>
    invoke<RecoverySummaryDto>("check_recovery_snapshot"),
  restoreRecoverySnapshot: () =>
    invoke<RestoreRecoveryResultDto>("restore_recovery_snapshot"),
  discardRecoverySnapshot: () => invoke<void>("discard_recovery_snapshot"),

  // 1-Click Deploy to FM27 Game
  getDeployInfo: () => invoke<DeployInfoDto>("get_deploy_info"),
  setGameDeployDir: (dir: string | null) =>
    invoke<AppConfig>("set_game_deploy_dir", { dir }),
  deployToGame: (targetDir: string | null, clearCache: boolean) =>
    invoke<DeployResultDto>("deploy_to_game", { targetDir, clearCache }),
  openPathInExplorer: (path: string) =>
    invoke<void>("open_path_in_explorer", { path }),

  // Exact 100% TM Auto-Fill
  previewAutoFillTm: (topic: TopicKind = "all") =>
    invoke<TmAutoFillPreviewDto>("preview_auto_fill_tm", { topic }),
  applyAutoFillTm: (topic: TopicKind = "all") =>
    invoke<BatchActionResultDto>("apply_auto_fill_tm", { topic }),

  // UI Overflow & Deep QA Scanners
  scanUiOverflow: (
    kindFilter = "all",
    riskFilter = "all",
    maxItems = 250
  ) =>
    invoke<UiOverflowScanDto>("scan_ui_overflow", {
      kindFilter,
      riskFilter,
      maxItems,
    }),
  aiShortenUiEntry: (index: number) =>
    invoke<UiShortenResultDto>("ai_shorten_ui_entry", { index }),
  scanDeepQa: (category = "all", maxItems = 250) =>
    invoke<DeepQaScanDto>("scan_deep_qa", { category, maxItems }),
  syncWindowTheme: (dark: boolean) =>
    invoke<void>("sync_window_theme", { dark }),

  // Native File Dialogs
  pickLtcFile: async () => {
    const res = await open({
      title: "Chọn file ngôn ngữ FM27 (.ltc)",
      filters: [{ name: "FM Language Compiled", extensions: ["ltc"] }],
    });
    return typeof res === "string" ? res : null;
  },
  pickEnRefFile: async () => {
    const res = await open({
      title: "Chọn file gốc tiếng Anh (example.zip hoặc .ltf)",
      filters: [{ name: "FM Language Reference", extensions: ["zip", "ltf", "ltf1"] }],
    });
    return typeof res === "string" ? res : null;
  },
  pickSaveLtcPath: async (defaultName?: string) => {
    const res = await save({
      title: "Lưu file ngôn ngữ FM27 (.ltc)",
      defaultPath: defaultName,
      filters: [{ name: "FM Language Compiled", extensions: ["ltc"] }],
    });
    return typeof res === "string" ? res : null;
  },
  pickExportLtfPath: async (defaultName?: string) => {
    const res = await save({
      title: "Xuất file văn bản nguồn (.ltf)",
      defaultPath: defaultName,
      filters: [{ name: "FM Language Text File", extensions: ["ltf"] }],
    });
    return typeof res === "string" ? res : null;
  },
  pickExportJsonPath: async (defaultName?: string) => {
    const res = await save({
      title: "Xuất gói bản sửa JSON (.json)",
      defaultPath: defaultName,
      filters: [{ name: "JSON Patch", extensions: ["json"] }],
    });
    return typeof res === "string" ? res : null;
  },
  pickExportCsvPath: async (defaultName?: string) => {
    const res = await save({
      title: "Xuất bảng dịch Excel / CSV (.csv)",
      defaultPath: defaultName,
      filters: [{ name: "CSV UTF-8 (Excel / Sheets)", extensions: ["csv"] }],
    });
    return typeof res === "string" ? res : null;
  },
  pickImportFile: async () => {
    const res = await open({
      title: "Nhập bản dịch từ CSV, .ltf, .zip hoặc JSON Patch",
      filters: [
        {
          name: "FM Translation / CSV / Patch",
          extensions: ["csv", "json", "ltf", "ltf1", "zip"],
        },
      ],
    });
    return typeof res === "string" ? res : null;
  },
  pickExportGlossaryPath: async (defaultName?: string) => {
    const res = await save({
      title: "Xuất Từ điển FM (.json hoặc .csv)",
      defaultPath: defaultName ?? "fm27_glossary.json",
      filters: [
        { name: "Glossary JSON", extensions: ["json"] },
        { name: "Glossary CSV (Excel)", extensions: ["csv"] },
      ],
    });
    return typeof res === "string" ? res : null;
  },
  pickImportGlossaryPath: async () => {
    const res = await open({
      title: "Nhập Từ điển FM (.json hoặc .csv)",
      filters: [
        { name: "Glossary JSON / CSV", extensions: ["json", "csv"] },
      ],
    });
    return typeof res === "string" ? res : null;
  },
  pickCommunityLtcOrLtf: async () => {
    const res = await open({
      title: "Chọn bản Việt hóa cộng đồng (.ltc, .ltf, .zip, .json)",
      filters: [
        {
          name: "FM Translation / Community",
          extensions: ["ltc", "ltf", "ltf1", "zip", "json"],
        },
      ],
    });
    return typeof res === "string" ? res : null;
  },
  pickDirectory: async (title?: string) => {
    const res = await open({
      directory: true,
      title: title ?? "Chọn thư mục lưu phiên đăng nhập CLI",
    });
    return typeof res === "string" ? res : null;
  },
};
