// Words not sent, refused or typed too early are kept, in real browsers: shared-page#acceptance-insert on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { oneServer } from "./one-server.ts";
import { drawn, hold, line, offeredBy, same, saved, skip, type Surface, until, watched } from "./writing-live.ts";

const openSurface = await oneServer();

void it("a new line that was not sent yet comes back after a reload, with a word composed in it", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "last")]);
  try {
    await surface.putCaret("one");
    await hold(surface);
    await surface.typeEach(" line");
    await surface.press("Enter");
    const compose = (text: string) => surface.browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await compose("k");
    await compose("kan");
    await surface.type("缶");
    await surface.typeEach(" and more");
    const all = ["first line", "缶 and more", "last"];
    assert.deepEqual(await drawn(surface), all);
    assert.deepEqual(await saved(surface), ["first", "last"]);
    await surface.browser.reload();
    await until("the line and its words are saved, once", async () => same(await saved(surface), all));
    await until("and shown", async () => same(await drawn(surface), all));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a refused line goes away again, says why, and this device keeps its words", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "last")]);
  try {
    await surface.putCaret("one");
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("mine to keep");
    assert.deepEqual(await drawn(surface), ["first", "mine to keep", "last"]);
    assert.ok((await surface.exo.act({ do: "remove", ref: "two" })).ok);
    await release();
    await until("the line is taken back", async () => same(await drawn(surface), ["first"]));
    await surface.shows("Nothing was changed.");
    await until("this device keeps its words", () => surface.browser.evaluate<boolean>(`Object.values(localStorage).some((kept) => kept.includes("mine to keep") && kept.includes("refused"))`));
    assert.deepEqual(await saved(surface), ["first"]);
  } finally {
    await surface.close();
  }
});

void it("a split not sent yet comes back after a reload with what was typed in both parts; one whose mark is gone loses no letters", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags and shoes")]);
  try {
    await surface.putCaret("one", 9);
    await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("Buy");
    await surface.putCaret("one");
    await surface.typeEach(" now");
    const all = ["Pack bags now", "Buy and shoes"];
    assert.deepEqual(await drawn(surface), all);
    await surface.browser.reload();
    await until("both parts are saved, once", async () => same(await saved(surface), all));
    await until("and shown", async () => same(await drawn(surface), all));

    await surface.putCaret("one", 4);
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("mine to keep");
    assert.ok((await surface.exo.act({ do: "text", ref: "one", old: "Pack bags now", new: "Other words" })).ok);
    await release();
    await until("the line is drawn anew", async () => same(await drawn(surface), ["Other words", "Buy and shoes"]));
    await until("this device keeps the letters", () => surface.browser.evaluate<boolean>(`Object.values(localStorage).some((kept) => kept.includes("mine to keep") && kept.includes("refused"))`));
    await surface.putCaret("one", 5);
    await surface.press("Enter");
    await until("Enter works again", async () => same(await saved(surface), ["Other", " words", "Buy and shoes"]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** While `window.late`, what the page asks to open a text stays on its way, or "all" it sends, until `window.arrive()`. */
const LATE = `(() => {
  window.late = true;
  const { send } = WebSocket.prototype;
  const kept = [];
  WebSocket.prototype.send = function (data) {
    if (window.late === "all" || window.late && (typeof data === "string" ? data : new TextDecoder().decode(data)).includes('"slot"')) kept.push([this, data]);
    else send.call(this, window.refused === undefined ? data : spoilt(data, window.refused));
  };
  // All that asks for the text of the line refused, whenever it goes, arrives as nothing the server can take: "slut" for "slot", the other bytes as they are.
  const spoilt = (data, ref) => {
    const bytes = new Uint8Array(ArrayBuffer.isView(data) ? data.slice() : data.slice(0));
    const at = new TextDecoder("latin1").decode(bytes).indexOf('"ref":"' + ref + '","slot"');
    if (at >= 0) bytes[at + ref.length + 12] = "u".charCodeAt(0);
    return bytes;
  };
  window.arrive = (refused) => { window.late = false; window.refused = refused; for (const [socket, data] of kept.splice(0)) WebSocket.prototype.send.call(socket, data); };
})()`;

/** A surface of 120 lines, open at Ann's and at Bob's: one hand of hers, and what she and he see. */
async function longList(viewport: Viewport, does: (list: Awaited<ReturnType<typeof handsOn>>) => Promise<void>) {
  const surface = await openSurface(Array.from({ length: 120 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)} here`)), viewport);
  try {
    await does(await handsOn(surface, viewport));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
async function handsOn(surface: Surface, viewport: Viewport) {
  const { browser } = surface;
  const bob = await surface.another("Bob");
  /** Before letter 5 of a line, as soon as its words are there. */
  const press = async (ref: string) => {
    await browser.wait(`${surface.part(ref, ".txt")}?.firstChild?.length > 4`);
    const { x, y } = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(() => { const range = document.createRange(); const words = ${surface.part(ref, ".txt")}.firstChild; range.setStart(words, 5); range.setEnd(words, 6); const { left, top, bottom } = range.getBoundingClientRect(); return { x: left + 1, y: (top + bottom) / 2 }; })()`);
    if (viewport.phone) for (const [type, touchPoints] of [["touchStart", [{ x, y }]], ["touchEnd", []]] as const) await browser.call("Input.dispatchTouchEvent", { type, touchPoints });
    else for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await until(`the cursor is in ${ref}`, async () => (await surface.caret()).startsWith(`${ref}: Line |`));
  };
  const isIn = async (ref: string, words: string) => {
    const at = Number(ref.slice(1));
    await until(`${ref} is saved: ${words}`, async () => (await saved(surface))[at] === words);
    for (const one of [surface, bob]) await until(`${ref} is shown: ${words}`, async () => (await drawn(one))[at] === words);
  };
  const isShut = async (ref: string) => { assert.equal(await browser.evaluate(`${surface.part(ref, ".txt")}.isContentEditable`), false, "its text is not open"); };
  const kept = (words: string) => browser.evaluate<boolean>(`Object.values(localStorage).some((kept) => kept.includes(${JSON.stringify(words)}))`);
  return { surface, press, isIn, isShut, kept };
}
for (const [how, viewport] of [["a click", WIDE], ["a tap", NARROW]] as const) {
  void it(`${how} on words whose text is not open yet puts the cursor there, and what is typed then is in them once`, { skip }, () =>
    longList(viewport, async ({ surface, press, isIn, isShut, kept }) => {
      const { browser } = surface;
      // As it comes, with nothing held back.
      await browser.reload();
      await press("l2");
      await surface.typeEach("new ");
      await isIn("l2", "Line new 2 here");
      // The text comes late, and Exo changes the words before the cursor meanwhile.
      await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LATE });
      await browser.reload();
      await browser.wait(`${surface.part("l5", ".txt")}?.textContent`);
      await isShut("l5");
      await press("l5");
      await surface.typeEach("new ");
      assert.equal(await surface.caret(), "l5: Line new |5 here");
      assert.ok((await surface.exo.act({ do: "text", ref: "l5", old: "Line", new: "One long line" })).ok);
      await until("this device keeps it", () => kept("new "));
      // One that is pressed and left is as before.
      await press("l6");
      await press("l7");
      await surface.typeEach("too ");
      assert.ok((await surface.exo.act({ do: "text", ref: "l6", old: "Line", new: "Other" })).ok);
      await browser.evaluate("window.arrive()");
      await isIn("l5", "One long line new 5 here");
      await isIn("l6", "Other 6 here");
      await isIn("l7", "Line too 7 here");
      await surface.typeEach("and ");
      await isIn("l7", "Line too and 7 here");
    }));
  void it(`${how} on words far up, right after a jump there, is as good, also when the page is loaded again before their text is open`, { skip }, () =>
    longList(viewport, async ({ surface, press, isIn, isShut, kept }) => {
      const { browser } = surface;
      await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LATE });
      await browser.reload();
      await browser.evaluate("window.arrive()");
      // A jump far down and back, and a reload before the text is there.
      const jump = (to: string) => browser.evaluate(`${surface.part(to, ".txt")}.scrollIntoView({ block: "center" })`);
      await until("the first lines are open", () => browser.evaluate<boolean>(`${surface.part("l8", ".txt")}?.isContentEditable === true`));
      await jump("l119");
      await until("the first lines are shut", () => browser.evaluate<boolean>(`!${surface.part("l8", ".txt")}.isContentEditable`));
      // All of it: Roam may still hold the text for the page, which then asks less.
      await browser.evaluate(`window.late = "all"`);
      await jump("l8");
      await isShut("l8");
      await press("l8");
      await surface.typeEach("new ");
      await until("this device keeps that", () => kept("new "));
      await browser.reload();
      await browser.wait("window.late");
      await browser.evaluate("window.arrive()");
      await isIn("l8", "Line new 8 here");
    }));
}

/** Types in lines whose texts are not open yet: what they cannot take is offered, and an act behind it goes on. */
async function withEarly(does: (surface: Surface, early: { readonly typeIn: (ref: string, words: string) => Promise<void>; readonly offered: () => Promise<readonly string[]>; readonly goesOn: (words: string) => Promise<void> }) => Promise<void>) {
  const surface = await openSurface([line("aa", "Pack bags"), line("bb", "Call Anna"), line("cc", "Lock up")]);
  try {
    const { browser } = surface;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LATE });
    const typeIn = async (ref: string, words: string) => {
      const one = surface.part(ref, ".txt");
      await browser.wait(`${one}?.textContent`);
      assert.equal(await browser.evaluate(`${one}.isContentEditable`), false, "its text is not open");
      const { x, y } = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(({ left, top, height }) => ({ x: left + 2, y: top + height / 2 }))(${one}.getBoundingClientRect())`);
      for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await surface.typeEach(words);
    };
    const offered = () => browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".refused .said")].map((one) => one.textContent)`);
    /** An act waits for all that was typed before it. */
    const goesOn = async (words: string) => {
      await surface.putCaret("bb");
      await surface.press("Enter");
      await surface.typeEach(words);
      await until(`the act behind them is saved: ${words}`, async () => (await saved(surface)).includes(words));
    };
    await browser.reload();
    await does(surface, { typeIn, offered, goesOn });
  } finally {
    await surface.close();
  }
}

void it("words typed in a line that is taken away before its text is open are offered once, also when it comes back, and what waits behind them goes on", { skip }, () =>
  withEarly(async (surface, { typeIn, offered, goesOn }) => {
    await typeIn("aa", "mine ");
    assert.ok((await surface.exo.act({ do: "remove", ref: "aa" })).ok);
    await until("its words are offered", async () => same(await offered(), ["mine "]));
    await until("the line is gone", async () => same(await drawn(surface), ["Call Anna", "Lock up"]));
    assert.ok((await surface.exo.act({ do: "putBack", ref: "aa" })).ok);
    await until("the line is back", async () => same(await drawn(surface), ["Pack bags", "Call Anna", "Lock up"]));
    await surface.browser.evaluate("window.arrive()");
    await goesOn("one more");
    assert.deepEqual(await saved(surface), ["Pack bags", "Call Anna", "one more", "Lock up"]);
    assert.deepEqual(await offered(), ["mine "]);
    assert.deepEqual(surface.errors(), []);
  }));

void it("words typed in a line whose text the server refuses to open are offered once, and what waits behind them goes on", { skip }, () =>
  withEarly(async (surface, { typeIn, offered, goesOn }) => {
    await typeIn("cc", "too ");
    await surface.browser.evaluate("window.arrive('cc')");
    await until("they are offered", async () => same(await offered(), ["too "])).catch(async (error: unknown) => {
      // Words that are neither offered nor saved are lost.
      throw new Error(`saved instead: ${JSON.stringify(await saved(surface))}`, { cause: error });
    });
    await surface.says("cc", "Lock up");
    assert.equal(await surface.browser.evaluate(`${surface.part("cc", ".txt")}.isContentEditable`), false);
    await goesOn("and more");
    assert.deepEqual(await saved(surface), ["Pack bags", "Call Anna", "and more", "Lock up"]);
    assert.deepEqual(await offered(), ["too "]);
  }));

/** Breaks the page's connection, and what the next one asks of the surface finds nobody until `whole`: the surface goes, and comes back on the same page. What the page was still to send is lost. */
const BREAKS = `(() => {
  const links = new Set(), { send } = WebSocket.prototype;
  let how = "whole";
  // "surface-documenx": nobody serves that, so the page waits for it.
  const spoilt = (data) => {
    const bytes = new Uint8Array(ArrayBuffer.isView(data) ? data.slice() : data.slice(0));
    const at = new TextDecoder("latin1").decode(bytes).indexOf("surface-document");
    if (at >= 0) bytes[at + 15] = "x".charCodeAt(0);
    return bytes;
  };
  WebSocket.prototype.send = function (data) {
    links.add(this);
    if (how !== "silent") send.call(this, how === "spoilt" ? spoilt(data) : data);
  };
  window.link = (now) => {
    how = now;
    if (now === "silent") return;
    for (const one of links) one.close();
    links.clear();
  };
})()`;
for (const [who, role] of [["someone who may write no more is offered all of a refused paste and what they typed after it", "viewer"], ["someone who may still write has a paste, what they typed after it and in another line saved once", undefined]] as const)
  void it(`when the connection fails and the surface goes and comes back on the same page, ${who}`, { skip }, async () => {
    const surface = await openSurface([line("one", "first"), line("two", "")]);
    try {
      const bob = await surface.another("Bob");
      const { browser } = bob;
      const story = await watched(bob);
      await browser.evaluate(BREAKS);
      await bob.putCaret("two");
      await browser.evaluate(`window.link("silent")`);
      await bob.paste("Pack bags\nBook the train");
      await bob.typeEach(" typed after");
      if (role === undefined) {
        await bob.putCaret("one");
        await bob.typeEach(" and more");
      } else await surface.role(bob, role);
      await browser.evaluate(`window.link("spoilt")`);
      await until("the surface goes", () => browser.evaluate<boolean>(`document.querySelector(".sheet") === null`), story);
      await browser.evaluate(`window.link("whole")`);
      const all = role === undefined ? ["first and more", "Pack bags", "Book the train typed after"] : ["first", ""];
      await until("it is back", async () => same(await drawn(bob), all), story);
      const offered = role === undefined ? [] : ["Pack bags\nBook the train", " typed after"];
      await until("nothing is lost", async () => same(await offeredBy(bob), offered), story);
      await until("it is saved", async () => same(await saved(surface), all), story);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
