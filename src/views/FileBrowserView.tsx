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
    return <FileIcon file={file} className="size-10" />;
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
      toast("请进入文件夹后选择需要下载的文件", "info");
      return;
    }
    try {
      const task = await nativeApi.startDownload({
        fileId: file.id,
        fileName: file.name,
        fileSize: file.size ?? undefined,
      });
      upsertDownload(task);
      toast(`开始下载「${file.name}」（${task.threads} 线程）`, "success");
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
      toast(`已移入回收站（${ids.length}）`, "success");
      invalidate();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--bg-canvas)]">
      {/* Toolbar */}
      <div className="px-5 h-12 shrink-0 hairline-b flex items-center justify-between gap-3">
        {/* Breadcrumbs */}
        <div className="flex items-center gap-0.5 min-w-0 overflow-x-auto">
          {mode === "starred" ? (
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[var(--ink-primary)]">
              <Star className="size-4 text-amber-500 fill-amber-500" />
              <span>已收藏</span>
            </div>
          ) : (
            folderStack.map((crumb, idx) => (
              <div key={idx} className="flex items-center gap-0.5 shrink-0">
                {idx > 0 && <ChevronRight className="size-3.5 text-[var(--ink-muted)]" />}
                <button
                  onClick={() => navigateToBreadcrumb(idx)}
                  className={`px-2 py-1 rounded-md text-[13.5px] transition-colors ${
                    idx === folderStack.length - 1
                      ? "font-semibold text-[var(--ink-primary)]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]"
                  }`}
                >
                  {crumb.name}
                </button>
              </div>
            ))
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {mode === "files" && (
            <>
              <button
                onClick={() => setUploadOpen(true)}
                style={{ backgroundColor: "var(--accent)" }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-[12.5px] font-medium hover:opacity-95 transition-opacity"
              >
                <Upload className="size-3.5" />
                上传
              </button>
              <button
                onClick={() => setCreateFolderOpen(true)}
                style={{ backgroundColor: "var(--bg-surface)" }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[var(--ink-primary)] text-[12.5px] font-medium hover:opacity-85 transition-opacity"
              >
                <FolderPlus className="size-3.5" />
                新建文件夹
              </button>
            </>
          )}

          <div
            style={{ backgroundColor: "var(--bg-surface)" }}
            className="flex items-center rounded-lg p-0.5 text-[12px]"
          >
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as "name" | "updatedAt" | "size")}
              className="bg-transparent px-2 py-1 outline-none text-[var(--ink-secondary)]"
            >
              <option value="name">名称</option>
              <option value="updatedAt">修改时间</option>
              <option value="size">大小</option>
            </select>
            <button
              onClick={() => setOrder((o) => (o === "asc" ? "desc" : "asc"))}
              title={order === "asc" ? "升序" : "降序"}
              className="p-1 rounded-md hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)]"
            >
              <ArrowUpDown className="size-3.5" />
            </button>
          </div>

          <div
            style={{ backgroundColor: "var(--bg-surface)" }}
            className="flex items-center rounded-lg p-0.5"
          >
            <button
              onClick={() => setViewMode("list")}
              style={viewMode === "list" ? { backgroundColor: "var(--bg-canvas)" } : undefined}
              className={`p-1 rounded-md transition-colors ${
                viewMode === "list"
                  ? "shadow-xs text-[var(--ink-primary)]"
                  : "text-[var(--ink-muted)]"
              }`}
              title="列表视图"
            >
              <List className="size-3.5" />
            </button>
            <button
              onClick={() => setViewMode("grid")}
              style={viewMode === "grid" ? { backgroundColor: "var(--bg-canvas)" } : undefined}
              className={`p-1 rounded-md transition-colors ${
                viewMode === "grid"
                  ? "shadow-xs text-[var(--ink-primary)]"
                  : "text-[var(--ink-muted)]"
              }`}
              title="网格视图"
            >
              <LayoutGrid className="size-3.5" />
            </button>
          </div>

          <button
            onClick={() => refetch()}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            title="刷新"
          >
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Selection bar */}
      {selectedIds.size > 0 && (
        <div
          style={{ backgroundColor: "var(--bg-active)" }}
          className="px-5 py-2 hairline-b flex items-center justify-between text-[12.5px]"
        >
          <span className="font-medium tabular" style={{ color: "var(--accent)" }}>
            已选 {selectedIds.size} 项
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMoveTarget({ ids: Array.from(selectedIds) })}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-canvas)] hairline hover:opacity-90 text-[var(--ink-primary)]"
            >
              <FolderInput className="size-3.5" />
              移动
            </button>
            <button
              onClick={() => handleTrash(Array.from(selectedIds))}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-600 text-white hover:bg-red-500"
            >
              <Trash2 className="size-3.5" />
              移入回收站
            </button>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* Main file surface */}
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="h-64 flex items-center justify-center">
            <Loader2 className="size-5 animate-spin text-[var(--accent)]" />
          </div>
        ) : error ? (
          <div className="h-64 flex flex-col items-center justify-center gap-3 text-center px-6">
            <p className="text-[13px] text-red-500">{String(error)}</p>
            <button
              onClick={() => refetch()}
              style={{ backgroundColor: "var(--bg-surface)" }}
              className="px-4 py-1.5 rounded-lg text-[12.5px] font-medium"
            >
              重试
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="h-72 flex flex-col items-center justify-center gap-3 text-[var(--ink-muted)]">
            <p className="text-[13.5px]">
              {mode === "starred" ? "还没有收藏文件" : "此文件夹为空"}
            </p>
            {mode === "files" && (
              <button
                onClick={() => setUploadOpen(true)}
                style={{ backgroundColor: "var(--accent)" }}
                className="px-4 py-2 rounded-lg text-white text-[13px] font-medium hover:opacity-95"
              >
                上传文件
              </button>
            )}
          </div>
        ) : viewMode === "list" ? (
          /* Full-bleed macOS Finder-like list table */
          <table className="w-full text-[13px] border-collapse">
            <thead
              style={{ backgroundColor: "var(--bg-canvas)" }}
              className="sticky top-0 z-10 hairline-b text-left text-[12px] text-[var(--ink-muted)]"
            >
              <tr>
                <th className="w-11 py-2.5 pl-5">
                  <button onClick={toggleSelectAll} className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]">
                    {selectedIds.size === items.length && items.length > 0 ? (
                      <CheckSquare className="size-4" style={{ color: "var(--accent)" }} />
                    ) : (
                      <Square className="size-4" />
                    )}
                  </button>
                </th>
                <th className="py-2.5 font-medium">名称</th>
                <th className="w-28 py-2.5 font-medium text-right pr-6">大小</th>
                <th className="w-40 py-2.5 font-medium">修改时间</th>
                <th className="w-40 py-2.5 pr-5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((file) => {
                const selected = selectedIds.has(file.id);
                const playable = isPlayableMedia(file);
                return (
                  <tr
                    key={file.id}
                    onDoubleClick={() => handleOpenItem(file)}
                    style={selected ? { backgroundColor: "var(--bg-active)" } : undefined}
                    className={`group hairline-b transition-colors ${
                      selected ? "" : "hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <td className="py-2.5 pl-5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(file.id);
                        }}
                        className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                      >
                        {selected ? (
                          <CheckSquare className="size-4" style={{ color: "var(--accent)" }} />
                        ) : (
                          <Square className="size-4 opacity-40 group-hover:opacity-100 transition-opacity" />
                        )}
                      </button>
                    </td>
                    <td className="py-2.5 pr-4 max-w-0">
                      <button
                        onClick={() => handleOpenItem(file)}
                        className="flex items-center gap-2.5 text-left w-full min-w-0"
                      >
                        <FileIcon file={file} className="size-[18px] shrink-0" />
                        <span className="truncate font-medium text-[var(--ink-primary)] group-hover:text-[var(--accent)] transition-colors">
                          {file.name}
                        </span>
                        {file.encryption && (
                          <Lock className="size-3 text-[var(--ink-muted)] shrink-0" />
                        )}
                      </button>
                    </td>
                    <td className="py-2.5 text-[12.5px] text-[var(--ink-muted)] text-right pr-6 tabular">
                      {file.kind === "folder" ? "—" : formatBytes(file.size)}
                    </td>
                    <td className="py-2.5 text-[12.5px] text-[var(--ink-muted)] tabular">
                      {formatDate(file.updatedAt)}
                    </td>
                    <td className="py-2.5 pr-5">
                      <div className="flex items-center justify-end gap-0.5 relative">
                        <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                          {playable && (
                            <button
                              onClick={() => handlePlayMedia(file)}
                              title="播放"
                              style={{ color: "var(--accent)" }}
                              className="p-1.5 rounded-md hover:bg-[var(--bg-active)]"
                            >
                              <Play className="size-3.5 fill-current" />
                            </button>
                          )}
                          {file.kind === "file" && (
                            <button
                              onClick={() => handleDownload(file)}
                              title="多线程下载"
                              className="p-1.5 rounded-md text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
                            >
                              <Download className="size-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => handleToggleBookmark(file)}
                            title={mode === "starred" ? "取消收藏" : "收藏"}
                            className="p-1.5 rounded-md hover:bg-[var(--bg-hover)]"
                          >
                            <Star
                              className={`size-3.5 ${
                                mode === "starred"
                                  ? "text-amber-500 fill-amber-500"
                                  : "text-[var(--ink-muted)]"
                              }`}
                            />
                          </button>
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuFileId(menuFileId === file.id ? null : file.id);
                          }}
                          className="p-1.5 rounded-md text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                        >
                          <MoreHorizontal className="size-4" />
                        </button>

                        {menuFileId === file.id && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{ backgroundColor: "var(--bg-canvas)" }}
                            className="absolute right-0 top-8 z-30 w-44 rounded-xl hairline shadow-xl py-1 text-[12.5px]"
                          >
                            {file.kind === "file" && (
                              <button
                                onClick={() => {
                                  setMenuFileId(null);
                                  setPreviewFile(file);
                                }}
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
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
                                style={{ color: "var(--accent)" }}
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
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
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                              >
                                <Download className="size-3.5" /> 多线程下载
                              </button>
                            )}
                            <button
                              onClick={() => {
                                setMenuFileId(null);
                                setRenameTarget(file);
                              }}
                              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                            >
                              <Edit3 className="size-3.5" /> 重命名
                            </button>
                            <button
                              onClick={() => {
                                setMenuFileId(null);
                                setMoveTarget({ ids: [file.id], isCopy: false });
                              }}
                              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                            >
                              <FolderInput className="size-3.5" /> 移动
                            </button>
                            {file.kind === "file" && (
                              <button
                                onClick={() => {
                                  setMenuFileId(null);
                                  setMoveTarget({ ids: [file.id], isCopy: true });
                                }}
                                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                              >
                                <Copy className="size-3.5" /> 复制
                              </button>
                            )}
                            <button
                              onClick={() => {
                                setMenuFileId(null);
                                setShareTarget(file);
                              }}
                              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                            >
                              <Share2 className="size-3.5" /> 分享链接
                            </button>
                            <button
                              onClick={() => {
                                setMenuFileId(null);
                                setDetailsTarget(file);
                              }}
                              className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)]"
                            >
                              <Info className="size-3.5" /> 详细信息
                            </button>
                            <div className="my-1 hairline-t" />
                            <button
                              onClick={() => {
                                setMenuFileId(null);
                                handleTrash([file.id]);
                              }}
                              className="w-full px-3 py-1.5 flex items-center gap-2 text-red-600 hover:bg-red-500/10"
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
        ) : (
          /* Clean Grid View */
          <div className="p-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
            {items.map((file) => {
              const selected = selectedIds.has(file.id);
              const playable = isPlayableMedia(file);
              return (
                <div
                  key={file.id}
                  onDoubleClick={() => handleOpenItem(file)}
                  style={
                    selected
                      ? { borderColor: "var(--accent)", backgroundColor: "var(--bg-active)" }
                      : undefined
                  }
                  className="group relative rounded-xl hairline overflow-hidden transition-colors cursor-pointer bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]"
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelect(file.id);
                    }}
                    className="absolute top-2 left-2 z-10 p-1 rounded-md bg-[var(--bg-canvas)]/90 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    {selected ? (
                      <CheckSquare className="size-4" style={{ color: "var(--accent)" }} />
                    ) : (
                      <Square className="size-4 text-[var(--ink-muted)]" />
                    )}
                  </button>

                  <div
                    onClick={() => handleOpenItem(file)}
                    style={{ backgroundColor: "var(--bg-sidebar)" }}
                    className="aspect-[4/3] flex items-center justify-center overflow-hidden"
                  >
                    <ThumbnailImage file={file} />
                  </div>

                  <div className="px-2.5 py-2 flex items-center justify-between gap-1.5">
                    <div className="min-w-0">
                      <div
                        className="text-[12.5px] font-medium truncate text-[var(--ink-primary)]"
                        title={file.name}
                      >
                        {file.name}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)] tabular">
                        {file.kind === "folder" ? "文件夹" : formatBytes(file.size)}
                      </div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      {playable && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayMedia(file);
                          }}
                          title="播放"
                          style={{ color: "var(--accent)" }}
                          className="p-1 rounded-md hover:bg-[var(--bg-active)]"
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
                          className="p-1 rounded-md text-[var(--ink-muted)] hover:bg-[var(--bg-hover)]"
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
          <div className="py-5 flex justify-center">
            <button
              onClick={loadMore}
              disabled={loadingMore}
              style={{ backgroundColor: "var(--bg-surface)" }}
              className="px-5 py-1.5 rounded-lg text-[12.5px] font-medium flex items-center gap-2 hover:opacity-85"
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
          placeholder="文件夹名称"
          confirmLabel="创建"
          onClose={() => setCreateFolderOpen(false)}
          onConfirm={async (name) => {
            await teldriveApi.createFolder(name, currentFolder.id);
            toast(`已创建「${name}」`, "success");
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
            toast("已重命名", "success");
            invalidate();
          }}
        />
      )}

      {moveTarget && (
        <FolderPickerModal
          title={moveTarget.isCopy ? "复制到" : "移动到"}
          confirmLabel={moveTarget.isCopy ? "复制到此处" : "移动到此处"}
          onClose={() => setMoveTarget(null)}
          onConfirm={async (destId) => {
            if (moveTarget.isCopy) {
              await teldriveApi.copyFile(moveTarget.ids[0], destId);
              toast("已复制", "success");
            } else if (moveTarget.ids.length === 1) {
              await teldriveApi.moveFile(moveTarget.ids[0], destId);
              toast("已移动", "success");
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
