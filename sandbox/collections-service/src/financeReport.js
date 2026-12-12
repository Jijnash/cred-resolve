// Reference finance report: IST business day (UTC+5:30) and SUCCESS payments only
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function getIstDayBounds(nowIso) {
  const now = new Date(nowIso);
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const startUtcMs =
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0) -
    IST_OFFSET_MS;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000;
  return { start: new Date(startUtcMs), end: new Date(endUtcMs) };
}

function getFinanceDailySummary(payments, nowIso) {
  const { start, end } = getIstDayBounds(nowIso);
  const todaySuccess = payments.filter((p) => {
    const t = new Date(p.paid_at);
    return t >= start && t < end && p.status === "SUCCESS";
  });
  const collected = todaySuccess.reduce((sum, p) => sum + p.amount_inr, 0);
  return { collected, count: todaySuccess.length };
}

module.exports = { getFinanceDailySummary, getIstDayBounds };
