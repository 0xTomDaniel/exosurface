// #710: what the foot of a surface says about its model, in real browsers on a real Pi Roam server. That the model is silent is
// told here as the session's worker tells it after 3 minutes (way-back/silence.ts, whose own test is model-goes-on.test.ts).
import { after, it } from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationView } from "@earendil-works/pi-roam/v1/worker";
import { thingsStore, type Viewport, within } from "@earendil-works/pi-roam/v1/testing";
import { mainOf } from "../demo/estimate.ts";
import type { Answer } from "../demo/scripted-model.ts";
import { SurfaceModel } from "../way-back/contract.ts";
import { screenOf } from "./comments/screen.ts";
import { skip } from "./one-server.ts";
import { eventually } from "./rounds.ts";
import { exoOf, personAt } from "./support.ts";
import { inserts, twoModels } from "./support/two-models.ts";

// Awaited here, so that the server's start and its first page, for which it builds the plugin's screen, are in no test's time.
const roam = await twoModels();
after(() => roam.close());
if (skip === false) await (await screenOf(roam.server, roam.tom, (await roam.surfaceOn("start")).session)).close();

/** Waits until the foot says just this about the surface's model, and has these buttons for it. */
const foot = ({ wait }: Awaited<ReturnType<typeof screenOf>>, ...said: readonly string[]) =>
  wait(`JSON.stringify([...document.querySelectorAll(".foot .answered")].flatMap((row) => [row.querySelector("[role=status]").textContent, ...[...row.querySelectorAll("button")].map((one) => one.ariaLabel ?? one.textContent)])) === ${JSON.stringify(JSON.stringify(said))}`);
void it("the foot of the page says that a model is silent, with one button for who may write there, also after a reload; two presses on two pages go on once", { skip }, async (t) => {
  const surface = await roam.surfaceOn("other");
  const [gina, held] = [await personAt(roam.server, "Gina"), Promise.withResolvers<Answer>()];
  const by = { kind: "person", person: roam.tom.person } as const;
  await (await thingsStore(roam.server.host, context)).setRole({ workspace: surface.session, party: { kind: "person", person: gina.person }, role: "viewer", source: by, by }, context);
  const PHONE: Viewport = { width: 390, height: 844, phone: true };
  const pages = await Promise.all([screenOf(roam.server, roam.tom, surface.session), screenOf(roam.server, roam.tom, surface.session, PHONE), screenOf(roam.server, gina, surface.session)]);
  t.after(() => Promise.all(pages.map((page) => page.close())));
  const [wide, phone, reader] = pages;
  roam.answers["other"] = [inserts("one"), held.promise];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  const worker = await roam.server.client(exoOf(surface.session), context);
  await eventually("the request that is held", () => surface.asked().length === 2);
  const request = await (await roam.server.client(roam.tom, context)).root(async (ctx) => {
    const { view } = withTicks(await mainOf(surface.session, ctx), "read") ?? {};
    assert.ok(view);
    const now = await until(view, (one) => one !== null, within("the turn", ctx)) as ConversationView;
    const { run } = now.docs["pi.live"] as { readonly run: { readonly taskId: number; readonly first: number } };
    return { round: run.first, task: run.taskId };
  }, context);
  const silence = async (is: boolean) => (await worker.get(SurfaceModel, { session: surface.session }, context)).silence({ ...request, is }, context);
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

