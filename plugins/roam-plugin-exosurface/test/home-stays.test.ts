// roam-home#acceptance-home-stays, all but its saved work: nobody deletes or archives a person's Home, or the place it is in.
// Through Pi Roam's own calls on its offline test server with the plugin installed, as its own screens and tools make them.
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type Reference, type SessionId, until, withTicks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { MyHome } from "../home/contract.ts";
import { HomeKeeperKind, HomesStayKind } from "../home/stays/contract.ts";
import { startServer } from "./start-server.ts";
import { agentWithAdmin, archive, childrenOf, type ClientCtx, copyStoppingBefore, inside, livesIn, lockIs, makeSession, moving, remove, startRoam, thingOf } from "./support/roam-window.ts";

/** What Pi Roam answers a removal or an archive that our lock refuses. */
const KEPT = /is kept while .* is locked by pi/u;

let server: TestServer;
let pi: WorkspaceId;
before(async () => {
  server = await startServer();
  ({ pi } = await thingsStore(server.host, context));
  await lockIs(server, true);
});
after(() => server.close(context));

for (const who of ["the person", "an owner of the Pi", "an agent with Admin"] as const) {
  void it(`roam-home#acceptance-home-stays: ${who} deletes and archives neither Home nor its place`, async () => {
    const mia = await adminIn(server, "Mia");
    const { place, home } = await homeOf(server, mia);
    const caller = who === "the person" ? mia : who === "an owner of the Pi" ? await owner(server, context) : await agentWithAdmin(server, mia, place);
    const spare = await makeSession(await thingsStore(server.host, context), place, "Plan", mia);

    await assert.rejects(remove(server, caller, place, home), KEPT, "deletes Home");
    await assert.rejects(archive(server, caller, place, home), KEPT, "archives Home");
    await assert.rejects(remove(server, caller, pi, place), KEPT, "deletes the place");
    await assert.rejects(archive(server, caller, pi, place), KEPT, "archives the place");
    await remove(server, caller, place, workspaceOf(spare)); // it is Home that stays, not that they may not

    assert.deepEqual(await homeOf(server, mia), { place, home }, "the same Home opens");
    assert.deepEqual(server.errors, []);
  });
}

void it("roam-home#acceptance-home-stays: a Home renamed and moved is kept where it is", async () => {
  const una = await adminIn(server, "Una");
  const { place, home } = await homeOf(server, una);
  await inside(server, una, home, async (held, ctx) => {
    const rename = withTicks(held, "rename");
    assert.ok(rename !== undefined);
    await rename.setName({ name: "Mine" }, ctx);
  });
  await moving(server, una, place, (move, ctx) => move.moveWorkspace({ workspace: home, to: pi }, ctx));
  assert.deepEqual(await childrenOf(server, place), []);
  await assert.rejects(remove(server, una, pi, home), KEPT);
  await assert.rejects(archive(server, una, pi, home), KEPT);
});

void it("roam-home#acceptance-home-stays: what keeps a Home comes back by itself when it is moved out", async () => {
  const [ada, leo] = await Promise.all([adminIn(server, "Ada"), adminIn(server, "Leo")]);
  const [hers, his] = await Promise.all([homeOf(server, ada), homeOf(server, leo)]);
  const [keeper, other] = await Promise.all([thingOf(server, ada, HomeKeeperKind, hers.home), thingOf(server, leo, HomeKeeperKind, his.home)]);
  assert.notEqual(keeper, other, "two Homes made at once each have their own");

  await moving(server, ada, hers.place, (move, ctx) => move.moveThing({ thing: keeper, from: hers.home }, ctx));
  await livesIn(server, keeper, hers.home);
  await assert.rejects(remove(server, ada, hers.place, hers.home), KEPT);
  await assert.rejects(moving(server, ada, hers.home, (move, ctx) => move.removeThing({ thing: keeper }, ctx)), KEPT);
  assert.equal(await thingOf(server, leo, HomeKeeperKind, his.home), other);
  assert.deepEqual(server.errors, []);
});

void it("roam-home#acceptance-home-stays: a Home that server code removes or archives as it is made fails nothing, and is kept again once restored", async () => {
  const things = await thingsStore(server.host, context);
  const made = await Promise.all(Array.from({ length: 20 }, (_, n) => adminIn(server, `Ida ${String(n)}`)));
  await Promise.all(made.map(async (who, n) => {
    const { place, home } = await homeOf(server, who);
    if (n % 2 === 0) return things.removeWorkspace({ workspace: place, parent: pi }, context);
    for (const archived of [true, false]) await things.setArchived({ workspace: home, parent: place, archived }, context);
    const keeper = await thingOf(server, who, HomeKeeperKind, home);
    await moving(server, who, place, (move, ctx) => move.moveThing({ thing: keeper, from: home }, ctx));
    await livesIn(server, keeper, home);
    return assert.rejects(remove(server, who, place, home), KEPT);
  }));
  assert.deepEqual(server.errors, []);
});

void it("roam-home#acceptance-home-stays: a Home from before is kept from the server's start, with nobody opening it", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
  // Recorded and not kept: how the version before left every Home.
  const copy = await copyStoppingBefore("home/open-home.ts", "  await keepHome(person, recorded, ctx);");
  try {
    const old = await startRoam({ plugin: copy.dir, dataDir });
    const [nia, sam] = [await adminIn(old, "Nia"), await adminIn(old, "Sam")];
    const opening = [nia, sam].map(async (who) => (await old.client(who, context)).root(async (ctx) => (await ctx.get(MyHome, {})).open({}, ctx), context).catch(() => undefined));
    await copy.stoppedFor(nia.person);
    await copy.stoppedFor(sam.person);
    copy.dieThere();
    await Promise.all(opening);
    await old.stop(context);

    let next = await startServer({ dataDir });
    try {
      for (const run of ["the first start", "a second start"]) {
        await lockIs(next, true);
        const root = (await thingsStore(next.host, context)).pi;
        const keepers = [];
        for (const place of (await childrenOf(next, root)).filter((id) => id !== root)) {
          const [home] = await childrenOf(next, place);
          if (home === undefined) continue;
          keepers.push(await thingOf(next, await owner(next, context), HomeKeeperKind, home));
          await assert.rejects(remove(next, await owner(next, context), place, home), KEPT, run);
        }
        assert.equal(new Set(keepers).size, 2, `${run}: each Home has its own`);
        if (run === "the first start") next = await next.restart(context);
      }
      assert.deepEqual(next.errors, []);
    } finally {
      await next.close(context);
    }
  } finally {
    await copy.remove();
    await rm(dataDir, { recursive: true, force: true });
  }
});

const ENTRY = `"${HomesStayKind.name}": { "value": { "homesStay": true }, "lock": true }`;

void it("roam-home#acceptance-home-stays: the entry goes into the Pi's own pi.json, and nothing else in it changes", async () => {
  const file = await piJson(server);
  assert.equal(await readFile(file, "utf8"), `{\n  "kinds": { ${ENTRY} }\n}\n`, "made where there was none");
  assert.equal((await stat(file)).mode & 0o777, 0o600);

  const theirs = (entry: string) => `// ours\n{\n\t"kinds": {${entry}\n\t\t// "not": {this}\n\t\t"their.kind": { "value": { "a": "} // \\" {" } }, // theirs\n\t},\n}\n`;
  await writeFile(file, theirs(""), { mode: 0o640 });
  await chmod(file, 0o640);
  await lockIs(server, false);
  await lockIs(server, true);
  assert.equal(await readFile(file, "utf8"), theirs(`\n\t\t${ENTRY},`), "taken out while the server runs, it is written again");
  assert.equal((await stat(file)).mode & 0o777, 0o640);
});

for (const { file, text, mode, problem } of [
  { file: "broken", text: `{ "kinds": { `, mode: 0o600, problem: "broken" },
  { file: "read-only", text: `{ "kinds": {} }\n`, mode: 0o400, problem: "readOnly" },
] as const) {
  void it(`roam-home#acceptance-home-stays: a ${file} pi.json is left alone, and an owner reads why Homes are not kept`, async (t) => {
    const logged = t.mock.method(console, "error");
    const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
    await writeFile(join(dataDir, "pi.json"), text, { mode });
    const its = await startServer({ dataDir });
    try {
      const path = await piJson(its);
      const tom = await owner(its, context);
      const { place, home } = await homeOf(its, tom);
      const problemIs = (wanted: string | null) => inSwitch(its, tom, async (read, ctx) => { await until(read.problem, (now) => now === wanted, within(`the problem ${String(wanted)}`, ctx)); });
      await problemIs(problem);
      assert.equal(await readFile(path, "utf8"), text);
      assert.equal(logged.mock.calls.filter((call) => call.arguments.join(" ").includes("Homes are not kept")).length, 1, "one line in the log");

      await chmod(path, 0o600);
      await writeFile(path, `{ "kinds": { ${ENTRY} } }`);
      await problemIs(null);
      await assert.rejects(remove(its, tom, place, home), KEPT, "kept once an owner has mended it");
    } finally {
      await its.close(context);
      await rm(dataDir, { recursive: true, force: true });
    }
  });
}

/** A new person who may delete and archive whatever is in the Pi. */
async function adminIn(on: TestServer, name: string): Promise<PagePerson> {
  return person(on, { name, in: [(await thingsStore(on.host, context)).pi], role: "admin" }, context);
}

/** `who` opens Exo: their Home, and the place it is in. */
async function homeOf(on: TestServer, who: PagePerson): Promise<{ readonly place: WorkspaceId; readonly home: WorkspaceId }> {
  return (await on.client(who, context)).root(async (ctx) => {
    const mine = await ctx.get(MyHome, {});
    const opened = await mine.open({}, ctx);
    assert.ok(opened.kind === "open");
    const place = await until(mine.place, (known) => known !== null, within("the person's place", ctx));
    assert.ok(place !== null);
    return { place, home: workspaceOf(opened.session) };
  }, context);
}

const workspaceOf = (session: SessionId) => session as string as WorkspaceId;

/** Our switch, as `who` reads it on Pi Roam's settings screen. */
async function inSwitch(on: TestServer, who: PiRoamPrincipal, act: (read: SwitchRead, ctx: ClientCtx) => Promise<void>): Promise<void> {
  const { pi: workspace } = await thingsStore(on.host, context);
  const thing = await thingOf(on, who, HomesStayKind, workspace);
  await (await on.client(who, context)).root(async (ctx) => {
    const read = readOf(await ctx.get(HomesStayKind.contract, { workspace, thing }));
    assert.ok(read !== undefined);
    await act(read, ctx);
  }, context);
}
const readOf = (held: Reference<typeof HomesStayKind.contract>) => withTicks(held, "read");
type SwitchRead = NonNullable<ReturnType<typeof readOf>>;

/** The Pi's own pi.json: the test server's own folder's, never a real Pi's. */
async function piJson(on: TestServer): Promise<string> {
  const dataDir = await realpath(on.dataDir);
  assert.ok(dataDir.startsWith((await realpath(tmpdir())) + sep), "the test server keeps its data in the temporary folder");
  return join(dataDir, "pi.json");
}
