# The surface editor's parts

What has moved here from the working prototype, `prototypes/pi-roam-page` at `487f5512bd6d`, in #437. A part is listed once the original is gone and this package's copy is the only one. A replaced interaction names the accepted criterion that asks for it.

| Prototype | Here | Proved by | Replaced interaction |
| --- | --- | --- | --- |
| `serve.mjs`, and the stand-in for saving in every drive | `demo/editor-server.ts` | the mockup steps of `demo/editor` | none |
| `test/drive-01.mjs` to `test/drive-21.mjs` | `demo/drives/drive-01.ts` to `drive-21.ts`, on `demo/drives/drive.ts` and `browser.ts` | the checks in `demo/baseline/checks.json`, equal by name to the originals' | none |
| `test/run.mjs` | `demo/editor`, `demo/editor.ts` | itself: it fails on a check or picture that is not the baseline's | none |

Left: the page itself, `prototypes/pi-roam-page/page.html`, its script and its styles.

## Changed on the page

- The order under Removed no longer depends on chance: lines removed together keep their order. Before, those removed after a tick of the clock jumped to the top. Proved by drive 24.
