import { useEffect, useState } from "react";
import { X, Folder, ChevronRight, Copy, Trash2, Link2, Lock, Loader2 } from "lucide-react";
import { teldriveApi } from "../api/client";
import type { FileEntry, ShareSummary } from "../api/types";
import { formatBytes, formatDate } from "../lib/format";
import { useAppStore } from "../stores/app-store";

/* ===== 1. Simple Text Prompt Modal (Create Folder / Rename) ===== */
export function NamePromptModal({
  title,
  placeholder,
  initialValue = "",
  confirmLabel = "确认",
  onConfirm,
  onClose,
}: {
  title: string;
  placeholder: string;
  initialValue?: string;
  confirmLabel?: string;
  onConfirm: (value: string) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    setSubmitting(true);
    try {
      await onConfirm(value.trim());
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold">{title}</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X className="size-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            autoFocus
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:border-blue-500 outline-none text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting || !value.trim()}
              className="px-4 py-2 rounded-xl text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white"
            >
              {submitting ? "处理中..." : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ===== 2. Folder Picker Modal (Move / Copy) ===== */
export function FolderPickerModal({
  title,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  confirmLabel: string;
  onConfirm: (destinationParentId?: string) => Promise<void>;
  onClose: () => void;
}) {
  const [stack, setStack] = useState<Array<{ id?: string; name: string }>>([
    { id: undefined, name: "根目录" },
  ]);
  const [folders, setFolders] = useState<FileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const current = stack[stack.length - 1];

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    teldriveApi
      .listFiles({
        parentId: current.id,
        kind: "folder",
        status: "active",
        sort: "name",
        order: "asc",
        limit: 200,
      })
      .then((res) => {
        if (!cancelled) setFolders(res.items || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [current.id]);

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirm(current.id);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col max-h-[75vh]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <h3 className="text-base font-semibold">{title}</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X className="size-4" />
          </button>
        </div>

        {/* Breadcrumbs */}
        <div className="px-5 py-2.5 bg-zinc-50 dark:bg-zinc-950/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-1 text-xs overflow-x-auto">
          {stack.map((c, idx) => (
            <div key={idx} className="flex items-center gap-1 shrink-0">
              {idx > 0 && <ChevronRight className="size-3.5 text-zinc-400" />}
              <button
                onClick={() => setStack(stack.slice(0, idx + 1))}
                className={`px-1.5 py-0.5 rounded-md hover:bg-zinc-200/70 dark:hover:bg-zinc-800 ${
                  idx === stack.length - 1 ? "font-semibold text-blue-600 dark:text-blue-400" : "text-zinc-600 dark:text-zinc-400"
                }`}
              >
                {c.name}
              </button>
            </div>
          ))}
        </div>

        {/* Folder list */}
        <div className="flex-1 overflow-y-auto p-3 min-h-[220px]">
          {loading ? (
            <div className="flex items-center justify-center h-40">
              <Loader2 className="size-5 animate-spin text-zinc-400" />
            </div>
          ) : folders.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-xs text-zinc-400">
              此目录下没有子文件夹
            </div>
          ) : (
            <div className="space-y-1">
              {folders.map((f) => (
                <button
                  key={f.id}
                  onDoubleClick={() => setStack([...stack, { id: f.id, name: f.name }])}
                  onClick={() => setStack([...stack, { id: f.id, name: f.name }])}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-left text-sm transition-colors"
                >
                  <Folder className="size-4 text-amber-500 fill-amber-500/20 shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  <ChevronRight className="size-4 text-zinc-400" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <span className="text-xs text-zinc-500 truncate">
            目标位置：{stack.map((s) => s.name).join(" / ")}
          </span>
          <div className="flex gap-2 shrink-0">
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl text-sm text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              取消
            </button>
            <button
              disabled={submitting}
              onClick={handleConfirm}
              className="px-4 py-1.5 rounded-xl text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white"
            >
              {submitting ? "处理中..." : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ===== 3. Share Management Modal ===== */
export function ShareModal({ file, onClose }: { file: FileEntry; onClose: () => void }) {
  const { toast } = useAppStore();
  const [shares, setShares] = useState<ShareSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [password, setPassword] = useState("");
  const [expiresDays, setExpiresDays] = useState("");
  const [creating, setCreating] = useState(false);
  const [latestUrl, setLatestUrl] = useState<string | null>(null);

  const loadShares = async () => {
    setLoading(true);
    try {
      const res = await teldriveApi.listFileShares(file.id);
      setShares(res.items || []);
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadShares();
  }, [file.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      let expiresAt: string | undefined;
      if (expiresDays && Number(expiresDays) > 0) {
        expiresAt = new Date(Date.now() + Number(expiresDays) * 86400_000).toISOString();
      }
      const created = await teldriveApi.createShare(file.id, {
        password: password.trim() || undefined,
        expiresAt,
        permission: "read",
      });
      setPassword("");
      setExpiresDays("");
      setLatestUrl(created.publicUrl);
      navigator.clipboard.writeText(created.publicUrl).catch(() => undefined);
      toast("分享链接已创建并复制到剪贴板", "success");
      await loadShares();
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    try {
      await teldriveApi.revokeShare(shareId);
      toast("已撤销分享链接", "success");
      await loadShares();
    } catch (e) {
      toast(String(e), "error");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="min-w-0">
            <h3 className="text-base font-semibold">分享管理</h3>
            <p className="text-xs text-zinc-500 truncate">{file.name}</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950/60 border border-zinc-200/80 dark:border-zinc-800 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">访问密码（可选）</label>
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="留空则公开访问"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-500 mb-1">有效天数（可选）</label>
              <input
                type="number"
                min={1}
                value={expiresDays}
                onChange={(e) => setExpiresDays(e.target.value)}
                placeholder="留空则永久有效"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs outline-none focus:border-blue-500"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={creating}
            className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium flex items-center justify-center gap-1.5"
          >
            <Link2 className="size-3.5" />
            {creating ? "创建中..." : "生成新分享链接"}
          </button>
        </form>

        {latestUrl && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2 text-xs">
            <span className="font-mono truncate flex-1 text-emerald-800 dark:text-emerald-200">
              {latestUrl}
            </span>
            <button
              onClick={() => {
                navigator.clipboard.writeText(latestUrl);
                toast("已复制链接", "success");
              }}
              className="p-1.5 rounded-lg bg-emerald-200/60 dark:bg-emerald-800"
            >
              <Copy className="size-3.5" />
            </button>
          </div>
        )}

        <div className="space-y-2 max-h-60 overflow-y-auto">
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="size-5 animate-spin text-zinc-400" />
            </div>
          ) : shares.length === 0 ? (
            <p className="text-center text-xs text-zinc-400 py-6">暂无分享链接</p>
          ) : (
            shares.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                    {s.passwordProtected && <Lock className="size-3 text-amber-500 shrink-0" />}
                    <span>权限：{s.permission} · 已下载 {s.downloadCount} 次</span>
                  </div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    创建于 {formatDate(s.createdAt)} · 到期：{s.expiresAt ? formatDate(s.expiresAt) : "永久"}
                  </div>
                </div>
                <button
                  onClick={() => handleRevoke(s.id)}
                  className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/60 text-red-500"
                  title="撤销分享"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ===== 4. File Details Modal ===== */
export function FileDetailsModal({ file, onClose }: { file: FileEntry; onClose: () => void }) {
  const rows: Array<[string, string]> = [
    ["名称", file.name],
    ["ID", file.id],
    ["类型", file.kind === "folder" ? "文件夹" : file.mimeType || "文件"],
    ["大小", file.kind === "folder" ? "-" : formatBytes(file.size)],
    ["加密状态", file.encryption ? "已加密" : "未加密"],
    ["状态", file.status],
    ["路径", file.parentPath || "/"],
    ["创建时间", formatDate(file.createdAt)],
    ["更新时间", formatDate(file.updatedAt)],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold">文件详情</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X className="size-4" />
          </button>
        </div>
        <dl className="space-y-2.5 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4 border-b border-zinc-100 dark:border-zinc-800/80 pb-2">
              <dt className="text-zinc-500 shrink-0">{k}</dt>
              <dd className="text-right font-medium break-all text-zinc-800 dark:text-zinc-200">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
