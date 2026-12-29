// Of the step `comments` of demo/surface: Exo's field for each thing it can be for, on a real Pi Roam server, at both widths, in
// light and dark: closed, a comment, a reply with its thread open, long words, also over a phone's keyboard, and a line that went.
import assert from "node:assert/strict";
import { join } from "node:path";
import { commentedServer, commenter, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt } from "../test/support.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const heading = (level: 1 | 2) => ({ type: "text", text: true, value: { as: "heading", level } }) as const;
const bullet = { type: "text", text: true, value: { as: "bullet" } } as const;
const BLOCKS = [
  insert("trip", heading(1), { "": "A weekend by the sea" }),
  insert("plan", plain, { "": "We take the slow train on Friday evening and walk from the station to the house." }),
  insert("food", heading(2), { "": "Food" }),
  insert("soup", bullet, { "": "Soup on the first evening, bread from the station" }),
  insert("fish", bullet, { "": "Fish from the harbour on Saturday" }),
  insert("walks", heading(2), { "": "Walks" }),
  insert("cliff", bullet, { "": "The cliff path, two hours, only when it is dry" }),
  insert("tower", bullet, { "": "The old tower at low tide" }),
  insert("rain", plain, { "": "If it rains we stay in and play cards." }),
];
const LONG = "Could we do that on Sunday instead? The boats are not back before ten on Saturday, and then the good fish is gone.\nI would rather have the soup twice than stand in line for an hour.\n\nAnd somebody has to carry the pot from the house to the beach, which is not a short way. I can take the bowls, but not both.";

export async function field(pictures: string): Promise<void> {
  const running = await commentedServer();
  try {
    const { server } = running;
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    for (const viewport of [WIDE, NARROW]) {
      const session = await running.session(ann);
      const exo = await clientOf(server, exoOf(session), session);
      assert.ok((await exo.act(...BLOCKS)).ok);
      const his = await commenter(server, session, bob);
      await his.add("fish", "fish", "Shall I ask my cousin? He has a boat.");
      await his.reply("fish-2", "t-fish", "He would keep two for us until noon.");
      const hers = await screenOf(server, ann, session, viewport);
      const { browser } = hers;
      const width = String(viewport.width);
      const picture = async (what: string) => {
        await browser.wait(`document.querySelector(".asking").getAnimations({ subtree: true }).every((one) => one.effect.getTiming().iterations === Infinity || one.playState === "finished")`);
        for (const colors of ["light", "dark"] as const) {
          await browser.colorScheme(colors);
          await browser.screenshot(join(pictures, `field-${what}-${width}-${colors}.png`));
        }
        await browser.colorScheme("light");
      };
      /** All of the field is on the screen, and nothing lies over it. */
      const isWhole = () => browser.evaluate<boolean>(`(() => { const { left, right, top, bottom } = document.querySelector(".asking .box").getBoundingClientRect(); return left >= 0 && right <= innerWidth && top >= document.querySelector(".exo-bar").getBoundingClientRect().bottom && bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; })()`);
      try {
        await hers.boxIs(null);
        await picture("closed");
        await hers.click("Ask Exo");
        await hers.wait(`document.activeElement?.matches(".asking textarea")`);
        await picture("exo");
        await hers.escape();
        await hers.click("Comment on The cliff path, two hours, only when it is dry");
        await hers.boxIs("Comment on “The cliff path, two hours, only when it is dry”");
        await hers.type("Who has been there before?");
        await picture("comment");
        assert.ok(await isWhole());
        await hers.escape();
        await hers.click(`Comments on Fish from the harbour on Saturday${await hers.has("Comments on Fish from the harbour on Saturday") ? "" : ", 2 new"}`);
        await hers.click("Reply");
        await hers.boxIs("Reply to “He would keep two for us until noon.”");
        await picture("reply");
        assert.ok(await isWhole());
        await hers.type(LONG);
        await picture("long");
        assert.ok(await isWhole());
        if (viewport.phone) {
          await browser.size({ ...viewport, height: 480 });
          await picture("long-keyboard");
          assert.ok(await isWhole());
          await browser.size(viewport);
        }
        await hers.escape();
        await hers.click("Unsent comment on The cliff path, two hours, only when it is dry");
        assert.ok((await exo.act({ do: "remove", ref: "cliff" })).ok);
        await hers.noted("This line was removed. Your words are still here. Take the line off to ask Exo instead.");
        assert.equal((await hers.box())?.words, "Who has been there before?");
        await picture("gone");
        await hers.click("Take the line off");
        await hers.wait(`document.querySelector(".asking .pill") === null`);
        assert.equal((await hers.box())?.words, "Who has been there before?");
        await picture("taken-off");
        console.log(`${width} pixels wide: the field as the circle, for Exo, for a comment, for a reply with its thread open, with long words and for a line that went, also taken off`);
        assert.deepEqual(hers.errors(), []);
      } finally {
        await hers.close();
      }
    }
  } finally {
    await running.close();
  }
}
