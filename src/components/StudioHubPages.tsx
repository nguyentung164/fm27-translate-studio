import React from "react";
import {
  AlignHorizontalSpaceAround,
  FileCheck2,
  GitMerge,
  History,
  Layers,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import type { WorkspaceStats } from "../lib/types";
import { BackupTimeMachineModal } from "./BackupTimeMachineModal";
import { ConsistencyModal } from "./ConsistencyModal";
import { DeepQaPanel } from "./DeepQaPanel";
import { PatchUpdaterModal } from "./PatchUpdaterModal";
import { TokenRepairModal } from "./TokenRepairModal";
import { UiOverflowPanel } from "./UiOverflowPanel";

export type QaSubTab = "token_repair" | "consistency" | "ui_overflow" | "deep_qa";

interface QaStudioPageProps {
  activeTab: QaSubTab;
  onSelectTab: (tab: QaSubTab) => void;
  brokenCount: number;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onJumpToIndex: (index: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

export const QaStudioPage: React.FC<QaStudioPageProps> = ({
  activeTab,
  onSelectTab,
  brokenCount,
  onApplied,
  onJumpToIndex,
  onNotify,
}) => {
  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Unified Studio Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)] px-4 py-2.5 shadow-[inset_0_-1px_0_0_var(--hairline)]">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/14 text-rose-300">
            <ShieldCheck className="h-3.5 w-3.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold leading-tight text-[var(--text-primary)]">
              Kiểm tra QA &amp; Sửa lỗi tự động
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Rà soát lỗi thẻ biến động FM27 và đồng bộ thuật ngữ dịch nhất quán toàn dự án
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-0.5 rounded-xl bg-[var(--bg-input)] p-1">
          <button
            type="button"
            onClick={() => onSelectTab("token_repair")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeTab === "token_repair"
                ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Wrench className={`h-3.5 w-3.5 ${activeTab === "token_repair" ? "text-rose-400" : ""}`} />
            <span>AI Tự Vá Lỗi Thẻ Biến [%...]</span>
            {brokenCount > 0 && (
              <span className="tabular-nums rounded-md bg-rose-500/18 px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-rose-300">
                {brokenCount.toLocaleString("vi-VN")}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("consistency")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeTab === "consistency"
                ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Layers className={`h-3.5 w-3.5 ${activeTab === "consistency" ? "text-amber-400" : ""}`} />
            <span>Bất Nhất Thuật Ngữ</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("ui_overflow")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeTab === "ui_overflow"
                ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <AlignHorizontalSpaceAround className={`h-3.5 w-3.5 ${activeTab === "ui_overflow" ? "text-orange-400" : ""}`} />
            <span>Tràn UI &amp; AI Rút gọn</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("deep_qa")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeTab === "deep_qa"
                ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <FileCheck2 className={`h-3.5 w-3.5 ${activeTab === "deep_qa" ? "text-emerald-400" : ""}`} />
            <span>QA Sâu</span>
          </button>
        </div>
      </div>

      {/* Active Full-Screen Tool Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <TokenRepairModal
          open={activeTab === "token_repair"}
          asPage
          brokenCount={brokenCount}
          onApplied={onApplied}
          onJumpToIndex={onJumpToIndex}
          onNotify={onNotify}
        />
        <ConsistencyModal
          open={activeTab === "consistency"}
          asPage
          onApplied={onApplied}
          onJumpToIndex={onJumpToIndex}
          onNotify={onNotify}
        />
        <UiOverflowPanel
          open={activeTab === "ui_overflow"}
          onApplied={onApplied}
          onJumpToIndex={onJumpToIndex}
          onNotify={onNotify}
        />
        <DeepQaPanel
          open={activeTab === "deep_qa"}
          onApplied={onApplied}
          onJumpToIndex={onJumpToIndex}
          onNotify={onNotify}
        />
      </div>
    </div>
  );
};

export type MaintenanceSubTab = "patch" | "backups";

interface MaintenanceStudioPageProps {
  activeTab: MaintenanceSubTab;
  onSelectTab: (tab: MaintenanceSubTab) => void;
  onApplied: (affected: number, stats: WorkspaceStats) => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

export const MaintenanceStudioPage: React.FC<MaintenanceStudioPageProps> = ({
  activeTab,
  onSelectTab,
  onApplied,
  onNotify,
}) => {
  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--bg-canvas)]">
      {/* Unified Studio Top Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)] px-4 py-2.5 shadow-[inset_0_-1px_0_0_var(--hairline)]">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/14 text-emerald-400">
            <GitMerge className="h-3.5 w-3.5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold leading-tight text-[var(--text-primary)]">
              Cập nhật bản vá FM27 &amp; Sao lưu
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Hợp nhất 3 chiều khi game cập nhật bản vá mới và quản lý các điểm khôi phục tự động (.bak)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-0.5 rounded-xl bg-[var(--bg-input)] p-1">
          <button
            type="button"
            onClick={() => onSelectTab("patch")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeTab === "patch"
                ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <GitMerge className={`h-3.5 w-3.5 ${activeTab === "patch" ? "text-emerald-400" : ""}`} />
            <span>Cập nhật bản vá FM27 (3-Way Merge)</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab("backups")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition ${
              activeTab === "backups"
                ? "bg-[var(--bg-card)] font-semibold text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <History className={`h-3.5 w-3.5 ${activeTab === "backups" ? "text-emerald-400" : ""}`} />
            <span>Cỗ máy thời gian sao lưu (.bak)</span>
          </button>
        </div>
      </div>

      {/* Active Full-Screen Tool Body */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <PatchUpdaterModal
          open={activeTab === "patch"}
          asPage
          onApplied={onApplied}
          onNotify={onNotify}
        />
        <BackupTimeMachineModal
          open={activeTab === "backups"}
          asPage
          onRestored={onApplied}
          onNotify={onNotify}
        />
      </div>
    </div>
  );
};
