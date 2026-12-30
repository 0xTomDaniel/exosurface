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
import { startServer } from "./start-server.ts";
import { areArchived, DONE, exoTries, GOES_ON, REFUSED, running, runsWhatIsSaid, saidTo } from "./support/exo-tries.ts";
import { send } from "./support/naming.ts";
import { archive, childrenOf, copyStoppingBefore, inside, makeSession, moving, putItinerary, setModel, startRoam } from "./support/roam-window.ts";

const UNKNOWN = "Tool call blocked: Nothing was done: Pi Roam does not say now whether this is an Exo surface, so try again later, or a person can do it in Pi Roam.";
/** What Exo is told on a surface when it goes on after what it was refused. */
const ALL = { ...REFUSED, name: DONE, "a line": DONE };
const workspaceOf = (session: SessionId) => session as string as WorkspaceId;

let server: TestServer;
let model: ScriptedModel;
let tom: PagePerson;
let pi: WorkspaceId;
let place: WorkspaceId;
let home: SessionId;
const surfaceIn = async (workspace: WorkspaceId, name: string) => makeSession(await thingsStore(server.host, context), workspace, name, tom);
const nameOf = (session: SessionId) => inside(server, tom, workspaceOf(session), (held) => Promise.resolve(held.info.value.name));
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
  assert.deepEqual(await exoTries({ server, model }, tom, home, { more: GOES_ON }), ALL);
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

void it("#670: while the server does not say whether it is a surface, Exo is refused, and reads that", async () => {
  const copy = await copyStoppingBefore("home/stays/server.ts", "return found.some(");
  const own = await scriptedModel(runsWhatIsSaid);
  const silent = await startRoam({ plugin: copy.dir });
  try {
    const who = await owner(silent, context);
    await setModel(silent, who, own.baseUrl);
    const things = await thingsStore(silent.host, context);
    const session = await makeSession(things, things.pi, "Plain", who);
    await send(silent, who, session, "request", running('try { await tools.pi__sessions__session__archive({}); return "TOLD went through."; } catch (error) { return "TOLD " + error.message; }'));
    assert.equal(await saidTo(own, /TOLD (.*\.)/), UNKNOWN);
    await asleep(silent, session);
    assert.deepEqual(await areArchived(silent, session), [false]);
  } finally {
    copy.goOn();
    await silent.close(context);
    await own.close();
    await copy.remove();
  }
});
