// The step `suggestion` of demo/surface: a person and Exo change the same time, amount or priority, whichever is first, on one surface of a
// real Pi Roam server that Ann and Bob have open. The person's stands, and Exo's is beside it to use or to let go. Then the lines, a
// step and a table's cell are pictured at both widths. Last, Exo works in real turns with its own tools, only the model scripted:
// it is told once that its time was not taken, and so of its priority, and does not set it again.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceDocument } from "../document-contract.ts";
import type { InputBlock } from "../editor/blocks.ts";
import { commenter, screenOf } from "../test/comments/screen.ts";
import { drawing, insert, rowOf } from "../test/every-kind.ts";
import { handleOn } from "../test/moving-hands.ts";
import { priorityOn } from "../test/priority-hands.ts";
import { clientOf, exoOf, personAt, startServer } from "../test/support.ts";
import { dataIn, startSession, TOOLS, turnsOf } from "./estimate.ts";
import { scriptedModel } from "./scripted-model.ts";
import { ROWS } from "./surface-responses.ts";
import { handsOn, NARROW, openSurface, WIDE } from "./surface-page.ts";

const dollars = (number: number) => ({ number, unit: "$" });
const input = (ref: string, value: InputBlock["value"], words: string) => insert(ref, { type: "input", text: true, value }, { "": words });
const BLOCKS = [
  input("breakfast", { holds: "time", value: "08:30" }, "Breakfast at the hotel"),
  input("museum", { holds: "time", value: "09:00" }, "Museum of tiles, with the tickets we bought online"),
  input("hotel", { holds: "number", value: 320, unit: "$" }, "Hotel"),
  input("trains", { holds: "number", value: 260, unit: "$" }, "Trains"),
  drawing("day", "timeline", [{ id: "when", holds: "time" }, { id: "is", holds: "state" }], "Sunday"),
  rowOf("day", "tower", "Tower", { when: { time: "10:00" }, is: { state: "next" } }), rowOf("day", "lunch", "Lunch by the river", { when: { time: "13:00" }, is: { state: "later" } }),
  drawing("costs", "table", [{ id: "n", holds: "number" }, { id: "at", holds: "time" }], "What it costs"),
  rowOf("costs", "ferry", "Ferry to the other side", { n: dollars(12), at: { time: "15:00" } }), rowOf("costs", "food", "Food", { n: dollars(160), at: { time: "12:00" } }),
];
type Surface = Awaited<ReturnType<typeof openSurface>>;
type Hands = Pick<Surface, "browser">;

/** What stands beside values, as it is read. */
const BESIDE = `[...document.querySelectorAll(".sug")].map((one) => one.closest(".b").dataset.id + " " + one.innerText.replaceAll(/\\s+/g, " ").trim())`;
const beside = async ({ browser }: Hands, ...all: readonly string[]) => { await browser.wait(`JSON.stringify(${BESIDE}) === ${JSON.stringify(JSON.stringify(all))}`); };
const press = async ({ browser }: Hands, label: string) => {
  await browser.wait(`document.querySelector('.sug [aria-label="${label}"]') !== null`);
  await browser.evaluate(`document.querySelector('.sug [aria-label="${label}"]').click()`);
};
const revisionOf = async ({ exo }: Surface) => (await exo.read()).revision;
/** Exo sets a value, or with the field "priority" that, made on what it saw at revision `seen`: what it is told when it is refused. */
async function exoSets({ page, session }: Surface, seen: number, ref: string, field: string, value: unknown): Promise<string | null> {
  const held = await (await page.server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);
  const told = await held.operate({ id: `${ref} ${JSON.stringify(value)} ${String(seen)}`, seen, round: 7, edits: [field === "priority" ? { do: "priority", ref, priority: value as "low" | "medium" | null } : { do: "value", ref, field, value }] }, context).finally(() => { held.release(); });
  return told.ok ? null : told.say;
}
/** Ann writes in a step's or a row's time or number. */
async function fillCell(surface: Surface, ref: string, field: string, words: string): Promise<void> {
  await surface.browser.wait(`${surface.part(ref, field)}?.readOnly === false`);
  await surface.browser.evaluate(`${surface.part(ref, field)}.focus(); ${surface.part(ref, field)}.select()`);
  await surface.type(words);
}

export async function suggestion(pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, WIDE);
  try {
    const bob = await surface.another("Bob");
    const both = async (what: string, values: Readonly<Record<string, string>>, ...all: readonly string[]) => {
      for (const one of [surface, bob]) {
        await one.values(values);
        await beside(one, ...all);
      }
      console.log(`ok   ${what}; both see ${JSON.stringify(values)}, beside it ${JSON.stringify(all)}`);
    };
    const seen = await revisionOf(surface);
    await surface.fill("museum", "10:15", "Enter");
    await bob.values({ museum: "10:15" });
    console.log(`Exo is told: ${String(await exoSets(surface, seen, "museum", "value", "09:30"))}`);
    await both("shared-page#acceptance-person-wins: Ann's time was first", { museum: "10:15" }, "museum Exo: 09:30 Use");
    await press(bob, "Use 09:30 for Museum of tiles, with the tickets we bought online");
    await both("Bob takes Exo's", { museum: "09:30" });

    await surface.fill("trains", "24");
    assert.equal(await exoSets(surface, await revisionOf(surface), "trains", "value", 180), null);
    await bob.values({ trains: "$180" });
    await beside(surface, "trains Exo: $180");
    await surface.type("0");
    console.log("ok   Exo's amount comes while Ann writes hers: she sees it, with nothing to press, and writes on");
    await surface.press("Enter");
    await both("shared-page#acceptance-person-wins: Exo's amount was first", { trains: "$240" }, "trains Exo: $180 Use");
    await press(surface, "Let $180 for Trains go");
    await both("Ann lets it go", { trains: "$240" });

    const tagged = async (said: string) => { for (const { browser } of [surface, bob]) await priorityOn(browser).says("hotel", said); };
    const before = await revisionOf(surface);
    await handleOn(surface.browser).press("hotel");
    await handleOn(surface.browser).choose("Priority…");
    assert.equal(await exoSets(surface, before, "hotel", "priority", "low"), null);
    await tagged("Low");
    await handleOn(surface.browser).choose("High");
    await tagged("High");
    await both("shared-page#acceptance-person-wins: Exo's Low came under Ann's open menu, where she takes High", { hotel: "$320" }, "hotel Exo: low priority Use");
    await press(surface, "Use low priority for Hotel");
    await tagged("Low");
    await both("Ann takes Exo's Low", { hotel: "$320" });
    const low = await revisionOf(surface);
    await priorityOn(bob.browser).press("hotel");
    await handleOn(bob.browser).choose("Medium");
    await tagged("Medium");
    console.log(`Exo is told: ${String(await exoSets(surface, low, "hotel", "priority", null))}`);
    await both("shared-page#acceptance-person-wins: Bob's Medium was first, and Exo takes the priority away", { hotel: "$320" }, "hotel Exo: no priority Use");
    await press(bob, "Let no priority for Hotel go");
    await both("Bob lets it go", { hotel: "$320" });
    await tagged("Medium");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  for (const viewport of [WIDE, NARROW]) await looks(viewport, pictures);
  await toldOnce(TIME);
  await toldOnce(TAG);
  console.log(`pictures: ${pictures}`);
  console.log("ok: a person's time, amount or priority stands over Exo's, which is theirs to take or let go");
}

/** One suggestion on each kind of place, and one while the person writes, at one width. */
async function looks(viewport: typeof WIDE, pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, viewport);
  try {
    const { browser } = surface;
    const name = String(viewport.width);
    assert.equal(await exoSets(surface, await revisionOf(surface), "hotel", "priority", "medium"), null);
    await priorityOn(browser).says("hotel", "Medium");
    const seen = await revisionOf(surface);
    await surface.fill("museum", "10:15", "Enter");
    for (const [ref, field, words] of [["tower", ".when", "11:15"], ["ferry", ".val", "$15"], ["food", ".when", "12:15"]] as const) {
      await fillCell(surface, ref, field, words);
      await surface.press("Enter");
    }
    await surface.saved((now) => { assert.deepEqual(now.get("food")?.value["fields"], { n: dollars(160), at: { time: "12:15" } }); });
    for (const ref of ["breakfast", "museum", "hotel"]) {
      const its = handleOn(browser);
      if (viewport.phone) await its.tap(ref, "Priority…", "High");
      else {
        await its.press(ref);
        await its.choose("Priority…");
        await its.choose("High");
      }
      await priorityOn(browser).says(ref, "High");
    }
    await surface.saved((now) => { assert.equal(now.get("hotel")?.priority, "high"); });
    const columns = `JSON.stringify([...document.querySelectorAll("th")].map((one) => one.getBoundingClientRect().left))`;
    const before = await browser.evaluate(columns);
    await exoSets(surface, seen, "museum", "value", "09:30");
    await exoSets(surface, seen, "museum", "priority", "low");
    await exoSets(surface, seen, "breakfast", "priority", "low");
    await exoSets(surface, seen, "hotel", "priority", null);
    await exoSets(surface, seen, "tower", "cell:when", { time: "09:45" });
    await exoSets(surface, seen, "ferry", "cell:n", dollars(18));
    await exoSets(surface, seen, "food", "cell:at", { time: "12:30" });
    await surface.fill("trains", "240");
    assert.equal(await exoSets(surface, await revisionOf(surface), "trains", "value", 180), null);
    await beside(surface, "breakfast Exo: low priority Use", "museum Exo: 09:30 Use", "museum Exo: low priority Use", "hotel Exo: no priority Use", "trains Exo: $180", "tower Exo: 09:45 Use", "ferry Exo: $18 Use", "food Exo: 12:30 Use");
    assert.equal(await browser.evaluate(columns), before, "no column moves");
    assert.ok((await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
    await browser.size({ ...viewport, height: viewport.phone ? 1400 : 1100 });
    for (const colors of ["light", "dark"] as const) {
      await browser.colorScheme(colors);
      await browser.screenshot(join(pictures, `suggestion-${name}-${colors}.png`));
    }
    console.log(`ok   at ${name} pixels Exo's stands under a line, a step and a table's value; no column moves, and nothing is wider than the page`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

/** What a turn tells Exo of its values that a person's took the place of. */
const notTaken = (words: string) => ((dataIn(words, "surface-changes") as { readonly changes: readonly { readonly how: string; readonly say?: string }[] } | null)?.changes ?? []).flatMap(({ how, say }) => (how === "not taken" ? [say] : []));

type Browser = Surface["browser"];
/** What Exo sets in a turn, and what Ann, who began before it, sets there. */
interface Meets {
  readonly run: string;
  readonly ref: string;
  /** What its line says. */
  readonly line: string;
  readonly begins: (browser: Browser) => Promise<void>;
  /** Exo's is in. */
  readonly comes: (browser: Browser) => Promise<void>;
  readonly ends: (browser: Browser) => Promise<void>;
  readonly stands: (browser: Browser) => Promise<void>;
  readonly beside: string;
  readonly told: string;
}
const MUSEUM = "Museum of tiles, with the tickets we bought online";
const TIME: Meets = {
  run: `value({ revision, edits: [{ ref: "museum", field: "value", value: "09:30" }] })`,
  ref: "museum",
  line: MUSEUM,
  begins: (browser) => handsOn(browser).fill("museum", "10:15"),
  comes: (browser) => beside({ browser }, "museum Exo: 09:30"),
  ends: (browser) => handsOn(browser).press("Enter"),
  stands: (browser) => handsOn(browser).values({ museum: "10:15" }),
  beside: "museum Exo: 09:30 Use",
  told: `Your 09:30 for ${MUSEUM} was not taken: the person's 10:15 stands.`,
};
const TAG: Meets = {
  run: `mark({ revision, marks: [{ ref: "hotel", priority: "low" }] })`,
  ref: "hotel",
  line: "Hotel",
  begins: async (browser) => {
    await handleOn(browser).press("hotel");
    await handleOn(browser).choose("Priority…");
  },
  comes: (browser) => priorityOn(browser).says("hotel", "Low"),
  ends: (browser) => handleOn(browser).choose("High"),
  stands: (browser) => priorityOn(browser).says("hotel", "High"),
  beside: "hotel Exo: low priority Use",
  told: "Your low priority for Hotel was not taken: the person's high priority stands.",
};

/** An Exo that sets the same in every turn it gets, until a turn tells it not to: Ann began to set hers there meanwhile. */
async function toldOnce(its: Meets): Promise<void> {
  let sets = 0;
  let answered = 0;
  const model = await scriptedModel((request) => {
    if (request.messages.at(-1)?.role !== "user") return { say: "" };
    answered += 1;
    if (turnsOf({ ...model, requests: [request] }).some((words) => notTaken(words).length > 0)) return { say: "" };
    sets += 1;
    return { run: `const { revision } = await tools.${TOOLS}__read({});\nawait tools.${TOOLS}__${its.run};` };
  });
  const server = await startServer();
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await startSession(server, ann, model);
    assert.ok((await (await clientOf(server, ann, session)).act(...BLOCKS)).ok);
    const his = await commenter(server, session, bob);
    const { browser, click, close } = await screenOf(server, ann, session, WIDE);
    try {
      const turns = async (count: number) => {
        for (const end = Date.now() + 20_000; answered < count;) {
          assert.ok(Date.now() < end, `turn ${String(count)} within 20 s`);
          await sleep(20);
        }
        return turnsOf(model);
      };
      await its.begins(browser);
      await his.add("one", its.ref, "Is this right?");
      await its.comes(browser);
      await its.ends(browser);
      await beside({ browser }, its.beside);
      const [, second = ""] = await turns(2);
      console.log(`Exo's next turn tells it: ${JSON.stringify(notTaken(second))}`);
      assert.deepEqual(notTaken(second), [`${its.told} Yours stands beside it as a suggestion; do not set it again unless a person asks for it.`]);
      await his.add("two", "breakfast", "Is there coffee?");
      const all = await turns(3);
      assert.deepEqual(all.map((words) => notTaken(words).length), [0, 1, 0], "told once");
      assert.equal(sets, 1, "Exo set it once, and not again");
      await its.stands(browser);
      await beside({ browser }, its.beside);
      console.log("ok   shared-page#acceptance-person-wins: Exo was told once, in the turn after, and did not set it again");
      await click(`Comments on ${its.line}, 1 new`);
      await browser.wait(`document.querySelector(".thread")?.textContent.includes("Is this right?") === true`);
      assert.deepEqual(await browser.evaluate(ROWS), [], "nothing of Exo's stands, so nothing is offered to take back");
      console.log("ok   Bob's comment there has no row of what Exo changed for it, since nothing of that stands");
    } finally {
      await close();
    }
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
}
