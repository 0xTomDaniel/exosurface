// What a person sees when they open Exo in Pi Roam (roam-home#acceptance-first), printed step by step and checked. Real:
// Pi Roam's server, sign-in and page, the plugin, Chromium. What is written on a surface: demo/new-surface.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { requireChromium } from "./chromium.ts";
import { TOOLS } from "./estimate.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { type ScriptedModel, scriptedModel } from "./scripted-model.ts";
import { NARROW, WIDE } from "./surface-page.ts";
import { editable } from "../test/applied-again.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf } from "../test/support.ts";
import { placeAndSession, RoamWindow, setStartApp, type Shown, startRoam } from "../test/support/roam-window.ts";
import { asksNothing, asksWhich, closeModels, openModels, pickModel, pickThinking, useIt } from "../test/support/choosing.ts";
import { addModel, needed, notNeeded, openSignIn, signIn, signInClosed } from "../test/support/sign-in.ts";

/** The longest all the steps take together. */
const STEPS_MS = 150_000;

function show(step: string, shown: Shown): Shown {
  console.log(`${step}\n  address: ${shown.address}\n  session: ${shown.session ?? "none in view"}`);
  console.log(`  sidebar: ${shown.sidebar.map((row) => `${row.name} [${row.icon ?? "no"} icon]${row.current ? " (in view)" : ""}`).join(", ") || "empty"}`);
  if (shown.problem !== null) console.log(`  Exo says: ${shown.problem}`);
  return shown;
}

function onlyHome(shown: Shown): void {
  assert.deepEqual(shown.sidebar, [{ name: "Home", icon: "home", current: true }], "the sidebar lists Home once, with its icon");
  assert.deepEqual(shown.roamScreens, [], "none of Pi Roam's own screens was drawn on the way");
}

/** Where QC keeps a demo's proof. */
const PROOF = process.env["QC_SCREENSHOTS"];
async function picture({ browser }: RoamWindow, name: string): Promise<void> {
  if (PROOF === undefined || PROOF === "") return;
  await browser.screenshot(join(PROOF, name));
  console.log(`  picture: ${join(PROOF, name)}`);
}
/** Pictures at both widths, in light and dark; `anew` is done at each width first. */
async function pictures(window: RoamWindow, name: string, anew: () => Promise<void> = () => Promise.resolve()): Promise<void> {
  if (PROOF === undefined || PROOF === "") return;
  for (const [width, viewport] of [["1100", WIDE], ["390", NARROW]] as const) {
    await window.browser.size(viewport);
    await anew();
    for (const colors of ["light", "dark"] as const) {
      await window.browser.colorScheme(colors);
      await picture(window, `roam-home-${name}-${width}-${colors}.png`);
    }
  }
  await window.browser.colorScheme("light");
  await window.browser.size(WIDE);
}

/** What Exo answers the first request with, on the surface. */
const HELLO = "Hello, I can answer now.";

/** From a fresh Exo without a model over the sign-in and the choice of a model to one that answers, on one page that is never loaded again (#833, #836). */
async function firstModel(server: TestServer, tom: PagePerson, window: RoamWindow, model: ScriptedModel): Promise<void> {
  const { session } = await window.surface();
  const { says, buttons } = await needed(window);
  console.log(`no model yet\n  Exo says: ${says.join(" ")}\n  button: ${buttons.join(", ")}`);
  assert.deepEqual(buttons, ["Sign in to a model"]);
  await pictures(window, "no-model");
  const file = join(server.dataDir, "models.json");
  await writeFile(file, JSON.stringify({ providers: { Acme: { api: "openai-completions", baseUrl: model.baseUrl, models: [{ id: "acme-one", contextWindow: 200_000, maxTokens: 8_000 }] } } }));
  await window.browser.wait(`document.querySelector("[data-exo-sign-in] a")?.innerText === "Sign in to Acme"`);
  console.log(`a provider is there, but not signed in, as when its sign-in ran out\n  Exo says: ${(await needed(window)).says.join(" ")}`);
  await pictures(window, "signed-out");
  await rm(file);
  await window.browser.wait(`document.querySelector("[data-exo-sign-in] button") !== null`);
  await openSignIn(window);
  console.log("its button pressed: Pi Roam's own sign-in, over the page");
  await pictures(window, "sign-in");
  await window.browser.click("[data-sheet-close]");
  await signInClosed(window);
  assert.equal(show("closed without signing in", await window.surface()).session, session, "the person is back on the same surface");
  await needed(window);
  await openSignIn(window);
  await signIn(window, model.baseUrl);
  await signInClosed(window);
  for (const id of ["dear-model", "scripted"]) await addModel(server, tom, id);
  await notNeeded(window);
  const asked = await asksWhich(window);
  console.log(`signed in\n  Exo asks: ${asked.says}\n  button: ${String(asked.button)}`);
  await pictures(window, "choose");
  await window.ask("Say hello.");
  await window.browser.wait(`document.querySelector(".doing p")?.textContent === "Exo waits for a model"`);
  assert.equal(model.requests.length, 0);
  console.log("asked to say hello before the choice: Exo waits for a model, and none was asked");
  await openModels(window);
  await pictures(window, "models", async () => {
    await closeModels(window);
    await openModels(window);
    // It fades in: the picture is of the list, not of the fade.
    await window.browser.wait(`document.getAnimations().every((one) => one.effect.getTiming().iterations === Infinity || one.playState !== "running")`);
  });
  await pickModel(window, "scripted");
  await pickThinking(window, "low");
  await pictures(window, "picked");
  await useIt(window);
  await asksNothing(window);
  assert.equal(show("chosen: nothing of it stands, without a reload", await window.surface()).session, session, "the same surface");
  await window.browser.wait(`document.querySelector("[data-exo-surface]").innerText.includes(${JSON.stringify(HELLO)})`);
  console.log(`the request that waited is answered\n  the model asked: ${String(model.requests[0]?.model)}\n  on the surface: ${HELLO}`);
  await pictures(window, "with-model");
}

/** What scrolls around the lines of the surface. */
const SCROLLER = `(() => {
  let one = document.querySelector(".exo-editor .sheet");
  while (one !== null && !["auto", "scroll"].includes(getComputedStyle(one).overflowY)) one = one.parentElement;
  return one ?? document.documentElement;
})()`;
/** The lines in sight and how far below the top of the window each stands. */
const IN_SIGHT = `[...document.querySelectorAll(".exo-editor .sheet .b > .ln > .txt")].map((one) => [one.textContent, Math.round(one.getBoundingClientRect().top)])
  .filter(([, top]) => top >= ${SCROLLER}.getBoundingClientRect().top && top < innerHeight)`;
/** New page code is applied while a person reads far down on a long surface, with the cursor in no line (#846). */
async function drawnAnew(server: TestServer, window: RoamWindow, plugins: Awaited<ReturnType<typeof editable>>): Promise<void> {
  const { browser } = window;
  const { session } = placeAndSession(await window.surface());
  const exo = await clientOf(server, exoOf(session), session);
  const days = Array.from({ length: 15 }, (_, n) => [`Day ${String(n + 1)}`, `Breakfast at ${String(7 + (n % 3))}`, "A walk by the river, and lunch where it is not too loud", "Back before it gets dark"]).flat();
  const added = await exo.act(...days.map((words, n) => insert(`day-${String(n)}`, n % 4 === 0 ? { type: "text", text: true, value: { as: "heading", level: 2 } } : plain, { "": words })));
  assert.ok(added.ok);
  const last = `document.querySelector('.b[data-id="day-${String(days.length - 1)}"] .txt')`;
  for (const [width, viewport] of [["1100", WIDE], ["390", NARROW]] as const) {
    await browser.size(viewport);
    await browser.wait(`${last} !== null`);
    await browser.evaluate(`document.activeElement?.blur(); ${SCROLLER}.scrollTop += document.querySelector('.b[data-id="day-28"]').getBoundingClientRect().top - 200`);
    const settled = () => browser.evaluate(`new Promise((done) => setTimeout(done, 1000))`);
    const both = async (when: string) => {
      for (const colors of ["light", "dark"] as const) {
        await browser.colorScheme(colors);
        await picture(window, `roam-home-drawn-anew-${width}-${colors}-${when}.png`);
      }
      await browser.colorScheme("light");
    };
    await settled();
    const before = await browser.evaluate<readonly (readonly [string, number])[]>(IN_SIGHT);
    await both("1-before");
    const made = await plugins.edit("page");
    await server.apply(context);
    await browser.wait(`document.querySelector(".exo-editor.${made}") !== null && ${last} !== null`);
    await settled();
    const after = await browser.evaluate<typeof before>(IN_SIGHT);
    await both("2-after");
    const said = (lines: typeof before) => `${String(lines.length)} lines, from "${String(lines[0]?.[0])}" at ${String(lines[0]?.[1])} to "${String(lines.at(-1)?.[0])}" at ${String(lines.at(-1)?.[1])}`;
    console.log(`a long surface read far down, ${width} wide, and new page code applied\n  in sight before: ${said(before)}\n  in sight after: ${said(after)}`);
    assert.ok(before.length > 5 && before.every(([words]) => words !== "Day 1"), "the person has scrolled down");
    assert.deepEqual(after, before, "the same lines at the same place");
  }
  await browser.size(WIDE);
}

async function play(server: TestServer, model: ScriptedModel, plugins: Awaited<ReturnType<typeof editable>>): Promise<void> {
  await setStartApp(server, await owner(server, context));
  const things = await thingsStore(server.host, context);
  // A made-up person: the machine's owner has the name of the account, which would stand in every picture.
  const tom = await person(server, { name: "Tom", in: [things.pi], role: "admin" }, context);
  const decoy = await things.makeWorkspace(
    { workspace: things.pi, kind: SessionWorkspace.name, name: "Home", input: {}, by: { kind: "person", person: tom.person } },
    context,
  );
  console.log(`decoy: another session named Home, made first\n  session: ${decoy}`);

  const window = await RoamWindow.signedIn(server, tom);
  await window.open();
  const first = show("first open of /", await window.surface());
  onlyHome(first);
  await picture(window, "roam-home.png");
  assert.notEqual(first.session, decoy, "the decoy is not taken for Home");
  await firstModel(server, tom, window, model);
  await window.close();

  const again = await RoamWindow.signedIn(server, tom);
  await again.open();
  assert.deepEqual(show("closed, then / opened again", await again.surface()), first, "the same Home");
  await again.close();

  const mia = await person(server, { name: "Mia" }, context);
  const [one, two] = await Promise.all([RoamWindow.signedIn(server, mia), RoamWindow.signedIn(server, mia)]);
  await Promise.all([one.open(), two.open()]);
  const left = show("another person's first open, two windows at once: window 1", await one.surface());
  const right = show("window 2", await two.surface());
  onlyHome(left);
  assert.deepEqual(right, left, "both windows show one Home");
  assert.notEqual(left.session, first.session, "each person has a Home of their own");
  await two.close();

  const { place, session } = placeAndSession(left);
  await things.setArchived({ workspace: session, parent: place, archived: true }, context);
  await one.open();
  const unreadable = show("her Home archived, / opened again", await one.problem());
  assert.match(unreadable.problem ?? "", /can't read your Home/u);
  assert.equal(unreadable.session, null, "no other Home in its stead");
  await things.setArchived({ workspace: session, parent: place, archived: false }, context);
  await one.open();
  assert.equal(show("restored, / opened again", await one.surface()).session, left.session, "the same Home as before");
  await drawnAnew(server, one, plugins);
  await one.close();
  assert.deepEqual(server.errors, []);
}

requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-home-demo-"));
  // A copy, whose page code can be changed.
  const plugins = await editable();
  let starting: Promise<TestServer> | undefined;
  const answers = [{ run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "hello", type: "text", value: { as: "plain" }, words: { "": ${JSON.stringify(HELLO)} } }] });` }];
  const model = await scriptedModel(() => answers.shift() ?? { say: "" });
  closing("the windows, the server and its data", async () => {
    // Each is tried, also when one before it failed.
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), () => model.close(), () => plugins.remove(), () => rm(work, { recursive: true, force: true })]) {
      ended.push(...(await Promise.allSettled([end()])));
    }
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const server = await limited("Pi Roam's start", () => (starting = startRoam({ plugin: plugins.folder, everything: true, dataDir: join(work, "data") })));
  await limited("the demo's steps", () => play(server, model, plugins), undefined, STEPS_MS);
  console.log("home: ok");
});
