# Exosurface for Pi Roam

The plugin `exosurface.surfaces` for Pi Roam 1.11.0. Private, not published.

## Setting it up

Once the plugin is on a Pi, an owner picks Exo as its Start app, once: Preferences, This Pi, Start app, Exo. From then on everyone who opens the Pi lands on their own Home in Exo. Until then the sidebar tells owners, and only them.

## Where things are kept

Each person has one private place, a workspace of the kind `exosurface.surfaces.place`, named Exo. A surface is a session directly inside a place, whatever its name; Home is the one the plugin's own records name. Only the plugin makes places.

An owner of the whole Pi can open every place, as Pi Roam lets owners do everywhere. Someone given one surface can open that one, and nothing else in its place.

If a Home is archived or removed, Exo says so and makes no other. An archived one comes back once it is restored in Pi Roam.

## Trying it

From the repository root, after `just setup`:

- `plugins/roam-plugin-exosurface/demo/home` shows opening Home in a real headless Chromium, step by step.
- `pnpm --dir plugins/roam-plugin-exosurface test` runs the tests on Pi Roam's offline test server.

Both take the Chromium that `CHROMIUM_BIN` names, else Playwright's headless shell (`PLAYWRIGHT_BROWSERS_PATH`, or its usual folder).

A new demo's launcher starts its command through `demo/in-own-root`, which lets Pi Roam's server start in the QC sandbox too.

The surface's own screen is a placeholder for now.
