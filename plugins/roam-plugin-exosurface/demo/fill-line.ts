// The demo's `fill`: a person keeps a card that holds an empty line and asks Exo to fill it, both sent as the editor will send
// them, from a page of their own while the surface is open in the browser. Exo finds the line in what it reads and gives it its
// first words; the card stays kept, also after a restart.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfacePlace } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { actIn, dataIn, openEstimate, TOOLS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type Script, wordsOf } from "./scripted-model.ts";

const WORDS = "Bus at nine";
const line = (ref: string, words: string) => ({ ref, type: "text", value: { as: "plain" }, words: { "": words }, parent: "day" });
const DAY = [{ ref: "day", type: "group", value: { as: "card" }, words: { "": "Monday" } }, line("travel", ""), line("lunch", "Lunch at Rosa's")];
const FILL = `const { revision, section } = await tools.${TOOLS}__read({ ref: "day" });
const edits = section.blocks.filter(({ words }) => words[""] === "").map(({ ref }) => ({ ref, old: "", new: "${WORDS}" }));
return { sent: edits, told: await tools.${TOOLS}__change({ revision, edits }) };`;
/** Exo draws the card, and fills the line when a person asks. */
const filling: Script = ({ messages }) => {
  const last = messages.at(-1);
  if (last?.role !== "user") return { say: "" };
  return { run: dataIn(wordsOf(last), "surface-act") === null ? `return await tools.${TOOLS}__insert({ revision: 0, blocks: ${JSON.stringify(DAY)} });` : FILL };
};

export async function fill(): Promise<void> {
  const estimate = await openEstimate("light", filling, undefined, 'person.words().includes("Monday")');
  try {
    const { session } = estimate;
    const now = async () => {
      const read = await (await (await estimate.page.server.client(estimate.page.as, context)).get(SurfaceDocument, { session }, context)).read(context);
      if (!read.ok) throw new Error(read.reason);
      return read.blocks.map(({ ref, words, keep, changedBy }) => ({ ref, words: words[""], keptBy: keep?.by.kind ?? null, changedBy: changedBy.kind }));
    };
    const show = async (when: string) => {
      const blocks = await now();
      console.log(`the surface ${when}:`);
      for (const block of blocks) console.log(`  ${JSON.stringify(block)}`);
      return blocks;
    };
    const client = await estimate.page.server.client(estimate.page.as, context);
    const page = "the editor's page";
    const place = await client.get(SurfacePlace, { session, browser: "the editor's browser", page }, context);
    await limited("the editor's page to have the surface", () => until(place.open, (open) => open === true, within("the claim", context)), estimate.page);
    const document = await client.get(SurfaceDocument, { session }, context);
    const kept = await document.operate({ id: uuidv7(), seen: 1, page, edits: [{ do: "keep", ref: "day", keep: "words" }] }, context);
    assert.ok(kept.ok, JSON.stringify(kept));
    await show("once the person kept the card Monday, with an empty line in it");

    const text = "Fill in the empty line.";
    assert.deepEqual(await (await client.get(SurfaceActs, { session }, context)).request({ cause: uuidv7(), page, text, ref: "day" }, context), { ok: true });
    console.log(`the person asks, about the card: ${text}`);
    await estimate.ended(2);
    await estimate.rested();
    console.log(`what Exo received: ${actIn(estimate.turns()[1] ?? "").trim()}`);
    console.log(`what Exo sent:\n${FILL}`);
    const told = wordsOf(estimate.model.requests.at(-1)?.messages.at(-1) ?? { role: "none" });
    console.log(`what its tool \`change\` was given, and told it:\n${told}`);
    assert.match(told, /"told":\s*\{\s*"revision":\s*3\s*\}/);
    const filled = [
      { ref: "day", words: "Monday", keptBy: "person", changedBy: "person" },
      { ref: "travel", words: WORDS, keptBy: null, changedBy: "exo" },
      { ref: "lunch", words: "Lunch at Rosa's", keptBy: null, changedBy: "exo" },
    ];
    assert.deepEqual(await show("after it"), filled);
    const shows = async (when: string) => {
      const { browser } = estimate.page;
      await limited(`"${WORDS}" on the page`, () => browser.wait(`person.words().includes(${JSON.stringify(WORDS)})`), estimate.page);
      console.log(`${when} shows: ${(await browser.evaluate<string>("person.words()")).split("\n").map((one) => one.trim()).filter((one) => one !== "").join(" | ")}`);
    };
    await shows("the open page, without a reload,");
    await estimate.restart();
    console.log("Pi Roam stopped and started again on the same data");
    assert.deepEqual(await show("after the restart"), filled);
    await estimate.comeBack();
    await shows("a new browser");
  } finally {
    await estimate.close();
  }
  console.log("ok: Exo gave the empty line its first words, and the card is still kept");
}
