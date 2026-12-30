// roam-home#acceptance-trash-exo-working: Delete in the middle of Exo's turn with a request waiting behind it; Restore, opening
// the surface and a restart of the server start nothing, until a person asks. In Exo's app in Chromium on Pi Roam's offline
// test server; only the model is scripted.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { type Answer, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { Trash } from "../home/trash/contract.ts";
import { ownPlacesOf, storedAct, storedActs } from "./stored.ts";
import { copyStoppingBefore, ITS_LINES, makeSession, placeAndSession, putItinerary, RoamWindow, setModel, setStartApp, startRoam } from "./support/roam-window.ts";

let server: TestServer;
let model: ScriptedModel;
let answer: () => Promise<Answer>;
before(async () => {
  model = await scriptedModel(() => answer());
  server = await startRoam({ dataDir: await mkdtemp(join(tmpdir(), "exo-data-")) });
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await setModel(server, tom, model.baseUrl);
});
after(async () => {
  try {
    await RoamWindow.closeAll();
    await server.close(context);
  } finally {
    await model.close();
  }
});
/** The server stops, and is on again; with `plugin` in this one's place. */
async function restarted(plugin?: string): Promise<void> {
  const { dataDir } = server;
  await server.stop(context);
  server = await startRoam({ dataDir, ...(plugin !== undefined && { plugin }) });
}
const never = () => new Promise<never>(() => undefined);
async function eventually(what: string, is: () => boolean | Promise<boolean>): Promise<void> {
  const end = Date.now() + 20_000;
  while (!(await is())) {
    assert.ok(Date.now() < end, `not within 20 s: ${what}`);
    await sleep(20);
  }
}

/** What the page says of both comments: why Exo is not at them, with the button that asks again. */
const STOPPED = "Exo stopped before it finished. What it already changed is still here.Try again";
/** What each comment is on, and says. */
const COMMENTS = { Museum: "Is it open on Monday?", "Leave at nine": "Make it ten" };

/** Mia's surface with Exo in the middle of a turn for her first comment, and her second waiting behind it. */
async function atWork(name: string) {
  answer = never;
  const earlier = model.requests.length;
  const mia = await person(server, { name }, context);
  const window = await RoamWindow.signedIn(server, mia);
  await window.open();
  const { place } = placeAndSession(await window.surface());
  const plan = await makeSession(await thingsStore(server.host, context), place, "Plan", mia);
  await putItinerary(server, plan);
  await window.listing("Home", "Plan");
  await window.choose(plan);
  await window.inView(plan);
  await window.says(...ITS_LINES);
  await window.comment("Museum", COMMENTS.Museum);
  await eventually("Exo's turn", () => model.requests.length === earlier + 1);
  await window.comment("Leave at nine", COMMENTS["Leave at nine"]);
  await eventually("the second to wait behind it", () => storedActs(server.dataDir, plan).filter(({ cause }) => storedAct(server.dataDir, plan, cause)?.["acceptedAt"] != null).length === 2);
  return { mia, window, plan, asked: () => model.requests.slice(earlier) };
}
/** Opens the surface and finds all of it there, Exo at rest, and both comments stopped, each with Try again. */
async function findsBothStopped(window: RoamWindow, plan: SessionId) {
  await window.open(`/at/w/${plan}`);
  await window.inView(plan);
  await window.says(...ITS_LINES);
  await window.marked();
  for (const [line, words] of Object.entries(COMMENTS)) {
    await window.openComments(line);
    await window.browser.wait(`document.querySelector(".thread")?.innerText.includes(${JSON.stringify(words)}) && document.querySelector(".thread .failed")?.textContent === ${JSON.stringify(STOPPED)}`);
  }
}

void it("roam-home#acceptance-trash-exo-working: after Undo in the middle of Exo's turn, and after a restart, Exo does nothing until a person asks again; both comments are shown as stopped", async () => {
  const { mia, window, plan, asked } = await atWork("Mia");
  await window.deleteSurface(plan);
  await window.undoDelete("Home", "Plan");
  await findsBothStopped(window, plan);
  await eventually("nothing left to stop", () => !ownPlacesOf(server.dataDir, plan).includes("trash-stops"));
  assert.equal(asked().length, 1, "the one of before Delete");

  await window.close();
  await restarted();
  const again = await RoamWindow.signedIn(server, mia);
  await findsBothStopped(again, plan);
  assert.equal(asked().length, 1);
  answer = () => Promise.resolve({ say: "" });
  await again.openComments("Museum");
  await again.browser.click(".thread .failed button");
  await eventually("Exo at work again", () => asked().length === 2);
  const told = wordsOf(asked()[1]?.messages.findLast(({ role }) => role === "user") ?? { role: "" });
  assert.ok(told.includes(COMMENTS.Museum), told);
  assert.ok(!told.includes(COMMENTS["Leave at nine"]), "the other one stays stopped");
  await again.browser.wait(`document.querySelector(".thread .failed") === null`);
  await again.close();
});

void it("roam-home#acceptance-trash-exo-working: a server that stops just after Restore, before anything of Exo's work is stopped, starts none of it when it is on again", async () => {
  const copy = await copyStoppingBefore("home/trash/store.ts", "      if (!record.wasArchived) stopSoon(record.session);");
  try {
    const { mia, window, plan, asked } = await atWork("Nia");
    await window.deleteSurface(plan);
    await window.close();
    await restarted(copy.dir);
    const trash = await (await server.client(mia, context)).get(Trash, {}, context);
    const [row] = await until(trash.surfaces, (rows) => rows.length === 1, within("the surface in Trash", context));
    trash.restore({ session: plan, deletion: row?.deletion ?? "" }, context).catch(() => undefined);
    await copy.stopped();
    copy.dieThere();
    assert.ok(ownPlacesOf(server.dataDir, plan).includes("trash-stops"), "nothing is stopped yet");
    await restarted();
    const again = await RoamWindow.signedIn(server, mia);
    await findsBothStopped(again, plan);
    await eventually("nothing left to stop", () => !ownPlacesOf(server.dataDir, plan).includes("trash-stops"));
    assert.equal(asked().length, 1);
  } finally {
    await copy.remove();
  }
});
