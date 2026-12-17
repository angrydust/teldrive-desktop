import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Cloud,
  QrCode,
  Phone,
  KeyRound,
  Loader2,
  RefreshCw,
  Eye,
  EyeOff,
  Lock,
} from "lucide-react";
import { nativeApi, teldriveApi } from "../api/client";
import type { AppConfig, TokenPair } from "../api/types";
import { useAppStore } from "../stores/app-store";

type LoginTab = "qr" | "phone" | "apikey";

function isTokenPair(res: unknown): res is TokenPair {
  return Boolean(res && typeof res === "object" && "accessToken" in res && "refreshToken" in res);
}

export function LoginView({
  onSuccess,
  onCancel,
}: {
  onSuccess: () => void;
  onCancel?: () => void;
}) {
  const { config, setConfig, setUser, toast } = useAppStore();
  const [serverUrl, setServerUrl] = useState(config?.serverUrl || "");
  const [tab, setTab] = useState<LoginTab>("qr");

  const [qrFlowId, setQrFlowId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrNeedPassword, setQrNeedPassword] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  const [phoneNumber, setPhoneNumber] = useState("+86");
  const [phoneFlowId, setPhoneFlowId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [phoneStep, setPhoneStep] = useState<"phone" | "code" | "password">("phone");

  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [apiKey, setApiKey] = useState(config?.apiKey || "");
  const [showApiKey, setShowApiKey] = useState(false);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const finishBearerLogin = async (pair: TokenPair) => {
    stopPolling();
    const baseCfg: AppConfig = config ?? (await nativeApi.getConfig());
    const nextCfg: AppConfig = {
      ...baseCfg,
      serverUrl: serverUrl.trim().replace(/\/+$/, ""),
      authMode: "bearer",
      accessToken: pair.accessToken,
      refreshToken: pair.refreshToken,
    };
    const saved = await nativeApi.saveConfig(nextCfg);
    setConfig(saved);
    const me = await teldriveApi.getMe();
    setUser(me, null);
    toast(`已登录：${me.displayName || me.username || `User #${me.userId}`}`, "success");
    onSuccess();
  };

  const startQrLogin = async () => {
    const cleanUrl = serverUrl.trim().replace(/\/+$/, "");
    if (!cleanUrl) {
      toast("请先填写服务器地址", "error");
      return;
    }
    stopPolling();
    setQrLoading(true);
    setQrNeedPassword(false);
    setPassword("");
    try {
      const res = await teldriveApi.telegramQrStart(cleanUrl);
      setQrFlowId(res.flowId);
      if (res.qrUrl) {
        const img = await QRCode.toDataURL(res.qrUrl, {
          width: 220,
          margin: 2,
          color: { dark: "#14181f", light: "#ffffff" },
        });
        setQrDataUrl(img);
      }

      let inFlight = false;
      pollTimerRef.current = window.setInterval(async () => {
        if (inFlight) return;
        inFlight = true;
        try {
          const poll = await teldriveApi.telegramQrPoll(cleanUrl, res.flowId);
          if (isTokenPair(poll)) {
            await finishBearerLogin(poll);
          } else if (poll.state === "password_required") {
            stopPolling();
            setQrNeedPassword(true);
          } else if (poll.qrUrl) {
            const refreshed = await QRCode.toDataURL(poll.qrUrl, {
              width: 220,
              margin: 2,
              color: { dark: "#14181f", light: "#ffffff" },
            });
            setQrDataUrl(refreshed);
          }
        } catch (err) {
          stopPolling();
          toast(`扫码轮询已停止：${String(err)}`, "error");
        } finally {
          inFlight = false;
        }
      }, 2200);
    } catch (e) {
      toast(`获取二维码失败：${String(e)}`, "error");
    } finally {
      setQrLoading(false);
    }
  };

  const handlePhoneStart = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = serverUrl.trim().replace(/\/+$/, "");
    if (!cleanUrl) {
      toast("请先填写服务器地址", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await teldriveApi.telegramPhoneStart(cleanUrl, phoneNumber.trim());
      setPhoneFlowId(res.flowId);
      setPhoneStep("code");
      toast("验证码已发送至 Telegram", "success");
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneFlowId || !code.trim()) return;
    setSubmitting(true);
    try {
      const res = await teldriveApi.telegramVerifyCode(
        serverUrl.trim().replace(/\/+$/, ""),
        phoneFlowId,
        code.trim(),
      );
      if (isTokenPair(res)) {
        await finishBearerLogin(res);
      } else if (res.passwordRequired) {
        setPhoneStep("password");
        toast("请输入两步验证密码", "info");
      }
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeFlow = tab === "qr" ? qrFlowId : phoneFlowId;
    if (!activeFlow || !password) return;
    setSubmitting(true);
    try {
      const pair = await teldriveApi.telegramVerifyPassword(
        serverUrl.trim().replace(/\/+$/, ""),
        activeFlow,
        password,
      );
      await finishBearerLogin(pair);
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleApiKeyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = serverUrl.trim().replace(/\/+$/, "");
    if (!cleanUrl || !apiKey.trim()) {
      toast("请填写服务器地址与 API Key", "error");
      return;
    }
    setSubmitting(true);
    try {
      const me = await teldriveApi.getMe(cleanUrl, apiKey.trim());
      const baseCfg: AppConfig = config ?? (await nativeApi.getConfig());
      const saved = await nativeApi.saveConfig({
        ...baseCfg,
        serverUrl: cleanUrl,
        authMode: "apikey",
        apiKey: apiKey.trim(),
      });
      setConfig(saved);
      setUser(me, null);
      toast(`已连接：${me.displayName || me.username || `User #${me.userId}`}`, "success");
      onSuccess();
    } catch (err) {
      toast(`连接失败：${String(err)}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-full w-full grid grid-cols-1 lg:grid-cols-[400px_1fr] bg-[var(--bg-canvas)]">
      <div className="tauri-drag fixed top-0 left-0 right-0 h-10 z-20" />

      {/* Left architectural brand panel */}
      <section className="hidden lg:flex flex-col justify-between p-10 pt-16 bg-[#0F172A] text-white select-none relative overflow-hidden">
        <div
          className="absolute -bottom-32 -left-24 size-96 rounded-full opacity-20 blur-3xl pointer-events-none"
          style={{ backgroundColor: "#0066FF" }}
        />

        <div className="flex items-center gap-2.5 relative z-10">
          <div className="size-8 rounded-lg bg-[#0066FF] flex items-center justify-center">
            <Cloud className="size-4 text-white" />
          </div>
          <span className="font-semibold text-base tracking-[-0.015em]">TelDrive</span>
        </div>

        <div className="space-y-4 relative z-10">
          <h1 className="text-[28px] font-semibold tracking-[-0.025em] leading-[1.2]">
            你的 Telegram 云盘，原生桌面体验。
          </h1>
          <p className="text-[13.5px] leading-relaxed text-slate-400">
            Rust 多线程分块上传与 Range 并发下载，支持系统播放器多线程流式播放，完整管理频道、分享与存储。
          </p>
        </div>

        <div className="space-y-2.5 text-[12.5px] text-slate-400 relative z-10 border-t border-white/10 pt-5">
          <div className="flex items-center justify-between">
            <span>上传引擎</span>
            <span className="text-slate-200 tabular">自定义分块 / 1–16 并发</span>
          </div>
          <div className="flex items-center justify-between">
            <span>下载与播放</span>
            <span className="text-slate-200 tabular">多线程 Range 预读加速</span>
          </div>
          <div className="flex items-center justify-between">
            <span>认证方式</span>
            <span className="text-slate-200">Telegram 会话 / API Key</span>
          </div>
        </div>
      </section>

      {/* Right clean auth workspace */}
      <section className="flex items-center justify-center p-8 overflow-y-auto">
        <div className="w-full max-w-[380px] space-y-6">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
              连接到服务器
            </h2>
            <p className="text-[13px] text-[var(--ink-muted)]">
              输入你的 TelDrive 实例地址并选择登录方式。
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[12.5px] font-medium text-[var(--ink-secondary)]">
              服务器地址
            </label>
            <input
              type="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://drive.example.com"
              style={{ backgroundColor: "var(--bg-surface)" }}
              className="w-full px-3.5 py-2.5 rounded-lg text-[13.5px] border border-transparent focus:border-[var(--accent)] focus:bg-[var(--bg-canvas)] outline-none transition-colors"
            />
          </div>

          {/* Method segmented control */}
          <div
            style={{ backgroundColor: "var(--bg-surface)" }}
            className="grid grid-cols-3 p-1 rounded-lg text-[12.5px] font-medium"
          >
            {(
              [
                { id: "qr", label: "扫码登录", icon: QrCode },
                { id: "phone", label: "手机号", icon: Phone },
                { id: "apikey", label: "API Key", icon: KeyRound },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    stopPolling();
                  }}
                  style={active ? { backgroundColor: "var(--bg-canvas)", color: "var(--ink-primary)" } : undefined}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md transition-all ${
                    active ? "shadow-xs" : "text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  }`}
                >
                  <Icon className="size-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* QR Login */}
          {tab === "qr" && (
            <div className="space-y-4">
              {qrNeedPassword ? (
                <form onSubmit={handleVerifyPassword} className="space-y-3">
                  <div className="flex items-center gap-2 text-[12.5px] text-amber-700 dark:text-amber-300 bg-amber-500/10 p-3 rounded-lg">
                    <Lock className="size-4 shrink-0" />
                    <span>请输入 Telegram 两步验证密码以完成登录</span>
                  </div>
                  <input
                    type="password"
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="两步验证密码"
                    style={{ backgroundColor: "var(--bg-surface)" }}
                    className="w-full px-3.5 py-2.5 rounded-lg text-[13.5px] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !password}
                    style={{ backgroundColor: "var(--accent)" }}
                    className="w-full py-2.5 rounded-lg text-white text-[13.5px] font-medium disabled:opacity-50"
                  >
                    {submitting ? "验证中..." : "完成登录"}
                  </button>
                </form>
              ) : qrDataUrl ? (
                <div className="flex flex-col items-center gap-3.5 pt-1">
                  <div className="p-2.5 rounded-xl bg-white hairline shadow-xs">
                    <img src={qrDataUrl} alt="Telegram QR" className="size-48 rounded-lg" />
                  </div>
                  <p className="text-[12.5px] text-[var(--ink-muted)] text-center leading-relaxed">
                    在手机 Telegram 中进入「设置 → 设备 → 关联桌面设备」扫描二维码
                  </p>
                  <button
                    type="button"
                    onClick={startQrLogin}
                    style={{ color: "var(--accent)" }}
                    className="flex items-center gap-1.5 text-[12.5px] font-medium hover:underline"
                  >
                    <RefreshCw className="size-3.5" /> 刷新二维码
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={qrLoading}
                  onClick={startQrLogin}
                  style={{ backgroundColor: "var(--accent)" }}
                  className="w-full py-2.5 rounded-lg text-white text-[13.5px] font-medium flex items-center justify-center gap-2 disabled:opacity-50 hover:opacity-95 transition-opacity"
                >
                  {qrLoading ? <Loader2 className="size-4 animate-spin" /> : <QrCode className="size-4" />}
                  {qrLoading ? "生成二维码中..." : "获取登录二维码"}
                </button>
              )}
            </div>
          )}

          {/* Phone Login */}
          {tab === "phone" && (
            <div className="space-y-3">
              {phoneStep === "phone" && (
                <form onSubmit={handlePhoneStart} className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-[12.5px] text-[var(--ink-muted)]">
                      国际格式手机号（如 +8613800138000）
                    </label>
                    <input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+8613800138000"
                      style={{ backgroundColor: "var(--bg-surface)" }}
                      className="w-full px-3.5 py-2.5 rounded-lg text-[13.5px] tabular outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !phoneNumber.trim()}
                    style={{ backgroundColor: "var(--accent)" }}
                    className="w-full py-2.5 rounded-lg text-white text-[13.5px] font-medium disabled:opacity-50"
                  >
                    {submitting ? "发送中..." : "发送验证码"}
                  </button>
                </form>
              )}

              {phoneStep === "code" && (
                <form onSubmit={handleVerifyCode} className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-[12.5px] text-[var(--ink-muted)]">
                      Telegram 验证码
                    </label>
                    <input
                      type="text"
                      autoFocus
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="输入收到的验证码"
                      style={{ backgroundColor: "var(--bg-surface)" }}
                      className="w-full px-3.5 py-2.5 rounded-lg text-[14px] tracking-widest tabular outline-none"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPhoneStep("phone")}
                      style={{ backgroundColor: "var(--bg-surface)" }}
                      className="px-4 py-2.5 rounded-lg text-[13px] font-medium"
                    >
                      返回
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || !code.trim()}
                      style={{ backgroundColor: "var(--accent)" }}
                      className="flex-1 py-2.5 rounded-lg text-white text-[13.5px] font-medium disabled:opacity-50"
                    >
                      {submitting ? "验证中..." : "验证登录"}
                    </button>
                  </div>
                </form>
              )}

              {phoneStep === "password" && (
                <form onSubmit={handleVerifyPassword} className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-[12.5px] text-[var(--ink-muted)]">
                      两步验证密码 (2FA)
                    </label>
                    <input
                      type="password"
                      autoFocus
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="输入云端密码"
                      style={{ backgroundColor: "var(--bg-surface)" }}
                      className="w-full px-3.5 py-2.5 rounded-lg text-[13.5px] outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting || !password}
                    style={{ backgroundColor: "var(--accent)" }}
                    className="w-full py-2.5 rounded-lg text-white text-[13.5px] font-medium disabled:opacity-50"
                  >
                    {submitting ? "登录中..." : "完成登录"}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* API Key Login */}
          {tab === "apikey" && (
            <form onSubmit={handleApiKeyLogin} className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-[12.5px] text-[var(--ink-muted)]">API Key</label>
                <div className="relative">
                  <input
                    type={showApiKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="输入 X-Api-Key"
                    style={{ backgroundColor: "var(--bg-surface)" }}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-lg text-[13px] font-mono outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
                  >
                    {showApiKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p className="text-[11.5px] text-[var(--ink-muted)] leading-relaxed">
                  API Key 可管理文件、上传下载与播放；管理 Bots 和登录会话需使用 Telegram 扫码或手机号登录。
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting || !serverUrl.trim() || !apiKey.trim()}
                style={{ backgroundColor: "var(--accent)" }}
                className="w-full py-2.5 rounded-lg text-white text-[13.5px] font-medium disabled:opacity-50"
              >
                {submitting ? "连接中..." : "连接"}
              </button>
            </form>
          )}

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="w-full py-1.5 text-[12.5px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              返回主界面
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
