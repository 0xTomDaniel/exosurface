// shared-page T7: what Exo is at when it is paused goes on to its end. A real session worker's turns on Pi Roam's offline test
// server; only the model is scripted. The pause itself, for everybody on the surface, is pause.test.ts's.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { clientOf, personAt, startServer } from "./support.ts";

let server: TestServer;
let model: ScriptedModel;
let script: Script = () => ({ say: "" });
before(async () => {
  model = await scriptedModel((request) => script(request));
  server = await startServer();
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

void it("rule: paused in the middle of a turn, Exo goes on to its end, then answers the request that waited behind it", async () => {
  const gus = await personAt(server, "Gus");
  const session = await startSession(server, gus, model);
  const [atSecondStep, paused] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  // Each request asks for a word; Exo writes apples on three lines, each in a step of its own, and pears on one.
  script = async ({ messages }) => {
    const asked = messages.findLastIndex(({ role }) => role === "user");
    const word = /Write (\w+)/.exec(wordsOf(messages[asked] ?? { role: "none" }))?.[1] ?? "nothing";
    const step = messages.slice(asked).filter(({ role }) => role === "tool").length + 1;
    if (word === "apples" && step === 2) {
      atSecondStep.resolve(undefined);
      await paused.promise;
    }
    if (step > (word === "apples" ? 3 : 1)) return { say: "" };
    const line = { ref: `${word}-${String(step)}`, type: "text", value: { as: "plain" }, words: { "": word } };
    return { run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [${JSON.stringify(line)}] });` };
  };
  const surface = await clientOf(server, gus, session);
  const host = await server.client(gus, context);
  const acts = await host.get(SurfaceActs, { session }, context);
  const { exo } = await host.get(SurfaceReport, { session }, context);
  const ask = async (cause: string, text: string) => {
    assert.deepEqual(await acts.request({ cause, page: "a page", text, ref: null, at: (await surface.read()).revision, finished: [] }, context), { ok: true });
  };
  const written = async () => (await surface.read()).blocks.map(({ ref }) => ref).filter((ref) => /-\d$/.test(ref));

  await ask("first", "Write apples");
  await atSecondStep.promise;
  await ask("second", "Write pears");
  assert.deepEqual(await acts.pause({ page: "a page", paused: true }, context), { ok: true });
  assert.deepEqual(await written(), ["apples-1"], "paused with two steps to come");
  paused.resolve(undefined);
  const last = await until(exo, ({ working, causes }) => !working && causes.some(({ cause, ended }) => cause === "second" && ended !== undefined), within("the end of both turns", context));
  assert.deepEqual(await written(), ["apples-1", "apples-2", "apples-3", "pears-1"]);
  assert.deepEqual([last.paused, last.causes.map(({ cause, state }) => [cause, state])], [true, [["second", "done"]]]);
});
