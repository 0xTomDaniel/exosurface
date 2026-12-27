// The demo behind demo/surface-turns sections: a surface with a Budget and an Itinerary, and one press in Budget. Exo starts
// with all of Budget and the index, reads Itinerary by its ref and finds a date in it.
import assert from "node:assert/strict";
import { BLOCKS, exo, openEstimate, PRESS, TOOLS } from "./estimate.ts";
import { type Script, wordsOf } from "./scripted-model.ts";

const heading = (ref: string, words: string) => ({ ref, type: "text", value: { as: "heading", level: 1 }, words: { "": words } });
const TRIP = [
  heading("budget", "Budget"),
  ...BLOCKS.slice(1),
  heading("days", "Itinerary"),
  { ref: "steps", type: "items", value: { show: "timeline", fields: [{ id: "when", holds: "time" }] }, words: { "": "", names: "", "field:when": "" } },
  { ref: "belem", type: "item", parent: "steps", value: { fields: { when: { time: "14 May" } } }, words: { "": "Belem by tram" } },
];
const LOOKS = `return { section: await tools.${TOOLS}__read({ ref: "days" }), found: await tools.${TOOLS}__search({ words: "14 may" }) };`;

/** Exo draws the trip, and on a press looks up the Itinerary before it writes the total. */
const looking: Script = (request) => {
  const last = request.messages.at(-1);
  const press = request.messages.findLast((message) => message.role === "user" && PRESS.test(wordsOf(message)));
  if (press === undefined) return last?.role === "user" ? { run: `return await tools.${TOOLS}__insert({ revision: 0, blocks: ${JSON.stringify(TRIP)} });` } : exo(request);
  if (last === press) return { run: LOOKS };
  return last?.role === "tool" && wordsOf(last).includes("matches") ? exo({ messages: [press] }) : { say: "" };
};

export async function sections(): Promise<void> {
  const estimate = await openEstimate("light", looking);
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    console.log("presses once, in Budget: Work it out");
    await estimate.total("42");
    await estimate.ended(2);
    const turns = estimate.turns().filter((words) => PRESS.test(words));
    assert.equal(turns.length, 1, "one press is one turn");
    const [request = ""] = turns;
    console.log(`the request Exo received:\n${request}`);
    const start = JSON.parse(/<surface-start>(.*?)<\/surface-start>/s.exec(request)?.[1] ?? "null") as { sections: { path: string[]; blocks: { ref: string }[] }[]; index: { path: string[] }[] };
    assert.deepEqual(start.sections.map(({ path, blocks }) => [path, blocks.map(({ ref }) => ref)]), [[["Budget"], ["budget", ...BLOCKS.slice(1).map(({ ref }) => ref)]]]);
    assert.deepEqual(start.index.map(({ path }) => path), [["Budget"], ["Itinerary"]]);
    assert.doesNotMatch(request, /Belem|14 May/, "nothing of Itinerary's body");
    const looked = (estimate.model.requests.at(-1)?.messages ?? []).filter(({ role }) => role === "tool").map(wordsOf).find((words) => words.includes("matches")) ?? "";
    console.log(`what Exo read of Itinerary by its ref, and what its search for "14 may" found:\n${looked}`);
    assert.match(looked, /Belem by tram/);
    assert.match(looked, /"excerpt":\s*"14 May"/);
    console.log(`the open page shows: Total ${await estimate.shown()}`);
  } finally {
    await estimate.close();
  }
  console.log("ok: Exo started with Budget and the index alone, and looked up Itinerary itself");
}
