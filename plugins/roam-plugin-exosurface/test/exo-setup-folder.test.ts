// scripts/exo-setup, when the Exocortex is another folder: what `start` says, and where the surfaces then work, with this checkout's own Pi Roam.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { MyHome } from "../home/contract.ts";
import { asOwner } from "../import-bb/as-owner.ts";
import { onLinux, ownExoSetup } from "./support/own-exo-setup.ts";

/** What `start` says last before it looks for the surfaces to move. */
const BEFORE_MOVING = "Exo is the Start app";
type Client = Awaited<ReturnType<Awaited<ReturnType<typeof asOwner>>["client"]>>;

const moved = (said: string) => said.split("\n").filter((line) => line.includes("surfaces moved")).sort();

async function agentOf(client: Client, session: SessionId) {
  const { list } = await client.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" }, context);
  const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the surface's agent", context))).rows;
  const thing = row && idOf(AgentKind, row);
  const agent = thing && withTicks(await client.get(AgentKind.contract, { workspace: session, thing }, context), "configure");
  assert.ok(agent !== undefined, "the owner may configure it");
  return agent;
}

async function setup(t: TestContext) {
  const { home, place, step, stepUntil } = await ownExoSetup(t);
  /** The owner, signed in by the link that `link` gives, as in a browser. */
  const asPerson = async <T>(work: (client: Client) => Promise<T>): Promise<T> => {
    const me = await asOwner(step("link").said);
    try { return await work(await me.client(me.owner)); } finally { await me.signOut(); }
  };
  return {
    home, place, stepUntil,
    folder: (name: string) => { const path = join(home, name); mkdirSync(path, { recursive: true }); return path; },
    /** Exo stops, and the script is told of another Exocortex. */
    change: (exocortex: string) => {
      for (const args of [["stop"], ["set", `EXOCORTEX=${exocortex}`]]) { const { code, said } = step(...args); assert.equal(code, 0, said); }
    },
    /** What a `start` that went well says of surfaces it moved. */
    start: () => { const { code, said } = step("start"); assert.equal(code, 0, said); return moved(said); },
    /** A surface, made as the New surface button makes it. */
    newSurface: () => asPerson(async (client) => {
      const home = await client.get(MyHome, {}, context);
      const { session } = await home.newSurface({ act: randomUUID(), model: null }, context);
      assert.ok(session !== null);
      await home.opened({ session }, context); // as its window does, or the next press gives this one again
      return session;
    }),
    /** The folder Exo works in there. */
    worksIn: (session: SessionId) => asPerson(async (client) => {
      const at = await until((await agentOf(client, session)).location, (now) => now !== null, within("its folder", context));
      return at !== null && "folder" in at ? at.folder : undefined;
    }),
    /** Moves it as the surface's folder picker does. */
    sendTo: (session: SessionId, folder: string) => asPerson(async (client) => {
      const agent = await agentOf(client, session);
      const at = await until(agent.location, (now) => now !== null, within("its folder", context));
      const conversation = await until(agent.main, (now) => now !== null, within("its conversation", context));
      assert.ok(at !== null && conversation !== null);
      await agent.moveLocation({ conversation, location: { machine: at.machine, folder } }, context);
    }),
  };
}

void it("exo-setup start: surfaces on the Exocortex before go to the new one, once, and one in another folder stays", onLinux, async (t) => {
  const { home, folder, change, start, newSurface, worksIn, sendTo } = await setup(t);
  const [first, second, other] = [folder("Exocortex"), folder("Second"), folder("Other")];
  assert.deepEqual(start(), [], "nothing to move at the first start");
  const [trip, elsewhere] = [await newSurface(), await newSurface()];
  await sendTo(elsewhere, other);
  assert.equal(await worksIn(trip), first);

  change(second);
  assert.deepEqual(start(), [`ok       surfaces moved: 2, from ${first} to ${second}`], "Home and the trip");
  assert.equal(await worksIn(trip), second);
  assert.equal(await worksIn(elsewhere), other);
  assert.deepEqual(start(), [], "once");

  const link = join(home, "link");
  symlinkSync(second, link);
  change(link);
  assert.deepEqual(start(), [], "the same folder by a link");
  assert.equal(await worksIn(trip), second);
});

void it("exo-setup start: after one that was cut off, the next moves the surfaces", onLinux, async (t) => {
  const { folder, change, start, stepUntil } = await setup(t);
  const [first, second] = [folder("Exocortex"), folder("Second")];
  start();

  change(second);
  const cut = await stepUntil(BEFORE_MOVING, (end) => { end(); }, "start");
  assert.deepEqual(moved(cut.said), []);
  assert.deepEqual(start(), [`ok       surfaces moved: 1, from ${first} to ${second}`], "Home");
});

void it("exo-setup start: surfaces that could not be moved are named, and moved by a later start, to another folder too", onLinux, async (t) => {
  const { folder, change, start, stepUntil, newSurface, worksIn } = await setup(t);
  const [first, second, third] = [folder("Exocortex"), folder("Second"), folder("Third")];
  start();

  change(second);
  const away = `${second}-away`;
  const stuck = await stepUntil(BEFORE_MOVING, () => { renameSync(second, away); }, "start");
  renameSync(away, second);
  assert.equal(stuck.code, 1, stuck.said);
  assert.ok(new RegExp(`^MISSING +the surface "[^"]+" could not be moved to ${second}$`, "mu").test(stuck.said), stuck.said);
  assert.match(stuck.said, /^MISSING +Exo runs, but not all is moved/mu);
  const trip = await newSurface();
  assert.equal(await worksIn(trip), second, "a new one is in the new folder at once");

  change(third);
  assert.deepEqual(start(), [`ok       surfaces moved: 1, from ${first} to ${third}`, `ok       surfaces moved: 1, from ${second} to ${third}`], "Home was still on the first");
  assert.equal(await worksIn(trip), third);
});

for (const [note, left] of [["missing", undefined], ["empty", ""], ["cut off", "/tm"]] as const) {
  void it(`exo-setup start: the surfaces move too where its own note of the folder before is ${note}`, onLinux, async (t) => {
    const { place, folder, change, start } = await setup(t);
    const [first, second] = [folder("Exocortex"), folder("Second")];
    start();
    change(second);
    rmSync(join(place, "exocortex-was"), { force: true });
    if (left !== undefined) writeFileSync(join(place, "exocortex-was"), left);
    assert.deepEqual(start(), [`ok       surfaces moved: 1, from ${first} to ${second}`]);
  });
}
