import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Regex,
  Search,
  Star,
  X,
  CaseSensitive,
  Loader2,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  EntryRowDto,
  FilterKind,
  SearchScope,
  SortKind,
  TopicKind,
} from "../lib/types";
import { TokenText } from "./TokenText";

const ROW_HEIGHT = 66;
const PAGE_SIZE = 140;

const TOPIC_LABELS: Record<TopicKind, string> = {
  all: "Tất cả chủ đề",
  transfer: "Chuyển nhượng & HĐ",
  media: "Họp báo & Tin tức",
  match: "Trận đấu & Chiến thuật",
  squad: "Cầu thủ & Đào tạo trẻ",
  ui: "Giao diện & Menu",
  club: "CLB & Giải đấu",
  other: "Khác",
};

interface EntryListProps {
  width: number;
  loaded: boolean;
  filter: FilterKind;
  topic: TopicKind;
  search: string;
  searchScope: SearchScope;
  useRegex: boolean;
  caseSensitive: boolean;
  sortBy: SortKind;
  maxEnLen: number;
  selectedIndex: number | null;
  revision: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onClearTopic: () => void;
  onSearchChange: (s: string) => void;
  onSearchScopeChange: (s: SearchScope) => void;
  onToggleRegex: () => void;
  onToggleCase: () => void;
  onSortChange: (s: SortKind) => void;
  onMaxEnLenChange: (n: number) => void;
  onSelectRow: (row: EntryRowDto, positionInList: number) => void;
  onToggleBookmark: (index: number) => void;
  onProvideNavigation: (nav: {
    jumpRelative: (delta: number) => void;
    totalMatched: number;
  }) => void;
}

const SCOPE_PLACEHOLDERS: Record<SearchScope, string> = {
  all: "Tìm tiếng Việt, tiếng Anh, #KeyID hoặc ngữ cảnh... (Ctrl+K)",
  vi: "Tìm trong bản dịch Tiếng Việt... (Ctrl+K)",
  en: "Tìm trong bản gốc Tiếng Anh... (Ctrl+K)",
  key: "Nhập số Key ID cần tìm (VD: 227312)... (Ctrl+K)",
  comment: "Đang lọc chuỗi có Ngữ cảnh FM27 — nhập để tìm sâu hơn...",
};

export const EntryList: React.FC<EntryListProps> = ({
  width,
  loaded,
  filter,
  topic,
  search,
  searchScope,
  useRegex,
  caseSensitive,
  sortBy,
  maxEnLen,
  selectedIndex,
  revision,
  searchInputRef,
  onClearTopic,
  onSearchChange,
  onSearchScopeChange,
  onToggleRegex,
  onToggleCase,
  onSortChange,
  onMaxEnLenChange,
  onSelectRow,
  onToggleBookmark,
  onProvideNavigation,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(640);
  const [totalMatched, setTotalMatched] = useState(0);
  const [windowOffset, setWindowOffset] = useState(0);
  const [rows, setRows] = useState<EntryRowDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [queryErr, setQueryErr] = useState<string | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState(search);

  const reqSeqRef = useRef(0);
  const selectedPosRef = useRef<number>(-1);
  const queryKey = `${filter}|${topic}|${debouncedSearch}|${searchScope}|${useRegex ? 1 : 0}|${caseSensitive ? 1 : 0}|${sortBy}|${maxEnLen}`;
  const prevQueryKeyRef = useRef(queryKey);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 95);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        setViewportH(Math.max(240, e.contentRect.height));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const queryChanged = prevQueryKeyRef.current !== queryKey;
  const effectiveScrollTop = queryChanged ? 0 : scrollTop;
  const startRow = Math.max(0, Math.floor(effectiveScrollTop / ROW_HEIGHT) - 25);
  const pageBucket = Math.floor(startRow / 40) * 40;

  const fetchSlice = useCallback(
    async (offset: number) => {
      if (!loaded) return;
      const mySeq = ++reqSeqRef.current;
      setLoading(true);
      setQueryErr(null);
      try {
        const res = await api.queryEntries({
          filter,
          search: debouncedSearch,
          search_in: searchScope,
          topic,
          use_regex: useRegex,
          case_sensitive: caseSensitive,
          sort_by: sortBy,
          max_en_len: maxEnLen,
          offset,
          limit: PAGE_SIZE,
        });
        if (mySeq !== reqSeqRef.current) return;
        setTotalMatched(res.total_matched);
        setWindowOffset(offset);
        setRows(res.rows);
      } catch (err) {
        if (mySeq !== reqSeqRef.current) return;
        setRows([]);
        setTotalMatched(0);
        setQueryErr(String(err));
      } finally {
        if (mySeq === reqSeqRef.current) setLoading(false);
      }
    },
    [loaded, filter, topic, debouncedSearch, searchScope, useRegex, caseSensitive, sortBy, maxEnLen]
  );

  useEffect(() => {
    const isNewQuery = prevQueryKeyRef.current !== queryKey;
    if (isNewQuery) {
      prevQueryKeyRef.current = queryKey;
      selectedPosRef.current = -1;
      if (scrollRef.current) {
        scrollRef.current.scrollTop = 0;
      }
      setScrollTop(0);
    }
    fetchSlice(isNewQuery ? 0 : pageBucket);
  }, [fetchSlice, pageBucket, revision, queryKey]);

  useEffect(() => {
    const pos = rows.findIndex((r) => r.index === selectedIndex);
    if (pos !== -1) {
      selectedPosRef.current = windowOffset + pos;
    }
  }, [rows, windowOffset, selectedIndex]);

  const jumpRelative = useCallback(
    async (delta: number) => {
      if (!loaded || totalMatched === 0) return;
      const cur = selectedPosRef.current;
      let targetPos = cur === -1 ? 0 : cur + delta;
      targetPos = Math.max(0, Math.min(totalMatched - 1, targetPos));

      const localIdx = targetPos - windowOffset;
      if (localIdx >= 0 && localIdx < rows.length) {
        const row = rows[localIdx];
        selectedPosRef.current = targetPos;
        onSelectRow(row, targetPos);
      } else {
        const newOffset = Math.max(0, targetPos - 20);
        try {
          const res = await api.queryEntries({
            filter,
            search: debouncedSearch,
            search_in: searchScope,
            topic,
            use_regex: useRegex,
            case_sensitive: caseSensitive,
            sort_by: sortBy,
            max_en_len: maxEnLen,
            offset: newOffset,
            limit: PAGE_SIZE,
          });
          setTotalMatched(res.total_matched);
          setWindowOffset(newOffset);
          setRows(res.rows);
          const targetRow = res.rows[targetPos - newOffset];
          if (targetRow) {
            selectedPosRef.current = targetPos;
            onSelectRow(targetRow, targetPos);
          }
        } catch {
          // ignore
        }
      }

      const el = scrollRef.current;
      if (el) {
        const itemTop = targetPos * ROW_HEIGHT;
        const itemBottom = itemTop + ROW_HEIGHT;
        if (itemTop < el.scrollTop + 16) {
          el.scrollTop = Math.max(0, itemTop - ROW_HEIGHT);
        } else if (itemBottom > el.scrollTop + viewportH - 16) {
          el.scrollTop = itemBottom - viewportH + ROW_HEIGHT;
        }
      }
    },
    [
      loaded,
      totalMatched,
      windowOffset,
      rows,
      filter,
      topic,
      debouncedSearch,
      searchScope,
      useRegex,
      caseSensitive,
      sortBy,
      maxEnLen,
      viewportH,
      onSelectRow,
    ]
  );

  useEffect(() => {
    onProvideNavigation({ jumpRelative, totalMatched });
  }, [jumpRelative, totalMatched, onProvideNavigation]);

  const scopes: { id: SearchScope; label: string; tip: string }[] = [
    { id: "all", label: "Tất cả", tip: "Tìm trên toàn bộ trường" },
    { id: "vi", label: "Tiếng Việt", tip: "Lọc & tìm trong bản dịch Tiếng Việt" },
    { id: "en", label: "Tiếng Anh", tip: "Lọc chuỗi có bản gốc EN & tìm theo Tiếng Anh" },
    { id: "key", label: "Key ID", tip: "Tìm chính xác theo mã số Key ID" },
    { id: "comment", label: "Ngữ cảnh", tip: "Lọc chuỗi có ghi chú ngữ cảnh [COMMENT] & tìm theo ngữ cảnh" },
  ];

  const handleScopeClick = (sc: SearchScope) => {
    onSearchScopeChange(sc);
    if (sc === "key") {
      searchInputRef.current?.focus();
    }
  };

  const totalHeight = totalMatched * ROW_HEIGHT;

  return (
    <section
      style={{ width: `${width}px` }}
      className="flex shrink-0 flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)]"
    >
      {/* Unified Search, Scope & Sort Header */}
      <div className="shrink-0 space-y-2 bg-[var(--bg-surface)] p-2.5 shadow-[inset_0_-1px_0_0_var(--hairline)]">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            ref={searchInputRef}
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={SCOPE_PLACEHOLDERS[searchScope]}
            className="h-8.5 w-full rounded-xl bg-[var(--bg-input)] pl-8.5 pr-20 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-shadow focus:shadow-[0_0_0_2px_rgba(16,185,129,0.28)] focus:outline-none"
          />
          <div className="absolute right-1.5 flex items-center gap-0.5">
            {search && (
              <button
                onClick={() => onSearchChange("")}
                title="Xóa từ khóa"
                className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              onClick={onToggleCase}
              title="Phân biệt chữ HOA / thường"
              className={`flex h-6 w-6 items-center justify-center rounded-lg text-xs transition ${
                caseSensitive
                  ? "bg-[var(--bg-active)] text-emerald-400"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <CaseSensitive className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={onToggleRegex}
              title="Tìm bằng biểu thức chính quy (Regex)"
              className={`flex h-6 w-6 items-center justify-center rounded-lg text-xs transition ${
                useRegex
                  ? "bg-[var(--bg-active)] text-emerald-400"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Regex className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-0.5">
            {scopes.map((sc) => (
              <button
                key={sc.id}
                title={sc.tip}
                onClick={() => handleScopeClick(sc.id)}
                className={`rounded-lg px-2 py-0.5 text-[11px] font-medium transition ${
                  searchScope === sc.id
                    ? "bg-[var(--bg-active)] font-semibold text-emerald-400"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]"
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            {topic !== "all" && (
              <button
                onClick={onClearTopic}
                title="Bỏ lọc chủ đề Game"
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-active)] px-2 py-0.5 text-[10.5px] font-semibold text-emerald-400 transition hover:bg-emerald-500/22"
              >
                <span>Chủ đề: {TOPIC_LABELS[topic]}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            {loading && <Loader2 className="h-3 w-3 animate-spin text-emerald-400" />}
            <span className="tabular-nums font-medium">
              {totalMatched.toLocaleString("vi-VN")} kết quả
            </span>
          </div>
        </div>

        {/* Cohesive Sort Pill & Segmented Length Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-input)] px-2 py-1 text-[var(--text-secondary)]">
            <ArrowUpDown className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
            <select
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as SortKind)}
              title="Sắp xếp danh sách chuỗi"
              className="cursor-pointer bg-transparent text-[11px] font-medium text-[var(--text-secondary)] focus:outline-none"
            >
              <option value="default">Thứ tự file</option>
              <option value="en_len_asc">Ngắn → Dài (ưu tiên UI)</option>
              <option value="en_len_desc">Dài → Ngắn</option>
              <option value="ratio_desc">VI dài hơn EN nhiều nhất</option>
              <option value="key_asc">Key ID tăng dần</option>
              <option value="key_desc">Key ID giảm dần</option>
            </select>
          </div>

          <div className="inline-flex items-center gap-0.5 rounded-lg bg-[var(--bg-input)] p-0.5">
            {[
              { val: 0, label: "Mọi dài" },
              { val: 25, label: "≤25" },
              { val: 50, label: "≤50" },
              { val: 100, label: "≤100" },
            ].map((opt) => {
              const active = maxEnLen === opt.val;
              return (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => onMaxEnLenChange(opt.val)}
                  title={
                    opt.val === 0
                      ? "Hiển thị mọi độ dài chuỗi"
                      : `Chỉ hiện chuỗi gốc EN ≤ ${opt.val} ký tự`
                  }
                  className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums transition ${
                    active
                      ? opt.val === 0
                        ? "bg-[var(--bg-elevated)] font-semibold text-[var(--text-primary)]"
                        : "bg-[var(--bg-active)] font-semibold text-emerald-400"
                      : "text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {queryErr && (
          <div className="rounded-lg bg-rose-500/12 px-2.5 py-1.5 text-[11px] text-rose-300">
            {queryErr}
          </div>
        )}
      </div>

      {/* Virtualized Rows Container */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        className="studio-scroll relative flex-1 overflow-y-auto px-2 py-1.5"
      >
        {totalMatched === 0 && !loading ? (
          <div className="flex h-full flex-col items-center justify-center p-8 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-card)] text-[var(--text-muted)]">
              <Search className="h-5 w-5" />
            </div>
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Không tìm thấy chuỗi phù hợp
            </div>
            <div className="mt-1 text-xs text-[var(--text-muted)]">
              Thử đổi bộ lọc bên trái, chọn phạm vi Tất cả hoặc xóa bớt từ khóa.
            </div>
          </div>
        ) : (
          <div style={{ height: `${totalHeight}px`, position: "relative" }}>
            <div
              style={{
                position: "absolute",
                top: `${windowOffset * ROW_HEIGHT}px`,
                left: 0,
                right: 0,
              }}
            >
              {rows.map((row, i) => {
                const selected = row.index === selectedIndex;
                const absPos = windowOffset + i;
                return (
                  <div
                    key={row.index}
                    style={{ height: `${ROW_HEIGHT}px`, padding: "1.5px 0" }}
                  >
                    <div
                      onClick={() => onSelectRow(row, absPos)}
                      className={`group relative flex h-full cursor-pointer flex-col justify-center rounded-xl px-2.5 transition-colors ${
                        selected
                          ? "bg-[var(--bg-active)]"
                          : "hover:bg-[var(--bg-hover)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`tabular-nums shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${
                              selected
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-slate-500/12 text-[var(--text-muted)]"
                            }`}
                          >
                            #{row.key_id}
                          </span>
                          {row.modified && (
                            <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-emerald-300">
                              ĐÃ SỬA
                            </span>
                          )}
                          {row.broken_token && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-rose-300">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              LỖI BIẾN
                            </span>
                          )}
                          {!row.broken_token && row.untranslated && (
                            <span className="shrink-0 rounded bg-amber-500/18 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-300">
                              CHƯA DỊCH
                            </span>
                          )}
                          {row.comment && (
                            <span className="truncate text-[11px] text-sky-400/80">
                              · {row.comment}
                            </span>
                          )}
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleBookmark(row.index);
                          }}
                          title={row.bookmarked ? "Bỏ đánh dấu" : "Đánh dấu để xem lại"}
                          className={`shrink-0 rounded p-0.5 transition ${
                            row.bookmarked
                              ? "text-yellow-400 opacity-100"
                              : "text-[var(--text-muted)] opacity-0 group-hover:opacity-70 hover:!opacity-100 hover:text-yellow-300"
                          }`}
                        >
                          <Star
                            className="h-3 w-3"
                            fill={row.bookmarked ? "currentColor" : "none"}
                          />
                        </button>
                      </div>

                      <div className="mt-0.5 truncate text-[13px] font-medium leading-snug text-[var(--text-primary)]">
                        <TokenText
                          text={row.vietnamese}
                          compact
                          highlight={
                            searchScope === "all" || searchScope === "vi"
                              ? debouncedSearch
                              : ""
                          }
                          highlightCaseSensitive={caseSensitive}
                          highlightRegex={useRegex}
                        />
                      </div>

                      <div className="truncate text-[11px] leading-snug text-[var(--text-muted)]">
                        {row.english ? (
                          <TokenText
                            text={row.english}
                            compact
                            highlight={
                              searchScope === "all" || searchScope === "en"
                                ? debouncedSearch
                                : ""
                            }
                            highlightCaseSensitive={caseSensitive}
                            highlightRegex={useRegex}
                          />
                        ) : (
                          <span className="italic opacity-75">
                            Không có chuỗi gốc EN tương ứng
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
