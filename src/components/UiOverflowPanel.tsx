import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Wand2,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  UiOverflowItemDto,
  UiOverflowScanDto,
  WorkspaceStats,
} from "../lib/types";
import { TokenText } from "./TokenText";

interface UiOverflowPanelProps {
  open: boolean;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onJumpToIndex: (index: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

const KIND_OPTIONS = [
  { id: "all", label: "Mọi vị trí UI" },
  { id: "button", label: "Nút bấm / Nhãn UI" },
  { id: "headline", label: "Tiêu đề Tin tức" },
  { id: "tactics", label: "Chiến thuật / Trận đấu" },
  { id: "inbox", label: "Hộp thư Inbox" },
  { id: "general", label: "Chung" },
];

export const UiOverflowPanel: React.FC<UiOverflowPanelProps> = ({
  open,
  onApplied,
  onJumpToIndex,
  onNotify,
}) => {
  const [kindFilter, setKindFilter] = useState("all");
  const [riskFilter, setRiskFilter] = useState<"all" | "high" | "warn">("all");
  const [search, setSearch] = useState("");
  const [scanning, setScanning] = useState(false);
  const [data, setData] = useState<UiOverflowScanDto | null>(null);

  // Per-row editing & AI shorten state
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [aiBusy, setAiBusy] = useState<Record<number, boolean>>({});
  const [savingIdx, setSavingIdx] = useState<Record<number, boolean>>({});
  const [savedIndices, setSavedIndices] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  const runScan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await api.scanUiOverflow(kindFilter, riskFilter, 250);
      setData(res);
      setDrafts({});
      setSavedIndices(new Set());
    } catch (err) {
      onNotify(`Quét tràn UI thất bại: ${String(err)}`, "error");
    } finally {
      setScanning(false);
    }
  }, [kindFilter, riskFilter, onNotify]);

  useEffect(() => {
    if (open) {
      void runScan();
    }
  }, [open, runScan]);

  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        String(it.key_id).includes(q) ||
        it.english.toLowerCase().includes(q) ||
        it.vietnamese.toLowerCase().includes(q) ||
        it.comment.toLowerCase().includes(q)
    );
  }, [data, search]);

  const pendingDraftEntries = useMemo(() => {
    const items = data?.items ?? [];
    const pairs: [number, string][] = [];
    for (const it of items) {
      if (savedIndices.has(it.index)) continue;
      const d = drafts[it.index];
      if (d && d.trim() && d.trim() !== it.vietnamese) {
        pairs.push([it.index, d.trim()]);
      }
    }
    return pairs;
  }, [data, drafts, savedIndices]);

  if (!open) return null;

  const handleAiShorten = async (item: UiOverflowItemDto) => {
    setAiBusy((prev) => ({ ...prev, [item.index]: true }));
    try {
      const res = await api.aiShortenUiEntry(item.index);
      setDrafts((prev) => ({ ...prev, [item.index]: res.shortened_vi }));
      onNotify(
        `AI (${res.profile_name}) rút gọn #${item.key_id}: ${res.vi_len} ký tự (${res.ratio_pct}%)`,
        res.qa_passed ? "success" : "info"
      );
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setAiBusy((prev) => ({ ...prev, [item.index]: false }));
    }
  };

  const handleSaveRow = async (item: UiOverflowItemDto) => {
    const nextText = (drafts[item.index] ?? item.vietnamese).trim();
    if (!nextText || nextText === item.vietnamese) return;
    setSavingIdx((prev) => ({ ...prev, [item.index]: true }));
    try {
      const res = await api.updateEntry(item.index, nextText);
      const nextUi = res.detail.ui_context;
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((row) =>
                row.index === item.index
                  ? {
                      ...row,
                      vietnamese: nextText,
                      vi_len: nextUi?.vi_len ?? row.vi_len,
                      ratio_pct: nextUi?.ratio_pct ?? row.ratio_pct,
                      overflow_risk: nextUi?.overflow_risk ?? row.overflow_risk,
                    }
                  : row
              ),
            }
          : prev
      );
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[item.index];
        return copy;
      });
      setSavedIndices((prev) => {
        const next = new Set(prev);
        next.add(item.index);
        return next;
      });
      await onApplied(1, res.stats);
      onNotify(`Đã lưu bản rút gọn cho #${item.key_id}`, "success");
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setSavingIdx((prev) => ({ ...prev, [item.index]: false }));
    }
  };

  const handleBulkShorten = async () => {
    const targets = filteredItems
      .filter((it) => !savedIndices.has(it.index) && !drafts[it.index])
      .slice(0, 15);
    if (targets.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    let ok = 0;
    let fail = 0;
    for (const item of targets) {
      setAiBusy((prev) => ({ ...prev, [item.index]: true }));
      try {
        const res = await api.aiShortenUiEntry(item.index);
        setDrafts((prev) => ({ ...prev, [item.index]: res.shortened_vi }));
        ok += 1;
      } catch {
        fail += 1;
      } finally {
        setAiBusy((prev) => ({ ...prev, [item.index]: false }));
      }
    }
    setBulkBusy(false);
    onNotify(
      `AI đã gợi ý rút gọn ${ok}/${targets.length} dòng${fail > 0 ? ` (${fail} lỗi)` : ""} — kiểm tra rồi bấm Áp dụng tất cả.`,
      ok > 0 ? "success" : "error"
    );
  };

  const handleApplyAllDrafts = async () => {
    if (pendingDraftEntries.length === 0) return;
    try {
      const res = await api.applyBatchDrafts(
        pendingDraftEntries,
        "Rút gọn giao diện UI ({count} dòng)"
      );
      const byIdx = new Map(pendingDraftEntries);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((row) => {
                const nextVi = byIdx.get(row.index);
                return nextVi ? { ...row, vietnamese: nextVi } : row;
              }),
            }
          : prev
      );
      setDrafts((prev) => {
        const copy = { ...prev };
        pendingDraftEntries.forEach(([idx]) => delete copy[idx]);
        return copy;
      });
      setSavedIndices((prev) => {
        const next = new Set(prev);
        pendingDraftEntries.forEach(([idx]) => next.add(idx));
        return next;
      });
      await onApplied(res.affected, res.stats);
      onNotify(
        `Đã áp dụng ${res.affected} bản dịch rút gọn UI (Ctrl+Z hoàn tác)`,
        "success"
      );
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)]/80 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setRiskFilter("all")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              riskFilter === "all"
                ? "bg-[var(--bg-active)] text-emerald-300"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            Tất cả ({((data?.total_high ?? 0) + (data?.total_warn ?? 0)).toLocaleString("vi-VN")})
          </button>
          <button
            type="button"
            onClick={() => setRiskFilter("high")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              riskFilter === "high"
                ? "bg-rose-500/20 text-rose-300"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            Tràn cao ({(data?.total_high ?? 0).toLocaleString("vi-VN")})
          </button>
          <button
            type="button"
            onClick={() => setRiskFilter("warn")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              riskFilter === "warn"
                ? "bg-amber-500/20 text-amber-300"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            Cảnh báo ({(data?.total_warn ?? 0).toLocaleString("vi-VN")})
          </button>

          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            className="rounded-lg bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] focus:outline-none"
          >
            {KIND_OPTIONS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc trong kết quả..."
              className="w-48 rounded-lg bg-[var(--bg-input)] py-1 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleBulkShorten()}
            disabled={bulkBusy || scanning || filteredItems.length === 0}
            className="flex items-center gap-1.5 rounded-lg bg-violet-500/18 px-3 py-1.5 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/28 disabled:opacity-40"
          >
            {bulkBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{bulkBusy ? "AI đang rút gọn..." : "AI rút gọn Top 15"}</span>
          </button>

          {pendingDraftEntries.length > 0 && (
            <button
              type="button"
              onClick={() => void handleApplyAllDrafts()}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Áp dụng tất cả ({pendingDraftEntries.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void runScan()}
            disabled={scanning}
            className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`} />
            <span>Quét lại</span>
          </button>
        </div>
      </div>

      {/* Results List */}
      <div className="studio-scroll flex-1 overflow-y-auto px-4 py-3">
        {scanning ? (
          <div className="flex h-56 flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
            <span>Đang quét độ dài nút bấm, tiêu đề &amp; giao diện FM27...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--bg-card)]/70 p-6 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Không phát hiện chuỗi có nguy cơ tràn UI theo bộ lọc này
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Mọi nút bấm và tiêu đề đều nằm trong ngưỡng an toàn của giao diện FM27.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredItems.map((item) => {
              const draftVal = drafts[item.index] ?? item.vietnamese;
              const isDirty = draftVal.trim() !== item.vietnamese;
              const isSaved = savedIndices.has(item.index);
              const isAiLoading = !!aiBusy[item.index];
              const isSaving = !!savingIdx[item.index];

              return (
                <div
                  key={item.index}
                  className={`rounded-xl p-3 transition ${
                    isSaved
                      ? "bg-emerald-500/8 opacity-75"
                      : "bg-[var(--bg-card)]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                        #{item.key_id}
                      </span>
                      <span className="rounded bg-sky-500/16 px-2 py-0.5 text-[11px] font-semibold text-sky-300">
                        {item.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                          item.overflow_risk === "high"
                            ? "bg-rose-500/18 text-rose-300"
                            : "bg-amber-500/18 text-amber-300"
                        }`}
                      >
                        <AlertTriangle className="h-3 w-3" />
                        EN {item.en_len} → VI {item.vi_len} ({item.ratio_pct}%)
                      </span>
                      {item.comment && (
                        <span className="max-w-[260px] truncate text-[11px] text-[var(--text-muted)]">
                          · {item.comment}
                        </span>
                      )}
                      {isSaved && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          ĐÃ LƯU
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleAiShorten(item)}
                        disabled={isAiLoading}
                        className="flex items-center gap-1 rounded-lg bg-violet-500/16 px-2.5 py-1 text-[11px] font-semibold text-violet-300 transition hover:bg-violet-500/26 disabled:opacity-40"
                      >
                        {isAiLoading ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Wand2 className="h-3 w-3" />
                        )}
                        <span>AI rút gọn</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveRow(item)}
                        disabled={!isDirty || isSaving}
                        className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/30 disabled:opacity-35"
                      >
                        {isSaving ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Check className="h-3 w-3" />
                        )}
                        <span>Lưu</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onJumpToIndex(item.index)}
                        title="Mở dòng này trong trình Biên tập"
                        className="flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                      >
                        <ArrowUpRight className="h-3 w-3" />
                        <span>Biên tập</span>
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-2 lg:grid-cols-2">
                    <div className="rounded-lg bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                      <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        Bản gốc EN
                      </div>
                      <TokenText text={item.english} />
                    </div>
                    <div className="flex flex-col rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5">
                      <div className="mb-0.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        <span>Bản dịch VI (chỉnh trực tiếp)</span>
                        <span className="tabular-nums font-mono text-[10px]">
                          {draftVal.replace(/\[%[^\]]*\]|\{[^}]*\}/g, "").trim().length} ký tự
                        </span>
                      </div>
                      <input
                        type="text"
                        value={draftVal}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDrafts((prev) => ({
                            ...prev,
                            [item.index]: val,
                          }));
                          if (savedIndices.has(item.index)) {
                            setSavedIndices((prev) => {
                              const next = new Set(prev);
                              next.delete(item.index);
                              return next;
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && isDirty) {
                            void handleSaveRow(item);
                          }
                        }}
                        className="w-full bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
