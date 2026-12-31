// The step `helpers` of demo/surface: Exo sends two helpers and goes on by itself; one fails. How many are at work stands above its
// circle, also once Exo is at rest and in a pause, and a press shows which. Only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Answer, scriptedModel, wordsOf } from "./scripted-model.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { startSession } from "./estimate.ts";
import { NARROW, WIDE } from "./surface-page.ts";
import { screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { wholeServer } from "../test/lean-server.ts";
import { clientOf, personAt } from "../test/support.ts";

/** What each helper is sent to do, by its name; the first line of its task tells the model which it is. */
const TASKS = { "compare-trams": "HELPER trams", "castle-hours": "HELPER castle" } as const;
const spawns = Object.entries(TASKS).map(([name, task]) => `await tools.pi__subagents__tools__spawn(${JSON.stringify({ name, task })});`).join(" ");
/** What a person sees above the circle: the live line, the row of the helpers, what the list says, the bar and the circle. */
const SAYS = `[document.querySelector(".exo-bar [role=status]").textContent, document.querySelector(".asking .doing>p")?.innerText ?? null, document.querySelector(".helpers>button")?.innerText ?? null,
  [...document.querySelectorAll(".helpers-list li")].map((one) => one.innerText.replace("\\n", ": ")), document.querySelector(".exo-circle [role=img]").ariaLabel]`;

export async function helpers(pictures: string): Promise<void> {
  const [thinks, ends, found, reported] = [Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>()];
  let turns = 0;
  const model = await scriptedModel(({ messages }) => {
    const all = messages.filter(({ role }) => role === "user").map(wordsOf).join("\n");
    if (all.includes(TASKS["castle-hours"]) && !all.includes("Plan the day")) return { refuse: "sk-made-up-4f9a1c77e2b0 is not allowed at /srv/made-up" };
    if (all.includes(TASKS["compare-trams"]) && !all.includes("Plan the day")) return found.promise;
    turns += 1;
    if (turns === 1) return { run: `${spawns} return {};` };
    if (turns === 2) return { thinks: "**Planning the day around the castle**\n\nMore words.\n\n", rest: thinks.promise };
    return turns === 3 ? ends.promise : reported.promise;
  });
  const server = await wholeServer({ plugins: [PLUGIN_FOLDER] }).catch(async (error: unknown) => { await model.close(); throw error; });
  const screens: Awaited<ReturnType<typeof screenOf>>[] = [];
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    const session = await startSession(server, ann, model);
    const page = await clientOf(server, ann, session);
    const heading = { type: "text", text: true, value: { as: "heading", level: 2 } } as const;
    const lines = ["Tram 22 stops at the castle", "The castle opens at ten", "Lunch by the river", "Museum, if it rains", "Dinner at seven"];
    assert.ok((await page.act(insert("day", heading, { "": "Saturday in Prague" }), ...[...lines, ...lines, ...lines, ...lines].map((words, at) => insert(`l${String(at)}`, plain, { "": words })))).ok);
    screens.push(await screenOf(server, ann, session, WIDE), await screenOf(server, bob, session, NARROW));
    const [hers] = screens;
    assert.ok(hers);
    const say = async (name: string, ...voices: readonly unknown[]) => {
      for (const one of screens) {
        await one.wait(`JSON.stringify(${SAYS}) === ${JSON.stringify(JSON.stringify(voices))}`).catch(async (error: unknown) => {
          throw new Error(`${name}: ${JSON.stringify(await one.browser.evaluate(SAYS))}, not ${JSON.stringify(voices)}`, { cause: error });
        });
        const width = await one.browser.evaluate<number>("innerWidth");
        assert.ok((await one.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
        await one.browser.screenshot(join(pictures, `helpers-${name}-${String(width)}.png`));
      }
      console.log(`${name}, on both pages: ${JSON.stringify(voices)}`);
    };
    const presses = async (label: string) => { for (const one of screens) await one.click(label); };
    const [IDLE, FINISHES, PAUSED] = ["Exo can edit here. A purple edge marks its changes.", "Exo is finishing. Then it pauses.", "Exo is paused. It still answers when you write @Exo."];
    const LIST = ["castle hours: Failed. Its model did not work.", "compare trams: At work"];
    await hers.click("Comment on The castle opens at ten");
    await hers.type("Exo, Plan the day around this, please");
    await hers.enter();
    await say("1-works", IDLE, "Planning the day around the castle", "1 helper at work", [], "Exo is working");
    await presses("1 helper at work");
    await say("2-works-open", IDLE, "Planning the day around the castle", "1 helper at work", LIST, "Exo is working");
    await presses("1 helper at work");
    thinks.resolve({ say: "" });
    ends.resolve({ say: "" });
    // The failed helper reports back too, and Exo has nothing to say to it.
    reported.resolve({ say: "" });
    await hers.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
    const bar = await hers.browser.evaluate<string>(`document.querySelector(".exo-bar [role=status]").textContent`);
    await say("3-rests", bar, null, "1 helper at work", [], "Exo is at rest");
    await presses("1 helper at work");
    await say("4-rests-open", bar, null, "1 helper at work", LIST, "Exo is at rest");
    await presses("1 helper at work");
    await hers.click("Pause Exo");
    await say("5-paused", FINISHES, null, "1 helper at work", [], "Exo is finishing");
    await presses("1 helper at work");
    await say("6-paused-open", FINISHES, null, "1 helper at work", LIST, "Exo is finishing");
    await presses("1 helper at work");
    found.resolve({ say: "Tram 22 is the fastest." });
    await say("7-paused-over", PAUSED, null, null, [], "Exo is paused");
    assert.deepEqual([...screens.flatMap((one) => one.errors()), ...server.errors], []);
    console.log(`pictures: ${pictures}`);
  } finally {
    for (const one of screens) await one.close();
    for (const { resolve } of [thinks, ends, found, reported]) resolve({ say: "" });
    try { await server.close(context); } finally { await model.close(); }
  }
}
