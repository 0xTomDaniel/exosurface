// What becomes of a person's requests when the session's worker does not answer whether anything of before a Delete can still go
// on there (home/trash/worker.ts): one of an older build, one that does not serve it, one whose part never becomes ready. On Pi
// Roam's offline test server with the plugin's own code, each worker of a copy with that part cut; only the model is scripted.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { PagePerson, TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { follow, words } from "../demo/report-follower.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { PACKAGE, pluginsWith, startServer } from "./start-server.ts";
import { addStop, ownPlacesOf } from "./stored.ts";
import { clientOf, personAt } from "./support.ts";

type Cut = readonly [file: string, from: string, to: string];
const NO_FREE: Cut = ["asked-again.ts", "        free: async (_asked, ctx) => { await free(ctx, true); return {}; },\n", ""];
/** The contract of before `free`, for the worker alone. */
const OLD_CONTRACT: Cut = ["asked-again.ts", 'from "./contract.ts"', 'from "./older-contract.ts"'];

/** Made before the model is opened: a cut that no longer fits then ends the test with its words, and leaves nothing open that would keep the file from ending. */
async function pluginWith(cuts: readonly Cut[]): Promise<string> {
  const folder = await pluginsWith({});
  const at = (file: string) => join(folder, PACKAGE, file);
  await writeFile(at("older-contract.ts"), (await readFile(at("contract.ts"), "utf8")).replace(/\n {4}free: method[^\n]*/, ""));
  for (const [file, from, to] of cuts) {
    const code = await readFile(at(file), "utf8");
    assert.equal(code.split(from).length, 2, `${file} holds it once: ${from}`);
    await writeFile(at(file), code.replace(from, () => to));
  }
  return folder;
}
async function ask(server: TestServer, who: PagePerson, session: SessionId, cause: string): Promise<void> {
  const { request } = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
  assert.deepEqual(await request({ cause, page: "a page", text: `Do ${cause}.`, ref: null }, context), { ok: true });
}
async function eventually(what: string, is: () => boolean): Promise<void> {
  const end = Date.now() + 20_000;
  while (!is()) {
    assert.ok(Date.now() < end, `not within 20 s: ${what}`);
    await sleep(20);
  }
}
/** What each turn of Exo's was asked, in order. */
const turns = (model: ScriptedModel) => model.requests.map(({ messages }) => /Do (\w+)\./.exec(wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "" }))?.[1]);

for (const [worker, cuts] of [
  ["of an older build, which knows nothing of the question", [OLD_CONTRACT, NO_FREE]],
  ["that does not serve the conversation", [["worker.ts", "\n  serveConversation(host, async (context, anew) => (await held.promise).free(context, anew), found.promise);", ""]]],
  ["whose part never becomes ready", [["worker.ts", "    held.resolve(afterTrash);\n", ""]]],
] as const satisfies readonly (readonly [string, readonly Cut[]])[])
  void it(`rule: with a worker ${worker}, requests on a surface that was never in Trash reach Exo in order, each once`, async () => {
    const folder = await pluginWith(cuts);
    const model = await scriptedModel(() => ({ say: "" }));
    const server = await startServer({ folder });
    try {
      const ann = await personAt(server, "Ann");
      const session = await startSession(server, ann, model);
      await clientOf(server, ann, session);
      for (const cause of ["one", "two"]) await ask(server, ann, session, cause);
      await eventually("both turns", () => model.requests.length >= 2);
      assert.deepEqual(turns(model), ["one", "two"]);
    } finally {
      await server.close(context);
      await model.close();
    }
  });

void it("rule: while the server's own rows do not say whether something is to be stopped, a request starts nothing, and the person reads so in the end", async () => {
  const folder = await pluginWith([
    ["home/trash/store.ts", "      due: ({ session }, ctx) => dueIn(", "      due: ({ session }, ctx) => new Promise((late) => setTimeout(late, 5_000)) ?? dueIn("],
    ["dispatch.ts", "const LONGEST_HELD = 90_000;", "const LONGEST_HELD = 2_000;"],
  ]);
  const model = await scriptedModel(() => ({ say: "" }));
  const server = await startServer({ folder });
  try {
    const ann = await personAt(server, "Ann");
    const session = await startSession(server, ann, model);
    await clientOf(server, ann, session);
    const page = await follow(server, ann, session);
    await ask(server, ann, session, "one");
    await page.hears("it told as not started", (now) => words(now).join() === "failed: notStarted");
    assert.equal(model.requests.length, 0);
  } finally {
    await server.close(context);
    await model.close();
  }
});

void it("rule: while what is of before a Delete is not known to be stopped, a request starts nothing, and the person reads so in the end, also of the one behind it; they can ask again", async () => {
  const folder = await pluginWith([
    OLD_CONTRACT, NO_FREE,
    ["home/trash/worker.ts", "        if (due === null) return;\n", "        return;\n"],
    // Not a minute and a half in a test.
    ["dispatch.ts", "const LONGEST_HELD = 90_000;", "const LONGEST_HELD = 2_000;"],
  ]);
  const model = await scriptedModel(() => ({ say: "" }));
  let server = await startServer({ folder });
  try {
    const ann = await personAt(server, "Ann");
    const session = await startSession(server, ann, model);
    await clientOf(server, ann, session);
    const { dataDir } = server;
    await server.stop(context);
    addStop(dataDir, session);
    server = await startServer({ folder, dataDir });
    await clientOf(server, ann, session);
    const page = await follow(server, ann, session);
    for (const cause of ["one", "two"]) await ask(server, ann, session, cause);
    await page.hears("both told as not started", (now) => now.causes.length === 2 && words(now).every((word) => word === "failed: notStarted"));
    assert.equal(model.requests.length, 0);
    assert.ok(ownPlacesOf(dataDir, session).includes("trash-stops"));
    // With the plugin whole again.
    await server.stop(context);
    server = await startServer({ dataDir });
    await eventually("the old work to be stopped", () => !ownPlacesOf(dataDir, session).includes("trash-stops"));
    await clientOf(server, ann, session);
    await ask(server, ann, session, "three");
    await eventually("its turn", () => model.requests.length > 0);
    assert.deepEqual(turns(model), ["three"]);
  } finally {
    await server.close(context);
    await model.close();
  }
});
