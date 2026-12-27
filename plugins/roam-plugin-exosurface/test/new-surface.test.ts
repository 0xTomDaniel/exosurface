// roam-home#acceptance-refused, and this ticket's part of -new, at the Exo app in a browser on Pi Roam's offline test
// server. Pi Roam itself refuses, by the person's role on their place. What is written on the surfaces: surface-in-app.test.ts.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { PlaceStore } from "../home/store.ts";
import { gone, pressNew, removeSession } from "./removal.ts";
import { ownPlacesOf } from "./stored.ts";
import { childrenOf, copyStoppingBefore, makeSession, placeAndSession, RoamWindow, savedAs, setOwnRole, setStartApp, type Shown, startRoam } from "./support/roam-window.ts";

const FILE = "home/new-surface.ts";
const names = ({ sidebar }: Shown): readonly string[] => sidebar.map((row) => row.name);

/** What is in `place` besides `known`. */
async function madeIn(server: TestServer, place: WorkspaceId, ...known: readonly SessionId[]): Promise<readonly WorkspaceId[]> {
  return (await childrenOf(server, place)).filter((session) => !known.some((one) => one === session));
}

// On one server; a suite, so that the time the server and the first page take is not counted as the first test's.
void describe("New surface", () => {
  let server: TestServer;
  before(async () => {
    server = await startRoam();
    await setStartApp(server, await owner(server, context));
    const first = await RoamWindow.signedIn(server, await person(server, { name: "Zed" }, context));
    await first.open();
    await first.surface();
    await first.close();
  });
  after(async () => {
    try {
      await RoamWindow.closeAll();
      assert.deepEqual(server.errors, []);
    } finally {
      await server.close(context);
    }
  });

  void it("opens a new surface just below Home in the same tab, one for each press", async () => {
    const things = await thingsStore(server.host, context);
    const mia = await person(server, { name: "Mia" }, context);
    const window = await RoamWindow.signedIn(server, mia);
    await window.open();
    const { place, session: home } = placeAndSession(await window.surface());
    const plan = await makeSession(things, place, "Plan", mia);
    await window.listing("Home", "Plan");

    await window.newSurface();
    const { session: one } = placeAndSession(await window.inViewBut(home));
    assert.deepEqual((await window.listing("Home", "New surface", "Plan")).sidebar.map((row) => row.current), [false, true, false]);
      assert.deepEqual(await madeIn(server, place, home, plan), [one]);

    await window.newSurface();
    const { session: two } = placeAndSession(await window.inViewBut(home, one));
    assert.deepEqual(new Set(await madeIn(server, place, home, plan)), new Set([one, two]), "a second press is a second surface");
    await window.browser.back();
    await window.inView(one);
    assert.equal(await window.tabs(), 1);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("makes no more surfaces than presses at a double click, and shows one of them", async () => {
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
  });

  void it("roam-home#acceptance-refused: a person who may not make sessions stays on Home and reads why; allowed, Try again opens one", async () => {
    const things = await thingsStore(server.host, context);
    const una = await person(server, { name: "Una" }, context);
    const window = await RoamWindow.signedIn(server, una);
    await window.open();
    const before = await window.surface();
    const { place, session: home } = placeAndSession(before);
    await window.blank();
    await window.type("Call the bank");
    await savedAs(server, home, "Call the bank");
    await window.browser.evaluate(`void (window.exoHomeShown = document.querySelector("[data-exo-surface]"))`);
    await setOwnRole(things, place, una, "viewer");

    await window.newSurface();
    const refused = await window.problem();
    assert.equal(refused.problem, "Exo could not make a new surface. Pi Roam does not let you make surfaces in your place.");
    assert.deepEqual({ ...refused, problem: null }, before, "nothing else on the page changes");
    assert.ok(await window.browser.evaluate<boolean>(`document.querySelector("[data-exo-surface]") === window.exoHomeShown`), "Home was mounted again");
    assert.deepEqual(await madeIn(server, place, home), []);
    await window.says("Call the bank");
    await window.browser.reload();
    await window.inView(home);
    await window.says("Call the bank");

    await window.newSurface();
    await window.problem();
    await window.tryAgain();
    assert.equal((await window.answered()).problem, refused.problem, "refused twice in a row");
    assert.deepEqual(await madeIn(server, place, home), []);
    await setOwnRole(things, place, una, "admin");
    await window.tryAgain();
    const opened = await window.inViewBut(home);
    assert.equal(opened.problem, null);
    assert.deepEqual(await madeIn(server, place, home), [placeAndSession(opened).session]);
    assert.deepEqual(window.browser.errors, []);
  });
});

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

void it("rule: a press whose surface was deleted makes none when it is sent again, also after a restart; a new press makes one, and no record names a deleted session", async () => {
  let server = await startRoam();
  try {
    const ann = await person(server, { name: "Ann" }, context);
    const { session: lost, place, home } = await pressNew(server, ann, "first");
    assert.ok(lost !== null);
    await removeSession(server, lost);
    await gone(server, lost);
    const again = async () => (await pressNew(server, ann, "first")).session;
    assert.equal(await again(), null, "sent again");
    server = await server.restart(context);
    assert.equal(await again(), null, "sent again after a restart");
    await server.host.root(async (ctx) => (await ctx.get(PlaceStore, {})).forget({ session: lost }, ctx), context);
    assert.equal(await again(), null, "sent again after the removal ran twice");
    assert.deepEqual(await madeIn(server, place, home), []);

    const { session: next } = await pressNew(server, ann, "second");
    assert.ok(next !== null);
    assert.deepEqual(await madeIn(server, place, home), [next]);
    await server.host.root(async (ctx) => (await ctx.get(PlaceStore, {})).openedAct({ person: ann.person, session: next }, ctx), context);
    const { session: last } = await pressNew(server, ann, "third");
    assert.ok(last !== null);
    await removeSession(server, next);
    await gone(server, next);
    assert.deepEqual(await madeIn(server, place, home), [last]);
  } finally {
    await server.close(context);
  }
});

void it("rule: a surface deleted while its press is on its way leaves no record and no second one, and the next press makes one", async () => {
  const copy = await copyStoppingBefore(FILE, "  await store.saveAct({ ...act, session }, ctx);");
  try {
    const server = await startRoam({ plugin: copy.dir });
    try {
      const ann = await person(server, { name: "Ann" }, context);
      const press = pressNew(server, ann, "first");
      await copy.stopped();
      const { places } = await server.host.root(async (ctx) => ({ places: (await (await ctx.get(PlaceStore, {})).places.ofPerson.page({ person: ann.person }, 1, ctx)).items }), context);
      const [{ place, home } = {}] = places;
      assert.ok(place !== undefined && home !== undefined);
      const [half, ...more] = await madeIn(server, place, home);
      assert.ok(half !== undefined && more.length === 0);
      await removeSession(server, sessionOf(half));
      await sleep(1_000); // Pi Roam's own clearing up is over: what is saved from here on, nobody clears
      copy.goOn();
      assert.equal((await press).session, null);
      assert.deepEqual(ownPlacesOf(server.dataDir, half), []);
      assert.equal((await pressNew(server, ann, "first")).session, null, "sent again");
      const { session: next } = await pressNew(server, ann, "second");
      assert.deepEqual(await madeIn(server, place, home), [next]);
    } finally {
      copy.dieThere();
      await server.close(context);
    }
  } finally {
    await copy.remove();
  }
});

for (const { pressed, clicks } of [{ pressed: "Try again", clicks: 1 }, { pressed: "Try again", clicks: 2 }, { pressed: "New surface", clicks: 1 }] as const) {
  const makes = pressed === "Try again" ? "makes none, and its line goes" : "makes one at that click";
  void it(`rule: a press${clicks === 2 ? ", clicked twice at once," : ""} whose answer was lost and whose surface was then deleted: ${pressed} ${makes}`, async () => {
    const copy = await copyStoppingBefore(FILE, "  return session;");
    try {
      const server = await startRoam({ plugin: copy.dir });
      try {
        await setStartApp(server, await owner(server, context));
        const window = await RoamWindow.signedIn(server, await person(server, { name: "Ida" }, context));
        await window.open();
        const before = await window.surface();
        const { place, session: home } = placeAndSession(before);
        await window.browser.evaluate(`void (window.exoHomeShown = document.querySelector("[data-exo-surface]"))`);
        if (clicks === 1) await window.newSurface();
        else {
          await window.browser.wait(`document.querySelector("[data-exo-new-surface]")?.disabled === false`);
          // Both before the page draws the button as pressed: a mouse is seldom that quick.
          await window.browser.evaluate(`(() => { const button = document.querySelector("[data-exo-new-surface]"); button.click(); button.click(); })()`);
        }
        await copy.stopped();
        copy.dieThere();
        copy.goOn(); // for the makings from here on
        await window.problem();
        const [made, ...more] = await madeIn(server, place, home);
        assert.ok(made !== undefined && more.length === 0);
        await removeSession(server, sessionOf(made));
        await gone(server, sessionOf(made));

        if (pressed === "Try again") {
          await window.tryAgain();
          const after = await window.answered();
          assert.deepEqual(await madeIn(server, place, home), [], "a surface was made");
          assert.deepEqual(after, before, "Home as it was, with no line");
          assert.ok(await window.browser.evaluate<boolean>(`document.querySelector("[data-exo-surface]") === window.exoHomeShown`), "Home was mounted again");
        } else {
          await window.newSurface();
          await window.answered();
          assert.equal((await madeIn(server, place, home)).length, 1, "one surface at that click");
          const { session: next } = placeAndSession(await window.inViewBut(home));
          assert.deepEqual(await madeIn(server, place, home), [next]);
        }
      } finally {
        copy.dieThere();
        await RoamWindow.closeAll();
        await server.close(context);
      }
    } finally {
      await copy.remove();
    }
  });
}
