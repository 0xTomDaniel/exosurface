// One criterion of Keep against Exo, a worker of the session: what it tried, what it was told, and the surface after each
// try, as saved. A try that is taken, or that changes anything, ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "../test/support.ts";

type Edit = Parameters<Awaited<ReturnType<typeof clientOf>>["act"]>[0];
interface Scenario {
  /** What the person keeps first. */
  readonly keeps: Edit;
  readonly tries: readonly { readonly what: string; readonly edit: Edit; readonly told: RegExp }[];
}
const LINE = /The block bags is kept: only a person may change its words, move it or remove it.*You may still comment on it/;
const SCENARIOS: Readonly<Record<string, Scenario>> = {
  refused: {
    keeps: { do: "keep", ref: "bags", keep: "words" },
    tries: [
      { what: "change its words", edit: { do: "text", ref: "bags", old: "Pack", new: "Leave" }, told: LINE },
      { what: "move it", edit: { do: "move", ref: "bags", parent: null, before: null }, told: LINE },
      { what: "remove it", edit: { do: "remove", ref: "bags" }, told: LINE },
    ],
  },
  locked: {
    keeps: { do: "keep", ref: "budget", keep: "value" },
    tries: [{ what: "change the amount", edit: { do: "value", ref: "budget", field: "value", value: 2500 }, told: /The block budget is kept with its value: only a person may change anything in it/ }],
  },
  "exo-lift": {
    keeps: { do: "keep", ref: "bags", keep: "words" },
    tries: [{ what: "lift the keep", edit: { do: "keep", ref: "bags", keep: null }, told: /The block bags is kept: a person kept it/ }],
  },
};

const [name = ""] = process.argv.slice(2);
const scenario = Object.hasOwn(SCENARIOS, name) ? SCENARIOS[name] : undefined;
if (scenario === undefined) {
  console.error(`usage: demo/keep <${Object.keys(SCENARIOS).join("|")}>`);
  process.exit(2);
}
const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };

const server = await startServer();
try {
  const ann = await personAt(server, "Ann");
  const surface = await newSurface(server, ann);
  const [mine, exo] = [await clientOf(server, ann, surface), await clientOf(server, exoOf(surface), surface)];
  assert.ok((await mine.act(
    insert("bags", plain, { "": "Pack bags" }),
    insert("budget", { type: "input", text: true, value: { holds: "number", value: 2000, unit: "$" } }, { "": "Budget" }),
  )).ok);
  assert.ok((await mine.act(scenario.keeps)).ok);
  const kept = await mine.read();
  const show = async () => {
    const now = await mine.read();
    say("  the surface", now.blocks.map(({ ref, words, value, keep }) => ({ ref, words: words[""], ...(value["value"] === undefined ? {} : { value: value["value"] }), kept: keep === null ? null : { what: keep.what, by: keep.by.kind === "person" ? keep.by.name : "Exo" } })));
    return now;
  };
  say("Ann kept one block", "revision 2");
  await show();
  for (const { what, edit, told } of scenario.tries) {
    const outcome = await exo.act(edit);
    assert.ok(!outcome.ok && outcome.code === "kept", JSON.stringify(outcome));
    say(`Exo tries to ${what} and is told`, outcome.say);
    assert.match(outcome.say, told);
    assert.deepEqual(await show(), kept, "the surface stays as it was");
  }
  assert.deepEqual([server.errors, server.pageErrors], [[], []]);
  say("ok", `${String(scenario.tries.length)} refused, nothing changed`);
} finally {
  await server.close(context);
}
