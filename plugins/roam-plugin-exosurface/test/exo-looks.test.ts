// roam-page-turns#acceptance-turn-context: what Exo looks up beside the section its turn starts with: one other section by its
// ref, and words anywhere. Asked for by the scripted model through Exo's own tools, and read from what they gave it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, startServer } from "./support.ts";

const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;
const TRIP = [
  insert("hello", plain, { "": "Lisbon in May" }),
  insert("budget", heading, { "": "Budget" }),
  insert("check", { type: "button", text: true, value: { action: "check", sends: [], look: "default" } }, { "": "Check the costs" }),
  insert("days", heading, { "": "Itinerary" }),
  insert("more", { type: "group", text: true, value: { as: "toggle", open: false } }, { "": "Day trips" }),
  insert("steps", { type: "items", text: true, value: { show: "timeline", fields: [{ id: "when", holds: "time" }] } }, { "": "", names: "", "field:when": "" }, "more"),
  insert("belem", { type: "item", text: true, value: { fields: { when: { time: "14 May" } } } }, { "": "Belem by tram" }, "steps"),
];
const LOOKS = `const own = "${TOOLS}__";
const names = Object.keys(tools).filter((name) => name.startsWith(own)).map((name) => name.slice(own.length));
const failed = async (use) => { try { return await use(); } catch (error) { return String(error.message); } };
return { looked: JSON.stringify({
  names,
  start: await tools.${TOOLS}__read({}),
  days: await tools.${TOOLS}__read({ ref: "days" }),
  found: await tools.${TOOLS}__search({ words: "14 may" }),
  gone: await failed(() => tools.${TOOLS}__read({ ref: "nowhere" })),
  blank: await failed(() => tools.${TOOLS}__search({ words: " " })),
}) };`;

interface Block { readonly ref: string; readonly words: Readonly<Record<string, string>> }
interface Read { readonly revision: number; readonly section: { readonly ref: string | null; readonly path: readonly string[]; readonly blocks: readonly Block[] }; readonly index?: readonly { readonly ref: string | null }[] }
interface Looked { readonly names: readonly string[]; readonly start: Read; readonly days: Read; readonly found: object; readonly gone: string; readonly blank: string }

/** What a script gave back as `looked`, however Pi Roam wraps its answer. */
function lookedIn(words: string): Looked {
  const text = /"looked":\s*("(?:[^"\\]|\\.)*")/.exec(words)?.[1];
  assert.ok(text !== undefined, words);
  return JSON.parse(JSON.parse(text) as string) as Looked;
}

void it("Exo reads Itinerary by its ref and finds a date folded away in it, and no tool gives it the whole surface", async () => {
  let answer = "";
  const model = await scriptedModel(({ messages }) => {
    const last = messages.at(-1);
    if (last?.role === "user") return { run: LOOKS };
    answer = last === undefined ? "" : wordsOf(last);
    return { say: "" };
  });
  try {
    const server = await startServer();
    try {
      const tom = await owner(server, context);
      const session = await startSession(server, tom, model);
      assert.ok((await (await clientOf(server, exoOf(session), session)).act(...TRIP)).ok);
      await clientOf(server, tom, session);
      const acts = await (await server.client(tom, context)).get(SurfaceActs, { session }, context);
      assert.deepEqual(await acts.press({ cause: "a press", ref: "check", page: "a page" }, context), { ok: true });
      for (const end = Date.now() + 30_000; answer === "";) {
        if (Date.now() > end) throw new Error("no answer to Exo's looks in 30 s");
        await sleep(20);
      }

      const { names, start, days, found, gone, blank } = lookedIn(answer);
      for (const name of ["read", "search", "insert", "change", "reply"]) assert.ok(names.includes(name), `${name} among ${names.join(", ")}`);
      const refs = ({ section }: Read) => section.blocks.map(({ ref }) => ref);
      assert.deepEqual([start.revision, refs(start), start.index?.map(({ ref }) => ref)], [1, ["hello"], [null, "budget", "days"]]);
      assert.deepEqual([days.revision, days.section.ref, days.section.path, refs(days), days.index], [1, "days", ["Itinerary"], ["days", "more", "steps", "belem"], undefined]);
      assert.deepEqual(days.section.blocks[3], { ref: "belem", type: "item", value: { fields: { when: { time: "14 May" } } }, parent: "steps", words: { "": "Belem by tram" } });
      assert.deepEqual(found, { revision: 1, matches: [{ ref: "belem", section: "days", path: ["Itinerary"], excerpt: "14 May" }] });
      assert.match(gone, /The block nowhere is not on this surface\./);
      assert.match(blank, /Say which words to look for\./);
      assert.deepEqual(server.errors, []);
    } finally {
      await server.close(context);
    }
  } finally {
    await model.close();
  }
});
