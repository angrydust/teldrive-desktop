import { invoke } from "@tauri-apps/api/core";
import type {
  ApiKeyCreated,
  ApiKeySummary,
  AppConfig,
  BotSummary,
  ChannelSummary,
  DetectedPlayer,
  DiscoveredChannel,
  DownloadTaskState,
  DriveStatistics,
  FileAccessGrantSummary,
  FileCategoryStatistics,
  FileEntry,
  Job,
  JobQueue,
  JobStatistics,
  PeriodicJob,
  SessionSummary,
  ShareCreated,
  ShareSummary,
  SharedWithMeEntry,
  StorageDashboard,
  TelegramLoginStartResponse,
  TelegramQRLoginResponse,
  TokenPair,
  UploadDailyStatistics,
  UploadTaskState,
  UserProfile,
} from "./types";

interface ApiResponseOutput {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  bodyText: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T = unknown>(options: {
  method?: string;
  path: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  body?: unknown;
  overrideServerUrl?: string;
  overrideApiKey?: string;
  overrideAccessToken?: string;
  skipAuth?: boolean;
}): Promise<T> {
  const cleanQuery: Record<string, string> = {};
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== null && v !== "") {
        cleanQuery[k] = String(v);
      }
    }
  }

  const res = await invoke<ApiResponseOutput>("api_request", {
    input: {
      method: options.method ?? "GET",
      path: options.path,
      query: Object.keys(cleanQuery).length > 0 ? cleanQuery : undefined,
      headers: options.headers,
      body: options.body,
      overrideServerUrl: options.overrideServerUrl,
      overrideApiKey: options.overrideApiKey,
      overrideAccessToken: options.overrideAccessToken,
      skipAuth: options.skipAuth ?? false,
    },
  });

  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    let code: string | undefined;
    try {
      const parsed = JSON.parse(res.bodyText);
      if (parsed?.error?.message) {
        msg = parsed.error.message;
        code = parsed.error.code;
      } else if (parsed?.message) {
        msg = parsed.message;
      }
    } catch {
      if (res.bodyText.trim()) msg = res.bodyText.slice(0, 200);
    }
    throw new ApiError(msg, res.status, code);
  }

  if (!res.bodyText || res.status === 204) {
    return undefined as T;
  }

  try {
    return JSON.parse(res.bodyText) as T;
  } catch {
    return res.bodyText as unknown as T;
  }
}

function idempotencyHeaders(): Record<string, string> {
  return { "Idempotency-Key": crypto.randomUUID() };
}

// ===== Desktop Native Commands =====
export const nativeApi = {
  getConfig: () => invoke<AppConfig>("get_config"),
  saveConfig: (config: AppConfig) => invoke<AppConfig>("save_config", { config }),
  getStreamUrl: (fileId: string, fileName: string, width?: number) =>
    invoke<string>("get_stream_url", { fileId, fileName, width }),
  getProfilePhotoUrl: () => invoke<string>("get_profile_photo_url"),
  listPlayers: () => invoke<DetectedPlayer[]>("list_players"),
  playWithExternalPlayer: (fileId: string, fileName: string, playerId?: string) =>
    invoke<string>("play_with_external_player", { fileId, fileName, playerId }),
  startUpload: (input: {
    filePath: string;
    parentId?: string;
    chunkSize?: number;
    concurrency?: number;
    encryption?: boolean;
    conflictPolicy?: string;
  }) => invoke<UploadTaskState>("start_upload", { input }),
  listUploads: () => invoke<UploadTaskState[]>("list_uploads"),
  cancelUpload: (taskId: string) => invoke<void>("cancel_upload", { taskId }),
  clearFinishedUploads: () => invoke<void>("clear_finished_uploads"),
  startDownload: (input: {
    fileId: string;
    fileName: string;
    fileSize?: number;
    saveDir?: string;
    threads?: number;
  }) => invoke<DownloadTaskState>("start_download", { input }),
  listDownloads: () => invoke<DownloadTaskState[]>("list_downloads"),
  cancelDownload: (taskId: string) => invoke<void>("cancel_download", { taskId }),
  clearFinishedDownloads: () => invoke<void>("clear_finished_downloads"),
  revealFile: (path: string) => invoke<void>("reveal_file", { path }),
};

// ===== Teldrive v2 REST API =====
export const teldriveApi = {
  // Account & Auth
  getMe: (overrideServerUrl?: string, overrideApiKey?: string, overrideAccessToken?: string) =>
    apiRequest<UserProfile>({
      path: "/v1/me",
      overrideServerUrl,
      overrideApiKey,
      overrideAccessToken,
    }),

  telegramQrStart: (serverUrl: string) =>
    apiRequest<TelegramQRLoginResponse>({
      method: "POST",
      path: "/v1/auth/telegram/qr/start",
      headers: idempotencyHeaders(),
      overrideServerUrl: serverUrl,
      skipAuth: true,
    }),

  telegramQrPoll: (serverUrl: string, flowId: string) =>
    apiRequest<TokenPair | TelegramQRLoginResponse>({
      method: "POST",
      path: "/v1/auth/telegram/qr/poll",
      headers: idempotencyHeaders(),
      body: { flowId },
      overrideServerUrl: serverUrl,
      skipAuth: true,
    }),

  telegramPhoneStart: (serverUrl: string, phoneNumber: string) =>
    apiRequest<TelegramLoginStartResponse>({
      method: "POST",
      path: "/v1/auth/telegram/start",
      headers: idempotencyHeaders(),
      body: { phoneNumber },
      overrideServerUrl: serverUrl,
      skipAuth: true,
    }),

  telegramVerifyCode: (serverUrl: string, flowId: string, code: string) =>
    apiRequest<TokenPair | TelegramLoginStartResponse>({
      method: "POST",
      path: "/v1/auth/telegram/verify-code",
      headers: idempotencyHeaders(),
      body: { flowId, code },
      overrideServerUrl: serverUrl,
      skipAuth: true,
    }),

  telegramVerifyPassword: (serverUrl: string, flowId: string, password: string) =>
    apiRequest<TokenPair>({
      method: "POST",
      path: "/v1/auth/telegram/verify-password",
      headers: idempotencyHeaders(),
      body: { flowId, password },
      overrideServerUrl: serverUrl,
      skipAuth: true,
    }),

  logout: () =>
    apiRequest<void>({
      method: "POST",
      path: "/v1/auth/logout",
    }),

  // Files & Folders
  listFiles: (params: {
    cursor?: string;
    limit?: number;
    scope?: string;
    parentId?: string;
    path?: string;
    kind?: "file" | "folder";
    status?: "active" | "trashed";
    search?: string;
    searchType?: string;
    category?: string;
    sort?: string;
    order?: "asc" | "desc";
    bookmarked?: boolean;
    encrypted?: boolean;
  }) =>
    apiRequest<{ items: FileEntry[]; nextCursor?: string }>({
      path: "/v1/files",
      query: params,
    }),

  getFile: (fileId: string) =>
    apiRequest<FileEntry>({ path: `/v1/files/${encodeURIComponent(fileId)}` }),

  createFolder: (name: string, parentId?: string) =>
    apiRequest<FileEntry>({
      method: "POST",
      path: "/v1/folders",
      headers: idempotencyHeaders(),
      body: { name, parentId: parentId || undefined, conflictPolicy: "fail" },
    }),

  updateFile: (fileId: string, body: { name?: string }) =>
    apiRequest<FileEntry>({
      method: "PATCH",
      path: `/v1/files/${encodeURIComponent(fileId)}`,
      body,
    }),

  moveFile: (fileId: string, destinationParentId?: string) =>
    apiRequest<FileEntry>({
      method: "POST",
      path: `/v1/files/${encodeURIComponent(fileId)}/move`,
      headers: idempotencyHeaders(),
      body: {
        destinationParentId: destinationParentId || null,
        conflictPolicy: "rename",
      },
    }),

  copyFile: (fileId: string, destinationParentId?: string, name?: string) =>
    apiRequest<FileEntry>({
      method: "POST",
      path: `/v1/files/${encodeURIComponent(fileId)}/copy`,
      headers: idempotencyHeaders(),
      body: {
        destinationParentId: destinationParentId || null,
        name: name || undefined,
        conflictPolicy: "rename",
      },
    }),

  trashFile: (fileId: string) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/files/${encodeURIComponent(fileId)}`,
    }),

  restoreFile: (fileId: string) =>
    apiRequest<FileEntry>({
      method: "POST",
      path: `/v1/files/${encodeURIComponent(fileId)}/restore`,
      headers: idempotencyHeaders(),
      body: { conflictPolicy: "rename" },
    }),

  purgeFile: (fileId: string) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/files/${encodeURIComponent(fileId)}/purge`,
    }),

  cleanTrash: () =>
    apiRequest<void>({
      method: "DELETE",
      path: "/v1/files/trash",
    }),

  bulkMoveFiles: (ids: string[], destinationParentId?: string) =>
    apiRequest<unknown>({
      method: "POST",
      path: "/v1/files/bulk/move",
      headers: idempotencyHeaders(),
      body: {
        ids,
        destinationParentId: destinationParentId || null,
        conflictPolicy: "rename",
      },
    }),

  bulkTrashFiles: (ids: string[]) =>
    apiRequest<unknown>({
      method: "POST",
      path: "/v1/files/bulk/trash",
      headers: idempotencyHeaders(),
      body: { ids },
    }),

  bookmarkFiles: (ids: string[]) =>
    apiRequest<void>({
      method: "POST",
      path: "/v1/files/bookmarks",
      body: { ids },
    }),

  removeBookmarks: (ids: string[]) =>
    apiRequest<void>({
      method: "DELETE",
      path: "/v1/files/bookmarks",
      body: { ids },
    }),

  // Shares & Grants
  listFileShares: (fileId: string) =>
    apiRequest<{ items: ShareSummary[] }>({
      path: `/v1/files/${encodeURIComponent(fileId)}/shares`,
    }),

  createShare: (
    fileId: string,
    body: { password?: string; expiresAt?: string; permission?: "read" | "write" },
  ) =>
    apiRequest<ShareCreated>({
      method: "POST",
      path: `/v1/files/${encodeURIComponent(fileId)}/shares`,
      headers: idempotencyHeaders(),
      body,
    }),

  revokeShare: (shareId: string) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/shares/${encodeURIComponent(shareId)}`,
    }),

  listFileGrants: (fileId: string) =>
    apiRequest<{ items: FileAccessGrantSummary[] }>({
      path: `/v1/files/${encodeURIComponent(fileId)}/grants`,
    }),

  revokeGrant: (grantId: string) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/grants/${encodeURIComponent(grantId)}`,
    }),

  listShared: (cursor?: string) =>
    apiRequest<{ items: FileEntry[]; nextCursor?: string }>({
      path: "/v1/shared",
      query: { cursor, limit: 50 },
    }),

  listSharedWithMe: (cursor?: string) =>
    apiRequest<{ items: SharedWithMeEntry[]; nextCursor?: string }>({
      path: "/v1/shared/with-me",
      query: { cursor, limit: 50 },
    }),

  // Statistics & Storage
  getDriveStats: () => apiRequest<DriveStatistics>({ path: "/v1/files/statistics/drive" }),
  getCategoryStats: () =>
    apiRequest<{ items: FileCategoryStatistics[] }>({ path: "/v1/files/statistics/categories" }),
  getUploadStats: (days = 14) =>
    apiRequest<{ items: UploadDailyStatistics[] }>({
      path: "/v1/uploads/statistics",
      query: { days },
    }),
  getStorageStats: () => apiRequest<StorageDashboard>({ path: "/v1/storage/stats" }),

  // Channels
  listChannels: () => apiRequest<{ items: ChannelSummary[] }>({ path: "/v1/channels" }),
  discoverChannels: () =>
    apiRequest<{ items: DiscoveredChannel[] }>({ path: "/v1/channels/discover" }),
  syncChannels: () =>
    apiRequest<unknown>({ method: "POST", path: "/v1/channels/sync" }),
  createChannel: (name: string) =>
    apiRequest<ChannelSummary>({
      method: "POST",
      path: "/v1/channels",
      headers: idempotencyHeaders(),
      body: { name },
    }),
  selectChannel: (channelId: number) =>
    apiRequest<unknown>({
      method: "POST",
      path: `/v1/channels/${channelId}/select`,
    }),
  deleteChannel: (channelId: number) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/channels/${channelId}`,
    }),

  // Bots
  listBots: () => apiRequest<{ items: BotSummary[] }>({ path: "/v1/bots" }),
  createBots: (tokens: string[]) =>
    apiRequest<unknown>({
      method: "POST",
      path: "/v1/bots",
      headers: idempotencyHeaders(),
      body: { tokens },
    }),
  provisionBots: () =>
    apiRequest<unknown>({ method: "POST", path: "/v1/bots/provision" }),
  deleteBot: (botId: number) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/bots/${botId}`,
    }),

  // API Keys
  listApiKeys: () => apiRequest<{ items: ApiKeySummary[] }>({ path: "/v1/api-keys" }),
  createApiKey: (name: string, expiresAt?: string) =>
    apiRequest<ApiKeyCreated>({
      method: "POST",
      path: "/v1/api-keys",
      headers: idempotencyHeaders(),
      body: { name, expiresAt: expiresAt || undefined },
    }),
  revokeApiKey: (apiKeyId: string) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/api-keys/${encodeURIComponent(apiKeyId)}`,
    }),

  // Sessions
  listSessions: () => apiRequest<{ items: SessionSummary[] }>({ path: "/v1/sessions" }),
  revokeSession: (sessionId: string) =>
    apiRequest<void>({
      method: "DELETE",
      path: `/v1/sessions/${encodeURIComponent(sessionId)}`,
    }),

  // Jobs & Periodic Jobs
  listJobs: (params?: { state?: string; limit?: number; cursor?: string }) =>
    apiRequest<{ items: Job[]; nextCursor?: string }>({
      path: "/v1/jobs",
      query: { limit: 50, ...params },
    }),
  getJobStats: () => apiRequest<JobStatistics>({ path: "/v1/jobs/statistics" }),
  listJobQueues: () => apiRequest<{ items: JobQueue[] }>({ path: "/v1/jobs/queues" }),
  pauseJobQueue: (queue: string) =>
    apiRequest<void>({ method: "POST", path: `/v1/jobs/queues/${encodeURIComponent(queue)}/pause` }),
  resumeJobQueue: (queue: string) =>
    apiRequest<void>({ method: "POST", path: `/v1/jobs/queues/${encodeURIComponent(queue)}/resume` }),
  cancelJob: (jobId: string) =>
    apiRequest<void>({ method: "POST", path: `/v1/jobs/${encodeURIComponent(jobId)}/cancel` }),
  retryJob: (jobId: string) =>
    apiRequest<void>({ method: "POST", path: `/v1/jobs/${encodeURIComponent(jobId)}/retry` }),
  deleteJob: (jobId: string) =>
    apiRequest<void>({ method: "DELETE", path: `/v1/jobs/${encodeURIComponent(jobId)}` }),
  listPeriodicJobs: () =>
    apiRequest<{ items: PeriodicJob[] }>({ path: "/v1/periodic-jobs" }),
  runPeriodicJob: (id: string) =>
    apiRequest<void>({ method: "POST", path: `/v1/periodic-jobs/${encodeURIComponent(id)}/run` }),
  pausePeriodicJob: (id: string) =>
    apiRequest<void>({ method: "POST", path: `/v1/periodic-jobs/${encodeURIComponent(id)}/pause` }),
  resumePeriodicJob: (id: string) =>
    apiRequest<void>({ method: "POST", path: `/v1/periodic-jobs/${encodeURIComponent(id)}/resume` }),
};
