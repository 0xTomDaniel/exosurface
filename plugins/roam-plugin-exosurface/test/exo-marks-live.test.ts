// The marks of Exo's latest round on the open surface: the real page (editor/live-page.ts) in a real browser. The document is
// a stand-in here: it tells the page the blocks, and the round in the form of the document's own `round`.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";
import type { BlockBody, Ref } from "../editor/blocks.ts";
import type { RoundBlock, State } from "../editor/exo-marks.ts";
import type { Round, TakeBack } from "../editor/exo-marks-drawing.ts";
import { plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let browser: Browser;
let script: string;
before(async () => {
  if (skip !== false) return;
  const { outputFiles } = await build({
    stdin: { contents: `import "./page.css"; import "./exo-marks.css"; export { openLivePage } from "./live-page.ts"; export { CommentPlaces } from "./comment-places.ts"; export { ExoMarks } from "./exo-marks-drawing.ts";`, resolveDir: fileURLToPath(new URL("../editor/", import.meta.url)) },
    bundle: true, write: false, outdir: "out", format: "iife", globalName: "live", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const [code, css] = [".js", ".css"].map((end) => outputFiles.find(({ path }) => path.endsWith(end))?.text ?? "");
  script = `document.head.append(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(css)} }), Object.assign(document.createElement("script"), { textContent: ${JSON.stringify(code)} }));`;
  browser = await Browser.start();
});
after(async () => { if (skip === false) await browser.close(); });

const by = { kind: "exo", session: "s" };
const state = ({ type, value }: BlockBody, words: string, parent: Ref | null = null): State => ({ type, value, words: { "": words }, parent });
const line = (words: string, parent: Ref | null = null) => state(plain, words, parent);
const heading = (words: string) => state({ type: "text", text: true, value: { as: "heading", level: 2 } }, words);
type Surface = Readonly<Record<Ref, State>>;

let revision: number;
beforeEach(async () => {
  if (skip !== false) return;
  revision = 0;
  await browser.open("about:blank");
  await browser.evaluate(`${script} document.body.className = "exo-editor"; window.box = document.body.appendChild(Object.assign(document.createElement("div"), { className: "sheet" })); window.acts = []; window.decide = [];
    window.marks = new live.ExoMarks((act) => { acts.push(act); return new Promise((done) => { decide.push(done); }); });
    window.page = live.openLivePage({ box, marks, comments: new live.CommentPlaces(), diagram() {}, pressed() {}, wanted() {}, changed() {}, behind() {}, act() {}, read() {}, notDone() {}, typedEarly() {}, movedIn(ref, use) { use(); }, newRef: () => crypto.randomUUID(), ask: async () => now });`);
});
/** The document says that these blocks stand now, and what Exo did last. */
async function told(surface: Surface, round: Round | null, { mayEdit = true, keeps = [] }: { readonly mayEdit?: boolean; readonly keeps?: readonly Ref[] } = {}) {
  revision++;
  const blocks = Object.entries(surface).map(([ref, { type, value, words, parent }]) =>
    ({ ref, type, value, words, parent, slots: Object.keys(words), priority: null, keep: keeps.includes(ref) ? { what: "words", by } : null, author: by, changedBy: by, at: revision, changedBefore: null, moves: [], typed: revision, other: revision }));
  const refs = Object.keys(surface);
  await browser.evaluate(`window.now = ${JSON.stringify({ revision, order: refs, gone: [], blocks })}; marks.allow(${String(mayEdit)}); marks.tell(${JSON.stringify(round)});
    page.follow(${JSON.stringify({ revision, other: revision, recent: [], since: 0, problem: null, mayEdit, suggestions: [] })});`);
  await browser.wait(`${SHOWN}.filter((one) => one.startsWith("[") && !one.startsWith("[-")).map((one) => one.slice(1, one.indexOf("]"))).join() === ${JSON.stringify(refs.filter((ref) => surface[ref]?.type !== "group" || surface[ref].value["as"] === "card").join())}`);
}
/** Each line as a person sees it: "[ref] words", with "*" where it has the edge of a mark, what is said under it and its buttons; and what stands between the lines. */
const SHOWN = `(() => {
  const seen = (one) => one.checkVisibility({ visibilityProperty: true });
  const saying = (one) => [...one.childNodes].flatMap((part) => part.nodeName === "BUTTON" ? (seen(part) ? ["<" + (part.ariaLabel ?? part.textContent) + ">"] : []) : [part.textContent]).join(" ").trim();
  return [...document.querySelectorAll(".sheet .b, .sheet .went, .sheet .batch")].map((one) => {
    if (!one.matches(".b")) return "- " + saying(one);
    const did = one.querySelector(".exo-did"), remove = one.querySelector(".rm");
    return "[" + one.dataset.id + "]" + (one.matches(".add") ? "*" : "") + " " + one.querySelector(".txt").textContent + (seen(remove) ? " <" + remove.ariaLabel + ">" : "") + (seen(did) ? " / " + saying(did) : "");
  });
})()`;
const shown = () => browser.evaluate<readonly string[]>(SHOWN);
const press = (name: string) => browser.evaluate(`[...document.querySelectorAll("button")].find((one) => (one.ariaLabel ?? one.textContent) === ${JSON.stringify(name)}).click()`);
const acts = () => browser.evaluate<readonly TakeBack[]>("acts");
const decided = () => browser.evaluate(`(async () => { for (const done of decide.splice(0)) done(); await new Promise((done) => setTimeout(done)); })()`);

const did = (ref: Ref, before: State | null, after: State | null, more: Partial<RoundBlock> = {}): RoundBlock => ({ ref, before, after, moved: false, place: null, ...more });
const NOW: Surface = { day: heading("Day 1"), museum: line("Museum at 10"), tram: line("Tram 28"), fado: line("Fado"), hotel: line("Hotel") };
const THEN = line("Museum at 9");
const FOUR: Round = {
  rounds: [4, 7],
  blocks: [did("museum", THEN, line("Museum at 10")), did("tram", null, line("Tram 28")), did("fado", line("Fado"), line("Fado"), { moved: true }), did("taxi", line("Taxi"), null, { place: { parent: null, before: "hotel" } })],
};

void it("shared-page#acceptance-added, -changed, -moved, -removed, -marks-clear: what Exo added, changed, moved and removed is marked where it is, under one summary, and its next round's marks take their place", { skip }, async () => {
  await told(NOW, null);
  assert.deepEqual(await shown(), ["[day] Day 1", "[museum] Museum at 10", "[tram] Tram 28", "[fado] Fado", "[hotel] Hotel"]);
  await told(NOW, FOUR);
  assert.deepEqual(await shown(), [
    "[day] Day 1",
    "- Exo added 1, changed 1, moved 1 and removed 1 blocks <Take all back>",
    "[museum]* Museum at 10 / Exo changed this Was: Museum at 9 <Change back: Museum at 10>",
    "[tram]* Tram 28 <Remove: Tram 28>",
    "[fado]* Fado / Exo moved this <Move back: Fado>",
    "- Exo removed Taxi <Put back: Taxi>",
    "[hotel] Hotel",
  ]);
  const next = { ...NOW, hotel: line("Hotel Lisboa") };
  await told(next, { rounds: [9], blocks: [did("hotel", line("Hotel"), next.hotel)] });
  assert.deepEqual(await shown(), ["[day] Day 1", "[museum] Museum at 10", "[tram] Tram 28", "[fado] Fado", "[hotel]* Hotel Lisboa / Exo changed this Was: Hotel <Change back: Hotel Lisboa>"]);
});

void it("shared-page#acceptance-change-back, -put-back: each button is one act for its block, a second press none, and it can be pressed again once that is decided", { skip }, async () => {
  await told(NOW, FOUR);
  for (const name of ["Remove: Tram 28", "Change back: Museum at 10", "Move back: Fado", "Put back: Taxi", "Take all back"]) {
    await press(name);
    await press(name);
  }
  const all: readonly TakeBack[] = [
    { do: "remove", ref: "tram" },
    { do: "undo", rounds: [4, 7], refs: ["museum"] },
    { do: "undo", rounds: [4, 7], refs: ["fado"] },
    { do: "putBack", ref: "taxi" },
    { do: "undo", rounds: [4, 7], refs: ["museum", "tram", "fado", "taxi"] },
  ];
  assert.deepEqual(await acts(), all);
  // As after a refusal: nothing changed, and the person may try again.
  await decided();
  await press("Remove: Tram 28");
  assert.deepEqual(await acts(), [...all, all[0]]);
  // It went back, and the document has not told the round anew: it is not offered a second time.
  await told({ ...NOW, museum: THEN }, FOUR);
  assert.equal((await shown()).find((one) => one.startsWith("[museum]")), "[museum] Museum at 9 / Exo changed this Was: Museum at 9");
  await told({ ...NOW, museum: THEN }, { ...FOUR, blocks: FOUR.blocks.slice(1) });
  assert.equal((await shown()).find((one) => one.startsWith("[museum]")), "[museum] Museum at 9");
  await told(NOW, FOUR);
  // What someone keeps does not go with the rest.
  await told(NOW, FOUR, { keeps: ["tram"] });
  assert.equal((await shown()).find((one) => one.startsWith("[tram]")), "[tram]* Tram 28", "a kept block cannot be removed");
  await decided();
  await press("Take all back");
  assert.deepEqual((await acts()).at(-1), { do: "undo", rounds: [4, 7], refs: ["museum", "fado", "taxi"] });
  await told(NOW, FOUR);
  assert.equal((await shown()).find((one) => one.startsWith("[tram]")), "[tram]* Tram 28 <Remove: Tram 28>", "no longer kept");
  // Nor does a card in which someone keeps a line.
  const card = { trip: state({ type: "group", text: true, value: { as: "card" } }, "Trip"), bags: line("Bags", "trip"), door: line("Door", "trip") };
  const made: Round = { rounds: [9], blocks: Object.entries(card).map(([ref, one]) => did(ref, null, one)) };
  await told(card, made);
  assert.ok((await shown()).some((one) => one.includes("<Remove: Trip>")));
  await told(card, made, { keeps: ["bags"] });
  assert.deepEqual((await shown()).filter((one) => one.includes("<Remove: ")).map((one) => one.slice(0, 6)), ["[door]"]);
});

void it("a moved heading is one mark for its section, taken back with it", { skip }, async () => {
  await told(NOW, { rounds: [4], blocks: ["day", "museum", "tram"].map((ref) => did(ref, NOW[ref] ?? null, NOW[ref] ?? null, { moved: true })) });
  assert.deepEqual((await shown()).slice(0, 4), ["[day]* Day 1 / Exo moved this section <Move back: Day 1>", "[museum]* Museum at 10", "[tram]* Tram 28", "[fado] Fado"]);
  await press("Move back: Day 1");
  assert.deepEqual(await acts(), [{ do: "undo", rounds: [4], refs: ["day", "museum", "tram"] }]);
});

void it("a line someone changed since is theirs, and a person who may not edit sees the marks and no button", { skip }, async () => {
  const now = { ...NOW, museum: line("Museum at noon"), taxi: line("Taxi") };
  await told(now, FOUR);
  assert.deepEqual(await shown(), ["[day] Day 1", "[museum] Museum at noon", "- Exo added 1 and moved 1 blocks <Take all back>", "[tram]* Tram 28 <Remove: Tram 28>", "[fado]* Fado / Exo moved this <Move back: Fado>", "[hotel] Hotel", "[taxi] Taxi"]);
  await told(NOW, FOUR, { mayEdit: false });
  assert.deepEqual((await shown()).filter((one) => one.includes("<")), []);
  assert.equal((await shown()).filter((one) => one.includes("Exo")).length, 4);
});

void it("rule: the summary keeps its height when someone's change makes its words fewer, and no gap when the page is wider since", { skip }, async () => {
  const width = async (px: number) => { await browser.evaluate(`(async () => { box.style.width = "${String(px)}px"; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); })()`); };
  const height = () => browser.evaluate<number>(`document.querySelector(".batch").getBoundingClientRect().height`);
  await width(280);
  await told(NOW, FOUR);
  const before = await height();
  const edited = { ...NOW, museum: line("Museum at noon") };
  await told(edited, FOUR);
  assert.equal((await shown())[1], "- Exo added 1, moved 1 and removed 1 blocks <Take all back>");
  assert.equal(await height(), before);
  const past = () => browser.evaluate<number>(`document.querySelector('[data-id="museum"] .exo-did').getBoundingClientRect().height`);
  await width(900);
  const row = await past();
  const wide = await height();
  assert.ok(wide < before, `${String(wide)} of ${String(before)}`);
  // There the words have room, and its button would take a row of its own.
  await width(400);
  assert.equal(await past(), row, "the words alone take one row");
  await width(900);
  await told(edited, null);
  await told(edited, FOUR);
  assert.equal((await shown()).find((one) => one.startsWith("- Exo added")), "- Exo added 1, moved 1 and removed 1 blocks <Take all back>");
  assert.equal(await height(), wide, "as one drawn at that width");
});

void it("the button in focus keeps it while others change the surface", { skip }, async () => {
  await told(NOW, FOUR);
  await browser.evaluate(`[...document.querySelectorAll("button")].find((one) => one.ariaLabel === "Put back: Taxi").focus()`);
  await told({ ...NOW, day: heading("Day one") }, FOUR);
  assert.equal(await browser.evaluate("document.activeElement.ariaLabel"), "Put back: Taxi");
});

void it("shared-page#change-why: Exo's reason stands beside a changed and a moved line and with a removed one, as plain text, and on a phone nothing gets wider or moves aside", { skip }, async () => {
  const why = "Doors open at ten <b>on Sundays</b>, " + "x".repeat(60);
  const reasoned: Round = { rounds: [4], blocks: FOUR.blocks.map((block) => ({ ...block, ...(block.moved ? { whyMoved: "Nearer to dinner" } : { why }) })) };
  await told(NOW, reasoned);
  assert.deepEqual(await shown(), [
    "[day] Day 1",
    "- Exo added 1, changed 1, moved 1 and removed 1 blocks <Take all back>",
    `[museum]* Museum at 10 / Exo changed this ${why} Was: Museum at 9 <Change back: Museum at 10>`,
    "[tram]* Tram 28 <Remove: Tram 28>",
    "[fado]* Fado / Exo moved this Nearer to dinner <Move back: Fado>",
    `- Exo removed Taxi · ${why} <Put back: Taxi>`,
    "[hotel] Hotel",
  ]);
  // Exo changed a line and then moved it. The mark speaks of the change, and once a person typed in it of the move alone.
  const both: Round = { rounds: [5], blocks: [did("museum", THEN, line("Museum at 10"), { moved: true, why: "Doors open at ten", whyMoved: "Nearer to the tram" })] };
  await told(NOW, both);
  assert.equal((await shown())[1], "[museum]* Museum at 10 / Exo changed and moved this Doors open at ten Was: Museum at 9 <Change back: Museum at 10>");
  await told({ ...NOW, museum: line("Museum at noon") }, both);
  assert.equal((await shown())[1], "[museum]* Museum at noon / Exo moved this Nearer to the tram <Move back: Museum at noon>");
  await told(NOW, { rounds: [6], blocks: [did("taxi", line("Taxi"), null, { place: { parent: null, before: "hotel" } })] });
  assert.ok((await shown()).includes("- Exo removed Taxi <Put back: Taxi>"), "removed without a reason of its own");
  const sides = () => browser.evaluate<readonly number[]>(`[...document.querySelectorAll(".sheet .b .txt")].flatMap((one) => { const { left, width } = one.getBoundingClientRect(); return [left, width]; })`);
  try {
    for (const width of [390, 1100]) {
      await browser.size({ width, height: 844, phone: width === 390 });
      await told(NOW, FOUR);
      const without = await sides();
      await told(NOW, reasoned);
      assert.deepEqual(await sides(), without);
      assert.ok((await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, `nothing wider than ${String(width)}`);
    }
  } finally {
    await browser.size({ width: 1100, height: 900, phone: false });
  }
});
