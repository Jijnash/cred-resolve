// Evaluates whether a call can be placed at nowIso under a calling window config
function getLocalMinutes(nowIso, tz) {
  const date = new Date(nowIso);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz || "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour").value);
  const minute = Number(parts.find((p) => p.type === "minute").value);
  return hour * 60 + minute;
}

function parseHHMM(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function canPlaceCall(nowIso, windowConfig) {
  const mins = getLocalMinutes(nowIso, windowConfig.tz);
  const start = parseHHMM(windowConfig.start);
  const end = parseHHMM(windowConfig.end);
  const allowed = mins >= start && mins < end;
  return {
    allowed,
    reason: allowed ? null : "OUTSIDE_CALLING_WINDOW",
    window: `${windowConfig.start}-${windowConfig.end} ${windowConfig.tz}`,
    policy_ref: windowConfig.policy_ref || null,
  };
}

module.exports = { canPlaceCall };
