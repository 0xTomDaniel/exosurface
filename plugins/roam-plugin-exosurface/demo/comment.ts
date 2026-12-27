// The demo's `comment`: two comments and a request on the estimate, sent as the editor's boxes will send them, from a page of
// their own while the surface is open in the browser. Exo replies in each thread and puts its answer to the request on the surface.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfacePlace } from "../contract.ts";
import { StoreObject } from "../surface-store.ts";
import { actIn, dataIn, exo, openEstimate, TOOLS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type Script, wordsOf } from "./scripted-model.ts";

const ADVICE = "Ask for a discount on ten.";
/** Exo answers what it was just sent: each comment in its thread, a request with a block. The rest is the estimate's own script. */
const answering: Script = (request) => {
  const { messages } = request;
  const sent = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1);
  const acts = sent.flatMap((message) => (dataIn(wordsOf(message), "surface-act") as { kind: string; thread?: string } | null) ?? []);
  if (acts.length === 0) return exo(request);
  return { run: acts.map(({ kind, thread }) => kind === "comment"
    ? `await tools.${TOOLS}__reply({ thread: "${String(thread)}", text: "Exo's answer about ${String(thread)}" });`
    : `const { revision } = await tools.${TOOLS}__read({});
await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "advice", type: "text", value: { as: "plain" }, words: { "": "${ADVICE}" } }] });`).join("\n") };
};

export async function comment(): Promise<void> {
  const estimate = await openEstimate("light", answering);
  try {
    const { page: { server, as, browser }, session } = estimate;
    const client = await server.client(as, context);
    const page = "the boxes' page";
    const place = await client.get(SurfacePlace, { session, browser: "the boxes' browser", page }, context);
    await limited("the boxes' page to have the surface", () => until(place.open, (open) => open === true, within("the claim", context)), estimate.page);
    const acts = await client.get(SurfaceActs, { session }, context);
    const answer = estimate.model.hold();
    for (const [block, thread, text] of [["price", "the price", "Is this with tax?"], ["quantity", "the quantity", "Would ten be cheaper?"]] as const) {
      const sent = await acts.comment({ cause: uuidv7(), page, message: uuidv7(), text, on: { block, thread } }, context);
      console.log(`comments on ${block}: ${text}`);
      assert.deepEqual(sent, { ok: true });
    }
    answer();
    const threads = () => server.host.root(async (ctx) => {
      const { items } = await (await ctx.get(StoreObject, {})).threadMessages.of.page({ session }, 20, ctx);
      return Map.groupBy(items.map(({ thread, author, text }) => ({ thread, said: `${author.kind === "person" ? author.name : "Exo"}: ${text}` })), ({ thread }) => thread);
    }, context);
    await limited("a reply in each thread", async () => {
      while ([...(await threads()).values()].filter((said) => said.length === 2).length < 2) await new Promise((done) => setTimeout(done, 50));
    }, estimate.page);
    const text = "How could this get cheaper?";
    assert.deepEqual(await acts.request({ cause: uuidv7(), page, text, ref: null }, context), { ok: true });
    console.log(`requests, about the whole surface: ${text}`);
    await limited("Exo's answer on the open page", () => browser.wait(`person.words().includes(${JSON.stringify(ADVICE)})`), estimate.page);
    await estimate.rested();

    for (const [thread, said] of await threads()) {
      console.log(`the thread about ${thread}: ${said.map((one) => one.said).join(" | ")}`);
      assert.equal(said.length, 2);
      assert.equal(said[1]?.said, `Exo: Exo's answer about ${thread}`);
    }
    console.log("the surface:");
    for (const { ref, words } of await estimate.saved()) console.log(`  ${ref}: ${JSON.stringify(words)}`);
    const turns = estimate.turns().slice(1).map(actIn);
    console.log(`acts Exo received: ${String(turns.length)}`);
    for (const words of turns) console.log(words);
    assert.deepEqual(turns.map((words) => (dataIn(words, "surface-act") as { thread?: string }).thread), ["the price", "the quantity", undefined]);
  } finally {
    await estimate.close();
  }
  console.log("ok: two comments and a request, each once and in order; each reply in its own thread, the request's answer on the surface");
}
