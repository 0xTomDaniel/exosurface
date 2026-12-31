// A surface deleted while Exo works on it, with a second request waiting: what its open page then says and keeps, and that
// after Undo, after opening it and after a restart of the server Exo does nothing until a person asks. Then Exo itself tries
// to restore a surface. Real: Pi Roam's server, session worker and page, the plugin, Chromium, every press. Scripted: the model.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { storedAct, storedActs } from "../test/stored.ts";
import { areArchived, exoTries, runsWhatIsSaid } from "../test/support/exo-tries.ts";
import { ITS_LINES, makeSession, placeAndSession, putItinerary, RoamWindow, setModel, setStartApp, startRoam } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { picture } from "./picture.ts";
import { type Script, type ScriptedModel, scriptedModel, wordsOf } from "./scripted-model.ts";
import { holdBack, letGo } from "./surface-page.ts";

/** How long nothing may happen before the demo says that nothing does. */
const QUIET_MS = 5_000;
const FIRST = "Is it open on Monday?", SECOND = "Make it ten", LATE = "and the castle";

requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-trash-stops-demo-"));
  let answer: Script = () => new Promise<never>(() => undefined);
  let model: ScriptedModel | undefined;
  let starting: Promise<TestServer> | undefined;
  closing("the windows, the server, its data and the model", async () => {
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), () => model?.close(), () => rm(work, { recursive: true, force: true })]) ended.push(...(await Promise.allSettled([end()])));
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const scripted = model = await scriptedModel((request) => answer(request));
  const start = () => limited("Pi Roam's start", () => (starting = startRoam({ dataDir: join(work, "data") })));
  let server = await start();
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await setModel(server, tom, scripted.baseUrl);
  const mia = await person(server, { name: "Mia" }, context);
  const step = async <T>(what: string, look: () => Promise<T>): Promise<T> => {
    const seen = await limited(what, look);
    console.log(`  ok: ${what}`);
    return seen;
  };
  const until = async (is: () => boolean) => { while (!is()) await pause(20); };
  const requests = () => scripted.requests.length;
  const nothingHappens = async () => {
    const before = requests();
    await pause(QUIET_MS);
    assert.equal(requests(), before);
    console.log(`  ok: ${String(QUIET_MS / 1000)} s later: ${String(before)} request to the model in all, the one from before Delete`);
  };

  const window = await RoamWindow.signedIn(server, mia);
  await window.open();
  const { place } = placeAndSession(await limited("Mia's Home", () => window.surface()));
  const things = await thingsStore(server.host, context);
  const plan = await makeSession(things, place, "Plan", mia);
  const notes = await makeSession(things, place, "Notes", mia);
  await putItinerary(server, plan);
  await limited("the sidebar", () => window.listing("Home", "Notes", "Plan").catch(() => window.listing("Home", "Plan", "Notes")));
  const page = await RoamWindow.signedIn(server, mia);
  await page.open(`/at/w/${plan}`);
  await limited("the surface", () => page.says(...ITS_LINES));
  await step(`Mia comments "${FIRST}": Exo is at work on it`, async () => { await page.comment("Museum", FIRST); await until(() => requests() === 1); });
  await step(`she comments "${SECOND}": it waits behind the first`, async () => {
    await page.comment("Leave at nine", SECOND);
    await until(() => storedActs(server.dataDir, plan).filter(({ cause }) => storedAct(server.dataDir, plan, cause)?.["acceptedAt"] != null).length === 2);
  });
  await holdBack(page.browser);
  await page.browser.click(".exo-editor .sheet .b .txt");
  await page.type(LATE);
  console.log(`  She types "${LATE}", which does not reach the surface.`);

  const said = await step("in another window she deletes the surface", () => window.deleteSurface(plan));
  console.log(`      Exo says there: ${said}`);
  await letGo(page.browser);
  const saysSo = async () => {
    await page.inTrash(plan, /gone for good on (.+?)\. Its files/u.exec(said)?.[1] ?? assert.fail(said));
    await page.browser.wait(`[...document.querySelectorAll("[data-exo-trashed] .refused .said")].map((one) => one.textContent).join("") === ${JSON.stringify(LATE)}`);
    assert.equal(await page.browser.evaluate(`document.querySelectorAll(".sheet, [data-exo-trashed] :is(input, textarea, [contenteditable])").length`), 0);
  };
  await step("the page that has it open says so, with the late words to copy, and has nothing to write in", saysSo);
  await page.browser.reload();
  await step("reloaded, it says the same", saysSo);
  console.log((await page.browser.text("[data-exo-trashed]")).replace(/^/gmu, "      | "));
  await picture(page, "trash-open-page");
  for (const criterion of ["open-page", "late-words"]) console.log(`roam-home#acceptance-trash-${criterion}: ok`);

  await step("Undo: the surface is there again, in the open page too", async () => { await window.browser.click("[data-exo-undo]"); await page.inView(plan); await page.says(...ITS_LINES); });
  await nothingHappens();
  await RoamWindow.closeAll();
  await limited("the server's stop", () => server.stop(context));
  server = await start();
  console.log("The server was stopped and is on again.");
  const again = await RoamWindow.signedIn(server, mia);
  await again.open(`/at/w/${plan}`);
  await step("she opens it: all its lines are there, and both comments are shown as stopped", async () => {
    await again.says(...ITS_LINES);
    for (const [line, words] of [["Leave at nine", SECOND], ["Museum", FIRST]] as const) {
      await again.openComments(line);
      await again.browser.wait(`document.querySelector(".thread")?.innerText.includes(${JSON.stringify(words)}) && document.querySelector(".thread .failed button") !== null`);
      console.log(`      ${words} | ${await again.browser.text(".thread .failed")}`.replace(/\n/gu, " "));
    }
  });
  await picture(again, "trash-stopped");
  await nothingHappens();
  answer = () => ({ say: "" });
  await step("she presses Try again at the first: Exo is asked that one, and not the other", async () => {
    await again.browser.click(".thread .failed button");
    await until(() => requests() === 2);
    const told = wordsOf(scripted.requests[1]?.messages.findLast(({ role }) => role === "user") ?? { role: "" });
    assert.ok(told.includes(FIRST) && !told.includes(SECOND), told);
  });
  console.log("roam-home#acceptance-trash-exo-working: ok");

  await step("Mia deletes the surface Notes", () => again.deleteSurface(notes));
  answer = runsWhatIsSaid;
  const told = await step("Exo tries to restore it, and to archive, move and remove surfaces", () => exoTries({ server, model: scripted }, mia, plan, { other: notes }));
  for (const what of ["another's restore", "its own archive", "another's removal"]) {
    console.log(`      ${what}: ${told[what] ?? ""}`);
    assert.match(told[what] ?? "", /Only a person can/u);
  }
  assert.deepEqual(await areArchived(server, notes, plan), [true, false]);
  console.log("roam-home#acceptance-trash-exo: ok");
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log("trash-stops: ok");
});
