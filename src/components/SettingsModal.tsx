import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  Gamepad2,
  Globe,
  FolderPlus,
  KeyRound,
  Layers,
  Loader2,
  LogIn,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  AiProfile,
  AiProviderId,
  AiSettings,
  AppConfig,
  CliToolStatus,
  ProfileStatusDto,
  WorkspaceStats,
} from "../lib/types";

interface SettingsModalProps {
  open: boolean;
  asPage?: boolean;
  initialTab?: "ai" | "files";
  config: AppConfig | null;
  stats: WorkspaceStats | null;
  onClose?: () => void;
  onSaveSettings: (autoBackup: boolean, ai: AiSettings, silent?: boolean) => Promise<void>;
  onSwitchLtc: () => void;
  onSwitchEnRef: () => void;
  onSaveLtcAs: () => void;
  onExportLtf: () => void;
  onExportJsonPatch: () => void;
  onExportCsv: (filteredOnly: boolean) => void;
  onImportPatch: () => void;
  onOpenDeploy: () => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

const PROVIDER_META: Record<
  AiProviderId,
  {
    short: string;
    label: string;
    badgeCls: string;
    iconCls: string;
    isCli: boolean;
    isApi: boolean;
    envVar?: string;
    defaultModel: string;
  }
> = {
  sub_gemini: {
    short: "Gemini CLI",
    label: "Google Gemini (Acc riêng)",
    badgeCls: "bg-sky-500/18 text-sky-300",
    iconCls: "bg-sky-500/16 text-sky-300",
    isCli: true,
    isApi: false,
    envVar: "GEMINI_CLI_HOME",
    defaultModel: "",
  },
  gemini: {
    short: "Gemini API",
    label: "Google AI Studio Key",
    badgeCls: "bg-violet-500/18 text-violet-300",
    iconCls: "bg-violet-500/16 text-violet-300",
    isCli: false,
    isApi: true,
    defaultModel: "gemini-2.5-flash",
  },
  sub_codex: {
    short: "Codex CLI",
    label: "ChatGPT Plus/Pro (Codex)",
    badgeCls: "bg-emerald-500/18 text-emerald-300",
    iconCls: "bg-emerald-500/16 text-emerald-300",
    isCli: true,
    isApi: false,
    envVar: "CODEX_HOME",
    defaultModel: "",
  },
  sub_claude: {
    short: "Claude CLI",
    label: "Claude Pro/Max (CLI)",
    badgeCls: "bg-amber-500/18 text-amber-300",
    iconCls: "bg-amber-500/16 text-amber-300",
    isCli: true,
    isApi: false,
    envVar: "CLAUDE_CONFIG_DIR",
    defaultModel: "",
  },
  openai: {
    short: "Custom API",
    label: "OpenAI / DeepSeek / Local",
    badgeCls: "bg-cyan-500/18 text-cyan-300",
    iconCls: "bg-cyan-500/16 text-cyan-300",
    isCli: false,
    isApi: true,
    defaultModel: "gpt-4o-mini",
  },
  google: {
    short: "Google Free",
    label: "Google Translate Miễn phí",
    badgeCls: "bg-slate-500/18 text-[var(--text-secondary)]",
    iconCls: "bg-slate-500/16 text-[var(--text-secondary)]",
    isCli: false,
    isApi: false,
    defaultModel: "",
  },
};

function renderProviderIcon(provider: AiProviderId): React.ReactNode {
  switch (provider) {
    case "sub_gemini":
      return <Sparkles className="h-4 w-4" />;
    case "gemini":
      return <KeyRound className="h-4 w-4" />;
    case "sub_codex":
      return <Terminal className="h-4 w-4" />;
    case "sub_claude":
      return <Bot className="h-4 w-4" />;
    case "openai":
      return <Cpu className="h-4 w-4" />;
    case "google":
      return <Globe className="h-4 w-4" />;
  }
}

let profileIdSeq = 0;

function makeProfileId(provider: AiProviderId): string {
  profileIdSeq = (profileIdSeq + 1) % 10000;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${provider}_${Date.now().toString(36)}_${profileIdSeq}_${rand}`;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  asPage = false,
  initialTab = "ai",
  config,
  stats,
  onClose,
  onSaveSettings,
  onSwitchLtc,
  onSwitchEnRef,
  onSaveLtcAs,
  onExportLtf,
  onExportJsonPatch,
  onExportCsv,
  onImportPatch,
  onOpenDeploy,
  onNotify,
}) => {
  const [tab, setTab] = useState<"ai" | "files">(initialTab);
  const [autoBackup, setAutoBackup] = useState(true);
  const [ai, setAi] = useState<AiSettings>({
    provider: "google",
    api_key: "",
    base_url: "https://api.openai.com/v1",
    model: "gemini-2.5-flash",
    custom_prompt: "",
    profiles: [],
    active_profile_id: "",
    auto_rotate: true,
    round_robin: false,
  });
  const [selectedId, setSelectedId] = useState<string>("");
  const [cliTools, setCliTools] = useState<CliToolStatus[]>([]);
  const [statuses, setStatuses] = useState<ProfileStatusDto[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [bulkExpanded, setBulkExpanded] = useState(false);
  const [bulkCliCountText, setBulkCliCountText] = useState<string>("3");
  const [bulkCliPrefix, setBulkCliPrefix] = useState<string>("Gemini Acc");
  const [bulkCreatingCli, setBulkCreatingCli] = useState(false);
  const [bulkKeysText, setBulkKeysText] = useState<string>("");
  const [bulkImportingKeys, setBulkImportingKeys] = useState(false);
  const wasOpenRef = useRef(false);
  const hydratedConfigRef = useRef(false);
  const aiRef = useRef<AiSettings>(ai);
  const autoBackupRef = useRef<boolean>(autoBackup);
  autoBackupRef.current = autoBackup;
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const testReqIdRef = useRef<number>(0);
  const selectedIdRef = useRef<string>(selectedId);
  selectedIdRef.current = selectedId;

  const commitAiUpdate = (mutator: (prev: AiSettings) => AiSettings): AiSettings => {
    const next = mutator(aiRef.current);
    aiRef.current = next;
    setAi(next);
    return next;
  };

  const enqueueSilentSave = (): Promise<void> => {
    const task = saveChainRef.current.then(
      () => onSaveSettings(autoBackupRef.current, aiRef.current, true),
      () => onSaveSettings(autoBackupRef.current, aiRef.current, true)
    );
    saveChainRef.current = task.catch(() => {});
    return task;
  };

  const selectProfile = (id: string) => {
    selectedIdRef.current = id;
    setSelectedId(id);
    setTestResult(null);
    setShowKey(false);
    testReqIdRef.current += 1;
    setTesting(false);
  };

  const refreshSystemStatus = async () => {
    setRefreshing(true);
    try {
      const [clis, st] = await Promise.all([
        api.detectCliTools(),
        api.getAiProfilesStatus(),
      ]);
      setCliTools(clis);
      setStatuses(st);
    } catch {
      // ignore
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      hydratedConfigRef.current = false;
      testReqIdRef.current += 1;
      setTesting(false);
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setTab(initialTab);
      if (config) {
        hydratedConfigRef.current = true;
        setAutoBackup(config.auto_backup);
        autoBackupRef.current = config.auto_backup;
        aiRef.current = config.ai;
        setAi(config.ai);
        const initialSelected =
          config.ai.active_profile_id || config.ai.profiles[0]?.id || "";
        selectedIdRef.current = initialSelected;
        setSelectedId(initialSelected);
      }
      testReqIdRef.current += 1;
      setTesting(false);
      setTestResult(null);
      setShowKey(false);
      refreshSystemStatus();
    } else if (!hydratedConfigRef.current && config) {
      hydratedConfigRef.current = true;
      setAutoBackup(config.auto_backup);
      autoBackupRef.current = config.auto_backup;
      aiRef.current = config.ai;
      setAi(config.ai);
      const initialSelected =
        config.ai.active_profile_id || config.ai.profiles[0]?.id || "";
      selectedIdRef.current = initialSelected;
      setSelectedId(initialSelected);
    }
  }, [open, initialTab, config]);

  useEffect(() => {
    if (asPage && open) {
      setTab(initialTab);
    }
  }, [asPage, open, initialTab]);

  const statusMap = useMemo(() => {
    const map = new Map<string, ProfileStatusDto>();
    for (const s of statuses) map.set(s.id, s);
    return map;
  }, [statuses]);

  const cliMap = useMemo(() => {
    const map = new Map<AiProviderId, CliToolStatus>();
    for (const c of cliTools) map.set(c.id, c);
    return map;
  }, [cliTools]);

  if (!open) return null;

  const selectedProfile =
    ai.profiles.find((p) => p.id === selectedId) ?? ai.profiles[0] ?? null;
  selectedIdRef.current = selectedProfile?.id ?? selectedId;

  const updateProfile = (id: string, patch: Partial<AiProfile>) => {
    commitAiUpdate((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const handleAddProfile = async (provider: AiProviderId) => {
    const id = makeProfileId(provider);

    let profileDir = "";
    if (PROVIDER_META[provider].isCli) {
      try {
        profileDir = await api.createAiProfileDir(provider, id);
      } catch (err) {
        onNotify(String(err), "error");
      }
    }

    let createdName = "";
    commitAiUpdate((prev) => {
      const sameCount = prev.profiles.filter((p) => p.provider === provider).length + 1;
      createdName =
        provider === "sub_gemini"
          ? `Gemini Acc ${sameCount}`
          : provider === "gemini"
          ? `Gemini API #${sameCount}`
          : provider === "sub_codex"
          ? `ChatGPT Sub #${sameCount}`
          : provider === "sub_claude"
          ? `Claude Sub #${sameCount}`
          : provider === "openai"
          ? `Custom API #${sameCount}`
          : `Google Free #${sameCount}`;

      const newProfile: AiProfile = {
        id,
        name: createdName,
        provider,
        api_key: "",
        base_url: provider === "openai" ? "https://api.openai.com/v1" : "",
        model: PROVIDER_META[provider].defaultModel,
        profile_dir: profileDir,
        enabled: true,
      };

      return {
        ...prev,
        profiles: [...prev.profiles, newProfile],
        active_profile_id: prev.active_profile_id || id,
      };
    });

    selectProfile(id);
    await enqueueSilentSave();
    await refreshSystemStatus();
    onNotify(`Đã thêm hồ sơ "${createdName}"`, "success");
  };

  const handleBulkCreateGeminiCli = async () => {
    if (bulkCreatingCli) return;
    const count = Math.max(2, Math.min(10, parseInt(bulkCliCountText, 10) || 3));
    setBulkCliCountText(String(count));
    const prefix = bulkCliPrefix.trim() || "Gemini Acc";
    setBulkCreatingCli(true);
    try {
      const provisioned: { id: string; profileDir: string }[] = [];
      for (let i = 1; i <= count; i++) {
        const id = makeProfileId("sub_gemini");
        let profileDir = "";
        try {
          profileDir = await api.createAiProfileDir("sub_gemini", id);
        } catch (err) {
          onNotify(`Lỗi tạo thư mục cho hồ sơ #${i}: ${String(err)}`, "error");
        }
        provisioned.push({ id, profileDir });
      }

      let created: AiProfile[] = [];
      commitAiUpdate((prev) => {
        const existingCount = prev.profiles.filter((p) => p.provider === "sub_gemini").length;
        created = provisioned.map((item, idx) => ({
          id: item.id,
          name: `${prefix} ${existingCount + idx + 1}`,
          provider: "sub_gemini",
          api_key: "",
          base_url: "",
          model: PROVIDER_META.sub_gemini.defaultModel,
          profile_dir: item.profileDir,
          enabled: true,
        }));
        return {
          ...prev,
          profiles: [...prev.profiles, ...created],
          active_profile_id: prev.active_profile_id || created[0]?.id || "",
        };
      });

      if (created[0]) selectProfile(created[0].id);
      await enqueueSilentSave();
      await refreshSystemStatus();
      onNotify(
        `Đã tạo nhanh ${created.length} hồ sơ Gemini CLI tách biệt!`,
        "success"
      );
    } finally {
      setBulkCreatingCli(false);
    }
  };

  const handleBulkImportGeminiKeys = async () => {
    if (bulkImportingKeys) return;
    const rawLines = bulkKeysText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) {
      onNotify("Hãy dán ít nhất 1 dòng Gemini API Key trước khi nhập.", "info");
      return;
    }

    setBulkImportingKeys(true);
    try {
      const parsed: { customName: string; keyVal: string }[] = [];
      for (const line of rawLines) {
        let customName = "";
        let keyVal = line;
        const pipeIdx = line.indexOf("|");
        if (pipeIdx !== -1) {
          customName = line.slice(0, pipeIdx).trim();
          keyVal = line.slice(pipeIdx + 1).trim();
        }
        if (!keyVal) continue;
        parsed.push({ customName, keyVal });
      }

      if (parsed.length === 0) {
        onNotify("Không tìm thấy API Key hợp lệ nào trong nội dung đã dán.", "error");
        return;
      }

      let created: AiProfile[] = [];
      commitAiUpdate((prev) => {
        const existingCount = prev.profiles.filter((p) => p.provider === "gemini").length;
        created = parsed.map((item, idx) => ({
          id: makeProfileId("gemini"),
          name: item.customName || `Gemini API #${existingCount + idx + 1}`,
          provider: "gemini",
          api_key: item.keyVal,
          base_url: "",
          model: PROVIDER_META.gemini.defaultModel,
          profile_dir: "",
          enabled: true,
        }));
        return {
          ...prev,
          profiles: [...prev.profiles, ...created],
          active_profile_id: prev.active_profile_id || created[0]?.id || "",
        };
      });

      selectProfile(created[0].id);
      setBulkKeysText("");
      await enqueueSilentSave();
      await refreshSystemStatus();
      onNotify(
        `Đã nhập ${created.length} Gemini API Key vào pool xoay vòng!`,
        "success"
      );
    } finally {
      setBulkImportingKeys(false);
    }
  };

  const handleDeleteProfile = (id: string) => {
    if (aiRef.current.profiles.length <= 1) return;
    let nextSelected = selectedIdRef.current;
    commitAiUpdate((prev) => {
      if (prev.profiles.length <= 1) return prev;
      const remaining = prev.profiles.filter((p) => p.id !== id);
      const nextActive =
        prev.active_profile_id === id ? remaining[0]?.id ?? "" : prev.active_profile_id;
      if (selectedIdRef.current === id) {
        nextSelected = remaining[0]?.id ?? "";
      }
      return {
        ...prev,
        profiles: remaining,
        active_profile_id: nextActive,
      };
    });
    selectProfile(nextSelected);
  };

  const handleProvisionDir = async (profile: AiProfile) => {
    try {
      const dir = await api.createAiProfileDir(profile.provider, profile.id);
      updateProfile(profile.id, { profile_dir: dir });
      onNotify("Đã tạo thư mục hồ sơ tách biệt mới", "success");
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  const handlePickProfileDir = async (profile: AiProfile) => {
    const picked = await api.pickDirectory(
      `Chọn thư mục tách phiên cho ${profile.name}`
    );
    if (!picked) return;
    updateProfile(profile.id, { profile_dir: picked });
  };

  const handleLaunchLogin = async (profile: AiProfile) => {
    try {
      await enqueueSilentSave();
      const msg = await api.launchAiProfileLogin(profile);
      onNotify(msg, "info");
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  const handleInstallCli = async (provider: AiProviderId) => {
    try {
      const msg = await api.installAiCli(provider);
      onNotify(msg, "info");
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  const handleResetCooldown = async (profileId: string) => {
    await api.resetAiProfileCooldown(profileId);
    await refreshSystemStatus();
    onNotify("Đã xóa trạng thái nghỉ (cooldown) của tài khoản", "info");
  };

  const handleTest = async () => {
    if (!selectedProfile) return;
    const reqId = ++testReqIdRef.current;
    const testedId = selectedProfile.id;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testProfileTranslate(
        selectedProfile,
        aiRef.current.custom_prompt
      );
      if (testReqIdRef.current === reqId && selectedIdRef.current === testedId) {
        setTestResult({ ok: true, text: res });
      }
      await refreshSystemStatus();
    } catch (err) {
      if (testReqIdRef.current === reqId && selectedIdRef.current === testedId) {
        setTestResult({ ok: false, text: String(err) });
      }
    } finally {
      if (testReqIdRef.current === reqId) {
        setTesting(false);
      }
    }
  };

  const handleSave = async () => {
    const normalized = commitAiUpdate((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.name.trim() ? p : { ...p, name: PROVIDER_META[p.provider].short }
      ),
    }));
    await saveChainRef.current;
    await onSaveSettings(autoBackupRef.current, normalized, false);
    if (!asPage) {
      onClose?.();
    }
  };

  const clampedBulkCliCount = Math.max(
    2,
    Math.min(10, parseInt(bulkCliCountText, 10) || 3)
  );

  const enabledCount = ai.profiles.filter((p) => p.enabled).length;
  const selectedMeta = selectedProfile ? PROVIDER_META[selectedProfile.provider] : null;
  const selectedStatus = selectedProfile ? statusMap.get(selectedProfile.id) : null;
  const selectedCliTool = selectedProfile ? cliMap.get(selectedProfile.provider) : null;

  const panelContent = (
    <div
      onClick={asPage ? undefined : (e) => e.stopPropagation()}
      className={
        asPage
          ? "flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-canvas)]"
          : "animate-fade-slide flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      }
    >
      {/* Top Header + Clean Tonal Tab Switcher (Unified Studio Header) */}
      <div
        className={`bg-[var(--bg-surface)] shadow-[inset_0_-1px_0_0_var(--hairline)] ${
          asPage ? "px-4 py-2.5" : "px-5 py-3"
        }`}
      >
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/16 text-emerald-400">
              <Settings className="h-3.5 w-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold leading-tight text-[var(--text-primary)]">
                Cài đặt Studio &amp; Kho tài khoản AI đa luồng
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Quản lý nhiều tài khoản Google Gemini, Codex, Claude &amp; API Key · Tự xoay vòng khi hết quota
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-xl bg-[var(--bg-input)] p-1">
              <button
                onClick={() => setTab("ai")}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  tab === "ai"
                    ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Users className={`h-3.5 w-3.5 ${tab === "ai" ? "text-emerald-400" : ""}`} />
                <span>Tài khoản AI ({ai.profiles.length})</span>
              </button>
              <button
                onClick={() => setTab("files")}
                className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  tab === "files"
                    ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <FolderOpen className={`h-3.5 w-3.5 ${tab === "files" ? "text-emerald-400" : ""}`} />
                <span>Tệp &amp; Sao lưu</span>
              </button>
            </div>

            {!asPage && (
              <button
                onClick={onClose}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Body (Compact Full-Width) */}
      <div
        className={`studio-scroll flex-1 overflow-y-auto ${
          asPage ? "px-4 py-3" : "p-4"
        }`}
      >
        <div className="w-full">
          {tab === "ai" ? (
            <div className="space-y-2.5">
              {/* CLI Installation Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-card)] px-3.5 py-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold text-[var(--text-secondary)]">
                    <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                    <span>CLI chính chủ trên máy:</span>
                  </span>
                  {cliTools.map((tool) => (
                    <div
                      key={tool.id}
                      className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2 py-1"
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          tool.installed ? "bg-emerald-400" : "bg-slate-500"
                        }`}
                      />
                      <span className="font-medium text-[var(--text-primary)]">
                        {tool.id === "sub_gemini"
                          ? "Gemini CLI"
                          : tool.id === "sub_codex"
                          ? "Codex CLI"
                          : "Claude CLI"}
                      </span>
                      {tool.installed ? (
                        <span className="text-[10px] text-emerald-400">Đã cài</span>
                      ) : (
                        <button
                          onClick={() => handleInstallCli(tool.id)}
                          title={`Mở terminal chạy npm install -g cho ${tool.name}`}
                          className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 transition hover:bg-sky-500/32"
                        >
                          Cài ngay
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <button
                  onClick={refreshSystemStatus}
                  disabled={refreshing}
                  className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
                  <span>Quét lại</span>
                </button>
              </div>

              {/* Quick Add Account Buttons */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Thêm nhanh:
                </span>
                {(
                  [
                    {
                      id: "sub_gemini",
                      label: "Gemini CLI (Acc Google)",
                      cls: "bg-sky-500/16 text-sky-300 hover:bg-sky-500/26",
                    },
                    {
                      id: "gemini",
                      label: "Gemini API Key",
                      cls: "bg-violet-500/16 text-violet-300 hover:bg-violet-500/26",
                    },
                    {
                      id: "sub_codex",
                      label: "Codex CLI (ChatGPT)",
                      cls: "bg-emerald-500/16 text-emerald-300 hover:bg-emerald-500/26",
                    },
                    {
                      id: "sub_claude",
                      label: "Claude CLI",
                      cls: "bg-amber-500/16 text-amber-300 hover:bg-amber-500/26",
                    },
                    {
                      id: "openai",
                      label: "OpenAI / Custom API",
                      cls: "bg-cyan-500/16 text-cyan-300 hover:bg-cyan-500/26",
                    },
                    {
                      id: "google",
                      label: "Google Free",
                      cls: "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]",
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    onClick={() => handleAddProfile(item.id)}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${item.cls}`}
                  >
                    <Plus className="h-3 w-3" />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              {/* Collapsible Bulk-Add Multi-Account / Multi-Key Panel */}
              <div className="rounded-xl bg-[var(--bg-card)] px-3.5 py-2">
                <button
                  type="button"
                  onClick={() => setBulkExpanded((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <span className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                    <Layers className="h-3.5 w-3.5 text-sky-400" />
                    <span>Thêm hàng loạt nhiều acc Google / API Key</span>
                    <span className="rounded-md bg-sky-500/16 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                      Siêu tốc
                    </span>
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    <span>{bulkExpanded ? "Thu gọn" : "Mở rộng"}</span>
                    {bulkExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>

                {bulkExpanded && (
                  <div className="animate-fade-slide mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                    {/* Bulk Create N Gemini CLI Profiles */}
                    <div className="space-y-2.5 rounded-xl bg-[var(--bg-elevated)]/60 p-3.5 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-sky-300">
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Tạo nhanh N hồ sơ Gemini CLI</span>
                      </div>
                      <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                        Tự tạo sẵn N thư mục tách phiên độc lập để đăng nhập nhiều acc Google chạy đa luồng.
                      </p>

                      <div className="flex flex-wrap items-center gap-1">
                        {[2, 3, 4, 5, 6, 8, 10].map((n) => (
                          <button
                            key={n}
                            type="button"
                            disabled={bulkCreatingCli}
                            onClick={() => setBulkCliCountText(String(n))}
                            className={`tabular-nums rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                              bulkCliCountText.trim() === String(n)
                                ? "bg-[var(--bg-active)] text-emerald-400"
                                : "bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={2}
                          max={10}
                          value={bulkCliCountText}
                          disabled={bulkCreatingCli}
                          onChange={(e) => setBulkCliCountText(e.target.value)}
                          onBlur={() => {
                            const clamped = Math.max(
                              2,
                              Math.min(10, parseInt(bulkCliCountText, 10) || 3)
                            );
                            setBulkCliCountText(String(clamped));
                          }}
                          className="tabular-nums h-7 w-14 rounded-lg bg-[var(--bg-input)] px-2 text-center text-[11px] font-semibold text-[var(--text-primary)] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[10.5px] text-[var(--text-muted)]">
                          Tiền tố tên gợi nhớ (tùy chọn)
                        </label>
                        <input
                          type="text"
                          value={bulkCliPrefix}
                          disabled={bulkCreatingCli}
                          onChange={(e) => setBulkCliPrefix(e.target.value)}
                          placeholder="Gemini Acc"
                          className="h-8.5 w-full rounded-xl bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:shadow-[0_0_0_2px_rgba(56,189,248,0.3)] focus:outline-none"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleBulkCreateGeminiCli}
                        disabled={bulkCreatingCli}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-500/22 px-3 py-2 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/32 disabled:opacity-45"
                      >
                        {bulkCreatingCli ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {bulkCreatingCli
                            ? "Đang khởi tạo..."
                            : `Tạo ${clampedBulkCliCount} hồ sơ ngay`}
                        </span>
                      </button>
                    </div>

                    {/* Bulk Paste Multiple Gemini API Keys */}
                    <div className="space-y-2.5 rounded-xl bg-[var(--bg-elevated)]/60 p-3.5 text-xs">
                      <div className="flex items-center gap-1.5 font-semibold text-violet-300">
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Dán nhiều Gemini API Key (mỗi dòng 1 key)</span>
                      </div>
                      <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                        Hỗ trợ định dạng <code className="font-mono text-violet-300">AIza...</code> hoặc{" "}
                        <code className="font-mono text-violet-300">Tên gợi nhớ | AIza...</code>
                      </p>

                      <textarea
                        rows={4}
                        value={bulkKeysText}
                        disabled={bulkImportingKeys}
                        onChange={(e) => setBulkKeysText(e.target.value)}
                        placeholder={"AIzaSyD...\nKey phụ 1 | AIzaSyB...\nKey phụ 2 | AIzaSyC..."}
                        className="studio-scroll w-full resize-none rounded-xl bg-[var(--bg-input)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(167,139,250,0.3)] focus:outline-none"
                      />

                      <button
                        type="button"
                        onClick={handleBulkImportGeminiKeys}
                        disabled={bulkImportingKeys || !bulkKeysText.trim()}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-violet-500/22 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/32 disabled:opacity-45"
                      >
                        {bulkImportingKeys ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {bulkImportingKeys ? "Đang nhập..." : "Nhập tất cả Key"}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Main Split: Profile Pool List <-> Selected Profile Inspector */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                {/* Left: Accounts List */}
                <div className="flex flex-col rounded-2xl bg-[var(--bg-card)] p-3 lg:col-span-5">
                  <div className="mb-2 flex items-center justify-between gap-2 px-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Danh sách hồ sơ
                      </span>
                      <span className="tabular-nums rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                        {enabledCount}/{ai.profiles.length} bật
                      </span>
                    </div>
                    <span className="text-[10.5px] text-[var(--text-muted)]">
                      Xoay vòng
                    </span>
                  </div>

                  <div
                    className={`studio-scroll space-y-1 overflow-y-auto ${
                      asPage ? "max-h-[440px]" : "max-h-[340px]"
                    }`}
                  >
                    {ai.profiles.map((p) => {
                      const meta = PROVIDER_META[p.provider];
                      const st = statusMap.get(p.id);
                      const isSelected = selectedProfile?.id === p.id;
                      const isActive = ai.active_profile_id === p.id;
                      const cooling = (st?.cooldown_secs ?? 0) > 0;
                      const ready = meta.isApi
                        ? p.api_key.trim().length > 0
                        : st
                        ? st.logged_in
                        : p.provider === "google";

                      return (
                        <div
                          key={p.id}
                          onClick={() => {
                            if (p.id !== selectedProfile?.id) {
                              selectProfile(p.id);
                            }
                          }}
                          className={`group relative flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${
                            isSelected
                              ? "bg-[var(--bg-active)]"
                              : "bg-transparent hover:bg-[var(--bg-hover)]"
                          } ${!p.enabled ? "opacity-55" : ""}`}
                        >
                          {/* Provider Avatar + Status Dot */}
                          <div
                            className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.iconCls}`}
                          >
                            {renderProviderIcon(p.provider)}
                            <span
                              title={
                                cooling
                                  ? `Đang tạm nghỉ ${st?.cooldown_secs}s`
                                  : ready
                                  ? "Sẵn sàng"
                                  : meta.isApi
                                  ? "Thiếu API Key"
                                  : "Chưa đăng nhập"
                              }
                              className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full shadow-[0_0_0_2px_var(--bg-card)] ${
                                cooling
                                  ? "bg-amber-400"
                                  : ready
                                  ? "bg-emerald-400"
                                  : "bg-rose-400"
                              }`}
                            />
                          </div>

                          {/* Profile Name & Clean Metadata */}
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">
                                {p.name.trim() || meta.short}
                              </span>
                              {isActive && (
                                <span className="shrink-0 rounded-full bg-emerald-500/18 px-1.5 py-[1px] text-[9.5px] font-semibold leading-tight text-emerald-300">
                                  Đang dùng
                                </span>
                              )}
                            </div>

                            <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] leading-tight text-[var(--text-muted)]">
                              <span className="truncate font-medium text-[var(--text-secondary)]">
                                {meta.short}
                              </span>
                              {p.model.trim() && (
                                <>
                                  <span className="opacity-40">·</span>
                                  <span className="truncate font-mono text-[10px]">
                                    {p.model.trim()}
                                  </span>
                                </>
                              )}
                              {cooling ? (
                                <>
                                  <span className="opacity-40">·</span>
                                  <span className="tabular-nums shrink-0 font-medium text-amber-400">
                                    Nghỉ {st?.cooldown_secs}s
                                  </span>
                                </>
                              ) : !ready ? (
                                <>
                                  <span className="opacity-40">·</span>
                                  <span className="shrink-0 font-medium text-rose-400">
                                    {meta.isApi ? "Thiếu Key" : "Chưa login"}
                                  </span>
                                </>
                              ) : null}
                              {(st?.used_count ?? 0) > 0 && (
                                <>
                                  <span className="opacity-40">·</span>
                                  <span className="tabular-nums shrink-0">
                                    {st?.used_count} câu
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Enable in Rotation Switch */}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={p.enabled}
                            onClick={(e) => {
                              e.stopPropagation();
                              updateProfile(p.id, { enabled: !p.enabled });
                            }}
                            title={
                              p.enabled
                                ? "Đang bật trong pool xoay vòng (nhấp để tắt)"
                                : "Đang tắt khỏi pool xoay vòng (nhấp để bật)"
                            }
                            className={`relative h-[18px] w-8 shrink-0 rounded-full transition-colors ${
                              p.enabled ? "bg-emerald-500" : "bg-slate-500/35"
                            }`}
                          >
                            <span
                              className={`absolute top-[2px] left-[2px] h-[14px] w-[14px] rounded-full bg-white transition-transform ${
                                p.enabled ? "translate-x-[14px]" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Subtle Pool Status Footer */}
                  <div className="mt-auto pt-2.5">
                    <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-surface)]/80 px-3 py-2 text-[11px] text-[var(--text-muted)]">
                      <Shuffle className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="truncate">
                        {enabledCount > 1
                          ? `Pool đang bật ${enabledCount} hồ sơ — tự xoay vòng khi chạm hạn mức`
                          : enabledCount === 1
                          ? "Đang bật 1 hồ sơ · Bật thêm hồ sơ khác để xoay vòng"
                          : "Chưa bật hồ sơ nào trong pool xoay vòng"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Selected Profile Editor */}
                <div className="flex flex-col justify-between rounded-2xl bg-[var(--bg-card)] p-3.5 lg:col-span-7">
                  {selectedProfile && selectedMeta ? (
                    <div className="space-y-2.5 text-xs">
                      {/* Profile Header Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded-lg px-2 py-0.5 text-[10.5px] font-bold ${selectedMeta.badgeCls}`}
                          >
                            {selectedMeta.short}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {selectedMeta.label}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {ai.active_profile_id !== selectedProfile.id ? (
                            <button
                              onClick={() =>
                                commitAiUpdate((prev) => ({
                                  ...prev,
                                  active_profile_id: selectedProfile.id,
                                }))
                              }
                              className="flex items-center gap-1 rounded-lg bg-emerald-500/18 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/28"
                            >
                              <Check className="h-3 w-3" />
                              <span>Chọn làm chính</span>
                            </button>
                          ) : (
                            <span className="flex items-center gap-1 rounded-lg bg-emerald-500/14 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Tài khoản mặc định</span>
                            </span>
                          )}

                          {ai.profiles.length > 1 && (
                            <button
                              onClick={() => handleDeleteProfile(selectedProfile.id)}
                              title="Xóa hồ sơ này"
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-muted)] transition hover:bg-rose-500/20 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Cooldown Banner if active */}
                      {(selectedStatus?.cooldown_secs ?? 0) > 0 && (
                        <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-500/14 px-3 py-2 text-[11.5px] text-amber-200">
                          <span>
                            Đang tạm nghỉ{" "}
                            <strong className="tabular-nums">
                              {selectedStatus?.cooldown_secs}s
                            </strong>{" "}
                            do chạm giới hạn 429/Quota.
                          </span>
                          <button
                            onClick={() => handleResetCooldown(selectedProfile.id)}
                            className="flex shrink-0 items-center gap-1 rounded-lg bg-amber-500/24 px-2 py-1 text-[10.5px] font-semibold text-amber-100 hover:bg-amber-500/36"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Bỏ nghỉ ngay</span>
                          </button>
                        </div>
                      )}

                      {/* Display Name */}
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                          Tên gợi nhớ (hiển thị trên thanh chuyển nhanh)
                        </label>
                        <input
                          type="text"
                          value={selectedProfile.name}
                          onChange={(e) =>
                            updateProfile(selectedProfile.id, { name: e.target.value })
                          }
                          placeholder="VD: Gemini Acc Chính, Gemini Acc 2..."
                          className="h-9 w-full rounded-xl bg-[var(--bg-input)] px-3 text-xs font-medium text-[var(--text-primary)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.3)] focus:outline-none"
                        />
                      </div>

                      {/* CLI Isolated Profile Section */}
                      {selectedMeta.isCli && (
                        <div className="space-y-3 rounded-xl bg-[var(--bg-elevated)]/65 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                              Tách phiên đăng nhập độc lập (
                              <code className="font-mono text-sky-300">
                                {selectedMeta.envVar}
                              </code>
                              )
                            </span>
                            {selectedCliTool && !selectedCliTool.installed ? (
                              <button
                                onClick={() =>
                                  handleInstallCli(selectedProfile.provider)
                                }
                                className="rounded-lg bg-sky-500/22 px-2 py-0.5 text-[10.5px] font-semibold text-sky-200 hover:bg-sky-500/32"
                              >
                                Cài {selectedMeta.short} trước
                              </button>
                            ) : (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                  selectedStatus?.logged_in
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-amber-500/18 text-amber-300"
                                }`}
                              >
                                {selectedStatus?.logged_in
                                  ? "Đã có phiên đăng nhập"
                                  : "Chưa đăng nhập trong thư mục này"}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={selectedProfile.profile_dir}
                              onChange={(e) =>
                                updateProfile(selectedProfile.id, {
                                  profile_dir: e.target.value,
                                })
                              }
                              placeholder="Để trống để dùng acc mặc định của máy, hoặc tạo thư mục riêng"
                              className="h-8.5 min-w-0 flex-1 rounded-lg bg-[var(--bg-input)] px-2.5 font-mono text-[11px] text-[var(--text-primary)] focus:outline-none"
                            />
                            <button
                              onClick={() => handlePickProfileDir(selectedProfile)}
                              title="Chọn thư mục có sẵn"
                              className="flex h-8.5 shrink-0 items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                            </button>
                            <button
                              onClick={() => handleProvisionDir(selectedProfile)}
                              title="Tự tạo thư mục hồ sơ tách biệt mới"
                              className="flex h-8.5 shrink-0 items-center gap-1 rounded-lg bg-[var(--bg-input)] px-2.5 text-[11px] text-sky-300 hover:bg-sky-500/18"
                            >
                              <FolderPlus className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => handleLaunchLogin(selectedProfile)}
                              className="flex items-center gap-1.5 rounded-xl bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/32"
                            >
                              <LogIn className="h-3.5 w-3.5" />
                              <span>Đăng nhập tài khoản (Mở Terminal)</span>
                            </button>
                            <span className="text-[10.5px] text-[var(--text-muted)]">
                              Mỗi hồ sơ đăng nhập 1 tài khoản Google / OpenAI / Claude khác nhau
                            </span>
                          </div>
                        </div>
                      )}

                      {/* API Key Section */}
                      {selectedMeta.isApi && (
                        <div className="space-y-2.5">
                          <div>
                            <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)]">
                              <span className="flex items-center gap-1">
                                <KeyRound className="h-3 w-3 text-violet-400" />
                                <span>API Key</span>
                              </span>
                              {selectedProfile.provider === "gemini" && (
                                <span className="text-[10px] text-[var(--text-muted)]">
                                  Tạo miễn phí tại aistudio.google.com/apikey
                                </span>
                              )}
                            </label>
                            <div className="relative flex items-center">
                              <input
                                type={showKey ? "text" : "password"}
                                value={selectedProfile.api_key}
                                onChange={(e) =>
                                  updateProfile(selectedProfile.id, {
                                    api_key: e.target.value,
                                  })
                                }
                                placeholder={
                                  selectedProfile.provider === "gemini"
                                    ? "AIzaSy..."
                                    : "sk-..."
                                }
                                className="h-9 w-full rounded-xl bg-[var(--bg-input)] pr-9 pl-3 font-mono text-xs text-[var(--text-primary)] focus:shadow-[0_0_0_2px_rgba(167,139,250,0.3)] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowKey((v) => !v)}
                                className="absolute right-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              >
                                {showKey ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          {selectedProfile.provider === "openai" && (
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                                Base URL (OpenAI / DeepSeek / Groq / Ollama)
                              </label>
                              <input
                                type="text"
                                value={selectedProfile.base_url}
                                onChange={(e) =>
                                  updateProfile(selectedProfile.id, {
                                    base_url: e.target.value,
                                  })
                                }
                                placeholder="https://api.openai.com/v1"
                                className="h-9 w-full rounded-xl bg-[var(--bg-input)] px-3 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Model Selector */}
                      {selectedProfile.provider !== "google" && (
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                            Model{" "}
                            {selectedMeta.isCli
                              ? "(tùy chọn — để trống để dùng model mặc định của CLI)"
                              : ""}
                          </label>
                          <input
                            type="text"
                            value={selectedProfile.model}
                            onChange={(e) =>
                              updateProfile(selectedProfile.id, {
                                model: e.target.value,
                              })
                            }
                            placeholder={
                              selectedProfile.provider === "sub_gemini"
                                ? "VD: gemini-2.5-flash hoặc để trống"
                                : selectedProfile.provider === "gemini"
                                ? "gemini-2.5-flash"
                                : selectedProfile.provider === "sub_codex"
                                ? "VD: gpt-5.4-mini hoặc để trống"
                                : selectedProfile.provider === "sub_claude"
                                ? "VD: sonnet hoặc để trống"
                                : "gpt-4o-mini"
                            }
                            className="h-9 w-full rounded-xl bg-[var(--bg-input)] px-3 font-mono text-xs text-[var(--text-primary)] focus:outline-none"
                          />
                          {(selectedProfile.provider === "gemini" ||
                            selectedProfile.provider === "sub_gemini") && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {[
                                "gemini-2.5-flash",
                                "gemini-2.5-flash-lite",
                                "gemini-2.5-pro",
                              ].map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() =>
                                    updateProfile(selectedProfile.id, { model: m })
                                  }
                                  className={`rounded-md px-2 py-0.5 font-mono text-[10px] transition ${
                                    selectedProfile.model === m
                                      ? "bg-violet-500/24 text-violet-200"
                                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                  }`}
                                >
                                  {m}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {selectedProfile.provider === "google" && (
                        <div className="rounded-xl bg-[var(--bg-elevated)]/70 p-3 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                          Dùng dịch nhanh Google Translate miễn phí không cần đăng nhập.
                          Rất hữu ích khi giữ làm hồ sơ dự phòng cuối cùng trong danh sách xoay vòng.
                        </div>
                      )}

                      {/* Live Test */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          onClick={handleTest}
                          disabled={testing}
                          className="flex items-center gap-1.5 rounded-xl bg-emerald-500/18 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/28 disabled:opacity-50"
                        >
                          {testing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {testing
                              ? "Đang dịch thử..."
                              : "Kiểm tra kết nối & Dịch thử"}
                          </span>
                        </button>
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          Tự khóa bảo vệ thẻ biến [%...]
                        </span>
                      </div>

                      {testResult && (
                        <div
                          className={`studio-scroll max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-xs ${
                            testResult.ok
                              ? "bg-emerald-500/14 text-emerald-200"
                              : "bg-rose-500/14 text-rose-200"
                          }`}
                        >
                          {testResult.ok ? (
                            <div className="flex items-start gap-2">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                              <div>
                                <div className="font-semibold text-emerald-300">
                                  Hồ sơ "{selectedProfile.name.trim() || selectedMeta.short}" hoạt động tốt!
                                </div>
                                <div className="mt-0.5">{testResult.text}</div>
                              </div>
                            </div>
                          ) : (
                            <div className="break-words">{testResult.text}</div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>

              {/* Pool Rotation Controls */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3">
                  <div className="flex items-start gap-2.5">
                    <Zap className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                    <div>
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        Tự chuyển tài khoản khi 429 / Hết Quota
                      </div>
                      <div className="mt-0.5 text-[10.5px] leading-snug text-[var(--text-muted)]">
                        Tự đánh dấu acc chạm hạn mức nghỉ 65s và nhảy sang acc kế tiếp đang bật
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={ai.auto_rotate}
                    onClick={() =>
                      commitAiUpdate((prev) => ({ ...prev, auto_rotate: !prev.auto_rotate }))
                    }
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                      ai.auto_rotate ? "bg-emerald-500" : "bg-slate-500/35"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                        ai.auto_rotate ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3">
                  <div className="flex items-start gap-2.5">
                    <Shuffle className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                    <div>
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        Xoay vòng đều (Round-Robin)
                      </div>
                      <div className="mt-0.5 text-[10.5px] leading-snug text-[var(--text-muted)]">
                        Chia đều lượt dịch lần lượt qua tất cả tài khoản đang bật khi dịch hàng loạt
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={ai.round_robin}
                    onClick={() =>
                      commitAiUpdate((prev) => ({ ...prev, round_robin: !prev.round_robin }))
                    }
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                      ai.round_robin ? "bg-sky-500" : "bg-slate-500/35"
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                        ai.round_robin ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Shared System Prompt */}
              <div className="rounded-2xl bg-[var(--bg-card)] px-4 py-3">
                <button
                  onClick={() => setPromptExpanded((v) => !v)}
                  className="flex w-full items-center justify-between text-left"
                >
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                    <span>Phong cách dịch bóng đá FM27 (System Prompt dùng chung)</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {promptExpanded ? "Thu gọn" : "Tùy chỉnh"}
                  </span>
                </button>
                {promptExpanded && (
                  <textarea
                    rows={3}
                    value={ai.custom_prompt}
                    onChange={(e) =>
                      commitAiUpdate((prev) => ({ ...prev, custom_prompt: e.target.value }))
                    }
                    className="mt-2.5 w-full rounded-xl bg-[var(--bg-input)] p-2.5 text-xs text-[var(--text-primary)] focus:outline-none"
                  />
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* File & IO Section */}
              <div className="space-y-3 rounded-2xl bg-[var(--bg-card)] p-4 text-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Tệp ngôn ngữ FM27 &amp; Xuất / Nhập
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">
                      File dịch (.ltc)
                    </div>
                    <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {stats?.ltc_path || "Chưa chọn"}
                    </div>
                  </div>
                  <button
                    onClick={onSwitchLtc}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium hover:bg-emerald-500/16"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                    Đổi file .ltc
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">
                      File gốc tiếng Anh tham chiếu (example.zip / .ltf)
                    </div>
                    <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {stats?.en_path || "Chưa gắn file gốc tiếng Anh"}
                    </div>
                  </div>
                  <button
                    onClick={onSwitchEnRef}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium hover:bg-sky-500/16"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
                    Chọn EN Ref
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3 lg:grid-cols-6">
                  <button
                    onClick={onSaveLtcAs}
                    disabled={!stats?.loaded}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] font-medium hover:bg-emerald-500/16 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-400" />
                    Lưu .ltc mới
                  </button>
                  <button
                    onClick={onExportLtf}
                    disabled={!stats?.loaded}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] font-medium hover:bg-sky-500/16 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5 text-sky-400" />
                    Xuất .ltf text
                  </button>
                  <button
                    onClick={onExportJsonPatch}
                    disabled={!stats?.loaded}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] font-medium hover:bg-amber-500/16 disabled:opacity-40"
                  >
                    <FileJson className="h-3.5 w-3.5 text-amber-400" />
                    Xuất Patch JSON
                  </button>
                  <button
                    onClick={() => onExportCsv(true)}
                    disabled={!stats?.loaded}
                    title="Xuất các dòng đang lọc (bộ lọc & chủ đề hiện tại) ra CSV UTF-8 BOM mở thẳng bằng Excel / Google Sheets"
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] font-medium hover:bg-emerald-500/16 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                    Xuất CSV (lọc)
                  </button>
                  <button
                    onClick={() => onExportCsv(false)}
                    disabled={!stats?.loaded}
                    title="Xuất toàn bộ file sang CSV UTF-8 BOM cho Excel / Google Sheets"
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] font-medium hover:bg-teal-500/16 disabled:opacity-40"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-teal-400" />
                    Xuất CSV (tất cả)
                  </button>
                  <button
                    onClick={onImportPatch}
                    disabled={!stats?.loaded}
                    title="Nhập bản dịch từ CSV (Excel), .ltf, .zip hoặc JSON Patch"
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] font-medium hover:bg-violet-500/16 disabled:opacity-40"
                  >
                    <Upload className="h-3.5 w-3.5 text-violet-400" />
                    Nhập CSV/.ltf/JSON
                  </button>
                </div>

                {/* 1-Click Deploy CTA */}
                <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-500/10 px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Gamepad2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    <div>
                      <div className="font-semibold text-[var(--text-primary)]">
                        Triển khai 1 chạm vào thư mục game FM27
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {config?.game_deploy_dir
                          ? `Thư mục đích: ${config.game_deploy_dir}`
                          : "Tự dò thư mục languages của FM27, sao lưu bản cũ và dọn cache giao diện."}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenDeploy}
                    disabled={!stats?.loaded}
                    className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
                  >
                    Đẩy vào FM27
                  </button>
                </div>
              </div>

              {/* Safety Backup */}
              <div className="flex items-center justify-between rounded-2xl bg-emerald-500/10 px-4 py-3.5">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="mt-0.5 h-4 w-4 text-emerald-400" />
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Tự động sao lưu (.bak) trước khi ghi đè file .ltc
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Lưu bản dự phòng trong thư mục{" "}
                      <code className="font-mono">backups_fm27_studio</code>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoBackup}
                  onClick={() => setAutoBackup((v) => !v)}
                  className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                    autoBackup ? "bg-emerald-500" : "bg-slate-500/35"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                      autoBackup ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div
        className={`bg-[var(--bg-surface)] shadow-[inset_0_1px_0_0_var(--hairline)] ${
          asPage ? "px-4 py-2.5" : "px-5 py-2.5"
        }`}
      >
        <div className="flex w-full items-center justify-between gap-2">
          <div className="text-[11px] text-[var(--text-muted)]">
            Hồ sơ đang chọn mặc định:{" "}
            <span className="font-semibold text-emerald-300">
              {(() => {
                const active = ai.profiles.find((p) => p.id === ai.active_profile_id);
                return active
                  ? active.name.trim() || PROVIDER_META[active.provider].short
                  : "Chưa chọn";
              })()}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!asPage && (
              <button
                onClick={onClose}
                className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Đóng
              </button>
            )}
            <button
              onClick={handleSave}
              className="rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Lưu cấu hình
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (asPage) {
    return panelContent;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      {panelContent}
    </div>
  );
};
