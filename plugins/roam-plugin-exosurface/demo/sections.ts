// The demo behind demo/surface-turns sections: a surface with a Budget and an Itinerary, a comment on an amount of Budget and one
// press there. Exo starts each with all of Budget and the index; on the press it reads Itinerary by its ref and finds a date in it.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner } from "@earendil-works/pi-roam/v1/testing";
import { actIn, BLOCKS, dataIn, type Estimate, exo, openEstimate, PRESS, TOOLS } from "./estimate.ts";
import { limited } from "./limits.ts";
import { forExoAlone, shownIn, watchPage } from "./outside.ts";
import { type Script, wordsOf } from "./scripted-model.ts";
import { handsOn } from "./surface-page.ts";
import { viewIn } from "./view.ts";

const heading = (ref: string, words: string) => ({ ref, type: "text", value: { as: "heading", level: 1 }, words: { "": words } });
const BUDGET = [
  heading("budget", "Budget"),
  { ref: "rooms", type: "input", value: { holds: "number", value: 600, unit: "€" }, words: { "": "Rooms" } },
  ...BLOCKS.slice(1),
];
const TRIP = [
  ...BUDGET,
  heading("days", "Itinerary"),
  { ref: "steps", type: "items", value: { show: "timeline", fields: [{ id: "when", holds: "time" }] }, words: { "": "", names: "", "field:when": "" } },
  { ref: "belem", type: "item", parent: "steps", value: { fields: { when: { time: "14 May" } } }, words: { "": "Belem by tram" } },
];
const LOOKS = `return { section: await tools.${TOOLS}__read({ ref: "days" }), found: await tools.${TOOLS}__search({ words: "14 may" }) };`;

const [QUESTION, REPLY] = ["Is this for both nights?", "It is for both."];

/** Exo draws the trip, replies to the comment in its thread, and on a press looks up the Itinerary before it writes the total. */
const looking: Script = (request) => {
  const last = request.messages.at(-1);
  const press = request.messages.findLast((message) => message.role === "user" && PRESS.test(wordsOf(message)));
  const thread = last?.role === "user" ? (dataIn(wordsOf(last), "surface-act") as { thread?: string } | null)?.thread : undefined;
  if (thread !== undefined) return { run: `await tools.${TOOLS}__reply({ thread: ${JSON.stringify(thread)}, text: "${REPLY}" });` };
  if (press === undefined) return last?.role === "user" ? { run: `return await tools.${TOOLS}__insert({ revision: 0, blocks: ${JSON.stringify(TRIP)} });` } : exo(request);
  if (last === press) return { run: LOOKS };
  return last?.role === "tool" && wordsOf(last).includes("matches") ? exo({ messages: [press] }) : { say: "" };
};

/** Checks that this request brings all of Budget as it stands, with what was `typed` in its fields `by` a person since Exo's turn before, the index of both sections, which says so, and nothing of Itinerary's body. */
function startsInBudget(request: string, { typed, by }: { readonly typed: Readonly<Record<string, string>>; readonly by?: string } = { typed: {} }): void {
  const { sections, index } = viewIn(request) ?? {};
  const [budget] = (index ?? []) as { readonly changed?: { readonly at: string } }[];
  const at = budget?.changed?.at ?? "";
  if (by !== undefined) assert.match(at, /^[A-Z][a-z]{2} \d{4}-\d\d-\d\d \d\d:\d\d [+-]\d\d:\d\d$/, "when Budget was changed");
  const blocks = BUDGET.map(({ ref, type, value, words }) => ({ ref, type, value, parent: null, words: { ...words, ...(ref in typed && { value: typed[ref] }) } }));
  assert.deepEqual(sections, [{ ref: "budget", path: ["Budget"], keep: [], blocks, next: null }]);
  assert.deepEqual(index, [{ ref: "budget", path: ["Budget"], level: 1, ...(by !== undefined && { changed: { by, at } }) }, { ref: "days", path: ["Itinerary"], level: 1 }]);
  assert.doesNotMatch(request, /steps|timeline|belem|14 May/i, "nothing of Itinerary's body");
}
/** Checks that no frame of the page showed anything of the request but the person's own words, and each section's name once. */
function notShown(frames: readonly string[], request: string): void {
  const often = ["Budget", "Itinerary"].filter((name) => frames.some((words) => words.split("\n").filter((line) => line.trim() === name).length !== 1));
  const shown = [...shownIn(frames, forExoAlone(request)), ...often];
  console.log(`the open page showed of that request, in ${String(frames.length)} states: ${shown.join(", ") || "nothing"}`);
  assert.deepEqual(shown, []);
}

/** Comments on an amount of Budget, as a person does, and reads Exo's reply there. */
async function commented(estimate: Estimate): Promise<void> {
  const { page } = estimate, { browser } = page;
  const hands = handsOn(browser);
  const watched = await watchPage(browser);
  await limited("a comment on an amount, and its reply", async () => {
    await hands.click(`document.querySelector('.sheet button[aria-label="Comment on Rooms"]')`);
    await browser.wait(`document.activeElement?.matches(".asking textarea")`);
    await hands.typeEach(QUESTION);
    await hands.press("Enter");
    await browser.wait(`[...document.querySelectorAll(".thread .msg")].some((one) => one.textContent.includes(${JSON.stringify(REPLY)}))`);
  }, page);
  await estimate.ended(2);
  const [, request = "", ...more] = estimate.turns();
  console.log(`comments on the amount of Rooms; the request Exo received:\n${request}`);
  assert.equal(more.length, 0, "one comment is one turn");
  const act = dataIn(request, "surface-act") as { kind: string; ref: string };
  assert.deepEqual([act.kind, act.ref], ["comment", "rooms"]);
  assert.ok(actIn(request).includes(QUESTION), "the comment's own words");
  startsInBudget(request);
  notShown(await watched.until(REPLY), request);
  console.log("ok roam-page-turns#acceptance-turn-context: the comment came with all of Budget and the index of both sections, and nothing of Itinerary's body; no moment of the page showed the request");
}

export async function sections(): Promise<void> {
  const estimate = await openEstimate("light", looking);
  try {
    await commented(estimate);
    const page = await watchPage(estimate.page.browser);
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    console.log("presses once, in Budget: Work it out");
    await estimate.total("42");
    await estimate.ended(3);
    const turns = estimate.turns().filter((words) => PRESS.test(words));
    assert.equal(turns.length, 1, "one press is one turn");
    const [request = ""] = turns;
    console.log(`the request Exo received:\n${request}`);
    // Exo's turn before was its reply to the comment: the two amounts were typed after it.
    startsInBudget(request, { typed: { quantity: "6", price: "7" }, by: (await owner(estimate.page.server, context)).name });
    console.log("ok: its index says who changed Budget since Exo's reply, and when");
    notShown(await page.until("Total: 42"), request);
    const looked = (estimate.model.requests.at(-1)?.messages ?? []).filter(({ role }) => role === "tool").map(wordsOf).find((words) => words.includes("matches")) ?? "";
    console.log(`what Exo read of Itinerary by its ref, and what its search for "14 may" found:\n${looked}`);
    assert.match(looked, /Belem by tram/);
    assert.match(looked, /"excerpt":\s*"14 May"/);
    console.log(`the open page shows: Total ${await estimate.shown()}`);
  } finally {
    await estimate.close();
  }
  console.log("ok: Exo started with Budget and the index alone, and looked up Itinerary itself");
}
