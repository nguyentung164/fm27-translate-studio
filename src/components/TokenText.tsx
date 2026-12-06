import React from "react";

interface TokenTextProps {
  text: string;
  compact?: boolean;
  highlight?: string;
  highlightCaseSensitive?: boolean;
  highlightRegex?: boolean;
  onTokenClick?: (token: string) => void;
}

const TOKEN_SPLIT_RE = /(\[%[^\]]+\]|\{[a-zA-Z0-9_#-]+\}|<[^>]+>|\n)/g;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildHighlightRegex(
  query: string,
  caseSensitive: boolean,
  useRegex: boolean
): RegExp | null {
  const raw = query.trim();
  if (!raw) return null;
  const flags = caseSensitive ? "g" : "gi";
  try {
    return new RegExp(useRegex ? raw : escapeRegExp(raw), flags);
  } catch {
    return null;
  }
}

function renderHighlighted(part: string, regex: RegExp, keyPrefix: number): React.ReactNode {
  regex.lastIndex = 0;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let matchCount = 0;
  let m: RegExpExecArray | null;

  while ((m = regex.exec(part)) !== null && matchCount < 40) {
    if (m[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    if (m.index > lastIndex) {
      nodes.push(part.slice(lastIndex, m.index));
    }
    nodes.push(
      <mark
        key={`${keyPrefix}-${matchCount}`}
        className="rounded bg-amber-400/28 px-0.5 text-amber-100"
      >
        {m[0]}
      </mark>
    );
    lastIndex = m.index + m[0].length;
    matchCount += 1;
  }

  if (nodes.length === 0) {
    return part;
  }
  if (lastIndex < part.length) {
    nodes.push(part.slice(lastIndex));
  }
  return nodes;
}

export const TokenText: React.FC<TokenTextProps> = React.memo(
  ({
    text,
    compact = false,
    highlight = "",
    highlightCaseSensitive = false,
    highlightRegex = false,
    onTokenClick,
  }) => {
    if (!text) {
      return <span className="italic opacity-40">(Trống)</span>;
    }

    const parts = text.split(TOKEN_SPLIT_RE);
    const hlRegex = buildHighlightRegex(highlight, highlightCaseSensitive, highlightRegex);

    return (
      <>
        {parts.map((part, i) => {
          if (!part) return null;

          if (part === "\n") {
            return compact ? (
              <span
                key={i}
                className="mx-0.5 inline-flex items-center rounded bg-slate-500/20 px-1 text-[10px] font-mono text-slate-400"
              >
                ↵
              </span>
            ) : (
              <React.Fragment key={i}>
                <span className="ml-0.5 inline-flex items-center rounded bg-slate-500/15 px-1 text-[10px] font-mono text-slate-400 select-none">
                  ↵
                </span>
                <br />
              </React.Fragment>
            );
          }

          if (part.startsWith("[%")) {
            const isLegacy = part.startsWith("[%male#") || part.startsWith("[%female#");
            const cls = isLegacy
              ? "bg-amber-500/16 text-amber-300 hover:bg-amber-500/26"
              : "bg-sky-500/16 text-sky-300 hover:bg-sky-500/26";
            const Tag = onTokenClick ? "button" : "span";
            return (
              <Tag
                key={i}
                type={onTokenClick ? "button" : undefined}
                onClick={
                  onTokenClick
                    ? (e) => {
                        e.stopPropagation();
                        onTokenClick(part);
                      }
                    : undefined
                }
                title={
                  onTokenClick
                    ? `Nhấp để chèn thẻ ${part}`
                    : isLegacy
                    ? "Biến FM24 cũ (có thể chuẩn hóa sang [%person#])"
                    : "Biến động trong game FM27"
                }
                className={`mx-0.5 inline-flex items-center rounded-md px-1.5 py-0 font-mono ${
                  compact ? "text-[10.5px] leading-[17px]" : "text-[12px] leading-[20px]"
                } ${cls} ${onTokenClick ? "cursor-pointer transition-colors" : ""}`}
              >
                {part}
              </Tag>
            );
          }

          if (part.startsWith("{") && part.endsWith("}")) {
            const Tag = onTokenClick ? "button" : "span";
            return (
              <Tag
                key={i}
                type={onTokenClick ? "button" : undefined}
                onClick={
                  onTokenClick
                    ? (e) => {
                        e.stopPropagation();
                        onTokenClick(part);
                      }
                    : undefined
                }
                className={`mx-0.5 inline-flex items-center rounded-md bg-violet-500/16 px-1.5 font-mono text-violet-300 ${
                  compact ? "text-[10.5px] leading-[17px]" : "text-[12px] leading-[20px]"
                } ${onTokenClick ? "cursor-pointer hover:bg-violet-500/26" : ""}`}
              >
                {part}
              </Tag>
            );
          }

          if (part.startsWith("<") && part.endsWith(">")) {
            return (
              <span
                key={i}
                className={`mx-0.5 inline-flex items-center rounded-md bg-rose-500/15 px-1.5 font-mono text-rose-300 ${
                  compact ? "text-[10.5px] leading-[17px]" : "text-[12px] leading-[20px]"
                }`}
              >
                {part}
              </span>
            );
          }

          if (hlRegex) {
            return (
              <React.Fragment key={i}>{renderHighlighted(part, hlRegex, i)}</React.Fragment>
            );
          }

          return <React.Fragment key={i}>{part}</React.Fragment>;
        })}
      </>
    );
  }
);
