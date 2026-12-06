import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  DatabaseZap,
  Edit3,
  Layers,
  LayoutGrid,
  LayoutList,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Square,
  Tag,
  Terminal,
  Trash2,
  Users,
  X,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  AiSettings,
  BatchDraftItemDto,
  BatchProgressEvent,
  FilterKind,
  PersistedBatchDraft,
  QaReport,
  TopicKind,
  WorkspaceStats,
} from "../lib/types";
import { TokenText } from "./TokenText";

interface BatchStudioPageProps {
  active: boolean;
  currentFilter: FilterKind;
  activeTopic: TopicKind;
  stats: WorkspaceStats | null;
  ai: AiSettings | undefined;
  savingLtc?: boolean;
  restoredDrafts?: PersistedBatchDraft[] | null;
  onRestoredDraftsConsumed?: () => void;
  onDraftsChange?: (unappliedDrafts: PersistedBatchDraft[]) => void;
  onRunningChange: (running: boolean, draftCount: number) => void;
  onOpenSettings: () => void;
  onOpenAutoFillTm?: () => void;
  onApplied: (affected: number, nextStats: WorkspaceStats) => Promise<void>;
  onSaveLtc?: () => void;
  onJumpToEditor: (index: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

interface LogLine {
  id: number;
  kind: "ok" | "rotate" | "err";
  text: string;
}

interface WorkerSlotState {
  profile: string;
  state: string;
  lastKeyId: number | null;
  count: number;
}

interface DraftReviewRow {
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
  retrying: boolean;
  checkingQa: boolean;
}

type ReviewTab = "all" | "passed" | "review" | "edited";

const FILTER_LABELS: Record<FilterKind, string> = {
  all: "Tất cả chuỗi",
  untranslated: "Chưa dịch / Còn EN",
  broken_tokens: "Lỗi thẻ biến [%...]",
  legacy_male: "Biến cũ [%male#]",
  has_tokens: "Có biến động [%...]",
  modified: "Đã chỉnh sửa",
  bookmarked: "Đã đánh dấu",
};

const TOPIC_LABELS: Record<TopicKind, string> = {
  all: "Tất cả chủ đề",
  transfer: "Chuyển nhượng & HĐ",
  media: "Họp báo & Truyền thông",
  match: "Trận đấu & Chiến thuật",
  squad: "Cầu thủ & Đào tạo trẻ",
  ui: "Giao diện & Menu",
  club: "CLB & Giải đấu",
  other: "Khác",
};

function isQaReportPassed(report: QaReport): boolean {
  return (
    !report.broken_token &&
    report.missing_tokens.length === 0 &&
    report.extra_tokens.length === 0 &&
    report.syntax_errors.length === 0
  );
}

function formatWorkerState(state: string): {
  label: string;
  dotCls: string;
  badgeCls: string;
} {
  const s = state.toLowerCase();
  if (s === "working" || s === "running" || s === "translating" || s === "active") {
    return {
      label: "Đang dịch",
      dotCls: "bg-emerald-400 animate-pulse",
      badgeCls: "bg-emerald-500/18 text-emerald-300",
    };
  }
  if (
    s === "rotating" ||
    s === "rotated" ||
    s === "cooldown" ||
    s === "retry" ||
    s === "waiting"
  ) {
    return {
      label: s === "cooldown" ? "Nghỉ 429" : "Tự xoay acc",
      dotCls: "bg-amber-400 animate-pulse",
      badgeCls: "bg-amber-500/18 text-amber-300",
    };
  }
  if (s === "error" || s === "failed") {
    return {
      label: "Có lỗi",
      dotCls: "bg-rose-400",
      badgeCls: "bg-rose-500/18 text-rose-300",
    };
  }
  if (s === "done" || s === "finished" || s === "completed") {
    return {
      label: "Hoàn tất",
      dotCls: "bg-emerald-400",
      badgeCls: "bg-emerald-500/16 text-emerald-300",
    };
  }
  if (s === "paused") {
    return {
      label: "Tạm dừng",
      dotCls: "bg-sky-400",
      badgeCls: "bg-sky-500/18 text-sky-300",
    };
  }
  if (s === "cancelled" || s === "stopped") {
    return {
      label: "Đã dừng",
      dotCls: "bg-amber-400",
      badgeCls: "bg-amber-500/16 text-amber-300",
    };
  }
  if (s === "idle") {
    return {
      label: "Sẵn sàng",
      dotCls: "bg-slate-400",
      badgeCls: "bg-slate-500/18 text-[var(--text-muted)]",
    };
  }
  return {
    label: state || "Đang chạy",
    dotCls: "bg-emerald-400",
    badgeCls: "bg-emerald-500/16 text-emerald-300",
  };
}

function dtoToReviewRow(dto: BatchDraftItemDto, autoApplied: boolean): DraftReviewRow {
  const hasText = dto.after_vi.trim().length > 0;
  const isApplied = autoApplied && !dto.error && hasText;
  return {
    index: dto.index,
    key_id: dto.key_id,
    english: dto.english,
    before_vi: dto.before_vi,
    ai_vi: dto.after_vi,
    current_vi: dto.after_vi,
    comment: dto.comment,
    qa_passed: dto.qa_passed,
    missing_tokens: dto.missing_tokens ?? [],
    extra_tokens: dto.extra_tokens ?? [],
    syntax_errors: dto.syntax_errors ?? [],
    profile_name: dto.profile_name || "",
    worker_id: dto.worker_id ?? 0,
    error: dto.error ?? null,
    selected: !isApplied && dto.qa_passed && !dto.error && hasText,
    applied: isApplied,
    applied_text: isApplied ? dto.after_vi : null,
    retrying: false,
    checkingQa: false,
  };
}

const REVIEW_PAGE_SIZE = 50;

export const BatchStudioPage: React.FC<BatchStudioPageProps> = ({
  active,
  currentFilter,
  activeTopic,
  stats,
  ai,
  savingLtc = false,
  restoredDrafts,
  onRestoredDraftsConsumed,
  onDraftsChange,
  onRunningChange,
  onOpenSettings,
  onOpenAutoFillTm,
  onApplied,
  onSaveLtc,
  onJumpToEditor,
  onNotify,
}) => {
  const [targetFilter, setTargetFilter] = useState<FilterKind>(
    currentFilter === "bookmarked" ? "bookmarked" : "untranslated"
  );
  const [targetTopic, setTargetTopic] = useState<TopicKind>(activeTopic);
  const [limit, setLimit] = useState<number>(25);
  const [chunkSize, setChunkSize] = useState<number>(8);
  const [concurrency, setConcurrency] = useState<number>(() => {
    const enabledCount = (ai?.profiles ?? []).filter((p) => p.enabled).length;
    return Math.min(Math.max(1, enabledCount), 3);
  });
  const [reviewBeforeApply, setReviewBeforeApply] = useState<boolean>(true);

  const [running, setRunning] = useState<boolean>(false);
  const [paused, setPaused] = useState<boolean>(false);
  const [stopping, setStopping] = useState<boolean>(false);
  const [applying, setApplying] = useState<boolean>(false);
  const [progress, setProgress] = useState<BatchProgressEvent | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [workers, setWorkers] = useState<Record<number, WorkerSlotState>>({});
  const [runConcurrency, setRunConcurrency] = useState<number>(1);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [logsOpen, setLogsOpen] = useState<boolean>(true);

  const [draftItems, setDraftItems] = useState<DraftReviewRow[]>([]);
  const [reviewTab, setReviewTab] = useState<ReviewTab>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [reviewPage, setReviewPage] = useState<number>(1);
  const [denseMode, setDenseMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("fm27_batch_dense") === "1";
    } catch {
      return false;
    }
  });
  const [lastRunAutoApplied, setLastRunAutoApplied] = useState<boolean>(false);
  const [retryingAll, setRetryingAll] = useState<boolean>(false);
  const [retryAllProgress, setRetryAllProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const hasManualConcurrencyRef = useRef<boolean>(false);
  const runAutoApplyRef = useRef<boolean>(false);
  const retryAllCancelRef = useRef<boolean>(false);
  const reviewScrollRef = useRef<HTMLDivElement | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const logSeqRef = useRef<number>(0);
  const qaTimersRef = useRef<Map<number, number>>(new Map());
  const qaReqSeqRef = useRef<Map<number, number>>(new Map());
  const textareaRefs = useRef<Map<number, HTMLTextAreaElement>>(new Map());
  const draftItemsRef = useRef<DraftReviewRow[]>([]);
  draftItemsRef.current = draftItems;

  const profiles = ai?.profiles ?? [];
  const enabledProfiles = useMemo(
    () => profiles.filter((p) => p.enabled),
    [profiles]
  );
  const activeProfile = useMemo(
    () =>
      profiles.find((p) => p.id === ai?.active_profile_id) ?? profiles[0] ?? null,
    [profiles, ai?.active_profile_id]
  );

  // Initialize concurrency default once AI profiles load if user hasn't manually picked
  useEffect(() => {
    if (!hasManualConcurrencyRef.current && !running && enabledProfiles.length > 0) {
      setConcurrency(Math.min(Math.max(1, enabledProfiles.length), 3));
    }
  }, [enabledProfiles.length, running]);

  const prevLtcPathRef = useRef<string>(stats?.ltc_path ?? "");
  useEffect(() => {
    const curPath = stats?.ltc_path ?? "";
    if (prevLtcPathRef.current && curPath && prevLtcPathRef.current !== curPath && !running) {
      setDraftItems([]);
      setProgress(null);
      setRunError(null);
      setWorkers({});
      setLogs([]);
    }
    prevLtcPathRef.current = curPath;
  }, [stats?.ltc_path, running]);

  // Keep topic synchronized with active workspace topic when idle
  useEffect(() => {
    if (!running) {
      setTargetTopic(activeTopic);
    }
  }, [activeTopic, running]);

  // Hydrate recovered batch drafts when session recovery is restored
  useEffect(() => {
    if (!restoredDrafts || restoredDrafts.length === 0) return;
    setDraftItems(
      restoredDrafts.map((d) => ({
        ...d,
        retrying: false,
        checkingQa: false,
      }))
    );
    setReviewTab("all");
    setLastRunAutoApplied(false);
    onRestoredDraftsConsumed?.();
  }, [restoredDrafts, onRestoredDraftsConsumed]);

  // Emit unapplied batch drafts to parent for debounced crash-recovery autosave
  useEffect(() => {
    if (!onDraftsChange) return;
    const unapplied: PersistedBatchDraft[] = draftItems
      .filter((r) => !r.applied)
      .map(
        ({
          retrying: _retrying,
          checkingQa: _checkingQa,
          ...rest
        }) => rest
      );
    onDraftsChange(unapplied);
  }, [draftItems, onDraftsChange]);

  // Cleanup all debounced QA timers on unmount
  useEffect(() => {
    return () => {
      for (const timer of qaTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      qaTimersRef.current.clear();
    };
  }, []);

  // Auto-scroll logs when open
  useEffect(() => {
    if (!logsOpen) return;
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs, logsOpen]);

  // Listen to backend batch-translate-progress continuously while mounted
  useEffect(() => {
    const unlistenPromise = listen<BatchProgressEvent>(
      "batch-translate-progress",
      (ev) => {
        const p = ev.payload;
        setProgress(p);

        const incomingItems = Array.isArray(p.new_items) ? p.new_items : [];
        if (incomingItems.length > 0) {
          const isAuto = runAutoApplyRef.current;
          setDraftItems((prev) => {
            const byIndex = new Map<number, number>();
            prev.forEach((row, pos) => byIndex.set(row.index, pos));
            const next = [...prev];
            for (const dto of incomingItems) {
              const row = dtoToReviewRow(dto, isAuto);
              const existingPos = byIndex.get(dto.index);
              if (existingPos !== undefined) {
                next[existingPos] = row;
              } else {
                byIndex.set(dto.index, next.length);
                next.push(row);
              }
            }
            return next;
          });
        }

        const succeededDelta =
          incomingItems.length > 0
            ? incomingItems.filter((item) => !item.error).length
            : !p.last_error && p.last_key_id !== null && !!p.last_vi
            ? 1
            : 0;

        if (typeof p.worker_id === "number" && p.worker_id >= 1) {
          const wid = p.worker_id;
          setWorkers((prev) => {
            const cur = prev[wid];
            const nextState =
              p.worker_state ??
              (p.finished
                ? p.cancelled
                  ? "cancelled"
                  : "done"
                : p.last_error
                ? "error"
                : p.rotated_note
                ? "rotated"
                : "working");
            return {
              ...prev,
              [wid]: {
                profile:
                  p.worker_profile ||
                  p.active_profile ||
                  cur?.profile ||
                  "Đang phân bổ...",
                state: nextState,
                lastKeyId: p.last_key_id ?? cur?.lastKeyId ?? null,
                count: (cur?.count ?? 0) + succeededDelta,
              },
            };
          });
        } else if (p.finished) {
          setWorkers((prev) => {
            const keys = Object.keys(prev);
            if (keys.length === 0) return prev;
            const next: Record<number, WorkerSlotState> = {};
            for (const k of keys) {
              const id = Number(k);
              if (id < 1) continue;
              const cur = prev[id];
              const st = cur.state.toLowerCase();
              next[id] =
                st === "error" || st === "failed"
                  ? cur
                  : {
                      ...cur,
                      state: p.cancelled ? "cancelled" : "done",
                    };
            }
            return next;
          });
        }

        const workerTag =
          typeof p.worker_id === "number" && p.worker_id >= 1
            ? `W${p.worker_id} · `
            : "";
        const profileName = p.worker_profile || p.active_profile || "AI";

        setLogs((prev) => {
          const next = [...prev];
          if (p.rotated_note) {
            next.push({
              id: ++logSeqRef.current,
              kind: "rotate",
              text: `${workerTag}${p.rotated_note} → ${profileName}`,
            });
          }
          if (p.last_error) {
            next.push({
              id: ++logSeqRef.current,
              kind: "err",
              text: `${workerTag}#${p.last_key_id ?? "?"}: ${p.last_error}`,
            });
          } else if (p.last_key_id !== null && p.last_vi) {
            next.push({
              id: ++logSeqRef.current,
              kind: "ok",
              text: `[${workerTag}${profileName}] #${p.last_key_id}: ${p.last_vi}`,
            });
          }
          return next.slice(-80);
        });
      }
    );

    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, []);

  // Derived counters for review workspace & parent notification
  const {
    passedCount,
    reviewCount,
    editedCount,
    appliedCount,
    pendingUnappliedCount,
    selectedCount,
  } = useMemo(() => {
      let passed = 0;
      let review = 0;
      let edited = 0;
      let applied = 0;
      let pendingUnapplied = 0;
      let selected = 0;

      for (const item of draftItems) {
        const isOk = item.qa_passed && !item.error;
        if (isOk) passed++;
        else review++;
        if (item.current_vi !== item.ai_vi) edited++;
        if (item.applied) applied++;
        else pendingUnapplied++;
        if (
          item.selected &&
          !item.applied &&
          !item.error &&
          item.current_vi.trim().length > 0
        ) {
          selected++;
        }
      }

      return {
        passedCount: passed,
        reviewCount: review,
        editedCount: edited,
        appliedCount: applied,
        pendingUnappliedCount: pendingUnapplied,
        selectedCount: selected,
      };
    }, [draftItems]);

  useEffect(() => {
    onRunningChange(running || retryingAll, pendingUnappliedCount);
  }, [running, retryingAll, pendingUnappliedCount, onRunningChange]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return draftItems.filter((item) => {
      if (reviewTab === "passed" && (!item.qa_passed || Boolean(item.error))) {
        return false;
      }
      if (reviewTab === "review" && item.qa_passed && !item.error) {
        return false;
      }
      if (reviewTab === "edited" && item.current_vi === item.ai_vi) {
        return false;
      }
      if (q) {
        const idStr = `#${item.key_id}`;
        const matches =
          idStr.includes(q) ||
          String(item.key_id).includes(q) ||
          item.english.toLowerCase().includes(q) ||
          item.current_vi.toLowerCase().includes(q) ||
          item.comment.toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [draftItems, reviewTab, searchQuery]);

  const totalReviewPages = Math.max(
    1,
    Math.ceil(visibleItems.length / REVIEW_PAGE_SIZE)
  );
  const safeReviewPage = Math.min(reviewPage, totalReviewPages);
  const pageStartIndex = (safeReviewPage - 1) * REVIEW_PAGE_SIZE;
  const pagedItems = useMemo(
    () =>
      visibleItems.slice(pageStartIndex, pageStartIndex + REVIEW_PAGE_SIZE),
    [visibleItems, pageStartIndex]
  );

  useEffect(() => {
    setReviewPage(1);
  }, [reviewTab, searchQuery]);

  useEffect(() => {
    try {
      localStorage.setItem("fm27_batch_dense", denseMode ? "1" : "0");
    } catch {
      // ignore
    }
  }, [denseMode]);

  useEffect(() => {
    if (reviewPage > totalReviewPages) {
      setReviewPage(totalReviewPages);
    }
  }, [reviewPage, totalReviewPages]);

  // Debounced live QA checker per row
  const scheduleRowQaCheck = useCallback(
    (index: number, english: string, vietnamese: string, immediate = false) => {
      const prevTimer = qaTimersRef.current.get(index);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }

      const seq = (qaReqSeqRef.current.get(index) ?? 0) + 1;
      qaReqSeqRef.current.set(index, seq);

      const runCheck = async () => {
        qaTimersRef.current.delete(index);
        try {
          const report = await api.checkQaText(english, vietnamese);
          if (qaReqSeqRef.current.get(index) !== seq) return;
          const passed = isQaReportPassed(report);
          setDraftItems((prev) =>
            prev.map((row) => {
              if (row.index !== index) return row;
              const becameClean =
                !row.qa_passed &&
                passed &&
                !row.applied &&
                !row.error &&
                row.current_vi.trim().length > 0;
              return {
                ...row,
                qa_passed: passed,
                missing_tokens: report.missing_tokens,
                extra_tokens: report.extra_tokens,
                syntax_errors: report.syntax_errors,
                selected: becameClean ? true : row.selected,
                checkingQa: false,
              };
            })
          );
        } catch {
          if (qaReqSeqRef.current.get(index) !== seq) return;
          setDraftItems((prev) =>
            prev.map((row) =>
              row.index === index ? { ...row, checkingQa: false } : row
            )
          );
        }
      };

      if (immediate) {
        void runCheck();
      } else {
        const timer = window.setTimeout(() => {
          void runCheck();
        }, 150);
        qaTimersRef.current.set(index, timer);
      }
    },
    []
  );

  const handleEditRow = useCallback(
    (index: number, nextText: string) => {
      const targetRow = draftItemsRef.current.find((r) => r.index === index);
      const rowEnglish = targetRow?.english ?? "";
      setDraftItems((prev) =>
        prev.map((row) => {
          if (row.index !== index) return row;
          const trimmed = nextText.trim();
          const changedAfterApply =
            row.applied && row.applied_text !== null && nextText !== row.applied_text;
          const nextApplied = changedAfterApply ? false : row.applied;
          const nextSelected =
            trimmed.length === 0
              ? false
              : changedAfterApply
              ? true
              : row.selected;
          return {
            ...row,
            current_vi: nextText,
            error: trimmed.length > 0 ? null : row.error,
            applied: nextApplied,
            selected: nextSelected,
            checkingQa: true,
          };
        })
      );
      if (targetRow) {
        scheduleRowQaCheck(index, rowEnglish, nextText, false);
      }
    },
    [scheduleRowQaCheck]
  );

  const insertTokenIntoRow = useCallback(
    (index: number, token: string) => {
      const targetRow = draftItemsRef.current.find((r) => r.index === index);
      if (!targetRow) return;
      const ta = textareaRefs.current.get(index);
      const current = targetRow.current_vi;

      if (ta) {
        const start = ta.selectionStart ?? current.length;
        const end = ta.selectionEnd ?? current.length;
        const before = current.slice(0, start);
        const after = current.slice(end);
        const needLeadSpace = before.length > 0 && !/[\s(\["']$/.test(before);
        const needTrailSpace = after.length > 0 && !/^[\s.,!?;:)\]"']/.test(after);
        const inserted = `${needLeadSpace ? " " : ""}${token}${needTrailSpace ? " " : ""}`;
        const nextText = `${before}${inserted}${after}`;
        const nextCursor = before.length + inserted.length;
        handleEditRow(index, nextText);
        window.requestAnimationFrame(() => {
          ta.focus();
          ta.setSelectionRange(nextCursor, nextCursor);
        });
      } else {
        const sep = current.length > 0 && !current.endsWith(" ") ? " " : "";
        handleEditRow(index, `${current}${sep}${token}`);
      }
    },
    [handleEditRow]
  );

  const handleRevertToAi = useCallback(
    (index: number) => {
      const targetRow = draftItemsRef.current.find((r) => r.index === index);
      if (!targetRow) return;
      const aiText = targetRow.ai_vi;
      setDraftItems((prev) =>
        prev.map((row) =>
          row.index === index
            ? {
                ...row,
                current_vi: aiText,
                applied:
                  row.applied_text !== null && aiText === row.applied_text
                    ? true
                    : false,
                checkingQa: true,
              }
            : row
        )
      );
      scheduleRowQaCheck(index, targetRow.english, aiText, true);
    },
    [scheduleRowQaCheck]
  );

  const handleRetryRow = useCallback(
    async (index: number) => {
      const targetRow = draftItemsRef.current.find((r) => r.index === index);
      if (!targetRow || targetRow.retrying || running || applying) return;

      setDraftItems((prev) =>
        prev.map((row) =>
          row.index === index ? { ...row, retrying: true, error: null } : row
        )
      );

      try {
        const res = await api.aiTranslateEntry(index);
        const qa = await api.checkQaText(targetRow.english, res.translated);
        const passed = isQaReportPassed(qa);
        const hasText = res.translated.trim().length > 0;

        setDraftItems((prev) =>
          prev.map((row) =>
            row.index === index
              ? {
                  ...row,
                  ai_vi: res.translated,
                  current_vi: res.translated,
                  profile_name: res.profile_name || row.profile_name,
                  qa_passed: passed,
                  missing_tokens: qa.missing_tokens,
                  extra_tokens: qa.extra_tokens,
                  syntax_errors: qa.syntax_errors,
                  error: null,
                  applied: false,
                  selected: passed && hasText,
                  retrying: false,
                  checkingQa: false,
                }
              : row
          )
        );
        onNotify(
          `Đã dịch lại #${targetRow.key_id} bằng ${res.profile_name}.`,
          passed ? "success" : "info"
        );
      } catch (err) {
        const msg = String(err);
        setDraftItems((prev) =>
          prev.map((row) =>
            row.index === index
              ? { ...row, error: msg, retrying: false }
              : row
          )
        );
        onNotify(`Dịch lại #${targetRow.key_id} thất bại: ${msg}`, "error");
      }
    },
    [running, applying, onNotify]
  );

  const handleRetryAllIssues = useCallback(async () => {
    if (running || applying || retryingAll) return;
    const targets = draftItemsRef.current.filter(
      (row) => !row.applied && (Boolean(row.error) || !row.qa_passed)
    );
    if (targets.length === 0) return;

    retryAllCancelRef.current = false;
    setRetryingAll(true);
    setRetryAllProgress({ done: 0, total: targets.length });

    let fixed = 0;
    let done = 0;

    for (const target of targets) {
      if (retryAllCancelRef.current) break;

      setDraftItems((prev) =>
        prev.map((row) =>
          row.index === target.index
            ? { ...row, retrying: true, error: null }
            : row
        )
      );

      try {
        const res = await api.aiTranslateEntry(target.index);
        const qa = await api.checkQaText(target.english, res.translated);
        const passed = isQaReportPassed(qa);
        const hasText = res.translated.trim().length > 0;
        if (passed && hasText) fixed++;

        setDraftItems((prev) =>
          prev.map((row) =>
            row.index === target.index
              ? {
                  ...row,
                  ai_vi: res.translated,
                  current_vi: res.translated,
                  profile_name: res.profile_name || row.profile_name,
                  qa_passed: passed,
                  missing_tokens: qa.missing_tokens,
                  extra_tokens: qa.extra_tokens,
                  syntax_errors: qa.syntax_errors,
                  error: null,
                  applied: false,
                  selected: passed && hasText,
                  retrying: false,
                  checkingQa: false,
                }
              : row
          )
        );
      } catch (err) {
        const msg = String(err);
        setDraftItems((prev) =>
          prev.map((row) =>
            row.index === target.index
              ? { ...row, error: msg, retrying: false }
              : row
          )
        );
      }

      done++;
      setRetryAllProgress({ done, total: targets.length });
    }

    setRetryingAll(false);
    setRetryAllProgress(null);

    if (retryAllCancelRef.current) {
      onNotify(
        `Đã dừng dịch lại (${done}/${targets.length} dòng · ${fixed} dòng đạt QA).`,
        "info"
      );
    } else {
      onNotify(
        `Đã dịch lại ${done} dòng lỗi — ${fixed}/${done} dòng đạt chuẩn biến QA.`,
        fixed > 0 ? "success" : "info"
      );
    }
  }, [running, applying, retryingAll, onNotify]);

  const handleRowKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>, currentIndex: number) => {
      if (!(e.ctrlKey || e.metaKey) || e.key !== "Enter") return;
      e.preventDefault();

      const row = draftItemsRef.current.find((r) => r.index === currentIndex);
      if (
        row &&
        !row.applied &&
        !row.error &&
        row.qa_passed &&
        row.current_vi.trim().length > 0 &&
        !row.selected
      ) {
        setDraftItems((prev) =>
          prev.map((r) =>
            r.index === currentIndex ? { ...r, selected: true } : r
          )
        );
      }

      const pos = pagedItems.findIndex((r) => r.index === currentIndex);
      if (pos >= 0 && pos + 1 < pagedItems.length) {
        const nextIdx = pagedItems[pos + 1].index;
        const nextTa = textareaRefs.current.get(nextIdx);
        if (nextTa) {
          nextTa.focus();
          nextTa.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    },
    [pagedItems]
  );

  const handleStart = async () => {
    if (running || retryingAll || !stats?.loaded) return;
    const autoApply = !reviewBeforeApply;
    runAutoApplyRef.current = autoApply;

    setRunning(true);
    setPaused(false);
    setStopping(false);
    setProgress(null);
    setRunError(null);
    setWorkers({});
    setRunConcurrency(concurrency);
    setLogs([]);
    setDraftItems([]);
    setReviewTab("all");
    setLastRunAutoApplied(autoApply);

    try {
      const res = await api.runBatchTranslate(
        targetFilter,
        limit,
        chunkSize,
        concurrency,
        targetTopic,
        autoApply
      );
      if (autoApply) {
        await onApplied(res.affected, res.stats);
        onNotify(
          `Đã dịch và áp dụng thẳng ${res.affected.toLocaleString("vi-VN")} dòng vào bản dịch (nhấn Lưu .ltc để ghi ra file game).`,
          "success"
        );
      } else if (draftItemsRef.current.length === 0) {
        onNotify(
          "Không có dòng nào cần dịch trong phạm vi đã chọn.",
          "info"
        );
      } else {
        onNotify(
          "Hoàn tất tạo bản nháp AI — kiểm tra, chỉnh sửa rồi bấm Áp dụng vào bản dịch.",
          "success"
        );
      }
    } catch (err) {
      const msg = String(err);
      setRunError(msg);
      setWorkers((prev) => {
        const keys = Object.keys(prev);
        if (keys.length === 0) return prev;
        const next: Record<number, WorkerSlotState> = {};
        for (const k of keys) {
          const id = Number(k);
          if (id < 1) continue;
          const w = prev[id];
          const st = w.state.toLowerCase();
          next[id] =
            st === "working" || st === "translating" || st === "rotated" || st === "waiting"
              ? { ...w, state: "error" }
              : w;
        }
        return next;
      });
      onNotify(msg, "error");
    } finally {
      setRunning(false);
      setPaused(false);
      setStopping(false);
    }
  };

  const handleTogglePause = async () => {
    if (!running || stopping) return;
    try {
      if (paused) {
        await api.resumeBatchTranslate();
        setPaused(false);
        onNotify("Đã tiếp tục dịch hàng loạt AI", "info");
      } else {
        await api.pauseBatchTranslate();
        setPaused(true);
        onNotify("Đã tạm dừng sau lô hiện tại — bấm Tiếp tục bất kỳ lúc nào", "info");
      }
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  const handleStop = async () => {
    if (!running || stopping) return;
    setStopping(true);
    try {
      await api.cancelBatchTranslate();
      onNotify(
        "Đang dừng sau lô hiện tại — các bản dịch đã hoàn thành vẫn được giữ lại.",
        "info"
      );
    } catch {
      // ignore
    }
  };

  const handleToggleRowSelect = (index: number) => {
    setDraftItems((prev) =>
      prev.map((row) => {
        if (row.index !== index) return row;
        if (row.applied || row.error || row.current_vi.trim().length === 0)
          return row;
        return { ...row, selected: !row.selected };
      })
    );
  };

  const handleSelectQaPassed = () => {
    setDraftItems((prev) =>
      prev.map((row) => ({
        ...row,
        selected:
          !row.applied &&
          row.qa_passed &&
          !row.error &&
          row.current_vi.trim().length > 0,
      }))
    );
  };

  const handleSelectAll = () => {
    setDraftItems((prev) =>
      prev.map((row) => ({
        ...row,
        selected: !row.applied && !row.error && row.current_vi.trim().length > 0,
      }))
    );
  };

  const handleClearSelection = () => {
    setDraftItems((prev) => prev.map((row) => ({ ...row, selected: false })));
  };

  const handleClearDrafts = () => {
    if (running || applying) return;
    setDraftItems([]);
    setSearchQuery("");
    setReviewTab("all");
    setLastRunAutoApplied(false);
    setProgress(null);
    setRunError(null);
    setWorkers({});
    setLogs([]);
  };

  const handleApplySelected = async () => {
    if (applying || running) return;
    const targets = draftItems.filter(
      (row) =>
        row.selected &&
        !row.applied &&
        !row.error &&
        row.current_vi.trim().length > 0
    );
    if (targets.length === 0) return;

    setApplying(true);
    try {
      const updates: [number, string][] = targets.map((r) => [
        r.index,
        r.current_vi,
      ]);
      const res = await api.applyBatchDrafts(updates);
      const appliedMap = new Map<number, string>(updates);

      setDraftItems((prev) =>
        prev.map((row) => {
          const appliedVal = appliedMap.get(row.index);
          if (appliedVal === undefined) return row;
          return {
            ...row,
            applied: true,
            applied_text: appliedVal,
            selected: false,
          };
        })
      );

      await onApplied(res.affected, res.stats);
      onNotify(
        `Đã áp dụng ${res.affected.toLocaleString("vi-VN")} bản dịch vào bộ nhớ làm việc (nhấn Lưu .ltc hoặc Ctrl+S để ghi ra file game; Ctrl+Z để hoàn tác).`,
        "success"
      );
    } catch (err) {
      onNotify(`Áp dụng bản nháp thất bại: ${String(err)}`, "error");
    } finally {
      setApplying(false);
    }
  };

  const scopeOptions: { id: FilterKind; label: string; count?: number }[] = [
    {
      id: "untranslated",
      label: "Chưa dịch / Còn EN",
      count: stats?.untranslated ?? 0,
    },
    {
      id: "bookmarked",
      label: "Đã đánh dấu",
      count: stats?.bookmarked ?? 0,
    },
  ];
  if (currentFilter !== "untranslated" && currentFilter !== "bookmarked") {
    scopeOptions.push({
      id: currentFilter,
      label: `Bộ lọc: ${FILTER_LABELS[currentFilter]}`,
    });
  }

  const activeTopicCount =
    activeTopic !== "all" && stats?.topic_counts
      ? stats.topic_counts[activeTopic]
      : undefined;

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  // Strictly 1..N worker slots (zero phantom worker #0)
  const validWorkerIds = Object.keys(workers)
    .map(Number)
    .filter((id) => Number.isFinite(id) && id >= 1);
  const maxSeenWorkerId =
    validWorkerIds.length > 0 ? Math.max(...validWorkerIds) : 0;
  const workerSlotCount = Math.max(
    running ? runConcurrency : Math.max(runConcurrency, concurrency),
    maxSeenWorkerId
  );

  const progressBarGradient = runError
    ? "bg-gradient-to-r from-rose-500 to-rose-400"
    : progress?.cancelled
    ? "bg-gradient-to-r from-amber-500 to-amber-300"
    : "bg-gradient-to-r from-violet-500 via-emerald-400 to-teal-300";

  return (
    <div
      aria-hidden={!active}
      className={
        active
          ? "flex h-full min-h-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]"
          : "hidden"
      }
    >
      {/* Left Control & Workers Column (Compact) */}
      <aside className="studio-scroll flex w-[296px] shrink-0 flex-col space-y-2.5 overflow-y-auto bg-[var(--bg-surface)]/70 p-3">
        {/* Studio Header */}
        <div className="flex items-center gap-2 px-0.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/18 text-violet-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              Dịch hàng loạt Studio
            </h2>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              Đa luồng AI · Duyệt &amp; sửa trực tiếp
            </p>
          </div>
        </div>

        {/* Pool AI Card */}
        <div className="space-y-1.5 rounded-xl bg-[var(--bg-card)] p-2.5 shadow-[var(--card-shadow)]">
          <div className="flex items-start justify-between gap-1.5">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                <Users className="h-3 w-3 shrink-0 text-emerald-400" />
                <span>Pool tài khoản AI</span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="max-w-full truncate rounded-md bg-emerald-500/18 px-1.5 py-0.5 text-xs font-semibold text-emerald-300">
                  {activeProfile?.name ?? "Chưa chọn"}
                </span>
                {enabledProfiles.length > 1 && (
                  <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                    +{enabledProfiles.length - 1} dự phòng
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenSettings}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Settings className="h-3 w-3" />
              <span>Quản lý</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium ${
                ai?.auto_rotate
                  ? "bg-amber-500/14 text-amber-300"
                  : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
              }`}
            >
              <Zap className="h-2.5 w-2.5" />
              <span>Xoay 429: {ai?.auto_rotate ? "Bật" : "Tắt"}</span>
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium ${
                ai?.round_robin
                  ? "bg-sky-500/14 text-sky-300"
                  : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
              }`}
            >
              <Shuffle className="h-2.5 w-2.5" />
              <span>Xoay đều: {ai?.round_robin ? "Bật" : "Tắt"}</span>
            </span>
          </div>
        </div>

        {/* Configuration Card */}
        <div className="space-y-2.5 rounded-xl bg-[var(--bg-card)] p-2.5 text-xs shadow-[var(--card-shadow)]">
          {/* Scope Pills */}
          <div>
            <div className="mb-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              Nhóm chuỗi cần dịch
            </div>
            <div className="flex flex-wrap gap-1">
              {scopeOptions.map((opt) => {
                const selected = targetFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={running}
                    onClick={() => setTargetFilter(opt.id)}
                    className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition disabled:opacity-50 ${
                      selected
                        ? "bg-emerald-500/18 text-emerald-300 shadow-[0_0_0_1.5px_rgba(16,185,129,0.32)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {opt.count !== undefined && (
                      <span className="tabular-nums rounded bg-[var(--bg-input)]/80 px-1 py-0.5 text-[10px] leading-none text-[var(--text-secondary)]">
                        {opt.count.toLocaleString("vi-VN")}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Topic Toggle when activeTopic !== "all" */}
          {activeTopic !== "all" && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                <Tag className="h-3.5 w-3.5 text-sky-400" />
                <span>Phạm vi chủ đề Game</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setTargetTopic(activeTopic)}
                  className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium transition disabled:opacity-50 ${
                    targetTopic === activeTopic
                      ? "bg-sky-500/18 text-sky-300 shadow-[0_0_0_2px_rgba(56,189,248,0.32)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>Chỉ chủ đề: {TOPIC_LABELS[activeTopic]}</span>
                  {activeTopicCount !== undefined && (
                    <span className="tabular-nums rounded-md bg-[var(--bg-input)]/80 px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                      {activeTopicCount.toLocaleString("vi-VN")}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => setTargetTopic("all")}
                  className={`rounded-xl px-2.5 py-1.5 text-[11.5px] font-medium transition disabled:opacity-50 ${
                    targetTopic === "all"
                      ? "bg-emerald-500/18 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.32)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  Tất cả chủ đề
                </button>
              </div>
            </div>
          )}

          {/* Count Limit */}
          <div>
            <div className="mb-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              Số dòng tối đa
            </div>
            <div className="grid grid-cols-6 gap-1">
              {[
                { v: 10, l: "10" },
                { v: 25, l: "25" },
                { v: 50, l: "50" },
                { v: 100, l: "100" },
                { v: 250, l: "250" },
                { v: 0, l: "Hết" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  disabled={running}
                  onClick={() => setLimit(opt.v)}
                  className={`tabular-nums rounded-lg py-1 text-xs font-semibold transition disabled:opacity-50 ${
                    limit === opt.v
                      ? "bg-violet-500/20 text-violet-300 shadow-[0_0_0_1.5px_rgba(139,92,246,0.32)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>

          {/* Chunk Size */}
          <div>
            <div className="mb-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              Gộp dòng / 1 lượt AI
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[
                { v: 1, l: "1" },
                { v: 5, l: "5" },
                { v: 8, l: "8" },
                { v: 12, l: "12" },
              ].map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  disabled={running}
                  onClick={() => setChunkSize(opt.v)}
                  className={`tabular-nums rounded-lg py-1 text-xs font-semibold transition disabled:opacity-50 ${
                    chunkSize === opt.v
                      ? "bg-sky-500/20 text-sky-300 shadow-[0_0_0_1.5px_rgba(56,189,248,0.32)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {opt.l}
                </button>
              ))}
            </div>
          </div>

          {/* Parallel Workers */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                <Cpu className="h-3 w-3 text-emerald-400" />
                <span>Luồng song song</span>
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {enabledProfiles.length} acc bật
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {[1, 2, 3, 4].map((w) => (
                <button
                  key={w}
                  type="button"
                  disabled={running}
                  onClick={() => {
                    hasManualConcurrencyRef.current = true;
                    setConcurrency(w);
                  }}
                  className={`tabular-nums rounded-xl py-1.5 text-[11.5px] font-semibold transition disabled:opacity-50 ${
                    concurrency === w
                      ? "bg-emerald-500/20 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.3)]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {w} luồng
                </button>
              ))}
            </div>
          </div>

          {/* Review Mode Switch */}
          <div>
            <div className="mb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              Chế độ áp dụng
            </div>
            <div className="grid grid-cols-1 gap-1.5 rounded-xl bg-[var(--bg-input)] p-1">
              <button
                type="button"
                disabled={running}
                onClick={() => setReviewBeforeApply(true)}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-left transition disabled:opacity-50 ${
                  reviewBeforeApply
                    ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[0_0_0_1.5px_rgba(16,185,129,0.35)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                    reviewBeforeApply
                      ? "bg-emerald-500 text-white"
                      : "bg-[var(--bg-elevated)]"
                  }`}
                >
                  {reviewBeforeApply && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold leading-tight">
                    Duyệt &amp; chỉnh sửa trước khi áp dụng
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                    Mặc định an toàn · Sửa tay ngay bảng bên phải
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={running}
                onClick={() => setReviewBeforeApply(false)}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-left transition disabled:opacity-50 ${
                  !reviewBeforeApply
                    ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[0_0_0_1.5px_rgba(139,92,246,0.4)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                    !reviewBeforeApply
                      ? "bg-violet-500 text-white"
                      : "bg-[var(--bg-elevated)]"
                  }`}
                >
                  {!reviewBeforeApply && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold leading-tight">
                    Áp dụng thẳng vào bản dịch
                  </div>
                  <div className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                    Đưa vào vùng làm việc ngay khi xong · Vẫn xem &amp; sửa lại được
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>

        {/* Primary Action CTA */}
        <div>
          {running ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleTogglePause()}
                disabled={stopping}
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${
                  paused
                    ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                    : "bg-sky-500/20 text-sky-300 hover:bg-sky-500/30"
                }`}
              >
                {paused ? (
                  <Play className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
                <span>{paused ? "Tiếp tục" : "Tạm dừng"}</span>
              </button>
              <button
                type="button"
                onClick={handleStop}
                disabled={stopping}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-500/20 px-3 py-2.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/30 disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>{stopping ? "Đang dừng..." : "Dừng hẳn"}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={handleStart}
                disabled={!stats?.loaded || retryingAll}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-500 px-3.5 py-2.5 text-[13px] font-semibold text-white shadow-[0_8px_20px_-6px_rgba(139,92,246,0.55)] transition hover:bg-violet-400 disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Bắt đầu dịch hàng loạt</span>
              </button>
              {onOpenAutoFillTm && (stats?.untranslated ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={onOpenAutoFillTm}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500/14 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/22"
                >
                  <DatabaseZap className="h-3.5 w-3.5" />
                  <span>Tự điền TM 100% trước (0 token AI)</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live Progress + Stable Multi-Worker Cards */}
        {(running || progress || runError) && (
          <div className="space-y-3 rounded-2xl bg-[var(--bg-card)] p-3.5 shadow-[var(--card-shadow)]">
            <div className="flex items-start justify-between gap-2 text-xs">
              <div className="flex min-w-0 items-center gap-2 font-semibold text-[var(--text-primary)]">
                {running ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
                ) : runError ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                ) : progress?.cancelled ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                )}
                <span className="truncate">
                  {running
                    ? stopping
                      ? "Đang dừng lại an toàn..."
                      : paused
                      ? "Đang tạm dừng (chờ Tiếp tục)..."
                      : progress?.active_profile
                      ? `Đang dịch (${progress.active_profile})`
                      : "Đang khởi chạy AI..."
                    : runError
                    ? "Dịch hàng loạt gặp lỗi"
                    : progress?.cancelled
                    ? "Đã dừng theo yêu cầu"
                    : "Hoàn tất dịch hàng loạt!"}
                </span>
              </div>
              <span className="tabular-nums shrink-0 font-bold text-[var(--text-primary)]">
                {pct}%
              </span>
            </div>

            {!running && runError && (
              <div className="rounded-xl bg-rose-500/14 px-3 py-2 text-[11.5px] leading-relaxed text-rose-300">
                {runError}
              </div>
            )}

            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${progressBarGradient}`}
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums text-[11px]">
              <div className="flex items-center gap-2.5">
                <span className="font-medium text-emerald-300">
                  Xong: {progress?.succeeded ?? 0}
                </span>
                {(progress?.failed ?? 0) > 0 && (
                  <span className="font-medium text-rose-300">
                    Lỗi: {progress?.failed ?? 0}
                  </span>
                )}
              </div>
              <span className="text-[var(--text-muted)]">
                {progress?.done ?? 0} / {progress?.total ?? 0} dòng
              </span>
            </div>

            {/* Stable Multi-Worker Slots (1..N, zero phantom #0) */}
            <div className="space-y-1.5">
              {Array.from({ length: workerSlotCount }, (_, idx) => {
                const slotNum = idx + 1;
                const w = workers[slotNum];
                if (w) {
                  const st = formatWorkerState(w.state);
                  return (
                    <div
                      key={slotNum}
                      className="animate-fade-slide flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-input)] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${st.dotCls}`}
                          />
                          <span className="text-[11px] font-bold text-[var(--text-primary)]">
                            Luồng #{slotNum}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold ${st.badgeCls}`}
                          >
                            {st.label}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                          {w.profile}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-[11px] font-bold text-emerald-300">
                          {w.count} dòng
                        </div>
                        {w.lastKeyId !== null && (
                          <div className="font-mono text-[9.5px] text-[var(--text-muted)]">
                            #{w.lastKeyId}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }

                const fallbackState = running
                  ? {
                      dot: "animate-pulse bg-emerald-400",
                      sub: "Đang chờ phân bổ...",
                    }
                  : runError
                  ? { dot: "bg-rose-400", sub: "Dừng do lỗi" }
                  : progress?.cancelled
                  ? { dot: "bg-amber-400", sub: "Đã dừng" }
                  : { dot: "bg-slate-500", sub: "Chưa dùng" };

                return (
                  <div
                    key={slotNum}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-input)]/75 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${fallbackState.dot}`}
                        />
                        <span className="text-[11px] font-bold text-[var(--text-primary)]">
                          Luồng #{slotNum}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                        {fallbackState.sub}
                      </div>
                    </div>
                    <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                      0 dòng
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Collapsible Account Rotation & Stream Logs */}
        {logs.length > 0 && (
          <div className="rounded-2xl bg-[var(--bg-card)] p-3 shadow-[var(--card-shadow)]">
            <button
              type="button"
              onClick={() => setLogsOpen((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg px-1 py-0.5 text-left text-[11px] font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)]"
            >
              <span className="flex items-center gap-1.5">
                {logsOpen ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <Terminal className="h-3.5 w-3.5 text-violet-300" />
                <span>Nhật ký xoay acc</span>
              </span>
              <span className="tabular-nums rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                {logs.length}
              </span>
            </button>

            {logsOpen && (
              <div
                ref={logContainerRef}
                className="studio-scroll mt-2 max-h-48 space-y-1 overflow-y-auto rounded-xl bg-[var(--bg-input)] p-2.5 font-mono text-[10.5px]"
              >
                {logs.map((line) => (
                  <div
                    key={line.id}
                    title={line.text}
                    className={`truncate ${
                      line.kind === "err"
                        ? "text-rose-300"
                        : line.kind === "rotate"
                        ? "font-semibold text-amber-300"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {line.text}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Right Full-Height Editable Review Workspace */}
      <section className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
        {/* Sticky Review Toolbar (Compact) */}
        <header className="sticky top-0 z-10 shrink-0 space-y-2 bg-[var(--bg-surface)]/85 px-4 py-2.5 backdrop-blur-md">
          {/* Top row: Filter Tabs + Auto-Apply Badge + Apply CTA */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "all" as ReviewTab, label: "Tất cả", count: draftItems.length },
                  { id: "passed" as ReviewTab, label: "Đạt QA", count: passedCount },
                  {
                    id: "review" as ReviewTab,
                    label: "Cần xem / Lỗi",
                    count: reviewCount,
                  },
                  {
                    id: "edited" as ReviewTab,
                    label: "Đã sửa tay",
                    count: editedCount,
                  },
                ] as const
              ).map((tab) => {
                const isSelected = reviewTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReviewTab(tab.id)}
                    className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                      isSelected
                        ? "bg-[var(--bg-active)] font-semibold text-emerald-300 shadow-[0_0_0_1px_rgba(16,185,129,0.22)]"
                        : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`tabular-nums rounded px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                        tab.id === "review" && tab.count > 0
                          ? "bg-rose-500/18 text-rose-300"
                          : tab.id === "edited" && tab.count > 0
                          ? "bg-amber-500/18 text-amber-300"
                          : isSelected
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {lastRunAutoApplied && draftItems.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  <span>Đã áp dụng tự động</span>
                </span>
              )}

              <button
                type="button"
                onClick={handleApplySelected}
                disabled={selectedCount === 0 || applying || running || retryingAll}
                title="Đưa các bản dịch đã chọn vào không gian làm việc (có thể hoàn tác Ctrl+Z, sau đó bấm Lưu .ltc để ghi ra file game)"
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-[13px] font-semibold text-slate-950 shadow-[0_4px_16px_-4px_rgba(16,185,129,0.5)] transition hover:bg-emerald-400 disabled:opacity-40 disabled:shadow-none"
              >
                {applying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" />
                )}
                <span>
                  {lastRunAutoApplied
                    ? `Cập nhật ${selectedCount} dòng vào bản dịch`
                    : `Áp dụng ${selectedCount} dòng vào bản dịch`}
                </span>
              </button>

              {appliedCount > 0 &&
                (stats?.modified ?? 0) > 0 &&
                onSaveLtc &&
                !running &&
                !applying && (
                  <button
                    type="button"
                    onClick={onSaveLtc}
                    disabled={savingLtc}
                    title="Ghi toàn bộ thay đổi đã áp dụng ra file .ltc cho game (Ctrl+S)"
                    className="flex items-center gap-1.5 rounded-lg bg-sky-500/18 px-3 py-1.5 text-[11.5px] font-semibold text-sky-300 transition hover:bg-sky-500/28 disabled:opacity-45"
                  >
                    {savingLtc ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {savingLtc
                        ? "Đang lưu .ltc..."
                        : `Lưu file .ltc (+${stats?.modified})`}
                    </span>
                  </button>
                )}
            </div>
          </div>

          {/* Second row: Search Input + Density Switch + Bulk Selection & Batch Retry Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[200px] flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm #KeyID, EN, VI trong bảng nháp..."
                className="w-full rounded-lg bg-[var(--bg-input)] py-1 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition focus:shadow-[0_0_0_2px_rgba(16,185,129,0.4)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  title="Xóa từ khóa tìm kiếm"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {/* Compact / Ultra-Dense View Toggle */}
              <div className="mr-1 flex items-center rounded-lg bg-[var(--bg-input)] p-0.5">
                <button
                  type="button"
                  onClick={() => setDenseMode(false)}
                  title="Chế độ thẻ gọn (hiển thị đầy đủ ngữ cảnh & thông tin luồng)"
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    !denseMode
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                  }`}
                >
                  <LayoutGrid className="h-3 w-3" />
                  <span>Thẻ gọn</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDenseMode(true)}
                  title="Chế độ bảng siêu gọn (xem & sửa nhiều dòng nhất trên 1 màn hình)"
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    denseMode
                      ? "bg-emerald-500/20 text-emerald-300 shadow-sm"
                      : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                  }`}
                >
                  <LayoutList className="h-3 w-3" />
                  <span>Siêu gọn</span>
                </button>
              </div>

              {retryingAll ? (
                <button
                  type="button"
                  onClick={() => {
                    retryAllCancelRef.current = true;
                  }}
                  className="flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/30"
                >
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>
                    Dừng ({retryAllProgress?.done ?? 0}/
                    {retryAllProgress?.total ?? 0})
                  </span>
                </button>
              ) : (
                reviewCount > 0 && (
                  <button
                    type="button"
                    disabled={running || applying}
                    onClick={() => void handleRetryAllIssues()}
                    title="Tự động gọi AI dịch lại lần lượt toàn bộ các dòng lỗi AI hoặc lỗi thẻ biến"
                    className="flex items-center gap-1 rounded-lg bg-violet-500/18 px-2.5 py-1 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/28 disabled:opacity-40"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Dịch lại {reviewCount} lỗi</span>
                  </button>
                )
              )}

              <button
                type="button"
                disabled={draftItems.length === 0 || running || applying || retryingAll}
                onClick={handleSelectQaPassed}
                className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-emerald-300 transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                Đạt QA
              </button>
              <button
                type="button"
                disabled={draftItems.length === 0 || running || applying || retryingAll}
                onClick={handleSelectAll}
                className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                Tất cả
              </button>
              <button
                type="button"
                disabled={selectedCount === 0 || running || applying || retryingAll}
                onClick={handleClearSelection}
                className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                Bỏ chọn
              </button>
              <button
                type="button"
                disabled={draftItems.length === 0 || running || applying || retryingAll}
                onClick={handleClearDrafts}
                className="flex items-center gap-1 rounded-lg bg-rose-500/12 px-2.5 py-1 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-40"
              >
                <Trash2 className="h-3 w-3" />
                <span>Xóa nháp</span>
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Review Body */}
        <div ref={reviewScrollRef} className="studio-scroll flex-1 overflow-y-auto p-3">
          {draftItems.length === 0 ? (
            <div className="flex h-full min-h-[360px] items-center justify-center p-2">
              <div className="animate-fade-slide w-full max-w-3xl rounded-2xl bg-[var(--bg-card)] p-5 shadow-[var(--card-shadow)]">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-500/16 text-violet-300">
                    {running ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Sparkles className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                      {running
                        ? "Đang kết nối AI và nhận lô bản dịch đầu tiên..."
                        : "Không gian duyệt & chỉnh sửa bản dịch AI"}
                    </h3>
                    <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                      {running
                        ? "Bản dịch sẽ đổ về trực tiếp tại đây theo từng lô — bạn có thể chuyển trang khác mà tiến trình vẫn chạy nền."
                        : "Quy trình 3 bước giúp Việt hóa nhanh, giữ nguyên 100% thẻ biến FM27."}
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="rounded-xl bg-[var(--bg-surface)] p-3.5">
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--text-primary)]">
                      <span className="flex h-5 w-5 items-center justify-center rounded-lg bg-violet-500/20 text-[11px] font-bold text-violet-300">
                        1
                      </span>
                      <span>Chọn luồng &amp; phạm vi</span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      Chọn nhóm chuỗi, chủ đề và số luồng AI song song ở cột điều khiển bên trái.
                    </p>
                  </div>

                  <div className="rounded-xl bg-[var(--bg-surface)] p-3.5">
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--text-primary)]">
                      <span className="flex h-5 w-5 items-center justify-center rounded-lg bg-sky-500/20 text-[11px] font-bold text-sky-300">
                        2
                      </span>
                      <span>Duyệt &amp; sửa trực tiếp</span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      Chỉnh tay ngay từng câu, nhấp thẻ biến để chèn nhanh và kiểm tra QA tức thì.
                    </p>
                  </div>

                  <div className="rounded-xl bg-[var(--bg-surface)] p-3.5">
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-[var(--text-primary)]">
                      <span className="flex h-5 w-5 items-center justify-center rounded-lg bg-emerald-500/20 text-[11px] font-bold text-emerald-300">
                        3
                      </span>
                      <span>Áp dụng 1 chạm</span>
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      Bấm Áp dụng vào bản dịch khi đã ưng ý — mọi thay đổi vẫn hỗ trợ Ctrl+Z hoàn tác.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--bg-card)]/60 p-8 text-center">
              <Layers className="h-7 w-7 text-[var(--text-muted)]" />
              <div className="text-[13px] font-medium text-[var(--text-secondary)]">
                Không có bản nháp nào khớp bộ lọc hiện tại.
              </div>
              <button
                type="button"
                onClick={() => {
                  setReviewTab("all");
                  setSearchQuery("");
                }}
                className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
              >
                Hiển thị tất cả ({draftItems.length})
              </button>
            </div>
          ) : (
            <div className={denseMode ? "space-y-1.5 pb-4" : "space-y-2 pb-5"}>
              {denseMode && (
                <div className="hidden xl:grid xl:grid-cols-[22px_94px_minmax(0,1fr)_minmax(0,1.15fr)_74px] items-center gap-2.5 px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <span />
                  <span>Key / QA</span>
                  <span>Bản gốc EN (nhấp biến để chèn)</span>
                  <span>Bản dịch tiếng Việt (chỉnh trực tiếp · Ctrl+↵)</span>
                  <span className="text-right">Thao tác</span>
                </div>
              )}

              {totalReviewPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-card)]/70 px-3.5 py-2 text-[11.5px] text-[var(--text-secondary)]">
                  <span className="tabular-nums">
                    Hiển thị{" "}
                    <strong className="text-[var(--text-primary)]">
                      {pageStartIndex + 1}–
                      {Math.min(
                        pageStartIndex + REVIEW_PAGE_SIZE,
                        visibleItems.length
                      )}
                    </strong>{" "}
                    / {visibleItems.length.toLocaleString("vi-VN")} bản nháp
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeReviewPage <= 1}
                      onClick={() => {
                        setReviewPage((p) => Math.max(1, p - 1));
                        reviewScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Trước</span>
                    </button>
                    <span className="tabular-nums rounded-lg bg-[var(--bg-input)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
                      Trang {safeReviewPage} / {totalReviewPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeReviewPage >= totalReviewPages}
                      onClick={() => {
                        setReviewPage((p) => Math.min(totalReviewPages, p + 1));
                        reviewScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
                    >
                      <span>Sau</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {pagedItems.map((item) => {
                const isEdited = item.current_vi !== item.ai_vi;
                const canSelect =
                  !item.applied &&
                  !item.error &&
                  !applying &&
                  !running &&
                  item.current_vi.trim().length > 0;
                const hasBeforeVi =
                  item.before_vi !== item.english &&
                  item.before_vi.trim().length > 0;
                const estRows = Math.min(
                  5,
                  Math.max(
                    denseMode ? 1 : 2,
                    Math.ceil(
                      Math.max(item.current_vi.length, item.english.length) /
                        (denseMode ? 68 : 62)
                    )
                  )
                );

                if (denseMode) {
                  return (
                    <article
                      key={item.index}
                      className={`grid grid-cols-1 gap-2 rounded-xl bg-[var(--bg-card)] px-2.5 py-2 transition-all xl:grid-cols-[22px_94px_minmax(0,1fr)_minmax(0,1.15fr)_74px] xl:items-start xl:gap-2.5 ${
                        item.error || (!item.qa_passed && !item.checkingQa)
                          ? "shadow-[0_0_0_1.5px_rgba(244,63,94,0.28)]"
                          : item.selected
                          ? "shadow-[0_0_0_1.5px_rgba(16,185,129,0.26)]"
                          : "shadow-[var(--card-shadow)]"
                      }`}
                    >
                      {/* Checkbox */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={item.selected}
                        disabled={!canSelect}
                        onClick={() => handleToggleRowSelect(item.index)}
                        title={
                          item.applied
                            ? "Đã áp dụng vào bản dịch"
                            : item.selected
                            ? "Bỏ chọn dòng này"
                            : "Chọn áp dụng dòng này"
                        }
                        className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded transition disabled:opacity-40 ${
                          item.selected
                            ? "bg-emerald-500 text-slate-950"
                            : item.applied
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-[var(--bg-elevated)] text-transparent hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        {(item.selected || item.applied) && (
                          <Check className="h-3 w-3 stroke-[3]" />
                        )}
                      </button>

                      {/* Key ID + Compact QA Status */}
                      <div className="flex flex-wrap items-center gap-1 xl:flex-col xl:items-start">
                        <button
                          type="button"
                          onClick={() => onJumpToEditor(item.index)}
                          title="Mở dòng này trong trình biên tập"
                          className="inline-flex items-center gap-0.5 rounded bg-sky-500/14 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-sky-300 transition hover:bg-sky-500/24"
                        >
                          <span>#{item.key_id}</span>
                          <ArrowUpRight className="h-2.5 w-2.5" />
                        </button>
                        {item.error ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/16 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            <span>Lỗi AI</span>
                          </span>
                        ) : item.qa_passed ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/16 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <ShieldCheck className="h-2.5 w-2.5" />
                            <span>{item.applied ? "Đã áp" : "Chuẩn"}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/16 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                            <ShieldAlert className="h-2.5 w-2.5" />
                            <span>Lỗi biến</span>
                          </span>
                        )}
                      </div>

                      {/* English + Missing Tokens */}
                      <div className="min-w-0 space-y-1">
                        <div className="break-words text-[13px] leading-snug text-[var(--text-secondary)]">
                          <TokenText
                            text={item.english}
                            compact
                            onTokenClick={(tok) =>
                              insertTokenIntoRow(item.index, tok)
                            }
                          />
                        </div>
                        {item.missing_tokens.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {item.missing_tokens.map((tok, idx) => (
                              <button
                                key={`${tok}-${idx}`}
                                type="button"
                                onClick={() =>
                                  insertTokenIntoRow(item.index, tok)
                                }
                                title={`Chèn nhanh ${tok}`}
                                className="rounded bg-rose-500/16 px-1.5 py-0.5 font-mono text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/26"
                              >
                                + {tok}
                              </button>
                            ))}
                          </div>
                        )}
                        {item.error && (
                          <div className="truncate text-[11px] text-rose-300" title={item.error}>
                            {item.error}
                          </div>
                        )}
                      </div>

                      {/* Inline Editable Vietnamese */}
                      <div className="min-w-0">
                        <textarea
                          ref={(el) => {
                            if (el) textareaRefs.current.set(item.index, el);
                            else textareaRefs.current.delete(item.index);
                          }}
                          value={item.current_vi}
                          rows={estRows}
                          disabled={
                            item.retrying ||
                            applying ||
                            (running && lastRunAutoApplied)
                          }
                          onChange={(e) =>
                            handleEditRow(item.index, e.target.value)
                          }
                          onKeyDown={(e) => handleRowKeyDown(e, item.index)}
                          placeholder="Nhập bản dịch (Ctrl+Enter xuống câu kế)..."
                          className={`studio-scroll min-h-[38px] w-full resize-y rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[13px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition disabled:opacity-55 ${
                            !item.qa_passed && !item.error
                              ? "shadow-[0_0_0_1.5px_rgba(244,63,94,0.35)] focus:shadow-[0_0_0_2px_rgba(244,63,94,0.55)]"
                              : "focus:shadow-[0_0_0_2px_rgba(16,185,129,0.45)]"
                          }`}
                        />
                      </div>

                      {/* Compact Row Icon Actions */}
                      <div className="flex items-center justify-end gap-1">
                        {isEdited && (
                          <button
                            type="button"
                            disabled={item.retrying || applying}
                            onClick={() => handleRevertToAi(item.index)}
                            title="Khôi phục bản dịch gốc của AI"
                            className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/14 text-amber-300 transition hover:bg-amber-500/24 disabled:opacity-40"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={item.retrying || running || applying || retryingAll}
                          onClick={() => handleRetryRow(item.index)}
                          title="AI dịch lại dòng này"
                          className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              item.retrying ? "animate-spin text-violet-300" : ""
                            }`}
                          />
                        </button>
                      </div>
                    </article>
                  );
                }

                return (
                  <article
                    key={item.index}
                    className={`animate-fade-slide rounded-xl bg-[var(--bg-card)] p-2.5 transition-all ${
                      item.error || (!item.qa_passed && !item.checkingQa)
                        ? "shadow-[0_0_0_1.5px_rgba(244,63,94,0.28)]"
                        : item.selected
                        ? "shadow-[0_0_0_1.5px_rgba(16,185,129,0.28)]"
                        : "shadow-[var(--card-shadow)]"
                    }`}
                  >
                    {/* Compact Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {/* Tonal Checkbox */}
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={item.selected}
                          disabled={!canSelect}
                          onClick={() => handleToggleRowSelect(item.index)}
                          title={
                            item.applied
                              ? "Đã áp dụng vào bản dịch"
                              : item.selected
                              ? "Bỏ chọn dòng này"
                              : "Chọn áp dụng dòng này"
                          }
                          className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded transition disabled:opacity-40 ${
                            item.selected
                              ? "bg-emerald-500 text-slate-950 shadow-[0_2px_6px_rgba(16,185,129,0.35)]"
                              : item.applied
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-[var(--bg-elevated)] text-transparent hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          {(item.selected || item.applied) && (
                            <Check className="h-3 w-3 stroke-[3]" />
                          )}
                        </button>

                        {/* Key ID Jump Button */}
                        <button
                          type="button"
                          onClick={() => onJumpToEditor(item.index)}
                          title="Mở dòng này trong trình biên tập"
                          className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/14 px-2 py-0.5 font-mono text-xs font-semibold text-sky-300 transition hover:bg-sky-500/24"
                        >
                          <span>#{item.key_id}</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </button>

                        {/* QA / Error Status Badge */}
                        {item.error ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/16 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                            <AlertTriangle className="h-3 w-3" />
                            <span>Lỗi AI</span>
                          </span>
                        ) : item.qa_passed ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/16 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                            <ShieldCheck className="h-3 w-3" />
                            <span>Chuẩn biến</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/16 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                            <ShieldAlert className="h-3 w-3" />
                            <span>Lỗi biến</span>
                          </span>
                        )}

                        {item.applied && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/14 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Đã áp dụng</span>
                          </span>
                        )}

                        {isEdited && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/16 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                            <Edit3 className="h-3 w-3" />
                            <span>Đã sửa tay</span>
                          </span>
                        )}

                        {(item.worker_id > 0 || item.profile_name) && (
                          <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                            {item.worker_id > 0 ? `#${item.worker_id}` : ""}
                            {item.worker_id > 0 && item.profile_name ? " · " : ""}
                            {item.profile_name}
                          </span>
                        )}
                      </div>

                      {/* Row Actions + Compact Char Count */}
                      <div className="flex items-center gap-1.5">
                        <span className="tabular-nums hidden items-center gap-1 text-[11px] text-[var(--text-muted)] sm:inline-flex">
                          {item.checkingQa && (
                            <Loader2 className="h-3 w-3 animate-spin text-sky-300" />
                          )}
                          <span>{item.current_vi.length} ký tự</span>
                        </span>
                        {isEdited && (
                          <button
                            type="button"
                            disabled={item.retrying || applying}
                            onClick={() => handleRevertToAi(item.index)}
                            title="Khôi phục lại bản dịch gốc của AI"
                            className="inline-flex items-center gap-1 rounded-md bg-amber-500/14 px-2 py-0.5 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/22 disabled:opacity-40"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Hoàn AI</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={item.retrying || running || applying || retryingAll}
                          onClick={() => handleRetryRow(item.index)}
                          title="Yêu cầu AI dịch lại riêng dòng này"
                          className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${
                              item.retrying ? "animate-spin text-violet-300" : ""
                            }`}
                          />
                          <span>{item.retrying ? "Đang dịch..." : "Dịch lại"}</span>
                        </button>
                      </div>
                    </div>

                    {/* Compact 2-Column Side-by-Side Body */}
                    <div className="mt-2 grid grid-cols-1 gap-2 xl:grid-cols-2">
                      {/* Left: English Original + Context + Token Quick-Insert */}
                      <div className="flex flex-col justify-between space-y-1.5 rounded-lg bg-[var(--bg-input)] p-2.5">
                        <div className="space-y-1.5">
                          <div className="break-words text-[13px] leading-relaxed text-[var(--text-primary)]">
                            <TokenText
                              text={item.english}
                              compact
                              onTokenClick={(tok) =>
                                insertTokenIntoRow(item.index, tok)
                              }
                            />
                          </div>

                          {item.comment.trim() && (
                            <div className="flex items-start gap-1.5 rounded-md bg-[var(--bg-elevated)]/60 px-2 py-1 text-[11px] text-[var(--text-muted)]">
                              <MessageSquare className="mt-0.5 h-3 w-3 shrink-0 text-sky-400" />
                              <span className="break-words">{item.comment}</span>
                            </div>
                          )}

                          {/* Missing token quick-insert chips */}
                          {item.missing_tokens.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] font-semibold text-rose-300">
                                Thiếu:
                              </span>
                              {item.missing_tokens.map((tok, idx) => (
                                <button
                                  key={`${tok}-${idx}`}
                                  type="button"
                                  onClick={() =>
                                    insertTokenIntoRow(item.index, tok)
                                  }
                                  title={`Chèn nhanh ${tok} vào bản dịch`}
                                  className="rounded bg-rose-500/16 px-1.5 py-0.5 font-mono text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/26"
                                >
                                  + {tok}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Extra token warning chips */}
                          {item.extra_tokens.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="text-[11px] font-semibold text-amber-300">
                                Thừa:
                              </span>
                              {item.extra_tokens.map((tok, idx) => (
                                <span
                                  key={`${tok}-${idx}`}
                                  className="rounded bg-amber-500/16 px-1.5 py-0.5 font-mono text-[11px] text-amber-300"
                                >
                                  {tok}
                                </span>
                              ))}
                            </div>
                          )}

                          {item.syntax_errors.length > 0 && (
                            <div className="rounded bg-rose-500/12 px-2 py-1 text-[11px] text-rose-300">
                              Lỗi cú pháp: {item.syntax_errors.join(" · ")}
                            </div>
                          )}
                        </div>

                        {hasBeforeVi && (
                          <div className="rounded bg-[var(--bg-surface)]/80 px-2 py-1 text-xs text-[var(--text-muted)]">
                            <span className="mr-1 font-semibold text-[var(--text-secondary)]">
                              Cũ:
                            </span>
                            <span className="break-words">{item.before_vi}</span>
                          </div>
                        )}
                      </div>

                      {/* Right: Editable Vietnamese Translation */}
                      <div className="flex flex-col space-y-1">
                        {item.error && (
                          <div className="flex items-start gap-1.5 rounded-lg bg-rose-500/14 px-2.5 py-1.5 text-xs leading-snug text-rose-300">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="break-words">{item.error}</span>
                          </div>
                        )}

                        <textarea
                          ref={(el) => {
                            if (el) textareaRefs.current.set(item.index, el);
                            else textareaRefs.current.delete(item.index);
                          }}
                          value={item.current_vi}
                          rows={estRows}
                          disabled={
                            item.retrying ||
                            applying ||
                            (running && lastRunAutoApplied)
                          }
                          onChange={(e) =>
                            handleEditRow(item.index, e.target.value)
                          }
                          onKeyDown={(e) => handleRowKeyDown(e, item.index)}
                          placeholder="Nhập hoặc chỉnh sửa bản dịch (Ctrl+Enter duyệt & xuống câu kế)..."
                          className={`studio-scroll min-h-[58px] w-full flex-1 resize-y rounded-lg bg-[var(--bg-input)] px-3 py-2 text-[14px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition disabled:opacity-55 ${
                            !item.qa_passed && !item.error
                              ? "shadow-[0_0_0_1.5px_rgba(244,63,94,0.35)] focus:shadow-[0_0_0_2px_rgba(244,63,94,0.55)]"
                              : "focus:shadow-[0_0_0_2px_rgba(16,185,129,0.45)]"
                          }`}
                        />
                      </div>
                    </div>
                  </article>
                );
              })}

              {totalReviewPages > 1 && (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    disabled={safeReviewPage <= 1}
                    onClick={() => {
                      setReviewPage((p) => Math.max(1, p - 1));
                      reviewScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>Trang trước</span>
                  </button>
                  <span className="tabular-nums rounded-xl bg-[var(--bg-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    Trang {safeReviewPage} / {totalReviewPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeReviewPage >= totalReviewPages}
                    onClick={() => {
                      setReviewPage((p) => Math.min(totalReviewPages, p + 1));
                      reviewScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-card)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
                  >
                    <span>Trang sau</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
