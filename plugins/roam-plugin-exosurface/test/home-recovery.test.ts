// roam-home#acceptance-first when the server dies, or a window closes, halfway through making Home: whatever step it stopped
// at, the next open on the same data, or the other window, ends at one Home in one place.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Place } from "../home/contract.ts";
import { childrenOf, copyStoppingBefore, placeAndSession, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";

const FILE = "home/open-home.ts";
const SETTLE_MS = 2_000;

for (const { stopped, before, places, sessions } of [
  { stopped: "its place's id is saved and the place is not made", before: "    return { private: true, opensWith", places: 0, sessions: 0 },
  { stopped: "its place is made and not marked so", before: "  await store.save({ person, place, made: true }, ctx);", places: 1, sessions: 0 },
  { stopped: "its place is saved and the session is not made", before: "  const begun = await firstSession", places: 1, sessions: 0 },
  { stopped: "its session is made and not recorded", before: "  await store.save({ person, place, made: true, home }, ctx);", places: 1, sessions: 1 },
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
  const copy = await copyStoppingBefore(FILE, "  const begun = await firstSession");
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
      // No screen tells that the second window's call has reached the server, nor that the first one's has ended.
      await sleep(SETTLE_MS);
      await first.close();
      await sleep(SETTLE_MS);
      copy.goOn();
      const shown = await second.opened();
      assert.equal(shown.problem, null);
      const { place, session } = placeAndSession(shown);
      assert.deepEqual(await placesOf(server), [place], "one place");
      assert.deepEqual(await childrenOf(server, place), [session], "one session in it");
      await second.close();
      assert.deepEqual(server.errors, []);
    } finally {
      await RoamWindow.closeAll();
      await server.close(context);
    }
  } finally {
    await copy.remove();
  }
});

async function placesOf(server: TestServer): Promise<readonly WorkspaceId[]> {
  const { pi } = await thingsStore(server.host, context);
  return childrenOf(server, pi, { kind: Place.name });
}
