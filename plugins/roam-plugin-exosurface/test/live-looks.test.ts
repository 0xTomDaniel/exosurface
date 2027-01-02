// When the open page asks for Exo's look, and what it says of it, in real browsers on a real Pi Roam server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { changesIn } from "../demo/itinerary.ts";
import { asleep } from "../demo/saved-surface.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import type { InputBlock } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { pageClock } from "./page-clock.ts";
import { storedTurns } from "./stored.ts";

const openSurface = await oneServer(undefined, { hasModel: true });
const line = (ref: string, words: string, before: string | null = null) => insert(ref, plain, { "": words }, null, before);
type Surface = Awaited<ReturnType<typeof openSurface>>;
type Hands = Pick<Surface, "browser">;

/** What the status line says, within 20 s; an error on the page ends it at once, by its own words. */
async function says({ browser }: Hands, words: string): Promise<void> {
  for (const end = Date.now() + 20_000; ;) {
    const now = await browser.evaluate<string | undefined>(`document.querySelector(".exo-bar [role=status]")?.textContent`);
    assert.deepEqual(browser.errors, [], "errors on the page");
    if (now === words) return;
    if (Date.now() > end) assert.fail(`the status line says ${JSON.stringify(now)}, not ${JSON.stringify(words)}`);
    await sleep(50);
  }
}
const RESTS = "Exo can edit here. A purple edge marks its changes.";
/** Exo's own line above its circle, null when there is none, and what a screen reader was told of Exo there. */
const LINE = `[document.querySelector(".asking .doing>p")?.textContent ?? null, document.querySelector(".asking .doing>[role=status]").textContent]`;
const lineIs = async ({ browser }: Hands, words: string | null) => {
  const wanted = JSON.stringify([words, ""]);
  for (const end = Date.now() + 10_000; ;) {
    const now = JSON.stringify(await browser.evaluate(LINE));
    if (now === wanted) return;
    if (Date.now() > end) assert.fail(`the line and what is heard of it: ${now}, not ${wanted}`);
    await sleep(20);
  }
};
const press = ({ browser }: Hands, words: string) => browser.evaluate(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === ${JSON.stringify(words)}).click()`);
/** The blocks each act kept for Exo tells as changed. */
const asked = ({ page, session }: Surface) => storedTurns(page.server.dataDir, session).map((words) => changesIn(words).map(({ ref }) => ref));
async function untilAsked(surface: Surface, count: number): Promise<void> {
  for (const end = Date.now() + 20_000; asked(surface).length < count;) {
    assert.deepEqual(surface.errors(), [], "errors on the page or the server");
    if (Date.now() > end) assert.fail(`${String(count)} acts kept for Exo within 20 s; the page shows: ${await surface.words()}`);
    await sleep(50);
  }
}
// Longer than the pause after a changed line is left (2.5 s).
const LEFT = 3500;
/** Until the server has taken a letter that the page sent after all it did before: an act for Exo would be kept by then. */
async function untilTaken(surface: Surface, ref: string): Promise<void> {
  await surface.putCaret(ref);
  const words = (await surface.exo.read()).blocks.find((block) => block.ref === ref)?.words[""] ?? "";
  await surface.typeEach(".");
  await surface.saved((blocks) => { assert.equal(blocks.get(ref)?.words[""], `${words}.`); });
}

void it("shared-page#acceptance-pause: one person pauses Exo for both; what is changed meanwhile is asked neither then nor on resuming", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")]);
  try {
    const { pass } = await pageClock(surface.browser);
    const bob = await surface.another("Bob");
    await says(surface, "Exo can edit here. A purple edge marks its changes.");
    await press(bob, "Pause Exo");
    await Promise.all([surface, bob].map((one) => says(one, "Exo is paused. It still answers when you write @Exo.")));
    await surface.putCaret("b1");
    await surface.typeEach(" bags");
    await surface.putCaret("b2");
    await bob.says("b1", "pack bags");
    await pass(LEFT);
    assert.deepEqual(asked(surface), []);

    await press(surface, "Resume Exo");
    await Promise.all([surface, bob].map((one) => says(one, "Exo can edit here. A purple edge marks its changes.")));
    await pass(LEFT);
    assert.deepEqual(asked(surface), []);
    await surface.typeEach(" hotel");
    await surface.putCaret("b1");
    await pass(LEFT);
    await untilAsked(surface, 1);
    assert.deepEqual(asked(surface), [["b2"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-look-waits: at half a sentence the page waits, and asks once for all when the line is left", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")]);
  try {
    const { pass } = await pageClock(surface.browser);
    await surface.putCaret("b2");
    await surface.typeEach(" hotel");
    await surface.putCaret("b1");
    await surface.typeEach(" bags and");
    await lineIs(surface, "Listening");
    await pass(8000); // Longer than the pause on a whole thought (6 s).
    assert.deepEqual(asked(surface), []);
    await lineIs(surface, "Listening");
    await says(surface, RESTS);
    await surface.putCaret("b2");
    await pass(LEFT);
    await untilAsked(surface, 1);
    await pass(LEFT);
    await untilTaken(surface, "b2");
    assert.deepEqual(asked(surface), [["b1", "b2"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-look-sentence: after a full stop Exo looks within 5 seconds, and not after 3.5; without one not after 5, but after 6", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")]);
  try {
    const { pass } = await pageClock(surface.browser, true);
    await surface.putCaret("b1");
    await surface.typeEach(" bags.");
    await pass(3500);
    await lineIs(surface, "Listening");
    assert.deepEqual(asked(surface), []);
    await pass(1500);
    await untilAsked(surface, 1);
    await surface.putCaret("b2");
    await surface.typeEach(" hotel");
    await surface.says("b2", "book hotel");
    await pass(5000);
    await surface.browser.wait(`document.querySelector(".asking .doing>p")?.textContent === "Listening"`);
    assert.deepEqual(asked(surface), [["b1"]]);
    await pass(1000);
    await untilAsked(surface, 2);
    assert.deepEqual(asked(surface), [["b1"], ["b2"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: a tick, a time and a new line are finished changes, told once and together; a tick taken back is none", { skip }, async () => {
  const input = (ref: string, value: InputBlock["value"], words: string) => insert(ref, { type: "input", text: true, value }, { "": words });
  const surface = await openSurface([input("todo", { holds: "check", value: false }, "Pack bags"), input("time", { holds: "time", value: "09:00" }, "Leave"), line("b1", "pack")]);
  try {
    const { pass } = await pageClock(surface.browser);
    await surface.tick("todo");
    await surface.values({ todo: true });
    await surface.tick("todo");
    await surface.values({ todo: false });
    await pass(LEFT);
    assert.deepEqual(asked(surface), []);
    await surface.putCaret("b1");
    await surface.press("Enter");
    await surface.typeEach("milk");
    await surface.tick("todo");
    await surface.fill("time", "2pm", "Enter");
    await pass(LEFT);
    await untilAsked(surface, 1);
    await pass(LEFT);
    await untilTaken(surface, "b1");
    const [refs = [], ...more] = asked(surface);
    const [made, ...others] = refs.filter((ref) => !["todo", "time"].includes(ref));
    assert.deepEqual([refs.slice(0, 2), others, more], [["todo", "time"], [], []]);
    await surface.says(made ?? "", "milk");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: Enter inside a line tells both of its parts, once; Backspace that joins them again before the look tells nothing", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack bags"), line("b2", "book")]);
  try {
    const { pass } = await pageClock(surface.browser);
    await surface.putCaret("b1", 4);
    await surface.press("Enter");
    await surface.says("b1", "pack");
    await surface.press("Backspace");
    await surface.says("b1", "pack bags");
    await surface.putCaret("b2");
    await pass(LEFT);
    assert.deepEqual(asked(surface), []);
    await surface.putCaret("b1", 4);
    await surface.press("Enter");
    await surface.says("b1", "pack");
    await surface.putCaret("b2");
    const left = Date.now();
    // This once the page's clock goes on by itself.
    await untilAsked(surface, 1);
    assert.ok(Date.now() - left > 2000, "after the pause, not at once");
    await pass(LEFT);
    await untilTaken(surface, "b2");
    const [[first, made = "", ...others] = [], ...more] = asked(surface);
    assert.deepEqual([first, others, more], ["b1", [], []]);
    await surface.says(made, " bags");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-typing-still: two lines Exo adds above leave the caret and the line where they are on the screen", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("b1", "pack"), line("two", "last")]);
  try {
    await surface.putCaret("b1");
    await surface.typeEach(" ba");
    const top = () => surface.browser.evaluate<number>(`document.querySelector('.b[data-id="b1"]').getBoundingClientRect().top`);
    const before = await top();
    assert.ok((await surface.exo.act(line("new1", "from Exo", "one"), line("new2", "from Exo too", "b1"))).ok);
    await surface.says("new2", "from Exo too");
    assert.ok(Math.abs((await top()) - before) <= 1, `${String(before)}, then ${String(await top())}`);
    await surface.typeEach("gs");
    assert.equal(await surface.caret(), "b1: pack bags|");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const size of [NARROW, WIDE])
  void it(`from the first letter Exo's own line says Listening, once, and the bar what it says at rest; no line moves, also with the field open, ${String(size.width)} wide`, { skip }, async () => {
    const surface = await openSurface([line("b1", "pack"), line("b2", "book")], size);
    const { browser } = surface;
    try {
      await says(surface, RESTS);
      await surface.putCaret("b2");
      const stands = () => browser.evaluate(`[...document.querySelectorAll(".exo-bar, .sheet .b")].map((one) => { const { top, height } = one.getBoundingClientRect(); return [top, height]; })`);
      const before = await stands();
      await lineIs(surface, null);
      // Each time the line itself comes, goes or says something else.
      await browser.evaluate(`{ window.lines = []; new MutationObserver(() => { const now = document.querySelector(".asking .doing>p")?.textContent ?? null; if (window.lines.at(-1) !== now) window.lines.push(now); }).observe(document.querySelector(".asking .doing"), { subtree: true, childList: true, characterData: true }); }`);
      await surface.typeEach(" a room and");
      await lineIs(surface, "Listening");
      await says(surface, RESTS);
      assert.deepEqual([await stands(), await browser.evaluate("window.lines")], [before, ["Listening"]]);
      // She goes to the field: the line stands above it until the look begins.
      await browser.evaluate(`document.querySelector(".asking .go").click()`);
      await browser.wait(`document.activeElement.matches(".asking textarea") && document.querySelector(".asking .box").getAnimations().length === 0`);
      assert.equal(await browser.evaluate(`((line, box) => line === undefined || line.bottom <= box.top)(document.querySelector(".asking .doing>p")?.getBoundingClientRect(), document.querySelector(".asking .box").getBoundingClientRect())`), true);
      await untilAsked(surface, 1);
      const lines = await browser.evaluate<readonly (string | null)[]>("window.lines");
      assert.deepEqual(lines.slice(0, 2), ["Listening", "Looking at your change"], "it goes over into the look, with no gap");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("Listening goes when what was typed is taken out again, and never stands while Exo is paused, nor on another's page", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("b1");
    await surface.typeEach("ed");
    await lineIs(surface, "Listening");
    await bob.says("b1", "packed");
    assert.equal(await bob.browser.evaluate(`document.querySelector(".asking .doing>p")`), null);
    await surface.press("Backspace");
    await surface.press("Backspace");
    await surface.says("b1", "pack");
    await lineIs(surface, null);
    await surface.typeEach("ed");
    await lineIs(surface, "Listening");
    await press(bob, "Pause Exo");
    await lineIs(surface, null);
    await surface.typeEach(" bags");
    await bob.says("b1", "packed bags");
    await lineIs(surface, null);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("for a person who may edit no more nothing listens and no look is asked for; what they finished before goes with one look once they may again", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")]);
  try {
    const bob = await surface.another("Bob");
    const { pass } = await pageClock(bob.browser);
    await bob.putCaret("b1");
    await bob.typeEach(" bags and");
    await surface.says("b1", "pack bags and");
    await lineIs(bob, "Listening");
    await surface.role(bob, "viewer");
    await lineIs(bob, null);
    await pass(20_000);
    await lineIs(bob, null);
    assert.deepEqual(asked(surface), []);
    await surface.role(bob, "editor");
    await bob.putCaret("b2");
    await untilAsked(surface, 1);
    await pass(20_000);
    assert.deepEqual(asked(surface), [["b1"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** Whether Exo's session has a worker. */
const isAwake = async ({ page, session }: Surface) => Object.hasOwn(await page.server.workers(context), session);
/** Until it has one. */
async function awake(surface: Surface): Promise<void> {
  for (const end = Date.now() + 10_000; !(await isAwake(surface));) {
    if (Date.now() > end) assert.fail("Exo's worker sleeps on");
    await sleep(50);
  }
}
void it("rule: while Exo listens to what a person types its worker is awake, and sleeps again once nothing waits, a request stands unsent for 15 s, or the person may edit no more; paused, a letter wakes nothing", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")]);
  try {
    const bob = await surface.another("Bob");
    const { pass } = await pageClock(bob.browser);
    await asleep(surface.page.server, surface.session);
    await bob.putCaret("b1");
    await bob.typeEach(" a");
    await lineIs(bob, "Listening");
    await awake(surface);
    for (let n = 0; n < 2; n++) await bob.press("Backspace");
    await lineIs(bob, null);
    await asleep(surface.page.server, surface.session);

    // A request that stands unsent in the line: it is listened to as long as half a sentence.
    await bob.typeEach(" @Exo");
    await lineIs(bob, "Listening");
    await awake(surface);
    await pass(16_000);
    await lineIs(bob, null);
    await asleep(surface.page.server, surface.session);
    await bob.typeEach(" find");
    await lineIs(bob, "Listening");
    await awake(surface);
    for (let left = " @Exo find".length; left > 0; left--) await bob.press("Backspace");
    await asleep(surface.page.server, surface.session);

    await bob.typeEach(" and");
    await awake(surface);
    await surface.role(bob, "viewer");
    await lineIs(bob, null);
    await asleep(surface.page.server, surface.session);
    await surface.role(bob, "editor");
    await awake(surface);
    await press(surface, "Pause Exo");
    await lineIs(bob, null);
    await asleep(surface.page.server, surface.session);
    await bob.putCaret("b2");
    await bob.typeEach(" hotel");
    await surface.says("b2", "book hotel");
    await pass(20_000);
    // A worker that was woken starts by the server's clock, which the page's does not move.
    await sleep(2000);
    assert.equal(await isAwake(surface), false);
    assert.deepEqual(asked(surface), []);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: a block menu that stays open holds the line and the worker for 15 s after the last change, and what was changed is looked at once it is closed", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")], WIDE);
  try {
    const { pass } = await pageClock(surface.browser);
    await asleep(surface.page.server, surface.session);
    await surface.putCaret("b1");
    await surface.typeEach(" and");
    await lineIs(surface, "Listening");
    await awake(surface);
    await handleOn(surface.browser).press("b2");
    await surface.browser.wait(`document.querySelector("[role=menu]") !== null`);
    await pass(14_000);
    await lineIs(surface, "Listening");
    await pass(3000);
    await lineIs(surface, null);
    await asleep(surface.page.server, surface.session);
    await pass(60_000);
    assert.deepEqual(asked(surface), []);
    assert.equal(await surface.browser.evaluate(`document.querySelector("[role=menu]") !== null`), true, "the menu is open still");
    await surface.press("Escape");
    await pass(2000);
    await untilAsked(surface, 1);
    assert.deepEqual(asked(surface), [["b1"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: while a person writes to Exo in its field its worker is awake, until 15 s after the last letter, and the line says nothing of it; a comment wakes nothing", { skip }, async () => {
  const surface = await openSurface([line("b1", "pack"), line("b2", "book")]);
  const press = async (label: string) => {
    const button = `document.querySelector('button[aria-label="${label}"]')`;
    await surface.browser.wait(`${button} !== null`);
    await surface.browser.evaluate(`${button}.click()`);
    await surface.browser.wait(`document.activeElement.matches(".asking textarea")`);
  };
  try {
    const { pass } = await pageClock(surface.browser);
    await says(surface, RESTS);
    await asleep(surface.page.server, surface.session);
    await press("Comment on book");
    await surface.typeEach("Which");
    assert.equal(await surface.browser.evaluate("document.activeElement.value"), "Which");
    await sleep(2000);
    assert.equal(await isAwake(surface), false, "a comment woke it");
    await surface.press("Escape");

    await press("Ask Exo");
    await surface.typeEach("Find");
    await awake(surface);
    await lineIs(surface, null);
    await pass(16_000);
    await asleep(surface.page.server, surface.session);
    await surface.typeEach(" a");
    await awake(surface);
    for (let left = "Find a".length; left > 0; left--) await surface.press("Backspace");
    await asleep(surface.page.server, surface.session);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
