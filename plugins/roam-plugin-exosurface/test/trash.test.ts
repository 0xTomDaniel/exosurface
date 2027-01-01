// roam-home#acceptance-trash-gone and roam-home#trash-end: what is in Trash, until when, and that a surface past its week is
// gone and no other ever is. At the plugin's served Trash object, on Pi Roam's offline test server and a clock the test sets.
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AllPeople, ArchivedList, BACKGROUND_CONTEXT as context, forbidden, type PiRoamPrincipal, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { ExoConversation, SurfaceActs } from "../contract.ts";
import { type InTrash, Trash, TrashedWork } from "../home/trash/contract.ts";
import { SurfaceName } from "../naming/contract.ts";
import { leanServer } from "./lean-server.ts";
import { filled, gone, pressNew } from "./removal.ts";
import { having } from "./silent-server.ts";
import { addDeletion, ownPlacesOf, storedRows, waitingActs } from "./stored.ts";
import { agentWithAdmin, archive, copyStoppingBefore, ITS_LINES, livesIn, makeSession, putItinerary, savedAs, setModel, startRoam, thingOf } from "./support/roam-window.ts";
import { HomeKeeperKind } from "../home/stays/contract.ts";
import { type ServerClock, serverClock } from "./support/server-clock.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

const HOUR = 3_600_000;
const WEEK = 168 * HOUR;
const START = Date.UTC(2027, 0, 4, 9, 30);

let clock: ServerClock;
let server: TestServer;
before(() => { clock = serverClock(START); });
after(() => { clock.restore(); });
let log: string[];
beforeEach((test) => {
  clock.set(START);
  log = [];
  // Where Pi Roam's `reportError` writes; it is shown all the same.
  const { error } = console;
  if (!("mock" in test)) throw new Error("no test to hold the log for");
  test.mock.method(console, "error", (...line: unknown[]) => { log.push(line.map(String).join(" ")); error(...line); });
});
afterEach(() => server.close(context));

const spaceOf = (session: SessionId) => session as string as WorkspaceId;

/** Someone with a Home, and a surface of theirs. */
async function withSurface(name: string) {
  const who = await personAt(server, name);
  const { session, place, home } = await pressNew(server, who, "a press");
  assert.ok(session !== null);
  return { who, session, place, home };
}
async function trashOf<T>(who: PiRoamPrincipal, work: (trash: Awaited<ReturnType<typeof heldTrash>>) => Promise<T>, on = server): Promise<T> {
  const trash = await heldTrash(who, on);
  try {
    return await work(trash);
  } finally {
    trash.release();
  }
}
const heldTrash = async (who: PiRoamPrincipal, on: TestServer) => (await on.client(who, context)).get(Trash, {}, context);
const remove = (who: PagePerson, session: SessionId) => trashOf(who, (trash) => trash.delete({ session }, context));
const listed = (who: PagePerson): Promise<readonly InTrash[]> =>
  trashOf(who, async ({ surfaces }) => until(surfaces, () => true, within("what is in Trash", context)));
const inTrash = async (who: PagePerson) => (await listed(who)).map(({ session }) => session);
/** Whether the surface is archived in Pi Roam; undefined once it is no more. */
const archivedAt = async (session: SessionId): Promise<number | undefined> => (await (await thingsStore(server.host, context)).workspace(spaceOf(session), context))?.archivedAt;
const isThere = async (session: SessionId) => (await archivedAt(session)) !== undefined;
const setArchived = async (session: SessionId, place: WorkspaceId, archived: boolean, on = server) =>
  (await thingsStore(on.host, context)).setArchived({ workspace: spaceOf(session), parent: place, archived }, context);
/** Every look that the clock's last move set going is over: two in a row say so. */
const looked = (who: PagePerson) => trashOf(who, async (trash) => { await trash.refresh({}, context); await trash.refresh({}, context); });
/** Waits until `is`, with `step` before each look: at most 400 looks. */
async function comes(what: string, is: () => boolean | Promise<boolean>, step: () => void = () => undefined): Promise<void> {
  for (let left = 400; !(await is()); left--) {
    assert.ok(left > 0, `${what} did not come`);
    step();
    await new Promise((done) => setTimeout(done, 25));
  }
}
/** What Exo said in the server's log. */
const said = () => log.filter((line) => line.includes("exosurface:"));

void it("roam-home#acceptance-trash-gone: listed one millisecond before 168 hours, gone for good at 168 hours, and the one deleted a day later is still there", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const later = await makeSession(await thingsStore(server.host, context), ann.place, "Later", ann.who);
  await filled(server, ann.who, ann.session);
  const { until: end } = await remove(ann.who, ann.session);
  assert.equal(end, START + WEEK);
  clock.set(START + 24 * HOUR);
  await remove(ann.who, later);

  clock.set(end - 1);
  await looked(ann.who);
  assert.deepEqual((await listed(ann.who)).map(({ session, until: at, late }) => ({ session, at, late })), [
    { session: ann.session, at: end, late: false },
    { session: later, at: end + 24 * HOUR, late: false },
  ]);
  assert.ok(await isThere(ann.session));

  clock.set(end);
  await gone(server, ann.session);
  assert.equal(await isThere(ann.session), false);
  assert.deepEqual(await inTrash(ann.who), [later]);
  assert.ok(await isThere(later));
  assert.deepEqual(said(), []);
});

/** Has `then` happen once as the plugin hands an act to Pi Roam, which refuses it as it does when a session ends while its worker takes one. */
async function endsAtSend(then: () => Promise<void>): Promise<void> {
  const runtime = (await server.host.registry(ServerRuntime, context)).value;
  const { host } = runtime;
  const root: typeof host.root = (run, ctx) => host.root((own) => {
    const get = own.get.bind(own);
    const first = async (...asked: Parameters<typeof get>) => {
      const got = await get(...asked);
      if (asked[0].name !== SessionControl.name) return got;
      return having(got, "send", async () => {
        Object.defineProperty(runtime, "host", { configurable: true, value: host });
        await then();
        throw forbidden("sessions: this session's work ended");
      });
    };
    Object.defineProperty(own, "get", { configurable: true, value: first });
    return run(own);
  }, ctx);
  Object.defineProperty(runtime, "host", { configurable: true, value: { root, hold: host.hold.bind(host) } });
}

void it("rule: an act that is on its way to Exo as its surface is archived, as Delete does first, is over without an error in the log", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  await setModel(server, await owner(server, context), "http://127.0.0.1:9/nobody"); // Without one the act would wait. None is asked: the act never gets there.
  await clientOf(server, ann.who, ann.session);
  const named = await (await server.client(ann.who, context)).get(SurfaceName, { session: ann.session }, context);
  assert.deepEqual(await named.rename({ name: "Trip" }, context), { ok: true }); // No model is asked for a name.
  let isArchived = false;
  await endsAtSend(async () => { await setArchived(ann.session, ann.place, true); isArchived = true; });
  const acts = await (await server.client(ann.who, context)).get(SurfaceActs, { session: ann.session }, context);
  assert.deepEqual(await acts.request({ page: "a page", cause: "ask", text: "Work", ref: null }, context), { ok: true });
  await comes("the end of the act", () => isArchived && waitingActs(server.dataDir, ann.session) === 0);
  assert.deepEqual(said(), []);
});

void it("roam-home#trash-end: a surface whose week ended while the server was off is gone once it is on", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const { until: end } = await remove(ann.who, ann.session);
  const { dataDir } = server;
  await server.stop(context);
  clock.set(end + 5 * HOUR);
  server = await startServer({ dataDir });
  await gone(server, ann.session);
  assert.equal(await isThere(ann.session), false);
});

void it("roam-home#trash-restore: restored, it is not removed; deleted again it has a new full week, and Restore of the first deletion does nothing", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const first = await remove(ann.who, ann.session);
  clock.set(START + 72 * HOUR);
  assert.equal(await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion: first.deletion }, context)), "restored");
  assert.equal(await archivedAt(ann.session), 0);
  assert.deepEqual(ownPlacesOf(server.dataDir, ann.session).filter((name) => name === "trash"), []);
  const second = await remove(ann.who, ann.session);
  assert.equal(second.until, START + 72 * HOUR + WEEK);
  clock.set(first.until);
  await looked(ann.who);
  assert.equal(await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion: first.deletion }, context)), "over");
  assert.deepEqual(await inTrash(ann.who), [ann.session]);
  assert.ok(await isThere(ann.session));
  clock.set(second.until);
  assert.equal(await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion: second.deletion }, context)), "over");
  await gone(server, ann.session);
});

void it("roam-home#trash-restore: one archived before its Delete has its week from the Delete, and is archived again after Restore", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  await setArchived(ann.session, ann.place, true);
  const stamp = await archivedAt(ann.session);
  clock.set(START + 2 * WEEK);
  const { deletion, until: end } = await remove(ann.who, ann.session);
  assert.equal(end, START + 3 * WEEK);
  assert.equal(await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion }, context)), "restored");
  assert.equal(await archivedAt(ann.session), stamp);
  clock.set(end + HOUR);
  await looked(ann.who);
  assert.equal(await archivedAt(ann.session), stamp);
});

void it("roam-home#trash-roam: never removed: archived without our Delete, restored in Pi Roam, or restored and archived again there while the plugin was off", async () => {
  server = await startServer();
  const [ann, bea, cat] = [await withSurface("Ann"), await withSurface("Bea"), await withSurface("Cat")];
  await setArchived(ann.session, ann.place, true);
  await remove(bea.who, bea.session);
  const { until: end } = await remove(cat.who, cat.session);
  const { dataDir } = server;
  await server.stop(context);
  const without = await leanServer({ plugins: [], dataDir });
  await setArchived(bea.session, bea.place, false, without);
  clock.set(START + HOUR);
  await setArchived(cat.session, cat.place, false, without);
  await setArchived(cat.session, cat.place, true, without);
  await without.stop(context);
  clock.set(end + WEEK);
  server = await startServer({ dataDir });
  for (const { who } of [ann, bea, cat]) await looked(who);
  assert.deepEqual(await Promise.all([ann, bea, cat].map(({ session }) => archivedAt(session))), [START, 0, START + HOUR]);
  assert.deepEqual([await inTrash(bea.who), await inTrash(cat.who)], [[], []]);
  for (const { session } of [bea, cat]) assert.ok(!ownPlacesOf(dataDir, session).includes("trash"), "its record is gone too");
});

for (const lost of ["role", "account"] as const) {
  void it(`roam-home#trash-end: whoever deleted it lost their ${lost}: gone at 168 hours, not before`, async () => {
    server = await startServer();
    const ann = await withSurface("Ann");
    const { until: end } = await remove(ann.who, ann.session);
    const things = await thingsStore(server.host, context);
    const party = { kind: "person", person: ann.who.person } as const;
    if (lost === "role") for (const { at } of await things.rolesOf(party, context)) await things.unsetRole({ workspace: at as WorkspaceId, party }, context).catch(() => undefined);
    else
      await (await server.client(await owner(server, context), context)).root(async (ctx) => {
        await (await ctx.get(AllPeople, {})).removePerson({ person: ann.who.person }, ctx);
      }, context);
    await assert.rejects((await server.client(ann.who, context)).root(async (ctx) => { await ctx.get(ArchivedList, { workspace: ann.place, screen: "a test" }); }, context), /nothing given here/);
    clock.set(end - 1);
    await new Promise((done) => setTimeout(done, 300));
    assert.ok(await isThere(ann.session));
    clock.set(end);
    await gone(server, ann.session);
    assert.equal(await isThere(ann.session), false);
  });
}

void it("roam-home#trash-end: while Pi Roam is silent nothing is deleted, Trash says that it is late and gives no Restore, the log says it once, and it is done once Pi Roam answers", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const { deletion, until: end } = await remove(ann.who, ann.session);
  const { host } = server;
  const root = host.root.bind(host);
  // Pi Roam answers nobody any more who asks as Ann; the Pi's owner it would answer, and is not asked.
  host.root = ((work, ctx, options) => (options?.principal?.kind === "person" && options.principal.person === ann.who.person ? new Promise(() => undefined) : root(work, ctx, options)));
  try {
    clock.set(end);
    const halfAnHour = () => { clock.set(clock.now() + HOUR / 2); };
    await comes("Trash saying that it is late", async () => (await listed(ann.who)).some(({ late }) => late), halfAnHour);
    // It is tried again and again meanwhile.
    for (const later = clock.now() + 4 * HOUR; clock.now() < later; ) {
      halfAnHour();
      await new Promise((done) => setTimeout(done, 25));
    }
    assert.ok(await isThere(ann.session));
    assert.equal(await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion }, context)), "over");
    assert.equal(said().filter((line) => line.includes("does not answer")).length, 1, said().join("\n"));
  } finally {
    host.root = root;
  }
  await comes("its end", async () => !(await isThere(ann.session)), () => { clock.set(clock.now() + HOUR); });
  await gone(server, ann.session);
});

void it("roam-home#trash-end: an error of Pi Roam's that is no refusal deletes nothing, the owner is not asked instead, the log says it once, and it is done once Pi Roam answers", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const { until: end } = await remove(ann.who, ann.session);
  const { host } = server;
  const root = host.root.bind(host);
  let failed = 0;
  host.root = ((work, ctx, options) => {
    if (options?.principal?.kind !== "person" || options.principal.person !== ann.who.person) return root(work, ctx, options);
    failed += 1;
    return Promise.reject(new Error("the store is busy"));
  });
  try {
    clock.set(end);
    await comes("a third try", () => failed >= 3, () => { clock.set(clock.now() + HOUR / 2); });
    assert.ok(await isThere(ann.session));
    assert.equal(said().filter((line) => line.includes("the store is busy")).length, 1, said().join("\n"));
  } finally {
    host.root = root;
  }
  await comes("its end", async () => !(await isThere(ann.session)), () => { clock.set(clock.now() + HOUR); });
  await gone(server, ann.session);
});

void it("roam-home#home-stays: a record of ours that names a Home, or a place with a Home in it, removes neither, and the Home opens with its work", async () => {
  server = await startServer();
  const [ann, bea] = [await withSurface("Ann"), await withSurface("Bea")];
  const things = await thingsStore(server.host, context);
  await putItinerary(server, ann.home);
  await putItinerary(server, bea.home);
  // By hand, as no Delete does: archived by server code, which our lock does not hold, and recorded with the right stamps.
  await setArchived(ann.home, ann.place, true);
  await things.setArchived({ workspace: bea.place, parent: things.pi, archived: true }, context);
  const placeSession = bea.place as string as SessionId;
  for (const [session, place, who] of [[ann.home, ann.place, ann.who], [placeSession, things.pi, bea.who]] as const)
    addDeletion(server.dataDir, { session, place, person: who.person, stamp: (await archivedAt(session)) ?? 0, until: START + WEEK });
  server = await server.restart(context);
  for (const at of [START + WEEK - 1, START + WEEK, START + WEEK + HOUR, START + 2 * WEEK]) {
    clock.set(at);
    await looked(ann.who);
    assert.deepEqual([await isThere(ann.home), await isThere(placeSession)], [true, true]);
  }
  assert.equal(said().filter((line) => line.includes("it is a Home")).length, 1, said().join("\n"));
  assert.equal(said().filter((line) => line.includes("a place with a Home")).length, 1);
  const again = await thingsStore(server.host, context);
  await setArchived(ann.home, ann.place, false);
  await again.setArchived({ workspace: bea.place, parent: again.pi, archived: false }, context);
  for (const { home } of [ann, bea]) await savedAs(server, home, ...ITS_LINES);
});

void it("roam-home#home-stays: while a Home lies archived no purge goes on, and it is done once that Home is restored", async () => {
  server = await startServer();
  const [ann, bea] = [await withSurface("Ann"), await withSurface("Bea")];
  await livesIn(server, await thingOf(server, bea.who, HomeKeeperKind, spaceOf(bea.home)), spaceOf(bea.home));
  const { until: end } = await remove(ann.who, ann.session);
  await setArchived(bea.home, bea.place, true);
  clock.set(end);
  await comes("Trash saying that it is late", async () => (await listed(ann.who)).some(({ late }) => late));
  assert.ok(await isThere(ann.session));
  await setArchived(bea.home, bea.place, false);
  clock.set(end + HOUR);
  await gone(server, ann.session);
  assert.equal(said().length, 1, said().join("\n"));
});

const RECORDED = "          await setArchived(record, true, ctx)";
const ARCHIVED = "          await settle(record, ctx, true);";
const REMOVES = "              await move.removeWorkspace(";
const REMOVED = "            const left = await stands(record, ctx);";
for (const [when, stop] of [["between our record and Pi Roam's archive", RECORDED], ["just after Pi Roam's archive", ARCHIVED], ["in the purge, before the removal", REMOVES], ["in the purge, after the removal", REMOVED]] as const) {
  void it(`roam-home#trash-end: a stop ${when} ends whole after the next start`, async () => {
    const copy = await copyStoppingBefore("home/trash/store.ts", stop);
    try {
      const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
      server = await startRoam({ plugin: copy.dir, dataDir });
      const ann = await withSurface("Ann");
      const isDeleting = stop === RECORDED || stop === ARCHIVED;
      const deleting = remove(ann.who, ann.session).catch(() => undefined);
      if (!isDeleting) {
        await deleting;
        clock.set(START + WEEK);
      }
      await copy.stopped();
      copy.dieThere();
      if (isDeleting) await deleting;
      await server.stop(context);
      server = await startServer({ dataDir });
      if (!isDeleting) await gone(server, ann.session);
      else await looked(ann.who);
      assert.equal(await archivedAt(ann.session), stop === RECORDED ? 0 : stop === ARCHIVED ? START : undefined);
      assert.deepEqual((await listed(ann.who)).map(({ until: at }) => at), stop === ARCHIVED ? [START + WEEK] : []);
    } finally {
      await copy.remove();
    }
  });
}

const DECIDED = '          if (record?.deletion !== deletion || record.step !== "ending") return {};';
for (const meanwhile of ["restored", "restored and archived again", "a Home archived"] as const) {
  void it(`roam-home#trash-end: ${meanwhile} in Pi Roam between our save and the removal: not removed, and our Restore is refused`, async () => {
    const copy = await copyStoppingBefore("home/trash/store.ts", DECIDED);
    try {
      server = await startRoam({ plugin: copy.dir });
      const [ann, bea] = [await withSurface("Ann"), await withSurface("Bea")];
      await livesIn(server, await thingOf(server, bea.who, HomeKeeperKind, spaceOf(bea.home)), spaceOf(bea.home));
      const { deletion, until: end } = await remove(ann.who, ann.session);
      clock.set(end);
      await copy.stopped();
      assert.equal(await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion }, context)), "over");
      assert.equal(await archivedAt(ann.session), START);
      if (meanwhile === "a Home archived") await setArchived(bea.home, bea.place, true);
      else {
        await setArchived(ann.session, ann.place, false);
        if (meanwhile === "restored and archived again") await setArchived(ann.session, ann.place, true);
      }
      copy.goOn();
      await comes("a word in the log", () => said().length > 0);
      assert.equal(await archivedAt(ann.session), { restored: 0, "restored and archived again": end, "a Home archived": START }[meanwhile]);
      assert.match(said()[0] ?? "", { restored: /it was restored$/, "restored and archived again": /not that of its Delete$/, "a Home archived": /a Home lies archived/ }[meanwhile]);
      if (meanwhile !== "a Home archived") {
        assert.deepEqual(await inTrash(ann.who), []);
        return;
      }
      await setArchived(bea.home, bea.place, false);
      clock.set(end + HOUR);
      await gone(server, ann.session);
    } finally {
      await copy.remove();
    }
  });
}

const SAVES = '      await change(record, { step: "ending" }, ctx, (tx) => {';
const CHECKED = "              assertSession(now);";
for (const [when, stop] of [["the look and the save", SAVES], ["the save and the removal", CHECKED]] as const) {
  void it(`roam-home#trash-end: the clock set back between ${when}: nothing is deleted before 168 hours, and it is done once they are over`, async () => {
    const copy = await copyStoppingBefore("home/trash/store.ts", stop);
    try {
      server = await startRoam({ plugin: copy.dir });
      const ann = await withSurface("Ann");
      const { deletion, until: end } = await remove(ann.who, ann.session);
      clock.set(end);
      await copy.stopped();
      clock.set(end - HOUR);
      copy.goOn();
      if (stop === SAVES) {
        await looked(ann.who);
        assert.deepEqual((await listed(ann.who)).map(({ until, late }) => [until, late]), [[end, false]]);
      } else {
        await comes("a word in the log", () => said().length > 0);
        assert.match(said()[0] ?? "", /the clock was set back/);
        assert.equal(await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion }, context)), "over");
      }
      clock.set(end - 1);
      await looked(ann.who);
      await new Promise((done) => setTimeout(done, 100)); // the job, were it to remove it now
      assert.equal(await archivedAt(ann.session), START);
      assert.equal(said().length, stop === SAVES ? 0 : 1, said().join("\n"));
      await comes("its end", async () => !(await isThere(ann.session)), () => { clock.set(Math.max(end, clock.now() + HOUR)); });
      await gone(server, ann.session);
    } finally {
      await copy.remove();
    }
  });
}

void it("roam-home#trash: only a person deletes, lists and restores, never a Home, and only where Pi Roam gives them Move", async () => {
  server = await startServer();
  const ann = await withSurface("Ann");
  const bob = await personAt(server, "Bob");
  const before = storedRows(server.dataDir, ann.session);
  for (const caller of [{ kind: "worker", session: ann.session }, await agentWithAdmin(server, ann.who, ann.place), { kind: "server" }] as const satisfies readonly PiRoamPrincipal[])
    await assert.rejects(heldTrash(caller, server), /only a person has a Trash/);
  await assert.rejects(remove(bob, ann.session), /does not let/);
  await assert.rejects(remove(ann.who, ann.home));
  await assert.rejects(remove(ann.who, ann.place as string as SessionId));
  await assert.rejects(archive(server, ann.who, ann.place, spaceOf(ann.home)));
  assert.deepEqual([await archivedAt(ann.session), await archivedAt(ann.home)], [0, 0]);
  const { deletion } = await remove(ann.who, ann.session);
  assert.equal(await trashOf(bob, (trash) => trash.restore({ session: ann.session, deletion }, context)), "over");
  assert.equal(await archivedAt(ann.session), START);
  await trashOf(ann.who, (trash) => trash.restore({ session: ann.session, deletion }, context));
  assert.deepEqual(storedRows(server.dataDir, ann.session), before);
});

void it("rule: a worker asks what of its session is to be stopped and has its answer while another surface's Delete is being saved, and when it goes to sleep as it asks, no fault is in the log; asked while its own is, it hears of that", async () => {
  const copy = await copyStoppingBefore("home/trash/store.ts", "if (now?.deletion !== deletion || now.step !== step) return false;");
  try {
    server = await startServer({ folder: copy.dir });
    const [{ session }, other] = [await withSurface("Mia"), await withSurface("Ola")];
    // Only where a worker has been is there anything to stop.
    await server.host.root(async (ctx) => { await (await ctx.get(ExoConversation, { session: other.session })).free({}, ctx); }, context);
    const faults = server.errors.length;
    const deleted = remove(other.who, other.session);
    await copy.stopped();
    const asks = async (surface: SessionId) => {
      const worker = await server.client(exoOf(surface), context);
      return { worker, due: (await worker.get(TrashedWork, { session: surface }, context)).due({}, context) };
    };
    const { worker, due } = await asks(session);
    const itsOwn = (await asks(other.session)).due;
    const answer = await Promise.race([due, sleep(2_000, "it waits for the Delete")]);
    const early = await Promise.race([itsOwn, sleep(300, "no answer yet")]);
    await worker.close(context);
    await sleep(300); // Until the server has heard that it went.
    copy.goOn();
    const { deletion } = await deleted;
    assert.equal(await (await asks(session)).due, null, "the next worker");
    assert.deepEqual(server.errors.slice(faults), []);
    assert.equal(answer, null);
    assert.equal(early, "no answer yet");
    assert.equal(await itsOwn, deletion);
  } finally {
    await copy.remove();
  }
});
