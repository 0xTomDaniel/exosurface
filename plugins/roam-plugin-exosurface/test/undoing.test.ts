// Ctrl+Z and Shift+Ctrl+Z on one surface, two people in two browsers: shared-page#acceptance-undo.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { drawing, insert, type Insert, rowOf } from "./every-kind.ts";
import { holdBack, letGo } from "../demo/surface-page.ts";
import { inNextRound, KEEP } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer } from "./one-server.ts";
import { pageClock } from "./page-clock.ts";
import { META, undoingOn } from "./undoing-hands.ts";
import { hold, line, same, saved, seen, skip, until } from "./writing-live.ts";

const openSurface = await oneServer();
async function two(t: TestContext, blocks: readonly Insert[]) {
  const ann = await openSurface(blocks);
  t.after(() => ann.close());
  const bob = await ann.another("Bob");
  /** Both see these lines, and they are saved. */
  const both = async (what: string, words: readonly string[]) => {
    const now = async () => JSON.stringify({ ann: await seen(ann), bob: await seen(bob), saved: await saved(ann), says: await ann.browser.evaluate("document.querySelector('.foot')?.innerText"), bobs: await bob.browser.evaluate(`({ menu: document.querySelector("[role=menu]")?.innerText ?? "closed", says: document.querySelector(".foot")?.innerText })`) });
    for (const see of [() => seen(ann), () => seen(bob), async () => (await saved(ann)).filter((one) => one !== undefined)]) await until(what, async () => same(await see(), words), now);
  };
  return { ann, bob, both, hers: handleOn(ann.browser), ...undoingOn(ann.browser), noErrors: () => { assert.deepEqual(ann.errors(), []); } };
}

void it("acceptance-undo: a word typed and a line dragged, undone twice and redone once, leave the word there and the lines in their first order", { skip }, async (t) => {
  const { ann, both, hers, undo, redo, noErrors } = await two(t, [line("one", "Pack"), line("two", "Book the train")]);
  await ann.putCaret("one");
  await ann.typeEach(" bags");
  await hers.drag("two", { above: "one" });
  await both("typed and dragged", ["Book the train", "Pack bags"]);
  await undo();
  await both("the drag is back", ["Pack bags", "Book the train"]);
  await undo();
  await both("the word is gone", ["Pack", "Book the train"]);
  await redo();
  await both("the word is there again", ["Pack bags", "Book the train"]);
  await redo();
  await both("dragged again", ["Book the train", "Pack bags"]);
  // Two at once, and a new act ends what could be done again.
  await undo();
  await undo();
  await both("both back", ["Pack", "Book the train"]);
  await ann.putCaret("two");
  await ann.typeEach("!");
  await redo();
  await both("nothing to do again", ["Pack", "Book the train!"]);
  // Another page of hers has nothing to take back.
  await ann.browser.reload();
  await ann.putCaret("two");
  await undo();
  await both("after a reload", ["Pack", "Book the train!"]);
  noErrors();
});

void it("a marker, a split, a join, an insert and a line taken away go back in one order, to the letter, and forward again", { skip }, async (t) => {
  const { ann, both, hers, undo, redo, noErrors } = await two(t, [line("one", "Pack bags"), line("two", "")]);
  const states: string[][] = [["Pack bags", ""]];
  const then = async (words: string[]) => {
    states.push(words);
    await both(`step ${String(states.length)}`, words);
  };
  await ann.putCaret("two");
  await ann.typeEach("- ");
  // The marker makes a bullet at once.
  states.push(["Pack bags", "- "]);
  await then(["Pack bags", ""]);
  await ann.typeEach("milk");
  await then(["Pack bags", "milk"]);
  await ann.putCaret("one", 4);
  await ann.press("Enter");
  await then(["Pack", " bags", "milk"]);
  await ann.typeEach("two");
  await then(["Pack", "two bags", "milk"]);
  for (let times = 0; times < 3; times++) await ann.press("Backspace");
  await both("typed and taken out in one go", ["Pack", " bags", "milk"]);
  states.pop();
  await ann.press("Backspace");
  await then(["Pack bags", "milk"]);
  await ann.press("Enter");
  await then(["Pack", " bags", "milk"]);
  await ann.putCaret("two");
  await ann.press("Enter");
  await then(["Pack", " bags", "milk", ""]);
  await ann.typeEach("eggs");
  await then(["Pack", " bags", "milk", "eggs"]);
  await hers.press("two");
  await hers.choose("Delete");
  await then(["Pack", " bags", "eggs"]);
  // The typing that ended as it began is a step that changes nothing.
  const empty = 5;
  const back = states.toReversed();
  for (const [n, words] of back.slice(1).entries()) {
    if (states.length - 1 - n === empty) await undo();
    await undo();
    await both(`back ${String(n)}`, words);
  }
  for (const [n, words] of states.slice(1).entries()) {
    await redo();
    if (n + 1 === empty) await redo();
    await both(`again ${String(n)}`, words);
  }
  noErrors();
});

void it("a line joined and split again before its text opens has its words in their order when both are taken back", { skip }, async (t) => {
  const { ann, both, undo, redo, noErrors } = await two(t, [line("one", "Pack"), line("two", " bags")]);
  await ann.putCaret("two", 0);
  const { release } = await hold(ann);
  await ann.press("Backspace");
  await ann.press("Enter");
  await release();
  await both("joined and split", ["Pack", " bags"]);
  await undo();
  await both("joined", ["Pack bags"]);
  await undo();
  await both("as at first", ["Pack", " bags"]);
  await redo();
  await both("joined again", ["Pack bags"]);
  await redo();
  await both("split again", ["Pack", " bags"]);
  noErrors();
});

void it("keys pressed at once, in lines whose text is not open yet, are taken back to the first word and done again", { skip }, async (t) => {
  const { ann, both, undo, redo, noErrors } = await two(t, []);
  await ann.press("Escape");
  await until("the cursor is there", async () => /^(?!nowhere).*: \|$/.test(await ann.caret()));
  const { release } = await hold(ann);
  await ann.typeEach("Pack bags");
  await ann.press("Enter");
  await ann.typeEach("milk and eggs");
  await ann.putCaret((await ann.lines())[1]?.ref ?? "", 5);
  await ann.press("Enter");
  await release();
  const all = ["Pack bags", "milk ", "and eggs"];
  await both("written", all);
  await undo();
  await both("the split", ["Pack bags", "milk and eggs"]);
  await undo();
  await undo();
  await both("the second line", ["Pack bags"]);
  await undo();
  await until("the surface is empty", async () => (await saved(ann)).length === 0, async () => JSON.stringify([await saved(ann), await ann.words()]));
  for (let times = 0; times < 4; times++) await redo();
  await both("again", all);
  noErrors();
});

void it("with another typing in the line: only her letters go, and none of his are lost", { skip }, async (t) => {
  const { ann, bob, both, undo, redo, noErrors } = await two(t, [line("one", "Pack bags"), line("two", "")]);
  await ann.putCaret("one", 4);
  await ann.typeEach(" two big");
  await bob.says("one", "Pack two big bags");
  for (const [at, words] of [[0, "Now "], [12, "!"], [22, " and go"]] as const) {
    await bob.putCaret("one", at);
    await bob.typeEach(words);
  }
  await both("his before, between and after", ["Now Pack two! big bags and go", ""]);
  await undo();
  await both("hers gone", ["Now Pack! bags and go", ""]);
  await redo();
  await both("hers there", ["Now Pack two big! bags and go", ""]);

  // A marker and a split, with his words in the line since: refused with the reason, and the next one goes on.
  await ann.putCaret("two");
  await ann.typeEach("- ");
  await ann.typeEach("milk");
  await bob.says("two", "milk");
  await undo();
  await undo();
  await both("the marker is back", ["Now Pack two big! bags and go", "- "]);
  await ann.putCaret("one", 8);
  await ann.press("Enter");
  await ann.typeEach("milk");
  await bob.says("one", "Now Pack");
  await bob.putCaret("one");
  await bob.typeEach("?");
  await both("split", ["Now Pack?", "milk two big! bags and go", "- "]);
  await undo();
  await both("her word goes", ["Now Pack?", " two big! bags and go", "- "]);
  await undo();
  await ann.shows("was changed since");
  await both("nothing changes", ["Now Pack?", " two big! bags and go", "- "]);
  await undo();
  await both("the act before it", ["Now Pack?", " two big! bags and go", ""]);
  noErrors();
});

void it("a drag into columns, a value, Keep and Change back are hers to take back; another's act and Exo's are not", { skip }, async (t) => {
  const { ann, bob, both, hers, undo, redo, noErrors } = await two(t, [line("one", "Pack bags"), insert("two", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Book" }), line("three", "Lock the door")]);
  await inNextRound(ann, { do: "text", ref: "three", old: "Lock the door", new: "Lock the gate" });
  await both("Exo changed a line", ["Pack bags", "Book", "Lock the gate"]);
  await undo();
  const button = `[...document.querySelectorAll("button")].find((one) => one.ariaLabel === "Change back: Lock the gate")`;
  await ann.browser.wait(button);
  assert.equal((await saved(ann))[2], "Lock the gate", "never Exo's");
  await ann.browser.evaluate(`${button}.click()`);
  await both("changed back", ["Pack bags", "Book", "Lock the door"]);
  await ann.tick("two");
  await bob.values({ two: true });
  await hers.press("one");
  await hers.choose(KEEP);
  await until("kept", async () => (await ann.exo.read()).blocks[0]?.keep !== null);
  await hers.drag("three", { rightOf: "one" });
  await handleOn(bob.browser).beside("one", "three");
  await bob.putCaret("two");
  await bob.typeEach(" it");
  await undo();
  await handleOn(bob.browser).full("one");
  await undo();
  await until("not kept", async () => (await ann.exo.read()).blocks[0]?.keep === null);
  await undo();
  await bob.values({ two: false });
  await undo();
  await both("Exo's words again, and his", ["Pack bags", "Book it", "Lock the gate"]);
  await undo();
  for (let times = 0; times < 4; times++) await redo();
  await handleOn(bob.browser).beside("one", "three");
  await bob.values({ two: true });
  assert.notEqual((await ann.exo.read()).blocks.find(({ ref }) => ref === "one")?.keep, null);
  noErrors();
});

void it("what another moved or removed since stays, the reason shows, and the next Ctrl+Z takes the act before it", { skip }, async (t) => {
  const { ann, bob, both, hers, undo, noErrors } = await two(t, [line("one", "Pack"), line("two", "Book"), line("three", "Lock"), line("four", "Go")]);
  const his = handleOn(bob.browser);
  await ann.putCaret("one");
  await ann.typeEach(" bags");
  await ann.putCaret("four");
  await ann.typeEach(" home");
  await hers.drag("two", { below: "three" });
  await both("dragged", ["Pack bags", "Lock", "Book", "Go home"]);
  await his.drag("two", { above: "one" });
  await his.press("four");
  await his.choose("Delete");
  const now = ["Book", "Pack bags", "Lock"];
  await both("he moved it and removed another", now);
  await undo();
  await ann.shows("was moved by someone else since");
  await both("nothing changes", now);
  await undo();
  await ann.shows("This block was removed.");
  await both("nor now", now);
  await undo();
  await both("the act before", ["Book", "Pack", "Lock"]);
  noErrors();
});

const check = { type: "input", text: true, value: { holds: "check", value: false } } as const;
const ORDER = (refs: string) => `[...document.querySelectorAll(".sheet .b")].map((one) => one.dataset.id).filter((ref) => ["one", "two", "three"].includes(ref)).join(" ") === "${refs}"`;
const UNTOUCHING: Readonly<Record<string, (page: Awaited<ReturnType<typeof two>>) => Promise<void>>> = {
  // Another types in the line only once it stands still on his page.
  "a move": async ({ hers, bob }) => {
    await hers.drag("one", { below: "three" });
    await bob.browser.wait(ORDER("two three one"));
  },
  "a drag into columns": async ({ hers, bob }) => {
    await hers.drag("three", { rightOf: "one" });
    await bob.browser.wait(ORDER("one three two"));
  },
  "a value": ({ ann }) => ann.tick("one"),
  "a Keep": async ({ hers }) => {
    await hers.press("one");
    await hers.choose(KEEP);
  },
};
for (const [what, act] of Object.entries(UNTOUCHING))
  void it(`${what} taken back leaves the same letter that another typed anew in place of hers`, { skip }, async (t) => {
    const page = await two(t, [insert("one", check, { "": "Pack" }), line("two", "Book"), line("three", "Lock")]);
    const { ann, bob, undo, noErrors } = page;
    const says = (one: string, two: string) => until(`"${one}" and "${two}"`, async () => {
      const { blocks } = await ann.exo.read();
      return ([["one", one], ["two", two]] as const).every(([ref, words]) => blocks.find((block) => block.ref === ref)?.words[""] === words);
    }, async () => JSON.stringify(await saved(ann)));
    const state = async () => JSON.stringify((await ann.exo.read()).blocks.map(({ ref, parent, value, keep }) => [ref, parent, value, keep]));
    await ann.putCaret("two");
    await ann.typeEach("!");
    await ann.putCaret("one");
    await ann.typeEach("x");
    await says("Packx", "Book!");
    const before = await state();
    await act(page);
    await until("the act is saved", async () => (await state()) !== before);
    await bob.putCaret("one");
    await bob.press("Backspace");
    await says("Pack", "Book!");
    await ann.says("one", "Pack");
    await bob.typeEach("x");
    await says("Packx", "Book!");
    await ann.says("one", "Packx");
    await undo();
    await until("the act is back", async () => (await state()) === before);
    await undo();
    // The one before it shows that the last is done.
    await undo();
    await until("the first word goes", async () => (await ann.exo.read()).blocks.find(({ ref }) => ref === "two")?.words[""] === "Book");
    await says("Packx", "Book");
    noErrors();
  });

const LONG = [line("one", "Pack"), line("two", "Book"), ...Array.from({ length: 120 }, (_, n) => line(`n${String(n)}`, `Line ${String(n)}`)), line("last", "Lock")];
/** Goes to the end of the page, until the text of the line "one" is closed there. */
const goAway = async ({ ann }: Awaited<ReturnType<typeof two>>) => {
  await ann.browser.evaluate(`document.querySelector('.b[data-id="last"]').scrollIntoView()`);
  await ann.putCaret("last");
  for (const ref of ["one", "two"]) await ann.browser.wait(`document.querySelector('.b[data-id="${ref}"] .txt')?.contentEditable === "false"`);
};
void it("a far line pressed and left before its text opens takes no letters any more, with nobody changing anything, and shows what Exo writes there once the person is back", { skip }, async (t) => {
  const { ann, noErrors } = await two(t, LONG);
  const far = `document.querySelector('.b[data-id="n60"] .txt')`;
  await ann.putCaret("one");
  await holdBack(ann.browser);
  await ann.browser.evaluate(`${far}.scrollIntoView({ block: "center" }); ${far}.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))`);
  await ann.browser.wait(`${far}.contentEditable === "plaintext-only"`);
  // The page's own observer is older, so it has heard by then that the line is near. Else both scrolls may fall in one frame, and nothing left.
  await ann.browser.evaluate(`new Promise((done) => { new IntersectionObserver((seen, own) => { if (!seen.at(-1).isIntersecting) return; own.disconnect(); done(); }).observe(${far}); })`);
  await ann.browser.evaluate(`document.querySelector('.b[data-id="one"]').scrollIntoView()`);
  await until("the line is closed", () => ann.browser.evaluate<boolean>(`${far}.contentEditable === "false"`));
  await letGo(ann.browser);
  assert.ok((await ann.exo.act({ do: "text", ref: "n60", old: "60", new: "60 by Exo" })).ok);
  await ann.browser.evaluate(`${far}.scrollIntoView({ block: "center" })`);
  await ann.browser.wait(`${far}.contentEditable === "plaintext-only" && ${far}.innerText === "Line 60 by Exo"`);
  await ann.putCaret("n60");
  await ann.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("n60")?.words[""], "Line 60 by Exo!"); });
  noErrors();
});
const wordsIn = async ({ ann }: Awaited<ReturnType<typeof two>>, ...refs: string[]) => {
  const { blocks } = await ann.exo.read();
  return refs.map((ref) => blocks.find((block) => block.ref === ref)?.words[""]).join(", ");
};
const AWAY: Readonly<Record<string, readonly [(page: Awaited<ReturnType<typeof two>>) => Promise<void>, (page: Awaited<ReturnType<typeof two>>) => Promise<void>]>> = {
  "and moved": [({ hers }) => hers.drag("one", { below: "two" }), async ({ ann, undo }) => {
    await undo();
    await until("the line is back", async () => (await ann.exo.read()).blocks[0]?.ref === "one");
    await undo();
  }],
  "and nothing more": [() => Promise.resolve(), ({ undo }) => undo()],
  "and pressed again before it opens": [() => Promise.resolve(), async ({ ann, undo }) => {
    await holdBack(ann.browser);
    const line = `document.querySelector('.b[data-id="one"] .txt')`;
    await ann.browser.evaluate(`${line}.scrollIntoView({ block: "center" })`);
    await ann.browser.evaluate(`${line}.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))`);
    await ann.browser.wait(`${line}.contentEditable === "plaintext-only"`);
    await undo();
    await letGo(ann.browser);
  }],
};
for (const [what, [act, back]] of Object.entries(AWAY))
  void it(`a line typed in ${what}, out of sight while another puts the same letter in place of hers, keeps his`, { skip }, async (t) => {
    const page = await two(t, LONG);
    const { ann, bob, undo, noErrors } = page;
    const says = (words: string) => until(words, async () => (await wordsIn(page, "one", "two")) === words, () => wordsIn(page, "one", "two"));
    await ann.putCaret("two");
    await ann.typeEach("!");
    await ann.putCaret("one");
    await ann.typeEach("x");
    await says("Packx, Book!");
    await act(page);
    if (what === "and moved") await until("moved", async () => (await ann.exo.read()).blocks[0]?.ref === "two");
    await goAway(page);
    await bob.putCaret("one");
    await bob.press("Backspace");
    await says("Pack, Book!");
    await bob.typeEach("x");
    await says("Packx, Book!");
    await ann.browser.wait(`document.querySelector('.b[data-id="one"] .txt').textContent === "Packx"`);
    await back(page);
    // The one before it is hers alone, and shows that the last is done.
    await undo();
    await until("her own goes", async () => (await wordsIn(page, "two")) === "Book", () => wordsIn(page, "one", "two"));
    await says("Packx, Book");
    noErrors();
  });

const REST = LONG.slice(1);
/** She types x at letter `at` of "Pack bags" and splits it at `split`; `all`: the words before the split. */
const SPLITS = [
  { what: "the first line, out of sight", at: 4, split: 5, all: "Packx bags", isLate: false },
  { what: "the second line, open on her page", at: 5, split: 5, all: "Pack xbags", isLate: false },
  { what: "the second line while the undo waits to be sent", at: 5, split: 5, all: "Pack xbags", isLate: true },
] as const;
/** The undo of an act stays on its way, and all the page sends after it, until `letGo`; what goes before it goes out. */
const holdUndo = ({ browser }: Awaited<ReturnType<typeof two>>["ann"]) =>
  browser.evaluate(`(() => { const { send } = WebSocket.prototype; const late = []; WebSocket.prototype.send = function (data) { const says = typeof data === "string" ? data : new TextDecoder().decode(data); if (late.length > 0 || (says.includes('"operation"') && says.includes('"undo"'))) late.push([this, data]); else send.call(this, data); }; window.kept = () => late.length; window.letGo = () => { WebSocket.prototype.send = send; for (const [one, data] of late) send.call(one, data); }; })()`);
for (const { what, at, split, all, isLate } of SPLITS)
  void it(`a split taken back keeps the same letter that another put in place of hers in ${what}`, { skip }, async (t) => {
    const page = await two(t, [line("one", "Pack bags"), ...REST]);
    const { ann, bob, undo, redo, noErrors } = page;
    const isFirst = split > at;
    const first = all.slice(0, split);
    const says = (one: string) => until(one, async () => (await wordsIn(page, "one")) === one, () => wordsIn(page, "one", "two"));
    await ann.putCaret("two");
    await ann.typeEach("!");
    await ann.putCaret("one", at);
    await ann.typeEach("x");
    await says(all);
    await ann.putCaret("one", split);
    await ann.press("Enter");
    await says(first);
    const made = (await ann.exo.read()).blocks[1]?.ref ?? "";
    if (isFirst) await goAway(page);
    const his = isFirst ? "one" : made;
    const without = isFirst ? "Pack" : "bags";
    await bob.says(his, isFirst ? first : "xbags");
    if (isLate) {
      await holdUndo(ann);
      await undo();
      await ann.browser.wait("window.kept() > 0");
    }
    const start = Date.now();
    await bob.putCaret(his, isFirst ? 5 : 1);
    await bob.press("Backspace");
    await until("hers is out", async () => (await wordsIn(page, his)) === without);
    await bob.typeEach("x");
    await until("his is in", async () => (await wordsIn(page, his)) === (isFirst ? first : "xbags"));
    // A page that sends nothing takes in no news either: after two that it has not confirmed, the server waits.
    if (!isLate) await ann.says(his, isFirst ? first : "xbags");
    if (isLate) {
      await new Promise((done) => setTimeout(done, start + 1300 - Date.now()));
      await letGo(ann.browser);
    } else await undo();
    await says(all);
    await undo();
    // The one before it is hers alone, and shows that the last is done.
    await undo();
    await until("her own goes", async () => (await wordsIn(page, "two")) === "Book", () => wordsIn(page, "one", "two"));
    await says(all);
    for (const one of [ann, bob]) await one.says("one", all);
    // Her x is not put in beside his.
    await redo();
    await redo();
    await until("split again", async () => (await wordsIn(page, "one", "two")) === `${first}, Book!`, () => wordsIn(page, "one", "two"));
    noErrors();
  });

void it("Turn into and Duplicate from the handle's menu go back and forward again, with the words typed before", { skip }, async (t) => {
  const { ann, bob, hers, undo, redo, noErrors } = await two(t, [line("one", "Pack"), line("two", "Book")]);
  const now = async () => JSON.stringify((await ann.exo.read()).blocks.map(({ type, value, words }) => [type, value, words[""]]));
  const states = [await now()];
  const then = async (what: string, words: readonly string[]) => {
    await until(what, async () => (await now()) !== states.at(-1) && same(await saved(ann), words), now);
    states.push(await now());
  };
  await ann.putCaret("one");
  await ann.typeEach(" bags");
  await then("typed", ["Pack bags", "Book"]);
  await hers.press("one");
  await hers.choose("Turn into…");
  await hers.choose("To-do");
  await then("turned", ["Pack bags", "Book"]);
  await hers.press("one");
  await hers.choose("Duplicate");
  await then("twice", ["Pack bags", "Pack bags", "Book"]);
  const goes = async (to: number) => {
    await until(`state ${String(to)}`, async () => (await now()) === states[to], now);
    await until("both see it", async () => same(await seen(ann), await saved(ann)) && same(await seen(bob), await saved(ann)));
  };
  for (const to of [2, 1, 0]) {
    await undo();
    await goes(to);
  }
  for (const to of [1, 2, 3]) {
    await redo();
    await goes(to);
  }
  noErrors();
});

void it("words and a time in a step's cells go back and forward again, and another's letters in the same cell stay", { skip }, async (t) => {
  const { ann, bob, undo, redo, noErrors } = await two(t, [
    drawing("day", "timeline", [{ id: "when", holds: "time" }, { id: "how", holds: "words" }], "The day"),
    rowOf("day", "train", "Book the train", { when: { time: "09:00" } }, { "cell:how": "by phone" }),
  ]);
  const typeIn = async ({ browser, part, typeEach }: Pick<typeof bob, "browser" | "part" | "typeEach">, words: string) => {
    const cell = part("train", '[data-slot="cell:how"]');
    await browser.wait(`${cell}?.contentEditable === "plaintext-only"`);
    await browser.evaluate(`${part("train", ".txt")}.focus(); ${cell}.focus(); getSelection().selectAllChildren(${cell}); getSelection().collapseToEnd()`);
    await typeEach(words);
  };
  const says = async (how: string, when: string) => {
    for (const { browser, part } of [ann, bob]) await browser.wait(`${part("train", '[data-slot="cell:how"]')}?.textContent === "${how}" && ${part("train", ".when")}?.value === "${when}"`);
    await until("saved", async () => {
      const row = (await ann.exo.read()).blocks.find(({ ref }) => ref === "train");
      return row?.words["cell:how"] === how && JSON.stringify(row.value) === JSON.stringify({ fields: { when: { time: when } } });
    }, async () => JSON.stringify((await ann.exo.read()).blocks));
  };
  await typeIn(ann, " soon");
  await says("by phone soon", "09:00");
  await typeIn(bob, "!");
  await says("by phone soon!", "09:00");
  await ann.fill("train", "10:30", "Enter");
  await says("by phone soon!", "10:30");
  await undo();
  await says("by phone soon!", "09:00");
  await undo();
  await says("by phone!", "09:00");
  await redo();
  await says("by phone soon!", "09:00");
  await redo();
  await says("by phone soon!", "10:30");
  noErrors();
});

void it("alone, words, a line and words are taken back and done again all the way, to the letter, by Ctrl+Z and by a Mac's Cmd+Z", { skip }, async (t) => {
  const { ann, both, noErrors } = await two(t, [line("one", "Now ")]);
  await ann.putCaret("one");
  await ann.typeEach("milk");
  await ann.press("Enter");
  await ann.typeEach("eggs");
  await both("written", ["Now milk", "eggs"]);
  for (const { undo, redo } of [undoingOn(ann.browser), undoingOn(ann.browser, META)]) {
    for (let times = 0; times < 3; times++) await undo();
    await both("all back", ["Now "]);
    for (let times = 0; times < 3; times++) await redo();
    await both("all again", ["Now milk", "eggs"]);
  }
  noErrors();
});

void it("when nobody says who else typed, the act is taken back all the same and her letters in it stay", { skip }, async (t) => {
  const { ann, both, undo, noErrors } = await two(t, [line("one", "Pack bags"), line("two", "Book")]);
  await ann.putCaret("two");
  await ann.typeEach("!");
  await ann.putCaret("one");
  await ann.typeEach("x");
  await ann.putCaret("one", 4);
  await ann.press("Enter");
  await both("split", ["Pack", " bagsx", "Book!"]);
  // No answer comes for longer than the page waits for one.
  await holdBack(ann.browser);
  await undo();
  await new Promise((done) => setTimeout(done, 1500));
  await letGo(ann.browser);
  await both("the split is back", ["Pack bagsx", "Book!"]);
  await undo();
  await undo();
  await both("nothing but the one before", ["Pack bagsx", "Book"]);
  noErrors();
});

void it("words go back in beside what another made of the letter or the word next to them, undone and done again", { skip }, async (t) => {
  const { ann, bob, both, undo, redo, noErrors } = await two(t, [line("middle", "Pack bagz today."), line("end", "Pack bagz today"), line("word", "Pack bag today"), line("before", "Buy fresh apples"), line("again", "Pack bagz"), line("more", "Pack bag")]);
  const start = ["Pack bagz today.", "Pack bagz today", "Pack bag today", "Buy fresh apples"];
  /** He puts `words` in place of the `count` letters before letter `at`. */
  const mend = async (ref: string, at: number, count: number, words: string) => {
    await bob.putCaret(ref, at);
    for (let times = 0; times < count; times++) await bob.press("Backspace");
    await bob.typeEach(words);
  };
  for (const ref of ["again", "more"]) {
    await ann.putCaret(ref);
    await ann.typeEach(" today");
  }
  await both("typed", [...start, "Pack bagz today", "Pack bag today"]);
  await undo();
  await undo();
  await both("taken back", [...start, "Pack bagz", "Pack bag"]);
  await mend("again", 9, 1, "s");
  await mend("more", 8, 3, "baggage");
  await both("mended", [...start, "Pack bags", "Pack baggage"]);
  await redo();
  await redo();
  const done = ["Pack bags today", "Pack baggage today"];
  await both("done again", [...start, ...done]);
  for (const [ref, at] of [["middle", 15], ["end", 15], ["word", 14], ["before", 10]] as const) {
    await ann.putCaret(ref, at);
    for (let times = 0; times < 6; times++) await ann.press("Backspace");
  }
  await both("cut", ["Pack bagz.", "Pack bagz", "Pack bag", "Buy apples", ...done]);
  await mend("middle", 9, 1, "s");
  await mend("end", 9, 1, "s");
  await mend("word", 8, 3, "baggage");
  await mend("before", 10, 7, " pineapples");
  await both("all mended", ["Pack bags.", "Pack bags", "Pack baggage", "Buy pineapples", ...done]);
  for (let times = 0; times < 4; times++) await undo();
  await both("the words are back", ["Pack bags today.", "Pack bags today", "Pack baggage today", "Buy fresh pineapples", ...done]);
  noErrors();
});

void it("words go back in behind the whole word when another wrote on at the word before them, undone and done again", { skip }, async (t) => {
  const { ann, bob, both, undo, redo, noErrors } = await two(t, [line("cut", "I can help"), line("typed", "Pack bag")]);
  await ann.putCaret("typed");
  await ann.typeEach(" today");
  await both("typed", ["I can help", "Pack bag today"]);
  await undo();
  await both("taken back", ["I can help", "Pack bag"]);
  await bob.putCaret("typed");
  await bob.typeEach("gage");
  await both("he wrote on", ["I can help", "Pack baggage"]);
  await redo();
  await both("done again", ["I can help", "Pack baggage today"]);
  await ann.putCaret("cut");
  for (let times = 0; times < 5; times++) await ann.press("Backspace");
  await both("cut", ["I can", "Pack baggage today"]);
  await bob.putCaret("cut");
  await bob.typeEach("’t");
  await both("he wrote on here too", ["I can’t", "Pack baggage today"]);
  await undo();
  await both("the words are back", ["I can’t help", "Pack baggage today"]);
  noErrors();
});

const LATE = {
  "a split": { lines: ["Pack bags big"], cut: "one", at: 4, key: "Enter", written: ["Pack", " bags"], whole: ["Pack bags"] },
  "a join": { lines: ["Pack", " bags big"], cut: "two", at: 0, key: "Backspace", written: ["Pack bags"], whole: ["Pack", " bags"] },
} as const;
for (const [what, { lines, cut, at, key, written, whole }] of Object.entries(LATE))
  void it(`words taken out before ${what} go back to their place when nobody says in time who else typed`, { skip }, async (t) => {
    const { ann, both, undo, redo, noErrors } = await two(t, lines.map((words, n) => line(n === 0 ? "one" : "two", words)));
    await ann.putCaret(cut);
    for (let times = 0; times < 4; times++) await ann.press("Backspace");
    await both("cut", whole);
    await ann.putCaret(cut, at);
    await ann.press(key);
    await both(what, written);
    await holdBack(ann.browser);
    await undo();
    await new Promise((done) => setTimeout(done, 1500));
    await letGo(ann.browser);
    await both(`${what} is back`, whole);
    await undo();
    await both("the words too", lines);
    await redo();
    await both("cut again", whole);
    await redo();
    await both("all again", written);
    noErrors();
  });

void it("a line that does not open in time is not said to be removed, and the next Ctrl+Z takes the same words", { skip }, async (t) => {
  const page = await two(t, LONG);
  const { ann, undo, noErrors } = page;
  await ann.putCaret("one");
  await ann.typeEach("x");
  await until("typed", async () => (await wordsIn(page, "one")) === "Packx");
  await goAway(page);
  await holdBack(ann.browser);
  await undo();
  await new Promise((done) => setTimeout(done, 3500));
  assert.equal(await ann.browser.evaluate(`document.body.innerText.includes("removed")`), false);
  await letGo(ann.browser);
  await undo();
  await until("the word goes", async () => (await wordsIn(page, "one")) === "Pack", () => wordsIn(page, "one"));
  noErrors();
});

void it("words whose place in a line is gone are passed over, and the next Ctrl+Z takes what was before", { skip }, async (t) => {
  const { ann, bob, both, undo, noErrors } = await two(t, [line("one", "Pack"), line("two", "")]);
  await ann.putCaret("one");
  await ann.typeEach(" bags");
  await ann.putCaret("two");
  await ann.typeEach("abc");
  await both("typed", ["Pack bags", "abc"]);
  await bob.putCaret("two");
  for (let times = 0; times < 3; times++) await bob.press("Backspace");
  await bob.typeEach("---");
  const isDivider = `document.querySelector('.b[data-id="two"]')?.dataset.type === "divider"`;
  await ann.browser.wait(isDivider);
  await undo();
  await undo();
  await until("the word before goes", async () => (await saved(ann))[0] === "Pack", async () => JSON.stringify(await saved(ann)));
  noErrors();
});

void it("a pause of four seconds ends a step, and a comment and any field beside the lines keep the browser's own undo", { skip }, async (t) => {
  const { ann, both, undo, noErrors } = await two(t, [line("one", "Pack")]);
  const clock = await pageClock(ann.browser);
  await ann.putCaret("one");
  await ann.typeEach(" two");
  await clock.pass(3000);
  await ann.typeEach(" big");
  await clock.pass(4100);
  await ann.typeEach(" bags");
  await both("typed", ["Pack two big bags"]);
  const isAsked = `(() => { window.left = []; document.addEventListener("keydown", (event) => { window.left.push(event.defaultPrevented); }); const field = document.body.appendChild(document.createElement("textarea")); field.focus(); })()`;
  await ann.browser.evaluate(isAsked);
  await undo();
  assert.deepEqual(await ann.browser.evaluate("window.left.filter((one, n) => n >= 0)"), [false], "left to the browser");
  await both("nothing of the surface goes", ["Pack two big bags"]);
  await ann.browser.evaluate(`document.querySelector('[aria-label="Comment on Pack two big bags"]').click()`);
  const box = "document.querySelector('.asking .box:not([hidden]) textarea')";
  await ann.browser.wait(`${box} !== null && document.activeElement === ${box}`);
  await ann.type("Which?");
  await undo();
  await ann.browser.wait(`${box}.value === ""`);
  await both("nor from a comment", ["Pack two big bags"]);
  await ann.putCaret("one");
  await undo();
  await both("after the pause", ["Pack two big"]);
  await undo();
  await both("before it", ["Pack"]);
  noErrors();
});
