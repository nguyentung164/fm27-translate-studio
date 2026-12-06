import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type { ConsistencyGroupDto, WorkspaceStats } from "../lib/types";
import { TokenText } from "./TokenText";

interface ConsistencyModalProps {
  open: boolean;
  asPage?: boolean;
  onClose?: () => void;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onJumpToIndex: (index: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

type SourceFilter = "all" | "glossary" | "repeated_phrase";

function normalizeVi(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

export const ConsistencyModal: React.FC<ConsistencyModalProps> = ({
  open,
  asPage = false,
  onClose,
  onApplied,
  onJumpToIndex,
  onNotify,
}) => {
  const [groups, setGroups] = useState<ConsistencyGroupDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [targetVi, setTargetVi] = useState("");
  const wasOpenRef = useRef(false);

  const runScan = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.scanConsistency(80);
      setGroups(res);
      setSelectedId((prev) => {
        if (prev && res.some((g) => g.id === prev)) return prev;
        return res[0]?.id ?? null;
      });
    } catch (err) {
      onNotify(`Lỗi quét tính nhất quán: ${String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setSearch("");
      setSourceFilter("all");
      void runScan();
    }
  }, [open, runScan]);

  useEffect(() => {
    if (!open || asPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !applying) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, asPage, applying, onClose]);

  const counts = useMemo(() => {
    let glossary = 0;
    let repeated = 0;
    for (const g of groups) {
      if (g.source === "glossary") glossary++;
      else repeated++;
    }
    return { all: groups.length, glossary, repeated };
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = normalizeVi(search.trim());
    return groups.filter((g) => {
      if (sourceFilter === "glossary" && g.source !== "glossary") return false;
      if (sourceFilter === "repeated_phrase" && g.source === "glossary")
        return false;
      if (!q) return true;
      if (normalizeVi(g.english).includes(q)) return true;
      if (normalizeVi(g.recommended_vi).includes(q)) return true;
      return g.variants.some((v) => normalizeVi(v.text).includes(q));
    });
  }, [groups, search, sourceFilter]);

  const selectedGroup = useMemo(() => {
    if (filteredGroups.length === 0) return null;
    return (
      filteredGroups.find((g) => g.id === selectedId) ?? filteredGroups[0]
    );
  }, [filteredGroups, selectedId]);

  useEffect(() => {
    if (!selectedGroup) {
      setTargetVi("");
      return;
    }
    setTargetVi(
      selectedGroup.recommended_vi || selectedGroup.variants[0]?.text || ""
    );
  }, [selectedGroup?.id]);

  const estimatedAffected = useMemo(() => {
    if (!selectedGroup) return 0;
    const trimmed = targetVi.trim();
    if (!trimmed) return 0;
    return selectedGroup.variants
      .filter((v) => v.text !== trimmed)
      .reduce((sum, v) => sum + v.count, 0);
  }, [selectedGroup, targetVi]);

  if (!open) return null;

  const handleUnify = async () => {
    if (!selectedGroup || applying) return;
    const trimmed = targetVi.trim();
    if (!trimmed) return;

    const fromVariants = selectedGroup.variants
      .map((v) => v.text)
      .filter((t) => t !== trimmed);
    if (fromVariants.length === 0) return;

    setApplying(true);
    try {
      const res = await api.unifyConsistencyGroup(
        selectedGroup.english,
        trimmed,
        selectedGroup.source,
        fromVariants
      );
      await onApplied(res.affected, res.stats);
      onNotify(
        `Đã thống nhất ${res.affected.toLocaleString("vi-VN")} dòng sang "${trimmed}" (Ctrl+Z hoàn tác được).`,
        "success"
      );

      // Advance smoothly to the next group in list
      const currentFilteredIdx = filteredGroups.findIndex(
        (g) => g.id === selectedGroup.id
      );
      const remaining = groups.filter((g) => g.id !== selectedGroup.id);
      setGroups(remaining);
      const nextCandidate =
        filteredGroups[currentFilteredIdx + 1] ??
        filteredGroups[currentFilteredIdx - 1] ??
        remaining[0] ??
        null;
      setSelectedId(nextCandidate?.id ?? null);
    } catch (err) {
      onNotify(`Không thể thống nhất nhóm: ${String(err)}`, "error");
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
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/16 text-amber-300">
                <Layers className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Kiểm tra tính nhất quán thuật ngữ &amp; câu lặp
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Phát hiện các cụm tiếng Anh giống hệt nhau nhưng đang bị dịch thành nhiều phiên bản khác nhau
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void runScan()}
                disabled={loading || applying}
                className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span>Quét lại</span>
              </button>
              <button
                onClick={onClose}
                disabled={applying}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Search & Source Filter Bar (Compact) */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)]/35 px-4 py-2">
          <div className="relative flex min-w-[220px] flex-1 items-center">
            <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Lọc theo cụm tiếng Anh hoặc biến thể tiếng Việt..."
              className="h-8 w-full rounded-xl bg-[var(--bg-input)] pl-8 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.3)] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setSourceFilter("all")}
              className={`rounded-xl px-3 py-1 font-medium transition ${
                sourceFilter === "all"
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Tất cả ({counts.all})
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter("glossary")}
              className={`rounded-xl px-3 py-1 font-medium transition ${
                sourceFilter === "glossary"
                  ? "bg-amber-500/18 text-amber-300"
                  : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Lệch Từ điển FM ({counts.glossary})
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter("repeated_phrase")}
              className={`rounded-xl px-3 py-1 font-medium transition ${
                sourceFilter === "repeated_phrase"
                  ? "bg-sky-500/18 text-sky-300"
                  : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Dịch khác nhau ({counts.repeated})
            </button>
            {asPage && (
              <button
                type="button"
                onClick={() => void runScan()}
                disabled={loading || applying}
                className="ml-1 flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-1 font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
                <span>Quét lại</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Split Body */}
        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
            <span>Đang quét toàn bộ dự án để tìm cụm từ dịch chưa đồng nhất...</span>
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/14 text-emerald-300">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Tuyệt vời! Bản dịch đang rất nhất quán
            </div>
            <p className="max-w-md text-xs text-[var(--text-muted)]">
              Không phát hiện cụm từ lặp hoặc thuật ngữ Từ điển FM nào bị dịch lệch nhau.
            </p>
          </div>
        ) : (
          <div
            className={`grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-hidden p-3 ${
              asPage
                ? "md:grid-cols-[340px_1fr] xl:grid-cols-[380px_1fr]"
                : "md:grid-cols-[310px_1fr]"
            }`}
          >
            {/* Left List */}
            <div className="studio-scroll flex min-h-0 flex-col gap-1.5 overflow-y-auto rounded-2xl bg-[var(--bg-card)]/55 p-2">
              {filteredGroups.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                  Không có nhóm nào khớp bộ lọc hiện tại.
                </div>
              ) : (
                filteredGroups.map((g) => {
                  const isActive = selectedGroup?.id === g.id;
                  const isGlossary = g.source === "glossary";
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setSelectedId(g.id)}
                      className={`w-full rounded-xl p-2.5 text-left transition ${
                        isActive
                          ? "bg-emerald-500/14 shadow-[0_0_0_2px_rgba(16,185,129,0.3)]"
                          : "bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)]"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold ${
                            isGlossary
                              ? "bg-amber-500/16 text-amber-300"
                              : "bg-sky-500/16 text-sky-300"
                          }`}
                        >
                          {isGlossary ? (
                            <BookOpen className="h-2.5 w-2.5" />
                          ) : (
                            <Layers className="h-2.5 w-2.5" />
                          )}
                          <span>{isGlossary ? "Từ điển FM" : "Dịch lệch"}</span>
                        </span>
                        <span className="tabular-nums text-[10px] text-[var(--text-muted)]">
                          {g.variants.length} kiểu · {g.total_entries} dòng
                        </span>
                      </div>
                      <div className="line-clamp-2 text-xs font-semibold text-[var(--text-primary)]">
                        {g.english}
                      </div>
                      {g.recommended_vi && (
                        <div className="mt-1 truncate text-[11px] text-emerald-300/90">
                          → {g.recommended_vi}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Right Detail Inspector */}
            {selectedGroup ? (
              <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl bg-[var(--bg-card)]/65">
                {/* Selected Group Summary */}
                <div className="space-y-2 bg-[var(--bg-card)] px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10.5px] font-semibold ${
                        selectedGroup.source === "glossary"
                          ? "bg-amber-500/16 text-amber-300"
                          : "bg-sky-500/16 text-sky-300"
                      }`}
                    >
                      {selectedGroup.source === "glossary"
                        ? "Lệch chuẩn Từ điển FM"
                        : "Cùng chuỗi EN nhưng dịch nhiều kiểu"}
                    </span>
                    <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
                      {selectedGroup.total_entries.toLocaleString("vi-VN")} dòng ·{" "}
                      {selectedGroup.variants.length} biến thể
                    </span>
                  </div>

                  <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
                    <span className="mr-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      EN
                    </span>
                    <TokenText text={selectedGroup.english} compact />
                  </div>

                  {selectedGroup.recommended_vi && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Sparkles className="h-3 w-3" />
                        <span className="font-semibold">Đề xuất chuẩn:</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setTargetVi(selectedGroup.recommended_vi)}
                        className="rounded-lg bg-emerald-500/14 px-2 py-0.5 font-semibold text-emerald-300 transition hover:bg-emerald-500/24"
                      >
                        {selectedGroup.recommended_vi}
                      </button>
                    </div>
                  )}
                </div>

                {/* Variants Breakdown */}
                <div className="studio-scroll flex-1 space-y-2 overflow-y-auto p-4">
                  <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                    Nhấp vào 1 biến thể bên dưới để chọn làm bản chuẩn, hoặc bấm mã #key để nhảy tới dòng đó
                  </div>

                  {selectedGroup.variants.map((v, idx) => {
                    const pct = Math.max(
                      1,
                      Math.round(
                        (v.count / Math.max(1, selectedGroup.total_entries)) * 100
                      )
                    );
                    const isWinner = targetVi.trim() === v.text;
                    const isRecommended =
                      Boolean(selectedGroup.recommended_vi) &&
                      v.text === selectedGroup.recommended_vi;

                    return (
                      <div
                        key={`${selectedGroup.id}-${idx}`}
                        onClick={() => setTargetVi(v.text)}
                        className={`cursor-pointer rounded-2xl p-3 transition ${
                          isWinner
                            ? "bg-emerald-500/14 shadow-[0_0_0_2px_rgba(16,185,129,0.34)]"
                            : "bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)]"
                        }`}
                      >
                        <div className="mb-1.5 flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-2">
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition ${
                                isWinner
                                  ? "bg-emerald-500 text-slate-950"
                                  : "bg-[var(--bg-elevated)] text-transparent"
                              }`}
                            >
                              <Check className="h-3 w-3 stroke-[3]" />
                            </span>
                            <div className="min-w-0 text-xs font-medium leading-relaxed text-[var(--text-primary)]">
                              <TokenText text={v.text} compact />
                              {isRecommended && (
                                <span className="ml-2 inline-flex items-center rounded-md bg-amber-500/18 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                  Chuẩn gợi ý
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0 tabular-nums text-right text-[11px] font-semibold text-[var(--text-secondary)]">
                            {v.count.toLocaleString("vi-VN")} dòng ({pct}%)
                          </div>
                        </div>

                        {/* Percentage Bar */}
                        <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isWinner
                                ? "bg-emerald-400"
                                : isRecommended
                                ? "bg-amber-400"
                                : "bg-sky-400/75"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        {/* Sample Key Pills */}
                        {v.sample_key_ids.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="mr-1 text-[10px] text-[var(--text-muted)]">
                              Mẫu:
                            </span>
                            {v.sample_key_ids.map((keyId, samplePos) => {
                              const sampleIndex = v.sample_indices[samplePos];
                              return (
                                <button
                                  key={`${keyId}-${samplePos}`}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (typeof sampleIndex === "number") {
                                      onJumpToIndex(sampleIndex);
                                      if (!asPage) onClose?.();
                                    }
                                  }}
                                  title="Nhấp để mở dòng này trong Workbench"
                                  className="inline-flex items-center gap-0.5 rounded-md bg-[var(--bg-input)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] transition hover:bg-sky-500/18 hover:text-sky-300"
                                >
                                  <span>#{keyId}</span>
                                  <ArrowUpRight className="h-2.5 w-2.5" />
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Winning Target Editor & Unify CTA */}
                <div className="space-y-2.5 bg-[var(--bg-card)] px-4 py-3.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--text-secondary)]">
                      Bản dịch thống nhất sẽ áp dụng (có thể tùy chỉnh tự do)
                    </span>
                    <span className="tabular-nums text-[var(--text-muted)]">
                      Sẽ cập nhật{" "}
                      <strong className="text-emerald-300">
                        {estimatedAffected.toLocaleString("vi-VN")}
                      </strong>{" "}
                      dòng lệch
                    </span>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={targetVi}
                      onChange={(e) => setTargetVi(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && estimatedAffected > 0) {
                          void handleUnify();
                        }
                      }}
                      placeholder="Nhập bản tiếng Việt chuẩn để đồng bộ toàn bộ nhóm..."
                      className="h-9 flex-1 rounded-xl bg-[var(--bg-input)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:shadow-[0_0_0_2px_rgba(16,185,129,0.35)] focus:outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => void handleUnify()}
                      disabled={
                        applying ||
                        !targetVi.trim() ||
                        estimatedAffected === 0
                      }
                      className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-slate-950 shadow-[0_0_18px_rgba(16,185,129,0.28)] transition hover:bg-emerald-400 disabled:opacity-40"
                    >
                      {applying ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      <span>Thống nhất sang bản này</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-center rounded-2xl bg-[var(--bg-card)]/40 text-xs text-[var(--text-muted)]">
                Chọn một nhóm bên trái để xem chi tiết các biến thể.
              </div>
            )}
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
        if (!applying) onClose?.();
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
