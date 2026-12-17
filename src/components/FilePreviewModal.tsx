import { useEffect, useState } from "react";
import { X, Download, Play, ExternalLink, Loader2, ChevronDown, Zap } from "lucide-react";
import type { FileEntry } from "../api/types";
import { nativeApi } from "../api/client";
import { formatBytes, formatDate, getPreviewKind, isPlayableMedia } from "../lib/format";
import { useAppStore } from "../stores/app-store";

interface Props {
  file: FileEntry | null;
  onClose: () => void;
  onDownload: (file: FileEntry) => void;
}

export function FilePreviewModal({ file, onClose, onDownload }: Props) {
  const { players, config, toast } = useAppStore();
  const [streamUrl, setStreamUrl] = useState<string>("");
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);
  const [playerMenuOpen, setPlayerMenuOpen] = useState(false);

  const kind = file ? getPreviewKind(file) : "none";
  const playable = file ? isPlayableMedia(file) : false;
  const externalPlayers = players.filter((p) => p.id !== "builtin");
  const streamThreads = config?.downloadThreads ?? 4;

  useEffect(() => {
    if (!file) {
      setStreamUrl("");
      setTextContent(null);
      return;
    }
    let cancelled = false;
    nativeApi.getStreamUrl(file.id, file.name).then((url) => {
      if (!cancelled) setStreamUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [file]);

  useEffect(() => {
    if (!file || kind !== "text" || !streamUrl) return;
    let cancelled = false;
    setLoadingText(true);
    fetch(streamUrl)
      .then((r) => r.text())
      .then((txt) => {
        if (!cancelled) setTextContent(txt.slice(0, 200_000));
      })
      .catch(() => {
        if (!cancelled) setTextContent("无法读取文本内容");
      })
      .finally(() => {
        if (!cancelled) setLoadingText(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file, kind, streamUrl]);

  useEffect(() => {
    if (!file) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [file, onClose]);

  if (!file) return null;

  const handleExternalPlay = async (playerId?: string) => {
    setPlayerMenuOpen(false);
    try {
      await nativeApi.playWithExternalPlayer(file.id, file.name, playerId);
      toast(`已调用播放器打开「${file.name}」`, "success");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/85 backdrop-blur-md"
      onClick={onClose}
    >
      {/* Top toolbar */}
      <div
        className="flex items-center justify-between gap-4 px-5 py-3 bg-zinc-950/80 border-b border-white/10 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <h3 className="text-sm font-semibold truncate">{file.name}</h3>
          <p className="text-xs text-zinc-400">
            {formatBytes(file.size)} · {file.mimeType || "未知类型"} · {formatDate(file.updatedAt)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {playable && (
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium">
              <Zap className="size-3" />
              内置多线程播放 · {streamThreads} 线程
            </span>
          )}
          {playable && (
            <div className="relative">
              <div className="flex items-center rounded-xl overflow-hidden bg-white/10 hover:bg-white/20 transition-colors">
                <button
                  onClick={() => handleExternalPlay("system")}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white"
                >
                  <ExternalLink className="size-3.5" />
                  外部播放器
                </button>
                <button
                  onClick={() => setPlayerMenuOpen((v) => !v)}
                  className="px-1.5 py-1.5 border-l border-white/15 text-white hover:bg-white/15"
                  title="选择外部播放器"
                >
                  <ChevronDown className="size-3.5" />
                </button>
              </div>
              {playerMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-zinc-900 border border-white/15 shadow-2xl py-1 z-20">
                  {externalPlayers.map((p) => (
                    <button
                      key={p.id}
                      disabled={!p.available}
                      onClick={() => handleExternalPlay(p.id)}
                      className="w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-100"
                    >
                      <span>{p.name}</span>
                      {!p.available && <span className="text-[10px] text-zinc-500">未安装</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            onClick={() => onDownload(file)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium transition-colors"
          >
            <Download className="size-3.5" />
            多线程下载
          </button>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-white/15 transition-colors"
          >
            <X className="size-5" />
          </button>
        </div>
      </div>

      {/* Preview body */}
      <div
        className="flex-1 flex items-center justify-center p-6 overflow-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {!streamUrl ? (
          <Loader2 className="size-8 animate-spin text-zinc-400" />
        ) : kind === "image" ? (
          <img
            src={streamUrl}
            alt={file.name}
            className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
          />
        ) : kind === "video" ? (
          <div className="w-full max-w-5xl flex flex-col items-center gap-3">
            <video
              src={streamUrl}
              controls
              autoPlay
              className="w-full max-h-[75vh] rounded-xl bg-black shadow-2xl"
            />
            <p className="text-xs text-zinc-400">
              当前由本地 Rust 代理以 {streamThreads} 线程并发预读流式播放；如遇特殊编码（如 MKV / AC3）可点击右上角切换外部播放器。
            </p>
          </div>
        ) : kind === "audio" ? (
          <div className="w-full max-w-lg bg-zinc-900/90 border border-white/10 rounded-2xl p-8 flex flex-col items-center gap-5 text-white">
            <div className="size-20 rounded-2xl bg-gradient-to-br from-pink-500 to-purple-600 flex items-center justify-center shadow-lg">
              <Play className="size-9 fill-white text-white ml-1" />
            </div>
            <div className="text-center">
              <div className="font-semibold text-base break-all">{file.name}</div>
              <div className="text-xs text-zinc-400 mt-1">{formatBytes(file.size)}</div>
            </div>
            <audio src={streamUrl} controls autoPlay className="w-full" />
          </div>
        ) : kind === "pdf" ? (
          <iframe
            src={streamUrl}
            title={file.name}
            className="w-full h-full max-w-5xl rounded-xl bg-white"
          />
        ) : kind === "text" ? (
          <div className="w-full h-full max-w-4xl bg-zinc-900 border border-white/10 rounded-xl overflow-auto p-5">
            {loadingText ? (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="size-6 animate-spin text-zinc-400" />
              </div>
            ) : (
              <pre className="text-xs font-mono text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
                {textContent}
              </pre>
            )}
          </div>
        ) : (
          <div className="text-center text-zinc-300 space-y-4">
            <p className="text-sm">此文件类型暂不支持内置预览</p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={() => handleExternalPlay(config?.preferredPlayer)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-sm"
              >
                <ExternalLink className="size-4" />
                尝试系统播放器打开
              </button>
              <button
                onClick={() => onDownload(file)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm text-white"
              >
                <Download className="size-4" />
                多线程下载
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
