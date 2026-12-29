// What becomes of each act on a surface, served live to whoever may read it (editor/exo-on-surface.ts has the form and its rules).
// It is made of saved rows alone, so it is the same after a reload or a restart.
import { allow, deny } from "@earendil-works/pi-roam/v1";
import { letIn } from "./access.ts";
import { type Ended, type Report, SurfaceReport } from "./contract.ts";
import type { ExoPlace } from "./exo-cursor.ts";
import type { ExoDoing } from "./exo-doing.ts";
import { type Failed, isFailed, type Reported } from "./dispatch.ts";
import type { ServerHost } from "./server-host.ts";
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
function reportOf(acts: readonly Reported[], left: readonly Ended[], paused: boolean, place: ExoPlace | undefined, doing: ExoDoing | undefined): Report {
  // What is kept of a turn that is over, however it ended, is nobody's doing now.
  const turn = acts.some(({ cause, begun, end }) => cause === doing?.turn?.cause && begun && end === undefined) ? doing?.turn : undefined;
  const texts = new Map(left.flatMap(({ causes, text }) => causes.map((cause) => [cause, text] as const)));
  return {
    working: acts.some(({ begun, end }) => begun && end === undefined),
    paused,
    at: place === undefined ? null : { ref: place.ref, doing: place.doing, since: at(place.at) },
    ...(turn !== undefined && { doing: { step: turn.step, ...(turn.words !== undefined && { words: turn.words }), ...(turn.saidAt !== undefined && { said: at(turn.saidAt) }) } }),
    ...(doing?.shortens !== undefined && { shortens: at(doing.shortens) }),
    causes: acts.map((act) => {
      const { cause, kind, person, name, ref, thread, savedAt, endedAt } = act;
      return {
        cause, kind, author: { kind: "person", person, name }, ref, saved: at(savedAt), state: stateOf(act),
        ...(thread !== undefined && { thread }), ...(endedAt !== undefined && { ended: at(endedAt) }),
      };
    }),
    undelivered: acts.flatMap(({ cause, end }) => {
      const text = end === "undelivered" ? texts.get(cause) : undefined;
      return text === undefined ? [] : [{ cause, text }];
    }),
  };
}

/** More acts than a surface has open or failed at once. */
const MANY = 1_000;

export function serveReport(host: ServerHost): void {
  host.serve(
    SurfaceReport,
    ({ session }, _caller, _admitted, self) => {
      const { acts, exoCursors, exoDoing, pauses, undelivered } = self.get(StoreObject, {});
      const listed = self.liveQuery(acts.listed, { session }, { first: MANY });
      const left = self.liveQuery(undelivered.ofSession, { session }, { first: MANY });
      const paused = self.liveQuery(pauses.of, { session }, { first: 1 });
      const place = self.liveQuery(exoCursors.of, { session }, { first: 1 });
      const doing = self.liveQuery(exoDoing.of, { session }, { first: 1 });
      return { exo: self.derive([listed, left, paused, place, doing], ([{ rows }, words, pause, cursor, now]) => reportOf(rows, words.rows, pause.rows[0]?.paused === true, cursor.rows[0], now.rows[0])) };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}
