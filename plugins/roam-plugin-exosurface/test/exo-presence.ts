// Exo at work on a long surface that two people have open, for the test and the demo of its cursor: a real Pi Roam server, only the
// model is scripted, and each of its steps waits until it is let go.
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import type { Browser, TestServer } from "@earendil-works/pi-roam/v1/testing";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type Answer, scriptedModel } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { screenOf } from "./comments/screen.ts";
import { drawing, insert, plain, rowOf, table } from "./every-kind.ts";
import { DOTS } from "./keeping-hands.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

/** What a person sees of Exo's cursor: the line after whose last letter it stands, whether it is faded, and its words, as in "l2: Exo is reading" or "note, faded: Exo"; null: there is none. */
const CURSOR = `(() => {
  const cursor = document.querySelector(".exo-cursor");
  if (!cursor?.checkVisibility()) return null;
  const at = cursor.getBoundingClientRect();
  const on = [...document.querySelectorAll(".sheet .b")].find((one) => {
    const words = one.querySelector(".txt").firstChild, letter = document.createRange();
    if (!words?.length) return false;
    letter.setStart(words, words.length - 1);
    letter.setEnd(words, words.length);
    const { right, top, height } = letter.getBoundingClientRect();
    return Math.abs(at.left - right) <= 2 && Math.abs(at.top - top) <= 2 && Math.abs(at.height - height) <= 2;
  });
  return (on?.dataset.id ?? "at no line's end") + (Number(getComputedStyle(cursor).opacity) < 0.9 ? ", faded: " : ": ") + cursor.innerText;
})()`;
/** Find Exo is in the bar, or on a narrow page waits under its three dots, which say so. */
const FIND = `[...document.querySelectorAll(".exo-bar button")].some((one) => one.textContent === "Find Exo" || one.ariaLabel?.includes("Find Exo") === true)`;
type Screen = Awaited<ReturnType<typeof screenOf>>;
/** Waits until the cursor is so, and Find Exo is offered or not. */
export const cursorIs = async (one: Pick<Screen, "browser" | "wait">, cursor: string | null, isFindOffered: boolean) => {
  await one.wait(`(${CURSOR}) === ${JSON.stringify(cursor)} && ${FIND} === ${String(isFindOffered)}`).catch(async (error: unknown) => {
    throw new Error(`the cursor is ${String(await one.browser.evaluate(CURSOR))}, Find Exo ${String(await one.browser.evaluate(FIND))}`, { cause: error });
  });
};
/** Presses Find Exo with the mouse, from under the dots where it waits there. */
export const findExo = async (one: Pick<Screen, "browser" | "click" | "has">) => {
  if (!(await one.has("Find Exo"))) await one.click(await one.browser.evaluate<string>(`${DOTS}.ariaLabel`));
  await one.click("Find Exo");
};
/** The cursor is between the bar, which is there however far the page is scrolled, and the end of the window, and between its two sides. */
export const isInView = (browser: Browser) => browser.evaluate<boolean>(`((cursor, bar) => bar.top >= 0 && cursor.top > bar.bottom && cursor.bottom < innerHeight && cursor.left >= 0 && cursor.right <= innerWidth)(...[".exo-cursor", ".exo-bar"].map((one) => document.querySelector(one).getBoundingClientRect()))`);

/** A first line, and so many more that it is not in view at the end. */
export const LINES = [insert("friday", plain, { "": "Friday" }), ...Array.from({ length: 40 }, (_, at) => insert(`l${String(at)}`, plain, { "": `Stop ${String(at)}` }))];
/** One of each kind of row and a line in a card, above those lines. */
export const ROWS = [
  drawing("day", "timeline", [{ id: "when", holds: "time" }, { id: "how", holds: "words" }], "The day"),
  rowOf("day", "step", "Train", { when: { time: "09:00" } }, { "cell:how": "by phone" }),
  ...table("costs"),
  drawing("bars", "bars", [{ id: "n", holds: "number" }], "Amounts"), rowOf("bars", "bar", "Food", { n: { number: 7, unit: "$" } }),
  drawing("fills", "fills", [{ id: "n", holds: "number" }], "Left"), rowOf("fills", "fill", "Taxi", { n: { number: 8, unit: "$" } }),
  insert("card", { type: "group", text: true, value: { as: "card" } }, { "": "Hotel" }), insert("inside", plain, { "": "Two rooms" }, "card"),
  ...LINES,
];
const COLUMNS = Array.from({ length: 9 }, (_, at) => `c${String(at)}`);
const LONG = "Donaudampfschiffahrt".repeat(10);
/** A table too wide for any window, above those lines. */
export const WIDE_TABLE = [
  drawing("wide", "table", COLUMNS.map((id) => ({ id, holds: "words" })), "Costs"),
  rowOf("wide", "wide-row", "Flights", {}, Object.fromEntries(COLUMNS.map((id) => [`cell:${id}`, "Accommodation-and-transportation"]))),
  // One word, wider than any window.
  rowOf("wide", "long-row", LONG, {}, Object.fromEntries(COLUMNS.map((id) => [`cell:${id}`, ""]))),
  ...LINES,
];
/** Exo writes in lines and rows of ROWS, one after the other: its cursor is at the end of each one's own words, and Find Exo leads there from the end of the page. */
export async function writesInRows(server: TestServer, session: SessionId, browser: Browser): Promise<void> {
  const client = await server.client(exoOf(session), context);
  const { change, read } = await client.get(SurfaceActs, { session }, context);
  const one = { browser, wait: (what: string) => browser.wait(what) };
  for (const [ref, words] of [["step", "Train"], ["costs-2", "Taxi"], ["day", "The day"], ["bar", "Food"], ["fill", "Taxi"], ["inside", "Two rooms"]] as const) {
    await browser.evaluate(`document.querySelector('.b[data-id="l39"]').scrollIntoView({ block: "end" })`);
    const { revision } = await read({}, context) as { readonly revision: number };
    await change({ id: `write-${ref}`, round: 1, asked: { revision, edits: [{ ref, old: words, new: `${words}, again` }] } }, context);
    await cursorIs(one, `${ref}: Exo`, true);
    await browser.evaluate(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === "Find Exo").click()`);
    await cursorIs(one, `${ref}: Exo`, false);
    if (!(await isInView(browser))) throw new Error(`Find Exo does not lead to ${ref}`);
  }
}
/** Exo writes in two rows of a table that the person has scrolled sideways, so that the end of the row's own words is out of sight: the table stays so, and Find Exo leads there, to all of the words where they fit. */
export async function writesAside(server: TestServer, session: SessionId, browser: Browser): Promise<void> {
  const { change, read } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  const one = { browser, wait: (what: string) => browser.wait(what) };
  for (const [ref, was, now, scrolled] of [["wide-row", "Flights", "Flight", "table.scrollWidth"], ["long-row", LONG, `${LONG}en`, "words.offsetWidth / 4"]] as const) {
    const at = `const words = document.querySelector('.b[data-id="${ref}"] .txt'); let table = words; while (table.scrollWidth <= table.clientWidth || getComputedStyle(table).overflowX === "visible") table = table.parentElement;`;
    /** What the table shows, and where the row's own words are, on the screen. */
    const sides = () => browser.evaluate<{ from: number; to: number; starts: number; ends: number }>(`(() => { ${at} const all = document.createRange(); all.selectNodeContents(words); const { left, right } = all.getBoundingClientRect(), shown = table.getBoundingClientRect(); return { from: shown.left, to: shown.right, starts: left, ends: right }; })()`);
    const isOut = ({ from, to, ends }: Awaited<ReturnType<typeof sides>>) => ends < from || ends > to;
    await browser.evaluate(`{ ${at} table.scrollLeft = ${scrolled}; }`);
    const { revision } = await read({}, context) as { readonly revision: number };
    await change({ id: `write-${ref}`, round: 1, asked: { revision, edits: [{ ref, old: was, new: now }] } }, context);
    await browser.wait(`document.querySelector('.b[data-id="${ref}"] .txt').textContent === ${JSON.stringify(now)}`);
    await cursorIs(one, null, true);
    if (!isOut(await sides())) throw new Error(`the end of ${ref} is in sight before the press`);
    await browser.evaluate(`[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === "Find Exo").click()`);
    await cursorIs(one, `${ref}: Exo`, false);
    const { from, to, starts, ends } = await sides();
    if (!(await isInView(browser)) || (ends - starts < to - from && starts < from)) throw new Error(`Find Exo leads to ${String(starts)} to ${String(ends)} in ${String(from)} to ${String(to)}`);
  }
}
/** Exo writes in the first line; then the title above it takes a second row and gives it back, and the cursor stays at its line. */
export async function standsUnderTitle(server: TestServer, session: SessionId, browser: Browser): Promise<void> {
  const { change, read } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  const one = { browser, wait: (what: string) => browser.wait(what) };
  const { revision } = await read({}, context) as { readonly revision: number };
  await change({ id: "write-first", round: 1, asked: { revision, edits: [{ ref: "friday", old: "Friday", new: "On Friday" }] } }, context);
  await cursorIs(one, "friday: Exo", false);
  // What the change itself draws is over: nothing but the title moves from here.
  await browser.evaluate(`new Promise((done) => {
    const still = () => { drawn.disconnect(); done(); };
    let end = setTimeout(still, 700);
    const drawn = new MutationObserver(() => { clearTimeout(end); end = setTimeout(still, 700); });
    drawn.observe(document.querySelector(".sheet"), { subtree: true, childList: true, characterData: true, attributes: true });
  })`);
  const title = `document.querySelector(".surface-name span")`;
  const height = await browser.evaluate<number>(`${title}.getBoundingClientRect().height`);
  for (const [name, grows] of [["Our trip to the castle on the hill, ".repeat(4), true], ["Trip", false]] as const) {
    await browser.evaluate(`{ ${title}.focus(); getSelection().selectAllChildren(${title}); }`);
    await browser.call("Input.insertText", { text: name });
    await browser.wait(`(${title}.getBoundingClientRect().height > ${String(height + 10)}) === ${String(grows)}`);
    await cursorIs(one, "friday: Exo", false);
  }
}

/** What Exo writes in the line "note". */
export const NOTE = "The castle opens at ten; take the tram at nine.";
/** What Exo does once it is asked, one after the other: it reads the last section, writes a line at its end, and is done. */
const DOES: readonly Answer[] = [
  { run: `return await tools.${TOOLS}__read({ ref: "sunday" });` },
  { run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "note", type: "text", value: { as: "plain" }, words: { "": ${JSON.stringify(NOTE)} }, before: null }] });` },
  { say: "" },
];

export async function presence() {
  const steps = DOES.map((answer) => ({ answer, ...Promise.withResolvers<undefined>() }));
  let next = 0;
  const model = await scriptedModel(async () => {
    const step = steps[next++];
    await step?.promise;
    return step?.answer ?? { say: "" };
  });
  const server = await startServer().catch(async (error: unknown) => { await model.close(); throw error; });
  const screens: Screen[] = [];
  const close = async () => {
    for (const { resolve } of steps) resolve(undefined);
    for (const one of screens) await one.close();
    try { await server.close(context); } finally { await model.close(); }
  };
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await startSession(server, ann, model);
    const page = await clientOf(server, ann, session);
    const heading = { type: "text", text: true, value: { as: "heading", level: 2 } } as const;
    const drawn = await page.act(insert("saturday", heading, { "": "Saturday" }),
      ...Array.from({ length: 40 }, (_, at) => insert(`l${String(at + 1)}`, plain, { "": `Stop ${String(at + 1)}` })), insert("sunday", heading, { "": "Sunday" }), insert("castle", plain, { "": "Castle" }));
    if (!drawn.ok) throw new Error(drawn.say);
    const open = async (who: typeof ann, viewport = WIDE) => {
      const one = await screenOf(server, who, session, viewport);
      screens.push(one);
      return one;
    };
    return {
      server, page, close,
      ann: await open(ann), bob: await open(bob, NARROW),
      /** Lets Exo take its next step. */
      goOn: (step: "reads" | "writes" | "ends") => { steps[["reads", "writes", "ends"].indexOf(step)]?.resolve(undefined); },
      /** Bob opens the surface in another window whose clock is an hour ahead. */
      anHourLater: async (viewport = WIDE) => {
        const one = await open(bob, viewport);
        await one.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: "{ const now = Date.now.bind(Date); Date.now = () => now() + 3_600_000; }" });
        await one.browser.reload();
        return one;
      },
      errors: () => [...screens.flatMap((one) => one.errors()), ...server.errors],
    };
  } catch (error) {
    await close();
    throw error;
  }
}
