// The demo's `blocks`: in one turn a person asked for, Exo removes a line, moves one and sets a time; then the person keeps two
// blocks and changes three, and Exo is refused each of the three acts on them. The person's side is sent as the editor sends it,
// from a page of their own while the surface is open in the browser.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfacePlace } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { dataIn, openEstimate, TOOLS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { type Script, wordsOf } from "./scripted-model.ts";

const line = (ref: string, words: string) => ({ ref, type: "text", value: { as: "plain" }, words: { "": words } });
const heading = (ref: string, words: string) => ({ ref, type: "text", value: { as: "heading", level: 1 }, words: { "": words } });
const time = (ref: string, words: string, value: string) => ({ ref, type: "input", value: { holds: "time", value }, words: { "": words } });
const TRIP = [
  heading("monday", "Monday"), line("wish", "Exo, put the castle on Tuesday"), line("castle", "Castle"), time("lunch", "Lunch", "13:00"), line("walk", "Walk"),
  heading("tuesday", "Tuesday"), line("museum", "Museum"), time("tram", "Tram", "09:00"),
];
type Tool = "remove" | "move" | "value";
const calls = (remove: string, move: string, value: string, at: string): readonly (readonly [Tool, object])[] => [
  ["remove", { refs: [remove] }], ["move", { moves: [{ ref: move, before: "museum" }] }], ["value", { edits: [{ ref: value, field: "value", value: at }] }],
];
const DONE = calls("wish", "castle", "lunch", "14:00");
const REFUSED = [...calls("museum", "museum", "tram", "10:00"), ...calls("castle", "walk", "lunch", "15:00")];

export async function blocks(): Promise<void> {
  /** What is done once Exo was told of its call number `n`, before its next one. */
  let told: (n: number, answer: string) => Promise<void> = () => Promise.resolve();
  let revision = 1;
  let made = 0;
  const script: Script = async ({ messages }) => {
    const last = messages.at(-1);
    const isAsked = last?.role === "user" && dataIn(wordsOf(last), "surface-act") !== null;
    if (last?.role === "user" && !isAsked) return { run: `return await tools.${TOOLS}__insert({ revision: 0, blocks: ${JSON.stringify(TRIP)} });` };
    if (last === undefined || (!isAsked && made === 0)) return { say: "" };
    if (!isAsked) {
      const answer = wordsOf(last);
      revision = Number(/"revision":\s*(\d+)/.exec(answer)?.[1] ?? revision);
      await told(made, answer);
    }
    const next = [...DONE, ...REFUSED][made++];
    if (next === undefined) return { say: "" };
    const [tool, asked] = next;
    const sent = JSON.stringify({ revision, ...asked });
    console.log(`Exo calls ${tool}(${sent})`);
    return { run: `return await tools.${TOOLS}__${tool}(${sent}).catch((error) => ({ refused: String(error.message) }));` };
  };
  const estimate = await openEstimate("light", script, undefined, 'person.words().includes("Museum")');
  try {
    const { session } = estimate;
    const client = await estimate.page.server.client(estimate.page.as, context);
    const page = "the editor's page";
    const place = await client.get(SurfacePlace, { session, browser: "the editor's browser", page }, context);
    await limited("the editor's page to have the surface", () => until(place.open, (open) => open === true, within("the claim", context)), estimate.page);
    const document = await client.get(SurfaceDocument, { session }, context);
    const now = async () => {
      const read = await (await (await estimate.page.server.client(estimate.page.as, context)).get(SurfaceDocument, { session }, context)).read(context);
      if (!read.ok) throw new Error(read.reason);
      return read.blocks.map(({ ref, words, value, keep }) => `${ref}: ${words[""] ?? ""}${typeof value["value"] === "string" ? ` ${value["value"]}` : ""}${keep === null ? "" : ` (kept: ${keep.what})`}`);
    };
    const show = async (when: string) => {
      const lines = await now();
      console.log(`  the surface ${when}: ${lines.join(" | ")}`);
      return lines;
    };
    await show("as Exo drew it");
    let standing: readonly string[] = [];
    const refusals: string[] = [];
    told = async (n, answer) => {
      const said = /"refused":\s*"(.*)"/.exec(answer)?.[1];
      console.log(`  told: ${said ?? `taken, revision ${String(revision)}`}`);
      const lines = await show("after it");
      if (n < DONE.length) return;
      if (n > DONE.length) {
        refusals.push(said ?? "taken");
        assert.deepEqual(lines, standing, "a refused change changes nothing");
        return;
      }
      const changed = await document.operate({ id: uuidv7(), seen: revision, page, edits: [
        { do: "keep", ref: "museum", keep: "words" }, { do: "keep", ref: "tram", keep: "value" },
        { do: "text", ref: "castle", old: "Castle", new: "Castle at noon" }, { do: "move", ref: "walk", parent: null, before: "monday" }, { do: "value", ref: "lunch", field: "value", value: "12:30" },
      ] }, context);
      assert.ok(changed.ok, JSON.stringify(changed));
      console.log("the person keeps Museum, and Tram with its time; rewords Castle, moves Walk and sets Lunch to 12:30");
      standing = await show("then");
    };
    const text = "Please do what the line says, and lunch an hour later.";
    console.log(`the person asks: ${text}`);
    assert.deepEqual(await (await client.get(SurfaceActs, { session }, context)).request({ cause: uuidv7(), page, text, ref: null }, context), { ok: true });
    await estimate.ended(2);
    await estimate.rested();
    assert.equal(refusals.length, REFUSED.length);
    for (const [n, why] of [/museum is kept/, /museum is kept/, /tram is kept with its value/, /castle was changed by someone else/, /walk was moved by someone else/, /lunch was changed by someone else/].entries())
      assert.match(refusals[n] ?? "", why);
    assert.deepEqual(standing, [
      "walk: Walk", "monday: Monday", "lunch: Lunch 12:30", "tuesday: Tuesday", "castle: Castle at noon", "museum: Museum (kept: words)", "tram: Tram 09:00 (kept: value)",
    ]);
    const removed = async () => {
      const list = await (await (await estimate.page.server.client(estimate.page.as, context)).get(SurfaceDocument, { session }, context)).removed(context);
      if (!list.ok) throw new Error(list.reason);
      return list.blocks.map(({ ref, words, by }) => `${ref}: ${words[""] ?? ""}, by ${by.kind}`);
    };
    const away = await removed();
    console.log(`removed: ${away.join(" | ")}`);
    assert.deepEqual(away, ["wish: Exo, put the castle on Tuesday, by exo"]);
    /** The line is gone from what the surface says, and Exo's mark in its place tells which one it was. */
    const shows = async (when: string) => {
      const { browser } = estimate.page;
      await limited("the changes on the page", () => browser.wait(`(({ content, controls }) => content.some((one) => one.includes("Castle at noon")) && !content.some((one) => one.includes("Exo, put")) && controls.join(" ").includes("Exo removed Exo, put the castle on Tuesday"))(person.page())`), estimate.page);
      console.log(`${when} shows: ${(await browser.evaluate<string>("person.words()")).split("\n").map((one) => one.trim()).filter((one) => one !== "").join(" | ")}`);
    };
    await shows("the open page, without a reload,");
    await estimate.restart();
    console.log("Pi Roam stopped and started again on the same data");
    assert.deepEqual([await show("after the restart"), await removed()], [standing, away]);
    await estimate.comeBack();
    await shows("a new browser");
  } finally {
    await estimate.close();
  }
  console.log("ok: Exo removed, moved and set a value in one turn, and was refused each on a kept and on a changed block, with nothing changed");
}
