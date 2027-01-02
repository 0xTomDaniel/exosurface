// A surface opened in Pi Roam, in a real browser: its live document in today's look, and every size of it drawn whole.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { longTable } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { everyKind, insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();

void it("draws every kind of block of the live document, in today's look, and follows Exo's next change", { skip }, async () => {
  const surface = await openSurface(everyKind("a"));
  try {
    const { browser } = surface.page;
    const lines = new Map((await surface.lines()).map((line) => [line.ref, line]));
    assert.deepEqual(
      ["a-heading", "a-callout", "a-line", "a-bullet", "a-divider", "a-table", "a-seats"].map((ref) => [lines.get(ref)?.type, lines.get(ref)?.words]),
      [["h1", "Our trip"], ["callout", "Bring cash"], ["text", "Pack bags"], ["bullet", "Lock the door"], ["divider", ""], ["view", "Costs"], ["amount", "Seats"]],
    );
    assert.deepEqual(["a-heading", "a-line", "a-table"].map((ref) => lines.get(ref)?.size), ["30px", "16px", "18px"], "the sizes of today's page");
    await surface.shows("window seat"); // Its editor opens after the page is drawn.
    const words = await surface.words();
    for (const said of ["Flights", "Who pays", "$1,200", "about 40", "Day 1", "More", "Note", "Fish", "Rice", "Book it", "The way", "airport"]) assert.ok(words.includes(said), `${said} in: ${words}`);
    // Not the document alone: what is around the sheet scrolls or cuts on its own.
    const wider = `(() => { const all = []; for (let one = document.querySelector(".sheet"); one; one = one.parentElement) if (one.scrollWidth > one.clientWidth) all.push(one.className || one.nodeName); return all; })()`;
    assert.deepEqual(await browser.evaluate<readonly string[]>(wider), [], "nothing wider than the page");

    const { exo } = surface;
    const title = () => browser.evaluate<string>(`(({ offsetHeight, innerText }) => offsetHeight > 0 ? innerText : "not to be seen")(document.querySelector('[data-id="a-callout"] .exo-callout-title') ?? {})`);
    assert.equal(await title(), "Mind", "a callout's title");
    assert.ok((await exo.act({ do: "text", ref: "a-callout", slot: "title", old: "Mind", new: "Mind this" })).ok);
    await surface.shows("Mind this");
    assert.equal(await title(), "Mind this");
    assert.ok((await exo.act({ do: "text", ref: "a-line", old: "bags", new: "lunch" }, { do: "remove", ref: "a-callout" })).ok);
    await surface.upToDate();
    assert.deepEqual((await surface.lines()).filter(({ ref }) => ["a-line", "a-callout"].includes(ref)).map(({ ref, words }) => [ref, words]), [["a-line", "Pack lunch"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a page that is left when it has the document and what Exo does, and cannot act yet, leaves no warning", { skip }, async () => {
  const surface = await openSurface([insert("line", plain, { "": "Pack bags" })]);
  try {
    const { browser } = surface;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const { send } = WebSocket.prototype, heard = new WeakSet();
      const says = (data, word) => (typeof data === "string" ? data : new TextDecoder().decode(data)).includes(word);
      WebSocket.prototype.send = function (data) {
        if (!heard.has(this)) this.addEventListener("message", ({ data: told }) => { window.hasDocument ||= says(told, "mayEdit"); window.hasExo ||= says(told, "undelivered"); });
        heard.add(this);
        if (says(data, "surface-acts")) window.asksForActs = true;
        else send.call(this, data);
      };
    }` });
    await browser.reload();
    await browser.wait("window.hasDocument && window.hasExo && window.asksForActs");
    // The page has drawn with it by then.
    await browser.evaluate("new Promise((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(done); }); }); })");
    assert.equal(await browser.evaluate(`document.querySelector(".exo-editor")`), null, "the surface waits for the rest");
    await browser.open("about:blank");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Home left by the browser's Forward when it is known to be Home, and its name is not there yet, leaves no warning", { skip }, async () => {
  const surface = await openSurface([insert("line", plain, { "": "Pack bags" })]);
  try {
    const { browser } = surface;
    // The start address comes before the surface; it leads to Home, whose name stays on its way.
    await browser.evaluate(`void (() => {
      const { send } = WebSocket.prototype, heard = new WeakSet();
      const read = (data) => typeof data === "string" ? data : new TextDecoder("latin1").decode(data);
      WebSocket.prototype.send = function (data) {
        if (!heard.has(this)) this.addEventListener("message", ({ data: told }) => { window.isHome ||= read(told).includes('"home"'); });
        heard.add(this);
        if (/pi\\.things\\.workspace(?![\\w.-])/.test(read(data))) window.asksForName = true;
        else send.call(this, data);
      };
      window.here = location.href;
      history.replaceState({}, "", "/");
      history.pushState({}, "", here);
      dispatchEvent(new PopStateEvent("popstate"));
    })()`);
    await surface.shows("Pack bags");
    await browser.evaluate("history.back()");
    await browser.wait("window.isHome && window.asksForName");
    // The page has drawn with it by then.
    await browser.evaluate("new Promise((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(done); }); }); })");
    assert.equal(await browser.evaluate(`document.querySelector(".exo-editor")`), null, "Home waits for its name");
    await browser.evaluate("history.forward()");
    await surface.shows("Pack bags");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("draws what a card and an open toggle hold once, a diagram in a card as outside one, and a slider", { skip }, async () => {
  const group = (value: Extract<BlockBody, { type: "group" }>["value"]): BlockBody => ({ type: "group", text: true, value }) as BlockBody;
  const surface = await openSurface([
    insert("card", group({ as: "card" }), { "": "Hotel" }),
    insert("in-card", plain, { "": "Near the river" }, "card"),
    insert("way", { type: "diagram", text: true, value: {} }, { "": "The way", source: "graph LR; home-->airport" }, "card"),
    insert("toggle", group({ as: "toggle", open: true }), { "": "Rules" }),
    insert("in-toggle", plain, { "": "Quiet after ten" }, "toggle"),
    insert("slider", { type: "input", text: true, value: { holds: "number", value: 3, unit: "", slider: { min: 0, max: 10 } } }, { "": "Nights" }),
  ]);
  try {
    const words = await surface.words();
    for (const said of ["Hotel", "Near the river", "Rules", "Quiet after ten", "Nights", "The way"]) assert.equal(words.split(said).length, 2, `${said}, once, in: ${words}`);
    assert.equal(await surface.page.browser.evaluate(`document.querySelectorAll(".sheet .sk").length`), 0);
    await surface.shows("airport");
    // Drawn, not its source.
    await surface.page.browser.wait(`!document.querySelector(".sheet").innerText.includes("graph LR")`);
    await surface.page.browser.wait(`document.querySelector('[data-id="slider"] input[type=range]').matches(":enabled")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

const WAY = "flowchart TD\n  home[Leave home] --> gate{Early?}\n  gate -->|yes| coffee[Coffee]\n  gate -->|no| train[Train]";
/** What loads the drawing of diagrams in Pi Roam's page. */
const ENGINE = "*/lazy.*.js";
/** In the page: each frame of the diagram `way` in which its source can be read, and each new height of its drawing. A pixel, which it can lose when its font comes, is none. */
const EACH_FRAME = `{
  window.read = []; window.heights = [];
  const look = () => {
    const drawing = document.querySelector('[data-id="way"] .viz');
    if (drawing) {
      if (drawing.innerText.includes("-->")) window.read.push(Math.round(performance.now()));
      const height = Math.round(drawing.getBoundingClientRect().height);
      if (!(Math.abs(window.heights.at(-1) - height) < 2)) window.heights.push(height);
    }
    requestAnimationFrame(look);
  };
  look();
}`;
const way = insert("way", { type: "diagram", text: true, value: {} }, { "": "The way", source: WAY });
/** From now on Pi Roam's service worker answers nothing, so that the page's own requests can be held or refused. */
const byItself = async (browser: { readonly call: (method: string, params: object) => Promise<unknown> }) => {
  await browser.call("Network.enable", {});
  await browser.call("Network.setBypassServiceWorker", { bypass: true });
};
const WAY_DRAWN = `document.querySelector('[data-id="way"] .viz [data-state="drawn"] svg')`;
const WAY_LOADS = `document.querySelector('[data-id="way"] .viz [data-state="loading"]')`;

void it("a diagram of Exo's has a quiet place until it is drawn, never its source, and grows once", { skip }, async () => {
  const surface = await openSurface([insert("line", plain, { "": "Pack bags" })]);
  try {
    const { page: { browser }, exo } = surface;
    await surface.shows("Pack bags");
    await browser.evaluate(EACH_FRAME);
    await byItself(browser);
    await browser.call("Fetch.enable", { patterns: [{ urlPattern: ENGINE }] });
    assert.ok((await exo.act(way)).ok);
    await browser.wait(WAY_LOADS);
    await sleep(300);
    assert.equal(await browser.evaluate(`Boolean(${WAY_LOADS})`), true, "the drawing is held back");
    await browser.call("Fetch.disable", {});
    await browser.wait(WAY_DRAWN);
    await sleep(300);
    assert.deepEqual(await browser.evaluate("window.read"), [], "frames with the source in them");
    const heights = await browser.evaluate<readonly number[]>("window.heights");
    assert.equal(heights.length, 2, `its quiet height, then the drawing's: ${heights.join(", ")}`);
    assert.ok((heights[0] ?? 0) < (heights[1] ?? 0), `it grows: ${heights.join(", ")}`);

    await browser.evaluate("window.heights = []");
    assert.ok((await exo.act({ do: "text", ref: "way", slot: "source", old: "Coffee", new: "Tea" })).ok);
    await browser.wait(`${WAY_DRAWN}?.textContent.includes("Tea")`);
    await sleep(300);
    assert.deepEqual(await browser.evaluate("window.read"), [], "nor when Exo changes it");
    assert.equal(await browser.evaluate("window.heights.length"), 1, "a change of a word moves nothing below it");
    // Words in a line are played letter by letter; of a source each step but the last would be half-written.
    assert.ok((await exo.act({ do: "text", ref: "way", slot: "source", old: "train[Train]", new: "train[Train]\n  train --> late{Late?}\n  late -->|yes| taxi[Taxi]" })).ok);
    await browser.wait(`${WAY_DRAWN}?.textContent.includes("Taxi")`);
    await sleep(300);
    assert.deepEqual(await browser.evaluate("window.read"), [], "nor while it adds to it");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const [what, method, params] of [
  ["cannot be loaded", "Network.setBlockedURLs", { urls: [ENGINE] }],
  ["never comes", "Fetch.enable", { patterns: [{ urlPattern: ENGINE }] }],
] as const)
  void it(`a diagram whose drawing ${what} shows its source in the end`, { skip }, async () => {
    const surface = await openSurface([insert("line", plain, { "": "Pack bags" })]);
    try {
      const { page: { browser }, exo } = surface;
      await surface.shows("Pack bags");
      await byItself(browser);
      await browser.call(method, params);
      assert.ok((await exo.act(way)).ok);
      await browser.wait(`document.querySelector('[data-id="way"] .viz')?.innerText.includes("gate -->|yes| coffee[Coffee]")`);
    } finally {
      await surface.close();
    }
  });

void it("draws a table of 200 rows and a cell of 3,000 letters whole", { skip }, async () => {
  const letters = "long ".repeat(600).trim();
  const surface = await openSurface(longTable(200, letters));
  try {
    const rows = await surface.page.browser.evaluate<readonly string[]>(
      `[...document.querySelectorAll('[data-id="long"] table tr')].filter((row) => row.getBoundingClientRect().height > 0).map((row) => row.innerText)`,
    );
    assert.equal(rows.length, 201, "the names and 200 rows");
    assert.ok(rows[200]?.includes(letters), "the last cell to its last letter");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("draws on when the last tab of a group is removed, and shows a tab that is put in again", { skip }, async () => {
  const tab = (ref: string, words: string) => insert(ref, { type: "group", text: true, value: { as: "tab" } }, { "": words }, "tabs");
  const surface = await openSurface([insert("tabs", { type: "group", text: false, value: { as: "tabs" } }, {}), tab("one", "Day 1"), insert("in", plain, { "": "Castle" }, "one"), insert("after", plain, { "": "Pack bags" })]);
  try {
    const { exo } = surface;
    /** The names one can pick a tab by. */
    const picks = () => surface.page.browser.evaluate<readonly string[]>(`[...document.querySelectorAll('[data-id="tabs"] [role="tab"]')].map((tab) => tab.innerText.trim())`);
    await surface.shows("Castle");
    assert.deepEqual(await picks(), ["Day 1"]);
    assert.ok((await exo.act({ do: "remove", ref: "one" })).ok);
    // Not upToDate(): it does not look at a tab or what it holds, so it may come back before the page is drawn anew.
    let words = await surface.words();
    for (const end = Date.now() + 15_000; words.includes("Day 1") || words.includes("Castle"); words = await surface.words()) {
      if (Date.now() > end) assert.fail(`the removed tab is still on the page: ${words}`);
      await sleep(20);
    }
    assert.ok(words.includes("Pack bags"), words);
    assert.ok((await exo.act(tab("two", "Day 2"), insert("in-2", plain, { "": "Harbour" }, "two"), { do: "text", ref: "after", old: "bags", new: "lunch" })).ok);
    for (const said of ["Day 2", "Harbour", "Pack lunch"]) await surface.shows(said);
    assert.deepEqual(await picks(), ["Day 2"], "drawn as tabs again");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
