import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE_NAME, verifyAdminSessionToken } from "@/lib/adminAuth";
import { deliverReportSms } from "@/lib/reportSms";
import type { ReportKind } from "@/lib/reportSms";

export const runtime = "nodejs";

// Behind nginx, nextUrl.origin is the internal address — SITE_URL is the
// public domain (same approach as the report PATCH routes).
function resolveSiteOrigin(request: NextRequest): string {
  const siteUrl = process.env.SITE_URL;
  if (siteUrl) return siteUrl.replace(/\/$/, "");
  return request.nextUrl.origin;
}

// Admin-only: resends the "report ready" SMS for an already-generated
// report. Marks it as sent only if the SMS provider accepts it.
export async function POST(request: NextRequest) {
  if (!verifyAdminSessionToken(request.cookies.get(ADMIN_COOKIE_NAME)?.value)) {
    return NextResponse.json({ error: "권한이 없습니다." }, { status: 401 });
  }

  let body: { kind?: string; id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "요청 형식을 읽을 수 없습니다." },
      { status: 400 },
    );
  }

  if (!body.id) {
    return NextResponse.json({ error: "id가 필요합니다." }, { status: 400 });
  }

  const kind: ReportKind = body.kind === "match" ? "match" : "report";
  const result = await deliverReportSms(kind, body.id, resolveSiteOrigin(request));

  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 422 });
  }
  return NextResponse.json({ ok: true });
}
