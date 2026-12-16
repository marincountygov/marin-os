#!/usr/bin/env node
// Copies each app's description from its own marin.yml (project.description) into catalog.json, and into the app's
// project record in projects.json (the one whose "@id" ends with the catalog id).
//   node scripts/sync-descriptions.js
// An app whose repo is not checked out next to this one, or whose marin.yml has no description yet, is left as it is.
// Only descriptions change: no app is added or removed. Run node scripts/build-cards.js afterward.
// The rules for the words are "Descriptions" in marin-digital-standards (content-design/interface-writing.md), and the
// App Shell's audit-descriptions.py checks them in each app.
"use strict";

const fs = require("fs");
const path = require("path");

const repoRoot = path.join(__dirname, "..");
const catalogPath = path.join(repoRoot, "catalog.json");

function descriptionFromManifest(id) {
  const folder = path.join(repoRoot, "..", id);
  if (!/^[a-z0-9-]+$/.test(id) || !fs.existsSync(path.join(folder, "marin.yml"))) return null;
  const { appDescription } = require(path.join(repoRoot, "vendor/marinos/description.js"));
  try {
    return appDescription(folder);
  } catch {
    return null;
  }
}

if (require.main === module) {
  const entries = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  let changed = 0;
  for (const entry of entries) {
    const own = descriptionFromManifest(entry.id);
    if (own && own !== entry.description) {
      entry.description = own;
      changed += 1;
    }
  }
  if (changed) fs.writeFileSync(catalogPath, JSON.stringify(entries, null, 2) + "\n");
  const projectsPath = path.join(repoRoot, "projects.json");
  const projects = JSON.parse(fs.readFileSync(projectsPath, "utf8"));
  let projectChanges = 0;
  for (const project of projects) {
    const entry = entries.find((e) => e.id === String(project["@id"] || "").split("/").pop());
    const own = entry && descriptionFromManifest(entry.id);
    if (own && own !== project.description) {
      project.description = own;
      projectChanges += 1;
    }
  }
  if (projectChanges) fs.writeFileSync(projectsPath, JSON.stringify(projects, null, 2) + "\n");
  console.log(`Updated ${changed} description(s) in catalog.json and ${projectChanges} in projects.json.`);
}

module.exports = { descriptionFromManifest };
