// #710: what the foot of a surface says about its model, in real browsers on a real Pi Roam server. That the model is silent is
// told here as the session's worker tells it after 3 minutes (way-back/silence.ts, whose own test is model-goes-on.test.ts).
import { after, it } from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationView } from "@earendil-works/pi-roam/v1/worker";
import { thingsStore, type Viewport, within } from "@earendil-works/pi-roam/v1/testing";
import { mainOf, TOOLS } from "../demo/estimate.ts";
import type { Answer } from "../demo/scripted-model.ts";
import { SurfaceModel } from "../way-back/contract.ts";
import { screenOf } from "./comments/screen.ts";
import { skip } from "./one-server.ts";
import { cursorIs, lineIs } from "./exo-presence.ts";
import { eventually } from "./rounds.ts";
import { exoOf, personAt } from "./support.ts";
import { foot, inserts, twoModels } from "./support/two-models.ts";

// Awaited here, so that the server's start and its first page, for which it builds the plugin's screen, are in no test's time.
const roam = await twoModels();
after(() => roam.close());
if (skip === false) await (await screenOf(roam.server, roam.tom, (await roam.surfaceOn("start")).session)).close();

const PHONE: Viewport = { width: 390, height: 844, phone: true };
/** Tells of the request that surface's Exo waits in now, as its worker does, whether the model is silent. */
async function silenceOf({ session }: Awaited<ReturnType<typeof roam.surfaceOn>>) {
  const worker = await roam.server.client(exoOf(session), context);
  const request = await (await roam.server.client(roam.tom, context)).root(async (ctx) => {
    const { view } = withTicks(await mainOf(session, ctx), "read") ?? {};
    assert.ok(view);
    const now = await until(view, (one) => one !== null, within("the turn", ctx)) as ConversationView;
    const { run } = now.docs["pi.live"] as { readonly run: { readonly taskId: number; readonly first: number } };
    return { round: run.first, task: run.taskId };
  }, context);
  return async (is: boolean) => (await worker.get(SurfaceModel, { session }, context)).silence({ ...request, is }, context);
}

void it("the foot of the page says that a model is silent, with one button for who may write there, also after a reload; two presses on two pages go on once", { skip }, async (t) => {
  const surface = await roam.surfaceOn("other");
  const [gina, held] = [await personAt(roam.server, "Gina"), Promise.withResolvers<Answer>()];
  const by = { kind: "person", person: roam.tom.person } as const;
  await (await thingsStore(roam.server.host, context)).setRole({ workspace: surface.session, party: { kind: "person", person: gina.person }, role: "viewer", source: by, by }, context);
  const pages = await Promise.all([screenOf(roam.server, roam.tom, surface.session), screenOf(roam.server, roam.tom, surface.session, PHONE), screenOf(roam.server, gina, surface.session)]);
  t.after(() => Promise.all(pages.map((page) => page.close())));
  const [wide, phone, reader] = pages;
  roam.answers["other"] = [inserts("one"), held.promise];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  await eventually("the request that is held", () => surface.asked().length === 2);
  const silence = await silenceOf(surface);
  await silence(true);
  const SILENT = "other has sent nothing for over 3 minutes.";
  await Promise.all([foot(wide, SILENT, "Go on with start"), foot(phone, SILENT, "Go on with start"), foot(reader, SILENT)]);
  await wide.reload();
  await foot(wide, SILENT, "Go on with start");
  await Promise.all([wide.click("Go on with start"), phone.click("Go on with start")]);
  await eventually("the request of the start model", () => surface.asked().length > 2);
  await silence(false);
  const WENT = "other sent nothing. Exo goes on with start, and stays on it here.";
  await Promise.all(pages.map((page) => foot(page, WENT, "Hide this")));
  await surface.ends("a");
  assert.deepEqual(surface.asked(), ["other", "other", "start", "start"]);
  await phone.click("Hide this");
  await Promise.all(pages.map((page) => foot(page)));
  held.resolve({ say: "" });
});

const [WORKS, WAITS] = ["Exo is working", "Waiting for its model"];
const reads: Answer = { run: `return await tools.${TOOLS}__read({ ref: "one" });` };

void it("shared-page#acceptance-live-line: while its model is silent the line says that Exo waits for it and nothing says that Exo writes or reads, also on a page opened then, at 1100 and 390 wide; once a press has the start model go on, both say again what Exo does", { skip }, async (t) => {
  const surface = await roam.surfaceOn("other");
  const pages: Awaited<ReturnType<typeof screenOf>>[] = [];
  t.after(() => Promise.all(pages.map((page) => page.close())));
  const both = async () => { pages.push(...await Promise.all([screenOf(roam.server, roam.tom, surface.session), screenOf(roam.server, roam.tom, surface.session, PHONE)])); };
  const say = (line: string, cursor: string) => Promise.all(pages.map(async (page) => { await lineIs(page, line, WORKS); await cursorIs(page, cursor, false); }));
  const [silent, goesOn] = [Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>()];
  t.after(() => { for (const { resolve } of [silent, goesOn]) resolve({ say: "" }); });
  roam.answers["other"] = [inserts("one"), silent.promise];
  roam.answers["start"] = [reads, goesOn.promise];
  await both();
  await surface.ask("b");
  await say("Writing on the surface", "one: Exo");
  const silence = await silenceOf(surface);
  await silence(true);
  await say(WAITS, "one, faded: Exo");
  await both();
  await say(WAITS, "one, faded: Exo");
  await pages[0]?.click("Go on with start");
  await eventually("the start model at work", () => surface.asked().length === 4);
  await silence(false);
  // What it reads begins at that line.
  await say("Reading the surface", "first: Exo is reading");
  goesOn.resolve({ say: "" });
  await Promise.all(pages.map((page) => lineIs(page, null, "Exo is at rest")));
});

void it("rule: a model that is tried again and stays silent is waited for; once it answers the line says what Exo does, and a silence whose end nobody told says nothing of a turn that is over", { skip }, async (t) => {
  const surface = await roam.surfaceOn("other");
  const page = await screenOf(roam.server, roam.tom, surface.session);
  t.after(() => page.close());
  const [first, second] = [Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>()];
  t.after(() => { for (const { resolve } of [first, second]) resolve({ say: "" }); });
  roam.answers["other"] = [inserts("one"), { away: "overloaded" }, first.promise, second.promise];
  await surface.ask("c");
  await lineIs(page, "Its model did not answer. Trying again", WORKS);
  const silence = await silenceOf(surface);
  await silence(true);
  await lineIs(page, WAITS, WORKS);
  first.resolve(reads);
  await eventually("the request after it", () => surface.asked().length === 4);
  await silence(false);
  await lineIs(page, "Reading the surface", WORKS);
  await silence(true);
  await lineIs(page, WAITS, WORKS);
  second.resolve({ say: "" });
  await lineIs(page, null, "Exo is at rest");
});
