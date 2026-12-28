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
const taken = (name: string) => browser.evaluate<TakeBack>(`(() => { [...document.querySelectorAll("button")].find((one) => [one.ariaLabel, one.textContent].includes(${JSON.stringify(name)})).click(); return acts.at(-1); })()`);

const museum = did("museum", line("Museum at 9"), line("Museum at 10"));
const [hers, his] = [response("a", "Ann", "lunch", museum, did("tram", null, line("Tram 28"))), response("b", "Bob", null, did("taxi", line("Taxi"), null))];
const WHOLE = "Exo added 1, changed 1 and removed 1 blocks | Take all back";
const NOW = { museum: line("Museum at 10"), lunch: line("Lunch"), tram: line("Tram 28") };

void it("shared-page#acceptance-two-responses: each response has a row that names its act, also when one is left, and only a person who may edit can take it back", { skip }, async () => {
  assert.deepEqual(await rows(NOW, round(hers, his)), [WHOLE, "Exo changed 2 blocks for Ann's comment on Lunch | Take back", "Exo changed 1 block for Bob's comment on a line that is gone | Take back", "Exo removed Taxi | Put back"]);
  assert.deepEqual(await rows(NOW, round(hers, his), { mayEdit: false }), ["Exo added 1, changed 1 and removed 1 blocks", "Exo changed 2 blocks for Ann's comment on Lunch", "Exo changed 1 block for Bob's comment on a line that is gone", "Exo removed Taxi"]);
  assert.deepEqual(await rows(NOW, round(his)), ["Exo changed 1 block for Bob's comment on a line that is gone | Take back", "Exo removed Taxi | Put back"]);
});

void it("shared-page#acceptance-two-responses: the whole round goes back by its own line above the responses, also where one act is not among them; with one response left that covers it, there is one line", { skip }, async () => {
  assert.equal((await rows(NOW, round(hers, his)))[0], WHOLE);
  assert.deepEqual(await taken("Take all back"), { do: "undo", rounds: [4], refs: ["museum", "tram", "taxi"] });
  assert.deepEqual(await rows(NOW, round(hers)), ["Exo changed 2 blocks for Ann's comment on Lunch | Take back"]);
  assert.deepEqual(await rows(NOW, { ...round(hers, his), responses: [hers] }), [WHOLE, "Exo changed 2 blocks for Ann's comment on Lunch | Take back", "Exo removed Taxi | Put back"]);
});

void it("rule: while a response is shown, a line that someone rewrote since is still lit, and no button of it touches their words", { skip }, async () => {
  const walk: RoundBlock = { ...did("walk", line("Walk"), line("Walk home")), moved: true };
  const shown = response("a", "Ann", "lunch", ...hers.blocks, walk);
  const stands = { ...NOW, walk: line("Walk home") };
  const buttons = `Object.fromEntries(Object.entries(frames).map(([ref, one]) => [ref, [one.classList.contains("add"), ...[...one.querySelectorAll("button")].filter((button) => button.checkVisibility({ visibilityProperty: true }) && !button.disabled).map((button) => button.textContent || button.ariaLabel)]]))`;
  await rows(stands, round(shown));
  await browser.evaluate(`(() => { window.frames = {}; for (const ref of ["museum", "tram", "walk"]) {
    const [frame, ln, t] = ["div", "div", "div"].map((tag) => document.createElement(tag)); frame.append(ln); frame.p = { ln, t }; frames[ref] = frame; document.documentElement.append(frame); marks.framed(ref, frame);
  } marks.show(${JSON.stringify(shown)}); })()`);
  assert.deepEqual(await browser.evaluate(buttons), { museum: [true, "Change back"], tram: [true, "Remove: Tram 28"], walk: [true, "Change back"] });
  const typed = async (ref: Ref, words: string) =>
    browser.evaluate(`(async () => { now.find((one) => one.ref === ${JSON.stringify(ref)}).words = { "": ${JSON.stringify(words)} }; marks.reworded(${JSON.stringify(ref)}); await Promise.resolve(); return ${buttons}; })()`);
  assert.deepEqual(await typed("tram", "Bob's own words"), { museum: [true, "Change back"], tram: [true], walk: [true, "Change back"] });
  assert.deepEqual(await typed("museum", "Museum at noon"), { museum: [true], tram: [true], walk: [true, "Change back"] });
  assert.deepEqual(await rows({ ...stands, tram: line("Bob's own words"), museum: line("Museum at noon"), walk: line("Taxi") }, round(shown)), []);
  assert.deepEqual(await browser.evaluate(buttons), { museum: [true], tram: [true], walk: [true, "Move back"] });
});

void it("a response is taken back with what someone changed since, so that it goes whole or is refused, but without what was added and is kept", { skip }, async () => {
  await rows({ ...NOW, museum: line("Museum at noon") }, round(hers, his));
  assert.deepEqual(await taken("Take back: Ann's comment on Lunch"), { do: "undo", rounds: [4], refs: ["museum", "tram"], cause: "a" });
  await rows(NOW, round(hers, his), { kept: ["tram"] });
  assert.deepEqual(await taken("Take back: Ann's comment on Lunch"), { do: "undo", rounds: [4], refs: ["museum"], cause: "a" });
});

void it("rule: a response is told and taken back with the comments nobody answered", { skip }, async () => {
  const wrote = (id: string, on: Ref, answered = false, own = false) => ({ id, on, text: `About ${on}`, answered, own });
  const its = { ...hers, comments: [wrote("one", "lunch"), wrote("two", "museum", true), wrote("three", "lunch", false, true)] };
  const only = { ...response("c", "Cat", "lunch"), rounds: [], comments: [wrote("four", "lunch")] };
  const told: Round = { ...round(its, his), comments: its.comments };
  assert.deepEqual((await rows(NOW, told)).slice(0, 2), ["Exo added 1, changed 1 and removed 1 blocks and wrote 2 comments · 1 comment stays: someone answered it | Take all back", "Exo changed 2 blocks and wrote 2 comments for Ann's comment on Lunch · 1 comment stays: someone answered it | Take back"]);
  assert.deepEqual(await taken("Take all back"), { do: "undo", rounds: [4], refs: ["museum", "tram", "taxi"], comments: ["one", "three"] });
  assert.deepEqual(await taken("Take back: Ann's comment on Lunch"), { do: "undo", rounds: [4], refs: ["museum", "tram"], cause: "a", comments: ["one", "three"] });
  const change = response("a", "Ann", "lunch", museum);
  assert.deepEqual(await rows(NOW, { ...round(change, only), comments: only.comments }), ["Exo changed 1 block and wrote 1 comment | Take all back", "Exo changed 1 block for Ann's comment on Lunch | Take back", "Exo wrote 1 comment for Cat's comment on Lunch | Take back"]);
  const said = (one: Response) => browser.evaluate(`marks.said(${JSON.stringify(one)})`);
  const act = "Cat's comment on Lunch";
  assert.deepEqual(await said(only), { did: "wrote 1 comment", act, stays: "", canGoBack: true });
  assert.deepEqual(await said({ ...only, comments: [wrote("four", "lunch", true)] }), { did: "wrote 1 comment", act, stays: "1 comment stays: someone answered it", canGoBack: false });
});

void it("rule: a line whose priority or Keep alone Exo set is a change of its own in the summary and the response, and says what was set; an added line Exo kept itself goes back too", { skip }, async () => {
  const tagged = { ...did("lunch", line("Lunch"), line("Lunch")), after: { ...line("Lunch"), priority: "high", keep: "words" } } as const;
  const kept: RoundBlock = { ...did("tram", null, line("Tram 28")), after: { ...line("Tram 28"), keep: "words" } };
  const its = response("a", "Ann", "lunch", tagged, kept);
  assert.deepEqual(await rows(NOW, { rounds: [4], blocks: its.blocks }, { kept: ["tram"] }), ["Exo added 1 and marked 1 blocks | Take all back"]);
  assert.deepEqual(await taken("Take all back"), { do: "undo", rounds: [4], refs: ["lunch", "tram"] });
  assert.deepEqual(await browser.evaluate(`marks.said(${JSON.stringify({ ...its, blocks: [tagged] })})`), { did: "marked 1 block", act: "Ann's comment on Lunch", stays: "", canGoBack: true });
  await browser.evaluate(`(() => { const [frame, ln, t] = ["div", "div", "div"].map((tag) => document.createElement(tag)); frame.append(ln); frame.p = { ln, t }; window.lunch = frame; marks.framed("lunch", frame); })()`);
  const said = `lunch.querySelector(".exo-did").textContent`;
  assert.equal(await browser.evaluate(said), "Exo set its priority to high and kept itChange back");
  await rows(NOW, { rounds: [5], blocks: [{ ...tagged, before: line("Dinner"), why: "It is noon" }] });
  assert.equal(await browser.evaluate(said), "Exo changed this and set its priority to high and kept itIt is noonWas: DinnerChange back");
  assert.equal(await browser.evaluate(`(async () => { now.find((one) => one.ref === "lunch").words = { "": "Late lunch" }; marks.reworded("lunch"); await Promise.resolve(); return ${said}; })()`), "Exo set its priority to high and kept itChange back", "someone typed in it");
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

void it("rule: a shown response gives its own reasons, and hidden or taken back leaves the round's: none of one beside the other", { skip }, async () => {
  const [nine, ten, noon] = [9, 10, 12].map((at) => line(`Museum at ${String(at)}`)) as [State, State, State];
  const taxi = did("taxi", line("Taxi"), null);
  const [first, second] = [response("a", "Ann", "lunch", { ...did("museum", nine, ten), why: "Doors open at ten" }), response("b", "Bob", "lunch", did("museum", ten, noon), { ...taxi, why: "We walk" })];
  const told: Round = { rounds: [4], blocks: [did("museum", nine, noon), { ...taxi, why: "We walk" }], responses: [first, second] };
  const says = `[...frame.querySelectorAll(".exo-did > :not(button)"), ...document.querySelectorAll(".went > span")].map((one) => one.textContent)`;
  const after = (act: string) => browser.evaluate<readonly string[]>(`(() => { ${act}; return ${says}; })()`);
  await browser.evaluate(`(() => { const [frame, ln, t] = ["div", "div", "div"].map((tag) => document.createElement(tag)); frame.append(ln); frame.p = { ln, t }; window.frame = frame; marks.framed("museum", frame); })()`);
  await rows({ museum: noon }, told);
  const both = ["Exo changed this", "Was: Museum at 9", "Exo removed Taxi · We walk"];
  assert.deepEqual(await after(""), both);
  assert.deepEqual(await after(`marks.show(${JSON.stringify(first)})`), ["Exo changed this", "Doors open at ten", "Was: Museum at 9"]);
  assert.deepEqual(await after(`marks.hide("a")`), both);
  assert.deepEqual(await after(`marks.show(${JSON.stringify(second)})`), ["Exo changed this", "Was: Museum at 10", "Exo removed Taxi · We walk"]);
  await browser.evaluate(`marks.hide("b")`);
  // Bob's is taken back: what is left is the change for Ann, with its reason.
  await rows({ museum: ten, taxi: line("Taxi") }, { rounds: [4], blocks: first.blocks, responses: [first] });
  assert.deepEqual(await after(""), ["Exo changed this", "Doors open at ten", "Was: Museum at 9"]);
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
