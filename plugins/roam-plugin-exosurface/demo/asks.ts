// A person answers on the surface what Exo asks (#687), printed step by step and checked. Real: Pi Roam by its own command with its
// supervisor, its question, sheet and answers, its command tool, the plugin and Chromium. Made up: the plugin that asks before a
// command, the MCP server and its sign-in. Scripted: the model.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, idOf, PI_WORKSPACE, ThingsList, until, withTicks, Workspace } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { Browser, targetPath, within } from "@earendil-works/pi-roam/v1/testing";
import { MyHome } from "../home/contract.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf } from "../test/support.ts";
import { askedOn, askingPlugin, asksSignIn, hotels, runs, writes } from "./made-up-questions.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { machineAt } from "./own-roam.ts";
import { PLUGIN_FOLDER } from "./plugin-folder.ts";
import { type Answer, scriptedModel } from "./scripted-model.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const STEP_MS = 40_000;
const COMMAND = "touch booking-for-two-nights-in-the-old-town.txt";
let checks = 0;
const ok = (what: string) => { console.log(`ok ${String(++checks)}: ${what}`); };

runDemo(async () => {
  requireChromium();
  const folder = await mkdtemp(join(tmpdir(), "exosurface-asks-home-"));
  const next: Answer[] = [];
  const plays = (...answers: readonly Answer[]) => { next.splice(0, next.length, ...answers); };
  const model = await scriptedModel(() => next.shift() ?? { say: "" });
  const mcp = await hotels();
  const { plugin, remove } = await askingPlugin();
  const machine = await machineAt(join(folder, "home"), {
    "pi.json": { plugins: { sources: [PLUGIN_FOLDER, plugin] } },
    "models.json": { providers: { scripted: { api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline", models: [{ id: "scripted", contextWindow: 200_000, maxTokens: 8_000 }] } } },
  });
  let browser: Browser | undefined;
  closing("Pi Roam, its browser and what is made up", async () => {
    try {
      await browser?.close();
      await machine.stop();
    } finally {
      await Promise.all([model.close(), mcp.close(), remove()]);
      await rm(folder, { recursive: true, force: true });
    }
  });
  const roam = await limited("Pi Roam to start", () => machine.start());
  const host = await roam.client(roam.owner, context);
  const { list } = await host.get(ThingsList, { workspace: PI_WORKSPACE, kind: CompatibleKind.name, from: "" }, context);
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the scripted model", context))).rows;
  const provider = row && idOf(CompatibleKind, row);
  const pi = await host.get(Workspace, { workspace: PI_WORKSPACE }, context);
  const make = withTicks(pi, "make");
  assert.ok(provider && make);
  const { thing } = await make.makeThing({ kind: McpServerKind.name, name: "hotels", input: { transport: { kind: "http", url: mcp.url } } }, context);
  const mine = await host.get(MyHome, {}, context);
  const { session } = await mine.newSurface({ act: "one", model: { provider, model: "scripted" as ModelId, thinking: "off" } }, context);
  assert.ok(session !== null);
  const button = (ref: string, label: string) => insert(ref, { type: "button", text: true, value: { action: ref, sends: [], look: "primary" } }, { "": label });
  const doc = await clientOf(roam, roam.owner, session);
  assert.ok((await doc.act(insert("title", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Weekend in Rome" }), insert("hotel", plain, { "": "Hotel: none yet" }), button("book", "Book the hotel"), button("find", "Find a hotel"))).ok);
  await mine.opened({ session }, context);
  const place = await until(mine.place, (one) => one !== null, within("the person's place", context));
  const info = await until(pi.info, (one) => one.present, within("Pi's workspace", context));
  assert.ok(place !== null && info.present);
  const address = targetPath([info.workspace, place, session], { kind: "workspace", workspace: session });

  const page = (browser = await Browser.start());
  /** Signs in by a new link of Pi Roam's own and opens the surface. */
  const visit = async () => {
    const link = await machine.link();
    assert.ok(link);
    await page.size(WIDE);
    await page.open(link);
    await page.wait(`!location.pathname.includes("sign-in")`);
    await page.open(new URL(link).origin + address);
    await page.wait(`document.querySelector('.b[data-id="hotel"] .txt')?.contentEditable === "plaintext-only"`);
  };
  const { says, open, press, closed, sheet, pressOn } = askedOn(page);
  const step = <T>(what: string, work: () => Promise<T>) => limited(what, work, { browser: page }, STEP_MS);
  /** The bar and the open sheet at both widths, light and dark, where QC keeps a demo's proof. */
  const pictures = async (name: string) => {
    const proof = process.env["QC_SCREENSHOTS"];
    if (!proof) return;
    for (const size of [WIDE, NARROW]) for (const colors of ["light", "dark"] as const) {
      await page.size(size);
      await page.colorScheme(colors);
      // What moves in has come to rest.
      await page.evaluate("Promise.allSettled(document.getAnimations().filter((one) => one.effect?.getComputedTiming().endTime !== Infinity).map((one) => one.finished))");
      await page.screenshot(join(proof, `asks-${name}-${String(size.width)}-${colors}.png`));
    }
    await page.size(WIDE);
    await page.colorScheme("light");
  };
  const shown = async (name: string, words: string, whole: string) => {
    await step(`"${words}"`, () => says(words));
    await pictures(`${name}-bar`);
    await step("the question's sheet", open);
    assert.ok((await sheet()).includes(whole));
    await pictures(`${name}-sheet`);
  };

  await step("the surface", visit);
  plays(runs(COMMAND));
  await step("the press", () => pressOn("Book the hotel"));
  const ASKS = `Exo asks you: Run: ${COMMAND}`;
  await shown("command", ASKS, COMMAND);
  ok(`a command waits for a yes: the bar says "${ASKS}", and the sheet has it whole`);
  await step("Close", async () => { await press("Close"); await closed(); });
  await step("the second press", () => pressOn("Find a hotel"));
  await step("what waits", () => says(`${ASKS} · 1 more request waits its turn.`));
  ok("an act behind it says that it waits");
  await step("the page anew", async () => { await visit(); await says(`${ASKS} · 1 more request waits its turn.`); });
  await limited("Pi Roam to stop and start", async () => { await machine.stop(); await machine.start(); });
  await step("the surface after the restart", async () => { await visit(); await says(`${ASKS} · 1 more request waits its turn.`); });
  ok("it says the same after a reload, and after Pi Roam stopped and started");
  const rests = () => step("Exo at rest", () => page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`));
  const answers = async (words: string) => { await open(); await press(words); await closed(); };
  await step("No, and what waited goes on", async () => { await answers("No"); await says("Exo can edit here. A purple edge marks its changes."); });
  await rests();
  plays(runs(COMMAND));
  await step("the press", async () => { await pressOn("Book the hotel"); await says(ASKS); await answers("No"); });
  await rests();
  await step("what became of it", () => says(`You answered No: Run: ${COMMAND}`));
  await pictures("no-bar");
  ok("after a no the bar says so, and nothing of a change");

  plays(runs(COMMAND), writes("hotel", "Hotel: booked"));
  await step("the press", async () => { await pressOn("Book the hotel"); await says(ASKS); await answers("Yes"); });
  await step("the hotel on the surface", () => page.wait(`document.querySelector('.b[data-id="hotel"] .txt').textContent === "Hotel: booked"`));
  ok("after a yes, given on the surface, the command runs and Exo goes on");

  await rests();
  plays(asksSignIn(String(thing)), { say: "" }, writes("hotel", "Hotel: Made Up Inn"));
  await step("the press", () => pressOn("Find a hotel"));
  await shown("sign-in", "Exo asks you: Sign in to hotels", "Sign in to hotels");
  ok("Exo rests, and its sign-in still stands in the bar");
  await step("the sign-in", async () => { await press("Sign in"); await closed(); });
  await step("the hotel on the surface", () => page.wait(`document.querySelector('.b[data-id="hotel"] .txt').textContent === "Hotel: Made Up Inn"`));
  assert.equal(mcp.begun(), 1);
  await step("what became of it", () => says("You answered: Sign in to hotels"));
  ok("signed in from the surface, Exo goes on by itself");
  assert.deepEqual(page.errors, []);
  console.log(`asks: ${String(checks)} checks passed`);
});
