# Exo plugin verification map

This directory is the maintained source for verifying the user-facing behavior of the Exo BB plugin (`plugins/bb-plugin-exosurface`). Read the index before driving, then use the matching feature file as the recipe. Paths below are relative to `plugins/bb-plugin-exosurface/` unless they start with `docs/`.

## Baseline preconditions

- This repo's tools on PATH (`just setup`: node at the plugin's `engines.node`, pnpm, python 3.11+ for `tomllib`); `verify-app launch` has run and printed `ready`.
- `verify-app doctor` exits 0 for this checkout (owner build present and not older than `src/`, runtime build present, Pi CLI installed). Doctor does not check the runtime build's freshness: `launch` and `run` rerun the qc.toml setup (`./scripts/build`) first, so a run always drives fresh builds; a standalone doctor or drive after a runtime source change needs `launch` (or `setup`) first.
- Each case runs in its own empty working directory under `$VERIFY_APP_RUN_DIR/scratch`, as its own process group.
- Never drive a BB app, BB daemon, OptChat install, model provider or another box from this skill: no live evaluation is authorized.

## Driving conventions

- Drive through the helper: `.agents/skills/verify-app/scripts/verify-app drive <feature>`.
- Assert on the scenario's stdout lines and exit code; its stderr carries jsdom's React `act(...)` notices.
- One heavy job at a time on this box, under the gate's bounds (AGENTS.md; the contract's entry applies them).

## Proof and skip reporting

- Proof is the command, stdout, stderr, exit code, the files left in its cwd (none expected) and the processes left in its group (none expected), per case, under `$VERIFY_APP_EVIDENCE_DIR/<feature>/`, plus the evidence store record the drive prints.
- Report an unreachable case with the attempted command and the unmet precondition.
- Do not report a live-BB-only behavior as verified through the offline surface, and do not report a skipped entry point as verified through a different path.

## Acceptance criteria

What each feature must do lives in this repo's specs: [model-routing.spec.html](../../../../docs/specs/model-routing.spec.html), [pages-and-activity.spec.html](../../../../docs/specs/pages-and-activity.spec.html) (user-facing), [page-messages.spec.html](../../../../docs/specs/page-messages.spec.html) (user-facing: what Exo writes and reads of a page), [page-bounds.spec.html](../../../../docs/specs/page-bounds.spec.html) (planned) and [quality-gate.spec.html](../../../../docs/specs/quality-gate.spec.html) (the gate, not a user feature). Feature files link their criteria by anchor. A drive's evidence record changes no status file.

## Feature entry contract

Each feature file has an H1 title, its criteria links, then exactly four H2s in order: `Sub-features`, `How to get to it (user POV)`, `Driving it with verify-app`, `Gotchas`. Criteria are linked by anchor, never restated. One line, ``Drive criterion: `<spec>#<anchor>` ``, after the criteria links names the criterion the feature's drive serves, its evidence record's criterion id.

## What the offline surface is

`demo/surfaces <scenario>` (ADR 0002 fallback: BB is not on this box; scenarios: `SCENARIOS` in `demo/surfaces.ts`). Real: `server.ts` RPCs and `message.dispatch` hook, `host.ts` bridge, the release owner (`legacy/primary/release-owner.ts` from `dist/`), the Pi 1.1 CLI, the rendered `app.tsx`. Faked at the boundary by the existing harness `test/mock-bb.ts`: BB, OptChat and the model. jsdom has no layout or paint: anything about true layout, paint, motion or BB's own window is live-BB-only.

## Features

Offline-provable: the scenario drives the feature on the real plugin code; "file" marks a feature with a feature file and a helper drive. The others run by hand (`<run state>/bin/surfaces <scenario>`, see SKILL.md Drive) until a ticket maps them.

| Feature | Criteria (`docs/specs/pages-and-activity.spec.html#...`) | Scenario | Source |
| --- | --- | --- | --- |
| [model-routing](./model-routing.md) (file) | model-routing (all) | `model-routing` | `legacy/primary/src/main-settings.ts`, `legacy/primary/src/main-stream.ts`, `legacy/primary/host.ts` |
| A model release Pi does not list, by one changed line (stand-in model over HTTP); recipe in [model-routing](./model-routing.md) | `model-routing#acceptance-release` | `model-release` | `legacy/primary/src/main-settings.ts` (vendor/ID names, lists by vendor), `legacy/primary/src/closest-model.ts`, `legacy/primary/src/main-stream.ts` (borrowed capabilities, `exo-model` line) |
| Compaction points: a vendor's shipped one, on a listed model and on a release Pi does not list; personal, by vendor and by model; none (stand-in model over HTTP); release recipe in [model-routing](./model-routing.md) | `model-routing#acceptance-compact-point`, `model-routing#acceptance-release-compact`, `model-routing#acceptance-compact-override`, `model-routing#acceptance-compact-unlisted` | `compaction-point`, `model-release-compact`, `compaction-override`, `compaction-unlisted` | `src/compaction-point.ts` (trigger, diagnostics line), `src/compaction-launch.ts` (the point a launcher passes), `legacy/primary/src/main-settings.ts` (points by vendor, vendor/model as an override; shipped and personal) |
| [new-surface](./new-surface.md) (file) | `acceptance-new-surface` | `new-surface` | `legacy/surface/src/thread-sidebar.tsx` (button), `legacy/primary/server.ts` (`thread_new`, `thread_list`) |
| Exo block, latest turn only, no chat | `acceptance-no-chat`, `acceptance-exo-block-latest` | `exo-block` | `legacy/surface/src/exo-turn.tsx`, `legacy/surface/app.tsx` |
| Parallel surfaces, each its own Exo | `acceptance-parallel-second`, `acceptance-parallel-first` | `parallel`, `parallel-threads` | `legacy/primary/server.ts` (`thread_bind`), `legacy/primary/src/thread-profiles.ts` |
| Opening and the name on top | `acceptance-opening`, `acceptance-name-header` | `opening` | `legacy/surface/src/surface-title.tsx`, `legacy/surface/src/exo-turn.tsx` |
| One page in view, page strip | `acceptance-one-page-in-view` | `one-page` | `legacy/surface/src/stage.ts`, `legacy/surface/app.tsx` |
| [exo-block-own-page](./exo-block-own-page.md) (file) | `acceptance-exo-block-own-page` | `exo-block-own-page` | `legacy/primary/src/exo-turn.ts`, `legacy/surface/src/exo-turn.tsx` |
| [exo-block-sent-page](./exo-block-sent-page.md) (file); Keep | `acceptance-exo-block-sent-page`, `acceptance-keep` | `exo-block-sent-page` | `legacy/surface/src/persons-turn.ts`, `legacy/primary/src/turn-host.ts`, `legacy/primary/src/owner-service.ts` (`canvas-turn`), `legacy/surface/src/workspace-extension.ts` (`workspace-turn`), `legacy/surface/app.tsx` (Keep) |
| [reply-through-page](./reply-through-page.md) (file) | `acceptance-reply-through-page` | `reply-through-page` | `legacy/surface/src/turn-rules.ts` (refusal rule, E11), `legacy/surface/src/workspace-extension.ts` (its hook), `legacy/primary/src/exo-turn.ts`, `legacy/surface/src/exo-turn.tsx` |
| [closing-remark](./closing-remark.md) (file) | `acceptance-closing-remark` | `reply-through-page` | `legacy/surface/src/turn-rules.ts` (second look at a changed page's words, E11), `legacy/surface/src/workspace-extension.ts` (its hook), `legacy/primary/src/exo-turn.ts`, `legacy/surface/src/exo-turn.tsx` (remark, E8) |
| [page-markdown](./page-markdown.md) (file) | `acceptance-page-markdown` | `page-markdown` | `legacy/surface/src/markdown.ts` (the one Markdown renderer, inline and block), `legacy/surface/src/exo-components.tsx`, `legacy/surface/lib/exo-theme.ts` (styles) |
| [exo-block-markdown](./exo-block-markdown.md) (file) | `acceptance-exo-block-markdown` | `exo-block-markdown` | `legacy/surface/src/exo-turn.tsx` (`ClosingWords`), `legacy/surface/src/markdown.ts` (block mode) |
| [current-page](./current-page.md) (file) | `page-messages#acceptance-new-page-headings`, `page-messages#acceptance-stored-current` | `current-page` | `src/page-messages.ts`, `legacy/surface/src/workspace.ts`, `legacy/surface/src/exo-catalog.ts`, `legacy/surface/app.tsx` (official A2UI 1.0 renderer) |
| [table-formatting](./table-formatting.md), [flow-whole-text](./flow-whole-text.md), [field-name](./field-name.md), [button-name](./button-name.md) (files) | `page-messages#acceptance-table-formatting`, `page-messages#acceptance-flow-whole-text`, `page-messages#acceptance-field-name`, `page-messages#acceptance-button-name` | `accessible-page` | `legacy/surface/src/exo-components.tsx`, `legacy/surface/app.tsx` (official A2UI 1.0 renderer), `legacy/surface/lib/exo-theme.ts`; painted in headless Chrome, names from its accessibility tree |
| [earlier-page-press](./earlier-page-press.md), [earlier-kept-refresh](./earlier-kept-refresh.md) (files) | `page-messages#acceptance-earlier-page-press`, `page-messages#acceptance-earlier-kept-refresh` | `earlier-actions` | `src/page-messages.ts`, `legacy/surface/src/workspace.ts`, `legacy/surface/app.tsx` (press, page strip), `legacy/primary/src/owner-service.ts` (journal replay) |
| [page-text-whole](./page-text-whole.md) (file) | `acceptance-page-text-whole` | `page-text-whole` | `legacy/surface/src/exo-components.tsx` (Flow), `legacy/surface/lib/exo-theme.ts` (styles); painted in headless Chrome |
| A button press in Pi Roam starts Exo once and the open surface shows its answer; the page in Exosurface's theme, light and dark. Another plugin, not on the `surfaces` launcher: run `plugins/roam-plugin-exosurface/demo/surface-turns press` or `runtime` by hand after `just setup-dependencies` | `roam-page-turns#acceptance-press`, `roam-page-turns#acceptance-runtime` | `surface-turns press`, `surface-turns runtime` | `../roam-plugin-exosurface/server.ts`, `dispatch.ts`, `store.ts`, `worker.ts`, `web.tsx` |
| A page fills in while Exo writes it (#405) | none (rule: owner ruling on #383, ticket #405) | `drawing` | `legacy/surface/src/turn-rules.ts` (what can be drawn), `legacy/surface/src/workspace-extension.ts` (`message_update`, `preview.json`), `legacy/surface/server.ts` (`workspace`), `legacy/surface/src/live-page.ts`, `legacy/surface/src/surface-page.tsx` (stage, status line) |
| Page quirks (#287 items 3 and 4: quoted timeline times, table highlight) | none (rule: owner ruling on #287, ticket #321) | `page-quirks` | `legacy/surface/src/snapshot-format.ts` (attribute values), `legacy/surface/src/exo-components.tsx` (Timeline, Table) |
| [earlier-pages](./earlier-pages.md), [earlier-version](./earlier-version.md), [stored-untouched](./stored-untouched.md) (files) | `page-messages#acceptance-earlier-page-opens`, `page-messages#acceptance-earlier-version-opens`, `page-messages#acceptance-stored-untouched` | `earlier-pages` | `src/page-messages.ts` (conversion on read), `legacy/surface/src/workspace.ts`, `legacy/surface/src/canvas-history.ts`, `legacy/surface/server.ts` (`surfaceAt`), `legacy/surface/app.tsx` (page strip, `RewindView`) |
| [literal-input](./literal-input.md) (file) | `page-messages#acceptance-value-fidelity` | `literal-input` | `legacy/surface/src/snapshot-format.ts` (text escaping, read and change) |
| [version-read](./version-read.md) (file) | `page-messages#acceptance-read-earlier-version`, `page-messages#acceptance-read-edited-version`, `page-messages#acceptance-version-identity` | `version-read` | `legacy/surface/src/snapshot-format.ts` (`readVersion`), `legacy/surface/src/canvas-history.ts` (`replayHistory`), `legacy/surface/src/turn-rules.ts` (`read_exosurface` version), `legacy/surface/src/workspace-extension.ts` (registers it) |
| [protected-binding](./protected-binding.md) (file) | `page-messages#acceptance-read-only`, `page-messages#acceptance-loss-refused` | `protected-binding` | `legacy/surface/src/snapshot-format.ts` (tab `[follows]` `[readonly]` read, `keepReadOnly` in `changeMessages`), `legacy/surface/src/turn-rules.ts` (`update_exosurface` refusal, `read_exosurface`), `legacy/surface/src/workspace-extension.ts` (registers them, journals a refused call) |
| [memory-focus](./memory-focus.md) (file) | `conversation-memory#acceptance-context-focus` | `memory-focus` | `legacy/surface/src/canvas-memory.ts` (`snapshotOutline`), `legacy/surface/src/turn-rules.ts` (`pageState`), `legacy/surface/src/workspace-frame.ts` (its place in each request), `legacy/surface/src/tool-contract.ts` |
| [memory-native](./memory-native.md) (file) | `conversation-memory#acceptance-native-history`, `conversation-memory#acceptance-index-scope`, `conversation-memory#acceptance-trunk-shared`, `conversation-memory#acceptance-local-reasoning` | `memory-native` | `legacy/primary/src/native-optchat.ts` (stock OptChat kept off Pi's working context), `legacy/primary/src/runtime.ts` (Pi launch) |
| [memory-navigation](./memory-navigation.md) (file) | `conversation-memory#acceptance-parent-knows-child`, `conversation-memory#acceptance-memory-navigation`, `conversation-memory#acceptance-missing-original` | `memory-navigation` | `legacy/primary/src/archive-reconcile.ts` (session originals into OptChat's archive), `legacy/primary/src/native-optchat.ts` (its call before OptChat opens memory; search active), `legacy/primary/src/runtime.ts` (`EXO_SURFACE`) |
| [memory-resume](./memory-resume.md) (file) | `conversation-memory#acceptance-compact-resume`, `conversation-memory#acceptance-archive-original`, `conversation-memory#acceptance-commit-linked` | `memory-resume` | `legacy/primary/src/native-optchat.ts` (Pi's own compaction left on; originals reconciled at compaction), `legacy/primary/src/archive-reconcile.ts` (a result OptChat shortened added again in full, through the archive OptChat holds) |
| [activity-original](./activity-original.md) (file) | `acceptance-activity-commit` | `activity-original` | `legacy/primary/host.ts` (surface card per draw or edit), `legacy/surface/app.tsx` (`ExoSurfaceCard`, `RewindView`), `legacy/surface/server.ts` (`surfaceAt`), `legacy/surface/src/canvas-history.ts` (`replayHistory`, `versionAt`) |
| [snapshot-roundtrip](./snapshot-roundtrip.md) (file) | `page-messages#acceptance-read-round-trip` | `snapshot-roundtrip` | `legacy/surface/src/snapshot-format.ts` (`surfaceSnapshot`, `changeMessages`, edits by ref), `legacy/surface/src/turn-rules.ts` (`read_exosurface`, `update_exosurface`), `legacy/surface/src/workspace-extension.ts` (registers them), `legacy/surface/server.ts` (press `action`) |
| Input floats over the page (computed styles only) | `acceptance-input-floats` | `input-floats` | `legacy/surface/src/exo-turn.tsx` (input form), `legacy/surface/lib/exo-theme.ts` (styles) |
| Surface auto-name (fake namer model over HTTP) | `acceptance-auto-name` | `auto-name` | `legacy/primary/src/surface-name.ts`, `legacy/primary/src/local-config.ts`, `config/defaults.toml` (`models.namer`, the shipped namer) |
| Rename | `acceptance-rename` | `rename` | `legacy/surface/src/surface-rename.tsx`, `legacy/primary/server.ts` (`thread_rename`) |
| Live activity line while Exo works, gone when a sent message's turn cannot start (`activity-block`), and while Pi compacts (stand-in model over HTTP, both triggers) | `acceptance-live-activity`, `acceptance-live-activity-ends`, `acceptance-live-activity-compacting` | `activity-line`, `activity-block`, `activity-compacting` | `legacy/primary/src/activity.ts`, `legacy/primary/src/first-step.ts`, `legacy/primary/src/owner-service.ts` (compaction events), `legacy/primary/src/exo-turn.ts` (`ownerTurn`), `legacy/primary/src/turn-host.ts` (when a sent message stops waiting), `legacy/surface/src/exo-turn.tsx` |
| Press: to top, bubble, pressed again after an answer without a page change (`press-bubble`), long notes (requested scroll only) | `acceptance-press-to-top` | `press-to-top`, `press-bubble`, `press-notes` | `legacy/surface/app.tsx`, `legacy/surface/server.ts` (`action`), `legacy/surface/src/persons-turn.ts`, `legacy/primary/src/turn-host.ts` (when a press's turn is over), `legacy/surface/src/press-line.ts` |
| [turn-at-once](./turn-at-once.md) (file) | `acceptance-press-to-top`, `acceptance-exo-block-latest`, `acceptance-live-activity-ends` | `turn-at-once` | `legacy/surface/src/exo-work.ts` (what Exo works on, one per surface), `legacy/surface/src/exo-turn.tsx` (block), `legacy/surface/src/live-page.ts`, `legacy/surface/src/surface-page.tsx` (status line, inert page and strip) |
| One Exo tab, plugin named Exo, opens on Home | `acceptance-one-tab`, `acceptance-tab-opens-home`, `acceptance-plugin-name` | `one-tab` | `app.tsx`, `package.json` (`bb.name`) |
| Settings | `acceptance-settings-shows`, `acceptance-settings-close` | `settings` | `legacy/surface/src/settings.tsx` |
| First run and set-up | `acceptance-first-run`, `acceptance-set-up` | `first-run` | `legacy/surface/src/settings.tsx`, `legacy/primary/src/canonical-setup.ts` |
| Sidebar order and pinned controls | `acceptance-tree-newest-first`, `acceptance-tree-new-first`, `acceptance-sidebar-pinned` | `sidebar-layout` | `legacy/surface/src/thread-sidebar.tsx`, `legacy/primary/src/last-activity.ts` |
| Plain-word errors for Exo's page tool arguments (Exo-facing, #108) | none | `bad-arguments` | `legacy/surface/src/turn-rules.ts` (`update_exosurface`), `src/update-arguments.ts` |
| A reinstalled app bundle in BB's long-lived window (PR #89) | none | `second-bundle` | `legacy/surface/src/bundle-tags.ts` |

The Pi Roam plugin (paths relative to `plugins/roam-plugin-exosurface/`), driven by the criterion's own qc.toml demo in a real headless Chromium on Pi Roam's offline test server, with no BB, OptChat or model in it:

| Feature | Criteria | Demo | Source |
| --- | --- | --- | --- |
| [roam-home](./roam-home.md) (file) | `roam-home#acceptance-first` | `demo/home` | `home/open-home.ts` (making and finding Home), `home/server.ts`, `home/store.ts`, `home/app.tsx` (landing, sidebar) |

Live-BB-only: needs the real BB app or daemon, a real OptChat, or a real model or provider. Not driven by this skill; no live evaluation is authorized.

| Feature or part | Why the offline surface cannot prove it | Source |
| --- | --- | --- |
| Native packaging, install and load in BB | `bb plugin build` and BB loading `host.ts`, `server.ts`, `app.tsx`; the demo imports them directly | `package.json` (`bb`, `scripts.build`), `host.ts`, `server.ts`, `app.tsx` |
| BB's tab bar and installed-plugins list as shown | the demo reads `app.navPanels` and `bb.name`, not BB's own UI | `app.tsx`, `package.json` (`bb.name`) |
| BB starting a spawned thread and its conversation | the scenario calls `host.start` itself as BB would; BB's ThreadChat is a stub | `server.ts` (`message.dispatch`), `legacy/primary/host.ts` |
| Real OptChat profiles, lock and instructions | OptChat is a fake Pi extension and profile API | `src/optchat-init.ts`, `legacy/primary/src/thread-profiles.ts` |
| What a real model answers: pages drawn, topic and scope choices, real tool steps (reading notes, web search), names a real namer picks | the model is an offline scripted stream; the namer's model a fake over HTTP | `legacy/primary/src/model-selection.ts`, `legacy/primary/src/surface-name.ts` |
| True layout, paint and motion (floating input, fade, easing, sidebar scroll, bubble alignment as seen) | jsdom has no layout or animation; scenarios print computed styles and requested scrolls (`page-text-whole` and `accessible-page` paint the jsdom-rendered page in headless Chrome: a flow's first paint, not BB's window or Flow's re-measure there); the owner's RDP walkthrough covers the rest | `legacy/surface/lib/exo-theme.ts`, `legacy/surface/app.tsx`, `legacy/surface/src/thread-sidebar.tsx` |
| BB realtime delivery to the open panel | the harness relays channel payloads (`f.realtime`) | `legacy/primary/server.ts`, `legacy/surface/src/bb-screen-host.tsx` |

Not built yet (planned criteria, no feature in source to classify or drive): the dedicated activity view (`acceptance-activity-*` but `acceptance-activity-commit`, driven through the conversation's surface cards), topic and scope routing (`acceptance-topic-*`, `acceptance-out-of-scope-*`), follow (`acceptance-follow-*`), Needs you and Working (`acceptance-parallel-needs-you`, `acceptance-parallel-active`, `acceptance-sidebar-parts`, `acceptance-settle`, `acceptance-needs-you-empty`), the tree beyond order (`acceptance-tree-new-surface`, `acceptance-tree-nest`, `acceptance-tree-kept`), kept-page management beyond Keep (`acceptance-keep-refresh`, `acceptance-keep-versions`, `acceptance-unkeep`, `acceptance-reorder`, `acceptance-kept-to-surface`), the trunk (`acceptance-child-reads-parent`, `acceptance-trunk-shared`, `acceptance-parent-knows-child`, `acceptance-commit-linked`), and `docs/specs/page-bounds.spec.html`. Classify each here when it is built.
