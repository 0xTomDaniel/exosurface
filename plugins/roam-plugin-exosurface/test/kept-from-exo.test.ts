// roam-home#acceptance-home-stays, #670: what Exo itself is refused on a surface and a Home. Exo's own calls, from inside a script
// of code mode in the session's real worker, on Pi Roam's offline test server; only the model is scripted.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PersonId, type SessionId, sessionOf, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { asleep, laidOut, modelsFile, PRESSED } from "../demo/saved-surface.ts";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { MyHome } from "../home/contract.ts";
import { Trash } from "../home/trash/contract.ts";
import { pressNew } from "./removal.ts";
import { startServer } from "./start-server.ts";
import { areArchived, DONE, exoTries, GOES_ON, namesHome, REFUSED, running, runsWhatIsSaid, saidTo, toldOfHome } from "./support/exo-tries.ts";
import { send } from "./support/naming.ts";
import { archive, childrenOf, copyStoppingBefore, inside, makeSession, moving, putItinerary, setModel, startRoam } from "./support/roam-window.ts";
import { personAt } from "./support.ts";

const UNKNOWN = "Tool call blocked: Nothing was done: Pi Roam does not say now whether this is an Exo surface, so try again later, or a person can do it in Pi Roam.";
/** What Exo is told on a surface when it goes on after what it was refused. */
const ALL = { ...REFUSED, name: DONE, "a line": DONE };
/** What Exo is told when it names a Home. */
const NAMED = REFUSED.folder;
const workspaceOf = (session: SessionId) => session as string as WorkspaceId;

let server: TestServer;
let model: ScriptedModel;
let tom: PagePerson;
let pi: WorkspaceId;
let place: WorkspaceId;
let home: SessionId;
const surfaceIn = async (workspace: WorkspaceId, name: string) => makeSession(await thingsStore(server.host, context), workspace, name, tom);
const nameOfAs = (who: PagePerson, session: SessionId) => inside(server, who, workspaceOf(session), (held) => Promise.resolve(held.info.value.name));
const nameOf = (session: SessionId) => nameOfAs(tom, session);
const movedOut = (session: SessionId) => moving(server, tom, place, (move, ctx) => move.moveWorkspace({ workspace: workspaceOf(session), to: pi }, ctx));

before(async () => {
  model = await scriptedModel(runsWhatIsSaid);
  server = await startServer();
  tom = await owner(server, context);
  ({ pi } = await thingsStore(server.host, context));
  await setModel(server, tom, model.baseUrl);
  ({ place, home } = await (await server.client(tom, context)).root(async (ctx) => {
    const mine = await ctx.get(MyHome, {});
    const opened = await mine.open({}, ctx);
    const at = await until(mine.place, (known) => known !== null, within("the person's place", ctx));
    assert.ok(opened.kind === "open" && at !== null);
    return { place: at, home: opened.session };
  }, context));
});
after(async () => { try { await server.close(context); } finally { await model.close(); } });

void it("#670: Exo on a surface archives, moves and removes nothing, its own or another where it is Admin, and changes only the name; a person archives it", async () => {
  const [surface, other] = [await surfaceIn(place, "Plan"), await surfaceIn(place, "Other")];
  const by = { kind: "person", person: tom.person } as const;
  // In the Pi, and so in the place too: Exo could move it from the one to the other.
  await (await thingsStore(server.host, context)).setRole({ workspace: pi, party: { kind: "agent", session: surface }, role: "admin", source: by, by }, context);
  assert.deepEqual(await exoTries({ server, model }, tom, surface, { other, more: GOES_ON }), ALL);
  assert.deepEqual(await areArchived(server, surface, other), [false, false]);
  assert.ok((await childrenOf(server, place)).includes(workspaceOf(other)), "it is where it was");
  assert.equal(await nameOf(surface), "By Exo");
  await archive(server, tom, place, workspaceOf(surface));
  assert.deepEqual(await areArchived(server, surface), [true]);
});

void it("#670: Exo is refused the same on a Home, also one moved out of its place with nothing on it, and on a written surface moved out", async () => {
  const written = await surfaceIn(place, "Written");
  await putItinerary(server, written);
  await movedOut(written);
  assert.deepEqual(await exoTries({ server, model }, tom, written), REFUSED);
  assert.equal(await nameOf(written), "Written", "a name that came with a folder is not set");
  assert.deepEqual(await exoTries({ server, model }, tom, home), REFUSED);
  await movedOut(home);
  assert.deepEqual(await exoTries({ server, model }, tom, home, { more: GOES_ON }), { ...ALL, name: NAMED });
  assert.equal(await nameOf(home), "Home");
  assert.deepEqual(await areArchived(server, written, home), [false, false]);
});

void it("#670: a subagent Exo makes is refused the same", async () => {
  const surface = await surfaceIn(place, "Helped");
  const by = (code: string) => `return await tools.pi__subagents__tools__spawn({ name: "helper", task: ${JSON.stringify(running(code))}, once: true });`;
  assert.deepEqual(await exoTries({ server, model }, tom, surface, { by }), REFUSED);
  assert.deepEqual(await areArchived(server, surface), [false]);
});

void it("roam-home#acceptance-trash-exo: Exo brings no surface back from Trash, nor does a subagent of its, and reads that a person can", async () => {
  const [surface, other] = [await surfaceIn(place, "Asked"), await surfaceIn(place, "Deleted")];
  const trash = await (await server.client(tom, context)).get(Trash, {}, context);
  await trash.delete({ session: other }, context);
  const by = (code: string) => `return await tools.pi__subagents__tools__spawn({ name: "restorer", task: ${JSON.stringify(running(code))}, once: true });`;
  for (const how of [{}, { by }]) {
    const told = await exoTries({ server, model }, tom, surface, { other, ...how });
    assert.equal(told["another's restore"], REFUSED["another's restore"]);
    assert.match(told["another's restore"] ?? "", /Only a person can: .* from Trash/u);
  }
  assert.deepEqual(await areArchived(server, other), [true]);
  assert.deepEqual((await until(trash.surfaces, () => true, within("what is in Trash", context))).map(({ session }) => session), [other]);
  trash.release();
});

/** `who` has Exo in `from` give each of these the name of the way it is asked to, one after the other; what each was told. */
async function names(who: PagePerson, from: SessionId, how: Readonly<Record<string, string>>, wrap = (code: string) => code): Promise<Record<string, string>> {
  const id = Math.random().toString(36).slice(2, 10);
  const calls = Object.entries(how).map(([what, call]) => `try { await tools.${call}; told[${JSON.stringify(what)}] = "${DONE}"; } catch (error) { told[${JSON.stringify(what)}] = error.message; }`);
  await send(server, who, from, "request", running(wrap(`const told = {}; ${calls.join(" ")} return "TOLD ${id} " + JSON.stringify(told);`)));
  const told = await saidTo(model, new RegExp(`TOLD ${id} (\\{.*\\})`));
  await asleep(server, from);
  return JSON.parse(told) as Record<string, string>;
}
const configure = (name: string, session?: SessionId) => `pi__sessions__session__configure(${JSON.stringify({ name, session })})`;
const rename = (name: string, workspace?: SessionId, thing?: string) => `pi__things__workspace__rename(${JSON.stringify({ name, workspace, thing })})`;
const helped = (code: string) => `return await tools.pi__subagents__tools__spawn({ name: "namer", task: ${JSON.stringify(running(code))}, once: true });`;

void it("#804: a Home keeps its name when an Exo with a role there renames it, by both ways and from wherever, a subagent too, and reads why; any other session it renames by both, its own coding session too", async () => {
  const [surface, other] = [await surfaceIn(place, "Names"), await surfaceIn(place, "Named")];
  const plain = await surfaceIn(pi, "Coding");
  const by = { kind: "person", person: tom.person } as const;
  const things = await thingsStore(server.host, context);
  for (const session of [surface, plain, home]) await things.setRole({ workspace: pi, party: { kind: "agent", session }, role: "admin", source: by, by }, context);
  const itself = { configure: configure("Theirs", home), rename: rename("Theirs", home) };
  const told = {
    "on the Home": await names(tom, home, { configure: configure("Mine"), rename: rename("Mine"), "by its id": rename("Mine", home) }),
    "its helper": await names(tom, home, { rename: rename("Helped") }, helped),
    "from a surface": await names(tom, surface, itself),
    "a helper there": await names(tom, surface, itself, helped),
    "from a coding session": await names(tom, plain, itself),
  };
  const both = { configure: NAMED, rename: NAMED };
  assert.deepEqual(told, { "on the Home": { ...both, "by its id": NAMED }, "its helper": { rename: NAMED }, "from a surface": both, "a helper there": both, "from a coding session": both });
  assert.equal(await nameOf(home), "Home");

  // The one that is named counts, not the one Exo is in: from the Home it names another.
  assert.deepEqual(await names(tom, home, { configure: configure("From Home", other) }), { configure: DONE });
  assert.equal(await nameOf(other), "From Home");
  assert.deepEqual(await names(tom, home, { rename: rename("From Home again", other) }), { rename: DONE });
  assert.equal(await nameOf(other), "From Home again");
  assert.deepEqual(await names(tom, surface, { configure: configure("By configure") }), { configure: DONE });
  assert.equal(await nameOf(surface), "By configure");
  assert.deepEqual(await names(tom, surface, { rename: rename("By rename"), "another's": configure("Another's", other) }), { rename: DONE, "another's": DONE });
  assert.deepEqual([await nameOf(surface), await nameOf(other)], ["By rename", "Another's"]);
  assert.deepEqual(await names(tom, plain, { configure: configure("Coding by configure"), rename: rename("Coding by rename") }), { configure: DONE, rename: DONE });
  assert.equal(await nameOf(plain), "Coding by rename");
  // With a thing it is the thing that gets the name: Pi Roam answers, which has none by this id there.
  assert.match((await names(tom, home, { thing: rename("A thing", home, crypto.randomUUID()) }))["thing"] ?? "", / is no thing living in /u);
});

void it("#804: an Exo with no role on a Home reads of it what it reads of any session it has none on; given one, it reads why the Home keeps its name", async () => {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const { session: hers, home: annsHome } = await pressNew(server, ann, "a press");
  assert.ok(hers !== null);
  const things = await thingsStore(server.host, context);
  const bobs = await makeSession(things, pi, "Bob's", bob);
  const tries = async (session: SessionId) => {
    const told = await names(bob, bobs, { configure: configure("Bob's now", session), rename: rename("Bob's now", session) });
    return JSON.parse(JSON.stringify(told).replaceAll(session, "it")) as typeof told;
  };
  const told = await tries(annsHome);
  assert.deepEqual(told, await tries(hers));
  assert.ok(!Object.values(told).includes(DONE));
  const by = { kind: "person", person: tom.person } as const;
  for (const role of ["viewer", "admin"] as const) {
    await things.setRole({ workspace: workspaceOf(annsHome), party: { kind: "agent", session: bobs }, role, source: by, by }, context);
    assert.deepEqual(await tries(annsHome), { configure: NAMED, rename: NAMED }, role);
  }
  assert.equal(await nameOfAs(ann, annsHome), "Home");
});

void it("#804: with the roles a person's Home and the surface beside it come with, Exo on Home reads why Home keeps its name, and Exo on the surface that it has no role there", async () => {
  const mia = await personAt(server, "Mia");
  const { session: beside, home: hers } = await pressNew(server, mia, "a press");
  assert.ok(beside !== null);
  for (const [its, other] of [[hers, beside], [beside, hers]] as const) {
    assert.deepEqual(await exoTries({ server, model }, mia, its, { other, more: namesHome(hers) }), { ...REFUSED, ...toldOfHome(hers, its) });
    assert.equal(await nameOfAs(mia, hers), "Home");
  }
});

void it("#670: a session that is no surface stays as Pi Roam has it", async () => {
  const plain = await surfaceIn(pi, "Plain");
  const told = await exoTries({ server, model }, tom, plain);
  assert.deepEqual([told["its own archive"], told["folder"], told["view"]], [DONE, DONE, DONE]);
  assert.deepEqual(await areArchived(server, plain), [true]);
  assert.deepEqual(server.errors, []);
});

void it("#670: a surface an older build saved is kept from Exo too, and again after a restart", async () => {
  const { folder, dataDir, store } = await laidOut(readFileSync(fileURLToPath(new URL("saved/server.sql", import.meta.url)), "utf8"));
  const own = await scriptedModel(runsWhatIsSaid);
  await writeFile(join(dataDir, "models.json"), modelsFile(own));
  const saved = new DatabaseSync(store, { readOnly: true });
  const act = saved.prepare('SELECT session, person, name FROM "exosurface.surfaces.surface-store:exosurface.surfaces.dispatches" WHERE cause = ?').get(PRESSED);
  saved.close();
  assert.ok(act !== undefined);
  const session = sessionOf(String(act["session"]) as WorkspaceId);
  const ann: PagePerson = { kind: "person", person: String(act["person"]) as PersonId, name: String(act["name"]) };
  let older = await startServer({ dataDir });
  try {
    assert.deepEqual(await exoTries({ server: older, model: own }, ann, session, { more: GOES_ON }), ALL);
    older = await older.restart(context);
    assert.deepEqual(await exoTries({ server: older, model: own }, ann, session, { more: GOES_ON }), ALL);
    assert.deepEqual(await areArchived(older, session), [false]);
  } finally {
    await older.close(context);
    await own.close();
    await rm(folder, { recursive: true, force: true });
  }
});

void it("#670, #804: while the server does not say whether it is a surface or a Home, Exo is refused, a rename of a Home too, and reads that", async () => {
  const copy = await copyStoppingBefore("home/stays/server.ts", "return found.some(", "return items.length > 0 &&");
  const own = await scriptedModel(runsWhatIsSaid);
  const silent = await startRoam({ plugin: copy.dir });
  try {
    const who = await owner(silent, context);
    await setModel(silent, who, own.baseUrl);
    const things = await thingsStore(silent.host, context);
    const session = await makeSession(things, things.pi, "Plain", who);
    const itsHome = await (await silent.client(who, context)).root(async (ctx) => {
      const opened = await (await ctx.get(MyHome, {})).open({}, ctx);
      assert.ok(opened.kind === "open");
      return opened.session;
    }, context);
    const calls = {
      archive: "pi__sessions__session__archive({})",
      configure: `pi__sessions__session__configure(${JSON.stringify({ name: "Theirs", session: itsHome })})`,
      rename: `pi__things__workspace__rename(${JSON.stringify({ name: "Theirs", workspace: itsHome })})`,
    };
    const each = Object.entries(calls).map(([what, call]) => `try { await tools.${call}; told.${what} = "${DONE}"; } catch (error) { told.${what} = error.message; }`);
    await send(silent, who, session, "request", running(`const told = {}; ${each.join(" ")} return "TOLD " + JSON.stringify(told);`));
    assert.deepEqual(JSON.parse(await saidTo(own, /TOLD (\{.*\})/)), { archive: UNKNOWN, configure: UNKNOWN, rename: UNKNOWN });
    await asleep(silent, session);
    assert.deepEqual(await areArchived(silent, session), [false]);
    assert.equal(await inside(silent, who, workspaceOf(itsHome), (held) => Promise.resolve(held.info.value.name)), "Home");
  } finally {
    copy.goOn();
    await silent.close(context);
    await own.close();
    await copy.remove();
  }
});
