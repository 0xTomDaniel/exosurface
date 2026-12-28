// New page code is applied while a surface is open: Pi Roam takes the page down and draws the new one. A real Pi Roam and a real browser.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type handsOn, NARROW, openSurface } from "../demo/surface-page.ts";
import { editable } from "./applied-again.ts";
import { skip } from "./one-server.ts";
import { typedThroughBuilds } from "./typed-through-builds.ts";
import { undoingOn } from "./undoing-hands.ts";
import { drawn, line, same, saved, until } from "./writing-live.ts";

const plugins = await editable();
// So many that a person has scrolled down to the ones they type in.
const above = Array.from({ length: 40 }, (_, n) => `Line ${String(n)}`);
// The server and the first pages, which are slow, are there before the tests.
const surface = skip === false ? await openSurface([...above.map((words, n) => line(`a${String(n)}`, words)), line("b1", "pack bags, then go"), line("b2", "leave"), line("b3", "come home")], undefined, plugins.folder) : undefined;
const others = surface && { bob: await surface.another("Bob"), cat: await surface.another("Cat") };
after(async () => {
  await surface?.close();
  await plugins.remove();
});

type Hands = ReturnType<typeof handsOn>;
/** Once the page asks for its place on the surface anew, all it sends waits for `window.letGo()`: it is drawn, and takes no letters. */
const HOLDS = `(() => {
  const { send } = WebSocket.prototype, late = [];
  const says = (data, word) => (typeof data === "string" ? data : new TextDecoder().decode(data)).includes(word);
  window.waits = window.actsWait = false;
  WebSocket.prototype.send = function (data) {
    window.waits ||= says(data, "surface-place");
    if (window.waits || (window.actsWait && says(data, "\\"edits\\""))) late.push([this, data]);
    else send.call(this, data);
  };
  window.letGo = () => { WebSocket.prototype.send = send; for (const [one, data] of late) send.call(one, data); };
  // Up to the next page's question.
  window.letGoButActs = () => {
    window.waits = false;
    window.actsWait = true;
    for (const [one, data] of late.splice(0)) if (says(data, "\\"edits\\"")) late.push([one, data]); else send.call(one, data);
    return late.length;
  };
})()`;
const isDrawn = ({ browser }: Hands, made: string) => browser.wait(`window.waits && document.querySelector(".exo-editor.${made}") !== null`);
const isInSight = ({ browser, part }: Hands, ref: string) => browser.evaluate<boolean>(`(({ top, bottom }) => top >= 0 && bottom <= innerHeight)(${part(ref, ".txt")}.getBoundingClientRect())`);
/** The words of the lines below those. */
const below = async (on: NonNullable<typeof surface>) => (await saved(on)).slice(above.length).map((one) => one ?? "");
const areSaved = async (on: NonNullable<typeof surface>, words: readonly string[]) => {
  await until("every letter is saved, and no other line changes", async () => same(await saved(on), [...above, ...words]), async () => JSON.stringify([words, (await saved(on)).slice(above.length)]));
};
/** Presses below the last line, where a person begins a new one. */
const pressBelow = async ({ browser }: Hands) => {
  const at = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(() => {
    const last = document.querySelector(".sheet").lastElementChild;
    last.scrollIntoView({ block: "center" });
    const { left, bottom } = last.getBoundingClientRect();
    return { x: left + 60, y: bottom + 30 };
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  await browser.wait(`document.activeElement.matches(".b .txt") && document.activeElement.textContent === ""`);
};
const offersOf = ({ browser }: Hands) => browser.evaluate<readonly string[]>(`[...document.querySelectorAll('.refused[role="group"] .said')].map((said) => said.textContent)`);
const isOffered = async (one: Hands, words: string) => {
  await until("theirs are offered", async () => same(await offersOf(one), [words]), async () => JSON.stringify(await offersOf(one)));
  await one.browser.reload();
  await until("and after they open the surface again", async () => same(await offersOf(one), [words]), async () => JSON.stringify(await offersOf(one)));
};
/** Nor after they open the surface again: once a line can be typed in, the page has all that the one before left. */
const isOfferedNothing = async (one: Hands, ref: string) => {
  assert.deepEqual(await offersOf(one), []);
  await one.browser.reload();
  await one.browser.wait(`document.querySelector('.b[data-id="${ref}"] .txt')?.contentEditable === "plaintext-only"`);
  assert.deepEqual(await offersOf(one), []);
};
/** Types what is in `letters`, with each key that is no letter, and a shortcut, among them. */
const typesAmongKeys = async (one: Hands, letters: string) => {
  await one.typeEach(letters.slice(0, 2));
  for (const key of ["Enter", "Backspace", "Escape", "ArrowUp"] as const) await one.press(key);
  await one.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, commands: ["selectAll"] });
  await one.typeEach(letters.slice(2));
};

void it("a person who types while the page is drawn anew has every letter in their line once and in order, and one who was in no line is put in none", { skip }, async () => {
  assert.ok(surface && others);
  const { bob } = others;
  // In the middle of the line: a cursor at the end could be there by chance.
  await surface.putCaret("b1", 9);
  await bob.putCaret("b2");
  await bob.browser.evaluate("document.activeElement.blur()");
  const typed = await typedThroughBuilds(surface, plugins, 1);
  await areSaved(surface, [`pack bags${typed}, then go`, "leave", "come home"]);
  await surface.says("b1", `pack bags${typed}, then go`);
  assert.equal(await surface.caret(), `b1: pack bags${typed}|, then go`);
  assert.ok(await isInSight(surface, "b1"));
  await bob.browser.wait(`document.querySelector('.exo-editor.applied .b[data-id="b2"] .txt')?.contentEditable === "plaintext-only"`);
  assert.equal(await bob.browser.evaluate(`document.activeElement.closest(".b") === null`), true);
  assert.deepEqual(surface.errors(), []);
});

void it("on a phone, letters typed while the new page is on its way for three seconds go to their line", { skip }, async () => {
  assert.ok(surface && others);
  const { bob } = others;
  await bob.browser.size(NARROW);
  const [first = ""] = (await saved(surface)).slice(above.length);
  await bob.putCaret("b2", 5);
  await bob.browser.evaluate(HOLDS);
  const made = await plugins.edit("page");
  await surface.page.server.apply(context);
  await isDrawn(bob, made);
  await bob.typeEach(" at");
  await pause(3000);
  await bob.typeEach(" ten");
  await bob.browser.evaluate("window.letGo()");
  await areSaved(surface, [first, "leave at ten", "come home"]);
  await bob.says("b2", "leave at ten");
  assert.equal(await bob.caret(), "b2: leave at ten|");
  assert.ok(await isInSight(bob, "b2"));
  await bob.browser.size({ width: 1100, height: 900, phone: false });
  assert.deepEqual(surface.errors(), []);
});

void it("Ctrl+Z right after letters that were typed while the page was away takes back those letters alone, and Shift+Ctrl+Z puts them there again", { skip }, async () => {
  assert.ok(surface && others);
  const { bob } = others;
  const { undo, redo } = undoingOn(surface.browser);
  const [first = "", second = "", third = ""] = (await saved(surface)).slice(above.length);
  await surface.putCaret("b3", 4);
  await surface.typeEach("xy");
  await areSaved(surface, [first, second, "comexy home"]);
  await surface.browser.evaluate(HOLDS);
  const made = await plugins.edit("page");
  await surface.page.server.apply(context);
  await isDrawn(surface, made);
  await surface.typeEach("aba");
  // The same letters as hers, from another meanwhile.
  assert.ok((await surface.exo.act({ do: "text", ref: "b3", old: "home", new: "home aba" })).ok);
  await surface.browser.evaluate("window.letGo()");
  const [without, all] = [[first, second, "comexy home aba"], [first, second, "comexyaba home aba"]];
  await areSaved(surface, all);
  await undo();
  await areSaved(surface, without);
  assert.equal(await surface.caret(), "b3: comexy| home aba");
  await redo();
  await areSaved(surface, all);
  await undo();
  // What the page before had typed is not this one's to take back.
  await undo();
  await areSaved(surface, without);
  for (const one of [surface, bob]) await one.says("b3", "comexy home aba");
  // As it was, for the next test.
  assert.ok((await surface.exo.act({ do: "text", ref: "b3", old: "comexy home aba", new: third })).ok);
  assert.deepEqual(surface.errors(), []);
});

void it("letters typed while the page is away in a line that is not begun yet, below the last one, make that line once, also where another adds one meanwhile", { skip }, async () => {
  assert.ok(surface && others);
  const { bob } = others;
  const before = await below(surface);
  await bob.browser.size(NARROW);
  const people = [[surface, "abc"], [bob, "def"]] as const;
  for (const [one] of people) {
    await pressBelow(one);
    await one.browser.evaluate(HOLDS);
  }
  const made = await plugins.edit("page");
  await surface.page.server.apply(context);
  for (const [one, letters] of people) {
    await isDrawn(one, made);
    await one.typeEach(letters);
  }
  assert.ok((await surface.exo.act(line("new", "from another"))).ok);
  await surface.browser.evaluate("window.letGo()");
  await areSaved(surface, [...before, "from another", "abc"]);
  await bob.browser.evaluate("window.letGo()");
  const all = [...before, "from another", "abc", "def"];
  await areSaved(surface, all);
  for (const [one, letters] of people) {
    await until("both see it", async () => same((await drawn(one)).slice(above.length), all), async () => JSON.stringify((await drawn(one)).slice(above.length)));
    assert.match(await one.caret(), new RegExp(`: ${letters}\\|$`));
    await one.typeEach("!");
  }
  await areSaved(surface, [...before, "from another", "abc!", "def!"]);
  const { blocks } = await surface.exo.read();
  assert.ok((await surface.exo.act(...blocks.slice(-3).map(({ ref }) => ({ do: "remove" as const, ref })))).ok);
  await bob.browser.size({ width: 1100, height: 900, phone: false });
  assert.deepEqual(surface.errors(), []);
});

void it("on a blank surface, letters typed while the page is away make the first line, or are offered to one who may write no more", { skip }, async () => {
  assert.ok(surface);
  const blank = await openSurface([], undefined, surface.page.server);
  try {
    const bob = await blank.another("Bob");
    const people = [[blank, "abc"], [bob, "def"]] as const;
    for (const [one] of people) {
      // On a new surface it is with Exo first.
      await one.press("Escape");
      await one.browser.wait(`document.activeElement.matches(".b .txt")`);
      await one.browser.evaluate(HOLDS);
    }
    const made = await plugins.edit("page");
    await surface.page.server.apply(context);
    for (const [one, letters] of people) {
      await isDrawn(one, made);
      await one.typeEach(letters);
    }
    await blank.role(bob, "viewer");
    for (const [one] of people) await one.browser.evaluate("window.letGo()");
    await until("hers make a line", async () => same(await saved(blank), ["abc"]), async () => JSON.stringify(await saved(blank)));
    assert.match(await blank.caret(), /: abc\|$/);
    await isOffered(bob, "def");
    assert.deepEqual(await saved(blank), ["abc"]);
    assert.deepEqual(blank.errors(), []);
  } finally {
    await blank.close();
  }
});

void it("letters typed while the page is away in a line that Enter made, which no server knows yet, go into that line", { skip }, async () => {
  assert.ok(surface && others);
  const { cat } = others;
  const before = await below(surface);
  await cat.putCaret("b3");
  await cat.browser.evaluate(HOLDS);
  const made = await plugins.edit("page");
  // From here on nothing she does goes out: the act waits for the letter before it.
  await cat.browser.evaluate("window.waits = true");
  await cat.typeEach("!");
  await cat.press("Enter");
  await surface.page.server.apply(context);
  await isDrawn(cat, made);
  await cat.typeEach("abc");
  await cat.browser.evaluate("window.letGo()");
  await areSaved(surface, [...before.slice(0, -1), `${before.at(-1) ?? ""}!`, "abc"]);
  assert.match(await cat.caret(), /: abc\|$/);
  await isOfferedNothing(cat, "b3");
  const { blocks } = await surface.exo.read();
  assert.ok((await surface.exo.act({ do: "remove", ref: blocks.at(-1)?.ref ?? "" }, { do: "text", ref: "b3", old: "!", new: "" })).ok);
  assert.deepEqual(surface.errors(), []);
});

void it("letters typed while the page is away in a line that Enter made go into that line, also when the person goes to another line and the page is drawn anew once more before a server knows it", { skip }, async () => {
  assert.ok(surface && others);
  const { cat } = others;
  const before = await below(surface);
  await cat.putCaret("b3");
  await cat.browser.evaluate(HOLDS);
  const first = await plugins.edit("page");
  await cat.browser.evaluate("window.actsWait = true");
  await cat.press("Enter");
  await surface.page.server.apply(context);
  await isDrawn(cat, first);
  await cat.typeEach("abc");
  await cat.browser.evaluate("window.letGoButActs()");
  await cat.browser.wait(`document.querySelector('.b[data-id="b2"] .txt')?.contentEditable === "plaintext-only"`);
  await cat.putCaret("b2");
  const second = await plugins.edit("page");
  await surface.page.server.apply(context);
  await isDrawn(cat, second);
  assert.deepEqual(await below(surface), before, "her act has not gone yet");
  await cat.browser.evaluate("window.letGo()");
  await areSaved(surface, [...before, "abc"]);
  await isOfferedNothing(cat, "b2");
  await areSaved(surface, [...before, "abc"]);
  const { blocks } = await surface.exo.read();
  assert.ok((await surface.exo.act({ do: "remove", ref: blocks.at(-1)?.ref ?? "" })).ok);
  assert.deepEqual(surface.errors(), []);
});

void it("letters typed while the page is away go to their own line or are offered: when it was removed, when the person may write no more, and when they went elsewhere meanwhile", { skip }, async () => {
  assert.ok(surface && others);
  const [ann, bob, cat] = [surface, others.bob, others.cat];
  const [, second = ""] = (await saved(surface)).slice(above.length);
  const people = [[ann, "b1"], [bob, "b2"], [cat, "b3"]] as const;
  for (const [one, ref] of people) {
    await one.putCaret(ref, 4);
    await one.browser.evaluate(HOLDS);
  }
  const made = await plugins.edit("page");
  await surface.page.server.apply(context);
  for (const [one] of people) {
    await isDrawn(one, made);
    await typesAmongKeys(one, "abcd");
  }
  // Tab leads to another field: the page has no line yet.
  await cat.browser.evaluate(`(() => { const other = document.createElement("textarea"); other.id = "other"; document.body.append(other); })()`);
  await cat.press("Tab");
  await cat.typeEach("other");
  assert.ok((await surface.exo.act({ do: "remove", ref: "b1" })).ok);
  await surface.role(bob, "viewer");
  for (const [one] of people) await one.browser.evaluate("window.letGo()");
  await areSaved(surface, [second, "comeabcd home"]);
  assert.deepEqual(await cat.browser.evaluate(`[document.activeElement.id, document.activeElement.value]`), ["other", "other"], "Cat went elsewhere");
  for (const one of [ann, bob]) {
    await isOffered(one, "abcd");
  }
  await isOfferedNothing(cat, "b3");
  assert.deepEqual(surface.errors(), []);
});
