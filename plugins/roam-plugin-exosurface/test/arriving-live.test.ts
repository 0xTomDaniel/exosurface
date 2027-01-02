// Exo's comments as they come in on the open surface of a person, in a real browser on a real Pi Roam server; only the model is
// scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { TestServer, Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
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

/** Ann's screen, with threads of Cat's on lunch and dinner, for Exo to answer in. Lines enough to scroll, unless told otherwise; `apart`: under a heading of their own, `columns` with two titled columns below them, the first one empty. */
async function open(count = 40, { apart = false, columns = false, viewport }: { readonly apart?: boolean; readonly columns?: boolean; readonly viewport?: Viewport } = {}) {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  const lines = Array.from({ length: count }, (_, n) => insert(`line-${String(n)}`, plain, { "": `Line ${String(n)}` }));
  const column = (ref: string, title: string) => insert(ref, { type: "group", text: true, value: { as: "stack" } }, { "": title }, "set");
  const set = [insert("set", { type: "group", text: false, value: { as: "columns" } }, {}), column("am", "Morning"), column("pm", "Evening"), insert("lamp", plain, { "": "Take the lamp" }, "pm")];
  assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("dinner", plain, { "": "Dinner at eight" }), insert("tea", plain, { "": "Tea at four" }), ...(apart ? [insert("plan", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Plan" })] : []), ...lines, ...(columns ? set : []))).ok);
  const threads = await commenter(server, session, cat);
  await threads.add("1", "lunch", "Soup?");
  await threads.add("2", "dinner", "Fish?");
  const hers = await screenOf(server, ann, session, viewport);
  await Promise.all([hers.marked("lunch", "1"), hers.marked("dinner", "1")]);
  const { reply, commentByExo } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  let said = 0;
  return {
    hers, session,
    /** Exo's answer in the thread on lunch or on dinner. */
    exoSays: async (on: "lunch" | "dinner", text: string) => {
      const told = await reply({ id: `exo-${String(++said)}`, round: 7, asked: { thread: on === "lunch" ? "t-1" : "t-2", text } }, context);
      assert.ok("thread" in told, JSON.stringify(told));
    },
    /** A thread that Exo begins by itself. */
    exoBegins: async (on: string, text: string) => {
      const told = await commentByExo({ id: `exo-${String(++said)}`, round: 7, asked: { ref: on, text } }, context);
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
    assert.deepEqual([await hers.under(), await hers.box(), await focused()], [{ after: "dinner", about: ["dinner"] }, null, before]);
    await sleep(1300); // Longer than what is on the screen takes to be read.
    assert.equal(await hers.marks("dinner"), "2 new 1");
    await hers.clickLine("line-3");
    await hers.shows();
    await sleep(700);
    assert.deepEqual([await hers.marks("dinner"), await focused()], ["2 new 1", "line-3"]);
    await exoSays("lunch", "Soup it is.");
    await hers.shows("Cat: Soup?", "Exo: Soup it is.New");
    // Her line stayed where it was, so they opened partly above the screen.
    await hers.browser.evaluate(`document.querySelector(".thread .msg").scrollIntoView()`);
    await hers.click("Reply");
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

for (const [page, lines] of [["a long page", 40], ["a page too short to scroll", 4]] as const)
  for (const [whose, where] of [["a comment Exo begins in another section", "tea"], ["Exo's answer to someone in her own section", "dinner"]] as const)
    void it(`shared-page#acceptance-comment-end-typing: on ${page} ${whose}, which comes while the person types, opens after the pause, and the cursor and the line stay`, { skip }, async () => {
      const { hers, exoSays, exoBegins, focused, close } = await open(lines, { apart: where === "tea" });
      const [marks, ...shown] = where === "tea" ? ["1 new 1", "Exo: Fish is in.New"] : ["2 new 1", "Cat: Fish?", "Exo: Fish is in.New"];
      try {
        await hers.clickLine("line-3");
        await hers.type("a");
        const top = await hers.top("line-3");
        await (where === "tea" ? exoBegins(where, "Fish is in.") : exoSays(where, "Fish is in."));
        await hers.marked(where, marks);
        for (let n = 0; n < 4; n++) {
          await sleep(1000);
          await hers.type("b");
          assert.deepEqual(await hers.texts(), [], "not while she types");
        }
        await hers.shows(...shown);
        assert.deepEqual([await focused(), Math.abs((await hers.top("line-3")) - top) < 2, await hers.marks(where)], ["line-3", true, marks]);
        await hers.type("c");
        const words = await hers.browser.evaluate<string>(`document.querySelector('.b[data-id="line-3"] .txt').textContent`);
        assert.ok(words.includes("abbbbc"), words);
      } finally {
        await close();
      }
    });

for (const viewport of [WIDE, NARROW]) void it(`shared-page#acceptance-comment-closed: ${String(viewport.width)} wide, a comment Exo begins where the person's cursor is stays closed and counts as new, her next line stands right below hers, and it opens only by a press`, { skip }, async () => {
  const { hers, exoBegins, focused, close } = await open(4, { viewport });
  try {
    const step = (await hers.top("line-2")) - (await hers.top("line-1"));
    await hers.clickLine("line-1");
    await hers.end();
    await exoBegins("line-1", "Is that far?");
    await hers.marked("line-1", "1 new 1");
    await hers.waitFor("1 new reply");
    await sleep(PAUSE + 1000);
    assert.deepEqual([await hers.texts(), await focused()], [[], "line-1"]);
    await hers.enter();
    await hers.wait(`!["line-1", undefined].includes(document.activeElement.closest(".b")?.dataset.id)`);
    const below = (await hers.top(await focused())) - (await hers.top("line-1"));
    assert.ok(Math.abs(below - step) < 2, `${String(below)} px below hers, a line takes ${String(step)}`);
    await hers.browser.evaluate("document.activeElement.blur()");
    await sleep(PAUSE + 1000);
    assert.deepEqual([await hers.texts(), await hers.marks("line-1")], [[], "1 new 1"], "nor once she has left");
    await hers.click("Comments on Line 1, 1 new");
    await hers.shows("Exo: Is that far?New");
    await hers.marked("line-1", "1");
  } finally {
    await close();
  }
});

for (const where of ["under a column's title", "below the last line"])
  for (const [whose, on, opens] of [["her own section", "line-1", false], ["another one", "tea", true]] as const)
    void it(`shared-page#acceptance-comment-closed: with the cursor in the empty line ${where}, which is in no document, a comment Exo begins in ${whose} ${opens ? "opens" : "stays closed"}`, { skip }, async () => {
      const { hers, exoBegins, close } = await open(4, { apart: true, columns: true });
      try {
        if (where === "below the last line") {
          const at = await hers.browser.evaluate<{ x: number; y: number }>(`(({ left, bottom }) => ({ x: left + 60, y: bottom + 30 }))(document.querySelector(".cols").getBoundingClientRect())`);
          for (const type of ["mousePressed", "mouseReleased"]) await hers.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
        } else {
          await hers.clickLine("line-3");
          await hers.end();
          await hers.down();
        }
        const line = `document.activeElement.closest(".txt")`;
        await hers.wait(`${line}?.textContent === "" && ${line}.closest(".col")?.dataset.id === ${where === "below the last line" ? "undefined" : '"am"'}`);
        await exoBegins(on, "Is that far?");
        await hers.marked(on, "1 new 1");
        if (opens) await hers.shows("Exo: Is that far?New");
        else await sleep(PAUSE + 1000);
        assert.deepEqual(await hers.texts(), opens ? ["Exo: Is that far?New"] : []);
        assert.equal(await hers.browser.evaluate(`${line}?.checkVisibility()`), true, "the cursor is there still");
      } finally {
        await close();
      }
    });

/** What has Exo begin a thread on that line (`commentedServer`). */
const WANTS = "Exo, comment on line-1";
type Hers = Awaited<ReturnType<typeof open>>["hers"];
const WAYS = {
  "from the circle": async (hers: Hers) => {
    await hers.click("Ask Exo");
    await hers.type(WANTS);
    await hers.enter();
  },
  "by @Exo in a line": async (hers: Hers) => {
    await hers.clickLine("line-3");
    await hers.end();
    await hers.enter();
    await hers.type(`@Exo ${WANTS}`);
    await hers.enter();
  },
};
for (const viewport of [WIDE, NARROW])
  for (const [how, asks] of Object.entries(WAYS))
    for (const isTyping of [false, true])
      void it(`shared-page#acceptance-comment-closed: ${String(viewport.width)} wide, a thread Exo begins for a request ${how} opens in the section the cursor of who asked is in, ${isTyping ? "after the pause as she types again, and her line stays" : "at once"}`, { skip }, async () => {
        const { hers, focused, close } = await open(4, { viewport });
        try {
          await asks(hers);
          await hers.clickLine("line-2");
          if (isTyping) {
            const isThere = () => hers.marks("line-1").then((marks) => marks === "1 new 1");
            for (const end = Date.now() + 20_000; !(await isThere()); await sleep(300)) {
              assert.ok(Date.now() < end, "Exo commented");
              await hers.type("a");
            }
            const top = await hers.top("line-2");
            for (let n = 0; n < 4; n++) {
              assert.deepEqual(await hers.texts(), [], "not while she types");
              await hers.type("b");
              await sleep(1000);
            }
            await hers.shows("Exo: Is that far?New");
            assert.ok(Math.abs((await hers.top("line-2")) - top) < 2, "her line stays");
          } else await hers.shows("Exo: Is that far?New");
          assert.deepEqual([await focused(), await hers.marks("line-1")], ["line-2", "1 new 1"]);
        } finally {
          await close();
        }
      });

void it("shared-page#acceptance-comment-closed: a thread Exo begins for Ann's request opens for her and stays closed for Cat, whose cursor is in that section too", { skip }, async () => {
  const { hers, session, close } = await open(4);
  const his = await screenOf(server, cat, session);
  try {
    await his.clickLine("line-3");
    await WAYS["from the circle"](hers);
    await hers.clickLine("line-2");
    await hers.shows("Exo: Is that far?New");
    await his.marked("line-1", "1 new 1");
    await sleep(PAUSE + 1000);
    assert.deepEqual(await his.texts(), []);
    assert.deepEqual(his.errors(), []);
  } finally {
    await his.close();
    await close();
  }
});

void it("shared-page#acceptance-comment-closed: a thread Exo begins as it looks at a finished edit of hers stays closed in the section her cursor is in", { skip }, async () => {
  const { hers, close } = await open(4);
  try {
    await hers.clickLine("line-3");
    await hers.end();
    await hers.type(` ${WANTS}`);
    await hers.clickLine("line-2");
    await hers.marked("line-1", "1 new 1");
    await sleep(PAUSE + 1000);
    assert.deepEqual(await hers.texts(), []);
  } finally {
    await close();
  }
});
