import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  Code2,
  Compass,
  Edit3,
  FileText,
  GitMerge,
  History,
  Info,
  Languages,
  Layers,
  Maximize2,
  Mic,
  Minimize2,
  Monitor,
  Moon,
  Redo2,
  Replace,
  Save,
  ScanSearch,
  Settings,
  Shield,
  ShieldAlert,
  Sparkles,
  Star,
  Sun,
  Tag,
  Trophy,
  Undo2,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import { api } from "./lib/api";
import type {
  AiSettings,
  AppConfig,
  DetectedPaths,
  EntryDetailDto,
  EntryRowDto,
  FilterKind,
  GlossaryTerm,
  SearchScope,
  TopicKind,
  WorkspaceStats,
} from "./lib/types";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { EntryList } from "./components/EntryList";
import { Workbench } from "./components/Workbench";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { BatchReplaceModal } from "./components/BatchReplaceModal";
import { GlossaryModal } from "./components/GlossaryModal";
import { SettingsModal } from "./components/SettingsModal";
import { AiAccountSwitcher } from "./components/AiAccountSwitcher";
import { CommandPalette, type PaletteCommand } from "./components/CommandPalette";
import { ActivityRail, type StudioPageId } from "./components/ActivityRail";
import { BatchStudioPage } from "./components/BatchStudioPage";
import {
  MaintenanceStudioPage,
  QaStudioPage,
  type MaintenanceSubTab,
  type QaSubTab,
} from "./components/StudioHubPages";

interface Toast {
  id: number;
  msg: string;
  tone: "success" | "info" | "error";
}

const DEFAULT_SIDEBAR_W = 248;
const DEFAULT_LIST_W = 490;

function readSavedWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  } catch {
    return fallback;
  }
}

export default function App() {
  const [dark, setDark] = useState(true);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [detected, setDetected] = useState<DetectedPaths | null>(null);
  const [stats, setStats] = useState<WorkspaceStats | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [saving, setSaving] = useState(false);

  // Resizable 3-pane widths
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readSavedWidth("fm27_sidebar_w", DEFAULT_SIDEBAR_W, 195, 360)
  );
  const [listWidth, setListWidth] = useState(() =>
    readSavedWidth("fm27_list_w", DEFAULT_LIST_W, 300, 780)
  );
  const [draggingDivider, setDraggingDivider] = useState<"left" | "right" | null>(null);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;

  // Query state
  const [filter, setFilter] = useState<FilterKind>("all");
  const [topic, setTopic] = useState<TopicKind>("all");
  const [search, setSearch] = useState("");
  const [searchScope, setSearchScope] = useState<SearchScope>("all");
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [listRevision, setListRevision] = useState(0);
  const [zenMode, setZenMode] = useState(false);
  const zenModeRef = useRef(zenMode);
  zenModeRef.current = zenMode;

  // Workspace Pages Navigation
  const [activePage, setActivePage] = useState<StudioPageId>("editor");
  const [qaSubTab, setQaSubTab] = useState<QaSubTab>("token_repair");
  const [maintenanceSubTab, setMaintenanceSubTab] =
    useState<MaintenanceSubTab>("patch");
  const [settingsTab, setSettingsTab] = useState<"ai" | "files">("ai");
  const [batchStatus, setBatchStatus] = useState<{
    running: boolean;
    draftCount: number;
  }>({ running: false, draftCount: 0 });

  // Selected entry
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [detail, setDetail] = useState<EntryDetailDto | null>(null);

  // Strictly 3 remaining overlay dialogs
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const flushDraftRef = useRef<() => Promise<void>>(async () => {});
  const navRef = useRef<{ jumpRelative: (d: number) => void; totalMatched: number }>({
    jumpRelative: () => {},
    totalMatched: 0,
  });

  const notify = useCallback((msg: string, tone: "success" | "info" | "error" = "info") => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, msg, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  // Drag-resize logic for 3-pane dividers
  const startDragDivider = useCallback(
    (which: "left" | "right", startClientX: number) => {
      setDraggingDivider(which);
      const startW = which === "left" ? sidebarWidth : listWidth;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";

      const onMove = (e: MouseEvent) => {
        const dx = e.clientX - startClientX;
        const vw = window.innerWidth;
        const railW = zenModeRef.current ? 0 : 56;
        const reserve = 364 + railW; // 360px min Workbench + 4px net width of 2 dividers + rail
        if (which === "left") {
          const maxSidebar = Math.min(360, Math.max(195, vw - 300 - reserve));
          const nextSidebar = Math.max(195, Math.min(maxSidebar, startW + dx));
          setSidebarWidth(nextSidebar);
          const maxList = Math.min(780, Math.max(300, vw - nextSidebar - reserve));
          setListWidth((prev) =>
            nextSidebar + prev > vw - reserve ? Math.max(300, Math.min(maxList, prev)) : prev
          );
        } else {
          const maxList = Math.min(780, Math.max(300, vw - sidebarWidth - reserve));
          const next = Math.max(300, Math.min(maxList, startW + dx));
          setListWidth(next);
        }
      };

      const onUp = () => {
        setDraggingDivider(null);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [sidebarWidth, listWidth]
  );

  // Re-clamp split panes on window resize or Zen Mode toggle so Workbench always keeps >= 360px
  useEffect(() => {
    const clampPanes = () => {
      const vw = window.innerWidth;
      const railW = zenModeRef.current ? 0 : 56;
      const reserve = 364 + railW; // 360px min Workbench + 4px net width of 2 dividers + rail
      const maxSidebar = Math.min(360, Math.max(195, vw - 300 - reserve));
      const nextSidebar = Math.max(195, Math.min(maxSidebar, sidebarWidthRef.current));
      const maxList = Math.min(780, Math.max(300, vw - nextSidebar - reserve));
      setSidebarWidth(nextSidebar);
      setListWidth((prev) => Math.max(300, Math.min(maxList, prev)));
    };
    clampPanes();
    window.addEventListener("resize", clampPanes);
    return () => window.removeEventListener("resize", clampPanes);
  }, [zenMode]);

  // Persist widths cleanly when drag finishes
  useEffect(() => {
    if (draggingDivider === null) {
      try {
        localStorage.setItem("fm27_sidebar_w", String(Math.round(sidebarWidth)));
        localStorage.setItem("fm27_list_w", String(Math.round(listWidth)));
      } catch {
        // ignore
      }
    }
  }, [draggingDivider, sidebarWidth, listWidth]);

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add("dark");
      root.classList.remove("light");
    } else {
      root.classList.add("light");
      root.classList.remove("dark");
    }
  }, [dark]);

  const loadEntryDetail = useCallback(async (index: number) => {
    setSelectedIndex(index);
    try {
      const d = await api.getEntryDetail(index);
      setDetail(d);
    } catch {
      // ignore
    }
  }, []);

  const goToPage = useCallback((page: StudioPageId) => {
    if (page !== "editor") {
      setZenMode(false);
    }
    setActivePage(page);
  }, []);

  const jumpToEditorEntry = useCallback(
    (index: number) => {
      setActivePage("editor");
      void loadEntryDetail(index);
    },
    [loadEntryDetail]
  );

  const handleOpenAiSettings = useCallback(() => {
    setSettingsTab("ai");
    goToPage("settings");
  }, [goToPage]);

  const handleBatchRunningChange = useCallback(
    (running: boolean, draftCount: number) => {
      setBatchStatus((prev) =>
        prev.running === running && prev.draftCount === draftCount
          ? prev
          : { running, draftCount }
      );
    },
    []
  );

  const handleToggleZenMode = useCallback(() => {
    if (!stats?.loaded) return;
    if (activePage !== "editor") {
      setActivePage("editor");
      setZenMode(true);
    } else {
      setZenMode((v) => !v);
    }
  }, [stats?.loaded, activePage]);

  const openFiles = useCallback(
    async (ltcPath: string, enPath?: string | null) => {
      setLoadingWorkspace(true);
      try {
        const st = await api.openWorkspace(ltcPath, enPath);
        setStats(st);
        setActivePage("editor");
        setFilter("all");
        setTopic("all");
        setSearch("");
        setSearchScope("all");
        setListRevision((r) => r + 1);
        setSelectedIndex(null);
        setDetail(null);

        const first = await api.queryEntries({
          filter: "all",
          search: "",
          search_in: "all",
          topic: "all",
          use_regex: false,
          case_sensitive: false,
          offset: 0,
          limit: 10,
        });
        const bestRow = first.rows.find((r) => r.english.length > 0) ?? first.rows[0];
        if (bestRow) {
          await loadEntryDetail(bestRow.index);
        }
        notify(
          `Đã nạp ${st.total.toLocaleString("vi-VN")} chuỗi (${st.untranslated.toLocaleString("vi-VN")} dòng chưa dịch)`,
          "success"
        );
      } catch (err) {
        notify(String(err), "error");
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [loadEntryDetail, notify]
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [cfg, paths] = await Promise.all([api.getConfig(), api.detectPaths()]);
        if (!mounted) return;
        setConfig(cfg);
        setDetected(paths);
        if (paths.ltc_path) {
          await openFiles(paths.ltc_path, paths.en_path);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      mounted = false;
    };
  }, [openFiles]);

  const handleBrowseLtc = useCallback(async () => {
    const picked = await api.pickLtcFile();
    if (!picked) return;
    await openFiles(picked, stats?.en_path || null);
  }, [openFiles, stats?.en_path]);

  const handleSwitchEnRef = useCallback(async () => {
    const picked = await api.pickEnRefFile();
    if (!picked || !stats?.ltc_path) return;
    await openFiles(stats.ltc_path, picked);
  }, [openFiles, stats?.ltc_path]);

  const handleCommitEntry = useCallback(
    async (index: number, newVi: string) => {
      try {
        const res = await api.updateEntry(index, newVi);
        setDetail(res.detail);
        setStats(res.stats);
        setListRevision((r) => r + 1);
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleRevertEntry = useCallback(
    async (index: number) => {
      try {
        const res = await api.revertEntry(index);
        setDetail(res.detail);
        setStats(res.stats);
        setListRevision((r) => r + 1);
        notify(`Đã khôi phục dòng #${res.detail.key_id} về bản gốc`, "info");
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleToggleBookmark = useCallback(
    async (index: number) => {
      try {
        const [bookmarked, st] = await api.toggleBookmark(index);
        setStats(st);
        setListRevision((r) => r + 1);
        if (selectedIndex === index) {
          setDetail((prev) => (prev ? { ...prev, bookmarked } : prev));
        }
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [selectedIndex, notify]
  );

  const handleFixEntryLegacy = useCallback(
    async (index: number) => {
      try {
        const res = await api.fixEntryLegacyMale(index);
        setDetail(res.detail);
        setStats(res.stats);
        setListRevision((r) => r + 1);
        notify("Đã chuẩn hóa biến [%male#] → [%person#]", "success");
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleFixAllLegacy = useCallback(async () => {
    try {
      const res = await api.fixAllLegacyMale();
      setStats(res.stats);
      setListRevision((r) => r + 1);
      if (selectedIndex !== null) await loadEntryDetail(selectedIndex);
      notify(
        `Đã chuẩn hóa ${res.affected.toLocaleString("vi-VN")} dòng sang [%person#] (Ctrl+Z để hoàn tác)`,
        "success"
      );
    } catch (err) {
      notify(String(err), "error");
    }
  }, [selectedIndex, loadEntryDetail, notify]);

  const handleAddMissingKeys = useCallback(async () => {
    try {
      const res = await api.addMissingKeys();
      setStats(res.stats);
      setFilter("modified");
      setListRevision((r) => r + 1);
      notify(`Đã bổ sung ${res.affected} dòng còn thiếu từ bản gốc tiếng Anh`, "success");
    } catch (err) {
      notify(String(err), "error");
    }
  }, [notify]);

  const handleUndo = useCallback(async () => {
    const res = await api.undo();
    if (!res.applied) return;
    setStats(res.stats);
    setListRevision((r) => r + 1);
    if (res.focus_index !== null) {
      await loadEntryDetail(res.focus_index);
    } else if (selectedIndex !== null) {
      await loadEntryDetail(selectedIndex);
    }
    notify(`Đã hoàn tác: ${res.label}`, "info");
  }, [loadEntryDetail, selectedIndex, notify]);

  const handleRedo = useCallback(async () => {
    const res = await api.redo();
    if (!res.applied) return;
    setStats(res.stats);
    setListRevision((r) => r + 1);
    if (res.focus_index !== null) {
      await loadEntryDetail(res.focus_index);
    } else if (selectedIndex !== null) {
      await loadEntryDetail(selectedIndex);
    }
    notify(`Đã làm lại: ${res.label}`, "info");
  }, [loadEntryDetail, selectedIndex, notify]);

  const handleSaveLtc = useCallback(
    async (targetPath?: string | null) => {
      if (!stats?.loaded || saving) return;
      setSaving(true);
      try {
        await flushDraftRef.current();
        const res = await api.saveLtc(targetPath);
        setStats(res.stats);
        setListRevision((r) => r + 1);
        if (selectedIndex !== null) {
          await loadEntryDetail(selectedIndex);
        }
        notify(
          res.backup_path
            ? "Đã đóng gói & lưu .ltc thành công (đã tự sao lưu bản cũ .bak)"
            : "Đã đóng gói & lưu file .ltc thành công!",
          "success"
        );
      } catch (err) {
        notify(String(err), "error");
      } finally {
        setSaving(false);
      }
    },
    [stats?.loaded, saving, selectedIndex, loadEntryDetail, notify]
  );

  const handleSaveLtcAs = useCallback(async () => {
    const p = await api.pickSaveLtcPath("ViethoafullFM27_custom.ltc");
    if (!p) return;
    await handleSaveLtc(p);
  }, [handleSaveLtc]);

  const handleExportLtf = useCallback(async () => {
    const p = await api.pickExportLtfPath("ViethoafullFM27.ltf");
    if (!p) return;
    try {
      const count = await api.exportLtf(p);
      notify(`Đã xuất ${count.toLocaleString("vi-VN")} chuỗi ra file .ltf`, "success");
    } catch (err) {
      notify(String(err), "error");
    }
  }, [notify]);

  const handleExportJsonPatch = useCallback(async () => {
    const p = await api.pickExportJsonPath("fm27_vi_patch.json");
    if (!p) return;
    try {
      const count = await api.exportJsonPatch(p);
      notify(`Đã xuất gói patch JSON gồm ${count} dòng đã sửa`, "success");
    } catch (err) {
      notify(String(err), "error");
    }
  }, [notify]);

  const handleImportPatch = useCallback(async () => {
    const p = await api.pickImportFile();
    if (!p) return;
    try {
      const res = await api.importTranslations(p);
      setStats(res.stats);
      setListRevision((r) => r + 1);
      if (selectedIndex !== null) await loadEntryDetail(selectedIndex);
      notify(
        `Đã nhập và cập nhật ${res.affected.toLocaleString("vi-VN")} dòng dịch`,
        "success"
      );
    } catch (err) {
      notify(String(err), "error");
    }
  }, [selectedIndex, loadEntryDetail, notify]);

  const handleSaveSettings = useCallback(
    async (autoBackup: boolean, ai: AiSettings, silent = false) => {
      try {
        const nextCfg = await api.saveSettings(autoBackup, ai);
        setConfig(nextCfg);
        if (!silent) {
          notify("Đã lưu cấu hình FM27 Việt Hóa Studio", "success");
        }
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleSelectActiveProfile = useCallback(
    async (profileId: string) => {
      try {
        const nextCfg = await api.setActiveProfile(profileId);
        setConfig(nextCfg);
        const picked = nextCfg.ai.profiles.find((p) => p.id === profileId);
        if (picked) {
          notify(`Đã chuyển tài khoản AI sang "${picked.name}"`, "success");
        }
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleUpdatePoolOptions = useCallback(
    async (autoRotate: boolean, roundRobin: boolean) => {
      try {
        const nextCfg = await api.setPoolOptions(autoRotate, roundRobin);
        setConfig(nextCfg);
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleSaveGlossary = useCallback(
    async (terms: GlossaryTerm[]) => {
      try {
        const saved = await api.saveGlossary(terms);
        setConfig((prev) => (prev ? { ...prev, glossary: saved } : prev));
        notify("Đã cập nhật Từ điển FM", "success");
      } catch (err) {
        notify(String(err), "error");
      }
    },
    [notify]
  );

  const handleRequestClose = useCallback(async () => {
    try {
      await flushDraftRef.current();
    } catch {
      // ignore flush error
    }
    let latest = stats;
    if (stats?.loaded) {
      try {
        latest = await api.getStats();
        setStats(latest);
      } catch {
        // fallback to current stats
      }
    }
    if ((latest?.modified ?? 0) > 0 || batchStatus.running) {
      setCloseConfirmOpen(true);
    } else {
      try {
        getCurrentWindow().close();
      } catch {
        window.close();
      }
    }
  }, [stats, batchStatus.running]);

  const handleSelectRow = useCallback(
    (row: EntryRowDto) => {
      loadEntryDetail(row.index);
    },
    [loadEntryDetail]
  );

  const handleProvideNav = useCallback(
    (nav: { jumpRelative: (d: number) => void; totalMatched: number }) => {
      navRef.current = nav;
    },
    []
  );

  const handleWorkspaceMutated = useCallback(
    async (_affected: number, nextStats: WorkspaceStats) => {
      setStats(nextStats);
      setListRevision((r) => r + 1);
      if (selectedIndex !== null) {
        await loadEntryDetail(selectedIndex);
      }
    },
    [selectedIndex, loadEntryDetail]
  );

  const anyModalOpen = replaceOpen || closeConfirmOpen || paletteOpen;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (
        e.altKey &&
        !mod &&
        !e.shiftKey &&
        stats?.loaded &&
        !anyModalOpen
      ) {
        const pageMap: Record<string, StudioPageId> = {
          "1": "editor",
          "2": "batch",
          "3": "qa",
          "4": "maintenance",
          "5": "glossary",
          "6": "settings",
          Digit1: "editor",
          Digit2: "batch",
          Digit3: "qa",
          Digit4: "maintenance",
          Digit5: "glossary",
          Digit6: "settings",
        };
        const targetPage = pageMap[e.key] ?? pageMap[e.code];
        if (targetPage) {
          e.preventDefault();
          goToPage(targetPage);
          return;
        }
      }

      if (mod && e.shiftKey && key === "p") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (
        mod &&
        !e.shiftKey &&
        (e.key === "\\" || e.code === "Backslash")
      ) {
        e.preventDefault();
        handleToggleZenMode();
      } else if (mod && key === "k") {
        e.preventDefault();
        if (stats?.loaded) {
          setActivePage("editor");
          if (zenMode) {
            setZenMode(false);
          }
          requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          });
        }
      } else if (mod && key === "s") {
        e.preventDefault();
        handleSaveLtc();
      } else if (mod && key === "h") {
        e.preventDefault();
        if (stats?.loaded) setReplaceOpen(true);
      } else if (mod && e.shiftKey && key === "d") {
        e.preventDefault();
        if (stats?.loaded) goToPage("batch");
      } else if (mod && key === "z" && !e.shiftKey) {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== "TEXTAREA" && activeTag !== "INPUT") {
          e.preventDefault();
          handleUndo();
        }
      } else if ((mod && key === "y") || (mod && e.shiftKey && key === "z")) {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== "TEXTAREA" && activeTag !== "INPUT") {
          e.preventDefault();
          handleRedo();
        }
      } else if (e.key === "Escape") {
        setPaletteOpen(false);
        setReplaceOpen(false);
        setCloseConfirmOpen(false);
      } else if (
        (e.key === "ArrowDown" || e.key === "ArrowUp") &&
        activePage === "editor" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "INPUT" &&
        !anyModalOpen
      ) {
        e.preventDefault();
        navRef.current.jumpRelative(e.key === "ArrowDown" ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleSaveLtc,
    handleUndo,
    handleRedo,
    handleToggleZenMode,
    goToPage,
    stats?.loaded,
    zenMode,
    activePage,
    anyModalOpen,
  ]);

  const paletteCommands = useMemo<PaletteCommand[]>(() => {
    const loaded = !!stats?.loaded;
    const cmds: PaletteCommand[] = [
      // Điều hướng trang Studio
      {
        id: "page:editor",
        label: "Trang: Biên tập",
        subtitle: "Trình biên tập 3 cột chính với đối chiếu EN, TM và xem trước trực tiếp",
        group: "Điều hướng trang Studio",
        shortcut: "Alt+1",
        icon: <FileText className="h-4 w-4 text-emerald-400" />,
        keywords: "page trang bien tap editor workspace alt+1",
        disabled: !loaded,
        action: () => goToPage("editor"),
      },
      {
        id: "page:batch",
        label: "Trang: Dịch hàng loạt AI",
        subtitle: batchStatus.running
          ? "Đang chạy nền · Nhấp để xem tiến trình và duyệt bản nháp"
          : batchStatus.draftCount > 0
          ? `${batchStatus.draftCount} bản nháp AI đang chờ duyệt`
          : "Chạy đa luồng song song · Duyệt & chỉnh sửa trước khi áp dụng",
        group: "Điều hướng trang Studio",
        shortcut: "Alt+2",
        icon: <Sparkles className="h-4 w-4 text-violet-400" />,
        keywords: "page trang batch dich hang loat ai workers alt+2",
        disabled: !loaded,
        action: () => goToPage("batch"),
      },
      {
        id: "page:qa",
        label: "Trang: Kiểm tra QA & Vá biến",
        subtitle: `${(stats?.broken_tokens ?? 0).toLocaleString("vi-VN")} lỗi thẻ biến · Quét bất nhất thuật ngữ`,
        group: "Điều hướng trang Studio",
        shortcut: "Alt+3",
        icon: <ShieldAlert className="h-4 w-4 text-rose-400" />,
        keywords: "page trang qa kiem tra va bien consistency alt+3",
        disabled: !loaded,
        action: () => goToPage("qa"),
      },
      {
        id: "page:maintenance",
        label: "Trang: Bản vá & Sao lưu",
        subtitle: "Hợp nhất 3 chiều bản vá FM27 & Cỗ máy thời gian sao lưu (.bak)",
        group: "Điều hướng trang Studio",
        shortcut: "Alt+4",
        icon: <GitMerge className="h-4 w-4 text-sky-400" />,
        keywords: "page trang maintenance patch backup ban va sao luu alt+4",
        disabled: !loaded,
        action: () => goToPage("maintenance"),
      },
      {
        id: "page:glossary",
        label: "Trang: Từ điển FM",
        subtitle: `${(config?.glossary.length ?? 0).toLocaleString("vi-VN")} thuật ngữ bóng đá chuẩn`,
        group: "Điều hướng trang Studio",
        shortcut: "Alt+5",
        icon: <BookOpen className="h-4 w-4 text-amber-400" />,
        keywords: "page trang glossary tu dien fm thuat ngu alt+5",
        action: () => goToPage("glossary"),
      },
      {
        id: "page:settings",
        label: "Trang: Tài khoản AI & Cài đặt",
        subtitle: `${config?.ai.profiles.length ?? 0} hồ sơ AI · Cấu hình xoay vòng & quản lý tệp`,
        group: "Điều hướng trang Studio",
        shortcut: "Alt+6",
        icon: <Settings className="h-4 w-4 text-emerald-400" />,
        keywords: "page trang settings cai dat tai khoan ai api key gemini alt+6",
        action: handleOpenAiSettings,
      },

      // Hành động chính
      {
        id: "main:save",
        label: "Lưu file .ltc",
        subtitle:
          (stats?.modified ?? 0) > 0
            ? `${stats?.modified.toLocaleString("vi-VN")} thay đổi chưa lưu`
            : "Đóng gói file ngôn ngữ vào game FM27",
        group: "Hành động chính",
        shortcut: "Ctrl+S",
        icon: <Save className="h-4 w-4 text-emerald-400" />,
        keywords: "save luu dong goi ltc",
        disabled: !loaded,
        action: () => {
          void handleSaveLtc();
        },
      },
      {
        id: "main:batch",
        label: "Dịch hàng loạt AI",
        subtitle: "Chạy đa luồng song song · Tự xoay vòng tài khoản khi 429",
        group: "Hành động chính",
        shortcut: "Ctrl+Shift+D",
        icon: <Sparkles className="h-4 w-4 text-violet-400" />,
        keywords: "batch dich hang loat ai workers",
        disabled: !loaded,
        action: () => goToPage("batch"),
      },
      {
        id: "main:zen",
        label:
          zenMode && activePage === "editor"
            ? "Tắt Chế độ Tập trung (Zen)"
            : "Bật Chế độ Tập trung (Zen)",
        subtitle: "Ẩn danh sách & thanh trái để tập trung biên tập toàn màn hình",
        group: "Hành động chính",
        shortcut: "Ctrl+\\",
        icon:
          zenMode && activePage === "editor" ? (
            <Minimize2 className="h-4 w-4 text-emerald-400" />
          ) : (
            <Maximize2 className="h-4 w-4 text-emerald-400" />
          ),
        keywords: "zen tap trung focus fullscreen",
        disabled: !loaded,
        action: handleToggleZenMode,
      },
      {
        id: "main:undo",
        label: "Hoàn tác (Undo)",
        subtitle: stats?.can_undo ? stats.undo_label : "Không có thao tác để hoàn tác",
        group: "Hành động chính",
        shortcut: "Ctrl+Z",
        icon: <Undo2 className="h-4 w-4 text-sky-400" />,
        keywords: "undo hoan tac quay lai",
        disabled: !stats?.can_undo,
        action: () => {
          void handleUndo();
        },
      },
      {
        id: "main:redo",
        label: "Làm lại (Redo)",
        subtitle: stats?.can_redo ? stats.redo_label : "Không có thao tác để làm lại",
        group: "Hành động chính",
        shortcut: "Ctrl+Y",
        icon: <Redo2 className="h-4 w-4 text-sky-400" />,
        keywords: "redo lam lai",
        disabled: !stats?.can_redo,
        action: () => {
          void handleRedo();
        },
      },
      {
        id: "main:theme",
        label: dark ? "Đổi sang giao diện Sáng" : "Đổi sang giao diện Tối",
        subtitle: "Chuyển đổi nền Sáng / Tối cho toàn bộ Studio",
        group: "Hành động chính",
        icon: dark ? (
          <Sun className="h-4 w-4 text-amber-400" />
        ) : (
          <Moon className="h-4 w-4 text-sky-400" />
        ),
        keywords: "theme dark light sang toi giao dien",
        action: () => setDark((d) => !d),
      },

      // Công cụ AI & Chất lượng
      {
        id: "tool:token-repair",
        label: "AI tự vá lỗi thẻ biến [%...]",
        subtitle: `${(stats?.broken_tokens ?? 0).toLocaleString("vi-VN")} chuỗi đang có lỗi thẻ biến`,
        group: "Công cụ AI & Chất lượng",
        icon: <ShieldAlert className="h-4 w-4 text-rose-400" />,
        keywords: "token repair va loi the bien qa",
        disabled: !loaded,
        action: () => {
          setQaSubTab("token_repair");
          goToPage("qa");
        },
      },
      {
        id: "tool:consistency",
        label: "Quét bất nhất thuật ngữ",
        subtitle: "Tìm cụm từ dịch khác nhau và thống nhất toàn file trong 1 cú nhấp",
        group: "Công cụ AI & Chất lượng",
        icon: <ScanSearch className="h-4 w-4 text-cyan-400" />,
        keywords: "consistency bat nhat thuat ngu dong bo",
        disabled: !loaded,
        action: () => {
          setQaSubTab("consistency");
          goToPage("qa");
        },
      },
      {
        id: "tool:patch-updater",
        label: "Cập nhật bản vá FM27 (3-Way Merge)",
        subtitle: "So sánh & gộp bản gốc EN mới với bản Việt hóa cộng đồng",
        group: "Công cụ AI & Chất lượng",
        icon: <GitMerge className="h-4 w-4 text-sky-400" />,
        keywords: "patch update merge cap nhat ban va 3 way",
        disabled: !loaded,
        action: () => {
          setMaintenanceSubTab("patch");
          goToPage("maintenance");
        },
      },
      {
        id: "tool:backups",
        label: "Lịch sử sao lưu (.bak)",
        subtitle: "Xem diff chi tiết & khôi phục các bản sao lưu tự động",
        group: "Công cụ AI & Chất lượng",
        icon: <History className="h-4 w-4 text-emerald-400" />,
        keywords: "backup time machine lich su sao luu bak khoi phuc",
        disabled: !loaded,
        action: () => {
          setMaintenanceSubTab("backups");
          goToPage("maintenance");
        },
      },
      {
        id: "tool:replace",
        label: "Tìm & Thay thế hàng loạt",
        subtitle: "Hỗ trợ xem trước diff & biểu thức chính quy (Regex)",
        group: "Công cụ AI & Chất lượng",
        shortcut: "Ctrl+H",
        icon: <Replace className="h-4 w-4 text-sky-400" />,
        keywords: "find replace tim thay the hang loat",
        disabled: !loaded,
        action: () => setReplaceOpen(true),
      },
      {
        id: "tool:glossary",
        label: "Từ điển FM",
        subtitle: `${(config?.glossary.length ?? 0).toLocaleString("vi-VN")} thuật ngữ bóng đá chuẩn`,
        group: "Công cụ AI & Chất lượng",
        icon: <BookOpen className="h-4 w-4 text-amber-400" />,
        keywords: "glossary tu dien thuat ngu bong da",
        action: () => goToPage("glossary"),
      },
      {
        id: "tool:settings",
        label: "Quản lý tài khoản AI",
        subtitle: `${config?.ai.profiles.length ?? 0} hồ sơ AI · Cấu hình xoay vòng & tệp`,
        group: "Công cụ AI & Chất lượng",
        icon: <Settings className="h-4 w-4 text-slate-300" />,
        keywords: "settings cai dat tai khoan ai api key gemini",
        action: handleOpenAiSettings,
      },

      // Bộ lọc nhanh & Chủ đề Game — 7 filters
      {
        id: "filter:all",
        label: "Bộ lọc: Tất cả chuỗi",
        subtitle: `${(stats?.total ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Layers className="h-4 w-4 text-slate-300" />,
        keywords: "filter bo loc tat ca all",
        disabled: !loaded,
        action: () => {
          setFilter("all");
          goToPage("editor");
        },
      },
      {
        id: "filter:untranslated",
        label: "Bộ lọc: Chưa dịch / Còn EN",
        subtitle: `${(stats?.untranslated ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Languages className="h-4 w-4 text-amber-400" />,
        keywords: "filter bo loc chua dich untranslated en",
        disabled: !loaded,
        action: () => {
          setFilter("untranslated");
          goToPage("editor");
        },
      },
      {
        id: "filter:broken_tokens",
        label: "Bộ lọc: Lỗi thẻ biến [%...]",
        subtitle: `${(stats?.broken_tokens ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <AlertTriangle className="h-4 w-4 text-rose-400" />,
        keywords: "filter bo loc loi the bien broken tokens",
        disabled: !loaded,
        action: () => {
          setFilter("broken_tokens");
          goToPage("editor");
        },
      },
      {
        id: "filter:legacy_male",
        label: "Bộ lọc: Biến cũ [%male#]",
        subtitle: `${(stats?.legacy_male_tags ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Wrench className="h-4 w-4 text-orange-400" />,
        keywords: "filter bo loc bien cu male fm24 legacy",
        disabled: !loaded,
        action: () => {
          setFilter("legacy_male");
          goToPage("editor");
        },
      },
      {
        id: "filter:has_tokens",
        label: "Bộ lọc: Có biến động [%...]",
        subtitle: `${(stats?.has_tokens ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Code2 className="h-4 w-4 text-sky-400" />,
        keywords: "filter bo loc co bien dong tokens",
        disabled: !loaded,
        action: () => {
          setFilter("has_tokens");
          goToPage("editor");
        },
      },
      {
        id: "filter:modified",
        label: "Bộ lọc: Đã chỉnh sửa",
        subtitle: `${(stats?.modified ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Edit3 className="h-4 w-4 text-emerald-400" />,
        keywords: "filter bo loc da chinh sua modified",
        disabled: !loaded,
        action: () => {
          setFilter("modified");
          goToPage("editor");
        },
      },
      {
        id: "filter:bookmarked",
        label: "Bộ lọc: Đã đánh dấu",
        subtitle: `${(stats?.bookmarked ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Star className="h-4 w-4 text-yellow-400" />,
        keywords: "filter bo loc da danh dau bookmarked",
        disabled: !loaded,
        action: () => {
          setFilter("bookmarked");
          goToPage("editor");
        },
      },

      // Bộ lọc nhanh & Chủ đề Game — 7 topics
      {
        id: "topic:all",
        label: "Chủ đề: Tất cả chủ đề",
        subtitle: "Hiển thị mọi chủ đề trong game",
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Compass className="h-4 w-4 text-slate-300" />,
        keywords: "topic chu de tat ca all",
        disabled: !loaded,
        action: () => {
          setTopic("all");
          goToPage("editor");
        },
      },
      {
        id: "topic:transfer",
        label: "Chủ đề: Chuyển nhượng & HĐ",
        subtitle: `${(stats?.topic_counts?.transfer ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <ArrowLeftRight className="h-4 w-4 text-emerald-400" />,
        keywords: "topic chu de chuyen nhuong hop dong transfer contract",
        disabled: !loaded,
        action: () => {
          setTopic("transfer");
          goToPage("editor");
        },
      },
      {
        id: "topic:media",
        label: "Chủ đề: Họp báo & Tin tức",
        subtitle: `${(stats?.topic_counts?.media ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Mic className="h-4 w-4 text-sky-400" />,
        keywords: "topic chu de hop bao tin tuc truyen thong media press news",
        disabled: !loaded,
        action: () => {
          setTopic("media");
          goToPage("editor");
        },
      },
      {
        id: "topic:match",
        label: "Chủ đề: Trận đấu & Chiến thuật",
        subtitle: `${(stats?.topic_counts?.match ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Trophy className="h-4 w-4 text-amber-400" />,
        keywords: "topic chu de tran dau chien thuat match tactics",
        disabled: !loaded,
        action: () => {
          setTopic("match");
          goToPage("editor");
        },
      },
      {
        id: "topic:squad",
        label: "Chủ đề: Cầu thủ & Đào tạo trẻ",
        subtitle: `${(stats?.topic_counts?.squad ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Users className="h-4 w-4 text-violet-400" />,
        keywords: "topic chu de cau thu dao tao tre squad youth player",
        disabled: !loaded,
        action: () => {
          setTopic("squad");
          goToPage("editor");
        },
      },
      {
        id: "topic:ui",
        label: "Chủ đề: Giao diện & Menu",
        subtitle: `${(stats?.topic_counts?.ui ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Monitor className="h-4 w-4 text-cyan-400" />,
        keywords: "topic chu de giao dien menu ui button",
        disabled: !loaded,
        action: () => {
          setTopic("ui");
          goToPage("editor");
        },
      },
      {
        id: "topic:club",
        label: "Chủ đề: CLB & Giải đấu",
        subtitle: `${(stats?.topic_counts?.club ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Shield className="h-4 w-4 text-orange-400" />,
        keywords: "topic chu de clb giai dau club league competition",
        disabled: !loaded,
        action: () => {
          setTopic("club");
          goToPage("editor");
        },
      },
      {
        id: "topic:other",
        label: "Chủ đề: Khác",
        subtitle: `${(stats?.topic_counts?.other ?? 0).toLocaleString("vi-VN")} chuỗi`,
        group: "Bộ lọc nhanh & Chủ đề Game",
        icon: <Tag className="h-4 w-4 text-slate-400" />,
        keywords: "topic chu de khac other misc",
        disabled: !loaded,
        action: () => {
          setTopic("other");
          goToPage("editor");
        },
      },
    ];

    // Chuyển nhanh tài khoản AI
    for (const p of config?.ai.profiles ?? []) {
      const isActive = config?.ai.active_profile_id === p.id;
      cmds.push({
        id: `ai-profile:${p.id}`,
        label: `Chuyển AI: ${p.name}`,
        subtitle: `${p.provider}${p.model ? ` · ${p.model}` : ""}${
          isActive ? " · Đang dùng" : ""
        }${!p.enabled ? " · Đang tắt xoay vòng" : ""}`,
        group: "Chuyển nhanh tài khoản AI",
        icon: (
          <UserCheck
            className={`h-4 w-4 ${
              isActive ? "text-emerald-400" : "text-slate-400"
            }`}
          />
        ),
        keywords: `ai profile account tai khoan ${p.name} ${p.provider} ${p.model}`,
        action: () => {
          void handleSelectActiveProfile(p.id);
        },
      });
    }

    return cmds;
  }, [
    stats,
    zenMode,
    activePage,
    batchStatus.running,
    batchStatus.draftCount,
    dark,
    config,
    goToPage,
    handleOpenAiSettings,
    handleToggleZenMode,
    handleSaveLtc,
    handleUndo,
    handleRedo,
    handleSelectActiveProfile,
  ]);

  const activeAiProfile =
    config?.ai.profiles?.find((p) => p.id === config.ai.active_profile_id) ??
    config?.ai.profiles?.[0] ??
    null;

  const aiProviderLabel = activeAiProfile?.name ?? "Google Translate (Miễn phí)";

  const hasUnsavedChanges = (stats?.modified ?? 0) > 0;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <TitleBar
        stats={stats}
        saving={saving}
        dark={dark}
        zenMode={zenMode}
        activePage={activePage}
        onToggleTheme={() => setDark((d) => !d)}
        onToggleZenMode={handleToggleZenMode}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenFile={handleBrowseLtc}
        onSave={() => handleSaveLtc()}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenReplace={() => setReplaceOpen(true)}
        onRequestClose={handleRequestClose}
      />

      {!stats?.loaded ? (
        activePage === "settings" ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <SettingsModal
              open={true}
              asPage
              initialTab={settingsTab}
              config={config}
              stats={stats}
              onSaveSettings={handleSaveSettings}
              onSwitchLtc={handleBrowseLtc}
              onSwitchEnRef={handleSwitchEnRef}
              onSaveLtcAs={handleSaveLtcAs}
              onExportLtf={handleExportLtf}
              onExportJsonPatch={handleExportJsonPatch}
              onImportPatch={handleImportPatch}
              onNotify={notify}
            />
          </div>
        ) : activePage === "glossary" ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <GlossaryModal
              open={true}
              asPage
              terms={config?.glossary ?? []}
              onSaveTerms={handleSaveGlossary}
            />
          </div>
        ) : (
          <WelcomeScreen
            detected={detected}
            loading={loadingWorkspace}
            onQuickOpenDetected={() => {
              if (detected?.ltc_path) openFiles(detected.ltc_path, detected.en_path);
            }}
            onBrowseOpen={handleBrowseLtc}
          />
        )
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {!(activePage === "editor" && zenMode) && (
            <ActivityRail
              activePage={activePage}
              stats={stats}
              batchRunning={batchStatus.running}
              batchDraftCount={batchStatus.draftCount}
              onSelectPage={goToPage}
            />
          )}

          {/* 1. Editor Page (kept mounted so scroll/selection/navRef stay alive) */}
          <div
            className={
              activePage === "editor"
                ? "flex min-h-0 min-w-0 flex-1 overflow-hidden"
                : "hidden"
            }
          >
            <div className={zenMode ? "hidden" : "flex min-h-0 shrink-0"}>
              <Sidebar
                width={sidebarWidth}
                stats={stats}
                activeFilter={filter}
                activeTopic={topic}
                onSelectFilter={(f) => setFilter(f)}
                onSelectTopic={(t) => setTopic(t)}
                onOpenBatchTranslate={() => goToPage("batch")}
                onOpenTokenRepair={() => {
                  setQaSubTab("token_repair");
                  goToPage("qa");
                }}
                onOpenConsistency={() => {
                  setQaSubTab("consistency");
                  goToPage("qa");
                }}
                onOpenPatchUpdater={() => {
                  setMaintenanceSubTab("patch");
                  goToPage("maintenance");
                }}
                onOpenBackups={() => {
                  setMaintenanceSubTab("backups");
                  goToPage("maintenance");
                }}
                onFixAllLegacy={handleFixAllLegacy}
                onAddMissingKeys={handleAddMissingKeys}
              />

              {/* Invisible No-Border Resize Handle 1 (Sidebar <-> EntryList) */}
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  startDragDivider("left", e.clientX);
                }}
                onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_W)}
                title="Kéo để chỉnh độ rộng thanh trái · Nhấp đúp để đặt lại"
                className="group relative z-20 -mx-1 flex w-2.5 shrink-0 cursor-col-resize items-center justify-center"
              >
                <div
                  className={`h-full w-[2px] rounded-full transition-all ${
                    draggingDivider === "left"
                      ? "bg-emerald-400 opacity-100 shadow-[0_0_10px_rgba(16,185,129,0.7)]"
                      : "bg-emerald-400/70 opacity-0 group-hover:opacity-100"
                  }`}
                />
              </div>

              <EntryList
                width={listWidth}
                loaded={stats.loaded}
                filter={filter}
                topic={topic}
                search={search}
                searchScope={searchScope}
                useRegex={useRegex}
                caseSensitive={caseSensitive}
                selectedIndex={selectedIndex}
                revision={listRevision}
                searchInputRef={searchInputRef}
                onClearTopic={() => setTopic("all")}
                onSearchChange={setSearch}
                onSearchScopeChange={setSearchScope}
                onToggleRegex={() => setUseRegex((v) => !v)}
                onToggleCase={() => setCaseSensitive((v) => !v)}
                onSelectRow={handleSelectRow}
                onToggleBookmark={handleToggleBookmark}
                onProvideNavigation={handleProvideNav}
              />

              {/* Invisible No-Border Resize Handle 2 (EntryList <-> Workbench) */}
              <div
                onMouseDown={(e) => {
                  e.preventDefault();
                  startDragDivider("right", e.clientX);
                }}
                onDoubleClick={() => setListWidth(DEFAULT_LIST_W)}
                title="Kéo để chỉnh độ rộng danh sách · Nhấp đúp để đặt lại"
                className="group relative z-20 -mx-1 flex w-2.5 shrink-0 cursor-col-resize items-center justify-center"
              >
                <div
                  className={`h-full w-[2px] rounded-full transition-all ${
                    draggingDivider === "right"
                      ? "bg-emerald-400 opacity-100 shadow-[0_0_10px_rgba(16,185,129,0.7)]"
                      : "bg-emerald-400/70 opacity-0 group-hover:opacity-100"
                  }`}
                />
              </div>
            </div>

            <Workbench
              detail={detail}
              glossary={config?.glossary ?? []}
              aiProviderLabel={aiProviderLabel}
              zenMode={zenMode}
              modalOpen={anyModalOpen || activePage !== "editor"}
              onToggleZenMode={handleToggleZenMode}
              onCommit={handleCommitEntry}
              onRevert={handleRevertEntry}
              onToggleBookmark={handleToggleBookmark}
              onFixLegacyMale={handleFixEntryLegacy}
              onJumpRelative={(delta) => navRef.current.jumpRelative(delta)}
              onNotify={notify}
              flushRef={flushDraftRef}
            />
          </div>

          {/* 2. Batch Studio Page (ALWAYS mounted so background batch jobs keep running) */}
          <BatchStudioPage
            active={activePage === "batch"}
            currentFilter={filter}
            activeTopic={topic}
            stats={stats}
            ai={config?.ai}
            onRunningChange={handleBatchRunningChange}
            onOpenSettings={handleOpenAiSettings}
            onApplied={handleWorkspaceMutated}
            onJumpToEditor={jumpToEditorEntry}
            onNotify={notify}
          />

          {/* 3. QA Studio Page */}
          {activePage === "qa" && (
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              <QaStudioPage
                activeTab={qaSubTab}
                onSelectTab={setQaSubTab}
                brokenCount={stats.broken_tokens}
                onApplied={handleWorkspaceMutated}
                onJumpToIndex={jumpToEditorEntry}
                onNotify={notify}
              />
            </div>
          )}

          {/* 4. Maintenance Studio Page */}
          {activePage === "maintenance" && (
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              <MaintenanceStudioPage
                activeTab={maintenanceSubTab}
                onSelectTab={setMaintenanceSubTab}
                onApplied={handleWorkspaceMutated}
                onNotify={notify}
              />
            </div>
          )}

          {/* 5. Glossary Page */}
          {activePage === "glossary" && (
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              <GlossaryModal
                open={true}
                asPage
                terms={config?.glossary ?? []}
                onSaveTerms={handleSaveGlossary}
              />
            </div>
          )}

          {/* 6. Settings & AI Accounts Page */}
          {activePage === "settings" && (
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              <SettingsModal
                open={true}
                asPage
                initialTab={settingsTab}
                config={config}
                stats={stats}
                onSaveSettings={handleSaveSettings}
                onSwitchLtc={handleBrowseLtc}
                onSwitchEnRef={handleSwitchEnRef}
                onSaveLtcAs={handleSaveLtcAs}
                onExportLtf={handleExportLtf}
                onExportJsonPatch={handleExportJsonPatch}
                onImportPatch={handleImportPatch}
                onNotify={notify}
              />
            </div>
          )}
        </div>
      )}

      {/* Slim Studio Status Footer (No-Border) */}
      {stats?.loaded && (
        <footer className="flex h-6 shrink-0 select-none items-center justify-between bg-[var(--bg-surface)] px-3.5 text-[10.5px] text-[var(--text-muted)]">
          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate font-mono">{stats.ltc_path}</span>
            <span className="hidden text-emerald-400/90 md:inline">
              • Sao lưu tự động: {config?.auto_backup ? "Bật (.bak)" : "Tắt"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3 tabular-nums">
            <AiAccountSwitcher
              ai={config?.ai}
              onSelectProfile={handleSelectActiveProfile}
              onUpdatePoolOptions={handleUpdatePoolOptions}
              onOpenManage={handleOpenAiSettings}
            />
            <span>{stats.total.toLocaleString("vi-VN")} chuỗi</span>
            {stats.broken_tokens > 0 && (
              <span className="font-semibold text-rose-400">
                {stats.broken_tokens} lỗi biến
              </span>
            )}
            {stats.modified > 0 ? (
              <span className="font-semibold text-emerald-400">
                {stats.modified} chưa lưu
              </span>
            ) : (
              <span className="text-emerald-400/80">Đã đồng bộ</span>
            )}
          </div>
        </footer>
      )}

      {/* Strictly 3 Overlay Dialogs: CommandPalette, BatchReplaceModal, Unsaved Changes Guard */}
      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <BatchReplaceModal
        open={replaceOpen}
        currentFilter={filter}
        onClose={() => setReplaceOpen(false)}
        onApplied={async (affected) => {
          const st = await api.getStats();
          setStats(st);
          setListRevision((r) => r + 1);
          if (selectedIndex !== null) await loadEntryDetail(selectedIndex);
          notify(
            `Đã thay thế ${affected.toLocaleString("vi-VN")} dòng (Ctrl+Z để hoàn tác)`,
            "success"
          );
        }}
        onJumpToIndex={jumpToEditorEntry}
      />

      {/* Unsaved Changes & Running Batch Guard Dialog */}
      {closeConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 p-4 backdrop-blur-sm"
          onClick={() => setCloseConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-fade-slide w-full max-w-md rounded-2xl bg-[var(--bg-surface)] p-5 shadow-2xl"
          >
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {hasUnsavedChanges && batchStatus.running
                ? `Còn ${stats?.modified.toLocaleString("vi-VN")} thay đổi chưa lưu và tiến trình dịch AI đang chạy`
                : batchStatus.running
                ? "Tiến trình dịch hàng loạt AI đang chạy nền"
                : `Bạn còn ${stats?.modified.toLocaleString("vi-VN")} thay đổi chưa lưu vào .ltc`}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
              {hasUnsavedChanges && batchStatus.running
                ? "Nếu thoát ngay bây giờ, phiên dịch hàng loạt AI sẽ bị dừng đột ngột và các chỉnh sửa chưa đóng gói sẽ không được áp dụng vào game FM27."
                : batchStatus.running
                ? "Nếu thoát ngay bây giờ, phiên dịch hàng loạt đang chạy nền sẽ bị hủy và các bản nháp chưa áp dụng sẽ bị mất."
                : "Nếu thoát ngay bây giờ, các chỉnh sửa chưa đóng gói sẽ không được áp dụng vào game FM27."}
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                onClick={() => setCloseConfirmOpen(false)}
                className="rounded-xl bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              >
                Quay lại
              </button>
              <button
                onClick={async () => {
                  if (batchStatus.running) {
                    try {
                      await api.cancelBatchTranslate();
                    } catch {
                      // ignore
                    }
                  }
                  try {
                    getCurrentWindow().close();
                  } catch {
                    window.close();
                  }
                }}
                className="rounded-xl bg-rose-500/18 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/28"
              >
                {hasUnsavedChanges ? "Thoát không lưu" : "Dừng & Thoát"}
              </button>
              {hasUnsavedChanges && (
                <button
                  onClick={async () => {
                    if (batchStatus.running) {
                      try {
                        await api.cancelBatchTranslate();
                      } catch {
                        // ignore
                      }
                    }
                    await handleSaveLtc();
                    try {
                      getCurrentWindow().close();
                    } catch {
                      window.close();
                    }
                  }}
                  className="rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Lưu .ltc &amp; Thoát
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating Toasts */}
      <div className="pointer-events-none fixed bottom-9 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`fm-dark-surface animate-fade-slide flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md ${
              t.tone === "success"
                ? "bg-emerald-950/92 text-emerald-200"
                : t.tone === "error"
                ? "bg-rose-950/92 text-rose-200"
                : "bg-slate-900/95 text-sky-200"
            }`}
          >
            {t.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : t.tone === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-sky-400" />
            )}
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
