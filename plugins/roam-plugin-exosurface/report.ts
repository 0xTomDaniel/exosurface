// What becomes of each act on a surface, served live to whoever may read it (editor/exo-on-surface.ts has the form and its rules).
// It is made of saved rows alone, so it is the same after a reload or a restart. What Exo is at beside the acts: exo-at-work.ts.
import { allow, bool, deny, SessionId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { letIn } from "./access.ts";
import { type Ended, Helpers, type Report, SurfaceReport } from "./contract.ts";
import { type AtWork, followAgent, isTaken } from "./exo-at-work.ts";
import type { ExoPlace } from "./exo-cursor.ts";
import { type Failed, isFailed, isGivenUp, type Reported } from "./dispatch.ts";
import { surfacesPlugin } from "./plugin.ts";
import { endingAfter, type ServerCtx, type ServerHost } from "./server-host.ts";
import { StoreObject } from "./surface-store.ts";

/** What a person reads of an act that failed: that Exo did not get to it, why, and what they can do. */
export const SAYS: Readonly<Record<Failed, string>> = {
  noAccess: "Exo did not get this: you no longer have the right to change this surface. Ask someone who manages it for that right, then try again.",
  notStarted: "Exo did not get this: Pi Roam did not take it. Try again.",
  broke: "Exo stopped before it finished. What it already changed is still here. Try again.",
  undelivered: "Exo answered, but its answer is not on the surface.",
};

const at = (time: number): string => new Date(time).toISOString();

function stateOf({ begun, end }: Reported): Report["causes"][number]["state"] {
  if (end === undefined) return begun ? "taken" : "saved";
  if (!isFailed(end)) return end;
  return { failed: end === "noAccess" ? "notStarted" : end, say: SAYS[end] };
}

/** The report from the listed acts and the words that are not on the surface. */
function reportOf(acts: readonly Reported[], left: readonly Ended[], paused: boolean, place: ExoPlace | undefined, own: AtWork): Report {
  return {
    working: own.works || acts.some(isTaken),
    paused,
    ...(own.helpers.length > 0 && { helpers: [...own.helpers] }),
    at: place === undefined ? null : { ref: place.ref, doing: place.doing, since: at(place.at) },
    causes: acts.map((act) => {
      const { cause, kind, person, name, ref, thread, savedAt, endedAt } = act;
      return {
        cause, kind, author: { kind: "person", person, name }, ref, saved: at(savedAt), state: stateOf(act),
        ...(thread !== undefined && { thread }), ...(endedAt !== undefined && { ended: at(endedAt) }),
      };
    }),
    undelivered: acts.flatMap(({ cause, end, thread, person }, index) => {
      // Words for several acts of one person in a thread stand with the newest of those alone.
      const newer = thread === undefined ? [] : acts.slice(index + 1).filter((one) => one.thread === thread && one.person === person && one.end === "undelivered");
      // Several turns may have left words for one act: all of them as one, the oldest first.
      const texts = end === "undelivered" ? left.filter(({ causes }) => causes.includes(cause) && !newer.some((one) => causes.includes(one.cause))).map(({ text }) => text) : [];
      return texts.length === 0 ? [] : [{ cause, text: [...new Set(texts)].join("\n\n") }];
    }),
  };
}

/** More acts than a surface has open or failed at once. */
const MANY = 1_000;

/** One for all who have the report of a surface open. */
const ExoAtWork = surfacesPlugin.local("exo-at-work", { version: 1, params: { session: SessionId }, members: { works: bool(), helpers: Helpers } });

function serveAtWork(host: ServerHost): void {
  host.serve(ExoAtWork, ({ session }, self) => {
    const runtime = self.registry(ServerRuntime);
    const listed = self.liveQuery(self.get(StoreObject, {}).acts.listed, { session }, { first: MANY });
    const now = self.writable<AtWork>({ works: false, helpers: [] });
    let wake: () => void = () => undefined;
    self.on(listed, () => { wake(); });
    const isUp = async (ctx: ServerCtx) => (await runtime.value.runner(ctx))?.state()[session]?.status === "running";
    self.onLive((ctx) => endingAfter(ctx, (own) => runtime.value.host.root((server) => followAgent(session, server, () => isUp(server),
      { value: () => listed.value.rows.filter((act) => !isGivenUp(act)), onChange: (tell) => { wake = tell; } },
      (next) => { if (JSON.stringify(next) !== JSON.stringify(now.value)) now.set(next); }), own)));
    return { works: self.derive([now], ([{ works }]) => works), helpers: self.derive([now], ([{ helpers }]) => [...helpers]) };
  });
}

export function serveReport(host: ServerHost): void {
  serveAtWork(host);
  host.serve(
    SurfaceReport,
    ({ session }, _caller, _admitted, self) => {
      const { acts, exoCursors, pauses, undelivered } = self.get(StoreObject, {});
      const listed = self.liveQuery(acts.listed, { session }, { first: MANY });
      const left = self.liveQuery(undelivered.ofSession, { session }, { first: MANY });
      const paused = self.liveQuery(pauses.of, { session }, { first: 1 });
      const place = self.liveQuery(exoCursors.of, { session }, { first: 1 });
      const own = self.get(ExoAtWork, { session });
      return { exo: self.derive([listed, left, paused, place, own.works, own.helpers], ([{ rows }, words, pause, cursor, works, helpers]) =>
        reportOf(rows.filter((act) => !isGivenUp(act)), words.rows, pause.rows[0]?.paused === true, cursor.rows[0], { works, helpers })) };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}
