// Of the step `comments` of demo/surface: Exo's field for each thing it can be for, on a real Pi Roam server, at both widths, in
// light and dark: closed, a comment, a reply with its thread open, long words, also over a phone's keyboard, and a line that went.
import assert from "node:assert/strict";
import { join } from "node:path";
import { commentedServer, commenter, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { handleOn } from "../test/moving-hands.ts";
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
      await written(running, ann, bob, viewport, pictures);
    }
  } finally {
    await running.close();
  }
}

type Person = Awaited<ReturnType<typeof personAt>>;
const CLIFF = "The cliff path, two hours, only when it is dry";
const FISH = "Fish from the harbour on Saturday";
const SOUP = "Soup on the first evening, bread from the station";
/** Ann's unsent words, on a page of that size, with Bob on the other: a new comment, whose line he removes, one of two replies, and a reply in a thread that she resolves. */
async function written(running: Awaited<ReturnType<typeof commentedServer>>, ann: Person, bob: Person, viewport: typeof WIDE, pictures: string): Promise<void> {
  const { server } = running;
  const session = await running.session(ann);
  assert.ok((await (await clientOf(server, exoOf(session), session)).act(...BLOCKS)).ok);
  const hers = await screenOf(server, ann, session, viewport);
  try {
    const his = await screenOf(server, bob, session, viewport.phone ? WIDE : NARROW);
    try {
      const { browser } = hers, width = String(viewport.width);
      const picture = async (what: string) => {
        await browser.wait(`(document.querySelector(".asking .box")?.getAnimations().length ?? 0) === 0`);
        await browser.screenshot(join(pictures, `unsent-${what}-${width}.png`));
      };
      /** What the field shows: its pill, the words in it, and what it says of them. */
      const field = async () => {
        const box = await hers.box();
        const note = await browser.evaluate<string | null>(`document.querySelector(".asking .box:not([hidden]) .note")?.textContent ?? null`);
        return box === null ? "the circle" : `pill "${box.pill ?? ""}", words "${box.words}"${box.focused ? ", the cursor in it" : ""}${note === null ? "" : `; it says: ${note}`}`;
      };
      const tell = async (what: string) => { console.log(`${width} wide, ${what}: ${await field()}`); };
      /** All that Bob's page shows of comments, on any line. */
      const posted = () => his.browser.evaluate<number>(`document.querySelectorAll(".sheet .b .tail button").length`);

      assert.equal(await hers.marks("cliff"), "");
      console.log(`${width} wide, the line "${CLIFF}" has no comments`);
      await hers.click(`Comment on ${CLIFF}`);
      await hers.boxIs(`Comment on “${CLIFF}”`);
      await tell("Ann presses Comment on it");
      assert.deepEqual([await hers.box(), (await hers.under()).about, await posted()], [{ pill: `Comment on “${CLIFF}”`, words: "", focused: true }, ["cliff"], 0]);
      await picture("comment");
      console.log(`ok shared-page#acceptance-comment-button: ${width} wide, Exo's field is open with the cursor in it and a pill that names the line; that line alone is outlined; Bob's page shows no comment: nothing was sent`);

      await hers.type("Who has been there before?");
      await tell("she types a comment and does not send it");
      await hers.clickLine("rain");
      await hers.boxIs(null);
      await hers.marked("cliff", "Draft");
      await tell(`she presses the line "If it rains we stay in and play cards."; the field is`);
      assert.ok(await browser.evaluate(`document.querySelector(".exo-circle").checkVisibility()`));
      await picture("draft");
      console.log(`ok shared-page#acceptance-draft: ${width} wide, the field is the circle again, and the line she wrote about shows: ${await hers.marks("cliff")}; Bob's page shows ${String(await posted())} comments`);

      await hers.click(`Unsent comment on ${CLIFF}`);
      await hers.type(" Is it steep?");
      await tell("she goes on writing the comment");
      await picture("writing");
      const hand = handleOn(his.browser);
      await his.clickLine("cliff");
      if (viewport.phone) {
        await hand.press("cliff");
        await hand.choose("Delete");
      } else await hand.tap("cliff", "Delete");
      await his.wait(`document.querySelector('.b[data-id="cliff"]') === null`);
      console.log("Bob, on his page, removes that line by Delete in the menu of its handle");
      await hers.noted("This line was removed. Your words are still here. Take the line off to ask Exo instead.");
      await hers.wait(`document.querySelector('.b[data-id="cliff"]') === null`);
      await tell("Ann's field");
      assert.deepEqual([(await hers.box())?.words, await posted()], ["Who has been there before? Is it steep?", 0]);
      await picture("line-gone");
      console.log(`ok shared-page#acceptance-field-gone: ${width} wide, her field still has the words and says that the line is gone; Bob's page shows ${String(await posted())} comments: none was posted`);
      await hers.escape();

      const bobs = await commenter(server, session, bob);
      const [first, second] = ["Shall I ask my cousin?", "Who cooks it?"] as const;
      await bobs.add("cousin", "fish", first);
      await bobs.add("cook", "fish", second);
      await hers.marked("fish", "2 new 2");
      await hers.click(`Comments on ${FISH}, 2 new`);
      await hers.click("Reply");
      await hers.boxIs(`Reply to “${first}”`);
      await hers.type("Yes, but only if");
      await tell(`Bob began two threads on "${FISH}"; Ann leaves a reply in the first unfinished`);
      await hers.click(`Reply: ${second}`);
      await hers.boxIs(`Reply to “${second}”`);
      await hers.type("I can");
      await tell("she starts a reply in the other thread");
      await picture("other-reply");
      await hers.click(`Reply: ${first}`);
      await hers.boxIs(`Reply to “${first}”`);
      await tell("she presses Reply in the first");
      assert.deepEqual(await hers.box(), { pill: `Reply to “${first}”`, words: "Yes, but only if", focused: true });
      await picture("first-reply");
      console.log(`ok shared-page#acceptance-comment-restore: ${width} wide, the field shows the unfinished words again, and its pill names the first thread`);
      await hers.escape();

      await bobs.add("soup", "soup", "Which soup?");
      await hers.marked("soup", "1 new 1");
      await hers.click(`Comments on ${SOUP}, 1 new`);
      await hers.click("Reply");
      await hers.type("Leek, with");
      await tell(`Ann has unsent words for the only thread on "${SOUP}"`);
      await hers.click("Resolve this thread");
      await hers.noted("This thread is resolved.", "Reply and reopen");
      await tell("she resolves the thread");
      assert.deepEqual([(await hers.box())?.words, (await hers.under()).about.length > 0, (await hers.texts()).map((one) => one.replace(/New$/, ""))], ["Leek, with", true, ["Bob: Which soup?"]]);
      await picture("resolved");
      console.log(`ok shared-page#acceptance-comment-draft-resolve: ${width} wide, the comments stay open and show: ${(await hers.texts()).join(" | ")}; the field still has the words and says that the thread is resolved`);
      assert.deepEqual([hers.errors(), his.errors(), server.errors], [[], [], []]);
    } finally {
      await his.close();
    }
  } finally {
    await hers.close();
  }
}
