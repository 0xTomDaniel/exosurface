// One criterion of Keep against Exo, a worker of the session: what it tried, what it was told, and the surface after each
// try, as saved. A try that is taken, or that changes anything, ends it with an error. In `fill` one is taken first: Exo's
// words for an empty line of a kept group.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "../test/support.ts";

type Edit = Parameters<Awaited<ReturnType<typeof clientOf>>["act"]>[0];
interface Scenario {
  /** What the person adds to the surface before. */
  readonly adds?: readonly Edit[];
  /** What the person keeps first. */
  readonly keeps: readonly Edit[];
  readonly said?: string;
  /** What Exo does then, which is taken. */
  readonly does?: { readonly what: string; readonly edit: Edit };
  /** Refused with `code`, `kept` when it names none. */
  readonly tries: readonly { readonly what: string; readonly edit: Edit; readonly code?: string; readonly told: RegExp }[];
}
const card: BlockBody = { type: "group", text: true, value: { as: "card" } };
const fill = (ref: string, words: string) => ({ do: "text", ref, old: "", new: words }) as const;
const LINE = /The block bags is kept: only a person may change its words, move it or remove it.*You may still comment on it/;
const SCENARIOS: Readonly<Record<string, Scenario>> = {
  refused: {
    keeps: [{ do: "keep", ref: "bags", keep: "words" }],
    tries: [
      { what: "change its words", edit: { do: "text", ref: "bags", old: "Pack", new: "Leave" }, told: LINE },
      { what: "move it", edit: { do: "move", ref: "bags", parent: null, before: null }, told: LINE },
      { what: "remove it", edit: { do: "remove", ref: "bags" }, told: LINE },
    ],
  },
  locked: {
    keeps: [{ do: "keep", ref: "budget", keep: "value" }],
    tries: [{ what: "change the amount", edit: { do: "value", ref: "budget", field: "value", value: 2500 }, told: /The block budget is kept with its value: only a person may change anything in it/ }],
  },
  "exo-lift": {
    keeps: [{ do: "keep", ref: "bags", keep: "words" }],
    tries: [{ what: "lift the keep", edit: { do: "keep", ref: "bags", keep: null }, told: /The block bags is kept: a person kept it/ }],
  },
  fill: {
    adds: [
      insert("day", card, { "": "Monday" }),
      insert("first", plain, { "": "" }, "day"),
      insert("own", plain, { "": "" }, "day"),
      insert("fees", card, { "": "Fees" }),
      insert("fee", plain, { "": "" }, "fees"),
    ],
    keeps: [{ do: "keep", ref: "day", keep: "words" }, { do: "keep", ref: "own", keep: "words" }, { do: "keep", ref: "fees", keep: "value" }],
    said: "Ann kept a group, one empty line in it, and a group with its value",
    does: { what: "fills the empty line of the kept group", edit: fill("first", "Bus at nine") },
    tries: [
      { what: "fill it again, over words", edit: fill("first", "Tram at ten"), code: "changed", told: /The block first was changed by someone else since/ },
      { what: "fill the line kept itself", edit: fill("own", "Tram at ten"), told: /The block own is kept: only a person may change its words/ },
      { what: "fill a line of the group kept with its value", edit: fill("fee", "Tram at ten"), told: /The block fees is kept with its value: only a person may change anything in it/ },
    ],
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
    ...(scenario.adds ?? []),
  )).ok);
  assert.ok((await mine.act(...scenario.keeps)).ok);
  const show = async () => {
    const now = await mine.read();
    say("  the surface", now.blocks.map(({ ref, words, value, keep, parent, changedBy }) => ({ ref, ...(parent === null ? {} : { in: parent }), words: words[""], ...(value["value"] === undefined ? {} : { value: value["value"] }), kept: keep === null ? null : { what: keep.what, by: keep.by.kind === "person" ? keep.by.name : "Exo" }, ...(changedBy.kind === "exo" ? { changedBy: "Exo" } : {}) })));
    return now;
  };
  say(scenario.said ?? "Ann kept one block", "revision 2");
  await show();
  if (scenario.does !== undefined) {
    assert.deepEqual(await exo.act(scenario.does.edit), { ok: true, revision: 3, repeated: false });
    say(`Exo ${scenario.does.what}`, "revision 3");
    const { blocks } = await show();
    const [day, first] = ["day", "first"].map((ref) => blocks.find((block) => block.ref === ref));
    assert.deepEqual([first?.words[""], first?.changedBy.kind, first?.keep, day?.keep?.what], ["Bus at nine", "exo", null, "words"]);
  }
  const kept = await mine.read();
  for (const { what, edit, code = "kept", told } of scenario.tries) {
    const outcome = await exo.act(edit);
    assert.ok(!outcome.ok && outcome.code === code, JSON.stringify(outcome));
    say(`Exo tries to ${what} and is told`, outcome.say);
    assert.match(outcome.say, told);
    assert.deepEqual(await show(), kept, "the surface stays as it was");
  }
  assert.deepEqual([server.errors, server.pageErrors], [[], []]);
  say("ok", `${String(scenario.tries.length)} refused, nothing changed${scenario.does === undefined ? "" : " by them"}`);
} finally {
  await server.close(context);
}
