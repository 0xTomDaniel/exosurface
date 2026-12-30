// Trash gives a surface back whole to everyone who may restore it: roam-home#acceptance-trash-list, -restore, -restore-shared
// and -not-theirs, in Exo's app in Chromium on Pi Roam's offline test server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { Trash } from "../home/trash/contract.ts";
import { filled } from "./removal.ts";
import { ITS_VALUES, makeSession, placeAndSession, putItinerary, RoamWindow, setOwnRole, setStartApp, share, startRoam } from "./support/roam-window.ts";
import { trashHands, wholeSurface } from "./support/trash-hands.ts";

let server: TestServer;
let things: TestThings;
let tom: PagePerson;
before(async () => {
  server = await startRoam();
  things = await thingsStore(server.host, context);
  tom = await owner(server, context);
  await setStartApp(server, tom);
});
after(async () => {
  try {
    await RoamWindow.closeAll();
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});

async function atHome(who: PagePerson) {
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const { place, session: home } = placeAndSession(await window.surface());
  return { who, window, place, home };
}
const newcomer = async (name: string) => atHome(await person(server, { name }, context));
const sharedWith = (session: SessionId, by: PagePerson, ...people: readonly PagePerson[]) =>
  Promise.all(people.map(({ person }) => share(things, session, { kind: "person", person }, by)));
/** What the plugin's Trash answers `who` who asks for it without the page. */
async function asked<T>(who: PagePerson, ask: (trash: Awaited<ReturnType<typeof trashOf>>) => Promise<T>): Promise<T> {
  const trash = await trashOf(who);
  try {
    return await ask(trash);
  } finally {
    trash.release();
  }
}
const trashOf = async (who: PagePerson) => (await server.client(who, context)).get(Trash, {}, context);
const deletionOf = (session: SessionId, who: PagePerson) =>
  asked(who, (trash) => Promise.resolve(trash.surfaces.value.find((one) => one.session === session)?.deletion ?? assert.fail("not in Trash")));

void it("roam-home#acceptance-trash-list: both of a person's surfaces in Trash are listed with their own time and Restore, also the one an owner of the Pi deleted; who it was only shared with has neither the row nor Restore", async () => {
  const [mia, leo] = [await newcomer("Mia"), await newcomer("Leo")];
  const [plan, notes] = [await makeSession(things, mia.place, "Plan", mia.who), await makeSession(things, mia.place, "Notes", mia.who)];
  await sharedWith(notes, mia.who, leo.who, tom);
  await mia.window.listing("Home", "Notes", "Plan");
  const first = await mia.window.deleteSurface(plan);
  const his = await atHome(tom);
  await his.window.listing("Home", "Notes");
  const second = await his.window.deleteSurface(notes);
  const untilOf = (said: string) => /gone for good on (.+?)\. Its files/u.exec(said)?.[1] ?? assert.fail(said);
  const row = (name: string, said: string) => [name, `Gone for good on ${untilOf(said)}. Its files stay on the machine Exo works on.`, "Restore"];
  assert.deepEqual(await mia.window.trash(2), [row("Plan", first), row("Notes", second)]);

  await leo.window.listing("Home");
  assert.deepEqual(await leo.window.trash(0), []);
  const deletion = await deletionOf(notes, mia.who);
  assert.equal(await asked(leo.who, (trash) => trash.restore({ session: notes, deletion }, context)), "over");
  assert.equal((await mia.window.trash(2)).length, 2, "it is still in Trash");

  // Restore is hers, though he deleted it. His right to her place would not do: she has none to his.
  await mia.window.restore(notes);
  await mia.window.listing("Home", "Notes");
  await his.window.listing("Home", "Notes");
  assert.deepEqual((await mia.window.trash(1)).map(([name]) => name), ["Plan"]);
});

void it("rule: whoever deleted a surface and may not delete it any more has it in Trash no more, and can't restore it", async () => {
  const ada = await newcomer("Ada");
  const plan = await makeSession(things, ada.place, "Plan", ada.who);
  await ada.window.listing("Home", "Plan");
  await ada.window.deleteSurface(plan);
  await ada.window.trash(1);
  const deletion = await deletionOf(plan, ada.who);
  await setOwnRole(things, ada.place, ada.who, "viewer");
  assert.deepEqual(await ada.window.trash(0), []);
  assert.equal(await asked(ada.who, (trash) => trash.restore({ session: plan, deletion }, context)), "over");
  await setOwnRole(things, ada.place, ada.who, "admin");
  await ada.window.trash(1);
  await ada.window.restore(plan);
  await ada.window.listing("Home", "Plan");
});

void it("roam-home#acceptance-trash-restore, -restore-shared: the link from before opens the same surface, name, lines, values, comment, reply and versions; who it was shared with has it in the sidebar again and did nothing", async () => {
  const [nia, eve] = [await newcomer("Nia"), await newcomer("Eve")];
  const trip = await makeSession(things, nia.place, "Trip", nia.who);
  await putItinerary(server, trip);
  await filled(server, nia.who, trip);
  await sharedWith(trip, nia.who, eve.who);
  await eve.window.listing("Home", "Trip");
  await nia.window.listing("Home", "Trip");
  await nia.window.choose(trip);
  const { address } = await nia.window.inView(trip);
  await nia.window.holds(ITS_VALUES);
  const before = await wholeSurface(nia.window, "private words");
  assert.equal(before.title, "Trip");
  assert.ok(before.thread.some((words) => words.includes("a private comment")) && before.thread.some((words) => words.includes("a private answer")), before.thread.join(" | "));

  await nia.window.deleteSurface(trip);
  await eve.window.listing("Home");
  await nia.window.trash(1);
  await nia.window.restore(trip);
  await nia.window.listing("Home", "Trip");
  await eve.window.listing("Home", "Trip");
  await nia.window.open(address);
  await nia.window.inView(trip);
  await nia.window.holds(ITS_VALUES);
  assert.deepEqual(await wholeSurface(nia.window, "private words"), before);
  await eve.window.choose(trip);
  await eve.window.inView(trip);
  await eve.window.holds(ITS_VALUES);
});

void it("roam-home#acceptance-trash-not-theirs: a surface that was only shared with somebody has no Delete for them, as editor or as viewer, and the server refuses it", async () => {
  const [ida, leo, max] = [await newcomer("Ida"), await newcomer("Lea"), await newcomer("Max")];
  const plan = await makeSession(things, ida.place, "Plan", ida.who);
  await sharedWith(plan, ida.who, leo.who);
  await share(things, plan, { kind: "person", person: max.who.person }, ida.who, "viewer");
  for (const { who, window } of [leo, max]) {
    await window.listing("Home", "Plan");
    assert.equal(await window.rowMenu(plan), undefined);
    await assert.rejects(asked(who, (trash) => trash.delete({ session: plan }, context)), /does not let/);
  }
  await ida.window.listing("Home", "Plan");
  assert.deepEqual(await ida.window.trash(0), []);
});

for (const viewport of [WIDE, NARROW])
  for (const way of ["keyboard", "touch"] as const)
    void it(`roam-home#acceptance-trash-list: ${String(viewport.width)} wide, by ${way} alone: the menu, the message with Undo, Trash and Restore are each whole on the screen, with a sidebar longer than its place`, async () => {
      const { who, window, place } = await newcomer(`${way} ${String(viewport.width)}`);
      const made: SessionId[] = [];
      for (let number = 1; number <= 20; number++) made.push(await makeSession(things, place, `Holiday ideas for the whole family, part ${String(number)}`, who));
      const [first, second] = [made[0] ?? assert.fail(), made[9] ?? assert.fail()];
      const rows = async (count: number) => { await window.browser.wait(`document.querySelectorAll("[data-exo-row]").length === ${String(count + 1)}`); };
      await rows(20);
      await window.browser.size(viewport);
      const hands = trashHands(window, way);
      await hands.menu(first);
      await hands.remove(first);
      await rows(19);
      await hands.press("[data-exo-undo]");
      await rows(20);
      for (const session of [first, second]) {
        await hands.menu(session);
        await hands.remove(session);
      }
      await hands.press("[data-exo-trash]");
      await hands.rows(first, second);
      await hands.press(`[data-exo-in-trash="${second}"] [data-exo-restore]`);
      await rows(19);
      await hands.press(`[data-exo-in-trash="${first}"] [data-exo-restore]`);
      await rows(20);
      // The button that was pressed is gone: the keyboard goes on from Trash, not from the top of the page.
      await window.browser.wait(`document.activeElement?.matches("[data-exo-trash]") === true`);
      assert.deepEqual(window.browser.errors, []);
    });
