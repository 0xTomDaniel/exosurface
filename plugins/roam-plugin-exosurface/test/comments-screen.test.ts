// The comments of a surface on the screens of two people, in real browsers on a real Pi Roam server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { poster } from "./comments/people.ts";
import { commentedServer, screenOf } from "./comments/screen.ts";
import { everyKind, insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, newSurface, personAt } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: typeof ann;
if (skip === false) {
  before(async () => {
    server = await commentedServer();
    [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  });
  after(() => server.close(context));
}

/** A surface of three lines, open at Ann's and, asked for, at Bob's. */
async function open(alsoBob = false) {
  const session = await newSurface(server, ann);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("dinner", plain, { "": "Dinner at eight" }), insert("tea", plain, { "": "Tea at five" }))).ok);
  return onScreens(session, exo, alsoBob);
}
async function onScreens(session: SessionId, exo: Awaited<ReturnType<typeof clientOf>>, alsoBob: boolean) {
  const hers = await screenOf(server, ann, session);
  const his = alsoBob ? await screenOf(server, bob, session) : undefined;
  return {
    session, exo, hers,
    his: his ?? hers,
    /** Exo's comments: the thread and the message of `add("1", ...)` are "t-1" and "m-1". */
    exoPosts: await poster(server, session, exoOf(session)),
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
    await his.click("Resolve this thread");
    await his.boxIs(null);
    await hers.boxIs("Reply and reopen");
    await hers.click("Reopen this thread");
    await his.marked("lunch", "1");
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comment-restore: unfinished words in one of two threads are in that thread's box only, and there after a reload", { skip }, async () => {
  const { hers, exoPosts, close } = await open();
  try {
    await exoPosts.add("1", "lunch", "Food?");
    await exoPosts.add("2", "lunch", "Drinks?");
    await hers.marked("lunch", "2 new 2");
    await hers.click("Comments on Lunch at one, 2 new");
    await hers.clickBox();
    await hers.type("Soup, and");
    await hers.click("Reply: Drinks?");
    await hers.shows("Exo: Food?", "Exo: Drinks?");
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
  const { hers, exoPosts, close } = await open();
  try {
    await exoPosts.add("1", "lunch", "Food?");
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
    await hers.shows("Exo: Food?", "You: Not yet");

    await exoPosts.add("2", "lunch", "Drinks?");
    await hers.marked("lunch", "3 new 1");
    await hers.click("Resolve this thread");
    await hers.shows("Resolved · Food?", "Exo: Drinks?");
    await hers.boxIs("New comment");
    await hers.click("Reply: Drinks?");
    await hers.click("Resolve this thread");
    await hers.boxIs(null);
    await hers.marked("lunch", "");
    await hers.click("Comment on Lunch at one, 2 resolved");
    await hers.shows("Resolved · Food?", "Resolved · Drinks?");
    await hers.click("Resolved: Food?");
    await hers.shows("Exo: Food?", "You: Not yet", "Resolved · Drinks?");
    assert.ok(await hers.has("Reopen this thread"));
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-comments-open: the comments of a line in a column stand under the whole row, and stay with a line that is moved, the words and the cursor too", { skip }, async () => {
  const session = await newSurface(server, ann);
  const exo = await clientOf(server, exoOf(session), session);
  assert.ok((await exo.act(...everyKind("a"))).ok);
  const { hers, close } = await onScreens(session, exo, false);
  try {
    await hers.click("Comment on Pack bags");
    assert.deepEqual(await hers.under(), { after: "a-columns", about: ["a-line"] });
    await hers.type("Which ba");
    assert.ok((await exo.act({ do: "move", ref: "a-line", parent: null, before: "a-heading" })).ok);
    await hers.wait(`document.querySelector(".sheet").firstElementChild.dataset.id === "a-line"`);
    assert.deepEqual([await hers.under(), await hers.box()], [{ after: "a-line", about: ["a-line"] }, { hint: "New comment", words: "Which ba", focused: true }]);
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
  const { hers, his, exoPosts, close } = await open(true);
  try {
    await exoPosts.add("1", "dinner", "Fish or rice?");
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

void it("rule: a comment that arrives takes no focus and moves no line under the hand", { skip }, async () => {
  const { hers, exoPosts, close } = await open();
  try {
    await hers.clickLine("tea");
    const top = await hers.top("tea");
    await exoPosts.add("1", "lunch", "Fish?\nOr rice?");
    await hers.marked("lunch", "1 new 1");
    assert.deepEqual([await hers.box(), await hers.top("tea"), await hers.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`)], [null, top, "tea"]);
    await hers.click("Comments on Lunch at one, 1 new");
    await hers.clickBox();
    await hers.type("Ri");
    await exoPosts.reply("2", "t-1", "Rice is out.");
    await hers.shows("Exo: Fish?\nOr rice?New", "Exo: Rice is out.New");
    assert.deepEqual(await hers.box(), { hint: "Reply", words: "Ri", focused: true });
  } finally {
    await close();
  }
});
