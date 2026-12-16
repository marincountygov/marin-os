// An app marked "unlisted": true in catalog.json is hidden everywhere on MarinOS: the cards, the inventories and Projects.
const isListed = (app) => !app.unlisted;
// A MarinOS project's catalog id ends its "@id" (…/id/project/marin-pulse); its address is that catalog entry's.
const projectId = (project) => String((project && project["@id"]) || "").split("/").pop();
const unlistedIds = (catalog) => new Set((Array.isArray(catalog) ? catalog : []).filter((app) => app.unlisted).map((app) => app.id));
const withoutUnlistedProjects = (projects, hidden) => projects.filter((project) => !hidden.has(projectId(project)));

(() => {
  // Renders the #security section's "Applications" table live: catalog.json
  // (same-origin) gives the list of apps, then each app's own security.json
  // is read straight from its Pages site (GitHub Pages serves
  // access-control-allow-origin: *). Nothing is generated or committed, so
  // the table can't go stale — each app stays the single source of truth for
  // its own security information. MarinOS-specific, so it lives here and not
  // in vendor/marinos/marinos.js. Lazy-loads once #security becomes visible, the
  // same way vendor/marinos/marinos.js's Updates and per-app Security features do.
  const section = document.querySelector("#security");
  const status = document.querySelector("[data-inventory-status]");
  const table = document.querySelector("[data-inventory-table]");
  const tbody = document.querySelector("[data-inventory-body]");
  if (!section || !status || !table || !tbody) return;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const PROFILE_LABELS = {
    "public-web": "Public web",
    "public-api": "Public API",
    authenticated: "Authenticated",
    internal: "Internal",
    custom: "Custom",
  };

  // 404 means "no security.json yet" (a real, expected state); anything else
  // that fails is "couldn't check", which is a different claim and is shown
  // as such rather than being reported as unconfigured.
  async function readSecurity(url) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (response.status === 404) return { state: "missing" };
      if (!response.ok) return { state: "unavailable" };
      const config = await response.json();
      return {
        state: "configured",
        profile: config.profile,
        lastReviewed: config.review && config.review.lastReviewed,
      };
    } catch {
      return { state: "unavailable" };
    }
  }

  function rowFor(app, result) {
    const nameCell = `<a href="${escapeHtml(app.url)}">${escapeHtml(app.name)}</a>`;
    if (result.state === "missing") {
      return `<tr><td>${nameCell}</td><td colspan="2">Not yet configured</td><td>&mdash;</td></tr>`;
    }
    if (result.state === "unavailable") {
      return `<tr><td>${nameCell}</td><td colspan="2">Couldn't check right now</td><td>&mdash;</td></tr>`;
    }
    // MarinOS's own row links to the section already on this page.
    const securityUrl = app.self ? "#security" : new URL("#security", app.url).href;
    const profileLabel = PROFILE_LABELS[result.profile] || result.profile || "Not set";
    return (
      `<tr><td>${nameCell}</td>` +
      `<td>${escapeHtml(profileLabel)}</td>` +
      `<td>${escapeHtml(result.lastReviewed || "Unknown")}</td>` +
      `<td><a href="${escapeHtml(securityUrl)}">Security</a></td></tr>`
    );
  }

  let loaded = false;
  async function loadInventory() {
    if (loaded) return;
    status.textContent = "Loading MarinOS…";
    try {
      const response = await fetch("catalog.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`catalog fetch failed: ${response.status}`);
      const catalog = await response.json();

      // MarinOS is in scope but doesn't list itself in its own catalog.
      const apps = [{ id: "marin-os", name: "MarinOS", url: "./", self: true }, ...catalog.filter(isListed)];
      const results = await Promise.all(
        apps.map((app) => readSecurity(app.self ? "security.json" : new URL("security.json", app.url).href))
      );

      loaded = true;
      tbody.innerHTML = apps.map((app, i) => rowFor(app, results[i])).join("");
      table.hidden = false;
      status.textContent = "Read live from each application's own security information.";
    } catch (error) {
      loaded = true;
      console.error(error);
      status.textContent = "Couldn't load the application security inventory right now.";
    }
  }

  if (!section.hidden) loadInventory();

  new MutationObserver(() => {
    if (!section.hidden) loadInventory();
  }).observe(section, { attributes: true, attributeFilter: ["hidden"] });
})();

(() => {
  // Renders the #status section's "App status" table live: catalog.json
  // (same-origin) already has every app's current status, so unlike the
  // Security table above, no per-app fetch is needed — one request covers
  // the whole table. MarinOS doesn't list itself in its own catalog.json
  // (same as the Security table's own comment notes), so it isn't a row
  // here either — this table is exactly "every app in catalog.json."
  const section = document.querySelector("#status");
  const status = document.querySelector("[data-status-inventory-status]");
  const table = document.querySelector("[data-status-inventory-table]");
  const tbody = document.querySelector("[data-status-inventory-body]");
  if (!section || !status || !table || !tbody) return;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // The one place the badge's visible label text is set — must match the
  // Alpha/Beta/Live headings hand-authored above in this same section, and
  // the data-status values vendor/marinos/marinos.css's .app-status rules support.
  const STATUS_LABELS = { alpha: "Alpha", beta: "Beta", live: "Live" };

  function renderStatusBadge(appStatus) {
    const label = STATUS_LABELS[appStatus] || appStatus;
    return `<span class="app-status" data-status="${escapeHtml(appStatus)}">${escapeHtml(label)}</span>`;
  }

  function rowFor(app) {
    const nameCell = `<a href="${escapeHtml(app.url)}">${escapeHtml(app.name)}</a>`;
    return (
      `<tr><td>${nameCell}</td>` +
      `<td>${renderStatusBadge(app.status)}</td>` +
      `<td>${escapeHtml(app.description || "")}</td></tr>`
    );
  }

  let loaded = false;
  async function loadInventory() {
    if (loaded) return;
    status.textContent = "Loading MarinOS…";
    try {
      const response = await fetch("catalog.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`catalog fetch failed: ${response.status}`);
      const catalog = (await response.json()).filter(isListed);

      loaded = true;
      tbody.innerHTML = catalog.map(rowFor).join("");
      table.hidden = false;
      status.textContent = `${catalog.length} app${catalog.length === 1 ? "" : "s"}, read live from catalog.json.`;
    } catch (error) {
      loaded = true;
      console.error(error);
      status.textContent = "Couldn't load the application status inventory right now.";
    }
  }

  if (!section.hidden) loadInventory();

  new MutationObserver(() => {
    if (!section.hidden) loadInventory();
  }).observe(section, { attributes: true, attributeFilter: ["hidden"] });
})();

(() => {
  // Renders the #projects section's table live from two schemaGov Project
  // files: projects.json (MarinOS's own projects) and external-projects.json
  // (everyone else's). Both are same-origin; one failing doesn't blank the
  // other. Status shows the project's digital service phase (`phase`), not
  // its active/inactive `status` field. Sorting needs no code here — the
  // header buttons and data-sort-* row attributes are handled generically by
  // vendor/marinos/marinos.js.
  const section = document.querySelector("#projects");
  const status = document.querySelector("[data-projects-status]");
  const table = document.querySelector("[data-projects-table]");
  const tbody = document.querySelector("[data-projects-body]");
  if (!section || !status || !table || !tbody) return;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const PHASE_BADGES = ["alpha", "beta", "live"];
  const AUDIENCE_LABELS = { internal: "Internal", external: "External" };
  const EMPTY = "&mdash;";

  async function readProjects(url) {
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) return null;
      const projects = await response.json();
      return Array.isArray(projects) ? projects : null;
    } catch {
      return null;
    }
  }

  function names(references) {
    return (Array.isArray(references) ? references : [references])
      .map((reference) => reference && reference.name)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
      .join(", ");
  }

  function rowFor(project, catalog) {
    const url = project.url || ((Array.isArray(catalog) ? catalog : []).find((app) => app.id === projectId(project)) || {}).url;
    const title = url
      ? `<a href="${escapeHtml(url)}">${escapeHtml(project.name)}</a>`
      : escapeHtml(project.name);
    const phaseName = (project.phase && project.phase.name) || "";
    const phaseCode = String((project.phase && project.phase["@id"]) || "").split("/").pop();
    const badge = !phaseName
      ? EMPTY
      : PHASE_BADGES.includes(phaseCode)
        ? `<span class="app-status" data-status="${phaseCode}">${escapeHtml(phaseName)}</span>`
        : escapeHtml(phaseName);
    const parent = names(project.parentOrganization);
    const members = names(project.member);
    const audience = (Array.isArray(project.audience) ? project.audience : [])
      .map((value) => AUDIENCE_LABELS[value] || value)
      .join(", ");
    return (
      `<tr data-project-status="${escapeHtml(project.status || "")}"` +
      ` data-sort-title="${escapeHtml(project.name)}"` +
      ` data-sort-status="${escapeHtml(phaseName)}"` +
      ` data-sort-parent="${escapeHtml(parent)}">` +
      `<td>${title}${project.description ? `<br>${escapeHtml(project.description)}` : ""}</td>` +
      `<td>${badge}</td>` +
      `<td>${parent ? escapeHtml(parent) : EMPTY}</td>` +
      `<td>${members ? escapeHtml(members) : EMPTY}</td>` +
      `<td>${audience ? escapeHtml(audience) : EMPTY}</td></tr>`
    );
  }

  // Status tabs filter by the project's ProjectStatus (schemaGov) by hiding
  // rows rather than re-rendering, so the table's current sort order is kept.
  const tabs = Array.from(document.querySelectorAll("[data-projects-tabs] [role=tab]"));
  let activeStatus = "all";
  let loadMessage = "";

  function applyFilter() {
    let shown = 0;
    tbody.querySelectorAll("tr").forEach((row) => {
      const match = activeStatus === "all" || row.dataset.projectStatus === activeStatus;
      row.hidden = !match;
      if (match) shown += 1;
    });
    table.hidden = !shown;
    status.textContent = loadMessage || (shown ? "" : "No projects with this status.");
  }

  function selectTab(tab) {
    activeStatus = tab.dataset.projectStatus;
    tabs.forEach((other) => {
      other.setAttribute("aria-selected", String(other === tab));
    });
    applyFilter();
  }

  // Arrow keys / Home / End and the one-tab-stop behavior come from the shared
  // shell (any [role="tablist"]); a click is all this needs to handle.
  tabs.forEach((tab) => tab.addEventListener("click", () => selectTab(tab)));

  let loaded = false;
  async function loadProjects() {
    try {
      await fillProjects();
    } finally {
      // Let go of the screen of space held while the data loads (the shell's data-loading rule).
      document.querySelector("[data-projects-wrap]")?.removeAttribute("data-loading");
    }
  }

  async function fillProjects() {
    if (loaded) return;
    status.textContent = "Loading MarinOS…";
    const [marinos, external, catalog] = await Promise.all([
      readProjects("projects.json"),
      readProjects("external-projects.json"),
      fetch("catalog.json", { cache: "no-store" }).then((response) => (response.ok ? response.json() : [])).catch(() => []),
    ]);
    loaded = true;
    if (!marinos && !external) {
      status.textContent = "Couldn't load projects right now.";
      return;
    }
    // Alphabetical by title, matching the Title header's initial aria-sort.
    const projects = withoutUnlistedProjects([...(marinos || []), ...(external || [])], unlistedIds(catalog)).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
    tbody.innerHTML = projects.map((project) => rowFor(project, catalog)).join("");
    loadMessage = !marinos || !external ? "Some projects couldn't be loaded right now." : "";
    applyFilter();
  }

  if (!section.hidden) loadProjects();

  new MutationObserver(() => {
    if (!section.hidden) loadProjects();
  }).observe(section, { attributes: true, attributeFilter: ["hidden"] });
})();

// The weekly Tech and Lighthouse files are published by marin-data, at the shell's data address (window.marinDataUrl).
const MARINOS_DATA_FILES = { lighthouse: `${window.marinDataUrl}lighthouse/lighthouse.json`, tech: `${window.marinDataUrl}tech/tech.json` };

(() => {
  // Renders the #accessibility and #quality sections' score tables live from
  // lighthouse.json (Google Lighthouse via the PageSpeed Insights API,
  // written by marin-data's scripts/marinos/lighthouse.js). Names and URLs come from catalog.json;
  // results are joined by catalog id. Never labels a score as WCAG
  // conformance — it's automated testing only. A failed scan is shown as
  // "Not available", not as a low score, and keeps showing the last good
  // result (with its date) when there is one.
  const section = document.querySelector("#accessibility");
  const status = document.querySelector("[data-accessibility-status]");
  const table = document.querySelector("[data-accessibility-table]");
  const tbody = document.querySelector("[data-accessibility-body]");
  const qualitySection = document.querySelector("#quality");
  const qualityTable = document.querySelector("[data-quality-table]");
  const qualityBody = document.querySelector("[data-quality-body]");
  const qualityStatus = document.querySelector("[data-quality-status]");
  if (!section || !status || !table || !tbody) return;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  const STALE_AFTER_DAYS = 14;
  const MONTHS = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];

  function formatDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
  }

  // An app that has failed on two scans in a row. The scan is weekly, so a failure that began 6 or more days before the latest
  // attempt has lasted across two of them (the same rule as marin-data's scripts/marinos/scan-health.js, which turns the weekly run red).
  const FAILING_DAYS = 6;
  function daysFailing(entry) {
    if (!entry || entry.status === "success" || entry.status === "not-tested") return 0;
    const first = Date.parse(entry.firstFailedAt || entry.attemptedAt || "");
    const latest = Date.parse(entry.attemptedAt || "");
    return Number.isNaN(first) || Number.isNaN(latest) ? 0 : Math.floor((latest - first) / 86400000);
  }
  function unfinishedNote(entry) {
    const days = daysFailing(entry);
    return days >= FAILING_DAYS ? `hasn't scored for ${days} days` : "latest scan didn't finish";
  }
  // The sentence above a table when some apps have stopped scoring; empty when none have.
  function failingMessage(apps, data) {
    const names = apps.filter((app) => daysFailing(data && data.apps && data.apps[app.id]) >= FAILING_DAYS).map((app) => app.name);
    if (!names.length) return "";
    return `${names.join(", ")} ${names.length === 1 ? "has" : "have"} not scored on the last two scans. The last good result is shown, with its date.`;
  }

  // What to show for one app: { score, testedAt, note } — score is null when
  // there's nothing trustworthy to show.
  function describe(entry) {
    if (!entry) return { score: null };
    const good =
      entry.status === "success"
        ? { score: entry.score, testedAt: entry.testedAt }
        : entry.lastSuccess || null;
    if (!good) return { score: null };
    let note = "";
    if (entry.status !== "success") note = unfinishedNote(entry);
    else if (Date.now() - new Date(good.testedAt).getTime() > STALE_AFTER_DAYS * 86400000) note = "out of date";
    return { ...good, note };
  }

  function rowFor(app, entry) {
    const href = app.self ? "#accessibility" : new URL("#accessibility", app.url).href;
    const nameCell = `<a href="${escapeHtml(href)}">${escapeHtml(app.name)}</a>`;
    const result = describe(entry);
    if (result.score === null) return `<tr><td>${nameCell}</td><td>Not available</td><td>&mdash;</td></tr>`;
    const tested = escapeHtml(formatDate(result.testedAt)) + (result.note ? ` (${escapeHtml(result.note)})` : "");
    // The shared App Shell gauge (vendor/marinos/marinos.js): ring, number, and the
    // band word, so color is never the only signal.
    const gauge = window.marinScoreGauge ? window.marinScoreGauge(result.score).outerHTML : `${escapeHtml(result.score)} / 100`;
    // PageSpeed Insights' own results page for the same address, mobile —
    // a live re-run of the test, so it can differ slightly from the stored score.
    const reportUrl = `https://pagespeed.web.dev/analysis?url=${encodeURIComponent((entry && entry.url) || (app.self ? window.marinSite("marin-os") : app.url))}&form_factor=mobile`;
    const report = ` <a href="${escapeHtml(reportUrl)}">Lighthouse results</a>`;
    return `<tr><td>${nameCell}</td><td>${gauge}${report}</td><td>${tested}</td></tr>`;
  }

  // The Quality tab: every Lighthouse result from the same weekly test, on one row per app. A result is read from the latest
  // scan, or from the last good one when the latest scan didn't finish, and "Not yet measured" is never shown as zero.
  function layoutShiftBand(value) {
    return value <= 0.1 ? "good" : value <= 0.25 ? "needs improvement" : "poor";
  }

  function scoreCell(value, name) {
    if (value === undefined || value === null) return "Not yet measured";
    if (!window.marinScoreGauge) return `${escapeHtml(value)} / 100`;
    const ring = window.marinScoreGauge(value);
    // The shared gauge speaks of the accessibility score; say which score this one is.
    const spoken = ring.querySelector(".visually-hidden");
    if (spoken) spoken.textContent = `${name} score ${value} out of 100: `;
    return ring.outerHTML;
  }

  // The Quality table shows the phone test or the desktop test of the same scan.
  let qualityDevice = "mobile";
  let qualityApps = [];
  let qualityData = null;

  function qualityRowFor(app, entry, device) {
    const href = app.self ? "#accessibility" : new URL("#accessibility", app.url).href;
    const nameCell = `<a href="${escapeHtml(href)}">${escapeHtml(app.name)}</a>`;
    const good = entry && (entry.status === "success" ? entry : entry.lastSuccess);
    if (!good) return `<tr><td>${nameCell}</td>${'<td>Not available</td>'.repeat(5)}<td>&mdash;</td></tr>`;
    const note = entry.status !== "success" ? ` (${unfinishedNote(entry)})` : "";
    // The desktop test is left out when it did not finish, and is never shown as zero.
    const source = device === "desktop" ? good.desktop || {} : good;
    const shift = source.layoutShift === undefined ? "Not yet measured"
      : `${escapeHtml(String(source.layoutShift))} (${layoutShiftBand(source.layoutShift)})`;
    return `<tr><td>${nameCell}</td><td>${scoreCell(source.score, "Accessibility")}</td><td>${scoreCell(source.bestPractices, "Best practices")}</td>` +
      `<td>${scoreCell(source.seo, "SEO")}</td><td>${scoreCell(source.performance, "Performance")}</td><td>${shift}</td>` +
      `<td>${escapeHtml(formatDate(good.testedAt)) + escapeHtml(note)}</td></tr>`;
  }

  function renderQuality() {
    if (!qualityTable || !qualityBody) return;
    qualityBody.innerHTML = qualityApps.map((app) => qualityRowFor(app, qualityData && qualityData.apps && qualityData.apps[app.id], qualityDevice)).join("");
    document.querySelectorAll("[data-quality-device]").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.qualityDevice === qualityDevice)));
    const caption = qualityTable.querySelector("caption");
    if (caption) caption.textContent = `Google Lighthouse scores for each MarinOS application, on a ${qualityDevice === "desktop" ? "desktop" : "phone"}`;
  }

  document.querySelectorAll("[data-quality-device]").forEach((button) => {
    button.addEventListener("click", () => {
      qualityDevice = button.dataset.qualityDevice === "desktop" ? "desktop" : "mobile";
      renderQuality();
    });
  });

  let loaded = false;
  async function loadScores() {
    try {
      await fillScores();
    } finally {
      // Let go of the screen of space held while the data loads (the shell's data-loading rule).
      document.querySelector("[data-accessibility-wrap]")?.removeAttribute("data-loading");
    }
  }

  async function fillScores() {
    if (loaded) return;
    status.textContent = "Loading MarinOS…";
    try {
      const [catalogResponse, dataResponse] = await Promise.all([
        fetch("catalog.json", { cache: "no-store" }),
        fetch(MARINOS_DATA_FILES.lighthouse, { cache: "no-store" }),
      ]);
      if (!catalogResponse.ok) throw new Error(`catalog fetch failed: ${catalogResponse.status}`);
      const catalog = await catalogResponse.json();
      // 404 is a real, expected state: no scan has run yet.
      const data = dataResponse.ok ? await dataResponse.json() : null;
      if (!dataResponse.ok && dataResponse.status !== 404) throw new Error(`scores fetch failed: ${dataResponse.status}`);

      // MarinOS is in scope but doesn't list itself in its own catalog.
      const apps = [{ id: "marin-os", name: "MarinOS", url: "./", self: true }, ...catalog.filter(isListed)];
      loaded = true;
      tbody.innerHTML = apps.map((app) => rowFor(app, data && data.apps && data.apps[app.id])).join("");
      table.hidden = false;
      status.textContent = data ? failingMessage(apps, data) : "Scores haven't been collected yet.";
      if (qualityTable && qualityBody) {
        qualityApps = apps;
        qualityData = data;
        renderQuality();
        qualityTable.hidden = !data;
        if (qualityStatus) qualityStatus.textContent = data ? failingMessage(apps, data) : "Scores haven't been collected yet.";
      }
    } catch (error) {
      loaded = true;
      console.error(error);
      status.textContent = "Couldn't load accessibility scores right now.";
      if (qualityStatus) qualityStatus.textContent = "Couldn't load scores right now.";
    }
  }

  // One fetch fills both tables, so either tab starts it.
  [section, qualitySection].filter(Boolean).forEach((tab) => {
    if (!tab.hidden) loadScores();
    new MutationObserver(() => {
      if (!tab.hidden) loadScores();
    }).observe(tab, { attributes: true, attributeFilter: ["hidden"] });
  });
})();

(() => {
  // Renders the #tech section's portfolio table live from tech.json
  // (written by marin-data's scripts/marinos/tech.js). Names and URLs come from catalog.json;
  // results are joined by catalog id. Missing data is never shown as zero or
  // "No": it reads "Not available", and an AI declaration that was never made
  // reads "Not documented". The platform's own detail block below the table is
  // filled by the App Shell.
  const section = document.querySelector("#tech");
  const status = document.querySelector("[data-tech-summary-status]");
  const table = document.querySelector("[data-tech-table]");
  const tbody = document.querySelector("[data-tech-body]");
  if (!section || !status || !table || !tbody) return;

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function languages(entry) {
    const langs = entry && entry.languages;
    const data = langs && (langs.status === "success" ? langs : langs.lastSuccess);
    if (data && data.percentages) return escapeHtml(Object.keys(data.percentages).slice(0, 3).join(", "));
    return langs && langs.status === "none-detected" ? "None detected" : "Not available";
  }

  function dependencies(entry) {
    const deps = entry && entry.dependencies;
    return deps && deps.status === "success" ? String(deps.total) : "Not available";
  }

  function ai(entry) {
    const declared = entry && entry.ai;
    let label = "AI: Not documented";
    if (declared && declared.status === "documented") label = declared.used ? "AI: Yes" : "AI: No";
    else if (declared && declared.status === "unavailable") label = "AI: Not available";
    return `<span class="app-badge">${label}</span>`;
  }

  function rowFor(app, entry) {
    // Components (Marin App Shell, Marin UI) have their details further down this page.
    const href = app.component ? `#tech-${app.id}` : app.self ? "#tech" : new URL("#tech", app.url).href;
    return (
      `<tr><td><a href="${escapeHtml(href)}">${escapeHtml(app.name)}</a></td>` +
      `<td>${languages(entry)}</td><td>${dependencies(entry)}</td><td>${ai(entry)}</td></tr>`
    );
  }

  let loaded = false;
  async function loadTech() {
    try {
      await fillTech();
    } finally {
      // Let go of the screen of space held while the data loads (the shell's data-loading rule).
      document.querySelector("[data-tech-wrap]")?.removeAttribute("data-loading");
    }
  }

  async function fillTech() {
    if (loaded) return;
    status.textContent = "Loading MarinOS…";
    try {
      const [catalogResponse, dataResponse] = await Promise.all([
        fetch("catalog.json", { cache: "no-store" }),
        fetch(MARINOS_DATA_FILES.tech, { cache: "no-store" }),
      ]);
      if (!catalogResponse.ok) throw new Error(`catalog fetch failed: ${catalogResponse.status}`);
      const catalog = await catalogResponse.json();
      // 404 is a real, expected state: nothing has been collected yet.
      const data = dataResponse.ok ? await dataResponse.json() : null;
      if (!dataResponse.ok && dataResponse.status !== 404) throw new Error(`tech fetch failed: ${dataResponse.status}`);

      // MarinOS is in scope but doesn't list itself in its own catalog.
      const components = Object.entries((data && data.apps) || {})
        .filter(([, entry]) => entry && entry.kind === "component")
        .map(([id, entry]) => ({ id, name: entry.name || id, component: true }));
      const apps = [{ id: "marin-os", name: "MarinOS", url: "./", self: true }, ...catalog.filter(isListed), ...components];
      loaded = true;
      tbody.innerHTML = apps.map((app) => rowFor(app, data && data.apps && data.apps[app.id])).join("");
      table.hidden = false;
      status.textContent = data ? "" : "Technology information hasn't been collected yet.";
    } catch (error) {
      loaded = true;
      console.error(error);
      status.textContent = "Unable to retrieve technology information right now.";
    }
  }

  if (!section.hidden) loadTech();

  new MutationObserver(() => {
    if (!section.hidden) loadTech();
  }).observe(section, { attributes: true, attributeFilter: ["hidden"] });
})();
