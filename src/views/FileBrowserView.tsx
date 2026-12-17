import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  FolderPlus,
  Upload,
  LayoutGrid,
  List,
  RefreshCw,
  ArrowUpDown,
  Star,
  Download,
  Play,
  MoreHorizontal,
  Trash2,
  Edit3,
  FolderInput,
  Copy,
  Share2,
  Info,
  Lock,
  Loader2,
  CheckSquare,
  Square,
  Eye,
} from "lucide-react";
import { nativeApi, teldriveApi } from "../api/client";
import type { FileEntry } from "../api/types";
import { FileIcon } from "../components/FileIcon";
import { FilePreviewModal } from "../components/FilePreviewModal";
import {
  FileDetailsModal,
  FolderPickerModal,
  NamePromptModal,
  ShareModal,
} from "../components/FileActionModals";
import { UploadDialog } from "../components/UploadDialog";
import { formatBytes, formatDate, getPreviewKind, isPlayableMedia } from "../lib/format";
import { useAppStore } from "../stores/app-store";

function ThumbnailImage({ file }: { file: FileEntry }) {
  const [src, setSrc] = useState<string>("");
  const [failed, setFailed] = useState(false);
  const isImage = getPreviewKind(file) === "image";

  useEffect(() => {
    if (!isImage) return;
    let cancelled = false;
    nativeApi.getStreamUrl(file.id, file.name, 320).then((url) => {
      if (!cancelled) setSrc(url);
    });
    return () => {
      cancelled = true;
    };
  }, [file.id, file.name, isImage]);

  if (!isImage || !src || failed) {
    return <FileIcon file={file} className="size-11" />;
  }

  return (
    <img
      src={src}
      alt={file.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
}

export function FileBrowserView({ mode = "files" }: { mode?: "files" | "starred" }) {
  const queryClient = useQueryClient();
  const {
    folderStack,
    navigateToFolder,
    navigateToBreadcrumb,
    viewMode,
    setViewMode,
    config,
    upsertDownload,
    toast,
  } = useAppStore();

  const currentFolder = folderStack[folderStack.length - 1];
  const [sort, setSort] = useState<"name" | "updatedAt" | "size">("name");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [extraItems, setExtraItems] = useState<FileEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loadingMore, setLoadingMore] = useState(false);

  // Modals & menus
  const [menuFileId, setMenuFileId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<FileEntry | null>(null);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<FileEntry | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ ids: string[]; isCopy?: boolean } | null>(null);
  const [shareTarget, setShareTarget] = useState<FileEntry | null>(null);
  const [detailsTarget, setDetailsTarget] = useState<FileEntry | null>(null);

  const queryKey = ["files", mode, mode === "files" ? currentFolder.id : "starred", sort, order];

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey,
    queryFn: () =>
      teldriveApi.listFiles({
        parentId: mode === "files" ? currentFolder.id : undefined,
        scope: mode === "starred" ? "all" : undefined,
        bookmarked: mode === "starred" ? true : undefined,
        status: "active",
        sort,
        order,
        limit: 100,
      }),
    enabled: Boolean(config?.serverUrl),
  });

  useEffect(() => {
    setExtraItems([]);
    setSelectedIds(new Set());
    setNextCursor(data?.nextCursor);
  }, [data, mode, currentFolder.id, sort, order]);

  useEffect(() => {
    const closeMenu = () => setMenuFileId(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, []);

  const items: FileEntry[] = [...(data?.items ?? []), ...extraItems];

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await teldriveApi.listFiles({
        parentId: mode === "files" ? currentFolder.id : undefined,
        scope: mode === "starred" ? "all" : undefined,
        bookmarked: mode === "starred" ? true : undefined,
        status: "active",
        sort,
        order,
        limit: 100,
        cursor: nextCursor,
      });
      setExtraItems((prev) => [...prev, ...(page.items || [])]);
      setNextCursor(page.nextCursor);
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setLoadingMore(false);
    }
  };

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["files"] });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((i) => i.id)));
    }
  };

  const handleOpenItem = (file: FileEntry) => {
    if (file.kind === "folder") {
      navigateToFolder({ id: file.id, name: file.name });
    } else {
      setPreviewFile(file);
    }
  };

  const handleDownload = async (file: FileEntry) => {
    if (file.kind === "folder") {
      toast("暂不支持直接下载文件夹，请进入文件夹选择文件", "info");
      return;
    }
    try {
      const task = await nativeApi.startDownload({
        fileId: file.id,
        fileName: file.name,
        fileSize: file.size ?? undefined,
      });
      upsertDownload(task);
      toast(`开始多线程下载「${file.name}」(${task.threads} 线程)`, "success");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const handlePlayMedia = async (file: FileEntry, forceExternal = false) => {
    if (!forceExternal && (!config?.preferredPlayer || config.preferredPlayer === "builtin")) {
      setPreviewFile(file);
      return;
    }
    try {
      await nativeApi.playWithExternalPlayer(
        file.id,
        file.name,
        forceExternal && config?.preferredPlayer === "builtin" ? "system" : undefined,
      );
      toast(`已使用外部播放器打开「${file.name}」`, "success");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const handleToggleBookmark = async (file: FileEntry) => {
    try {
      if (mode === "starred") {
        await teldriveApi.removeBookmarks([file.id]);
        toast("已取消收藏", "info");
      } else {
        await teldriveApi.bookmarkFiles([file.id]);
        toast("已加入收藏", "success");
      }
      invalidate();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const handleTrash = async (ids: string[]) => {
    try {
      if (ids.length === 1) {
        await teldriveApi.trashFile(ids[0]);
      } else {
        await teldriveApi.bulkTrashFiles(ids);
      }
      setSelectedIds(new Set());
      toast(`已移入回收站 (${ids.length})`, "success");
      invalidate();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="px-5 py-3 border-b border-zinc-200/80 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
        {/* Breadcrumbs */}
        <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
          {mode === "starred" ? (
            <div className="flex items-center gap-2 text-base font-semibold">
              <Star className="size-4 text-amber-500 fill-amber-500" />
              <span>已收藏文件</span>
            </div>
          ) : (
            folderStack.map((crumb, idx) => (
              <div key={idx} className="flex items-center gap-1 shrink-0">
                {idx > 0 && <ChevronRight className="size-4 text-zinc-400" />}
                <button
                  onClick={() => navigateToBreadcrumb(idx)}
                  className={`px-2 py-1 rounded-lg text-sm transition-colors ${
                    idx === folderStack.length - 1
                      ? "font-semibold text-zinc-900 dark:text-zinc-100"
                      : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  }`}
                >
                  {crumb.name}
                </button>
              </div>
            ))
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {mode === "files" && (
            <>
              <button
                onClick={() => setUploadOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shadow-xs transition-colors"
              >
                <Upload className="size-3.5" />
                上传文件
              </button>
              <button
                onClick={() => setCreateFolderOpen(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium transition-colors"
              >
                <FolderPlus className="size-3.5" />
                新建文件夹
              </button>
            </>
          )}

          {/* Sort */}
          <div className="flex items-center rounded-xl bg-zinc-100 dark:bg-zinc-800 p-0.5 text-xs">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as "name" | "updatedAt" | "size")}
              className="bg-transparent px-2 py-1 outline-none text-zinc-700 dark:text-zinc-200"
            >
              <option value="name">名称</option>
              <option value="updatedAt">修改时间</option>
              <option value="size">大小</option>
            </select>
            <button
              onClick={() => setOrder((o) => (o === "asc" ? "desc" : "asc"))}
              title={order === "asc" ? "升序" : "降序"}
              className="p-1 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-700"
            >
              <ArrowUpDown className="size-3.5" />
            </button>
          </div>

          {/* View mode */}
          <div className="flex items-center rounded-xl bg-zinc-100 dark:bg-zinc-800 p-0.5">
            <button
              onClick={() => setViewMode("list")}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === "list"
                  ? "bg-white dark:bg-zinc-700 shadow-xs text-blue-600 dark:text-blue-400"
                  : "text-zinc-500"
              }`}
              title="列表视图"
            >
              <List className="size-3.5" />
            </button>
            <button
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-lg transition-colors ${
                viewMode === "grid"
                  ? "bg-white dark:bg-zinc-700 shadow-xs text-blue-600 dark:text-blue-400"
                  : "text-zinc-500"
              }`}
              title="网格视图"
            >
              <LayoutGrid className="size-3.5" />
            </button>
          </div>

          <button
            onClick={() => refetch()}
            className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
            title="刷新"
          >
            <RefreshCw className={`size-4 ${isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Bulk selection bar */}
      {selectedIds.size > 0 && (
        <div className="px-5 py-2 bg-blue-50 dark:bg-blue-950/40 border-b border-blue-200/70 dark:border-blue-800/50 flex items-center justify-between text-xs">
          <span className="font-medium text-blue-700 dark:text-blue-300">
            已选择 {selectedIds.size} 项
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMoveTarget({ ids: Array.from(selectedIds) })}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50"
            >
              <FolderInput className="size-3.5" />
              批量移动
            </button>
            <button
              onClick={() => handleTrash(Array.from(selectedIds))}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 text-white hover:bg-red-500"
            >
              <Trash2 className="size-3.5" />
              移入回收站
            </button>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-1 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              取消选择
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {isLoading ? (
          <div className="h-64 flex items-center justify-center">
            <Loader2 className="size-6 animate-spin text-blue-500" />
          </div>
        ) : error ? (
          <div className="h-64 flex flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-red-500">{String(error)}</p>
            <button
              onClick={() => refetch()}
              className="px-4 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium"
            >
              重试
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center gap-2 text-zinc-400">
            <p className="text-sm">
              {mode === "starred" ? "还没有收藏任何文件" : "当前目录为空"}
            </p>
            {mode === "files" && (
              <button
                onClick={() => setUploadOpen(true)}
                className="mt-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-500"
              >
                上传第一个文件
              </button>
            )}
          </div>
        ) : viewMode === "list" ? (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 overflow-visible">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-zinc-900/50 text-left text-xs text-zinc-500">
                  <th className="w-10 py-2.5 pl-3">
                    <button onClick={toggleSelectAll} className="text-zinc-400 hover:text-zinc-700">
                      {selectedIds.size === items.length && items.length > 0 ? (
                        <CheckSquare className="size-4 text-blue-600" />
                      ) : (
                        <Square className="size-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 font-medium">名称</th>
                  <th className="w-28 py-2.5 font-medium">大小</th>
                  <th className="w-40 py-2.5 font-medium">修改时间</th>
                  <th className="w-44 py-2.5 pr-3 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {items.map((file) => {
                  const selected = selectedIds.has(file.id);
                  const playable = isPlayableMedia(file);
                  return (
                    <tr
                      key={file.id}
                      onDoubleClick={() => handleOpenItem(file)}
                      className={`group transition-colors ${
                        selected
                          ? "bg-blue-50/70 dark:bg-blue-950/30"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                      }`}
                    >
                      <td className="py-2.5 pl-3">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(file.id);
                          }}
                          className="text-zinc-400 hover:text-zinc-700"
                        >
                          {selected ? (
                            <CheckSquare className="size-4 text-blue-600" />
                          ) : (
                            <Square className="size-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 pr-4">
                        <button
                          onClick={() => handleOpenItem(file)}
                          className="flex items-center gap-2.5 text-left min-w-0 max-w-full"
                        >
                          <FileIcon file={file} className="size-5 shrink-0" />
                          <span className="truncate font-medium text-zinc-800 dark:text-zinc-100 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                            {file.name}
                          </span>
                          {file.encryption && (
                            <Lock className="size-3.5 text-zinc-400 shrink-0" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 text-xs text-zinc-500">
                        {file.kind === "folder" ? "-" : formatBytes(file.size)}
                      </td>
                      <td className="py-2.5 text-xs text-zinc-500">
                        {formatDate(file.updatedAt)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center justify-end gap-1 relative">
                          {playable && (
                            <button
                              onClick={() => handlePlayMedia(file)}
                              title="播放（默认内置多线程播放器）"
                              className="p-1.5 rounded-lg text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60"
                            >
                              <Play className="size-3.5 fill-current" />
                            </button>
                          )}
                          {file.kind === "file" && (
                            <button
                              onClick={() => handleDownload(file)}
                              title="多线程下载"
                              className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                            >
                              <Download className="size-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => handleToggleBookmark(file)}
                            title={mode === "starred" ? "取消收藏" : "收藏"}
                            className="p-1.5 rounded-lg hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                          >
                            <Star
                              className={`size-3.5 ${
                                mode === "starred"
                                  ? "text-amber-500 fill-amber-500"
                                  : "text-zinc-400"
                              }`}
                            />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuFileId(menuFileId === file.id ? null : file.id);
                            }}
                            className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                          >
                            <MoreHorizontal className="size-4" />
                          </button>

                          {menuFileId === file.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-8 z-30 w-44 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shadow-xl py-1 text-xs"
                            >
                              {file.kind === "file" && (
                                <button
                                  onClick={() => {
                                    setMenuFileId(null);
                                    setPreviewFile(file);
                                  }}
                                  className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                >
                                  <Eye className="size-3.5" /> 预览
                                </button>
                              )}
                              {playable && (
                                <button
                                  onClick={() => {
                                    setMenuFileId(null);
                                    handlePlayMedia(file, true);
                                  }}
                                  className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-blue-600 dark:text-blue-400"
                                >
                                  <Play className="size-3.5" /> 外部播放器打开
                                </button>
                              )}
                              {file.kind === "file" && (
                                <button
                                  onClick={() => {
                                    setMenuFileId(null);
                                    handleDownload(file);
                                  }}
                                  className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                >
                                  <Download className="size-3.5" /> 多线程下载
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setMenuFileId(null);
                                  setRenameTarget(file);
                                }}
                                className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <Edit3 className="size-3.5" /> 重命名
                              </button>
                              <button
                                onClick={() => {
                                  setMenuFileId(null);
                                  setMoveTarget({ ids: [file.id], isCopy: false });
                                }}
                                className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <FolderInput className="size-3.5" /> 移动到...
                              </button>
                              {file.kind === "file" && (
                                <button
                                  onClick={() => {
                                    setMenuFileId(null);
                                    setMoveTarget({ ids: [file.id], isCopy: true });
                                  }}
                                  className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                >
                                  <Copy className="size-3.5" /> 复制到...
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setMenuFileId(null);
                                  setShareTarget(file);
                                }}
                                className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <Share2 className="size-3.5" /> 分享链接
                              </button>
                              <button
                                onClick={() => {
                                  setMenuFileId(null);
                                  setDetailsTarget(file);
                                }}
                                className="w-full px-3 py-2 flex items-center gap-2 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <Info className="size-3.5" /> 详细信息
                              </button>
                              <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
                              <button
                                onClick={() => {
                                  setMenuFileId(null);
                                  handleTrash([file.id]);
                                }}
                                className="w-full px-3 py-2 flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                              >
                                <Trash2 className="size-3.5" /> 移入回收站
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Grid View */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
            {items.map((file) => {
              const selected = selectedIds.has(file.id);
              const playable = isPlayableMedia(file);
              return (
                <div
                  key={file.id}
                  onDoubleClick={() => handleOpenItem(file)}
                  className={`group relative rounded-2xl border overflow-hidden transition-all cursor-pointer ${
                    selected
                      ? "border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/40 dark:bg-blue-950/20"
                      : "border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 hover:border-zinc-300 dark:hover:border-zinc-700 hover:shadow-md"
                  }`}
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelect(file.id);
                    }}
                    className="absolute top-2 left-2 z-10 p-1 rounded-lg bg-white/85 dark:bg-zinc-900/85 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    {selected ? (
                      <CheckSquare className="size-4 text-blue-600" />
                    ) : (
                      <Square className="size-4 text-zinc-500" />
                    )}
                  </button>

                  <div
                    onClick={() => handleOpenItem(file)}
                    className="aspect-[4/3] bg-zinc-100/80 dark:bg-zinc-900 flex items-center justify-center overflow-hidden"
                  >
                    <ThumbnailImage file={file} />
                  </div>

                  <div className="p-2.5 flex items-center justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate text-zinc-800 dark:text-zinc-100" title={file.name}>
                        {file.name}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {file.kind === "folder" ? "文件夹" : formatBytes(file.size)}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {playable && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayMedia(file);
                          }}
                          title="播放（默认内置多线程播放器）"
                          className="p-1 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60"
                        >
                          <Play className="size-3.5 fill-current" />
                        </button>
                      )}
                      {file.kind === "file" && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDownload(file);
                          }}
                          title="多线程下载"
                          className="p-1 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          <Download className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {nextCursor && (
          <div className="mt-5 flex justify-center">
            <button
              onClick={loadMore}
              disabled={loadingMore}
              className="px-5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium flex items-center gap-2"
            >
              {loadingMore && <Loader2 className="size-3.5 animate-spin" />}
              加载更多
            </button>
          </div>
        )}
      </div>

      {/* Modals */}
      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDownload={handleDownload}
      />

      {uploadOpen && (
        <UploadDialog
          parentId={currentFolder.id}
          folderName={folderStack.map((s) => s.name).join(" / ")}
          onClose={() => setUploadOpen(false)}
          onStarted={() => invalidate()}
        />
      )}

      {createFolderOpen && (
        <NamePromptModal
          title="新建文件夹"
          placeholder="输入文件夹名称"
          confirmLabel="创建"
          onClose={() => setCreateFolderOpen(false)}
          onConfirm={async (name) => {
            await teldriveApi.createFolder(name, currentFolder.id);
            toast(`已创建文件夹「${name}」`, "success");
            invalidate();
          }}
        />
      )}

      {renameTarget && (
        <NamePromptModal
          title="重命名"
          placeholder="输入新名称"
          initialValue={renameTarget.name}
          confirmLabel="保存"
          onClose={() => setRenameTarget(null)}
          onConfirm={async (name) => {
            await teldriveApi.updateFile(renameTarget.id, { name });
            toast("重命名成功", "success");
            invalidate();
          }}
        />
      )}

      {moveTarget && (
        <FolderPickerModal
          title={moveTarget.isCopy ? "复制到文件夹" : "移动到文件夹"}
          confirmLabel={moveTarget.isCopy ? "复制到此处" : "移动到此处"}
          onClose={() => setMoveTarget(null)}
          onConfirm={async (destId) => {
            if (moveTarget.isCopy) {
              await teldriveApi.copyFile(moveTarget.ids[0], destId);
              toast("复制成功", "success");
            } else if (moveTarget.ids.length === 1) {
              await teldriveApi.moveFile(moveTarget.ids[0], destId);
              toast("移动成功", "success");
            } else {
              await teldriveApi.bulkMoveFiles(moveTarget.ids, destId);
              toast(`已移动 ${moveTarget.ids.length} 项`, "success");
              setSelectedIds(new Set());
            }
            invalidate();
          }}
        />
      )}

      {shareTarget && <ShareModal file={shareTarget} onClose={() => setShareTarget(null)} />}
      {detailsTarget && (
        <FileDetailsModal file={detailsTarget} onClose={() => setDetailsTarget(null)} />
      )}
    </div>
  );
}
