import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Languages,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { api } from "../lib/api";
import type { DeepQaItemDto, DeepQaScanDto, WorkspaceStats } from "../lib/types";
import { TokenText } from "./TokenText";

interface DeepQaPanelProps {
  open: boolean;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onJumpToIndex: (index: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

type DeepQaCategory = "all" | "format_tags" | "mixed_en" | "glossary";

export const DeepQaPanel: React.FC<DeepQaPanelProps> = ({
  open,
  onApplied,
  onJumpToIndex,
  onNotify,
}) => {
  const [category, setCategory] = useState<DeepQaCategory>("all");
  const [search, setSearch] = useState("");
  const [scanning, setScanning] = useState(false);
  const [data, setData] = useState<DeepQaScanDto | null>(null);

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [aiBusy, setAiBusy] = useState<Record<string, boolean>>({});
  const [savingKey, setSavingKey] = useState<Record<string, boolean>>({});
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());

  const runScan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await api.scanDeepQa(category, 250);
      setData(res);
      setDrafts({});
      setSavedKeys(new Set());
    } catch (err) {
      onNotify(`Quét QA sâu thất bại: ${String(err)}`, "error");
    } finally {
      setScanning(false);
    }
  }, [category, onNotify]);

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
        it.detail.toLowerCase().includes(q)
    );
  }, [data, search]);

  if (!open) return null;

  const rowKey = (it: DeepQaItemDto) => `${it.category}:${it.index}`;

  const handleSaveRow = async (item: DeepQaItemDto) => {
    const k = rowKey(item);
    const nextText = (drafts[k] ?? item.vietnamese).trim();
    if (!nextText || nextText === item.vietnamese) return;
    setSavingKey((prev) => ({ ...prev, [k]: true }));
    try {
      const res = await api.updateEntry(item.index, nextText);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((row) =>
                row.index === item.index ? { ...row, vietnamese: nextText } : row
              ),
            }
          : prev
      );
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[k];
        return copy;
      });
      setSavedKeys((prev) => {
        const next = new Set(prev);
        next.add(k);
        return next;
      });
      await onApplied(1, res.stats);
      onNotify(`Đã cập nhật bản dịch cho #${item.key_id}`, "success");
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setSavingKey((prev) => ({ ...prev, [k]: false }));
    }
  };

  const handleAiRetranslate = async (item: DeepQaItemDto) => {
    const k = rowKey(item);
    setAiBusy((prev) => ({ ...prev, [k]: true }));
    try {
      const res = await api.aiTranslateEntry(item.index);
      setDrafts((prev) => ({ ...prev, [k]: res.translated }));
      onNotify(
        `AI (${res.profile_name}) đã dịch lại #${item.key_id} — kiểm tra rồi bấm Lưu.`,
        "success"
      );
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setAiBusy((prev) => ({ ...prev, [k]: false }));
    }
  };

  const totalAll =
    (data?.total_format_tags ?? 0) +
    (data?.total_mixed_en ?? 0) +
    (data?.total_glossary ?? 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Category & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)]/80 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategory("all")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              category === "all"
                ? "bg-[var(--bg-active)] text-emerald-300"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            Tất cả ({totalAll.toLocaleString("vi-VN")})
          </button>
          <button
            type="button"
            onClick={() => setCategory("format_tags")}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              category === "format_tags"
                ? "bg-rose-500/20 text-rose-300"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Thẻ &lt;b&gt;/&lt;color&gt; &amp; \n ({(data?.total_format_tags ?? 0).toLocaleString("vi-VN")})</span>
          </button>
          <button
            type="button"
            onClick={() => setCategory("mixed_en")}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              category === "mixed_en"
                ? "bg-amber-500/20 text-amber-300"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <Languages className="h-3.5 w-3.5" />
            <span>Sót tiếng Anh ({(data?.total_mixed_en ?? 0).toLocaleString("vi-VN")})</span>
          </button>
          <button
            type="button"
            onClick={() => setCategory("glossary")}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              category === "glossary"
                ? "bg-sky-500/20 text-sky-300"
                : "bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Vi phạm Từ điển ({(data?.total_glossary ?? 0).toLocaleString("vi-VN")})</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm trong kết quả QA..."
              className="w-52 rounded-lg bg-[var(--bg-input)] py-1 pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
          </div>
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
            <span>Đang quét thẻ định dạng, sót tiếng Anh &amp; đối chiếu Từ điển FM...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-2xl bg-[var(--bg-card)]/70 p-6 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-400" />
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Không phát hiện vấn đề nào trong nhóm QA này
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Bản dịch sạch thẻ định dạng, không sót cụm tiếng Anh và nhất quán với Từ điển FM.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredItems.map((item) => {
              const k = rowKey(item);
              const draftVal = drafts[k] ?? item.vietnamese;
              const isDirty = draftVal.trim() !== item.vietnamese;
              const isSaved = savedKeys.has(k);
              const isAiLoading = !!aiBusy[k];
              const isSaving = !!savingKey[k];

              const catBadge =
                item.category === "format_tags"
                  ? { label: "Thẻ <b>/<color> / \\n", cls: "bg-rose-500/18 text-rose-300" }
                  : item.category === "mixed_en"
                  ? { label: "Sót tiếng Anh", cls: "bg-amber-500/18 text-amber-300" }
                  : { label: "Từ điển FM", cls: "bg-sky-500/18 text-sky-300" };

              return (
                <div
                  key={k}
                  className={`rounded-xl p-3 transition ${
                    isSaved ? "bg-emerald-500/8 opacity-75" : "bg-[var(--bg-card)]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                        #{item.key_id}
                      </span>
                      <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${catBadge.cls}`}>
                        {catBadge.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                        <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
                        <span>{item.detail}</span>
                      </span>
                      {isSaved && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          ĐÃ LƯU
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleAiRetranslate(item)}
                        disabled={isAiLoading}
                        title="Dùng AI dịch lại câu này theo đúng Từ điển FM"
                        className="flex items-center gap-1 rounded-lg bg-violet-500/16 px-2.5 py-1 text-[11px] font-semibold text-violet-300 transition hover:bg-violet-500/26 disabled:opacity-40"
                      >
                        {isAiLoading ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        <span>Dịch lại AI</span>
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
                        <span>Bản dịch VI (sửa nhanh)</span>
                        {item.expected_hint && item.category === "glossary" && (
                          <span className="font-normal normal-case text-sky-300">
                            Gợi ý: {item.expected_hint}
                          </span>
                        )}
                      </div>
                      <textarea
                        rows={item.vietnamese.includes("\n") || item.vietnamese.length > 90 ? 2 : 1}
                        value={draftVal}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDrafts((prev) => ({ ...prev, [k]: val }));
                          if (savedKeys.has(k)) {
                            setSavedKeys((prev) => {
                              const next = new Set(prev);
                              next.delete(k);
                              return next;
                            });
                          }
                        }}
                        className="w-full resize-none bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none"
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
