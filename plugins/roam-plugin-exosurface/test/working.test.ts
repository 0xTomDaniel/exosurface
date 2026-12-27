// roam-home#acceptance-working and -finished, at the Exo app in a browser on Pi Roam's offline test server. Each turn is a
// person's own press on a surface, run by a real session worker; only the model is scripted, and kept waiting mid-turn.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { drawButton, heldModel, makeSession, placeAndSession, RoamWindow, setModel, setStartApp, share, type Shown, startRoam } from "./support/roam-window.ts";

let server: TestServer;
let things: TestThings;
let tom: PagePerson;
let model: Awaited<ReturnType<typeof heldModel>>;
// Set once each has started: a start that failed is then the one error told.
let stopModel: (() => Promise<void>) | undefined;
let stopRoam: (() => Promise<void>) | undefined;
before(async () => {
  model = await heldModel();
  stopModel = model.close;
  server = await startRoam();
  stopRoam = async () => {
    try {
      assert.deepEqual(server.errors, []);
    } finally {
      await server.close(context);
    }
  };
  things = await thingsStore(server.host, context);
  tom = await owner(server, context);
  await setStartApp(server, tom);
  await setModel(server, tom, model.baseUrl);
});
after(async () => {
  try {
    await stopRoam?.();
  } finally {
    await stopModel?.();
  }
});

interface Opened {
  readonly who: PagePerson;
  readonly window: RoamWindow;
  readonly home: SessionId;
  readonly place: WorkspaceId;
}

/** `who` with Exo open on their Home. */
async function atHome(who: PagePerson): Promise<Opened> {
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const { place, session } = placeAndSession(await window.surface());
  return { who, window, home: session, place };
}
const newcomer = async (name: string): Promise<Opened> => atHome(await person(server, { name }, context));

/** Has the person press `label` on `session`'s surface, waits until Exo is mid-turn on it, and opens the surface in Exo. */
async function ask({ window }: Opened, session: SessionId, label: string): Promise<void> {
  await window.open(`/at/w/${session}`);
  const { address } = await window.inView(session);
  await drawButton(server, session, label);
  await window.press(address, label);
  await model.asked(label);
  await window.open(address);
  await window.inView(session);
}

const marks = ({ sidebar }: Shown) => sidebar.map(({ name, current, mark }) => [name, current ? "selected" : "", mark ?? ""]);

void it("marks the surface left while Exo works there, also after a reload, until Exo is done", async () => {
  const mia = await newcomer("Mia");
  const { window, home, place, who } = mia;
  const plan = await makeSession(things, place, "Plan", who);
  await window.listing("Home", "Plan");
  await ask(mia, plan, "Plan the trip");
  await window.choose(home);
  await window.inView(home);
  const during = [["Home", "selected", ""], ["Plan", "", "Working"]];
  assert.deepEqual(marks(await window.marked(plan)), during);
  await window.browser.reload();
  await window.inView(home);
  assert.deepEqual(marks(await window.marked(plan)), during, "a reload keeps it");
  await model.answer("Plan the trip");
  const done = await window.marked();
  assert.deepEqual(marks(done), [["Home", "selected", ""], ["Plan", "", ""]]);
  assert.equal(done.session, home, "Home is still in view");
  assert.deepEqual(window.browser.errors, []);
  await window.close();
});

void it("marks Home itself while Exo works there", async () => {
  const ben = await newcomer("Ben");
  const plan = await makeSession(things, ben.place, "Plan", ben.who);
  await ask(ben, ben.home, "Sort my week");
  await ben.window.choose(plan);
  await ben.window.inView(plan);
  assert.deepEqual(marks(await ben.window.marked(ben.home)), [["Home", "", "Working"], ["Plan", "selected", ""]]);
  await model.answer("Sort my week");
  await ben.window.marked();
  await ben.window.close();
});

void it("marks each of two working surfaces on its own, and only for those they are listed for", async () => {
  const [ada, kim, toms] = [await newcomer("Ada"), await newcomer("Kim"), await atHome(tom)];
  const one = await makeSession(things, ada.place, "One", ada.who);
  const two = await makeSession(things, ada.place, "Two", ada.who);
  await share(things, one, { kind: "person", person: kim.who.person }, ada.who);
  await ask(ada, one, "Work on one");
  await ask(ada, two, "Work on two");
  await ada.window.marked(one, two);
  assert.deepEqual(marks(await kim.window.marked(one)), [["Home", "selected", ""], ["One", "", "Working"]]);
  // He could open both, and is told of neither.
  assert.deepEqual(marks(await toms.window.marked()), [["Home", "selected", ""]]);
  await model.answer("Work on one");
  await ada.window.marked(two);
  await kim.window.marked();
  await model.answer("Work on two");
  await ada.window.marked();
  await Promise.all([ada, kim, toms].map(({ window }) => window.close()));
});

void it("takes the mark away when a turn fails, and shows it again at the next one", async () => {
  const eli = await newcomer("Eli");
  const plan = await makeSession(things, eli.place, "Plan", eli.who);
  await ask(eli, plan, "Try this");
  await eli.window.marked(plan);
  await model.refuse("Try this");
  await eli.window.marked();
  const { address } = await eli.window.read();
  await eli.window.press(address, "Try this");
  await model.asked("Try this");
  await eli.window.open();
  await eli.window.marked(plan);
  await model.answer("Try this");
  await eli.window.marked();
  await eli.window.close();
});

void it("takes the mark away when the turn is stopped", async () => {
  const lea = await newcomer("Lea");
  const plan = await makeSession(things, lea.place, "Plan", lea.who);
  await ask(lea, plan, "Take your time");
  await lea.window.marked(plan);
  const stopped = await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: plan })).stop({}, ctx), context);
  assert.deepEqual(stopped, { stopped: true });
  await lea.window.marked();
  await lea.window.close();
});
