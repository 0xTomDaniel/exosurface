// Exo at work on a long surface that two people have open, for the test and the demo of its cursor: a real Pi Roam server, only the
// model is scripted, and each of its steps waits until it is let go.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { type Answer, scriptedModel } from "../demo/scripted-model.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, personAt, startServer } from "./support.ts";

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
const FIND = `[...document.querySelectorAll(".exo-bar button")].some((one) => one.textContent === "Find Exo")`;
type Screen = Awaited<ReturnType<typeof screenOf>>;
/** Waits until the cursor is so, and Find Exo is offered or not. */
export const cursorIs = async (one: Screen, cursor: string | null, isFindOffered: boolean) => {
  await one.wait(`(${CURSOR}) === ${JSON.stringify(cursor)} && ${FIND} === ${String(isFindOffered)}`).catch(async (error: unknown) => {
    throw new Error(`the cursor is ${String(await one.browser.evaluate(CURSOR))}, Find Exo ${String(await one.browser.evaluate(FIND))}`, { cause: error });
  });
};
/** The cursor is between the bar, which is there however far the page is scrolled, and the end of the window. */
export const isInView = (browser: Browser) => browser.evaluate<boolean>(`((cursor, bar) => bar.top >= 0 && cursor.top > bar.bottom && cursor.bottom < innerHeight)(...[".exo-cursor", ".exo-bar"].map((one) => document.querySelector(one).getBoundingClientRect()))`);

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
