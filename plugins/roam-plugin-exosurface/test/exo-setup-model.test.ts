// scripts/exo-setup, what `check` and `model` say while no model is chosen, with this checkout's own Pi Roam.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { onLinux, ownExoSetup } from "./support/own-exo-setup.ts";

void it("exo-setup check and model: while no model is chosen they lead to what helps, by what Pi Roam says of each provider", onLinux, async (t) => {
  const { place, port, step: run } = await ownExoSetup(t);
  assert.match(run("start").said, /sign-in\/owner\//u);

  const provider = (more: object) => ({ api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1", ...more });
  const choose = `on Exo's page, http://127.0.0.1:${port}, under "Choose a model for Exo"`;
  const button = `on Exo's page, http://127.0.0.1:${port}, press "Sign in to a model"`;
  const again = `away is there, but not signed in: on Exo's page, http://127.0.0.1:${port}, press "Sign in to away"`;
  for (const [providers, check, model] of [
    [{}, `a model for new surfaces: ${button}, then scripts/exo-setup model`, `this Exo has no model yet: ${button}, then run this again`],
    [{ full: provider({ apiKey: "x", models: [{ id: "one" }] }) }, `a model for new surfaces: you are signed in, none is chosen yet, and Exo asks none before. Choose ${choose}, or see them here: scripts/exo-setup model`, `your sign-in offers:\n  one   (full)\ntake one ${choose}, or here: scripts/exo-setup set MODEL=NAME, then scripts/exo-setup model`],
    [{ away: provider({ models: [{ id: "two" }] }) }, `a model for new surfaces: ${again}`, `MISSING  this Exo has no model yet: ${again}`],
  ] as const) {
    writeFileSync(join(place, "data/models.json"), JSON.stringify({ providers }));
    for (const [step, words] of [["check", check], ["model", model]] as const) {
      const { said } = run(step);
      assert.ok(said.includes(words), `${step} with ${JSON.stringify(providers)}: ${said}`);
    }
  }
});
