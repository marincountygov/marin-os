#!/usr/bin/env python3
"""Browser test of MarinOS's search, served over HTTP from this repository: the box on the home page, the results page
(search.html) and the lists they read (search-sources.json).

The App Shell tests <marin-search> itself. This checks what is MarinOS's own: the box covers the home cards, Enter opens the
results page, results sit under the app they open with the best match first, every listed app and page is found and an unlisted app
is not, a shared link brings the search back, a list that fails to load says so, and nothing scrolls sideways at 320 px or logs an
error. The lists of the other apps, which live on their own sites, are small stand-ins.

Needs Playwright for Python and Chromium:  python3 -m pip install playwright && python3 -m playwright install chromium
Run:  python3 tests/browser_search.py
"""
from __future__ import annotations

from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
from urllib.parse import quote

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://marincountygov.github.io/"
CATALOG = json.loads((ROOT / "catalog.json").read_text(encoding="utf-8"))
OWN = json.loads((ROOT / "search-index.json").read_text(encoding="utf-8"))["entries"]
PULSE = json.loads((ROOT / "data/search-index.json").read_text(encoding="utf-8"))["entries"]
LISTS = {
    "marin-docs/search-index.json": {"base": f"{SITE}marin-docs/", "sets": [{"src": "pmrs/search.json", "kind": "PMR"}],
                                     "entries": [{"k": "PMR", "n": "PMR 24: Grievance Procedure", "d": "Grievances.", "h": "pmrs/pmr-24.html"}]},
    "marin-docs/pmrs/search.json": [{"n": "PMR 24.3 Formal Grievance", "p": "PMR 24: Grievance Procedure", "h": "pmr-24.html#24-3",
                                     "t": "A. Grievance Form. If the grievant believes that the informal grievance has not been redressed, they may start a formal grievance."}],
    "marin-census/search-index.json": {"base": f"{SITE}marin-census/", "entries": [
        {"k": "Place", "n": "Novato", "w": "City or town", "h": "?place=novato"},
        {"k": "Measure", "n": "Median household income", "d": "Income and poverty", "h": "#data"}]},
    "marin-learn/search-index.json": {"base": f"{SITE}marin-learn/", "entries": [
        {"k": "Course", "n": "Schema 101", "d": "Learn how shared data rules help County systems work together.", "h": "?set=county-leaders-guide-to-schemas"}]},
    "marin-software/search-index.json": {"base": f"{SITE}marin-software/", "entries": [
        {"k": "Software system", "n": "ArcGIS Enterprise", "w": "Software system, Esri", "d": "Distribution of geographic data", "h": "?q=ArcGIS%20Enterprise"}]},
    "marin-jobs/search-index.json": {"base": f"{SITE}marin-jobs/", "entries": [
        {"k": "Job class", "n": "ACCOUNTANT II", "c": "0370", "h": "?q=ACCOUNTANT%20II"}]},
}
# Errors this test causes, and the shell's Tech details, which on a local address are read from marin-data on port 8050 (the page's policy refuses it).
EXPECTED = ("ERR_", "Failed to load resource", "[Marin App Shell] Search:", "http://localhost:8050/", "at loadTech ")


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def wait_until(page, expression, timeout=10000):
    """Poll with evaluate: the page's Content Security Policy refuses the string evaluation wait_for_function does."""
    waited = 0
    while waited <= timeout:
        if page.evaluate(f"() => Boolean({expression})"):
            return
        page.wait_for_timeout(100)
        waited += 100
    raise AssertionError(f"Timed out waiting for: {expression}")


def searched(page, query):
    """Wait for the count line of this search, and give the count."""
    wait_until(page, f"(document.querySelector('marin-search marin-results')?.lineText?.() || '').endsWith({json.dumps(f'“{query}”')})")
    return int(page.evaluate("document.querySelector('marin-search marin-results').lineText()").split()[0].replace(",", ""))


def hrefs(page):
    return page.eval_on_selector_all("marin-search a[data-search-result]", "els => els.map(e => e.href)")


def headings(page):
    return [h.rsplit(" (", 1)[0] for h in page.locator(".app-search__group h2").all_inner_texts()]


def results(page, base, query):
    page.goto(f"{base}search.html?q={quote(query)}")
    return searched(page, query)


def run(page, base):
    # The home page: the best results in place of the cards, and no action buttons.
    page.goto(base)
    box = page.get_by_role("searchbox", name="Search")
    box.wait_for()
    require(page.is_visible("#home-apps") and not hrefs(page), "The cards show before anyone searches")
    require(box.get_attribute("placeholder") is None, "The box has no placeholder")
    require(page.locator("[data-tab-section=directory] marin-actions").count() == 0, "A home page with a search has no action buttons")
    box.fill("health")
    count = searched(page, "health")
    require(count > 8 and len(hrefs(page)) == 8 and not page.is_visible("#home-apps"), f"The best 8 of {count} replace the cards")
    require(page.inner_text(".app-search__more a") == f"All {count} results", "A link to every result")
    box.press("Escape")
    require(box.input_value() == "" and page.is_visible("#home-apps"), "Escape brings the cards back")

    # A page of MarinOS opens in place.
    box.fill("app status")
    searched(page, "app status")
    page.locator("marin-search a[data-search-result]").first.click()
    wait_until(page, "!document.getElementById('status').hidden")
    require(page.url == f"{base}#status", f"A page result opens the page: {page.url}")

    # Enter opens the results page: one h1, every result reachable.
    page.goto(base)
    page.reload()
    box.fill("health")
    box.press("Enter")
    page.wait_for_url(f"{base}search.html?q=health")
    require(searched(page, "health") == count, "The results page finds the same results")
    require(page.title() == "health | Search | MarinOS", f"The tab title has the search: {page.title()}")
    require(page.locator("h1").all_inner_texts() == ["Search"], f"One h1: {page.locator('h1').all_inner_texts()}")
    require(page.get_attribute(".app-title__link", "href") == "./", "The app name links to the home page")
    require(page.eval_on_selector_all(".app-footer__nav a[href*='#']", "els => els.map(e => e.getAttribute('href'))")
            == [f"./#{name}" for name in ("about", "status", "projects", "quality", "security", "accessibility", "tech", "updates")], "Footer links open the home page")
    more = page.locator(".app-search__group button")
    while more.count():
        more.first.click()
    counts = [int(h.rsplit("(", 1)[1][:-1].replace(",", "")) for h in page.locator(".app-search__group h2").all_inner_texts()]
    require(len(hrefs(page)) == count == sum(counts), "Every counted result can be reached")

    # Headings are app names, and each result opens that app.
    results(page, base, "novato")
    require(set(headings(page)) >= {"Marin Pulse", "Marin Census"}, f"Novato is in Marin Pulse and Marin Census: {headings(page)}")
    require("Statistic" not in page.inner_text("main"), "No heading is a kind")
    for name, start in (("Marin Pulse", f"{SITE}marin-pulse/"), ("Marin Census", f"{SITE}marin-census/")):
        group = page.locator(".app-search__group", has=page.get_by_role("heading", name=name))
        require(all(h.startswith(start) for h in group.locator("a[data-search-result]").evaluate_all("els => els.map(e => e.href)")), f"{name} results open {name}")
    require(f"{SITE}marin-pulse/places/novato.html" in hrefs(page) and f"{SITE}marin-census/?place=novato" in hrefs(page), f"The place's two pages: {hrefs(page)}")

    # The app with the best match comes first.
    results(page, base, "marin budget")
    require(headings(page)[0] == "MarinOS" and hrefs(page)[0] == f"{SITE}marin-budget/", f"An app's name finds the app first: {hrefs(page)[:3]}")
    require(page.locator("marin-search li").first.locator(".app-status").count() == 1, "An app shows its status")
    results(page, base, "grievance form")
    require(headings(page)[0] == "Marin Docs" and hrefs(page)[0] == f"{SITE}marin-docs/pmrs/pmr-24.html#24-3", f"A section of a regulation: {hrefs(page)}")
    require(page.locator("marin-search li").first.locator("mark.search-hit").count() >= 2, "The line of text has the words marked")

    # Courses, software systems and job classes open in their own apps.
    for query, name, address in (("schema 101", "Marin Learn", "marin-learn/?set=county-leaders-guide-to-schemas"),
                                 ("esri", "Marin Software", "marin-software/?q=ArcGIS%20Enterprise"),
                                 ("0370", "Marin Jobs", "marin-jobs/?q=ACCOUNTANT%20II")):
        results(page, base, query)
        require(headings(page)[0] == name and hrefs(page)[0] == SITE + address, f"{query} opens {name}: {hrefs(page)[:3]}")

    # Every listed app, page and project is found by its name; an unlisted app is not. Pages of MarinOS exist.
    page.goto(f"{base}search.html")
    box = page.get_by_role("searchbox", name="Search")
    for entry in OWN:
        box.fill(entry["n"])
        searched(page, entry["n"])
        address = entry["h"].replace("./", base, 1) if entry["h"].startswith("./") else entry["h"]
        require(address in hrefs(page), f"{entry['n']} is found: {hrefs(page)[:5]}")
    for app in [a for a in CATALOG if a.get("unlisted")]:
        box.fill(app["name"])
        searched(page, app["name"])
        require(app["url"] not in hrefs(page), f"The unlisted app {app['name']} is not found")
    page.goto(base)
    for entry in [e for e in OWN if e["h"].startswith("./#")]:
        require(page.locator(f"[data-tab-section={entry['h'][3:]}]").count() == 1, f"{entry['n']} opens a page that exists")
    require(len(PULSE) > 100, "The County's records are in the list")

    # No match: the way back.
    require(results(page, base, "zzzzqqxx") == 0, "Nothing matches")
    require(page.get_by_role("link", name="MarinOS home page").get_attribute("href") == base, "No match links to the home page")

    # One list that does not load is said; when none load there is no count. Try again reads them.
    page.route("**/data/search-index.json", lambda r: r.fulfill(status=500, body=""))
    results(page, base, "marin")
    require("Some results could not load." in page.inner_text(".app-search__results"), "A list that fails is said")
    page.route("**/search-sources.json", lambda r: r.fulfill(status=500, body=""))
    page.goto(f"{base}search.html?q=novato")
    wait_until(page, "document.querySelector('marin-search marin-results .results-line')?.innerText.trim() === 'Search could not load.'")
    page.unroute("**/data/search-index.json")
    page.unroute("**/search-sources.json")
    page.get_by_role("button", name="Try again").click()
    require(searched(page, "novato") > 0, "Try again brings the results")

    # Narrow screen.
    page.set_viewport_size({"width": 320, "height": 700})
    for address in ("", "search.html?q=health"):
        page.goto(base + address)
        page.get_by_role("searchbox", name="Search").fill("health")
        searched(page, "health")
        require(page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"No horizontal scroll at 320 px: {address or 'home'}")
    page.set_viewport_size({"width": 1200, "height": 800})


def outside(route):
    """The shell and the search read other sites; answer them here."""
    name = route.request.url.removeprefix(SITE)
    route.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps(LISTS.get(name, [])))


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT)))
    Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/"
    problems = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for scheme in ("light", "dark"):
            context = browser.new_context(color_scheme=scheme, viewport={"width": 1200, "height": 800})
            context.route("https://**/*", outside)
            page = context.new_page()
            page.on("pageerror", lambda e: problems.append(str(e)))
            page.on("console", lambda m: problems.append(m.text) if m.type == "error" and not any(known in m.text for known in EXPECTED) else None)
            run(page, base)
            context.close()
        browser.close()
    server.shutdown()
    require(not problems, f"Console or page errors: {problems}")
    print("MarinOS search (light and dark): PASS")


if __name__ == "__main__":
    main()
