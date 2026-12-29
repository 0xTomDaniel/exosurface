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
  /** One for each width: signed in to, it asks no more. */
  const server = async (name: string) => String((await make.makeThing({ kind: McpServerKind.name, name, input: { transport: { kind: "http", url: mcp.url } } }, context)).thing);
  const sizes = [[WIDE, "hotels", await server("hotels")], [NARROW, "more-hotels", await server("more-hotels")]] as const;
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
  const visit = async (size: typeof WIDE) => {
    const link = await machine.link();
    assert.ok(link);
    await page.size(size);
    await page.open(link);
    await page.wait(`!location.pathname.includes("sign-in")`);
    await page.open(new URL(link).origin + address);
    await page.wait(`document.querySelector('.b[data-id="hotel"] .txt')?.contentEditable === "plaintext-only"`);
  };
  const { says, open, press, closed, sheet, pressOn } = askedOn(page);
  const step = <T>(what: string, work: () => Promise<T>) => limited(what, work, { browser: page }, STEP_MS);
  /** What the page shows now, light and dark, where QC keeps a demo's proof. */
  const pictures = async (name: string) => {
    const proof = process.env["QC_SCREENSHOTS"];
    if (!proof) return;
    for (const colors of ["light", "dark"] as const) {
      await page.colorScheme(colors);
      // What moves in has come to rest.
      await page.evaluate("Promise.allSettled(document.getAnimations().filter((one) => one.effect?.getComputedTiming().endTime !== Infinity).map((one) => one.finished))");
      await page.screenshot(join(proof, `asks-${name}-${colors}.png`));
    }
    await page.colorScheme("light");
  };
  const rests = () => step("Exo at rest", () => page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`));
  const answers = async (words: string) => { await open(); await press(words); await closed(); };
  const hotelIs = (words: string) => step(`"${words}" on the surface`, () => page.wait(`document.querySelector('.b[data-id="hotel"] .txt').textContent === ${JSON.stringify(words)}`));
  const ASKS = `Exo asks you: Run: ${COMMAND}`;

  for (const [size, name, mcpServer] of sizes) {
    const width = String(size.width);
    /** All of it is done on the surface: the page never left it, and shows no chat. */
    const did = async (what: string) => {
      assert.deepEqual(await page.evaluate(`[location.pathname, document.querySelector("[data-exo-surface]") !== null, document.querySelector("[data-transcript]") === null]`), [address, true, true]);
      ok(`${width} wide: ${what}`);
    };
    const shown = async (which: string, words: string, whole: string) => {
      await step(`"${words}"`, () => says(words));
      await pictures(`${which}-bar-${width}`);
      await step("the question's sheet", open);
      assert.ok((await sheet()).includes(whole));
      await pictures(`${which}-sheet-${width}`);
    };
    await step("the surface", () => visit(size));
    await rests();
    plays(runs(COMMAND));
    await step("the press", () => pressOn("Book the hotel"));
    await shown("command", ASKS, COMMAND);
    await did(`a command waits for a yes: the bar says "${ASKS}", and the sheet has it whole`);
    await step("Close", async () => { await press("Close"); await closed(); });
    await step("the second press", () => pressOn("Find a hotel"));
    await step("what waits", () => says(`${ASKS} · 1 more request waits its turn.`));
    await did("an act behind it says that it waits");
    await step("the page anew", async () => { await visit(size); await says(`${ASKS} · 1 more request waits its turn.`); });
    await limited("Pi Roam to stop and start", async () => { await machine.stop(); await machine.start(); });
    await step("the surface after the restart", async () => { await visit(size); await says(`${ASKS} · 1 more request waits its turn.`); });
    await did("it says the same after a reload, and after Pi Roam stopped and started");
    await step("No, and what waited goes on", async () => { await answers("No"); await says("Exo can edit here. A purple edge marks its changes."); });
    for (const [answer, said] of [["No", "You answered No:"], ["Decline", "You declined:"]] as const) {
      await rests();
      plays(runs(COMMAND));
      await step("the press", async () => { await pressOn("Book the hotel"); await says(ASKS); await answers(answer); });
      await rests();
      await step("what became of it", () => says(`${said} Run: ${COMMAND}`));
      await pictures(`${answer.toLowerCase()}-bar-${width}`);
    }
    await did("after a no, and after Decline, the bar says so, and nothing of a change");
    const line = `Hotel: looking at ${width}`, NO = `You answered No: Run: ${COMMAND}`;
    const underReceipt = `document.querySelector(".thread .rec.asked")?.textContent === ${JSON.stringify(NO)}`;
    const pressNamed = async (name: string) => {
      const button = `[...document.querySelectorAll(".exo-editor button")].find((one) => (one.ariaLabel ?? one.textContent)?.startsWith(${JSON.stringify(name)}))`;
      await page.wait(`${button} !== undefined`);
      await page.evaluate(`${button}.click()`);
    };
    await rests();
    plays(writes("hotel", line), runs(COMMAND));
    await step("a comment", async () => {
      await pressNamed("Comment on Weekend in Rome");
      await page.wait(`document.querySelector(".thread textarea") !== null`);
      await page.evaluate(`document.querySelector(".thread textarea").focus()`);
      await page.call("Input.insertText", { text: "Find us a hotel and book it" });
      await pressNamed("Send comment");
      await says(ASKS);
    });
    await step("No", () => answers("No"));
    await rests();
    await step("the comment after the no", async () => {
      await visit(size);
      await pressNamed("Comments on Weekend in Rome");
      await page.wait(`document.querySelector(".thread .rec")?.textContent === "Done in under a minute" && ${underReceipt}`);
    });
    await pictures(`comment-after-no-${width}`);
    await did("the comment that asked says Done, for what Exo changed, and right under it that the command got a no, after a reload too");
    await step("Resolve", () => pressNamed("Resolve this thread"));

    plays(runs(COMMAND), writes("hotel", `Hotel: booked at ${width}`));
    await step("the press", async () => { await pressOn("Book the hotel"); await says(ASKS); await answers("Yes"); });
    await hotelIs(`Hotel: booked at ${width}`);
    await did("after a yes, given on the surface, the command runs and Exo goes on");

    const SIGN_IN = `Sign in to ${name}`, begun = mcp.begun();
    await rests();
    plays(asksSignIn(mcpServer), { say: "" });
    await step("the press", async () => { await pressOn("Find a hotel"); await says(`Exo asks you: ${SIGN_IN}`); });
    await rests();
    await step("Decline", async () => { await answers("Decline"); await says(`You declined: ${SIGN_IN}`); });
    assert.equal(mcp.begun(), begun);
    await did("a sign-in that is declined does not begin, and the bar says that it was declined");
    await rests();
    plays(asksSignIn(mcpServer), { say: "" }, writes("hotel", `Hotel: Made Up Inn at ${width}`));
    await step("the press", () => pressOn("Find a hotel"));
    await shown("sign-in", `Exo asks you: ${SIGN_IN}`, SIGN_IN);
    await did("Exo rests, and its sign-in still stands in the bar");
    await step("the sign-in", async () => { await press("Sign in"); await closed(); });
    await hotelIs(`Hotel: Made Up Inn at ${width}`);
    assert.equal(mcp.begun(), begun + 1);
    await step("what became of it", () => says(`You answered: ${SIGN_IN}`));
    await did("signed in from the surface, Exo goes on by itself");
  }
  assert.deepEqual(page.errors, []);
  console.log(`asks: ${String(checks)} checks passed`);
});
