import React, { useMemo, useState } from "react";
import { BookOpen, Plus, Search, Trash2, X } from "lucide-react";
import type { GlossaryTerm } from "../lib/types";

interface GlossaryModalProps {
  open: boolean;
  terms: GlossaryTerm[];
  onClose: () => void;
  onSaveTerms: (terms: GlossaryTerm[]) => Promise<void>;
}

export const GlossaryModal: React.FC<GlossaryModalProps> = ({
  open,
  terms,
  onClose,
  onSaveTerms,
}) => {
  const [q, setQ] = useState("");
  const [catFilter, setCatFilter] = useState("Tất cả");
  const [newEn, setNewEn] = useState("");
  const [newVi, setNewVi] = useState("");
  const [newCat, setNewCat] = useState("Thuật ngữ");

  const categories = useMemo(() => {
    const s = new Set<string>(["Tất cả"]);
    terms.forEach((t) => s.add(t.category || "Khác"));
    return Array.from(s);
  }, [terms]);

  const filtered = useMemo(() => {
    const low = q.trim().toLowerCase();
    return terms.filter((t) => {
      if (catFilter !== "Tất cả" && (t.category || "Khác") !== catFilter) return false;
      if (!low) return true;
      return (
        t.en.toLowerCase().includes(low) ||
        t.vi.toLowerCase().includes(low) ||
        t.note.toLowerCase().includes(low)
      );
    });
  }, [terms, q, catFilter]);

  if (!open) return null;

  const handleAdd = async () => {
    if (!newEn.trim() || !newVi.trim()) return;
    const updated = [
      {
        en: newEn.trim(),
        vi: newVi.trim(),
        category: newCat.trim() || "Thuật ngữ",
        note: "",
      },
      ...terms,
    ];
    await onSaveTerms(updated);
    setNewEn("");
    setNewVi("");
  };

  const handleDelete = async (enToRemove: string) => {
    const updated = terms.filter((t) => t.en !== enToRemove);
    await onSaveTerms(updated);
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
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Từ điển thuật ngữ Football Manager ({terms.length} mục)
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Tự động nhận diện và gợi ý chèn nhanh ngay trong khung dịch khi gặp từ khóa tiếng Anh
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

        <div className="grid grid-cols-1 gap-2 bg-[var(--bg-card)]/35 p-4 sm:grid-cols-[1fr_1fr_110px_auto]">
          <input
            type="text"
            value={newEn}
            onChange={(e) => setNewEn(e.target.value)}
            placeholder="Thuật ngữ EN (VD: Mezzala)"
            className="h-8 rounded-xl bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:outline-none"
          />
          <input
            type="text"
            value={newVi}
            onChange={(e) => setNewVi(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            placeholder="Nghĩa tiếng Việt chuẩn"
            className="h-8 rounded-xl bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:outline-none"
          />
          <input
            type="text"
            value={newCat}
            onChange={(e) => setNewCat(e.target.value)}
            placeholder="Nhóm"
            className="h-8 rounded-xl bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] focus:outline-none"
          />
          <button
            onClick={handleAdd}
            disabled={!newEn.trim() || !newVi.trim()}
            className="flex h-8 items-center justify-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Thêm</span>
          </button>
        </div>

        <div className="space-y-2 px-4 py-3">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Lọc thuật ngữ..."
              className="h-8 w-full rounded-xl bg-[var(--bg-card)] pl-8 pr-3 text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {categories.map((c) => (
              <button
                key={c}
                onClick={() => setCatFilter(c)}
                className={`rounded-lg px-2.5 py-0.5 text-[11px] font-medium transition ${
                  catFilter === c
                    ? "bg-amber-500/20 text-amber-300"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="studio-scroll flex-1 overflow-y-auto px-4 pb-4">
          <div className="space-y-1">
            {filtered.map((t, idx) => (
              <div
                key={`${t.en}-${idx}`}
                className="group flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-card)] px-3.5 py-2 text-xs transition hover:bg-[var(--bg-elevated)]"
              >
                <div className="grid min-w-0 flex-1 grid-cols-[1fr_1fr_auto] items-center gap-3">
                  <span className="truncate font-medium text-[var(--text-secondary)]">
                    {t.en}
                  </span>
                  <span className="truncate font-semibold text-emerald-300">{t.vi}</span>
                  <span className="rounded-md bg-slate-500/14 px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                    {t.category}
                  </span>
                </div>
                <button
                  onClick={() => handleDelete(t.en)}
                  title="Xóa thuật ngữ này"
                  className="rounded-lg p-1 text-[var(--text-muted)] opacity-0 transition group-hover:opacity-100 hover:bg-rose-500/18 hover:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
