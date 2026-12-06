import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Code2,
  Compass,
  DatabaseZap,
  Edit3,
  FilePlus2,
  Globe2,
  Languages,
  Layers,
  Mic,
  Monitor,
  Shield,
  Sparkles,
  Star,
  Tag,
  Trophy,
  Users,
  Wrench,
} from "lucide-react";
import type { FilterKind, TopicKind, WorkspaceStats } from "../lib/types";

interface SidebarProps {
  width: number;
  stats: WorkspaceStats | null;
  activeFilter: FilterKind;
  activeTopic: TopicKind;
  onSelectFilter: (f: FilterKind) => void;
  onSelectTopic: (t: TopicKind) => void;
  onFixAllLegacy: () => void;
  onAddMissingKeys: () => void;
  onOpenAutoFillTm: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  width,
  stats,
  activeFilter,
  activeTopic,
  onSelectFilter,
  onSelectTopic,
  onFixAllLegacy,
  onAddMissingKeys,
  onOpenAutoFillTm,
}) => {
  const [topicsOpen, setTopicsOpen] = useState(true);
  const total = stats?.total ?? 0;
  const translated = stats?.translated ?? 0;
  const pct = total > 0 ? (translated / total) * 100 : 0;
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pct / 100) * circumference;

  const navItems: {
    id: FilterKind;
    label: string;
    count: number;
    icon: React.ReactNode;
    badgeCls?: string;
  }[] = [
    {
      id: "all",
      label: "Tất cả chuỗi",
      count: total,
      icon: <Layers className="h-4 w-4" />,
    },
    {
      id: "untranslated",
      label: "Chưa dịch / Còn EN",
      count: stats?.untranslated ?? 0,
      icon: <Languages className="h-4 w-4 text-amber-400" />,
      badgeCls:
        (stats?.untranslated ?? 0) > 0
          ? "bg-amber-500/18 text-amber-300"
          : undefined,
    },
    {
      id: "broken_tokens",
      label: "Lỗi thẻ biến [%...]",
      count: stats?.broken_tokens ?? 0,
      icon: <AlertTriangle className="h-4 w-4 text-rose-400" />,
      badgeCls:
        (stats?.broken_tokens ?? 0) > 0
          ? "bg-rose-500/18 text-rose-300"
          : undefined,
    },
    {
      id: "legacy_male",
      label: "Biến cũ [%male#]",
      count: stats?.legacy_male_tags ?? 0,
      icon: <Wrench className="h-4 w-4 text-orange-400" />,
      badgeCls:
        (stats?.legacy_male_tags ?? 0) > 0
          ? "bg-orange-500/18 text-orange-300"
          : undefined,
    },
    {
      id: "has_tokens",
      label: "Có biến động [%...]",
      count: stats?.has_tokens ?? 0,
      icon: <Code2 className="h-4 w-4 text-sky-400" />,
    },
    {
      id: "modified",
      label: "Đã chỉnh sửa",
      count: stats?.modified ?? 0,
      icon: <Edit3 className="h-4 w-4 text-emerald-400" />,
      badgeCls:
        (stats?.modified ?? 0) > 0
          ? "bg-emerald-500/20 text-emerald-300"
          : undefined,
    },
    {
      id: "bookmarked",
      label: "Đã đánh dấu",
      count: stats?.bookmarked ?? 0,
      icon: <Star className="h-4 w-4 text-yellow-400" />,
    },
  ];

  const topicItems: {
    id: TopicKind;
    label: string;
    count: number;
    translatedCount: number;
    icon: React.ReactNode;
  }[] = [
    {
      id: "all",
      label: "Tất cả chủ đề",
      count: total,
      translatedCount: translated,
      icon: <Compass className="h-3.5 w-3.5 text-[var(--text-muted)]" />,
    },
    {
      id: "transfer",
      label: "Chuyển nhượng & HĐ",
      count: stats?.topic_counts?.transfer ?? 0,
      translatedCount: stats?.topic_translated_counts?.transfer ?? 0,
      icon: <ArrowLeftRight className="h-3.5 w-3.5" />,
    },
    {
      id: "media",
      label: "Họp báo & Tin tức",
      count: stats?.topic_counts?.media ?? 0,
      translatedCount: stats?.topic_translated_counts?.media ?? 0,
      icon: <Mic className="h-3.5 w-3.5" />,
    },
    {
      id: "match",
      label: "Trận đấu & Chiến thuật",
      count: stats?.topic_counts?.match ?? 0,
      translatedCount: stats?.topic_translated_counts?.match ?? 0,
      icon: <Trophy className="h-3.5 w-3.5" />,
    },
    {
      id: "squad",
      label: "Cầu thủ & Đào tạo trẻ",
      count: stats?.topic_counts?.squad ?? 0,
      translatedCount: stats?.topic_translated_counts?.squad ?? 0,
      icon: <Users className="h-3.5 w-3.5" />,
    },
    {
      id: "ui",
      label: "Giao diện & Menu",
      count: stats?.topic_counts?.ui ?? 0,
      translatedCount: stats?.topic_translated_counts?.ui ?? 0,
      icon: <Monitor className="h-3.5 w-3.5" />,
    },
    {
      id: "club",
      label: "CLB & Giải đấu",
      count: stats?.topic_counts?.club ?? 0,
      translatedCount: stats?.topic_translated_counts?.club ?? 0,
      icon: <Shield className="h-3.5 w-3.5" />,
    },
    {
      id: "other",
      label: "Khác",
      count: stats?.topic_counts?.other ?? 0,
      translatedCount: stats?.topic_translated_counts?.other ?? 0,
      icon: <Tag className="h-3.5 w-3.5" />,
    },
  ];

  const hasQuickFixes =
    Boolean(stats?.loaded) &&
    ((stats?.untranslated ?? 0) > 0 ||
      (stats?.missing_from_ltc ?? 0) > 0 ||
      (stats?.legacy_male_tags ?? 0) > 0);

  return (
    <aside
      style={{ width: `${width}px` }}
      className="flex shrink-0 flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)]"
    >
      {/* Progress Hero Card (Compact) */}
      <div className="p-2.5 pb-2">
        <div className="fm-pitch-card relative overflow-hidden rounded-xl p-2.5">
          <div className="flex items-center gap-2.5">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
              <svg className="h-11 w-11 -rotate-90" viewBox="0 0 64 64">
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke="rgba(148,163,184,0.14)"
                  strokeWidth="6"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={radius}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-all duration-500"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="tabular-nums text-[11px] font-bold text-[var(--text-primary)]">
                  {pct.toFixed(1)}%
                </span>
              </div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                <Globe2 className="h-3 w-3" />
                <span className="truncate">{stats?.lang_name || "FM27 Language"}</span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-1 truncate">
                <span className="tabular-nums text-[15px] font-bold leading-tight text-[var(--text-primary)]">
                  {translated.toLocaleString("vi-VN")}
                </span>
                <span className="tabular-nums truncate text-[11px] text-[var(--text-muted)]">
                  / {total.toLocaleString("vi-VN")}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-input)]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-500"
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Filter & Topic Navigation */}
      <div className="studio-scroll flex-1 overflow-y-auto px-2 pb-2">
        <div className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Bộ lọc thông minh
        </div>

        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const active = activeFilter === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectFilter(item.id)}
                className={`group relative flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[13px] transition-all ${
                  active
                    ? "bg-[var(--bg-active)] font-semibold text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 opacity-90">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                <span
                  className={`tabular-nums ml-1.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                    item.badgeCls
                      ? item.badgeCls
                      : active
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-slate-500/10 text-[var(--text-muted)]"
                  }`}
                >
                  {item.count.toLocaleString("vi-VN")}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Smart Topic Clusters */}
        <div className="mt-2.5">
          <button
            onClick={() => setTopicsOpen((v) => !v)}
            className="mb-0.5 flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]"
          >
            <span className="flex items-center gap-1.5">
              {topicsOpen ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              <span>Chủ đề Game</span>
            </span>
            {activeTopic !== "all" && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>

          {topicsOpen && (
            <nav className="animate-fade-slide space-y-0.5">
              {topicItems.map((item) => {
                const active = activeTopic === item.id;
                const topicPct =
                  item.count > 0
                    ? item.translatedCount >= item.count
                      ? 100
                      : Math.min(99, Math.floor((item.translatedCount / item.count) * 100))
                    : 100;
                const showTopicBar = item.id !== "all" && item.count > 0;
                return (
                  <button
                    key={item.id}
                    onClick={() => onSelectTopic(item.id)}
                    title={
                      showTopicBar
                        ? `${item.label}: đã dịch ${item.translatedCount.toLocaleString("vi-VN")} / ${item.count.toLocaleString("vi-VN")} (${topicPct}%)`
                        : item.label
                    }
                    className={`group relative flex w-full flex-col rounded-lg px-2 py-1 text-left text-xs transition-all ${
                      active
                        ? "bg-[var(--bg-active)] font-semibold text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`shrink-0 ${
                            active ? "text-emerald-400" : "text-[var(--text-muted)]"
                          }`}
                        >
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        {showTopicBar && (
                          <span
                            className={`tabular-nums text-[10px] font-semibold ${
                              topicPct === 100
                                ? "text-emerald-400"
                                : topicPct >= 90
                                ? "text-[var(--text-secondary)]"
                                : "text-amber-400"
                            }`}
                          >
                            {topicPct}%
                          </span>
                        )}
                        <span
                          className={`tabular-nums rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                            active
                              ? "bg-emerald-500/18 text-emerald-300"
                              : "bg-slate-500/10 text-[var(--text-muted)]"
                          }`}
                        >
                          {item.count.toLocaleString("vi-VN")}
                        </span>
                      </span>
                    </div>
                    {showTopicBar && (
                      <div className="mt-1 h-[2px] w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            topicPct === 100
                              ? "bg-emerald-400"
                              : topicPct >= 90
                              ? "bg-emerald-500/65"
                              : "bg-amber-400"
                          }`}
                          style={{ width: `${Math.min(100, topicPct)}%` }}
                        />
                      </div>
                    )}
                  </button>
                );
              })}
            </nav>
          )}
        </div>

        {/* One-Click Inline Maintenance Pills (only actions unique to Sidebar) */}
        {hasQuickFixes && stats && (
          <div className="mt-2.5 space-y-1">
            <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Xử lý nhanh 1 chạm
            </div>

            {stats.untranslated > 0 && (
              <button
                type="button"
                onClick={onOpenAutoFillTm}
                title="Tự điền tất cả dòng chưa dịch trùng khớp 100% EN từ các câu đã dịch (miễn phí, 0 token AI)"
                className="flex w-full items-center justify-between gap-2 rounded-lg bg-emerald-500/12 px-2 py-1.5 text-left text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <DatabaseZap className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Tự điền TM 100%</span>
                </span>
                <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px]">
                  0 AI
                </span>
              </button>
            )}

            {stats.missing_from_ltc > 0 && (
              <button
                type="button"
                onClick={onAddMissingKeys}
                title="Bổ sung các dòng mới có trong example.zip nhưng chưa có trong .ltc"
                className="flex w-full items-center justify-between gap-2 rounded-lg bg-sky-500/12 px-2 py-1.5 text-left text-xs font-semibold text-sky-300 transition hover:bg-sky-500/20"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Bổ sung key EN mới</span>
                </span>
                <span className="tabular-nums shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px]">
                  +{stats.missing_from_ltc.toLocaleString("vi-VN")}
                </span>
              </button>
            )}

            {stats.legacy_male_tags > 0 && (
              <button
                type="button"
                onClick={onFixAllLegacy}
                title="Đổi toàn bộ [%male#] sang [%person#] chuẩn FM27 (hoàn tác được bằng Ctrl+Z)"
                className="flex w-full items-center justify-between gap-2 rounded-lg bg-orange-500/12 px-2 py-1.5 text-left text-xs font-semibold text-orange-300 transition hover:bg-orange-500/20"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Chuẩn hóa [%male#]</span>
                </span>
                <span className="tabular-nums shrink-0 rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px]">
                  {stats.legacy_male_tags.toLocaleString("vi-VN")}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Compact Hotkey Cheat Strip */}
      <div className="m-2 mt-0.5 rounded-xl bg-[var(--bg-input)]/85 p-2 text-[10px] text-[var(--text-muted)]">
        <div className="grid grid-cols-2 gap-x-3 gap-y-1">
          <div className="flex items-center justify-between">
            <span>Tìm nhanh</span>
            <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-secondary)]">
              Ctrl+K
            </kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>Lưu &amp; tiếp</span>
            <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-secondary)]">
              Ctrl+↵
            </kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>Dịch AI</span>
            <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-secondary)]">
              Ctrl+D
            </kbd>
          </div>
          <div className="flex items-center justify-between">
            <span>Lưu .ltc</span>
            <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-secondary)]">
              Ctrl+S
            </kbd>
          </div>
        </div>
      </div>
    </aside>
  );
};
