import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  FileDiff,
  HardDrive,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  BackupDiffDto,
  BackupEntryDto,
  WorkspaceStats,
} from "../lib/types";
import { TokenText } from "./TokenText";

interface BackupTimeMachineModalProps {
  open: boolean;
  asPage?: boolean;
  onClose?: () => void;
  onRestored: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

function formatSizeMb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupTimeMachineModal: React.FC<BackupTimeMachineModalProps> = ({
  open,
  asPage = false,
  onClose,
  onRestored,
  onNotify,
}) => {
  const [backups, setBackups] = useState<BackupEntryDto[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [diff, setDiff] = useState<BackupDiffDto | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [diffRefreshTick, setDiffRefreshTick] = useState(0);

  const wasOpenRef = useRef(false);
  const diffReqIdRef = useRef(0);

  const loadBackups = useCallback(async () => {
    setLoadingList(true);
    setConfirmDeletePath(null);
    try {
      const list = await api.listBackups();
      setBackups(list);
      setSelectedPath((prev) => {
        if (prev && list.some((b) => b.path === prev)) return prev;
        return list[0]?.path ?? null;
      });
    } catch (err) {
      onNotify(`Không thể tải danh sách bản sao lưu: ${String(err)}`, "error");
      setBackups([]);
      setSelectedPath(null);
    } finally {
      setLoadingList(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setSelectedPath(null);
      setDiff(null);
      setDiffError(null);
      setConfirmDeletePath(null);
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setSelectedPath(null);
      setDiff(null);
      setDiffError(null);
      setConfirmDeletePath(null);
      void loadBackups();
    }
  }, [open, loadBackups]);

  useEffect(() => {
    if (!open || !selectedPath) {
      diffReqIdRef.current += 1;
      setDiff(null);
      setDiffError(null);
      setLoadingDiff(false);
      return;
    }

    const reqId = ++diffReqIdRef.current;
    setLoadingDiff(true);
    setDiffError(null);

    api
      .diffBackup(selectedPath)
      .then((res) => {
        if (diffReqIdRef.current !== reqId) return;
        setDiff(res);
      })
      .catch((err) => {
        if (diffReqIdRef.current !== reqId) return;
        setDiff(null);
        setDiffError(String(err));
      })
      .finally(() => {
        if (diffReqIdRef.current !== reqId) return;
        setLoadingDiff(false);
      });
  }, [open, selectedPath, diffRefreshTick]);

  useEffect(() => {
    if (!open || asPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !restoring && !deletingPath) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, asPage, restoring, deletingPath, onClose]);

  if (!open) return null;

  const selectedBackup =
    backups.find((b) => b.path === selectedPath) ?? null;

  const handleDelete = async (entry: BackupEntryDto) => {
    if (deletingPath) return;
    setDeletingPath(entry.path);
    try {
      await api.deleteBackup(entry.path);
      const remaining = backups.filter((b) => b.path !== entry.path);
      setBackups(remaining);
      setConfirmDeletePath(null);
      if (selectedPath === entry.path) {
        setSelectedPath(remaining[0]?.path ?? null);
      }
      onNotify(`Đã xóa bản sao lưu ${entry.file_name}.`, "info");
    } catch (err) {
      onNotify(`Không thể xóa bản sao lưu: ${String(err)}`, "error");
    } finally {
      setDeletingPath(null);
    }
  };

  const handleRestore = async () => {
    if (
      !selectedBackup ||
      restoring ||
      !diff ||
      diff.changed_count === 0 ||
      Boolean(deletingPath)
    ) {
      return;
    }
    setRestoring(true);
    try {
      const res = await api.restoreBackup(selectedBackup.path);
      await onRestored(res.affected, res.stats);
      onNotify(
        `Đã khôi phục ${res.affected.toLocaleString("vi-VN")} dòng từ ${selectedBackup.file_name} (Ctrl+Z hoàn tác được).`,
        "success"
      );
      if (asPage) {
        setDiffRefreshTick((t) => t + 1);
      } else {
        onClose?.();
      }
    } catch (err) {
      onNotify(`Không thể khôi phục bản sao lưu: ${String(err)}`, "error");
    } finally {
      setRestoring(false);
    }
  };

  const content = (
    <>
        {/* Header (hidden in Page Mode because MaintenanceStudioPage provides the unified header) */}
        {!asPage && (
          <div className="flex items-center justify-between bg-[var(--bg-card)]/65 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/16 text-emerald-300">
                <History className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Cỗ máy thời gian sao lưu (.bak)
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  So sánh nhanh từng bản sao lưu tự động với trạng thái hiện tại và khôi phục an toàn bất cứ lúc nào
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void loadBackups().then(() => {
                    setDiffRefreshTick((t) => t + 1);
                  });
                }}
                disabled={loadingList || restoring || Boolean(deletingPath)}
                className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`}
                />
                <span>Làm mới</span>
              </button>
              <button
                onClick={onClose}
                disabled={restoring || Boolean(deletingPath)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        {loadingList ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
            <span>Đang tìm các bản sao lưu (.bak) cạnh file .ltc...</span>
          </div>
        ) : backups.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-card)] text-[var(--text-muted)]">
              <Archive className="h-6 w-6" />
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Chưa có bản sao lưu (.bak) nào
            </div>
            <p className="max-w-md text-xs text-[var(--text-muted)]">
              Khi bật tính năng tự động sao lưu trong Cài đặt, mỗi lần bạn lưu file{" "}
              <code className="font-mono">.ltc</code> hệ thống sẽ tự tạo một điểm khôi phục tại đây.
            </p>
          </div>
        ) : (
          <div
            className={`grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-hidden p-3 ${
              asPage
                ? "md:grid-cols-[310px_1fr] xl:grid-cols-[340px_1fr]"
                : "md:grid-cols-[290px_1fr]"
            }`}
          >
            {/* Left Snapshot List */}
            <div className="studio-scroll flex min-h-0 flex-col gap-1.5 overflow-y-auto rounded-2xl bg-[var(--bg-card)]/55 p-2">
              <div className="flex items-center justify-between gap-2 px-2 py-1">
                <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Các điểm khôi phục ({backups.length})
                </span>
                {asPage && (
                  <button
                    type="button"
                    onClick={() => {
                      void loadBackups().then(() => {
                        setDiffRefreshTick((t) => t + 1);
                      });
                    }}
                    disabled={loadingList || restoring || Boolean(deletingPath)}
                    title="Quét lại danh sách bản sao lưu (.bak)"
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${loadingList ? "animate-spin" : ""}`}
                    />
                    <span>Làm mới</span>
                  </button>
                )}
              </div>

              {backups.map((b, idx) => {
                const isSelected = selectedPath === b.path;
                const isConfirming = confirmDeletePath === b.path;
                const isDeleting = deletingPath === b.path;

                return (
                  <div
                    key={b.path}
                    onClick={() => {
                      if (!isConfirming) setSelectedPath(b.path);
                    }}
                    className={`cursor-pointer rounded-xl p-2 transition ${
                      isSelected
                        ? "bg-emerald-500/14 shadow-[0_0_0_2px_rgba(16,185,129,0.3)]"
                        : "bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            title={b.file_name}
                            className="truncate text-xs font-semibold text-[var(--text-primary)]"
                          >
                            {b.file_name}
                          </span>
                          {idx === 0 && (
                            <span className="shrink-0 rounded-md bg-emerald-500/18 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-300">
                              Mới nhất
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2.5 tabular-nums text-[10.5px] text-[var(--text-muted)]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            <span>{b.modified_label}</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <HardDrive className="h-3 w-3" />
                            <span>{formatSizeMb(b.size_bytes)}</span>
                          </span>
                        </div>
                      </div>

                      {!isConfirming && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeletePath(b.path);
                          }}
                          disabled={restoring || Boolean(deletingPath)}
                          title="Xóa bản sao lưu này"
                          className="shrink-0 rounded-lg p-1 text-[var(--text-muted)] transition hover:bg-rose-500/18 hover:text-rose-300 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {isConfirming && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-rose-500/14 px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-medium text-rose-300">
                          Xóa vĩnh viễn file này?
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePath(null)}
                            disabled={isDeleting}
                            className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                          >
                            Hủy
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(b)}
                            disabled={isDeleting}
                            className="inline-flex items-center gap-1 rounded-md bg-rose-500 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                          >
                            {isDeleting && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            <span>Xóa</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right Diff Inspector */}
            <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl bg-[var(--bg-card)]/65">
              {!selectedBackup ? (
                <div className="flex flex-1 items-center justify-center text-xs text-[var(--text-muted)]">
                  Chọn một bản sao lưu ở danh sách bên trái để xem chi tiết khác biệt.
                </div>
              ) : loadingDiff ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                  <span>
                    Đang đối chiếu{" "}
                    <strong className="text-[var(--text-secondary)]">
                      {selectedBackup.file_name}
                    </strong>{" "}
                    với bản hiện tại...
                  </span>
                </div>
              ) : diffError ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                  <AlertTriangle className="h-7 w-7 text-rose-400" />
                  <div className="text-xs font-semibold text-rose-300">
                    Không thể đọc bản sao lưu này
                  </div>
                  <p className="max-w-md text-[11px] text-[var(--text-muted)]">
                    {diffError}
                  </p>
                </div>
              ) : diff ? (
                <>
                  {/* KPI Summary */}
                  <div className="space-y-3 bg-[var(--bg-card)] px-4 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {selectedBackup.file_name}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          Lưu lúc {selectedBackup.modified_label} ·{" "}
                          {formatSizeMb(selectedBackup.size_bytes)}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-sky-500/14 px-2.5 py-1 text-[10.5px] font-semibold text-sky-300">
                        <FileDiff className="h-3.5 w-3.5" />
                        <span>So sánh trực tiếp</span>
                      </span>
                    </div>

                    <div
                      className={`grid grid-cols-1 gap-2 sm:grid-cols-3 ${
                        diff.missing_in_current > 0 ? "lg:grid-cols-4" : ""
                      }`}
                    >
                      <div className="rounded-xl bg-amber-500/14 px-3 py-2">
                        <div className="text-[10.5px] font-semibold text-amber-300">
                          Dòng khác biệt
                        </div>
                        <div className="tabular-nums mt-0.5 text-lg font-bold text-amber-200">
                          {diff.changed_count.toLocaleString("vi-VN")}
                        </div>
                      </div>

                      <div className="rounded-xl bg-sky-500/14 px-3 py-2">
                        <div className="text-[10.5px] font-semibold text-sky-300">
                          Tổng chuỗi
                        </div>
                        <div className="tabular-nums mt-0.5 text-lg font-bold text-sky-200">
                          {diff.total_backup_entries.toLocaleString("vi-VN")}
                        </div>
                      </div>

                      <div className="rounded-xl bg-emerald-500/14 px-3 py-2">
                        <div className="text-[10.5px] font-semibold text-emerald-300">
                          Mới thêm ở hiện tại
                        </div>
                        <div className="tabular-nums mt-0.5 text-lg font-bold text-emerald-200">
                          {diff.added_in_current.toLocaleString("vi-VN")}
                        </div>
                      </div>

                      {diff.missing_in_current > 0 && (
                        <div className="rounded-xl bg-violet-500/14 px-3 py-2">
                          <div className="text-[10.5px] font-semibold text-violet-300">
                            Chỉ có ở bản backup
                          </div>
                          <div className="tabular-nums mt-0.5 text-lg font-bold text-violet-200">
                            {diff.missing_in_current.toLocaleString("vi-VN")}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Sample Diffs */}
                  <div className="studio-scroll flex-1 space-y-2 overflow-y-auto p-4">
                    {diff.changed_count === 0 && diff.missing_in_current === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                        <CheckCircle2 className="h-7 w-7 text-emerald-400" />
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          Không có khác biệt nào so với hiện tại
                        </div>
                        <p className="max-w-sm text-[11px] text-[var(--text-muted)]">
                          Nội dung bản sao lưu này đang trùng khớp với các bản dịch tiếng Việt bạn đang mở.
                        </p>
                      </div>
                    ) : diff.samples.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                        Không có mẫu diff văn bản để hiển thị.
                      </div>
                    ) : (
                      <>
                        <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span>
                            Xem trước mẫu thay đổi (hiển thị {diff.samples.length} /{" "}
                            <strong className="tabular-nums text-amber-300">
                              {diff.changed_count.toLocaleString("vi-VN")}
                            </strong>{" "}
                            dòng khác biệt)
                          </span>
                        </div>

                        {diff.samples.map((s) => (
                          <div
                            key={`${s.index}-${s.key_id}`}
                            className="space-y-1.5 rounded-xl bg-[var(--bg-card)] p-3 text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--text-secondary)]">
                                #{s.key_id}
                              </span>
                              <span className="max-w-[78%] truncate text-[10.5px] text-[var(--text-muted)]">
                                {s.english}
                              </span>
                            </div>

                            <div className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-rose-200/90">
                              <span className="mr-1.5 inline-block rounded bg-rose-500/20 px-1 py-0.5 text-[9.5px] font-bold uppercase text-rose-300">
                                Hiện tại
                              </span>
                              <TokenText text={s.current_vi} compact />
                            </div>

                            <div className="rounded-lg bg-emerald-500/12 px-2.5 py-1.5 text-[11.5px] leading-relaxed text-emerald-200">
                              <span className="mr-1.5 inline-block rounded bg-emerald-500/20 px-1 py-0.5 text-[9.5px] font-bold uppercase text-emerald-300">
                                Bản sao lưu
                              </span>
                              <TokenText text={s.backup_vi} compact />
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </div>

                  {/* Restore Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)] px-4 py-3">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {diff && diff.changed_count === 0
                        ? "Bản sao lưu giống hệt bản hiện tại"
                        : "Chỉ khôi phục vào bộ nhớ làm việc — file .ltc chỉ đổi khi bạn bấm Lưu"}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRestore()}
                      disabled={
                        restoring ||
                        !diff ||
                        diff.changed_count === 0 ||
                        Boolean(deletingPath)
                      }
                      className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.3)] transition hover:bg-emerald-400 disabled:opacity-40"
                    >
                      {restoring ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {restoring
                          ? "Đang khôi phục..."
                          : "Khôi phục bản sao lưu này (Ctrl+Z hoàn tác được)"}
                      </span>
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        )}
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
        if (!restoring && !deletingPath) onClose?.();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-slide flex h-[86vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      >
        {content}
      </div>
    </div>
  );
};
