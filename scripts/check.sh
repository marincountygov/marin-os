#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
BROWSER=0
case "${1:-}" in
  "") ;;
  --browser) BROWSER=1 ;;
  -h|--help) printf 'Usage: bash scripts/check.sh [--browser]\n'; exit 0 ;;
  *) printf 'Unknown argument: %s\n' "$1" >&2; exit 2 ;;
esac
[[ $# -le 1 ]] || { printf 'Too many arguments\n' >&2; exit 2; }
command -v node >/dev/null || { printf 'Node.js is required for development checks (not the deployed app).\n' >&2; exit 1; }
cd "$ROOT_DIR"
# The page must carry the content and referrer policy that security.json declares.
python3 scripts/sync-security-meta.py --check
python3 tests/test_security_meta.py
node --check assets/app.js
python3 vendor/marinos/audit-buttons.py . --fail
# An h1 has one of two sizes (Marin UI 1.41.0); this lists app CSS that sets its own size and must list nothing.
python3 vendor/marinos/audit-h1.py . --fail
# Outside code must be on the approved list (marin-digital-standards/security/dependencies.md). GitHub runs this on every pull request too.
if [[ -f "$ROOT_DIR/../marin-app-shell/scripts/audit-dependencies.py" && -f "$ROOT_DIR/../marin-digital-standards/security/approved-dependencies.json" ]]; then
  python3 "$ROOT_DIR/../marin-app-shell/scripts/audit-dependencies.py" "$ROOT_DIR" --fail
else
  printf 'SKIP: marin-app-shell and marin-digital-standards are not next to this repo; outside code was not checked.\n' >&2
fi
python3 vendor/marinos/audit-footer.py . --fail
python3 vendor/marinos/audit-header.py . --fail
python3 vendor/marinos/audit-links.py . --fail
python3 vendor/marinos/audit-actions.py . --fail
python3 vendor/marinos/audit-descriptions.py . --fail
# No chart library: the shell draws every chart (App Shell 3.13.0).
python3 vendor/marinos/audit-charts.py . --fail
# Every MarinOS address comes from the catalog (App Shell 3.14.0); this lists one written by hand and must list nothing.
python3 vendor/marinos/audit-hosts.py . --fail
# Search comes from <marin-search> (App Shell 2.26.0); this lists search code of the app's own and must list nothing.
python3 vendor/marinos/audit-search.py . --fail
# Card styles come from Marin UI (1.42.0); this lists copies and redrawn card surfaces and must list nothing.
python3 vendor/marinos/audit-cards.py . --fail
# Heading levels, form field names and the main landmark (App Shell 2.11.0); it must list no problems.
python3 "$ROOT_DIR/vendor/marinos/audit-a11y.py" "$ROOT_DIR" --fail
# Install and offline files (App Shell 3.16.0): sw.js, the manifest and icons must match marin.yml pwa: and the pages.
python3 "$ROOT_DIR/vendor/marinos/audit-pwa.py" "$ROOT_DIR" --fail
node scripts/check-catalog-sync.js
# The organizations the project records name come from marin-data. Skipped when marin-data is not next to this repo.
# Every file marin-data gives this app is a copy. Skipped when marin-data is not next to this repo.
if [[ -f "$ROOT_DIR/../marin-data/scripts/sync_copies.py" ]]; then
  python3 "$ROOT_DIR/../marin-data/scripts/sync_copies.py" "$ROOT_DIR" --check
else
  printf 'SKIP: marin-data is not next to this repo; its copies were not checked.\n' >&2
fi
node scripts/check-projects.js
node scripts/build-search-index.js --check
node scripts/check-search-index.js
node scripts/check-security.js
node scripts/check-app-shell.js
if [[ "$BROWSER" == 1 ]]; then
  python3 tests/browser_app_shell.py
  python3 tests/browser_search.py
  # Install, offline and updates, shared by every app (App Shell 3.16.2). axe-core comes from the shell next to this repo.
  # An empty array is "unbound" under set -u in bash 3.2 (the bash macOS ships), so it is expanded only when it has items.
  PWA_ARGS=()
  AXE="$ROOT_DIR/../marin-app-shell/tests/vendor/axe-core/axe.min.js"
  [[ -f "$AXE" ]] && PWA_ARGS+=(--axe "$AXE")
  python3 "$ROOT_DIR/vendor/marinos/browser-pwa.py" "$ROOT_DIR" ${PWA_ARGS[@]+"${PWA_ARGS[@]}"}
else
  printf 'SKIP: Browser checks not requested; run with --browser.\n'
fi
printf 'Requested MarinOS checks passed.\n'
