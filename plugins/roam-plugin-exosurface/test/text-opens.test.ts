// What a text that opens or closes costs: the blocks the page goes over for it, counted and never timed. The real page
// (editor/live-page.ts) in a real browser; the document is a stand-in that tells the page the blocks. Counted at the browser's
// own properties, those the page must use to show a block's words and to say whether they may be typed in.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";
import { skip } from "./one-server.ts";

let browser: Browser;
let script: string;
before(async () => {
  if (skip !== false) return;
  const { outputFiles } = await build({
    stdin: { contents: `export { openLivePage } from "./live-page.ts"; export { CommentPlaces } from "./comment-places.ts"; export { ExoMarks } from "./exo-marks-drawing.ts";`, resolveDir: fileURLToPath(new URL("../editor/", import.meta.url)) },
    bundle: true, write: false, outdir: "out", format: "iife", globalName: "live", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  script = outputFiles.find(({ path }) => path.endsWith(".js"))?.text ?? "";
  browser = await Browser.start();
});
after(async () => { if (skip === false) await browser.close(); });

/** How often the page went to each block. */
type Visits = Readonly<Record<string, number>>;

/** A page of so many blocks that a person may type on, every tenth a field of words, with no text open. */
async function pageOf(count: number): Promise<void> {
  const by = { kind: "exo", session: "s" };
  const blocks = Array.from({ length: count }, (_, n) => {
    const kind = n % 10 === 0 ? { type: "input", value: { holds: "words" }, words: { "": "Note", value: "window" }, slots: ["", "value"] } : { type: "text", value: { as: "plain" }, words: { "": "Saturday" }, slots: [""] };
    return { ref: `b${String(n)}`, text: true, parent: null, priority: null, keep: null, author: by, changedBy: by, at: 1, changedBefore: null, moves: [], typed: 1, other: 1, ...kind };
  });
  await browser.open("about:blank");
  await browser.evaluate(`document.head.append(Object.assign(document.createElement("script"), { textContent: ${JSON.stringify(script)} }));
  {
    let visits = {};
    for (const [{ prototype }, name] of [[Node, "textContent"], [HTMLElement, "contentEditable"], [HTMLInputElement, "disabled"], [HTMLTextAreaElement, "disabled"]]) {
      const { get, set } = Object.getOwnPropertyDescriptor(prototype, name);
      const visit = (one) => {
        const ref = one instanceof Element ? one.closest(".b")?.dataset.id : undefined;
        if (ref !== undefined) visits[ref] = (visits[ref] ?? 0) + 1;
      };
      Object.defineProperty(prototype, name, { configurable: true, get() { visit(this); return get.call(this); }, set(to) { visit(this); set.call(this, to); } });
    }
    // With what the page puts off until what is going on is over.
    window.visitsOf = async (does) => {
      visits = {};
      does();
      await new Promise((done) => { setTimeout(done); });
      return visits;
    };
    window.box = document.body.appendChild(document.createElement("div"));
    window.now = ${JSON.stringify({ revision: 1, order: blocks.map(({ ref }) => ref), gone: [], blocks })};
    window.page = live.openLivePage({ box, marks: new live.ExoMarks(async () => undefined), comments: new live.CommentPlaces(), diagram() {}, pressed() {}, wanted() {}, changed() {}, behind() {}, act() {}, read() {}, notDone() {}, typedEarly() {}, movedIn(ref, use) { use(); }, newRef: () => crypto.randomUUID(), ask: async () => now, me: () => "p" });
    page.allow(true);
    page.follow({ revision: 1, other: 1, recent: [], since: 0, problem: null, mayEdit: true, suggestions: [] });
  }`);
  await browser.wait(`box.querySelectorAll(".b").length === ${String(count)}`);
}
const visitsOf = (does: string) => browser.evaluate<Visits>(`visitsOf(() => { ${does} })`);
const opens = (ref: string, slot: string, words: string) =>
  visitsOf(`window.text = page.opened("${ref}", "${slot}", { now: () => "${words}", edit() {}, mark: () => ({ lineage: "l", start: ["b", 0], end: ["b", 0] }), rangeOf: () => ({ kind: "lost" }) });`);
const closes = () => visitsOf("text.closed();");
const mayTypeIn = (ref: string) => browser.evaluate<boolean>(`box.querySelector('.b[data-id="${ref}"] .txt').isContentEditable`);
const takesLetters = (ref: string) => browser.evaluate<boolean>(`!box.querySelector('.b[data-id="${ref}"] textarea').disabled`);

void it("shared-page#acceptance-large-page: a text that opens, and one that closes, costs work for its own block and no other, the same among 200 blocks as among 20", { skip }, async () => {
  const seen = [];
  for (const count of [200, 20]) {
    await pageOf(count);
    const line = { opens: await opens("b11", "", "Saturday"), typed: await mayTypeIn("b11"), closes: await closes(), after: await mayTypeIn("b11") };
    const field = { opens: await opens("b10", "value", "window"), typed: await takesLetters("b10"), closes: await closes(), after: await takesLetters("b10") };
    assert.deepEqual([line.typed, line.after, field.typed, field.after], [true, false, true, false], "typed in while its text is open");
    seen.push([line.opens, line.closes, field.opens, field.closes]);
  }
  assert.deepEqual(seen.map((all) => all.map((visits) => Object.keys(visits).length)), [[1, 1, 1, 1], [1, 1, 1, 1]], "blocks gone over as a line opens and closes, then a field, among 200 and among 20");
  assert.deepEqual(seen[0]?.map((visits) => Object.keys(visits)), [["b11"], ["b11"], ["b10"], ["b10"]]);
  assert.deepEqual(seen[0], seen[1], "as often among 200 as among 20");
});

void it("every open line and field follows when the person may type no more, and when they may again; a line whose text is not open stays shut", { skip }, async () => {
  await pageOf(200);
  const [lines, fields, shut] = [["b11", "b77", "b199"], ["b10", "b150", "b190"], ["b12", "b101", "b198"]];
  for (const ref of lines) await opens(ref, "", "Saturday");
  for (const ref of fields) await opens(ref, "value", "window");
  const typedIn = async () => ({
    lines: await Promise.all(lines.map(mayTypeIn)),
    fields: await Promise.all(fields.map((ref) => browser.evaluate<boolean>(`box.querySelector('.b[data-id="${ref}"] textarea').matches(":enabled:read-write")`))),
    shut: await Promise.all(shut.map(mayTypeIn)),
  });
  for (const may of [false, true]) {
    await browser.evaluate(`page.allow(${String(may)});`);
    assert.deepEqual(await typedIn(), { lines: [may, may, may], fields: [may, may, may], shut: [false, false, false] }, `the person may type: ${String(may)}`);
  }
});
