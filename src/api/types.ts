import type { components } from "./schema";

export type Schemas = components["schemas"];

export type UserProfile = Schemas["UserProfile"];
export type FileEntry = Schemas["FileEntry"];
export type FileCategory = Schemas["FileCategory"];
export type ShareSummary = Schemas["ShareSummary"];
export type ShareCreated = Schemas["ShareCreated"];
export type FileAccessGrantSummary = Schemas["FileAccessGrantSummary"];
export type SharedWithMeEntry = Schemas["SharedWithMeEntry"];
export type ChannelSummary = Schemas["ChannelSummary"];
export type DiscoveredChannel = Schemas["DiscoveredChannel"];
export type BotSummary = Schemas["BotSummary"];
export type ApiKeySummary = Schemas["ApiKeySummary"];
export type ApiKeyCreated = Schemas["ApiKeyCreated"];
export type SessionSummary = Schemas["SessionSummary"];
export type DriveStatistics = Schemas["DriveStatistics"];
export type FileCategoryStatistics = Schemas["FileCategoryStatistics"];
export type UploadDailyStatistics = Schemas["UploadDailyStatistics"];
export type StorageDashboard = Schemas["StorageDashboard"];
export type Job = Schemas["Job"];
export type JobQueue = Schemas["JobQueue"];
export type JobStatistics = Schemas["JobStatistics"];
export type PeriodicJob = Schemas["PeriodicJob"];
export type UserPreferences = Schemas["UserPreferences"];

export interface AppConfig {
  serverUrl: string;
  authMode: "bearer" | "apikey";
  apiKey: string;
  accessToken: string;
  refreshToken: string;
  downloadDir: string;
  uploadChunkSize: number;
  uploadConcurrency: number;
  uploadEncryption: boolean;
  uploadConflictPolicy: "fail" | "replace" | "rename";
  uploadRetries: number;
  downloadThreads: number;
  preferredPlayer: string;
  customPlayerCommand: string;
  theme: "system" | "light" | "dark";
}

export type TokenPair = Schemas["TokenPair"];
export type TelegramLoginStartResponse = Schemas["TelegramLoginStartResponse"];
export type TelegramQRLoginResponse = Schemas["TelegramQRLoginResponse"];

export interface DetectedPlayer {
  id: string;
  name: string;
  available: boolean;
  description: string;
}

export interface UploadTaskState {
  id: string;
  filePath: string;
  fileName: string;
  parentId?: string | null;
  totalBytes: number;
  uploadedBytes: number;
  totalParts: number;
  completedParts: number;
  chunkSize: number;
  concurrency: number;
  speedBps: number;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  error?: string | null;
  uploadId?: string | null;
  createdAt: number;
}

export interface DownloadTaskState {
  id: string;
  fileId: string;
  fileName: string;
  savePath: string;
  totalBytes: number;
  downloadedBytes: number;
  threads: number;
  speedBps: number;
  status: "running" | "completed" | "failed" | "cancelled";
  error?: string | null;
  createdAt: number;
}

export type NavSection =
  | "files"
  | "starred"
  | "search"
  | "shared"
  | "shared-with-me"
  | "trash"
  | "storage"
  | "tasks"
  | "transfers"
  | "settings";
