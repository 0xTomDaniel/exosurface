// The rows of several responses above the marks, and one response shown alone: the drawing's own class in a real browser, with
// the blocks and the round handed to it in the document's form.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, it } from "node:test";
import { Browser } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";
import type { Ref } from "../editor/blocks.ts";
import type { RoundBlock, State } from "../editor/exo-marks.ts";
import type { Round, TakeBack } from "../editor/exo-marks-drawing.ts";
import { actSaid, type Response, under } from "../editor/responses.ts";
import type { Message } from "../editor/threads.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let browser: Browser;
let script: string;
before(async () => {
  if (skip !== false) return;
  const { outputFiles } = await build({
    stdin: { contents: `export { ExoMarks } from "./exo-marks-drawing.ts";`, resolveDir: fileURLToPath(new URL("../editor/", import.meta.url)) },
    bundle: true, write: false, format: "iife", globalName: "live",
  });
  script = outputFiles[0]?.text ?? "";
  browser = await Browser.start();
});
after(async () => { if (skip === false) await browser.close(); });
beforeEach(async () => {
  if (skip !== false) return;
  await browser.open("about:blank");
  await browser.evaluate(`document.head.append(Object.assign(document.createElement("script"), { textContent: ${JSON.stringify(script)} }));
    window.acts = []; window.marks = new live.ExoMarks(async (act) => { acts.push(act); }); window.now = [];
    window.draw = () => { document.body.replaceChildren(...marks.beside(now, (ref, slot) => now.find((one) => one.ref === ref)?.words[slot] ?? "").map(({ element }) => element)); };
    marks.drawnBy(draw);`);
});

const line = (words: string): State => ({ type: "text", value: { as: "plain" }, words: { "": words }, parent: null });
const did = (ref: Ref, was: State | null, is: State | null): RoundBlock => ({ ref, before: was, after: is, moved: false, place: is === null ? { parent: null, before: null } : null });
const response = (cause: string, name: string, on: Ref | null, ...blocks: RoundBlock[]): Response => ({ cause, kind: "comment", name, on, gone: on === null, at: 1, rounds: [4], blocks });
const round = (...responses: Response[]): Round => ({ rounds: [4], blocks: responses.flatMap(({ blocks }) => blocks), responses });
/** The blocks stand so, `kept` among them, and the document tells `told`. Gives the rows between the lines, each with its buttons. */
const rows = (blocks: Readonly<Record<Ref, State>>, told: Round, { mayEdit = true, kept = [] }: { readonly mayEdit?: boolean; readonly kept?: readonly Ref[] } = {}) =>
  browser.evaluate<readonly string[]>(`(() => { now = ${JSON.stringify(Object.entries(blocks).map(([ref, one]) => ({ ref, ...one, slots: [""], keep: kept.includes(ref) ? {} : null })))}; marks.allow(${String(mayEdit)}); marks.tell(${JSON.stringify(told)}); return ${ROWS}; })()`);
const ROWS = `[...document.body.children].map((row) => [...row.children].map((part) => part.textContent).join(" | "))`;
const taken = (name: string) => browser.evaluate<TakeBack>(`(() => { [...document.querySelectorAll("button")].find((one) => one.ariaLabel === ${JSON.stringify(name)}).click(); return acts.at(-1); })()`);

const museum = did("museum", line("Museum at 9"), line("Museum at 10"));
const [hers, his] = [response("a", "Ann", "lunch", museum, did("tram", null, line("Tram 28"))), response("b", "Bob", null, did("taxi", line("Taxi"), null))];
const NOW = { museum: line("Museum at 10"), lunch: line("Lunch"), tram: line("Tram 28") };

void it("shared-page#acceptance-two-responses: each response has a row that names its act, also when one is left, and only a person who may edit can take it back", { skip }, async () => {
  assert.deepEqual(await rows(NOW, round(hers, his)), ["Exo changed 2 blocks for Ann's comment on Lunch | Take back", "Exo changed 1 block for Bob's comment on a line that is gone | Take back", "Exo removed Taxi | Put back"]);
  assert.deepEqual(await rows(NOW, round(hers, his), { mayEdit: false }), ["Exo changed 2 blocks for Ann's comment on Lunch", "Exo changed 1 block for Bob's comment on a line that is gone", "Exo removed Taxi"]);
  assert.deepEqual(await rows(NOW, round(his)), ["Exo changed 1 block for Bob's comment on a line that is gone | Take back", "Exo removed Taxi | Put back"]);
});

void it("a response is taken back with what someone changed since, so that it goes whole or is refused, but without what was added and is kept", { skip }, async () => {
  await rows({ ...NOW, museum: line("Museum at noon") }, round(hers, his));
  assert.deepEqual(await taken("Take back: Ann's comment on Lunch"), { do: "undo", rounds: [4], refs: ["museum", "tram"], cause: "a" });
  await rows(NOW, round(hers, his), { kept: ["tram"] });
  assert.deepEqual(await taken("Take back: Ann's comment on Lunch"), { do: "undo", rounds: [4], refs: ["museum"], cause: "a" });
});

void it("shared-page#acceptance-response-again: a shown response has its marks in the place of the round's until it is hidden or Exo's next round", { skip }, async () => {
  const shown = (act: string) => browser.evaluate<readonly [string | null, readonly string[]]>(`(() => { ${act}; return [marks.showing(), ${ROWS}]; })()`);
  const latest: Round = { rounds: [9], blocks: [did("lunch", line("Late lunch"), line("Lunch")), did("walk", line("Walk"), null)] };
  const usual = await rows(NOW, latest);
  assert.deepEqual(usual, ["Exo changed 1 and removed 1 blocks | Take all back", "Exo removed Walk | Put back"]);
  assert.deepEqual(await shown(`marks.show(${JSON.stringify(his)})`), ["b", ["Exo removed Taxi | Put back"]]);
  assert.deepEqual(await shown(`marks.tell(${JSON.stringify(latest)})`), ["b", ["Exo removed Taxi | Put back"]], "a person's change does not end it");
  assert.deepEqual(await shown(`marks.hide("b")`), [null, usual]);
  assert.deepEqual(await shown(`marks.show(${JSON.stringify(his)}); marks.tell(${JSON.stringify({ rounds: [12], blocks: [museum] })})`), [null, []]);
});

void it("rule: a response stands under Exo's answer to that person, else under their own words, and an act is named by its kind and line", () => {
  const said = (id: string, name: string | null, at: number): Message => ({ id, thread: "t", block: "lunch", text: id, at, author: name === null ? { kind: "exo", session: "s" } : { kind: "person", person: name, name } });
  const thread = [said("one", "Ann", 1), said("answer", null, 3), said("two", "Ann", 5), said("three", "Bob", 6), said("last", null, 8)];
  assert.deepEqual([under({ at: 2, name: "Ann" }, thread), under({ at: 5, name: "Ann" }, thread), under({ at: 7, name: "Bob" }, thread)], ["answer", "two", "last"]);
  const act = (kind: Response["kind"], on: Ref | null, words = "", gone = false) => actSaid({ kind, name: "Ann", on, gone }, words);
  assert.deepEqual([act("edit", "a", " Lunch\nat one "), act("edit", null), act("edit", null, "", true), act("request", "a", "Plan"), act("press", "a", "Go"), act("press", null, "", true), act("comment", "a", "")],
    ["Ann's edit of Lunch at one", "Ann's edit", "Ann's edit of a line that is gone", "Ann's request", "Ann's press of Go", "Ann's press of a button that is gone", "Ann's comment on an empty line"]);
  assert.equal(act("comment", "a", "x".repeat(60)), `Ann's comment on ${"x".repeat(40)}…`);
});
