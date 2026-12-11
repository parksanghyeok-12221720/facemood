// Sends a "your report is ready" SMS via Aligo (알리고).
// Requires ALIGO_API_KEY, ALIGO_USER_ID, ALIGO_SENDER in .env.local.
//
// Aligo restricts the API key to pre-registered caller IPs — if this
// starts failing with result_code -101 ("인증오류입니다.-IP"), the
// server's public IP needs to be added in the Aligo dashboard.

export type SmsResult = { ok: true } | { ok: false; reason: string };

// Resolves (never throws) with whether the SMS was actually accepted by
// Aligo, so callers only record a report as "sent" on a real success.
export async function sendReportReadySms(
  phone: string,
  reportUrl: string,
  bundleCode?: string | null,
  bundleProductLabel?: string,
): Promise<SmsResult> {
  const apiKey = process.env.ALIGO_API_KEY;
  const userId = process.env.ALIGO_USER_ID;
  const sender = process.env.ALIGO_SENDER;

  if (!apiKey || !userId || !sender) {
    console.warn(
      `[notify] ALIGO_API_KEY/ALIGO_USER_ID/ALIGO_SENDER가 설정되지 않아 SMS를 보내지 않았습니다. (to: ${phone}, url: ${reportUrl})`,
    );
    return { ok: false, reason: "서버에 알리고(ALIGO) 설정이 없습니다." };
  }

  const receiver = phone.replace(/\D/g, "");
  if (!receiver) {
    console.warn(`[notify] 연락처 형식이 올바르지 않아 SMS를 보내지 않았습니다. (raw: ${phone})`);
    return { ok: false, reason: "연락처 형식이 올바르지 않습니다." };
  }

  const bundleLine = bundleCode
    ? `\n\n${bundleProductLabel ?? "무료 이용"} 코드: ${bundleCode}\n결제 화면의 '코드가 있으신가요?'에 입력하면 무료로 이용하실 수 있어요.`
    : "";

  const body = new URLSearchParams({
    key: apiKey,
    user_id: userId,
    sender: sender.replace(/\D/g, ""),
    receiver,
    msg: `[FACEMOOD] 상세 리포트가 완성됐어요!\n지금 확인해보세요: ${reportUrl}${bundleLine}`,
    title: "FACEMOOD 리포트 완성",
  });

  try {
    const response = await fetch("https://apis.aligo.in/send/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const data = await response.json();

    if (String(data.result_code) !== "1") {
      console.error("[notify] 알리고 SMS 발송 실패", data);
      return {
        ok: false,
        reason: `알리고 오류 ${data.result_code}: ${data.message ?? "알 수 없는 오류"}`,
      };
    }
    return { ok: true };
  } catch (error) {
    console.error("[notify] 알리고 SMS 발송 중 오류", error);
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "SMS 발송 중 오류",
    };
  }
}
