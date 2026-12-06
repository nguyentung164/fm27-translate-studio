import React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  BookOpen,
  Command,
  FolderOpen,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Redo2,
  Replace,
  Save,
  Settings,
  Sparkles,
  Square,
  Sun,
  Undo2,
  X,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import type { WorkspaceStats } from "../lib/types";

interface TitleBarProps {
  stats: WorkspaceStats | null;
  saving: boolean;
  dark: boolean;
  zenMode: boolean;
  onToggleTheme: () => void;
  onToggleZenMode: () => void;
  onOpenPalette: () => void;
  onOpenFile: () => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenBatchTranslate: () => void;
  onOpenReplace: () => void;
  onOpenGlossary: () => void;
  onOpenSettings: () => void;
  onRequestClose: () => void;
}

function basename(path: string): string {
  if (!path) return "";
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  stats,
  saving,
  dark,
  zenMode,
  onToggleTheme,
  onToggleZenMode,
  onOpenPalette,
  onOpenFile,
  onSave,
  onUndo,
  onRedo,
  onOpenBatchTranslate,
  onOpenReplace,
  onOpenGlossary,
  onOpenSettings,
  onRequestClose,
}) => {
  const handleMinimize = () => {
    try {
      getCurrentWindow().minimize();
    } catch {
      // ignore outside Tauri
    }
  };
  const handleToggleMax = () => {
    try {
      getCurrentWindow().toggleMaximize();
    } catch {
      // ignore
    }
  };

  const modified = stats?.modified ?? 0;

  return (
    <header
      data-tauri-drag-region
      className="relative z-30 flex h-12 shrink-0 select-none items-center justify-between bg-[var(--bg-surface)] px-3.5"
    >
      {/* Left: Brand & Active File Pill */}
      <div className="flex min-w-0 items-center gap-3" data-tauri-drag-region>
        <div className="flex min-w-0 items-center gap-2.5" data-tauri-drag-region>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-emerald-600 text-[11px] font-black tracking-tight text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.32)]">
            FM
          </div>
          <div className="flex min-w-0 flex-col leading-none" data-tauri-drag-region>
            <span className="truncate text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
              FM27 Việt Hóa Studio
            </span>
            <span className="truncate text-[10px] font-medium text-[var(--text-muted)]">
              Tauri v2 · Trình dịch .LTC/.LTF chuyên dụng
            </span>
          </div>
        </div>

        <button
          onClick={onOpenFile}
          title={
            stats?.ltc_path
              ? `Đang mở: ${stats.ltc_path}\nNhấp để mở file .ltc khác`
              : "Mở file .ltc"
          }
          className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs transition hover:bg-emerald-500/14"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span className="max-w-[190px] truncate font-medium text-[var(--text-primary)]">
            {stats?.loaded ? basename(stats.ltc_path) : "Mở file .ltc..."}
          </span>
          {stats?.en_path && (
            <span className="hidden rounded-md bg-sky-500/18 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400 xl:inline-flex">
              + EN Ref
            </span>
          )}
        </button>

        {/* Undo / Redo */}
        <div className="flex shrink-0 items-center rounded-lg bg-[var(--bg-elevated)] p-0.5">
          <button
            onClick={onUndo}
            disabled={!stats?.can_undo}
            title={
              stats?.can_undo
                ? `Hoàn tác: ${stats.undo_label} (Ctrl+Z)`
                : "Không có thao tác để hoàn tác"
            }
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-25 disabled:hover:bg-transparent"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!stats?.can_redo}
            title={
              stats?.can_redo
                ? `Làm lại: ${stats.redo_label} (Ctrl+Y)`
                : "Không có thao tác để làm lại"
            }
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-25 disabled:hover:bg-transparent"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Right: Studio Tools, Save CTA, Window Controls */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          onClick={onOpenPalette}
          title="Bảng lệnh nhanh (Ctrl+Shift+P)"
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Command className="h-3.5 w-3.5 text-emerald-400" />
          <span className="hidden xl:inline">Lệnh nhanh</span>
        </button>

        <button
          onClick={onToggleZenMode}
          disabled={!stats?.loaded}
          title={
            zenMode
              ? "Thoát chế độ Tập trung (Ctrl+\\)"
              : "Chế độ Tập trung (Ctrl+\\)"
          }
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-35 ${
            zenMode
              ? "bg-emerald-500/20 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.28)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          {zenMode ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
          <span className="hidden xl:inline">Tập trung</span>
        </button>

        <button
          onClick={onOpenBatchTranslate}
          disabled={!stats?.loaded}
          title="Dịch hàng loạt bằng AI đa tài khoản (Ctrl+Shift+D)"
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-violet-500/14 px-2.5 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/24 disabled:opacity-35"
        >
          <Sparkles className="h-3.5 w-3.5 text-violet-300" />
          <span className="hidden lg:inline">Dịch hàng loạt</span>
        </button>

        <button
          onClick={onOpenReplace}
          disabled={!stats?.loaded}
          title="Tìm & Thay thế hàng loạt (Ctrl+H)"
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
        >
          <Replace className="h-3.5 w-3.5 text-sky-400" />
          <span className="hidden lg:inline">Thay hàng loạt</span>
        </button>

        <button
          onClick={onOpenGlossary}
          title="Từ điển thuật ngữ bóng đá FM27"
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <BookOpen className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden lg:inline">Từ điển FM</span>
        </button>

        <button
          onClick={onOpenSettings}
          title="Cài đặt AI (Tài khoản Sub / API), Sao lưu & Xuất/Nhập"
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Cài đặt</span>
        </button>

        <button
          onClick={onToggleTheme}
          title={dark ? "Chuyển sang giao diện Sáng" : "Chuyển sang giao diện Tối"}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {/* Primary Save Button */}
        <button
          onClick={onSave}
          disabled={!stats?.loaded || saving}
          title="Đóng gói & Lưu file .ltc cho game (Ctrl+S)"
          className={`ml-1.5 flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all disabled:opacity-40 ${
            modified > 0
              ? "bg-emerald-500 text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.4)] hover:bg-emerald-400"
              : "bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:bg-emerald-500/15"
          }`}
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : modified > 0 ? (
            <Save className="h-3.5 w-3.5" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          )}
          <span>{saving ? "Đang lưu..." : "Lưu .ltc"}</span>
          {modified > 0 && (
            <span className="tabular-nums rounded-full bg-slate-950/20 px-1.5 py-0.5 text-[10px] font-bold">
              +{modified}
            </span>
          )}
        </button>

        {/* Native Window Controls */}
        <div className="ml-2 flex shrink-0 items-center gap-0.5">
          <button
            onClick={handleMinimize}
            title="Thu nhỏ"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={handleToggleMax}
            title="Phóng to / Khôi phục"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            onClick={onRequestClose}
            title="Đóng ứng dụng"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-rose-500/85 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
