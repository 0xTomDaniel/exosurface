// roam-page-turns#acceptance-finished-change: Exo is paused on a surface for everybody on it, through the surface's own calls
// on Pi Roam's offline test server. That a look starts nothing meanwhile is tested with the look. What Exo is at when it is
// paused: a real session worker's turns, only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, PluginError, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfaceReport } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { clientOf, exoOf, newSurface, opened, personAt, startServer } from "./support.ts";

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

const elsewhere = (error: unknown) => error instanceof PluginError && error.code === "elsewhere";

/** The surface as an open page of `who` holds it. */
async function pageOf(who: PiRoamPrincipal, session: SessionId, page = "a page") {
  const host = await server.client(who, context);
  if (who.kind === "person") await opened(host, session, page);
  const held = await host.get(SurfaceActs, { session }, context);
  const { exo } = await host.get(SurfaceReport, { session }, context);
  return {
    pause: (paused: boolean) => held.pause({ paused, page }, context),
    shows: (paused: boolean) => until(exo, (now) => now.paused === paused, within(paused ? "the pause" : "no pause", context)),
  };
}

void it("one pause holds for everybody on the surface, live and after a restart, until anyone who may edit resumes", async () => {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const [session, other] = [await newSurface(server, ann), await newSurface(server, ann)];
  const [anns, bobs, elsewhere] = [await pageOf(ann, session), await pageOf(bob, session), await pageOf(ann, other)];
  await Promise.all([anns, bobs, elsewhere].map((page) => page.shows(false)));

  assert.deepEqual(await anns.pause(true), { ok: true });
  await Promise.all([anns.shows(true), bobs.shows(true)]);
  assert.deepEqual(await bobs.pause(true), { ok: true }, "asked for twice is one pause");
  server = await server.restart(context);
  const [again, still] = [await pageOf(ann, session), await pageOf(ann, other)];
  await Promise.all([again.shows(true), still.shows(false)]);

  assert.deepEqual(await (await pageOf(bob, session)).pause(false), { ok: true });
  await again.shows(false);
});

void it("Exo itself neither pauses nor resumes", async () => {
  const session = await newSurface(server, await personAt(server, "Cat"));
  const exo = await pageOf(exoOf(session), session);
  await assert.rejects(exo.pause(true), /only a person pauses/);
  await exo.shows(false);
});

void it("an older page of the browser neither pauses nor resumes, and still sees which it is", async () => {
  const dan = await personAt(server, "Dan");
  const session = await newSurface(server, dan);
  const older = await pageOf(dan, session, "older");
  const newer = await pageOf(dan, session, "newer");
  await assert.rejects(older.pause(true), elsewhere);
  assert.deepEqual(await newer.pause(true), { ok: true });
  await older.shows(true);
  await assert.rejects(older.pause(false), elsewhere);
  await newer.shows(true);
});

void it("a page knows from the first thing it hears that Exo is paused: opened first, opened anew and after a restart", async () => {
  const [eve, fay] = [await personAt(server, "Eve"), await personAt(server, "Fay")];
  const session = await newSurface(server, eve);
  /** What the page of `who` hears first, with no wait for more. */
  const first = async (who: PiRoamPrincipal) => {
    const held = await (await server.client(who, context)).get(SurfaceReport, { session }, context);
    const { paused } = held.exo.value;
    held.release();
    return paused;
  };
  assert.equal(await first(eve), false);
  assert.deepEqual(await (await pageOf(eve, session)).pause(true), { ok: true });
  assert.equal(await first(fay), true, "opened for the first time");
  assert.equal(await first(eve), true, "loaded anew");
  server = await server.restart(context);
  assert.equal(await first(eve), true, "after a restart");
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
