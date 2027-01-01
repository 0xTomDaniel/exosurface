// Every place where the document takes a block, at more than one depth, in a real browser: what stands there is seen
// (shared-page#acceptance-answer-blocks, #766).
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { unseen } from "../demo/unseen.ts";
import type { BlockBody, ItemsBlock, Ref } from "../editor/blocks.ts";
import { drawing, insert, type Insert, plain, rowOf } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { versionsOn } from "./versions-hands.ts";
import { hold } from "./writing-live.ts";

const openSurface = await oneServer();
const text = (value: Extract<BlockBody, { type: "text" }>["value"]): BlockBody => ({ type: "text", text: true, value });
const input = (value: Extract<BlockBody, { type: "input" }>["value"]): BlockBody => ({ type: "input", text: true, value });
const group = (as: "stack" | "card" | "tab"): BlockBody => (as === "tab" ? { type: "group", text: true, value: { as } } : { type: "group", text: true, value: { as } });
const bare = (as: "columns" | "tabs"): BlockBody => ({ type: "group", text: false, value: { as } });
const choice = input({ holds: "choice", many: false, picked: [] });

/** What holds blocks: each made under `parent`, itself or its part named `ref`, so that `ref` is what holds them. */
const HOLDERS: Readonly<Record<string, (ref: Ref, parent: Ref | null) => readonly Insert[]>> = {
  bullet: (ref, parent) => [insert(ref, text({ as: "bullet" }), { "": `${ref} itself` }, parent)],
  stack: (ref, parent) => [insert(ref, group("stack"), { "": `${ref} itself` }, parent)],
  card: (ref, parent) => [insert(ref, group("card"), { "": `${ref} itself` }, parent)],
  toggle: (ref, parent) => [insert(ref, { type: "group", text: true, value: { as: "toggle", open: true } }, { "": `${ref} itself` }, parent)],
  tab: (ref, parent) => [insert(`${ref}-tabs`, bare("tabs"), {}, parent), insert(ref, group("tab"), { "": `${ref} itself` }, `${ref}-tabs`)],
  // An empty column closes.
  column: (ref, parent) => [insert(`${ref}-columns`, bare("columns"), {}, parent), insert(ref, group("stack"), { "": `${ref} itself` }, `${ref}-columns`), insert(`${ref}-first`, plain, { "": `${ref} first` }, ref), insert(`${ref}-other`, group("stack"), { "": "" }, `${ref}-columns`), insert(`${ref}-beside`, plain, { "": `${ref} beside` }, `${ref}-other`)],
  option: (ref, parent) => [insert(`${ref}-choice`, choice, { "": `${ref} choice` }, parent), insert(ref, { type: "option", text: true, value: { sends: "it" } }, { "": `${ref} itself` }, `${ref}-choice`)],
};
const drawn = (show: ItemsBlock["value"]["show"]) => (ref: Ref, parent: Ref | null) => [
  drawing(ref, show, [{ id: "n", holds: "number" }, ...(show === "fills" ? [{ id: "g", holds: "goal" } as const] : [])], `${ref} itself`, parent),
  ...[1, 2].map((n) => rowOf(ref, `${ref}-${String(n)}`, `${ref} row ${String(n)}`, { n: { number: n, unit: "" }, ...(show === "fills" && { g: { number: 4, unit: "" } }) })),
];
const one = (body: BlockBody, more: Record<string, string> = {}) => (ref: Ref, parent: Ref | null) => [insert(ref, body, { "": `${ref} itself`, ...more }, parent)];
/** What holds none. */
const OTHERS: Readonly<Record<string, (ref: Ref, parent: Ref | null) => readonly Insert[]>> = {
  plain: one(plain), caption: one(text({ as: "caption" })), heading: one(text({ as: "heading", level: 2 })), callout: one(text({ as: "callout" })),
  tick: one(input({ holds: "check", value: false })), words: one(input({ holds: "words" }), { value: "" }), time: one(input({ holds: "time", value: "14:00" })),
  number: one(input({ holds: "number", value: 2, unit: "" })), slider: one(input({ holds: "number", value: 2, unit: "", slider: { min: 0, max: 9 } })),
  button: one({ type: "button", text: true, value: { action: "go", sends: [], look: "default" } }), diagram: one({ type: "diagram", text: true, value: {} }, { source: "graph LR; a-->b" }),
  timeline: drawn("timeline"), table: drawn("table"), bars: drawn("bars"), line: drawn("line"), fills: drawn("fills"),
};
/** Each kind in `outer`, and in `outer` each holder with a line, and a bullet with one in it. */
const full = (outer: string): readonly Insert[] => [
  ...(HOLDERS[outer]?.(outer, null) ?? []),
  ...Object.entries(OTHERS).flatMap(([kind, made]) => made(`${outer}-${kind}`, outer)),
  ...Object.entries(HOLDERS).flatMap(([kind, made]) => {
    const inner = `${outer}-in-${kind}`;
    return [...made(inner, outer), insert(`${inner}-line`, plain, { "": `${inner} line` }, inner), insert(`${inner}-point`, text({ as: "bullet" }), { "": `${inner} point` }, inner), insert(`${inner}-deep`, plain, { "": `${inner} deep` }, `${inner}-point`)];
  }),
];
/** The blocks a page still does not show after a while. */
async function leftUnseen({ browser, exo }: Awaited<ReturnType<typeof openSurface>>) {
  const { blocks } = await exo.read();
  let left = await unseen(browser, blocks);
  for (const end = Date.now() + 5_000; left.length > 0 && Date.now() < end; left = await unseen(browser, blocks)) await new Promise((done) => setTimeout(done, 50));
  return left;
}

for (const outer of Object.keys(HOLDERS))
  void it(`shared-page#acceptance-answer-blocks: all that may stand in a ${outer} is seen there, at 1100 and 390 and after a reload`, { skip }, async () => {
    const blocks = full(outer);
    const surface = await openSurface(blocks, WIDE);
    try {
      assert.deepEqual(await leftUnseen(surface), [], "at 1100");
      await surface.browser.size(NARROW);
      assert.deepEqual(await leftUnseen(surface), [], "at 390");
      await surface.browser.reload();
      assert.deepEqual(await leftUnseen(surface), [], "after a reload");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("shared-page#acceptance-answer-blocks: the places above are all there are: into anything else no block comes, new or moved or by a change of form, each time with the reason, and nothing is saved", { skip }, async () => {
  const surface = await openSurface([
    ...Object.entries({ ...HOLDERS, ...OTHERS }).flatMap(([kind, made]) => made(kind, null)),
    insert("loose", plain, { "": "loose" }), insert("full", text({ as: "bullet" }), { "": "full" }), insert("held", plain, { "": "held" }, "full"),
  ]);
  const { exo } = surface;
  const refused = async (what: string, ...edits: Parameters<typeof exo.act>) => {
    const done = await exo.act(...edits);
    assert.equal(done.ok, false, what);
    assert.match(done.say, /cannot stand/, what);
  };
  try {
    const { revision, blocks } = await exo.read();
    for (const into of [...Object.keys(OTHERS), "table-1", "timeline-1", "tab-tabs", "column-columns", "option-choice"]) {
      await refused(`new in ${into}`, insert("new", plain, { "": "new" }, into));
      await refused(`moved into ${into}`, { do: "move", ref: "loose", parent: into, before: null });
    }
    for (const kind of ["plain", "caption", "heading", "callout", "tick", "time", "number"]) {
      const block = OTHERS[kind]?.("full", null)[0]?.block;
      assert.ok(block);
      const { ref, ...body } = block;
      await refused(`a full bullet made a ${kind}`, { do: "turn", ref, block: body });
    }
    await refused("a full bullet made plain by its value", { do: "value", ref: "full", field: "as", value: "plain" });
    assert.deepEqual(await exo.read(), { ok: true, revision, blocks });
    for (const into of Object.keys(HOLDERS)) assert.ok((await exo.act({ do: "move", ref: "loose", parent: into, before: null })).ok, into);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-answer-blocks: what a person's hands bring stands where it is seen: lines pasted in each place, and a line dropped on a block that holds none", { skip }, async () => {
  const surface = await openSurface([...HOLDERS["bullet"]?.("bullet", null) ?? [], insert("inside", plain, { "": "inside" }, "bullet"), insert("callout", text({ as: "callout" }), { "": "callout" }), insert("loose", plain, { "": "loose" })], WIDE);
  try {
    for (const ref of ["inside", "callout", "bullet"]) {
      await surface.putCaret(ref);
      await surface.paste(` and\nmore of ${ref}\nlast of ${ref}`);
      await surface.saved((now) => { assert.ok([...now.values()].some(({ words }) => words[""] === `last of ${ref}`)); });
      assert.deepEqual(await leftUnseen(surface), [], `pasted in ${ref}`);
    }
    const hand = handleOn(surface.browser);
    for (const onto of ["callout", "bullet"]) {
      await hand.drag("loose", { below: onto });
      await surface.upToDate();
      assert.deepEqual(await leftUnseen(surface), [], `dropped on ${onto}`);
    }
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-answer-blocks: a timeline saved in a bullet, as Exo made it for a comment there, is on the page as it opens, with nothing saved anew; in the bullet a person writes, takes it back and comments, and an older version shows it too", { skip }, async () => {
  const kept = [
    insert("front", text({ as: "bullet" }), { "": "Repaint the shop front" }),
    drawing("plan", "timeline", [{ id: "t", holds: "time" }], "One weekend", "front"),
    ...["Sat 14:00", "Sat 17:00", "Sun 7:00"].map((time, at) => rowOf("plan", `step-${String(at)}`, ["Sand", "First coat", "Second coat"][at] ?? "", { t: { time } })),
    insert("note", plain, { "": "Buy tape" }, "front"),
    insert("awning", text({ as: "bullet" }), { "": "Have the awning cleaned" }),
  ];
  const surface = await openSurface(kept, WIDE);
  try {
    const { revision } = await surface.exo.read();
    assert.deepEqual(await leftUnseen(surface), []);
    assert.equal((await surface.exo.read()).revision, revision);
    await surface.putCaret("note");
    await surface.typeEach(" and rolls");
    const note = (words: string) => surface.saved((now) => { assert.equal(now.get("note")?.words[""], words); });
    await note("Buy tape and rolls");
    await undoingOn(surface.browser).undo();
    await note("Buy tape");
    await surface.browser.click('[aria-label="Comment on Buy tape"]');
    await surface.browser.wait(`document.activeElement.matches("textarea, [contenteditable]") && !document.activeElement.matches(".txt")`);
    await surface.type("Which width?");
    await surface.press("Enter");
    await surface.browser.wait(`document.querySelector(".thread")?.textContent.includes("Which width?") === true && document.querySelector(".thread").checkVisibility()`);
    assert.ok((await surface.exo.endRound(7)).ok);
    const hands = versionsOn(surface.browser);
    await hands.press("Versions");
    await hands.press("added");
    await hands.sees("Back to now");
    for (const words of ["One weekend", "Second coat", "Buy tape"]) await hands.sees(words);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-answer-timeline: at 390 the words of a step have most of its width, on the page and in a bullet, with time and state above them; at 1100 time, words and state stand in one row", { skip }, async () => {
  const steps = (by: string, parent: Ref | null) => [
    drawing(by, "timeline", [{ id: "t", holds: "time" }, { id: "s", holds: "state" }], `${by} weekend`, parent),
    ...(["now", "next", "later"] as const).map((state, at) => rowOf(by, `${by}-${state}`, "Let it dry for six hours, then wait until 07:00 to paint the second coat", { t: { time: ["Sat 14:00", "Sat 17:00", "Sun 7:00"][at] ?? "" }, s: { state } })),
  ];
  const surface = await openSurface([...steps("page", null), insert("front", text({ as: "bullet" }), { "": "Repaint the front" }), ...steps("bullet", "front")], WIDE);
  try {
    const { browser } = surface;
    const places = () => browser.evaluate<readonly { readonly share: number; readonly time: number; readonly state: number; readonly lines: number }[]>(`[...document.querySelectorAll(".sheet .b[data-type=step]")].map((step) => {
      const [words, time, state] = [".txt", ".when", ".exo-tl-state"].map((part) => step.querySelector(part).getBoundingClientRect());
      return { share: words.width / step.getBoundingClientRect().width, time: words.top - time.bottom, state: words.top - state.bottom, lines: time.height };
    })`);
    const wide = await places();
    assert.equal(wide.length, 6);
    assert.ok(wide.every(({ time, state }) => time < 0 && state < 0), `one row at 1100: ${JSON.stringify(wide)}`);
    await browser.size(NARROW);
    const narrow = await places();
    assert.ok(narrow.every(({ share }) => share > 0.7), `the words' share at 390: ${JSON.stringify(narrow)}`);
    assert.ok(narrow.every(({ lines }) => lines < 30), `a time in one line at 390: ${JSON.stringify(narrow)}`);
    assert.ok(narrow.every(({ time, state }) => time > -4 && state > -4), `above the words at 390: ${JSON.stringify(narrow)}`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-answer-blocks: a column's title is a line above what the column holds: a person writes in it, takes that back and comments; emptied it goes, and one without a title has no room for it", { skip }, async () => {
  const surface = await openSurface([
    insert("day", bare("columns"), {}), insert("am", group("stack"), { "": "Morning" }, "day"), insert("water", plain, { "": "Water the plants" }, "am"),
    insert("pm", group("stack"), { "": "" }, "day"), insert("bag", plain, { "": "Pack the bag" }, "pm"),
  ], WIDE);
  try {
    const { browser } = surface;
    const title = `document.querySelector('.col > .b[data-id="am"] .txt')`;
    const top = (ref: string) => browser.evaluate<number>(`document.querySelector('.b[data-id="${ref}"]').getBoundingClientRect().top - document.querySelector('.cols').getBoundingClientRect().top`);
    const saved = (words: string) => surface.saved((now) => { assert.equal(now.get("am")?.words[""], words); });
    assert.deepEqual(await leftUnseen(surface), []);
    assert.ok((await top("am")) < (await top("water")), "above");
    const bare = await top("bag");
    assert.equal(await top("am"), bare, "no room above a column without a title");
    await surface.putCaret("am");
    await surface.typeEach(" at home");
    await saved("Morning at home");
    await undoingOn(browser).undo();
    await saved("Morning");
    await browser.click('[aria-label="Comment on Morning"]');
    await browser.wait(`document.activeElement.matches("textarea, [contenteditable]") && !document.activeElement.matches(".txt")`);
    await surface.type("Before nine?");
    await surface.press("Enter");
    await browser.wait(`document.querySelector(".thread")?.textContent.includes("Before nine?") === true`);
    await surface.putCaret("am");
    for (let left = "Morning".length; left > 0; left--) await surface.press("Backspace");
    await saved("");
    await surface.putCaret("water");
    await browser.wait(`${title} === null`);
    assert.equal(await top("water"), bare, "its line is gone");
    await undoingOn(browser).undo();
    await saved("Morning");
    await browser.wait(`${title}?.textContent === "Morning"`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-retained: an older version says in the line of a column's title what the title is now", { skip }, async () => {
  const surface = await openSurface([insert("day", bare("columns"), {}), insert("am", group("stack"), { "": "Morning" }, "day"), insert("water", plain, { "": "Water the plants" }, "am"), insert("pm", group("stack"), { "": "" }, "day"), insert("bag", plain, { "": "Pack the bag" }, "pm")], WIDE);
  try {
    assert.ok((await surface.exo.endRound(7)).ok);
    await surface.putCaret("am");
    await surface.typeEach(" at home");
    await surface.saved((now) => { assert.equal(now.get("am")?.words[""], "Morning at home"); });
    const hands = versionsOn(surface.browser);
    await hands.look("added");
    await hands.sees("Now:");
    assert.deepEqual(await surface.browser.evaluate(`[...document.querySelectorAll(".now")].map((one) => [one.closest(".b")?.dataset.id ?? null, one.textContent])`), [["am", "Now:Morning at homeBring back"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const kind of ["column", "card"]) void it(`shared-page#change-ownership: Exo's ${kind} has a button that removes it with all it holds, and puts that back whole, but none while it holds a line that a person wrote or changed`, { skip }, async () => {
  const held = kind === "column" ? [insert("day", bare("columns"), {}), insert("am", group("stack"), { "": "Morning" }, "day")] : [insert("am", group("card"), { "": "Morning" })];
  const surface = await openSurface([insert("top", plain, { "": "Top" }), ...held, insert("water", plain, { "": "Water the plants" }, "am"), ...(kind === "column" ? [insert("pm", group("stack"), { "": "Evening" }, "day"), insert("bag", plain, { "": "Pack the bag" }, "pm"), insert("late", group("stack"), { "": "Night" }, "day"), insert("lamp", plain, { "": "Take the lamp" }, "late")] : [])], WIDE);
  try {
    const { browser } = surface;
    assert.ok((await surface.exo.endRound(7)).ok);
    const button = `[...document.querySelectorAll('.b[data-id="am"] .rm')].find((one) => one.ariaLabel === "Remove: Morning" && one.checkVisibility({ visibilityProperty: true }))`;
    const may = (can: boolean) => browser.wait(`(${button} !== undefined) === ${String(can)} && document.querySelector('.b[data-id="am"]').matches(".add")`);
    const said = (...words: string[]) => surface.saved((now) => { assert.deepEqual([...now.values()].flatMap((one) => one.words[""] ?? []), words); });
    const rest = kind === "column" ? ["Evening", "Pack the bag", "Night", "Take the lamp"] : [];
    await may(true);
    await surface.putCaret("water");
    await surface.press("Enter");
    await surface.type("Call Mum");
    await said("Top", "Morning", "Water the plants", "Call Mum", ...rest);
    await may(false);
    for (let left = "Call Mum ".length; left > 0; left--) await surface.press("Backspace");
    await said("Top", "Morning", "Water the plants", ...rest);
    await may(true);
    await surface.typeEach("!");
    await said("Top", "Morning", "Water the plants!", ...rest);
    await may(false);
    await surface.press("Backspace");
    await said("Top", "Morning", "Water the plants", ...rest);
    await may(true);
    await browser.evaluate(`${button}.click()`);
    await said("Top", ...rest);
    await undoingOn(browser).undo();
    await said("Top", "Morning", "Water the plants", ...rest);
    await may(true);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** What a person reads of the lines, one after the other. */
const LINES = `document.querySelector(".sheet").innerText.split(/\\n+/).map((one) => one.trim()).filter((one) => one !== "" && one !== "•")`;
const TITLED = [
  insert("top", plain, { "": "Top" }), insert("day", bare("columns"), {}), insert("am", group("stack"), { "": "Morning" }, "day"), insert("water", plain, { "": "Water the plants" }, "am"),
  insert("pm", group("stack"), { "": "Evening" }, "day"), insert("bag", plain, { "": "Pack the bag" }, "pm"), insert("end", plain, { "": "End" }),
];
/** The same where the other column has no title: with its only line it goes, and the titled one is left alone. */
const BESIDE = TITLED.map((one) => (one.block.ref === "am" ? { ...one, words: { "": "" } } : one));
/** Presses the button that removes that line. */
const removesOther = ({ browser }: Pick<Awaited<ReturnType<typeof openSurface>>, "browser">) =>
  browser.evaluate(`[...document.querySelectorAll("button")].find((one) => one.ariaLabel === "Remove: Water the plants").click()`);
for (const size of [WIDE, NARROW]) void it(`a titled column that is left alone when the other is removed shows what comes in it, as after a reload, and is a column to type in again when the other is back, at ${String(size.width)}`, { skip }, async () => {
  const surface = await openSurface(BESIDE, size);
  try {
    const { browser, exo } = surface;
    const reads = (...lines: string[]) => browser.wait(`((now) => ${JSON.stringify(lines)}.every((one, at) => now[now.length - ${String(lines.length)} + at] === one))(${LINES})`);
    await surface.putCaret("bag");
    await removesOther(surface);
    await reads("Top", "Evening", "Pack the bag", "End");
    assert.ok((await exo.act({ do: "text", ref: "bag", old: "the bag", new: "the big bag" })).ok);
    assert.ok((await exo.act(insert("lamp", plain, { "": "Take the lamp" }, "pm"))).ok);
    await reads("Top", "Evening", "Pack the big bag", "Take the lamp", "End");
    const live = await browser.evaluate<readonly string[]>(LINES);
    await browser.reload();
    await reads(...live.slice(-5));
    await surface.putCaret("end");
    assert.ok((await exo.act(insert("new", group("stack"), { "": "Noon" }, null, "pm"), insert("walk", plain, { "": "Walk" }, "new"))).ok);
    await reads("Top", "Noon", "Walk", "Evening", "Pack the big bag", "Take the lamp", "End");
    // Both are blocks of their own here, and become columns.
    assert.ok((await exo.act(insert("set", bare("columns"), {}, null, "end"), { do: "move", ref: "new", parent: "set", before: null }, { do: "move", ref: "pm", parent: "set", before: null })).ok);
    await browser.wait(`document.querySelectorAll(".cols > .col > .b[data-type=title]").length === 2`);
    await reads("Top", "Noon", "Walk", "Evening", "Pack the big bag", "Take the lamp", "End");
    for (const ref of ["bag", "pm"]) {
      await surface.putCaret(ref);
      await surface.typeEach("!");
      await surface.saved((now) => { assert.ok(now.get(ref)?.words[""]?.endsWith("!")); });
    }
    await reads("Noon", "Walk", "Evening!", "Pack the big bag!", "Take the lamp", "End");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("what a person types in a line of a titled column while another removes the column beside it is saved and shown, and so is what comes after", { skip }, async () => {
  const surface = await openSurface(BESIDE, WIDE);
  try {
    const { browser } = surface;
    const bob = await surface.another("Bob");
    await surface.putCaret("bag");
    const late = await hold(surface);
    await surface.typeEach(" and go");
    await removesOther(bob);
    await bob.browser.wait(`document.querySelector(".cols") === null`);
    await late.release();
    await surface.saved((now) => { assert.equal(now.get("bag")?.words[""], "Pack the bag and go"); });
    assert.ok((await surface.exo.act({ do: "text", ref: "bag", old: "the bag", new: "the big bag" }, insert("lamp", plain, { "": "Take the lamp" }, "pm"))).ok);
    for (const one of [browser, bob.browser]) await one.wait(`JSON.stringify(${LINES}.slice(-5)) === ${JSON.stringify(JSON.stringify(["Top", "Evening", "Pack the big bag and go", "Take the lamp", "End"]))}`);
    await surface.putCaret("pm");
    await surface.typeEach("!");
    await bob.browser.wait(`${LINES}.includes("Evening!")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a titled column whose other column came back by undo takes letters in its title and its lines", { skip }, async () => {
  const surface = await openSurface(BESIDE, WIDE);
  try {
    const { browser } = surface;
    for (const ref of ["bag", "pm"]) await surface.putCaret(ref);
    await removesOther(surface);
    await browser.wait(`document.querySelector(".cols") === null`);
    await surface.putCaret("end");
    await undoingOn(browser).undo();
    await browser.wait(`document.querySelectorAll(".cols > .col").length === 2`);
    for (const ref of ["bag", "pm"]) {
      await surface.putCaret(ref);
      await surface.typeEach("!?");
      await surface.saved((now) => { assert.ok(now.get(ref)?.words[""]?.endsWith("!?")); });
    }
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

const TICKED = [
  insert("day", bare("columns"), {}), insert("am", group("stack"), { "": "AM" }, "day"), insert("tick", input({ holds: "check", value: false }), { "": "Water the plants" }, "am"),
  insert("pm", group("stack"), { "": "" }, "day"), insert("bag", plain, { "": "Pack the bag" }, "pm"),
];
const TITLE = `document.querySelector('.b[data-id="am"] .txt')`;
void it("rule: no line moves under a press: on the tick below a title that was just emptied it ticks, and then the title's line goes", { skip }, async () => {
  const surface = await openSurface(TICKED, WIDE);
  try {
    const { browser } = surface;
    await surface.putCaret("am");
    for (let left = 2; left > 0; left--) await surface.press("Backspace");
    await surface.saved((now) => { assert.equal(now.get("am")?.words[""], ""); });
    assert.equal(await browser.evaluate(`${TITLE} !== null`), true);
    const at = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2 }))(document.querySelector('.b[data-id="tick"] .ck').getBoundingClientRect())`);
    await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount: 1 });
    // As long as a hand holds it, and someone else writes meanwhile.
    assert.ok((await surface.exo.act({ do: "text", ref: "bag", old: "the bag", new: "the big bag" })).ok);
    await surface.says("bag", "Pack the big bag");
    await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", clickCount: 1 });
    await surface.saved((now) => { assert.equal(now.get("tick")?.value["value"], true); });
    await browser.wait(`${TITLE} === null`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a column's title that was emptied and came back shows that it is kept and its priority", { skip }, async () => {
  const surface = await openSurface(TICKED, WIDE);
  try {
    const { browser } = surface;
    await surface.putCaret("am");
    for (let left = 2; left > 0; left--) await surface.press("Backspace");
    await surface.saved((now) => { assert.equal(now.get("am")?.words[""], ""); });
    await surface.putCaret("bag");
    await browser.wait(`${TITLE} === null`);
    await surface.typeEach("s");
    await surface.saved((now) => { assert.equal(now.get("bag")?.words[""], "Pack the bags"); });
    await undoingOn(browser).undo();
    await undoingOn(browser).undo();
    await browser.wait(`${TITLE}?.textContent === "AM"`);
    assert.ok((await surface.exo.act({ do: "priority", ref: "am", priority: "high" })).ok);
    assert.ok((await surface.exo.act({ do: "keep", ref: "am", keep: "words" })).ok);
    await browser.wait(`((line) => line?.querySelector(".pri")?.checkVisibility() === true && line.querySelector(".pin")?.checkVisibility() === true)(${TITLE}?.closest(".b"))`);
    await surface.putCaret("am");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Enter in a column's title makes the first line of the column, also of one that holds none", { skip }, async () => {
  const surface = await openSurface(TITLED, WIDE);
  try {
    assert.ok((await surface.exo.act({ do: "remove", ref: "water" })).ok);
    await surface.browser.wait(`document.querySelector('.b[data-id="water"]') === null`);
    for (const words of ["Water", "First"]) {
      await surface.putCaret("am");
      await surface.press("Enter");
      await surface.typeEach(words);
      await surface.saved((now) => { assert.equal([...now.values()].find(({ parent }) => parent === "am")?.words[""], words); });
    }
    assert.deepEqual((await surface.exo.read()).blocks.filter(({ parent }) => parent === "am").map(({ words }) => words[""]), ["First", "Water"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const [how, hers, clicks] of [["by her undo, the cursor put there", true, false], ["by her undo, with a click at once", true, true], ["by another person who types in it, with a click", false, true]] as const) void it(`a column's title that was emptied and is brought back ${how} takes letters, and they are saved and seen by both`, { skip }, async () => {
  const surface = await openSurface(TICKED, WIDE);
  try {
    const { browser } = surface;
    const bob = await surface.another("Bob");
    // His line stays while his cursor is in it.
    if (!hers) await bob.putCaret("am");
    await surface.putCaret("am");
    for (let left = 2; left > 0; left--) await surface.press("Backspace");
    await surface.saved((now) => { assert.equal(now.get("am")?.words[""], ""); });
    await surface.putCaret("bag");
    await browser.wait(`${TITLE} === null`);
    if (hers) await undoingOn(browser).undo();
    else await bob.typeEach("AM");
    await browser.wait(`${TITLE}?.textContent === "AM"`);
    if (clicks) await surface.click(TITLE);
    else await surface.putCaret("am");
    await surface.typeEach("!?");
    await surface.saved((now) => { assert.equal(Array.from(now.get("am")?.words[""] ?? "").toSorted().join(""), "!?AM"); });
    for (const one of [browser, bob.browser]) await one.wait(`[...(${TITLE}?.textContent ?? "")].toSorted().join("") === "!?AM"`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("the cursor in a column's title stays at its letter when another person removes the column beside it", { skip }, async () => {
  const surface = await openSurface(BESIDE, WIDE);
  try {
    const { browser } = surface;
    const bob = await surface.another("Bob");
    await surface.putCaret("pm", 4);
    await removesOther(bob);
    await browser.wait(`document.querySelector(".cols") === null`);
    await browser.wait(`document.activeElement.matches(".txt")`);
    assert.equal(await surface.caret(), "pm: Even|ing");
    await surface.typeEach("!?");
    await surface.saved((now) => { assert.equal(now.get("pm")?.words[""], "Even!?ing"); });
    await surface.putCaret("pm", 2);
    await undoingOn(bob.browser).undo();
    await browser.wait(`document.querySelectorAll(".cols > .col").length === 2`);
    await browser.wait(`document.activeElement.matches(".txt")`);
    assert.equal(await surface.caret(), "pm: Ev|en!?ing");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a titled column has no button that removes it while that would leave one other titled column alone; it has one beside an untitled column, and beside two others", { skip }, async () => {
  const surface = await openSurface(TITLED, WIDE);
  try {
    const { browser, exo } = surface;
    const offers = (...names: string[]) => browser.wait(`JSON.stringify([...document.querySelectorAll(".rm")].filter((one) => /Morning|Evening|Night|Water/.test(one.ariaLabel) && one.checkVisibility({ visibilityProperty: true })).map((one) => one.ariaLabel.slice(8))) === ${JSON.stringify(JSON.stringify(names))}`);
    const line = "Water the plants";
    await offers(line);
    assert.ok((await exo.act(insert("late", group("stack"), { "": "Night" }, "day"), insert("lamp", plain, { "": "Take the lamp" }, "late"))).ok);
    await offers("Morning", line, "Evening", "Night");
    assert.ok((await exo.act({ do: "remove", ref: "late" })).ok);
    await offers(line);
    await surface.putCaret("pm");
    for (let left = "Evening".length; left > 0; left--) await surface.press("Backspace");
    await surface.saved((now) => { assert.equal(now.get("pm")?.words[""], ""); });
    await surface.putCaret("bag");
    await offers("Morning", line);
    await undoingOn(browser).undo();
    await offers(line);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

const rows = (name: string, count: number) => Array.from({ length: count }, (_, n) => insert(`${name}${String(n)}`, plain, { "": `Line ${name} ${String(n)}` }));
const LONG = [...rows("above", 40), ...TITLED, ...rows("below", 50)];
type OnPage = Awaited<ReturnType<typeof openSurface>>;
const SCROLLED = `((one) => { while (one !== null && !["auto", "scroll"].includes(getComputedStyle(one).overflowY)) one = one.parentElement; return one ?? document.documentElement; })(document.querySelector(".sheet"))`;
const topOf = ({ browser, part }: OnPage, ref: string) => browser.evaluate<number>(`Math.round(${part(ref, ".txt")}.getBoundingClientRect().top)`);
/** Scrolls until that line is the first one in sight, and gives where it stands. */
const atTop = async (surface: OnPage, ref: string) => {
  await surface.browser.evaluate(`((one) => { one.scrollTop += ${surface.part(ref, ".txt")}.closest(".b").getBoundingClientRect().top - one.getBoundingClientRect().top - 2; })(${SCROLLED})`);
  return topOf(surface, ref);
};
for (const isIn of [false, true]) void it(`the title at the top of the screen, ${isIn ? "with the cursor in it" : "of one who only reads"}, stays where it is when the column above it is removed, at 390`, { skip }, async () => {
  const surface = await openSurface(LONG, NARROW);
  try {
    await atTop(surface, "pm");
    if (isIn) await surface.putCaret("pm", 2);
    const stood = await atTop(surface, "pm");
    assert.ok((await surface.exo.act({ do: "remove", ref: "am" })).ok);
    await surface.browser.wait(`document.querySelector(".cols") === null`);
    await surface.upToDate();
    assert.equal(await topOf(surface, "pm"), stood);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const hers of [true, false]) void it(`the line with the cursor stays where it is when the emptied title above it loses its line, emptied by ${hers ? "herself, who then goes into that line" : "another"}`, { skip }, async () => {
  const surface = await openSurface(LONG, NARROW);
  try {
    const title = surface.part("am", ".txt");
    await atTop(surface, "am");
    // Not every browser holds the lines by itself.
    await surface.browser.evaluate(`document.head.append(Object.assign(document.createElement("style"), { textContent: "* { overflow-anchor: none !important; }" }))`);
    if (hers) {
      await surface.putCaret("am");
      for (let left = "Morning".length; left > 0; left--) await surface.press("Backspace");
      await surface.saved((now) => { assert.equal(now.get("am")?.words[""], ""); });
    } else await surface.putCaret("water");
    // Where the click below finds it.
    await surface.browser.evaluate(`${surface.part("water", ".txt")}.scrollIntoView({ block: "center" })`);
    const stood = await topOf(surface, "water");
    if (hers) await surface.click(surface.part("water", ".txt"));
    else {
      const bob = await surface.another("Bob");
      await bob.putCaret("am");
      for (let left = "Morning".length; left > 0; left--) await bob.press("Backspace");
    }
    await surface.browser.wait(`${title} === null`);
    await surface.upToDate();
    assert.equal(await topOf(surface, "water"), stood);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a column's title of spaces alone is none: its line goes once the cursor is out of it, as an empty one's", { skip }, async () => {
  const surface = await openSurface(TITLED, WIDE);
  try {
    const title = surface.part("am", ".txt");
    await surface.putCaret("am");
    for (let left = "Morning".length; left > 0; left--) await surface.press("Backspace");
    await surface.typeEach("  ");
    await surface.saved((now) => { assert.equal(now.get("am")?.words[""]?.length, 2); });
    assert.equal(await surface.browser.evaluate(`${title} !== null`), true);
    await surface.putCaret("bag");
    await surface.browser.wait(`${title} === null`);
    await surface.browser.reload();
    await surface.upToDate();
    assert.equal(await surface.browser.evaluate(`${title} === null`), true);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
