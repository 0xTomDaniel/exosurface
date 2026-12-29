// #599, shared-page#acceptance-choice: a pick is one save, of the document and of the act for Exo. Through the surface's own calls
// on Pi Roam's offline test server, read from the saved surface and the requests the scripted model received.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PagePerson, TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { dataIn, startSession, turnsOf } from "../demo/estimate.ts";
import { changesIn } from "../demo/itinerary.ts";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { insert, plain } from "./every-kind.ts";
import { readBack } from "./read-back.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, personAt, startServer, namedAct } from "./support.ts";

const choice = (ref: string, many: boolean, picked: string[], parent?: string) =>
  insert(ref, { type: "input", text: true, value: { holds: "choice", many, picked } }, { "": `The ${ref}` }, parent);
const option = (ref: string, words: string, parent: string) => insert(ref, { type: "option", text: true, value: { sends: `${ref} it is` } }, { "": words }, parent);
const BLOCKS = [
  choice("meal", false, []), option("fish", "Fish", "meal"), option("soup", "Soup", "meal"),
  choice("extras", true, ["bread"]), option("bread", "Bread", "extras"), option("wine", "Wine", "extras"),
  insert("sample", { type: "group", text: true, value: { as: "card", example: true } }, { "": "Like this" }),
  choice("drawn", false, [], "sample"), option("cake", "Cake", "drawn"),
  insert("line", plain, { "": "Pack bags" }),
];

let model: ScriptedModel;
let server: TestServer;
let ann: PagePerson;
let bob: PagePerson;
before(async () => {
  model = await scriptedModel(() => ({ say: "" }));
  server = await startServer();
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  // The first turn starts what every later one finds there: in no test's time.
  const { anns, turns } = await dinner();
  await anns.pick("first", "meal", ["fish"]);
  await turns(1);
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

async function dinner() {
  const session = await startSession(server, ann, model);
  assert.ok((await (await clientOf(server, exoOf(session), session)).act(...BLOCKS)).ok);
  const first = model.requests.length;
  const pageOf = async (who: PagePerson) => {
    const page = `${who.name}'s page`;
    const surface = await clientOf(server, who, session, context, page);
    const acts = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
    const at = async () => (await surface.read()).revision;
    return {
      surface,
      pause: (paused: boolean) => acts.pause({ page, paused }, context),
      look: async (cause: string, ...finished: string[]) => acts.look({ cause, page, at: await at(), finished }, context),
      pick: async (cause: string, ref: string, picked: string[], ...finished: string[]) => acts.pick({ cause, page, ref, picked, at: await at(), finished }, context),
    };
  };
  const anns = await pageOf(ann);
  return {
    session, anns, bobs: await pageOf(bob),
    picked: async (ref: string) => (await anns.surface.read()).blocks.find((block) => block.ref === ref)?.value["picked"],
    /** What each version of the surface holds, the oldest first. */
    versions: async () => {
      const ids = [...storedRows(server.dataDir, session).keys()].flatMap((key) => (key.startsWith("versions ") ? [key.slice("versions ".length)] : []));
      const all = await Promise.all(ids.map((id) => anns.surface.version(id)));
      return all.flatMap((one) => (one === null ? [] : [one])).sort((a, b) => a.revision - b.revision).map(readBack);
    },
    /** What Exo was asked here, once it is `count` turns. */
    turns: async (count: number) => {
      const mine = () => turnsOf({ ...model, requests: model.requests.slice(first) });
      for (const end = Date.now() + 30_000; mine().length < count;) {
        assert.ok(Date.now() < end, `${String(count)} turns, not ${String(mine().length)}`);
        await sleep(20);
      }
      assert.equal(mine().length, count);
      return mine();
    },
  };
}
const pickIn = (words = "") => dataIn(words, "surface-pick");
const FISH = { option: "fish", label: "Fish", sends: "fish it is" };
const SOUP = { option: "soup", label: "Soup", sends: "soup it is" };

void it("a pick is saved and told in one turn, by its words, with what was picked before; sent again it is the same pick, and no look tells it", async () => {
  const { anns, picked, turns } = await dinner();
  const one = await anns.pick("one", "meal", ["fish"]);
  assert.ok(one.ok, JSON.stringify(one));
  assert.deepEqual(await anns.pick("one", "meal", ["fish"]), one);
  // Exo is shown the surface as it stands at its request, so that request comes before the next pick.
  await turns(1);
  assert.ok((await anns.pick("two", "meal", ["soup"])).ok);
  assert.deepEqual(await picked("meal"), ["soup"]);
  assert.deepEqual(await anns.look("afterwards", "meal"), { ok: true });
  // Acts reach Exo in order: whatever the look asked for would come before this one.
  assert.ok((await anns.pick("last", "extras", ["bread", "wine"])).ok);
  const [fish = "", soup = "", extras = ""] = await turns(3);
  assert.match(fish, new RegExp(`<sender kind="person" person="${ann.person}"`));
  assert.ok(fish.includes("▸ The meal: Fish\n"), fish);
  assert.deepEqual(pickIn(fish), { choice: "meal", label: "The meal", picked: [FISH], before: [] });
  assert.ok(soup.includes("▸ The meal: Soup · before: Fish\n"), soup);
  assert.deepEqual(pickIn(soup), { choice: "meal", label: "The meal", picked: [SOUP], before: [FISH] });
  assert.deepEqual(namedAct(soup), { act: "two", kind: "choice", ref: "meal" });
  assert.ok(extras.includes("▸ The extras: Bread, Wine · before: Bread\n"), extras);
  // The surface Exo is shown has the pick, at the revision it is saved in.
  const start = dataIn(fish, "surface") as { readonly revision: number; readonly sections: readonly { readonly blocks: readonly { readonly ref: string; readonly value: unknown }[] }[] };
  assert.equal(start.revision, one.revision);
  assert.deepEqual(start.sections.flatMap(({ blocks }) => blocks).find(({ ref }) => ref === "meal")?.value, { holds: "choice", many: false, picked: ["fish"] });
});

void it("shared-page#pages-version: each pick is one version, with that pick in it and what was finished before it in one of its own; sent again it is no second one", async () => {
  const { anns, turns, versions } = await dinner();
  const mealIn = ({ blocks }: Awaited<ReturnType<typeof versions>>[number]) => (blocks.find(({ ref }) => ref === "meal")?.value as { picked?: unknown } | undefined)?.picked;
  assert.ok((await anns.pick("one", "meal", ["fish"])).ok);
  assert.ok((await anns.pick("two", "meal", ["soup"])).ok);
  assert.ok((await anns.pick("two", "meal", ["soup"])).ok);
  assert.deepEqual((await versions()).map(mealIn), [["fish"], ["soup"]]);
  assert.ok((await anns.surface.act({ do: "text", ref: "line", old: "bags", new: "light" })).ok);
  assert.ok((await anns.pick("three", "meal", ["fish"], "line")).ok);
  assert.deepEqual((await versions()).map((one) => [mealIn(one), one.words["line "]]), [
    [["fish"], "Pack bags"], [["soup"], "Pack bags"], [["soup"], "Pack light"], [["fish"], "Pack light"],
  ]);
  await turns(3);
});

void it("a pick goes while Exo is paused; what was finished before it goes along in its one turn", async () => {
  const { anns, bobs, turns } = await dinner();
  assert.deepEqual(await bobs.pause(true), { ok: true });
  assert.ok((await anns.pick("paused", "meal", ["fish"])).ok);
  assert.ok((await anns.surface.act({ do: "text", ref: "line", old: "bags", new: "light" })).ok);
  assert.ok((await anns.pick("both", "meal", ["soup"], "line")).ok);
  const [paused, both = ""] = await turns(2);
  assert.deepEqual([pickIn(paused), pickIn(both)], [
    { choice: "meal", label: "The meal", picked: [FISH], before: [] },
    { choice: "meal", label: "The meal", picked: [SOUP], before: [FISH] },
  ]);
  assert.deepEqual(changesIn(both).map(({ ref }) => ref), ["line"]);
});

void it("two people's picks at once are two turns, each with what stood before it", async () => {
  const { anns, bobs, picked, turns } = await dinner();
  const both = await Promise.all([anns.pick("ann's", "meal", ["fish"]), bobs.pick("bob's", "meal", ["soup"])]);
  assert.ok(both.every(({ ok }) => ok), JSON.stringify(both));
  const [first, second] = (await turns(2)).map(pickIn) as { readonly picked: unknown; readonly before: unknown }[];
  assert.deepEqual([first?.before, second?.before], [[], first?.picked]);
  assert.deepEqual(await picked("meal"), [(second?.picked as [typeof FISH])[0].option]);
});

void it("nothing is saved or told of a pick in an example, of an option that is gone, or of what is picked already", async () => {
  const { anns, bobs, picked, turns } = await dinner();
  assert.ok((await bobs.surface.act({ do: "remove", ref: "soup" })).ok);
  const { revision } = await anns.surface.read();
  for (const [ref, option] of [["drawn", "cake"], ["meal", "soup"], ["extras", "bread"], ["line", "fish"]] as const) {
    const told = await anns.pick(`${ref} ${option}`, ref, [option]);
    assert.ok(!told.ok && !told.again && told.say.endsWith("Nothing was sent."), JSON.stringify(told));
  }
  assert.deepEqual([(await anns.surface.read()).revision, await picked("drawn")], [revision, []]);
  assert.ok((await anns.pick("then", "meal", ["fish"])).ok);
  assert.deepEqual(pickIn((await turns(1))[0]), { choice: "meal", label: "The meal", picked: [FISH], before: [] });
});

void it("a pick brings along what was taken back of Exo's before it, once", async () => {
  const { session, anns, turns } = await dinner();
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.operate("rewords", { do: "text", ref: "line", old: "bags", new: "light" })).ok);
  assert.ok((await anns.surface.act({ do: "undo", operation: "rewords" })).ok);
  assert.ok((await anns.pick("one", "meal", ["fish"])).ok);
  assert.ok((await anns.pick("two", "meal", ["soup"])).ok);
  const [one = "", two = ""] = await turns(2);
  assert.deepEqual([one, two].map((words) => changesIn(words).map(({ ref, how, before, now }) => [ref, how, before?.words[""], now.words[""]])), [[["line", "taken back", "Pack light", "Pack bags"]], []]);
});
