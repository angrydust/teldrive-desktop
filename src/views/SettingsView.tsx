import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Server,
  ArrowUpDown,
  PlayCircle,
  Palette,
  Radio,
  Bot as BotIcon,
  Key,
  MonitorSmartphone,
  Clock,
  CheckCircle2,
  Eye,
  EyeOff,
  FolderOpen,
  Loader2,
  Plus,
  Trash2,
  RefreshCw,
  Copy,
  Play,
  Pause,
  LogIn,
  LogOut,
  AlertTriangle,
} from "lucide-react";
import { nativeApi, teldriveApi } from "../api/client";
import type { AppConfig } from "../api/types";
import { CHUNK_SIZE_OPTIONS, formatDate } from "../lib/format";
import { useAppStore } from "../stores/app-store";

const TABS = [
  { id: "connection", label: "账号与连接", icon: Server },
  { id: "transfers", label: "上传与下载", icon: ArrowUpDown },
  { id: "player", label: "播放器设置", icon: PlayCircle },
  { id: "appearance", label: "外观", icon: Palette },
  { id: "channels", label: "频道管理", icon: Radio },
  { id: "bots", label: "Bot 管理", icon: BotIcon },
  { id: "api-keys", label: "API Keys", icon: Key },
  { id: "sessions", label: "登录会话", icon: MonitorSmartphone },
  { id: "periodic-jobs", label: "定时任务", icon: Clock },
];

export function SettingsView() {
  const queryClient = useQueryClient();
  const {
    config,
    setConfig,
    setUser,
    user,
    players,
    settingsTab,
    setSettingsTab,
    setShowLogin,
    toast,
  } = useAppStore();

  const [form, setForm] = useState<AppConfig | null>(config);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  // Remote settings local states
  const [newChannelTitle, setNewChannelTitle] = useState("");
  const [botTokensInput, setBotTokensInput] = useState("");
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKeySecret, setCreatedKeySecret] = useState<string | null>(null);

  useEffect(() => {
    if (config) setForm(config);
  }, [config]);

  const channelsQuery = useQuery({
    queryKey: ["channels"],
    queryFn: () => teldriveApi.listChannels(),
    enabled: Boolean(config?.serverUrl) && settingsTab === "channels",
  });

  const botsQuery = useQuery({
    queryKey: ["bots"],
    queryFn: () => teldriveApi.listBots(),
    enabled: Boolean(config?.serverUrl) && settingsTab === "bots",
  });

  const apiKeysQuery = useQuery({
    queryKey: ["api-keys"],
    queryFn: () => teldriveApi.listApiKeys(),
    enabled: Boolean(config?.serverUrl) && settingsTab === "api-keys",
  });

  const sessionsQuery = useQuery({
    queryKey: ["sessions"],
    queryFn: () => teldriveApi.listSessions(),
    enabled: Boolean(config?.serverUrl) && settingsTab === "sessions",
  });

  const periodicJobsQuery = useQuery({
    queryKey: ["periodic-jobs"],
    queryFn: () => teldriveApi.listPeriodicJobs(),
    enabled: Boolean(config?.serverUrl) && settingsTab === "periodic-jobs",
  });

  if (!form) return null;

  const isBearerAuth = form.authMode === "bearer" && Boolean(form.accessToken);

  const handleLogout = async () => {
    try {
      if (isBearerAuth) {
        await teldriveApi.logout().catch(() => undefined);
      }
      const cleared = await nativeApi.saveConfig({
        ...form,
        apiKey: "",
        accessToken: "",
        refreshToken: "",
      });
      setConfig(cleared);
      setUser(null, null);
      queryClient.clear();
      setShowLogin(true);
      toast("已退出登录", "info");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  const renderBearerRequiredNotice = (featureName: string, err?: unknown) => (
    <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs space-y-1 text-amber-800 dark:text-amber-200">
          <div className="font-semibold">
            {!isBearerAuth
              ? `当前为 API Key 登录，TelDrive 服务端不允许使用 API Key 访问「${featureName}」`
              : `获取${featureName}失败：${String(err)}`}
          </div>
          <p className="opacity-85">
            根据 TelDrive 服务端安全策略，Bots 管理、登录会话和 API Keys 管理必须使用 Telegram 账号会话（扫码或手机号登录）。
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setShowLogin(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium"
      >
        <LogIn className="size-3.5" />
        使用 Telegram 账号登录
      </button>
    </div>
  );

  const handleSave = async (nextForm = form) => {
    setSaving(true);
    try {
      const saved = await nativeApi.saveConfig(nextForm);
      setConfig(saved);
      toast("配置已保存", "success");
      if (saved.serverUrl) {
        try {
          const me = await teldriveApi.getMe();
          setUser(me, null);
          queryClient.invalidateQueries();
        } catch (err) {
          setUser(null, String(err));
        }
      }
    } catch (e) {
      toast(String(e), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!form.serverUrl.trim()) {
      toast("请先填写服务器地址", "error");
      return;
    }
    setTesting(true);
    try {
      const me = await teldriveApi.getMe(form.serverUrl, form.apiKey);
      toast(
        `连接成功！当前用户：${me.displayName || me.username || me.userId} (${me.role})`,
        "success",
      );
    } catch (e) {
      toast(`连接失败：${String(e)}`, "error");
    } finally {
      setTesting(false);
    }
  };

  const pickDownloadDir = async () => {
    const picked = await open({ directory: true, multiple: false });
    if (typeof picked === "string") {
      setForm({ ...form, downloadDir: picked });
    }
  };

  return (
    <div className="flex h-full overflow-hidden bg-[var(--bg-canvas)]">
      {/* Left settings sub-nav */}
      <div
        style={{ backgroundColor: "var(--bg-sidebar)" }}
        className="w-48 shrink-0 hairline-r p-2.5 space-y-0.5 overflow-y-auto"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = settingsTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setSettingsTab(t.id)}
              style={
                active
                  ? { backgroundColor: "var(--bg-active)", color: "var(--accent)" }
                  : undefined
              }
              className={`w-full flex items-center gap-2.5 px-2.5 py-[7px] rounded-lg text-[13px] transition-colors ${
                active
                  ? "font-medium"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
              }`}
            >
              <Icon className="size-4 shrink-0 opacity-85" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Right panel */}
      <div className="flex-1 overflow-y-auto p-6 max-w-3xl">
        {/* 1. Connection & API Key */}
        {settingsTab === "connection" && (
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">服务器与账号连接</h2>
                <p className="text-xs text-zinc-500 mt-1">
                  当前认证方式：
                  <span className="font-semibold text-blue-600 dark:text-blue-400 ml-1">
                    {isBearerAuth ? "Telegram 账号会话（支持全部功能）" : "API Key 认证"}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowLogin(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                >
                  <LogIn className="size-3.5" />
                  切换登录方式
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 text-xs font-medium"
                >
                  <LogOut className="size-3.5" />
                  退出登录
                </button>
              </div>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                  服务器地址 (Server URL)
                </label>
                <input
                  type="url"
                  value={form.serverUrl}
                  onChange={(e) => setForm({ ...form, serverUrl: e.target.value })}
                  placeholder="https://drive.example.com 或 http://localhost:8080"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
                  API Key (X-Api-Key)
                </label>
                <div className="relative">
                  <input
                    type={showKey ? "text" : "password"}
                    value={form.apiKey}
                    onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                    placeholder="输入你的 Teldrive API Key"
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm font-mono outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600"
                  >
                    {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              {user && (
                <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 rounded-xl">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>
                    已连接：{user.displayName || user.username || `User #${user.userId}`}（角色：
                    {user.role}）
                  </span>
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={handleTestConnection}
                  className="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium flex items-center gap-1.5"
                >
                  {testing && <Loader2 className="size-3.5 animate-spin" />}
                  测试连接
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave({ ...form, authMode: form.apiKey.trim() ? "apikey" : form.authMode })}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
                >
                  {saving ? "保存中..." : "保存配置"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 2. Upload & Download Settings */}
        {settingsTab === "transfers" && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold">上传与多线程下载设置</h2>
              <p className="text-xs text-zinc-500 mt-1">
                由 Rust 原生异步引擎驱动，支持大文件高并发分块上传与 Range 多线程下载。
              </p>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 space-y-4">
              <h3 className="text-sm font-semibold">上传参数</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1.5">
                    默认分块大小 (Chunk Size)
                  </label>
                  <select
                    value={form.uploadChunkSize}
                    onChange={(e) => setForm({ ...form, uploadChunkSize: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
                  >
                    {CHUNK_SIZE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1.5">
                    上传并发线程数：{form.uploadConcurrency} 线程
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={16}
                    value={form.uploadConcurrency}
                    onChange={(e) =>
                      setForm({ ...form, uploadConcurrency: Number(e.target.value) })
                    }
                    className="w-full mt-2 accent-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1.5">同名文件冲突策略</label>
                  <select
                    value={form.uploadConflictPolicy}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        uploadConflictPolicy: e.target.value as "rename" | "replace" | "fail",
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
                  >
                    <option value="rename">自动重命名</option>
                    <option value="replace">覆盖原文件</option>
                    <option value="fail">报错跳过</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1.5">
                    分片失败重试次数：{form.uploadRetries} 次
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={form.uploadRetries}
                    onChange={(e) => setForm({ ...form, uploadRetries: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.uploadEncryption}
                  onChange={(e) => setForm({ ...form, uploadEncryption: e.target.checked })}
                  className="size-4 accent-blue-600"
                />
                <span className="text-sm">默认开启服务端加密上传</span>
              </label>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 space-y-4">
              <h3 className="text-sm font-semibold">多线程下载参数</h3>

              <div>
                <label className="block text-xs text-zinc-500 mb-1.5">
                  下载并发线程数：{form.downloadThreads} 线程
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={1}
                    max={16}
                    value={form.downloadThreads}
                    onChange={(e) => setForm({ ...form, downloadThreads: Number(e.target.value) })}
                    className="flex-1 accent-blue-600"
                  />
                  <span className="w-10 text-center text-xs font-semibold py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                    {form.downloadThreads}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs text-zinc-500 mb-1.5">默认下载保存目录</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.downloadDir}
                    onChange={(e) => setForm({ ...form, downloadDir: e.target.value })}
                    className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
                  />
                  <button
                    type="button"
                    onClick={pickDownloadDir}
                    className="px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-xs font-medium flex items-center gap-1.5"
                  >
                    <FolderOpen className="size-4" />
                    选择目录
                  </button>
                </div>
              </div>
            </div>

            <button
              disabled={saving}
              onClick={() => handleSave()}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
            >
              {saving ? "保存中..." : "保存传输设置"}
            </button>
          </div>
        )}

        {/* 3. Player Settings */}
        {settingsTab === "player" && (
          <div className="space-y-5">
            <div>
              <h2 className="text-lg font-semibold">播放器设置</h2>
              <p className="text-xs text-zinc-500 mt-1">
                默认使用系统播放器打开媒体文件；所有外部播放器均通过本地 Rust 代理以当前下载线程数（{form.downloadThreads} 线程）并发预读加速播放。
              </p>
            </div>

            <div className="space-y-2.5">
              {players.map((p) => {
                const selected = form.preferredPlayer === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!p.available}
                    onClick={() => setForm({ ...form, preferredPlayer: p.id })}
                    className={`w-full text-left p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                      selected
                        ? "border-blue-500 bg-blue-50/50 dark:bg-blue-950/30 ring-2 ring-blue-500/20"
                        : "border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 hover:border-zinc-300 dark:hover:border-zinc-700"
                    } disabled:opacity-45 disabled:cursor-not-allowed`}
                  >
                    <div>
                      <div className="text-sm font-semibold flex items-center gap-2">
                        <span>{p.name}</span>
                        {p.available ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                            可用
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-zinc-200 dark:bg-zinc-800 text-zinc-500">
                            未检测到
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 mt-0.5">{p.description}</p>
                    </div>
                    <div
                      className={`size-4 rounded-full border-2 ${
                        selected ? "border-blue-600 bg-blue-600" : "border-zinc-300 dark:border-zinc-600"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            {form.preferredPlayer === "custom" && (
              <div>
                <label className="block text-xs text-zinc-500 mb-1.5">
                  自定义播放器路径或命令（如 /Applications/Movist Pro.app 或 /opt/homebrew/bin/mpv）
                </label>
                <input
                  type="text"
                  value={form.customPlayerCommand}
                  onChange={(e) => setForm({ ...form, customPlayerCommand: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
                />
              </div>
            )}

            <button
              disabled={saving}
              onClick={() => handleSave()}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
            >
              {saving ? "保存中..." : "保存播放器设置"}
            </button>
          </div>
        )}

        {/* 4. Appearance */}
        {settingsTab === "appearance" && (
          <div className="space-y-5">
            <h2 className="text-lg font-semibold">外观主题</h2>
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  { id: "system", label: "跟随系统" },
                  { id: "light", label: "浅色模式" },
                  { id: "dark", label: "深色模式" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    const next = { ...form, theme: item.id };
                    setForm(next);
                    handleSave(next);
                  }}
                  className={`p-4 rounded-2xl border text-sm font-medium transition-all ${
                    form.theme === item.id
                      ? "border-blue-500 bg-blue-50/50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400"
                      : "border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 5. Channels */}
        {settingsTab === "channels" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Telegram 存储频道</h2>
              <button
                onClick={async () => {
                  try {
                    await teldriveApi.syncChannels();
                    toast("已同步频道列表", "success");
                    channelsQuery.refetch();
                  } catch (e) {
                    toast(String(e), "error");
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium"
              >
                <RefreshCw className="size-3.5" /> 同步频道
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newChannelTitle.trim()) return;
                try {
                  await teldriveApi.createChannel(newChannelTitle.trim());
                  setNewChannelTitle("");
                  toast("频道已创建", "success");
                  channelsQuery.refetch();
                } catch (err) {
                  toast(String(err), "error");
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newChannelTitle}
                onChange={(e) => setNewChannelTitle(e.target.value)}
                placeholder="输入新频道名称..."
                className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
              />
              <button
                type="submit"
                className="flex items-center gap-1 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium"
              >
                <Plus className="size-3.5" /> 新建频道
              </button>
            </form>

            {channelsQuery.isLoading ? (
              <Loader2 className="size-5 animate-spin text-blue-500" />
            ) : (
              <div className="space-y-2">
                {(channelsQuery.data?.items ?? []).map((ch) => (
                  <div
                    key={ch.id}
                    className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-medium flex items-center gap-2">
                        <span>{ch.name}</span>
                        {ch.selected && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-blue-500/15 text-blue-600">
                            默认上传频道
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">
                        ID: {ch.id} · 状态：{ch.health}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!ch.selected && (
                        <button
                          onClick={() =>
                            teldriveApi
                              .selectChannel(ch.id)
                              .then(() => {
                                toast("已设为默认频道", "success");
                                channelsQuery.refetch();
                              })
                              .catch((e) => toast(String(e), "error"))
                          }
                          className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs"
                        >
                          设为默认
                        </button>
                      )}
                      <button
                        onClick={() =>
                          teldriveApi
                            .deleteChannel(ch.id)
                            .then(() => {
                              toast("已移除频道", "success");
                              channelsQuery.refetch();
                            })
                            .catch((e) => toast(String(e), "error"))
                        }
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 6. Bots */}
        {settingsTab === "bots" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Bot 管理</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => botsQuery.refetch()}
                  className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
                  title="刷新"
                >
                  <RefreshCw className="size-4" />
                </button>
                <button
                  onClick={() =>
                    teldriveApi
                      .provisionBots()
                      .then(() => {
                        toast("已触发 Bot 频道配置", "success");
                        botsQuery.refetch();
                      })
                      .catch((e) => toast(String(e), "error"))
                  }
                  className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium"
                >
                  自动配置全部 Bot
                </button>
              </div>
            </div>

            {(!isBearerAuth || botsQuery.error) &&
              renderBearerRequiredNotice("Bot 管理", botsQuery.error)}

            <div className="space-y-2">
              <textarea
                rows={3}
                value={botTokensInput}
                onChange={(e) => setBotTokensInput(e.target.value)}
                placeholder="每行输入一个 Telegram Bot Token..."
                className="w-full p-3 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-mono outline-none"
              />
              <button
                onClick={async () => {
                  const tokens = botTokensInput
                    .split(/\s+/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  if (tokens.length === 0) return;
                  try {
                    await teldriveApi.createBots(tokens);
                    setBotTokensInput("");
                    toast(`已添加 ${tokens.length} 个 Bot`, "success");
                    botsQuery.refetch();
                  } catch (e) {
                    toast(String(e), "error");
                  }
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium"
              >
                添加 Bot
              </button>
            </div>

            {botsQuery.isLoading ? (
              <Loader2 className="size-5 animate-spin text-blue-500" />
            ) : (botsQuery.data?.items?.length ?? 0) === 0 ? (
              <p className="text-xs text-zinc-400 py-4">暂无已配置的 Bot</p>
            ) : (
              <div className="space-y-2">
                {(botsQuery.data?.items ?? []).map((b) => (
                  <div
                    key={b.id}
                    className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-sm font-medium">@{b.username || b.id}</div>
                      <div className="text-xs text-zinc-400">
                        状态：{b.enabled ? "已启用" : "已禁用"} · 添加于 {formatDate(b.createdAt)}
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        teldriveApi
                          .deleteBot(b.id)
                          .then(() => botsQuery.refetch())
                          .catch((e) => toast(String(e), "error"))
                      }
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 7. API Keys */}
        {settingsTab === "api-keys" && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">API Keys 管理</h2>

            {(!isBearerAuth || apiKeysQuery.error) &&
              renderBearerRequiredNotice("API Keys 管理", apiKeysQuery.error)}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newKeyName.trim()) return;
                try {
                  const created = await teldriveApi.createApiKey(newKeyName.trim());
                  setNewKeyName("");
                  setCreatedKeySecret(created.secret);
                  toast("API Key 已创建，请立即保存", "success");
                  apiKeysQuery.refetch();
                } catch (err) {
                  toast(String(err), "error");
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="输入 Key 名称（例如 macOS Desktop）..."
                className="flex-1 px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-medium"
              >
                创建 API Key
              </button>
            </form>

            {createdKeySecret && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2">
                <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  新 API Key（仅展示这一次，请妥善复制保存）：
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 p-2 rounded-lg bg-white dark:bg-zinc-900 text-xs break-all">
                    {createdKeySecret}
                  </code>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(createdKeySecret);
                      toast("已复制 API Key", "success");
                    }}
                    className="p-2 rounded-lg bg-amber-200/70 dark:bg-amber-800"
                  >
                    <Copy className="size-4" />
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {(apiKeysQuery.data?.items ?? []).map((k) => (
                <div
                  key={k.id}
                  className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 flex items-center justify-between"
                >
                  <div>
                    <div className="text-sm font-medium">{k.name}</div>
                    <div className="text-xs text-zinc-400">
                      创建于 {formatDate(k.createdAt)}
                      {k.lastUsedAt ? ` · 最近使用 ${formatDate(k.lastUsedAt)}` : ""}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      teldriveApi
                        .revokeApiKey(k.id)
                        .then(() => apiKeysQuery.refetch())
                        .catch((e) => toast(String(e), "error"))
                    }
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 8. Sessions */}
        {settingsTab === "sessions" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">活动会话</h2>
              <button
                onClick={() => sessionsQuery.refetch()}
                className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
                title="刷新"
              >
                <RefreshCw className="size-4" />
              </button>
            </div>

            {(!isBearerAuth || sessionsQuery.error) &&
              renderBearerRequiredNotice("登录会话", sessionsQuery.error)}

            {sessionsQuery.isLoading ? (
              <Loader2 className="size-5 animate-spin text-blue-500" />
            ) : (sessionsQuery.data?.items?.length ?? 0) === 0 ? (
              <p className="text-xs text-zinc-400 py-4">暂无活动会话记录</p>
            ) : (
              <div className="space-y-2">
                {(sessionsQuery.data?.items ?? []).map((s) => (
                  <div
                    key={s.id}
                    className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 flex items-center justify-between"
                  >
                    <div>
                      <div className="text-sm font-medium">
                        {s.current ? "当前会话" : `会话 ${s.id.slice(0, 8)}`}
                      </div>
                      <div className="text-xs text-zinc-400">
                        创建于 {formatDate(s.createdAt)} · 过期于 {formatDate(s.expiresAt)}
                      </div>
                    </div>
                    {!s.current && (
                      <button
                        onClick={() =>
                          teldriveApi
                            .revokeSession(s.id)
                            .then(() => sessionsQuery.refetch())
                            .catch((e) => toast(String(e), "error"))
                        }
                        className="px-2.5 py-1 rounded-lg text-xs text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        撤销
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 9. Periodic Jobs */}
        {settingsTab === "periodic-jobs" && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">定时任务</h2>
            <div className="space-y-2">
              {(periodicJobsQuery.data?.items ?? []).map((pj) => (
                <div
                  key={pj.id}
                  className="p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-medium">{pj.kind}</div>
                    <div className="text-xs text-zinc-400">
                      Cron: {pj.cronExpression} · 状态：{pj.paused ? "已暂停" : "运行中"}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() =>
                        teldriveApi
                          .runPeriodicJob(pj.id)
                          .then(() => toast(`已触发「${pj.kind}」`, "success"))
                          .catch((e) => toast(String(e), "error"))
                      }
                      className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-xs"
                    >
                      立即运行
                    </button>
                    <button
                      onClick={() =>
                        (pj.paused
                          ? teldriveApi.resumePeriodicJob(pj.id)
                          : teldriveApi.pausePeriodicJob(pj.id)
                        )
                          .then(() => periodicJobsQuery.refetch())
                          .catch((e) => toast(String(e), "error"))
                      }
                      className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800"
                    >
                      {pj.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
