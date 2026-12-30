// roam-page-turns#acceptance-press: who may press, with Pi Roam's own sessions plugin, on the live document as this plugin serves it.
// access-silence.test.ts has the long silences, with a stand-in that can be told to say nothing.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  BACKGROUND_CONTEXT as context,
  defineFacet,
  isChordError,
  type PiRoamPrincipal,
  type SessionId,
  type Source,
  until,
} from "@earendil-works/pi-roam/v1";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, type KindServer, kindServer, type PagePerson, pluginFacet, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs, SurfacePlace, SurfaceReport } from "../contract.ts";
import type { NewBlock } from "../exo-blocks.ts";
import { surfacesPlugin } from "../plugin.ts";
import facet from "../server.ts";

const by: Source = { kind: "plugin", plugin: surfacesPlugin.name };
const BUTTON: NewBlock = { ref: "go", type: "button", value: { action: "work_out", sends: [], look: "primary" }, words: { "": "Work it out" } };

let kind: KindServer<typeof AgentKind>;
let real: Awaited<ReturnType<typeof pluginFacet>>;
let session: SessionId;
let end = (): void => undefined;
const ended = new Promise<void>((done) => { end = done; });
const roots: Promise<unknown>[] = [];
before(async () => {
  const beside = ["commands", "files", "harness", "providers"].map((name) => pluginFacet(builtInPlugin(name), "server", context));
  real = await pluginFacet(builtInPlugin("sessions"), "server", context);
  kind = await kindServer({ name: surfacesPlugin.name, root: import.meta.dirname, server: facet }, AgentKind, context, [real, ...(await Promise.all(beside))]);
  session = await drawn("Estimate");
});
/** A new session, with the button on its surface. */
async function drawn(name: string): Promise<SessionId> {
  const made = (await kind.things.makeWorkspace({ kind: SessionWorkspace.name, workspace: kind.pi, name, input: {}, by }, context)) as string as SessionId;
  const exo = await onSurface({ kind: "worker", session: made }, made);
  await exo.surface.insert({ id: "draws", round: 1, asked: { revision: 0, blocks: [BUTTON] } }, exo.ctx);
  return made;
}
after(async () => {
  end();
  await Promise.all(roots);
  await kind.close();
});

/** Pi Roam's own sessions plugin again, or none at all. A new facet each time: one that Pi Roam has already is not reloaded. */
const sessionsReload = () => kind.world.reload(real.name, context, { ...real.facet });
const sessionsGone = () => kind.world.reload(real.name, context, defineFacet(() => undefined));

/** The surface as `who` holds it, until the tests end. */
async function onSurface(who: PiRoamPrincipal, of = session) {
  const ctx = await new Promise<Parameters<Parameters<typeof kind.host.root>[0]>[0]>((given) => {
    roots.push(kind.host.root(async (root) => { given(root); await ended; }, context, { principal: who }));
  });
  if (who.kind === "person") {
    const place = await ctx.get(SurfacePlace, { session: of, browser: "a browser", page: "a page" });
    await until(place.open, (open) => open === true, within("the page to have the surface", ctx));
  }
  return { ctx, surface: await ctx.get(SurfaceActs, { session: of }) };
}
type Held = Awaited<ReturnType<typeof onSurface>>;
/** What a press ends as: `pressed`, `again` when the page is to send it again, `refused`, or the code it failed with. */
const ends = ({ surface, ctx }: Held, cause: string) =>
  surface.press({ cause, ref: "go", page: "a page" }, ctx).then(
    (told) => (told.ok ? "pressed" : told.again ? "again" : "refused"),
    (error: unknown) => (isChordError(error) ? error.code : String(error)),
  );
const withRole = (person: PagePerson, role: "editor" | "viewer" | "none") =>
  kind.role(session, session, { kind: "person", person: person.person }, role);

void it("takes the very first press of someone who may, also when Pi Roam's sessions reload just then", async () => {
  assert.equal(await ends(await onSurface(await kind.person("Ann", session)), "first"), "pressed");
  const bob = await kind.person("Bob", session);
  const reloaded = sessionsReload();
  assert.equal(await ends(await onSurface(bob), "first in a reload"), "pressed");
  await reloaded;
});

void it("refuses a press once the right is taken away, and puts out who may no longer read", async () => {
  const vic = await kind.person("Vic", session);
  const held = await onSurface(vic);
  assert.equal(await ends(held, "as editor"), "pressed");
  await withRole(vic, "viewer");
  assert.equal(await ends(held, "as viewer"), "refused");
  const report = await held.ctx.get(SurfaceReport, { session });
  assert.equal((await until(report.exo, ({ causes }) => causes.length > 0, within("the report", held.ctx))).causes.at(-1)?.author.kind, "person");
  await withRole(vic, "none");
  await until(report.state, ({ kind: state }) => state === "failed", within("the report's end", held.ctx));
  await assert.rejects(held.ctx.get(SurfaceReport, { session }), /no access/);
  await until(held.surface.state, ({ kind: state }) => state === "failed", within("the reader put out", held.ctx));
  await assert.rejects(onSurface(vic), /no access/);
});

void it("lets someone who may only read see that Exo is paused, and not pause or resume", async () => {
  const [ed, vera] = [await onSurface(await kind.person("Ed", session)), await kind.person("Vera", session)];
  await withRole(vera, "viewer");
  const viewer = await onSurface(vera);
  const [seen, own] = [await viewer.ctx.get(SurfaceReport, { session }), await ed.ctx.get(SurfaceReport, { session })];
  for (const paused of [true, false]) {
    assert.deepEqual(await ed.surface.pause({ page: "a page", paused }, ed.ctx), { ok: true });
    await until(seen.exo, (now) => now.paused === paused, within("the reader to see it", viewer.ctx));
    const told = await viewer.surface.pause({ page: "a page", paused: !paused }, viewer.ctx);
    assert.deepEqual([told.ok, !told.ok && told.again], [false, false]);
    assert.equal(own.exo.value.paused, paused);
  }
});

const NO_RIGHT = /You do not have the right to do this on this surface\. Nothing was changed\./;

void it("asks Pi Roam for Exo's own right at each change: a viewer still reads, and an editor changes again", async () => {
  const own = await drawn("Exo's right");
  const { surface, ctx } = await onSurface({ kind: "worker", session: own }, own);
  const change = (id: string, old: string, now: string, revision: number) =>
    surface.change({ id, round: 1, asked: { revision, edits: [{ ref: "go", old, new: now }] } }, ctx);
  const role = (given: "viewer" | "editor") => kind.role(own, own, { kind: "agent", session: own }, given);
  await role("viewer");
  await assert.rejects(change("as viewer", "Work", "Sort", 1), NO_RIGHT);
  assert.deepEqual((await surface.read({}, ctx)).section.blocks.map(({ words }) => words[""]), ["Work it out"]);
  await role("editor");
  assert.deepEqual(await change("as viewer", "Work", "Sort", 1), { revision: 2 });
});

void it("roam-page-turns#acceptance-isolation: lets neither another session's Exo nor the server itself read, press or change here", async () => {
  const other = await drawn("Other");
  await assert.rejects(onSurface({ kind: "worker", session: other }), /no access/);
  await assert.rejects(kind.host.root((ctx) => ctx.get(SurfaceActs, { session }), context), /no access/);
});

void it("says why to the author of a press that was kept and then dropped, when it is delivered again", async () => {
  const own = await drawn("Dropped");
  const dan = await kind.person("Dan", own);
  const { surface, ctx } = await onSurface(dan, own);
  const role = (given: "viewer" | "editor") => kind.role(own, own, { kind: "person", person: dan.person }, given);
  assert.deepEqual(await surface.press({ cause: "kept", ref: "go", page: "a page" }, ctx), { ok: true });
  await role("viewer"); // No worker runs here, so the press still waits for its session.
  const rows = new DatabaseSync(kind.world.path, { readOnly: true });
  try {
    const table = String(rows.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%surface-store%dispatches'").get()?.["name"]);
    const limit = Date.now() + 30_000;
    while (rows.prepare(`SELECT dropped FROM "${table}" WHERE session = ?`).get(own)?.["dropped"] !== "noAccess") {
      assert.ok(Date.now() < limit, "the press was not dropped");
      await sleep(100);
    }
  } finally {
    rows.close();
  }
  await role("editor");
  assert.deepEqual(await surface.press({ cause: "kept", ref: "go", page: "a page" }, ctx), { ok: false, again: false, say: "Exo did not get this: you no longer have the right to change this surface. Ask someone who manages it for that right, then try again." });
});

void it("never says no while there is no answer, so that the page sends the same press again", async () => {
  const cat = await kind.person("Cat", session);
  const held = await onSurface(cat);
  const reloading = { over: false };
  const reloads = (async () => { for (let n = 0; n < 10; n++) await sessionsReload(); })().finally(() => { reloading.over = true; });
  const seen = new Set<string>();
  for (let n = 0; !reloading.over; n++) {
    seen.add(await ends(held, `in a reload ${String(n)}`));
    await new Promise((done) => setImmediate(done)); // The reloads get their turn.
  }
  await reloads;
  assert.deepEqual([...seen].filter((end) => end !== "pressed" && end !== "again" && end !== "unavailable"), []);

  await sessionsGone();
  const gone = ends(held, "gone");
  await new Promise((done) => setTimeout(done, 300));
  await sessionsReload();
  assert.match(await gone, /^(again|unavailable|pressed)$/);
  await until(held.surface.state, ({ kind: state }) => state === "live", within("the surface back", held.ctx));
  assert.equal(await ends(held, "gone"), "pressed", "the same press, sent again");
});
