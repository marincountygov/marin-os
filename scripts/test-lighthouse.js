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
