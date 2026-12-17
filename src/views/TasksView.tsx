import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ListTodo, RefreshCw, RotateCcw, XCircle, Trash2, Pause, Play, Loader2 } from "lucide-react";
import { teldriveApi } from "../api/client";
import { formatDate } from "../lib/format";
import { useAppStore } from "../stores/app-store";

export function TasksView() {
  const queryClient = useQueryClient();
  const { config, toast } = useAppStore();

  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: () => teldriveApi.listJobs({ limit: 50 }),
    enabled: Boolean(config?.serverUrl),
  });

  const queuesQuery = useQuery({
    queryKey: ["job-queues"],
    queryFn: () => teldriveApi.listJobQueues(),
    enabled: Boolean(config?.serverUrl),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["jobs"] });
    queryClient.invalidateQueries({ queryKey: ["job-queues"] });
  };

  const jobs = jobsQuery.data?.items ?? [];
  const queues = queuesQuery.data?.items ?? [];

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2 text-base font-semibold">
          <ListTodo className="size-4 text-blue-500" />
          <span>服务端后台任务</span>
        </div>
        <button
          onClick={invalidate}
          className="p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500"
        >
          <RefreshCw className="size-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {queues.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {queues.map((q) => (
              <div
                key={q.name}
                className="p-3.5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900/50 flex items-center justify-between"
              >
                <div>
                  <div className="text-sm font-semibold">{q.name}</div>
                  <div className="text-xs text-zinc-400">
                    状态：{q.paused ? "已暂停" : "运行中"}
                  </div>
                </div>
                <button
                  onClick={async () => {
                    try {
                      if (q.paused) await teldriveApi.resumeJobQueue(q.name);
                      else await teldriveApi.pauseJobQueue(q.name);
                      toast(`队列 ${q.name} 已${q.paused ? "恢复" : "暂停"}`, "success");
                      invalidate();
                    } catch (e) {
                      toast(String(e), "error");
                    }
                  }}
                  className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                  title={q.paused ? "恢复队列" : "暂停队列"}
                >
                  {q.paused ? <Play className="size-4" /> : <Pause className="size-4" />}
                </button>
              </div>
            ))}
          </div>
        )}

        {jobsQuery.isLoading ? (
          <div className="h-60 flex items-center justify-center">
            <Loader2 className="size-6 animate-spin text-blue-500" />
          </div>
        ) : jobsQuery.error ? (
          <div className="h-60 flex items-center justify-center text-sm text-red-500">
            {String(jobsQuery.error)}
          </div>
        ) : jobs.length === 0 ? (
          <div className="h-60 flex items-center justify-center text-sm text-zinc-400">
            暂无后台任务记录
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70 rounded-2xl border border-zinc-200/80 dark:border-zinc-800/80 overflow-hidden">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{job.type}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                      {job.status}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    队列：{job.queue} · 创建于 {formatDate(job.createdAt)}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(job.status === "running" || job.status === "available" || job.status === "scheduled") && (
                    <button
                      onClick={() =>
                        teldriveApi
                          .cancelJob(job.id)
                          .then(invalidate)
                          .catch((e) => toast(String(e), "error"))
                      }
                      className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/50"
                      title="取消"
                    >
                      <XCircle className="size-4" />
                    </button>
                  )}
                  {(job.status === "discarded" || job.status === "cancelled") && (
                    <button
                      onClick={() =>
                        teldriveApi
                          .retryJob(job.id)
                          .then(invalidate)
                          .catch((e) => toast(String(e), "error"))
                      }
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50"
                      title="重试"
                    >
                      <RotateCcw className="size-4" />
                    </button>
                  )}
                  <button
                    onClick={() =>
                      teldriveApi
                        .deleteJob(job.id)
                        .then(invalidate)
                        .catch((e) => toast(String(e), "error"))
                    }
                    className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50"
                    title="删除"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
