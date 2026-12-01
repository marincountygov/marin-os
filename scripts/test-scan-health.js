#!/usr/bin/env node
// Checks which apps count as failing, without calling the service.
const assert = require("assert");
const { failingApps, FAILING_DAYS } = require("./scan-health.js");

const day = (n) => new Date(Date.UTC(2026, 10, 1 + n, 10)).toISOString(); // Nov 1 + n
const data = (apps) => ({ apps });
const failed = (firstDay, latestDay, over = {}) => ({ status: "unavailable", firstFailedAt: day(firstDay), attemptedAt: day(latestDay), error: "NO_FCP", lastSuccess: { score: 100, testedAt: day(firstDay - 7) }, ...over });

assert.equal(FAILING_DAYS, 6);
assert.deepEqual(failingApps(data({ a: { status: "success" } })), [], "an app that scored is not failing");
assert.deepEqual(failingApps(data({ a: { status: "not-tested" } })), [], "an app with no address is not failing");
assert.deepEqual(failingApps(data({ a: failed(10, 10) })), [], "one failed scan is not two in a row");
assert.deepEqual(failingApps(data({ a: failed(10, 11) })), [], "a rerun the next day is not another week");
const two = failingApps(data({ a: failed(10, 17) }));
assert.equal(two.length, 1, "failing on two weekly scans is flagged");
assert.deepEqual([two[0].id, two[0].days, two[0].lastSuccessAt], ["a", 7, day(3)]);
assert.equal(failingApps(data({ a: failed(10, 17, { error: "x" }), b: failed(1, 17), c: { status: "success" } })).map((a) => a.id).join(), "b,a", "longest first");
assert.equal(failingApps(data({ a: { status: "error", attemptedAt: day(1) } })).length, 0, "an old entry with one attempt date is one failure");
assert.deepEqual(failingApps(data({ a: failed(10, 17, { lastSuccess: undefined }) })).map((a) => a.lastSuccessAt), [null], "an app that never scored says so");
assert.deepEqual(failingApps(null), []);
console.log("Scan health: PASS");
