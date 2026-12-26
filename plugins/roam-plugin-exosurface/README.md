# Exosurface for Pi Roam

The plugin `exosurface.surfaces` for Pi Roam 1.11.0. Private, not published.

From the repository root, after `just setup`: `pnpm --dir plugins/roam-plugin-exosurface test` starts Pi Roam's offline test server with the plugin loaded.

A session's surface is its view `Surface`. Exo draws pages on it with its two page tools; a press on a page starts one turn of Exo's in that session, as the person who pressed. When Exo ends such a turn with words outside the surface, it is told once, in the same turn, to answer there; words that never reach the surface are kept with the act they answer.

- `surface/`: what it takes of Exosurface's page code, bundled by `build.ts` into `built/`. Run `pnpm --dir plugins/roam-plugin-exosurface build` before you load the plugin; the tests and the demo do it themselves.
- `demo/surface-turns press` prints the turn Exo received and the new estimate; `demo/surface-turns runtime` checks the page in light and dark; `demo/surface-turns final-retry` prints an answer outside the surface, its one correction and what the surface shows. All need a headless Chromium shell in `PLAYWRIGHT_BROWSERS_PATH`; only the model is scripted.
