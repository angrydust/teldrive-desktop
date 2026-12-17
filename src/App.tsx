import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { useQueryClient } from "@tanstack/react-query";
import { nativeApi, teldriveApi } from "./api/client";
import type { DownloadTaskState, UploadTaskState } from "./api/types";
import { Sidebar } from "./components/Sidebar";
import { Topbar } from "./components/Topbar";
import { Toaster } from "./components/Toaster";
import { LoginView } from "./components/LoginView";
import { useAppStore } from "./stores/app-store";
import { FileBrowserView } from "./views/FileBrowserView";
import { SearchView } from "./views/SearchView";
import { SharedView } from "./views/SharedView";
import { TrashView } from "./views/TrashView";
import { StorageView } from "./views/StorageView";
import { TasksView } from "./views/TasksView";
import { TransfersView } from "./views/TransfersView";
import { SettingsView } from "./views/SettingsView";

export default function App() {
  const queryClient = useQueryClient();
  const {
    config,
    configLoaded,
    user,
    activeNav,
    showLogin,
    setConfig,
    setUser,
    setPlayers,
    setUploads,
    upsertUpload,
    setDownloads,
    upsertDownload,
    setActiveNav,
    setShowLogin,
  } = useAppStore();

  // Apply theme class
  useEffect(() => {
    const theme = config?.theme ?? "system";
    const root = document.documentElement;
    const apply = () => {
      const dark =
        theme === "dark" ||
        (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.classList.toggle("dark", dark);
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [config?.theme]);

  // Bootstrap config, players, active transfers, and Tauri events
  useEffect(() => {
    let unlistenUpload: (() => void) | undefined;
    let unlistenDownload: (() => void) | undefined;

    (async () => {
      const [cfg, detectedPlayers, uploads, downloads] = await Promise.all([
        nativeApi.getConfig(),
        nativeApi.listPlayers(),
        nativeApi.listUploads(),
        nativeApi.listDownloads(),
      ]);
      setConfig(cfg);
      setPlayers(detectedPlayers);
      setUploads(uploads);
      setDownloads(downloads);

      const hasCreds = Boolean(cfg.serverUrl && (cfg.accessToken || cfg.apiKey));
      if (hasCreds) {
        try {
          const me = await teldriveApi.getMe();
          setUser(me, null);
        } catch (err) {
          setUser(null, String(err));
          setShowLogin(true);
        }
      } else {
        setShowLogin(true);
      }

      unlistenUpload = await listen<UploadTaskState>("upload-progress", (e) => {
        upsertUpload(e.payload);
      });
      unlistenDownload = await listen<DownloadTaskState>("download-progress", (e) => {
        upsertDownload(e.payload);
      });
    })();

    return () => {
      unlistenUpload?.();
      unlistenDownload?.();
    };
  }, []);

  if (configLoaded && showLogin) {
    return (
      <div className="h-screen w-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 overflow-hidden">
        <LoginView
          onSuccess={() => {
            setShowLogin(false);
            setActiveNav("files");
            queryClient.invalidateQueries();
          }}
          onCancel={user ? () => setShowLogin(false) : undefined}
        />
        <Toaster />
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 overflow-hidden">
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <Topbar />

        <main className="flex-1 min-h-0 overflow-hidden">
          {activeNav === "files" ? (
            <FileBrowserView mode="files" />
          ) : activeNav === "starred" ? (
            <FileBrowserView mode="starred" />
          ) : activeNav === "search" ? (
            <SearchView />
          ) : activeNav === "shared" ? (
            <SharedView mode="shared" />
          ) : activeNav === "shared-with-me" ? (
            <SharedView mode="shared-with-me" />
          ) : activeNav === "trash" ? (
            <TrashView />
          ) : activeNav === "storage" ? (
            <StorageView />
          ) : activeNav === "tasks" ? (
            <TasksView />
          ) : activeNav === "transfers" ? (
            <TransfersView />
          ) : (
            <SettingsView />
          )}
        </main>
      </div>

      <Toaster />
    </div>
  );
}
