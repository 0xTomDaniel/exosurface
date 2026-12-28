// demo/surface begins: a person finishes a change, and the scripted Exo answers it by what it does by itself: it begins a comment,
// keeps a line and sets a priority, each with its own tool. She answers the comment and takes the rest back. Every check is what the
// person's open page shows, or reads.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { exoTurns } from "../test/exo-turns.ts";
import { keepingOn } from "../test/keeping-hands.ts";
import { TOOLS } from "./estimate.ts";
import { ROWS, STILL } from "./surface-responses.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const CLOSING = "I left you a comment.";

export async function begins(pictures: string): Promise<void> {
  const turns = await exoTurns();
  try {
    const { page, person, session, acts, during, comments } = await turns.surface("Ann", line("museum", "Museum on Monday"), line("tram", "Tram 28 at nine"), line("bags", "Pack bags"));
    const hers = await screenOf(turns.server, person, session, WIDE);
    try {
      const changed = await page.act({ do: "text", ref: "museum", old: "Monday", new: "Tuesday" });
      assert.ok(changed.ok);
      const { look } = await acts();
      await during("a change", () => look({ cause: "a change", page: "a page", at: changed.revision, finished: ["museum"] }, context), [
        `const { revision } = await tools.${TOOLS}__read({});
await tools.${TOOLS}__comment({ ref: "museum", text: "It is free after five." });
return await tools.${TOOLS}__mark({ revision, marks: [{ ref: "tram", keep: "words" }, { ref: "bags", priority: "high" }] });`,
        { say: CLOSING },
      ]);
      await hers.marked("museum", "1 new 1");
      console.log("ok 1: Exo began a comment on the line Ann changed, and it is unread");
      await keepingOn(hers.browser).says("tram", "kept by Exo");
      console.log("ok 2: the tram's line says: kept by Exo");
      const now = await page.read();
      assert.deepEqual(now.blocks.map(({ ref, priority }) => [ref, priority]), [["museum", null], ["tram", null], ["bags", "high"]]);
      console.log("ok 3: the bags have the priority high, and no line moved");
      const status = await hers.browser.evaluate<string>(`document.querySelector(".exo-bar .say").textContent`);
      const isShown = await hers.browser.evaluate<boolean>(`document.body.textContent.includes(${JSON.stringify(CLOSING)})`);
      assert.deepEqual([status, isShown], ["Exo looked and changed the surface.", false]);
      console.log(`ok 4: the surface says: ${status} Exo's closing words show nowhere`);
      const picture = async (name: string) => {
        for (const size of [NARROW, WIDE]) {
          await hers.browser.size(size);
          await hers.browser.evaluate(STILL);
          assert.ok((await hers.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
          await hers.browser.screenshot(join(pictures, `${name}-${String(size.width)}.png`));
        }
      };
      const [museum, tram, bags] = ["museum Museum on Tuesday", "tram* Tram 28 at nine / Exo kept it", "bags* Pack bags / Exo set its priority to high"];
      const [first] = await comments();
      assert.ok(first);
      await hers.lines(museum, "- Exo marked 2 blocks and wrote 1 comment", tram, bags);
      await picture("begins");
      console.log("ok 5: each line says what Exo did to it, with a button to change it back");
      await hers.click("Comments on Museum on Tuesday, 1 new");
      const { comment } = await acts();
      await during("thanks", () => comment({ cause: "thanks", page: "a page", message: "thanks", text: "Then we go at five.", on: { thread: first.thread } }, context), []);
      const row = (...wanted: string[]) => hers.wait(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(wanted))}`);
      const [of, stays] = ["Ann's edit of Museum on Tuesday", "1 comment stays: someone answered it"];
      await row(`Exo changed 2 blocks and wrote 1 comment for ${of} · ${stays} | Show | Take back`);
      await picture("begins-answered");
      await hers.click(`Take back: ${of}`);
      await row(`Exo wrote 1 comment for ${of} · ${stays} | Show`);
      await hers.lines(museum, "tram Tram 28 at nine", "bags Pack bags");
      await picture("begins-taken-back");
      console.log("ok 6: taken back, the Keep and the priority are gone, and the comment she answered stays");
      assert.deepEqual([hers.errors(), turns.server.errors], [[], []]);
    } finally {
      await hers.close();
    }
  } finally {
    await turns.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: Exo began a comment, kept a line and set a priority by itself, and what nobody answered went back");
}
