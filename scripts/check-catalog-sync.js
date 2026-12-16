#!/usr/bin/env node
// Confirms catalog.json is complete and the app cards in index.html match it.
// No dependencies — this repo has no build step and this check shouldn't add one.
//
// The cards are written by build-cards.js, which the shell's card function draws. An entry with
// "unlisted": true is hidden from both lists (and from the banner menu, search and the inventories)
// and has no card. Cards show the status only: the Apps section is what features an app.

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const repoRoot = path.join(__dirname, "..");
const catalogPath = path.join(repoRoot, "catalog.json");

// MarinOS app-maturity status — see index.html's #status section for what
// each one means. "active"/"prototype" (this file's own values until
// 2026-10-02, and still what some apps' marin.yml says) are deliberately not
// in this list: this enum, not a status.json file, so every entry must use
// exactly one of these, and a value from the earlier, undocumented
// free-for-all should fail loudly rather than pass through.
const VALID_STATUSES = ["alpha", "beta", "live"];

function readCatalog() {
  const raw = fs.readFileSync(catalogPath, "utf8");
  const entries = JSON.parse(raw);
  for (const entry of entries) {
    for (const field of ["id", "name", "url", "description", "status"]) {
      if (!entry[field]) {
        throw new Error(`catalog.json entry ${entry.id || "(no id)"} is missing required field "${field}"`);
      }
    }
    if (entry.unlisted !== undefined && entry.unlisted !== true) {
      throw new Error(`catalog.json entry "${entry.id}" has an unlisted value that isn't true. Leave the field out for a listed app.`);
    }
    // Listed entries are apps or docs. An unlisted entry may also be a site that is only in the catalog for its address.
    if (!(entry.unlisted ? ["app", "docs", "platform", "data"] : ["app", "docs"]).includes(entry.type)) {
      throw new Error(`catalog.json entry "${entry.id}" has type "${entry.type}". Use app or docs (platform or data only for an unlisted site).`);
    }
    if (new Set(entries.map((other) => other.id)).size !== entries.length) {
      throw new Error("catalog.json has two entries with the same id. App Shell looks addresses up by id, so each id is listed once.");
    }
    if (entry.unlisted && entry.featured !== undefined) {
      throw new Error(`catalog.json entry "${entry.id}" is unlisted and featured. An unlisted app cannot be featured.`);
    }
    if (entry.featured !== undefined && !(Number.isInteger(entry.featured) && entry.featured > 0)) {
      throw new Error(`catalog.json entry "${entry.id}" has a featured value that isn't a whole number from 1 up.`);
    }
    if (!VALID_STATUSES.includes(entry.status)) {
      throw new Error(
        `catalog.json entry "${entry.id}" has status "${entry.status}", which isn't one of: ${VALID_STATUSES.join(", ")}.`
      );
    }
  }
  return entries;
}

// An app description follows "Descriptions" in marin-digital-standards (content-design/interface-writing.md): a verb
// first, at most 60 characters, no period. It is written once, in the app's own marin.yml. When that repo is checked out
// next to this one and has one, the catalog must use the same words (node scripts/sync-descriptions.js copies them).
const { descriptionFromManifest } = require("./sync-descriptions.js");

function checkDescriptions(entries) {
  const problems = [];
  for (const entry of entries) {
    const own = descriptionFromManifest(entry.id);
    if (own && own !== entry.description) problems.push(`${entry.id}: the description is not the one in ../${entry.id}/marin.yml; run node scripts/sync-descriptions.js`);
  }
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}

checkDescriptions(readCatalog());
try {
  execFileSync(process.execPath, [path.join(__dirname, "build-cards.js"), "--check"], { stdio: "inherit" });
} catch {
  process.exit(1);
}
