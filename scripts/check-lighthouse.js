#!/usr/bin/env node
// Validates data/lighthouse.json (see schemas/lighthouse.schema.json) and that
// every app in catalog.json, plus MarinOS itself, has an entry. No
// dependencies. A missing file passes with a note: the first scan creates it
// (node scripts/lighthouse.js, or the "Lighthouse accessibility" workflow).

const fs = require("fs");
const path = require("path");

const repoRoot = path.join(__dirname, "..");
const dataPath = path.join(repoRoot, "data", "lighthouse.json");
const STATUSES = ["success", "not-tested", "unavailable", "error"];

function main() {
  if (!fs.existsSync(dataPath)) {
    console.log("data/lighthouse.json doesn't exist yet — run a scan to create it.");
    return;
  }
  const errors = [];
  const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));

  if (!data.generatedAt || Number.isNaN(Date.parse(data.generatedAt))) errors.push('"generatedAt" must be a date-time.');
  if (data.standard !== "WCAG 2.2 AA") errors.push('"standard" must be "WCAG 2.2 AA".');
  if (!data.source || data.source.category !== "accessibility" || data.source.service !== "PageSpeed Insights API") {
    errors.push('"source" must name Google Lighthouse / PageSpeed Insights API / accessibility.');
  }
  if (!data.apps || typeof data.apps !== "object") {
    errors.push('"apps" must be an object keyed by catalog id.');
  } else {
    const ids = ["marin-os", ...JSON.parse(fs.readFileSync(path.join(repoRoot, "catalog.json"), "utf8")).map((a) => a.id)];
    for (const id of ids) {
      const entry = data.apps[id];
      if (!entry) {
        errors.push(`No entry for "${id}".`);
        continue;
      }
      if (!STATUSES.includes(entry.status)) errors.push(`"${id}" has status "${entry.status}", not one of: ${STATUSES.join(", ")}.`);
      if (entry.status === "success") {
        if (!Number.isInteger(entry.score) || entry.score < 0 || entry.score > 100) errors.push(`"${id}" success needs an integer score 0-100.`);
        if (!entry.testedAt) errors.push(`"${id}" success needs "testedAt".`);
        if ("performance" in entry && (!Number.isInteger(entry.performance) || entry.performance < 0 || entry.performance > 100)) errors.push(`"${id}" performance must be an integer 0-100.`);
        if ("desktop" in entry) {
          const desktop = entry.desktop || {};
          for (const key of ["score", "performance", "bestPractices", "seo"]) {
            if (key in desktop && (!Number.isInteger(desktop[key]) || desktop[key] < 0 || desktop[key] > 100)) errors.push(`"${id}" desktop ${key} must be an integer 0-100.`);
          }
          if ("layoutShift" in desktop && (typeof desktop.layoutShift !== "number" || desktop.layoutShift < 0)) errors.push(`"${id}" desktop layoutShift must be a number of 0 or more.`);
        }
        for (const key of ["bestPractices", "seo"]) {
          if (key in entry && (!Number.isInteger(entry[key]) || entry[key] < 0 || entry[key] > 100)) errors.push(`"${id}" ${key} must be an integer 0-100.`);
        }
        if ("layoutShift" in entry && (typeof entry.layoutShift !== "number" || entry.layoutShift < 0)) errors.push(`"${id}" layoutShift must be a number of 0 or more.`);
      } else if ("firstFailedAt" in entry && Number.isNaN(Date.parse(entry.firstFailedAt))) {
        errors.push(`"${id}" firstFailedAt must be a date-time.`);
      } else if ("score" in entry) {
        // The one rule that matters most: a failure must never look like a low score.
        errors.push(`"${id}" is "${entry.status}" but has a "score" — failures keep the old score under "lastSuccess".`);
      }
    }
    for (const id of Object.keys(data.apps)) {
      if (!ids.includes(id)) errors.push(`"${id}" isn't in catalog.json.`);
    }
  }

  if (errors.length > 0) {
    console.error("data/lighthouse.json has problems:\n");
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log(`data/lighthouse.json is valid (${Object.keys(data.apps).length} apps).`);
}

main();
