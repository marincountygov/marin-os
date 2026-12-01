#!/usr/bin/env node
// Fails (so the weekly run turns red and GitHub emails the owner) when an app has failed to score on two scans in a row.
// Run after the scan has committed data/lighthouse.json, so the results are saved either way. Needs no network.

const fs = require("fs");
const path = require("path");
const { failingApps } = require("./scan-health.js");

const dataPath = path.join(__dirname, "..", "data", "lighthouse.json");
if (!fs.existsSync(dataPath)) {
  console.log("data/lighthouse.json doesn't exist yet.");
  process.exit(0);
}
const failing = failingApps(JSON.parse(fs.readFileSync(dataPath, "utf8")));
if (!failing.length) {
  console.log("Every app scored on its latest scan, or has not failed for two scans in a row.");
  process.exit(0);
}
for (const app of failing) {
  const since = app.lastSuccessAt ? `its last score was ${app.lastSuccessAt.slice(0, 10)}` : "it has never scored";
  console.log(`::error title=${app.id} has not scored for ${app.days} days::${app.id} failed on its latest scan and has been failing since ${app.firstFailedAt.slice(0, 10)}; ${since}. ${app.error}`.trim());
}
console.error(`\n${failing.length} app${failing.length === 1 ? "" : "s"} failing for two scans in a row: ${failing.map((a) => a.id).join(", ")}.`);
process.exit(1);
