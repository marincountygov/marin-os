#!/usr/bin/env node
// Writes the app cards in index.html from catalog.json: the featured apps on the home page, and every app on All apps.
//
//   node scripts/build-cards.js            # write the cards
//   node scripts/build-cards.js --check    # exit 1 when index.html does not match catalog.json
//
// The shell draws each card (vendor/marinos/card.js), so never edit the cards in the page. They sit between these lines:
//   <!-- BEGIN generated apps: featured --> … <!-- END generated apps -->
//   <!-- BEGIN generated apps: all --> … <!-- END generated apps -->
// An app with "unlisted": true has no card.

const fs = require("fs");
const path = require("path");
const { marinCards } = require("../vendor/marinos/card.js");

const ROOT = path.join(__dirname, "..");
const INDEX = path.join(ROOT, "index.html");
const STATUS = { live: "Live", beta: "Beta", alpha: "Alpha" };

const apps = JSON.parse(fs.readFileSync(path.join(ROOT, "catalog.json"), "utf8")).filter((app) => !app.unlisted);
const byFeatured = (a, b) => (a.featured ?? Infinity) - (b.featured ?? Infinity);
const rank = Object.keys(STATUS);

const LISTS = {
  // The featured apps, in featured-number order.
  featured: apps.filter((app) => app.featured !== undefined).sort((a, b) => byFeatured(a, b) || a.name.localeCompare(b.name)),
  // Every app: featured first, then live, beta and alpha, each A to Z.
  all: [...apps].sort((a, b) => byFeatured(a, b) || rank.indexOf(a.status) - rank.indexOf(b.status) || a.name.localeCompare(b.name)),
};

const record = (app) => ({
  id: app.id,
  name: app.name,
  href: app.url,
  text: app.description,
  icon: app.icon,
  status: { label: STATUS[app.status], kind: app.status },
});

function render(page) {
  for (const [list, members] of Object.entries(LISTS)) {
    const block = new RegExp(`^([ \\t]*)(<!-- BEGIN generated apps: ${list} -->\\n)[\\s\\S]*?([ \\t]*<!-- END generated apps -->)`, "m");
    if (!block.test(page)) throw new Error(`index.html has no "<!-- BEGIN generated apps: ${list} -->" and "<!-- END generated apps -->" lines.`);
    page = page.replace(block, (_, indent, begin, end) => indent + begin
      + marinCards(members.map(record), { tag: "article", icons: true, actions: false }).split(/(?<=<\/article>)/).map((card) => `${indent}${card}\n`).join("") + end);
  }
  return page;
}

const page = fs.readFileSync(INDEX, "utf8");
const wanted = render(page);
if (wanted === page) {
  console.log(`The app cards match catalog.json: ${LISTS.all.length} apps, ${LISTS.featured.length} featured.`);
} else if (process.argv.includes("--check")) {
  console.error("index.html does not match catalog.json; run node scripts/build-cards.js");
  process.exit(1);
} else {
  fs.writeFileSync(INDEX, wanted);
  console.log(`Wrote the app cards from catalog.json: ${LISTS.all.length} apps, ${LISTS.featured.length} featured.`);
}
