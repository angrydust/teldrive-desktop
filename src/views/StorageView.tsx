import { useQuery } from "@tanstack/react-query";
import { HardDrive, RefreshCw, Loader2, Files, Database } from "lucide-react";
import { teldriveApi } from "../api/client";
import { formatBytes } from "../lib/format";
import { useAppStore } from "../stores/app-store";

const CAT_COLORS: Record<string, string> = {
  video: "bg-purple-500",
  audio: "bg-pink-500",
  image: "bg-emerald-500",
  document: "bg-blue-500",
  archive: "bg-orange-500",
  other: "bg-zinc-400",
};

const CAT_LABELS: Record<string, string> = {
  video: "视频",
  audio: "音频",
  image: "图片",
  document: "文档",
  archive: "压缩包",
  other: "其他",
};

export function StorageView() {
  const { config } = useAppStore();

  const driveQuery = useQuery({
    queryKey: ["drive-stats"],
    queryFn: () => teldriveApi.getDriveStats(),
    enabled: Boolean(config?.serverUrl),
  });

  const catQuery = useQuery({
    queryKey: ["category-stats"],
    queryFn: () => teldriveApi.getCategoryStats(),
    enabled: Boolean(config?.serverUrl),
  });

  const uploadQuery = useQuery({
    queryKey: ["upload-stats"],
    queryFn: () => teldriveApi.getUploadStats(14),
    enabled: Boolean(config?.serverUrl),
  });

  const isLoading = driveQuery.isLoading || catQuery.isLoading;
  const categories = catQuery.data?.items ?? [];
  const totalBytes = categories.reduce((acc, c) => acc + c.totalSize, 0) || 1;
  const uploadDays = uploadQuery.data?.items ?? [];
  const maxDayBytes = Math.max(...uploadDays.map((d) => d.uploadedBytes), 1);

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2 text-base font-semibold">
          <HardDrive className="size-4 text-blue-500" />
          <span>存储统计</span>
        </div>
        <button
          onClick={() => {
            driveQuery.refetch();
            catQuery.refetch();
            uploadQuery.refetch();
          }}
          className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
        >
          <RefreshCw className="size-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {isLoading ? (
          <div className="h-60 flex items-center justify-center">
            <Loader2 className="size-6 animate-spin text-blue-500" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50">
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Database className="size-4 text-blue-500" />
                  已用总容量
                </div>
                <div className="text-2xl font-bold mt-2">
                  {formatBytes(driveQuery.data?.totalBytes ?? totalBytes)}
                </div>
              </div>
              <div className="p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50">
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Files className="size-4 text-emerald-500" />
                  文件总数
                </div>
                <div className="text-2xl font-bold mt-2">
                  {driveQuery.data?.totalFiles?.toLocaleString() ?? "-"}
                </div>
              </div>
              <div className="p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50">
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <HardDrive className="size-4 text-amber-500" />
                  文件夹总数
                </div>
                <div className="text-2xl font-bold mt-2">
                  {driveQuery.data?.totalFolders?.toLocaleString() ?? "-"}
                </div>
              </div>
            </div>

            {/* Category breakdown */}
            <div className="p-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 space-y-4">
              <h3 className="text-sm font-semibold">按文件类型分布</h3>
              <div className="h-3 rounded-full overflow-hidden flex bg-zinc-100 dark:bg-zinc-800">
                {categories.map((c) => (
                  <div
                    key={c.category}
                    className={CAT_COLORS[c.category] || "bg-zinc-400"}
                    style={{ width: `${Math.max(1, (c.totalSize / totalBytes) * 100)}%` }}
                    title={`${CAT_LABELS[c.category] || c.category}: ${formatBytes(c.totalSize)}`}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {categories.map((c) => (
                  <div
                    key={c.category}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`size-2.5 rounded-full ${CAT_COLORS[c.category] || "bg-zinc-400"}`}
                      />
                      <span className="font-medium">{CAT_LABELS[c.category] || c.category}</span>
                    </div>
                    <div className="text-right text-zinc-500">
                      <div>{formatBytes(c.totalSize)}</div>
                      <div className="text-[11px]">{c.totalFiles} 个</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 14-day upload chart */}
            {uploadDays.length > 0 && (
              <div className="p-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 space-y-4">
                <h3 className="text-sm font-semibold">近 14 天上传量</h3>
                <div className="h-40 flex items-end gap-2 pt-2">
                  {uploadDays.map((d) => {
                    const pct = Math.max(4, Math.round((d.uploadedBytes / maxDayBytes) * 100));
                    return (
                      <div
                        key={d.date}
                        className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group"
                        title={`${d.date}: ${formatBytes(d.uploadedBytes)} (${d.completedFiles} 文件)`}
                      >
                        <div className="w-full flex items-end justify-center flex-1">
                          <div
                            className="w-full max-w-[28px] rounded-t-lg bg-blue-500/80 group-hover:bg-blue-500 transition-all"
                            style={{ height: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-zinc-400">
                          {d.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
