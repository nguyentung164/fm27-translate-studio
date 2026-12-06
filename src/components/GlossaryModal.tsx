import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Download,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type { GlossaryTerm } from "../lib/types";

interface GlossaryModalProps {
  open: boolean;
  asPage?: boolean;
  terms: GlossaryTerm[];
  onClose?: () => void;
  onSaveTerms: (terms: GlossaryTerm[]) => Promise<void>;
  onImportedTerms?: (terms: GlossaryTerm[]) => void;
}

export const GlossaryModal: React.FC<GlossaryModalProps> = ({
  open,
  asPage = false,
  terms,
  onClose,
  onSaveTerms,
  onImportedTerms,
}) => {
  const [q, setQ] = useState("");
  const [catFilter, setCatFilter] = useState("Tất cả");
  const [newEn, setNewEn] = useState("");
  const [newVi, setNewVi] = useState("");
  const [newCat, setNewCat] = useState("Thuật ngữ");
  const [newNote, setNewNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Inline edit state
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editEn, setEditEn] = useState("");
  const [editVi, setEditVi] = useState("");
  const [editCat, setEditCat] = useState("");
  const [editNote, setEditNote] = useState("");

  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showFeedback = (tone: "success" | "error", text: string) => {
    setFeedback({ tone, text });
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 3200);
  };

  const categories = useMemo(() => {
    const s = new Set<string>(["Tất cả"]);
    terms.forEach((t) => s.add(t.category || "Khác"));
    return Array.from(s);
  }, [terms]);

  useEffect(() => {
    if (catFilter !== "Tất cả" && !categories.includes(catFilter)) {
      setCatFilter("Tất cả");
    }
  }, [categories, catFilter]);

  const indexedTerms = useMemo(
    () => terms.map((term, originalIndex) => ({ term, originalIndex })),
    [terms]
  );

  const filtered = useMemo(() => {
    const low = q.trim().toLowerCase();
    return indexedTerms.filter(({ term: t }) => {
      if (catFilter !== "Tất cả" && (t.category || "Khác") !== catFilter) {
        return false;
      }
      if (!low) return true;
      return (
        t.en.toLowerCase().includes(low) ||
        t.vi.toLowerCase().includes(low) ||
        (t.note || "").toLowerCase().includes(low)
      );
    });
  }, [indexedTerms, q, catFilter]);

  if (!open) return null;

  const handleAdd = async () => {
    const trimmedEn = newEn.trim();
    const trimmedVi = newVi.trim();
    const trimmedCat = newCat.trim() || "Thuật ngữ";
    const trimmedNote = newNote.trim();
    if (!trimmedEn || !trimmedVi || saving) return;

    const updated = [
      {
        en: trimmedEn,
        vi: trimmedVi,
        category: trimmedCat,
        note: trimmedNote,
      },
      ...terms,
    ];
    setSaving(true);
    try {
      await onSaveTerms(updated);
      setNewEn("");
      setNewVi("");
      setNewNote("");
      showFeedback("success", `Đã lưu thuật ngữ "${trimmedEn}" → "${trimmedVi}"`);
    } catch (err) {
      showFeedback("error", `Lưu thuật ngữ thất bại: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (originalIndex: number, term: GlossaryTerm) => {
    if (saving) return;
    setEditingIndex(originalIndex);
    setEditEn(term.en);
    setEditVi(term.vi);
    setEditCat(term.category || "Thuật ngữ");
    setEditNote(term.note || "");
  };

  const cancelEdit = () => {
    setEditingIndex(null);
    setEditEn("");
    setEditVi("");
    setEditCat("");
    setEditNote("");
  };

  const handleSaveEdit = async () => {
    if (editingIndex === null || saving) return;
    const trimmedEn = editEn.trim();
    const trimmedVi = editVi.trim();
    const trimmedCat = editCat.trim() || "Thuật ngữ";
    const trimmedNote = editNote.trim();
    if (!trimmedEn || !trimmedVi) return;

    const updated = terms.map((t, i) =>
      i === editingIndex
        ? {
            en: trimmedEn,
            vi: trimmedVi,
            category: trimmedCat,
            note: trimmedNote,
          }
        : t
    );
    setSaving(true);
    try {
      await onSaveTerms(updated);
      cancelEdit();
      showFeedback("success", `Đã cập nhật "${trimmedEn}" → "${trimmedVi}"`);
    } catch (err) {
      showFeedback("error", `Cập nhật thất bại: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (originalIndex: number, label: string) => {
    if (saving) return;
    const updated = terms.filter((_, idx) => idx !== originalIndex);
    setSaving(true);
    try {
      await onSaveTerms(updated);
      if (editingIndex === originalIndex) {
        cancelEdit();
      } else if (editingIndex !== null && editingIndex > originalIndex) {
        setEditingIndex(editingIndex - 1);
      }
      showFeedback("success", `Đã xóa "${label}" và lưu từ điển`);
    } catch (err) {
      showFeedback("error", `Không thể xóa thuật ngữ: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleExportGlossary = async () => {
    const path = await api.pickExportGlossaryPath("fm27_glossary.json");
    if (!path) return;
    try {
      const count = await api.exportGlossaryFile(path);
      showFeedback("success", `Đã xuất ${count} thuật ngữ ra file từ điển`);
    } catch (err) {
      showFeedback("error", `Xuất từ điển thất bại: ${String(err)}`);
    }
  };

  const handleImportGlossary = async () => {
    const path = await api.pickImportGlossaryPath();
    if (!path) return;
    setSaving(true);
    try {
      const res = await api.importGlossaryFile(path, false);
      if (onImportedTerms) {
        onImportedTerms(res.terms);
      } else {
        await onSaveTerms(res.terms);
      }
      showFeedback(
        "success",
        `Đã gộp từ điển: +${res.added} mới, ${res.updated} cập nhật (tổng ${res.total})`
      );
    } catch (err) {
      showFeedback("error", `Nhập từ điển thất bại: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const feedbackBadge = saving ? (
    <span className="flex items-center gap-1.5 rounded-xl bg-sky-500/16 px-2.5 py-1 text-[11px] font-medium text-sky-300">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      <span>Đang lưu từ điển...</span>
    </span>
  ) : feedback ? (
    <span
      className={`animate-fade-slide flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-medium ${
        feedback.tone === "success"
          ? "bg-emerald-500/16 text-emerald-300"
          : "bg-rose-500/16 text-rose-300"
      }`}
    >
      {feedback.tone === "success" ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="max-w-[320px] truncate">{feedback.text}</span>
    </span>
  ) : null;

  const panelContent = (
    <div
      onClick={asPage ? undefined : (e) => e.stopPropagation()}
      className={
        asPage
          ? "flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-canvas)]"
          : "animate-fade-slide flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      }
    >
      {/* Header (Unified Studio Header) */}
      <div
        className={`bg-[var(--bg-surface)] shadow-[inset_0_-1px_0_0_var(--hairline)] ${
          asPage ? "px-4 py-2.5" : "px-5 py-3"
        }`}
      >
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <BookOpen className="h-3.5 w-3.5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold leading-tight text-[var(--text-primary)]">
                Từ điển thuật ngữ Football Manager ({terms.length} mục)
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Tự động nhận diện, gợi ý chèn nhanh khi biên tập và tiêm vào prompt AI khi dịch hàng loạt
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {feedbackBadge}
            <button
              type="button"
              onClick={() => void handleImportGlossary()}
              disabled={saving}
              title="Nhập & gộp Từ điển FM từ file .json hoặc .csv (Excel)"
              className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5 text-violet-400" />
              <span>Nhập .json/.csv</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportGlossary()}
              disabled={saving || terms.length === 0}
              title="Xuất Từ điển FM sang file .json hoặc .csv để chia sẻ / tái sử dụng"
              className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              <span>Xuất .json/.csv</span>
            </button>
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

      {/* Main Content (Compact Full-Width) */}
      <div
        className={
          asPage
            ? "flex min-h-0 w-full flex-1 flex-col gap-2.5 px-4 py-3"
            : "flex min-h-0 flex-1 flex-col"
        }
      >
        {/* Add Term Form */}
        <div
          className={
            asPage
              ? "grid grid-cols-1 gap-2 rounded-xl bg-[var(--bg-card)] p-2.5 sm:grid-cols-[1fr_1.1fr_132px_1fr_auto]"
              : "grid grid-cols-1 gap-2 bg-[var(--bg-card)]/35 p-3 sm:grid-cols-[1fr_1fr_110px_auto]"
          }
        >
          <input
            type="text"
            value={newEn}
            disabled={saving}
            onChange={(e) => setNewEn(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder="Thuật ngữ EN (VD: Mezzala)"
            className="h-8 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.28)] focus:outline-none disabled:opacity-60"
          />
          <input
            type="text"
            value={newVi}
            disabled={saving}
            onChange={(e) => setNewVi(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder="Nghĩa tiếng Việt chuẩn"
            className="h-8 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.28)] focus:outline-none disabled:opacity-60"
          />
          <input
            type="text"
            value={newCat}
            disabled={saving}
            onChange={(e) => setNewCat(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder="Nhóm"
            className="h-8 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(245,158,11,0.28)] focus:outline-none disabled:opacity-60"
          />
          {asPage && (
            <input
              type="text"
              value={newNote}
              disabled={saving}
              onChange={(e) => setNewNote(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              placeholder="Ghi chú ngữ cảnh (tùy chọn)"
              className="h-8 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(56,189,248,0.28)] focus:outline-none disabled:opacity-60"
            />
          )}
          <button
            onClick={handleAdd}
            disabled={saving || !newEn.trim() || !newVi.trim()}
            className="flex h-8 items-center justify-center gap-1 rounded-lg bg-emerald-500 px-3.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            <span>Thêm</span>
          </button>
        </div>

        {/* Search & Category Filters */}
        <div className={asPage ? "space-y-2" : "space-y-2 px-4 py-2.5"}>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Lọc thuật ngữ theo tiếng Anh, tiếng Việt hoặc ghi chú..."
                className="h-8 w-full rounded-lg bg-[var(--bg-card)] pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(245,158,11,0.24)] focus:outline-none"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  title="Xóa từ khóa lọc"
                  className="absolute right-2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {asPage && (
              <span className="tabular-nums shrink-0 rounded-lg bg-[var(--bg-card)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-muted)]">
                {filtered.length} / {terms.length} mục
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {categories.map((c) => (
              <button
                key={c}
                onClick={() => setCatFilter(c)}
                className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                  catFilter === c
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-[var(--bg-card)]/60 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        {/* Fixed-Column Table Header */}
        {filtered.length > 0 && (
          <div
            className={`grid items-center gap-3 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] ${
              asPage
                ? "grid-cols-[minmax(170px,1fr)_minmax(210px,1.35fr)_132px_76px] px-4"
                : "grid-cols-[1fr_1fr_96px_64px] px-7"
            }`}
          >
            <span>Thuật ngữ tiếng Anh</span>
            <span>Nghĩa tiếng Việt chuẩn</span>
            <span>Nhóm</span>
            <span className="text-right">Thao tác</span>
          </div>
        )}

        {/* Terms List */}
        <div
          className={`studio-scroll min-h-0 flex-1 overflow-y-auto ${
            asPage ? "pr-1 pb-2" : "px-4 pb-4"
          }`}
        >
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl bg-[var(--bg-card)]/70 px-6 py-12 text-center">
              <BookOpen className="mb-2 h-6 w-6 text-[var(--text-muted)] opacity-60" />
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                {terms.length === 0
                  ? "Từ điển thuật ngữ hiện đang trống"
                  : "Không tìm thấy thuật ngữ phù hợp với bộ lọc"}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                {terms.length === 0
                  ? "Thêm thuật ngữ mới ở phía trên để tự động gợi ý trong khung dịch."
                  : "Thử xóa từ khóa tìm kiếm hoặc chọn nhóm Tất cả."}
              </div>
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map(({ term: t, originalIndex }) => {
                const isEditing = editingIndex === originalIndex;

                if (isEditing) {
                  return (
                    <div
                      key={`edit-${originalIndex}`}
                      className="rounded-xl bg-[var(--bg-elevated)] p-3 shadow-[0_0_0_2px_rgba(16,185,129,0.28)]"
                    >
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.2fr_132px_auto]">
                        <input
                          type="text"
                          value={editEn}
                          disabled={saving}
                          onChange={(e) => setEditEn(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveEdit();
                            if (e.key === "Escape") cancelEdit();
                          }}
                          placeholder="Thuật ngữ EN"
                          className="h-8 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editVi}
                          disabled={saving}
                          onChange={(e) => setEditVi(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveEdit();
                            if (e.key === "Escape") cancelEdit();
                          }}
                          placeholder="Nghĩa tiếng Việt"
                          className="h-8 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editCat}
                          disabled={saving}
                          onChange={(e) => setEditCat(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveEdit();
                            if (e.key === "Escape") cancelEdit();
                          }}
                          placeholder="Nhóm"
                          className="h-8 rounded-lg bg-[var(--bg-input)] px-2.5 text-xs text-[var(--text-primary)] focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit()}
                            disabled={saving || !editEn.trim() || !editVi.trim()}
                            title="Lưu thay đổi (Enter)"
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={cancelEdit}
                            disabled={saving}
                            title="Hủy sửa (Esc)"
                            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bg-card)] text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {asPage && (
                        <input
                          type="text"
                          value={editNote}
                          disabled={saving}
                          onChange={(e) => setEditNote(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void handleSaveEdit();
                            if (e.key === "Escape") cancelEdit();
                          }}
                          placeholder="Ghi chú ngữ cảnh (tùy chọn)..."
                          className="mt-2 h-8 w-full rounded-lg bg-[var(--bg-input)] px-2.5 text-[11.5px] text-[var(--text-secondary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                        />
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={`${t.en}-${originalIndex}`}
                    className={`group grid items-center gap-3 rounded-lg bg-[var(--bg-card)] text-[13px] transition hover:bg-[var(--bg-elevated)] ${
                      asPage
                        ? "grid-cols-[minmax(170px,1fr)_minmax(210px,1.35fr)_132px_76px] px-3.5 py-1.5"
                        : "grid-cols-[1fr_1fr_96px_64px] px-3 py-1.5"
                    }`}
                  >
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {t.en}
                    </span>

                    <div className="min-w-0">
                      <div className="truncate font-semibold text-emerald-300">
                        {t.vi}
                      </div>
                      {asPage && t.note && (
                        <div className="mt-0.5 truncate text-[10.5px] text-[var(--text-muted)]">
                          {t.note}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0">
                      <span className="inline-block max-w-full truncate rounded-md bg-slate-500/14 px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                        {t.category || "Khác"}
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(originalIndex, t)}
                        disabled={saving}
                        title="Sửa thuật ngữ này"
                        className="rounded-lg p-1.5 text-[var(--text-muted)] opacity-60 transition hover:bg-sky-500/18 hover:text-sky-300 group-hover:opacity-100 disabled:opacity-30"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(originalIndex, t.en)}
                        disabled={saving}
                        title="Xóa thuật ngữ này"
                        className="rounded-lg p-1.5 text-[var(--text-muted)] opacity-60 transition hover:bg-rose-500/18 hover:text-rose-400 group-hover:opacity-100 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (asPage) {
    return panelContent;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      {panelContent}
    </div>
  );
};
