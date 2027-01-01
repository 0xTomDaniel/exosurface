// scripts/exo-setup, what `check` and `model` say while no model is chosen: with this checkout's own Pi Roam and plugin, started by the
// script in a throwaway home. Nothing is installed or fetched: the place that `install` makes is laid out over the checkout.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";

const CHECKOUT = resolve(import.meta.dirname, "../../..");
const onLinux = { skip: process.platform === "linux" ? false : "only on Linux: the script would start things at login here" };

async function freePort(): Promise<string> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  server.close();
  await once(server, "close");
  return String(address.port);
}

void it("exo-setup check and model: while no model is chosen they lead to what helps, by what Pi Roam says of each provider", onLinux, async (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "exo-")));
  const place = join(home, "exosurface-app");
  const run = (...args: string[]) => {
    const { stdout, stderr } = spawnSync(join(CHECKOUT, "scripts/exo-setup"), args, { cwd: home, env: { HOME: home, TMPDIR: home, PATH: process.env["PATH"] }, encoding: "utf8", timeout: 100_000 });
    return stdout + stderr;
  };
  t.after(() => { run("stop"); rmSync(home, { recursive: true, force: true }); });
  for (const dir of ["data", "home", "tmp", "logs", "bin", "node/bin"]) mkdirSync(join(place, dir), { recursive: true });
  mkdirSync(join(home, "Exocortex"));
  writeFileSync(join(place, "MARK"), "exosurface-app, made by scripts/exo-setup\n");
  symlinkSync(CHECKOUT, join(place, "live"));
  symlinkSync(process.execPath, join(place, "node/bin/node"));
  const port = await freePort();
  run("set", `PORT=${port}`);
  assert.match(run("start"), /sign-in\/owner\//u);

  const provider = (more: object) => ({ api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1", ...more });
  const choose = `on Exo's page, http://127.0.0.1:${port}, under "Choose a model for Exo"`;
  const button = `on Exo's page, http://127.0.0.1:${port}, press "Sign in to a model"`;
  for (const [providers, check, model] of [
    [{}, `a model for new surfaces: ${button}, then scripts/exo-setup model`, `this Exo has no model yet: ${button}, then run this again`],
    [{ full: provider({ apiKey: "x", models: [{ id: "one" }] }) }, `a model for new surfaces: you are signed in, none is chosen yet, and Exo asks none before. Choose ${choose}, or see them here: scripts/exo-setup model`, `your sign-in offers:\n  one   (full)\ntake one ${choose}, or here: scripts/exo-setup set MODEL=NAME, then scripts/exo-setup model`],
    [{ away: provider({ models: [{ id: "two" }] }) }, "a model for new surfaces: away is there, but not signed in: do that in its settings, from Pi Roam's Home", "MISSING  this Exo has no model yet: away is there, but not signed in"],
  ] as const) {
    writeFileSync(join(place, "data/models.json"), JSON.stringify({ providers }));
    for (const [step, words] of [["check", check], ["model", model]] as const) {
      const said = run(step);
      assert.ok(said.includes(words), `${step} with ${JSON.stringify(providers)}: ${said}`);
    }
  }
});
