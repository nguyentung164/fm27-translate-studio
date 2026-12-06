import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  FolderOpen,
  Gamepad2,
  Loader2,
  Rocket,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import type { DeployInfoDto, DeployResultDto, WorkspaceStats } from "../lib/types";

interface DeployGameModalProps {
  open: boolean;
  onClose: () => void;
  onFlushDraft: () => Promise<void>;
  onDeployed: (res: DeployResultDto, nextStats: WorkspaceStats) => Promise<void>;
  onNotify: (msg: string, tone?: "success" | "info" | "error") => void;
}

export const DeployGameModal: React.FC<DeployGameModalProps> = ({
  open,
  onClose,
  onFlushDraft,
  onDeployed,
  onNotify,
}) => {
  const [info, setInfo] = useState<DeployInfoDto | null>(null);
  const [targetDir, setTargetDir] = useState("");
  const [clearCache, setClearCache] = useState(true);
  const [loading, setLoading] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [lastResult, setLastResult] = useState<DeployResultDto | null>(null);

  useEffect(() => {
    if (!open) return;
    setLastResult(null);
    setLoading(true);
    api
      .getDeployInfo()
      .then((d) => {
        setInfo(d);
        setTargetDir(d.configured_dir ?? d.detected_dir ?? "");
      })
      .catch((err) => onNotify(String(err), "error"))
      .finally(() => setLoading(false));
  }, [open, onNotify]);

  if (!open) return null;

  const handlePickDir = async () => {
    const dir = await api.pickDirectory("Chọn thư mục languages của Football Manager 27");
    if (!dir) return;
    setTargetDir(dir);
    try {
      await api.setGameDeployDir(dir);
      const updated = await api.getDeployInfo();
      setInfo(updated);
    } catch {
      // ignore
    }
  };

  const handleDeploy = async () => {
    if (!targetDir.trim() || deploying) return;
    setDeploying(true);
    try {
      await onFlushDraft();
      const res = await api.deployToGame(targetDir.trim(), clearCache);
      setLastResult(res);
      await onDeployed(res, res.stats);
      onNotify(
        res.cache_files_removed > 0
          ? `Đã đẩy .ltc vào FM27 và dọn ${res.cache_files_removed} tệp cache — mở game kiểm tra ngay!`
          : "Đã lưu và triển khai .ltc vào thư mục FM27 thành công!",
        "success"
      );
    } catch (err) {
      onNotify(String(err), "error");
    } finally {
      setDeploying(false);
    }
  };

  const handleOpenFolder = async (path: string) => {
    try {
      await api.openPathInExplorer(path);
    } catch (err) {
      onNotify(String(err), "error");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-slide w-full max-w-lg overflow-hidden rounded-2xl bg-[var(--bg-surface)] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between bg-[var(--bg-card)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/18 text-emerald-400">
              <Gamepad2 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Triển khai 1 chạm vào Football Manager 27
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Đóng gói .ltc, sao lưu bản cũ, chép vào thư mục languages và dọn cache game
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-5 text-xs">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              <span>Đang dò thư mục FM27...</span>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Thư mục languages đích của FM27
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={targetDir}
                    onChange={(e) => setTargetDir(e.target.value)}
                    placeholder="VD: C:\Users\...\Documents\Sports Interactive\Football Manager 27\languages"
                    className="flex-1 rounded-xl bg-[var(--bg-input)] px-3 py-2 font-mono text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickDir()}
                    className="flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-hover)]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Chọn...</span>
                  </button>
                </div>
                {info?.ltc_filename && (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Tên file triển khai:{" "}
                    <code className="font-mono text-[var(--text-secondary)]">
                      {info.ltc_filename}
                    </code>
                    {info.same_as_workspace && (
                      <span className="ml-1.5 rounded bg-emerald-500/16 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        Đang chỉnh trực tiếp tại thư mục game
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Cache cleanup toggle */}
              <div className="flex items-start justify-between gap-3 rounded-xl bg-[var(--bg-card)] p-3.5">
                <div className="flex items-start gap-2.5">
                  <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      Dọn sạch Cache giao diện FM27 (khuyên bật)
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Giúp game nạp lại bản Việt hóa mới ngay lập tức. Chỉ xóa trong{" "}
                      <code className="font-mono">
                        {info?.cache_dir || "%LOCALAPPDATA%\\Sports Interactive\\Football Manager 27\\Caches"}
                      </code>
                      , tuyệt đối không đụng file Save.
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setClearCache((v) => !v)}
                  className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${
                    clearCache ? "bg-emerald-500" : "bg-slate-600"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                      clearCache ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  Bản .ltc cũ trong thư mục game luôn được tự động sao lưu vào{" "}
                  <code className="font-mono">backups_fm27_studio</code> trước khi chép đè.
                </span>
              </div>

              {lastResult && (
                <div className="space-y-2 rounded-xl bg-emerald-500/14 p-3.5 text-emerald-200">
                  <div className="flex items-center gap-2 font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Triển khai thành công!</span>
                  </div>
                  <div className="truncate font-mono text-[11px] opacity-90">
                    {lastResult.deployed_path}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleOpenFolder(lastResult.deployed_path)}
                      className="flex items-center gap-1.5 rounded-lg bg-emerald-500/22 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/32"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>Mở vị trí file trong Explorer</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between bg-[var(--bg-card)]/70 px-5 py-3">
          {targetDir.trim() ? (
            <button
              type="button"
              onClick={() => void handleOpenFolder(targetDir.trim())}
              className="flex items-center gap-1.5 rounded-xl bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Mở thư mục</span>
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Đóng
            </button>
            <button
              type="button"
              onClick={() => void handleDeploy()}
              disabled={deploying || !targetDir.trim()}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
            >
              {deploying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Rocket className="h-3.5 w-3.5" />
              )}
              <span>{deploying ? "Đang triển khai..." : "Lưu & Đẩy vào FM27"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
