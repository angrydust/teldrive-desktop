import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { useAppStore } from "../stores/app-store";

export function Toaster() {
  const { toasts, dismissToast } = useAppStore();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl shadow-lg border text-sm backdrop-blur-md transition-all ${
            t.type === "error"
              ? "bg-red-50/95 dark:bg-red-950/90 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
              : t.type === "success"
                ? "bg-emerald-50/95 dark:bg-emerald-950/90 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                : "bg-white/95 dark:bg-zinc-900/95 border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100"
          }`}
        >
          {t.type === "error" ? (
            <AlertCircle className="size-4 shrink-0 mt-0.5 text-red-500" />
          ) : t.type === "success" ? (
            <CheckCircle2 className="size-4 shrink-0 mt-0.5 text-emerald-500" />
          ) : (
            <Info className="size-4 shrink-0 mt-0.5 text-blue-500" />
          )}
          <span className="flex-1 break-words leading-snug">{t.message}</span>
          <button
            onClick={() => dismissToast(t.id)}
            className="opacity-60 hover:opacity-100 transition-opacity"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
