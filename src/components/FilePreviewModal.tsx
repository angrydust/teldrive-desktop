import { useEffect, useState } from "react";
import { X, Download, Play, ExternalLink, Loader2, ChevronDown } from "lucide-react";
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
      toast(`已使用外部播放器打开「${file.name}」`, "success");
    } catch (e) {
      toast(String(e), "error");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#0B0D12]/94 backdrop-blur-xl"
      onClick={onClose}
    >
      {/* Theater top bar */}
      <div
        className="flex items-center justify-between gap-4 px-5 h-14 border-b border-white/10 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-4">
          <div className="min-w-0">
            <h3 className="text-[13.5px] font-medium truncate">{file.name}</h3>
            <div className="flex items-center gap-3 text-[11.5px] text-white/50 tabular">
              <span>{formatBytes(file.size)}</span>
              <span>{formatDate(file.updatedAt)}</span>
            </div>
          </div>
          {playable && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.07] text-emerald-300 text-[11px] font-medium tabular shrink-0">
              <span className="size-1.5 rounded-full bg-emerald-400" />
              {streamThreads} 线程加速拉流
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {playable && (
            <div className="relative">
              <div className="flex items-center rounded-lg overflow-hidden bg-white/10 hover:bg-white/15 transition-colors">
                <button
                  onClick={() => handleExternalPlay("system")}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-white"
                >
                  <ExternalLink className="size-3.5" />
                  外部播放器
                </button>
                <button
                  onClick={() => setPlayerMenuOpen((v) => !v)}
                  className="px-1.5 py-1.5 border-l border-white/15 text-white/80 hover:bg-white/10"
                  title="选择外部播放器"
                >
                  <ChevronDown className="size-3.5" />
                </button>
              </div>
              {playerMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-48 rounded-xl bg-[#161922] border border-white/15 shadow-2xl py-1 z-20">
                  {externalPlayers.map((p) => (
                    <button
                      key={p.id}
                      disabled={!p.available}
                      onClick={() => handleExternalPlay(p.id)}
                      className="w-full px-3 py-1.5 text-left text-[12px] flex items-center justify-between hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed text-white/90"
                    >
                      <span>{p.name}</span>
                      {!p.available && <span className="text-[10px] text-white/40">未安装</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            onClick={() => onDownload(file)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[12px] font-medium transition-colors"
          >
            <Download className="size-3.5" />
            下载
          </button>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Stage */}
      <div
        className="flex-1 flex items-center justify-center p-6 overflow-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {!streamUrl ? (
          <Loader2 className="size-7 animate-spin text-white/50" />
        ) : kind === "image" ? (
          <img
            src={streamUrl}
            alt={file.name}
            className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
          />
        ) : kind === "video" ? (
          <video
            src={streamUrl}
            controls
            autoPlay
            className="w-full max-w-5xl max-h-[82vh] rounded-lg bg-black shadow-2xl"
          />
        ) : kind === "audio" ? (
          <div className="w-full max-w-md bg-[#161922] border border-white/10 rounded-2xl p-8 flex flex-col items-center gap-5 text-white">
            <div className="size-16 rounded-2xl bg-[#0066FF] flex items-center justify-center">
              <Play className="size-7 fill-white text-white ml-0.5" />
            </div>
            <div className="text-center">
              <div className="font-medium text-[15px] break-all">{file.name}</div>
              <div className="text-[12px] text-white/50 mt-1 tabular">{formatBytes(file.size)}</div>
            </div>
            <audio src={streamUrl} controls autoPlay className="w-full" />
          </div>
        ) : kind === "pdf" ? (
          <iframe
            src={streamUrl}
            title={file.name}
            className="w-full h-full max-w-5xl rounded-lg bg-white"
          />
        ) : kind === "text" ? (
          <div className="w-full h-full max-w-4xl bg-[#13161E] border border-white/10 rounded-xl overflow-auto p-6">
            {loadingText ? (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="size-5 animate-spin text-white/50" />
              </div>
            ) : (
              <pre className="text-[12.5px] font-mono text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                {textContent}
              </pre>
            )}
          </div>
        ) : (
          <div className="text-center text-white/75 space-y-4">
            <p className="text-[13.5px]">暂不支持内置预览此文件类型</p>
            <div className="flex items-center justify-center gap-2.5">
              <button
                onClick={() => handleExternalPlay("system")}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-[13px]"
              >
                <ExternalLink className="size-4" />
                外部应用打开
              </button>
              <button
                onClick={() => onDownload(file)}
                style={{ backgroundColor: "var(--accent)" }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] text-white"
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
