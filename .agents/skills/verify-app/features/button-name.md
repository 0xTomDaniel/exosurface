# button-name

Criteria:

- [page-messages#acceptance-button-name](../../../../docs/specs/page-messages.spec.html#acceptance-button-name)
- Clauses C2, C4, C5 of [page-messages](../../../../docs/specs/page-messages.spec.html)

Drive criterion: `page-messages#acceptance-button-name`

## Sub-features

- `accessible-page` (shared by table-formatting, flow-whole-text, field-name and button-name; one scenario, one evidence record per criterion): the person asks "Plan the hall day"; the scripted model draws "Hall day plan" (`test/accessible-page.ts`) holding every Exo block, a table with bold cell words, two flows (right and down) whose steps are as long as a step allows (label and detail at the caps `legacy/surface/src/exo-catalog.ts` FlowApi sets, one detail an unbroken address), a text field Exo labels "Volunteer name" and a button "Add to the rota", drawn on A2UI 1.0 by the official renderer with Exo's catalog. The rendered page is painted in headless Chrome with BB's own stylesheet; this feature checks that focus on the button, the screen reader reads its label.

## How to get to it (user POV)

- In BB: ask Exo for a page with a table, a flow, a field and a button; read it, or move focus with a screen reader on.
- On this box (no BB): `plugins/bb-plugin-exosurface/demo/surfaces accessible-page` renders the panel (`legacy/surface/app.tsx`, `legacy/surface/src/exo-components.tsx`) on the real `exo_send` RPC and the release owner's Pi, paints it in headless Chrome, moves focus to the field and to the button and reads Chrome's accessibility tree. `ACCESSIBLE_PAGE_CAPTURE=<dir>` keeps the painted page and its screenshot there.

## Driving it with verify-app

Preconditions: `verify-app launch` printed `ready`; `verify-app doctor` exits 0; a headless Chromium shell under `$PLAYWRIGHT_BROWSERS_PATH` (the qc.toml `[browser]` pin) or `~/.cache/ms-playwright`. Without one the scenario exits 77.

Run: `.agents/skills/verify-app/scripts/verify-app drive button-name`. Evidence: `$VERIFY_APP_EVIDENCE_DIR/button-name/button-name.{cmd,stdout,stderr,exit,files,procs}` and `summary.txt`.

- **Button name.** `focus on the button: the screen reader reads {"role":"button","name":"Add to the rota"}; its label: yes`, then one `  block read as <role> "<name>"` line per Exo block and `every Exo block read by its title, caption or summary: yes`.
- **Visual affordance.** `focused button as painted: border 1px solid ...; background rgba(0, 0, 0, 0); padding 8px 15.2px; ...; cursor pointer; focus ring 2px solid`, then `focused button looks like a button: yes; in Exo's outlined button look: yes`: Exo's own button look (`legacy/surface/lib/exo-theme.ts`) over the A2UI basic catalog's, as before A2UI 1.0.
- **Exo's look on the other basic controls.** `caption 0.86rem; card 1px radius 12px; selected chip mark "✓ "; weight 600; tinted`, then `caption, card and selected chip in Exo's look: yes` (the page holds a caption, a card and a chips choice beside the field and the button).
- **Whole scenario.** Exit 0 and `accessible-page: ok`: the other three criteria held in the same run.
- **Side effects.** `.files` and `.procs` are empty.

What is real and what is faked on this path: [README.md](./README.md#what-the-offline-surface-is).

## Gotchas

- The painted page is the DOM jsdom rendered, serialized, plus the stylesheets its components adopted (the A2UI basic catalog's; `test/app-render.ts` keeps them, jsdom has none): a typed value is not carried over (the field shows empty there), and the flow's step heights are those Flow reckons before any browser measures them (its first paint). The gate's test (`test/accessible-page.test.ts`) checks the measured path with a stand-in layout.
- Names come from Chrome's accessibility tree (CDP `Accessibility.getFullAXTree`), what a screen reader is given; no screen reader runs here.
- stderr carries jsdom's React `act(...)` notices; assert on stdout only.
