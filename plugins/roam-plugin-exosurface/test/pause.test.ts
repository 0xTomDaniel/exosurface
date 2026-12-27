// roam-page-turns#acceptance-finished-change: Exo is paused on a surface for everybody on it, through the surface's own calls
// on Pi Roam's offline test server. That a look starts nothing meanwhile is tested with the look.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
before(async () => {
  server = await startServer();
});
after(() => server.close(context));

/** The surface as an open page of `who` holds it. */
async function pageOf(who: PiRoamPrincipal, session: SessionId) {
  const held = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
  return {
    pause: (paused: boolean) => held.pause({ paused }, context),
    shows: (paused: boolean) => until(held.paused, (now) => now === paused, within(paused ? "the pause" : "no pause", context)),
  };
}

void it("one pause holds for everybody on the surface, live and after a restart, until anyone who may edit resumes", async () => {
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const [session, other] = [await newSurface(server, ann), await newSurface(server, ann)];
  const [anns, bobs, elsewhere] = [await pageOf(ann, session), await pageOf(bob, session), await pageOf(ann, other)];
  await Promise.all([anns, bobs, elsewhere].map((page) => page.shows(false)));

  assert.deepEqual(await anns.pause(true), { ok: true });
  await Promise.all([anns.shows(true), bobs.shows(true)]);
  assert.deepEqual(await bobs.pause(true), { ok: true }, "asked for twice is one pause");
  server = await server.restart(context);
  const [again, still] = [await pageOf(ann, session), await pageOf(ann, other)];
  await Promise.all([again.shows(true), still.shows(false)]);

  assert.deepEqual(await (await pageOf(bob, session)).pause(false), { ok: true });
  await again.shows(false);
});

void it("Exo itself neither pauses nor resumes", async () => {
  const session = await newSurface(server, await personAt(server, "Cat"));
  const exo = await pageOf(exoOf(session), session);
  await assert.rejects(exo.pause(true), /only a person pauses/);
  await exo.shows(false);
});
