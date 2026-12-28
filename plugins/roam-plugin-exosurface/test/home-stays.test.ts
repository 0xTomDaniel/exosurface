// roam-home#acceptance-home-stays: nobody deletes or archives a person's Home, or the place it is in, and its work stays.
// Through Pi Roam's own calls on its offline test server with the plugin installed, as its own screens and tools make them.
import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, readFile, realpath, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, FilePolicy, type PiRoamPrincipal, type Reference, type SessionId, sessionOf, sleep, until, uuidv7, withTicks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { openSaved } from "../demo/saved-surface.ts";
import { MyHome } from "../home/contract.ts";
import { HomeKeeperKind, HomesStayKind } from "../home/stays/contract.ts";
import { PlaceStore } from "../home/store.ts";
import { putEntry } from "../home/stays/pi-json.ts";
import { startServer } from "./start-server.ts";
import { agentWithAdmin, archive, childrenOf, type ClientCtx, copyStoppingBefore, inside, ITS_LINES, livesIn, lockIs, makeSession, moving, putItinerary, remove, startRoam, thingOf } from "./support/roam-window.ts";
import { clientOf, exoOf } from "./support.ts";

/** What Pi Roam answers a removal or an archive that our lock refuses. */
const KEPT = /is kept while .* is locked by pi/u;

let server: TestServer;
let pi: WorkspaceId;
before(async () => {
  server = await startServer({ dataDir: await mkdtemp(join(tmpdir(), "exo-data-")) }); // with no pi.json: a Pi's first start
  ({ pi } = await thingsStore(server.host, context));
  await lockIs(server, true);
});
after(() => server.close(context));

for (const who of ["the person", "an owner of the Pi", "an agent with Admin"] as const) {
  void it(`roam-home#acceptance-home-stays: ${who} deletes and archives neither Home nor its place`, async () => {
    const mia = await adminIn(server, "Mia");
    const { place, home } = await keptHomeOf(server, mia);
    const caller = who === "the person" ? mia : who === "an owner of the Pi" ? await owner(server, context) : await agentWithAdmin(server, mia, place);
    await putItinerary(server, sessionOf(home));
    const written = await workOn(home);
    const spare = await makeSession(await thingsStore(server.host, context), place, "Plan", mia);

    await assert.rejects(remove(server, caller, place, home), KEPT, "deletes Home");
    await assert.rejects(archive(server, caller, place, home), KEPT, "archives Home");
    await assert.rejects(remove(server, caller, pi, place), KEPT, "deletes the place");
    await assert.rejects(archive(server, caller, pi, place), KEPT, "archives the place");
    await remove(server, caller, place, workspaceOf(spare)); // it is Home that stays, not that they may not

    assert.deepEqual(await homeOf(server, mia), { place, home }, "the same Home opens");
    assert.deepEqual(await workOn(home), written, "with its saved work");
    assert.deepEqual(server.errors, []);
  });
}

void it("roam-home#acceptance-home-stays: a Home renamed and moved is kept where it is", async () => {
  const una = await adminIn(server, "Una");
  const { place, home } = await keptHomeOf(server, una);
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

void it("roam-home#acceptance-home-stays: a Home whose window closes right after it is recorded is kept, with nobody opening it again", async () => {
  const copy = await copyStoppingBefore("home/open-home.ts", "  return recorded;");
  try {
    const on = await startRoam({ plugin: copy.dir });
    try {
      const nia = await adminIn(on, "Nia");
      const opening = homeOf(on, nia).catch(() => undefined);
      await copy.stoppedFor(nia.person);
      copy.dieThere();
      await opening;
      await lockIs(on, true);
      const tom = await owner(on, context);
      const { place, home } = await recordedHome(on, nia);
      await thingOf(on, tom, HomeKeeperKind, home);
      await assert.rejects(remove(on, tom, place, home), KEPT);
    } finally {
      await on.close(context);
    }
  } finally {
    await copy.remove();
  }
});

void it("roam-home#acceptance-home-stays: a Home from before is kept from the server's start, with nobody opening it, and so is one archived over a start", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
  const copy = await copyStoppingBefore("home/stays/keep.ts", "  const { thing } = await makeThing(");
  try {
    const old = await startRoam({ plugin: copy.dir, dataDir });
    const people = [await adminIn(old, "Nia"), await adminIn(old, "Sam")] as const;
    const [hers, his] = [await homeOf(old, people[0]), await homeOf(old, people[1])];
    // Recorded, with no number and no thing: how the version before left every Home.
    await old.host.root(async (ctx) => {
      const store = await ctx.get(PlaceStore, {});
      for (const { home } of [hers, his]) await store.forget({ session: home as string as SessionId }, ctx);
    }, context);
    copy.dieThere();
    await old.stop(context);

    let next = await startServer({ dataDir });
    try {
      await lockIs(next, true);
      const tom = await owner(next, context);
      const keepers = [await thingOf(next, tom, HomeKeeperKind, hers.home), await thingOf(next, tom, HomeKeeperKind, his.home)] as const;
      assert.notEqual(keepers[0], keepers[1], "each Home has its own");
      for (const { place, home } of [hers, his]) await assert.rejects(remove(next, tom, place, home), KEPT);

      const archived = async (is: boolean) => (await thingsStore(next.host, context)).setArchived({ workspace: hers.home, parent: hers.place, archived: is }, context);
      await archived(true);
      next = await next.restart(context);
      await lockIs(next, true);
      await assert.rejects(remove(next, tom, his.place, his.home), KEPT, "after a second start");
      await archived(false);
      await moving(next, tom, hers.place, (move, ctx) => move.moveThing({ thing: keepers[0], from: hers.home }, ctx));
      await livesIn(next, keepers[0], hers.home);
      await assert.rejects(remove(next, tom, hers.place, hers.home), KEPT, "restored");
      assert.deepEqual(next.errors, []);
    } finally {
      await next.close(context);
    }
  } finally {
    await copy.remove();
    await rm(dataDir, { recursive: true, force: true });
  }
});

void it("roam-home#acceptance-home-stays: the Home in the store an older build left opens as the same one, and is kept", async () => {
  const older = await openSaved();
  try {
    assert.deepEqual(older.lost, []);
    const recorded = await recordedHome(older.server, older.ann);
    assert.deepEqual(await keptHomeOf(older.server, older.ann), recorded);
    await lockIs(older.server, true);
    await assert.rejects(remove(older.server, await owner(older.server, context), recorded.place, recorded.home), KEPT);
  } finally {
    await older.close();
  }
});

void it("roam-home#acceptance-home-stays: a recorded Home that is gone, of whose deletion the plugin heard nothing, takes no number from another", async () => {
  const kim = await adminIn(server, "Kim");
  const gone = uuidv7() as SessionId;
  await server.host.root(async (ctx) => {
    const store = await ctx.get(PlaceStore, {});
    await store.save({ person: kim.person, place: pi, made: true, home: gone }, ctx);
    const ends = within("its number to be free", ctx);
    while ((await store.homes.above.page({ number: 0 }, 100, ends)).items.some(({ home }) => home === gone)) await sleep(20, ends);
  }, context);
  assert.deepEqual(server.errors, []);
});

for (const [there, text] of [["no pi.json", undefined], ["a pi.json without our entry", "{}\n"]] as const) {
  void it(`roam-home#acceptance-home-stays: a start on ${there} is answered once Pi Roam has our entry, so that no stop comes between`, async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "exo-data-"));
    if (text !== undefined) {
      await writeFile(join(dataDir, "pi.json"), text, { mode: 0o600 });
      await utimes(join(dataDir, "pi.json"), 0, 0); // saved long ago
    }
    const its = await startServer({ dataDir });
    try {
      await its.host.root(async (ctx) => {
        const { kinds } = await ctx.get(FilePolicy, {});
        assert.ok(kinds.value.some(({ kind, lock }) => kind === HomesStayKind.name && lock?.state === "inForce"), "the lock is in force");
      }, context);
    } finally {
      await its.close(context);
    }
  });
}

void it("roam-home#acceptance-home-stays: a test server not given its data has our entry before it starts, and nothing writes there", async () => {
  const its = await startServer();
  try {
    await lockIs(its, true);
    const made = async (name: string) => (await stat(join(its.dataDir, name))).birthtimeMs;
    const [entry, others] = [await made("pi.json"), (await readdir(its.dataDir)).filter((name) => name !== "pi.json")];
    assert.ok(others.length > 0);
    for (const name of others) assert.ok(entry <= (await made(name)), `pi.json is older than ${name}`);
  } finally {
    await its.close(context);
  }
});

void it("roam-home#acceptance-home-stays: a server that stops writes no pi.json any more", async () => {
  const folder = await mkdtemp(join(tmpdir(), "exo-stopping-"));
  try {
    await assert.rejects(putEntry(join(folder, "pi.json"), AbortSignal.abort()), { name: "AbortError" });
    assert.deepEqual(await readdir(folder), []);
  } finally {
    await rm(folder, { recursive: true, force: true });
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

void it("roam-home#acceptance-home-stays: the entry goes into every form of pi.json that Pi Roam reads, and into no other", async () => {
  const ours = `"${HomesStayKind.name}"`;
  const right = `{ "value": { "homesStay": true }, "lock": true }`;
  const forms: readonly (readonly [form: string, before: string, after: string | undefined])[] = [
    ["two equal kinds: the last, as JSON reads it", `{\n  "kinds": { "a": {} },\n  "kinds": { "b": {} }\n}\n`, `{\n  "kinds": { "a": {} },\n  "kinds": { ${ENTRY}, "b": {} }\n}\n`],
    ["ours twice", `{ "kinds": { ${ours}: { "lock": 1 }, ${ours}: { "lock": 2 } } }`, `{ "kinds": { ${ours}: { "lock": 1 }, ${ours}: ${right} } }`],
    ["ours, wrong", `{ "kinds": { ${ours}: { "value": { "homesStay": false } }, "b": {} } }`, `{ "kinds": { ${ENTRY}, "b": {} } }`],
    ["no kinds", `{\n    "a": []\n}`, `{\n    "kinds": { ${ENTRY} },\n    "a": []\n}`],
    ["a byte order mark", `\uFEFF{\n}\n`, `\uFEFF{\n  "kinds": { ${ENTRY} }\n}\n`],
    ["CRLF", `{\r\n  "kinds": {\r\n    "a": {}\r\n  }\r\n}\r\n`, `{\r\n  "kinds": {\r\n    ${ENTRY},\r\n    "a": {}\r\n  }\r\n}\r\n`],
    ["empty", "", `{\n  "kinds": { ${ENTRY} }\n}\n`],
    ["a list", "[]\n", undefined],
    ["braces and comment marks in strings", `{ "a": "{ \\" // }", "kinds": { "b": "}, // {" } }`, `{ "a": "{ \\" // }", "kinds": { ${ENTRY}, "b": "}, // {" } }`],
    ["commas before closing brackets", `{ "a": [1,], "kinds": { "b": {}, }, }`, `{ "a": [1,], "kinds": { ${ENTRY}, "b": {}, }, }`],
  ];
  const folder = await mkdtemp(join(tmpdir(), "exo-forms-"));
  try {
    await Promise.all(forms.map(async ([form, before, wanted], n) => {
      const file = join(folder, `${String(n)}.json`);
      await writeFile(file, before);
      const { kind } = await putEntry(file, undefined);
      assert.equal(await readFile(file, "utf8"), wanted ?? before, form);
      assert.equal(kind, wanted === undefined ? "not" : "written", form);
      if (wanted !== undefined) assert.equal((await putEntry(file, undefined)).kind, "there", form);
    }));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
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
      const { place, home } = await keptHomeOf(its, tom);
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

/** The same, once it has the thing that keeps it. */
async function keptHomeOf(on: TestServer, who: PagePerson): Promise<{ readonly place: WorkspaceId; readonly home: WorkspaceId }> {
  const opened = await homeOf(on, who);
  await thingOf(on, who, HomeKeeperKind, opened.home);
  return opened;
}

/** Every block saved on `home`, with its words and values. */
async function workOn(home: WorkspaceId) {
  const exo = await clientOf(server, exoOf(sessionOf(home)), sessionOf(home));
  try {
    const { blocks } = await exo.read();
    assert.equal(blocks.length, ITS_LINES.length);
    return blocks;
  } finally {
    exo.release();
  }
}

/** The Home recorded for `who`, read with nobody opening Exo. */
async function recordedHome(on: TestServer, { person: whose }: PagePerson): Promise<{ readonly place: WorkspaceId; readonly home: WorkspaceId }> {
  return on.host.root(async (ctx) => {
    const [row] = (await (await ctx.get(PlaceStore, {})).places.ofPerson.page({ person: whose }, 1, ctx)).items;
    assert.ok(row?.home !== undefined);
    return { place: row.place, home: workspaceOf(row.home) };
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
