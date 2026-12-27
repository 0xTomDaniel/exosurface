// Exo's reads by section, printed as it gets them, one line each, and checked. Any step that is not as it should be ends
// it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { insert, plain, table } from "../test/every-kind.ts";
import { looksOf, noRole, there } from "../test/looks.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_CALLER } from "../test/support.ts";

const say = (step: string, what: unknown) => { process.stdout.write(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}\n`); };
const heading = (level: 1 | 2) => ({ type: "text", text: true, value: { as: "heading", level } }) as const;

const server = await startServer({ facets: WITH_CALLER });
try {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(
    insert("budget", heading(1), { "": "Budget" }),
    ...table("costs"),
    insert("limit", plain, { "": "No more than 2,000" }),
    insert("later", heading(2), { "": "Maybe later" }),
    insert("fado", plain, { "": "A fado evening" }),
    insert("days", heading(1), { "": "Itinerary" }),
    insert("steps", { type: "items", text: true, value: { show: "timeline", fields: [{ id: "when", holds: "time" }] } }, { "": "", names: "", "field:when": "" }),
    insert("belem", { type: "item", text: true, value: { fields: { when: { time: "14 May" } } } }, { "": "Belem by tram" }, "steps"),
  )).ok);
  assert.ok((await mine.act({ do: "keep", ref: "limit", keep: "words" })).ok);
  await (await (await mine.text("fado")).typist()).type("Perhaps: ");

  const exo = await looksOf(server, exoOf(surface), surface);
  const { section, index } = there(await exo.context("costs-1"));
  assert.ok(section);
  say("Exo starts from the cost of the flights; its section", section.path.join(" > "));
  for (const { ref, words, value } of section.blocks) say(`  ${ref}`, { words, value });
  say("  kept there", section.keep);
  say("every section", index);
  assert.ok(section.blocks.some(({ words }) => words[""] === "Perhaps: A fado evening"), "words just typed are in it");
  assert.doesNotMatch(JSON.stringify([section, index]), /Belem|14 May/);

  const days = there(await exo.section("days")).section;
  say("Exo reads Itinerary by its ref", days.blocks.map(({ words, value }) => [words[""], value]));
  assert.deepEqual(days.blocks.map(({ ref }) => ref), ["days", "steps", "belem"]);
  const { matches } = there(await exo.search("14 may"));
  say("Exo looks for 14 may", matches);
  assert.deepEqual(matches, [{ ref: "belem", section: "days", path: ["Itinerary"], excerpt: "14 May" }]);

  const his = await looksOf(server, bob, surface);
  say("Bob may read; matches for flights", there(await his.search("flights")).matches.length);
  await noRole(server, bob, his);
  const told = [await his.context("costs-1"), await his.section("days"), await his.search("flights")];
  say("Bob's access is taken away; each of the three tells him", told);
  assert.ok(told.every((one) => !one.ok && Object.keys(one).sort().join() === "ok,reason"));
  assert.deepEqual([server.errors, server.pageErrors], [[], []]);
  say("ok", "Exo got Budget whole and every section's name, then Itinerary by its ref; without access nothing");
} finally {
  await server.close(context);
}
