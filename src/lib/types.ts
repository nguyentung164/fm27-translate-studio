export type FilterKind =
  | "all"
  | "untranslated"
  | "broken_tokens"
  | "legacy_male"
  | "has_tokens"
  | "modified"
  | "bookmarked";

export type SearchScope = "all" | "vi" | "en" | "key" | "comment";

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
}

export interface QueryParams {
  filter: FilterKind;
  search: string;
  search_in: SearchScope;
  use_regex: boolean;
  case_sensitive: boolean;
  offset: number;
  limit: number;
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
}

export interface AppConfig {
  last_ltc_path: string | null;
  last_en_path: string | null;
  auto_backup: boolean;
  ai: AiSettings;
  glossary: GlossaryTerm[];
  bookmarks: number[];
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
