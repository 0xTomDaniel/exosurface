// The look of the marks in a line's words wherever a surface has words, and the words without marks where they are named elsewhere.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { callout, insert, type Insert, plain, rowOf } from "./every-kind.ts";
import { foldingOn, heading, line } from "./folding-hands.ts";
import { inNextRound } from "./keeping-hands.ts";
import { looksOn } from "./looks-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { versionsOn } from "./versions-hands.ts";
import { done, named, versionsPage } from "./versions-page.ts";
import { calm, seenUntil, watch } from "./words-seen.ts";

const openSurface = await oneServer();
const MAP = "https://maps.example/a";
const card = (ref: string, words: string, example = false) => insert(ref, { type: "group", text: true, value: { as: "card", ...(example && { example }) } }, { "": words });
const PLACES: readonly Insert[] = [
  heading("day", "Our **first** day", 2),
  insert("point", { type: "text", text: true, value: { as: "bullet" } }, { "": "Lock **both** doors" }),
  insert("todo", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Pack **warm** socks" }),
  insert("seats", { type: "input", text: true, value: { holds: "number", value: 2, unit: "" } }, { "": "Seats **in front**" }),
  insert("mind", callout, { "": "Bring **cash** only", title: "Mind *this*" }),
  insert("costs", { type: "items", text: true, value: { show: "table", fields: [{ id: "who", holds: "words" }] } }, { "": "What it **costs** us", names: "What", "field:who": "Who *pays*" }),
  rowOf("costs", "taxi", "Taxi **back** home", {}, { "cell:who": "Ann **or** Bob" }),
  insert("trip", { type: "items", text: true, value: { show: "timeline", fields: [{ id: "how", holds: "words" }] } }, { "": "The **whole** way", names: "", "field:how": "" }),
  rowOf("trip", "train", "Take **the** train", {}, { "cell:how": "from **track** four" }),
  card("card", "In **a** card"),
  insert("inner", plain, { "": "Ring **twice** there" }, "card"),
  card("sample", "", true),
  insert("shown", plain, { "": "Only **an** example" }, "sample"),
];
const TYPED = [["day"], ["point"], ["todo"], ["seats"], ["mind"], ["costs"], ["taxi"], ["taxi", "cell:who"], ["trip"], ["train"], ["train", "cell:how"], ["inner"]] as const;

for (const viewport of [WIDE, NARROW])
  void it(`rule: at ${String(viewport.width)} headings, points, checkboxes, amounts, notes, tables, timelines, captions and cards show the look, and a press there puts the cursor at its letter`, { skip }, async () => {
    const surface = await openSurface(PLACES, viewport);
    try {
      const looks = looksOn(surface, viewport);
      for (const [ref, slot] of TYPED) {
        const words = PLACES.find(({ block }) => block.ref === ref)?.words[slot ?? ""] ?? "";
        const [, bold = ""] = words.split("**");
        const it = `${ref} ${slot ?? ""}`;
        assert.deepEqual([await looks.reads(ref, slot), await looks.styles(ref, slot)], [words.replaceAll("*", ""), [`bold: ${bold}`]], it);
        // A finger is tried where the line is narrow.
        if (viewport.phone && !["mind", "taxi", "inner"].includes(ref)) continue;
        const at = words.indexOf("**") + 3;
        await looks.pressAt(ref, at, 1, slot === undefined ? {} : { slot });
        assert.deepEqual([await surface.caret(), await looks.reads(ref, slot)], [`${ref}: ${words.slice(0, at)}|${words.slice(at)}`, words], it);
        await looks.leave();
      }
      const drawn = (what: string) => surface.browser.evaluate<readonly string[]>(`[...document.querySelectorAll(${JSON.stringify(what)})].filter((one) => one.checkVisibility()).map((one) => one.innerText)`);
      assert.deepEqual([await drawn(".exo-callout-title em"), await drawn("th em"), await drawn(".exo-canvas strong:not(.txt *)")], [["this"], ["pays"], ["a", "an"]]);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("rule: a link opens its address in a new tab by a press and by keys, and the cursor stays out of the line; what is no address of the web is letters", { skip }, async () => {
  const surface = await openSurface([line("top", "Home"), line("see", `See [the map](${MAP}) here`), line("bad", "[run](javascript:alert(1))"), line("end", "Bye")]);
  try {
    const looks = looksOn(surface, WIDE);
    await surface.browser.evaluate(`window.opened = []; addEventListener("click", (event) => { const link = event.target.closest?.("a"); if (link) { event.preventDefault(); opened.push([link.href, link.target, link.rel]); } })`);
    const opened = () => surface.browser.evaluate("opened.splice(0)");
    const link = [[MAP, "_blank", "noopener noreferrer"]];
    assert.equal(await looks.reads("see"), "See the map here");
    assert.equal(await looks.reads("bad"), "[run](javascript:alert(1))");
    await surface.putCaret("top", 2);
    await looks.pressAt("see", "See [the".length);
    assert.deepEqual([await opened(), await surface.caret(), await looks.reads("see")], [link, "top: Ho|me", "See the map here"]);
    await looks.pressAt("see", 1);
    assert.equal(await surface.caret(), `see: S|ee [the map](${MAP}) here`, "a press beside it is one in the line");
    await surface.press("Tab");
    assert.equal(await surface.browser.evaluate("document.activeElement.innerText"), "the map");
    await surface.press("Enter");
    assert.deepEqual([await opened(), await looks.reads("see")], [link, "See the map here"]);
    await surface.saved((blocks) => { assert.equal(blocks.size, 4); });
    await surface.press("Tab");
    assert.notEqual(await surface.browser.evaluate("document.activeElement.innerText"), "the map", "and on from there");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: while others type in the line, Exo's words come in, and undo goes back, the letters are right and the look is drawn after", { skip }, async () => {
  const surface = await openSurface([line("a", "Pack **warm** socks"), line("b", "Home")]);
  try {
    const looks = looksOn(surface, WIDE);
    const { undo } = undoingOn(surface.browser);
    const bob = await surface.another("Bob");
    await bob.putCaret("a", "Pack **warm".length);
    await bob.typeEach("er");
    await looks.until("a", "Pack warmer socks");
    assert.deepEqual(await looks.styles("a"), ["bold: warmer"]);
    // Both in it: she has the letters, and so has he.
    await surface.putCaret("a", 0);
    await surface.typeEach("So ");
    await bob.says("a", "So Pack **warmer** socks");
    await bob.typeEach("*");
    await surface.says("a", "So Pack **warmer*** socks");
    await bob.press("Backspace");
    await surface.says("a", "So Pack **warmer** socks");
    assert.equal(await surface.caret(), "a: So |Pack **warmer** socks");
    await undo();
    await surface.says("a", "Pack **warmer** socks");
    await looks.leave();
    assert.equal(await looks.reads("a"), "Pack warmer socks");
    const words = "Take **both keys** and *all of the bags* down";
    await watch(surface.browser, "a");
    assert.ok((await surface.exo.act({ do: "text", ref: "a", old: "Pack **warmer** socks", new: words })).ok);
    const seen = await seenUntil(surface.browser, words.replaceAll("*", ""));
    assert.ok(seen.slice(-4).every(({ all }) => all === words), "whole for all but the eye");
    assert.deepEqual(await looks.styles("a"), ["bold: both keys", "italic: all of the bags"]);
    await surface.saved((blocks) => { assert.equal(blocks.get("a")?.words[""], words); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: lines copied together have their marks", { skip }, async () => {
  const surface = await openSurface([line("a", "Pack **warm** socks"), line("b", "Ring *twice*"), line("c", "Home")]);
  try {
    await surface.browser.evaluate(`{
      const [first, last] = [${surface.part("a", ".txt")}, ${surface.part("c", ".txt")}].map((one) => one.firstChild);
      getSelection().setBaseAndExtent(first, 2, last, 2);
      addEventListener("copy", ({ clipboardData }) => { window.copied = clipboardData.getData("text/plain"); });
    }`);
    await surface.browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "c", code: "KeyC", windowsVirtualKeyCode: 67, modifiers: 2, commands: ["copy"] });
    await surface.browser.wait("window.copied !== undefined");
    const copied = await surface.browser.evaluate<string>("window.copied");
    assert.deepEqual(copied.split(/\s*\n\s*/), ["ck **warm** socks", "Ring *twice*", "Ho"]);
    assert.equal(await looksOn(surface, WIDE).reads("a"), "Pack warm socks");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: the outline, what is dragged, removed blocks, what was before Exo's change and names read aloud have the words without marks", { skip }, async () => {
  const surface = await openSurface([heading("day", "Our **first** day"), line("a", "Pack **warm** socks"), line("b", "Ring *twice* there"), line("c", "Home")]);
  try {
    const { browser } = surface;
    const [folding, hands] = [foldingOn(browser), handleOn(browser)];
    await calm(browser);
    await folding.outline();
    await folding.lists("Our first day <");
    await folding.outline();
    await hands.lift("a", { below: "b" });
    assert.equal(await browser.evaluate(`document.querySelector(".ghost").textContent`), "Pack warm socks");
    await surface.press("Escape");
    await hands.letGo();
    await inNextRound(surface, { do: "text", ref: "a", old: "**warm** socks", new: "`4` *thick* socks" }, { do: "remove", ref: "b" });
    await surface.shows("Was: Pack warm socks");
    await surface.shows("Ring twice there");
    const names = await browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".exo-editor [aria-label]")].map((one) => one.ariaLabel)`);
    for (const name of ["Comment on Pack 4 thick socks", "Change back: Pack 4 thick socks", "Put back: Ring twice there"]) assert.ok(names.includes(name), `${name}: ${names.join()}`);
    assert.deepEqual(names.filter((name) => /[*`]/.test(name)), []);
    await browser.evaluate(`document.querySelector('[aria-label="Put back: Ring twice there"]').click()`);
    await surface.says("b", "Ring *twice* there");
    assert.equal(await looksOn(surface, WIDE).reads("b"), "Ring twice there");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: an older version has the look of its words, and names its lines and those since without marks", { skip }, async () => {
  const surface = await openSurface([]);
  try {
    const page = await versionsPage(surface.page.server, surface.page.as, surface.session);
    done(await page.act(line("a", "Pack **warm** socks"), line("b", `See [the map](${MAP})`)));
    named(await page.finish("first"));
    done(await page.act({ do: "text", ref: "a", old: "**warm**", new: "*thick*" }));
    named(await page.finish("second"));
    done(await page.act(line("c", "Ring `twice`")));
    named(await page.finish("third"));
    await surface.upToDate();
    const hands = versionsOn(surface.browser);
    await hands.press("Versions");
    await hands.sees("changed Pack thick socks");
    await hands.sees("added Ring twice");
    await hands.press("added 2 blocks");
    await hands.sees("Pack warm socks Now: Pack thick socks Bring back");
    await hands.sees("See the map");
    await hands.sees("Added since: Ring twice");
    assert.deepEqual(await hands.buttons("Bring back: "), ["Bring back: Pack warm socks"]);
    await hands.press("Bring back: Pack warm socks");
    await hands.sees("You brought back “Pack warm socks” from ");
    await surface.says("a", "Pack **warm** socks");
    assert.deepEqual(await looksOn(surface, WIDE).styles("a"), ["bold: warm"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
