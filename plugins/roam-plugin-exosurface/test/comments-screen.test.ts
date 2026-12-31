// The comments of a surface, and what is pressed on it while an answer is still on its way, on the screens of two people, in real
// browsers on a real Pi Roam server; only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { PRESS } from "../demo/estimate.ts";
import { changesIn } from "../demo/itinerary.ts";
import { wordsOf } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { commentedServer, commenter, screenOf } from "./comments/screen.ts";
import { everyKind, insert, plain } from "./every-kind.ts";
import { storedTurns } from "./stored.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let running: Awaited<ReturnType<typeof commentedServer>>;
let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: typeof ann;
let cat: typeof ann;
if (skip === false) {
  // Not in a hook, whose time is the first test's: the start, and the first page, are slow.
  running = await commentedServer();
  after(() => running.close());
  server = running.server;
  [ann, bob, cat] = [await personAt(server, "Ann"), await personAt(server, "Bob"), await personAt(server, "Cat")];
  await (await open()).close();
}

/** A surface of three lines, open at Ann's and, asked for, at Bob's. */
async function open(alsoBob = false) {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("dinner", plain, { "": "Dinner at eight" }), insert("tea", plain, { "": "Tea at five" }))).ok);
  return onScreens(session, exo, alsoBob);
}
async function onScreens(session: SessionId, exo: Awaited<ReturnType<typeof clientOf>>, alsoBob: boolean, viewport?: Parameters<typeof screenOf>[3]) {
  const hers = await screenOf(server, ann, session, viewport);
  const his = alsoBob ? await screenOf(server, bob, session, viewport) : undefined;
  return {
    session, exo, hers,
    his: his ?? hers,
    /** Comments of Cat, who has no screen here. */
    cat: await commenter(server, session, cat),
    close: async () => {
      const errors = [hers, his].flatMap((one) => one?.errors() ?? []);
      await hers.close();
      await his?.close();
      assert.deepEqual(errors, []);
    },
  };
}

void it("shared-page#acceptance-comment-button, -comment-send: Comment opens the field with a pill that names the line, and sends nothing; two lines sent with Enter are one comment, at the other person's at once", { skip }, async () => {
  const { hers, his, exo, close } = await open(true);
  try {
    await hers.click("Comment on Lunch at one");
    await hers.boxIs("Comment on “Lunch at one”");
    assert.deepEqual([await hers.box(), (await hers.under()).about, await hers.texts(), await his.marks("lunch")], [{ pill: "Comment on “Lunch at one”", words: "", focused: true }, ["lunch"], [], ""]);
    await hers.type("Does one work?");
    await hers.shiftEnter();
    await hers.type("Or two?");
    await hers.enter();
    await hers.shows("You: Does one work?\nOr two?");
    await his.marked("lunch", "1 new 1");
    await hers.marked("lunch", "1");
    assert.deepEqual([await hers.box(), await hers.under()], [null, { after: "lunch", about: ["lunch"] }]);
    assert.equal((await exo.read()).blocks.find(({ ref }) => ref === "lunch")?.words[""], "Lunch at one");
    await his.click("Comments on Lunch at one, 1 new");
    await his.shows("Ann: Does one work?\nOr two?New");
    await his.click("Reply");
    await his.type("Exo, what do you say?");
    await his.enter();
    await hers.shows("You: Does one work?\nOr two?", "Bob: Exo, what do you say?New", "Exo: Two is better.New");
    await his.click("Resolve this thread");
    await his.shows();
    await hers.waitFor("Reopen this thread");
    await hers.click("Reopen this thread");
    await his.marked("lunch", "3");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comment-restore: unfinished words for one of two threads are in the field for that thread only, and there after a reload", { skip }, async () => {
  const { hers, cat, close } = await open();
  const food = { pill: "Reply to “Food?”", words: "Soup, and", focused: true };
  try {
    await cat.add("1", "lunch", "Food?");
    await cat.add("2", "lunch", "Drinks?");
    await hers.marked("lunch", "2 new 2");
    await hers.click("Comments on Lunch at one, 2 new");
    await hers.click("Reply: Drinks?");
    await hers.boxIs("Reply to “Drinks?”");
    await hers.click("Reply: Food?");
    await hers.type("Soup, and");
    // Read after half a second: until then a comment is marked as new.
    await hers.marked("lunch", "2");
    await hers.click("Reply: Drinks?");
    assert.deepEqual(await hers.box(), { pill: "Reply to “Drinks?”", words: "", focused: true });
    await hers.shows("Cat: Food?", "Cat: Drinks?");
    await hers.click("Reply: Food?");
    assert.deepEqual(await hers.box(), food);
    await hers.reload();
    await hers.click("Unsent comment on Lunch at one");
    assert.deepEqual(await hers.box(), food);
    await hers.shows("Cat: Food?", "Cat: Drinks?");
    await hers.enter();
    await hers.shows("Cat: Food?", "You: Soup, and", "Cat: Drinks?");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comment-draft-resolve, -comment-reply-reopens, -resolve-one, -resolve-last, -reopen", { skip }, async () => {
  const { hers, cat, close } = await open();
  try {
    await cat.add("1", "lunch", "Food?");
    await hers.marked("lunch", "1 new 1");
    await hers.click("Comments on Lunch at one, 1 new");
    await hers.click("Reply");
    await hers.noted(null);
    await hers.type("Not yet");
    await hers.click("Resolve this thread");
    await hers.noted("This thread is resolved.", "Reply and reopen");
    assert.deepEqual([await hers.box(), await hers.texts(), await hers.browser.evaluate(`document.querySelector(".asking .take-off")`)], [{ pill: "Reply to “Food?”", words: "Not yet", focused: true }, ["Cat: Food?New"], null]);
    await hers.click("Reply and reopen");
    await hers.boxIs(null);
    await hers.shows("Cat: Food?", "You: Not yet");
    await hers.waitFor("Resolve this thread");

    await cat.add("2", "lunch", "Drinks?");
    await hers.marked("lunch", "3 new 1");
    await hers.click("Resolve this thread");
    await hers.shows("Resolved by you · Food?", "Cat: Drinks?");
    assert.equal(await hers.box(), null);
    await hers.click("Reply: Drinks?");
    await hers.click("Resolve this thread");
    await hers.boxIs(null);
    await hers.shows();
    await hers.marked("lunch", "");
    await hers.click("Comment on Lunch at one, 2 resolved");
    await hers.shows("Resolved by you · Food?", "Resolved by you · Drinks?");
    await hers.click("Resolved by you: Food?");
    await hers.shows("Cat: Food?", "You: Not yet", "Resolved by you · Drinks?");
    assert.ok(await hers.has("Reopen this thread"));
    assert.equal((await hers.box())?.pill, "Comment on “Lunch at one”", "reading an old thread leaves the new comment as it is");
  } finally {
    await close();
  }
});

for (const viewport of [WIDE, NARROW]) void it(`shared-page#acceptance-comment-send: ${String(viewport.width)} pixels wide, all of the field is on the screen and grows upward with its words, also over a phone's keyboard, and its buttons are reached by Tab`, { skip }, async () => {
  const { hers, cat, close } = await open();
  try {
    await cat.add("1", "lunch", "Food?");
    await hers.browser.size(viewport);
    await hers.marked("lunch", "1 new 1");
    await hers.click("Comments on Lunch at one, 1 new");
    await hers.click("Reply");
    await hers.wait(`document.querySelector(".asking").getAnimations({ subtree: true }).every((one) => one.playState === "finished" || one.effect.getTiming().iterations === Infinity)`);
    const place = async () => {
      const [box, words, over, ...buttons] = await hers.browser.evaluate<readonly [DOMRect, DOMRect, number, ...DOMRect[]]>(`(() => {
        const box = document.querySelector(".asking .box"), at = (one) => one.getBoundingClientRect().toJSON();
        return [at(box), at(box.querySelector("textarea")), document.documentElement.scrollWidth - innerWidth, ...[...box.querySelectorAll(".end button")].map(at)];
      })()`);
      const height = await hers.browser.evaluate<number>("innerHeight");
      assert.ok(over <= 0 && box.left >= 0 && box.right <= viewport.width && box.top >= 0 && box.bottom <= height, "on the screen");
      assert.ok(words.width > box.width - 40, "the words have the whole width");
      assert.equal(buttons.length, 2);
      for (const one of buttons) assert.ok(one.top >= words.bottom && one.right < box.right && one.bottom < box.bottom && one.height >= 24, JSON.stringify(one));
      return box;
    };
    const low = await place();
    await hers.type("Rice, and some fish that we buy at the harbor in the morning, if the boats are back by then.\nElse soup.\nAnd bread.");
    const high = await place();
    assert.ok(high.top < low.top && Math.abs(high.bottom - low.bottom) < 1, "it grows upward");
    if (viewport.phone) {
      await hers.type("\nAnd more".repeat(20));
      await hers.browser.size({ ...viewport, height: 480 });
      assert.ok((await place()).height <= 240, "half of what the keyboard leaves");
    }
    for (const next of ["Close", "Send"]) {
      await hers.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      assert.equal(await hers.browser.evaluate("document.activeElement.textContent"), next);
    }
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comments-open: the comments of a line in a column stand under the whole row, and stay with a line that is moved, the words and the cursor in the field too", { skip }, async () => {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(...everyKind("a"))).ok);
  const { hers, close } = await onScreens(session, exo, false);
  try {
    await hers.click("Comment on Pack bags");
    await hers.type("How many?");
    await hers.enter();
    await hers.shows("You: How many?");
    assert.deepEqual(await hers.under(), { after: "a-columns", about: ["a-line"] });
    await hers.click("New comment");
    await hers.type("Which ba");
    assert.ok((await exo.act({ do: "move", ref: "a-line", parent: null, before: "a-heading" })).ok);
    await hers.wait(`document.querySelector(".sheet > .b").dataset.id === "a-line"`);
    assert.deepEqual([await hers.under(), await hers.box()], [{ after: "a-line", about: ["a-line"] }, { pill: "Comment on “Pack bags”", words: "Which ba", focused: true }]);
  } finally {
    await close();
  }
});

void it("rule: the comments of a line that is joined to another show on that one, unsent words of a reply too, and on their own again after an undo", { skip }, async () => {
  const { hers, his, cat, exo, close } = await open(true);
  try {
    await cat.add("1", "dinner", "Fish or rice?");
    await hers.click("Comments on Dinner at eight, 1 new");
    await hers.marked("dinner", "1");
    await hers.click("Reply");
    await hers.type("Rice, and");
    assert.ok((await exo.operate("joined", { do: "join", ref: "dinner", into: "lunch" })).ok);
    await his.marked("lunch", "1 new 1");
    await hers.marked("lunch", "1");
    await hers.shows("Cat: Fish or rice?New");
    assert.deepEqual([await hers.box(), await hers.under()], [{ pill: "Reply to “Fish or rice?”", words: "Rice, and", focused: true }, { after: "lunch", about: ["lunch"] }]);
    await hers.escape();
    await hers.marked("lunch", "Draft, 1");
    assert.ok((await exo.act({ do: "undo", operation: "joined" })).ok);
    await his.marked("dinner", "1 new 1");
    await hers.marked("dinner", "Draft, 1");
    assert.deepEqual([await hers.marks("lunch"), await his.marks("lunch")], ["", ""]);
  } finally {
    await close();
  }
});

void it("rule: a line is joined to another while someone writes a new comment on it: the pill names that one, the words and the cursor stay, an undo brings it back, and what is sent goes to the line it stands on", { skip }, async () => {
  const { hers, his, exo, close } = await open(true);
  try {
    await hers.click("Comment on Dinner at eight");
    await hers.type("Rice fish?");
    await hers.browser.evaluate(`document.querySelector(".asking textarea").setSelectionRange(5, 5)`);
    assert.ok((await exo.operate("once", { do: "join", ref: "dinner", into: "lunch" })).ok);
    await hers.wait(`document.querySelector(".b.about")?.dataset.id === "lunch" && !document.querySelector('.b[data-id="dinner"]')`);
    await hers.type("or ");
    await hers.boxIs("Comment on “Lunch at oneDinner at eight”");
    assert.deepEqual([await hers.box(), (await hers.under()).about], [{ pill: "Comment on “Lunch at oneDinner at eight”", words: "Rice or fish?", focused: true }, ["lunch"]]);
    assert.ok((await exo.act({ do: "undo", operation: "once" })).ok);
    await hers.wait(`document.querySelector(".b.about")?.dataset.id === "dinner"`);
    await hers.boxIs("Comment on “Dinner at eight”");
    assert.deepEqual([await hers.box(), (await hers.under()).about], [{ pill: "Comment on “Dinner at eight”", words: "Rice or fish?", focused: true }, ["dinner"]]);
    await hers.escape();
    await hers.marked("dinner", "Draft");
    assert.equal(await hers.marks("lunch"), "", "on one line only");

    assert.ok((await exo.operate("again", { do: "join", ref: "dinner", into: "lunch" })).ok);
    await hers.marked("lunch", "Draft");
    await hers.click("Unsent comment on Lunch at oneDinner at eight");
    await hers.enter();
    await his.marked("lunch", "1 new 1");
    assert.ok((await exo.act({ do: "undo", operation: "again" })).ok);
    await hers.wait(`document.querySelector('.b[data-id="dinner"]')`);
    await hers.marked("lunch", "1");
    assert.equal(await hers.marks("dinner"), "", "it was sent from the line it stood on");
  } finally {
    await close();
  }
});

void it("rule: a new comment refused because its line was joined meanwhile has its words on the line it went to, and sent again it goes there", { skip }, async () => {
  const { hers, his, exo, close } = await open(true);
  try {
    await hers.click("Comment on Dinner at eight");
    await hers.type("Rice?");
    await hers.hold();
    await hers.enter();
    await hers.shows("You: Rice?");
    assert.ok((await exo.act({ do: "join", ref: "dinner", into: "lunch" })).ok);
    await his.wait(`!document.querySelector('.b[data-id="dinner"]')`);
    await hers.release();
    await hers.noted("This block is no longer on the surface. Your comment was not added.");
    assert.deepEqual([await hers.box(), (await hers.under()).about], [{ pill: "Comment on “Lunch at oneDinner at eight”", words: "Rice?", focused: true }, ["lunch"]]);
    await hers.enter();
    await his.marked("lunch", "1 new 1");
    await hers.shows("You: Rice?");
    assert.equal(await hers.box(), null);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-draft: a press elsewhere, Escape and Close make the field the circle again, and the block shows a draft", { skip }, async () => {
  const { hers, his, close } = await open(true);
  const draft = { pill: "Comment on “Lunch at one”", words: "One question", focused: true };
  try {
    await hers.click("Comment on Lunch at one");
    await hers.type("One question");
    await hers.clickLine("tea");
    await hers.boxIs(null);
    await hers.marked("lunch", "Draft");
    assert.equal(await hers.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "tea");
    for (const closes of [() => hers.escape(), () => hers.click("Close")]) {
      await hers.click("Unsent comment on Lunch at one");
      assert.deepEqual(await hers.box(), draft);
      assert.equal(await hers.browser.evaluate(`document.querySelector(".asking .end button").title`), "Your words stay as a draft");
      await closes();
      await hers.boxIs(null);
      await hers.marked("lunch", "Draft");
      assert.deepEqual([(await hers.under()).about, await his.marks("lunch")], [[], ""]);
    }
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-circle-draft: Escape from every control in the field closes it as Close does, the words kept and the cursor back; while a word is being composed it does not", { skip }, async () => {
  const { exo, hers, close } = await open();
  /** Opens the field, goes to the control and presses Escape there; what has the cursor then is `back`. */
  const leaves = async (opens: string, pill: string | null, words: string, control: string, back: string) => {
    await hers.click(opens);
    await hers.wait(`document.activeElement?.matches(".asking textarea")`);
    assert.deepEqual(await hers.box(), { pill, words, focused: true });
    await hers.browser.evaluate(`document.querySelector(".asking ${control}").focus()`);
    assert.equal(await hers.browser.evaluate(`document.activeElement.matches(".asking ${control}")`), true, control);
    await hers.escape();
    await hers.boxIs(null);
    await hers.wait(`(document.activeElement.getAttribute("aria-label") ?? "") === ${JSON.stringify(back)}`);
  };
  const [draft, comment] = ["Unsent comment on Lunch at one", "Comment on “Lunch at one”"];
  try {
    await hers.click("Comment on Lunch at one");
    await hers.type("One question");
    await hers.browser.call("Input.imeSetComposition", { text: " mo", selectionStart: 3, selectionEnd: 3 });
    await hers.escape();
    await hers.boxIs(comment);
    await hers.browser.call("Input.imeSetComposition", { text: "", selectionStart: 0, selectionEnd: 0 });
    await hers.click("Close");
    await hers.wait(`document.activeElement.getAttribute("aria-label") === "${draft}"`);
    for (const control of [".pill", ".close", ".main"]) await leaves(draft, comment, "One question", control, draft);
    await hers.click("Ask Exo");
    await hers.type("Plan the evening");
    await hers.click("Close");
    for (const control of [".close", ".main"]) await leaves("Ask Exo", null, "Plan the evening", control, "Ask Exo");
    await hers.click(draft);
    assert.ok((await exo.act({ do: "remove", ref: "lunch" })).ok);
    await hers.wait(`document.querySelector(".asking .take-off") !== null`);
    await hers.browser.evaluate(`document.querySelector(".asking .take-off").focus()`);
    await hers.escape();
    await hers.boxIs(null);
    await hers.wait(`document.activeElement.matches(".asking .go")`);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-draft, -comment-send: before the page is connected a comment cannot be sent and stays in the field; once it is, the same words go", { skip }, async () => {
  const { session, hers, close } = await open();
  // The page's claim of its place stays on its way, all else goes.
  const his = await screenOf(server, bob, session, undefined, async (browser) => {
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const { send } = WebSocket.prototype, kept = [];
      let isOut = false;
      WebSocket.prototype.send = function (data) {
        if (!isOut && new TextDecoder().decode(data).includes("surface-place")) kept.push([this, data]);
        else send.call(this, data);
      };
      window.connect = () => { isOut = true; for (const [socket, data] of kept) send.call(socket, data); };
    }` });
  });
  const sendIsOff = (is: boolean) => his.wait(`document.querySelector(".asking .main").disabled === ${String(is)}`);
  const written = { pill: "Comment on “Lunch at one”", words: "One question", focused: true };
  try {
    await his.click("Comment on Lunch at one");
    await his.type("One question");
    await sendIsOff(true);
    await his.enter();
    assert.deepEqual(await his.box(), written);
    await his.browser.evaluate("window.connect()");
    await sendIsOff(false);
    assert.deepEqual([await his.box(), await hers.marks("lunch")], [written, ""]);
    await his.enter();
    await his.boxIs(null);
    await hers.marked("lunch", "1 new 1");
    assert.deepEqual(his.errors(), []);
  } finally {
    await his.close();
    await close();
  }
});

void it("rule: Tab, scrolling and the window losing the focus leave the field open for what it is for, and a press on its pill leads back there", { skip }, async () => {
  const { exo, hers, close } = await open();
  const { browser } = hers;
  const top = () => hers.top("lunch");
  try {
    assert.ok((await exo.act(...Array.from({ length: 60 }, (_, n) => insert(`more${String(n)}`, plain, { "": `Line ${String(n)}` })))).ok);
    await hers.wait(`document.querySelector('[data-id="more59"]') !== null`);
    await hers.click("Comment on Lunch at one");
    await hers.type("One question");
    await browser.evaluate(`(document.querySelector(".asking").closest(".exo-editor").querySelector('[data-id="more59"]')).scrollIntoView()`);
    assert.ok(await top() < 0, "scrolled away");
    await hers.type("?");
    for (let n = 0; n < 4; n++) await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    assert.equal(await browser.evaluate(`document.activeElement.closest(".asking") === null`), true, "the cursor has left the field");
    await browser.evaluate(`window.dispatchEvent(new FocusEvent("blur"))`);
    assert.deepEqual(await hers.box(), { pill: "Comment on “Lunch at one”", words: "One question?", focused: false });
    await hers.click("Comment on “Lunch at one”");
    await hers.wait(`((at, bar, foot) => at.top >= bar && at.bottom <= foot)(document.querySelector('.b[data-id="lunch"]').getBoundingClientRect(), document.querySelector(".exo-bar").getBoundingClientRect().bottom, document.querySelector(".foot").getBoundingClientRect().top)`);
  } finally {
    await close();
  }
});

const LINE_GONE = "This line was removed. Your words are still here. Take the line off to ask Exo instead.";
void it("shared-page#acceptance-field-gone: a line removed while someone writes a comment on it leaves the words in the field, which says so and posts nothing; back again, it takes the comment", { skip }, async () => {
  const { hers, his, exo, close } = await open(true);
  const words = { pill: "Comment on “Dinner at eight”", words: "Rice?", focused: true };
  try {
    await hers.click("Comment on Dinner at eight");
    await hers.type("Rice?");
    assert.ok((await exo.operate("gone", { do: "remove", ref: "dinner" })).ok);
    await hers.noted(LINE_GONE);
    assert.deepEqual(await hers.box(), words);
    await hers.enter();
    assert.deepEqual(await hers.box(), words, "Enter sends nothing");
    assert.deepEqual([await hers.marks("lunch"), await hers.marks("tea")], ["", ""]);
    assert.ok((await exo.act({ do: "undo", operation: "gone" })).ok);
    await hers.noted(null);
    assert.equal(await his.marks("dinner"), "");
    await hers.enter();
    await his.marked("dinner", "1 new 1");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-field-gone: the pill of a removed line can be taken off: the words stand in front of an unsent request to Exo, on this device alone until Send", { skip }, async () => {
  const { hers, exo, close } = await open();
  const OFF = "Take the line off";
  const both = { pill: null, words: "Rice?\nBook a table", focused: true };
  try {
    await hers.click("Ask Exo");
    await hers.type("Book a table");
    await hers.click("Comment on Dinner at eight");
    await hers.type("Rice?");
    assert.equal(await hers.has(OFF), false, "not while the line is there");
    assert.ok((await exo.operate("gone", { do: "remove", ref: "dinner" })).ok);
    await hers.noted(LINE_GONE);
    const before = (await exo.read()).blocks.length;
    await hers.click(OFF);
    await hers.wait(`document.querySelector(".asking .pill") === null`);
    await hers.noted(null);
    assert.deepEqual(await hers.box(), both);
    assert.ok((await exo.act({ do: "undo", operation: "gone" })).ok);
    await hers.wait(`document.querySelector('.b[data-id="dinner"] .marks button')`);
    assert.equal(await hers.marks("dinner"), "", "the words are in one place");
    await hers.reload();
    await hers.click("Ask Exo");
    assert.deepEqual([await hers.box(), (await exo.read()).blocks.length], [both, before + 1], "nothing was sent");
    await hers.enter();
    await hers.wait(`[...document.querySelectorAll(".sheet .txt")].some((one) => one.textContent.includes("Rice?") && one.textContent.includes("Book a table"))`);
  } finally {
    await close();
  }
});

void it("rule: one outline shows what the words are about: the line for a comment, for a reply its thread alone", { skip }, async () => {
  const { hers, cat, close } = await open();
  const outlined = () => hers.browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".sheet .b, .sheet .th")].filter((one) => getComputedStyle(one).outlineStyle !== "none").map((one) => one.dataset.id ?? one.dataset.t)`);
  try {
    await cat.add("1", "lunch", "Food?");
    await hers.click("Comments on Lunch at one, 1 new");
    await hers.click("Reply");
    await hers.boxIs("Reply to “Food?”");
    assert.deepEqual(await outlined(), ["t-1"]);
    await hers.click("New comment");
    await hers.boxIs("Comment on “Lunch at one”");
    assert.deepEqual(await outlined(), ["lunch"]);
  } finally {
    await close();
  }
});

void it("rule: the text field is the same one for a request, a comment and a reply, so that a word being composed and undo are not lost", { skip }, async () => {
  const { hers, cat, close } = await open();
  try {
    await cat.add("1", "dinner", "Fish or rice?");
    await hers.marked("dinner", "1 new 1");
    await hers.click("Ask Exo");
    await hers.browser.evaluate(`void (window.first = document.querySelector(".asking textarea"))`);
    for (const label of ["Comment on Lunch at one", "Comments on Dinner at eight, 1 new", "Reply"]) await hers.click(label);
    await hers.boxIs("Reply to “Fish or rice?”");
    assert.equal(await hers.browser.evaluate(`window.first.isConnected && document.activeElement === window.first`), true);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-unread-each: a comment one person has opened is still new to the other", { skip }, async () => {
  const { hers, his, cat, close } = await open(true);
  try {
    await cat.add("1", "dinner", "Fish or rice?");
    await Promise.all([hers, his].map((one) => one.marked("dinner", "1 new 1")));
    await hers.click("Comments on Dinner at eight, 1 new");
    await hers.marked("dinner", "1");
    assert.equal(await his.marks("dinner"), "1 new 1");
    await Promise.all([hers.reload(), his.reload()]);
    await hers.marked("dinner", "1");
    await his.marked("dinner", "1 new 1");
  } finally {
    await close();
  }
});

void it("rule: a comment whose answer never came is there once, also when the page is loaded again meanwhile", { skip }, async () => {
  const { hers, his, close } = await open(true);
  try {
    await hers.browser.evaluate("globalThis.losesAnswers = true");
    await hers.click("Comment on Lunch at one");
    await hers.type("Once");
    await hers.enter();
    await his.marked("lunch", "1 new 1");
    await hers.reload();
    await hers.marked("lunch", "1");
    await hers.click("Comments on Lunch at one");
    await hers.shows("You: Once");
    assert.deepEqual([await his.marks("lunch"), await hers.box()], ["1 new 1", null]);
  } finally {
    await close();
  }
});

void it("rule: a refused comment's words are in the field again, with the reason", { skip }, async () => {
  const { session, hers, close } = await open();
  const { pi } = await thingsStore(server.host, context);
  const vic = await screenOf(server, await person(server, { name: "Vic", in: [pi], role: "viewer" }, context), session);
  try {
    await vic.click("Comment on Lunch at one");
    await vic.type("May I?");
    await vic.enter();
    await vic.noted("You do not have the right to do this on this surface. Nothing was changed.");
    assert.deepEqual(await vic.box(), { pill: "Comment on “Lunch at one”", words: "May I?", focused: true });
    assert.equal(await hers.marks("lunch"), "");
  } finally {
    await vic.close();
    await close();
  }
});

void it("rule: the cursor is in the field also when Comment is pressed right as the reason of a refusal is drawn", { skip }, async () => {
  const { session, cat, close } = await open();
  const { pi } = await thingsStore(server.host, context);
  const vic = await screenOf(server, await person(server, { name: "Vic", in: [pi], role: "viewer" }, context), session);
  try {
    await cat.add("1", "lunch", "Food?");
    await vic.click("Comments on Lunch at one, 1 new");
    // The press comes before the page has done what follows that draw.
    await vic.browser.evaluate(`new MutationObserver((_, watch) => {
      if (!document.body.innerText.includes("You do not have the right")) return;
      watch.disconnect();
      document.querySelector('.b[data-id="dinner"] .marks .cm').click();
    }).observe(document.body, { subtree: true, childList: true })`);
    await vic.click("Resolve this thread");
    await vic.boxIs("Comment on “Dinner at eight”");
    await vic.type("Fish?");
    assert.deepEqual([await vic.box(), (await vic.under()).about], [{ pill: "Comment on “Dinner at eight”", words: "Fish?", focused: true }, ["dinner"]]);
  } finally {
    await vic.close();
    await close();
  }
});

void it("rule: a comment that arrives takes no focus and moves no line under the hand", { skip }, async () => {
  const { hers, cat, close } = await open();
  try {
    await hers.clickLine("tea");
    const top = await hers.top("tea");
    await cat.add("1", "lunch", "Fish?\nOr rice?");
    await hers.marked("lunch", "1 new 1");
    assert.deepEqual([await hers.box(), await hers.top("tea"), await hers.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`)], [null, top, "tea"]);
    await hers.click("Comments on Lunch at one, 1 new");
    await hers.click("Reply");
    await hers.type("Ri");
    await cat.reply("2", "t-1", "Rice is out.");
    await hers.shows("Cat: Fish?\nOr rice?New", "Cat: Rice is out.New");
    assert.deepEqual(await hers.box(), { pill: "Reply to “Fish? Or rice?”", words: "Ri", focused: true });
  } finally {
    await close();
  }
});

void it("rule: a comment behind a press and a new line that hang waits with its words and goes by itself, after them, once; also from the page loaded next", { skip }, async () => {
  const { hers, his, exo, close } = await open(true);
  try {
    assert.ok((await exo.act(insert("book", { type: "button", text: true, value: { action: "book", sends: [], look: "primary" } }, { "": "Book it" }))).ok);
    for (const [words, goesOn] of [["Soup first", () => hers.release()], ["Then cake", () => hers.reload()]] as const) {
      await hers.clickLine("lunch");
      await hers.hold();
      await hers.pressBlock("book");
      await hers.clickLine("lunch");
      await hers.end();
      await hers.enter();
      await hers.type(words);
      await hers.commentHere();
      await hers.type(`Who makes it: ${words}?`);
      await hers.enter();
      await hers.shows(`You: Who makes it: ${words}?`);
      await new Promise((done) => setTimeout(done, 1500));
      assert.equal(await his.has(`Comments on ${words}, 1 new`), false);
      await goesOn();
      await his.waitFor(`Comments on ${words}, 1 new`);
      await hers.waitFor(`Comments on ${words}`);
      assert.equal(await hers.has(`Unsent comment on ${words}`), false);
    }
  } finally {
    await close();
  }
});

const button = (ref: string, words: string) => insert(ref, { type: "button", text: true, value: { action: ref, sends: [], look: "primary" } }, { "": words });
/** Ann on a surface with a line and two buttons, and `more` lines under them. */
async function pressing(viewport?: Parameters<typeof screenOf>[3], more = 0, alsoBob = false) {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch" }), button("go", "Work it out"), button("book", "Book it"), ...Array.from({ length: more }, (_, n) => insert(`more${String(n)}`, plain, { "": `Line ${String(n)}` })))).ok);
  /** Each press kept for Exo: its button, and the finished changes it was told with. */
  const kept = () => storedTurns(server.dataDir, session).map((words) => [(JSON.parse(PRESS.exec(words)?.[1] ?? "{}") as { button?: string }).button, changesIn(words).map(({ ref }) => ref)]);
  return {
    ...(await onScreens(session, exo, alsoBob, viewport)), kept,
    keptAll: async (count: number) => {
      for (const end = Date.now() + 5000; kept().length < count && Date.now() < end;) await sleep(20);
      assert.equal(kept().length, count, JSON.stringify(kept()));
    },
  };
}

void it("roam-page-turns#acceptance-press: presses made while the answer to one is out are each sent once, in order, and what was finished before is told once", { skip }, async () => {
  const { hers, kept, keptAll, close } = await pressing();
  try {
    await hers.holdAnswers();
    await hers.clickLine("lunch");
    await hers.type("Fish: ");
    await hers.pressBlock("go");
    await hers.answered();
    await hers.pressBlock("go");
    await hers.pressBlock("book");
    assert.deepEqual(kept(), [["go", ["lunch"]]], "the first is out");
    await hers.letAnswers();
    await keptAll(3);
    assert.deepEqual(kept(), [["go", ["lunch"]], ["go", []], ["book", []]]);
    await hers.wait(`!document.querySelector(".foot .status")`);
    assert.equal(kept().length, 3);
  } finally {
    await close();
  }
});

for (const [width, viewport, who] of [["390", NARROW, "her"], ["1100", WIDE, "her"], ["1100", WIDE, "his"]] as const) for (const scrolled of [0, 60])
  void it(`shared-page#acceptance-marks-clear, roam-page-turns#acceptance-press: the first letter she types in a line of Exo's moves no line, and the press of the button under ${who} resting mouse reaches Exo once, ${width} wide, scrolled by ${String(scrolled)}`, { skip }, async () => {
    const { hers, his, close } = await pressing(viewport, 60, who === "his");
    const presser = who === "his" ? his : hers;
    const typed = `Soup ${who} ${width} ${String(scrolled)} `;
    const says = (words: string) => presser.wait(`((one) => one?.checkVisibility({ visibilityProperty: true }) && one.textContent)(document.querySelector(".sheet .batch")) === ${JSON.stringify(words)}`);
    const scroller = `(() => { let one = document.querySelector(".sheet").parentElement; while (one.scrollHeight <= one.clientHeight || getComputedStyle(one).overflowY === "visible") one = one.parentElement; return one; })()`;
    const places = () => presser.browser.evaluate<readonly number[]>(`[...document.querySelectorAll(".sheet .b, .sheet .batch")].map((one) => one.getBoundingClientRect().top)`);
    /** The presses Exo's model was given, with the finished changes it was told with each, in the newest request that shows the surface with what she typed. */
    const given = () => (running.model.requests.findLast(({ view = "" }) => view.includes(typed))?.messages ?? []).map(wordsOf)
      .flatMap((words) => { const press = PRESS.exec(words)?.[1]; return press === undefined ? [] : [[(JSON.parse(press) as { button?: string }).button, changesIn(words).map(({ ref }) => ref)]]; });
    try {
      await presser.browser.evaluate(`${scroller}.scrollTop = ${String(scrolled)}`);
      await hers.clickLine("lunch");
      await says("Exo added 63 blocksRemove all");
      assert.equal(await presser.browser.evaluate(`${scroller}.scrollTop`), scrolled);
      const before = await places();
      const at = { ...await presser.browser.evaluate<{ x: number; y: number }>(`(({ left, top, height }) => ({ x: left + 30, y: top + height / 2 }))(document.querySelector('.b[data-id="go"] .viz').getBoundingClientRect())`), button: "left", clickCount: 1 };
      await hers.type(typed);
      // By then the marks are drawn anew.
      await says("Exo added 62 blocksRemove all");
      for (const type of ["mousePressed", "mouseReleased"]) await presser.browser.call("Input.dispatchMouseEvent", { type, ...at });
      for (const end = Date.now() + 5000; given().length === 0 && Date.now() < end;) await sleep(20);
      await presser.wait(`!document.querySelector(".foot .status")`);
      // What she has not finished is not told with his press.
      assert.deepEqual(given(), [["go", who === "his" ? [] : ["lunch"]]]);
      assert.deepEqual(await places(), before);
    } finally {
      await close();
    }
  });

void it("shared-page#acceptance-marks-clear, roam-page-turns#acceptance-press: a letter that brings back what a line said before Exo changed it moves no button either", { skip }, async () => {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await (await clientOf(server, ann, session)).act(insert("lunch", plain, { "": "Lunch!" }), button("go", "Work it out"))).ok);
  assert.ok((await exo.act({ do: "text", ref: "lunch", old: "Lunch!", new: "Lunch" })).ok);
  const { hers, close } = await onScreens(session, exo, false);
  try {
    await hers.waitFor("Change back: Lunch");
    await hers.clickLine("lunch");
    await hers.end();
    const place = () => hers.browser.evaluate<{ x: number; y: number }>(`(({ left, top, height }) => ({ x: left + 30, y: top + height / 2 }))(document.querySelector('.b[data-id="go"] .viz').getBoundingClientRect())`);
    const at = await place();
    await hers.type("!");
    await hers.wait(`![...document.querySelectorAll(".exo-did button")].some((one) => one.checkVisibility({ visibilityProperty: true }))`);
    assert.deepEqual(await place(), at);
    const before = running.model.requests.length;
    /** The presses in the newest request that Exo's model was given since. */
    const given = () => (running.model.requests.slice(before).at(-1)?.messages ?? []).flatMap((one) => { const press = PRESS.exec(wordsOf(one))?.[1]; return press === undefined ? [] : [(JSON.parse(press) as { button?: string }).button]; });
    for (const type of ["mousePressed", "mouseReleased"]) await hers.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    for (const end = Date.now() + 5000; given().length === 0 && Date.now() < end;) await sleep(20);
    await hers.wait(`!document.querySelector(".foot .status")`);
    assert.deepEqual(given(), ["go"]);
  } finally {
    await close();
  }
});

void it("roam-page-turns#acceptance-press: a double click is one press and shows at once that it was taken; the button again later, or another right after it, is one more", { skip }, async () => {
  const { hers, kept, keptAll, close } = await pressing();
  const taken = (ref: string, is: boolean) => hers.wait(`(document.querySelector('.b[data-id="${ref}"] [aria-busy=true]') !== null) === ${String(is)}`);
  const asked = () => kept().map(([ref]) => ref);
  try {
    await hers.holdAnswers();
    await hers.pressBlock("go", [1, 2]);
    await hers.answered();
    await taken("go", true);
    await taken("book", false);
    await hers.pressBlock("go");
    // A browser may count on over a button beside the one before.
    await hers.pressBlock("book", [2, 3]);
    await taken("book", true);
    await hers.letAnswers();
    await keptAll(3);
    await taken("go", false);
    await taken("book", false);
    // The last button has the focus.
    await hers.holdEnter();
    await keptAll(4);
    await taken("book", false);
    await hers.pressBlock("go");
    await keptAll(5);
    assert.deepEqual(asked(), ["go", "go", "book", "book", "go"]);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-pause: Pause pressed while a press is out pauses Exo, and Resume right after it, with both out, is what holds", { skip }, async () => {
  const { hers, close } = await pressing();
  const says = (words: string) => hers.wait(`document.querySelector(".exo-bar [role=status]")?.textContent.startsWith(${JSON.stringify(words)})`);
  try {
    await hers.holdAnswers();
    await hers.pressBlock("go");
    await hers.answered();
    await hers.click("Pause Exo");
    await says("Exo is paused.");
    await hers.click("Resume Exo");
    await hers.letAnswers();
    await hers.waitFor("Pause Exo");
  } finally {
    await close();
  }
});

void it("roam-page-turns#acceptance-denied: of two presses out at once the refused one says so, still after the other went well, until a later press does", { skip }, async () => {
  const { hers, exo, keptAll, close } = await pressing();
  const why = "This button is no longer on the surface. Nothing was sent.";
  const said = () => hers.browser.evaluate<string | undefined>(`document.querySelector("[role=alert]")?.textContent`);
  /** As if that long had gone by. */
  const later = (ms: number) => hers.browser.evaluate(`Date.now = ((now) => () => now() + ${String(ms)})(Date.now)`);
  try {
    await hers.holdAnswers();
    await hers.pressBlock("go");
    await hers.answered();
    await hers.pressBlock("go");
    await hers.pressBlock("book");
    assert.ok((await exo.act({ do: "remove", ref: "go" })).ok);
    await hers.letAnswers(true);
    await hers.answered();
    await hers.letAnswers(true);
    await hers.wait(`document.querySelector("[role=alert]")?.textContent === ${JSON.stringify(why)}`);
    await hers.answered();
    await later(6000); // A reason stands for at least 5 s, whatever goes well after it.
    await hers.letAnswers();
    await keptAll(2);
    await hers.wait(`!document.querySelector(".status [role=status]")`);
    assert.equal(await said(), why);
    await later(6000);
    await hers.pressBlock("book");
    await keptAll(3);
    await hers.wait(`!document.querySelector("[role=alert]")`);
  } finally {
    await close();
  }
});
