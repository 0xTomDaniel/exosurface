// Asking Exo on an open surface, in the field that the circle opens up into and by "@Exo" in a line, in real browsers on a real Pi Roam server; only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { startSession } from "../demo/estimate.ts";
import { changesIn } from "../demo/itinerary.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { commentedServer, screenOf } from "./comments/screen.ts";
import { insert, plain, table } from "./every-kind.ts";
import { storedTurns } from "./stored.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let running: Awaited<ReturnType<typeof commentedServer>>;
let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: typeof ann;
if (skip === false) {
  before(async () => {
    running = await commentedServer();
    server = running.server;
    [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  });
  after(() => running.close());
}

/** Exo's field: what its pill says the words are, null for a request about the whole surface; its words, and whether the cursor is in it. null: it is the circle. */
const INPUT = `(() => { const box = document.querySelector(".asking .box"); const words = box?.querySelector("textarea"); return !box || box.hidden ? null : { pill: box.querySelector(".pill")?.textContent ?? null, words: words.value, focused: document.activeElement === words }; })()`;
type Input = { readonly pill: string | null; readonly words: string; readonly focused: boolean } | null;

/** A surface of two lines, or a new one, open at Ann's and, asked for, at Bob's. */
async function open(alsoBob = false, isNew = false) {
  const session = await running.session(ann);
  const exo = await clientOf(server, exoOf(session), session);
  if (!isNew) assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
  const hers = await screenOf(server, ann, session);
  const his = alsoBob ? await screenOf(server, bob, session) : hers;
  return {
    exo, hers, his,
    /** Gives Bob this role here. */
    role: async (role: "editor" | "viewer") => {
      const by = { kind: "person", person: ann.person } as const;
      await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "person", person: bob.person }, role, source: by, by }, context);
    },
    /** Waits for the field to be so. */
    input: (wanted: Input) => hers.wait(`JSON.stringify(${INPUT}) === ${JSON.stringify(JSON.stringify(wanted))}`),
    /** What Exo was sent. */
    turns: () => storedTurns(server.dataDir, session),
    close: async () => {
      const errors = [...hers.errors(), ...(alsoBob ? his.errors() : [])];
      await hers.close();
      if (alsoBob) await his.close();
      assert.deepEqual(errors, []);
    },
  };
}

void it("shared-page#acceptance-ask-opens: the circle opens up into a field with the cursor in it, Send and Close inside it and no pill; Close and Ctrl+J make it the circle again", { skip }, async () => {
  const { hers, input, close } = await open();
  const isCircle = (is: boolean) => hers.wait(`document.querySelector(".asking .go").checkVisibility() === ${String(is)}`);
  try {
    await hers.click("Ask Exo");
    await input({ pill: null, words: "", focused: true });
    await isCircle(false);
    assert.deepEqual(await hers.browser.evaluate(`(() => {
      const box = document.querySelector(".asking .box"), { right, bottom, left, top } = box.getBoundingClientRect();
      return [...box.querySelectorAll("button")].map((one) => { const at = one.getBoundingClientRect(); return [one.textContent, at.left > left && at.right < right && at.top > top && at.bottom < bottom]; });
    })()`), [["Close", true], ["Send", true]]);
    await hers.click("Close");
    await input(null);
    await isCircle(true);
    await hers.wait(`document.activeElement.matches(".asking .go")`);
    for (const is of [{ pill: null, words: "", focused: true }, null]) {
      for (const type of ["keyDown", "keyUp"]) await hers.browser.call("Input.dispatchKeyEvent", { type, key: "j", code: "KeyJ", windowsVirtualKeyCode: 74, modifiers: 2 });
      await input(is);
    }
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-circle-draft: a request and a comment keep their own unsent words, after Escape and after a reload, and nothing is posted", { skip }, async () => {
  const { hers, input, turns, close } = await open();
  try {
    await hers.click("Ask Exo");
    await hers.type("Plan the evening");
    await hers.escape();
    await input(null);
    await hers.click("Comment on Lunch at one");
    await input({ pill: "Comment on “Lunch at one”", words: "", focused: true });
    await hers.type("Is that late?");
    await hers.escape();
    await hers.click("Ask Exo");
    await input({ pill: null, words: "Plan the evening", focused: true });
    await hers.reload();
    await input(null);
    await hers.click("Ask Exo");
    await input({ pill: null, words: "Plan the evening", focused: true });
    await hers.escape();
    await hers.click("Unsent comment on Lunch at one");
    await input({ pill: "Comment on “Lunch at one”", words: "Is that late?", focused: true });
    assert.deepEqual([await hers.marks("tea"), turns()], ["", []]);
  } finally {
    await close();
  }
});

void it("rule: a question in a comment is one comment on its line, for both people, and Exo answers it there; also while Exo is paused", { skip }, async () => {
  const { exo, hers, his, input, turns, close } = await open(true);
  try {
    await his.click("Pause Exo");
    await hers.waitFor("Resume Exo");
    await hers.click("Comment on Lunch at one");
    await hers.type("Exo, is that late?");
    await hers.enter();
    await input(null);
    await his.shows("Ann: Exo, is that late?New", "Exo: Two is better.New");
    assert.deepEqual((await exo.read()).blocks.map(({ words }) => words[""]), ["Lunch at one", "Tea at five"]);
    assert.equal(turns().length, 1);
  } finally {
    await close();
  }
});

void it("rule: once a question is there, the comments of its line open at it, and neither the cursor nor a reply being written is disturbed", { skip }, async () => {
  const { hers, close } = await open();
  try {
    await hers.click("Comment on Lunch at one");
    await hers.type("Is that late?");
    await hers.enter();
    await hers.shows("You: Is that late?");
    assert.equal(await hers.box(), null);
    await hers.wait(`document.activeElement.textContent === "Reply"`);
    await hers.clickLine("tea");
    await hers.browser.evaluate(caretToEnd);
    await hers.type(" @Exo and this?");
    await hers.enter();
    await hers.shows("You: and this?");
    assert.equal(await hers.browser.evaluate("document.activeElement.closest('.b').dataset.id"), "tea");
    // Leaving a line for the field sends its request too: the field stays as it is.
    await hers.type(" @Exo and that?");
    await hers.click("Reply");
    await hers.type("Not sent yet");
    await hers.marked("tea", "2");
    assert.deepEqual(await hers.box(), { pill: "Reply to “and this?”", words: "Not sent yet", focused: true });
  } finally {
    await close();
  }
});

void it("rule: a question that is refused, by the page after a reload too, comes back into the field with the reason, and nothing is posted", { skip }, async () => {
  const { exo, hers, input, turns, close } = await open();
  try {
    await hers.click("Comment on Lunch at one");
    await hers.type("Is that late?");
    await hers.browser.evaluate("globalThis.losesAnswers = true");
    assert.ok((await exo.act({ do: "remove", ref: "lunch" })).ok);
    await hers.enter();
    await hers.reload();
    await input({ pill: "Comment on “a removed line”", words: "Is that late?", focused: true });
    await hers.noted("This line was removed. Your words are still here. Take the line off to ask Exo instead.");
    assert.deepEqual(turns(), []);
  } finally {
    await close();
  }
});

void it("rule: a request by @Exo in a line that is refused comes back as the unsent new comment on that line, with the reason", { skip }, async () => {
  const { his, role, turns, close } = await open(true);
  try {
    await his.clickLine("lunch");
    await his.browser.evaluate(caretToEnd);
    // Before the words: they go out with the next frame, and once they are saved the line keeps them, as taking them out is refused.
    await his.hold();
    await his.type(" @Exo is that late?");
    await his.enter();
    await role("viewer");
    await his.release();
    await his.wait(`JSON.stringify([${INPUT}?.pill, ${INPUT}?.words]) === ${JSON.stringify(JSON.stringify(["Comment on “Lunch at one”", "is that late?"]))}`);
    await his.wait(`document.querySelector(".foot .status [role=alert]") !== null`);
    await his.click("Close");
    await his.marked("lunch", "Draft");
    assert.deepEqual(turns(), []);
  } finally {
    await close();
  }
});

void it("rule: a question whose answer is lost is sent again after a reload and stands there once", { skip }, async () => {
  const { hers, input, turns, close } = await open();
  try {
    await hers.click("Comment on Lunch at one");
    await hers.type("Is that late?");
    await hers.browser.evaluate("globalThis.losesAnswers = true");
    await hers.enter();
    while (turns().length === 0) await sleep(20);
    await hers.reload();
    await hers.marked("lunch", "1");
    await input(null);
    // One behind it: the page sends them in order.
    await hers.click("Comment on Tea at five");
    await hers.type("And this?");
    await hers.enter();
    await hers.marked("tea", "1");
    await hers.marked("lunch", "1");
    while (turns().length < 2) await sleep(20);
    assert.equal(turns().length, 2);
  } finally {
    await close();
  }
});

/** Ann changes the line "tea" and leaves it: the look that follows, act `count`, names whatever was left to tell, and that is this line alone. */
async function onlyTeaIsLeft({ hers, turns }: Awaited<ReturnType<typeof open>>, count: number): Promise<void> {
  await hers.clickLine("tea");
  await hers.type("Green ");
  await hers.clickLine("lunch");
  for (const end = Date.now() + 8000; turns().length < count && Date.now() < end;) await sleep(20);
  assert.deepEqual(turns().map((words) => changesIn(words).map(({ ref }) => ref)), [...Array.from({ length: count - 1 }, () => []), ["tea"]]);
}
const wordsIn = async ({ exo }: Awaited<ReturnType<typeof open>>) => (await exo.read()).blocks.map(({ words }) => words[""]);
const caretToEnd = `getSelection().collapse(document.activeElement.firstChild, document.activeElement.textContent.length)`;

void it("shared-page#acceptance-mention: @Exo and a request at a line's end, then Enter: the line keeps its own words and the request is a comment on it, answered there", { skip }, async () => {
  const surface = await open(true);
  const { hers, his, close } = surface;
  try {
    await hers.clickLine("lunch");
    await hers.browser.evaluate(caretToEnd);
    await hers.type(" sharp @Exo Exo, is that late?");
    await hers.enter();
    await his.shows("Ann: Exo, is that late?New", "Exo: Two is better.New");
    assert.deepEqual(await wordsIn(surface), ["Lunch at one sharp", "Tea at five"]);
    await hers.type("!"); // The cursor stayed behind the line's own words.
    await his.wait(`document.querySelector('.b[data-id="lunch"] .txt').textContent === "Lunch at one sharp!"`);
  } finally {
    await close();
  }
});

void it("rule: leaving the line sends its request once, with no look beside it, and going there and away again sends nothing", { skip }, async () => {
  const surface = await open();
  const { hers, close } = surface;
  try {
    await hers.clickLine("lunch");
    await hers.browser.evaluate(caretToEnd);
    await hers.type(" @Exo is that late?");
    await hers.clickLine("tea");
    await hers.marked("lunch", "1");
    assert.equal(await hers.browser.evaluate("document.activeElement.closest('.b').dataset.id"), "tea");
    assert.deepEqual(await wordsIn(surface), ["Lunch at one", "Tea at five"]);
    await hers.clickLine("lunch");
    await onlyTeaIsLeft(surface, 2);
  } finally {
    await close();
  }
});

for (const where of ["on", "beside"]) void it(`shared-page#acceptance-mention: a line pressed ${where} its words after a request in another has the cursor, also where new lines have come between the two before the button comes up`, { skip }, async () => {
  const surface = await open();
  const { exo, hers, turns, close } = surface;
  try {
    await hers.clickLine("lunch");
    await hers.browser.evaluate(caretToEnd);
    await hers.type(" @Exo is that late?");
    const comes = async () => {
      assert.ok((await exo.act(...Array.from({ length: 6 }, (_, n) => insert(`new${String(n)}`, plain, { "": `New ${String(n)}` }, null, "tea")))).ok);
      await hers.wait(`document.querySelector('[data-id="new5"]') !== null`);
      return hers.middleOfLine("lunch");
    };
    await (where === "on" ? hers.clickLine("tea", comes) : hers.clickBeside("tea", comes));
    await hers.type("!");
    await hers.wait(`document.querySelector('.b[data-id="tea"] .txt').textContent === "Tea at five!"`);
    await hers.marked("lunch", "1");
    while (turns().length === 0) await sleep(20);
    assert.equal(turns().length, 1);
    while ((await wordsIn(surface)).at(-1) !== "Tea at five!") await sleep(20);
    assert.equal((await wordsIn(surface))[0], "Lunch at one");
  } finally {
    await close();
  }
});

/** Lets go of a request that is held on its way, and waits until Exo was seen to work on it: by then its comments have opened, if they do. */
async function taken({ hers }: Awaited<ReturnType<typeof open>>, ref: string): Promise<void> {
  const exo = (is: string) => hers.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is ${is}"`);
  const goOn = running.model.hold();
  try {
    await hers.release();
    await hers.marked(ref, "1");
    await exo("working");
  } finally {
    goOn();
  }
  await exo("at rest");
}
/** The middle of what `find` finds, as it stands now, and a press there whatever stands there by then. */
const middleOf = ({ browser }: Awaited<ReturnType<typeof open>>["hers"], find: string) =>
  browser.evaluate<{ x: number; y: number }>(`(({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2 }))(document.querySelector('${find}').getBoundingClientRect())`);
async function pressAt({ browser }: Awaited<ReturnType<typeof open>>["hers"], at: { readonly x: number; readonly y: number }): Promise<void> {
  for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
}
for (const size of [WIDE, NARROW]) for (const where of ["at the top", "scrolled"]) void it(`shared-page#acceptance-marks-clear, -mention: ${String(size.width)} pixels wide, ${where}, a line left with a request stays where it is when that is taken, and a press aimed at it before has the cursor there`, { skip }, async () => {
  const surface = await open();
  const { exo, hers, close } = surface;
  const { browser } = hers;
  try {
    await browser.size(size);
    if (where === "scrolled") {
      const many = (by: string) => Array.from({ length: 40 }, (_, n) => insert(by + String(n), plain, { "": `Line ${String(n)}` }));
      assert.ok((await exo.act(...many("over").map((one) => ({ ...one, before: "lunch" })), ...many("under"))).ok);
      await hers.wait(`document.querySelector('[data-id="under39"]') !== null`);
    }
    await hers.clickLine("lunch");
    if (where === "scrolled") await browser.evaluate(`document.activeElement.scrollIntoView({ block: "center" })`);
    await browser.evaluate(caretToEnd);
    await hers.type(" @Exo is that late?");
    await hers.wait(`document.querySelector('.b[data-id="tea"] .txt').contentEditable === "plaintext-only"`);
    await hers.hold();
    await hers.clickLine("tea");
    const at = await middleOf(hers, '.b[data-id="lunch"] .txt');
    await taken(surface, "lunch");
    await pressAt(hers, at);
    assert.equal(await browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "lunch");
    await browser.evaluate(caretToEnd);
    await hers.type("!");
    while ((await exo.read()).blocks.find(({ ref }) => ref === "lunch")?.words[""] !== "Lunch at one!") await sleep(20);
  } finally {
    await close();
  }
});

void it("rule: the comments of a question do not open again once the person has gone on to another line", { skip }, async () => {
  const surface = await open();
  const { hers, close } = surface;
  try {
    await hers.wait(`document.querySelector('.b[data-id="tea"] .txt').contentEditable === "plaintext-only"`);
    await hers.click("Comment on Lunch at one");
    await hers.type("Is that late?");
    await hers.hold();
    await hers.enter();
    await hers.clickLine("tea");
    await taken(surface, "lunch");
    assert.deepEqual([await hers.box(), await hers.texts(), await hers.browser.evaluate("document.activeElement.closest('.b').dataset.id")], [null, [], "tea"]);
  } finally {
    await close();
  }
});

for (const [what, field] of [["a cell of words", '[data-slot="cell:who"]'], ["a number", '[data-cell="cost"]']] as const) void it(`shared-page#acceptance-marks-clear, -mention: a request in a row's name, left for ${what} of the same row, opens nothing, and a press aimed at the next row has the cursor there`, { skip }, async () => {
  const surface = await open();
  const { exo, hers, close } = surface;
  const inIt = (find: string) => hers.wait(`document.activeElement === document.querySelector('${find}')`);
  try {
    assert.ok((await exo.act(...table("a"))).ok);
    for (const one of ['.b[data-id="a-1"] [data-slot="cell:who"]', '.b[data-id="a-2"] .txt']) await hers.wait(`document.querySelector('${one}')?.contentEditable === "plaintext-only"`);
    await hers.clickLine("a-1");
    await hers.browser.evaluate(caretToEnd);
    await hers.type(" @Exo is that late?");
    await hers.hold();
    await pressAt(hers, await middleOf(hers, `.b[data-id="a-1"] ${field}`));
    await inIt(`.b[data-id="a-1"] ${field}`);
    const next = await middleOf(hers, '.b[data-id="a-2"] .txt');
    await taken(surface, "a-1");
    await pressAt(hers, next);
    await inIt('.b[data-id="a-2"] .txt');
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-mention: after Enter in the line of a table's row the request's comments open under that row, and the cursor stays in it", { skip }, async () => {
  const { exo, hers, close } = await open();
  try {
    assert.ok((await exo.act(...table("a"))).ok);
    await hers.clickLine("a-1");
    await hers.browser.evaluate(caretToEnd);
    await hers.type(" @Exo is that late?");
    await hers.enter();
    await hers.shows("You: is that late?");
    assert.deepEqual([(await hers.under()).about, await hers.browser.evaluate("document.activeElement.closest('.b').dataset.id")], [["a-1"], "a-1"]);
  } finally {
    await close();
  }
});

void it("rule: a line that starts with @Exo is itself the request, and stands there without a comment", { skip }, async () => {
  const surface = await open();
  const { exo, hers, turns, close } = surface;
  try {
    await hers.clickLine("tea");
    await hers.browser.evaluate(caretToEnd);
    await hers.enter();
    await hers.type("@Exo plan the evening");
    await hers.enter();
    while (turns().length === 0) await sleep(20);
    assert.deepEqual(await wordsIn(surface), ["Lunch at one", "Tea at five", "plan the evening"]);
    const [turn = ""] = turns();
    assert.ok(turn.startsWith("plan the evening"), turn);
    assert.equal(await hers.marks((await exo.read()).blocks[2]?.ref ?? ""), "");
    await onlyTeaIsLeft(surface, 2);
  } finally {
    await close();
  }
});

void it("rule: no look starts while a menu is open or a block is dragged, and one does after", { skip }, async () => {
  const { hers, turns, close } = await open();
  try {
    await hers.browser.evaluate(`document.querySelector(".exo-editor").append(Object.assign(document.createElement("div"), { className: "menu", id: "a-menu" }))`);
    await hers.clickLine("lunch");
    await hers.type("Late ");
    await hers.clickLine("tea");
    await sleep(3500); // Longer than the pause after a finished change (2.5 s): nothing tells that no look came.
    assert.deepEqual(turns(), []);
    await hers.browser.evaluate(`document.getElementById("a-menu").remove()`);
    for (const end = Date.now() + 5000; turns().length === 0 && Date.now() < end;) await sleep(20);
    assert.equal(turns().length, 1);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-ask-on-page: a request is one line in the part in view and no comment, also with the cursor in a line, for both people, and Exo is asked once", { skip }, async () => {
  const { exo, hers, his, input, turns, close } = await open(true);
  try {
    const many = Array.from({ length: 60 }, (_, n) => insert(`line${String(n)}`, plain, { "": `Line ${String(n)}` }));
    assert.ok((await exo.act(...many)).ok);
    await hers.wait(`document.querySelector('[data-id="line59"]') !== null`);
    await hers.clickLine("lunch");
    await hers.click("Ask Exo");
    await hers.type("Plan the evening");
    await input({ pill: null, words: "Plan the evening", focused: true });
    await hers.enter();
    await input(null);
    const line = `[...document.querySelectorAll(".sheet .b .txt")].filter((one) => one.textContent === "Plan the evening")`;
    await his.wait(`${line}.length === 1`);
    await hers.wait(`${line}.length === 1`);
    assert.equal(await hers.browser.evaluate(`(() => { const { top, bottom } = ${line}[0].getBoundingClientRect(); return top >= 0 && bottom <= document.querySelector(".foot").getBoundingClientRect().top; })()`), true);
    const words = (await exo.read()).blocks.map((block) => block.words[""]);
    assert.ok(words.indexOf("Plan the evening") < words.indexOf("Line 59"), "in view, not at the end");
    assert.equal(await hers.browser.evaluate(`document.querySelectorAll(".tail .bub").length`), 0, "no comment");
    await hers.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
    assert.equal(turns().length, 1);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-ask-on-page: after Send, by key or by press, the circle has the focus; who types in a line before the request is there keeps the cursor", { skip }, async () => {
  const { hers, input, close } = await open();
  try {
    for (const [words, sends] of [["Plan the evening", () => hers.enter()], ["And the morning", () => hers.click("Send")]] as const) {
      await hers.click("Ask Exo");
      await hers.type(words);
      await input({ pill: null, words, focused: true });
      await hers.hold();
      await sends();
      await input(null);
      await hers.wait(`document.activeElement.matches(".asking .go")`);
      await hers.clickLine("tea");
      await hers.release();
      await hers.wait(`[...document.querySelectorAll(".sheet .b .txt")].some((one) => one.textContent === ${JSON.stringify(words)})`);
      await hers.type("!");
      assert.equal(await hers.browser.evaluate(`document.activeElement === document.querySelector('.b[data-id="tea"] .txt') && document.activeElement.textContent.includes("!")`), true);
    }
  } finally {
    await close();
  }
});

void it("rule: a request about the whole surface whose answer is lost stands there once after a reload", { skip }, async () => {
  const { exo, hers, input, turns, close } = await open();
  try {
    await hers.browser.evaluate("document.activeElement?.blur()");
    await hers.click("Ask Exo");
    await hers.type("Plan the evening");
    await hers.browser.evaluate("globalThis.losesAnswers = true");
    await hers.enter();
    await hers.reload();
    await hers.wait(`[...document.querySelectorAll(".sheet .b .txt")].filter((one) => one.textContent === "Plan the evening").length === 1`);
    await input(null);
    await hers.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
    assert.deepEqual((await exo.read()).blocks.map(({ words }) => words[""]), ["Lunch at one", "Tea at five", "Plan the evening"]);
    assert.equal(turns().length, 1);
  } finally {
    await close();
  }
});

void it("rule: a request whose place on the surface is gone comes back into the field with the reason, and is there once when it is sent again", { skip }, async () => {
  const { exo, hers, input, close } = await open();
  try {
    const many = Array.from({ length: 60 }, (_, n) => insert(`line${String(n)}`, plain, { "": `Line ${String(n)}` }));
    assert.ok((await exo.act(...many)).ok);
    await hers.wait(`document.querySelector('[data-id="line59"]') !== null`);
    await hers.browser.evaluate("document.activeElement?.blur()");
    await hers.click("Ask Exo");
    await hers.type("Plan the evening");
    // The page does not hear of it before it sends.
    await hers.browser.evaluate("globalThis.losesAnswers = true");
    assert.ok((await exo.act(...many.map(({ block }) => ({ do: "remove", ref: block.ref }) as const))).ok);
    await hers.enter();
    await hers.reload();
    await input({ pill: null, words: "Plan the evening", focused: true });
    await hers.wait(`[...document.querySelectorAll(".foot [role=alert]")].some((one) => one.textContent.startsWith("The place for your line"))`);
    await hers.enter();
    await hers.wait(`[...document.querySelectorAll(".sheet .b .txt")].filter((one) => one.textContent === "Plan the evening").length === 1`);
    assert.deepEqual((await exo.read()).blocks.map(({ words }) => words[""]), ["Lunch at one", "Tea at five", "Plan the evening"]);
  } finally {
    await close();
  }
});

/** Longer than the circle is there alone on a new surface (1.2 s). */
const MET = 1800;

void it("shared-page#acceptance-first-circle: on a new surface the circle is there first, then opens up into its field by itself, ready to type about the whole surface; once, not again on return", { skip }, async () => {
  const { exo, hers, input, close } = await open(false, true);
  try {
    assert.deepEqual(await hers.browser.evaluate(`[document.querySelector(".asking .go") !== null, ${INPUT}]`), [true, null]);
    await input({ pill: null, words: "", focused: true });
    await hers.type("Plan");
    await input({ pill: null, words: "Plan", focused: true });
    await hers.escape();
    await hers.wait(`document.activeElement.matches(".sheet .txt")`); // Back in the line it was taken from.
    await hers.reload();
    await sleep(MET);
    await input(null);
    assert.deepEqual((await exo.read()).blocks, []);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-first-circle: a refused first request leaves the surface new, and once it is closed the circle does not open again by itself", { skip }, async () => {
  const { his, role, close } = await open(true, true);
  try {
    await his.click("Ask Exo");
    await his.type("Plan");
    await his.hold();
    await his.enter();
    await role("viewer");
    await his.release();
    await his.wait(`${INPUT}?.words === "Plan"`);
    await his.wait(`document.querySelector(".foot [role=alert]") !== null`);
    await his.escape();
    await his.wait(`${INPUT} === null`);
    await role("editor");
    await his.wait(`document.querySelector(".sheet .txt[contenteditable=plaintext-only]") !== null`);
    await sleep(MET);
    assert.equal(await his.browser.evaluate(INPUT), null);
  } finally {
    await close();
  }
});

void it("shared-page#acceptance-first-typing: a note typed as soon as the circle appears keeps every letter and the cursor, and no field opens", { skip }, async () => {
  const { hers, input, close } = await open(false, true);
  try {
    await hers.wait(`document.activeElement.matches(".sheet .txt")`);
    const note = "Pack the small bags";
    for (const letter of note) {
      await hers.type(letter);
      await sleep(MET / note.length);
    }
    assert.deepEqual(await hers.browser.evaluate(`[document.activeElement.textContent, getSelection().focusOffset]`), [note, note.length]);
    await input(null);
  } finally {
    await close();
  }
});

void it("rule: a question in a thread that came to nothing is not told at the foot too, unless its line is gone and the thread with it", { skip }, async () => {
  const broken = await scriptedModel(() => ({ refuse: "the model is out of order" }));
  try {
    const session = await startSession(server, ann, broken);
    const exo = await clientOf(server, exoOf(session), session);
    assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
    const hers = await screenOf(server, ann, session);
    try {
      const alerts = `[...document.querySelectorAll(".foot [role=alert]")].map((one) => one.textContent)`;
      const free = broken.hold();
      await hers.click("Comment on Lunch at one");
      await hers.type("Is that late?");
      await hers.enter();
      await hers.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is working"`);
      free();
      await hers.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
      assert.deepEqual(await hers.browser.evaluate(alerts), []);
      assert.ok((await exo.act({ do: "remove", ref: "lunch" })).ok);
      await hers.wait(`${alerts}.some((said) => said.startsWith("Exo stopped before it finished"))`);
      assert.deepEqual(hers.errors(), []);
    } finally {
      await hers.close();
    }
  } finally {
    await broken.close();
  }
});
