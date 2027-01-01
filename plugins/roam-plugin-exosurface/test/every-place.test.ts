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
  const surface = await openSurface([insert("top", plain, { "": "Top" }), ...held, insert("water", plain, { "": "Water the plants" }, "am"), ...(kind === "column" ? [insert("pm", group("stack"), { "": "Evening" }, "day"), insert("bag", plain, { "": "Pack the bag" }, "pm")] : [])], WIDE);
  try {
    const { browser } = surface;
    assert.ok((await surface.exo.endRound(7)).ok);
    const button = `[...document.querySelectorAll('.b[data-id="am"] .rm')].find((one) => one.ariaLabel === "Remove: Morning" && one.checkVisibility({ visibilityProperty: true }))`;
    const may = (can: boolean) => browser.wait(`(${button} !== undefined) === ${String(can)} && document.querySelector('.b[data-id="am"]').matches(".add")`);
    const said = (...words: string[]) => surface.saved((now) => { assert.deepEqual([...now.values()].flatMap((one) => one.words[""] ?? []), words); });
    const rest = kind === "column" ? ["Evening", "Pack the bag"] : [];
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
