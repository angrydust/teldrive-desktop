import { useEffect, useRef, useState } from "react";
import { Search, Sun, Moon, Monitor, ArrowUpDown } from "lucide-react";
import { nativeApi } from "../api/client";
import { useAppStore } from "../stores/app-store";

export function Topbar() {
  const { config, setConfig, searchQuery, setSearchQuery, setActiveNav, uploads, downloads } =
    useAppStore();
  const [localQuery, setLocalQuery] = useState(searchQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  const activeTransfers =
    uploads.filter((u) => u.status === "running" || u.status === "queued").length +
    downloads.filter((d) => d.status === "running").length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
    <header
      style={{ backgroundColor: "var(--bg-canvas)" }}
      className="tauri-drag h-12 shrink-0 flex items-center justify-between gap-4 px-5 hairline-b"
    >
      <form onSubmit={handleSearchSubmit} className="tauri-no-drag flex-1 max-w-sm">
        <div className="relative flex items-center">
          <Search className="size-3.5 absolute left-3 text-[var(--ink-muted)] pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            placeholder="搜索文件..."
            style={{ backgroundColor: "var(--bg-surface)" }}
            className="w-full pl-8 pr-12 py-1.5 text-[13px] rounded-lg border border-transparent focus:border-[var(--accent)] focus:bg-[var(--bg-canvas)] outline-none transition-colors text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
          />
          <kbd className="absolute right-2.5 px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-canvas)] text-[var(--ink-muted)] hairline pointer-events-none">
            ⌘K
          </kbd>
        </div>
      </form>

      <div className="tauri-no-drag flex items-center gap-1">
        <button
          onClick={() => setActiveNav("transfers")}
          title="传输队列"
          className="relative p-1.5 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors"
        >
          <ArrowUpDown className="size-4" />
          {activeTransfers > 0 && (
            <span
              style={{ backgroundColor: "var(--accent)" }}
              className="tabular absolute -top-0.5 -right-0.5 size-4 rounded-full text-white text-[10px] font-semibold flex items-center justify-center"
            >
              {activeTransfers}
            </span>
          )}
        </button>

        <button
          onClick={cycleTheme}
          title={`主题：${config?.theme === "dark" ? "深色" : config?.theme === "light" ? "浅色" : "跟随系统"}`}
          className="p-1.5 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors"
        >
          <ThemeIcon className="size-4" />
        </button>
      </div>
    </header>
  );
}
