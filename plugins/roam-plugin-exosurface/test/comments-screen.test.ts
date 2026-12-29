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

void it("shared-page#acceptance-comment-button, -comment-send: Comment opens an empty box; two lines sent with Enter are one comment, at the other person's at once", { skip }, async () => {
  const { hers, his, exo, close } = await open(true);
  try {
    await hers.click("Comment on Lunch at one");
    await hers.boxIs("New comment");
    assert.deepEqual([await hers.box(), await hers.under(), await his.marks("lunch")], [{ hint: "New comment", words: "", focused: true }, { after: "lunch", about: ["lunch"] }, ""]);
    await hers.type("Does one work?");
    await hers.shiftEnter();
    await hers.type("Or two?");
    await hers.enter();
    await hers.shows("You: Does one work?\nOr two?");
    await his.marked("lunch", "1 new 1");
    await hers.marked("lunch", "1");
    assert.deepEqual(await hers.box(), { hint: "Reply", words: "", focused: true });
    assert.equal((await exo.read()).blocks.find(({ ref }) => ref === "lunch")?.words[""], "Lunch at one");
    await his.click("Comments on Lunch at one, 1 new");
    await his.shows("Ann: Does one work?\nOr two?New");
    await his.clickBox();
    await his.type("Exo, what do you say?");
    await his.enter();
    await hers.shows("You: Does one work?\nOr two?", "Bob: Exo, what do you say?New", "Exo: Two is better.New");
    await his.click("Resolve this thread");
    await his.boxIs(null);
    await hers.boxIs("Reply and reopen");
    await hers.click("Reopen this thread");
    await his.marked("lunch", "3");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comment-restore: unfinished words in one of two threads are in that thread's box only, and there after a reload", { skip }, async () => {
  const { hers, cat, close } = await open();
  try {
    await cat.add("1", "lunch", "Food?");
    await cat.add("2", "lunch", "Drinks?");
    await hers.marked("lunch", "2 new 2");
    await hers.click("Comments on Lunch at one, 2 new");
    await hers.clickBox();
    await hers.type("Soup, and");
    // Read after half a second: until then a comment is marked as new.
    await hers.marked("lunch", "2");
    await hers.click("Reply: Drinks?");
    await hers.shows("Cat: Food?", "Cat: Drinks?");
    assert.equal((await hers.box())?.words, "");
    await hers.click("Reply: Food?");
    assert.deepEqual(await hers.box(), { hint: "Reply", words: "Soup, and", focused: true });
    await hers.reload();
    await hers.click("Unsent comment on Lunch at one");
    assert.deepEqual(await hers.box(), { hint: "Reply", words: "Soup, and", focused: true });
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comment-draft-resolve, -resolve-one, -resolve-last, -reopen", { skip }, async () => {
  const { hers, cat, close } = await open();
  try {
    await cat.add("1", "lunch", "Food?");
    await hers.marked("lunch", "1 new 1");
    await hers.click("Comments on Lunch at one, 1 new");
    await hers.boxIs("Reply");
    await hers.clickBox();
    await hers.type("Not yet");
    await hers.click("Resolve this thread");
    await hers.boxIs("Reply and reopen");
    assert.equal((await hers.box())?.words, "Not yet");
    await hers.enter();
    await hers.boxIs("Reply");
    await hers.shows("Cat: Food?", "You: Not yet");

    await cat.add("2", "lunch", "Drinks?");
    await hers.marked("lunch", "3 new 1");
    await hers.click("Resolve this thread");
    await hers.shows("Resolved · Food?", "Cat: Drinks?");
    await hers.boxIs("New comment");
    await hers.click("Reply: Drinks?");
    await hers.click("Resolve this thread");
    await hers.boxIs(null);
    await hers.marked("lunch", "");
    await hers.click("Comment on Lunch at one, 2 resolved");
    await hers.shows("Resolved · Food?", "Resolved · Drinks?");
    await hers.click("Resolved: Food?");
    await hers.shows("Cat: Food?", "You: Not yet", "Resolved · Drinks?");
    assert.ok(await hers.has("Reopen this thread"));
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comment-send: on a phone the box is as wide as the comments and its buttons stand below it at the right; on a wide screen all are in one line", { skip }, async () => {
  const { hers, cat, close } = await open();
  try {
    await cat.add("1", "lunch", "Food?");
    await hers.marked("lunch", "1 new 1");
    await hers.click("Comments on Lunch at one, 1 new");
    await hers.boxIs("Reply");
    /** The room in the comments, and the box and the buttons shown beside it, in their order. */
    const places = () => hers.browser.evaluate<{ room: readonly [number, number]; box: DOMRect; buttons: readonly DOMRect[]; over: number }>(`(() => {
      const thread = document.querySelector(".thread"), box = thread.querySelector("textarea"), style = getComputedStyle(thread), at = thread.getBoundingClientRect();
      const inner = (side) => parseFloat(style["padding" + side]) + parseFloat(style["border" + side + "Width"]);
      return { room: [at.left + inner("Left"), at.right - inner("Right")], box: box.getBoundingClientRect().toJSON(), over: document.documentElement.scrollWidth - innerWidth,
        buttons: [...box.parentElement.querySelectorAll("button")].filter((one) => one.checkVisibility()).map((one) => one.getBoundingClientRect().toJSON()) };
    })()`);
    const near = (one: number | undefined, other: number, what: string) => { assert.ok(one !== undefined && Math.abs(one - other) < 1, `${what}: ${String(one)} and ${String(other)}`); };
    const phone = async (count: number) => {
      const { room: [left, right], box, buttons, over } = await places();
      near(box.left, left, "the box begins where the comments do");
      near(box.right, right, "and ends where they do");
      assert.equal(buttons.length, count);
      near(buttons.at(-1)?.right, right, "the buttons are at the right");
      for (const one of buttons) assert.ok(one.top >= box.bottom && one.top === buttons[0]?.top && one.left >= left && one.height >= 24 && one.width >= 24, JSON.stringify(one));
      assert.ok(over <= 0, "nothing is wider than the page");
      return box.height;
    };
    const wide = await places();
    for (const one of wide.buttons) assert.ok(one.left >= wide.box.right && one.top < wide.box.bottom && one.bottom > wide.box.top, "beside the box");

    await hers.browser.size(NARROW);
    const low = await phone(2);
    await hers.clickBox();
    await hers.type("Rice, and some fish that we buy at the harbor in the morning, if the boats are back by then");
    assert.ok(await phone(2) > low, "the box grows with its words");
    for (const next of ["Send comment", "Resolve this thread"]) {
      await hers.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
      assert.equal(await hers.browser.evaluate("document.activeElement.ariaLabel"), next);
    }
    await hers.click("Resolve this thread");
    await hers.boxIs("Reply and reopen");
    await phone(1);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comments-open: the comments of a line in a column stand under the whole row, and stay with a line that is moved, the words and the cursor too", { skip }, async () => {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(...everyKind("a"))).ok);
  const { hers, close } = await onScreens(session, exo, false);
  try {
    await hers.click("Comment on Pack bags");
    assert.deepEqual(await hers.under(), { after: "a-columns", about: ["a-line"] });
    await hers.type("Which ba");
    assert.ok((await exo.act({ do: "move", ref: "a-line", parent: null, before: "a-heading" })).ok);
    await hers.wait(`document.querySelector(".sheet > .b").dataset.id === "a-line"`);
    assert.deepEqual([await hers.under(), await hers.box()], [{ after: "a-line", about: ["a-line"] }, { hint: "New comment", words: "Which ba", focused: true }]);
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
    await hers.clickBox();
    await hers.type("Rice, and");
    assert.ok((await exo.operate("joined", { do: "join", ref: "dinner", into: "lunch" })).ok);
    await his.marked("lunch", "1 new 1");
    await hers.marked("lunch", "1");
    await hers.shows("Cat: Fish or rice?New");
    assert.deepEqual([await hers.box(), await hers.under()], [{ hint: "Reply", words: "Rice, and", focused: true }, { after: "lunch", about: ["lunch"] }]);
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

void it("rule: a line is joined to another while someone writes a new comment on it: the box goes along with the words and the cursor, an undo brings it back, and what is sent goes to the line it stands on", { skip }, async () => {
  const { hers, his, exo, close } = await open(true);
  try {
    await hers.click("Comment on Dinner at eight");
    await hers.type("Rice fish?");
    await hers.browser.evaluate(`document.querySelector(".thread textarea").setSelectionRange(5, 5)`);
    assert.ok((await exo.operate("once", { do: "join", ref: "dinner", into: "lunch" })).ok);
    await hers.wait(`document.querySelector(".b.about")?.dataset.id === "lunch" && !document.querySelector('.b[data-id="dinner"]')`);
    await hers.type("or ");
    assert.deepEqual([await hers.box(), await hers.under()], [{ hint: "New comment", words: "Rice or fish?", focused: true }, { after: "lunch", about: ["lunch"] }]);
    assert.ok((await exo.act({ do: "undo", operation: "once" })).ok);
    await hers.wait(`document.querySelector(".b.about")?.dataset.id === "dinner"`);
    assert.deepEqual([await hers.box(), await hers.under()], [{ hint: "New comment", words: "Rice or fish?", focused: true }, { after: "dinner", about: ["dinner"] }]);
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
    await hers.refusal("This block is no longer on the surface. Your comment was not added.");
    assert.deepEqual([await hers.box(), await hers.under()], [{ hint: "New comment", words: "Rice?", focused: true }, { after: "lunch", about: ["lunch"] }]);
    await hers.enter();
    await his.marked("lunch", "1 new 1");
    await hers.shows("You: Rice?");
    assert.equal((await hers.box())?.words, "");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-draft: a press elsewhere closes the comments, and the block shows a draft", { skip }, async () => {
  const { hers, close } = await open();
  try {
    await hers.click("Comment on Lunch at one");
    await hers.boxIs("New comment");
    await hers.type("One question");
    await hers.clickLine("tea");
    await hers.boxIs(null);
    await hers.marked("lunch", "Draft");
    assert.equal(await hers.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "tea");
    await hers.click("Unsent comment on Lunch at one");
    assert.deepEqual(await hers.box(), { hint: "New comment", words: "One question", focused: true });
    await hers.escape();
    await hers.boxIs(null);
    await hers.marked("lunch", "Draft");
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
    assert.deepEqual([await his.marks("lunch"), (await hers.box())?.words], ["1 new 1", ""]);
  } finally {
    await close();
  }
});

void it("rule: a refused comment's words are in the box again, with the reason", { skip }, async () => {
  const { session, hers, close } = await open();
  const { pi } = await thingsStore(server.host, context);
  const vic = await screenOf(server, await person(server, { name: "Vic", in: [pi], role: "viewer" }, context), session);
  try {
    await vic.click("Comment on Lunch at one");
    await vic.type("May I?");
    await vic.enter();
    await vic.refusal("You do not have the right to do this on this surface. Nothing was changed.");
    assert.deepEqual(await vic.box(), { hint: "New comment", words: "May I?", focused: true });
    assert.equal(await hers.marks("lunch"), "");
  } finally {
    await vic.close();
    await close();
  }
});

void it("rule: the cursor is in the box also when a line is pressed right as the reason of a refusal is drawn", { skip }, async () => {
  const { session, cat, close } = await open();
  const { pi } = await thingsStore(server.host, context);
  const vic = await screenOf(server, await person(server, { name: "Vic", in: [pi], role: "viewer" }, context), session);
  try {
    await cat.add("1", "lunch", "Food?");
    await vic.click("Comments on Lunch at one, 1 new");
    await vic.boxIs("Reply");
    // The press comes before the page has done what follows that draw.
    await vic.browser.evaluate(`new MutationObserver((_, watch) => {
      if (!document.body.innerText.includes("You do not have the right")) return;
      watch.disconnect();
      document.querySelector('.b[data-id="dinner"] .marks .cm').click();
    }).observe(document.body, { subtree: true, childList: true })`);
    await vic.click("Resolve this thread");
    await vic.boxIs("New comment");
    await vic.type("Fish?");
    assert.deepEqual([await vic.box(), await vic.under()], [{ hint: "New comment", words: "Fish?", focused: true }, { after: "dinner", about: ["dinner"] }]);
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
    await hers.clickBox();
    await hers.type("Ri");
    await cat.reply("2", "t-1", "Rice is out.");
    await hers.shows("Cat: Fish?\nOr rice?New", "Cat: Rice is out.New");
    assert.deepEqual(await hers.box(), { hint: "Reply", words: "Ri", focused: true });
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
