// Which week a surface in Trash has, and who takes it back: roam-home#acceptance-trash-again, -gone-off and -archived, and as
// whom Restore runs. At the plugin's served Trash object and Pi Roam's own Archive, on its offline test server and a clock the
// test sets.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { ArchivedList, BACKGROUND_CONTEXT as context, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { Trash } from "../home/trash/contract.ts";
import { gone, pressedSurface } from "./removal.ts";
import { archive, copyStoppingBefore, makeSession, moving, remove as removeInRoam, share, startRoam } from "./support/roam-window.ts";
import { type ServerClock, serverClock } from "./support/server-clock.ts";
import { personAt, startServer } from "./support.ts";

const HOUR = 3_600_000;
const WEEK = 168 * HOUR;
const START = Date.UTC(2027, 0, 4, 9, 30);

let clock: ServerClock;
let server: TestServer;
before(() => { clock = serverClock(START); });
after(() => { clock.restore(); });
beforeEach(() => { clock.set(START); });
afterEach(() => server.close(context));

const spaceOf = (session: SessionId) => session as string as WorkspaceId;
async function withSurface(name: string) {
  const who = await personAt(server, name);
  return { who, ...(await pressedSurface(server, who)) };
}
async function trashOf<T>(who: PagePerson, work: (trash: Awaited<ReturnType<typeof held>>) => Promise<T>): Promise<T> {
  const trash = await held(who);
  try {
    return await work(trash);
  } finally {
    trash.release();
  }
}
const held = async (who: PagePerson) => (await server.client(who, context)).get(Trash, {}, context);
const remove = (who: PagePerson, session: SessionId) => trashOf(who, (trash) => trash.delete({ session }, context));
const restore = (who: PagePerson, session: SessionId, deletion: string) => trashOf(who, (trash) => trash.restore({ session, deletion }, context));
/** What Trash lists once every look that the clock's last move set going is over. */
const listed = (who: PagePerson) =>
  trashOf(who, async (trash) => {
    await trash.refresh({}, context);
    await trash.refresh({}, context);
    return trash.surfaces.value.map(({ session, until: at, late }) => ({ session, at, late }));
  });
const archivedAt = async (session: SessionId) => (await (await thingsStore(server.host, context)).workspace(spaceOf(session), context))?.archivedAt;
/** The surfaces that Pi Roam's own Archive shows the person in `place`. */
const inArchive = async (who: PagePerson, place: WorkspaceId) =>
  (await server.client(who, context)).root(async (ctx) => {
    const { list } = await ctx.get(ArchivedList, { workspace: place, screen: "a person's Archive" });
    return (await until(list, () => true, within("the Archive", ctx))).rows.map(({ workspace }) => workspace);
  }, context);

void it("roam-home#acceptance-trash-again: restored and deleted again three days later, it is still there past the end of the first week, with one full week from the second Delete", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const first = await remove(ann.who, ann.session);
  clock.set(START + 72 * HOUR);
  assert.equal(await restore(ann.who, ann.session, first.deletion), "restored");
  assert.deepEqual(await listed(ann.who), []);
  await remove(ann.who, ann.session);
  clock.set(START + 170 * HOUR);
  assert.deepEqual(await listed(ann.who), [{ session: ann.session, at: Date.UTC(2027, 0, 14, 9, 30), late: false }]);
  assert.equal(await archivedAt(ann.session), START + 72 * HOUR);
});

void it("roam-home#acceptance-trash-gone-off: its week ended while Pi Roam was off: after the start it is gone, one deleted a day later is still in Trash", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const later = await makeSession(await thingsStore(server.host, context), ann.place, "Later", ann.who);
  await remove(ann.who, ann.session);
  clock.set(START + 24 * HOUR);
  await remove(ann.who, later);
  const { dataDir } = server;
  await server.stop(context);
  clock.set(START + 170 * HOUR);
  server = await startServer({ dataDir });
  await gone(server, ann.session);
  assert.equal(await archivedAt(ann.session), undefined);
  assert.deepEqual(await listed(ann.who), [{ session: later, at: Date.UTC(2027, 0, 12, 9, 30), late: false }]);
});

void it("roam-home#acceptance-trash-archived: archived in Pi Roam and never deleted, a surface is in Pi Roam's own Archive ten weeks later, also after a start, is in no Trash, and is restored there", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const deleted = await makeSession(await thingsStore(server.host, context), ann.place, "Deleted", ann.who);
  await archive(server, ann.who, ann.place, spaceOf(ann.session));
  await remove(ann.who, deleted);
  assert.deepEqual((await inArchive(ann.who, ann.place)).toSorted(), [ann.session, deleted].map(spaceOf).toSorted());
  clock.set(START + 10 * WEEK);
  await gone(server, deleted);
  server = await server.restart(context);
  assert.deepEqual(await listed(ann.who), []);
  assert.deepEqual(await inArchive(ann.who, ann.place), [spaceOf(ann.session)]);
  await moving(server, ann.who, ann.place, (move, ctx) => move.archiveWorkspace({ workspace: spaceOf(ann.session), archived: false }, ctx));
  assert.equal(await archivedAt(ann.session), 0);
});

void it("roam-home#trash-restore: Restore runs as whoever pressed it, not as whoever deleted: also when the server stops before Pi Roam restored, and who deleted it may do nothing there any more", async () => {
  const copy = await copyStoppingBefore("home/trash/store.ts", '          return (await settle({ ...record, step: "restoring", restorer: person }, ctx)) === "live" ? "restored" : "over";');
  try {
    const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
    server = await startRoam({ plugin: copy.dir, dataDir });
    const [ann, bea] = [await withSurface("Ann"), await personAt(server, "Bea")];
    const things = await thingsStore(server.host, context);
    const party = { kind: "person", person: bea.person } as const;
    await share(things, ann.place, party, ann.who);
    const { deletion } = await remove(bea, ann.session);
    assert.deepEqual((await listed(bea)).map(({ session }) => session), [ann.session]);
    await things.unsetRole({ workspace: ann.place, party }, context);
    await trashOf(bea, (trash) => until(trash.surfaces, (rows) => rows.length === 0, within("Bea's Trash without it", context)));
    assert.equal(await restore(bea, ann.session, deletion), "over");
    const restoring = restore(ann.who, ann.session, deletion).catch(() => undefined);
    await copy.stopped();
    copy.dieThere();
    await restoring;
    await server.stop(context);
    server = await startServer({ dataDir });
    assert.deepEqual(await listed(ann.who), []);
    assert.equal(await archivedAt(ann.session), 0);
  } finally {
    await copy.remove();
  }
});

const RESTORES = "          await setArchived({ ...record, person: record.restorer ?? record.person }, false, ctx);";
for (const [meanwhile, answer] of [["deleted for good", "over"], ["archived anew where they may not restore", "over"], ["taken from them", "refused"]] as const) {
  void it(`rule: a surface that is ${meanwhile} in Pi Roam just before our Restore: who pressed it reads what is so`, async () => {
    const copy = await copyStoppingBefore("home/trash/store.ts", RESTORES);
    try {
      server = await startRoam({ plugin: copy.dir });
      const [ann, bea] = [await withSurface("Ann"), await personAt(server, "Bea")];
      const things = await thingsStore(server.host, context);
      const party = { kind: "person", person: bea.person } as const;
      await share(things, ann.place, party, ann.who);
      const { deletion } = await remove(ann.who, ann.session);
      const restoring = Promise.allSettled([restore(bea, ann.session, deletion)]);
      await copy.stopped();
      const archived = (is: boolean) => things.setArchived({ workspace: spaceOf(ann.session), parent: ann.place, archived: is }, context);
      if (meanwhile === "deleted for good") await removeInRoam(server, ann.who, ann.place, spaceOf(ann.session));
      else {
        if (meanwhile !== "taken from them") {
          await archived(false);
          clock.set(START + HOUR);
          await archived(true);
        }
        await things.unsetRole({ workspace: ann.place, party }, context);
      }
      copy.goOn();
      const [told] = await restoring;
      if (answer === "refused") {
        assert.ok(told.status === "rejected");
        assert.match(JSON.stringify(told.reason), /"key":"mayNotRestore"/);
        assert.equal(await archivedAt(ann.session), START);
        assert.equal(await restore(ann.who, ann.session, deletion), "restored");
        return;
      }
      assert.deepEqual(told, { status: "fulfilled", value: answer });
      assert.equal(await archivedAt(ann.session), meanwhile === "deleted for good" ? undefined : START + HOUR);
      assert.deepEqual(await listed(ann.who), []);
    } finally {
      await copy.remove();
    }
  });
}

void it("rule: whoever may not delete a surface is not told that it is in Trash: they are refused as for any other; who may is told", async () => {
  server = await startServer();
  const [ann, bob, tom] = [await withSurface("Ann"), await personAt(server, "Bob"), await owner(server, context)];
  const refusal = async (who: PagePerson) => {
    const [told] = await Promise.allSettled([remove(who, ann.session)]);
    assert.ok(told.status === "rejected");
    return JSON.stringify(told.reason);
  };
  const before = await refusal(bob);
  assert.match(before, /"key":"mayNot"/);
  const first = await remove(ann.who, ann.session);
  assert.equal(await refusal(bob), before);
  assert.match(await refusal(tom), /"key":"already"/);
  assert.deepEqual(await remove(ann.who, ann.session), first);
});

void it("rule: while Pi Roam does not say whether somebody may restore, Trash offers no Restore, says so, and restores nothing; once it answers, both are there again", async () => {
  server = await startServer();
  const [ann, tom] = [await withSurface("Ann"), await owner(server, context)];
  const { deletion } = await remove(tom, ann.session);
  const { host } = server;
  const root = host.root.bind(host);
  host.root = ((work, ctx, options) => (options?.principal?.kind === "person" && options.principal.person === ann.who.person ? Promise.reject(new Error("the store is busy")) : root(work, ctx, options)));
  const trash = await held(ann.who);
  try {
    assert.deepEqual([trash.surfaces.value, trash.silent.value], [[], true]);
    await assert.rejects(trash.restore({ session: ann.session, deletion }, context), /the store is busy/);
    assert.equal(await archivedAt(ann.session), START);
    host.root = root;
    clock.set(START + HOUR);
    await until(trash.surfaces, (rows) => rows.length === 1, within("its row", context));
    assert.equal(trash.silent.value, false);
    assert.equal(await trash.restore({ session: ann.session, deletion }, context), "restored");
  } finally {
    host.root = root;
    trash.release();
  }
});
