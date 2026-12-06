import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  GitCompare,
  History,
  Info,
  Loader2,
  Mail,
  Minimize2,
  Newspaper,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Wand2,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type {
  EntryDetailDto,
  GlossaryTerm,
  PolishResultDto,
  TmMatchDto,
} from "../lib/types";
import { TokenText } from "./TokenText";

interface WorkbenchProps {
  detail: EntryDetailDto | null;
  glossary: GlossaryTerm[];
  aiProviderLabel: string;
  zenMode: boolean;
  onToggleZenMode: () => void;
  onCommit: (index: number, newVi: string) => Promise<void>;
  onRevert: (index: number) => Promise<void>;
  onToggleBookmark: (index: number) => Promise<void>;
  onFixLegacyMale: (index: number) => Promise<void>;
  onJumpRelative: (delta: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
  flushRef: React.MutableRefObject<() => Promise<void>>;
  modalOpen?: boolean;
}

const TOKEN_EXTRACT_RE = /\[%[^\]]+\]|\{[a-zA-Z0-9_#-]+\}/g;
const STRIP_TAGS_RE = /\[%[^\]]*\]|\{[^}]*\}/g;

function readableCharLen(text: string): number {
  const cleaned = text.replace(STRIP_TAGS_RE, "").replace(/\s+/g, " ").trim();
  return Array.from(cleaned).length;
}

function getStyleCardTheme(style: string): {
  fallbackLabel: string;
  cardCls: string;
  badgeCls: string;
} {
  if (style === "journalism") {
    return {
      fallbackLabel: "Báo thể thao",
      cardCls: "bg-amber-500/10 hover:bg-amber-500/18",
      badgeCls: "bg-amber-500/20 text-amber-300",
    };
  }
  if (style === "compact_ui") {
    return {
      fallbackLabel: "Gọn nhẹ UI",
      cardCls: "bg-sky-500/10 hover:bg-sky-500/18",
      badgeCls: "bg-sky-500/20 text-sky-300",
    };
  }
  return {
    fallbackLabel: "Sát nghĩa gốc",
    cardCls: "bg-emerald-500/10 hover:bg-emerald-500/18",
    badgeCls: "bg-emerald-500/20 text-emerald-300",
  };
}

export const Workbench: React.FC<WorkbenchProps> = ({
  detail,
  glossary,
  aiProviderLabel,
  zenMode,
  onToggleZenMode,
  onCommit,
  onRevert,
  onToggleBookmark,
  onFixLegacyMale,
  onJumpRelative,
  onNotify,
  flushRef,
  modalOpen = false,
}) => {
  const [draft, setDraft] = useState("");
  const [livePreview, setLivePreview] = useState("");
  const [tmMatches, setTmMatches] = useState<TmMatchDto[]>([]);
  const [loadingTm, setLoadingTm] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [polishResult, setPolishResult] = useState<PolishResultDto | null>(null);
  const [assistTab, setAssistTab] = useState<"glossary" | "tm" | "diff">("glossary");
  const [copiedKey, setCopiedKey] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastLoadedKeyRef = useRef<number | null>(null);
  const lastSyncedViRef = useRef<string>("");
  const draftRef = useRef<string>("");
  draftRef.current = draft;
  const pendingCommitsRef = useRef<string[]>([]);
  const translateReqIdRef = useRef<number>(0);
  const polishReqIdRef = useRef<number>(0);

  const commitDraft = async (index: number, newVi: string) => {
    const tracked = lastLoadedKeyRef.current === index;
    if (tracked) {
      pendingCommitsRef.current.push(newVi);
    }
    try {
      await onCommit(index, newVi);
    } catch (err) {
      if (tracked) {
        const idx = pendingCommitsRef.current.lastIndexOf(newVi);
        if (idx !== -1) pendingCommitsRef.current.splice(idx, 1);
      }
      throw err;
    }
  };

  useEffect(() => {
    if (!detail) {
      setDraft("");
      setLivePreview("");
      setTmMatches([]);
      setPolishResult(null);
      translateReqIdRef.current += 1;
      polishReqIdRef.current += 1;
      setTranslating(false);
      setPolishing(false);
      lastLoadedKeyRef.current = null;
      lastSyncedViRef.current = "";
      pendingCommitsRef.current = [];
      return;
    }
    if (lastLoadedKeyRef.current !== detail.index) {
      const targetIdx = detail.index;
      lastLoadedKeyRef.current = targetIdx;
      lastSyncedViRef.current = detail.vietnamese;
      pendingCommitsRef.current = [];
      translateReqIdRef.current += 1;
      polishReqIdRef.current += 1;
      setTranslating(false);
      setPolishing(false);
      setDraft(detail.vietnamese);
      setLivePreview(detail.preview_vi);
      setPolishResult(null);
      setLoadingTm(true);
      api
        .findTmMatches(targetIdx)
        .then((m) => {
          if (lastLoadedKeyRef.current === targetIdx) {
            setTmMatches(m);
          }
        })
        .catch(() => {
          if (lastLoadedKeyRef.current === targetIdx) {
            setTmMatches([]);
          }
        })
        .finally(() => {
          if (lastLoadedKeyRef.current === targetIdx) {
            setLoadingTm(false);
          }
        });
    } else if (detail.vietnamese !== lastSyncedViRef.current) {
      lastSyncedViRef.current = detail.vietnamese;
      const echoIdx = pendingCommitsRef.current.indexOf(detail.vietnamese);
      if (echoIdx !== -1) {
        pendingCommitsRef.current.splice(echoIdx, 1);
        if (draftRef.current === detail.vietnamese) {
          setLivePreview(detail.preview_vi);
        }
      } else {
        pendingCommitsRef.current = [];
        setDraft(detail.vietnamese);
        setLivePreview(detail.preview_vi);
      }
    }
  }, [detail]);

  useEffect(() => {
    if (!detail) return;
    if (draft === detail.vietnamese) {
      setLivePreview(detail.preview_vi);
      return;
    }
    const t = setTimeout(() => {
      api
        .previewLive(draft)
        .then(setLivePreview)
        .catch(() => {});
    }, 90);
    return () => clearTimeout(t);
  }, [draft, detail]);

  const enTokens = useMemo(() => {
    if (!detail?.english) return [];
    const found = detail.english.match(TOKEN_EXTRACT_RE) ?? [];
    return Array.from(new Set(found));
  }, [detail?.english]);

  const matchedGlossary = useMemo(() => {
    if (!detail?.english) return [];
    const enLow = detail.english.toLowerCase();
    return glossary
      .filter((term) => term.en.length >= 2 && enLow.includes(term.en.toLowerCase()))
      .sort((a, b) => b.en.length - a.en.length)
      .slice(0, 12);
  }, [detail?.english, glossary]);

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setDraft((prev) => prev + snippet);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + snippet + draft.slice(end);
    setDraft(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSaveCurrent = async (jumpNext: boolean) => {
    if (!detail) return;
    if (draft !== detail.vietnamese) {
      await commitDraft(detail.index, draft);
    }
    if (jumpNext) {
      onJumpRelative(1);
    }
  };

  useEffect(() => {
    flushRef.current = async () => {
      if (detail && draft !== detail.vietnamese) {
        await commitDraft(detail.index, draft);
      }
    };
  }, [flushRef, detail, draft, onCommit]);

  const handleAiTranslate = async () => {
    if (!detail || translating) return;
    const targetIdx = detail.index;
    const reqId = ++translateReqIdRef.current;
    setPolishResult(null);
    setTranslating(true);
    try {
      const res = await api.aiTranslateEntry(targetIdx);
      if (lastLoadedKeyRef.current !== targetIdx || translateReqIdRef.current !== reqId) return;
      setDraft(res.translated);
      if (res.rotated_from) {
        onNotify(
          `Đã tự chuyển từ ${res.rotated_from} → ${res.profile_name} (giữ nguyên biến [%...])`,
          "success"
        );
      } else {
        onNotify(`Đã dịch bằng ${res.profile_name} (giữ nguyên thẻ biến [%...])`, "success");
      }
      textareaRef.current?.focus();
    } catch (err) {
      if (lastLoadedKeyRef.current === targetIdx && translateReqIdRef.current === reqId) {
        onNotify(String(err), "error");
      }
    } finally {
      if (translateReqIdRef.current === reqId) {
        setTranslating(false);
      }
    }
  };

  const handleAiPolish = async () => {
    if (!detail || polishing || translating) return;
    const targetIdx = detail.index;
    const reqId = ++polishReqIdRef.current;
    setPolishing(true);
    try {
      if (draft !== detail.vietnamese) {
        await commitDraft(targetIdx, draft);
        if (lastLoadedKeyRef.current !== targetIdx || polishReqIdRef.current !== reqId) return;
      }
      const res = await api.aiPolishEntry(targetIdx);
      if (lastLoadedKeyRef.current !== targetIdx || polishReqIdRef.current !== reqId) return;
      setPolishResult(res);
      if (res.suggestions.length === 0) {
        onNotify("AI không trả về gợi ý chuốt văn nào cho dòng này.", "info");
      }
    } catch (err) {
      if (lastLoadedKeyRef.current === targetIdx && polishReqIdRef.current === reqId) {
        onNotify(String(err), "error");
      }
    } finally {
      if (polishReqIdRef.current === reqId) {
        setPolishing(false);
      }
    }
  };

  const handleAiTranslateRef = useRef(handleAiTranslate);
  handleAiTranslateRef.current = handleAiTranslate;

  useEffect(() => {
    if (modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        handleAiTranslateRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  if (!detail) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center bg-[var(--bg-canvas)] p-10 text-center">
        {zenMode && (
          <button
            onClick={onToggleZenMode}
            className="mb-5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/18 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/28"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>Chế độ Tập trung · Thoát (Ctrl+\)</span>
          </button>
        )}
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/12 text-emerald-400 shadow-[0_0_32px_rgba(16,185,129,0.16)]">
          <Sparkles className="h-7 w-7" />
        </div>
        <h2 className="text-base font-semibold text-[var(--text-primary)]">
          Chọn một chuỗi bên trái để bắt đầu dịch
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
          Dùng phím mũi tên <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono">↑</kbd>{" "}
          <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono">↓</kbd> để duyệt nhanh,
          nhấp vào bất kỳ biến <code className="font-mono text-sky-400">[%...]</code> nào để chèn
          tự động, hoặc bấm <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono">Ctrl+D</kbd>{" "}
          để dịch thông minh.
        </p>
      </main>
    );
  }

  const isDirtyDraft = draft !== detail.vietnamese;
  const charDiff = draft.length - detail.english.length;

  // Live FM27 UI context & overflow metrics
  const baseCtx = detail.ui_context;
  const liveEnLen = readableCharLen(detail.english);
  const liveViLen = readableCharLen(draft);
  const liveRatioPct = liveEnLen > 0 ? Math.round((liveViLen / liveEnLen) * 100) : 0;
  const uiKind =
    baseCtx?.kind ??
    (liveEnLen > 0 && liveEnLen <= 24 && !detail.english.includes(".")
      ? "button"
      : liveEnLen >= 120
      ? "inbox"
      : "general");
  const uiLabel =
    baseCtx?.label ??
    (uiKind === "button"
      ? "Nút bấm / Nhãn UI"
      : uiKind === "headline"
      ? "Tiêu đề Tin tức"
      : uiKind === "inbox"
      ? "Hộp thư Inbox"
      : uiKind === "tactics"
      ? "Chiến thuật / Trận đấu"
      : "Văn bản chung");

  let overflowRisk: "ok" | "warn" | "high" = "ok";
  let overflowWarning: string | null = null;
  if (!isDirtyDraft && baseCtx) {
    overflowRisk =
      baseCtx.overflow_risk === "high"
        ? "high"
        : baseCtx.overflow_risk === "warn"
        ? "warn"
        : "ok";
    overflowWarning = baseCtx.warning;
  } else if (uiKind === "button" && liveEnLen >= 3 && liveEnLen <= 26) {
    if (liveRatioPct >= 175 && liveViLen >= 16) {
      overflowRisk = "high";
      overflowWarning = `Nguy cơ tràn chữ cao trên nút/nhãn UI (${liveViLen} vs ${liveEnLen} ký tự, ${liveRatioPct}%). Nên rút gọn súc tích hơn.`;
    } else if (liveRatioPct >= 145 && liveViLen >= 12) {
      overflowRisk = "warn";
      overflowWarning = `Bản dịch hơi dài cho nút/nhãn UI (${liveViLen} vs ${liveEnLen} ký tự, ${liveRatioPct}%). Cân nhắc viết gọn hơn.`;
    }
  } else if (uiKind === "headline" && liveEnLen >= 10) {
    if (liveRatioPct >= 160 && liveViLen >= 65) {
      overflowRisk = "high";
      overflowWarning = `Tiêu đề quá dài (${liveViLen} vs ${liveEnLen} ký tự, ${liveRatioPct}%), dễ bị cắt chữ trên giao diện tin tức.`;
    } else if (liveRatioPct >= 140 && liveViLen >= 50) {
      overflowRisk = "warn";
      overflowWarning = `Tiêu đề hơi dài (${liveViLen} vs ${liveEnLen} ký tự, ${liveRatioPct}%), nên rút gọn để hiển thị đẹp hơn.`;
    }
  } else if (liveEnLen >= 15 && liveRatioPct >= 165 && liveViLen >= 40) {
    overflowRisk = "warn";
    overflowWarning = `Bản dịch dài hơn nhiều so với bản gốc (${liveViLen} vs ${liveEnLen} ký tự, ${liveRatioPct}%), nên kiểm tra độ gọn trong game.`;
  }

  const displayedEnLen = !isDirtyDraft && baseCtx ? baseCtx.en_len : liveEnLen;
  const displayedViLen = !isDirtyDraft && baseCtx ? baseCtx.vi_len : liveViLen;
  const displayedRatioPct = !isDirtyDraft && baseCtx ? baseCtx.ratio_pct : liveRatioPct;
  const previewText = livePreview || draft || "(Trống)";
  const showPreview = Boolean(detail.english || draft);

  return (
    <main className="studio-scroll flex min-w-0 flex-1 flex-col overflow-y-auto bg-[var(--bg-canvas)]">
      {/* Top Action & Metadata Bar (No-Border) */}
      <div className="sticky top-0 z-10 shrink-0 bg-[var(--bg-surface)]/88 px-5 py-2.5 backdrop-blur-md">
        <div
          className={`flex flex-wrap items-center justify-between gap-2 ${
            zenMode ? "mx-auto w-full max-w-4xl" : "w-full"
          }`}
        >
        <div className="flex flex-wrap items-center gap-2">
          {zenMode && (
            <button
              onClick={onToggleZenMode}
              title="Thoát chế độ Tập trung (Ctrl+\)"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/18 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/28"
            >
              <Minimize2 className="h-3 w-3" />
              <span>Chế độ Tập trung · Thoát (Ctrl+\)</span>
            </button>
          )}

          <button
            onClick={() => {
              navigator.clipboard.writeText(String(detail.key_id));
              setCopiedKey(true);
              setTimeout(() => setCopiedKey(false), 1200);
            }}
            title="Sao chép Key ID"
            className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--text-primary)] transition hover:bg-emerald-500/16"
          >
            <span>KEY-{detail.key_id}</span>
            {copiedKey ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3 text-[var(--text-muted)]" />
            )}
          </button>

          {detail.modified || isDirtyDraft ? (
            <span className="rounded-lg bg-emerald-500/18 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              {isDirtyDraft ? "Đang nhập..." : "Đã chỉnh sửa"}
            </span>
          ) : detail.qa.untranslated ? (
            <span className="rounded-lg bg-amber-500/18 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
              Chưa dịch / Còn tiếng Anh
            </span>
          ) : (
            <span className="rounded-lg bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
              Đã Việt hóa
            </span>
          )}

          {detail.qa.broken_token && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-rose-500/18 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
              <AlertTriangle className="h-3 w-3" />
              Lỗi thẻ biến
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onToggleBookmark(detail.index)}
            title={detail.bookmarked ? "Bỏ đánh dấu" : "Đánh dấu dòng này"}
            className={`flex h-7 items-center gap-1 rounded-lg px-2 text-xs transition ${
              detail.bookmarked
                ? "bg-yellow-500/18 text-yellow-300"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-yellow-300"
            }`}
          >
            <Star
              className="h-3.5 w-3.5"
              fill={detail.bookmarked ? "currentColor" : "none"}
            />
          </button>

          {detail.modified && (
            <button
              onClick={() => onRevert(detail.index)}
              title="Khôi phục về bản gốc khi mới mở file .ltc"
              className="flex h-7 items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-secondary)] transition hover:bg-rose-500/16 hover:text-rose-300"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Hoàn tác gốc</span>
            </button>
          )}

          <div className="ml-1 flex items-center rounded-lg bg-[var(--bg-elevated)] p-0.5">
            <button
              onClick={() => {
                if (isDirtyDraft) commitDraft(detail.index, draft);
                onJumpRelative(-1);
              }}
              title="Dòng trước (Alt+↑)"
              className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => {
                if (isDirtyDraft) commitDraft(detail.index, draft);
                onJumpRelative(1);
              }}
              title="Dòng tiếp theo (Alt+↓)"
              className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        </div>
      </div>

      {/* Main Editor Body */}
      <div
        className={`flex flex-1 flex-col gap-3.5 p-5 ${
          zenMode ? "mx-auto w-full max-w-4xl" : ""
        }`}
      >
        {/* Developer Context Comment Banner */}
        {detail.comment && (
          <div className="animate-fade-slide flex items-start gap-2.5 rounded-2xl bg-sky-500/10 px-4 py-3">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                Ngữ cảnh từ nhà phát triển FM27
              </div>
              <div className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
                {detail.comment}
              </div>
            </div>
          </div>
        )}

        {/* English Source Panel */}
        <div className="tonal-card rounded-2xl p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Bản gốc tiếng Anh
              </span>
              <span className="tabular-nums text-[10.5px] text-[var(--text-muted)]">
                · {detail.english.length} ký tự
              </span>
            </div>
            {detail.english && (
              <div className="flex items-center gap-1">
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setDraft(detail.english)}
                  className="rounded-lg px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  Chép sang ô dịch
                </button>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(detail.english);
                    onNotify("Đã sao chép chuỗi tiếng Anh", "info");
                  }}
                  className="rounded-lg px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  Sao chép
                </button>
              </div>
            )}
          </div>

          <div
            onMouseDown={(e) => {
              if ((e.target as HTMLElement).closest("button")) {
                e.preventDefault();
              }
            }}
            className="min-h-[40px] whitespace-pre-wrap text-[14px] leading-relaxed text-[var(--text-primary)]"
          >
            {detail.english ? (
              <TokenText text={detail.english} onTokenClick={insertAtCursor} />
            ) : (
              <span className="italic text-[var(--text-muted)]">
                (Chuỗi này chỉ có trong file .ltc, không có bản gốc trong example.zip)
              </span>
            )}
          </div>

          {enTokens.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-xl bg-[var(--bg-input)]/70 p-2">
              <span className="px-1 text-[10.5px] font-medium text-[var(--text-muted)]">
                Chèn nhanh:
              </span>
              {enTokens.map((tok) => (
                <button
                  key={tok}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertAtCursor(tok)}
                  className="rounded-md bg-sky-500/14 px-2 py-0.5 font-mono text-[11px] text-sky-300 transition hover:bg-sky-500/26"
                >
                  + {tok}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Vietnamese Translation Editor */}
        <div className="tonal-card rounded-2xl p-4 transition-shadow focus-within:shadow-[0_0_0_2px_rgba(16,185,129,0.22)]">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">
                Bản dịch tiếng Việt
              </span>
              <span className="tabular-nums text-[10.5px] text-[var(--text-muted)]">
                · {draft.length} ký tự
                {detail.english.length > 0 && (
                  <span
                    className={
                      Math.abs(charDiff) > detail.english.length * 0.7 && draft.length > 40
                        ? " text-amber-400"
                        : ""
                    }
                  >
                    {" "}
                    ({charDiff >= 0 ? `+${charDiff}` : charDiff})
                  </span>
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={handleAiTranslate}
                disabled={translating || polishing || (!detail.english && !detail.vietnamese)}
                title={`Dịch tự động bằng ${aiProviderLabel}, tự khóa nguyên vẹn thẻ [%...] (Ctrl+D)`}
                className="flex items-center gap-1.5 rounded-lg bg-violet-500/18 px-2.5 py-1.5 text-[11.5px] font-medium text-violet-200 transition hover:bg-violet-500/28 disabled:opacity-40"
              >
                {translating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{translating ? "Đang dịch..." : "Dịch thông minh"}</span>
              </button>

              <button
                onClick={handleAiPolish}
                disabled={polishing || translating || (!detail.english && !draft.trim())}
                title="AI đề xuất 3 văn phong: Báo thể thao · Gọn nhẹ UI · Sát nghĩa gốc"
                className="flex items-center gap-1.5 rounded-lg bg-amber-500/16 px-2.5 py-1.5 text-[11.5px] font-medium text-amber-200 transition hover:bg-amber-500/26 disabled:opacity-40"
              >
                {polishing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                <span>{polishing ? "Đang chuốt..." : "Chuốt 3 sắc thái"}</span>
              </button>

              <button
                onClick={() => handleSaveCurrent(true)}
                title="Áp dụng thay đổi và chuyển sang dòng tiếp theo (Ctrl+Enter)"
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11.5px] font-semibold text-slate-950 transition hover:bg-emerald-400"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Lưu &amp; Tiếp</span>
              </button>
            </div>
          </div>

          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (detail && draft !== detail.vietnamese) {
                commitDraft(detail.index, draft);
              }
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                handleSaveCurrent(true);
              } else if (e.altKey && e.key === "ArrowDown") {
                e.preventDefault();
                handleSaveCurrent(true);
              } else if (e.altKey && e.key === "ArrowUp") {
                e.preventDefault();
                if (isDirtyDraft) commitDraft(detail.index, draft);
                onJumpRelative(-1);
              }
            }}
            rows={Math.min(8, Math.max(3, Math.ceil(draft.length / 72) + (draft.split("\n").length - 1)))}
            placeholder="Nhập bản dịch tiếng Việt tại đây..."
            className="studio-scroll w-full resize-y rounded-xl bg-[var(--bg-input)] p-3.5 text-[14.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {/* Real-Time QA Feedback Strip */}
          <div className="mt-3 flex flex-col gap-2">
            {detail.qa.broken_token ? (
              <div className="rounded-xl bg-rose-500/12 p-3 text-xs text-rose-200">
                <div className="flex items-center gap-1.5 font-semibold text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Cảnh báo thẻ biến không khớp với bản gốc EN</span>
                </div>
                {detail.qa.syntax_errors.map((err, i) => (
                  <div key={i} className="mt-1 text-[11.5px]">
                    • {err}
                  </div>
                ))}
                {detail.qa.missing_tokens.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-rose-200/80">Thiếu:</span>
                    {detail.qa.missing_tokens.map((tok) => (
                      <button
                        key={tok}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertAtCursor(tok)}
                        className="rounded-md bg-rose-500/24 px-2 py-0.5 font-mono text-[11px] text-rose-100 hover:bg-rose-500/38"
                      >
                        + Chèn {tok}
                      </button>
                    ))}
                  </div>
                )}
                {detail.qa.extra_tokens.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-rose-200/80">Thừa / Sai tên:</span>
                    {detail.qa.extra_tokens.map((tok) => (
                      <code
                        key={tok}
                        className="rounded-md bg-rose-500/22 px-1.5 py-0.5 font-mono text-[11px]"
                      >
                        {tok}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            ) : detail.qa.legacy_male_tag ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-orange-500/12 px-3.5 py-2.5 text-xs text-orange-200">
                <div className="flex items-center gap-2">
                  <Wand2 className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                  <span>
                    Bản dịch đang dùng biến FM24 cũ{" "}
                    <code className="font-mono text-orange-300">[%male#]</code> trong khi FM27
                    dùng <code className="font-mono text-sky-300">[%person#]</code>.
                  </span>
                </div>
                <button
                  onClick={() => onFixLegacyMale(detail.index)}
                  className="shrink-0 rounded-lg bg-orange-500/24 px-2.5 py-1 text-[11px] font-semibold text-orange-200 transition hover:bg-orange-500/36"
                >
                  Chuẩn hóa ngay
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5 text-emerald-400/90">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {detail.qa.has_tokens
                      ? "Thẻ biến [%...] khớp hoàn toàn."
                      : "Văn bản sạch, sẵn sàng đóng gói."}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1">
                  <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                    Ctrl+↵
                  </kbd>
                  <span>lưu &amp; dòng kế</span>
                </span>
              </div>
            )}
          </div>
        </div>

        {/* AI Polish 3-Style Suggestions Panel */}
        {polishResult && polishResult.suggestions.length > 0 && (
          <div className="animate-fade-slide tonal-card rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>AI Chuốt 3 sắc thái</span>
                </span>
                {polishResult.profile_name && (
                  <span className="rounded-md bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                    {polishResult.profile_name}
                  </span>
                )}
              </div>
              <button
                onClick={() => setPolishResult(null)}
                title="Đóng bảng gợi ý"
                className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {polishResult.suggestions.map((s, idx) => {
                const theme = getStyleCardTheme(s.style);
                const cardLabel = s.label || theme.fallbackLabel;
                return (
                  <button
                    key={`${s.style}_${idx}`}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setDraft(s.text);
                      onNotify(`Đã áp dụng sắc thái "${cardLabel}"`, "success");
                      textareaRef.current?.focus();
                    }}
                    className={`flex flex-col justify-between gap-2 rounded-xl p-3 text-left transition ${theme.cardCls}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold ${theme.badgeCls}`}
                        >
                          {cardLabel}
                        </span>
                        <span className="tabular-nums text-[10px] text-[var(--text-muted)]">
                          {readableCharLen(s.text)} ký tự
                        </span>
                      </div>
                      <div className="whitespace-pre-wrap text-[12.5px] font-medium leading-relaxed text-[var(--text-primary)]">
                        <TokenText text={s.text} compact />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-[10.5px]">
                      <span
                        title={s.note}
                        className="truncate text-[var(--text-muted)]"
                      >
                        {s.note || "Nhấp để chèn vào ô dịch"}
                      </span>
                      <span className="shrink-0 font-semibold text-emerald-300">
                        Áp dụng →
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Enhanced Live In-Game FM27 Preview & Overflow Meter */}
        {showPreview && (
          <div className="fm-pitch-card rounded-2xl p-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">
                  <Eye className="h-3.5 w-3.5" />
                  <span>Xem trước hiển thị thực tế trong game FM27</span>
                </span>
                <span className="rounded-md bg-sky-500/18 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                  {uiLabel}
                </span>
              </div>

              {displayedEnLen > 0 && (
                <div className="flex items-center gap-2 tabular-nums text-[10.5px]">
                  <span className="text-[var(--text-muted)]">
                    VI / EN: {displayedViLen}/{displayedEnLen} ký tự
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 font-bold ${
                      overflowRisk === "high"
                        ? "bg-rose-500/22 text-rose-300"
                        : overflowRisk === "warn"
                        ? "bg-amber-500/22 text-amber-300"
                        : "bg-emerald-500/18 text-emerald-300"
                    }`}
                  >
                    {displayedRatioPct}%
                  </span>
                </div>
              )}
            </div>

            {uiKind === "button" ? (
              <div className="flex items-center justify-center rounded-xl bg-black/28 px-4 py-4">
                <div
                  className={`inline-flex max-w-full items-center justify-center rounded-lg bg-[#1c273b] px-4 py-2 text-center text-[13px] font-semibold tracking-wide text-[#f3ede0] shadow-[0_6px_18px_rgba(0,0,0,0.42)] ${
                    overflowRisk === "high"
                      ? "shadow-[0_0_0_2px_rgba(244,63,94,0.5)]"
                      : overflowRisk === "warn"
                      ? "shadow-[0_0_0_2px_rgba(245,158,11,0.45)]"
                      : ""
                  }`}
                >
                  <span className="whitespace-pre-wrap break-words">
                    {previewText}
                  </span>
                </div>
              </div>
            ) : uiKind === "headline" ? (
              <div className="fm-dark-surface rounded-xl bg-gradient-to-r from-[#182438]/95 via-[#131d2e]/95 to-[#1a2235]/95 px-4 py-3 shadow-inner">
                <div className="mb-1.5 flex items-center gap-1.5">
                  <Newspaper className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                    FM27 Tin tức
                  </span>
                </div>
                <div className="whitespace-pre-wrap text-[14.5px] font-extrabold uppercase leading-snug tracking-tight text-[#f8fafc]">
                  {previewText}
                </div>
              </div>
            ) : uiKind === "inbox" ? (
              <div className="fm-dark-surface rounded-xl bg-[#0f1726]/92 p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                      <Mail className="h-3.5 w-3.5" />
                    </span>
                    <span className="font-semibold text-[#e2e8f0]">
                      Hộp thư CLB · Football Manager 27
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">Hôm nay</span>
                </div>
                <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[#e6edf6]">
                  {previewText}
                </div>
              </div>
            ) : uiKind === "tactics" ? (
              <div className="rounded-xl bg-emerald-500/10 px-4 py-3">
                <div className="mb-1.5 flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="rounded bg-emerald-500/18 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                    Chiến thuật FM27
                  </span>
                </div>
                <div className="whitespace-pre-wrap text-[13.5px] font-medium leading-relaxed text-[var(--text-primary)]">
                  {previewText}
                </div>
              </div>
            ) : (
              <div className="whitespace-pre-wrap rounded-xl bg-[var(--bg-input)] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-[var(--text-primary)]">
                {previewText}
              </div>
            )}

            {/* Live Overflow Meter Bar */}
            {displayedEnLen > 0 && (
              <div className="mt-2.5 space-y-1.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/25">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      overflowRisk === "high"
                        ? "bg-gradient-to-r from-amber-400 to-rose-500"
                        : overflowRisk === "warn"
                        ? "bg-gradient-to-r from-emerald-400 to-amber-400"
                        : "bg-gradient-to-r from-emerald-500 to-teal-300"
                    }`}
                    style={{
                      width: `${Math.min(100, Math.max(4, Math.round((displayedRatioPct / 200) * 100)))}%`,
                    }}
                  />
                </div>

                {overflowWarning && (
                  <div
                    className={`flex items-start gap-1.5 rounded-xl px-3 py-2 text-[11.5px] ${
                      overflowRisk === "high"
                        ? "bg-rose-500/16 text-rose-200"
                        : "bg-amber-500/16 text-amber-200"
                    }`}
                  >
                    <AlertTriangle
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        overflowRisk === "high" ? "text-rose-400" : "text-amber-400"
                      }`}
                    />
                    <span>{overflowWarning}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Smart Assist Tabs: Glossary / Translation Memory / Diff */}
        <div className="tonal-card rounded-2xl p-3">
          <div className="mb-3 flex items-center gap-1 rounded-xl bg-[var(--bg-input)] p-1">
            <button
              onClick={() => setAssistTab("glossary")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                assistTab === "glossary"
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Thuật ngữ FM</span>
              <span className="tabular-nums rounded bg-slate-500/18 px-1.5 text-[10px]">
                {matchedGlossary.length}
              </span>
            </button>

            <button
              onClick={() => setAssistTab("tm")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                assistTab === "tm"
                  ? "bg-sky-500/18 text-sky-300"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>Bộ nhớ dịch (TM)</span>
              <span className="tabular-nums rounded bg-slate-500/18 px-1.5 text-[10px]">
                {loadingTm ? "…" : tmMatches.length}
              </span>
            </button>

            <button
              onClick={() => setAssistTab("diff")}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                assistTab === "diff"
                  ? "bg-amber-500/18 text-amber-300"
                  : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
              <span>So sánh bản gốc</span>
              {(detail.modified || isDirtyDraft) && (
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
          </div>

          <div className="px-1 pb-1">
            {assistTab === "glossary" && (
              <>
                {matchedGlossary.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)]">
                    Không phát hiện thuật ngữ FM đặc biệt nào trong chuỗi tiếng Anh này. Bạn có thể
                    mở <strong className="text-[var(--text-secondary)]">Từ điển FM</strong> ở thanh
                    trên để thêm thuật ngữ riêng.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {matchedGlossary.map((g, i) => (
                      <button
                        key={i}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertAtCursor(g.vi)}
                        title={`Nhấp để chèn "${g.vi}" vào vị trí con trỏ`}
                        className="flex items-center gap-2 rounded-xl bg-[var(--bg-elevated)] px-2.5 py-1.5 text-left transition hover:bg-emerald-500/16"
                      >
                        <span className="text-[11px] text-[var(--text-muted)]">{g.en}</span>
                        <span className="text-[11px] text-[var(--text-muted)]">→</span>
                        <span className="text-xs font-semibold text-emerald-300">{g.vi}</span>
                        <span className="rounded bg-slate-500/15 px-1.5 py-0.5 text-[9.5px] text-[var(--text-muted)]">
                          {g.category}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {assistTab === "tm" && (
              <>
                {loadingTm ? (
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                    <span>Đang tra cứu 198.000 chuỗi đã dịch...</span>
                  </div>
                ) : tmMatches.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)]">
                    Chưa tìm thấy chuỗi tương đồng cao trong bộ nhớ dịch hiện tại.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {tmMatches.map((m) => (
                      <div
                        key={m.index}
                        className="flex items-start justify-between gap-3 rounded-xl bg-[var(--bg-elevated)] p-2.5 transition hover:bg-[var(--bg-hover)]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`tabular-nums rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                m.score >= 95
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-sky-500/20 text-sky-300"
                              }`}
                            >
                              {m.score}% khớp
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              #{m.key_id}
                            </span>
                          </div>
                          <div className="mt-1 text-xs font-medium text-[var(--text-primary)]">
                            <TokenText text={m.vietnamese} compact />
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            <TokenText text={m.english} compact />
                          </div>
                        </div>
                        <button
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setDraft(m.vietnamese);
                            onNotify(`Đã áp dụng gợi ý từ #${m.key_id}`, "info");
                          }}
                          className="shrink-0 rounded-lg bg-sky-500/18 px-2.5 py-1 text-[11px] font-semibold text-sky-300 transition hover:bg-sky-500/30"
                        >
                          Áp dụng
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {assistTab === "diff" && (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                <div className="rounded-xl bg-rose-500/8 p-3">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-rose-300/85">
                    Bản gốc trong .ltc
                  </div>
                  <div className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                    {detail.original_vi || "(Trống)"}
                  </div>
                </div>
                <div className="rounded-xl bg-emerald-500/10 p-3">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                    Bản hiện tại
                  </div>
                  <div className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-primary)]">
                    {draft || "(Trống)"}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
};
