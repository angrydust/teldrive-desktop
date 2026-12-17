import { useState } from "react";
import { Search, Sun, Moon, Monitor, ArrowUpDown } from "lucide-react";
import { nativeApi } from "../api/client";
import { useAppStore } from "../stores/app-store";

export function Topbar() {
  const { config, setConfig, searchQuery, setSearchQuery, setActiveNav, uploads, downloads } =
    useAppStore();
  const [localQuery, setLocalQuery] = useState(searchQuery);

  const activeTransfers =
    uploads.filter((u) => u.status === "running" || u.status === "queued").length +
    downloads.filter((d) => d.status === "running").length;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchQuery(localQuery.trim());
    setActiveNav("search");
  };

  const cycleTheme = async () => {
    if (!config) return;
    const order: Array<"system" | "light" | "dark"> = ["system", "light", "dark"];
    const nextTheme = order[(order.indexOf(config.theme) + 1) % order.length];
    const updated = { ...config, theme: nextTheme };
    setConfig(updated);
    await nativeApi.saveConfig(updated).catch(() => undefined);
  };

  const ThemeIcon =
    config?.theme === "dark" ? Moon : config?.theme === "light" ? Sun : Monitor;

  return (
    <header className="tauri-drag h-12 shrink-0 flex items-center justify-between gap-4 px-4 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md">
      <form onSubmit={handleSearchSubmit} className="tauri-no-drag flex-1 max-w-md">
        <div className="relative">
          <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            placeholder="搜索文件名、文档、视频、图片..."
            className="w-full pl-9 pr-3 py-1.5 text-sm rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-transparent focus:border-blue-500/60 focus:bg-white dark:focus:bg-zinc-900 outline-none transition-colors text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400"
          />
        </div>
      </form>

      <div className="tauri-no-drag flex items-center gap-1.5">
        <button
          onClick={() => setActiveNav("transfers")}
          title="查看上传与下载队列"
          className="relative p-2 rounded-xl text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <ArrowUpDown className="size-4" />
          {activeTransfers > 0 && (
            <span className="absolute -top-0.5 -right-0.5 size-4 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">
              {activeTransfers}
            </span>
          )}
        </button>

        <button
          onClick={cycleTheme}
          title={`切换主题（当前：${config?.theme === "dark" ? "深色" : config?.theme === "light" ? "浅色" : "跟随系统"}）`}
          className="p-2 rounded-xl text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          <ThemeIcon className="size-4" />
        </button>
      </div>
    </header>
  );
}
