import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  Settings,
  Shuffle,
  Sparkles,
  Square,
  Users,
  X,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  AiSettings,
  BatchProgressEvent,
  FilterKind,
  WorkspaceStats,
} from "../lib/types";

interface BatchTranslateModalProps {
  open: boolean;
  currentFilter: FilterKind;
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

const FILTER_LABELS: Record<FilterKind, string> = {
  all: "Tất cả chuỗi",
  untranslated: "Chưa dịch / Còn EN",
  broken_tokens: "Lỗi thẻ biến [%...]",
  legacy_male: "Biến cũ [%male#]",
  has_tokens: "Có biến động [%...]",
  modified: "Đã chỉnh sửa",
  bookmarked: "Đã đánh dấu",
};

export const BatchTranslateModal: React.FC<BatchTranslateModalProps> = ({
  open,
  currentFilter,
  stats,
  ai,
  onClose,
  onOpenSettings,
  onCompleted,
  onNotify,
}) => {
  const [targetFilter, setTargetFilter] = useState<FilterKind>("untranslated");
  const [limit, setLimit] = useState<number>(25);
  const [chunkSize, setChunkSize] = useState<number>(8);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<BatchProgressEvent | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setTargetFilter(
        currentFilter === "bookmarked" ? "bookmarked" : "untranslated"
      );
      setProgress(null);
      setLogs([]);
      setStopping(false);
    }
  }, [open, currentFilter]);

  useEffect(() => {
    if (!open) return;
    let logSeq = 0;
    const unlistenPromise = listen<BatchProgressEvent>(
      "batch-translate-progress",
      (ev) => {
        const p = ev.payload;
        setProgress(p);
        setLogs((prev) => {
          const next = [...prev];
          if (p.rotated_note) {
            next.push({
              id: ++logSeq,
              kind: "rotate",
              text: `${p.rotated_note} → ${p.active_profile}`,
            });
          }
          if (p.last_error) {
            next.push({
              id: ++logSeq,
              kind: "err",
              text: `#${p.last_key_id ?? "?"}: ${p.last_error}`,
            });
          } else if (p.last_key_id !== null && p.last_vi) {
            next.push({
              id: ++logSeq,
              kind: "ok",
              text: `[${p.active_profile}] #${p.last_key_id}: ${p.last_vi}`,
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
    try {
      const res = await api.runBatchTranslate(targetFilter, limit, chunkSize);
      await onCompleted(res.affected, res.stats);
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setRunning(false);
      setStopping(false);
    }
  };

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
        if (!running) onClose();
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
            onClick={onClose}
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
                onClose();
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
          </div>

          {/* Live Progress & Stream Output */}
          {(running || progress) && (
            <div className="space-y-3 rounded-2xl bg-[var(--bg-card)] p-4">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  {running ? (
                    <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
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

              <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 via-emerald-400 to-teal-300 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>

              {logs.length > 0 && (
                <div className="studio-scroll max-h-44 space-y-1 overflow-y-auto rounded-xl bg-[var(--bg-input)] p-2.5 font-mono text-[11px]">
                  {logs.map((line) => (
                    <div
                      key={line.id}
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
                  onClick={onClose}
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
