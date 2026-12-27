// roam-home#acceptance-first when the server dies, or a window closes, halfway through making Home: whatever step it stopped
// at, the next open on the same data, or the other window, ends at one Home in one place.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Place } from "../home/contract.ts";
import { openHome } from "../home/open-home.ts";
import { childrenOf, copyStoppingBefore, placeAndSession, RoamWindow, setStartApp, startRoam, type StoppingCopy } from "./support/roam-window.ts";

const FILE = "home/open-home.ts";
const MAKING = "  const begun = await firstSession";

for (const { stopped, before, places, sessions } of [
  { stopped: "its place's id is saved and the place is not made", before: "    return { private: true, opensWith", places: 0, sessions: 0 },
  { stopped: "its place is made and not marked so", before: "  const placed = await store.save({ person, place, made: true }, ctx);", places: 1, sessions: 0 },
  { stopped: "its place is saved and the session is not made", before: "  const begun = await firstSession", places: 1, sessions: 0 },
  { stopped: "its session is made and not recorded", before: "  const { home: recorded = home } = await store.save({ person, place, made: true, home }, ctx);", places: 1, sessions: 1 },
]) {
  void it(`roam-home#acceptance-first: ends at one Home after a stop when ${stopped}`, async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
    const copy = await copyStoppingBefore(FILE, before);
    try {
      const dying = await startRoam({ plugin: copy.dir, dataDir });
      const tom = await owner(dying, context);
      let left: readonly WorkspaceId[];
      try {
        await setStartApp(dying, tom);
        const interrupted = await RoamWindow.signedIn(dying, tom);
        await interrupted.open();
        await copy.stopped();
        left = await placesOf(dying);
        assert.equal(left.length, places, "places left behind");
        assert.equal((await Promise.all(left.map((place) => childrenOf(dying, place)))).flat().length, sessions, "sessions left behind");
        await interrupted.close();
      } finally {
        copy.dieThere();
        await dying.stop(context);
      }

      const server = await startRoam({ dataDir });
      try {
        const window = await RoamWindow.signedIn(server, tom);
        await window.open();
        const { place, session } = placeAndSession(await window.surface());
        assert.deepEqual(await placesOf(server), [place], "one place");
        assert.deepEqual(await childrenOf(server, place), [session], "one session in it");
        if (places === 1) assert.deepEqual(left, [place], "the place already made is the one used");
        await window.close();
        assert.deepEqual(server.errors, []);
      } finally {
        await server.close(context);
      }
    } finally {
      await copy.remove();
      await rm(dataDir, { recursive: true, force: true });
    }
  });
}

void it("roam-home#acceptance-first: opens Home in a second window when the first one closes while it is made", async () => {
  const copy = await copyStoppingBefore(FILE, MAKING);
  try {
    const server = await startRoam({ plugin: copy.dir });
    try {
      const tom = await owner(server, context);
      await setStartApp(server, tom);
      const [first, second] = await Promise.all([RoamWindow.signedIn(server, tom), RoamWindow.signedIn(server, tom)]);
      await first.open();
      await copy.stopped();
      await second.open();
      await second.browser.wait(`document.body?.innerText.includes("Opening Home") === true`);
      await anotherComesToTheStop(server, copy, "Mia"); // so the second window's call, made before, has come too
      await first.close();
      await anotherComesToTheStop(server, copy, "Una"); // and the first one's end
      assert.equal(copy.arrivals.filter((who) => who === tom.person).length, 1, "both windows wait for one making");
      copy.goOn();
      const shown = await second.opened();
      assert.equal(shown.problem, null);
      const { place, session } = placeAndSession(shown);
      assert.equal((await placesOf(server)).length, 3, "one place each");
      assert.deepEqual(await childrenOf(server, place), [session], "one session in it");
      await second.close();
      assert.deepEqual(server.errors, []);
    } finally {
      copy.goOn();
      await RoamWindow.closeAll();
      await server.close(context);
    }
  } finally {
    await copy.remove();
  }
});

void it("roam-home#acceptance-first: begins no second making while one whose window closed still runs", async () => {
  const copy = await copyStoppingBefore(FILE, MAKING);
  try {
    const server = await startRoam({ plugin: copy.dir });
    try {
      const tom = await owner(server, context);
      await setStartApp(server, tom);
      const [first, next] = await Promise.all([RoamWindow.signedIn(server, tom), RoamWindow.signedIn(server, tom)]);
      await first.open();
      await copy.stopped();
      await first.close();
      await anotherComesToTheStop(server, copy, "Mia");
      await next.open();
      await next.browser.wait(`document.body?.innerText.includes("Opening Home") === true`);
      await anotherComesToTheStop(server, copy, "Una"); // she asked after the next window did
      assert.equal(copy.arrivals.filter((who) => who === tom.person).length, 1, "a second making began while the first one ran");
      copy.goOn();
      const { place, session } = placeAndSession(await next.surface());
      assert.deepEqual(await childrenOf(server, place), [session], "one session in it");
      assert.deepEqual(server.errors, []);
    } finally {
      copy.goOn();
      await RoamWindow.closeAll();
      await server.close(context);
    }
  } finally {
    await copy.remove();
  }
});

// Only a making that outlived Chord's limit on a close can overlap another, so this one runs the two side by side itself.
void it("roam-home#acceptance-first: records one Home, given to both, when two makings overlap", async () => {
  const server = await startRoam();
  try {
    const { person } = await owner(server, context);
    const open = () => server.host.root((asServer) => openHome(person, asServer), context);
    const [one, other] = await Promise.all([open(), open()]);
    assert.ok(one !== undefined);
    assert.equal(other, one, "both are given the same Home");
    assert.equal(await open(), one, "and it stays the one recorded");
  } finally {
    await server.close(context);
  }
});

/** A newcomer opens Exo and their making comes to the stop: what was asked of the server before it has been taken up. */
async function anotherComesToTheStop(server: TestServer, copy: StoppingCopy, name: string): Promise<void> {
  const who = await person(server, { name }, context);
  await (await RoamWindow.signedIn(server, who)).open();
  await copy.stoppedFor(who.person);
}

async function placesOf(server: TestServer): Promise<readonly WorkspaceId[]> {
  const { pi } = await thingsStore(server.host, context);
  return childrenOf(server, pi, { kind: Place.name });
}
