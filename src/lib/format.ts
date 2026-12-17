import type { FileEntry } from "../api/types";

export function formatBytes(bytes?: number | null, decimals = 1): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return "0 B";
  if (bytes === 0) return "0 B";
  const k = 1024;
  const dm = Math.max(0, decimals);
  const sizes = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return "0 B/s";
  return `${formatBytes(bps, 1)}/s`;
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type PreviewKind = "image" | "video" | "audio" | "pdf" | "text" | "none";

const VIDEO_EXTS = new Set(["mp4", "mkv", "mov", "webm", "avi", "flv", "m4v", "ts", "m2ts", "wmv"]);
const AUDIO_EXTS = new Set(["mp3", "flac", "wav", "aac", "m4a", "ogg", "opus", "wma"]);
const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "avif", "heic"]);
const TEXT_EXTS = new Set([
  "txt", "md", "json", "yaml", "yml", "toml", "xml", "csv", "log",
  "js", "ts", "tsx", "jsx", "py", "rs", "go", "java", "c", "cpp", "h",
  "css", "html", "sh", "sql", "ini", "conf", "env",
]);

export function getExt(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
}

export function getPreviewKind(file: Pick<FileEntry, "name" | "mimeType" | "kind">): PreviewKind {
  if (file.kind === "folder") return "none";
  const mime = (file.mimeType || "").toLowerCase();
  const ext = getExt(file.name);

  if (mime.startsWith("image/") || IMAGE_EXTS.has(ext)) {
    return "image";
  }
  if (mime.startsWith("video/") || VIDEO_EXTS.has(ext)) {
    return "video";
  }
  if (mime.startsWith("audio/") || AUDIO_EXTS.has(ext)) {
    return "audio";
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return "pdf";
  }
  if (mime.startsWith("text/") || mime === "application/json" || TEXT_EXTS.has(ext)) {
    return "text";
  }
  return "none";
}

export function isPlayableMedia(file: Pick<FileEntry, "name" | "mimeType" | "kind">): boolean {
  const kind = getPreviewKind(file);
  return kind === "video" || kind === "audio";
}

export const CHUNK_SIZE_OPTIONS = [
  { label: "16 MiB（默认最小）", value: 16 * 1024 * 1024 },
  { label: "32 MiB（推荐）", value: 32 * 1024 * 1024 },
  { label: "64 MiB", value: 64 * 1024 * 1024 },
  { label: "128 MiB", value: 128 * 1024 * 1024 },
  { label: "256 MiB", value: 256 * 1024 * 1024 },
  { label: "512 MiB", value: 512 * 1024 * 1024 },
  { label: "1 GiB", value: 1024 * 1024 * 1024 },
];
