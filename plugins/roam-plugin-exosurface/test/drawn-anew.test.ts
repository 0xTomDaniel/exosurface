// New page code is applied while a surface is open: Pi Roam takes the page down and draws the new one. A real Pi Roam and a real browser.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { type handsOn, NARROW, openSurface } from "../demo/surface-page.ts";
import { editable } from "./applied-again.ts";
import { commenter } from "./comments/screen.ts";
import { skip } from "./one-server.ts";
import { exoOf, personAt } from "./support.ts";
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
const offersAre = (one: Hands, words: string) => until("theirs are offered", async () => same(await offersOf(one), [words]), async () => JSON.stringify(await offersOf(one)));
/** Also after they open the surface again. */
const isOffered = async (one: Hands, words: string) => {
  await offersAre(one, words);
  await one.browser.reload();
  await offersAre(one, words);
};
const dismissed = async (one: Hands) => {
  await one.browser.evaluate(`document.querySelector('.refused[role="group"] button:last-of-type').click()`);
  await until("nothing is offered any more", async () => same(await offersOf(one), []));
};
/** Nor after they open the surface again: once a line can be typed in, the page has all that the one before left. */
const isOfferedNothing = async (one: Hands, ref: string) => {
  assert.deepEqual(await offersOf(one), []);
  await one.browser.reload();
  await canTypeIn(one, ref);
  assert.deepEqual(await offersOf(one), []);
};
/** Types `letters` in the one line of a blank surface, while new page code is drawn. */
const typesOnBlank = async (one: Hands, letters: string, server: NonNullable<typeof surface>["page"]["server"]) => {
  // On a new surface it is with Exo first.
  await one.press("Escape");
  await one.browser.wait(`document.activeElement.matches(".b .txt")`);
  await one.browser.evaluate(HOLDS);
  const made = await plugins.edit("page");
  await server.apply(context);
  await isDrawn(one, made);
  await one.typeEach(letters);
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

void it("on a blank surface, letters typed while the page is away make the first line", { skip }, async () => {
  assert.ok(surface);
  const blank = await openSurface([], undefined, surface.page.server);
  try {
    await typesOnBlank(blank, "abc", surface.page.server);
    await blank.browser.evaluate("window.letGo()");
    await until("they make a line", async () => same(await saved(blank), ["abc"]), async () => JSON.stringify(await saved(blank)));
    assert.match(await blank.caret(), /: abc\|$/);
    assert.deepEqual(blank.errors(), []);
  } finally {
    await blank.close();
  }
});

void it("on a blank surface, letters typed while the page is away are offered to one who may write no more", { skip }, async () => {
  assert.ok(surface);
  const blank = await openSurface([], undefined, surface.page.server);
  try {
    const bob = await blank.another("Bob");
    await typesOnBlank(bob, "def", surface.page.server);
    await blank.role(bob, "viewer");
    await bob.browser.evaluate("window.letGo()");
    await isOffered(bob, "def");
    assert.deepEqual(await saved(blank), []);
    assert.deepEqual(blank.errors(), []);
  } finally {
    await blank.close();
  }
});

/** Presses Enter inside a line of theirs, and types in the line it made while new page code is drawn. No server hears of the Enter before `window.letGo()`. */
const typesBehindEnter = async (on: NonNullable<typeof surface>, one: Hands, ref: string) => {
  assert.ok((await on.exo.act(line(ref, "tram home"))).ok);
  await canTypeIn(one, ref);
  await one.putCaret(ref, 4);
  await one.browser.evaluate(HOLDS);
  const made = await plugins.edit("page");
  await one.browser.evaluate("window.actsWait = true");
  await one.press("Enter");
  await on.page.server.apply(context);
  await isDrawn(one, made);
  await one.typeEach("abc");
};
const canTypeIn = ({ browser }: Hands, ref: string) => browser.wait(`document.querySelector('.b[data-id="${ref}"] .txt')?.contentEditable === "plaintext-only"`);
/** Makes an empty line below b2, by an act of theirs. */
const actsElsewhere = async (one: Hands) => {
  await canTypeIn(one, "b2");
  await one.putCaret("b2");
  await one.press("Enter");
};
/** Takes away what a test added below the lines all tests share. */
const asBefore = async (on: NonNullable<typeof surface>) => {
  const added = (await on.exo.read()).blocks.filter(({ ref }) => !/^[ab]\d+$/.test(ref)).map(({ ref }) => ({ do: "remove" as const, ref }));
  assert.ok((await on.exo.act(...added)).ok);
  assert.deepEqual(on.errors(), []);
};

void it("letters typed while the page is away behind an Enter that no server knows yet are offered once and go in no line, and the Enter and a later act are saved", { skip }, async () => {
  assert.ok(surface && others);
  const { cat } = others;
  const [first = "", second = "", third = ""] = await below(surface);
  await typesBehindEnter(surface, cat, "c1");
  await cat.browser.evaluate("window.letGoButActs()");
  await offersAre(cat, "abc");
  assert.deepEqual(await below(surface), [first, second, third, "tram home"], "her Enter has not gone yet");
  await cat.browser.evaluate("window.letGo()");
  await areSaved(surface, [first, second, third, "tram", " home"]);
  await actsElsewhere(cat);
  await areSaved(surface, [first, second, "", third, "tram", " home"]);
  await isOffered(cat, "abc");
  await areSaved(surface, [first, second, "", third, "tram", " home"]);
  await dismissed(cat);
  await asBefore(surface);
});

void it("they are offered once also when the Enter is refused, as another removed its line, and a later act is saved", { skip }, async () => {
  assert.ok(surface && others);
  const { cat } = others;
  const [first = "", second = "", third = ""] = await below(surface);
  await typesBehindEnter(surface, cat, "c2");
  assert.ok((await surface.exo.act({ do: "remove", ref: "c2" })).ok);
  await cat.browser.evaluate("window.letGo()");
  await offersAre(cat, "abc");
  await actsElsewhere(cat);
  await areSaved(surface, [first, second, "", third]);
  await isOffered(cat, "abc");
  await areSaved(surface, [first, second, "", third]);
  await dismissed(cat);
  await asBefore(surface);
});

void it("they are offered once also when the person goes to another line and the page is drawn anew once more before a server knows the Enter", { skip }, async () => {
  assert.ok(surface && others);
  const { cat } = others;
  const before = await below(surface);
  await typesBehindEnter(surface, cat, "c3");
  await cat.browser.evaluate("window.letGoButActs()");
  await canTypeIn(cat, "b2");
  await cat.putCaret("b2");
  const made = await plugins.edit("page");
  await surface.page.server.apply(context);
  await isDrawn(cat, made);
  assert.deepEqual(await below(surface), [...before, "tram home"], "her Enter has not gone yet");
  await cat.browser.evaluate("window.letGo()");
  await areSaved(surface, [...before, "tram", " home"]);
  await isOffered(cat, "abc");
  await areSaved(surface, [...before, "tram", " home"]);
  await dismissed(cat);
  await asBefore(surface);
});

for (const [ref, when, isThere] of [["e1", "before the next page has them", false], ["e2", "right after the next page has them", true]] as const)
  void it(`letters typed while the page is away are in their line once when the person loads the page again ${when}`, { skip }, async () => {
    assert.ok(surface && others);
    const { cat } = others;
    const words = [...(await below(surface)), "tramabc home"];
    assert.ok((await surface.exo.act(line(ref, "tram home"))).ok);
    await canTypeIn(cat, ref);
    await cat.putCaret(ref, 4);
    await cat.browser.evaluate(HOLDS);
    const made = await plugins.edit("page");
    await surface.page.server.apply(context);
    await isDrawn(cat, made);
    await cat.typeEach("abc");
    if (isThere) {
      await cat.browser.evaluate("window.letGo()");
      await cat.browser.wait(`document.activeElement.closest(".b")?.dataset.id === "${ref}"`);
    }
    await cat.browser.reload();
    await areSaved(surface, words);
    await cat.says(ref, "tramabc home");
    await isOfferedNothing(cat, ref);
    await areSaved(surface, words);
    await asBefore(surface);
  });

void it("they are in their line once also when another tab of the browser has the surface before the next page", { skip }, async () => {
  assert.ok(surface && others);
  const { cat } = others;
  const before = await below(surface);
  assert.ok((await surface.exo.act(line("f1", "tram home"))).ok);
  await canTypeIn(cat, "f1");
  await cat.putCaret("f1", 4);
  await cat.browser.evaluate(HOLDS);
  const made = await plugins.edit("page");
  await surface.page.server.apply(context);
  await isDrawn(cat, made);
  await cat.typeEach("abc");
  await cat.browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true });
  await areSaved(surface, [...before, "tramabc home"]);
  // Then the first tab takes the surface back.
  await cat.browser.evaluate("window.letGo()");
  await canTypeIn(cat, "f1");
  await cat.says("f1", "tramabc home");
  await cat.browser.evaluate("window.second.close()");
  await isOfferedNothing(cat, "f1");
  await areSaved(surface, [...before, "tramabc home"]);
  await asBefore(surface);
});

void it("letters typed while the page is away in a line with its comments open under it go into the line", { skip }, async () => {
  assert.ok(surface);
  const before = await below(surface);
  assert.ok((await surface.exo.act(line("d1", "tram"), line("d2", "bus"))).ok);
  await canTypeIn(surface, "d1");
  const { server } = surface.page, { session } = surface;
  await (await commenter(server, session, await personAt(server, "Dan"))).add("asked", "d1", "Exo, which one?");
  await surface.putCaret("d1");
  // Exo's answer opens by itself, and leaves her cursor in the line.
  const { reply } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  await reply({ id: "answered", round: 7, asked: { thread: "t-asked", text: "The 28." } }, context);
  await surface.browser.wait(`document.querySelector(".thread .msg") !== null && document.activeElement.closest(".b")?.dataset.id === "d1"`);
  await surface.browser.evaluate(HOLDS);
  const made = await plugins.edit("page");
  await surface.page.server.apply(context);
  await isDrawn(surface, made);
  await surface.typeEach("abc");
  await surface.browser.evaluate("window.letGo()");
  await areSaved(surface, [...before, "tramabc", "bus"]);
  assert.equal(await surface.caret(), "d1: tramabc|");
  await asBefore(surface);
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
