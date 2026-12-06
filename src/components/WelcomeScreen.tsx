import React from "react";
import {
  FolderOpen,
  Loader2,
  ShieldCheck,
  Sparkles,
  Zap,
  CheckCircle2,
} from "lucide-react";
import type { DetectedPaths } from "../lib/types";

interface WelcomeScreenProps {
  detected: DetectedPaths | null;
  loading: boolean;
  onQuickOpenDetected: () => void;
  onBrowseOpen: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  detected,
  loading,
  onQuickOpenDetected,
  onBrowseOpen,
}) => {
  return (
    <div className="ambient-glow flex flex-1 flex-col items-center justify-center p-8">
      <div className="animate-fade-slide tonal-card w-full max-w-2xl rounded-2xl p-8 backdrop-blur-xl">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-emerald-600 text-lg font-black text-slate-950 shadow-[0_0_28px_rgba(16,185,129,0.4)]">
            FM
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              FM27 Việt Hóa Studio
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Công cụ biên tập &amp; đóng gói file ngôn ngữ Football Manager 27 (.ltc / .ltf)
            </p>
          </div>
        </div>

        {loading ? (
          <div className="my-10 flex flex-col items-center justify-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Đang giải mã gần 200.000 chuỗi ngôn ngữ &amp; gắn bản gốc tiếng Anh...
            </div>
            <div className="text-xs text-[var(--text-muted)]">
              Động cơ Rust phân tích toàn bộ thẻ biến [%...] và chỉ mục tìm kiếm tức thì
            </div>
          </div>
        ) : (
          <>
            {detected?.ltc_path && (
              <div className="mt-6 rounded-2xl bg-emerald-500/10 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Đã tự động phát hiện file Việt hóa FM27 trên máy của bạn</span>
                </div>
                <div className="mt-1.5 break-all font-mono text-[11px] text-[var(--text-secondary)]">
                  {detected.ltc_path}
                </div>
                {detected.en_path && (
                  <div className="mt-1 break-all font-mono text-[10.5px] text-sky-400/90">
                    + Đối chiếu EN: {detected.en_path}
                  </div>
                )}
                <button
                  onClick={onQuickOpenDetected}
                  className="mt-3.5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-[0_0_24px_rgba(16,185,129,0.35)] transition hover:bg-emerald-400"
                >
                  <Zap className="h-4 w-4" />
                  <span>Mở ngay ViethoafullFM27.ltc</span>
                </button>
              </div>
            )}

            <button
              onClick={onBrowseOpen}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--bg-elevated)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
            >
              <FolderOpen className="h-4 w-4 text-emerald-400" />
              <span>Chọn file .ltc khác trên máy tính...</span>
            </button>

            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-[var(--bg-elevated)]/70 p-3.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <div className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                  Đóng gói chuẩn từng byte
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Tự tính lại toàn bộ offset .ltc và tự sao lưu .bak trước khi lưu.
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-elevated)]/70 p-3.5">
                <Sparkles className="h-4 w-4 text-violet-400" />
                <div className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                  Tài khoản Sub &amp; AI dịch
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Dùng trực tiếp ChatGPT Plus (Codex), Claude Pro hoặc Gemini.
                </div>
              </div>
              <div className="rounded-xl bg-[var(--bg-elevated)]/70 p-3.5">
                <Zap className="h-4 w-4 text-sky-400" />
                <div className="mt-2 text-xs font-semibold text-[var(--text-primary)]">
                  Mượt 120 FPS với 200k dòng
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Kéo thả tùy chỉnh kích thước các panel, TM và từ điển tức thì.
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
