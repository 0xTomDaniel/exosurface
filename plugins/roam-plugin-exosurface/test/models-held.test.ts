// #575: a session whose worker holds the setting of Exo's models is archived and deleted like any other, and the setting goes on
// telling whether Exo can ask the naming model. On Pi Roam's offline test server; only the model is scripted.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { owner, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { startSession } from "../demo/estimate.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import type { CanAsk } from "../naming/contract.ts";
import { removeSession, setArchived } from "./removal.ts";
import { startServer } from "./support.ts";
import { chooseNamer, modelsSetting } from "./support/naming.ts";

const model = await scriptedModel(() => ({ say: "Yes." }));
const server = await startServer({ facets: { "worker.ts": "./test/holding-models.ts" } });
after(async () => { try { await server.close(context); } finally { await model.close(); } });

void it("a session whose worker holds the setting of Exo's models is archived and deleted without an error, and every change of the setting and of the providers is still told", async () => {
  const tom = await owner(server, context);
  const { pi } = await thingsStore(server.host, context);
  /** A session whose worker has all it holds: Pi Roam starts no turn before. */
  const held = async () => {
    const session = await startSession(server, tom, model);
    await server.host.root(async (ctx) => {
      const control = await ctx.get(SessionControl, { session });
      await control.send({ text: "Are you there?", author: { kind: "person", person: tom.person, name: "Tom" }, requestId: "asked" }, ctx);
      while ((await control.answer({ entries: 20 }, ctx)).answers.length === 0) await sleep(20, undefined, { signal: ctx.abortSignal });
    }, within("the answer", context));
    return session;
  };
  await setArchived(server, await held(), pi);
  await removeSession(server, await held());
  await modelsSetting(server, tom, async ({ namerCanBeAsked: can }) => {
    assert.ok(can !== undefined);
    const tells = (wanted: CanAsk) => until(can, (now) => now === wanted, within(`it to tell ${wanted}`, context));
    const provider = await server.host.root(async (ctx) => {
      const { list } = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
      const [row] = (await list?.({}, ctx)) ?? [];
      assert.ok(row !== undefined);
      return row.provider;
    }, context);
    await chooseNamer(server, tom, provider, "scripted");
    await tells("ownOnly");
    await chooseNamer(server, tom, provider, "gone");
    await tells("notOffered");
    await chooseNamer(server, tom, provider, "scripted");
    await tells("ownOnly");
    await writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers: {} }));
    await tells("notOffered");
  });
  assert.deepEqual(server.errors.map(String), []);
});
