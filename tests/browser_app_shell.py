#!/usr/bin/env python3
"""Test the real MarinOS integration, or explicitly limited in-memory fixtures.

Default: real localhost HTTP and real static asset loading. External APIs are fixtures.
--fixtures: no navigation/network; inject source CSS/JS and local fonts into memory.
This second mode does not establish deferred-script timing or HTTP correctness.
"""
from __future__ import annotations

import argparse
import base64
import functools
import json
import os
from pathlib import Path
import re
import shutil
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, urlsplit

from playwright.sync_api import Page, sync_playwright

from html_fixture import remove_from_html

ROOT = Path(__file__).resolve().parents[1]
SITES = {site["id"]: site["url"] for site in json.loads((ROOT / "vendor/marinos/sites.json").read_text(encoding="utf-8"))}  # the catalog copy the shell ships
CATALOG = json.loads((ROOT / "catalog.json").read_text())
LISTED = [c for c in CATALOG if not c.get("unlisted")]  # an unlisted app has no card and is left out of every list on the page
FEATURED = sorted((c for c in LISTED if "featured" in c), key=lambda c: c["featured"])
MANIFEST = json.loads((ROOT / "vendor/marinos/manifest.json").read_text())
VERSION = MANIFEST["shellVersion"]
project_block = re.search(r"^project:([^\0]*?)(?=^\S|\Z)", (ROOT / "marin.yml").read_text(), re.M)[1]
PROJECT_STATUS = re.search(r"^  status:\s*(alpha|beta|live)\s*$", project_block, re.M)[1]
STATUS_LABEL = {"alpha": "Alpha", "beta": "Beta", "live": "Live"}[PROJECT_STATUS]
ROUTES = ["projects", "status", "quality", "about", "security", "accessibility", "updates"]
LABELS = ["About", "Status", "Projects", "Quality", "Security", "Accessibility", "Tech", "Updates"]
# The daily updates file the shell reads from the data address (updates/<repo>.json, saved by marin-data).
PULLS = {"repo": "marin-os", "generatedAt": "2026-10-06T12:00:00Z", "updates": [{
    "number": 7,
    "url": "https://github.com/marincountygov/marin-os/pull/7",
    "title": "fix: fixture update",
    "body": "## Updates\n\n- Test-only release note.",
    "mergedAt": "2026-10-05T12:00:00Z",
}]}


def require(value, message: str) -> None:
    if not value:
        raise AssertionError(message)


DATA_FILES = {"lighthouse/lighthouse.json": "data/lighthouse.json", "tech/tech.json": "data/tech.json"}
DATA_URL = SITES["marin-data"] + "data/"
# The page is served under this name, not localhost, so it reads the published data address that its content policy
# allows (on localhost the shell reads marin-data's local server, which that policy blocks).
TEST_HOST = "marinos.test"


def fixtures() -> dict:
    data = {}
    for name in ["marin.yml", "catalog.json", "projects.json", "external-projects.json",
                 "security.json"]:
        data[name] = {"status": 200, "body": (ROOT / name).read_text(encoding="utf-8")}
    # Tech and Lighthouse files come from the data address; the copies kept in data/ answer for it here.
    for name, copy in DATA_FILES.items():
        data[name] = {"status": 200, "body": (ROOT / copy).read_text(encoding="utf-8")}
    # That tech.json copy predates the move, so its SBOM paths are moved to where the data address keeps them.
    data["tech/tech.json"]["body"] = data["tech/tech.json"]["body"].replace('"data/sbom/', '"tech/sbom/')
    for sbom in sorted((ROOT / "data/sbom").glob("*.spdx.json")):
        data[f"tech/sbom/{sbom.name}"] = {"status": 200, "body": sbom.read_text(encoding="utf-8")}
    data["updates/marin-os.json"] = {"status": 200, "body": json.dumps(PULLS)}
    return data


FETCH_FIXTURE = r"""data => {
  window.__fixtureRequests = [];
  window.fetch = async function(input) {
    const raw = typeof input === 'string' ? input : input.url;
    const url = new URL(raw, 'https://example.test/marin-os/');
    window.__fixtureRequests.push(url.href);
    const key = Object.keys(data)
      .sort((a,b) => b.length-a.length).find(k => url.pathname.endsWith('/' + k));
    if (!key) throw new Error('Unexpected test fetch: ' + url.href);
    const result = data[key];
    return new Response(result.body, {status:result.status,
      headers:{'Content-Type': key.endsWith('.yml') ? 'text/plain' : 'application/json'}});
  };
}"""


def fixture_css() -> str:
    css = (ROOT / "vendor/marinos/marinos.css").read_text()
    for relative in MANIFEST["fontPathContract"]:
        font = (ROOT / "vendor/marinos" / relative).resolve()
        mime = "font/woff2" if font.suffix == ".woff2" else "font/ttf"
        data = base64.b64encode(font.read_bytes()).decode("ascii")
        css = css.replace(f'url("{relative}")', f'url("data:{mime};base64,{data}")')
    # Encoded bytes exist only in the test browser; no font payload is generated
    # into app CSS, distribution files, or committed test artifacts.
    return css + "\n" + (ROOT / "assets/app.css").read_text()


def inject_styles(page: Page) -> None:
    page.add_style_tag(content=fixture_css())


def ready(page: Page) -> None:
    page.wait_for_function("v => window.MarinAppShell?.version === v", arg=VERSION)
    page.locator('.app-title__status[data-marinos-status="manifest"]').wait_for()
    page.evaluate("document.fonts.ready")


def visible_route(page: Page, name: str) -> None:
    page.wait_for_function("name => { const s=[...document.querySelectorAll('[data-tab-section]')];"
                           "return s.filter(x=>!x.hidden).length === 1 && "
                           "s.every(x=>x.hidden === (x.dataset.tabSection!==name)); }", arg=name)


def goto_route(page: Page, name: str) -> None:
    page.locator(f'.app-footer__nav a[href="#{name}"]').click()
    visible_route(page, name)


def no_overflow(page: Page, where: str) -> None:
    require(page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"),
            f"Page overflows horizontally: {where}")


def check_fonts(page: Page) -> None:
    require(page.locator("body").evaluate("el=>getComputedStyle(el).fontFamily").split(",")[0].strip(' \"') == "Open Sans", "Body font must be Open Sans")
    require(page.locator(".app-title").evaluate("el=>getComputedStyle(el).fontFamily").split(",")[0].strip(' \"') == "Jost", "Title font must be Jost")
    session = page.context.new_cdp_session(page)
    try:
        session.send("DOM.enable")
        session.send("CSS.enable")
        document = session.send("DOM.getDocument")["root"]["nodeId"]
        for selector, family in [(".app-title__link", "Jost"), (".app-card__text", "OpenSans")]:
            node = session.send("DOM.querySelector", {"nodeId": document, "selector": selector})["nodeId"]
            fonts = session.send("CSS.getPlatformFontsForNode", {"nodeId": node})["fonts"]
            require(any(f["isCustomFont"] and f["glyphCount"] > 0 and family.lower() in f["familyName"].replace(" ", "").lower() for f in fonts), f"Required font did not actually render: {selector}: {fonts}")
    finally:
        session.detach()


def check_structure(page: Page, width: int, scheme: str) -> None:
    visible_route(page, "directory")
    require(page.locator("#home-apps [data-card]").count() == len(FEATURED), "The Apps section must show only the featured apps")
    require(page.locator("#home-apps [data-card] h3 a").all_text_contents() == [c["name"] for c in FEATURED], "Featured apps are out of order")
    require(page.locator("#home-apps h2").inner_text() == "Apps" and page.locator("#home-apps a[href='#apps']").inner_text() == "All apps", "The Apps section needs its heading and the All apps link")
    require(page.locator(".app-badge").count() == 0, "Cards show the status only, with no Featured badge")
    require(all(c["name"] != "Marin Reach" for c in LISTED) and page.locator("[data-card]", has_text="Marin Reach").count() == 0, "An unlisted app has no card")
    require(page.locator("#app-nav a").count() == 0, "The header holds only the app's own tabs: no About or Updates")
    require(not page.locator("#menu-toggle").is_visible() and not page.locator("#app-nav").is_visible(), "MarinOS has no tabs, so no Menu button")
    require(page.locator("#app-nav a[href='#security']").count() == 0, "Security must not be in header")
    require(page.locator(".app-footer__nav a").all_text_contents() == LABELS, "Footer order is incorrect")
    require(page.locator(".app-footer__platform").count() == 0, "The link back to MarinOS must be left out on MarinOS")
    require(page.locator(".app-footer__app-name").inner_text() == "MarinOS", "Footer label changed")
    require(not page.locator(".app-footer__app-name").evaluate("el=>!!el.closest('a')"), "Footer app name must be plain text")
    require(page.locator(".app-title__link").get_attribute("href") == "./", "Title home link missing")
    for selector in [".app-icon", ".app-subtitle"]:
        require(not page.locator(selector).evaluate("el=>!!el.closest('a')"), f"{selector} must not link home")
    require(page.locator(".app-title__status").inner_text() == STATUS_LABEL, "Local manifest status badge is missing")
    require(page.locator(".marinos-banner__status").inner_text() == STATUS_LABEL, "Banner label differs from manifest")
    require(page.locator(".app-icon svg").get_attribute("stroke-width") == "2", "24x24 canonical icon stroke changed")
    # On a phone (720px and under) the header is one short row: the description is left out, shown on a wide screen.
    phone = width <= 720
    require(page.locator(".app-subtitle").is_visible() != phone, f"The description must be {'hidden' if phone else 'shown'} at {width}px")
    if phone:
        require(round(page.locator(".app-icon").bounding_box()["height"]) == 32, "The header icon is 32px on a phone")
    require(page.locator(".skip-link").count() == 1 and page.locator("#app-status-message").count() == 1, "Duplicated shell infrastructure")
    require(page.locator(".app-feedback").count() == 1, "Duplicate Feedback control")
    require(page.evaluate("(()=>{const a=[...document.querySelectorAll('[id]')].map(x=>x.id);return a.length===new Set(a).size;})()"), "Duplicate rendered IDs")
    check_fonts(page)
    no_overflow(page, f"directory {width} {scheme}")

    # Keyboard focus and menu behavior.
    page.keyboard.press("Tab")
    require(page.locator(".skip-link").evaluate("el=>el===document.activeElement"), "Skip link is not first keyboard stop")
    require(page.locator(".skip-link").evaluate("el=>getComputedStyle(el).outlineStyle") != "none", "Keyboard outline is missing")
    page.keyboard.press("Tab")
    page.keyboard.press("Enter")
    require(page.locator("#marinos-menu-panel").is_visible(), "Banner menu does not open from keyboard")
    page.keyboard.press("Escape")
    require(page.locator("#marinos-menu-panel").is_hidden(), "Banner Escape does not close menu")
    require(page.locator(".marinos-menu__toggle").evaluate("el=>el===document.activeElement"), "Banner Escape did not restore focus")
    page.locator(".marinos-menu__toggle").click()
    in_menu = len([c for c in CATALOG if not c.get("unlisted")])  # the menu leaves out an unlisted app
    page.wait_for_function("n=>document.querySelectorAll('#marinos-menu-panel .marinos-menu__name').length===n", arg=in_menu)
    require(page.locator("#marinos-menu-panel .marinos-menu__status").count() == in_menu, "Menu status badges missing")
    page.keyboard.press("Escape")

    for route in ROUTES:
        goto_route(page, route)
        if route == "projects":
            page.locator("[data-projects-table]").wait_for()
            hidden_urls = {c["url"].rstrip("/") for c in CATALOG if c.get("unlisted")}  # an unlisted app's project is hidden too
            count = len([p for p in json.loads((ROOT / "projects.json").read_text()) + json.loads((ROOT / "external-projects.json").read_text()) if p.get("url", "").rstrip("/") not in hidden_urls])
            require(page.locator("[data-projects-body] tr").count() == count, "Projects data lost")
            tabs = page.locator("[data-projects-tabs] [role=tab]")
            tabs.nth(0).focus()
            page.keyboard.press("ArrowRight")
            require(tabs.nth(1).get_attribute("aria-selected") == "true", "Project ArrowRight failed")
            require(all(s == "active" for s in page.locator("[data-projects-body] tr:visible").evaluate_all("rows=>rows.map(x=>x.dataset.projectStatus)")), "Active filter failed")
            page.keyboard.press("End")
            require(tabs.nth(2).get_attribute("aria-selected") == "true", "Project End key failed")
            require(all(s == "completed" for s in page.locator("[data-projects-body] tr:visible").evaluate_all("rows=>rows.map(x=>x.dataset.projectStatus)")), "Completed filter failed")
            page.keyboard.press("Home")
            require(page.locator("[data-projects-body] tr:visible").count() == count, "All filter failed")
            sort = page.locator("[data-sort-key=title]")
            # Title starts A to Z (its aria-sort), so the first press turns it to Z to A and the next back again.
            sort.click()
            require(sort.locator("..").get_attribute("aria-sort") == "descending", "Shell sorting not connected")
            sort.click()
            require(sort.locator("..").get_attribute("aria-sort") == "ascending", "Shell sorting did not turn back to A to Z")
        elif route == "status":
            page.locator("[data-status-inventory-table]").wait_for()
            require(page.locator("[data-status-inventory-body] tr").count() == len(LISTED), "Status inventory changed")
            if scheme == "dark":
                badge = page.locator('#status .app-status[data-status="alpha"]').first
                require(badge.evaluate("el=>getComputedStyle(el).color") == "rgb(0, 0, 0)", "Alpha dark text is not black")
                require(badge.evaluate("el=>getComputedStyle(el).backgroundColor") == "rgb(229, 181, 59)", "Alpha dark fill is not gold")
        elif route == "security":
            page.locator("[data-inventory-table]").wait_for()
            require(page.locator("[data-inventory-body] tr").count() == len(LISTED) + 1, "Security inventory must include MarinOS")
            page.wait_for_function("() => document.querySelector('[data-security-content]').textContent.includes('Built for:')")
        elif route == "accessibility":
            page.locator("[data-accessibility-table]").wait_for()
            require(page.locator("[data-accessibility-body] tr").count() == len(LISTED) + 1, "Platform accessibility inventory lost")
            require(page.locator("[data-accessibility-body] .app-score").count() > 0, "Shared score gauge missing")
            require(page.locator("[data-accessibility-scores]").count() == 0, "An unwanted second score renderer was added")
        elif route == "updates":
            page.locator("[data-updates-list] article").first.wait_for()
            require(page.locator("[data-updates-list]").inner_text().find("Fixture update") >= 0, "Updates fixture did not render")
            require(page.locator("#updates marin-actions").count() > 0, "Shell copy/share controls missing")
        no_overflow(page, f"{route} {width} {scheme}")


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass


class Runner:
    def __init__(self, browser, fixture_mode: bool, base: str):
        self.browser = browser
        self.fixture_mode = fixture_mode
        self.base = base

    def page(self, context, overrides=None, route=""):
        data = fixtures()
        data.update(overrides or {})
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        if self.fixture_mode:
            # No attempted network/navigation: source styles/scripts are injected
            # in order, and fetch returns deterministic in-memory responses.
            html = (ROOT / "index.html").read_text()
            html = remove_from_html(html, "links", "scripts")
            page.set_content(html)
            inject_styles(page)
            page.evaluate(FETCH_FIXTURE, data)
            if route:
                page.evaluate("name=>{location.hash=name;}", route)
            page.add_script_tag(content=(ROOT / "vendor/marinos/marinos.js").read_text())
            page.add_script_tag(content=(ROOT / "assets/app.js").read_text())
        else:
            def external(request):
                url = request.request.url
                parts = urlsplit(url)
                if url.startswith(DATA_URL):
                    name = url[len(DATA_URL):].split("?")[0]
                    if name not in data:
                        raise AssertionError(f"Unexpected data address request: {url}")
                    response = data[name]
                    request.fulfill(status=response["status"], body=response["body"],
                                    content_type="application/json", headers={"Access-Control-Allow-Origin": "*"})
                    return
                response = data["security.json"]
                if not parts.path.endswith("/security.json"):
                    raise AssertionError(f"Unexpected external browser request: {url}")
                request.fulfill(status=response["status"], body=response["body"],
                                content_type="application/json", headers={"Access-Control-Allow-Origin": "*"})
            page.route("https://**/*", external)
            for name, response in (overrides or {}).items():
                if name in DATA_FILES:
                    continue
                def override(request, *, response=response):  # keyword-only: newer Playwright passes (route, request)
                    request.fulfill(status=response["status"], body=response["body"], content_type="application/json")
                page.route(self.base + name, override)
            page.goto(self.base + (f"#{route}" if route else ""), wait_until="networkidle")
        ready(page)
        return page, errors

    def run(self, screenshots: Path | None):
        total = 0
        for width, scheme in [(1440, "light"), (1440, "dark"), (390, "light"), (390, "dark"), (320, "light"), (320, "dark")]:
            context = self.browser.new_context(viewport={"width": width, "height": 1000}, color_scheme=scheme)
            try:
                page, errors = self.page(context)
                check_structure(page, width, scheme)
                require(not errors, f"Uncaught JavaScript errors: {errors}")
                if screenshots:
                    screenshots.mkdir(parents=True, exist_ok=True)
                    page.evaluate("location.hash='directory'")
                    visible_route(page, "directory")
                    page.screenshot(path=str(screenshots / f"{width}-{scheme}-directory.png"), full_page=True)
                    goto_route(page, "accessibility")
                    page.screenshot(path=str(screenshots / f"{width}-{scheme}-accessibility.png"), full_page=True)
                print(f"PASS: {width}px {scheme}; header/footer, routes, inventories, fonts, keyboard, menus, and reflow")
                total += 1
            finally:
                context.close()
        # Start with each deep link before the shell runs.
        for route in ROUTES + ["unknown-route"]:
            context = self.browser.new_context(viewport={"width": 1280, "height": 900})
            try:
                page, errors = self.page(context, route=route)
                visible_route(page, "directory" if route == "unknown-route" else route)
                require(not errors, str(errors))
                if not self.fixture_mode:
                    page.evaluate("window.__navigationProbe = true")
                    page.locator(".app-title__link").click()
                    ready(page)
                    visible_route(page, "directory")
                    require(page.evaluate("!window.__navigationProbe"), "Home must perform a full navigation")
                    require(page.url == self.base, "Home did not clear the hash")
                total += 1
            finally:
                context.close()
        print("PASS: direct route initialization and unknown-hash fallback" + ("; HTTP home navigation" if not self.fixture_mode else " (in-memory only)"))
        # Error/partial-data states stay visible instead of losing all content.
        scenarios = [
            ({"external-projects.json": {"status": 503, "body": "unavailable"}}, "projects", "[data-projects-status]", "Some projects"),
            ({"projects.json": {"status": 503, "body": "unavailable"}, "external-projects.json": {"status": 503, "body": "unavailable"}}, "projects", "[data-projects-status]", "Couldn't load projects"),
            ({"lighthouse/lighthouse.json": {"status": 404, "body": "missing"}}, "accessibility", "[data-accessibility-status]", "haven't been collected"),
        ]
        for override, route, selector, message in scenarios:
            context = self.browser.new_context()
            try:
                page, errors = self.page(context, override)
                goto_route(page, route)
                page.wait_for_function("([selector,message])=>document.querySelector(selector).textContent.includes(message)", arg=[selector, message])
                require(not errors, str(errors))
                total += 1
            finally:
                context.close()
        print("PASS: Projects partial/total failure and missing Lighthouse data")
        # The Quality tab: a file with no speed results reads "Not yet measured", never 0; a file that has them shows each app's
        # numbers with a word beside them, and keeps the last good result when the latest scan did not finish.
        scores = json.loads((ROOT / "data/lighthouse.json").read_text(encoding="utf-8"))
        ids = [k for k, v in scores["apps"].items() if v.get("status") == "success"]
        for key in ids:
            for field in ("performance", "layoutShift", "bestPractices", "seo"):
                scores["apps"][key].pop(field, None)
        context = self.browser.new_context()
        try:
            page, errors = self.page(context, {"lighthouse/lighthouse.json": {"status": 200, "body": json.dumps(scores)}})
            goto_route(page, "quality")
            page.wait_for_selector("[data-quality-body] tr", state="attached")
            first = page.locator("[data-quality-body] tr").first.inner_text()
            require("Not yet measured" in first and "Accessibility score" in page.locator("[data-quality-body] tr").first.inner_html(), "An unmeasured result reads Not yet measured, never 0")
            require(not errors, str(errors))
        finally:
            context.close()
        scores["apps"][ids[0]].update({"performance": 72, "layoutShift": 0.31, "bestPractices": 96, "seo": 100})
        scores["apps"][ids[1]].update({"performance": 100, "layoutShift": 0})
        scores["apps"][ids[2]].update({"status": "unavailable"})
        scores["apps"][ids[2]]["lastSuccess"] = {"score": 100, "testedAt": "2026-11-16T19:38:04.000Z", "performance": 55, "layoutShift": 0.2}
        scores["apps"][ids[2]].pop("score", None)
        context = self.browser.new_context()
        try:
            page, errors = self.page(context, {"lighthouse/lighthouse.json": {"status": 200, "body": json.dumps(scores)}})
            goto_route(page, "quality")
            page.wait_for_selector("[data-quality-body] tr", state="attached")
            rows = page.locator("[data-quality-body] tr").all_inner_texts()
            html = page.locator("[data-quality-body] tr").nth(0).inner_html().replace("\n", " ")
            require("0.31 (poor)" in rows[0] and "Needs improvement" in rows[0], f"A poor shift is named beside its number: {rows[0]}")
            require("Performance score 72 out of 100" in html and "Best practices score 96 out of 100" in html and "SEO score 100 out of 100" in html, "Each gauge names its own score")
            require("0 (good)" in rows[1], f"A shift of 0 is shown as a result: {rows[1]}")
            require(any("0.2 (needs improvement)" in row and "didn't finish" in row for row in rows), "The last good result stays, marked unfinished")
            require(page.locator("[data-quality-table] thead th").all_inner_texts()[1:6] == ["Accessibility", "Best practices", "SEO", "Performance", "Layout shift"], "The table's columns")
            require(page.locator("#accessibility [data-quality-table]").count() == 0, "The Accessibility tab keeps only its own table")
            require(not errors, str(errors))
            total += 1
        finally:
            context.close()
        # The Desktop view shows the desktop test of the same scan, leaves out what was not tested, and an app that has failed on two
        # scans in a row is named above the table.
        scores["apps"][ids[0]]["desktop"] = {"score": 100, "performance": 88, "bestPractices": 100, "seo": 100, "layoutShift": 0.2}
        scores["apps"][ids[1]].pop("desktop", None)
        scores["apps"][ids[2]].update({"attemptedAt": "2026-11-30T10:00:00.000Z", "firstFailedAt": "2026-11-16T10:00:00.000Z"})
        context = self.browser.new_context()
        try:
            page, errors = self.page(context, {"lighthouse/lighthouse.json": {"status": 200, "body": json.dumps(scores)}})
            goto_route(page, "quality")
            page.wait_for_selector("[data-quality-body] tr", state="attached")
            require(page.get_attribute("[data-quality-device=mobile]", "aria-selected") == "true", "The phone test shows first")
            status = page.inner_text("[data-quality-status]")
            require("not scored on the last two scans" in status, f"An app failing on two scans is named: {status!r}")
            require(any("hasn't scored for 14 days" in row for row in page.locator("[data-quality-body] tr").all_inner_texts()), "Its row says how long")
            page.click("[data-quality-device=desktop]")
            require(page.get_attribute("[data-quality-device=desktop]", "aria-selected") == "true" and page.get_attribute("[data-quality-device=mobile]", "aria-selected") == "false", "The Desktop tab is selected")
            require("desktop" in page.inner_text("[data-quality-table] caption") or "desktop" in (page.locator("[data-quality-table] caption").text_content() or ""), "The caption names the desktop")
            rows = page.locator("[data-quality-body] tr")
            html = rows.nth(0).inner_html().replace("\n", " ")
            require("Performance score 88 out of 100" in html and "0.2 (needs improvement)" in rows.nth(0).inner_text(), f"The desktop numbers show: {rows.nth(0).inner_text()}")
            require(rows.nth(1).inner_text().count("Not yet measured") == 5, f"A desktop test that did not run is not shown as zero: {rows.nth(1).inner_text()}")
            page.click("[data-quality-device=mobile]")
            require("0.31 (poor)" in page.locator("[data-quality-body] tr").nth(0).inner_text(), "Phone shows the phone numbers again")
            # The keyboard moves between the tabs the same way it does on Projects.
            page.focus("[data-quality-device=mobile]")
            page.keyboard.press("ArrowRight")
            require(page.get_attribute("[data-quality-device=desktop]", "aria-selected") == "true", "Quality ArrowRight failed")
            require(page.evaluate("document.activeElement.dataset.qualityDevice") == "desktop", "Focus follows ArrowRight to Desktop")
            require("desktop" in (page.locator("[data-quality-table] caption").text_content() or ""), "The caption follows the keyboard")
            page.keyboard.press("Home")
            require(page.get_attribute("[data-quality-device=mobile]", "aria-selected") == "true", "Quality Home key failed")
            require("0.31 (poor)" in page.locator("[data-quality-body] tr").nth(0).inner_text(), "Home brings back the phone numbers")
            require(not errors, str(errors))
            total += 1
        finally:
            context.close()
        # A failure that began the day before is not two scans in a row: no message.
        scores["apps"][ids[2]].update({"attemptedAt": "2026-11-30T10:00:00.000Z", "firstFailedAt": "2026-11-29T10:00:00.000Z"})
        context = self.browser.new_context()
        try:
            page, errors = self.page(context, {"lighthouse/lighthouse.json": {"status": 200, "body": json.dumps(scores)}})
            goto_route(page, "quality")
            page.wait_for_selector("[data-quality-body] tr", state="attached")
            require(page.inner_text("[data-quality-status]").strip() == "", "One failed scan is not flagged")
            require(not errors, str(errors))
        finally:
            context.close()
        print("PASS: Quality tab")
        # The All apps page lists every listed app and the home page links to it. (tests/browser_search.py tests search.)
        context = self.browser.new_context(viewport={"width": 1280, "height": 900})
        try:
            page, errors = self.page(context)
            page.locator("#home-apps a[href='#apps']").click()
            visible_route(page, "apps")
            require(page.locator("#apps [data-card]").count() == len(LISTED), "All apps must list every listed app")
            page.locator(".app-title__link").click()
            visible_route(page, "directory")
            require(not errors, str(errors))
            total += 1
        finally:
            context.close()
        print("PASS: All apps page")
        context = self.browser.new_context(java_script_enabled=False, viewport={"width": 390, "height": 900})
        try:
            page = context.new_page()
            if self.fixture_mode:
                text = remove_from_html((ROOT / "index.html").read_text(), "links", "scripts")
                # A style element in initial HTML works with JavaScript disabled;
                # add_style_tag waits for a script-driven event in some browsers.
                text = text.replace("</head>", "<style>" + fixture_css() + "</style></head>")
                page.set_content(text, wait_until="domcontentloaded")
            else:
                page.goto(self.base, wait_until="networkidle")
            require(page.locator("#apps [data-card]:visible").count() == len(LISTED), "All apps fails without JavaScript")
            require(page.locator("#home-apps [data-card]:visible").count() == len(FEATURED), "Featured apps fail without JavaScript")
            require(page.locator("[data-card] h3 a").count() == len(LISTED) + len(FEATURED), "No-JavaScript card links missing")
            require(page.locator("noscript h1").is_visible(), "No-JavaScript title missing")
            require(page.locator("marin-search input").count() == 0, "There is no search box without JavaScript")
            total += 1
            print("PASS: no-JavaScript static directory")
        finally:
            context.close()
        print(f"browser_app_shell.py: PASS ({total} scenarios; " + ("in-memory fixtures, NOT HTTP loading/timing/navigation" if self.fixture_mode else "real localhost HTTP; external API responses are fixtures") + ")")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixtures", action="store_true", help="Limited in-memory tests; not an HTTP/deployment test")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    server = None
    base = ""
    try:
        if not args.fixtures:
            handler = functools.partial(QuietHandler, directory=str(ROOT.parent))
            server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f"http://{TEST_HOST}:{server.server_port}/{quote(ROOT.name)}/"
        with sync_playwright() as playwright:
            executable = os.environ.get("CHROMIUM_PATH") or shutil.which("chromium") or shutil.which("google-chrome")
            kwargs = {"headless": True, "args": ["--no-sandbox", "--disable-dev-shm-usage",
                                                 f"--host-resolver-rules=MAP {TEST_HOST} 127.0.0.1"]}
            if executable:
                kwargs["executable_path"] = executable
            browser = playwright.chromium.launch(**kwargs)
            try:
                Runner(browser, args.fixtures, base).run(args.screenshots)
            finally:
                browser.close()
    finally:
        if server:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    main()
