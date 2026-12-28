// A page whose question for what changed fails: the real page (editor/live-page.ts) in a real browser, with the answers a test gives.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let browser: Browser;
let script: string;
before(async () => {
  if (skip !== false) return;
  const { outputFiles } = await build({
    stdin: { contents: `export { openLivePage } from "./live-page.ts"; export { CommentPlaces } from "./comment-places.ts"; export { ExoMarks } from "./exo-marks-drawing.ts";`, resolveDir: fileURLToPath(new URL("../editor/", import.meta.url)) },
    bundle: true, write: false, format: "iife", globalName: "live", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
  });
  script = outputFiles[0]?.text ?? "";
  browser = await Browser.start();
});
after(async () => { if (skip === false) await browser.close(); });

/** Opens a page that is told of revision 1 and never of anything else. `answers`: what its questions get, one by one, the last one for all later ones. */
const opened = async (answers: readonly ("lost" | "refused" | "words")[]) => {
  await browser.open("about:blank");
  await browser.evaluate(`document.head.append(Object.assign(document.createElement("script"), { textContent: ${JSON.stringify(script)} })); window.box = document.body.appendChild(document.createElement("div")); window.asked = []; window.out = 0; window.most = 0; window.late = [];
    const answers = ${JSON.stringify(answers)}, by = { kind: "exo", session: "s" };
    const words = { revision: 1, order: ["b1"], gone: [], blocks: [{ ref: "b1", type: "text", value: { as: "plain" }, slots: [""], parent: null, priority: null, keep: null, author: by, changedBy: by, at: 1, changedBefore: null, moves: [], typed: 1, other: 1, words: { "": "pack bags" } }] };
    window.page = live.openLivePage({ box, comments: new live.CommentPlaces(), marks: new live.ExoMarks(async () => undefined), diagram() {}, pressed() {}, wanted() {}, behind: (is) => { late.push(is); }, act() {}, read() {}, notDone() {}, typedEarly() {}, movedIn(ref, use) { use(); }, newRef: () => crypto.randomUUID(),
      ask: async () => {
        const now = answers[Math.min(asked.length, answers.length - 1)];
        asked.push(performance.now());
        most = Math.max(most, ++out);
        await new Promise((done) => setTimeout(done, 20));
        out--;
        return now === "words" ? words : now === "refused" ? null : undefined;
      } });
    window.tell = () => { page.follow({ revision: 1, other: 1, recent: [], since: 0, problem: null, mayEdit: false, suggestions: [] }); };
    tell();`);
};
const asked = () => browser.evaluate<readonly number[]>("asked");
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

void it("shows the words after a question that failed, though nothing more is written", { skip }, async () => {
  await opened(["lost", "words"]);
  await browser.wait(`document.querySelector('.b[data-id="b1"] .txt')?.textContent === "pack bags"`);
  assert.equal((await asked()).length, 2);
  assert.deepEqual(await browser.evaluate("late"), [true, false], "it says when it is behind");
});

void it("asks again after growing waits, one question at a time, at once when it is told something, and no more once closed", { skip }, async () => {
  await opened(["lost"]);
  await browser.wait("asked.length === 4");
  const at = await asked();
  const waits = at.slice(1).map((one, n) => one - (at[n] ?? 0));
  assert.ok(waits.every((one, n) => one >= 500 * 2 ** n), JSON.stringify(waits));
  // The next one is four seconds away.
  await browser.evaluate("tell(); tell(); tell();");
  await browser.wait("asked.length >= 5");
  assert.ok((await browser.evaluate<number>("asked[4] - asked[3]")) < 3_000);
  assert.equal(await browser.evaluate("most"), 1);
  await browser.evaluate("page.close()");
  await pause(100);
  const { length } = await asked();
  await pause(9_000);
  assert.equal((await asked()).length, length);
});

void it("asks no more when it is refused, until it is told something", { skip }, async () => {
  await opened(["refused", "words"]);
  await browser.wait("asked.length === 1");
  await pause(2_000);
  assert.equal((await asked()).length, 1);
  await browser.evaluate("tell()");
  await browser.wait(`document.querySelector('.b[data-id="b1"] .txt')?.textContent === "pack bags"`);
});
