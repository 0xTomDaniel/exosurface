// A short break of the connection, as phones have all the time, in real browsers on a real Pi Roam server: the page stands as it
// was, with the caret, the open comment box and every letter; one that lost the surface to another tab says so and can take it back, and
// what an older page left goes with what the new one does.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

const open = await oneServer();
const LINES = [insert("lunch", plain, { "": "Lunch one" }), insert("dinner", plain, { "": "Dinner at eight" })];
const BOX = `document.querySelector(".asking .box:not([hidden]) textarea")`;

/** Loads the page anew with a connection that can be cut and let come back. */
async function breakable(browser: Browser) {
  await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
    const open = new Set();
    let away = false, losing;
    window.link = {
      lose: (what) => { losing = what; }, made: 0, tried: 0, lost: 0,
      cut: () => { away = true; for (const one of open) one.close(); },
      // As a phone does. Pi Roam then tries at once: it waits longer after each break, up to 5 s.
      back: () => { away = false; losing = undefined; dispatchEvent(new Event("online")); },
    };
    window.WebSocket = class extends WebSocket {
      constructor(...to) {
        super(...to);
        open.add(this);
        // Before every listener of the page's.
        this.addEventListener("message", (event) => { if (losing === "answers") event.stopImmediatePropagation(); });
        this.addEventListener("open", () => { window.link.made++; });
        this.addEventListener("close", () => { open.delete(this); });
        if (away) { window.link.tried++; this.close(); }
      }
      send(words) { if (losing === "sent") window.link.lost++; else super.send(words); }
    };
  }` });
  await browser.reload();
  return {
    cut: () => browser.evaluate("window.link.cut()"),
    /** Until the page has tried in vain to get a connection. */
    tried: async () => {
      const tried = await browser.evaluate<number>("window.link.tried");
      await browser.evaluate('dispatchEvent(new Event("online"))');
      await browser.wait(`window.link.tried > ${String(tried)}`);
    },
    /** From now on what the page sends, or what it is answered, is lost. */
    lose: (what: "sent" | "answers") => browser.evaluate(`window.link.lose("${what}")`),
    /** Until the page has a connection again. */
    back: async () => {
      const made = await browser.evaluate<number>("window.link.made");
      await browser.evaluate("window.link.back()");
      await browser.wait(`window.link.made > ${String(made)}`);
    },
  };
}
/** Notes each of these elements that leaves the page, if only for a moment, and each loss of the focus. */
const WATCH = `(() => {
  const marked = { sheet: document.querySelector(".sheet"), line: document.querySelector('.b[data-id="lunch"] .txt'), box: ${BOX} };
  window.gone = [];
  new MutationObserver((all) => {
    for (const { removedNodes } of all) for (const node of removedNodes) for (const [name, one] of Object.entries(marked)) if (node.contains(one)) window.gone.push(name);
  }).observe(document, { childList: true, subtree: true });
  document.addEventListener("focusout", ({ target }) => { window.gone.push("focus of " + target.className); });
})()`;
const gone = (browser: Browser) => browser.evaluate<readonly string[]>("window.gone");
/** Exo changes the line for dinner after all that was done, and the page shows it: what the break left to do is done. */
async function exoWrites({ exo, says }: Pick<Awaited<ReturnType<typeof open>>, "exo" | "says">, old: string, now: string): Promise<void> {
  assert.ok((await exo.act({ do: "text", ref: "dinner", old, new: now })).ok);
  await says("dinner", now);
}

void it("a short break changes nothing a person sees in a comment box they write in", { skip }, async () => {
  const surface = await open(LINES);
  const { browser } = surface;
  try {
    const link = await breakable(browser);
    const bob = await surface.another("Bob");
    await browser.wait(`document.querySelector('.b[data-id="dinner"] .marks button')`);
    await browser.evaluate(`document.querySelector('.b[data-id="dinner"] .marks button').click()`);
    await browser.wait(`document.activeElement === ${BOX}`);
    await surface.type("Is eight");
    // By script: a press elsewhere closes the comments.
    await browser.wait(`document.querySelector('.b[data-id="lunch"] .txt')?.contentEditable === "plaintext-only"`);
    await browser.evaluate(`${BOX}.dispatchEvent(new Event("input", { bubbles: true }))`);

    // In the box.
    await browser.evaluate(WATCH);
    await link.cut();
    await surface.typeEach(" too");
    await bob.putCaret("lunch");
    await bob.typeEach(" sharp");
    await link.tried();
    await link.back();
    await surface.says("lunch", "Lunch one sharp");
    await exoWrites(surface, "Dinner at eight", "Dinner at nine");
    await surface.typeEach(" late?");
    assert.deepEqual(await browser.evaluate(`[${BOX}.value, ${BOX}.selectionStart, document.activeElement === ${BOX}]`), ["Is eight too late?", 18, true]);
    assert.deepEqual(await gone(browser), []);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a short break changes nothing a person sees in a line they write in, and what is typed in it is saved once", { skip }, async () => {
  const surface = await open(LINES);
  const { browser } = surface;
  try {
    const link = await breakable(browser);
    const bob = await surface.another("Bob");
    await surface.putCaret("lunch", 5);
    await browser.evaluate(WATCH);
    await link.cut();
    await surface.typeEach(" at");
    await bob.putCaret("dinner");
    await bob.typeEach(" thirty");
    await link.tried();
    assert.equal(await surface.caret(), "lunch: Lunch at| one");
    await link.back();
    await surface.says("dinner", "Dinner at eight thirty");
    await surface.typeEach(" about");
    assert.equal(await surface.caret(), "lunch: Lunch at about| one");
    await surface.saved((blocks) => {
      assert.deepEqual(["lunch", "dinner"].map((ref) => blocks.get(ref)?.words[""]), ["Lunch at about one", "Dinner at eight thirty"]);
    });
    await exoWrites(surface, "Dinner at eight thirty", "Dinner at nine thirty");
    assert.equal(await surface.caret(), "lunch: Lunch at about| one");
    assert.deepEqual(await gone(browser), []);
    await bob.says("lunch", "Lunch at about one");

    // Several breaks in a row.
    for (const letter of "abc") {
      await link.cut();
      await surface.type(letter);
      await link.back();
    }
    await bob.says("lunch", "Lunch at aboutabc one");
    assert.equal(await surface.caret(), "lunch: Lunch at aboutabc| one");
    assert.deepEqual(await gone(browser), []);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const [lost, before] of [["sent", 2], ["answers", 3]] as const) void it(`a line made right before the break stays with its letters and the cursor, and is saved once: ${lost === "sent" ? "it never got there" : "its answer never came"}`, { skip }, async () => {
  const surface = await open(LINES);
  const { browser } = surface;
  try {
    const link = await breakable(browser);
    await surface.putCaret("lunch");
    await browser.evaluate(`addEventListener("keydown", () => { window.link.lose("${lost}"); }, { once: true, capture: true })`);
    await surface.press("Enter");
    await surface.typeEach("Soup");
    const made = (await surface.caret()).split(":")[0];
    assert.equal(await surface.caret(), `${String(made)}: Soup|`);
    assert.notEqual(made, "lunch");
    if (lost === "sent") await browser.wait("window.link.lost > 0");
    else await surface.saved((blocks) => { assert.equal(blocks.size, before); });
    assert.equal((await surface.exo.read()).blocks.length, before);
    await browser.evaluate(`(() => { const line = document.activeElement; window.gone = []; new MutationObserver((all) => { for (const { removedNodes } of all) for (const node of removedNodes) if (node.contains(line)) window.gone.push("line"); }).observe(document, { childList: true, subtree: true }); line.addEventListener("blur", () => { window.gone.push("focus"); }); })()`);
    await link.cut();
    await link.tried();
    await link.back();
    await surface.typeEach(" and bread");
    await surface.saved((blocks) => {
      assert.deepEqual([...blocks.values()].map(({ words }) => words[""]).sort(), ["Dinner at eight", "Lunch one", "Soup and bread"]);
    });
    await exoWrites(surface, "Dinner at eight", "Dinner at nine");
    assert.equal(await surface.caret(), `${String(made)}: Soup and bread|`);
    assert.deepEqual(await gone(browser), []);
    assert.equal((await surface.exo.read()).blocks.length, 3, "one line");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const lost of ["sent", "answers"] as const) void it(`what a page left ${lost === "sent" ? "unsent" : "unanswered"} and what the page after it does are both saved, once`, { skip }, async () => {
  const surface = await open(LINES);
  const { browser } = surface;
  try {
    const link = await breakable(browser);
    await surface.putCaret("dinner");
    await link.lose(lost);
    await surface.press("Enter");
    await surface.typeEach("Soup");
    await surface.putCaret("lunch");
    await surface.typeEach(" sharp");
    if (lost === "sent") await browser.wait("window.link.lost > 0");
    else await surface.saved((blocks) => { assert.deepEqual([blocks.size, blocks.get("lunch")?.words[""] === "Lunch one"], [3, false]); });
    await browser.reload();
    await surface.putCaret("dinner");
    await surface.press("Enter");
    await surface.typeEach("Tea");
    const all = (dinner: string) => (blocks: ReadonlyMap<string, { readonly words: Readonly<Record<string, string>> }>) => {
      assert.deepEqual([...blocks.values()].map(({ words }) => words[""]).sort(), [dinner, "Lunch one sharp", "Soup", "Tea"]);
    };
    await surface.saved(all("Dinner at eight"));
    await exoWrites(surface, "Dinner at eight", "Dinner at nine");
    await surface.saved(all("Dinner at nine"));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const when of ["while it is connected", "during a break"] as const) void it(`a page whose surface another tab takes ${when} says so, and takes it back with every letter`, { skip }, async (t) => {
  const surface = await open(LINES);
  const { browser } = surface;
  try {
    const link = await breakable(browser);
    const says = (tab: "window" | "window.second") => `${tab}.document.querySelector(".sheet") === null && ${tab}.document.body.innerText.includes("This surface is open in another tab.")`;
    const typesIn = (tab: "window" | "window.second") => `${tab}?.document.querySelector('.b[data-id="lunch"] .txt')?.contentEditable === "plaintext-only"`;
    await surface.putCaret("lunch");
    if (when === "during a break") await link.cut();
    await surface.typeEach(" sharp");
    await browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true });
    await browser.wait(typesIn("window.second"));
    const from = Date.now();
    if (when === "during a break") await link.back();
    await browser.wait(says("window"));
    t.diagnostic(`said ${String(Date.now() - from)} ms after the other tab had it${when === "during a break" ? " and the connection came back" : ""}`);
    const button = `[...document.querySelectorAll("button")].find((one) => one.textContent === "Use it here")`;
    assert.equal(await browser.evaluate(`${button}.checkVisibility()`), true);
    await browser.evaluate(`${button}.click()`);
    await browser.wait(typesIn("window"));
    await browser.wait(says("window.second"));
    await surface.says("lunch", "Lunch one sharp");
    await surface.putCaret("lunch");
    await surface.typeEach("!");
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ words }) => words[""]).sort(), ["Dinner at eight", "Lunch one sharp!"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const roam of ["well", "silent"] as const) void it(`a tab closed in the turn of the last letter has every letter once when the surface is opened again, Roam ${roam}`, { skip }, async () => {
  const surface = await open(LINES);
  const { browser } = surface;
  try {
    const text = `window.second?.document.querySelector('.b[data-id="lunch"] .txt')`;
    await browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true });
    await browser.wait(`${text}?.contentEditable === "plaintext-only"`);
    await browser.evaluate(`(() => {
      const { second } = window, line = ${text};
      if (${JSON.stringify(roam)} === "silent") second.WebSocket.prototype.send = () => undefined;
      line.focus();
      second.getSelection().selectAllChildren(line);
      second.getSelection().collapseToEnd();
      for (const letter of " sharp") second.document.execCommand("insertText", false, letter);
      second.close();
    })()`);
    await browser.reload();
    await surface.says("lunch", "Lunch one sharp");
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ words }) => words[""]).sort(), ["Dinner at eight", "Lunch one sharp"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
