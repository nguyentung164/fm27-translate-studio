import React from "react";
import {
  BookOpen,
  FileText,
  GitMerge,
  Settings,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import type { WorkspaceStats } from "../lib/types";

export type StudioPageId =
  | "editor"
  | "batch"
  | "qa"
  | "maintenance"
  | "glossary"
  | "settings";

interface ActivityRailProps {
  activePage: StudioPageId;
  stats: WorkspaceStats | null;
  batchRunning: boolean;
  batchDraftCount: number;
  onSelectPage: (page: StudioPageId) => void;
}

interface RailItemConfig {
  id: StudioPageId;
  shortLabel: string;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

function formatCompactBadge(count: number): string {
  if (count > 999) return "999+";
  if (count > 99) return "99+";
  return String(count);
}

export const ActivityRail: React.FC<ActivityRailProps> = ({
  activePage,
  stats,
  batchRunning,
  batchDraftCount,
  onSelectPage,
}) => {
  const untranslatedCount = stats?.untranslated ?? 0;
  const brokenTokensCount = stats?.broken_tokens ?? 0;

  const topItems: RailItemConfig[] = [
    {
      id: "editor",
      shortLabel: "Biên tập",
      label: "Biên tập",
      shortcut: "Alt+1",
      icon: <FileText className="h-[18px] w-[18px]" />,
    },
    {
      id: "batch",
      shortLabel: "Dịch AI",
      label: "Dịch hàng loạt AI",
      shortcut: "Alt+2",
      icon: <Sparkles className="h-[18px] w-[18px]" />,
    },
    {
      id: "qa",
      shortLabel: "QA",
      label: "Kiểm tra QA & Vá biến",
      shortcut: "Alt+3",
      icon: <ShieldAlert className="h-[18px] w-[18px]" />,
    },
    {
      id: "maintenance",
      shortLabel: "Bản vá",
      label: "Cập nhật bản vá & Sao lưu",
      shortcut: "Alt+4",
      icon: <GitMerge className="h-[18px] w-[18px]" />,
    },
    {
      id: "glossary",
      shortLabel: "Từ điển",
      label: "Từ điển thuật ngữ FM",
      shortcut: "Alt+5",
      icon: <BookOpen className="h-[18px] w-[18px]" />,
    },
  ];

  const settingsItem: RailItemConfig = {
    id: "settings",
    shortLabel: "Cài đặt",
    label: "Tài khoản AI & Cài đặt",
    shortcut: "Alt+6",
    icon: <Settings className="h-[18px] w-[18px]" />,
  };

  const getDetailLine = (item: RailItemConfig): string | null => {
    if (item.id === "batch") {
      if (batchRunning) return "Đang dịch chạy nền...";
      if (batchDraftCount > 0) return `${batchDraftCount} bản nháp chờ duyệt`;
      if (untranslatedCount > 0) {
        return `${untranslatedCount.toLocaleString("vi-VN")} chuỗi chưa dịch`;
      }
    }
    if (item.id === "qa" && brokenTokensCount > 0) {
      return `${brokenTokensCount.toLocaleString("vi-VN")} lỗi thẻ biến`;
    }
    return null;
  };

  const getTooltip = (item: RailItemConfig): string => {
    const base = `${item.label} (${item.shortcut})`;
    const detail = getDetailLine(item);
    return detail ? `${base} · ${detail}` : base;
  };

  const renderBadge = (id: StudioPageId) => {
    if (id === "batch") {
      if (batchRunning) {
        return (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-1.5 top-1.5 flex h-2.5 w-2.5"
          >
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.85)]" />
          </span>
        );
      }
      if (batchDraftCount > 0) {
        return (
          <span
            aria-hidden="true"
            className="tabular-nums pointer-events-none absolute right-0.5 top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-violet-500 px-1 text-[9.5px] font-bold leading-none text-white shadow-[0_2px_8px_rgba(139,92,246,0.45)]"
          >
            {formatCompactBadge(batchDraftCount)}
          </span>
        );
      }
      if (untranslatedCount > 0) {
        return (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 top-1.5 h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.65)]"
          />
        );
      }
    }

    if (id === "qa" && brokenTokensCount > 0) {
      return (
        <span
          aria-hidden="true"
          className="tabular-nums pointer-events-none absolute right-0.5 top-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9.5px] font-bold leading-none text-white shadow-[0_2px_8px_rgba(244,63,94,0.45)]"
        >
          {formatCompactBadge(brokenTokensCount)}
        </span>
      );
    }

    return null;
  };

  const renderButton = (item: RailItemConfig) => {
    const isActive = activePage === item.id;
    const isBatchBackgroundActive =
      item.id === "batch" && batchRunning && !isActive;
    const detail = getDetailLine(item);

    return (
      <div
        key={item.id}
        className="group relative flex w-full items-center justify-center px-1.5"
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.55)]"
          />
        )}
        <button
          type="button"
          onClick={() => onSelectPage(item.id)}
          title={getTooltip(item)}
          aria-label={getTooltip(item)}
          aria-current={isActive ? "page" : undefined}
          className={`relative flex w-full flex-col items-center justify-center gap-1 rounded-xl py-2 transition-all duration-150 focus:outline-none focus-visible:shadow-[0_0_0_2px_rgba(16,185,129,0.5)] ${
            isActive
              ? "bg-[var(--bg-active)] text-emerald-400 shadow-[0_0_0_1px_rgba(16,185,129,0.2)]"
              : isBatchBackgroundActive
              ? "bg-violet-500/14 text-violet-300 hover:bg-violet-500/22"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          {item.icon}
          <span
            className={`max-w-full truncate px-0.5 text-[10px] leading-none tracking-tight ${
              isActive ? "font-semibold" : "font-medium"
            }`}
          >
            {item.shortLabel}
          </span>
          {renderBadge(item.id)}
        </button>

        {/* Instant Sleek Hover Tooltip */}
        <div
          role="tooltip"
          className="pointer-events-none absolute left-[calc(100%+8px)] top-1/2 z-50 -translate-y-1/2 translate-x-1 whitespace-nowrap rounded-xl bg-[var(--bg-elevated)] px-3 py-2 opacity-0 shadow-xl transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100"
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {item.label}
            </span>
            <kbd className="rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
              {item.shortcut}
            </kbd>
          </div>
          {detail && (
            <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
              {detail}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside
      aria-label="Thanh điều hướng Studio"
      className="relative z-20 flex w-[68px] shrink-0 flex-col items-center justify-between bg-[var(--bg-surface)] py-2.5 select-none"
    >
      <nav
        aria-label="Các trang làm việc"
        className="flex w-full flex-col items-center gap-1"
      >
        {topItems.map(renderButton)}
      </nav>

      <div className="flex w-full flex-col items-center gap-2">
        <div
          aria-hidden="true"
          className="h-[3px] w-6 rounded-full bg-[var(--bg-elevated)]"
        />
        {renderButton(settingsItem)}
      </div>
    </aside>
  );
};
