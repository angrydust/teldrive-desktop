import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, RotateCcw, Flame, RefreshCw, Loader2 } from "lucide-react";
import { teldriveApi } from "../api/client";
import { FileIcon } from "../components/FileIcon";
import { formatBytes, formatDate } from "../lib/format";
import { useAppStore } from "../stores/app-store";

export function TrashView() {
  const queryClient = useQueryClient();
  const { config, toast } = useAppStore();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["trash"],
    queryFn: () =>
      teldriveApi.listFiles({
        scope: "all",
        status: "trashed",
        sort: "updatedAt",
        order: "desc",
        limit: 100,
      }),
    enabled: Boolean(config?.serverUrl),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["trash"] });
    queryClient.invalidateQueries({ queryKey: ["files"] });
  };

  const handleRestore = async (id: string, name: string) => {
    try {
      await teldriveApi.restoreFile(id);
      toast(`已还原「${name}」`, "success");
      invalidate();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const handlePurge = async (id: string, name: string) => {
    try {
      await teldriveApi.purgeFile(id);
      toast(`已彻底删除「${name}」`, "success");
      invalidate();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const handleCleanTrash = async () => {
    try {
      await teldriveApi.cleanTrash();
      toast("已清空回收站", "success");
      invalidate();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const items = data?.items ?? [];

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2 text-base font-semibold">
          <Trash2 className="size-4 text-red-500" />
          <span>回收站</span>
        </div>
        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <button
              onClick={handleCleanTrash}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-medium"
            >
              <Flame className="size-3.5" />
              清空回收站
            </button>
          )}
          <button
            onClick={() => refetch()}
            className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
          >
            <RefreshCw className="size-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {isLoading ? (
          <div className="h-60 flex items-center justify-center">
            <Loader2 className="size-6 animate-spin text-blue-500" />
          </div>
        ) : error ? (
          <div className="h-60 flex items-center justify-center text-sm text-red-500">
            {String(error)}
          </div>
        ) : items.length === 0 ? (
          <div className="h-60 flex items-center justify-center text-sm text-zinc-400">
            回收站为空
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 overflow-hidden">
            {items.map((file) => (
              <div
                key={file.id}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileIcon file={file} className="size-5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{file.name}</div>
                    <div className="text-xs text-zinc-400">
                      {file.kind === "folder" ? "文件夹" : formatBytes(file.size)} ·{" "}
                      {formatDate(file.updatedAt)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleRestore(file.id, file.name)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium"
                  >
                    <RotateCcw className="size-3.5" /> 还原
                  </button>
                  <button
                    onClick={() => handlePurge(file.id, file.name)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 text-xs font-medium"
                  >
                    <Trash2 className="size-3.5" /> 永久删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
