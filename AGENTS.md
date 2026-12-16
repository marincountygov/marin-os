# Working on MarinOS

## Architecture

MarinOS consumes a pinned, locally vendored Marin App Shell. The shell owns the banner, header, routing, Updates, footer, Feedback, shared styling, and common helpers. MarinOS owns its static app/docs directory, catalog/project data, About, Projects, Security and Status inventories, and platform-wide Accessibility score table.

`marin.yml` records `project.type: platform`, the authoritative `project.status`, and `platform.shell`. The explicit banner label must match project.status. Do not change project maturity as part of a shell upgrade.

## Before making changes

1. Register an app in `catalog.json`, its matching static card in `index.html` (the All apps page, `#apps`, and also the Apps section, `#home-apps`, when the app has a `featured` number), and `projects.json` together. Cards show the status only, never a Featured badge. An app with `"unlisted": true` has no card and is hidden everywhere on the page; keep its project out of Projects too. Every MarinOS site has an entry, because App Shell reads each site's address from here by `id`; a site MarinOS does not show is unlisted. Never write a site's address anywhere else. Organizations named in `projects.json` use the ids and names from `marin-data` (`data/organizations.json` is a copy; never edit it, run `python3 ../marin-data/scripts/sync_copies.py .`). Preserve name/URL/description/status and icon parity. Never convert the no-JavaScript directory into runtime-only rendering as part of maintenance.
2. Read the pinned App Shell component/integration documentation before adding shared behavior. Never edit `vendor/marinos/` or copy shell CSS/JS into `assets/`. Upgrade through the shell installer.
3. Keep the directory as the first `data-tab-section` group. Leave the platform-specific About, Projects, Security, Status, and Accessibility content in the app. `marin-app-info` generates only Updates to avoid duplicate IDs or replacing the platform inventories.
4. The header holds only the app's own tabs. MarinOS has none, so there is no `standard-links` attribute and no Menu button. About, Updates, Security, Accessibility and Tech are in the footer.
5. Preserve the footer's `hide-platform-link` attribute and `template[data-footer-links]` containing Status, Projects, then Quality. The shell puts About first and Security, Accessibility, Tech, Updates after them; the app name is plain text.
6. After changing `catalog.json`, `projects.json`, `external-projects.json` or a section's heading or first line in `index.html`, run `node scripts/build-search-index.js`. Search is the shell's `<marin-search>`; write no search code here. `search.html` keeps the home page's banner, header and footer.
7. Only the header title text links to `./`; do not wrap the icon, subtitle, or status badge in the home link. Use the supplied layout-grid SVG for header/favicon identity.

## Outside code

Do not add a library, package, font, GitHub Action, container, outside script or copied code on your own. This goes for people and tools, tests included.

1. Try without it: the browser, Node or Python, the App Shell, Marin UI, or something already on `marin-digital-standards/security/approved-dependencies.json`.
2. If that does not work, stop. Fill in the request form in `marin-digital-standards/security/dependencies.md` and give it to the platform owner.
3. Add it only after the list has it, at the exact version listed.

`.github/workflows/shared-checks.yml` checks every pull request against the list. Never change that file, or hide a file from the check, to make it pass.

## Before finishing

Run `bash scripts/check.sh`. It includes the existing catalog, project, Lighthouse, and security validators plus the new App Shell integration and managed-asset checks. Run `bash scripts/check.sh --browser` when Python Playwright and Chromium are available. State skipped or limited tests accurately; in-memory fixtures are not HTTP browser tests.

Review no-JavaScript directory use, all eight footer destinations, project filtering/sorting, the platform inventories, keyboard focus and Escape, narrow widths, and light/dark mode. Preserve `.nojekyll`, security files and reporting contacts. A shell upgrade is not a new security or accessibility review.

## Accessibility data

`lighthouse.json` is written every week by marin-data's Lighthouse job and read from the shell's data address (`window.marinDataUrl`). Do not hand-edit scores. The platform table uses this file and the App Shell `window.marinScoreGauge` helper. Do not replace it with a single-app score panel.

## Tech data

`tech-components.json` lists shared building blocks (Marin App Shell, Marin UI) that get Tech details here without being catalog apps; they are never added to `catalog.json`.

`tech.json` and its SBOMs are written every week by marin-data's "Update tech data" job and read from the shell's data address. The `data/` copies in this repo are frozen and go once every app reads the data address. Do not hand-edit them. The portfolio table in `#tech` reads `tech.json`; the MarinOS block under it is filled by the App Shell. AI use (`ai:`) and outside services (`services:`) are declared in each app's `marin.yml` and never inferred; a missing declaration stays "Not documented". Never put credentials or secret names in `services:`.

## Reference repositories

- `marin-app-shell`: component/runtime API, release installer, tests, and shared UI behavior.
- `marin-ui`: upstream design system, consumed through the shell rather than independently synced.
- `marin-digital-standards`: canonical content, accessibility, brand, and security standards.
- `marin-skills`: agent workflows for building and maintaining the apps.
- `marin-app-template`: starter for new apps, not an update source for existing applications.
