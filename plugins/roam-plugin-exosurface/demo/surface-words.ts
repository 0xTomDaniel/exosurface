// The step `words` of demo/surface: a person asks Exo for a paragraph and sees it come as if typed; another, who prefers reduced
// motion, sees all of it at once. Exo works in a real turn with its own tools; only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { screenOf } from "../test/comments/screen.ts";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, personAt, startServer } from "../test/support.ts";
import { calm, seenUntil, watch } from "../test/words-seen.ts";
import { startSession, TOOLS } from "./estimate.ts";
import { scriptedModel, wordsOf } from "./scripted-model.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const PARAGRAPH = "The tram goes up the hill to the castle every ten minutes, and the view is best in the evening. ".repeat(9).trim();
const ASKED = "Exo, write a paragraph on the tram";

export async function words(pictures: string): Promise<void> {
  let isWritten = false;
  const model = await scriptedModel(({ messages }) => {
    if (isWritten || !messages.some((one) => wordsOf(one).includes(ASKED))) return { say: "" };
    isWritten = true;
    return { run: `const { revision } = await tools.${TOOLS}__read({}); await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "tram", type: "text", value: { as: "plain" }, words: { "": ${JSON.stringify(PARAGRAPH)} }, before: "castle" }] });` };
  });
  const server = await startServer().catch(async (error: unknown) => { await model.close(); throw error; });
  const screens: Awaited<ReturnType<typeof screenOf>>[] = [];
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await startSession(server, ann, model);
    const page = await clientOf(server, ann, session);
    assert.ok((await page.act(insert("sat", plain, { "": "Saturday" }), insert("castle", plain, { "": "The castle opens at nine" }))).ok);
    const hers = await screenOf(server, ann, session, WIDE);
    screens.push(hers);
    const his = await screenOf(server, bob, session, NARROW);
    screens.push(his);
    await calm(his.browser);
    for (const { browser } of screens) await watch(browser, "tram");
    await hers.click("Comment on Saturday");
    await hers.type(ASKED);
    await hers.enter();
    await hers.wait("window.seen.length > 3");
    await hers.browser.screenshot(join(pictures, "words-coming-1100.png"));
    const seen = await seenUntil(hers.browser, PARAGRAPH);
    const took = Math.round((seen.at(-1)?.at ?? Infinity) - (seen[0]?.at ?? 0));
    assert.ok(seen.length > 5 && took < 2000, `${String(seen.length)} steps in ${String(took)} ms`);
    assert.ok(seen.every(({ all }) => all === PARAGRAPH), "whole at once but for the eye");
    console.log(`ok shared-page#acceptance-words-play: ${String(PARAGRAPH.length)} letters came in ${String(seen.length)} steps, all of them ${String(took)} ms after the first`);
    assert.deepEqual((await seenUntil(his.browser, PARAGRAPH)).map(({ eye }) => eye), [PARAGRAPH]);
    await his.browser.screenshot(join(pictures, "words-calm-390.png"));
    console.log("ok shared-page#acceptance-motion: Bob prefers reduced motion, and the whole paragraph was there at once");
    for (const one of screens) assert.deepEqual(one.errors(), []);
  } finally {
    for (const one of screens) await one.close();
    try { await server.close(context); } finally { await model.close(); }
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: Exo's words appear as if typed");
}
