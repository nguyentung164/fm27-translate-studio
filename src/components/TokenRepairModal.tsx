import React, { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  TokenRepairProgressEvent,
  TokenRepairProposalDto,
  WorkspaceStats,
} from "../lib/types";
import { TokenText } from "./TokenText";

interface TokenRepairModalProps {
  open: boolean;
  asPage?: boolean;
  brokenCount: number;
  onClose?: () => void;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onJumpToIndex: (index: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

type ReviewFilter = "all" | "passed" | "review";

const LIMIT_OPTIONS = [
  { value: 10, label: "10 dòng" },
  { value: 25, label: "25 dòng" },
  { value: 0, label: "Tất cả" },
];

export const TokenRepairModal: React.FC<TokenRepairModalProps> = ({
  open,
  asPage = false,
  brokenCount,
  onClose,
  onApplied,
  onJumpToIndex,
  onNotify,
}) => {
  const [limit, setLimit] = useState<number>(25);
  const [scanning, setScanning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [scanStopped, setScanStopped] = useState(false);
  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState<TokenRepairProgressEvent | null>(null);
  const [proposals, setProposals] = useState<TokenRepairProposalDto[]>([]);
  const [editedMap, setEditedMap] = useState<Record<number, string>>({});
  const [selectedSet, setSelectedSet] = useState<Set<number>>(new Set());
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [hasScanned, setHasScanned] = useState(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setScanning(false);
      setStopping(false);
      setScanStopped(false);
      setApplying(false);
      setProgress(null);
      setProposals([]);
      setEditedMap({});
      setSelectedSet(new Set());
      setReviewFilter("all");
      setHasScanned(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const unlistenPromise = listen<TokenRepairProgressEvent>(
      "token-repair-progress",
      (ev) => {
        setProgress(ev.payload);
      }
    );
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [open]);

  useEffect(() => {
    if (!open || asPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !scanning && !applying) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, asPage, scanning, applying, onClose]);

  const passedCount = useMemo(
    () => proposals.filter((p) => p.qa_passed && !p.error).length,
    [proposals]
  );

  const reviewCount = useMemo(
    () => proposals.length - passedCount,
    [proposals, passedCount]
  );

  const visibleProposals = useMemo(() => {
    if (reviewFilter === "passed") {
      return proposals.filter((p) => p.qa_passed && !p.error);
    }
    if (reviewFilter === "review") {
      return proposals.filter((p) => !p.qa_passed || Boolean(p.error));
    }
    return proposals;
  }, [proposals, reviewFilter]);

  const selectedCount = useMemo(() => {
    let count = 0;
    for (const p of proposals) {
      if (selectedSet.has(p.index)) {
        const text = (editedMap[p.index] ?? p.after_vi).trim();
        if (text.length > 0) count++;
      }
    }
    return count;
  }, [proposals, selectedSet, editedMap]);

  if (!open) return null;

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  const handleScan = async () => {
    if (scanning || applying) return;
    setScanning(true);
    setStopping(false);
    setScanStopped(false);
    setProgress(null);
    setProposals([]);
    setEditedMap({});
    setSelectedSet(new Set());
    setHasScanned(false);

    try {
      const res = await api.aiRepairBrokenTokens(limit);
      setProposals(res);
      const nextEdited: Record<number, string> = {};
      const nextSelected = new Set<number>();
      for (const item of res) {
        nextEdited[item.index] = item.after_vi;
        if (item.qa_passed && !item.error && item.after_vi.trim().length > 0) {
          nextSelected.add(item.index);
        }
      }
      setEditedMap(nextEdited);
      setSelectedSet(nextSelected);
      setHasScanned(true);

      if (res.length === 0) {
        onNotify("Không có đề xuất vá lỗi thẻ biến nào được tạo.", "info");
      } else {
        onNotify(
          `AI đã đề xuất ${res.length} bản vá (${nextSelected.size} đạt chuẩn QA thẻ biến).`,
          "success"
        );
      }
    } catch (err) {
      onNotify(`Lỗi quét vá lỗi thẻ biến: ${String(err)}`, "error");
    } finally {
      setScanning(false);
      setStopping(false);
    }
  };

  const handleStop = async () => {
    setStopping(true);
    setScanStopped(true);
    try {
      await api.cancelTokenRepair();
      onNotify("Đang dừng quét vá lỗi — các đề xuất đã xong vẫn sẽ hiển thị...", "info");
    } catch {
      // ignore
    }
  };

  const toggleSelect = (index: number) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const selectPassedOnly = () => {
    const next = new Set<number>();
    for (const p of proposals) {
      if (p.qa_passed && !p.error && (editedMap[p.index] ?? p.after_vi).trim()) {
        next.add(p.index);
      }
    }
    setSelectedSet(next);
  };

  const selectAllValid = () => {
    const next = new Set<number>();
    for (const p of proposals) {
      const currentText = editedMap[p.index] ?? p.after_vi;
      if (!currentText.trim()) continue;
      if (Boolean(p.error)) {
        const edited = editedMap[p.index];
        if (edited === undefined || edited === p.before_vi) continue;
      }
      next.add(p.index);
    }
    setSelectedSet(next);
  };

  const clearSelection = () => setSelectedSet(new Set());

  const handleEditAfter = (index: number, value: string) => {
    setEditedMap((prev) => ({ ...prev, [index]: value }));
    if (!value.trim()) {
      setSelectedSet((prev) => {
        if (!prev.has(index)) return prev;
        const next = new Set(prev);
        next.delete(index);
        return next;
      });
    }
  };

  const handleInsertMissingToken = (index: number, token: string) => {
    const current = editedMap[index] ?? "";
    const sep = current.length > 0 && !current.endsWith(" ") ? " " : "";
    handleEditAfter(index, `${current}${sep}${token}`);
  };

  const handleApply = async () => {
    if (applying || scanning) return;
    const updates: [number, string][] = [];
    for (const p of proposals) {
      if (!selectedSet.has(p.index)) continue;
      const text = (editedMap[p.index] ?? p.after_vi).trim();
      if (!text) continue;
      updates.push([p.index, text]);
    }
    if (updates.length === 0) return;

    setApplying(true);
    try {
      const res = await api.applyTokenRepairs(updates);
      await onApplied(res.affected, res.stats);
      onNotify(
        `Đã áp dụng ${res.affected.toLocaleString("vi-VN")} bản vá thẻ biến (hỗ trợ Ctrl+Z hoàn tác).`,
        "success"
      );
      if (asPage) {
        const appliedIndices = new Set(updates.map(([idx]) => idx));
        const remaining = proposals.filter((p) => !appliedIndices.has(p.index));
        setProposals(remaining);
        setSelectedSet((prev) => {
          const next = new Set(prev);
          for (const idx of appliedIndices) next.delete(idx);
          return next;
        });
        setEditedMap((prev) => {
          const next = { ...prev };
          for (const idx of appliedIndices) delete next[idx];
          return next;
        });
        if (remaining.length === 0) {
          setHasScanned(false);
          setProgress(null);
          setScanStopped(false);
        }
      } else {
        onClose?.();
      }
    } catch (err) {
      onNotify(`Không thể áp dụng bản vá: ${String(err)}`, "error");
    } finally {
      setApplying(false);
    }
  };

  const content = (
    <>
        {/* Header (hidden in Page Mode because QaStudioPage provides the unified header) */}
        {!asPage && (
          <div className="flex items-center justify-between bg-[var(--bg-card)]/65 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/16 text-rose-300">
                <Wrench className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  AI tự động vá lỗi thẻ biến [%...]
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Quét các dòng thiếu / dư thẻ biến FM27, đối chiếu QA tự động và cho phép chỉnh sửa trước khi áp dụng
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              disabled={scanning || applying}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Controls Bar */}
        <div className="space-y-3 bg-[var(--bg-card)]/35 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  brokenCount > 0
                    ? "bg-rose-500/14 text-rose-300"
                    : "bg-emerald-500/14 text-emerald-300"
                }`}
              >
                {brokenCount > 0 ? (
                  <ShieldAlert className="h-3.5 w-3.5" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                <span className="tabular-nums">
                  {brokenCount > 0
                    ? `${brokenCount.toLocaleString("vi-VN")} dòng lỗi thẻ biến`
                    : "Không có dòng lỗi thẻ biến"}
                </span>
              </div>

              <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-input)] p-1">
                {LIMIT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    disabled={scanning || applying}
                    onClick={() => setLimit(opt.value)}
                    className={`tabular-nums rounded-lg px-2.5 py-1 text-[11.5px] font-semibold transition disabled:opacity-45 ${
                      limit === opt.value
                        ? "bg-violet-500/24 text-violet-200 shadow-[0_0_0_2px_rgba(139,92,246,0.28)]"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {scanning ? (
                <button
                  onClick={handleStop}
                  disabled={stopping}
                  className="flex items-center gap-1.5 rounded-xl bg-rose-500/22 px-3.5 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/32 disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>{stopping ? "Đang dừng..." : "Dừng quét"}</span>
                </button>
              ) : (
                <button
                  onClick={handleScan}
                  disabled={brokenCount === 0 || applying}
                  className="flex items-center gap-1.5 rounded-xl bg-violet-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(139,92,246,0.3)] transition hover:bg-violet-400 disabled:opacity-40"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>AI quét &amp; đề xuất vá lỗi</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Progress Panel */}
          {(scanning || progress) && (() => {
            const wasCancelled =
              !scanning &&
              scanStopped &&
              (progress ? progress.done < progress.total : true);
            return (
            <div className="space-y-2 rounded-2xl bg-[var(--bg-card)] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                  {scanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
                  ) : wasCancelled ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  <span>
                    {scanning
                      ? stopping
                        ? "Đang dừng an toàn..."
                        : `Đang phân tích${
                            progress?.profile_name ? ` (${progress.profile_name})` : ""
                          }${progress?.key_id != null ? ` · #${progress.key_id}` : "..."}`
                      : wasCancelled
                      ? "Đã dừng quét theo yêu cầu"
                      : "Hoàn tất quét đề xuất vá lỗi"}
                  </span>
                </div>

                <div className="flex items-center gap-3 tabular-nums text-[11px]">
                  <span className="text-emerald-300">
                    Đạt QA: {progress?.fixed ?? 0}
                  </span>
                  {(progress?.failed ?? 0) > 0 && (
                    <span className="text-amber-300">
                      Cần xem: {progress?.failed ?? 0}
                    </span>
                  )}
                  <span className="font-bold text-[var(--text-primary)]">
                    {progress?.done ?? 0} / {progress?.total ?? 0} ({pct}%)
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-400 via-violet-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
            );
          })()}

          {/* Review Filter & Selection Bar */}
          {proposals.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setReviewFilter("all")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    reviewFilter === "all"
                      ? "bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  Tất cả ({proposals.length})
                </button>
                <button
                  onClick={() => setReviewFilter("passed")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    reviewFilter === "passed"
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  Chuẩn thẻ biến ({passedCount})
                </button>
                <button
                  onClick={() => setReviewFilter("review")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    reviewFilter === "review"
                      ? "bg-amber-500/18 text-amber-300"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  Cần kiểm tra ({reviewCount})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  onClick={selectPassedOnly}
                  disabled={applying}
                  className="rounded-lg bg-emerald-500/14 px-2 py-1 font-medium text-emerald-300 transition hover:bg-emerald-500/22 disabled:opacity-40"
                >
                  Chọn đạt QA
                </button>
                <button
                  onClick={selectAllValid}
                  disabled={applying}
                  className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  Chọn tất cả
                </button>
                <button
                  onClick={clearSelection}
                  disabled={applying}
                  className="rounded-lg bg-[var(--bg-elevated)] px-2 py-1 font-medium text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
                >
                  Bỏ chọn
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Review List Body */}
        <div className="studio-scroll min-h-0 flex-1 overflow-y-auto p-5">
          {proposals.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
              {brokenCount === 0 ? (
                <>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/14 text-emerald-300">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Toàn bộ thẻ biến đang sạch lỗi!
                  </div>
                  <p className="max-w-md text-xs text-[var(--text-muted)]">
                    Không có chuỗi tiếng Việt nào bị thiếu hoặc dư biến động FM27 trong dự án hiện tại.
                  </p>
                </>
              ) : scanning ? (
                <>
                  <Loader2 className="h-7 w-7 animate-spin text-violet-400" />
                  <div className="text-xs font-medium text-[var(--text-secondary)]">
                    AI đang phân tích và đề xuất cách vá các thẻ biến bị lệch...
                  </div>
                </>
              ) : hasScanned ? (
                <>
                  <AlertTriangle className="h-7 w-7 text-amber-400" />
                  <div className="text-xs text-[var(--text-muted)]">
                    Không có bản vá nào được trả về trong lượt quét vừa rồi.
                  </div>
                </>
              ) : (
                <>
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-500/14 text-violet-300">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Sẵn sàng quét &amp; vá lỗi thẻ biến tự động
                  </div>
                  <p className="max-w-md text-xs text-[var(--text-muted)]">
                    Chọn số dòng muốn xử lý ở thanh trên rồi bấm{" "}
                    <span className="font-semibold text-violet-300">
                      AI quét &amp; đề xuất vá lỗi
                    </span>
                    . Mọi dòng đạt QA sẽ tự động được đánh dấu sẵn để bạn duyệt và áp dụng 1 lần.
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleProposals.map((p) => {
                const editedValue = editedMap[p.index] ?? p.after_vi;
                const isSelected = selectedSet.has(p.index);
                const isModified = editedValue !== p.after_vi;
                const hasError = Boolean(p.error);

                return (
                  <div
                    key={p.index}
                    className={`rounded-2xl p-3.5 transition ${
                      isSelected
                        ? "bg-[var(--bg-card)] shadow-[0_0_0_2px_rgba(16,185,129,0.3)]"
                        : "bg-[var(--bg-card)]/75"
                    }`}
                  >
                    {/* Card Top Row */}
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleSelect(p.index)}
                          disabled={!editedValue.trim() || applying}
                          aria-label={`Chọn bản vá #${p.key_id}`}
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition disabled:opacity-30 ${
                            isSelected
                              ? "bg-emerald-500 text-slate-950"
                              : "bg-[var(--bg-elevated)] text-transparent hover:bg-[var(--bg-hover)]"
                          }`}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[3]" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            onJumpToIndex(p.index);
                            if (!asPage) onClose?.();
                          }}
                          disabled={applying}
                          title="Mở dòng này trong trình biên tập"
                          className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)] transition hover:bg-sky-500/18 hover:text-sky-300 disabled:opacity-40"
                        >
                          <span>#{p.key_id}</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </button>

                        {hasError ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/16 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                            <AlertTriangle className="h-3 w-3" />
                            <span>Lỗi AI</span>
                          </span>
                        ) : p.qa_passed ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/16 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Chuẩn thẻ biến</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/16 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                            <AlertTriangle className="h-3 w-3" />
                            <span>Cần kiểm tra</span>
                          </span>
                        )}

                        {isModified && (
                          <span className="rounded-md bg-sky-500/14 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                            Đã chỉnh tay
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {isModified && (
                          <button
                            type="button"
                            onClick={() => handleEditAfter(p.index, p.after_vi)}
                            disabled={applying}
                            title="Khôi phục đề xuất ban đầu của AI"
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)] transition hover:text-[var(--text-primary)] disabled:opacity-40"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Hoàn đề xuất</span>
                          </button>
                        )}
                        {p.profile_name && (
                          <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                            {p.profile_name}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* English Source */}
                    <div className="mb-2 rounded-xl bg-[var(--bg-input)]/75 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      <span className="mr-2 font-semibold uppercase tracking-wider text-[10px] text-[var(--text-muted)]">
                        EN
                      </span>
                      <TokenText text={p.english} compact />
                    </div>

                    {/* Missing / Extra token diagnostics */}
                    {(p.missing_before.length > 0 || p.extra_before.length > 0) && (
                      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                        {p.missing_before.length > 0 && (
                          <>
                            <span className="font-semibold text-rose-300">Thiếu:</span>
                            {p.missing_before.map((tok, i) => (
                              <button
                                key={`m-${i}`}
                                type="button"
                                onClick={() => handleInsertMissingToken(p.index, tok)}
                                disabled={applying}
                                title="Nhấp để chèn thẻ bị thiếu vào ô bản vá"
                                className="rounded-md bg-rose-500/16 px-1.5 py-0.5 font-mono text-rose-300 transition hover:bg-rose-500/28 disabled:opacity-40"
                              >
                                + {tok}
                              </button>
                            ))}
                          </>
                        )}
                        {p.extra_before.length > 0 && (
                          <>
                            <span className="ml-1 font-semibold text-amber-300">Dư:</span>
                            {p.extra_before.map((tok, i) => (
                              <span
                                key={`e-${i}`}
                                className="rounded-md bg-amber-500/16 px-1.5 py-0.5 font-mono text-amber-300"
                              >
                                {tok}
                              </span>
                            ))}
                          </>
                        )}
                      </div>
                    )}

                    {/* Before VI */}
                    <div className="mb-2 rounded-xl bg-rose-500/12 px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
                      <span className="mr-2 inline-block rounded bg-rose-500/20 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-rose-300">
                        Trước
                      </span>
                      <TokenText text={p.before_vi} compact />
                    </div>

                    {hasError && (
                      <div className="mb-2 rounded-xl bg-rose-500/14 px-3 py-1.5 text-[11px] text-rose-300">
                        Chi tiết lỗi: {p.error}
                      </div>
                    )}

                    {/* Editable After VI */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="font-semibold text-emerald-300">
                          Bản vá đề xuất (có thể chỉnh sửa trực tiếp)
                        </span>
                      </div>
                      <textarea
                        rows={2}
                        value={editedValue}
                        disabled={applying}
                        onChange={(e) => handleEditAfter(p.index, e.target.value)}
                        placeholder="Nhập bản dịch đã sửa chuẩn thẻ biến..."
                        className="studio-scroll w-full resize-y rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.35)] focus:outline-none disabled:opacity-50"
                      />
                      {editedValue.trim().length > 0 && (
                        <div className="rounded-xl bg-emerald-500/12 px-3 py-1.5 text-[11.5px] leading-relaxed text-[var(--text-primary)]">
                          <span className="mr-2 inline-block rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-emerald-300">
                            Xem trước
                          </span>
                          <TokenText text={editedValue} compact />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)]/65 px-5 py-3">
          <div className="text-[11px] text-[var(--text-muted)]">
            {proposals.length > 0
              ? `Đang chọn ${selectedCount} / ${proposals.length} bản vá · Gom thành 1 bước Undo Ctrl+Z`
              : "Tự động đánh dấu sẵn tất cả đề xuất vượt qua bộ kiểm tra QA thẻ biến"}
          </div>
          <div className="flex items-center gap-2">
            {!asPage && (
              <button
                onClick={onClose}
                disabled={scanning || applying}
                className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                Đóng
              </button>
            )}
            <button
              onClick={handleApply}
              disabled={selectedCount === 0 || scanning || applying}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.28)] transition hover:bg-emerald-400 disabled:opacity-40"
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span className="tabular-nums">
                Áp dụng {selectedCount} bản vá (Undo được)
              </span>
            </button>
          </div>
        </div>
    </>
  );

  if (asPage) {
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
        {content}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!scanning && !applying) onClose?.();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-slide flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      >
        {content}
      </div>
    </div>
  );
};
