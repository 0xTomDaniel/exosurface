// The step `asked` of demo/surface: a person asks Exo on the open surface, waits until it is done, and sees what it did. Exo works
// in real turns with its own tools; only the model is scripted. She asks in comments, and once by a line on the surface itself.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { BlockBody } from "../editor/blocks.ts";
import { commenter, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { keepingOn } from "../test/keeping-hands.ts";
import { clientOf, personAt, startServer } from "../test/support.ts";
import { startSession, TOOLS } from "./estimate.ts";
import { type Script, scriptedModel, wordsOf } from "./scripted-model.ts";
import { receipt } from "./surface-answers.ts";
import { WIDE } from "./surface-page.ts";

const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const time: BlockBody = { type: "input", text: true, value: { holds: "time", value: "13:00" } };
const line = (ref: string, words: string, body: BlockBody = plain) => insert(ref, body, { "": words });
const LINES = [
  line("sat", "Saturday", heading), line("museum", "Museum at nine"), line("lunch", "Lunch", time), line("shop", "Buy tickets"),
  line("sun", "Sunday", heading), line("castle", "Castle"),
  line("pack", "To pack", heading), line("bags", "Two bags"), line("more", ""),
  line("go", "Go", heading), line("rest", "Rest"), line("end", "Home"),
];
const call = (tool: string, asked: string) => `await tools.${TOOLS}__${tool}({ revision, ${asked} });`;
const LAST = "Exo, add the price of the museum";
/** What Exo does once it is asked with these words. */
const DOES = new Map([
  ["Add the tram to the castle", call("insert", `blocks: [{ ref: "tram", type: "text", value: { as: "plain" }, words: { "": "Tram 28 to the castle" }, before: "lunch" }]`)],
  ["The museum opens at ten", call("change", `edits: [{ ref: "museum", old: "nine", new: "ten" }]`)],
  ["Tickets can wait until Sunday", call("move", `moves: [{ ref: "shop", before: "castle" }]`)],
  ["We need no tickets", call("remove", `refs: ["shop"]`)],
  ["Take the tickets away again", call("remove", `refs: ["shop"]`)],
  ["Lunch an hour later", call("value", `edits: [{ ref: "lunch", field: "value", value: "14:00" }]`)],
  ["Say when we are at the castle", call("change", `edits: [{ ref: "castle", old: "Castle", new: "Castle at noon" }]`)],
  ["Fill in what is still to pack", call("change", `edits: [{ ref: "more", old: "", new: "Raincoats" }]`)],
  [LAST, `const [{ ref }] = (await tools.${TOOLS}__search({ words: "${LAST}" })).matches;
const after = await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "price", type: "text", value: { as: "plain" }, words: { "": "The museum is $12" }, before: ref }] });
await tools.${TOOLS}__remove({ revision: after.revision, refs: [ref] });`],
]);
/** The buttons a person sees on what Exo did, by name, and any on the surface that would have her accept something. */
const OFFERED = `[...document.querySelectorAll(".sheet button")].filter((one) => one.checkVisibility()).map((one) => [one, one.ariaLabel ?? one.textContent]).filter(([one, name]) => /accept|approve|reject/i.test(name) || (one.closest(".add, .went, .batch") && /^(Remove|Change back|Move back|Put back|Take all back)/.test(name))).map(([, name]) => name)`;

export async function asked(pictures: string): Promise<void> {
  const exo: Script = ({ messages }) => {
    const now = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map(wordsOf).join("\n");
    const words = [...DOES.keys()].find((one) => now.includes(one));
    const does = words === undefined ? undefined : DOES.get(words);
    if (words === undefined || does === undefined) return { say: "" };
    DOES.delete(words);
    return { run: `const { revision } = await tools.${TOOLS}__read({});\n${does}` };
  };
  const model = await scriptedModel(exo);
  const server = await startServer();
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await startSession(server, ann, model);
    const page = await clientOf(server, ann, session);
    assert.ok((await page.act(...LINES)).ok);
    assert.ok((await page.act({ do: "keep", ref: "lunch", keep: "words" }, { do: "keep", ref: "sun", keep: "words" })).ok);
    assert.ok((await page.act({ do: "keep", ref: "pack", keep: "words", with: ["bags", "more"] })).ok);
    const bobs = await commenter(server, session, bob);
    await bobs.add("one", "shop", "Which shop?");
    await bobs.add("two", "shop", "How many?");
    const hers = await screenOf(server, ann, session, WIDE);
    try {
      const keeps = keepingOn(hers.browser);
      const ok = (id: string, what: string) => { console.log(`ok shared-page#acceptance-${id}: ${what}`); };
      /** She asks in a comment on the line and waits until Exo is done; then the surface shows these lines. */
      const ask = async (on: string, words: string, ...shown: string[]) => {
        await hers.click(`Comment on ${on}`);
        await hers.type(words);
        await hers.enter();
        await receipt(hers, "Done in under a minute");
        console.log(`Ann asks in a comment: ${words}. Done`);
        await hers.escape();
        await hers.lines(...shown);
      };
      const offers = async (...names: string[]) => {
        const all = await hers.browser.evaluate<readonly string[]>(OFFERED);
        assert.deepEqual([names.filter((name) => !all.includes(name)), all.filter((name) => /accept|approve|reject/i.test(name))], [[], []], all.join(" | "));
      };
      const picture = (name: string) => hers.browser.screenshot(join(pictures, `asked-${name}-1100.png`));
      const [sat, museum, lunch, shop, sun, castle, pack, bags, more, ...rest] = LINES.map(({ block: { ref }, words }) => `${ref} ${words[""] ?? ""}`) as [string, string, string, string, string, string, string, string, string, ...string[]];
      const tram = "tram Tram 28 to the castle";

      await ask("Saturday", "Add the tram to the castle", sat, museum, `tram* Tram 28 to the castle`, lunch, shop, sun, castle, pack, bags, more, ...rest);
      await offers("Remove: Tram 28 to the castle");
      ok("added", "the new line has Exo's mark and Remove, and nothing asks her to accept it");
      await ask("Museum at nine", "The museum opens at ten", sat, "museum* Museum at ten / Exo changed this Was: Museum at nine", tram, lunch, shop, sun, castle, pack, bags, more, ...rest);
      await offers("Change back: Museum at ten");
      ok("changed", "the line has its new words, Exo's mark, what it said before, and Change back");
      ok("marks-clear", "she asked for another change: only the line of that round has a mark, the tram's is gone");
      await picture("changed");
      await hers.click("Change back: Museum at ten");
      await hers.lines(sat, museum, tram, lunch, shop, sun, castle, pack, bags, more, ...rest);
      ok("change-back", "the line says what it said before, with no mark");
      await ask("Go", "Tickets can wait until Sunday", sat, museum, tram, lunch, sun, `shop* Buy tickets / Exo moved this`, castle, pack, bags, more, ...rest);
      await offers("Move back: Buy tickets");
      ok("moved", "the line is under Sunday now, marked as moved, with Move back");
      await ask("Rest", "We need no tickets", sat, museum, tram, lunch, sun, "- Exo removed Buy tickets", castle, pack, bags, more, ...rest);
      await offers("Put back: Buy tickets");
      ok("removed", "a faint line where it was says that Exo removed it, with Put back");
      await picture("removed");
      await hers.click("Put back: Buy tickets");
      await hers.lines(sat, museum, tram, lunch, sun, shop, castle, pack, bags, more, ...rest);
      await hers.click("Comments on Buy tickets");
      const both = async (where: string) => { for (const words of ["Which shop?", "How many?"]) await hers.wait(`document.querySelector(${JSON.stringify(where)})?.textContent.includes(${JSON.stringify(words)})`); };
      await both(".thread");
      await hers.escape();
      ok("put-back", "the line is where it was, with both its comments");

      await ask("Tram 28 to the castle", "Take the tickets away again", sat, museum, tram, lunch, sun, "- Exo removed Buy tickets", castle, pack, bags, more, ...rest);
      await ask("Sunday", "Lunch an hour later", sat, museum, tram, "lunch* Lunch / Exo changed this Was: 13:00 Lunch", sun, castle, pack, bags, more, ...rest);
      await hers.wait(`document.querySelector('.b[data-id="lunch"] .when').value === "14:00"`);
      await keeps.says("lunch", "kept");
      ok("keep-value", "the new time is beside the same words with Exo's mark, and the line is still kept");
      await hers.click("Removed 1");
      await hers.click("Show Buy tickets");
      await both(".gone");
      await hers.wait(`[...document.querySelectorAll(".gone button")].some((one) => one.checkVisibility() && one.textContent === "Put back")`);
      ok("removed-list", "Removed has the line of an earlier round: its words, both its comments and Put back");
      await picture("removed-list");
      await hers.escape();
      await ask("Castle", "Say when we are at the castle", sat, museum, tram, lunch, sun, "castle* Castle at noon / Exo changed this Was: Castle", pack, bags, more, ...rest);
      await keeps.says("sun", "kept");
      ok("keep-heading", "the changed line is under the same heading, which is still kept");
      await ask("Home", "Fill in what is still to pack", sat, museum, tram, lunch, sun, "castle Castle at noon", pack, bags, "more* Raincoats / Exo changed this Was: Empty block", ...rest);
      await keeps.together(["pack", "bags", "more"]);
      ok("keep-fill", "Exo's words are in the line that was empty, with its mark, and the group is still kept");
      await picture("filled");

      await hers.clickLine("end");
      await hers.end();
      await hers.enter();
      await hers.type(LAST);
      await hers.clickLine("rest");
      await hers.lines(sat, museum, tram, lunch, sun, "castle Castle at noon", pack, bags, "more Raincoats", ...rest, "- Exo added 1 and removed 1 blocks", "price* The museum is $12", `- Exo removed ${LAST}`);
      await offers("Remove: The museum is $12", `Put back: ${LAST}`);
      ok("request-goes", "she wrote it as a line and left it: Exo did it, and the request shows as removed by Exo, with Put back");
      await picture("request");
      assert.deepEqual([hers.errors(), server.errors], [[], []]);
    } finally {
      await hers.close();
    }
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: what a person asked of Exo shows on the surface, and each part goes back by one press");
}
