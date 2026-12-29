// #710: a surface whose model fails, or says nothing for too long, goes on with the start model and stays on it. At the calls a
// page and Exo make, on Pi Roam's offline test server with real session workers; only the models are scripted, and a copy of
// the plugin takes half a second for too long.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../demo/estimate.ts";
import { follow, words } from "../demo/report-follower.ts";
import type { Answer } from "../demo/scripted-model.ts";
import { eventually } from "./rounds.ts";
import { PACKAGE, pluginsWith } from "./start-server.ts";
import { providerOf } from "./support/compaction.ts";
import { inserts, isOver, twoModels } from "./support/two-models.ts";

let roam: Awaited<ReturnType<typeof twoModels>>;
before(async () => {
  const folder = await pluginsWith({});
  await writeFile(join(folder, PACKAGE, "way-back/silent-ms.ts"), "export const SILENT_MS = 500;\n");
  roam = await twoModels(folder);
});
after(() => roam.close());

const NO: Answer = { refuse: "No such model." };

void it("a turn whose model fails after a change ends well with the start model, which the surface says and stays on", async () => {
  const surface = await roam.surfaceOn("other");
  const page = await follow(roam.server, roam.tom, surface.session);
  roam.answers["other"] = [inserts("one"), NO];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  assert.deepEqual(words(await page.hears("the end", isOver("a"))), ["done"]);
  assert.ok(page.heard.every((now) => !words(now).some((word) => word.startsWith("failed"))), "it was never told as failed");
  assert.deepEqual(surface.asked(), ["other", "other", "start", "start"]);
  assert.deepEqual(await surface.lines(), ["one", "two"]);
  assert.deepEqual(await surface.told(), [{ why: "failed", from: "other", to: "start" }]);
  await surface.ask("b");
  await surface.ends("b");
  assert.deepEqual(surface.asked().slice(4), ["start"]);
});

void it("a model that is no longer in the Pi's list leaves no surface without Exo", async () => {
  const surface = await roam.surfaceOn("other");
  await roam.offers("start");
  try {
    await roam.server.host.root(async (ctx) => {
      const { pi } = await thingsStore(roam.server.host, context);
      const models = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
      await eventually("the list without it", async () => !(await models.list?.({}, ctx) ?? []).some((row) => row.models.some((one) => one.model === "other")));
    }, context);
    roam.answers["start"] = [inserts("one")];
    await surface.ask("a");
    assert.deepEqual(words(await surface.ends("a")), ["done"]);
    assert.deepEqual(surface.asked(), ["start", "start"]);
    assert.deepEqual(await surface.told(), [{ why: "failed", from: "other", to: "start" }]);
  } finally {
    await roam.offers("other", "start");
    await providerOf(roam.server, "other");
  }
});

void it("a start model that fails too is told as it always was, and is not tried a third time", async () => {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [NO];
  roam.answers["start"] = [NO];
  await surface.ask("a");
  assert.deepEqual(words(await surface.ends("a")), ["failed: broke"]);
  assert.deepEqual(surface.asked(), ["other", "start"]);
  roam.answers["start"] = [NO];
  await surface.ask("b");
  assert.deepEqual(words(await surface.ends("b")).at(-1), "failed: broke");
  assert.deepEqual(surface.asked(), ["other", "start", "start"]);
});

void it("a silent model is told, and one press of a person ends its request and goes on with the start model, once", async () => {
  const surface = await roam.surfaceOn("other");
  const { promise, resolve } = Promise.withResolvers<Answer>();
  roam.answers["other"] = [inserts("one"), promise];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  const held = await surface.held();
  const silent = await until(held.silent, (now) => now !== null, within("the silence", context));
  assert.deepEqual({ from: silent?.from, to: silent?.to }, { from: "other", to: "start" });
  assert.deepEqual(surface.asked(), ["other", "other"]);
  const task = silent?.task ?? 0;
  assert.deepEqual((await Promise.all([held.goOn({ task }, context), held.goOn({ task }, context)])).map(({ went }) => went).sort(), [false, true]);
  await until(held.silent, (now) => now === null, within("the end of the silence", context));
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  resolve({ say: "Too late." });
  assert.deepEqual(surface.asked(), ["other", "other", "start", "start"]);
  assert.deepEqual(await surface.lines(), ["one", "two"]);
  assert.deepEqual(await surface.told(), [{ why: "silent", from: "other", to: "start" }]);
  assert.deepEqual(await held.goOn({ task }, context), { went: false });
});

void it("a silent start model is tried again by a press, and one that begins to answer is silent no more", async () => {
  const surface = await roam.surfaceOn("start");
  const [first, second] = [Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>()];
  roam.answers["start"] = [first.promise, second.promise];
  await surface.ask("a");
  const held = await surface.held();
  const silent = await until(held.silent, (now) => now !== null, within("the silence", context));
  assert.equal(silent?.from, silent?.to);
  assert.deepEqual(await held.goOn({ task: silent?.task ?? 0 }, context), { went: true });
  await until(held.silent, (now) => now !== null && now.task !== silent?.task, within("the second silence", context));
  second.resolve(inserts("one"));
  await until(held.silent, (now) => now === null, within("the end of the silence", context));
  await surface.ends("a");
  assert.deepEqual(await surface.lines(), ["one"]);
  first.resolve({ say: "" });
});

void it("the tries Pi Roam makes by itself count as one silence", async () => {
  const surface = await roam.surfaceOn("other");
  const { promise, resolve } = Promise.withResolvers<Answer>();
  roam.answers["other"] = [{ refuse: "Too busy.", status: 503 }, promise];
  const held = await surface.held();
  const heard: (number | undefined)[] = [];
  until(held.silent, (now) => { if (heard.at(-1) !== now?.task) heard.push(now?.task); return false; }, context).catch(() => undefined);
  await surface.ask("a");
  await eventually("the second try", () => surface.asked().length === 2);
  const silent = await until(held.silent, (now) => now !== null, within("the silence", context));
  resolve({ say: "" });
  await surface.ends("a");
  await until(held.silent, (now) => now === null, within("the end of the silence", context));
  assert.deepEqual(heard, [undefined, silent?.task, undefined].slice(heard[0] === undefined ? 0 : 1));
  assert.deepEqual(surface.asked(), ["other", "other"]);
});

void it("a tool at work is no silent model", async () => {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [{ run: `for (let left = 160; left > 0; left -= 1) await tools.${TOOLS}__read({}); return 1;` }];
  const held = await surface.held();
  const heard: unknown[] = [];
  until(held.silent, (now) => { heard.push(now); return false; }, context).catch(() => undefined);
  const from = Date.now();
  await surface.ask("a");
  await surface.ends("a");
  assert.ok(Date.now() - from > 1_000, "the tool was at work for longer than a silence");
  assert.deepEqual(surface.asked(), ["other", "other"]);
  assert.deepEqual([...new Set(heard)], [null]);
});

void it("a turn whose worker dies as its model fails goes on all the same, and what the surface says outlives a restart until it is hidden", async () => {
  const surface = await roam.surfaceOn("other");
  const { promise, resolve } = Promise.withResolvers<Answer>();
  roam.answers["other"] = [inserts("one"), promise, NO, NO];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  await eventually("the second request", () => surface.asked().length === 2);
  resolve(NO);
  const now = (await roam.server.workers(context))[surface.session];
  assert.ok(now?.status === "running");
  process.kill(now.pid, "SIGKILL");
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  assert.deepEqual(await surface.lines(), ["one", "two"]);
  await roam.restart();
  const held = await surface.held();
  const [line] = await until(held.lines, (lines) => lines.length > 0, within("the line", context));
  assert.deepEqual({ why: line?.why, from: line?.from, to: line?.to }, { why: "failed", from: "other", to: "start" });
  await held.hide({ id: line?.id ?? "" }, context);
  await until(held.lines, (lines) => lines.length === 0, within("the line to go", context));
});
