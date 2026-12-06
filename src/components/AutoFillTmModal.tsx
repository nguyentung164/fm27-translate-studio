import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  DatabaseZap,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  TmAutoFillPreviewDto,
  TopicKind,
  WorkspaceStats,
} from "../lib/types";
import { TokenText } from "./TokenText";

interface AutoFillTmModalProps {
  open: boolean;
  defaultTopic: TopicKind;
  onClose: () => void;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

const TOPIC_OPTIONS: { id: TopicKind; label: string }[] = [
  { id: "all", label: "Tất cả chủ đề" },
  { id: "ui", label: "Giao diện & Menu" },
  { id: "match", label: "Trận đấu & Chiến thuật" },
  { id: "transfer", label: "Chuyển nhượng & HĐ" },
  { id: "media", label: "Họp báo & Tin tức" },
  { id: "squad", label: "Cầu thủ & Đào tạo trẻ" },
  { id: "club", label: "CLB & Giải đấu" },
  { id: "other", label: "Khác" },
];

export const AutoFillTmModal: React.FC<AutoFillTmModalProps> = ({
  open,
  defaultTopic,
  onClose,
  onApplied,
  onNotify,
}) => {
  const [topic, setTopic] = useState<TopicKind>(defaultTopic);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [preview, setPreview] = useState<TmAutoFillPreviewDto | null>(null);

  useEffect(() => {
    if (open) {
      setTopic(defaultTopic);
    }
  }, [open, defaultTopic]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    api
      .previewAutoFillTm(topic)
      .then((res) => setPreview(res))
      .catch((err) => onNotify(String(err), "error"))
      .finally(() => setLoading(false));
  }, [open, topic, onNotify]);

  if (!open) return null;

  const handleApply = async () => {
    if (!preview || preview.total_fillable === 0 || applying) return;
    setApplying(true);
    try {
      const res = await api.applyAutoFillTm(topic);
      await onApplied(res.affected, res.stats);
      onNotify(
        `Đã tự điền ${res.affected.toLocaleString("vi-VN")} chuỗi từ Bộ nhớ dịch TM 100% (không tốn quota AI · Ctrl+Z hoàn tác)`,
        "success"
      );
      onClose();
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-slide flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between bg-[var(--bg-card)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/18 text-emerald-400">
              <DatabaseZap className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Tự điền Bộ nhớ dịch 100% (Exact TM Auto-Fill)
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Điền tự động mọi dòng chưa dịch trùng khớp y hệt tiếng Anh với các câu đã dịch chuẩn · 0 token AI
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope selector & count */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Phạm vi chủ đề:
            </span>
            <select
              value={topic}
              onChange={(e) => setTopic(e.target.value as TopicKind)}
              className="rounded-lg bg-[var(--bg-card)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
            >
              {TOPIC_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg bg-emerald-500/14 px-3 py-1 text-xs font-semibold text-emerald-300 tabular-nums">
            {loading
              ? "Đang quét TM..."
              : `Tìm thấy ${(preview?.total_fillable ?? 0).toLocaleString("vi-VN")} chuỗi điền ngay được`}
          </div>
        </div>

        {/* Samples */}
        <div className="studio-scroll flex-1 overflow-y-auto px-5 pb-4">
          {loading ? (
            <div className="flex h-40 items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Đang lập chỉ mục bộ nhớ dịch từ các câu đã dịch...</span>
            </div>
          ) : !preview || preview.total_fillable === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-xl bg-[var(--bg-card)] p-6 text-center">
              <CheckCircle2 className="h-7 w-7 text-emerald-400" />
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Không còn dòng chưa dịch nào trùng khớp 100% EN trong phạm vi này
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Bạn có thể chuyển sang Dịch hàng loạt AI để dịch các câu mới hoàn toàn.
              </p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <div className="text-[11px] text-[var(--text-muted)]">
                Xem trước {preview.samples.length} dòng đầu tiên (chọn phương án dịch phổ biến &amp; sạch thẻ biến nhất):
              </div>
              {preview.samples.map((s) => (
                <div
                  key={s.index}
                  className="rounded-xl bg-[var(--bg-card)] px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="tabular-nums font-mono text-[10px] font-semibold text-[var(--text-muted)]">
                      #{s.key_id} ← mẫu #{s.source_key_id}
                    </span>
                    <span className="rounded bg-emerald-500/16 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 tabular-nums">
                      100% khớp · ×{s.frequency}
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    <div className="truncate text-[var(--text-secondary)]">
                      <TokenText text={s.english} compact />
                    </div>
                    <div className="truncate font-medium text-emerald-300">
                      → <TokenText text={s.suggested_vi} compact />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between bg-[var(--bg-card)]/70 px-5 py-3">
          <span className="text-[11px] text-[var(--text-muted)]">
            Mọi dòng tự điền được gom thành 1 bước hoàn tác duy nhất (Ctrl+Z).
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => void handleApply()}
              disabled={applying || loading || !preview || preview.total_fillable === 0}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                {applying
                  ? "Đang điền..."
                  : `Điền ngay ${(preview?.total_fillable ?? 0).toLocaleString("vi-VN")} dòng`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
