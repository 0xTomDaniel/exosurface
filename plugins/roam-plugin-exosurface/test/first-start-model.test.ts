// #710: the start model on a Pi where nobody chose one: it is the Pi's default for new sessions, as soon as that is there, and stays.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { words } from "../demo/report-follower.ts";
import { providerOf } from "./support/compaction.ts";
import { twoModels } from "./support/two-models.ts";

// Awaited here, so that the server's start is in no test's time.
const roam = await twoModels({ isChosen: false });
after(() => roam.close());

void it("a surface whose model fails goes on with the Pi's default, though nobody ever opened or set the start model", async () => {
  // As a person sets it in Pi Roam's own settings.
  const { pi } = await thingsStore(roam.server.host, context);
  const provider = await providerOf(roam.server, "start");
  await (await roam.server.client(roam.tom, context)).root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace: pi, kind: SessionDefaultsKind.name, from: "" });
    const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
    const thing = row && idOf(SessionDefaultsKind, row);
    assert.ok(thing);
    await withTicks(await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing }), "edit")?.setFields({ model: { provider, model: "start" as ModelId, thinking: "off" } }, ctx);
  }, context);
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [{ refuse: "No such model." }];
  await surface.ask("b");
  assert.deepEqual(words(await surface.ends("b")), ["nothingToAdd"]);
  assert.deepEqual([surface.asked(), await surface.told()], [["other", "start"], [{ why: "failed", from: "other", to: "start" }]]);
  assert.deepEqual(roam.server.errors, []);
});
