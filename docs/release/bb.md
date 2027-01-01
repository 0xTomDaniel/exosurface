# Exo in BB, the earlier way

**This is the earlier way. To set up Exo today, go to [Set up Exo on Pi Roam](../setup.md).** This page is for whoever still runs Exo as a plugin of [BB](https://getbb.app), stock, without a fork.

**With which BB it was tried:** the plugin ran in **BB 0.45.0**, on one Mac. With BB 0.48.0 it is only built and packaged, in this repository's checks; it was not run there. **BB 0.52.1 refuses it** when it loads it, as somebody who tried it reported: "Only plugins that ship with bb can keep tables in its database for now. Use Storage." That is not mended here, and no version between these was tried.

**Source-build spike, not a finished one-click installer.** Install the normal BB desktop app, then the **one consolidated plugin** at [`plugins/bb-plugin-exosurface`](../../plugins/bb-plugin-exosurface). Do not install the two older spike plugins alongside it for a fresh setup.

The source build, BB registration and the real **Initialize Exo** step (since replaced by **Set up Exo** in the Exo tab's settings; native conversation created and bound, no inference) have been exercised in an isolated BB instance running BB.app's own server and host daemon. In that instance a real conversation (GPT-6.1 Sol via a ChatGPT sign-in), a page with a textbox and button, a button action and a reopen after restarting BB and the owner also worked once. This is a working-spike claim on one Mac, not an end-to-end installation guarantee; a physically fresh Mac has not been tried.

## What is included?

| Component | Provided by this plugin? |
|---|---|
| BB conversation/pages interface, rendering and surface presentation instructions | Yes |
| Pi/OptChat owner integration and explicit first-run initialization | Yes; runtime dependencies and local configuration are still required |
| Your Exocortex identity, operating instructions and installed skills | **No**: provision your separate Exocortex workspace/vault |
| Your memory notes, existing history and credentials | **No**: never bundled or automatically imported |

The complete experience needs **BB + this plugin + an Exocortex workspace + model authentication**. A fresh owner gets a generic OptChat profile, not a copy of another person's Exo. See [repo boundaries](../../README.md#repo-boundaries).

## 1. Prepare BB, Node and your workspace

- Install and open the normal **BB desktop app** (tested: 0.45.0); complete whatever first-launch setup BB itself requests. No BB account login or manual machine enrollment is needed for this plugin: BB's own launcher enrolls the local Mac automatically (verified in an isolated instance).
- Install Git and mise at `mise-version`, then use the repository's locked Node26.15.1/pnpm10.7.0/just1.21.0 tools. Keep Node available when running the owner. The migration's local native-build evidence does not establish a fresh Mac or desktop acceptance result.
- Provision your own Exocortex workspace/vault separately, including its `AGENTS.md` and `.agents/skills/`. The plugin does not install these or your private memory. Add it to BB as a normal project whose folder is **exactly** the workspace path (initialization refuses any other project before changing anything).
- Obtain **OptChat 0.15.3** from its [upstream repository](https://github.com/jonaslsaa/pi-optchat), pinned to `2f9ba097543f86e28c3feea854694a38f233872a`, and install its locked dependencies. The plugin uses its public extension/profile API, not the incompatible Pi SDK-root import.

## 2. Clone and install the locked plugin dependencies

Choose a writable checkout; BB rebuilds local plugins from source.

```sh
git clone https://github.com/0xTomDaniel/exosurface.git
cd exosurface
export PLUGIN="$PWD/plugins/bb-plugin-exosurface"
just setup
export NODE="$(mise which node)"
# Standard macOS BB.app location; adjust if you installed it elsewhere.
export BB_CLI="/Applications/BB.app/Contents/Resources/app.asar.unpacked/node_modules/bb-app/dist/bb.js"

cd "$PLUGIN"
```

`just setup` performs the one frozen pnpm workspace installation. The shared root lock preserves distinct owner/SDK Zod4, surface vendored Zod3 and composition Zod4 graphs through explicit importer/selector mappings, not flattening. Pi1.10.0 and SDK0.6.15 remain pinned. Setup may download packages and runs only approved esbuild lifecycle scripts; review/trust sources first. BB0.48.0's exact local build toolchain is supplied through root pnpm packageExtensions, avoiding BB's download/npm fallback. Historical npm inputs remain byte-frozen compatibility provenance, never active install instructions. Full adoption, uncached Mac setup and desktop acceptance remain unproven; see [migration evidence and deferred standards](../pnpm-migration.md).

## 3. Set the local paths before registration

Create `~/.config/exo/exosurface.json` using the [configuration example and path rules](first-run.md#local-configuration). Point it at your own vault, the installed Pi bundled CLI and the pinned OptChat checkout. Use **new, separate state and OptChat directories**, not another owner's state. Keep socket paths short; do not precreate the `pi-config` credentials directory.

The default config location is read by BB and the owner. An `EXO_CONFIG` override must reach **both**, not just the installation command; changing an environment variable in a terminal does not configure an already-running desktop app.

## 4. Build and register the one plugin

From the same terminal/plugin directory as step 2, with BB running:

```sh
pnpm exec bb plugin build
../../scripts/build
"$NODE" "$BB_CLI" plugin install "$PLUGIN" --yes --json
```

This registers the plugin **Exo** (id `exosurface`, with provider `exo-spike`). Keep the checkout and dependencies available: local installation is not a self-contained binary bundle. Do not copy only `dist/` or install from a read-only archive. The normal desktop route does not require starting a second BB server.

## 5. Set up, authenticate and start Exo

Open the **Exo** tab in BB's sidebar (plugin route `/plugins/exosurface/surface`). Until Exo is set up, the tab shows only **Settings**, offering set-up: in **Project** select the project for your workspace (not *Personal*), then check **Workspace**, **Pi** and **OptChat**, each filled in where Exo finds it and changeable, then choose **Set up Exo**. Pressing it authorizes one native conversation and a labelled initialization record **without model inference**. A set-up that stops part way shows **Resume set-up** in the same settings, with the values it started with; resume it there. Do not start a second operation or delete recovery records to get around an uncertain result.

Exo opens on set-up until its set-up record (`<primaryStateDir>/canonical-setup.json`) says `bound`; then the tab opens on the sidebar and Home, and the sidebar's **Settings** button shows Set-up, Model, Running and Owner profile. An existing install keeps working, with no new set-up, when its `canonical-setup.json` stage is `bound` and its bindings are canonical.

Initialization and owner startup are separate. Once setup reports `bound`, authenticate the model provider in the **setup-created private Pi directory** (signing in with ChatGPT under Pi 1.1? see [`primarySolProvider`](first-run.md#initialize-and-start-the-owner)), then start the retained owner in a separate terminal. The [step-by-step guide](first-run.md#initialize-and-start-the-owner) supplies the environment and commands. A running BB view is not the owner process; automatic launchd provisioning is not included in this spike.

**Test boundary:** initialization reached `bound` in an isolated instance of BB's own server/host daemon (see the [guide](first-run.md#isolated-test-instance)); the owner start and real interactions are still unverified. Report an initialization error rather than inventing bindings or copying another instance's authentication. No BB account login or machine enrollment is needed: the earlier headless failure came from starting BB's server and host daemon separately, not from the desktop route.

## 6. Check the actual experience

With the owner running and your chosen model authenticated: send one short message, ask for a small page with a textbox/button, perform an action, then reopen the same conversation and confirm the page and session persist. This sequence passed once in the isolated test; repeat it on your own install.

Known limits: a typed value (textbox/atom), and a press with its typed text, are capped at **16,384 UTF-16 units**; oversize input is rejected, not silently truncated. BB plugin SDK redistribution rights remain unresolved, so this public source repository is not authorization for a package/binary release that bundles the SDK. Full details, troubleshooting and the distinction between desktop installation and the isolated headless test are in the [installation guide](first-run.md).
