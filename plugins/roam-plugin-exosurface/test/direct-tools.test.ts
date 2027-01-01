// The tools Exo uses all the time are offered to its model with all they take (#731), each while its switch is on; a call of one
// without a script goes the way of one from a script. A real session worker; only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { z } from "zod";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceToolsKind } from "../contract.ts";
import { TOOLS } from "../demo/estimate.ts";
import type { Answer } from "../demo/scripted-model.ts";
import { ends, exoInSteps, reads } from "./exo-steps.ts";

let exo: Awaited<ReturnType<typeof exoInSteps>>;
before(async () => { exo = await exoInSteps(); });
after(() => exo.close());

const calls = (...all: readonly (readonly [tool: string, args: object])[]): Answer => ({ calls: all.map(([tool, args]) => ({ tool: `${TOOLS}__${tool}`, args })) });
const line = (ref: string, words: string) => ({ ref, type: "text", value: { as: "plain" }, words: { "": words } });
/** What these tests read of the tools in a request, as Pi Roam wrote it. */
const Offered = z.array(z.object({ function: z.object({ name: z.string() }) }));
/** The names of the surface's tools the model was offered in its last request. */
const offered = () => Offered.parse(exo.model.requests.at(-1)?.tools).map((one) => one.function.name).filter((name) => name.startsWith(TOOLS)).map((name) => name.slice(TOOLS.length + 2)).sort();
const USUAL = ["change", "comment", "insert", "remove", "reply"];

void it("Exo's first act needs no look at what the tools take, and what one request began with the next begins with too, over turns", async () => {
  const surface = await exo.surface();
  const from = exo.model.requests.length;
  for (const cause of ["one", "two"]) {
    await surface.act("request", cause);
    const first = await surface.step();
    assert.deepEqual(offered(), USUAL);
    const { revision } = await surface.page.read();
    first.answer(calls(["insert", { revision, blocks: [line(`a-${cause}`, cause), line(`b-${cause}`, cause)] }]));
    const second = await surface.step();
    assert.match(second.words.at(-1) ?? "", /^\{"revision":\d+\}$/);
    second.answer(reads);
    (await surface.step()).answer(ends);
    assert.equal((await surface.ended(cause))[cause], "done");
  }
  assert.deepEqual((await surface.page.read()).blocks.map(({ ref }) => ref).filter((ref) => /^[ab]-/.test(ref)).sort(), ["a-one", "a-two", "b-one", "b-two"]);
  const all = exo.model.requests.slice(from);
  assert.equal(all.length, 6);
  for (const [n, now] of all.slice(1).entries()) {
    const was = all[n];
    assert.equal(JSON.stringify(now.tools), JSON.stringify(was?.tools));
    assert.equal(JSON.stringify(now.messages.slice(0, was?.messages.length)), JSON.stringify(was?.messages));
  }
});

void it("two acts open: a call without a script that names none is refused, and each named one gets its own end", async () => {
  const surface = await exo.surface();
  assert.ok((await surface.page.act({ do: "keep", ref: "museum", keep: "words" })).ok);
  await surface.act("request", "first");
  const one = await surface.step();
  await surface.act("comment", "second");
  one.answer(reads);
  const two = await surface.step();
  const { revision } = await surface.page.read();
  const edits = (ref: string) => [{ ref, old: "one", new: "two" }];
  two.answer(calls(["change", { revision, edits: edits("tram") }], ["change", { revision, answers: "first", edits: edits("museum") }]));
  const refused = await surface.step();
  assert.match(refused.words.at(-2) ?? "", /several acts of this turn are open/);
  assert.match(refused.words.at(-1) ?? "", /The block museum is kept/);
  refused.answer(calls(["change", { revision, answers: "first", edits: edits("tram") }], ["reply", { thread: "t second", text: "Yes" }]));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "done", second: "answered" });
});

void it("once Exo's worker knows that a tool is switched off it offers it no more, and a call of it changes nothing", async () => {
  const surface = await exo.surface();
  const host = await exo.server.client(exo.ann, context);
  const { list } = await host.get(ThingsList, { workspace: PI_WORKSPACE, kind: SurfaceToolsKind.name, from: "" }, context);
  const { rows } = await until(list, (now) => now.rows.some(({ kind }) => kind === SurfaceToolsKind.name), within("the switches", context));
  const thing = rows.find(({ kind }) => kind === SurfaceToolsKind.name)?.thing;
  assert.ok(thing !== undefined);
  const switches = await host.get(SurfaceToolsKind.contract, { workspace: PI_WORKSPACE, thing }, context);
  const turn = async (on: boolean) => { assert.ok(switches.switchTool); await switches.switchTool({ tool: "insert", on }, context); };
  await surface.act("request", "first");
  const first = await surface.step();
  assert.deepEqual(offered(), USUAL);
  const { revision } = await surface.page.read();
  await turn(false);
  try {
    // The switch goes to the worker by a way of its own, as for Pi Roam's own tools: a call that comes before it still goes through.
    let now = first;
    for (let steps = 0; offered().includes("insert"); steps++) {
      assert.ok(steps < 20, "the switch reaches the worker");
      now.answer(reads);
      now = await surface.step();
    }
    assert.deepEqual(offered(), USUAL.filter((tool) => tool !== "insert"));
    now.answer(calls(["insert", { revision, blocks: [line("late", "late")] }]));
    const refused = await surface.step();
    assert.match(refused.words.at(-1) ?? "", /\[error\]/);
    assert.equal((await surface.page.read()).blocks.some(({ ref }) => ref === "late"), false);
    refused.answer(ends);
    await surface.ended("first");
  } finally { await turn(true); }
});
