// roam-home#acceptance-refused, and this ticket's part of -new, at the Exo app in a browser on Pi Roam's offline test
// server. Pi Roam itself refuses, by the person's role on their place. The writing area is a placeholder: not claimed.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { childrenOf, copyStoppingBefore, makeSession, placeAndSession, RoamWindow, setOwnRole, setStartApp, type Shown, startRoam } from "./support/roam-window.ts";

const FILE = "home/new-surface.ts";
const names = ({ sidebar }: Shown): readonly string[] => sidebar.map((row) => row.name);

/** What is in `place` besides `known`. */
async function madeIn(server: TestServer, place: WorkspaceId, ...known: readonly SessionId[]): Promise<readonly WorkspaceId[]> {
  return (await childrenOf(server, place)).filter((session) => !known.some((one) => one === session));
}

async function withServer(work: (server: TestServer) => Promise<void>): Promise<void> {
  const server = await startRoam();
  try {
    await setStartApp(server, await owner(server, context));
    await work(server);
    assert.deepEqual(server.errors, []);
  } finally {
    await RoamWindow.closeAll();
    await server.close(context);
  }
}

void it("opens a new surface just below Home in the same tab, one for each press", () =>
  withServer(async (server) => {
    const things = await thingsStore(server.host, context);
    const mia = await person(server, { name: "Mia" }, context);
    const window = await RoamWindow.signedIn(server, mia);
    await window.open();
    const { place, session: home } = placeAndSession(await window.surface());
    const plan = await makeSession(things, place, "Plan", mia);
    await window.listing("Home", "Plan");

    await window.newSurface();
    const first = await window.inViewBut(home);
    const { session: one } = placeAndSession(first);
    assert.deepEqual((await window.listing("Home", "New surface", "Plan")).sidebar.map((row) => row.current), [false, true, false]);
    assert.equal(first.title, "New surface");
    assert.deepEqual(await madeIn(server, place, home, plan), [one]);

    await window.newSurface();
    const { session: two } = placeAndSession(await window.inViewBut(home, one));
    assert.deepEqual(new Set(await madeIn(server, place, home, plan)), new Set([one, two]), "a second press is a second surface");
    await window.browser.back();
    await window.inView(one);
    assert.equal(await window.tabs(), 1);
    assert.deepEqual(window.browser.errors, []);
  }));

void it("makes no more surfaces than presses at a double click, and shows one of them", () =>
  withServer(async (server) => {
    const window = await RoamWindow.signedIn(server, await person(server, { name: "Dee" }, context));
    await window.open();
    const { place, session: home } = placeAndSession(await window.surface());
    await window.browser.wait(`document.querySelector("[data-exo-new-surface]")?.disabled === false`);
    const at = await window.browser.evaluate<{ x: number; y: number }>(
      `(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.querySelector("[data-exo-new-surface]").getBoundingClientRect())`,
    );
    for (const clickCount of [1, 2]) {
      for (const type of ["mousePressed", "mouseReleased"]) await window.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount });
    }
    const { session } = placeAndSession(await window.inViewBut(home));
    const made = await madeIn(server, place, home);
    assert.ok(made.length === 1 || made.length === 2, `${String(made.length)} surfaces for two presses`);
    assert.ok(made.some((one) => one === session));
    assert.deepEqual(window.browser.errors, []);
  }));

void it("roam-home#acceptance-refused: a person who may not make sessions stays on Home and reads why; allowed, Try again opens one", () =>
  withServer(async (server) => {
    const things = await thingsStore(server.host, context);
    const una = await person(server, { name: "Una" }, context);
    const window = await RoamWindow.signedIn(server, una);
    await window.open();
    const before = await window.surface();
    const { place, session: home } = placeAndSession(before);
    await window.browser.evaluate(`void (window.exoHomeShown = document.querySelector("[data-exo-surface]"))`);
    await setOwnRole(things, place, una, "viewer");

    await window.newSurface();
    const refused = await window.problem();
    assert.equal(refused.problem, "Exo could not make a new surface. Pi Roam does not let you make surfaces in your place.");
    assert.deepEqual({ ...refused, problem: null }, before, "nothing else on the page changes");
    assert.ok(await window.browser.evaluate<boolean>(`document.querySelector("[data-exo-surface]") === window.exoHomeShown`), "Home was mounted again");
    assert.deepEqual(await madeIn(server, place, home), []);

    await setOwnRole(things, place, una, "admin");
    await window.tryAgain();
    const opened = await window.inViewBut(home);
    assert.equal(opened.problem, null);
    assert.deepEqual(await madeIn(server, place, home), [placeAndSession(opened).session]);
    assert.deepEqual(window.browser.errors, []);
  }));

for (const { stopped, before, left } of [
  { stopped: "its act is saved and the session is not made", before: "    session = await asPerson(", left: 0 },
  { stopped: "its session is made and not saved", before: "  await store.saveAct({ ...act, session }, ctx);", left: 1 },
  { stopped: "its session is saved and not opened", before: "  return session;", left: 1 },
]) {
  void it(`roam-home#acceptance-refused: goes on to one session after a stop when ${stopped}`, async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
    const copy = await copyStoppingBefore(FILE, before);
    try {
      const dying = await startRoam({ plugin: copy.dir, dataDir });
      const tom = await owner(dying, context);
      let home: SessionId;
      let place: WorkspaceId;
      try {
        await setStartApp(dying, tom);
        const interrupted = await RoamWindow.signedIn(dying, tom);
        await interrupted.open();
        ({ place, session: home } = placeAndSession(await interrupted.surface()));
        await interrupted.newSurface();
        await copy.stopped();
        assert.equal((await madeIn(dying, place, home)).length, left, "sessions left behind");
        await interrupted.close();
      } finally {
        copy.dieThere();
        await dying.stop(context);
      }

      const server = await startRoam({ dataDir });
      try {
        const window = await RoamWindow.signedIn(server, tom);
        await window.open();
        assert.equal((await window.surface()).session, home, "opening Exo is still Home");
        await window.newSurface();
        const { session: one } = placeAndSession(await window.inViewBut(home));
        assert.deepEqual(await madeIn(server, place, home), [one], "one session");
        await window.newSurface();
        const { session: two } = placeAndSession(await window.inViewBut(home, one));
        assert.deepEqual(new Set(await madeIn(server, place, home)), new Set([one, two]), "the next press is its own act");
        assert.deepEqual(server.errors, []);
      } finally {
        await RoamWindow.closeAll();
        await server.close(context);
      }
    } finally {
      await copy.remove();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
}

void it("roam-home#acceptance-refused: a half-made surface opened from the sidebar is not opened again by New surface", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
  const copy = await copyStoppingBefore(FILE, "  await store.saveAct({ ...act, session }, ctx);");
  try {
    const dying = await startRoam({ plugin: copy.dir, dataDir });
    const tom = await owner(dying, context);
    try {
      await setStartApp(dying, tom);
      const interrupted = await RoamWindow.signedIn(dying, tom);
      await interrupted.open();
      await interrupted.surface();
      await interrupted.newSurface();
      await copy.stopped();
      await interrupted.close();
    } finally {
      copy.dieThere();
      await dying.stop(context);
    }
    const server = await startRoam({ dataDir });
    try {
      const window = await RoamWindow.signedIn(server, tom);
      await window.open();
      const { place, session: home } = placeAndSession(await window.surface());
      assert.deepEqual(names(await window.listing("Home", "New surface")), ["Home", "New surface"]);
      const [half] = await madeIn(server, place, home);
      assert.ok(half !== undefined);
      await window.choose(half);
      await window.inView(half);
      await window.choose(home);
      await window.inView(home);
      await window.newSurface();
      await window.inViewBut(home, half);
      assert.equal((await madeIn(server, place, home)).length, 2);
      assert.deepEqual(server.errors, []);
    } finally {
      await RoamWindow.closeAll();
      await server.close(context);
    }
  } finally {
    await copy.remove();
    await rm(dataDir, { recursive: true, force: true });
  }
});
