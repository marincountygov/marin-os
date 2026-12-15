# Third-party notices

## Marin App Shell

MarinOS vendors the complete, unmodified Marin App Shell distribution in `vendor/marinos/`. Its version, Marin UI baseline, and release-file hashes are recorded in `vendor/marinos/manifest.json`.

Keep the notices distributed with that release:

- `vendor/marinos/licenses/MARIN_APP_SHELL_LICENSE.txt`
- `vendor/marinos/licenses/LUCIDE_LICENSE.txt`
- `vendor/marinos/licenses/OPEN_SANS_OFL.txt`

`vendor/marinos/marinos.css` includes the Pico CSS baseline and its embedded license attribution. Do not strip the notices when updating or redistributing the shell.

## Icons and fonts

The shell's Lucide icons are also installed in `vendor/icons/lucide/`, with their license. The app's own catalog icons are first-party.

Jost and Open Sans are served from this site, in `vendor/fonts/`. Their expected paths and hashes are recorded in the shell manifest. Keep the Open Sans license at `vendor/fonts/open-sans/OFL.txt`.
