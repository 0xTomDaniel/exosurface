// roam-page-turns#acceptance-press: a saved act while Pi Roam's sessions do not say whether its person may still act. It waits,
// for as long as that takes: only a real no drops it. A stand-in answers for the sessions, so that it can say nothing for as
// long as a test needs. Its limits: no session runs here, so an act that may go on is seen to wait for one, not to start a turn;
// and it is Pi Roam that holds the queue back here, as the right it asks for does not start before there is an answer.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, constant, defineFacet, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, type PagePerson } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceTextsKind } from "../document-contract.ts";
import type { CauseId } from "../editor/exo-on-surface.ts";
import { Keeper } from "./keeper.ts";
import keeper from "./keeper-server.ts";

const maySend = new Map<string, boolean>();
/** While Pi Roam says nothing: what its answer waits for. */
let answer: Promise<void> | undefined;
const sessions = defineFacet((host) => {
  host.serve(SessionAccess, ({ callerKey: key }, _principal, self) => {
    const now = answer;
    if (now) self.open(() => now, () => undefined);
    // Read when it answers, not when it begins.
    return { answer: self.derive([constant(key)], ([who]) => ({ agentThing: "agent" as never, ticks: maySend.get(who) === true ? ["read", "send"] : ["read"] })) };
  });
});

let kind: KindServer<typeof SurfaceTextsKind>;
before(async () => {
  kind = await kindServer({ name: "exosurface.queue", root: import.meta.dirname, server: keeper }, SurfaceTextsKind, context, [{ name: "sessions", facet: sessions }]);
});
after(() => kind.close());
/** A new facet each time: one that Pi Roam has already is not reloaded. */
const reload = () => kind.world.reload("sessions", context, { ...sessions });

const ACT = { cause: "one" as CauseId, kind: "comment", ref: "budget", thread: "t", text: "About it" } as const;
/** Saves the person's act, the same each time, and answers its row as it is now. */
const act = ({ person, name }: PagePerson, session: SessionId) =>
  kind.host.root(async (ctx) => (await ctx.get(Keeper, {})).keep({ ...ACT, session, person, name }, ctx), context);

void it("an act saved while Pi Roam says nothing is not dropped; when Pi Roam answers, a no drops it and a yes does not", async () => {
  const [stays, leaves] = [await kind.person("Ann"), await kind.person("Bob")];
  maySend.set(callerKey(stays), true).set(callerKey(leaves), true);
  const [hers, his] = [uuidv7() as SessionId, uuidv7() as SessionId];
  let speak = (): void => undefined;
  answer = new Promise<void>((done) => { speak = done; });
  const back = reload();
  await sleep(100);
  await Promise.all([act(stays, hers), act(leaves, his)]);
  await sleep(4_000); // Longer than the queue's first tries.
  for (const row of [await act(stays, hers), await act(leaves, his)])
    assert.deepEqual([row.waiting, row.dropped, row.acceptedAt], [true, undefined, undefined]);

  maySend.set(callerKey(leaves), false);
  answer = undefined;
  speak();
  await back;
  const until = Date.now() + 20_000;
  while ((await act(leaves, his)).waiting && Date.now() < until) await sleep(100);
  const [kept, dropped] = [await act(stays, hers), await act(leaves, his)];
  assert.deepEqual([dropped.waiting, dropped.dropped], [false, "noAccess"]);
  assert.deepEqual([kept.waiting, kept.dropped], [true, undefined]);
});
