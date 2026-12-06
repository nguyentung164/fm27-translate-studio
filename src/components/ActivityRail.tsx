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
      label: "Biên tập",
      shortcut: "Alt+1",
      icon: <FileText className="h-[19px] w-[19px]" />,
    },
    {
      id: "batch",
      label: "Dịch hàng loạt AI",
      shortcut: "Alt+2",
      icon: <Sparkles className="h-[19px] w-[19px]" />,
    },
    {
      id: "qa",
      label: "Kiểm tra QA & Vá biến",
      shortcut: "Alt+3",
      icon: <ShieldAlert className="h-[19px] w-[19px]" />,
    },
    {
      id: "maintenance",
      label: "Cập nhật bản vá & Sao lưu",
      shortcut: "Alt+4",
      icon: <GitMerge className="h-[19px] w-[19px]" />,
    },
    {
      id: "glossary",
      label: "Từ điển thuật ngữ FM",
      shortcut: "Alt+5",
      icon: <BookOpen className="h-[19px] w-[19px]" />,
    },
  ];

  const settingsItem: RailItemConfig = {
    id: "settings",
    label: "Tài khoản AI & Cài đặt",
    shortcut: "Alt+6",
    icon: <Settings className="h-[19px] w-[19px]" />,
  };

  const getTooltip = (item: RailItemConfig): string => {
    const base = `${item.label} (${item.shortcut})`;
    if (item.id === "batch") {
      if (batchRunning) return `${base} · Đang chạy nền`;
      if (batchDraftCount > 0) return `${base} · ${batchDraftCount} bản nháp chờ duyệt`;
      if (untranslatedCount > 0) {
        return `${base} · ${untranslatedCount.toLocaleString("vi-VN")} chuỗi chưa dịch`;
      }
    }
    if (item.id === "qa" && brokenTokensCount > 0) {
      return `${base} · ${brokenTokensCount.toLocaleString("vi-VN")} lỗi thẻ biến`;
    }
    return base;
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
            className="tabular-nums pointer-events-none absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-violet-500 px-1 text-[9.5px] font-bold leading-none text-white shadow-[0_2px_8px_rgba(139,92,246,0.45)]"
          >
            {formatCompactBadge(batchDraftCount)}
          </span>
        );
      }
      if (untranslatedCount > 0) {
        return (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.65)]"
          />
        );
      }
    }

    if (id === "qa" && brokenTokensCount > 0) {
      return (
        <span
          aria-hidden="true"
          className="tabular-nums pointer-events-none absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9.5px] font-bold leading-none text-white shadow-[0_2px_8px_rgba(244,63,94,0.45)]"
        >
          {formatCompactBadge(brokenTokensCount)}
        </span>
      );
    }

    return null;
  };

  const renderButton = (item: RailItemConfig) => {
    const isActive = activePage === item.id;
    const isBatchBackgroundActive = item.id === "batch" && batchRunning && !isActive;

    return (
      <div
        key={item.id}
        className="relative flex w-full items-center justify-center"
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.55)]"
          />
        )}
        <button
          type="button"
          onClick={() => onSelectPage(item.id)}
          title={getTooltip(item)}
          aria-label={getTooltip(item)}
          aria-current={isActive ? "page" : undefined}
          className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-all duration-150 focus:outline-none focus-visible:shadow-[0_0_0_2px_rgba(16,185,129,0.5)] ${
            isActive
              ? "bg-[var(--bg-active)] text-emerald-400 shadow-[0_0_0_1px_rgba(16,185,129,0.2)]"
              : isBatchBackgroundActive
              ? "bg-violet-500/14 text-violet-300 hover:bg-violet-500/22"
              : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          }`}
        >
          {item.icon}
          {renderBadge(item.id)}
        </button>
      </div>
    );
  };

  return (
    <aside
      aria-label="Thanh điều hướng Studio"
      className="flex w-14 shrink-0 flex-col items-center justify-between bg-[var(--bg-surface)] py-3 select-none"
    >
      <nav
        aria-label="Các trang làm việc"
        className="flex w-full flex-col items-center gap-1.5"
      >
        {topItems.map(renderButton)}
      </nav>

      <div className="flex w-full flex-col items-center gap-2">
        <div
          aria-hidden="true"
          className="h-[3px] w-5 rounded-full bg-[var(--bg-elevated)]"
        />
        {renderButton(settingsItem)}
      </div>
    </aside>
  );
};
