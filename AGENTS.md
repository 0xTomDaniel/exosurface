# Exosurface

Prototype command: node scripts/model-routing-demo.ts

Existing native BB plugin, not a standalone CLI. Pilot migration scope and remaining standards: [docs/pnpm-migration.md](docs/pnpm-migration.md). No full template-conformance claim.

Repo skills: typescript, pnpm, nodejs, verify-app

## Commands

- `just setup`: locked mise tools, frozen pnpm dependency installation, local Git hook. pnpm store, and removing an old worktree `.pnpm-store`: [docs/pnpm-migration.md](docs/pnpm-migration.md) (`setup-dependencies`).
- `just check`: canonical offline native owner/runtime build, existing TypeScript check and bounded mock-BB Node test harness. The full tier: integration (`octo-feather-integrate`) and CI run it, never the commit hook.
- `just fast`: the fast tier and hand-off gate. The commit hook (`.githooks/pre-commit` execs `scripts/pre-commit.ts`) runs it for a writer's commit, in the main checkout or a linked worktree, and prints one skip line for a machine commit (which is which: `scripts/pre-commit.ts`); commit without `--no-verify` (owner ruling 2026-12-16, [#317](https://github.com/0xTomDaniel/exosurface/issues/317)). With `EXO_FAST_RUNNER` set to a command, the hook has it run `just fast` on another machine: what it is called with and what its exit codes mean: `scripts/pre-commit.ts`, `ranElsewhere`. What it runs, what it leaves to `just check`, and why: the `justfile` recipe `fast`. About 2 min and 1.7 GiB peak (typed ESLint over the whole TS/JS universe).
- `./scripts/build`: real owner and runtime artifacts in `plugins/bb-plugin-exosurface/dist` and generated resources.
- `pnpm --dir plugins/bb-plugin-exosurface exec bb plugin build`: native BB host/server/app packaging. Use an isolated `BB_DATA_DIR`, no service or provider calls.
- `.agents/skills/verify-app/scripts/verify-app run`: offline drive of one `demo/surfaces` scenario plus an evidence record; no live BB. Skill: [.agents/skills/verify-app](.agents/skills/verify-app/SKILL.md).
- Narrow harness: `plugins/bb-plugin-exosurface/scripts/check [test file ...]`, paths relative to caller when present, otherwise plugin directory.

## Layout and pins

- `plugins/bb-plugin-exosurface/{host.ts,server.ts,app.tsx}`: native SDK bridge and real BB entrypoints, declared in that plugin's package.json; keep BB and SDK engine requirements.
- `plugins/roam-plugin-exosurface/`: the Pi Roam plugin (`exosurface.surfaces`, Pi Roam exactly 1.11.0). Its own pnpm project and lock, not in the root workspace, whose manifests ship in BB's runtime; `just setup` installs it, and Pi Roam itself in `tools/pi-roam/`. Pi Roam is handed `plugins/` (`plugins/package.json`). What it takes of the BB plugin's code is bundled by the one build in `plugins/roam-page-code/`. It uses only Pi Roam's public `/v1` exports; its tests run on Pi Roam's offline test server: `pnpm --dir plugins/roam-plugin-exosurface test`.
- TypeScript for all new Roam work, TSX for screens, CSS for styles, under this repo's strict checks ([owner ruling 2026-12-26](https://github.com/0xTomDaniel/exosurface/issues/379#issuecomment-8099808531)).
- `src/`, `legacy/primary/`, `legacy/surface/`: owner, runtime and surface code. `legacy/surface/composition/` includes imported modules; its engine dependency graph remains tracked and explicitly installed during the pilot.
- Root `pnpm-workspace.yaml` enumerates active installation projects; root package.json owns pnpm selector overrides and the local pinned BB packaging CLI. `pnpm-lock.yaml` is the active graph once generated. Do not rewrite compatibility or historical lock/evidence snapshots.
- `mise.toml` and `mise.lock`: Node 26.15.1, pnpm 10.7.0, just 1.21.0. `mise-version` pins mise. No duplicate packageManager pin. Which Node the gate, the commit hook, `scripts/build`, `demo/surfaces` and `verify-app` run on, and when they refuse: the `justfile`, `PATH` and `pinned-node`. Node inside BB, and evidence replays that need an older Node: [docs/pnpm-migration.md](docs/pnpm-migration.md#node-26151-392).
- `test/reap.ts`, `test/parent-watch.mjs`: existing subprocess ownership, parent watching and awaited harness cleanup. Preserve these and the gate's flock, heap1536, GOMAXPROCS2, test concurrency2 and timeout bounds.
- `.github/workflows/ci.yml`: frozen install, canonical gate, actual native BB packaging.
- `compat/` evidence trees are integrity-pinned via `scripts/source-inventory.json`; maintained compat files and `plugins/bb-plugin-exo-a2ui-spike/` stay in the TS gate; the `compat/a2ui-runtime` harness is DEFERRED BY OWNER per [#259 comment 6865599114](https://github.com/0xTomDaniel/exosurface/issues/259#issuecomment-6865599114); boundary details: [docs/pnpm-migration.md](docs/pnpm-migration.md). `plugins/bb-plugin-exo-spike/`, `spikes/a2a-pi/` and `spikes/ag-ui-pi/` are DEFERRED BY OWNER from the TS gate ([#216 comment 6830616474](https://github.com/0xTomDaniel/exosurface/issues/216#issuecomment-6830616474), `scripts/owner-deferrals.ts`): not assessed, not compliant, waived or exempt.

Standards gate (#216): each TS/JS gate (compiler per `ts_projects`, typed ESLint, knip) is a counted no-raise ratchet against `scripts/standards-baseline.json` ([owner decision](https://github.com/0xTomDaniel/exosurface/issues/216#issuecomment-6829935664)), counted per file and rule (knip: per file, issue type and name): a new file, a new rule in a file or a higher count fails, while replacing one finding by another of the same rule in the same file passes; `node scripts/lint.ts --record-baseline` only lowers. Python lint/type is DEFERRED BY OWNER ([#216 comment 6828772822](https://github.com/0xTomDaniel/exosurface/issues/216#issuecomment-6828772822)); `just check-python` is manual. Integrity-pinned files are listed in `scripts/source-inventory.json`. The migration record keeps the #217 pilot history and the tracked language/path inventory. Do not add integrate/qc recipes: brownfield integration is supervisor-owned via the kit's transactional command (octo-feather ADR0017). No product QC or live model/service runs in the deterministic gate.
