import { create } from "zustand";
import type {
  AppConfig,
  DetectedPlayer,
  DownloadTaskState,
  NavSection,
  UploadTaskState,
  UserProfile,
} from "../api/types";

export interface ToastItem {
  id: string;
  type: "info" | "success" | "error";
  message: string;
}

export interface FolderCrumb {
  id?: string;
  name: string;
}

interface AppStoreState {
  config: AppConfig | null;
  configLoaded: boolean;
  user: UserProfile | null;
  connectionError: string | null;
  players: DetectedPlayer[];

  activeNav: NavSection;
  settingsTab: string;
  showLogin: boolean;
  searchQuery: string;
  folderStack: FolderCrumb[];
  viewMode: "list" | "grid";

  uploads: UploadTaskState[];
  downloads: DownloadTaskState[];
  toasts: ToastItem[];

  setConfig: (config: AppConfig) => void;
  setUser: (user: UserProfile | null, error?: string | null) => void;
  setPlayers: (players: DetectedPlayer[]) => void;

  setActiveNav: (nav: NavSection) => void;
  setSettingsTab: (tab: string) => void;
  setShowLogin: (show: boolean) => void;
  setSearchQuery: (q: string) => void;
  setViewMode: (mode: "list" | "grid") => void;

  navigateToFolder: (crumb: FolderCrumb) => void;
  navigateToBreadcrumb: (index: number) => void;
  resetToRoot: () => void;

  setUploads: (tasks: UploadTaskState[]) => void;
  upsertUpload: (task: UploadTaskState) => void;
  setDownloads: (tasks: DownloadTaskState[]) => void;
  upsertDownload: (task: DownloadTaskState) => void;

  toast: (message: string, type?: ToastItem["type"]) => void;
  dismissToast: (id: string) => void;
}

export const useAppStore = create<AppStoreState>((set) => ({
  config: null,
  configLoaded: false,
  user: null,
  connectionError: null,
  players: [],

  activeNav: "files",
  settingsTab: "connection",
  showLogin: false,
  searchQuery: "",
  folderStack: [{ id: undefined, name: "我的文件" }],
  viewMode: "list",

  uploads: [],
  downloads: [],
  toasts: [],

  setConfig: (config) => set({ config, configLoaded: true }),
  setUser: (user, error = null) => set({ user, connectionError: error }),
  setPlayers: (players) => set({ players }),

  setActiveNav: (activeNav) => set({ activeNav }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
  setShowLogin: (showLogin) => set({ showLogin }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setViewMode: (viewMode) => set({ viewMode }),

  navigateToFolder: (crumb) =>
    set((s) => ({
      activeNav: "files",
      folderStack: [...s.folderStack, crumb],
    })),
  navigateToBreadcrumb: (index) =>
    set((s) => ({
      activeNav: "files",
      folderStack: s.folderStack.slice(0, index + 1),
    })),
  resetToRoot: () =>
    set({
      activeNav: "files",
      folderStack: [{ id: undefined, name: "我的文件" }],
    }),

  setUploads: (uploads) => set({ uploads }),
  upsertUpload: (task) =>
    set((s) => {
      const idx = s.uploads.findIndex((t) => t.id === task.id);
      if (idx >= 0) {
        const copy = [...s.uploads];
        copy[idx] = task;
        return { uploads: copy };
      }
      return { uploads: [task, ...s.uploads] };
    }),

  setDownloads: (downloads) => set({ downloads }),
  upsertDownload: (task) =>
    set((s) => {
      const idx = s.downloads.findIndex((t) => t.id === task.id);
      if (idx >= 0) {
        const copy = [...s.downloads];
        copy[idx] = task;
        return { downloads: copy };
      }
      return { downloads: [task, ...s.downloads] };
    }),

  toast: (message, type = "info") => {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, message, type }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3800);
  },
  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
