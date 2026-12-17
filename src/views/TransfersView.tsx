import { useState } from "react";
import {
  Upload,
  Download,
  XCircle,
  FolderOpen,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Layers,
  Cpu,
} from "lucide-react";
import { nativeApi } from "../api/client";
import { formatBytes, formatSpeed } from "../lib/format";
import { useAppStore } from "../stores/app-store";

export function TransfersView() {
  const { uploads, downloads, setUploads, setDownloads, toast } = useAppStore();
  const [tab, setTab] = useState<"uploads" | "downloads">("uploads");

  const handleCancelUpload = async (id: string) => {
    await nativeApi.cancelUpload(id).catch((e) => toast(String(e), "error"));
  };

  const handleCancelDownload = async (id: string) => {
    await nativeApi.cancelDownload(id).catch((e) => toast(String(e), "error"));
  };

  const handleClear = async () => {
    if (tab === "uploads") {
      await nativeApi.clearFinishedUploads();
      setUploads(await nativeApi.listUploads());
    } else {
      await nativeApi.clearFinishedDownloads();
      setDownloads(await nativeApi.listDownloads());
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg-canvas)]">
      <div className="px-5 h-12 shrink-0 hairline-b flex items-center justify-between">
        <div
          style={{ backgroundColor: "var(--bg-surface)" }}
          className="inline-flex items-center p-0.5 rounded-lg text-[12.5px] font-medium"
        >
          <button
            onClick={() => setTab("uploads")}
            style={tab === "uploads" ? { backgroundColor: "var(--bg-canvas)" } : undefined}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition-all tabular ${
              tab === "uploads"
                ? "shadow-xs text-[var(--ink-primary)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <Upload className="size-3.5" />
            上传（{uploads.length}）
          </button>
          <button
            onClick={() => setTab("downloads")}
            style={tab === "downloads" ? { backgroundColor: "var(--bg-canvas)" } : undefined}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md transition-all tabular ${
              tab === "downloads"
                ? "shadow-xs text-[var(--ink-primary)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <Download className="size-3.5" />
            下载（{downloads.length}）
          </button>
        </div>

        <button
          onClick={handleClear}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12.5px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Trash2 className="size-3.5" />
          清除已完成
        </button>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
        {tab === "uploads" ? (
          uploads.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-zinc-400 text-sm">
              暂无上传任务
            </div>
          ) : (
            uploads.map((t) => {
              const pct =
                t.totalBytes > 0 ? Math.min(100, Math.round((t.uploadedBytes / t.totalBytes) * 100)) : 0;
              return (
                <div
                  key={t.id}
                  className="px-5 py-4 space-y-2.5 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate text-zinc-900 dark:text-zinc-100">
                        {t.fileName}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500 mt-0.5">
                        <span>
                          {formatBytes(t.uploadedBytes)} / {formatBytes(t.totalBytes)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Layers className="size-3" />
                          分块 {formatBytes(t.chunkSize)} ({t.completedParts}/{t.totalParts})
                        </span>
                        <span className="flex items-center gap-1">
                          <Cpu className="size-3" />
                          {t.concurrency} 并发
                        </span>
                        {t.status === "running" && (
                          <span className="text-blue-600 dark:text-blue-400 font-medium">
                            {formatSpeed(t.speedBps)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {t.status === "running" && (
                        <button
                          onClick={() => handleCancelUpload(t.id)}
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                          title="取消上传"
                        >
                          <XCircle className="size-4" />
                        </button>
                      )}
                      {t.status === "completed" && (
                        <span className="flex items-center gap-1 text-xs font-medium text-emerald-600">
                          <CheckCircle2 className="size-4" /> 已完成
                        </span>
                      )}
                      {t.status === "failed" && (
                        <span className="flex items-center gap-1 text-xs font-medium text-red-500">
                          <AlertCircle className="size-4" /> 失败
                        </span>
                      )}
                      {t.status === "cancelled" && (
                        <span className="text-xs text-zinc-400">已取消</span>
                      )}
                    </div>
                  </div>

                  <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        t.status === "completed"
                          ? "bg-emerald-500"
                          : t.status === "failed"
                            ? "bg-red-500"
                            : "bg-blue-600"
                      }`}
                      style={{ width: `${t.status === "completed" ? 100 : pct}%` }}
                    />
                  </div>
                  {t.error && <p className="text-xs text-red-500 break-all">{t.error}</p>}
                </div>
              );
            })
          )
        ) : downloads.length === 0 ? (
          <div className="h-60 flex flex-col items-center justify-center text-zinc-400 text-sm">
            暂无下载任务
          </div>
        ) : (
          downloads.map((t) => {
            const pct =
              t.totalBytes > 0
                ? Math.min(100, Math.round((t.downloadedBytes / t.totalBytes) * 100))
                : 0;
            return (
              <div
                key={t.id}
                className="px-5 py-4 space-y-2.5 hover:bg-[var(--bg-hover)] transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-sm truncate text-zinc-900 dark:text-zinc-100">
                      {t.fileName}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500 mt-0.5">
                      <span>
                        {formatBytes(t.downloadedBytes)} / {formatBytes(t.totalBytes)}
                      </span>
                      <span className="flex items-center gap-1">
                        <Cpu className="size-3" />
                        {t.threads} 线程下载
                      </span>
                      {t.status === "running" && (
                        <span className="text-blue-600 dark:text-blue-400 font-medium">
                          {formatSpeed(t.speedBps)}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate mt-0.5">{t.savePath}</div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {t.status === "running" && (
                      <button
                        onClick={() => handleCancelDownload(t.id)}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                        title="取消下载"
                      >
                        <XCircle className="size-4" />
                      </button>
                    )}
                    {t.status === "completed" && (
                      <>
                        <button
                          onClick={() => nativeApi.revealFile(t.savePath)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs"
                        >
                          <FolderOpen className="size-3.5" />
                          在 Finder 中显示
                        </button>
                        <CheckCircle2 className="size-4 text-emerald-500" />
                      </>
                    )}
                    {t.status === "failed" && (
                      <span className="flex items-center gap-1 text-xs text-red-500">
                        <AlertCircle className="size-4" /> 失败
                      </span>
                    )}
                    {t.status === "cancelled" && (
                      <span className="text-xs text-zinc-400">已取消</span>
                    )}
                  </div>
                </div>

                <div className="h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      t.status === "completed"
                        ? "bg-emerald-500"
                        : t.status === "failed"
                          ? "bg-red-500"
                          : "bg-blue-600"
                    }`}
                    style={{ width: `${t.status === "completed" ? 100 : pct}%` }}
                  />
                </div>
                {t.error && <p className="text-xs text-red-500 break-all">{t.error}</p>}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
