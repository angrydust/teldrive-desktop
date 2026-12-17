import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Upload, X, FilePlus, Trash2, Shield } from "lucide-react";
import { nativeApi } from "../api/client";
import { CHUNK_SIZE_OPTIONS } from "../lib/format";
import { useAppStore } from "../stores/app-store";

interface Props {
  parentId?: string;
  folderName: string;
  onClose: () => void;
  onStarted: () => void;
}

export function UploadDialog({ parentId, folderName, onClose, onStarted }: Props) {
  const { config, upsertUpload, toast } = useAppStore();
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [chunkSize, setChunkSize] = useState<number>(
    config?.uploadChunkSize ?? 32 * 1024 * 1024,
  );
  const [concurrency, setConcurrency] = useState<number>(config?.uploadConcurrency ?? 4);
  const [encryption, setEncryption] = useState<boolean>(config?.uploadEncryption ?? false);
  const [conflictPolicy, setConflictPolicy] = useState<"rename" | "replace" | "fail">(
    config?.uploadConflictPolicy ?? "rename",
  );
  const [starting, setStarting] = useState(false);

  const pickFiles = async () => {
    const picked = await open({ multiple: true, directory: false });
    if (!picked) return;
    const list = Array.isArray(picked) ? picked : [picked];
    setSelectedPaths((prev) => Array.from(new Set([...prev, ...list])));
  };

  const handleStart = async () => {
    if (selectedPaths.length === 0) return;
    setStarting(true);
    try {
      for (const filePath of selectedPaths) {
        const task = await nativeApi.startUpload({
          filePath,
          parentId,
          chunkSize,
          concurrency,
          encryption,
          conflictPolicy,
        });
        upsertUpload(task);
      }
      toast(`已加入 ${selectedPaths.length} 个上传任务`, "success");
      onStarted();
      onClose();
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h3 className="text-base font-semibold">上传文件</h3>
            <p className="text-xs text-zinc-500">目标目录：{folderName}</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* File picker area */}
          <button
            type="button"
            onClick={pickFiles}
            className="w-full py-6 px-4 rounded-2xl border-2 border-dashed border-zinc-300 dark:border-zinc-700 hover:border-blue-500 dark:hover:border-blue-500 bg-zinc-50/70 dark:bg-zinc-950/40 flex flex-col items-center gap-2 transition-colors"
          >
            <FilePlus className="size-7 text-blue-500" />
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
              点击选择本地文件（支持多选）
            </span>
            <span className="text-xs text-zinc-400">
              由 Rust 原生多线程分块上传，无大文件内存限制
            </span>
          </button>

          {selectedPaths.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 p-2.5 border border-zinc-200/80 dark:border-zinc-800">
              {selectedPaths.map((p) => (
                <div
                  key={p}
                  className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/60 dark:border-zinc-800"
                >
                  <span className="truncate flex-1 text-zinc-700 dark:text-zinc-200" title={p}>
                    {p.split("/").pop() || p}
                  </span>
                  <button
                    onClick={() => setSelectedPaths((prev) => prev.filter((x) => x !== p))}
                    className="text-zinc-400 hover:text-red-500"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Upload parameters: Chunk Size & Concurrency */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                分块大小 (Chunk Size)
              </label>
              <select
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
              >
                {CHUNK_SIZE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                并发线程数：{concurrency} 线程
              </label>
              <div className="flex items-center gap-2 pt-1.5">
                <input
                  type="range"
                  min={1}
                  max={16}
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value))}
                  className="flex-1 accent-blue-600"
                />
                <span className="w-7 text-center text-xs font-semibold px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800">
                  {concurrency}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                同名冲突策略
              </label>
              <select
                value={conflictPolicy}
                onChange={(e) => setConflictPolicy(e.target.value as "rename" | "replace" | "fail")}
                className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
              >
                <option value="rename">自动重命名</option>
                <option value="replace">覆盖原文件</option>
                <option value="fail">报错跳过</option>
              </select>
            </div>

            <label className="flex items-center gap-2.5 pt-5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={encryption}
                onChange={(e) => setEncryption(e.target.checked)}
                className="size-4 rounded accent-blue-600"
              />
              <Shield className="size-4 text-zinc-500" />
              <span className="text-sm text-zinc-700 dark:text-zinc-300">服务端加密存储</span>
            </label>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            取消
          </button>
          <button
            disabled={starting || selectedPaths.length === 0}
            onClick={handleStart}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white"
          >
            <Upload className="size-4" />
            {starting ? "启动中..." : `开始上传 (${selectedPaths.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
