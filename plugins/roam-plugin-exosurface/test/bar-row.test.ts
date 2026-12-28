// Exo's bar in one row, in real browsers on a real Pi Roam server: nothing below it moves whatever comes or goes in it, and what a
// narrow page has no room for is under the three dots.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Browser, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { commenter } from "./comments/screen.ts";
import { SurfaceActs } from "../contract.ts";
import { insert, plain } from "./every-kind.ts";
import { foldingOn, heading, line } from "./folding-hands.ts";
import { DOTS, keepingOn } from "./keeping-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

const openSurface = await oneServer();
const PHONE: Viewport = { width: 390, height: 844, phone: true };
const [RESTS, WAITS, PAUSED] = ["Exo can edit here. A purple edge marks its changes.", "Waiting for you to finish…", "Exo is paused. It still answers when you write @Exo."];
const LINES = [heading("plan", "Itinerary"), ...Array.from({ length: 50 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`)), insert("gone", plain, { "": "Boat at noon" })];

/** A button of the bar, or of what hangs from it, that a person sees: by its name. */
const named = (name: string) => `[...document.querySelectorAll(".exo-bar button")].find((one) => one.checkVisibility() && (one.ariaLabel ?? one.textContent) === ${JSON.stringify(name)})`;
/** The names of the buttons a person sees, from left to right, those of an open panel after them. */
const NAMES = `[...document.querySelectorAll(".exo-bar button")].filter((one) => one.checkVisibility() && one.ariaLabel !== "Show all of it").map((one) => one.ariaLabel ?? one.textContent)`;
const shows = async (browser: Browser, ...names: readonly string[]) => {
  try {
    await browser.wait(`JSON.stringify(${NAMES}) === ${JSON.stringify(JSON.stringify(names))}`);
  } catch {
    assert.deepEqual(await browser.evaluate(NAMES), names);
  }
};
const says = (browser: Browser, words: string) => browser.wait(`document.querySelector(".exo-bar [role=status]").textContent === ${JSON.stringify(words)}`);
const FOCUS = "(document.activeElement.ariaLabel ?? document.activeElement.textContent)";

async function open(t: TestContext, viewport: Viewport) {
  const ann = await openSurface(LINES, viewport);
  t.after(() => ann.close());
  const { server } = ann.page;
  const bob = await personAt(server, "Bob");
  const his = await clientOf(server, bob, ann.session, context, "their page");
  const hers = foldingOn(ann.browser);
  return {
    ann, his, browser: ann.browser,
    press: (name: string) => hers.click(named(name)),
    replies: await commenter(server, ann.session, bob),
    /** Bob removes a line, so that there is something in Removed. */
    remove: async () => { assert.ok((await his.act({ do: "remove", ref: "gone" })).ok); },
  };
}

for (const width of [390, 640, 1100])
  void it(`no line moves when a button of the bar comes or goes, or its words change, at the top of the page and further down, ${String(width)} wide`, { skip }, async (t) => {
    const { ann, browser, his, replies, press } = await open(t, { ...PHONE, width, phone: width === 390 });
    const { bar, barHas } = keepingOn(browser);
    /** Where the bar ends and the title and the lines in sight stand, to a hundredth of a pixel. */
    const stands = () => browser.evaluate(`[document.querySelector(".exo-bar").getBoundingClientRect().bottom, ...[...document.querySelectorAll(".surface-name, .sheet .b")].slice(0, 42).map((one) => one.getBoundingClientRect().top)].map((at) => Math.round(at * 100) / 100)`);
    await says(browser, RESTS);
    const { change } = await (await ann.page.server.client(exoOf(ann.session), context)).get(SurfaceActs, { session: ann.session }, context);
    /** Exo writes in a line far below: its cursor is there, out of sight. */
    const writes = async (at: string) => {
      const { revision } = await his.read();
      await change({ id: `write-${at}`, round: 1, asked: { revision, edits: [{ ref: at, old: "Line", new: "Stop" }] } }, context);
      await barHas("Find Exo", true);
    };
    /** Bob removes it, and Exo's cursor goes with it. */
    const removes = async (at: string, inAll: number) => {
      assert.ok((await his.act({ do: "remove", ref: at })).ok);
      await barHas(`Removed ${String(inAll)}`, true);
      await barHas("Find Exo", false);
    };
    // The row over all that Exo put there goes with what it does next.
    await writes("l49");
    await removes("l49", 1);
    let n = 0;
    for (const where of ["at the top", "further down"]) {
      if (where !== "at the top") await browser.evaluate(`document.querySelector('.b[data-id="l20"]').scrollIntoView({ block: "center" })`);
      const before = await stands();
      const still = async (what: string) => {
        await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
        assert.deepEqual(await stands(), before, `${what}, ${where}`);
      };
      const ref = `l${String(48 - n)}`;
      await writes(ref);
      await still("Find Exo came");
      n += 1;
      await removes(ref, n + 1);
      await still("Find Exo went");
      await replies.add(`r${String(n)}`, "l44", "Is this right?");
      const news = n === 1 ? "1 new reply" : `${String(n)} new replies`;
      await barHas(news, true);
      await still("new replies came");
      await bar("Pause Exo");
      await says(browser, PAUSED);
      await still("Exo was paused");
      await press("Resume Exo");
      await says(browser, RESTS);
      await still("Exo goes on");
    }
    await ann.putCaret("l20");
    const before = await stands();
    await ann.typeEach(" and");
    await says(browser, WAITS);
    assert.deepEqual(await stands(), before, "she types");
    assert.deepEqual(ann.errors(), []);
  });

void it("on a phone the first needed button stands beside the outline, the others wait under the dots, which say so; all of it works from there by mouse, finger and key", { skip }, async (t) => {
  const { ann, browser, press, replies, remove } = await open(t, PHONE);
  await shows(browser, "Outline", "More");
  await remove();
  await replies.add("one", "l40", "Is this right?");
  await shows(browser, "1 new reply", "Outline", "More");
  await press("More");
  await shows(browser, "1 new reply", "Outline", "More", "Removed 1", "Clear all but kept", "Pause Exo");
  await press("Pause Exo");
  await shows(browser, "Resume Exo", "Outline", "More. Waiting there: 1 new reply");
  assert.ok(await browser.evaluate(`((mark) => mark.checkVisibility() && mark.getBoundingClientRect().width > 6)(${DOTS}.querySelector("span"))`), "a mark on the dots");
  // With a finger: her replies, from under the dots.
  await ann.tap(DOTS);
  await shows(browser, "Resume Exo", "Outline", "More. Waiting there: 1 new reply", "1 new reply", "Removed 1", "Clear all but kept");
  const at = `((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })(${named("1 new reply")})`;
  await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await browser.evaluate(at)] });
  await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await browser.wait(`[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent.includes("Is this right?") && ((of) => of.top > 100 && of.bottom < innerHeight)(one.getBoundingClientRect()))`);
  await shows(browser, "Resume Exo", "Outline", "More");
  // By keys: the first of them has the focus; Escape leads back to the dots, from the list of removed lines too.
  await browser.evaluate(`${DOTS}.focus()`);
  await ann.press("Enter");
  await browser.wait(`${FOCUS} === "Removed 1"`);
  await ann.press("Escape");
  await shows(browser, "Resume Exo", "Outline", "More");
  assert.equal(await browser.evaluate(FOCUS), "More");
  await ann.press("Enter");
  await browser.wait(`${FOCUS} === "Removed 1"`);
  await ann.press("Enter");
  await browser.wait(`document.activeElement.closest('[role=dialog][aria-label="Removed blocks"]') !== null`);
  await ann.press("Escape");
  await browser.wait(`${FOCUS} === "More"`);
  await press("More");
  await press("Clear all but kept");
  await browser.wait(`document.querySelectorAll(".sheet .b:not(.blank)").length === 0`);
  assert.deepEqual(ann.errors(), []);
});

void it("a button that goes under a finger or with the focus: the press lands on no other, and the focus goes to the dots", { skip }, async (t) => {
  const { ann, browser, press, replies } = await open(t, PHONE);
  const bob = await ann.another("Bob");
  await replies.add("one", "l40", "Is this right?");
  await shows(browser, "1 new reply", "Outline", "More");
  const paused = async () => {
    await press(await browser.evaluate<string>(`${DOTS}.ariaLabel`));
    await press("Pause Exo");
    await shows(browser, "Resume Exo", "Outline", "More. Waiting there: 1 new reply");
    await bob.browser.wait(named("Resume Exo"));
  };
  for (const [down, up] of [["touchStart", "touchEnd"], ["mousePressed", "mouseReleased"]] as const) {
    await paused();
    const place = await browser.evaluate<{ x: number; y: number }>(`((one) => { const { right, top, height } = one.getBoundingClientRect(); return { x: right - 12, y: top + height / 2 }; })(${named("Resume Exo")})`);
    const send = (type: typeof down | typeof up) => (type === "touchStart" || type === "touchEnd"
      ? browser.call("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [place] : [] })
      : browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1 }));
    await send(down);
    await foldingOn(bob.browser).click(named("Resume Exo"));
    await shows(browser, "1 new reply", "Outline", "More");
    assert.ok(await browser.evaluate(`${named("1 new reply")}.contains(document.elementFromPoint(${String(place.x)}, ${String(place.y)}))`), "another button is there now");
    await send(up);
    // A key's press right after it is the first that counts: what the finger did is over then.
    await browser.evaluate("new Promise((done) => setTimeout(() => requestAnimationFrame(done)))");
    assert.equal(await browser.evaluate(`document.querySelector(".thread") === null`), true, `${down}: the replies opened`);
    await shows(browser, "1 new reply", "Outline", "More");
  }
  await paused();
  await browser.evaluate(`${named("Resume Exo")}.focus()`);
  await foldingOn(bob.browser).click(named("Resume Exo"));
  await browser.wait(`${FOCUS} === "More"`);
  assert.deepEqual(ann.errors(), []);
});

void it("words that are cut are read whole at a press, over the surface", { skip }, async (t) => {
  const { ann, browser, press } = await open(t, PHONE);
  await says(browser, RESTS);
  const top = () => browser.evaluate<number>(`document.querySelector('.b[data-id="plan"]').getBoundingClientRect().top`);
  const before = await top();
  const whole = `[...document.querySelectorAll(".exo-bar div")].some((one) => one.checkVisibility() && one.textContent === ${JSON.stringify(RESTS)} && one.scrollWidth <= one.clientWidth && one.contains(document.elementFromPoint(60, one.getBoundingClientRect().top + 14)))`;
  await press("Show all of it");
  await browser.wait(whole);
  assert.equal(await top(), before);
  await ann.press("Escape");
  await browser.wait(`!(${whole})`);
  await browser.evaluate(`${named("Show all of it")}.focus()`);
  await ann.press("Enter");
  await browser.wait(whole);
  await browser.size({ ...PHONE, width: 1100 });
  await browser.wait(`!(${whole}) && !${named("Show all of it")}`);
  assert.deepEqual(ann.errors(), []);
});

void it("an open outline longer than the window ends above its foot, also when the bar's height changes under it", { skip }, async (t) => {
  const ann = await openSurface(Array.from({ length: 60 }, (_, n) => heading(`h${String(n)}`, `Part ${String(n)}`)), PHONE);
  t.after(() => ann.close());
  await foldingOn(ann.browser).outline();
  const end = "document.querySelector('nav[aria-label=Outline]').getBoundingClientRect().bottom - innerHeight";
  await ann.browser.wait(`${end} === -12`);
  await ann.browser.evaluate(`void (document.querySelector(".exo-bar").style.height = "96px")`);
  await ann.browser.wait(`${end} === -12`);
  assert.deepEqual(ann.errors(), []);
});
