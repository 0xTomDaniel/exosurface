// Opening a surface while Pi Roam's sessions do not say who may read. A stand-in answers for them, so that it can say nothing
// for as long as a test needs (as in access-silence.test.ts); every page is in this process.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, constant, defineFacet, type PiRoamPrincipal, type SessionId, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfacePlace } from "../contract.ts";
import { SurfaceTextsKind } from "../document-contract.ts";
import { dispatchesOf } from "../dispatch.ts";
import { openPagesOf } from "../open-page.ts";
import { cursorsOf } from "../exo-cursor.ts";
import { doingsOf } from "../exo-doing.ts";
import { pausesOf } from "../pause.ts";
import { surfacesPlugin } from "../plugin.ts";
import { servePlace } from "../surface-place.ts";
import { serveSurfaces } from "../surfaces.ts";
import { threadsOf } from "../threads-store.ts";
import { turnsOf } from "../turns.ts";

let answer: Promise<void> | undefined;
const sessions = defineFacet((host) => {
  host.serve(SessionAccess, (_params, _principal, self) => {
    const now = answer;
    if (now) self.open(() => now, () => undefined);
    return { answer: constant({ agentThing: "agent" as never, ticks: ["read", "send"] }) };
  });
});
const plugin = defineFacet((host) => {
  servePlace(host, serveSurfaces(host, (self) => {
    const pages = openPagesOf(self);
    const turns = turnsOf(self);
    return { pages, live: { ...pages.live, ...cursorsOf(self).live, ...doingsOf(self).live, ...pausesOf(self).live, ...dispatchesOf(self).live, undelivered: turns.undelivered, ...threadsOf(self).live }, forget: () => undefined };
  }, (tx, { pages }, page) => pages.stillOpen(tx, page)));
});

let kind: KindServer<typeof SurfaceTextsKind>;
const reload = () => kind.world.reload("sessions", context, { ...sessions });
/** Begins a reload of the sessions that has no answer yet; what it returns ends it. */
async function silence() {
  let end = (): void => undefined;
  answer = new Promise<void>((done) => { end = done; });
  const done = reload();
  await sleep(100);
  return async () => { answer = undefined; end(); await done; };
}
before(async () => {
  kind = await kindServer({ name: surfacesPlugin.name, root: fileURLToPath(new URL("./", import.meta.url)), server: plugin }, SurfaceTextsKind, context, [{ name: "sessions", facet: sessions }]);
});
after(() => kind.close());

/** A page that opens the surface, until it leaves. */
function pageOf(who: PiRoamPrincipal, session: SessionId, page: string) {
  let leave = (): void => undefined;
  const left = new Promise<void>((done) => { leave = done; });
  const opened = Promise.withResolvers<{ open: () => boolean | null; turned: (open: boolean) => Promise<unknown> }>();
  const ended = kind.host.root(async (ctx) => {
    void (async () => {
      const held = await ctx.get(SurfacePlace, { session, browser: "laptop", page });
      await until(held.lost, (now) => now !== null, within(`${page}'s claim`, context));
      opened.resolve({ open: () => held.open.value, turned: (open) => until(held.open, (now) => now === open, within(`${page} ${String(open)}`, context)) });
    })().catch(opened.reject);
    await left;
  }, context, { principal: who });
  opened.promise.catch(() => undefined);
  return { opened: opened.promise, leave: async () => { leave(); await ended; } };
}

void it("the tab before keeps the surface while Pi Roam does not say who may read; then the new one has it", async (t) => {
  const [who, session] = [await kind.person("Ann"), uuidv7() as SessionId];
  const one = pageOf(who, session, "one");
  t.after(one.leave);
  await (await one.opened).turned(true);
  const speak = await silence();
  const two = pageOf(who, session, "two");
  t.after(two.leave);
  assert.equal(await Promise.race([two.opened, sleep(1_500, "waits")]), "waits");
  assert.equal((await one.opened).open(), true);
  await speak();
  await Promise.all([(await two.opened).turned(true), (await one.opened).turned(false)]);
});

void it("a page that left before its claim was answered takes the surface from nobody", async (t) => {
  const [who, session] = [await kind.person("Bob"), uuidv7() as SessionId];
  const speak = await silence();
  const gone = pageOf(who, session, "gone");
  await sleep(200);
  await gone.leave();
  const next = pageOf(who, session, "next");
  t.after(next.leave);
  await speak();
  await (await next.opened).turned(true);
  await sleep(1_000);
  assert.equal((await next.opened).open(), true);
});
