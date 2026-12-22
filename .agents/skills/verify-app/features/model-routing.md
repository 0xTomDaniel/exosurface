# model-routing

- [model-routing#acceptance-default](../../../../docs/specs/model-routing.spec.html#acceptance-default)
- [model-routing#acceptance-override](../../../../docs/specs/model-routing.spec.html#acceptance-override)
- [model-routing#acceptance-change](../../../../docs/specs/model-routing.spec.html#acceptance-change)
- [model-routing#acceptance-release](../../../../docs/specs/model-routing.spec.html#acceptance-release)
- [model-routing#acceptance-release-compact](../../../../docs/specs/model-routing.spec.html#acceptance-release-compact)
- [model-routing#acceptance-remove](../../../../docs/specs/model-routing.spec.html#acceptance-remove)
- [model-routing#acceptance-resume](../../../../docs/specs/model-routing.spec.html#acceptance-resume)
- [model-routing#acceptance-new](../../../../docs/specs/model-routing.spec.html#acceptance-new)
- [model-routing#acceptance-repeat](../../../../docs/specs/model-routing.spec.html#acceptance-repeat)
- [model-routing#acceptance-order](../../../../docs/specs/model-routing.spec.html#acceptance-order)
- [model-routing#acceptance-api](../../../../docs/specs/model-routing.spec.html#acceptance-api)
- [model-routing#acceptance-oauth](../../../../docs/specs/model-routing.spec.html#acceptance-oauth)
- [model-routing#acceptance-fallback](../../../../docs/specs/model-routing.spec.html#acceptance-fallback)
- [model-routing#acceptance-fresh](../../../../docs/specs/model-routing.spec.html#acceptance-fresh)
- [model-routing#acceptance-invalid](../../../../docs/specs/model-routing.spec.html#acceptance-invalid)
- [model-routing#acceptance-missing](../../../../docs/specs/model-routing.spec.html#acceptance-missing)
- [model-routing#acceptance-mismatch](../../../../docs/specs/model-routing.spec.html#acceptance-mismatch)
- [model-routing#acceptance-exhausted](../../../../docs/specs/model-routing.spec.html#acceptance-exhausted)
- [model-routing#acceptance-partial](../../../../docs/specs/model-routing.spec.html#acceptance-partial)
- [model-routing#acceptance-refusal](../../../../docs/specs/model-routing.spec.html#acceptance-refusal)

Drive criterion: `model-routing#acceptance-fallback`

## Sub-features

- Installation defaults and personal settings, resume and new surfaces, named API and Pi login, provider attempts and stops.
- A model release Pi does not list, after changing only `models.main.model`: its own scenario, `model-release`.
- The same kind of release compacting at its vendor's shipped point: `model-release-compact`.

## How to get to it (user POV)

Edit ~/.config/exo/exosurface.toml, restart owner and plugin, open Home or New surface and send a message. Check exo-provider feedback and the turn result.

## Driving it with verify-app

After launch and doctor, run `verify-app drive model-routing` then cleanup. The scenario runs the native bridge and owner against real Pi and loopback HTTP fixtures. Expect exit 0, the line `shipped: config/defaults.toml models.main <model> thinking <level> answered: Studio answer` with the model and level that file holds, Studio then Desk on the limited turn, Studio alone on recovery, and no second provider on interruption.

The helper's drive runs `model-routing` only. Run `<run state>/bin/surfaces model-release` by hand (SKILL.md, Drive). Expect exit 0 and, per release, the changed line, the serving provider, the line `Pi does not list <model> for <providers>; using the capabilities of <listed model>` (feedback status `exo-model`), and the model and thinking the stand-in server received.

Run `<run state>/bin/surfaces model-release-compact` by hand the same way. Expect exit 0, the vendor's shipped point, and per surface (primary, new) the `Pi does not list` line, compactions 0 under the point, 1 past it, still 1 after the next message, and `continued after the summary: yes`.

## Gotchas

Counts are physical requests, including two same-provider page corrections for successful plain-text answers. This tests bridge deltas and surface feedback, not a rendered BB window, a real login or a live endpoint.
