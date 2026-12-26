# Exosurface for Pi Roam

The plugin `exosurface.surfaces` for Pi Roam 1.11.0. Private, not published.

From the repository root, after `just setup`: `pnpm --dir plugins/roam-plugin-exosurface test` starts Pi Roam's offline test server with the plugin loaded.

A session's surface is its view `Surface`. Exo draws pages on it with its two page tools; a press on a page starts one turn of Exo's in that session, as the person who pressed.

- `surface/`: what it takes of Exosurface's page code, bundled by `build.ts` into `built/`. Run `pnpm --dir plugins/roam-plugin-exosurface build` before you load the plugin; the tests and the demo do it themselves.
- `dispatch.ts`: an act is sent by keeping its row, in the transaction that keeps its changes. A session's acts go to Exo in that order, each once, also after a stop.
- `demo/surface-turns press` prints the turn Exo received and the new estimate; `once` loses the receipt of a press, `return` closes the only view while Exo works, `restart` stops and starts Pi Roam, and each prints what is left; `runtime` checks the page in light and dark. All need a headless Chromium shell in `PLAYWRIGHT_BROWSERS_PATH`; only the model is scripted.
