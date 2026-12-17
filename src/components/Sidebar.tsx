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
    { id: "search", label: "搜索", icon: Search },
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

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = activeNav === item.id;
    return (
      <button
        key={item.id}
        onClick={() => handleSelect(item.id)}
        style={active ? { backgroundColor: "var(--bg-active)", color: "var(--accent)" } : undefined}
        className={`w-full flex items-center gap-2.5 px-2.5 py-[7px] rounded-lg text-[13px] transition-colors ${
          active
            ? "font-medium"
            : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
        }`}
      >
        <Icon className="size-[15px] shrink-0 opacity-85" />
        <span className="flex-1 text-left truncate">{item.label}</span>
        {item.badge !== undefined && item.badge > 0 && (
          <span
            style={{ backgroundColor: "var(--accent)" }}
            className="tabular px-1.5 py-0.5 text-[11px] font-medium rounded-full text-white leading-none"
          >
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  const initials = (user?.displayName || user?.username || "TD").slice(0, 2).toUpperCase();
  const isBearer = config?.authMode === "bearer" && Boolean(config?.accessToken);

  return (
    <aside
      style={{ backgroundColor: "var(--bg-sidebar)" }}
      className="w-[228px] shrink-0 h-full flex flex-col hairline-r select-none"
    >
      {/* macOS titlebar drag strip */}
      <div className="tauri-drag h-12 flex items-center pl-[78px] pr-3 pt-0.5">
        <div className="flex items-center gap-2">
          <div
            style={{ backgroundColor: "var(--accent)" }}
            className="size-5 rounded-[6px] flex items-center justify-center"
          >
            <Cloud className="size-3 text-white" />
          </div>
          <span className="font-semibold text-[13.5px] tracking-[-0.01em] text-[var(--ink-primary)]">
            TelDrive
          </span>
        </div>
      </div>

      {/* Navigation */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-5">
        <nav className="space-y-0.5">{primaryItems.map(renderItem)}</nav>
        <div className="hairline-t pt-3">
          <nav className="space-y-0.5">{systemItems.map(renderItem)}</nav>
        </div>
      </div>

      {/* Account footer */}
      <div className="p-2.5 hairline-t">
        <button
          onClick={() => {
            useAppStore.getState().setSettingsTab("connection");
            setActiveNav("settings");
          }}
          className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-[var(--bg-hover)] transition-colors text-left"
        >
          <div
            className="size-7 rounded-full flex items-center justify-center shrink-0 text-[11px] font-semibold tracking-tight"
            style={{
              backgroundColor: user ? "var(--bg-active)" : "var(--bg-surface)",
              color: user ? "var(--accent)" : "var(--ink-muted)",
            }}
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium truncate text-[var(--ink-primary)] leading-tight">
              {user ? user.displayName || user.username || `User #${user.userId}` : "未连接"}
            </div>
            <div className="text-[11px] truncate text-[var(--ink-muted)] mt-0.5">
              {user ? (isBearer ? "Telegram 会话" : "API Key") : "点击配置连接"}
            </div>
          </div>
          <span
            className={`size-1.5 rounded-full shrink-0 ${
              user ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
        </button>
      </div>
    </aside>
  );
}
