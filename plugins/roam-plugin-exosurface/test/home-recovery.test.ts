// roam-home#acceptance-first when the server dies halfway through making Home: whatever step it stopped at, the next open
// on the same data ends at one Home in one place.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Place } from "../home/contract.ts";
import { copyStoppingBefore, placeAndSession, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";

const FILE = "home/open-home.ts";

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

async function placesOf(server: TestServer): Promise<readonly WorkspaceId[]> {
  const { pi } = await thingsStore(server.host, context);
  return childrenOf(server, pi, Place.name);
}

function childrenOf(server: TestServer, workspace: WorkspaceId, kind?: string): Promise<readonly WorkspaceId[]> {
  return server.host.root(async (ctx) => {
    const held = await ctx.get(Workspace, { workspace });
    try {
      return (await until(held.children, () => true, ctx)).rows.filter((row) => kind === undefined || row.kind === kind).map((row) => row.workspace);
    } finally {
      held.release();
    }
  }, context);
}
