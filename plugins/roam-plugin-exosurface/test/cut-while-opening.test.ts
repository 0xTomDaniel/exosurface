// The connection breaks once in the moment the page opens its texts, in a real browser on a real Pi Roam server: without a reload
// every line and field comes back to be typed in, and what was typed before its text was open is saved, once.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Browser, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, newSurface } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const LINES = [
  insert("lunch", plain, { "": "Lunch" }),
  insert("note", { type: "input", text: true, value: { holds: "words", long: true } }, { "": "Note", value: "window" }),
];
const OPEN = `[...document.querySelectorAll(".sheet .txt")].every((one) => one.contentEditable === "plaintext-only") && document.querySelector('.b[data-id="note"] textarea:enabled')?.readOnly === false`;

/**
 * Gives every page of `browser` a `breaking`. Once a page is told to `cutAt` a number, all it sends from its first hold of a text on
 * waits for `go`, and right after that many calls that open a text its connection is gone.
 */
const breakable = (browser: Browser) => browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
  const late = [];
  let holding = false;
  const breaking = window.breaking = {
    cutAt: Number(sessionStorage.cutAt ?? 0), opened: 0, cut: false,
    get waits() { return late.length > 0; },
    go() { holding = undefined; for (const [one, data] of late.splice(0)) one.pass(data); },
  };
  window.WebSocket = class extends WebSocket {
    constructor(...to) {
      super(...to);
      this.addEventListener("message", (event) => { if (this.gone) event.stopImmediatePropagation(); });
    }
    send(data) {
      const words = new TextDecoder("latin1").decode(data);
      if (breaking.cutAt > 0 && holding === false && words.includes('"slot":"')) holding = true;
      if (holding) late.push([this, data.slice()]);
      else this.pass(data);
    }
    pass(data) {
      if (this.gone) return;
      super.send(data);
      if (holding !== undefined || breaking.cut || !new TextDecoder("latin1").decode(data).endsWith("{}")) return;
      if (++breaking.opened !== breaking.cutAt) return;
      breaking.cut = this.gone = true;
      setTimeout(() => { this.close(); });
    }
  };
}` });

/** Ann's browser, on the one server of this file. */
let opened: Awaited<ReturnType<typeof open>>;
async function open() {
  const ann = await openSurface([]);
  try {
    await breakable(ann.browser);
    return { ann, pi: (await thingsStore(ann.page.server.host, context)).pi };
  } catch (error) {
    await ann.close();
    throw error;
  }
}
if (skip === false) {
  before(async () => { opened = await open(); });
  after(async () => { await opened.ann.close(); });
}

/** Ann on a new surface with LINES, every text open. */
async function onLines() {
  const { ann, pi } = opened;
  const { page, browser } = ann;
  const session = await newSurface(page.server, page.as);
  const exo = await clientOf(page.server, exoOf(session), session);
  const put = await exo.act(...LINES);
  assert.ok(put.ok);
  const address = page.origin + targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView });
  await browser.evaluate("sessionStorage.clear()");
  await browser.open(address);
  await browser.wait(OPEN);
  return {
    ann, address, browser,
    /** The words of the blocks as saved, once they are these. */
    saved: async (now: (blocks: Awaited<ReturnType<typeof exo.read>>["blocks"]) => unknown, wanted: unknown) => {
      for (const end = Date.now() + 10_000; ;) {
        const found = now((await exo.read()).blocks);
        if (JSON.stringify(found) === JSON.stringify(wanted) || Date.now() > end) {
          assert.deepEqual(found, wanted);
          return;
        }
        await sleep(20);
      }
    },
  };
}

/** Loads the page anew, to be cut at this call, and types at the end of its first line before that line's text is open. */
async function typesEarly({ browser, typeEach }: Awaited<ReturnType<typeof openSurface>>, cutAt: number, words: string) {
  await browser.evaluate(`sessionStorage.cutAt = "${String(cutAt)}"`);
  await browser.reload();
  await browser.wait("window.breaking.waits");
  const line = `document.querySelector('.b[data-id="lunch"] .txt')`;
  await browser.wait(line);
  const place = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(({ left, top, height }) => ({ x: left + 2, y: top + height / 2 }))(${line}.getBoundingClientRect())`);
  for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1 });
  await browser.evaluate(`getSelection().collapse(${line}, ${line}.childNodes.length)`);
  await typeEach(words);
}

void it("a connection cut at the opening of a new line's text takes neither the line nor what is typed in it", { skip }, async () => {
  const { ann, browser, saved } = await onLines();
  await ann.putCaret("lunch");
  await browser.evaluate("void (window.breaking.cutAt = 1)");
  await ann.press("Enter");
  await browser.wait("window.breaking.waits");
  await ann.typeEach("Soup");
  await browser.evaluate("window.breaking.go()");
  await browser.wait("window.breaking.cut");
  await ann.typeEach(" and bread");
  const made = (await ann.caret()).split(":")[0] ?? "";
  assert.equal(await ann.caret(), `${made}: Soup and bread|`);
  await saved((blocks) => blocks.map(({ words }) => words[""]), ["Lunch", "Soup and bread", "Note"]);
  await browser.wait(OPEN);
  await ann.typeEach("!");
  await saved((blocks) => blocks.find(({ ref }) => ref === made)?.words[""], "Soup and bread!");
  assert.deepEqual(ann.errors(), []);
});

// Each of the three texts of LINES is opened by a call of its own. The last test cuts at the first.
for (const [at, which] of [[2, "second"], [3, "third"]] as const)
  void it(`a connection cut at the ${which} of the calls that open the page's texts takes no line, no field and no typed word`, { skip }, async () => {
    const { ann, browser, saved } = await onLines();
    await typesEarly(ann, at, " at one");
    await browser.evaluate("window.breaking.go()");
    await browser.wait("window.breaking.cut");
    await ann.type("!");
    await browser.wait(OPEN);
    await browser.evaluate(`document.querySelector('.b[data-id="note"] textarea').select()`);
    await ann.type("aisle");
    await saved((blocks) => blocks.map(({ ref, words }) => [ref, words]), [["lunch", { "": "Lunch at one!" }], ["note", { "": "Note", value: "aisle" }]]);
    assert.deepEqual(ann.errors(), []);
  });

void it("what another person types in the same line during the cut stands beside what was typed before the line's text was open", { skip }, async () => {
  const { ann, address, browser, saved } = await onLines();
  const bob = await ann.another("Bob");
  await bob.browser.open(address);
  await typesEarly(ann, 1, " at one");
  await bob.putCaret("lunch", 0);
  await bob.typeEach("Our ");
  await browser.evaluate("window.breaking.go()");
  await browser.wait("window.breaking.cut");
  await bob.typeEach("big ");
  await ann.type("!");
  await browser.wait(OPEN);
  for (const one of [ann, bob]) await one.says("lunch", "Our big Lunch at one!");
  await saved((blocks) => blocks.find(({ ref }) => ref === "lunch")?.words[""], "Our big Lunch at one!");
  assert.deepEqual(ann.errors(), []);
});
