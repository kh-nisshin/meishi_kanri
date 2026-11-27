"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ImportLog } from "@/lib/types";
import { useToast } from "./Toast";
import { CloseIcon, RefreshIcon } from "./icons";

const STATUS: Record<ImportLog["status"], { label: string; cls: string }> = {
  processing: { label: "読み取り中", cls: "bg-blue-100 text-blue-700" },
  success: { label: "成功", cls: "bg-green-100 text-green-700" },
  error: { label: "失敗", cls: "bg-red-100 text-red-700" },
};

const fmt = (iso: string) =>
  new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

export default function ImportLogs({
  onClose,
  onChanged,
  onOpenCard,
}: {
  onClose: () => void;
  onChanged: () => void;
  onOpenCard: (id: string) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [logs, setLogs] = useState<ImportLog[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("import_logs").select("*").order("created_at", { ascending: false }).limit(50);
    setLogs((data ?? []) as ImportLog[]);
  }, [supabase]);

  useEffect(() => {
    load();
  }, [load]);

  const callGas = async (action: "run" | "retry", fileId?: string) => {
    setBusy(fileId ?? "run");
    try {
      const res = await fetch("/api/gas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, fileId }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      toast(action === "run" ? "取り込みを開始しました。1〜2分後に更新してください" : "再実行を受け付けました");
      if (fileId) {
        await supabase.from("import_logs").update({ dismissed: true }).eq("drive_file_id", fileId).eq("status", "error");
        await load();
      }
    } catch (e) {
      toast(`失敗しました: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  };

  const dismiss = async (log: ImportLog) => {
    await supabase.from("import_logs").update({ dismissed: true }).eq("id", log.id);
    setLogs((l) => l.map((x) => (x.id === log.id ? { ...x, dismissed: true } : x)));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-5 py-3">
          <h2 className="flex-1 font-bold">取り込みログ</h2>
          <button
            onClick={() => {
              load();
              onChanged();
            }}
            className="rounded-full p-2 text-gray-500 hover:bg-gray-100"
            aria-label="更新"
          >
            <RefreshIcon width={18} height={18} />
          </button>
          <button onClick={onClose} className="rounded-full p-2 text-gray-500 hover:bg-gray-100" aria-label="閉じる">
            <CloseIcon width={18} height={18} />
          </button>
        </div>

        <div className="border-b border-line px-5 py-3">
          <button
            onClick={() => callGas("run")}
            disabled={busy === "run"}
            className="w-full rounded-full bg-accent py-2 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy === "run" ? "依頼中…" : "今すぐ取り込む"}
          </button>
          <p className="mt-1.5 text-center text-[11px] text-gray-400">通常は10分おきに自動で取り込まれます</p>
        </div>

        <ul className="flex-1 overflow-y-auto px-5">
          {logs.length === 0 && <li className="py-10 text-center text-sm text-gray-400">ログはまだありません</li>}
          {logs.map((log) => (
            <li key={log.id} className={`border-b border-line py-3 ${log.dismissed && log.status === "error" ? "opacity-50" : ""}`}>
              <div className="flex items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${STATUS[log.status].cls}`}>{STATUS[log.status].label}</span>
                <span className="text-xs text-gray-400">{fmt(log.created_at)}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{log.file_name}</span>
                {log.status === "success" && log.card_id && (
                  <button onClick={() => onOpenCard(log.card_id!)} className="text-xs text-accent underline">
                    開く
                  </button>
                )}
              </div>
              {log.status === "error" && (
                <>
                  <p className="mt-1.5 break-all text-xs text-red-600">{log.error_message}</p>
                  {!log.dismissed && (
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => callGas("retry", log.drive_file_id)}
                        disabled={busy === log.drive_file_id}
                        className="rounded-full bg-gray-900 px-3 py-1 text-xs font-bold text-white disabled:opacity-60"
                      >
                        再実行
                      </button>
                      <button onClick={() => dismiss(log)} className="rounded-full px-3 py-1 text-xs text-gray-500 hover:bg-gray-100">
                        通知を消す
                      </button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
