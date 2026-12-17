import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Play, Download, Loader2 } from "lucide-react";
import { nativeApi, teldriveApi } from "../api/client";
import type { FileEntry } from "../api/types";
import { FileIcon } from "../components/FileIcon";
import { FilePreviewModal } from "../components/FilePreviewModal";
import { formatBytes, formatDate, isPlayableMedia } from "../lib/format";
import { useAppStore } from "../stores/app-store";

const CATEGORIES = [
  { id: "", label: "全部" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
  { id: "image", label: "图片" },
  { id: "document", label: "文档" },
  { id: "archive", label: "压缩包" },
  { id: "other", label: "其他" },
];

export function SearchView() {
  const { searchQuery, setSearchQuery, config, upsertDownload, toast } = useAppStore();
  const [input, setInput] = useState(searchQuery);
  const [category, setCategory] = useState("");
  const [previewFile, setPreviewFile] = useState<FileEntry | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["search", searchQuery, category],
    queryFn: () =>
      teldriveApi.listFiles({
        scope: "all",
        status: "active",
        search: searchQuery || undefined,
        category: category || undefined,
        limit: 100,
        sort: "updatedAt",
        order: "desc",
      }),
    enabled: Boolean(config?.serverUrl) && Boolean(searchQuery || category),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchQuery(input.trim());
  };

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

  const handlePlay = async (file: FileEntry) => {
    try {
      await nativeApi.playWithExternalPlayer(file.id, file.name);
      toast(`已使用系统播放器打开「${file.name}」`, "success");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const items = data?.items ?? [];

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-zinc-200/80 dark:border-zinc-800/80 space-y-3">
        <form onSubmit={handleSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="size-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入关键词搜索整个网盘..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-transparent focus:border-blue-500 outline-none text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium"
          >
            搜索
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                category === c.id
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {!searchQuery && !category ? (
          <div className="h-60 flex items-center justify-center text-sm text-zinc-400">
            输入关键词或选择分类开始搜索
          </div>
        ) : isLoading ? (
          <div className="h-60 flex items-center justify-center">
            <Loader2 className="size-6 animate-spin text-blue-500" />
          </div>
        ) : error ? (
          <div className="h-60 flex items-center justify-center text-sm text-red-500">
            {String(error)}
          </div>
        ) : items.length === 0 ? (
          <div className="h-60 flex items-center justify-center text-sm text-zinc-400">
            没有找到匹配的文件
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 overflow-hidden">
            {items.map((file) => (
              <div
                key={file.id}
                onDoubleClick={() =>
                  file.kind === "file" && (isPlayableMedia(file) ? handlePlay(file) : setPreviewFile(file))
                }
                className="flex items-center justify-between gap-4 px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
              >
                <button
                  onClick={() =>
                    file.kind === "file" && (isPlayableMedia(file) ? handlePlay(file) : setPreviewFile(file))
                  }
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <FileIcon file={file} className="size-5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{file.name}</div>
                    <div className="text-xs text-zinc-400">
                      {file.kind === "folder" ? "文件夹" : formatBytes(file.size)} ·{" "}
                      {formatDate(file.updatedAt)}
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  {isPlayableMedia(file) && (
                    <button
                      onClick={() => handlePlay(file)}
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60"
                      title="系统播放器播放"
                    >
                      <Play className="size-4 fill-current" />
                    </button>
                  )}
                  {file.kind === "file" && (
                    <button
                      onClick={() => handleDownload(file)}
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

      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDownload={handleDownload}
      />
    </div>
  );
}
