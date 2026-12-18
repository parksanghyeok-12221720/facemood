// Toss Payments refuses to reuse an orderId once it has been approved and
// then cancelled ("이미 승인 및 취소가 진행된 중복된 주문번호"), which blocked
// anyone from paying again after a refund because the orderId used to be the
// report id itself. Each payment attempt now sends "<reportId>_<nonce>" to
// Toss, and the server/success page strip the suffix to get the report id back.
// A report id is a 36-char UUID, so the suffix is everything after it.

const REPORT_ID_LENGTH = 36;

export function makeOrderId(reportId: string): string {
  const nonce = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return `${reportId}_${nonce}`;
}

export function reportIdFromOrderId(orderId: string): string {
  return orderId.length > REPORT_ID_LENGTH && orderId[REPORT_ID_LENGTH] === "_"
    ? orderId.slice(0, REPORT_ID_LENGTH)
    : orderId;
}
