use crate::glossary::GlossaryTerm;
use crate::qa::analyze_entry;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Mutex, OnceLock};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(target_os = "windows")]
const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;

fn encode_powershell_utf16le_base64(script: &str) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut bytes = Vec::with_capacity(script.len() * 2);
    for u in script.encode_utf16() {
        bytes.extend_from_slice(&u.to_le_bytes());
    }
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(target_os = "windows")]
fn spawn_visible_powershell(script: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let encoded = encode_powershell_utf16le_base64(script);
    std::process::Command::new("powershell.exe")
        .args(["-NoExit", "-EncodedCommand", &encoded])
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map_err(|e| format!("Không mở được cửa sổ PowerShell: {e}"))?;
    Ok(())
}

fn default_true() -> bool {
    true
}
fn default_provider() -> String {
    "google".into()
}
fn default_openai_url() -> String {
    "https://api.openai.com/v1".into()
}
fn default_prompt() -> String {
    "Dịch tự nhiên, súc tích theo thuật ngữ bóng đá Việt Nam chuẩn Football Manager 27. Tuyệt đối giữ nguyên mọi thẻ __FMTOK0__, __FMTOK1__... Chỉ trả về đúng bản dịch tiếng Việt, không thêm giải thích hay dấu ngoặc kép.".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiProfile {
    pub id: String,
    pub name: String,
    /// "sub_gemini" | "gemini" | "sub_codex" | "sub_claude" | "openai" | "google"
    pub provider: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    /// Isolated config home dir (GEMINI_CLI_HOME / CODEX_HOME / CLAUDE_CONFIG_DIR)
    #[serde(default)]
    pub profile_dir: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiSettings {
    #[serde(default = "default_provider")]
    pub provider: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default = "default_openai_url")]
    pub base_url: String,
    #[serde(default)]
    pub model: String,
    #[serde(default = "default_prompt")]
    pub custom_prompt: String,
    #[serde(default)]
    pub profiles: Vec<AiProfile>,
    #[serde(default)]
    pub active_profile_id: String,
    #[serde(default = "default_true")]
    pub auto_rotate: bool,
    #[serde(default)]
    pub round_robin: bool,
}

impl Default for AiSettings {
    fn default() -> Self {
        let mut s = Self {
            provider: default_provider(),
            api_key: String::new(),
            base_url: default_openai_url(),
            model: "gemini-2.5-flash".into(),
            custom_prompt: default_prompt(),
            profiles: Vec::new(),
            active_profile_id: String::new(),
            auto_rotate: true,
            round_robin: false,
        };
        s.ensure_default_profiles();
        s
    }
}

impl AiSettings {
    pub fn ensure_default_profiles(&mut self) {
        if self.profiles.is_empty() {
            // Migrate legacy single-provider settings into first profile if configured
            if self.provider != "google" {
                let id = "prof_primary".to_string();
                let name = match self.provider.as_str() {
                    "sub_codex" => "ChatGPT Sub (Codex)",
                    "sub_claude" => "Claude Sub (CLI)",
                    "sub_gemini" => "Gemini Acc 1 (CLI)",
                    "gemini" => "Gemini API #1",
                    "openai" => "OpenAI / Custom API",
                    _ => "AI Profile #1",
                }
                .to_string();
                self.profiles.push(AiProfile {
                    id: id.clone(),
                    name,
                    provider: self.provider.clone(),
                    api_key: self.api_key.clone(),
                    base_url: self.base_url.clone(),
                    model: self.model.clone(),
                    profile_dir: String::new(),
                    enabled: true,
                });
                self.active_profile_id = id;
            } else {
                // Seed clean defaults: Google Translate Free + auto-detected Codex if installed
                self.profiles.push(AiProfile {
                    id: "prof_google_free".into(),
                    name: "Google Translate (Miễn phí)".into(),
                    provider: "google".into(),
                    api_key: String::new(),
                    base_url: String::new(),
                    model: String::new(),
                    profile_dir: String::new(),
                    enabled: true,
                });
                if find_in_path(&["codex.cmd", "codex.exe", "codex"]).is_some() {
                    self.profiles.push(AiProfile {
                        id: "prof_codex_default".into(),
                        name: "ChatGPT Plus (Codex mặc định)".into(),
                        provider: "sub_codex".into(),
                        api_key: String::new(),
                        base_url: String::new(),
                        model: String::new(),
                        profile_dir: String::new(),
                        enabled: true,
                    });
                }
                self.active_profile_id = "prof_google_free".into();
            }
        }
        if self.active_profile_id.is_empty()
            || !self.profiles.iter().any(|p| p.id == self.active_profile_id)
        {
            if let Some(first) = self.profiles.first() {
                self.active_profile_id = first.id.clone();
            }
        }
    }

    pub fn active_profile(&self) -> Option<&AiProfile> {
        self.profiles
            .iter()
            .find(|p| p.id == self.active_profile_id)
            .or_else(|| self.profiles.first())
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct CliToolStatus {
    pub id: String,
    pub name: String,
    pub sub_label: String,
    pub installed: bool,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Default)]
struct ProfileRuntime {
    cooldown_until_ms: i64,
    used_count: u32,
    last_error: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileStatusDto {
    pub id: String,
    pub logged_in: bool,
    pub cooldown_secs: u64,
    pub used_count: u32,
    pub last_error: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AiTranslateResultDto {
    pub translated: String,
    pub profile_id: String,
    pub profile_name: String,
    pub rotated_from: Option<String>,
}

struct PoolRuntimeState {
    by_id: HashMap<String, ProfileRuntime>,
    rr_cursor: usize,
}

fn pool_runtime() -> &'static Mutex<PoolRuntimeState> {
    static STATE: OnceLock<Mutex<PoolRuntimeState>> = OnceLock::new();
    STATE.get_or_init(|| {
        Mutex::new(PoolRuntimeState {
            by_id: HashMap::new(),
            rr_cursor: 0,
        })
    })
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

pub fn profiles_base_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("FM27VietHoaStudio").join("profiles")
}

pub fn create_isolated_profile_dir(provider: &str, profile_id: &str) -> Result<String, String> {
    let dir = profiles_base_dir().join(provider).join(profile_id);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Không tạo được thư mục hồ sơ: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

pub fn check_profile_logged_in(profile: &AiProfile) -> bool {
    match profile.provider.as_str() {
        "google" => true,
        "gemini" | "openai" => !profile.api_key.trim().is_empty(),
        "sub_gemini" => {
            if find_in_path(&["gemini.cmd", "gemini.exe", "gemini"]).is_none() {
                return false;
            }
            let home = if !profile.profile_dir.trim().is_empty() {
                PathBuf::from(profile.profile_dir.trim())
            } else {
                dirs::home_dir().unwrap_or_default()
            };
            let gdir = home.join(".gemini");
            gdir.join("oauth_creds.json").exists()
                || gdir.join("google_accounts.json").exists()
                || home.join("oauth_creds.json").exists()
                || has_any_file(&gdir)
        }
        "sub_codex" => {
            if find_in_path(&["codex.cmd", "codex.exe", "codex"]).is_none() {
                return false;
            }
            let home = if !profile.profile_dir.trim().is_empty() {
                PathBuf::from(profile.profile_dir.trim())
            } else {
                dirs::home_dir().unwrap_or_default().join(".codex")
            };
            home.join("auth.json").exists() || home.join("config.toml").exists()
        }
        "sub_claude" => {
            if find_in_path(&["claude.cmd", "claude.exe", "claude"]).is_none() {
                return false;
            }
            if profile.profile_dir.trim().is_empty() {
                let h = dirs::home_dir().unwrap_or_default();
                h.join(".claude").exists() || h.join(".claude.json").exists()
            } else {
                has_any_file(Path::new(profile.profile_dir.trim()))
            }
        }
        _ => false,
    }
}

fn has_any_file(dir: &Path) -> bool {
    if !dir.exists() {
        return false;
    }
    if let Ok(rd) = std::fs::read_dir(dir) {
        for ent in rd.flatten() {
            if ent.path().is_file() {
                return true;
            }
        }
    }
    false
}

pub fn get_profiles_status(settings: &AiSettings) -> Vec<ProfileStatusDto> {
    let now = now_ms();
    let rt = pool_runtime().lock().unwrap();
    settings
        .profiles
        .iter()
        .map(|p| {
            let st = rt.by_id.get(&p.id);
            let cd_ms = st.map(|s| (s.cooldown_until_ms - now).max(0)).unwrap_or(0);
            ProfileStatusDto {
                id: p.id.clone(),
                logged_in: check_profile_logged_in(p),
                cooldown_secs: (cd_ms as u64).div_ceil(1000),
                used_count: st.map(|s| s.used_count).unwrap_or(0),
                last_error: st.map(|s| s.last_error.clone()).unwrap_or_default(),
            }
        })
        .collect()
}

pub fn clear_profile_cooldown(profile_id: &str) {
    let mut rt = pool_runtime().lock().unwrap();
    if let Some(s) = rt.by_id.get_mut(profile_id) {
        s.cooldown_until_ms = 0;
        s.last_error.clear();
    }
}

/// Opens an interactive PowerShell terminal so the user can sign into their official CLI account in its isolated profile_dir
pub fn launch_cli_login_terminal(profile: &AiProfile) -> Result<String, String> {
    let dir = if !profile.profile_dir.trim().is_empty() {
        let p = PathBuf::from(profile.profile_dir.trim());
        let _ = std::fs::create_dir_all(&p);
        Some(p)
    } else {
        None
    };

    let (env_var, cli_cmd, title) = match profile.provider.as_str() {
        "sub_gemini" => ("GEMINI_CLI_HOME", "gemini", format!("Đăng nhập Gemini CLI — {}", profile.name)),
        "sub_codex" => ("CODEX_HOME", "codex login", format!("Đăng nhập Codex CLI — {}", profile.name)),
        "sub_claude" => ("CLAUDE_CONFIG_DIR", "claude", format!("Đăng nhập Claude CLI — {}", profile.name)),
        _ => return Err("Hồ sơ này không cần đăng nhập CLI.".into()),
    };

    #[cfg(target_os = "windows")]
    {
        let mut script = format!("$Host.UI.RawUI.WindowTitle = '{}'; ", title.replace('\'', "''"));
        if let Some(ref d) = dir {
            let escaped = d.to_string_lossy().replace('\'', "''");
            script.push_str(&format!("$env:{env_var} = '{escaped}'; "));
            script.push_str(&format!(
                "Write-Host '=== Ho so: {} ===' -ForegroundColor Green; Write-Host '{env_var} = {escaped}' -ForegroundColor Cyan; Write-Host 'Dang nhap xong hay dong cua so nay va bam Kiem tra ket noi trong app.' -ForegroundColor Yellow; Write-Host ''; ",
                profile.name.replace('\'', "''")
            ));
        }
        script.push_str(cli_cmd);

        spawn_visible_powershell(&script)?;
        Ok(format!("Đã mở cửa sổ đăng nhập cho '{}'. Đăng nhập xong hãy đóng cửa sổ đó và bấm Kiểm tra kết nối.", profile.name))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (env_var, cli_cmd, title, dir);
        Err("Chức năng mở cửa sổ đăng nhập hiện chỉ hỗ trợ Windows.".into())
    }
}

/// Opens a visible terminal to install `@google/gemini-cli` via npm
pub fn launch_install_cli_terminal(provider: &str) -> Result<String, String> {
    let (pkg, label) = match provider {
        "sub_gemini" => ("@google/gemini-cli", "Google Gemini CLI"),
        "sub_claude" => ("@anthropic-ai/claude-code", "Claude Code CLI"),
        "sub_codex" => ("@openai/codex", "OpenAI Codex CLI"),
        _ => return Err("Nhà cung cấp không hỗ trợ cài CLI.".into()),
    };
    #[cfg(target_os = "windows")]
    {
        let script = format!(
            "$Host.UI.RawUI.WindowTitle = 'Cai dat {label}'; Write-Host 'Dang cai dat {pkg}...' -ForegroundColor Cyan; npm install -g {pkg}; Write-Host ''; Write-Host 'Cai dat hoan tat! Hay bam Quet lai trong FM27 Viet Hoa Studio.' -ForegroundColor Green"
        );
        spawn_visible_powershell(&script)?;
        Ok(format!("Đã mở cửa sổ cài đặt {label} (`npm install -g {pkg}`)."))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (pkg, label);
        Err("Chỉ hỗ trợ trên Windows.".into())
    }
}

pub fn find_in_path(names: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in names {
            let cand = dir.join(name);
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

pub fn detect_subscription_clis() -> Vec<CliToolStatus> {
    let gemini = find_in_path(&["gemini.cmd", "gemini.exe", "gemini"]);
    let codex = find_in_path(&["codex.cmd", "codex.exe", "codex"]);
    let claude = find_in_path(&["claude.cmd", "claude.exe", "claude"]);

    vec![
        CliToolStatus {
            id: "sub_gemini".into(),
            name: "Google Gemini CLI".into(),
            sub_label: "Hỗ trợ tách nhiều tài khoản Google (GEMINI_CLI_HOME)".into(),
            installed: gemini.is_some(),
            path: gemini.map(|p| p.to_string_lossy().to_string()),
        },
        CliToolStatus {
            id: "sub_codex".into(),
            name: "ChatGPT Plus / Pro (Codex CLI)".into(),
            sub_label: "Hỗ trợ tách nhiều tài khoản OpenAI (CODEX_HOME)".into(),
            installed: codex.is_some(),
            path: codex.map(|p| p.to_string_lossy().to_string()),
        },
        CliToolStatus {
            id: "sub_claude".into(),
            name: "Claude Pro / Max (Claude CLI)".into(),
            sub_label: "Hỗ trợ tách nhiều tài khoản Claude (CLAUDE_CONFIG_DIR)".into(),
            installed: claude.is_some(),
            path: claude.map(|p| p.to_string_lossy().to_string()),
        },
    ]
}

fn shield_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"\[%[^\]]+\]|\{[a-zA-Z0-9_#-]+\}|<[^>]+>").unwrap())
}

pub fn shield_tokens(text: &str) -> (String, Vec<String>) {
    let mut tokens = Vec::new();
    let shielded = shield_re().replace_all(text, |caps: &regex::Captures| {
        let idx = tokens.len();
        tokens.push(caps.get(0).unwrap().as_str().to_string());
        format!("__FMTOK{idx}__")
    });
    (shielded.into_owned(), tokens)
}

fn restore_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)__?\s*FMTOK\s*(\d+)\s*__?").unwrap())
}

pub fn restore_tokens(text: &str, tokens: &[String]) -> String {
    if tokens.is_empty() {
        return text.to_string();
    }
    restore_re()
        .replace_all(text, |caps: &regex::Captures| {
            if let Ok(idx) = caps[1].parse::<usize>() {
                if let Some(orig) = tokens.get(idx) {
                    return orig.clone();
                }
            }
            caps[0].to_string()
        })
        .into_owned()
}

fn is_rate_limit_error(err: &str) -> bool {
    let low = err.to_ascii_lowercase();
    low.contains("429")
        || low.contains("rate limit")
        || low.contains("ratelimit")
        || low.contains("quota")
        || low.contains("resource_exhausted")
        || low.contains("too many requests")
        || low.contains("limit exceeded")
        || low.contains("capacity")
}

/// Builds candidate profiles in priority order (respecting active_profile_id, auto_rotate, round_robin, and cooldowns)
fn select_candidates(settings: &AiSettings) -> Vec<AiProfile> {
    let enabled: Vec<AiProfile> = settings
        .profiles
        .iter()
        .filter(|p| p.enabled)
        .cloned()
        .collect();

    if enabled.is_empty() {
        if let Some(active) = settings.active_profile() {
            return vec![active.clone()];
        }
        return vec![AiProfile {
            id: "fallback_google".into(),
            name: "Google Translate".into(),
            provider: "google".into(),
            api_key: String::new(),
            base_url: String::new(),
            model: String::new(),
            profile_dir: String::new(),
            enabled: true,
        }];
    }

    // Determine starting index
    let start_idx = if settings.round_robin {
        let mut rt = pool_runtime().lock().unwrap();
        let idx = rt.rr_cursor % enabled.len();
        rt.rr_cursor = rt.rr_cursor.wrapping_add(1);
        idx
    } else {
        enabled
            .iter()
            .position(|p| p.id == settings.active_profile_id)
            .unwrap_or(0)
    };

    if !settings.auto_rotate {
        return vec![enabled[start_idx].clone()];
    }

    let mut ordered = Vec::with_capacity(enabled.len());
    for i in 0..enabled.len() {
        ordered.push(enabled[(start_idx + i) % enabled.len()].clone());
    }

    // Partition ready profiles ahead of profiles currently on cooldown
    let now = now_ms();
    let rt = pool_runtime().lock().unwrap();
    let mut ready = Vec::new();
    let mut cooling = Vec::new();
    for p in ordered {
        let cd = rt
            .by_id
            .get(&p.id)
            .map(|s| s.cooldown_until_ms)
            .unwrap_or(0);
        if cd <= now {
            ready.push(p);
        } else {
            cooling.push((cd, p));
        }
    }
    cooling.sort_by_key(|x| x.0);
    ready.extend(cooling.into_iter().map(|x| x.1));
    ready
}

pub async fn translate_with_pool(
    english: &str,
    context: &str,
    settings: &AiSettings,
) -> Result<AiTranslateResultDto, String> {
    if english.trim().is_empty() {
        return Ok(AiTranslateResultDto {
            translated: String::new(),
            profile_id: settings.active_profile_id.clone(),
            profile_name: String::new(),
            rotated_from: None,
        });
    }

    let candidates = select_candidates(settings);
    let first_name = candidates
        .first()
        .map(|p| p.name.clone())
        .unwrap_or_default();
    let mut last_err = String::from("Không có hồ sơ AI nào khả dụng.");

    for (attempt, profile) in candidates.iter().enumerate() {
        match translate_with_single_profile(english, context, profile, &settings.custom_prompt).await
        {
            Ok(translated) => {
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.used_count += 1;
                    entry.cooldown_until_ms = 0;
                    entry.last_error.clear();
                }
                return Ok(AiTranslateResultDto {
                    translated,
                    profile_id: profile.id.clone(),
                    profile_name: profile.name.clone(),
                    rotated_from: if attempt > 0 {
                        Some(first_name)
                    } else {
                        None
                    },
                });
            }
            Err(err) => {
                let cd_ms = if is_rate_limit_error(&err) {
                    65_000
                } else {
                    15_000
                };
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.cooldown_until_ms = now_ms() + cd_ms;
                    entry.last_error = err.clone();
                }
                last_err = format!("[{}] {}", profile.name, err);
            }
        }
    }

    Err(last_err)
}

/// Smart chunked translation for batch mode: sends multiple strings in 1 LLM call (10x faster & saves quota!)
/// Automatically falls back to individual translation if a provider doesn't return clean JSON.
pub async fn translate_chunk_with_pool(
    items: &[(usize, String, String)], // (index, english, context)
    settings: &AiSettings,
) -> Result<(Vec<(usize, String)>, String, String, Option<String>), String> {
    if items.is_empty() {
        return Ok((Vec::new(), String::new(), String::new(), None));
    }

    let candidates = select_candidates(settings);
    let first_name = candidates
        .first()
        .map(|p| p.name.clone())
        .unwrap_or_default();

    // Single item uses direct single-entry path cleanly
    if items.len() == 1 {
        let (idx, en, ctx) = &items[0];
        let res = translate_with_pool(en, ctx, settings).await?;
        return Ok((
            vec![(*idx, res.translated)],
            res.profile_id,
            res.profile_name,
            res.rotated_from,
        ));
    }

    // Shield every item's FM tokens independently
    let mut shielded_items = Vec::with_capacity(items.len());
    let mut token_maps = Vec::with_capacity(items.len());
    for (idx, en, ctx) in items {
        let (sh, toks) = shield_tokens(en);
        shielded_items.push(json!({
            "id": idx,
            "en": sh,
            "ctx": ctx,
        }));
        token_maps.push((*idx, toks));
    }

    let batch_prompt = format!(
        "{}\n\nDịch danh sách các chuỗi Football Manager 27 sau sang tiếng Việt.\nQUY TẮC BẮT BUỘC:\n1. Giữ nguyên tuyệt đối mọi thẻ __FMTOK0__, __FMTOK1__...\n2. Trả về DUY NHẤT một mảng JSON hợp lệ có dạng: [{{\"id\": <số>, \"vi\": \"<bản dịch>\"}}], KHÔNG kèm markdown ```json hay lời giải thích.\n\nDanh sách đầu vào:\n{}",
        settings.custom_prompt,
        serde_json::to_string_pretty(&shielded_items).unwrap_or_default()
    );

    let mut last_err = String::from("Không có hồ sơ AI khả dụng.");
    for (attempt, profile) in candidates.iter().enumerate() {
        if profile.provider == "google" {
            // Fall back to line-by-line Google Free with full failover safety
            let mut results = Vec::with_capacity(items.len());
            let mut ok = true;
            for (idx, en, ctx) in items {
                match translate_with_single_profile(en, ctx, profile, &settings.custom_prompt).await
                {
                    Ok(tr) => results.push((*idx, tr)),
                    Err(err) => {
                        let cd_ms = if is_rate_limit_error(&err) { 65_000 } else { 15_000 };
                        let mut rt = pool_runtime().lock().unwrap();
                        let entry = rt.by_id.entry(profile.id.clone()).or_default();
                        entry.cooldown_until_ms = now_ms() + cd_ms;
                        entry.last_error = err.clone();
                        last_err = format!("[{}] {}", profile.name, err);
                        ok = false;
                        break;
                    }
                }
            }
            if ok {
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.used_count += items.len() as u32;
                    entry.cooldown_until_ms = 0;
                    entry.last_error.clear();
                }
                return Ok((
                    results,
                    profile.id.clone(),
                    profile.name.clone(),
                    if attempt > 0 { Some(first_name) } else { None },
                ));
            }
            continue;
        }

        let raw_res = run_raw_prompt_on_profile(&batch_prompt, profile, &settings.custom_prompt).await;
        match raw_res {
            Ok(raw_text) => {
                if let Some(parsed_map) = parse_batch_json_response(&raw_text) {
                    let mut out = Vec::with_capacity(items.len());
                    let mut all_present = true;
                    for (idx, toks) in &token_maps {
                        if let Some(vi_raw) = parsed_map.get(idx) {
                            out.push((*idx, restore_tokens(vi_raw.trim(), toks)));
                        } else {
                            all_present = false;
                            break;
                        }
                    }
                    if all_present {
                        {
                            let mut rt = pool_runtime().lock().unwrap();
                            let entry = rt.by_id.entry(profile.id.clone()).or_default();
                            entry.used_count += items.len() as u32;
                            entry.cooldown_until_ms = 0;
                            entry.last_error.clear();
                        }
                        return Ok((
                            out,
                            profile.id.clone(),
                            profile.name.clone(),
                            if attempt > 0 { Some(first_name) } else { None },
                        ));
                    }
                }
                // JSON didn't match completely -> fall back safely to line-by-line on this profile
                let mut out = Vec::with_capacity(items.len());
                let mut ok = true;
                for (idx, en, ctx) in items {
                    match translate_with_single_profile(en, ctx, profile, &settings.custom_prompt).await {
                        Ok(tr) => out.push((*idx, tr)),
                        Err(e) => {
                            last_err = format!("[{}] {}", profile.name, e);
                            ok = false;
                            break;
                        }
                    }
                }
                if ok {
                    {
                        let mut rt = pool_runtime().lock().unwrap();
                        let entry = rt.by_id.entry(profile.id.clone()).or_default();
                        entry.used_count += items.len() as u32;
                        entry.cooldown_until_ms = 0;
                        entry.last_error.clear();
                    }
                    return Ok((
                        out,
                        profile.id.clone(),
                        profile.name.clone(),
                        if attempt > 0 { Some(first_name) } else { None },
                    ));
                }
            }
            Err(err) => {
                let cd_ms = if is_rate_limit_error(&err) { 65_000 } else { 15_000 };
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.cooldown_until_ms = now_ms() + cd_ms;
                    entry.last_error = err.clone();
                }
                last_err = format!("[{}] {}", profile.name, err);
            }
        }
    }

    Err(last_err)
}

fn parse_batch_json_response(raw: &str) -> Option<HashMap<usize, String>> {
    let trimmed = raw.trim();
    let start = trimmed.find('[')?;
    let end = trimmed.rfind(']')?;
    if end <= start {
        return None;
    }
    let slice = &trimmed[start..=end];
    let arr: Vec<serde_json::Value> = serde_json::from_str(slice).ok()?;
    let mut map = HashMap::with_capacity(arr.len());
    for v in arr {
        let id = v.get("id")?.as_u64()? as usize;
        let vi = v.get("vi")?.as_str()?.to_string();
        map.insert(id, vi);
    }
    Some(map)
}

pub async fn translate_with_single_profile(
    english: &str,
    context: &str,
    profile: &AiProfile,
    custom_prompt: &str,
) -> Result<String, String> {
    if english.trim().is_empty() {
        return Ok(String::new());
    }
    let (shielded, tokens) = shield_tokens(english);
    let raw = match profile.provider.as_str() {
        "google" => {
            let client = build_http_client()?;
            translate_google_free(&client, &shielded).await?
        }
        _ => {
            let prompt = build_single_prompt(&shielded, context, custom_prompt);
            run_raw_prompt_on_profile(&prompt, profile, custom_prompt).await?
        }
    };
    let cleaned = raw.trim().trim_matches('"').trim().to_string();
    Ok(restore_tokens(&cleaned, &tokens))
}

async fn run_raw_prompt_on_profile(
    full_prompt: &str,
    profile: &AiProfile,
    system_prompt: &str,
) -> Result<String, String> {
    match profile.provider.as_str() {
        "sub_gemini" => run_gemini_cli(full_prompt, profile).await,
        "sub_codex" => run_codex_cli(full_prompt, profile).await,
        "sub_claude" => run_claude_cli(full_prompt, profile).await,
        "gemini" => {
            let client = build_http_client()?;
            run_gemini_api(&client, full_prompt, profile).await
        }
        "openai" => {
            let client = build_http_client()?;
            run_openai_api(&client, full_prompt, system_prompt, profile).await
        }
        _ => {
            let client = build_http_client()?;
            translate_google_free(&client, full_prompt).await
        }
    }
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(40))
        .build()
        .map_err(|e| format!("Lỗi khởi tạo HTTP client: {e}"))
}

fn build_single_prompt(shielded: &str, context: &str, custom_prompt: &str) -> String {
    let sys = if custom_prompt.trim().is_empty() {
        "Bạn là chuyên gia Việt hóa Football Manager 27. Dịch tự nhiên, chuẩn thuật ngữ bóng đá Việt Nam. Tuyệt đối giữ nguyên __FMTOK0__, __FMTOK1__... Chỉ xuất duy nhất 1 câu tiếng Việt."
    } else {
        custom_prompt.trim()
    };
    if context.trim().is_empty() {
        format!("{sys}\n\nDịch chuỗi FM27 sau sang tiếng Việt (chỉ trả về đúng 1 bản dịch, không lời dẫn):\n{shielded}")
    } else {
        format!("{sys}\n\nNgữ cảnh trong game FM27: {context}\nDịch chuỗi FM27 sau sang tiếng Việt (chỉ trả về đúng 1 bản dịch, không lời dẫn):\n{shielded}")
    }
}

async fn run_codex_cli(prompt: &str, profile: &AiProfile) -> Result<String, String> {
    let bin = find_in_path(&["codex.cmd", "codex.exe", "codex"]).ok_or_else(|| {
        "Chưa tìm thấy 'codex' trên PATH. Hãy cài `@openai/codex` và đăng nhập.".to_string()
    })?;

    let tmp_out = std::env::temp_dir().join(format!(
        "fm27_codex_{}_{}.txt",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));

    let mut args = vec![
        "exec".to_string(),
        "--ephemeral".to_string(),
        "--skip-git-repo-check".to_string(),
        "--sandbox".to_string(),
        "read-only".to_string(),
        "--color".to_string(),
        "never".to_string(),
        "-c".to_string(),
        "model_reasoning_effort=\"low\"".to_string(),
        "-o".to_string(),
        tmp_out.to_string_lossy().to_string(),
    ];

    let m = profile.model.trim();
    if !m.is_empty() {
        args.push("-m".to_string());
        args.push(m.to_string());
    }
    args.push("-".to_string());

    let mut cmd = build_hidden_cli_command(&bin, &args);
    if !profile.profile_dir.trim().is_empty() {
        let _ = std::fs::create_dir_all(profile.profile_dir.trim());
        cmd.env("CODEX_HOME", profile.profile_dir.trim());
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Không chạy được Codex CLI: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(prompt.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }

    let output = match tokio::time::timeout(
        std::time::Duration::from_secs(60),
        child.wait_with_output(),
    )
    .await
    {
        Ok(Ok(output)) => output,
        Ok(Err(e)) => {
            let _ = std::fs::remove_file(&tmp_out);
            return Err(format!("Lỗi khi chờ Codex CLI: {e}"));
        }
        Err(_) => {
            let _ = std::fs::remove_file(&tmp_out);
            return Err("Codex CLI phản hồi quá thời gian (60s).".to_string());
        }
    };

    let file_reply = std::fs::read_to_string(&tmp_out).ok();
    let _ = std::fs::remove_file(&tmp_out);

    if let Some(txt) = file_reply {
        let trimmed = txt.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let msg = stderr.trim();
        return Err(format!(
            "Codex CLI báo lỗi: {}",
            if msg.is_empty() { "Exit non-zero (chưa đăng nhập?)" } else { msg }
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() {
        return Err("Codex CLI không trả về bản dịch.".into());
    }
    Ok(stdout)
}

async fn run_gemini_cli(prompt: &str, profile: &AiProfile) -> Result<String, String> {
    let bin = find_in_path(&["gemini.cmd", "gemini.exe", "gemini"]).ok_or_else(|| {
        "Chưa cài `@google/gemini-cli`. Bấm nút 'Cài Gemini CLI' trong Cài đặt để cài nhanh.".to_string()
    })?;

    let mut args = vec!["-p".to_string(), String::new()];
    let m = profile.model.trim();
    if !m.is_empty() {
        args.push("-m".to_string());
        args.push(m.to_string());
    }
    let mut cmd = build_hidden_cli_command(&bin, &args);
    if !profile.profile_dir.trim().is_empty() {
        let _ = std::fs::create_dir_all(profile.profile_dir.trim());
        cmd.env("GEMINI_CLI_HOME", profile.profile_dir.trim());
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    run_stdin_cli(cmd, prompt, "Gemini CLI").await
}

async fn run_claude_cli(prompt: &str, profile: &AiProfile) -> Result<String, String> {
    let bin = find_in_path(&["claude.cmd", "claude.exe", "claude"]).ok_or_else(|| {
        "Chưa tìm thấy 'claude' trên máy. Hãy cài `@anthropic-ai/claude-code` và đăng nhập.".to_string()
    })?;

    let mut args = vec![
        "-p".to_string(),
        "--output-format".to_string(),
        "text".to_string(),
    ];
    let m = profile.model.trim();
    if !m.is_empty() {
        args.push("--model".to_string());
        args.push(m.to_string());
    }
    let mut cmd = build_hidden_cli_command(&bin, &args);
    if !profile.profile_dir.trim().is_empty() {
        let _ = std::fs::create_dir_all(profile.profile_dir.trim());
        cmd.env("CLAUDE_CONFIG_DIR", profile.profile_dir.trim());
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    run_stdin_cli(cmd, prompt, "Claude CLI").await
}

async fn run_stdin_cli(mut cmd: Command, prompt: &str, label: &str) -> Result<String, String> {
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Không chạy được {label}: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(prompt.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }
    let output = tokio::time::timeout(std::time::Duration::from_secs(60), child.wait_with_output())
        .await
        .map_err(|_| format!("{label} phản hồi quá thời gian (60s)."))?
        .map_err(|e| format!("Lỗi khi chờ {label}: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let msg = stderr.trim();
        return Err(format!(
            "{label} báo lỗi: {}",
            if msg.is_empty() { "Exit non-zero (hãy kiểm tra đã đăng nhập chưa)" } else { msg }
        ));
    }
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if stdout.is_empty() {
        return Err(format!("{label} không trả về bản dịch."));
    }
    Ok(stdout)
}

#[cfg(target_os = "windows")]
fn resolve_npm_cmd_shim(bin: &Path) -> Option<(PathBuf, PathBuf)> {
    let text = std::fs::read_to_string(bin).ok()?;
    let dp0 = bin.parent()?;
    static SHIM_RE: OnceLock<Regex> = OnceLock::new();
    let re = SHIM_RE.get_or_init(|| {
        Regex::new(r#""%_prog%"\s+"%dp0%\\([^"]+\.(?:js|mjs|cjs))"\s+%\*"#).unwrap()
    });
    let rel = re.captures(&text)?.get(1)?.as_str();
    let script_path = dp0.join(rel);
    if !script_path.is_file() {
        return None;
    }
    let local_node = dp0.join("node.exe");
    let node_bin = if local_node.is_file() {
        local_node
    } else {
        find_in_path(&["node.exe"])?
    };
    Some((node_bin, script_path))
}

#[cfg(target_os = "windows")]
fn quote_cmd_arg(arg: &str) -> String {
    if arg.is_empty() {
        return "\"\"".to_string();
    }
    let needs_quote = arg
        .chars()
        .any(|c| c.is_whitespace() || matches!(c, '"' | '&' | '|' | '<' | '>' | '^' | '(' | ')'));
    if !needs_quote {
        return arg.to_string();
    }
    let escaped = arg.replace('"', "\\\"");
    format!("\"{escaped}\"")
}

fn build_hidden_cli_command(bin: &PathBuf, args: &[String]) -> Command {
    #[cfg(target_os = "windows")]
    {
        let ext = bin
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if ext == "cmd" || ext == "bat" {
            // Fast & zero-quoting-bug path for npm global CLI shims (codex.cmd / gemini.cmd / claude.cmd)
            if let Some((node_bin, script_path)) = resolve_npm_cmd_shim(bin) {
                let mut c = Command::new(node_bin);
                c.arg(script_path);
                c.args(args);
                c.kill_on_drop(true);
                c.creation_flags(CREATE_NO_WINDOW);
                return c;
            }
            // Safe fallback for any non-npm .cmd/.bat file (handles spaces in paths via cmd /D /S /C ""..."")
            let mut inner = quote_cmd_arg(&bin.to_string_lossy());
            for a in args {
                inner.push(' ');
                inner.push_str(&quote_cmd_arg(a));
            }
            let mut c = Command::new("cmd.exe");
            c.arg("/D").arg("/S").arg("/C");
            c.raw_arg(format!("\"{inner}\""));
            c.kill_on_drop(true);
            c.creation_flags(CREATE_NO_WINDOW);
            return c;
        }
        let mut c = Command::new(bin);
        c.args(args);
        c.kill_on_drop(true);
        c.creation_flags(CREATE_NO_WINDOW);
        c
    }
    #[cfg(not(target_os = "windows"))]
    {
        let mut c = Command::new(bin);
        c.args(args);
        c.kill_on_drop(true);
        c
    }
}

async fn translate_google_free(client: &reqwest::Client, text: &str) -> Result<String, String> {
    let url = format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=vi&dt=t&q={}",
        urlencoding::encode(text)
    );
    let resp = client
        .get(&url)
        .header("User-Agent", "Mozilla/5.0")
        .send()
        .await
        .map_err(|e| format!("Lỗi kết nối Google Translate: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Google Translate trả về mã lỗi {}.", resp.status()));
    }

    let v: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Lỗi đọc kết quả Google Translate: {e}"))?;

    let mut result = String::new();
    if let Some(arr) = v.get(0).and_then(|x| x.as_array()) {
        for seg in arr {
            if let Some(part) = seg.get(0).and_then(|s| s.as_str()) {
                result.push_str(part);
            }
        }
    }
    if result.is_empty() {
        return Err("Google Translate không trả về bản dịch.".into());
    }
    Ok(result)
}

async fn run_openai_api(
    client: &reqwest::Client,
    user_prompt: &str,
    system_prompt: &str,
    profile: &AiProfile,
) -> Result<String, String> {
    if profile.api_key.trim().is_empty() {
        return Err("Chưa nhập API Key cho hồ sơ này.".into());
    }
    let base = if profile.base_url.trim().is_empty() {
        "https://api.openai.com/v1"
    } else {
        profile.base_url.trim().trim_end_matches('/')
    };
    let model = if profile.model.trim().is_empty() {
        "gpt-4o-mini"
    } else {
        profile.model.trim()
    };
    let url = format!("{base}/chat/completions");

    let body = json!({
        "model": model,
        "temperature": 0.2,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ]
    });

    let resp = client
        .post(&url)
        .bearer_auth(profile.api_key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Lỗi kết nối API: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_txt = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {status}: {err_txt}"));
    }

    let v: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Lỗi parse JSON từ API: {e}"))?;

    v.pointer("/choices/0/message/content")
        .and_then(|s| s.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "API không trả về nội dung dịch.".into())
}

async fn run_gemini_api(
    client: &reqwest::Client,
    full_prompt: &str,
    profile: &AiProfile,
) -> Result<String, String> {
    if profile.api_key.trim().is_empty() {
        return Err("Chưa nhập Gemini API Key cho hồ sơ này.".into());
    }
    let model = if profile.model.trim().is_empty() {
        "gemini-2.5-flash"
    } else {
        profile.model.trim()
    };
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={}",
        urlencoding::encode(profile.api_key.trim())
    );

    let body = json!({
        "contents": [{ "parts": [{ "text": full_prompt }] }],
        "generationConfig": { "temperature": 0.2 }
    });

    let resp = client
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Lỗi kết nối Gemini API: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_txt = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {status}: {err_txt}"));
    }

    let v: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Lỗi đọc kết quả Gemini API: {e}"))?;

    v.pointer("/candidates/0/content/parts/0/text")
        .and_then(|s| s.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "Gemini API không trả về nội dung dịch.".into())
}

// ============================================================================
// Glossary-Aware Prompt Injection, Parallel Worker Pool, 3-Style Polish & Surgical Repair
// ============================================================================

/// Matches FM27 glossary terms against `english` (case-insensitive substring),
/// sorted longest English phrase first, deduplicated, and capped at `max_terms`.
pub fn match_glossary_hints(
    english: &str,
    glossary: &[GlossaryTerm],
    max_terms: usize,
) -> Vec<(String, String)> {
    if english.trim().is_empty() || glossary.is_empty() || max_terms == 0 {
        return Vec::new();
    }
    let en_lower = english.to_lowercase();
    let mut matched: Vec<(usize, String, String, String)> = Vec::new();

    for term in glossary {
        let t_en = term.en.trim();
        let t_vi = term.vi.trim();
        if t_en.is_empty() || t_vi.is_empty() {
            continue;
        }
        let t_en_lower = t_en.to_lowercase();
        if en_lower.contains(&t_en_lower) {
            matched.push((
                t_en.chars().count(),
                t_en_lower,
                t_en.to_string(),
                t_vi.to_string(),
            ));
        }
    }

    // Longest English phrases first (stable sort preserves original order on ties)
    matched.sort_by_key(|b| std::cmp::Reverse(b.0));

    let mut seen: HashSet<String> = HashSet::new();
    let mut out = Vec::with_capacity(max_terms.min(matched.len()));
    for (_, key_lower, en, vi) in matched {
        if seen.insert(key_lower) {
            out.push((en, vi));
            if out.len() >= max_terms {
                break;
            }
        }
    }
    out
}

fn format_glossary_block(hints: &[(String, String)]) -> String {
    if hints.is_empty() {
        return String::new();
    }
    let mut out = String::from("\nThuật ngữ FM27 bắt buộc dùng chuẩn:");
    for (en, vi) in hints {
        out.push_str(&format!("\n- \"{en}\" => \"{vi}\""));
    }
    out
}

fn append_glossary_to_prompt(custom_prompt: &str, hints: &[(String, String)]) -> String {
    let block = format_glossary_block(hints);
    if block.is_empty() {
        return custom_prompt.to_string();
    }
    let base = if custom_prompt.trim().is_empty() {
        default_prompt()
    } else {
        custom_prompt.trim().to_string()
    };
    format!("{base}{block}")
}

/// Translates a single entry through the AI pool while injecting matched FM27 glossary terms (up to 8).
pub async fn translate_with_pool_glossary(
    english: &str,
    context: &str,
    settings: &AiSettings,
    glossary: &[GlossaryTerm],
) -> Result<AiTranslateResultDto, String> {
    let hints = match_glossary_hints(english, glossary, 8);
    if hints.is_empty() {
        return translate_with_pool(english, context, settings).await;
    }
    let mut effective = settings.clone();
    effective.custom_prompt = append_glossary_to_prompt(&settings.custom_prompt, &hints);
    translate_with_pool(english, context, &effective).await
}

/// Returns up to `concurrency` distinct enabled profile IDs starting from `active_profile_id`,
/// placing non-cooling profiles ahead of cooling profiles.
pub fn pick_worker_profile_ids(settings: &AiSettings, concurrency: usize) -> Vec<String> {
    if concurrency == 0 {
        return Vec::new();
    }
    let enabled: Vec<&AiProfile> = settings.profiles.iter().filter(|p| p.enabled).collect();
    if enabled.is_empty() {
        return settings
            .active_profile()
            .map(|p| vec![p.id.clone()])
            .unwrap_or_default();
    }

    let start_idx = enabled
        .iter()
        .position(|p| p.id == settings.active_profile_id)
        .unwrap_or(0);

    let mut ordered = Vec::with_capacity(enabled.len());
    for i in 0..enabled.len() {
        ordered.push(enabled[(start_idx + i) % enabled.len()]);
    }

    let now = now_ms();
    let rt = pool_runtime().lock().unwrap();
    let mut ready = Vec::new();
    let mut cooling = Vec::new();
    for p in ordered {
        let cd = rt
            .by_id
            .get(&p.id)
            .map(|s| s.cooldown_until_ms)
            .unwrap_or(0);
        if cd <= now {
            ready.push(p.id.clone());
        } else {
            cooling.push((cd, p.id.clone()));
        }
    }
    cooling.sort_by_key(|x| x.0);
    ready.extend(cooling.into_iter().map(|x| x.1));

    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(concurrency.min(ready.len()));
    for id in ready {
        if seen.insert(id.clone()) {
            out.push(id);
            if out.len() >= concurrency {
                break;
            }
        }
    }
    out
}

/// Parallel-worker chunk translator: pins the worker to `preferred_profile_id` (disabling round-robin
/// contention while preserving auto-failover and 429 cooldowns) and injects combined glossary hints (up to 12).
pub async fn translate_chunk_for_worker(
    items: &[(usize, String, String)],
    settings: &AiSettings,
    glossary: &[GlossaryTerm],
    preferred_profile_id: Option<&str>,
) -> Result<(Vec<(usize, String)>, String, String, Option<String>), String> {
    if items.is_empty() {
        return Ok((Vec::new(), String::new(), String::new(), None));
    }

    let mut worker_settings = settings.clone();
    if let Some(pid) = preferred_profile_id {
        if !pid.trim().is_empty() {
            worker_settings.active_profile_id = pid.to_string();
            worker_settings.round_robin = false;
        }
    }

    if !glossary.is_empty() {
        let combined_en: String = items
            .iter()
            .map(|(_, en, _)| en.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        let hints = match_glossary_hints(&combined_en, glossary, 12);
        if !hints.is_empty() {
            worker_settings.custom_prompt =
                append_glossary_to_prompt(&worker_settings.custom_prompt, &hints);
        }
    }

    translate_chunk_with_pool(items, &worker_settings).await
}

#[derive(Debug, Clone, Serialize)]
pub struct PolishSuggestionDto {
    pub style: String, // "journalism" | "compact_ui" | "faithful"
    pub label: String, // "Báo thể thao" | "Gọn nhẹ UI" | "Sát nghĩa gốc"
    pub text: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PolishResultDto {
    pub suggestions: Vec<PolishSuggestionDto>,
    pub profile_name: String,
}

fn shield_tokens_with_shared_map(primary: &str, secondary: &str) -> (String, String, Vec<String>) {
    let mut tokens: Vec<String> = Vec::new();
    let shielded_primary = shield_re()
        .replace_all(primary, |caps: &regex::Captures| {
            let tok = caps.get(0).unwrap().as_str();
            if let Some(existing_idx) = tokens.iter().position(|t| t == tok) {
                format!("__FMTOK{existing_idx}__")
            } else {
                let idx = tokens.len();
                tokens.push(tok.to_string());
                format!("__FMTOK{idx}__")
            }
        })
        .into_owned();

    let shielded_secondary = shield_re()
        .replace_all(secondary, |caps: &regex::Captures| {
            let tok = caps.get(0).unwrap().as_str();
            if let Some(existing_idx) = tokens.iter().position(|t| t == tok) {
                format!("__FMTOK{existing_idx}__")
            } else {
                let idx = tokens.len();
                tokens.push(tok.to_string());
                format!("__FMTOK{idx}__")
            }
        })
        .into_owned();

    (shielded_primary, shielded_secondary, tokens)
}

fn select_llm_candidates(settings: &AiSettings) -> Vec<AiProfile> {
    let direct: Vec<AiProfile> = select_candidates(settings)
        .into_iter()
        .filter(|p| p.provider != "google")
        .collect();
    if !direct.is_empty() {
        return direct;
    }

    let enabled_llms: Vec<AiProfile> = settings
        .profiles
        .iter()
        .filter(|p| p.enabled && p.provider != "google")
        .cloned()
        .collect();
    if enabled_llms.is_empty() {
        return Vec::new();
    }

    let now = now_ms();
    let rt = pool_runtime().lock().unwrap();
    let mut ready = Vec::new();
    let mut cooling = Vec::new();
    for p in enabled_llms {
        let cd = rt
            .by_id
            .get(&p.id)
            .map(|s| s.cooldown_until_ms)
            .unwrap_or(0);
        if cd <= now {
            ready.push(p);
        } else {
            cooling.push((cd, p));
        }
    }
    cooling.sort_by_key(|x| x.0);
    ready.extend(cooling.into_iter().map(|x| x.1));
    ready
}

fn parse_polish_json(raw: &str) -> Option<Vec<(&'static str, &'static str, &'static str, String)>> {
    let trimmed = raw.trim();
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end <= start {
        return None;
    }
    let slice = &trimmed[start..=end];
    let v: serde_json::Value = serde_json::from_str(slice).ok()?;
    let specs: &[(&str, &str, &str)] = &[
        (
            "journalism",
            "Báo thể thao",
            "Văn phong báo chí bóng đá sinh động, tự nhiên và giàu sắc thái.",
        ),
        (
            "compact_ui",
            "Gọn nhẹ UI",
            "Rút gọn súc tích để hiển thị đẹp, hạn chế tràn khung giao diện FM27.",
        ),
        (
            "faithful",
            "Sát nghĩa gốc",
            "Bám sát nguyên văn tiếng Anh và chuẩn thuật ngữ chuyên môn FM27.",
        ),
    ];
    let mut out = Vec::with_capacity(3);
    for (key, label, note) in specs {
        if let Some(txt) = v.get(*key).and_then(|val| val.as_str()) {
            let cleaned = txt.trim();
            if !cleaned.is_empty() {
                out.push((*key, *label, *note, cleaned.to_string()));
            }
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

/// Generates 3 distinct Vietnamese polish variants ("journalism", "compact_ui", "faithful") using enabled LLM profiles.
pub async fn polish_entry_with_pool(
    english: &str,
    current_vi: &str,
    context: &str,
    settings: &AiSettings,
    glossary: &[GlossaryTerm],
) -> Result<PolishResultDto, String> {
    if english.trim().is_empty() && current_vi.trim().is_empty() {
        return Err("Chuỗi trống, không có nội dung để chuốt văn.".into());
    }

    let llm_candidates = select_llm_candidates(settings);
    if llm_candidates.is_empty() {
        return Err("Tính năng Chuốt văn 3 sắc thái cần hồ sơ AI (Gemini / Codex / Claude / OpenAI), không hỗ trợ Google Translate thường.".into());
    }

    let (shielded_en, shielded_vi, tokens) = shield_tokens_with_shared_map(english, current_vi);
    let hints = match_glossary_hints(english, glossary, 8);
    let glossary_block = format_glossary_block(&hints);

    let ctx_section = if context.trim().is_empty() {
        String::new()
    } else {
        format!("\nNgữ cảnh trong game FM27: {}", context.trim())
    };
    let vi_display = if shielded_vi.trim().is_empty() {
        "(chưa có bản dịch)"
    } else {
        shielded_vi.as_str()
    };

    let system_prompt = "Bạn là biên tập viên Việt hóa Football Manager 27 chuyên nghiệp. Tuyệt đối giữ nguyên mọi thẻ __FMTOK0__, __FMTOK1__... và chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.";
    let full_prompt = format!(
        "{system_prompt}{glossary_block}{ctx_section}\n\nHãy chuốt lại bản dịch tiếng Việt sau theo 3 sắc thái khác nhau:\n- \"journalism\": Văn phong báo thể thao Việt Nam sinh động, tự nhiên, cuốn hút.\n- \"compact_ui\": Ngắn gọn, súc tích tối đa để tránh tràn chữ trên giao diện FM27.\n- \"faithful\": Sát nghĩa gốc tiếng Anh, chuẩn xác thuật ngữ chuyên môn.\n\nQUY TẮC BẮT BUỘC:\n1. Giữ nguyên tuyệt đối từng thẻ __FMTOK0__, __FMTOK1__... giống y hệt bản gốc.\n2. Chỉ trả về DUY NHẤT 1 đối tượng JSON hợp lệ có đúng 3 khóa: {{\"journalism\":\"...\",\"compact_ui\":\"...\",\"faithful\":\"...\"}}, KHÔNG kèm giải thích.\n\nBản gốc tiếng Anh (EN):\n{shielded_en}\n\nBản dịch hiện tại (VI):\n{vi_display}"
    );

    let mut last_err = String::from("Không có hồ sơ AI nào khả dụng.");
    for profile in &llm_candidates {
        match run_raw_prompt_on_profile(&full_prompt, profile, system_prompt).await {
            Ok(raw_text) => {
                if let Some(parsed) = parse_polish_json(&raw_text) {
                    let suggestions = parsed
                        .into_iter()
                        .map(|(style, label, note, raw_variant)| PolishSuggestionDto {
                            style: style.to_string(),
                            label: label.to_string(),
                            text: restore_tokens(&raw_variant, &tokens),
                            note: note.to_string(),
                        })
                        .collect();
                    {
                        let mut rt = pool_runtime().lock().unwrap();
                        let entry = rt.by_id.entry(profile.id.clone()).or_default();
                        entry.used_count += 1;
                        entry.cooldown_until_ms = 0;
                        entry.last_error.clear();
                    }
                    return Ok(PolishResultDto {
                        suggestions,
                        profile_name: profile.name.clone(),
                    });
                } else {
                    let err = "AI không trả về JSON hợp lệ cho Chuốt văn 3 sắc thái.".to_string();
                    {
                        let mut rt = pool_runtime().lock().unwrap();
                        let entry = rt.by_id.entry(profile.id.clone()).or_default();
                        entry.cooldown_until_ms = now_ms() + 15_000;
                        entry.last_error = err.clone();
                    }
                    last_err = format!("[{}] {}", profile.name, err);
                }
            }
            Err(err) => {
                let cd_ms = if is_rate_limit_error(&err) {
                    65_000
                } else {
                    15_000
                };
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.cooldown_until_ms = now_ms() + cd_ms;
                    entry.last_error = err.clone();
                }
                last_err = format!("[{}] {}", profile.name, err);
            }
        }
    }

    Err(last_err)
}

#[derive(Debug, Clone, Serialize)]
pub struct TokenRepairOutcome {
    pub repaired_vi: String,
    pub profile_name: String,
    pub qa_passed: bool,
}

fn clean_single_line_reply(raw: &str, english: &str) -> String {
    let mut s = raw.trim();
    if let Some(rest) = s.strip_prefix("```") {
        if let Some(nl) = rest.find('\n') {
            s = rest[nl + 1..].trim();
        } else {
            s = rest.trim();
        }
        if let Some(before) = s.strip_suffix("```") {
            s = before.trim();
        }
    }
    let en_trim = english.trim();
    if !(en_trim.starts_with('"') && en_trim.ends_with('"')) {
        s = s.trim_matches('"').trim();
    }
    if !(en_trim.starts_with('\'') && en_trim.ends_with('\''))
        && s.starts_with('\'')
        && s.ends_with('\'')
        && s.len() >= 2
    {
        s = s[1..s.len() - 1].trim();
    }
    s.to_string()
}

/// Surgically repairs broken FM27 `[%...]` tokens in a Vietnamese translation using enabled LLM profiles
/// (with 429 cooldown + failover), or falls back to `translate_with_pool_glossary` if only Google Free is configured.
#[allow(clippy::too_many_arguments)]
pub async fn repair_broken_tokens_with_pool(
    english: &str,
    broken_vi: &str,
    context: &str,
    missing_tokens: &[String],
    extra_tokens: &[String],
    syntax_errors: &[String],
    settings: &AiSettings,
    glossary: &[GlossaryTerm],
) -> Result<TokenRepairOutcome, String> {
    if english.trim().is_empty() {
        let qa = analyze_entry(english, broken_vi);
        return Ok(TokenRepairOutcome {
            repaired_vi: broken_vi.to_string(),
            profile_name: String::new(),
            qa_passed: !qa.broken_token,
        });
    }

    let llm_candidates = select_llm_candidates(settings);
    if llm_candidates.is_empty() {
        // Fallback cleanly to token-shielded translation (e.g. Google Translate Free)
        let fallback = translate_with_pool_glossary(english, context, settings, glossary).await?;
        let repaired_vi = clean_single_line_reply(&fallback.translated, english);
        let qa = analyze_entry(english, &repaired_vi);
        return Ok(TokenRepairOutcome {
            repaired_vi,
            profile_name: fallback.profile_name,
            qa_passed: !qa.broken_token,
        });
    }

    let hints = match_glossary_hints(english, glossary, 8);
    let glossary_block = format_glossary_block(&hints);

    let mut issue_lines = Vec::new();
    if !missing_tokens.is_empty() {
        issue_lines.push(format!(
            "- Thiếu thẻ biến bắt buộc: {}",
            missing_tokens.join(", ")
        ));
    }
    if !extra_tokens.is_empty() {
        issue_lines.push(format!(
            "- Thừa hoặc sai tên thẻ biến: {}",
            extra_tokens.join(", ")
        ));
    }
    if !syntax_errors.is_empty() {
        issue_lines.push(format!("- Lỗi cú pháp thẻ: {}", syntax_errors.join("; ")));
    }
    let issues_block = if issue_lines.is_empty() {
        "- Cần đối chiếu lại toàn bộ thẻ [%...] khớp chính xác với bản gốc tiếng Anh.".to_string()
    } else {
        issue_lines.join("\n")
    };

    let ctx_section = if context.trim().is_empty() {
        String::new()
    } else {
        format!("\nNgữ cảnh trong game FM27: {}", context.trim())
    };

    let system_prompt = "Bạn là chuyên gia sửa lỗi thẻ biến [%...] cho bản Việt hóa Football Manager 27. CHỈ sửa lỗi thẻ biến, giữ nguyên nghĩa và văn phong tiếng Việt. Chỉ trả về DUY NHẤT 1 dòng tiếng Việt đã sửa, không giải thích, không ngoặc kép.";
    let full_prompt = format!(
        "{system_prompt}{glossary_block}{ctx_section}\n\nBản gốc tiếng Anh (EN):\n{english}\n\nBản dịch tiếng Việt đang bị lỗi thẻ (VI):\n{broken_vi}\n\nLỗi QA phát hiện:\n{issues_block}\n\nYÊU CẦU:\n1. CHỈ sửa đúng các thẻ [%...] bị thiếu, sai, thừa hoặc chưa đóng ngoặc sao cho khớp chính xác từng ký tự với bản gốc tiếng Anh.\n2. Giữ nguyên ý nghĩa và văn phong tự nhiên của bản dịch tiếng Việt hiện có.\n3. Chỉ xuất DUY NHẤT dòng bản dịch tiếng Việt đã sửa, không thêm lời dẫn hay dấu ngoặc kép."
    );

    let mut last_err = String::from("Không có hồ sơ AI nào khả dụng.");
    for profile in &llm_candidates {
        match run_raw_prompt_on_profile(&full_prompt, profile, system_prompt).await {
            Ok(raw_text) => {
                let repaired_vi = clean_single_line_reply(&raw_text, english);
                let qa = analyze_entry(english, &repaired_vi);
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.used_count += 1;
                    entry.cooldown_until_ms = 0;
                    entry.last_error.clear();
                }
                return Ok(TokenRepairOutcome {
                    repaired_vi,
                    profile_name: profile.name.clone(),
                    qa_passed: !qa.broken_token,
                });
            }
            Err(err) => {
                let cd_ms = if is_rate_limit_error(&err) {
                    65_000
                } else {
                    15_000
                };
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.cooldown_until_ms = now_ms() + cd_ms;
                    entry.last_error = err.clone();
                }
                last_err = format!("[{}] {}", profile.name, err);
            }
        }
    }

    Err(last_err)
}

/// Rewrites an overly long Vietnamese UI string into a crisp, compact label fitting FM27 UI bounds
/// while strictly preserving every `[%...]` and `{...}` token.
pub async fn shorten_ui_text_with_pool(
    english: &str,
    current_vi: &str,
    context: &str,
    ui_label: &str,
    target_max_chars: usize,
    settings: &AiSettings,
    glossary: &[GlossaryTerm],
) -> Result<TokenRepairOutcome, String> {
    if english.trim().is_empty() || current_vi.trim().is_empty() {
        return Ok(TokenRepairOutcome {
            repaired_vi: current_vi.to_string(),
            profile_name: String::new(),
            qa_passed: true,
        });
    }

    let llm_candidates = select_llm_candidates(settings);
    if llm_candidates.is_empty() {
        return Err(
            "Tính năng AI Rút gọn UI cần ít nhất 1 hồ sơ LLM (Gemini, OpenAI, Codex/Claude/Gemini CLI) — Google Translate miễn phí không hỗ trợ rút gọn văn phong."
                .into(),
        );
    }

    let hints = match_glossary_hints(english, glossary, 8);
    let glossary_block = format_glossary_block(&hints);
    let ctx_section = if context.trim().is_empty() {
        String::new()
    } else {
        format!("\nNgữ cảnh trong game FM27: {}", context.trim())
    };

    let system_prompt = "Bạn là chuyên gia Việt hóa giao diện UI cho Football Manager 27. Nhiệm vụ của bạn là viết lại bản dịch tiếng Việt thật ngắn gọn, tự nhiên, đúng thuật ngữ bóng đá để không bị tràn nút/tiêu đề trong game. Chỉ trả về DUY NHẤT 1 dòng tiếng Việt đã rút gọn, không giải thích, không ngoặc kép.";
    let full_prompt = format!(
        "{system_prompt}{glossary_block}{ctx_section}\n\nVị trí hiển thị: {ui_label}\nGiới hạn độ dài mục tiêu (không tính thẻ biến): tối đa khoảng {target_max_chars} ký tự.\n\nBản gốc tiếng Anh (EN):\n{english}\n\nBản dịch hiện tại đang quá dài (VI):\n{current_vi}\n\nYÊU CẦU BẮT BUỘC:\n1. Giữ nguyên 100% mọi thẻ biến [%...] và thẻ định dạng {{...}} chính xác từng ký tự.\n2. Rút gọn câu chữ thật súc tích, tự nhiên như giao diện game quản lý bóng đá chuyên nghiệp, cố gắng không vượt quá ~{target_max_chars} ký tự hiển thị.\n3. Chỉ xuất DUY NHẤT 1 dòng tiếng Việt, không lời dẫn hay dấu ngoặc kép."
    );

    let mut last_err = String::from("Không có hồ sơ AI nào khả dụng.");
    for profile in &llm_candidates {
        match run_raw_prompt_on_profile(&full_prompt, profile, system_prompt).await {
            Ok(raw_text) => {
                let shortened = clean_single_line_reply(&raw_text, english);
                let qa = analyze_entry(english, &shortened);
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.used_count += 1;
                    entry.cooldown_until_ms = 0;
                    entry.last_error.clear();
                }
                return Ok(TokenRepairOutcome {
                    repaired_vi: shortened,
                    profile_name: profile.name.clone(),
                    qa_passed: !qa.broken_token,
                });
            }
            Err(err) => {
                let cd_ms = if is_rate_limit_error(&err) {
                    65_000
                } else {
                    15_000
                };
                {
                    let mut rt = pool_runtime().lock().unwrap();
                    let entry = rt.by_id.entry(profile.id.clone()).or_default();
                    entry.cooldown_until_ms = now_ms() + cd_ms;
                    entry.last_error = err.clone();
                }
                last_err = format!("[{}] {}", profile.name, err);
            }
        }
    }

    Err(last_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    fn spawn_mock_openai_server(status_line: &'static str, body: String) -> (String, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock server");
        let port = listener.local_addr().unwrap().port();
        let handle = thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut buf = [0u8; 4096];
                let _ = stream.read(&mut buf);
                let resp = format!(
                    "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
            }
        });
        (format!("http://127.0.0.1:{port}/v1"), handle)
    }

    #[test]
    fn shield_and_restore_handles_mangled_spacing_and_casing() {
        let src = "[%person#1-surname] signed for [%team#1-short] under {upper}contract.";
        let (shielded, toks) = shield_tokens(src);
        assert_eq!(shielded, "__FMTOK0__ signed for __FMTOK1__ under __FMTOK2__contract.");
        assert_eq!(toks.len(), 3);

        // Simulate translator changing case / adding whitespace around markers
        let translated = "__ FMTOK 0 __ đã ký hợp đồng với __fmtok1__ theo _fmtok2_điều khoản.";
        let restored = restore_tokens(translated, &toks);
        assert_eq!(
            restored,
            "[%person#1-surname] đã ký hợp đồng với [%team#1-short] theo {upper}điều khoản."
        );
    }

    #[test]
    fn rate_limit_and_batch_json_parsing_work() {
        assert!(is_rate_limit_error("HTTP 429 Too Many Requests: RESOURCE_EXHAUSTED"));
        assert!(is_rate_limit_error("Quota exceeded for gemini-2.5-flash"));
        assert!(!is_rate_limit_error("Invalid JSON payload"));

        let fenced = "```json\n[{\"id\": 10, \"vi\": \"Xin chào __FMTOK0__\"}, {\"id\": 11, \"vi\": \"Chiến thắng\"}]\n```";
        let parsed = parse_batch_json_response(fenced).expect("should parse fenced JSON array");
        assert_eq!(parsed.get(&10).unwrap(), "Xin chào __FMTOK0__");
        assert_eq!(parsed.get(&11).unwrap(), "Chiến thắng");
    }

    #[test]
    fn powershell_utf16le_base64_encodes_correctly() {
        // "abc" in UTF-16LE is 61 00 62 00 63 00 -> base64 "YQBiAGMA"
        assert_eq!(encode_powershell_utf16le_base64("abc"), "YQBiAGMA");
    }

    #[test]
    fn round_robin_works_with_and_without_auto_rotate() {
        let p1 = AiProfile {
            id: "rr_test_1".into(),
            name: "Acc 1".into(),
            provider: "google".into(),
            api_key: String::new(),
            base_url: String::new(),
            model: String::new(),
            profile_dir: String::new(),
            enabled: true,
        };
        let p2 = AiProfile {
            id: "rr_test_2".into(),
            name: "Acc 2".into(),
            provider: "google".into(),
            api_key: String::new(),
            base_url: String::new(),
            model: String::new(),
            profile_dir: String::new(),
            enabled: true,
        };
        let settings = AiSettings {
            profiles: vec![p1, p2],
            active_profile_id: "rr_test_1".into(),
            auto_rotate: false,
            round_robin: true,
            ..Default::default()
        };
        let c1 = select_candidates(&settings);
        let c2 = select_candidates(&settings);
        assert_eq!(c1.len(), 1);
        assert_eq!(c2.len(), 1);
        assert_ne!(c1[0].id, c2[0].id, "round-robin must alternate accounts even when auto_rotate=false");
    }

    #[tokio::test]
    async fn pool_auto_failover_on_429_sets_cooldown_and_rotates() {
        let (url_429, h1) = spawn_mock_openai_server(
            "429 Too Many Requests",
            r#"{"error":{"message":"RESOURCE_EXHAUSTED: quota exceeded"}}"#.to_string(),
        );
        let ok_body = json!({
            "choices": [{
                "message": {
                    "content": "__FMTOK0__ đã đồng ý gia nhập __FMTOK1__ theo dạng cho mượn."
                }
            }]
        })
        .to_string();
        let (url_ok, h2) = spawn_mock_openai_server("200 OK", ok_body);

        let p1 = AiProfile {
            id: "mock_429_acc1".into(),
            name: "Gemini Acc 1 (429)".into(),
            provider: "openai".into(),
            api_key: "test-key-1".into(),
            base_url: url_429,
            model: "mock-model".into(),
            profile_dir: String::new(),
            enabled: true,
        };
        let p2 = AiProfile {
            id: "mock_ok_acc2".into(),
            name: "Gemini Acc 2 (Backup)".into(),
            provider: "openai".into(),
            api_key: "test-key-2".into(),
            base_url: url_ok,
            model: "mock-model".into(),
            profile_dir: String::new(),
            enabled: true,
        };
        let settings = AiSettings {
            profiles: vec![p1, p2],
            active_profile_id: "mock_429_acc1".into(),
            auto_rotate: true,
            round_robin: false,
            ..Default::default()
        };

        let res = translate_with_pool(
            "[%person#1-surname] has agreed to join [%team#1-short] on loan.",
            "transfer news",
            &settings,
        )
        .await
        .expect("pool should fail over from 429 acc1 to acc2");

        h1.join().unwrap();
        h2.join().unwrap();

        assert_eq!(res.profile_id, "mock_ok_acc2");
        assert_eq!(res.rotated_from.as_deref(), Some("Gemini Acc 1 (429)"));
        assert!(res.translated.contains("[%person#1-surname]"));
        assert!(res.translated.contains("[%team#1-short]"));

        // Verify cooldown is recorded (~65s) on acc1 and used_count==1 on acc2
        let statuses = get_profiles_status(&settings);
        let s1 = statuses.iter().find(|s| s.id == "mock_429_acc1").unwrap();
        let s2 = statuses.iter().find(|s| s.id == "mock_ok_acc2").unwrap();
        assert!(s1.cooldown_secs >= 55 && s1.cooldown_secs <= 66, "acc1 cooldown was {}s", s1.cooldown_secs);
        assert_eq!(s2.used_count, 1);

        // Verify select_candidates now places acc2 ahead of cooling acc1
        let next_order = select_candidates(&settings);
        assert_eq!(next_order[0].id, "mock_ok_acc2");

        // Verify clear_profile_cooldown restores acc1 immediately
        clear_profile_cooldown("mock_429_acc1");
        let after_clear = get_profiles_status(&settings);
        assert_eq!(after_clear.iter().find(|s| s.id == "mock_429_acc1").unwrap().cooldown_secs, 0);
    }

    #[tokio::test]
    async fn batch_chunk_failover_and_token_restoration() {
        let (url_429, h1) = spawn_mock_openai_server(
            "429 Too Many Requests",
            r#"{"error":{"message":"rate limit reached"}}"#.to_string(),
        );
        let batch_json_reply = json!([
            {"id": 100, "vi": "__FMTOK0__ ghi bàn mở tỷ số!"},
            {"id": 101, "vi": "Huấn luyện viên __FMTOK0__ hài lòng với __FMTOK1__."}
        ])
        .to_string();
        let ok_body = json!({
            "choices": [{ "message": { "content": batch_json_reply } }]
        })
        .to_string();
        let (url_ok, h2) = spawn_mock_openai_server("200 OK", ok_body);

        let settings = AiSettings {
            profiles: vec![
                AiProfile {
                    id: "batch_429_acc1".into(),
                    name: "Batch Acc 1".into(),
                    provider: "openai".into(),
                    api_key: "k1".into(),
                    base_url: url_429,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
                AiProfile {
                    id: "batch_ok_acc2".into(),
                    name: "Batch Acc 2".into(),
                    provider: "openai".into(),
                    api_key: "k2".into(),
                    base_url: url_ok,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
            ],
            active_profile_id: "batch_429_acc1".into(),
            auto_rotate: true,
            round_robin: false,
            ..Default::default()
        };

        let items = vec![
            (100usize, "[%person#1-surname] opens the scoring!".to_string(), "match".to_string()),
            (101usize, "Manager [%person#1] is pleased with [%team#1-short].".to_string(), "press".to_string()),
        ];
        let (pairs, pid, pname, rotated_from) = translate_chunk_with_pool(&items, &settings)
            .await
            .expect("chunk translate should fail over cleanly");

        h1.join().unwrap();
        h2.join().unwrap();

        assert_eq!(pid, "batch_ok_acc2");
        assert_eq!(pname, "Batch Acc 2");
        assert_eq!(rotated_from.as_deref(), Some("Batch Acc 1"));
        assert_eq!(pairs.len(), 2);
        assert_eq!(pairs[0], (100, "[%person#1-surname] ghi bàn mở tỷ số!".to_string()));
        assert_eq!(pairs[1], (101, "Huấn luyện viên [%person#1] hài lòng với [%team#1-short].".to_string()));
    }

    #[tokio::test]
    async fn live_google_free_preserves_fm27_tokens() {
        let profile = AiProfile {
            id: "live_google".into(),
            name: "Google Free".into(),
            provider: "google".into(),
            api_key: String::new(),
            base_url: String::new(),
            model: String::new(),
            profile_dir: String::new(),
            enabled: true,
        };
        let translated = translate_with_single_profile(
            "[%person#1-surname] has agreed to join [%team#1-short] on loan.",
            "transfer news",
            &profile,
            "",
        )
        .await
        .expect("live Google Translate Free should succeed");
        println!("Live Google Free output: {translated}");
        assert!(
            translated.contains("[%person#1-surname]") && translated.contains("[%team#1-short]"),
            "FM27 tokens must survive Google Translate Free intact, got: {translated}"
        );
    }

    #[tokio::test]
    async fn live_codex_cli_translation_if_installed() {
        if find_in_path(&["codex.cmd", "codex.exe", "codex"]).is_none() {
            println!("Skipping Codex CLI live test (not installed)");
            return;
        }
        let profile = AiProfile {
            id: "live_codex".into(),
            name: "Codex Default".into(),
            provider: "sub_codex".into(),
            api_key: String::new(),
            base_url: String::new(),
            model: String::new(),
            profile_dir: String::new(),
            enabled: true,
        };
        if !check_profile_logged_in(&profile) {
            println!("Skipping Codex CLI live test (not logged in)");
            return;
        }
        let translated = translate_with_single_profile(
            "[%person#1-surname] has agreed to join [%team#1-short] on loan.",
            "transfer news headline",
            &profile,
            "",
        )
        .await
        .expect("live Codex CLI translation should succeed");
        println!("Live Codex CLI output: {translated}");
        assert!(
            translated.contains("[%person#1-surname]") && translated.contains("[%team#1-short]"),
            "FM27 tokens must survive Codex CLI intact, got: {translated}"
        );
    }

    fn spawn_mock_openai_capture_server(
        status_line: &'static str,
        body: String,
    ) -> (String, std::sync::Arc<Mutex<String>>, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock capture server");
        let port = listener.local_addr().unwrap().port();
        let captured = std::sync::Arc::new(Mutex::new(String::new()));
        let cap_clone = captured.clone();
        let handle = thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
                let mut raw = Vec::new();
                let mut tmp = [0u8; 4096];
                let mut content_len: Option<usize> = None;
                let mut header_end: Option<usize> = None;
                loop {
                    match stream.read(&mut tmp) {
                        Ok(0) => break,
                        Ok(n) => {
                            raw.extend_from_slice(&tmp[..n]);
                            if header_end.is_none() {
                                if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                                    header_end = Some(pos + 4);
                                    let hdrs = String::from_utf8_lossy(&raw[..pos]);
                                    for line in hdrs.lines() {
                                        if let Some((k, v)) = line.split_once(':') {
                                            if k.trim().eq_ignore_ascii_case("content-length") {
                                                content_len = v.trim().parse::<usize>().ok();
                                            }
                                        }
                                    }
                                }
                            }
                            if let Some(hend) = header_end {
                                if let Some(clen) = content_len {
                                    if raw.len() >= hend + clen {
                                        break;
                                    }
                                } else {
                                    break;
                                }
                            }
                        }
                        Err(_) => break,
                    }
                }
                let body_str = if let Some(hend) = header_end {
                    String::from_utf8_lossy(&raw[hend..]).into_owned()
                } else {
                    String::from_utf8_lossy(&raw).into_owned()
                };
                *cap_clone.lock().unwrap() = body_str;

                let resp = format!(
                    "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
            }
        });
        (format!("http://127.0.0.1:{port}/v1"), captured, handle)
    }

    fn sample_glossary() -> Vec<GlossaryTerm> {
        vec![
            GlossaryTerm {
                en: "Passing".into(),
                vi: "Chuyền bóng".into(),
                category: "Chỉ số".into(),
                note: String::new(),
            },
            GlossaryTerm {
                en: "Release Clause".into(),
                vi: "Điều khoản giải phóng".into(),
                category: "Chuyển nhượng".into(),
                note: String::new(),
            },
            GlossaryTerm {
                en: "Deep-Lying Playmaker".into(),
                vi: "Tiền vệ kiến thiết lùi sâu".into(),
                category: "Vai trò".into(),
                note: String::new(),
            },
            GlossaryTerm {
                en: "passing".into(),
                vi: "Trùng lặp".into(),
                category: "Chỉ số".into(),
                note: String::new(),
            },
            GlossaryTerm {
                en: "Clean Sheet".into(),
                vi: "Giữ sạch lưới".into(),
                category: "Trận đấu".into(),
                note: String::new(),
            },
        ]
    }

    #[test]
    fn match_glossary_hints_sorts_longest_first_dedups_and_caps() {
        let glossary = sample_glossary();
        let en = "The deep-lying playmaker triggered a Release Clause with great passing and a clean sheet.";
        let hints = match_glossary_hints(en, &glossary, 3);
        assert_eq!(hints.len(), 3);
        assert_eq!(hints[0].0, "Deep-Lying Playmaker");
        assert_eq!(hints[1].0, "Release Clause");
        assert_eq!(hints[2].0, "Clean Sheet");

        // All 4 unique matches (duplicate "passing" omitted)
        let all_hints = match_glossary_hints(en, &glossary, 10);
        assert_eq!(all_hints.len(), 4);
        assert_eq!(all_hints[3], ("Passing".to_string(), "Chuyền bóng".to_string()));

        let block = format_glossary_block(&hints);
        assert!(block.contains("Thuật ngữ FM27 bắt buộc dùng chuẩn:"));
        assert!(block.contains("- \"Deep-Lying Playmaker\" => \"Tiền vệ kiến thiết lùi sâu\""));
    }

    #[test]
    fn pick_worker_profile_ids_respects_active_enabled_and_cooldowns() {
        {
            let mut rt = pool_runtime().lock().unwrap();
            rt.by_id.insert(
                "worker_pick_a".into(),
                ProfileRuntime {
                    cooldown_until_ms: now_ms() + 60_000,
                    used_count: 0,
                    last_error: "429".into(),
                },
            );
        }

        let make_prof = |id: &str, enabled: bool| AiProfile {
            id: id.into(),
            name: id.into(),
            provider: "openai".into(),
            api_key: "k".into(),
            base_url: String::new(),
            model: String::new(),
            profile_dir: String::new(),
            enabled,
        };
        let settings = AiSettings {
            profiles: vec![
                make_prof("worker_pick_a", true),
                make_prof("worker_pick_b", false),
                make_prof("worker_pick_c", true),
                make_prof("worker_pick_d", true),
            ],
            active_profile_id: "worker_pick_a".into(),
            auto_rotate: true,
            round_robin: true,
            ..Default::default()
        };

        let picked = pick_worker_profile_ids(&settings, 2);
        assert_eq!(picked, vec!["worker_pick_c".to_string(), "worker_pick_d".to_string()]);

        let picked_all = pick_worker_profile_ids(&settings, 5);
        assert_eq!(
            picked_all,
            vec![
                "worker_pick_c".to_string(),
                "worker_pick_d".to_string(),
                "worker_pick_a".to_string()
            ]
        );

        clear_profile_cooldown("worker_pick_a");
        let picked_after_clear = pick_worker_profile_ids(&settings, 2);
        assert_eq!(
            picked_after_clear,
            vec!["worker_pick_a".to_string(), "worker_pick_c".to_string()]
        );
    }

    #[tokio::test]
    async fn translate_with_pool_glossary_and_worker_chunk_inject_hints() {
        let ok_single = json!({
            "choices": [{
                "message": {
                    "content": "__FMTOK0__ đã kích hoạt Điều khoản giải phóng."
                }
            }]
        })
        .to_string();
        let (url_single, cap_single, h1) = spawn_mock_openai_capture_server("200 OK", ok_single);

        let batch_reply = json!([
            {"id": 1, "vi": "Tiền vệ kiến thiết lùi sâu giữ sạch lưới."},
            {"id": 2, "vi": "__FMTOK0__ kích hoạt Điều khoản giải phóng."}
        ])
        .to_string();
        let ok_batch = json!({
            "choices": [{ "message": { "content": batch_reply } }]
        })
        .to_string();
        let (url_worker, cap_worker, h2) = spawn_mock_openai_capture_server("200 OK", ok_batch);

        let settings = AiSettings {
            profiles: vec![
                AiProfile {
                    id: "gloss_p1".into(),
                    name: "Glossary Acc 1".into(),
                    provider: "openai".into(),
                    api_key: "k1".into(),
                    base_url: url_single,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
                AiProfile {
                    id: "gloss_p2".into(),
                    name: "Glossary Acc 2".into(),
                    provider: "openai".into(),
                    api_key: "k2".into(),
                    base_url: url_worker,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
            ],
            active_profile_id: "gloss_p1".into(),
            auto_rotate: true,
            round_robin: true,
            ..Default::default()
        };
        let glossary = sample_glossary();

        let single_res = translate_with_pool_glossary(
            "[%team#1-short] activated the Release Clause.",
            "transfer",
            &AiSettings {
                round_robin: false,
                ..settings.clone()
            },
            &glossary,
        )
        .await
        .expect("glossary single translation should succeed");
        h1.join().unwrap();
        assert_eq!(single_res.translated, "[%team#1-short] đã kích hoạt Điều khoản giải phóng.");
        let req1 = cap_single.lock().unwrap().clone();
        assert!(req1.contains("Release Clause") && req1.contains("Điều khoản giải phóng"));

        let items = vec![
            (1usize, "Deep-Lying Playmaker kept a Clean Sheet.".to_string(), "match".to_string()),
            (2usize, "[%team#1-short] met the Release Clause.".to_string(), "transfer".to_string()),
        ];
        let (pairs, pid, _, _) =
            translate_chunk_for_worker(&items, &settings, &glossary, Some("gloss_p2"))
                .await
                .expect("worker chunk translation should pin to gloss_p2");
        h2.join().unwrap();
        assert_eq!(pid, "gloss_p2");
        assert_eq!(pairs.len(), 2);
        assert_eq!(pairs[1].1, "[%team#1-short] kích hoạt Điều khoản giải phóng.");
        let req2 = cap_worker.lock().unwrap().clone();
        assert!(req2.contains("Deep-Lying Playmaker"));
        assert!(req2.contains("Clean Sheet"));
        assert!(req2.contains("Release Clause"));
    }

    #[tokio::test]
    async fn polish_entry_with_pool_handles_google_only_error_and_failover_with_token_alignment() {
        // 1. Google-only must return exact Vietnamese error
        let google_only = AiSettings {
            profiles: vec![AiProfile {
                id: "only_google_polish".into(),
                name: "Google Free".into(),
                provider: "google".into(),
                api_key: String::new(),
                base_url: String::new(),
                model: String::new(),
                profile_dir: String::new(),
                enabled: true,
            }],
            active_profile_id: "only_google_polish".into(),
            ..Default::default()
        };
        let err = polish_entry_with_pool("Test", "Thử", "", &google_only, &[])
            .await
            .expect_err("Google-only should fail for 3-style polish");
        assert_eq!(
            err,
            "Tính năng Chuốt văn 3 sắc thái cần hồ sơ AI (Gemini / Codex / Claude / OpenAI), không hỗ trợ Google Translate thường."
        );

        // 2. Skips Google, fails over on 429, aligns tokens, strips ```json fences, restores tokens
        let (url_429, h1) = spawn_mock_openai_server(
            "429 Too Many Requests",
            r#"{"error":{"message":"429 rate limit"}}"#.to_string(),
        );
        let fenced_json = "```json\n{\"journalism\":\"__FMTOK0__ chính thức cập bến __FMTOK1__!\",\"compact_ui\":\"__FMTOK0__ sang __FMTOK1__\",\"faithful\":\"__FMTOK0__ đã ký hợp đồng với __FMTOK1__.\"}\n```";
        let ok_body = json!({
            "choices": [{ "message": { "content": fenced_json } }]
        })
        .to_string();
        let (url_ok, cap_ok, h2) = spawn_mock_openai_capture_server("200 OK", ok_body);

        let settings = AiSettings {
            profiles: vec![
                AiProfile {
                    id: "polish_google_skip".into(),
                    name: "Google Free".into(),
                    provider: "google".into(),
                    api_key: String::new(),
                    base_url: String::new(),
                    model: String::new(),
                    profile_dir: String::new(),
                    enabled: true,
                },
                AiProfile {
                    id: "polish_429_acc".into(),
                    name: "Polish 429".into(),
                    provider: "openai".into(),
                    api_key: "k1".into(),
                    base_url: url_429,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
                AiProfile {
                    id: "polish_ok_acc".into(),
                    name: "Polish Backup".into(),
                    provider: "openai".into(),
                    api_key: "k2".into(),
                    base_url: url_ok,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
            ],
            active_profile_id: "polish_google_skip".into(),
            auto_rotate: true,
            round_robin: false,
            ..Default::default()
        };

        let res = polish_entry_with_pool(
            "[%person#1-surname] has signed for [%team#1-short].",
            "[%team#1-short] vừa chiêu mộ [%person#1-surname].",
            "transfer news",
            &settings,
            &sample_glossary(),
        )
        .await
        .expect("polish should skip google and fail over from 429 to backup");

        h1.join().unwrap();
        h2.join().unwrap();

        assert_eq!(res.profile_name, "Polish Backup");
        assert_eq!(res.suggestions.len(), 3);
        assert_eq!(res.suggestions[0].style, "journalism");
        assert_eq!(res.suggestions[0].label, "Báo thể thao");
        assert_eq!(
            res.suggestions[0].text,
            "[%person#1-surname] chính thức cập bến [%team#1-short]!"
        );
        assert_eq!(res.suggestions[1].style, "compact_ui");
        assert_eq!(res.suggestions[1].label, "Gọn nhẹ UI");
        assert_eq!(res.suggestions[1].text, "[%person#1-surname] sang [%team#1-short]");
        assert_eq!(res.suggestions[2].style, "faithful");
        assert_eq!(res.suggestions[2].label, "Sát nghĩa gốc");

        // Verify current_vi aligned [%team#1-short] -> __FMTOK1__ and [%person#1-surname] -> __FMTOK0__
        let sent_body = cap_ok.lock().unwrap().clone();
        assert!(sent_body.contains("__FMTOK1__ vừa chiêu mộ __FMTOK0__"));

        clear_profile_cooldown("polish_429_acc");
    }

    #[tokio::test]
    async fn repair_broken_tokens_with_pool_repairs_and_verifies_qa() {
        let (url_429, h1) = spawn_mock_openai_server(
            "429 Too Many Requests",
            r#"{"error":{"message":"RESOURCE_EXHAUSTED"}}"#.to_string(),
        );
        let ok_body = json!({
            "choices": [{
                "message": {
                    "content": "\"[%person#1-surname] đã ghi bàn cho [%team#1-short]!\""
                }
            }]
        })
        .to_string();
        let (url_ok, cap_ok, h2) = spawn_mock_openai_capture_server("200 OK", ok_body);

        let settings = AiSettings {
            profiles: vec![
                AiProfile {
                    id: "repair_429_acc".into(),
                    name: "Repair 429".into(),
                    provider: "openai".into(),
                    api_key: "k1".into(),
                    base_url: url_429,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
                AiProfile {
                    id: "repair_ok_acc".into(),
                    name: "Repair Backup".into(),
                    provider: "openai".into(),
                    api_key: "k2".into(),
                    base_url: url_ok,
                    model: "m".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
            ],
            active_profile_id: "repair_429_acc".into(),
            auto_rotate: true,
            round_robin: false,
            ..Default::default()
        };

        let outcome = repair_broken_tokens_with_pool(
            "[%person#1-surname] scored for [%team#1-short]!",
            "[%person#1-surname đã ghi bàn cho [%club#99]!",
            "match commentary",
            &["[%team#1-short]".into()],
            &["[%club#99]".into()],
            &["Thẻ biến [%...] chưa đóng dấu ']' hoặc bị lồng sai.".into()],
            &settings,
            &sample_glossary(),
        )
        .await
        .expect("repair should fail over and succeed");

        h1.join().unwrap();
        h2.join().unwrap();

        assert_eq!(outcome.profile_name, "Repair Backup");
        assert_eq!(
            outcome.repaired_vi,
            "[%person#1-surname] đã ghi bàn cho [%team#1-short]!"
        );
        assert!(outcome.qa_passed, "QA must pass after valid repair");

        let sent_body = cap_ok.lock().unwrap().clone();
        assert!(sent_body.contains("[%team#1-short]"));
        assert!(sent_body.contains("[%club#99]"));

        // Also test qa_passed == false when LLM still returns a broken token
        let bad_body = json!({
            "choices": [{
                "message": {
                    "content": "[%person#1-surname] đã ghi bàn!"
                }
            }]
        })
        .to_string();
        let (url_bad, h3) = spawn_mock_openai_server("200 OK", bad_body);
        let bad_settings = AiSettings {
            profiles: vec![AiProfile {
                id: "repair_bad_acc".into(),
                name: "Repair Bad".into(),
                provider: "openai".into(),
                api_key: "k".into(),
                base_url: url_bad,
                model: "m".into(),
                profile_dir: String::new(),
                enabled: true,
            }],
            active_profile_id: "repair_bad_acc".into(),
            ..Default::default()
        };
        let bad_outcome = repair_broken_tokens_with_pool(
            "[%person#1-surname] scored for [%team#1-short]!",
            "đã ghi bàn!",
            "",
            &["[%person#1-surname]".into(), "[%team#1-short]".into()],
            &[],
            &[],
            &bad_settings,
            &[],
        )
        .await
        .expect("repair returns outcome even when qa fails");
        h3.join().unwrap();
        assert!(!bad_outcome.qa_passed);

        clear_profile_cooldown("repair_429_acc");
    }

    #[tokio::test]
    async fn shorten_ui_text_with_pool_handles_429_failover_and_preserves_tokens() {
        let (url_429, h1) = spawn_mock_openai_server(
            "429 Too Many Requests",
            r#"{"error":{"message":"rate limit exceeded"}}"#.to_string(),
        );
        let ok_body = serde_json::json!({
            "choices": [{
                "message": {
                    "content": "Đề nghị [%person#1-surname]"
                }
            }]
        })
        .to_string();
        let (url_ok, h2) = spawn_mock_openai_server("200 OK", ok_body);

        let settings = AiSettings {
            profiles: vec![
                AiProfile {
                    id: "shorten_429_acc".into(),
                    name: "Shorten 429".into(),
                    provider: "openai".into(),
                    api_key: "k1".into(),
                    base_url: url_429,
                    model: "m1".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
                AiProfile {
                    id: "shorten_ok_acc".into(),
                    name: "Shorten Backup".into(),
                    provider: "openai".into(),
                    api_key: "k2".into(),
                    base_url: url_ok,
                    model: "m2".into(),
                    profile_dir: String::new(),
                    enabled: true,
                },
            ],
            active_profile_id: "shorten_429_acc".into(),
            auto_rotate: true,
            ..Default::default()
        };

        let out = shorten_ui_text_with_pool(
            "Offer [%person#1-surname]",
            "Gửi lời đề nghị chuyển nhượng chính thức tới [%person#1-surname]",
            "button label",
            "Nút bấm / Nhãn UI",
            14,
            &settings,
            &[],
        )
        .await
        .expect("shorten failover succeeds");

        h1.join().unwrap();
        h2.join().unwrap();

        assert_eq!(out.profile_name, "Shorten Backup");
        assert_eq!(out.repaired_vi, "Đề nghị [%person#1-surname]");
        assert!(out.qa_passed);
        clear_profile_cooldown("shorten_429_acc");
    }
}
