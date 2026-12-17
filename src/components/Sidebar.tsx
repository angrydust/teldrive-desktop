import {
  Folder,
  Star,
  Search,
  Share2,
  Users,
  Trash2,
  HardDrive,
  ListTodo,
  ArrowUpDown,
  Settings,
  Cloud,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { NavSection } from "../api/types";
import { useAppStore } from "../stores/app-store";

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function Sidebar() {
  const { activeNav, setActiveNav, resetToRoot, uploads, downloads, user, config } = useAppStore();

  const activeTransfers =
    uploads.filter((u) => u.status === "running" || u.status === "queued").length +
    downloads.filter((d) => d.status === "running").length;

  const primaryItems: NavItem[] = [
    { id: "files", label: "我的文件", icon: Folder },
    { id: "starred", label: "已收藏", icon: Star },
    { id: "search", label: "全局搜索", icon: Search },
    { id: "shared", label: "我的分享", icon: Share2 },
    { id: "shared-with-me", label: "共享给我", icon: Users },
    { id: "trash", label: "回收站", icon: Trash2 },
  ];

  const systemItems: NavItem[] = [
    { id: "transfers", label: "传输队列", icon: ArrowUpDown, badge: activeTransfers },
    { id: "storage", label: "存储统计", icon: HardDrive },
    { id: "tasks", label: "后台任务", icon: ListTodo },
    { id: "settings", label: "设置", icon: Settings },
  ];

  const handleSelect = (id: NavSection) => {
    if (id === "files" && activeNav === "files") {
      resetToRoot();
    } else {
      setActiveNav(id);
    }
  };

  return (
    <aside className="w-60 shrink-0 h-full flex flex-col border-r border-zinc-200/80 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-zinc-900/60 select-none">
      {/* macOS Overlay titlebar drag area */}
      <div className="tauri-drag h-11 flex items-center pl-20 pr-4 pt-1">
        <div className="flex items-center gap-2">
          <div className="size-6 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-sm">
            <Cloud className="size-3.5 text-white" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-zinc-900 dark:text-zinc-100">
            TelDrive
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-2 space-y-5">
        <nav className="space-y-0.5">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                  active
                    ? "bg-blue-500/12 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400"
                    : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
                }`}
              >
                <Icon className="size-4 shrink-0" />
                <span className="flex-1 text-left truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-zinc-200/80 dark:border-zinc-800/80 pt-3">
          <p className="px-3 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            工具与管理
          </p>
          <nav className="space-y-0.5">
            {systemItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelect(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                    active
                      ? "bg-blue-500/12 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400"
                      : "text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
                  }`}
                >
                  <Icon className="size-4 shrink-0" />
                  <span className="flex-1 text-left truncate">{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded-full bg-blue-600 text-white leading-none">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Bottom connection status card */}
      <div className="p-3 border-t border-zinc-200/80 dark:border-zinc-800/80">
        <button
          onClick={() => {
            useAppStore.getState().setSettingsTab("connection");
            setActiveNav("settings");
          }}
          className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60 transition-colors text-left"
        >
          <div
            className={`size-8 rounded-full flex items-center justify-center shrink-0 ${
              user
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
            }`}
          >
            {user ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold truncate text-zinc-800 dark:text-zinc-200">
              {user ? user.displayName || user.username || `User #${user.userId}` : "未连接服务器"}
            </div>
            <div className="text-[11px] truncate text-zinc-500 dark:text-zinc-400">
              {config?.serverUrl || "点击配置地址与 API Key"}
            </div>
          </div>
        </button>
      </div>
    </aside>
  );
}
