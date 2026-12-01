"use strict";

// Which apps have stopped scoring. The scan runs weekly, so an app whose failures began at least FAILING_DAYS before its latest
// attempt has failed on two scans in a row. A rerun on the same day is not another week.

const FAILING_DAYS = 6;

/** `data` is data/lighthouse.json. Returns [{ id, firstFailedAt, attemptedAt, days, lastSuccessAt, error }], longest first. */
function failingApps(data, { days = FAILING_DAYS } = {}) {
  const failing = [];
  for (const [id, entry] of Object.entries((data && data.apps) || {})) {
    if (!entry || entry.status === "success" || entry.status === "not-tested") continue;
    const first = Date.parse(entry.firstFailedAt || entry.attemptedAt || "");
    const latest = Date.parse(entry.attemptedAt || "");
    if (Number.isNaN(first) || Number.isNaN(latest)) continue;
    const lasted = (latest - first) / 86400000;
    if (lasted >= days) {
      failing.push({
        id,
        firstFailedAt: new Date(first).toISOString(),
        attemptedAt: new Date(latest).toISOString(),
        days: Math.floor(lasted),
        lastSuccessAt: (entry.lastSuccess && entry.lastSuccess.testedAt) || null,
        error: entry.error || "",
      });
    }
  }
  return failing.sort((a, b) => b.days - a.days);
}

module.exports = { failingApps, FAILING_DAYS };
