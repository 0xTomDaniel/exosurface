// Exo's comments as they come in on the open surface of a person, in a real browser on a real Pi Roam server; only the model is
// scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { commentedServer, commenter, screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let running: Awaited<ReturnType<typeof commentedServer>>;
let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let cat: typeof ann;
if (skip === false) {
  before(async () => {
    running = await commentedServer();
    server = running.server;
    [ann, cat] = [await personAt(server, "Ann"), await personAt(server, "Cat")];
  });
  after(() => running.close());
}
/** Longer than a comment waits after the last letter. */
const PAUSE = 3000;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Ann's screen, with threads of Cat's on lunch and dinner, for Exo to answer in. Lines enough to scroll, unless told otherwise. */
async function open(count = 40) {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  const lines = Array.from({ length: count }, (_, n) => insert(`line-${String(n)}`, plain, { "": `Line ${String(n)}` }));
  assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("dinner", plain, { "": "Dinner at eight" }), ...lines)).ok);
  const threads = await commenter(server, session, cat);
  await threads.add("1", "lunch", "Soup?");
  await threads.add("2", "dinner", "Fish?");
  const hers = await screenOf(server, ann, session);
  await Promise.all([hers.marked("lunch", "1"), hers.marked("dinner", "1")]);
  const { reply } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  let said = 0;
  return {
    hers,
    /** Exo's answer in the thread on lunch or on dinner. */
    exoSays: async (on: "lunch" | "dinner", text: string) => {
      const told = await reply({ id: `exo-${String(++said)}`, round: 7, asked: { thread: on === "lunch" ? "t-1" : "t-2", text } }, context);
      assert.ok("thread" in told, JSON.stringify(told));
    },
    focused: () => hers.browser.evaluate<string>(`document.activeElement.closest(".b")?.dataset.id ?? document.activeElement.nodeName`),
    close: async () => {
      const errors = hers.errors();
      await hers.close();
      assert.deepEqual(errors, []);
    },
  };
}

void it("shared-page#acceptance-comment-opens, -comment-unread: Exo's comment opens by itself without the focus and stays unread, also once a press elsewhere has closed it; a press in it reads it", { skip }, async () => {
  const { hers, exoSays, focused, close } = await open();
  try {
    const before = await focused();
    await exoSays("dinner", "Fish is in.");
    await hers.shows("Cat: Fish?", "Exo: Fish is in.New");
    assert.deepEqual([await hers.under(), (await hers.box())?.focused, await focused()], [{ after: "dinner", about: ["dinner"] }, false, before]);
    await sleep(1300); // Longer than what is on the screen takes to be read.
    assert.equal(await hers.marks("dinner"), "2 new 1");
    await hers.clickLine("line-3");
    await hers.boxIs(null);
    await sleep(700);
    assert.deepEqual([await hers.marks("dinner"), await focused()], ["2 new 1", "line-3"]);
    await exoSays("lunch", "Soup it is.");
    await hers.shows("Cat: Soup?", "Exo: Soup it is.New");
    // Her line stayed where it was, so they opened partly above the screen.
    await hers.browser.evaluate(`document.querySelector(".thread .msg").scrollIntoView()`);
    await hers.clickBox();
    await hers.marked("lunch", "2");
    assert.equal(await hers.marks("dinner"), "2 new 1");
  } finally {
    await close();
  }
});

void it("roam-page-turns#acceptance-answer-here, shared-page#acceptance-comment-waits: with one block's comments open, Exo's comment on another leaves them open and is unread there", { skip }, async () => {
  const { hers, exoSays, close } = await open();
  try {
    await hers.click("Comments on Lunch at one");
    await hers.shows("Cat: Soup?");
    await exoSays("dinner", "Fish is in.");
    await hers.marked("dinner", "2 new 1");
    await sleep(PAUSE + 1000);
    assert.deepEqual([await hers.texts(), await hers.under(), await hers.marks("dinner")], [["Cat: Soup?"], { after: "lunch", about: ["lunch"] }, "2 new 1"]);
  } finally {
    await close();
  }
});

for (const [page, lines] of [["a long page", 40], ["a page too short to scroll", 4]] as const) void it(`shared-page#acceptance-comment-end-typing: on ${page} a comment that comes while the person types opens after the pause, and the cursor and the line stay`, { skip }, async () => {
  const { hers, exoSays, focused, close } = await open(lines);
  try {
    await hers.clickLine("line-3");
    await hers.type("a");
    const top = await hers.top("line-3");
    await exoSays("dinner", "Fish is in.");
    await hers.marked("dinner", "2 new 1");
    for (let n = 0; n < 4; n++) {
      await sleep(1000);
      await hers.type("b");
      assert.equal(await hers.box(), null, "not while she types");
    }
    await hers.shows("Cat: Fish?", "Exo: Fish is in.New");
    assert.deepEqual([await focused(), Math.abs((await hers.top("line-3")) - top) < 2, await hers.marks("dinner")], ["line-3", true, "2 new 1"]);
    await hers.type("c");
    const words = await hers.browser.evaluate<string>(`document.querySelector('.b[data-id="line-3"] .txt').textContent`);
    assert.ok(words.includes("abbbbc"), words);
  } finally {
    await close();
  }
});
