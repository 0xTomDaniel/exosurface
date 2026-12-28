// How fast Exo's words come, and that no line is left half shown: the real page (editor/live-page.ts) in a real browser whose frames
// and clock the test moves. The document is a stand-in: it tells the page the blocks.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";
import { skip } from "./one-server.ts";
import { seenOf } from "./words-seen.ts";

let browser: Browser;
let script: string;
before(async () => {
  if (skip !== false) return;
  const { outputFiles } = await build({
    stdin: { contents: `import "./page.css"; export { openLivePage } from "./live-page.ts"; export { CommentPlaces } from "./comment-places.ts"; export { ExoMarks } from "./exo-marks-drawing.ts";`, resolveDir: fileURLToPath(new URL("../editor/", import.meta.url)) },
    bundle: true, write: false, outdir: "out", format: "iife", globalName: "live", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  const [code, css] = [".js", ".css"].map((end) => outputFiles.find(({ path }) => path.endsWith(end))?.text ?? "");
  script = `document.head.append(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(css)} }), Object.assign(document.createElement("script"), { textContent: ${JSON.stringify(code)} }));`;
  browser = await Browser.start();
});
after(async () => { if (skip === false) await browser.close(); });

let revision: number;
beforeEach(async () => {
  if (skip !== false) return;
  revision = 0;
  await browser.open("about:blank");
  // `pass`: so many milliseconds go by, a frame every `each`.
  await browser.evaluate(`{
    let now = 1000, last = 0;
    const due = new Map();
    performance.now = () => now;
    window.requestAnimationFrame = (does) => { due.set(++last, does); return last; };
    window.cancelAnimationFrame = (id) => { due.delete(id); };
    window.pass = (ms, each) => {
      for (const end = now + ms; now + each <= end + 1e-6;) {
        now += each;
        const all = [...due.values()];
        due.clear();
        for (const does of all) does(now);
      }
    };
    window.hide = (hidden) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event("visibilitychange"));
    };
  }
  ${script} document.body.className = "exo-editor"; window.box = document.body.appendChild(Object.assign(document.createElement("div"), { className: "sheet" }));
  window.page = live.openLivePage({ box, marks: new live.ExoMarks(async () => undefined), comments: window.places = new live.CommentPlaces(), diagram() {}, pressed() {}, wanted() {}, changed() {}, behind() {}, act() {}, read() {}, notDone() {}, typedEarly() {}, movedIn(ref, use) { use(); }, newRef: () => crypto.randomUUID(), ask: async () => now, me: () => "p" });`);
  await told({ first: "Saturday" });
});
/** The document has these lines now, the last change of each by Exo but for those of `person`. */
async function told(lines: Readonly<Record<string, string>>, person: readonly string[] = []) {
  revision++;
  const blocks = Object.entries(lines).map(([ref, words]) => {
    const by = person.includes(ref) ? { kind: "person", person: "p", name: "Bob" } : { kind: "exo", session: "s" };
    return { ref, type: "text", value: { as: "plain" }, words: { "": words }, parent: null, slots: [""], priority: null, keep: null, author: by, changedBy: by, at: revision, changedBefore: null, moves: [], typed: revision, other: revision };
  });
  await browser.evaluate(`window.now = ${JSON.stringify({ revision, order: Object.keys(lines), gone: [], blocks })}; page.follow(${JSON.stringify({ revision, other: revision, recent: [], since: 0, problem: null, mayEdit: false, suggestions: [] })});`);
  for (const [ref, words] of Object.entries(lines)) await browser.wait(`document.querySelector('.b[data-id="${ref}"] .txt')?.textContent === ${JSON.stringify(words)}`);
}
const pass = (ms: number, frames = 60) => browser.evaluate(`pass(${String(ms)}, ${String(1000 / frames)})`);
const seen = (ref: string) => browser.evaluate<string>(seenOf(ref));
const first = "Saturday";
const [tram, castle] = ["The tram climbs the hill. ".repeat(21).trim().slice(0, 540), "The castle opens at ten. ".repeat(20).trim()];

for (const frames of [30, 60, 240])
  void it(`540 letters are all there after 1.5 seconds at ${String(frames)} frames a second, and not long before`, { skip }, async () => {
    await told({ first, tram });
    await pass(1200, frames);
    const { length } = await seen("tram");
    assert.ok(length > 350 && length < tram.length, `${String(length)} letters after 1.2 seconds`);
    await pass(300, frames);
    await pass(1000 / frames, frames);
    assert.equal(await seen("tram"), tram);
  });

for (const frames of [60, 240])
  void it(`a later change by Exo to a line that is still coming does not put off its first words, at ${String(frames)} frames a second`, { skip }, async () => {
    const long = "The tram climbs the hill. ".repeat(70).slice(0, 1800);
    await told({ first, tram: long });
    await pass(1000, frames);
    const { length } = await seen("tram");
    assert.ok(length > 1000 && length < 1400, `${String(length)} letters after a second`);
    await told({ first, tram: `${long}!` });
    assert.equal((await seen("tram")).length, length, "none is taken back or shown at once");
    await pass(500 + 1000 / frames, frames);
    assert.ok((await seen("tram")).startsWith(long), "the first words are all there 1.5 seconds after they came");
    await pass(1500, frames);
    assert.equal(await seen("tram"), `${long}!`);
  });

void it("what comes meanwhile does not put off the words before it, and has its own second and a half", { skip }, async () => {
  await told({ first, tram });
  await pass(1000);
  await told({ first, tram, castle });
  await pass(540);
  assert.equal(await seen("tram"), tram);
  assert.notEqual(await seen("castle"), castle);
  await pass(1000);
  assert.equal(await seen("castle"), castle);
});

void it("a line that is still coming is shown whole when the tab is hidden, and stays so when more comes", { skip }, async () => {
  await told({ first, tram });
  await pass(500);
  await browser.evaluate("hide(true)");
  assert.equal(await seen("tram"), tram);
  await told({ first, tram, castle });
  await browser.evaluate("hide(false)");
  await pass(100);
  assert.deepEqual([await seen("tram"), await seen("castle")], [tram, castle]);
});

void it("a line that is still coming is shown whole when a person changes it", { skip }, async () => {
  await told({ first, tram });
  await pass(500);
  assert.notEqual(await seen("tram"), tram);
  const theirs = `${tram} Last one at nine.`;
  await told({ first, tram: theirs }, ["tram"]);
  await pass(100);
  assert.equal(await seen("tram"), theirs);
});

void it("a line that is still coming is shown whole when the person comes to prefer reduced motion", { skip }, async () => {
  await told({ first, tram });
  await pass(500);
  await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  try {
    await browser.wait(`(${seenOf("tram")}) === ${JSON.stringify(tram)}`);
  } finally {
    await browser.call("Emulation.setEmulatedMedia", { features: [] });
  }
});

for (const [when, comes] of [["were held back until the page knew whose they are", "in its open text"], ["came before its text was open", "with its text"]] as const)
  void it(`the comments on a line are told of its words also when they ${when}`, { skip }, async () => {
    // As the comments do, whose buttons are named by the words of their line.
    await browser.evaluate(`{
      places.subscribe(() => { window.names = Object.fromEntries(places.blocks().map(({ ref, line }) => [ref, line.textContent])); });
      window.words = "";
      window.text = { now: () => words, edit() {}, mark: () => ({ lineage: "l", start: ["b", 0], end: ["b", 0] }), rangeOf: () => ({ kind: "lost" }) };
    }`);
    await told({ first, cake: "" }, ["cake"]);
    if (comes === "in its open text") await browser.evaluate(`{ const { changed } = page.opened("cake", "", text); window.words = "Then cake"; changed(); }`);
    else await browser.evaluate(`{ window.words = "Then cake"; page.opened("cake", "", text); }`);
    await browser.wait(`document.querySelector('.b[data-id="cake"] .txt').textContent === "Then cake"`);
    assert.equal(await browser.evaluate("names.cake"), "Then cake");
  });
