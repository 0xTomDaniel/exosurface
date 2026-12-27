# The surface editor's parts

What has moved here from the working prototype, `prototypes/pi-roam-page` at `487f5512bd6d`, in #437. A part is listed once the original is gone and this package's copy is the only one. A replaced interaction names the accepted criterion that asks for it.

| Prototype | Here | Proved by | Replaced interaction |
| --- | --- | --- | --- |
| `serve.mjs`, and the stand-in for saving in every drive | `demo/editor-server.ts` | the mockup steps of `demo/editor` | none |
| `test/drive-01.mjs` to `test/drive-21.mjs` | `demo/drives/drive-01.ts` to `drive-21.ts`, on `demo/drives/drive.ts` and `browser.ts` | the checks in `demo/baseline/checks.json`, equal by name to the originals' | none |
| `test/run.mjs` | `demo/editor`, `demo/editor.ts` | itself: it fails on a check or picture that is not the baseline's | none |
| `page.html`: `render`'s own order of the blocks | `editor/surface-drawing.tsx`: the frames stand in the order of A2UI's surface | all drives and pictures | none |
| `page.html`: `make` and `paint`, their part for words, headings, bullets, callouts, dividers and columns | `editor/surface-drawing.tsx`, `editor/surface-page.ts` | drives 01 to 05, 11, 14, 17, 20 | none |
| `page.html`: `DRAW`, `drawing` | `editor/drawings.tsx`, on Exo's Table and Chart; steps in lanes are a diagram's Mermaid source | drive 19 | none |

Left: the page itself, `prototypes/pi-roam-page/page.html`, its script and its styles. Any other Mermaid shows its source: the package has no renderer for it.
