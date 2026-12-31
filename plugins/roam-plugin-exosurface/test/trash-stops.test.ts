// roam-home#acceptance-trash-exo-working: Delete in the middle of Exo's turn with a request waiting behind it; Restore, opening
// the surface and a restart of the server start nothing, until a person asks. In Exo's app in Chromium on Pi Roam's offline
// test server; only the model is scripted.
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { type Answer, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { limited } from "../demo/limits.ts";
import { Trash } from "../home/trash/contract.ts";
import { ownPlacesOf, storedAct, storedActs } from "./stored.ts";
import { copyStoppingBefore, ITS_LINES, makeSession, moving, placeAndSession, putItinerary, RoamWindow, setModel, setStartApp, startRoam } from "./support/roam-window.ts";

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

/** Mia's surface "Plan", open in her window. */
async function planOf(name: string) {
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
  return { mia, window, place, plan };
}
/** What each request to the model was last told by a person's act. */
const lastTold = (requests: ScriptedModel["requests"]) => requests.map(({ messages }) => wordsOf(messages.findLast(({ role }) => role === "user") ?? { role: "" }));

/** Mia's surface with Exo in the middle of a turn for her first comment, and her second waiting behind it. */
async function atWork(name: string) {
  answer = never;
  const earlier = model.requests.length;
  const { mia, window, place, plan } = await planOf(name);
  await window.comment("Museum", COMMENTS.Museum);
  await eventually("Exo's turn", () => model.requests.length === earlier + 1);
  await window.comment("Leave at nine", COMMENTS["Leave at nine"]);
  await eventually("the second to wait behind it", () => storedActs(server.dataDir, plan).filter(({ cause }) => storedAct(server.dataDir, plan, cause)?.["acceptedAt"] != null).length === 2);
  return { mia, window, place, plan, asked: () => model.requests.slice(earlier) };
}
/** Opens the surface and finds all of it there, Exo at rest, and both comments stopped, each with Try again. */
async function findsBothStopped(window: RoamWindow, plan: SessionId) {
  // Pi Roam's own waits have no limit: a red says what it waited for.
  const soon = <T>(what: string, work: () => Promise<T>) => limited(what, work, window);
  await soon("Plan in view", async () => { await window.open(`/at/w/${plan}`); await window.inView(plan); });
  await soon("the lines of Plan", () => window.says(...ITS_LINES));
  await soon("no row marked as working", () => window.marked());
  for (const [line, words] of Object.entries(COMMENTS)) {
    await soon(`the comments on ${line}`, () => window.openComments(line));
    await soon(`the comment on ${line} shown as stopped`, () => window.browser.wait(`document.querySelector(".thread")?.innerText.includes(${JSON.stringify(words)}) && document.querySelector(".thread .failed")?.textContent === ${JSON.stringify(STOPPED)}`));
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
  const copy = await copyStoppingBefore("home/trash/store.ts", "          if (isBack) await root(");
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

void it("rule: a surface restored in Pi Roam's own Archive, with no Trash looked at, keeps Exo's old work stopped, and what a person then asks reaches Exo within seconds", async () => {
  const { mia, window, place, plan, asked } = await atWork("Ada");
  await window.deleteSurface(plan);
  // Nobody looks at Trash from here on.
  await window.close();
  await moving(server, mia, place, (move, ctx) => move.archiveWorkspace({ workspace: plan, archived: false }, ctx));
  const again = await RoamWindow.signedIn(server, mia);
  await findsBothStopped(again, plan);
  assert.equal(asked().length, 1, "the one of before Delete");
  answer = () => Promise.resolve({ say: "" });
  await again.openComments("Museum");
  await again.browser.click(".thread .failed button");
  await eventually("Exo at work again", () => asked().length > 1);
  const [, told = ""] = lastTold(asked());
  assert.ok(told.includes(COMMENTS.Museum) && !told.includes(COMMENTS["Leave at nine"]), told);
  await again.close();
});

void it("rule: a surface restored in Pi Roam's own Archive shows Exo at work no more, though nobody opens it or Trash and no worker was left of before", async () => {
  const { mia, window, place, plan, asked } = await atWork("Ida");
  await window.deleteSurface(plan);
  await window.close();
  // As the surface went, a new worker began to start for whoever watched Exo's turn. Restored while that is under way, it would do.
  await eventually("no worker of the surface, and none that starts", async () => (await server.workers(context))[plan] === undefined);
  await moving(server, mia, place, (move, ctx) => move.archiveWorkspace({ workspace: plan, archived: false }, ctx));
  await eventually("the old work to be stopped", () => !ownPlacesOf(server.dataDir, plan).includes("trash-stops"));
  const again = await RoamWindow.signedIn(server, mia);
  await again.open();
  await limited("Home and Plan in the sidebar", () => again.listing("Home", "Plan"));
  await limited("no row marked as working", () => again.marked());
  assert.equal(asked().length, 1, "the one of before Delete");
  await again.close();
});

void it("rule: a turn that is called off just before our hook holds it is over, and the stop with it", async () => {
  const copy = await copyStoppingBefore("home/trash/worker.ts");
  try {
    // The order that is rare, for certain: nothing is stopped until Pi Roam has taken the old turn up, and that comes to the hook called off.
    const file = join(copy.dir, "roam-plugin-exosurface/home/trash/worker.ts");
    let code = await readFile(file, "utf8");
    for (const [from, to] of [
      ["if (open !== undefined) await stopAll(", "if (open !== undefined) await takenUp.promise; if (open !== undefined) await stopAll("],
      ["beforeRequest: (_request, _api, context) => waits(context)", `beforeRequest: async (_request, _api, context) => {
        takenUp.resolve(undefined);
        while (!context.abortSignal.aborted) await new Promise((done) => setTimeout(done, 5));
        return waits(context);
      }`],
    ] as const) {
      assert.equal(code.split(from).length, 2, from);
      code = code.replace(from, () => to);
    }
    await writeFile(file, `${code}\nconst takenUp = Promise.withResolvers();\n`);
    const { mia, window, place, plan, asked } = await atWork("Ola");
    await window.deleteSurface(plan);
    await window.close();
    await restarted(copy.dir);
    await moving(server, mia, place, (move, ctx) => move.archiveWorkspace({ workspace: plan, archived: false }, ctx));
    // Pi Roam takes a turn up after 10 s, though its worker is not ready.
    await eventually("the old work to be stopped", () => !ownPlacesOf(server.dataDir, plan).includes("trash-stops"));
    await restarted();
    const again = await RoamWindow.signedIn(server, mia);
    await findsBothStopped(again, plan);
    assert.equal(asked().length, 1, "the one of before Delete");
    await again.close();
  } finally {
    await copy.remove();
  }
});

void it("rule: a turn that is over before it is saved that Pi Roam took its act holds nothing back: the act behind it reaches Exo, and the first is asked once", async () => {
  const copy = await copyStoppingBefore("dispatch.ts", "        if (passed.dropped === undefined) await firstWords(row, ctx);");
  try {
    await restarted(copy.dir);
    const { window, plan } = await planOf("Eve");
    const earlier = model.requests.length;
    const askedFor = (words: string) => lastTold(model.requests.slice(earlier)).filter((told) => told.includes(words)).length;
    const isOver = (words: string) => storedActs(server.dataDir, plan).some(({ cause }) => { const act = storedAct(server.dataDir, plan, cause); return String(act?.["text"]).includes(words) && act?.["endedAt"] != null; });
    answer = () => Promise.resolve({ say: "" });
    await window.comment("Museum", COMMENTS.Museum);
    await copy.stopped();
    await eventually("the first turn to be over", () => isOver(COMMENTS.Museum));
    const once = askedFor(COMMENTS.Museum);
    await window.comment("Leave at nine", COMMENTS["Leave at nine"]);
    copy.goOn();
    await eventually("the second to be answered", () => isOver(COMMENTS["Leave at nine"]));
    assert.ok(askedFor(COMMENTS["Leave at nine"]) > 0);
    assert.equal(askedFor(COMMENTS.Museum), once);
    await window.close();
    await restarted();
  } finally {
    await copy.remove();
  }
});
