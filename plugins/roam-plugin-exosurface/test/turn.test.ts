// A line that becomes another kind and stays the same line, through the surface's server methods on Pi Roam's offline test
// server: the same shared text, others typing, a restart. Every pair of kinds is the document module's (live-keep.test.ts);
// a server killed in that save is in crash.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { callout, insert, plain } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
});
after(() => server.close(context));

type Client = Awaited<ReturnType<typeof clientOf>>;
type Edits = Parameters<Client["act"]>;
const check = { type: "input", text: true, value: { holds: "check", value: false } } as const;
const time = { type: "input", text: true, value: { holds: "time", value: "14:00" } } as const;
const divider = { type: "group", text: false, value: { as: "divider" } } as const;
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;
async function surfaceWith(...edits: Edits) {
  const surface = await newSurface(server, ann);
  const [mine, his, exo] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface), await clientOf(server, exoOf(surface), surface)];
  assert.ok((await mine.act(...edits)).ok);
  await until(exo.live, ({ revision }) => revision === 1, within("the revision Exo has seen", context));
  return { surface, mine, his, exo };
}
/** The first line: what it is, and its words, which are what its texts say. */
const first = async (client: Client) => {
  const [block] = (await client.read()).blocks;
  assert.ok(block);
  const { ref, type, value, slots, words, author, keep, priority } = block;
  for (const slot of slots) assert.equal(await (await client.text(ref, slot)).words(), words[slot]);
  return { ref, type, value, words, author: author.kind === "person" ? author.name : "Exo", keep: keep?.what, priority };
};
const taken = async (client: Client, id: string, ...edits: Edits) => {
  const { revision } = await client.read();
  assert.deepEqual(await client.operate(id, ...edits), { ok: true, revision: revision + 1, repeated: false });
};

void it("rule: two people type in a line while a third turns it into a checkbox: every letter is there once, for both, and they type on", async () => {
  const { surface, mine, his } = await surfaceWith(insert("b1", plain, { "": "milk" }));
  const third = await clientOf(server, await personAt(server, "Cem"), surface);
  const typists = [await (await mine.text("b1")).typist(), await (await his.text("b1")).typist()] as const;
  const letters = ["a".repeat(30), "b".repeat(30)] as const;
  const typing = Promise.all(typists.map(async (typist, n) => { for (const letter of letters[n] ?? "") assert.deepEqual(await typist.type(letter), { kind: "applied" }); }));
  assert.ok((await third.act({ do: "turn", ref: "b1", block: check })).ok);
  await typing;
  const { type, words } = await first(mine);
  assert.deepEqual([type, Array.from(words[""] ?? "").sort().join("")], ["input", Array.from(`${letters.join("")}milk`).sort().join("")]);
  assert.deepEqual([await (await mine.text("b1")).words(), await (await his.text("b1")).words()], [words[""], words[""]]);
  assert.equal((await mine.read()).revision, 1 + 60 + 1);
});

void it("rule: 14:00 Lunch turns into a time with the words Lunch in one operation; its ref, maker, Keep and priority stay, also after a restart, and undo gives it back", async () => {
  const { surface, mine, his } = await surfaceWith(insert("b1", plain, { "": "14:00 Lunch" }), { do: "keep", ref: "b1", keep: "words" }, { do: "priority", ref: "b1", priority: "high" });
  const was = await first(mine);
  await taken(his, "timed", change("b1", "14:00 ", ""), { do: "turn", ref: "b1", block: time });
  const turned = await first(mine);
  assert.deepEqual(turned, { ...was, type: "input", value: time.value, words: { "": "Lunch" } });
  server = await server.restart(context);
  const [again, bobs] = [await clientOf(server, ann, surface), await clientOf(server, bob, surface)];
  assert.deepEqual(await first(again), turned);
  await (await (await again.text("b1")).typist()).type("Late ");
  const refused = await bobs.act({ do: "undo", operation: "timed" });
  assert.equal(refused.ok ? "taken" : refused.code, "changed");
  await taken(again, "own", change("b1", "Late ", ""));
  await taken(bobs, "undone", { do: "undo", operation: "timed" });
  assert.deepEqual(await first(again), was);
});

void it("rule: a callout with a title turns into a checkbox; undo brings back the title, redo takes it again, and words typed in the line meanwhile stay", async () => {
  const { surface, mine, his } = await surfaceWith(insert("b1", callout, { "": "Bring cash", title: "Mind" }));
  await taken(mine, "turned", { do: "turn", ref: "b1", block: check });
  await (await (await his.text("b1")).typist()).type("Please: ");
  await taken(mine, "undone", { do: "undo", operation: "turned" });
  assert.deepEqual((await first(his)).words, { "": "Please: Bring cash", title: "Mind" });
  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  await taken(again, "redone", { do: "undo", operation: "undone" });
  const { type, words } = await first(again);
  assert.deepEqual([type, words], ["input", { "": "Please: Bring cash" }]);
  await taken(again, "titled", { do: "turn", ref: "b1", block: callout, words: { title: "New" } });
  assert.deepEqual((await first(again)).words, { "": "Please: Bring cash", title: "New" });
});

void it("rule: a refused turn names the line and saves nothing: over someone's words, over Keep, for a kind that cannot be or cannot hold what is there", async () => {
  const { surface, mine, his, exo } = await surfaceWith(insert("b1", plain, { "": "" }), insert("b2", { type: "text", text: true, value: { as: "bullet" } }, { "": "Pack" }), insert("c", plain, { "": "Socks" }, "b2"), insert("k", plain, { "": "kept" }), { do: "keep", ref: "k", keep: "words" });
  await (await (await his.text("b1")).typist()).type("wait");
  const refused = async (who: Client, code: string, says: RegExp, id: SessionId, ...edits: Edits) => {
    const rows = storedRows(server.dataDir, id);
    const outcome = await who.act(...edits);
    assert.ok(!outcome.ok);
    assert.equal(outcome.code, code, outcome.say);
    assert.match(outcome.say, says);
    assert.deepEqual(storedRows(server.dataDir, id), rows);
  };
  await refused(mine, "changed", /The block b1 /, surface, { do: "turn", ref: "b1", block: divider });
  await refused(mine, "place", /The block c /, surface, { do: "turn", ref: "b2", block: check });
  await refused(mine, "invalid", /The block b2 /, surface, { do: "turn", ref: "b2", block: { type: "group", text: true, value: { as: "card" } } });
  await refused(exo, "kept", /The block k is kept/, surface, { do: "turn", ref: "k", block: check });
  await taken(his, "own", change("b1", "wait", ""));
  await taken(mine, "ruled", { do: "turn", ref: "b1", block: divider });
  assert.deepEqual(await first(mine), { ref: "b1", type: "group", value: { as: "divider" }, words: {}, author: "Ann", keep: undefined, priority: null });
});
