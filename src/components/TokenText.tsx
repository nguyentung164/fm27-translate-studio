import React from "react";

interface TokenTextProps {
  text: string;
  compact?: boolean;
  highlight?: string;
  onTokenClick?: (token: string) => void;
}

const TOKEN_SPLIT_RE = /(\[%[^\]]+\]|\{[a-zA-Z0-9_#-]+\}|<[^>]+>|\n)/g;

export const TokenText: React.FC<TokenTextProps> = React.memo(
  ({ text, compact = false, highlight = "", onTokenClick }) => {
    if (!text) {
      return <span className="italic opacity-40">(Trống)</span>;
    }

    const parts = text.split(TOKEN_SPLIT_RE);
    const hl = highlight.trim().toLowerCase();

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

          if (hl && hl.length >= 2) {
            const lower = part.toLowerCase();
            const pos = lower.indexOf(hl);
            if (pos !== -1) {
              return (
                <React.Fragment key={i}>
                  {part.slice(0, pos)}
                  <mark className="rounded bg-amber-400/28 px-0.5 text-amber-100">
                    {part.slice(pos, pos + hl.length)}
                  </mark>
                  {part.slice(pos + hl.length)}
                </React.Fragment>
              );
            }
          }

          return <React.Fragment key={i}>{part}</React.Fragment>;
        })}
      </>
    );
  }
);
