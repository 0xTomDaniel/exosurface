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
import { versionsOn } from "./versions-hands.ts";
import { done, named as versionNamed, versionsPage } from "./versions-page.ts";

const openSurface = await oneServer();
/** Where Exo can ask a model: it listens there. */
const withModel = await oneServer(undefined, { hasModel: true });
const PHONE: Viewport = { width: 390, height: 844, phone: true };
const [RESTS, PAUSED] = ["Exo can edit here. A purple edge marks its changes.", "Exo is paused. It still answers when you write @Exo."];
const LINES = [heading("plan", "Itinerary"), ...Array.from({ length: 50 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`)), insert("gone", plain, { "": "Boat at noon" })];

/** A button of the bar, or of what hangs from it, that a person sees: by its name. */
const named = (name: string) => `[...document.querySelectorAll(".exo-bar button")].find((one) => one.checkVisibility({ opacityProperty: true }) && (one.ariaLabel ?? one.textContent) === ${JSON.stringify(name)})`;
/** The names of the buttons a person sees, from left to right, those of an open panel after them. */
const NAMES = `[...document.querySelectorAll(".exo-bar button")].filter((one) => one.checkVisibility({ opacityProperty: true }) && one.ariaLabel !== "Show all of it").map((one) => one.ariaLabel ?? one.textContent)`;
const shows = async (browser: Browser, ...names: readonly string[]) => {
  try {
    await browser.wait(`JSON.stringify(${NAMES}) === ${JSON.stringify(JSON.stringify(names))}`);
  } catch {
    assert.deepEqual(await browser.evaluate(NAMES), names);
  }
};
const says = (browser: Browser, words: string) => browser.wait(`document.querySelector(".exo-bar [role=status]").textContent === ${JSON.stringify(words)}`);
const FOCUS = "(document.activeElement.ariaLabel ?? document.activeElement.textContent)";
const LIST = "document.querySelector('.vers[role=dialog]') !== null";

async function open(t: TestContext, viewport: Viewport, on = openSurface) {
  const ann = await on(LINES, viewport);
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
    const { ann, browser, his, replies, press } = await open(t, { ...PHONE, width, phone: width === 390 }, withModel);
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
    await browser.wait(`document.querySelector(".asking .doing p")?.textContent === "Listening"`);
    await says(browser, RESTS);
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
  await shows(browser, "1 new reply", "Outline", "More", "Versions", "Removed 1", "Clear all but kept", "Pause Exo");
  assert.ok(await browser.evaluate(`(({ width }) => width < 100)((() => { const words = document.createRange(); words.selectNodeContents(${named("Pause Exo")}); return words.getBoundingClientRect(); })())`), "the words of Pause Exo stand together");
  await press("Pause Exo");
  await shows(browser, "Resume Exo", "Outline", "More. Waiting there: 1 new reply");
  assert.ok(await browser.evaluate(`((mark) => mark.checkVisibility() && mark.getBoundingClientRect().width > 6)(${DOTS}.querySelector("span"))`), "a mark on the dots");
  // With a finger: her replies, from under the dots.
  await ann.tap(DOTS);
  await shows(browser, "Resume Exo", "Outline", "More. Waiting there: 1 new reply", "1 new reply", "Versions", "Removed 1", "Clear all but kept");
  const at = `((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })(${named("1 new reply")})`;
  await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await browser.evaluate(at)] });
  await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await browser.wait(`[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent.includes("Is this right?") && ((of) => of.top > 100 && of.bottom < innerHeight)(one.getBoundingClientRect()))`);
  await shows(browser, "Resume Exo", "Outline", "More");
  // By keys: the first of them has the focus; Escape leads back to the dots, from the list of removed lines too.
  await browser.evaluate(`${DOTS}.focus()`);
  await ann.press("Enter");
  await browser.wait(`${FOCUS} === "Versions"`);
  await ann.press("Escape");
  await shows(browser, "Resume Exo", "Outline", "More");
  assert.equal(await browser.evaluate(FOCUS), "More");
  await ann.press("Enter");
  await browser.wait(`${FOCUS} === "Versions"`);
  await ann.press("Tab");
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

void it("a paused surface says on a phone that Exo is paused, beside a button that reads Resume and is called Resume Exo; a wide bar has the whole name", { skip }, async (t) => {
  const { ann, browser, press } = await open(t, PHONE);
  await press("More");
  await press("Pause Exo");
  await says(browser, PAUSED);
  await browser.wait(named("Resume Exo"));
  const reads = () => browser.evaluate<string>(`${named("Resume Exo")}.innerText`);
  assert.equal(await reads(), "Resume");
  // The letters that are seen end before the dots that stand for the rest.
  const [end, room] = await browser.evaluate<readonly [number, number]>(`(() => {
    const say = document.querySelector(".exo-bar [role=status]"), seen = document.createRange();
    seen.setStart(say.firstChild, 0);
    seen.setEnd(say.firstChild, "Exo is paused.".length);
    return [seen.getBoundingClientRect().right, say.getBoundingClientRect().right - parseFloat(getComputedStyle(say).fontSize)];
  })()`);
  assert.ok(end <= room, `the sentence ends at ${String(end)}, the room at ${String(room)}`);
  await browser.size({ ...PHONE, width: 1100 });
  await browser.wait(`!${DOTS}`);
  assert.equal(await reads(), "Resume Exo");
  assert.deepEqual(ann.errors(), []);
});

void it("a tap on Find Exo, new replies or Resume while the whole words are open does what the button says", { skip }, async (t) => {
  const { ann, browser, press, replies } = await open(t, PHONE);
  /** Taps where the button stands, whatever lies over it. */
  const tapWithWordsOpen = async (name: string) => {
    await browser.wait(named(name));
    await press("Show all of it");
    await browser.wait(`${named("Show all of it")}.ariaExpanded === "true"`);
    const place = await browser.evaluate<{ x: number; y: number }>(`((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })(${named(name)})`);
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [place] });
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const { change } = await (await ann.page.server.client(exoOf(ann.session), context)).get(SurfaceActs, { session: ann.session }, context);
  const { revision } = await ann.exo.read();
  await change({ id: "write-far", round: 1, asked: { revision, edits: [{ ref: "l48", old: "Line", new: "Stop" }] } }, context);
  await tapWithWordsOpen("Find Exo");
  await browser.wait(`((one) => one.top > 100 && one.bottom < innerHeight)(document.querySelector('.b[data-id="l48"]').getBoundingClientRect())`);
  await replies.add("one", "l5", "Is this right?");
  await tapWithWordsOpen("1 new reply");
  await browser.wait(`[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent.includes("Is this right?"))`);
  await press("More");
  await press("Pause Exo");
  await says(browser, PAUSED);
  await tapWithWordsOpen("Resume Exo");
  await browser.wait(`document.querySelector(".exo-bar [role=status]").textContent !== ${JSON.stringify(PAUSED)}`);
  assert.deepEqual(ann.errors(), []);
});

void it("Pause held down in a wide bar while Bob pauses does not make Exo go on; the focus stays with it when she pauses by key", { skip }, async (t) => {
  const { ann, browser } = await open(t, { ...PHONE, width: 1100, phone: false });
  const bob = await ann.another("Bob");
  await bob.browser.size({ ...PHONE, width: 1100, phone: false });
  await browser.wait(named("Pause Exo"));
  const place = await browser.evaluate<{ x: number; y: number }>(`((one) => { const { left, top, width, height } = one.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })(${named("Pause Exo")})`);
  await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...place, button: "left", clickCount: 1 });
  await foldingOn(bob.browser).click(named("Pause Exo"));
  await browser.wait(named("Resume Exo"));
  await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...place, button: "left", clickCount: 1 });
  // What she did reached the others by the time that a line of hers does.
  await ann.putCaret("l0");
  await ann.typeEach("!");
  await bob.says("l0", "Line 0!");
  assert.deepEqual(await Promise.all([browser, bob.browser].map((one) => one.evaluate(`${named("Resume Exo")} !== undefined`))), [true, true], "still paused");
  await browser.evaluate(`${named("Resume Exo")}.focus()`);
  await ann.press("Enter");
  await browser.wait(`${FOCUS} === "Pause Exo"`);
  assert.deepEqual(ann.errors(), []);
});

void it("a panel that a wider page put away stays away when the page is narrow again", { skip }, async (t) => {
  const { ann, browser, press } = await open(t, PHONE);
  const isOpen = (name: string) => `${named(name)}?.ariaExpanded === "true"`;
  const wide = async (is: boolean) => {
    await browser.size({ ...PHONE, width: is ? 1100 : 390 });
    await browser.wait(`Boolean(${DOTS}) === ${String(!is)}`);
  };
  for (const name of ["More", "Show all of it"]) {
    await press(name);
    await browser.wait(isOpen(name));
    await wide(true);
    await press("Outline");
    await wide(false);
    await browser.wait(named(name));
    assert.deepEqual([await browser.evaluate(isOpen(name)), await browser.evaluate(isOpen("Outline"))], [false, true], name);
    await ann.press("Escape");
  }
  assert.deepEqual(ann.errors(), []);
});

void it("while the foot offers to put back what was cleared, a phone's bar has Put back first, before Resume, and the foot its words alone; a wide page has the button at the foot", { skip }, async (t) => {
  const { ann, browser, press } = await open(t, PHONE);
  const foot = () => browser.evaluate<string>(`[...document.querySelectorAll(".foot [role=status]")].map((one) => one.innerText.trim()).filter(Boolean).join()`);
  await press("More");
  await press("Pause Exo");
  await press("More");
  await press("Clear all but kept");
  await shows(browser, "Put the others back", "Outline", "More. Waiting there: Resume Exo");
  assert.equal(await browser.evaluate(`${named("Put the others back")}.innerText`), "Put back");
  assert.equal(await foot(), "Cleared everything that isn't kept.");
  await browser.size({ ...PHONE, width: 1100 });
  await browser.wait(`!${DOTS}`);
  assert.equal(await browser.evaluate(`${named("Put the others back")} === undefined`), true, "not in a wide bar");
  assert.match(await foot(), /Put the others back$/);
  await browser.size(PHONE);
  await press("Put the others back");
  await browser.wait(`document.querySelectorAll(".sheet .b:not(.blank)").length === ${String(LINES.length)}`);
  // The page went to the lines that are back.
  await shows(browser, "Resume Exo", "Outline", "More");
  assert.equal(await foot(), "");
  assert.deepEqual(ann.errors(), []);
});

for (const [name, key] of [["Enter", { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }], ["Space", { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " }]] as const)
  void it(`${name} held down on the three dots opens the menu and presses nothing in it; pressed anew it does`, { skip }, async (t) => {
    const { ann, browser } = await open(t, PHONE);
    const down = (autoRepeat: boolean) => browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key, autoRepeat });
    const up = () => browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: key.key, code: key.code, windowsVirtualKeyCode: key.windowsVirtualKeyCode });
    await browser.wait(DOTS);
    await browser.evaluate(`${DOTS}.focus()`);
    await down(false);
    // Enter presses as it goes down, Space when it comes up.
    if (name === "Enter") await browser.wait(`${FOCUS} === "Versions"`);
    for (let n = 0; n < 3; n++) await down(true);
    await up();
    await browser.wait(`${FOCUS} === "Versions"`);
    await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
    await shows(browser, "Outline", "More", "Versions", "Clear all but kept", "Pause Exo");
    assert.equal(await browser.evaluate(`document.querySelectorAll(".sheet .b:not(.blank)").length`), LINES.length);
    assert.equal(await browser.evaluate(LIST), false);
    await down(false);
    await up();
    await browser.wait(LIST);
    assert.deepEqual(ann.errors(), []);
  });

/** One press at a place, by hand; to the browser each is the first there: a phone may count a second no other way. `at`: when it was made, in seconds since 1970, however late the browser is told. */
const pressAt = async (browser: Browser, by: "finger" | "mouse", place: { readonly x: number; readonly y: number }, at?: number) => {
  const time = at !== undefined && { timestamp: at };
  if (by === "finger") {
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [place], ...time });
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], ...time });
  } else for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1, ...time });
};
/** Keeps from now on when each press was made, by the browser's own time of it. */
const HEARS_PRESSES = `void (window.presses = [], window.addEventListener("click", ({ timeStamp }) => { presses.push(timeStamp); }, true))`;

for (const by of ["finger", "mouse"] as const) void it(`the second press of a quick two on Put back is none on Resume, which comes to its place; a press later is: by ${by}`, { skip }, async (t) => {
  const { ann, browser, press } = await open(t, PHONE);
  await press("More");
  await press("Pause Exo");
  await press("More");
  await press("Clear all but kept");
  await browser.wait(named("Put the others back"));
  // Where both of them stand.
  const place = await browser.evaluate<{ x: number; y: number }>(`((one) => { const { right, top, height } = one.getBoundingClientRect(); return { x: right - 12, y: top + height / 2 }; })(${named("Put the others back")})`);
  await browser.evaluate(HEARS_PRESSES);
  await pressAt(browser, by, place);
  await browser.wait(`${named("Resume Exo")}?.contains(document.elementFromPoint(${String(place.x)}, ${String(place.y)}))`);
  // 300 ms after the first by the browser's own time of a press: a slow machine makes it no later.
  await pressAt(browser, by, place, await browser.evaluate<number>(`new Promise((done) => setTimeout(() => { done((performance.timeOrigin + presses[0] + 300) / 1000); }, presses[0] + 300 - performance.now()))`));
  // A resume of hers would be there before a line she writes after it.
  await browser.wait(`document.querySelectorAll(".sheet .b:not(.blank)").length === ${String(LINES.length)}`);
  await ann.putCaret("l0");
  await ann.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("l0")?.words[""], "Line 0!"); });
  assert.equal(await browser.evaluate(`${named("Resume Exo")} !== undefined`), true, "still paused");
  const [first = 0, ...later] = await browser.evaluate<readonly number[]>("presses.slice(0, 2)");
  assert.deepEqual(later.map((at) => Math.round(at - first)), [300]);
  await browser.evaluate("new Promise((done) => setTimeout(done, 600))");
  await press("Resume Exo");
  await browser.wait(`${named("Resume Exo")} === undefined`);
  assert.deepEqual(ann.errors(), []);
});

/** From the page's first moment, to hear before Pi Roam does: once `rowWaits` is set, the answer that tells what Exo's round did waits for `letRow`. */
const HOLDS_ROW = `{
  const late = [];
  window.WebSocket = class extends WebSocket {
    constructor(...to) {
      super(...to);
      this.addEventListener("message", (event) => {
        if (window.rowWaits === undefined || !/"rounds":\\[\\d+\\],"blocks":\\[\\{/.test(typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data))) return;
        event.stopImmediatePropagation();
        window.rowWaits = late.push([this, event.data]);
      });
    }
  };
  window.letRow = () => { window.rowWaits = undefined; for (const [one, data] of late.splice(0)) one.dispatchEvent(new MessageEvent("message", { data })); };
}`;
const ROW = `document.querySelector(".sheet > .batch") !== null`;
for (const { what, kept, down } of [{ what: "all lines", kept: [], down: 0 }, { what: "the lines around a kept one", kept: ["l30"], down: 0 }, { what: "all lines, to one who scrolls down before the row is there", kept: [], down: 300 }])
  void it(`Put back brings ${what}, then the row over them: neither scrolls the page nor moves what stands in it`, { skip }, async (t) => {
    const { ann, his, browser, press } = await open(t, PHONE);
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: HOLDS_ROW });
    await browser.reload();
    for (const ref of kept) assert.ok((await his.act({ do: "keep", ref, keep: "words" })).ok);
    await browser.wait(DOTS);
    await press("More");
    await press("Clear all but kept");
    await browser.wait(`${named("Put the others back")} && document.querySelectorAll(".sheet .b:not(.blank, .unseen)").length === ${String(kept.length)} && !(${ROW})`);
    /** How far the page is scrolled, where the bar stands, and the line under the eye of one who is further down. */
    const stands = () => browser.evaluate<readonly number[]>(`((bar) => {
      let page = bar.parentElement;
      while (page !== null && !(page.scrollHeight > page.clientHeight && /auto|scroll/.test(getComputedStyle(page).overflowY))) page = page.parentElement;
      return [${down === 0 ? "(page ?? document.documentElement).scrollTop, " : ""}bar.getBoundingClientRect().top${down === 0 ? "" : `, document.querySelector('.b[data-id="l12"]').getBoundingClientRect().top`}].map(Math.round);
    })(document.querySelector(".exo-bar"))`);
    const before = down === 0 ? await stands() : [];
    await browser.evaluate("window.rowWaits = 0");
    await press("Put the others back");
    await browser.wait(`window.rowWaits > 0 && document.activeElement.matches('.b[data-id="plan"] .txt')`);
    if (down > 0) await browser.evaluate(`document.querySelector('.b[data-id="l12"]').scrollIntoView({ block: "center" })`);
    const back = await stands();
    if (down === 0) assert.deepEqual(back, before, "the lines are back");
    assert.equal(await browser.evaluate(ROW), false);
    await browser.evaluate("window.letRow()");
    await browser.wait(ROW);
    await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
    assert.deepEqual(await stands(), back, "the row is there");
    assert.deepEqual(ann.errors(), []);
  });

void it("one who taps on is heard: after Put back a press at 200 ms is none on Resume, one at 600 ms is", { skip }, async (t) => {
  const { ann, browser, press } = await open(t, PHONE);
  await press("More");
  await press("Pause Exo");
  await press("More");
  await press("Clear all but kept");
  await browser.wait(named("Put the others back"));
  const place = await browser.evaluate<{ x: number; y: number }>(`((one) => { const { right, top, height } = one.getBoundingClientRect(); return { x: right - 12, y: top + height / 2 }; })(${named("Put the others back")})`);
  await browser.evaluate(HEARS_PRESSES);
  /** Presses Resume where it stands now, that long after Put back by the browser's own time of a press: a slow machine makes it no later. */
  const pressResume = async (ms: number) => {
    const { at, ...now } = await browser.evaluate<{ x: number; y: number; at: number }>(`new Promise((done) => setTimeout(() => {
      const { right, top, height } = ${named("Resume Exo")}.getBoundingClientRect();
      done({ x: right - 12, y: top + height / 2, at: (performance.timeOrigin + presses[0] + ${String(ms)}) / 1000 });
    }, presses[0] + ${String(ms)} - performance.now()))`);
    await pressAt(browser, "mouse", now, at);
  };
  await pressAt(browser, "mouse", place);
  // The lines are back, with the row over them and the cursor in one.
  await browser.wait(`document.querySelector(".sheet > .batch") !== null && document.activeElement.matches(".sheet .txt")`);
  await pressResume(200);
  // A resume of hers would be there before a line she writes after it.
  await ann.putCaret("l0");
  await ann.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("l0")?.words[""], "Line 0!"); });
  assert.equal(await browser.evaluate(`${named("Resume Exo")} !== undefined`), true, "still paused");
  await pressResume(590);
  const [first = 0, ...later] = await browser.evaluate<readonly number[]>("presses");
  assert.deepEqual(later.map((at) => Math.round(at - first)), [200, 590]);
  await browser.wait(`${named("Resume Exo")} === undefined`);
  assert.deepEqual(ann.errors(), []);
});

void it("on a phone New replies, once all are read, gives its place to Find Exo or Resume; two quick presses lead to the replies alone, a press later is one on Find Exo", { skip }, async (t) => {
  const { ann, browser, press, replies } = await open(t, PHONE);
  await browser.wait(named("Outline"));
  const { change } = await (await ann.page.server.client(exoOf(ann.session), context)).get(SurfaceActs, { session: ann.session }, context);
  await change({ id: "far", round: 1, asked: { revision: (await ann.exo.read()).revision, edits: [{ ref: "l49", old: "Line", new: "Stop" }] } }, context);
  await shows(browser, "Find Exo", "Outline", "More");
  await replies.add("one", "l22", "Is this right?");
  await shows(browser, "1 new reply", "Outline", "More. Waiting there: Find Exo");
  // Down the surface the bar stands still at the top.
  await browser.evaluate(`document.querySelector('.b[data-id="l20"]').scrollIntoView({ block: "center" })`);
  const place = await browser.evaluate<{ x: number; y: number }>(`((one) => { const { right, top, height } = one.getBoundingClientRect(); return { x: right - 12, y: top + height / 2 }; })(${named("1 new reply")})`);
  const isReplyInSight = `[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent.includes("Is this right?") && ((of) => of.top > 40 && of.bottom < innerHeight)(one.getBoundingClientRect()))`;
  for (let n = 0; n < 2; n++) await pressAt(browser, "finger", place);
  await browser.wait(isReplyInSight);
  await shows(browser, "Find Exo", "Outline", "More");
  await browser.evaluate("new Promise((done) => setTimeout(done, 300))");
  assert.equal(await browser.evaluate(isReplyInSight), true, "the reply stays in sight");
  await shows(browser, "Find Exo", "Outline", "More");
  await press("More");
  await press("Pause Exo");
  await shows(browser, "Resume Exo", "Outline", "More. Waiting there: Find Exo");
  await press("Resume Exo");
  await shows(browser, "Find Exo", "Outline", "More");
  await pressAt(browser, "finger", place);
  await browser.wait(`((at) => at.top > 40 && at.bottom < innerHeight)(document.querySelector('.b[data-id="l49"]').getBoundingClientRect())`);
  assert.deepEqual(ann.errors(), []);
});

void it("rule: beside Exo's sidebar at 1100 every button there can be stands in the row and none over its edge; Pause and Resume are short there, and keep their names", { skip }, async (t) => {
  // The page has an edge of 16px at each side: the bar is as wide as beside the sidebar of Exo's app at 1100.
  const ann = await openSurface([], { width: 892, height: 800, phone: false });
  t.after(() => ann.close());
  const { browser, page: { server, as } } = ann;
  const mine = await versionsPage(server, as, ann.session), hands = versionsOn(browser), { barHas } = keepingOn(browser);
  done(await mine.act(...LINES));
  versionNamed(await mine.finish("first"));
  done(await mine.act(line("late", "Added since")));
  versionNamed(await mine.finish("second"));
  await ann.upToDate();
  await hands.look(`added ${String(LINES.length)} blocks`);
  await hands.press("Bring this version back");
  await barHas("Undo", true);
  const bob = await personAt(server, "Bob");
  const replies = await commenter(server, ann.session, bob);
  await replies.add("r0", "l44", "Is this right?");
  await barHas("1 new reply", true);
  const { revision } = await (await clientOf(server, bob, ann.session, context, "their page")).read();
  await (await (await server.client(exoOf(ann.session), context)).get(SurfaceActs, { session: ann.session }, context)).change({ id: "write", round: 1, asked: { revision, edits: [{ ref: "l49", old: "Line", new: "Stop" }] } }, context);
  await barHas("Find Exo", true);
  const row = async (last: string, reads: string, news = "1 new reply") => {
    await shows(browser, "Undo", news, "Find Exo", "Outline", "Versions", "Removed 1", "Clear all but kept", last);
    assert.deepEqual(await browser.evaluate(`((bar) => {
      const all = [...bar.querySelectorAll("button")].filter((one) => one.checkVisibility({ opacityProperty: true }) && one.ariaLabel !== "Show all of it"), { right } = bar.getBoundingClientRect();
      return [bar.offsetWidth, all.at(-1).innerText, all.filter((one) => one.getBoundingClientRect().right > right).map((one) => one.innerText)];
    })(document.querySelector(".exo-bar"))`), [860, reads, []]);
  };
  await row("Pause Exo", "Pause");
  await foldingOn(browser).click(named("Pause Exo"));
  await row("Resume Exo", "Resume");
  await foldingOn(browser).click(named("Resume Exo"));
  for (let n = 1; n < 12; n++) await replies.add(`r${String(n)}`, "l44", "Is this right?");
  await row("Pause Exo", "Pause", "12 new replies");
  await foldingOn(browser).click(named("Pause Exo"));
  await row("Resume Exo", "Resume", "12 new replies");
  assert.deepEqual(ann.errors(), []);
});
