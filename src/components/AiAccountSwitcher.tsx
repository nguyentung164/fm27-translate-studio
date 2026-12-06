import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronUp,
  RotateCcw,
  Settings,
  Shuffle,
  Sparkles,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import type { AiProviderId, AiSettings, ProfileStatusDto } from "../lib/types";

interface AiAccountSwitcherProps {
  ai: AiSettings | undefined;
  onSelectProfile: (profileId: string) => Promise<void>;
  onUpdatePoolOptions: (autoRotate: boolean, roundRobin: boolean) => Promise<void>;
  onOpenManage: () => void;
}

const SHORT_PROVIDER: Record<AiProviderId, string> = {
  sub_gemini: "Gemini CLI",
  gemini: "Gemini API",
  sub_codex: "Codex",
  sub_claude: "Claude",
  openai: "API",
  google: "Free",
};

export const AiAccountSwitcher: React.FC<AiAccountSwitcherProps> = ({
  ai,
  onSelectProfile,
  onUpdatePoolOptions,
  onOpenManage,
}) => {
  const [open, setOpen] = useState(false);
  const [statuses, setStatuses] = useState<ProfileStatusDto[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const profiles = ai?.profiles ?? [];
  const activeProfile =
    profiles.find((p) => p.id === ai?.active_profile_id) ?? profiles[0] ?? null;

  const loadStatuses = async () => {
    try {
      const list = await api.getAiProfilesStatus();
      setStatuses(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadStatuses();
  }, [ai?.active_profile_id]);

  useEffect(() => {
    if (!open) return;
    loadStatuses();
    const timer = setInterval(loadStatuses, 2500);
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const statusMap = useMemo(() => {
    const map = new Map<string, ProfileStatusDto>();
    for (const s of statuses) map.set(s.id, s);
    return map;
  }, [statuses]);

  const enabledCount = profiles.filter((p) => p.enabled).length;
  const activeSt = activeProfile ? statusMap.get(activeProfile.id) : null;
  const activeCooling = (activeSt?.cooldown_secs ?? 0) > 0;

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Chuyển nhanh tài khoản AI / Bật xoay vòng đa tài khoản"
        className="flex h-5 items-center gap-1.5 rounded-md bg-[var(--bg-elevated)] px-2 text-[10.5px] font-medium text-[var(--text-primary)] transition hover:bg-emerald-500/18"
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            activeCooling ? "bg-amber-400" : "bg-emerald-400"
          }`}
        />
        <span className="max-w-[165px] truncate">
          {activeProfile ? (activeProfile.name.trim() || "Chưa đặt tên") : "Chưa có AI"}
        </span>
        {enabledCount > 1 && (ai?.auto_rotate || ai?.round_robin) && (
          <span className="rounded bg-emerald-500/20 px-1 text-[9px] font-bold text-emerald-300">
            {enabledCount} acc
          </span>
        )}
        <ChevronUp
          className={`h-3 w-3 text-[var(--text-muted)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="animate-fade-slide absolute right-0 bottom-7 z-50 w-80 overflow-hidden rounded-2xl bg-[var(--bg-surface)] p-2 shadow-2xl">
          <div className="flex items-center justify-between px-2 py-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Chuyển nhanh tài khoản AI</span>
            </div>
            <button
              onClick={() => {
                setOpen(false);
                onOpenManage();
              }}
              className="flex items-center gap-1 rounded-lg bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Settings className="h-3 w-3" />
              <span>Quản lý</span>
            </button>
          </div>

          <div className="studio-scroll mt-1 max-h-60 space-y-1 overflow-y-auto px-0.5">
            {profiles.map((p) => {
              const st = statusMap.get(p.id);
              const isActive = p.id === activeProfile?.id;
              const isDisabled = !p.enabled;
              const cooling = (st?.cooldown_secs ?? 0) > 0;
              const ready = st ? st.logged_in : p.provider === "google";

              return (
                <div
                  key={p.id}
                  title={
                    isDisabled
                      ? "Tài khoản đang tắt — bật lại trong Quản lý"
                      : undefined
                  }
                  onClick={async () => {
                    if (isDisabled) return;
                    await onSelectProfile(p.id);
                    setOpen(false);
                  }}
                  className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition ${
                    isDisabled
                      ? "cursor-not-allowed bg-[var(--bg-card)]/60 text-[var(--text-secondary)] opacity-50"
                      : isActive
                      ? "cursor-pointer bg-emerald-500/16 text-[var(--text-primary)]"
                      : "cursor-pointer bg-[var(--bg-card)]/60 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          isDisabled
                            ? "bg-slate-500"
                            : cooling
                            ? "bg-amber-400"
                            : ready
                            ? "bg-emerald-400"
                            : "bg-rose-400"
                        }`}
                      />
                      <span className="truncate text-xs font-semibold">
                        {p.name.trim() || "Chưa đặt tên"}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 pl-3 text-[10px] text-[var(--text-muted)]">
                      <span>{SHORT_PROVIDER[p.provider]}</span>
                      {isDisabled ? (
                        <span className="text-[var(--text-muted)]">· Đã tắt</span>
                      ) : cooling ? (
                        <span className="tabular-nums font-semibold text-amber-300">
                          · Nghỉ {st?.cooldown_secs}s
                        </span>
                      ) : !ready ? (
                        <span className="text-rose-300">· Chưa sẵn sàng</span>
                      ) : (
                        <span className="text-emerald-400/80">· Sẵn sàng</span>
                      )}
                      {(st?.used_count ?? 0) > 0 && (
                        <span className="tabular-nums">· {st?.used_count} câu</span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {cooling && (
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          await api.resetAiProfileCooldown(p.id);
                          await loadStatuses();
                        }}
                        title="Xóa thời gian nghỉ (cooldown)"
                        className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300 hover:bg-amber-500/35"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                    {isActive && <Check className="h-4 w-4 text-emerald-400" />}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Pool Rotation Toggles */}
          {ai && (
            <div className="mt-2 space-y-1 rounded-xl bg-[var(--bg-card)] p-2 text-[11px]">
              <button
                onClick={() =>
                  onUpdatePoolOptions(!ai.auto_rotate, ai.round_robin)
                }
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Zap className="h-3.5 w-3.5 text-amber-400" />
                  <span>Tự chuyển khi 429 / Quota</span>
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    ai.auto_rotate
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-slate-500/20 text-[var(--text-muted)]"
                  }`}
                >
                  {ai.auto_rotate ? "BẬT" : "TẮT"}
                </span>
              </button>

              <button
                onClick={() =>
                  onUpdatePoolOptions(ai.auto_rotate, !ai.round_robin)
                }
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition hover:bg-[var(--bg-elevated)]"
              >
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Shuffle className="h-3.5 w-3.5 text-sky-400" />
                  <span>Xoay vòng đều (Round-Robin)</span>
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    ai.round_robin
                      ? "bg-sky-500/20 text-sky-300"
                      : "bg-slate-500/20 text-[var(--text-muted)]"
                  }`}
                >
                  {ai.round_robin ? "BẬT" : "TẮT"}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
