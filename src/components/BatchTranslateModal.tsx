import React, { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  Play,
  Settings,
  Shuffle,
  Sparkles,
  Square,
  Tag,
  Users,
  X,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  AiSettings,
  BatchProgressEvent,
  FilterKind,
  TopicKind,
  WorkspaceStats,
} from "../lib/types";

interface BatchTranslateModalProps {
  open: boolean;
  currentFilter: FilterKind;
  activeTopic: TopicKind;
  stats: WorkspaceStats | null;
  ai: AiSettings | undefined;
  onClose: () => void;
  onOpenSettings: () => void;
  onCompleted: (affected: number, nextStats: WorkspaceStats) => Promise<void>;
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
  if (s === "rotating" || s === "rotated" || s === "cooldown" || s === "retry" || s === "waiting") {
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
      badgeCls: "bg-slate-500/18 text-slate-300",
    };
  }
  return {
    label: state || "Đang chạy",
    dotCls: "bg-emerald-400",
    badgeCls: "bg-emerald-500/16 text-emerald-300",
  };
}

export const BatchTranslateModal: React.FC<BatchTranslateModalProps> = ({
  open,
  currentFilter,
  activeTopic,
  stats,
  ai,
  onClose,
  onOpenSettings,
  onCompleted,
  onNotify,
}) => {
  const [targetFilter, setTargetFilter] = useState<FilterKind>("untranslated");
  const [targetTopic, setTargetTopic] = useState<TopicKind>("all");
  const [limit, setLimit] = useState<number>(25);
  const [chunkSize, setChunkSize] = useState<number>(8);
  const [concurrency, setConcurrency] = useState<number>(1);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<BatchProgressEvent | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [workers, setWorkers] = useState<Record<number, WorkerSlotState>>({});
  const [runError, setRunError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  const handleSafeClose = useCallback(() => {
    if (running) return;
    setProgress(null);
    setLogs([]);
    setWorkers({});
    setRunError(null);
    setStopping(false);
    onClose();
  }, [running, onClose]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setProgress(null);
      setLogs([]);
      setWorkers({});
      setRunError(null);
      setStopping(false);
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const enabledCount = (ai?.profiles ?? []).filter((p) => p.enabled).length;
      setTargetFilter(
        currentFilter === "bookmarked" ? "bookmarked" : "untranslated"
      );
      setTargetTopic(activeTopic);
      setConcurrency(Math.min(Math.max(1, enabledCount), 3));
      setProgress(null);
      setLogs([]);
      setWorkers({});
      setRunError(null);
      setStopping(false);
    }
  }, [open, currentFilter, activeTopic, ai?.profiles]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !running) {
        handleSafeClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, running, handleSafeClose]);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    if (!open) return;
    let logSeq = 0;
    const unlistenPromise = listen<BatchProgressEvent>(
      "batch-translate-progress",
      (ev) => {
        const p = ev.payload;
        setProgress(p);

        if (typeof p.worker_id === "number" && p.worker_id > 0) {
          const wid = p.worker_id;
          setWorkers((prev) => {
            const cur = prev[wid];
            const didSucceed = !p.last_error && p.last_key_id !== null && !!p.last_vi;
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
                count: (cur?.count ?? 0) + (didSucceed ? 1 : 0),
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
              next[id] = {
                ...prev[id],
                state: p.cancelled ? "cancelled" : "done",
              };
            }
            return next;
          });
        }

        const workerTag =
          typeof p.worker_id === "number" && p.worker_id > 0
            ? `W${p.worker_id} · `
            : "";
        const profileName = p.worker_profile || p.active_profile;

        setLogs((prev) => {
          const next = [...prev];
          if (p.rotated_note) {
            next.push({
              id: ++logSeq,
              kind: "rotate",
              text: `${workerTag}${p.rotated_note} → ${profileName}`,
            });
          }
          if (p.last_error) {
            next.push({
              id: ++logSeq,
              kind: "err",
              text: `${workerTag}#${p.last_key_id ?? "?"}: ${p.last_error}`,
            });
          } else if (p.last_key_id !== null && p.last_vi) {
            next.push({
              id: ++logSeq,
              kind: "ok",
              text: `[${workerTag}${profileName}] #${p.last_key_id}: ${p.last_vi}`,
            });
          }
          return next.slice(-40);
        });
      }
    );

    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [open]);

  if (!open) return null;

  const profiles = ai?.profiles ?? [];
  const enabledProfiles = profiles.filter((p) => p.enabled);
  const activeProfile =
    profiles.find((p) => p.id === ai?.active_profile_id) ?? profiles[0] ?? null;

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  const handleStart = async () => {
    if (running) return;
    setRunning(true);
    setStopping(false);
    setProgress(null);
    setLogs([]);
    setWorkers({});
    setRunError(null);
    try {
      const res = await api.runBatchTranslate(
        targetFilter,
        limit,
        chunkSize,
        concurrency,
        targetTopic
      );
      await onCompleted(res.affected, res.stats);
    } catch (err) {
      const msg = String(err);
      setRunError(msg);
      setWorkers((prev) => {
        const keys = Object.keys(prev);
        if (keys.length === 0) return prev;
        const next: Record<number, WorkerSlotState> = {};
        for (const k of keys) {
          const id = Number(k);
          const w = prev[id];
          const st = w.state.toLowerCase();
          next[id] =
            st === "working" || st === "translating" || st === "rotated"
              ? { ...w, state: "error" }
              : w;
        }
        return next;
      });
      onNotify(msg, "error");
    } finally {
      setRunning(false);
      setStopping(false);
    }
  };

  const activeTopicCount =
    activeTopic !== "all" && stats?.topic_counts
      ? stats.topic_counts[activeTopic]
      : undefined;

  const workerEntries = Object.entries(workers)
    .map(([id, w]) => ({ id: Number(id), ...w }))
    .sort((a, b) => a.id - b.id);
  const hasZeroWorkerId = workerEntries.some((w) => w.id === 0);
  const workerSlotCount = Math.max(concurrency, workerEntries.length);
  const showWorkerGrid = concurrency > 1 || workerEntries.length > 0;

  const handleStop = async () => {
    setStopping(true);
    try {
      await api.cancelBatchTranslate();
      onNotify("Đang dừng sau lô hiện tại — các dòng đã dịch sẽ vẫn được giữ lại...", "info");
    } catch {
      // ignore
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!running) handleSafeClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-slide flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between bg-[var(--bg-card)]/65 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/18 text-violet-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Dịch hàng loạt bằng AI đa tài khoản
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Gộp nhiều câu mỗi lượt để tiết kiệm quota · Tự xoay acc khi 429 · Hỗ trợ Ctrl+Z hoàn tác 1 lần
              </p>
            </div>
          </div>

          <button
            onClick={handleSafeClose}
            disabled={running}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="studio-scroll flex-1 space-y-4 overflow-y-auto p-5">
          {/* Active AI Pool Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--bg-card)] px-4 py-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  <Users className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Pool AI sẵn sàng:</span>
                </span>
                <span className="rounded-md bg-emerald-500/18 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  {activeProfile?.name ?? "Chưa chọn"}
                </span>
                {enabledProfiles.length > 1 && (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    (+{enabledProfiles.length - 1} acc dự phòng đang bật)
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <Zap
                    className={`h-3 w-3 ${
                      ai?.auto_rotate ? "text-amber-400" : "text-slate-500"
                    }`}
                  />
                  Tự chuyển khi 429: {ai?.auto_rotate ? "Bật" : "Tắt"}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Shuffle
                    className={`h-3 w-3 ${
                      ai?.round_robin ? "text-sky-400" : "text-slate-500"
                    }`}
                  />
                  Xoay vòng đều: {ai?.round_robin ? "Bật" : "Tắt"}
                </span>
              </div>
            </div>

            <button
              onClick={() => {
                handleSafeClose();
                onOpenSettings();
              }}
              disabled={running}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Quản lý acc AI</span>
            </button>
          </div>

          {/* Configuration Controls */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl bg-[var(--bg-card)] p-4 text-xs sm:grid-cols-2">
            {/* Scope */}
            <div className="sm:col-span-2">
              <div className="mb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                Nhóm chuỗi cần dịch
              </div>
              <div className="flex flex-wrap gap-1.5">
                {scopeOptions.map((opt) => (
                  <button
                    key={opt.id}
                    disabled={running}
                    onClick={() => setTargetFilter(opt.id)}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                      targetFilter === opt.id
                        ? "bg-emerald-500/20 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.35)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {opt.count !== undefined && (
                      <span className="tabular-nums rounded-md bg-black/25 px-1.5 py-0.5 text-[10px]">
                        {opt.count.toLocaleString("vi-VN")}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Topic Scope when a game topic is active */}
            {activeTopic !== "all" && (
              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  <Tag className="h-3.5 w-3.5 text-sky-400" />
                  <span>Phạm vi chủ đề Game</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    disabled={running}
                    onClick={() => setTargetTopic(activeTopic)}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                      targetTopic === activeTopic
                        ? "bg-sky-500/20 text-sky-300 shadow-[0_0_0_2px_rgba(56,189,248,0.35)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span>Chỉ chủ đề: {TOPIC_LABELS[activeTopic]}</span>
                    {activeTopicCount !== undefined && (
                      <span className="tabular-nums rounded-md bg-black/25 px-1.5 py-0.5 text-[10px]">
                        {activeTopicCount.toLocaleString("vi-VN")}
                      </span>
                    )}
                  </button>
                  <button
                    disabled={running}
                    onClick={() => setTargetTopic("all")}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                      targetTopic === "all"
                        ? "bg-emerald-500/20 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.35)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <span>Tất cả chủ đề</span>
                  </button>
                </div>
              </div>
            )}

            {/* Count Limit */}
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                Số dòng tối đa mỗi lần chạy
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  { v: 10, l: "10" },
                  { v: 25, l: "25" },
                  { v: 50, l: "50" },
                  { v: 100, l: "100" },
                  { v: 250, l: "250" },
                  { v: 0, l: "Tất cả" },
                ].map((opt) => (
                  <button
                    key={opt.v}
                    disabled={running}
                    onClick={() => setLimit(opt.v)}
                    className={`tabular-nums rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition disabled:opacity-50 ${
                      limit === opt.v
                        ? "bg-violet-500/24 text-violet-200"
                        : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>
            </div>

            {/* Chunk Size */}
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                Gộp dòng / 1 request AI (tiết kiệm quota)
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  { v: 1, l: "1 (Từng câu)" },
                  { v: 5, l: "5 câu" },
                  { v: 8, l: "8 câu" },
                  { v: 12, l: "12 câu" },
                ].map((opt) => (
                  <button
                    key={opt.v}
                    disabled={running}
                    onClick={() => setChunkSize(opt.v)}
                    className={`rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition disabled:opacity-50 ${
                      chunkSize === opt.v
                        ? "bg-sky-500/24 text-sky-200"
                        : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.l}
                  </button>
                ))}
              </div>
            </div>

            {/* Parallel Workers Selector */}
            <div className="sm:col-span-2">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  <Cpu className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Luồng song song (Workers)</span>
                </span>
                <span className="text-[10.5px] text-[var(--text-muted)]">
                  {concurrency > 1
                    ? enabledProfiles.length >= concurrency
                      ? `Chạy đồng thời ${concurrency} tài khoản AI để tăng tốc x${concurrency}`
                      : `Đang bật ${enabledProfiles.length} acc — thêm acc để tối đa tốc độ đa luồng`
                    : "Chạy tuần tự 1 luồng ổn định"}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4].map((w) => (
                  <button
                    key={w}
                    disabled={running}
                    onClick={() => setConcurrency(w)}
                    className={`tabular-nums rounded-xl px-3 py-1.5 text-[11.5px] font-semibold transition disabled:opacity-50 ${
                      concurrency === w
                        ? "bg-emerald-500/22 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.3)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {w} luồng
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Progress & Stream Output */}
          {(running || progress || runError) && (
            <div className="space-y-3 rounded-2xl bg-[var(--bg-card)] p-4">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  {running ? (
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  ) : runError ? (
                    <AlertTriangle className="h-4 w-4 text-rose-400" />
                  ) : progress?.cancelled ? (
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  )}
                  <span>
                    {running
                      ? stopping
                        ? "Đang dừng lại an toàn..."
                        : `Đang dịch${
                            progress?.active_profile
                              ? ` bằng ${progress.active_profile}`
                              : "..."
                          }`
                      : runError
                      ? "Dịch hàng loạt gặp lỗi"
                      : progress?.cancelled
                      ? "Đã dừng theo yêu cầu"
                      : "Hoàn tất dịch hàng loạt!"}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 tabular-nums text-[11px]">
                  <span className="text-emerald-300">
                    Thành công: {progress?.succeeded ?? 0}
                  </span>
                  {(progress?.failed ?? 0) > 0 && (
                    <span className="text-rose-300">
                      Lỗi: {progress?.failed ?? 0}
                    </span>
                  )}
                  <span className="font-bold text-[var(--text-primary)]">
                    {progress?.done ?? 0} / {progress?.total ?? 0} ({pct}%)
                  </span>
                </div>
              </div>

              {!running && runError && (
                <div className="rounded-xl bg-rose-500/14 px-3 py-2 text-[11.5px] text-rose-300">
                  {runError}
                </div>
              )}

              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 via-emerald-400 to-teal-300 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>

              {/* Live Multi-Worker Grid */}
              {showWorkerGrid && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {Array.from({ length: workerSlotCount }, (_, idx) => {
                    const slotNum = idx + 1;
                    const workerKey = hasZeroWorkerId ? idx : slotNum;
                    const w = workers[workerKey];
                    if (w) {
                      const st = formatWorkerState(w.state);
                      return (
                        <div
                          key={slotNum}
                          className="animate-fade-slide flex items-center justify-between gap-2.5 rounded-xl bg-[var(--bg-input)]/85 px-3 py-2"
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
                            <div className="text-[11.5px] font-bold text-emerald-300">
                              {w.count} lượt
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
                    return (
                      <div
                        key={slotNum}
                        className="flex items-center justify-between gap-2.5 rounded-xl bg-[var(--bg-input)]/75 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                running
                                  ? "animate-pulse bg-emerald-400"
                                  : "bg-slate-500"
                              }`}
                            />
                            <span className="text-[11px] font-bold text-[var(--text-primary)]">
                              Luồng #{slotNum}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                            Đang chờ phân bổ...
                          </div>
                        </div>
                        <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                          0 lượt
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {logs.length > 0 && (
                <div
                  ref={logContainerRef}
                  className="studio-scroll max-h-44 space-y-1 overflow-y-auto rounded-xl bg-[var(--bg-input)] p-2.5 font-mono text-[11px]"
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
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 bg-[var(--bg-card)]/65 px-5 py-3">
          <div className="text-[11px] text-[var(--text-muted)]">
            Tự động bảo vệ toàn bộ thẻ biến <code className="font-mono">[%...]</code> khi dịch
          </div>
          <div className="flex items-center gap-2">
            {running ? (
              <button
                onClick={handleStop}
                disabled={stopping}
                className="flex items-center gap-1.5 rounded-xl bg-rose-500/22 px-4 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/32 disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>{stopping ? "Đang dừng..." : "Dừng lại"}</span>
              </button>
            ) : (
              <>
                <button
                  onClick={handleSafeClose}
                  className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                >
                  Đóng
                </button>
                <button
                  onClick={handleStart}
                  disabled={!stats?.loaded}
                  className="flex items-center gap-1.5 rounded-xl bg-violet-500 px-4 py-1.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(139,92,246,0.35)] transition hover:bg-violet-400 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Bắt đầu dịch hàng loạt</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
