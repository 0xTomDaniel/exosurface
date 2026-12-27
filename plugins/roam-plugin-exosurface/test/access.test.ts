// roam-page-turns#acceptance-press: who may press, with Pi Roam's own sessions plugin, on the live document as this plugin serves it.
// access-silence.test.ts has the long silences, with a stand-in that can be told to say nothing.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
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
import { SurfaceActs, SurfacePlace } from "../contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import facet from "../server.ts";

const by: Source = { kind: "plugin", plugin: surfacesPlugin.name };
const BUTTON = { ref: "go", type: "button", value: { action: "work_out", sends: [], look: "primary" }, words: { "": "Work it out" } };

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
  const { things, pi } = kind;
  session = (await things.makeWorkspace({ kind: SessionWorkspace.name, workspace: pi, name: "Estimate", input: {}, by }, context)) as string as SessionId;
  const exo = await onSurface({ kind: "worker", session });
  await exo.surface.insert({ id: "draws", round: 1, asked: { revision: 0, blocks: [BUTTON] } }, exo.ctx);
});
after(async () => {
  end();
  await Promise.all(roots);
  await kind.close();
});

/** Pi Roam's own sessions plugin again, or none at all. A new facet each time: one that Pi Roam has already is not reloaded. */
const sessionsReload = () => kind.world.reload(real.name, context, { ...real.facet });
const sessionsGone = () => kind.world.reload(real.name, context, defineFacet(() => undefined));

/** The surface as `who` holds it, until the tests end. */
async function onSurface(who: PiRoamPrincipal) {
  const ctx = await new Promise<Parameters<Parameters<typeof kind.host.root>[0]>[0]>((given) => {
    roots.push(kind.host.root(async (root) => { given(root); await ended; }, context, { principal: who }));
  });
  if (who.kind === "person") {
    const place = await ctx.get(SurfacePlace, { session, browser: "a browser", page: "a page" });
    await until(place.open, (open) => open === true, within("the page to have the surface", ctx));
  }
  return { ctx, surface: await ctx.get(SurfaceActs, { session }) };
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
  await withRole(vic, "none");
  await until(held.surface.state, ({ kind: state }) => state === "failed", within("the reader put out", held.ctx));
  await assert.rejects(onSurface(vic), /no access/);
});

void it("lets someone who may only read see that Exo is paused, and not pause or resume", async () => {
  const [ed, vera] = [await onSurface(await kind.person("Ed", session)), await kind.person("Vera", session)];
  await withRole(vera, "viewer");
  const viewer = await onSurface(vera);
  for (const paused of [true, false]) {
    assert.deepEqual(await ed.surface.pause({ page: "a page", paused }, ed.ctx), { ok: true });
    await until(viewer.surface.paused, (now) => now === paused, within("the reader to see it", viewer.ctx));
    const told = await viewer.surface.pause({ page: "a page", paused: !paused }, viewer.ctx);
    assert.deepEqual([told.ok, !told.ok && told.again], [false, false]);
    assert.equal(ed.surface.paused.value, paused);
  }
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
