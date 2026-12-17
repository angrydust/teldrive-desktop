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
  ArrowRight,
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

  // QR login state
  const [qrFlowId, setQrFlowId] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrNeedPassword, setQrNeedPassword] = useState(false);
  const pollTimerRef = useRef<number | null>(null);

  // Phone login state
  const [phoneNumber, setPhoneNumber] = useState("+86");
  const [phoneFlowId, setPhoneFlowId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [phoneStep, setPhoneStep] = useState<"phone" | "code" | "password">("phone");

  // Shared 2FA password
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // API Key login state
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
    toast(`欢迎回来，${me.displayName || me.username || `User #${me.userId}`}`, "success");
    onSuccess();
  };

  const startQrLogin = async () => {
    const cleanUrl = serverUrl.trim().replace(/\/+$/, "");
    if (!cleanUrl) {
      toast("请先填写 TelDrive 服务器地址", "error");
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
          color: { dark: "#111827", light: "#ffffff" },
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
              color: { dark: "#111827", light: "#ffffff" },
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
      toast("验证码已发送到你的 Telegram 客户端", "success");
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
        toast("账号开启了两步验证，请输入云端密码", "info");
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
      toast("请填写服务器地址和 API Key", "error");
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
      toast(`已通过 API Key 连接到 ${me.displayName || me.username || `User #${me.userId}`}`, "success");
      onSuccess();
    } catch (err) {
      toast(`连接失败：${String(err)}`, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="h-full w-full flex flex-col items-center justify-center p-6 overflow-y-auto bg-zinc-50 dark:bg-zinc-950">
      <div className="tauri-drag fixed top-0 left-0 right-0 h-10" />
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-xl p-6 space-y-5">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="size-12 mx-auto rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-md">
            <Cloud className="size-6 text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">登录 TelDrive</h1>
          <p className="text-xs text-zinc-500">
            支持与 Web 端一致的 Telegram 扫码 / 手机号登录，也支持桌面端 API Key 直连
          </p>
        </div>

        {/* Server URL */}
        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
            服务器地址 (Server URL)
          </label>
          <input
            type="url"
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="https://drive.example.com 或 http://localhost:8080"
            className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>

        {/* Login Method Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-zinc-100 dark:bg-zinc-800/80 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setTab("qr");
              stopPolling();
            }}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition-all ${
              tab === "qr"
                ? "bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-xs"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            <QrCode className="size-3.5" /> 扫码登录
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("phone");
              stopPolling();
            }}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition-all ${
              tab === "phone"
                ? "bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-xs"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            <Phone className="size-3.5" /> 手机号
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("apikey");
              stopPolling();
            }}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition-all ${
              tab === "apikey"
                ? "bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-xs"
                : "text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            <KeyRound className="size-3.5" /> API Key
          </button>
        </div>

        {/* Tab 1: Telegram QR */}
        {tab === "qr" && (
          <div className="space-y-4">
            {qrNeedPassword ? (
              <form onSubmit={handleVerifyPassword} className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 p-3 rounded-xl">
                  <Lock className="size-4 shrink-0" />
                  <span>扫码已确认，请输入你的 Telegram 两步验证密码</span>
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="两步验证密码"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                <button
                  type="submit"
                  disabled={submitting || !password}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {submitting ? "验证中..." : "完成登录"}
                </button>
              </form>
            ) : (
              <div className="flex flex-col items-center gap-3 py-2">
                {qrDataUrl ? (
                  <>
                    <div className="p-2 rounded-2xl bg-white border border-zinc-200 shadow-xs">
                      <img src={qrDataUrl} alt="Telegram QR" className="size-48 rounded-xl" />
                    </div>
                    <p className="text-xs text-zinc-500 text-center">
                      打开手机 Telegram → 设置 → 设备 → 关联桌面设备，扫描上方二维码
                    </p>
                    <button
                      type="button"
                      onClick={startQrLogin}
                      className="flex items-center gap-1.5 text-xs text-blue-600 hover:underline"
                    >
                      <RefreshCw className="size-3.5" /> 刷新二维码
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={qrLoading}
                    onClick={startQrLogin}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2"
                  >
                    {qrLoading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <QrCode className="size-4" />
                    )}
                    {qrLoading ? "生成二维码中..." : "生成 Telegram 登录二维码"}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Phone + Code + 2FA */}
        {tab === "phone" && (
          <div className="space-y-3">
            {phoneStep === "phone" && (
              <form onSubmit={handlePhoneStart} className="space-y-3">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">
                    Telegram 手机号（含国际区号，如 +8613800138000）
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+8613800138000"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !phoneNumber.trim()}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-1.5"
                >
                  {submitting ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
                  发送验证码
                </button>
              </form>
            )}

            {phoneStep === "code" && (
              <form onSubmit={handleVerifyCode} className="space-y-3">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">输入 Telegram 收到的验证码</label>
                  <input
                    type="text"
                    autoFocus
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="例如 12345"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm tracking-widest outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPhoneStep("phone")}
                    className="px-4 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-medium"
                  >
                    返回
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !code.trim()}
                    className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
                  >
                    {submitting ? "验证中..." : "验证并登录"}
                  </button>
                </div>
              </form>
            )}

            {phoneStep === "password" && (
              <form onSubmit={handleVerifyPassword} className="space-y-3">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">输入两步验证密码 (2FA)</label>
                  <input
                    type="password"
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="两步验证密码"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting || !password}
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
                >
                  {submitting ? "登录中..." : "完成登录"}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Tab 3: API Key */}
        {tab === "apikey" && (
          <form onSubmit={handleApiKeyLogin} className="space-y-3">
            <div>
              <label className="block text-xs text-zinc-500 mb-1">
                API Key (X-Api-Key)
              </label>
              <div className="relative">
                <input
                  type={showApiKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="输入你的 TelDrive API Key"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-sm font-mono outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-zinc-600"
                >
                  {showApiKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <p className="text-[11px] text-zinc-400 mt-1.5">
                提示：API Key 适合文件读写、上传下载与播放；若需管理 Bots、登录会话或 API Keys，请使用 Telegram 扫码/手机号登录。
              </p>
            </div>
            <button
              type="submit"
              disabled={submitting || !serverUrl.trim() || !apiKey.trim()}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium"
            >
              {submitting ? "连接中..." : "使用 API Key 登录"}
            </button>
          </form>
        )}

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2 text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
          >
            返回主界面
          </button>
        )}
      </div>
    </div>
  );
}
