// What one edit of Exo's costs the page, counted and never timed: the nodes it puts in and takes out, its marks included. The real
// page (editor/live-page.ts) in a real browser; the document is a stand-in that tells the page the blocks. A node that is taken
// out and put in again where it stood has the browser work out the looks of the whole page anew.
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
  // The letters that are played come and go by the clock.
  await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
});
after(async () => { if (skip === false) await browser.close(); });

/** How many nodes were put in or taken out in each block; "": beside them. */
type Moved = Readonly<Record<string, number>>;

/** A page of so many blocks of every simple kind, some kept and some with a priority. */
async function pageOf(count: number): Promise<void> {
  const by = { kind: "exo", session: "s" };
  const kinds = [{ as: "plain" }, { as: "heading", level: 2 }, { as: "bullet" }, { as: "plain" }, { as: "small" }];
  const blocks = Array.from({ length: count }, (_, n) => ({
    ref: `b${String(n)}`, type: "text", value: kinds[n % kinds.length], text: true, words: { "": "Saturday" }, slots: [""], parent: null,
    priority: n % 7 === 3 ? "high" : null, keep: n % 6 === 4 ? { what: "words", by } : null, author: by, changedBy: by, at: 1, changedBefore: null, moves: [], typed: 1, other: 1,
  }));
  await browser.open("about:blank");
  await browser.evaluate(`document.head.append(Object.assign(document.createElement("script"), { textContent: ${JSON.stringify(script)} }));
  {
    window.box = document.body.appendChild(document.createElement("div"));
    window.now = ${JSON.stringify({ revision: 1, order: blocks.map(({ ref }) => ref), gone: [], blocks })};
    window.marks = new live.ExoMarks(async () => undefined);
    window.page = live.openLivePage({ box, marks, comments: new live.CommentPlaces(), diagram() {}, pressed() {}, wanted() {}, changed() {}, behind() {}, act() {}, read() {}, notDone() {}, typedEarly() {}, movedIn(ref, use) { use(); }, newRef: () => crypto.randomUUID(), ask: async () => now, me: () => "p" });
    window.follow = () => { page.follow({ revision: now.revision, other: now.revision, recent: [], since: 0, problem: null, mayEdit: true, suggestions: [] }); };
    page.allow(true);
    marks.allow(true);
    follow();
    // With what the page puts off until what is going on is over.
    window.movedBy = async (does) => {
      await new Promise((done) => { setTimeout(done, 50); });
      const moved = {};
      const seen = new MutationObserver((all) => {
        for (const { target, addedNodes, removedNodes } of all) {
          const ref = (target instanceof Element ? target : target.parentElement)?.closest(".b")?.dataset.id ?? "";
          moved[ref] = (moved[ref] ?? 0) + addedNodes.length + removedNodes.length;
        }
      });
      seen.observe(box, { subtree: true, childList: true });
      does();
      await new Promise((done) => { setTimeout(done, 50); });
      seen.disconnect();
      return moved;
    };
  }`);
  await browser.wait(`box.querySelectorAll(".b").length === ${String(count)}`);
}
const movedBy = (does: string) => browser.evaluate<Moved>(`movedBy(() => { ${does} })`);
/** Exo writes other words in a line, and the document tells of its round after them. */
async function exoWrites(ref: string, words: string): Promise<{ readonly edit: Moved; readonly marks: Moved }> {
  const edit = await movedBy(`now.revision++; now.blocks = now.blocks.map((one) => one.ref === "${ref}" ? { ...one, words: { "": "${words}" }, at: now.revision, typed: now.revision, other: now.revision } : one); follow();`);
  assert.equal(await browser.evaluate(`box.querySelector('.b[data-id="${ref}"] .txt').textContent`), words);
  const value = { as: "plain" };
  const side = (said: string) => ({ type: "text", value, words: { "": said }, parent: null });
  const marks = await movedBy(`marks.tell(${JSON.stringify({ rounds: [1], blocks: [{ ref, before: side("Saturday"), after: side(words), moved: false, place: null }] })});`);
  assert.match(await browser.evaluate<string>(`box.querySelector('.b[data-id="${ref}"] .exo-did').textContent`), /Exo changed this/, "marked");
  return { edit, marks };
}

void it("shared-page#acceptance-large-page: an edit of Exo's, and its marks, put in and take out nodes in the line it changed and nowhere else, as many among 200 blocks as among 20", { skip }, async () => {
  const seen = [];
  for (const count of [20, 200]) {
    await pageOf(count);
    assert.deepEqual(await movedBy(`{ const pin = box.querySelector('.b[data-id="b4"] .pin'); pin.parentNode.insertBefore(pin, pin.nextSibling); }`), { b4: 2 }, "the count sees a node that is put where it stood");
    seen.push(await exoWrites("b5", "Sunday"));
  }
  const [few, many] = seen;
  assert.deepEqual([few, many].map((all) => all && [Object.keys(all.edit).filter((ref) => ref !== "b5"), Object.keys(all.marks)]), [[[], ["b5"]], [[], ["b5"]]], "blocks in which nodes came or went but the changed one, for the words and for the marks, among 20 and among 200");
  assert.deepEqual(many, few, "as many among 200 as among 20");
});
