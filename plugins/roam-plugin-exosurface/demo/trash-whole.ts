// Trash gives a surface back whole, to everyone who may restore it. Mia's surfaces, one shared with Leo, one deleted by Tom, who
// owns the Pi; at 1100 pixels wide by keyboard alone, at 390 by touch alone. Real: Pi Roam's server and page, the plugin,
// Chromium, every press. Set by the demo: the clock, what stands on the surfaces, and a Home that lies archived.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { ArchivedList, BACKGROUND_CONTEXT as context, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { HomeKeeperKind } from "../home/stays/contract.ts";
import { Trash } from "../home/trash/contract.ts";
import { filled, gone } from "../test/removal.ts";
import { archive, ITS_VALUES, livesIn, makeSession, placeAndSession, putItinerary, RoamWindow, setStartApp, share, startRoam, thingOf } from "../test/support/roam-window.ts";
import { serverClock } from "../test/support/server-clock.ts";
import { trashHands, wholeSurface } from "../test/support/trash-hands.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { picture } from "./picture.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const HOUR = 3_600_000;
const START = Date.UTC(2027, 0, 4, 9, 30);
const spaceOf = (session: SessionId) => session as string as WorkspaceId;

requireChromium();
runDemo(async () => {
  const clock = serverClock(START);
  const work = await mkdtemp(join(tmpdir(), "exo-trash-whole-demo-"));
  let starting: Promise<TestServer> | undefined;
  closing("the windows, the server and its data", async () => {
    clock.restore();
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), () => rm(work, { recursive: true, force: true })]) ended.push(...(await Promise.allSettled([end()])));
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const start = () => limited("Pi Roam's start", () => (starting = startRoam({ everything: true, dataDir: join(work, "data") })));
  let server = await start();
  let things: TestThings = await thingsStore(server.host, context);
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  /** Not while the server opens anything: a jump of the clock would end that as too slow. */
  const at = async (hours: number, what: string) => {
    await pause(500);
    clock.set(START + hours * HOUR);
    console.log(`The clock is set to ${new Date(clock.now()).toISOString()}: ${what}.`);
  };
  const step = async <T>(what: string, look: () => Promise<T>): Promise<T> => {
    const seen = await limited(what, look);
    console.log(`  ok: ${what}`);
    return seen;
  };
  const held = (criterion: string) => { console.log(`roam-home#acceptance-trash-${criterion}: ok`); };
  const windowOf = async (who: PagePerson) => {
    const window = await RoamWindow.signedIn(server, who);
    await window.open();
    const shown = placeAndSession(await limited(`${who.name}'s Home`, () => window.surface()));
    return { who, window, place: shown.place, home: shown.session };
  };
  /** The same at both widths, one picture each; the window is wide after it. */
  const pictures = async (window: RoamWindow, name: string, whole: string) => {
    for (const viewport of [NARROW, WIDE]) {
      await window.browser.size(viewport);
      await window.browser.evaluate(`document.querySelector(${JSON.stringify(whole)}).scrollIntoView({ block: "nearest" })`);
      await limited(`${name}, whole at ${String(viewport.width)}`, () => trashHands(window, "touch").whole(whole));
      await picture(window, `${name}-${String(viewport.width)}`);
    }
  };
  const print = (rows: readonly (readonly string[])[]) => { for (const row of rows) console.log(`      ${row.join(" | ")}`); };

  console.log(`The clock stands at ${new Date(START).toISOString()}.`);
  const mia = await windowOf(await person(server, { name: "Mia" }, context));
  const leo = await windowOf(await person(server, { name: "Leo" }, context));
  const made = async (name: string) => makeSession(things, mia.place, name, mia.who);
  const [trip, notes, old] = [await made("Trip"), await made("Notes"), await made("Old plans")];
  await putItinerary(server, trip);
  await filled(server, mia.who, trip);
  for (const party of [leo.who, tom]) await share(things, notes, { kind: "person", person: party.person }, mia.who);
  await share(things, trip, { kind: "person", person: leo.who.person }, mia.who);
  await archive(server, mia.who, mia.place, spaceOf(old));
  console.log("Mia has Trip and Notes, both shared with Leo, Notes with Tom too, who owns the Pi; Old plans she archived in Pi Roam.");

  await step("Leo's rows have no Delete, and the server refuses it to him", async () => {
    await leo.window.browser.wait(`document.querySelectorAll("[data-exo-row]").length === 3`);
    for (const session of [trip, notes]) assert.equal(await leo.window.rowMenu(session), undefined);
    const trash = await (await server.client(leo.who, context)).get(Trash, {}, context);
    await assert.rejects(trash.delete({ session: trip }, context), /does not let/);
    trash.release();
  });
  held("not-theirs");

  await mia.window.browser.wait(`document.querySelector('[data-exo-row="${trip}"]') !== null`);
  await mia.window.choose(trip);
  const { address } = await limited("Trip", () => mia.window.inView(trip));
  await limited("its values", () => mia.window.holds(ITS_VALUES));
  const before = await limited("all of Trip", () => wholeSurface(mia.window, "private words"));
  console.log(`  Trip shows: ${before.lines.join(" | ")}; ${JSON.stringify(before.values)}; said: ${before.thread.join(" | ").replace(/\s+/gu, " ")}`);

  for (const [viewport, way] of [[WIDE, "keyboard"], [NARROW, "touch"]] as const) {
    const wide = String(viewport.width);
    await mia.window.browser.size(viewport);
    const hands = trashHands(mia.window, way);
    await step(`${wide} wide, by ${way} alone: the menu of Trip's row`, () => hands.menu(trip));
    await picture(mia.window, `trash-menu-${wide}`);
    await step("Delete: the message with Undo is in sight at once, and Trash below it", async () => { await hands.remove(trip); await hands.whole("[data-exo-trash]"); });
    console.log(`      ${await mia.window.browser.evaluate<string>(`document.querySelector("[data-exo-deleted]").firstChild.textContent`)}`);
    await picture(mia.window, `trash-message-${wide}`);
    await step("Undo: it is back", async () => {
      await hands.press("[data-exo-undo]");
      await mia.window.browser.wait(`document.querySelector('[data-exo-row="${trip}"]') !== null`);
    });
  }
  await mia.window.browser.size(WIDE);
  const page = await RoamWindow.signedIn(server, mia.who);
  await page.open(address);
  await limited("Trip in a second window", () => page.inView(trip));

  const his = await windowOf(tom);
  await step("Mia deletes Trip", () => mia.window.deleteSurface(trip));
  await at(24, "a day later");
  await step("Tom deletes Notes, which is Mia's", () => his.window.deleteSurface(notes));
  print(await step("both are in Mia's Trash, each with its own time and Restore", async () => {
    const rows = await mia.window.trash(2);
    assert.deepEqual(rows.map(([name, , button]) => [name, button]), [["Trip", "Restore"], ["Notes", "Restore"]]);
    assert.notEqual(rows[0]?.[1], rows[1]?.[1]);
    return rows;
  }));
  await pictures(mia.window, "trash-list", `[data-exo-in-trash="${notes}"]`);
  await step("Leo has neither in his sidebar nor in his Trash", async () => { await leo.window.listing("Home"); assert.deepEqual(await leo.window.trash(0), []); });
  held("list");
  await step("the page that has Trip open says that it is in Trash", () => page.browser.wait(`document.querySelector('[data-exo-trashed="${trip}"] [role=status]')?.checkVisibility() === true`));
  console.log(`      ${await page.browser.text("[data-exo-trashed] [role=status]")}`);
  await pictures(page, "trash-page", "[data-exo-trashed] [role=status]");

  for (const [session, name, viewport, way] of [[trip, "Trip", WIDE, "keyboard"], [notes, "Notes", NARROW, "touch"]] as const) {
    await mia.window.browser.size(viewport);
    await step(`Mia restores ${name}, ${String(viewport.width)} wide, by ${way} alone`, async () => {
      await trashHands(mia.window, way).press(`[data-exo-in-trash="${session}"] [data-exo-restore]`);
      await mia.window.browser.wait(`document.querySelector('[data-exo-row="${session}"]') !== null`);
    });
  }
  await mia.window.browser.size(WIDE);
  await step("the link from before opens Trip with the same name, lines, values, comment, reply and versions", async () => {
    await mia.window.open(address);
    await mia.window.inView(trip);
    await mia.window.holds(ITS_VALUES);
    assert.deepEqual(await wholeSurface(mia.window, "private words"), before);
  });
  held("restore");
  await step("Leo has both in his sidebar again, and did nothing", () => leo.window.browser.wait(`document.querySelectorAll("[data-exo-row]").length === 3`));
  held("restore-shared");

  await at(72, "three days after the first Delete of Trip");
  await step("Mia deletes Trip again", () => mia.window.deleteSurface(trip));
  await at(170, "past the end of its first week");
  print(await step("it is still in Trash, with one full week from the second Delete", () => mia.window.trash(1)));
  held("again");

  // A Home that lies archived holds every purge back, as nobody can tell what is in it.
  await leo.window.close();
  await livesIn(server, await thingOf(server, leo.who, HomeKeeperKind, spaceOf(leo.home)), spaceOf(leo.home));
  await things.setArchived({ workspace: spaceOf(leo.home), parent: leo.place, archived: true }, context);
  await at(240, "the end of its second week, while Leo's Home lies archived");
  print(await step("it could not be deleted: Trash says so, and offers no Restore", async () => {
    await mia.window.browser.wait(`document.querySelector('[data-exo-in-trash="${trip}"]') !== null && document.querySelector("[data-exo-restore]") === null`);
    return mia.window.trash(1);
  }));
  await pictures(mia.window, "trash-late", `[data-exo-in-trash="${trip}"]`);
  await things.setArchived({ workspace: spaceOf(leo.home), parent: leo.place, archived: false }, context);
  await at(241, "Leo's Home is back");
  await step("it is gone for good", async () => { await gone(server, trip); await mia.window.trash(0); });

  await step("Mia deletes Notes", () => mia.window.deleteSurface(notes));
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  await RoamWindow.closeAll();
  await limited("the server's stop", () => server.stop(context));
  await at(24 * 70, "its week ended while Pi Roam was off");
  server = await start();
  things = await thingsStore(server.host, context);
  const again = await windowOf(mia.who);
  await step("after the start it is gone, and Trash is empty", async () => { await gone(server, notes); assert.deepEqual(await again.window.trash(0), []); });
  held("gone-off");
  await step("Old plans, never deleted, is still in Pi Roam's own Archive after ten weeks", async () =>
    (await server.client(mia.who, context)).root(async (ctx) => {
      const { list } = await ctx.get(ArchivedList, { workspace: mia.place, screen: "the Archive of the demo" });
      assert.deepEqual((await until(list, () => true, ctx)).rows.map(({ name }) => name), ["Old plans"]);
    }, context));
  held("archived");
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log("trash-whole: ok");
});
