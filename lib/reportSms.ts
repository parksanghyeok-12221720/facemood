import { getReport, markReportSent } from "@/lib/reports";
import { getMatchReport, markMatchReportSent } from "@/lib/matchReports";
import { sendReportReadySms } from "@/lib/notify";
import type { SmsResult } from "@/lib/notify";

export type ReportKind = "report" | "match";

// Single place that sends the "report ready" SMS for a stored report and
// records it as sent — used both right after a report is first generated
// and by the admin "재발송" action. A report is only marked sent when
// Aligo actually accepted the message.
export async function deliverReportSms(
  kind: ReportKind,
  id: string,
  origin: string,
): Promise<SmsResult> {
  if (kind === "match") {
    const record = getMatchReport(id);
    if (!record) return { ok: false, reason: "리포트를 찾을 수 없습니다." };
    if (!record.phone) return { ok: false, reason: "연락처가 없습니다." };
    if (!record.fullReport) {
      return { ok: false, reason: "아직 리포트가 생성되지 않았습니다." };
    }

    const result = await sendReportReadySms(
      record.phone,
      `${origin}/match/report?id=${id}`,
      record.bundleCode,
      "FACEMOOD Premium 무료 이용",
    );
    if (result.ok) markMatchReportSent(id);
    return result;
  }

  const record = getReport(id);
  if (!record) return { ok: false, reason: "리포트를 찾을 수 없습니다." };
  if (!record.phone) return { ok: false, reason: "연락처가 없습니다." };
  if (!record.fullReport) {
    return { ok: false, reason: "아직 리포트가 생성되지 않았습니다." };
  }

  // A row carries at most one of these — Match-bundle and gender-bundle
  // are mutually exclusive checkout picks — so whichever is set (if any)
  // is the one to deliver. The gender-bundle label names the opposite of
  // this purchase's own tier, since that's what the code unlocks for the
  // partner.
  const bundleCode = record.bundleMatchCode ?? record.bundleGenderCode;
  const bundleLabel = record.bundleMatchCode
    ? "FACEMOOD Match 무료 이용"
    : record.tier === "male"
      ? "여자친구용 FACEMOOD Premium 무료 이용"
      : "남자친구용 FACEMOOD 무료 이용";

  const result = await sendReportReadySms(
    record.phone,
    `${origin}/report?id=${id}`,
    bundleCode,
    bundleLabel,
  );
  if (result.ok) markReportSent(id);
  return result;
}
