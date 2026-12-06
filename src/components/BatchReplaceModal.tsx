import React, { useEffect, useState } from "react";
import { CaseSensitive, Loader2, Regex, Replace, X } from "lucide-react";
import { api } from "../lib/api";
import type { FilterKind, ReplacePreviewDto } from "../lib/types";

interface BatchReplaceModalProps {
  open: boolean;
  currentFilter: FilterKind;
  onClose: () => void;
  onApplied: (affected: number) => void;
  onJumpToIndex: (index: number) => void;
}

export const BatchReplaceModal: React.FC<BatchReplaceModalProps> = ({
  open,
  currentFilter,
  onClose,
  onApplied,
  onJumpToIndex,
}) => {
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [scope, setScope] = useState<FilterKind>("all");
  const [useRegex, setUseRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [preview, setPreview] = useState<ReplacePreviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setScope(currentFilter);
  }, [open, currentFilter]);

  useEffect(() => {
    if (!open) return;
    if (!findText) {
      setPreview(null);
      setError(null);
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.previewBatchReplace(
          findText,
          replaceText,
          scope,
          useRegex,
          caseSensitive
        );
        setPreview(res);
      } catch (e) {
        setError(String(e));
        setPreview(null);
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [open, findText, replaceText, scope, useRegex, caseSensitive]);

  if (!open) return null;

  const handleApply = async () => {
    if (!findText || applying) return;
    setApplying(true);
    try {
      const res = await api.applyBatchReplace(
        findText,
        replaceText,
        scope,
        useRegex,
        caseSensitive
      );
      onApplied(res.affected);
      onClose();
    } catch (e) {
      setError(String(e));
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
        className="animate-fade-slide flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      >
        <div className="flex items-center justify-between bg-[var(--bg-card)]/60 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
              <Replace className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Tìm &amp; Thay thế hàng loạt (trong bản tiếng Việt)
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Xem trước mọi thay đổi trước khi áp dụng · Hỗ trợ Hoàn tác Ctrl+Z chỉ bằng 1 bấm
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 bg-[var(--bg-card)]/35 p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Tìm cụm từ
              </label>
              <input
                autoFocus
                type="text"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder="VD: câu lạc bộ, [%male#1]..."
                className="h-9 w-full rounded-xl bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.28)] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Thay bằng
              </label>
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="VD: CLB, [%person#1]..."
                className="h-9 w-full rounded-xl bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.28)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[var(--text-muted)]">Phạm vi:</span>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as FilterKind)}
                className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none"
              >
                <option value="all">Toàn bộ file (198k dòng)</option>
                <option value="untranslated">Chỉ dòng chưa dịch</option>
                <option value="broken_tokens">Chỉ dòng lỗi thẻ biến</option>
                <option value="legacy_male">Chỉ dòng biến cũ [%male#]</option>
                <option value="has_tokens">Có biến động [%...]</option>
                <option value="modified">Chỉ dòng đã sửa</option>
                <option value="bookmarked">Chỉ dòng đã đánh dấu</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setCaseSensitive((v) => !v)}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs transition ${
                  caseSensitive
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <CaseSensitive className="h-3.5 w-3.5" />
                <span>HOA/thường</span>
              </button>
              <button
                onClick={() => setUseRegex((v) => !v)}
                className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs transition ${
                  useRegex
                    ? "bg-sky-500/20 text-sky-300"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <Regex className="h-3.5 w-3.5" />
                <span>Regex</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/14 px-3 py-1.5 text-xs text-rose-300">
              {error}
            </div>
          )}
        </div>

        <div className="studio-scroll flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              <span>Đang quét bản xem trước...</span>
            </div>
          ) : !preview ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              Nhập cụm từ cần tìm để xem trước các dòng sẽ bị thay đổi.
            </div>
          ) : preview.total_matches === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              Không tìm thấy dòng nào khớp với cụm từ này.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-400">
                  Tìm thấy {preview.total_matches.toLocaleString("vi-VN")} dòng sẽ thay đổi
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Hiển thị {preview.samples.length} mẫu đầu tiên
                </span>
              </div>

              {preview.samples.map((s) => (
                <div
                  key={s.index}
                  onClick={() => {
                    onJumpToIndex(s.index);
                    onClose();
                  }}
                  className="cursor-pointer rounded-xl bg-[var(--bg-card)] p-2.5 text-xs transition hover:bg-[var(--bg-elevated)]"
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-mono text-[10.5px] font-semibold text-[var(--text-muted)]">
                      #{s.key_id}
                    </span>
                    <span className="max-w-[75%] truncate text-[10.5px] text-[var(--text-muted)]">
                      {s.english}
                    </span>
                  </div>
                  <div className="rounded-lg bg-rose-500/10 px-2 py-1 text-[11.5px] text-rose-300/90 line-through">
                    {s.before}
                  </div>
                  <div className="mt-1 rounded-lg bg-emerald-500/12 px-2 py-1 text-[11.5px] text-emerald-300">
                    {s.after}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 bg-[var(--bg-card)]/60 px-5 py-3">
          <button
            onClick={onClose}
            className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Hủy
          </button>
          <button
            onClick={handleApply}
            disabled={!preview || preview.total_matches === 0 || applying}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
          >
            {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              Thay thế{" "}
              {preview?.total_matches
                ? `${preview.total_matches.toLocaleString("vi-VN")} dòng`
                : ""}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
