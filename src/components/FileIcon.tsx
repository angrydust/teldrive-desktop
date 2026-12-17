import {
  Folder,
  FileText,
  FileImage,
  FileVideo,
  FileAudio,
  FileArchive,
  FileCode,
  File,
} from "lucide-react";
import type { FileEntry } from "../api/types";
import { getExt } from "../lib/format";

export function FileIcon({
  file,
  className = "size-5",
}: {
  file: Pick<FileEntry, "kind" | "name" | "mimeType">;
  className?: string;
}) {
  if (file.kind === "folder") {
    return <Folder className={`${className} text-amber-500 fill-amber-500/20`} />;
  }

  const ext = getExt(file.name);

  if (file.mimeType?.startsWith("video/") || ["mp4", "mkv", "mov", "webm", "avi", "m4v"].includes(ext)) {
    return <FileVideo className={`${className} text-purple-500`} />;
  }
  if (file.mimeType?.startsWith("audio/") || ["mp3", "flac", "wav", "aac", "m4a", "ogg", "opus"].includes(ext)) {
    return <FileAudio className={`${className} text-pink-500`} />;
  }
  if (file.mimeType?.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "svg", "avif"].includes(ext)) {
    return <FileImage className={`${className} text-emerald-500`} />;
  }
  if (["zip", "rar", "7z", "tar", "gz", "xz"].includes(ext)) {
    return <FileArchive className={`${className} text-orange-500`} />;
  }
  if (["ts", "tsx", "js", "jsx", "rs", "go", "py", "json", "yaml", "yml", "html", "css", "sql"].includes(ext)) {
    return <FileCode className={`${className} text-sky-500`} />;
  }
  if (["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "md", "txt"].includes(ext)) {
    return <FileText className={`${className} text-blue-500`} />;
  }
  return <File className={`${className} text-zinc-400`} />;
}
