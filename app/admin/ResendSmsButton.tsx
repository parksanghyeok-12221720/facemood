"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function ResendSmsButton({
  kind,
  id,
}: {
  kind: "report" | "match";
  id: string;
}) {
  const router = useRouter();
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");

  async function resend() {
    if (isSending) return;
    setIsSending(true);
    setError("");

    try {
      const response = await fetch("/api/admin/reports/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setError(data?.error ?? "발송에 실패했습니다.");
        return;
      }
      router.refresh();
    } catch {
      setError("서버에 연결하지 못했습니다.");
    } finally {
      setIsSending(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={resend}
        disabled={isSending}
        className="rounded-full border border-white/30 px-3 py-1 text-xs text-white disabled:opacity-50"
      >
        {isSending ? "발송 중..." : "재발송"}
      </button>
      {error && <span className="max-w-[220px] text-[11px] text-red-400">{error}</span>}
    </div>
  );
}
