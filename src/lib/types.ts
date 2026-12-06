export type StudioPageId =
  | "editor"
  | "batch"
  | "qa"
  | "maintenance"
  | "glossary"
  | "settings";

export type FilterKind =
  | "all"
  | "untranslated"
  | "broken_tokens"
  | "legacy_male"
  | "has_tokens"
  | "modified"
  | "bookmarked";

export type SearchScope = "all" | "vi" | "en" | "key" | "comment";

export type TopicKind =
  | "all"
  | "transfer"
  | "media"
  | "match"
  | "squad"
  | "ui"
  | "club"
  | "other";

export type SortKind =
  | "default"
  | "en_len_asc"
  | "en_len_desc"
  | "key_asc"
  | "key_desc"
  | "vi_len_desc"
  | "ratio_desc";

export interface TopicCountsDto {
  transfer: number;
  media: number;
  match: number;
  squad: number;
  ui: number;
  club: number;
  other: number;
}

export interface UiContextReport {
  kind: "button" | "headline" | "inbox" | "tactics" | "general" | string;
  label: string;
  en_len: number;
  vi_len: number;
  ratio_pct: number;
  overflow_risk: "ok" | "warn" | "high" | string;
  warning: string | null;
}

export interface QaReport {
  has_tokens: boolean;
  untranslated: boolean;
  broken_token: boolean;
  legacy_male_tag: boolean;
  missing_tokens: string[];
  extra_tokens: string[];
  syntax_errors: string[];
}

export interface WorkspaceStats {
  loaded: boolean;
  ltc_path: string;
  en_path: string;
  lang_name: string;
  total: number;
  translated: number;
  untranslated: number;
  broken_tokens: number;
  legacy_male_tags: number;
  has_tokens: number;
  modified: number;
  bookmarked: number;
  missing_from_ltc: number;
  can_undo: boolean;
  can_redo: boolean;
  undo_label: string;
  redo_label: string;
  topic_counts?: TopicCountsDto;
  topic_translated_counts?: TopicCountsDto;
}

export interface EntryRowDto {
  index: number;
  key_id: number;
  english: string;
  vietnamese: string;
  comment: string;
  modified: boolean;
  bookmarked: boolean;
  untranslated: boolean;
  broken_token: boolean;
  legacy_male_tag: boolean;
  has_tokens: boolean;
}

export interface EntryDetailDto {
  index: number;
  key_id: number;
  raw_key: number;
  english: string;
  comment: string;
  original_vi: string;
  vietnamese: string;
  modified: boolean;
  bookmarked: boolean;
  qa: QaReport;
  preview_vi: string;
  preview_en: string;
  ui_context?: UiContextReport;
}

export interface QueryParams {
  filter: FilterKind;
  search: string;
  search_in: SearchScope;
  use_regex: boolean;
  case_sensitive: boolean;
  offset: number;
  limit: number;
  topic?: TopicKind;
  sort_by?: SortKind;
  max_en_len?: number;
}

export interface QueryResultDto {
  total_matched: number;
  rows: EntryRowDto[];
}

export interface TmMatchDto {
  index: number;
  key_id: number;
  english: string;
  vietnamese: string;
  score: number;
}

export interface ReplacePreviewItem {
  index: number;
  key_id: number;
  before: string;
  after: string;
  english: string;
}

export interface ReplacePreviewDto {
  total_matches: number;
  samples: ReplacePreviewItem[];
}

export interface DetectedPaths {
  ltc_path: string | null;
  en_path: string | null;
}

export interface GlossaryTerm {
  en: string;
  vi: string;
  category: string;
  note: string;
}

export type AiProviderId =
  | "google"
  | "sub_codex"
  | "sub_claude"
  | "sub_gemini"
  | "openai"
  | "gemini";

export interface AiProfile {
  id: string;
  name: string;
  provider: AiProviderId;
  api_key: string;
  base_url: string;
  model: string;
  profile_dir: string;
  enabled: boolean;
}

export interface AiSettings {
  provider: AiProviderId;
  api_key: string;
  base_url: string;
  model: string;
  custom_prompt: string;
  profiles: AiProfile[];
  active_profile_id: string;
  auto_rotate: boolean;
  round_robin: boolean;
}

export interface CliToolStatus {
  id: AiProviderId;
  name: string;
  sub_label: string;
  installed: boolean;
  path: string | null;
}

export interface ProfileStatusDto {
  id: string;
  logged_in: boolean;
  cooldown_secs: number;
  used_count: number;
  last_error: string;
}

export interface AiTranslateResultDto {
  translated: string;
  profile_id: string;
  profile_name: string;
  rotated_from: string | null;
}

export interface BatchDraftItemDto {
  index: number;
  key_id: number;
  english: string;
  before_vi: string;
  after_vi: string;
  comment: string;
  qa_passed: boolean;
  missing_tokens: string[];
  extra_tokens: string[];
  syntax_errors: string[];
  profile_name: string;
  worker_id: number;
  error: string | null;
}

export interface BatchProgressEvent {
  done: number;
  total: number;
  succeeded: number;
  failed: number;
  active_profile: string;
  rotated_note: string | null;
  last_key_id: number | null;
  last_vi: string | null;
  last_error: string | null;
  finished: boolean;
  cancelled: boolean;
  worker_id?: number;
  worker_profile?: string;
  worker_state?: string;
  new_items?: BatchDraftItemDto[];
}

export interface AppConfig {
  last_ltc_path: string | null;
  last_en_path: string | null;
  auto_backup: boolean;
  ai: AiSettings;
  glossary: GlossaryTerm[];
  bookmarks: number[];
  game_deploy_dir?: string | null;
}

export interface SaveResultDto {
  saved_path: string;
  backup_path: string | null;
  stats: WorkspaceStats;
}

export interface UpdateResultDto {
  detail: EntryDetailDto;
  stats: WorkspaceStats;
}

export interface UndoRedoResultDto {
  applied: boolean;
  label: string;
  focus_index: number | null;
  stats: WorkspaceStats;
}

export interface BatchActionResultDto {
  affected: number;
  stats: WorkspaceStats;
}

export interface PolishSuggestionDto {
  style: "journalism" | "compact_ui" | "faithful" | string;
  label: string;
  text: string;
  note: string;
}

export interface PolishResultDto {
  suggestions: PolishSuggestionDto[];
  profile_name: string;
}

export interface TokenRepairProposalDto {
  index: number;
  key_id: number;
  english: string;
  before_vi: string;
  after_vi: string;
  qa_passed: boolean;
  missing_before: string[];
  extra_before: string[];
  profile_name: string;
  error: string | null;
}

export interface TokenRepairProgressEvent {
  done: number;
  total: number;
  fixed: number;
  failed: number;
  key_id: number | null;
  profile_name: string;
  finished: boolean;
}

export interface PatchAddedSampleDto {
  key_id: number;
  english: string;
  comment: string;
}

export interface PatchChangedEnSampleDto {
  key_id: number;
  index: number;
  old_en: string;
  new_en: string;
  current_vi: string;
}

export interface PatchConflictDto {
  key_id: number;
  index: number;
  english: string;
  local_vi: string;
  community_vi: string;
}

export interface PatchAnalysisDto {
  new_en_path: string;
  community_path: string | null;
  new_en_total: number;
  added_count: number;
  changed_en_count: number;
  safe_community_count: number;
  conflict_count: number;
  added_samples: PatchAddedSampleDto[];
  changed_en_samples: PatchChangedEnSampleDto[];
  conflicts: PatchConflictDto[];
}

export interface ConsistencyVariantDto {
  text: string;
  count: number;
  sample_indices: number[];
  sample_key_ids: number[];
}

export interface ConsistencyGroupDto {
  id: string;
  english: string;
  source: "glossary" | "repeated_phrase" | string;
  recommended_vi: string;
  total_entries: number;
  variants: ConsistencyVariantDto[];
}

export interface BackupEntryDto {
  file_name: string;
  path: string;
  size_bytes: number;
  modified_ts: number;
  modified_label: string;
}

export interface BackupDiffSampleDto {
  key_id: number;
  index: number;
  english: string;
  backup_vi: string;
  current_vi: string;
}

export interface BackupDiffDto {
  backup_path: string;
  total_backup_entries: number;
  changed_count: number;
  added_in_current: number;
  missing_in_current: number;
  samples: BackupDiffSampleDto[];
}

export interface PersistedBatchDraft {
  index: number;
  key_id: number;
  english: string;
  before_vi: string;
  ai_vi: string;
  current_vi: string;
  comment: string;
  qa_passed: boolean;
  missing_tokens: string[];
  extra_tokens: string[];
  syntax_errors: string[];
  profile_name: string;
  worker_id: number;
  error: string | null;
  selected: boolean;
  applied: boolean;
  applied_text: string | null;
}

export interface RecoverySummaryDto {
  exists: boolean;
  saved_at: string;
  edit_count: number;
  batch_draft_count: number;
}

export interface RestoreRecoveryResultDto {
  restored_edits: number;
  batch_drafts: PersistedBatchDraft[];
  stats: WorkspaceStats;
}

export interface DeployInfoDto {
  configured_dir: string | null;
  detected_dir: string | null;
  cache_dir: string | null;
  cache_exists: boolean;
  ltc_filename: string;
  same_as_workspace: boolean;
}

export interface DeployResultDto {
  deployed_path: string;
  backup_path: string | null;
  same_as_workspace: boolean;
  cache_files_removed: number;
  stats: WorkspaceStats;
}

export interface TmAutoFillSampleDto {
  index: number;
  key_id: number;
  english: string;
  suggested_vi: string;
  source_key_id: number;
  frequency: number;
}

export interface TmAutoFillPreviewDto {
  total_fillable: number;
  samples: TmAutoFillSampleDto[];
}

export interface UiOverflowItemDto {
  index: number;
  key_id: number;
  english: string;
  vietnamese: string;
  comment: string;
  kind: string;
  label: string;
  en_len: number;
  vi_len: number;
  ratio_pct: number;
  overflow_risk: "high" | "warn" | string;
  warning: string;
}

export interface UiOverflowScanDto {
  total_high: number;
  total_warn: number;
  items: UiOverflowItemDto[];
}

export interface UiShortenResultDto {
  shortened_vi: string;
  profile_name: string;
  qa_passed: boolean;
  en_len: number;
  vi_len: number;
  ratio_pct: number;
  overflow_risk: string;
}

export interface DeepQaItemDto {
  index: number;
  key_id: number;
  category: "format_tags" | "mixed_en" | "glossary" | string;
  severity: "error" | "warn" | string;
  english: string;
  vietnamese: string;
  comment: string;
  detail: string;
  expected_hint: string;
}

export interface DeepQaScanDto {
  total_format_tags: number;
  total_mixed_en: number;
  total_glossary: number;
  items: DeepQaItemDto[];
}

export interface GlossaryImportResultDto {
  terms: GlossaryTerm[];
  added: number;
  updated: number;
  total: number;
}
