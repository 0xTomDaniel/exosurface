// The step `rounds` of demo/surface: what Exo's latest round did shows on two open pages, and a person takes it back. Exo's
// acts are written here; no model runs.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { commentedServer, commenter, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt } from "../test/support.ts";
import { NARROW, WIDE } from "./surface-page.ts";

/** What stands on the page, top to bottom: each line's words with what its mark says, and what stands between the lines. */
const SHOWN = `[...document.querySelectorAll(".sheet .b, .sheet .went, .sheet .batch")].map((one) => {
  const saying = (of) => [...of.childNodes].filter((part) => part.nodeName !== "BUTTON").map((part) => part.textContent).join(" ");
  if (!one.matches(".b")) return "(" + saying(one) + ")";
  const did = one.querySelector(".exo-did");
  return one.querySelector(".txt").textContent + (one.matches(".add") ? " [" + (did.checkVisibility() ? saying(did) : "marked") + "]" : "");
})`;

export async function rounds(pictures: string): Promise<void> {
  const running = await commentedServer();
  const { server } = running;
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await running.session(ann);
    const day = [["title", "Saturday in Lisbon"], ["museum", "Museum at 9:00"], ["lunch", "Lunch at one"], ["shop", "Buy tickets at the shop"], ["dinner", "Dinner at eight"], ["walk", "Walk home by the river"]] as const;
    assert.ok((await (await clientOf(server, ann, session)).act(...day.map(([ref, words]) => insert(ref, plain, { "": words })))).ok);
    const { operate, live } = await (await server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);
    let acts = 0;
    const exo = async (round: number, ...edits: Parameters<typeof operate>[0]["edits"][number][]) => {
      const told = await operate({ id: `exo-${String(++acts)}`, seen: live.value.revision, round, cause: `cause-${String(round)}`, edits }, context);
      assert.ok(told.ok, told.ok ? "" : told.say);
    };
    const tools = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
    /** What comes with a change that Exo makes with a tool of its own. */
    const by = (round: number) => ({ id: `exo-${String(++acts)}`, round });
    const hers = await screenOf(server, ann, session, WIDE);
    const his = await screenOf(server, bob, session, NARROW);
    try {
      const both = async (what: string, ...lines: string[]) => {
        for (const one of [hers, his])
          await one.wait(`JSON.stringify(${SHOWN}) === ${JSON.stringify(JSON.stringify(lines))}`).catch(async () => {
            assert.deepEqual(await one.browser.evaluate<string[]>(SHOWN), lines, what);
          });
        console.log(`${what}; both pages show:\n  ${lines.join("\n  ")}`);
      };
      const picture = async (name: string) => {
        for (const [one, { width }] of [[hers, WIDE], [his, NARROW]] as const) {
          assert.ok((await one.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
          for (const colors of ["light", "dark"] as const) {
            await one.browser.colorScheme(colors);
            // Two frames, so that what the colours start is under way; then until it all stands still.
            await one.browser.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(async () => { await Promise.allSettled(document.getAnimations().filter((one) => one.effect.getComputedTiming().endTime !== Infinity).map((one) => one.finished)); done(true); })))`);
            await one.browser.screenshot(join(pictures, `rounds-${name}-${String(width)}-${colors}.png`));
          }
        }
      };
      const were = day.map(([, words]) => words);
      const [title = "", museum = "", lunch = "", shop = "", dinner = "", walk = ""] = were;
      await (await commenter(server, session, bob)).add("one", "shop", "Which shop?");
      await hers.marked("shop", "1 new 1");
      const [open, app, rain] = ["Opens at 10:30 on Saturdays", "The app sells them", "Rain until noon"];
      const asRead = () => ({ revision: live.value.revision });
      await tools.change({ ...by(1), asked: { ...asRead(), edits: [{ ref: "museum", old: "9:00", new: "10:30" }], why: open } }, context);
      await exo(1, { do: "move", ref: "dinner", parent: null, before: "lunch" });
      await tools.remove({ ...by(1), asked: { ...asRead(), refs: ["shop"], why: app } }, context);
      await tools.insert({ ...by(1), asked: { ...asRead(), blocks: [{ ref: "tram", type: "text", value: { as: "plain" }, words: { "": "Tram 28 to the castle" } }], why: rain } }, context);
      const changed = `Museum at 10:30 [Exo changed this ${open} Was: ${museum}]`;
      const [moved, gone, added] = [`${dinner} [Exo moved this]`, `(Exo removed ${shop} · ${app})`, "Tram 28 to the castle [marked]"];
      await both("Exo's round adds, changes, moves and removes a line", title, "(Exo added 1, changed 1, moved 1 and removed 1 blocks)", changed, moved, lunch, gone, walk, added);
      await picture("marks");
      for (const one of [hers, his]) {
        await one.browser.evaluate(`document.querySelector('[data-id="tram"] > .hd').click()`);
        await one.wait(`document.querySelector("[role=menu] > .dim")?.textContent === ${JSON.stringify(`Added by Exo: ${rain}`)}`);
      }
      console.log(`The menu of the line it added says: Added by Exo: ${rain}`);
      await picture("reason");
      for (const one of [hers, his]) await one.escape();
      await hers.click("Change back: Museum at 10:30");
      await both("Ann presses Change back", title, museum, "(Exo added 1, moved 1 and removed 1 blocks)", moved, lunch, gone, walk, added);
      await his.click(`Put back: ${shop}`);
      await both("Bob presses Put back", title, museum, "(Exo added 1 and moved 1 blocks)", moved, lunch, shop, walk, added);
      await hers.marked("shop", "1 new 1");
      console.log("Bob's comment came back with the line");
      await his.click("Take all back");
      await both("Bob presses Take all back", ...were);
      await exo(2, { do: "remove", ref: "shop" });
      await exo(3, { do: "text", ref: "lunch", old: "one", new: "two" });
      await both("Exo removes a line, and changes another in its next round", title, museum, `Lunch at two [Exo changed this Was: ${lunch}]`, dinner, walk);
      // His page is narrow: there the button waits under the dots.
      await his.click("More");
      for (const one of [hers, his]) {
        await one.click("Removed 1");
        await one.click(`Show ${shop}`);
      }
      await picture("removed");
      await hers.click(`Put back: ${shop}`);
      await both("Ann puts the line back from Removed", title, museum, `Lunch at two [Exo changed this Was: ${lunch}]`, shop, dinner, walk);
      assert.deepEqual([hers.errors(), his.errors(), server.errors], [[], [], []]);
    } finally {
      await hers.close();
      await his.close();
    }
  } finally {
    await running.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: Exo's latest round is marked on both pages, and each part goes back by one press");
}
