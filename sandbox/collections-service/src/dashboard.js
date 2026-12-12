// Today's collection summary shown on the ops dashboard
function getDailyCollectionSummary(payments, nowIso) {
  const start = new Date(nowIso);
  start.setUTCHours(0, 0, 0, 0);                 // BUG A: business day is IST, not UTC
  const today = payments.filter((p) => new Date(p.paid_at) >= start);
  const collected = today
    .filter((p) => p.status !== "FAILED")        // BUG B: REVERSED (and PENDING) still counted
    .reduce((sum, p) => sum + p.amount_inr, 0);
  return { collected, count: today.length };
}

module.exports = { getDailyCollectionSummary };
