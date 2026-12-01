#!/usr/bin/env node
// Checks what scripts/lighthouse.js records from a PageSpeed result, without calling the service.
const assert = require("assert");
const { extractSpeed } = require("./lighthouse.js");

const full = { categories: { performance: { score: 0.994 } }, audits: { "cumulative-layout-shift": { numericValue: 0.025423735 } } };
assert.deepStrictEqual(extractSpeed(full), { performance: 99, layoutShift: 0.025 });
const everything = { categories: { performance: { score: 0.994 }, "best-practices": { score: 1 }, seo: { score: 0.92 } }, audits: { "cumulative-layout-shift": { numericValue: 0 } } };
assert.deepStrictEqual(extractSpeed(everything), { performance: 99, layoutShift: 0, bestPractices: 100, seo: 92 });
assert.deepStrictEqual(extractSpeed({ categories: {}, audits: {} }), {}, "nothing measured, nothing recorded");
assert.deepStrictEqual(extractSpeed({ categories: { performance: { score: null } }, audits: { "cumulative-layout-shift": { numericValue: 0 } } }), { layoutShift: 0 }, "a shift of 0 is a real result; a missing score is left out");
console.log("Lighthouse result handling: PASS");

// ---- scan(): desktop and failures, with the PageSpeed request replaced ----
const { scan } = require("./lighthouse.js");
const app = { id: "marin-x", name: "X", url: "https://example.test/x/" };
const ok = (a11y, perf, shift = 0) => ({
  ok: true,
  body: { lighthouseResult: { lighthouseVersion: "13", categories: { accessibility: { score: a11y, auditRefs: [] }, performance: { score: perf }, "best-practices": { score: 1 }, seo: { score: 1 } }, audits: { "cumulative-layout-shift": { numericValue: shift } } } },
});
const fails = (status = 400) => ({ ok: false, status, message: `PageSpeed API returned ${status}` });

(async () => {
  // A success carries the phone result and the desktop one beside it.
  let entry = await scan(app, null, async (url, strategy) => (strategy === "mobile" ? ok(1, 0.9, 0.02) : ok(1, 0.99, 0)));
  assert.equal(entry.status, "success");
  assert.deepEqual([entry.score, entry.performance, entry.layoutShift], [100, 90, 0.02]);
  assert.deepEqual(entry.desktop, { score: 100, performance: 99, bestPractices: 100, seo: 100, layoutShift: 0 });

  // If the desktop test cannot be done the phone result stands and the desktop one is left out, never written as zero.
  entry = await scan(app, null, async (url, strategy) => (strategy === "mobile" ? ok(1, 0.9) : fails(500)));
  assert.equal(entry.status, "success");
  assert.ok(!("desktop" in entry));

  // A first failure records when it began and keeps the last good result, desktop included.
  const good = { status: "success", score: 100, performance: 90, testedAt: "2026-11-20T10:00:00.000Z", desktop: { score: 100, performance: 99 } };
  const first = await scan(app, good, async () => fails(400));
  assert.equal(first.status, "unavailable");
  assert.equal(first.firstFailedAt, first.attemptedAt);
  assert.deepEqual(first.lastSuccess.desktop, { score: 100, performance: 99 });

  // A second failure keeps the first date; an old entry without one uses its own attempt date.
  const earlier = { ...first, attemptedAt: "2026-11-24T10:00:00.000Z", firstFailedAt: "2026-11-17T10:00:00.000Z" };
  assert.equal((await scan(app, earlier, async () => fails(400))).firstFailedAt, "2026-11-17T10:00:00.000Z");
  const legacy = { status: "unavailable", attemptedAt: "2026-11-10T10:00:00.000Z", lastSuccess: good.lastSuccess };
  assert.equal((await scan(app, legacy, async () => fails(400))).firstFailedAt, "2026-11-10T10:00:00.000Z");

  // A success clears it.
  entry = await scan(app, earlier, async () => ok(1, 1));
  assert.ok(!("firstFailedAt" in entry) && !("error" in entry));
  console.log("Scan results, desktop and failures: PASS");
})().catch((error) => { console.error(error); process.exit(1); });
