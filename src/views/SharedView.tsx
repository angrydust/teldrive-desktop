import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Share2, Users, RefreshCw, Loader2, Download, Play } from "lucide-react";
import { nativeApi, teldriveApi } from "../api/client";
import type { FileEntry } from "../api/types";
import { FileIcon } from "../components/FileIcon";
import { ShareModal } from "../components/FileActionModals";
import { FilePreviewModal } from "../components/FilePreviewModal";
import { formatBytes, formatDate, isPlayableMedia } from "../lib/format";
import { useAppStore } from "../stores/app-store";

export function SharedView({ mode }: { mode: "shared" | "shared-with-me" }) {
  const queryClient = useQueryClient();
  const { config, upsertDownload, toast } = useAppStore();
  const [manageFile, setManageFile] = useState<FileEntry | null>(null);
  const [previewFile, setPreviewFile] = useState<FileEntry | null>(null);

  const sharedQuery = useQuery({
    queryKey: ["shared-by-me"],
    queryFn: () => teldriveApi.listShared(),
    enabled: Boolean(config?.serverUrl) && mode === "shared",
  });

  const withMeQuery = useQuery({
    queryKey: ["shared-with-me"],
    queryFn: () => teldriveApi.listSharedWithMe(),
    enabled: Boolean(config?.serverUrl) && mode === "shared-with-me",
  });

  const isLoading = mode === "shared" ? sharedQuery.isLoading : withMeQuery.isLoading;
  const error = mode === "shared" ? sharedQuery.error : withMeQuery.error;

  const handleDownload = async (file: FileEntry) => {
    try {
      const task = await nativeApi.startDownload({
        fileId: file.id,
        fileName: file.name,
        fileSize: file.size ?? undefined,
      });
      upsertDownload(task);
      toast(`开始下载「${file.name}」`, "success");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2 text-base font-semibold">
          {mode === "shared" ? (
            <>
              <Share2 className="size-4 text-blue-500" />
              <span>我的分享</span>
            </>
          ) : (
            <>
              <Users className="size-4 text-indigo-500" />
              <span>共享给我</span>
            </>
          )}
        </div>
        <button
          onClick={() =>
            queryClient.invalidateQueries({
              queryKey: [mode === "shared" ? "shared-by-me" : "shared-with-me"],
            })
          }
          className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
        >
          <RefreshCw className="size-4" />
        </button>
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
        ) : mode === "shared" ? (
          (sharedQuery.data?.items?.length ?? 0) === 0 ? (
            <div className="h-60 flex items-center justify-center text-sm text-zinc-400">
              还没有分享过文件
            </div>
          ) : (
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 overflow-hidden">
              {sharedQuery.data!.items.map((file) => (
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
                  <button
                    onClick={() => setManageFile(file)}
                    className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium shrink-0"
                  >
                    管理链接
                  </button>
                </div>
              ))}
            </div>
          )
        ) : (withMeQuery.data?.items?.length ?? 0) === 0 ? (
          <div className="h-60 flex items-center justify-center text-sm text-zinc-400">
            暂无他人共享给你的文件
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 overflow-hidden">
            {withMeQuery.data!.items.map((entry) => (
              <div
                key={entry.file.id}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileIcon file={entry.file} className="size-5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{entry.file.name}</div>
                    <div className="text-xs text-zinc-400">
                      权限：{entry.permission} · {formatBytes(entry.file.size)} ·{" "}
                      {formatDate(entry.file.updatedAt)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {isPlayableMedia(entry.file) && (
                    <button
                      onClick={() => {
                        if (!config?.preferredPlayer || config.preferredPlayer === "builtin") {
                          setPreviewFile(entry.file);
                        } else {
                          nativeApi
                            .playWithExternalPlayer(entry.file.id, entry.file.name)
                            .catch((e) => toast(String(e), "error"));
                        }
                      }}
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60"
                      title="播放"
                    >
                      <Play className="size-4 fill-current" />
                    </button>
                  )}
                  {entry.file.kind === "file" && (
                    <button
                      onClick={() => handleDownload(entry.file)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                      title="多线程下载"
                    >
                      <Download className="size-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {manageFile && <ShareModal file={manageFile} onClose={() => setManageFile(null)} />}
      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDownload={handleDownload}
      />
    </div>
  );
}
