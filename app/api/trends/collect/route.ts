import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { collectInstagramTrends } from "@/lib/trendSources/instagram";
import { collectPinterestPins } from "@/lib/trendSources/pinterest";
import { collectXTrends } from "@/lib/trendSources/x";
import type { CollectResult } from "@/lib/trends";

export const runtime = "nodejs";

function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Collects style/fashion signals from X (Grok), Instagram and Pinterest
// into the local DB. Meant to be hit on a schedule (e.g. daily cron on the
// server) — report generation only ever reads what's already stored, so
// users never wait on (or pay for) these calls.
//
//   curl -X POST https://valualab.store/api/trends/collect \
//        -H "x-cron-secret: $CRON_SECRET"
export async function POST(request: NextRequest) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: "서버에 CRON_SECRET이 설정되어 있지 않습니다." },
      { status: 503 },
    );
  }

  const provided = request.headers.get("x-cron-secret") ?? "";
  if (!secretsMatch(provided, expected)) {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 401 });
  }

  const results = await Promise.allSettled([
    collectXTrends(),
    collectInstagramTrends(),
    collectPinterestPins(),
  ]);

  const summary: CollectResult[] = results.map((result, index) =>
    result.status === "fulfilled"
      ? result.value
      : {
          source: (["x", "instagram", "pinterest"] as const)[index],
          status: "error",
          count: 0,
          message:
            result.reason instanceof Error
              ? result.reason.message
              : "알 수 없는 오류",
        },
  );

  return NextResponse.json({ results: summary });
}
