// When a surface gets a version and what is in it, through the surface's server methods on Pi Roam's offline test server.
// What a version holds of each kind of block is the document module's, tested at its own interface (live-version.test.ts).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { checkPageMessages } from "../../bb-plugin-exosurface/src/page-schema.ts";
import { answerOf, poster } from "./comments/people.ts";
import { everyKind, insert, plain } from "./every-kind.ts";
import { inOrder, readBack } from "./read-back.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer, WITH_COMMENTS } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer({ facets: WITH_COMMENTS });
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;
type Client = Awaited<ReturnType<typeof clientOf>>;
async function surfaceOf(...blocks: Parameters<Client["act"]>) {
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(...blocks)).ok);
  const versions = () => [...storedRows(server.dataDir, surface).keys()].filter((key) => key.startsWith("versions ")).length;
  return { surface, mine, exo: await clientOf(server, exoOf(surface), surface), versions };
}
const versionOf = async (client: Client, told: { readonly ok: boolean; readonly version?: string | null }) => {
  assert.ok(told.ok && typeof told.version === "string", JSON.stringify(told));
  const version = await client.version(told.version);
  assert.ok(version !== null);
  return version;
};

void it("acceptance-stored: a person moves a block, then types in another; the version is valid A2UI 1.0 in Exo's catalog and holds nothing of a keep, a comment or a response", async () => {
  const { surface, mine, exo, versions } = await surfaceOf(...everyKind("a"), line("b1", "Pack bags"), line("b2", "Book taxi"));
  assert.ok((await mine.act({ do: "keep", ref: "b1", keep: "words" }, { do: "priority", ref: "b2", priority: "high" })).ok);
  assert.equal(answerOf(await (await poster(server, surface, ann)).add("c1", "b1", "Which bags?")), "saved");
  assert.equal(answerOf(await (await poster(server, surface, exoOf(surface))).reply("c2", "t-c1", "The small ones.")), "saved");
  assert.ok((await exo.act(change("b2", "taxi", "tram"))).ok);
  assert.ok((await mine.act({ do: "move", ref: "b2", parent: null, before: "b1" })).ok);
  await versionOf(mine, await mine.finish("moved"));
  await (await (await mine.text("b1")).typist()).type("First ");
  const { messages, ...row } = await versionOf(mine, await mine.finish("typed"));
  checkPageMessages(messages);
  const now = await mine.read();
  assert.deepEqual([versions(), readBack({ messages }), row.revision], [2, inOrder(now.blocks), now.revision]);
  assert.deepEqual([now.blocks.at(-2)?.ref, now.blocks.at(-1)?.words[""]], ["b2", "First Pack bags"]);
  assert.doesNotMatch(JSON.stringify(messages), /keep|high|Which bags|small ones|"exo"|Ann@|changedBy|t-c1/);
});

void it("rule: people type on while changes are finished; each version is the surface at its revision, no letter more or less, and a finish touches no text", async () => {
  const { surface, mine } = await surfaceOf(line("b1", "."), line("b2", "."));
  const bob = await clientOf(server, await personAt(server, "Bob"), surface, context, "his page");
  const texts = () => [...storedRows(server.dataDir, surface)].filter(([key]) => /^(words-|texts )/.test(key));
  const quiet = texts();
  await versionOf(mine, await mine.finish("quiet"));
  assert.deepEqual(texts(), quiet);

  const last = 60;
  const keys = (count: number) => `${Array.from({ length: count }, (_, n) => `${String(n)} `).join("")}.`;
  let typing = 2;
  const types = async (client: Client, ref: string) => {
    const typist = await (await client.text(ref)).typist();
    for (let n = 0; n < last; n++) assert.deepEqual(await typist.type(`${String(n)} `), { kind: "applied" });
    typing--;
  };
  const versions: Awaited<ReturnType<typeof versionOf>>[] = [];
  const finishes = async () => {
    for (let n = 0; typing > 0; n++) versions.push(await versionOf(mine, await mine.finish(`f${String(n)}`)));
  };
  await Promise.all([types(mine, "b1"), types(bob, "b2"), finishes()]);
  let between = 0;
  for (const { revision, messages } of versions) {
    const { words } = readBack({ messages });
    const [one = "", two = ""] = [words["b1 "], words["b2 "]];
    const typed = [one, two].map((text) => text.split(" ").length - 1);
    // Every batch is one revision, and nothing else was done.
    assert.deepEqual([one, two, revision], [...typed.map(keys), 1 + (typed[0] ?? 0) + (typed[1] ?? 0)]);
    if (revision > 1 && revision < 1 + 2 * last) between++;
  }
  assert.ok(between > 3, `${String(between)} versions while they typed`);
});

void it("acceptance-versions: a sentence typed in several saves and then finished is one version; a round of Exo's that changes two blocks is one; both are complete", async () => {
  const { mine, exo, versions } = await surfaceOf(...everyKind("a"), line("b1", "."), line("b2", "Book taxi"));
  const typist = await (await mine.text("b1")).typist();
  for (const words of ["Pack ", "the ", "blue ", "bags"]) assert.deepEqual(await typist.type(words), { kind: "applied" });
  assert.equal(versions(), 0, "a save makes none");
  const sentence = await versionOf(mine, await mine.finish("sentence"));
  assert.deepEqual([versions(), sentence.revision, readBack(sentence)], [1, 5, inOrder((await mine.read()).blocks)]);
  assert.equal(readBack(sentence).words["b1 "], "Pack the blue bags.");

  assert.ok((await exo.actIn(3, change("b2", "taxi", "tram"))).ok);
  assert.ok((await exo.actIn(3, { do: "value", ref: "a-seats", field: "value", value: 3 })).ok);
  assert.equal(versions(), 1, "a change of Exo's makes none before its round ends");
  const ended = await exo.endRound(3);
  const round = await versionOf(mine, ended);
  assert.deepEqual([versions(), round.revision, round.author.kind, readBack(round)], [2, 7, "exo", inOrder((await mine.read()).blocks)]);
  assert.deepEqual([await exo.endRound(3), versions()], [{ ...ended, repeated: true }, 2], "the same end again");
});

void it("rule: a round that changed nothing gets no version, one that goes on after its end gets one more, and each of two rounds has its own", async () => {
  const { surface, mine, exo, versions } = await surfaceOf(line("b1", "one"), line("b2", "two"));
  assert.deepEqual([await exo.endRound(3), versions()], [{ ok: true, revision: 1, repeated: false, version: null }, 0]);
  assert.equal((await exo.actIn(3, change("b1", "absent", "1"))).ok, false);
  assert.deepEqual([await exo.endRound(3), versions()], [{ ok: true, revision: 1, repeated: false, version: null }, 0], "a refused change is none");

  assert.ok((await exo.actIn(3, change("b1", "one", "1"))).ok);
  assert.ok((await exo.actIn(4, change("b2", "two", "2"))).ok);
  const hers = await versionOf(mine, await mine.finish("done"));
  const [first, other] = [await versionOf(mine, await exo.endRound(3)), await versionOf(mine, await exo.endRound(4))];
  assert.deepEqual([new Set([hers.id, first.id, other.id]).size, versions()], [3, 3], "at one revision, one for each who changed something");
  assert.deepEqual([first.messages, other.messages, first.revision, other.revision], [hers.messages, hers.messages, 3, 3]);

  // Someone typed since, but the round did nothing more.
  await (await (await mine.text("b2")).typist()).type("> ");
  assert.deepEqual([await exo.endRound(3), versions()], [{ ok: true, revision: 3, repeated: true, version: first.id }, 3]);
  server = await server.restart(context);
  const again = await clientOf(server, exoOf(surface), surface);
  assert.ok((await again.actIn(3, change("b1", "1", "one more"))).ok);
  const more = await versionOf(again, await again.endRound(3));
  assert.deepEqual([versions(), readBack(more).words, more.revision], [4, { "b1 ": "one more", "b2 ": "> 2" }, 5]);
  assert.deepEqual(await again.version(first.id), first);
  const byAnn = await (await clientOf(server, ann, surface)).endRound(3);
  assert.equal(byAnn.ok ? "taken" : byAnn.code, "invalid");
});
