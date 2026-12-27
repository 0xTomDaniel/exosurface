// shared-page#acceptance-keep-fill, in a turn: Exo, asked by a person, gives an empty line its first words with its own tool, and
// is refused where the line has words by then or Keep holds it. Read from what the tools gave the scripted model and from the
// saved surface. Not here: the kept group of several blocks and the mark on the screen.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, uuidv7 } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, personAt, startServer } from "./support.ts";

/** One script Exo runs in its turn, made from what the one before gave back. */
type Step = (gave: string) => string | Promise<string>;
/** The turn under way: what is left of it, and who waits for all its scripts gave back. */
let turn: { readonly steps: Step[]; readonly gave: string[]; readonly done: (gave: string[]) => void; readonly failed: (error: unknown) => void } | undefined;
let model: ScriptedModel;
let server: TestServer;
before(async () => {
  model = await scriptedModel(async ({ messages }) => {
    const last = messages.at(-1);
    if (turn === undefined || last === undefined) return { say: "" };
    if (last.role === "tool") turn.gave.push(wordsOf(last));
    const next = turn.steps.shift();
    try {
      if (next !== undefined) return { run: await next(turn.gave.at(-1) ?? "") };
      turn.done(turn.gave);
    } catch (error) {
      turn.failed(error);
    }
    turn = undefined;
    return { say: "" };
  });
  server = await startServer();
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

const card: BlockBody = { type: "group", text: true, value: { as: "card" } };
const fill = (ref: string, words: string) => ({ ref, old: "", new: words });
/** Exo changes words, and gives back why not when it is refused. */
const changes = (revision: string, ...edits: object[]) =>
  `try { return await tools.${TOOLS}__change({ revision: ${revision}, edits: ${JSON.stringify(edits)} }); } catch (error) { return { refused: String(error.message) }; }`;

/** A person of the test's own on a session's surface with a card that is kept and holds an empty line, `first`. */
async function keptCard(name: string, more: readonly ReturnType<typeof insert>[] = []) {
  const person = await personAt(server, name);
  const session = await startSession(server, await owner(server, context), model);
  const page = await clientOf(server, person, session);
  assert.ok((await page.act(insert("day", card, { "": "Monday" }), insert("first", plain, { "": "" }, "day"), ...more)).ok);
  assert.ok((await page.act({ do: "keep", ref: "day", keep: "words" })).ok);
  /** The person asks Exo, who runs `steps` one after the other: what each gave back. */
  const ask = async (...steps: Step[]) => {
    const { promise, resolve, reject } = Promise.withResolvers<string[]>();
    turn = { steps, gave: [], done: resolve, failed: reject };
    const late = setTimeout(() => { reject(new Error("Exo's turn did not end in 60 s")); }, 60_000);
    const acts = await (await server.client(person, context)).get(SurfaceActs, { session }, context);
    assert.deepEqual(await acts.request({ cause: uuidv7(), page: "a page", text: "Fill in the empty line.", ref: "day" }, context), { ok: true });
    return promise.finally(() => { clearTimeout(late); });
  };
  return { person, session, page, ask };
}

void it("rule: words someone typed in the empty line since Exo read it stay: Exo is refused, and reads them when it reads again", async () => {
  const { page, ask } = await keptCard("Bob");
  let typed: Awaited<ReturnType<typeof page.read>> | undefined;
  const reads = () => `return await tools.${TOOLS}__read({ ref: "day" });`;
  const [read = "", told = "", again = ""] = await ask(
    reads,
    async () => {
      assert.deepEqual(await (await (await page.text("first")).typist()).type("Tram at ten"), { kind: "applied" });
      typed = await page.read();
      return changes("2", fill("first", "Bus at nine"));
    },
    reads,
  );
  assert.match(read, /"revision":\s*2/);
  assert.match(told, /The block first was changed by someone else since\. Nothing was changed\./);
  assert.doesNotMatch(read, /Tram at ten/);
  assert.match(again, /Tram at ten/);
  assert.equal(typed?.blocks[1]?.words[""], "Tram at ten");
  assert.deepEqual(await page.read(), typed, "nothing is changed");
});

void it("rule: an empty line that is kept itself, or stands in a card kept with its value, takes no words of Exo's, nor does another in the same change; Exo is told what it may still do", async () => {
  const { page, ask } = await keptCard("Cleo", [insert("own", plain, { "": "" }, "day"), insert("fees", card, { "": "Fees" }), insert("fee", plain, { "": "" }, "fees")]);
  assert.ok((await page.act({ do: "keep", ref: "own", keep: "words" }, { do: "keep", ref: "fees", keep: "value" })).ok);
  const before = await page.read();
  const [own = "", fee = ""] = await ask(
    () => changes("3", fill("first", "Bus at nine"), fill("own", "Tram at ten")),
    () => changes("3", fill("first", "Bus at nine"), fill("fee", "Two euros")),
  );
  assert.match(own, /The block own is kept: only a person may change its words.*You may still comment on it/);
  assert.match(fee, /The block fees is kept with its value: only a person may change anything in it.*You may still comment on it/);
  assert.deepEqual(await page.read(), before, "nothing is changed");
});

void it("acceptance-keep-fill: Exo finds the empty line of a kept card in what it reads and fills it; a second page and a restart show its words, and the card is still kept", async () => {
  const { person, session, ask } = await keptCard("Ann");
  const [gave = ""] = await ask(() => `const { revision, section } = await tools.${TOOLS}__read({ ref: "day" });
const edits = section.blocks.filter(({ words }) => words[""] === "").map(({ ref }) => ({ ref, old: "", new: "Bus at nine" }));
return await tools.${TOOLS}__change({ revision, edits });`);
  assert.match(gave, /"revision":\s*3/);
  const shown = async (page: string) => (await (await clientOf(server, person, session, context, page)).read()).blocks
    .map(({ ref, words, keep, changedBy }) => [ref, words[""], keep?.what, keep?.by.kind, changedBy.kind]);
  const filled = [["day", "Monday", "words", "person", "person"], ["first", "Bus at nine", undefined, undefined, "exo"]];
  assert.deepEqual(await shown("a second page"), filled);
  server = await server.restart(context);
  assert.deepEqual(await shown("a page after the restart"), filled);
});
