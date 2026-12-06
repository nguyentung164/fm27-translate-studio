import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileCode2,
  FolderOpen,
  GitMerge,
  Loader2,
  PlusCircle,
  Sparkles,
  Star,
  Users,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type { PatchAnalysisDto, WorkspaceStats } from "../lib/types";
import { TokenText } from "./TokenText";

interface PatchUpdaterModalProps {
  open: boolean;
  asPage?: boolean;
  onClose?: () => void;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

type PreviewTab = "added" | "changed" | "conflicts";
type ConflictChoice = "local" | "community";

function fileNameFromPath(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

interface TonalSwitchProps {
  checked: boolean;
  disabled?: boolean;
  label: string;
  description: string;
  accent?: "emerald" | "sky" | "amber";
  onChange: (next: boolean) => void;
}

const TonalSwitch: React.FC<TonalSwitchProps> = ({
  checked,
  disabled = false,
  label,
  description,
  accent = "emerald",
  onChange,
}) => {
  const trackOn =
    accent === "sky"
      ? "bg-sky-500"
      : accent === "amber"
      ? "bg-amber-500"
      : "bg-emerald-500";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl bg-[var(--bg-card)] px-3.5 py-2.5 text-left transition hover:bg-[var(--bg-elevated)] disabled:opacity-45"
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--text-primary)]">
          {label}
        </div>
        <div className="text-[10.5px] text-[var(--text-muted)]">
          {description}
        </div>
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? trackOn : "bg-[var(--bg-input)]"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
};

export const PatchUpdaterModal: React.FC<PatchUpdaterModalProps> = ({
  open,
  asPage = false,
  onClose,
  onApplied,
  onNotify,
}) => {
  const [newEnPath, setNewEnPath] = useState<string>("");
  const [communityPath, setCommunityPath] = useState<string>("");
  const [analyzing, setAnalyzing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<PatchAnalysisDto | null>(null);

  const [addNewKeys, setAddNewKeys] = useState(true);
  const [autoMergeSafe, setAutoMergeSafe] = useState(true);
  const [bookmarkChangedEn, setBookmarkChangedEn] = useState(true);
  const [activeTab, setActiveTab] = useState<PreviewTab>("added");
  const [conflictDecisions, setConflictDecisions] = useState<
    Record<number, ConflictChoice>
  >({});

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setAnalysis(null);
      setError(null);
      setConflictDecisions({});
      setAnalyzing(false);
      setApplying(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open || asPage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !analyzing && !applying) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, asPage, analyzing, applying, onClose]);

  const conflictSummary = useMemo(() => {
    if (!analysis) return { local: 0, community: 0 };
    let local = 0;
    let community = 0;
    for (const c of analysis.conflicts) {
      if (conflictDecisions[c.index] === "community") {
        community++;
      } else {
        local++;
      }
    }
    return { local, community };
  }, [analysis, conflictDecisions]);

  if (!open) return null;

  const handlePickEn = async () => {
    try {
      const picked = await api.pickEnRefFile();
      if (picked) {
        setNewEnPath(picked);
        setError(null);
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handlePickCommunity = async () => {
    try {
      const picked = await api.pickCommunityLtcOrLtf();
      if (picked) {
        setCommunityPath(picked);
        setError(null);
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const handleAnalyze = async () => {
    if (!newEnPath || analyzing) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await api.analyzeFmPatch(newEnPath, communityPath || null);
      setAnalysis(res);
      setAddNewKeys(res.added_count > 0);
      setAutoMergeSafe(Boolean(res.community_path) && res.safe_community_count > 0);
      setBookmarkChangedEn(res.changed_en_count > 0);

      const initialDecisions: Record<number, ConflictChoice> = {};
      for (const c of res.conflicts) {
        initialDecisions[c.index] = "local";
      }
      setConflictDecisions(initialDecisions);

      if (res.conflict_count > 0) {
        setActiveTab("conflicts");
      } else if (res.changed_en_count > 0) {
        setActiveTab("changed");
      } else {
        setActiveTab("added");
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const setAllConflicts = (choice: ConflictChoice) => {
    if (!analysis) return;
    const next: Record<number, ConflictChoice> = {};
    for (const c of analysis.conflicts) {
      next[c.index] = choice;
    }
    setConflictDecisions(next);
  };

  const handleApply = async () => {
    if (!analysis || applying) return;
    setApplying(true);
    setError(null);
    try {
      const conflictChoices: [number, string][] = analysis.conflicts
        .filter((c) => conflictDecisions[c.index] === "community")
        .map((c) => [c.key_id, c.community_vi]);

      const res = await api.applyFmPatch({
        newEnPath: analysis.new_en_path,
        communityPath: analysis.community_path,
        addNewKeys,
        autoMergeSafe: Boolean(analysis.community_path) && autoMergeSafe,
        conflictChoices,
        bookmarkChangedEn,
      });

      await onApplied(res.affected, res.stats);
      onNotify(
        `Đã áp dụng bản vá FM27 (${res.affected.toLocaleString("vi-VN")} thay đổi · Ctrl+Z hoàn tác được).`,
        "success"
      );
      setAnalysis(null);
      setConflictDecisions({});
      if (!asPage) {
        onClose?.();
      }
    } catch (err) {
      setError(String(err));
      onNotify(`Không thể áp dụng bản vá: ${String(err)}`, "error");
    } finally {
      setApplying(false);
    }
  };

  const hasAnyAction =
    analysis !== null &&
    ((addNewKeys && analysis.added_count > 0) ||
      (autoMergeSafe &&
        Boolean(analysis.community_path) &&
        analysis.safe_community_count > 0) ||
      (bookmarkChangedEn && analysis.changed_en_count > 0) ||
      conflictSummary.community > 0 ||
      analysis.changed_en_count > 0);

  const content = (
    <>
        {/* Header (hidden in Page Mode because MaintenanceStudioPage provides the unified header) */}
        {!asPage && (
          <div className="flex items-center justify-between bg-[var(--bg-card)]/65 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/16 text-sky-300">
                <GitMerge className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Cập nhật Patch FM27 &amp; Gộp 3 chiều
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Đồng bộ file tiếng Anh bản cập nhật mới và tự động hợp nhất bản Việt hóa cộng đồng mà không mất công sức bạn đã dịch
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              disabled={analyzing || applying}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Body */}
        {!analysis ? (
          /* STEP 1: Pick Files */
          <div className="studio-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {/* Required New EN File */}
              <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[var(--bg-card)] p-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/14 text-emerald-300">
                        <FileCode2 className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          File gốc EN bản FM27 mới
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          example.zip / .ltf / .ltf1
                        </div>
                      </div>
                    </div>
                    <span className="rounded-md bg-emerald-500/16 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Bắt buộc
                    </span>
                  </div>

                  <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    Dùng để phát hiện các chuỗi key mới xuất hiện trong bản cập nhật game và các dòng tiếng Anh vừa thay đổi nội dung.
                  </p>
                </div>

                <div className="space-y-2">
                  {newEnPath ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-emerald-300">
                          {fileNameFromPath(newEnPath)}
                        </div>
                        <div
                          title={newEnPath}
                          className="truncate font-mono text-[10px] text-[var(--text-muted)]"
                        >
                          {newEnPath}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNewEnPath("")}
                        className="shrink-0 rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[var(--bg-input)]/70 px-3 py-2 text-[11px] italic text-[var(--text-muted)]">
                      Chưa chọn file gốc tiếng Anh mới...
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handlePickEn}
                    disabled={analyzing}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                    <span>
                      {newEnPath ? "Đổi file EN mới" : "Chọn example.zip / .ltf mới"}
                    </span>
                  </button>
                </div>
              </div>

              {/* Optional Community File */}
              <div className="flex flex-col justify-between gap-3 rounded-2xl bg-[var(--bg-card)] p-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/14 text-violet-300">
                        <Users className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          Bản Việt hóa cộng đồng mới
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          .ltc / .ltf / .zip / .json
                        </div>
                      </div>
                    </div>
                    <span className="rounded-md bg-violet-500/16 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
                      Tùy chọn
                    </span>
                  </div>

                  <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                    Bật chế độ gộp 3 chiều: tự động nhận bản dịch mới của cộng đồng ở những câu bạn chưa sửa, và tách riêng xung đột để bạn tự chọn.
                  </p>
                </div>

                <div className="space-y-2">
                  {communityPath ? (
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-violet-300">
                          {fileNameFromPath(communityPath)}
                        </div>
                        <div
                          title={communityPath}
                          className="truncate font-mono text-[10px] text-[var(--text-muted)]"
                        >
                          {communityPath}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCommunityPath("")}
                        className="shrink-0 rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-300"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[var(--bg-input)]/70 px-3 py-2 text-[11px] italic text-[var(--text-muted)]">
                      Bỏ qua nếu bạn chỉ muốn cập nhật từ bản EN gốc mới...
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handlePickCommunity}
                    disabled={analyzing}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-violet-400" />
                    <span>
                      {communityPath
                        ? "Đổi bản cộng đồng"
                        : "Chọn bản cộng đồng (.ltc / .ltf / .json)"}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-2xl bg-rose-500/14 px-4 py-3 text-xs text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="rounded-2xl bg-[var(--bg-card)]/60 px-4 py-3 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              <span className="font-semibold text-sky-300">Mẹo an toàn:</span>{" "}
              Bước phân tích chỉ đọc file để thống kê chênh lệch, chưa thay đổi gì trong workspace. Khi bạn bấm áp dụng ở bước sau, toàn bộ cập nhật vẫn có thể hoàn tác chỉ bằng{" "}
              <span className="font-mono font-semibold text-[var(--text-secondary)]">
                Ctrl+Z
              </span>
              .
            </div>
          </div>
        ) : (
          /* STEP 2: Analysis & 3-Way Merge Preview */
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Sub-header & KPIs */}
            <div className="space-y-3 bg-[var(--bg-card)]/35 px-5 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <button
                    type="button"
                    onClick={() => {
                      setAnalysis(null);
                      setError(null);
                    }}
                    disabled={applying}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <ArrowLeft className="h-3 w-3" />
                    <span>Chọn lại file</span>
                  </button>
                  <span className="truncate font-medium text-[var(--text-secondary)]">
                    EN: {fileNameFromPath(analysis.new_en_path)} (
                    <span className="tabular-nums">
                      {analysis.new_en_total.toLocaleString("vi-VN")}
                    </span>{" "}
                    chuỗi)
                  </span>
                  {analysis.community_path && (
                    <span className="truncate font-medium text-violet-300">
                      · Cộng đồng: {fileNameFromPath(analysis.community_path)}
                    </span>
                  )}
                </div>
              </div>

              {/* 4 Tonal KPI Tiles */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab("added")}
                  className={`rounded-2xl bg-emerald-500/14 px-3.5 py-2.5 text-left transition ${
                    activeTab === "added"
                      ? "shadow-[0_0_0_2px_rgba(16,185,129,0.38)]"
                      : "hover:bg-emerald-500/18"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10.5px] font-semibold text-emerald-300">
                    <span>Key mới</span>
                    <PlusCircle className="h-3.5 w-3.5" />
                  </div>
                  <div className="tabular-nums mt-1 text-xl font-bold text-emerald-200">
                    {analysis.added_count.toLocaleString("vi-VN")}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("changed")}
                  className={`rounded-2xl bg-amber-500/14 px-3.5 py-2.5 text-left transition ${
                    activeTab === "changed"
                      ? "shadow-[0_0_0_2px_rgba(245,158,11,0.38)]"
                      : "hover:bg-amber-500/18"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10.5px] font-semibold text-amber-300">
                    <span>EN đổi nghĩa</span>
                    <Star className="h-3.5 w-3.5" />
                  </div>
                  <div className="tabular-nums mt-1 text-xl font-bold text-amber-200">
                    {analysis.changed_en_count.toLocaleString("vi-VN")}
                  </div>
                </button>

                <div className="rounded-2xl bg-sky-500/14 px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-[10.5px] font-semibold text-sky-300">
                    <span>Tự gộp an toàn</span>
                    <Sparkles className="h-3.5 w-3.5" />
                  </div>
                  <div className="tabular-nums mt-1 text-xl font-bold text-sky-200">
                    {analysis.safe_community_count.toLocaleString("vi-VN")}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab("conflicts")}
                  className={`rounded-2xl bg-rose-500/14 px-3.5 py-2.5 text-left transition ${
                    activeTab === "conflicts"
                      ? "shadow-[0_0_0_2px_rgba(244,63,94,0.38)]"
                      : "hover:bg-rose-500/18"
                  }`}
                >
                  <div className="flex items-center justify-between text-[10.5px] font-semibold text-rose-300">
                    <span>Xung đột 3 chiều</span>
                    <AlertTriangle className="h-3.5 w-3.5" />
                  </div>
                  <div className="tabular-nums mt-1 text-xl font-bold text-rose-200">
                    {analysis.conflict_count.toLocaleString("vi-VN")}
                  </div>
                </button>
              </div>

              {/* Toggle Switches */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <TonalSwitch
                  checked={addNewKeys}
                  disabled={analysis.added_count === 0 || applying}
                  label="Thêm key mới"
                  description={`Chèn ${analysis.added_count.toLocaleString("vi-VN")} chuỗi mới vào dự án`}
                  accent="emerald"
                  onChange={setAddNewKeys}
                />
                <TonalSwitch
                  checked={autoMergeSafe}
                  disabled={
                    !analysis.community_path ||
                    analysis.safe_community_count === 0 ||
                    applying
                  }
                  label="Tự gộp phần chưa sửa"
                  description={`Nhận ${analysis.safe_community_count.toLocaleString("vi-VN")} dòng từ cộng đồng`}
                  accent="sky"
                  onChange={setAutoMergeSafe}
                />
                <TonalSwitch
                  checked={bookmarkChangedEn}
                  disabled={analysis.changed_en_count === 0 || applying}
                  label="Đánh dấu ★ EN đổi nghĩa"
                  description={`Gắn sao ${analysis.changed_en_count.toLocaleString("vi-VN")} dòng để rà lại`}
                  accent="amber"
                  onChange={setBookmarkChangedEn}
                />
              </div>

              {/* Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => setActiveTab("added")}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === "added"
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>Key mới</span>
                  <span className="tabular-nums rounded-md bg-black/20 px-1.5 py-0.5 text-[10px]">
                    {analysis.added_count.toLocaleString("vi-VN")}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("changed")}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === "changed"
                      ? "bg-amber-500/18 text-amber-300"
                      : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>EN đổi nghĩa</span>
                  <span className="tabular-nums rounded-md bg-black/20 px-1.5 py-0.5 text-[10px]">
                    {analysis.changed_en_count.toLocaleString("vi-VN")}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("conflicts")}
                  className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === "conflicts"
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>Xung đột 3 chiều</span>
                  <span className="tabular-nums rounded-md bg-black/20 px-1.5 py-0.5 text-[10px]">
                    {analysis.conflict_count.toLocaleString("vi-VN")}
                  </span>
                </button>
              </div>
            </div>

            {/* Tab Content */}
            <div className="studio-scroll min-h-0 flex-1 overflow-y-auto p-5">
              {error && (
                <div className="mb-3 rounded-xl bg-rose-500/14 px-3.5 py-2 text-xs text-rose-300">
                  {error}
                </div>
              )}

              {activeTab === "added" && (
                <div className="space-y-2">
                  {analysis.added_samples.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                      Không có key mới nào cần thêm từ file EN này.
                    </div>
                  ) : (
                    <>
                      <div className="mb-2 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span>
                          Hiển thị {analysis.added_samples.length} mẫu đầu tiên trên tổng{" "}
                          <strong className="tabular-nums text-emerald-300">
                            {analysis.added_count.toLocaleString("vi-VN")}
                          </strong>{" "}
                          key mới
                        </span>
                      </div>
                      {analysis.added_samples.map((s) => (
                        <div
                          key={s.key_id}
                          className="rounded-xl bg-[var(--bg-card)] px-3.5 py-2.5 text-xs"
                        >
                          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                            <span className="rounded-md bg-emerald-500/14 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-300">
                              #{s.key_id}
                            </span>
                            {s.comment && (
                              <span className="max-w-[75%] truncate text-[10.5px] text-[var(--text-muted)]">
                                {s.comment}
                              </span>
                            )}
                          </div>
                          <div className="leading-relaxed text-[var(--text-primary)]">
                            <TokenText text={s.english} compact />
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              {activeTab === "changed" && (
                <div className="space-y-2.5">
                  {analysis.changed_en_samples.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                      Không phát hiện dòng tiếng Anh nào thay đổi nội dung.
                    </div>
                  ) : (
                    <>
                      <div className="mb-2 text-[11px] text-[var(--text-muted)]">
                        Hiển thị {analysis.changed_en_samples.length} mẫu trên tổng{" "}
                        <strong className="tabular-nums text-amber-300">
                          {analysis.changed_en_count.toLocaleString("vi-VN")}
                        </strong>{" "}
                        dòng tiếng Anh đổi nghĩa
                      </div>
                      {analysis.changed_en_samples.map((s) => (
                        <div
                          key={s.key_id}
                          className="space-y-1.5 rounded-xl bg-[var(--bg-card)] p-3 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="rounded-md bg-amber-500/14 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-amber-300">
                              #{s.key_id}
                            </span>
                            <span className="text-[10.5px] text-[var(--text-muted)]">
                              EN thay đổi — nên kiểm tra lại bản dịch
                            </span>
                          </div>
                          <div className="rounded-lg bg-rose-500/10 px-2.5 py-1.5 text-[11.5px] text-rose-200/90">
                            <span className="mr-1.5 font-bold uppercase text-[9.5px] text-rose-300">
                              EN cũ
                            </span>
                            <TokenText text={s.old_en} compact />
                          </div>
                          <div className="rounded-lg bg-emerald-500/12 px-2.5 py-1.5 text-[11.5px] text-emerald-200">
                            <span className="mr-1.5 font-bold uppercase text-[9.5px] text-emerald-300">
                              EN mới
                            </span>
                            <TokenText text={s.new_en} compact />
                          </div>
                          <div className="rounded-lg bg-[var(--bg-input)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-secondary)]">
                            <span className="mr-1.5 font-bold uppercase text-[9.5px] text-[var(--text-muted)]">
                              VI hiện tại
                            </span>
                            <TokenText text={s.current_vi} compact />
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}

              {activeTab === "conflicts" && (
                <div className="space-y-3">
                  {analysis.conflicts.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                      <CheckCircle2 className="h-7 w-7 text-emerald-400" />
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        Không có xung đột 3 chiều nào!
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {analysis.community_path
                          ? "Bản của bạn và bản cộng đồng không đụng nhau ở bất kỳ dòng nào."
                          : "Bạn chưa chọn bản Việt hóa cộng đồng để so sánh 3 chiều."}
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Bulk Resolve Toolbar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--bg-card)] px-4 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-3 tabular-nums text-[11.5px]">
                          <span className="font-semibold text-emerald-300">
                            Giữ bản của tôi: {conflictSummary.local}
                          </span>
                          <span className="font-semibold text-violet-300">
                            Dùng bản cộng đồng: {conflictSummary.community}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAllConflicts("local")}
                            className="rounded-lg bg-emerald-500/14 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/24"
                          >
                            Giữ tất cả bản của tôi
                          </button>
                          <button
                            type="button"
                            onClick={() => setAllConflicts("community")}
                            className="rounded-lg bg-violet-500/14 px-2.5 py-1 text-[11px] font-semibold text-violet-300 transition hover:bg-violet-500/24"
                          >
                            Dùng tất cả bản cộng đồng
                          </button>
                        </div>
                      </div>

                      {analysis.conflict_count > analysis.conflicts.length && (
                        <div className="flex items-start gap-2 rounded-xl bg-amber-500/14 px-3.5 py-2.5 text-[11.5px] text-amber-300">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>
                            Đang hiển thị {analysis.conflicts.length}/{analysis.conflict_count} xung đột đầu tiên; các xung đột còn lại mặc định giữ bản của bạn
                          </span>
                        </div>
                      )}

                      {analysis.conflicts.map((c) => {
                        const choice: ConflictChoice =
                          conflictDecisions[c.index] ?? "local";
                        return (
                          <div
                            key={c.index}
                            className="space-y-2.5 rounded-2xl bg-[var(--bg-card)] p-3.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="rounded-md bg-rose-500/14 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-rose-300">
                                #{c.key_id}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConflictDecisions((prev) => ({
                                      ...prev,
                                      [c.index]: "local",
                                    }))
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                                    choice === "local"
                                      ? "bg-emerald-500/22 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.32)]"
                                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                  }`}
                                >
                                  {choice === "local" && (
                                    <Check className="h-3 w-3" />
                                  )}
                                  <span>Giữ bản của tôi</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConflictDecisions((prev) => ({
                                      ...prev,
                                      [c.index]: "community",
                                    }))
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                                    choice === "community"
                                      ? "bg-violet-500/22 text-violet-200 shadow-[0_0_0_2px_rgba(139,92,246,0.35)]"
                                      : "bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                  }`}
                                >
                                  {choice === "community" && (
                                    <Check className="h-3 w-3" />
                                  )}
                                  <span>Dùng bản cộng đồng</span>
                                </button>
                              </div>
                            </div>

                            <div className="rounded-xl bg-[var(--bg-input)]/75 px-3 py-1.5 text-[11.5px] text-[var(--text-secondary)]">
                              <span className="mr-1.5 font-bold uppercase text-[9.5px] text-[var(--text-muted)]">
                                EN
                              </span>
                              <TokenText text={c.english} compact />
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setConflictDecisions((prev) => ({
                                    ...prev,
                                    [c.index]: "local",
                                  }))
                                }
                                className={`rounded-xl p-2.5 text-left transition ${
                                  choice === "local"
                                    ? "bg-emerald-500/14 shadow-[0_0_0_2px_rgba(16,185,129,0.32)]"
                                    : "bg-[var(--bg-input)]/65 opacity-75 hover:opacity-100"
                                }`}
                              >
                                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                                  Bản của tôi
                                </div>
                                <div className="text-[11.5px] leading-relaxed text-[var(--text-primary)]">
                                  <TokenText text={c.local_vi} compact />
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setConflictDecisions((prev) => ({
                                    ...prev,
                                    [c.index]: "community",
                                  }))
                                }
                                className={`rounded-xl p-2.5 text-left transition ${
                                  choice === "community"
                                    ? "bg-violet-500/14 shadow-[0_0_0_2px_rgba(139,92,246,0.35)]"
                                    : "bg-[var(--bg-input)]/65 opacity-75 hover:opacity-100"
                                }`}
                              >
                                <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-violet-300">
                                  Bản cộng đồng
                                </div>
                                <div className="text-[11.5px] leading-relaxed text-[var(--text-primary)]">
                                  <TokenText text={c.community_vi} compact />
                                </div>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-card)]/65 px-5 py-3">
          <div className="text-[11px] text-[var(--text-muted)]">
            {!analysis
              ? "Bước 1/2: Chọn file gốc EN bản mới và tùy chọn bản Việt hóa cộng đồng"
              : "Bước 2/2: Kiểm tra chênh lệch, chọn hướng xử lý xung đột rồi áp dụng"}
          </div>

          <div className="flex items-center gap-2">
            {!asPage && (
              <button
                onClick={onClose}
                disabled={analyzing || applying}
                className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] disabled:opacity-40"
              >
                Đóng
              </button>
            )}

            {!analysis ? (
              <button
                onClick={handleAnalyze}
                disabled={!newEnPath || analyzing}
                className="flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(14,165,233,0.28)] transition hover:bg-sky-400 disabled:opacity-40"
              >
                {analyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitMerge className="h-3.5 w-3.5" />
                )}
                <span>{analyzing ? "Đang phân tích..." : "Phân tích bản vá"}</span>
              </button>
            ) : (
              <button
                onClick={handleApply}
                disabled={!hasAnyAction || applying}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.3)] transition hover:bg-emerald-400 disabled:opacity-40"
              >
                {applying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {applying ? "Đang áp dụng..." : "Áp dụng bản vá (Undo được)"}
                </span>
              </button>
            )}
          </div>
        </div>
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
        if (!analyzing && !applying) onClose?.();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-slide flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      >
        {content}
      </div>
    </div>
  );
};
