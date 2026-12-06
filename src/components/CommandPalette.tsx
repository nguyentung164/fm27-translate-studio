import React, { useEffect, useMemo, useRef, useState } from "react";
import { Command, CornerDownLeft, Search, X } from "lucide-react";

export interface PaletteCommand {
  id: string;
  label: string;
  subtitle?: string;
  group: string;
  shortcut?: string;
  icon?: React.ReactNode;
  keywords?: string;
  disabled?: boolean;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  commands,
  onClose,
}) => {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const wasOpenRef = useRef(false);
  const prevQueryRef = useRef(query);
  const commandsRef = useRef(commands);
  commandsRef.current = commands;

  const grouped = useMemo(() => {
    const tokens = normalizeSearch(query.trim())
      .split(/\s+/)
      .filter(Boolean);

    const matched =
      tokens.length === 0
        ? commands
        : commands.filter((cmd) => {
            const haystack = normalizeSearch(
              `${cmd.label} ${cmd.subtitle ?? ""} ${cmd.group} ${cmd.keywords ?? ""} ${cmd.shortcut ?? ""}`
            );
            return tokens.every((tok) => haystack.includes(tok));
          });

    const order: string[] = [];
    const byGroup = new Map<string, PaletteCommand[]>();
    for (const cmd of matched) {
      const grp = cmd.group || "Chung";
      if (!byGroup.has(grp)) {
        order.push(grp);
        byGroup.set(grp, []);
      }
      byGroup.get(grp)!.push(cmd);
    }

    const sections = order.map((group) => ({
      group,
      items: byGroup.get(group)!,
    }));
    const flatItems = sections.flatMap((s) => s.items);

    return { sections, flatItems };
  }, [commands, query]);

  // Reset search & focus input ONLY when palette transitions false -> true
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;

    setQuery("");
    const firstEnabled = commandsRef.current.findIndex((c) => !c.disabled);
    setActiveIndex(firstEnabled >= 0 ? firstEnabled : 0);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // Reset activeIndex to first non-disabled match when query changes; keep valid when commands refresh
  useEffect(() => {
    if (!open) return;
    const queryChanged = prevQueryRef.current !== query;
    prevQueryRef.current = query;

    const flat = grouped.flatItems;
    if (flat.length === 0) {
      setActiveIndex(-1);
      return;
    }
    const firstEnabled = flat.findIndex((c) => !c.disabled);
    const fallbackIdx = firstEnabled >= 0 ? firstEnabled : 0;

    if (queryChanged) {
      setActiveIndex(fallbackIdx);
      return;
    }
    setActiveIndex((prev) => {
      if (prev >= 0 && prev < flat.length && !flat[prev].disabled) {
        return prev;
      }
      return fallbackIdx;
    });
  }, [open, query, grouped.flatItems]);

  // Scroll active highlight row into view
  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const activeCmd = grouped.flatItems[activeIndex];
    if (!activeCmd) return;
    const el = itemRefs.current.get(activeCmd.id);
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [open, activeIndex, grouped.flatItems]);

  const executeCommand = (cmd: PaletteCommand | undefined) => {
    if (!cmd || cmd.disabled) return;
    onClose();
    cmd.action();
  };

  // Global keyboard handler while palette is open
  useEffect(() => {
    if (!open) return;

    const findNextEnabled = (start: number, step: 1 | -1): number => {
      const flat = grouped.flatItems;
      const len = flat.length;
      if (len === 0) return -1;
      for (let i = 1; i <= len; i++) {
        const idx = (start + step * i + len) % len;
        if (!flat[idx].disabled) return idx;
      }
      return -1;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => findNextEnabled(prev < 0 ? -1 : prev, 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => findNextEnabled(prev < 0 ? 0 : prev, -1));
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        executeCommand(grouped.flatItems[activeIndex]);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, grouped.flatItems, activeIndex, onClose]);

  if (!open) return null;

  let runningFlatIndex = -1;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/62 px-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Bảng lệnh nhanh"
        className="animate-fade-slide flex max-h-[72vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-[0_28px_72px_-16px_rgba(0,0,0,0.78)]"
      >
        {/* Spotlight Search Input */}
        <div className="flex items-center gap-3 bg-[var(--bg-card)]/75 px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-emerald-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm lệnh nhanh... (hỗ trợ gõ không dấu, VD: dich hang loat, va loi)"
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        {/* Grouped Command List */}
        <div className="studio-scroll flex-1 overflow-y-auto p-2">
          {grouped.sections.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 py-12 text-center">
              <Command className="h-6 w-6 text-[var(--text-muted)] opacity-50" />
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                Không tìm thấy lệnh nào khớp với &ldquo;{query}&rdquo;
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Thử từ khóa ngắn hơn hoặc gõ tiếng Việt không dấu
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {grouped.sections.map((section) => (
                <div key={section.group} className="space-y-0.5">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {section.group}
                  </div>
                  {section.items.map((cmd) => {
                    runningFlatIndex += 1;
                    const itemIndex = runningFlatIndex;
                    const isActive = itemIndex === activeIndex && !cmd.disabled;

                    return (
                      <button
                        key={cmd.id}
                        ref={(el) => {
                          if (el) {
                            itemRefs.current.set(cmd.id, el);
                          } else {
                            itemRefs.current.delete(cmd.id);
                          }
                        }}
                        type="button"
                        disabled={cmd.disabled}
                        onMouseEnter={() => {
                          if (!cmd.disabled) setActiveIndex(itemIndex);
                        }}
                        onClick={() => executeCommand(cmd)}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition ${
                          cmd.disabled
                            ? "cursor-not-allowed opacity-40"
                            : isActive
                            ? "bg-emerald-500/16 text-[var(--text-primary)] shadow-[0_0_0_2px_rgba(16,185,129,0.22)]"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {cmd.icon && (
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                                isActive
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-[var(--bg-card)] text-[var(--text-muted)]"
                              }`}
                            >
                              {cmd.icon}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div
                              className={`truncate text-xs font-semibold ${
                                isActive
                                  ? "text-[var(--text-primary)]"
                                  : "text-[var(--text-primary)]/90"
                              }`}
                            >
                              {cmd.label}
                            </div>
                            {cmd.subtitle && (
                              <div className="truncate text-[10.5px] text-[var(--text-muted)]">
                                {cmd.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {cmd.shortcut && (
                            <kbd className="rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-secondary)]">
                              {cmd.shortcut}
                            </kbd>
                          )}
                          {isActive && (
                            <span className="flex h-5 w-5 items-center justify-center rounded-md bg-emerald-500/20 text-emerald-300">
                              <CornerDownLeft className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between bg-[var(--bg-card)]/60 px-4 py-2 text-[10.5px] text-[var(--text-muted)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px]">
                ↑↓
              </kbd>
              <span>Di chuyển</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px]">
                ↵
              </kbd>
              <span>Thực thi</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px]">
                ESC
              </kbd>
              <span>Đóng</span>
            </span>
          </div>
          <span className="tabular-nums">
            {grouped.flatItems.length} lệnh
          </span>
        </div>
      </div>
    </div>
  );
};
