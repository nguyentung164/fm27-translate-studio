import React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Command,
  FolderOpen,
  Gamepad2,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  Redo2,
  Replace,
  Save,
  Square,
  Sun,
  Undo2,
  X,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import type { WorkspaceStats } from "../lib/types";
import type { StudioPageId } from "./ActivityRail";

interface TitleBarProps {
  stats: WorkspaceStats | null;
  saving: boolean;
  dark: boolean;
  zenMode: boolean;
  activePage: StudioPageId;
  onToggleTheme: () => void;
  onToggleZenMode: () => void;
  onOpenPalette: () => void;
  onOpenFile: () => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenReplace: () => void;
  onOpenDeploy: () => void;
  onRequestClose: () => void;
}

const PAGE_BADGE_META: Record<
  Exclude<StudioPageId, "editor">,
  { label: string; cls: string }
> = {
  batch: {
    label: "Dịch hàng loạt",
    cls: "bg-violet-500/16 text-violet-300",
  },
  qa: {
    label: "Kiểm tra QA",
    cls: "bg-rose-500/16 text-rose-300",
  },
  maintenance: {
    label: "Bản vá & Sao lưu",
    cls: "bg-sky-500/16 text-sky-300",
  },
  glossary: {
    label: "Từ điển FM",
    cls: "bg-amber-500/16 text-amber-300",
  },
  settings: {
    label: "Cài đặt",
    cls: "bg-emerald-500/16 text-emerald-300",
  },
};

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
  activePage,
  onToggleTheme,
  onToggleZenMode,
  onOpenPalette,
  onOpenFile,
  onSave,
  onUndo,
  onRedo,
  onOpenReplace,
  onOpenDeploy,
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

  const loaded = Boolean(stats?.loaded);
  const modified = loaded ? (stats?.modified ?? 0) : 0;
  const pageBadge =
    loaded && activePage !== "editor" ? PAGE_BADGE_META[activePage] : null;
  const isZenActive = loaded && zenMode && activePage === "editor";

  return (
    <header
      data-tauri-drag-region
      className="relative z-30 flex h-10 shrink-0 select-none items-center justify-between bg-[var(--bg-surface)] px-3"
    >
      {/* Left: Brand, Active File Pill, Active Page Badge & Undo/Redo */}
      <div className="flex min-w-0 items-center gap-2" data-tauri-drag-region>
        <div className="flex min-w-0 items-center gap-2" data-tauri-drag-region>
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-emerald-400 to-emerald-600 text-[10px] font-black tracking-tight text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.3)]">
            FM
          </div>
          <span
            className="truncate text-[13px] font-semibold tracking-tight text-[var(--text-primary)]"
            data-tauri-drag-region
          >
            FM27 Việt Hóa Studio
          </span>
        </div>

        <button
          onClick={onOpenFile}
          title={
            stats?.ltc_path
              ? `Đang mở: ${stats.ltc_path}\nNhấp để mở file .ltc khác`
              : "Mở file .ltc"
          }
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs transition hover:bg-emerald-500/14"
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span className="max-w-[180px] truncate font-medium text-[var(--text-primary)]">
            {loaded ? basename(stats?.ltc_path ?? "") : "Mở file .ltc..."}
          </span>
          {loaded && stats?.en_path && (
            <span className="hidden rounded bg-sky-500/18 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 xl:inline-flex">
              + EN Ref
            </span>
          )}
        </button>

        {pageBadge && (
          <span
            className={`hidden shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold sm:inline-flex ${pageBadge.cls}`}
          >
            {pageBadge.label}
          </span>
        )}

        {/* Undo / Redo — only when a workspace file is loaded */}
        {loaded && (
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
        )}
      </div>

      {/* Right: Streamlined Studio Actions, Save CTA, Window Controls */}
      <div className="flex shrink-0 items-center gap-1">
        {loaded && (
          <button
            onClick={onOpenPalette}
            title="Bảng lệnh nhanh (Ctrl+Shift+P)"
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Command className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden lg:inline">Lệnh nhanh</span>
          </button>
        )}

        {loaded && activePage === "editor" && (
          <button
            onClick={onToggleZenMode}
            title={
              isZenActive
                ? "Thoát chế độ Tập trung (Ctrl+\\)"
                : "Chế độ Tập trung (Ctrl+\\)"
            }
            className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition ${
              isZenActive
                ? "bg-emerald-500/20 text-emerald-300 shadow-[0_0_0_2px_rgba(16,185,129,0.28)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }`}
          >
            {isZenActive ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
            <span className="hidden lg:inline">Tập trung</span>
          </button>
        )}

        {loaded && (
          <button
            onClick={onOpenReplace}
            title="Tìm & Thay thế hàng loạt (Ctrl+H)"
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Replace className="h-3.5 w-3.5 text-sky-400" />
            <span className="hidden lg:inline">Thay hàng loạt</span>
          </button>
        )}

        <button
          onClick={onToggleTheme}
          title={dark ? "Chuyển sang giao diện Sáng" : "Chuyển sang giao diện Tối"}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {/* 1-Click Deploy to FM27 Game */}
        {loaded && (
          <button
            onClick={onOpenDeploy}
            title="Triển khai 1 chạm vào thư mục game FM27 & dọn cache"
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-emerald-500/16 hover:text-emerald-300"
          >
            <Gamepad2 className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden xl:inline">Đẩy vào FM27</span>
          </button>
        )}

        {/* Primary Save Button — only shown when a workspace file is loaded */}
        {loaded && (
          <button
            onClick={onSave}
            disabled={saving}
            title="Đóng gói & Lưu file .ltc cho game (Ctrl+S)"
            className={`ml-1 flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition-all disabled:opacity-40 ${
              modified > 0
                ? "bg-emerald-500 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.38)] hover:bg-emerald-400"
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
        )}

        {/* Native Window Controls */}
        <div className="ml-1.5 flex shrink-0 items-center gap-0.5">
          <button
            onClick={handleMinimize}
            title="Thu nhỏ"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={handleToggleMax}
            title="Phóng to / Khôi phục"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            onClick={onRequestClose}
            title="Đóng ứng dụng"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition hover:bg-rose-500/85 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
