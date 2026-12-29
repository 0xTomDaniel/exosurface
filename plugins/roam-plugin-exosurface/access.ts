// The one access check of a session's surface: may this caller read, or write on, this session now. It asks what Pi Roam itself
// lets the caller do with the session's agent, live. Pi Roam's sessions say yes or no, or nothing while they start or reload.
// Nothing is not a no: what a person did is then neither saved nor given up. The server gets no: what a person or Exo asks for
// can then never pass as the server's own, and code that acts for nobody does not ask here.
import {
  type AdmitSelf,
  ChordError,
  constant,
  isChordError,
  type PiRoamPrincipal,
  type SessionId,
  type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";

type Want = "read" | "edit" | "configure";
export type Access = "yes" | "no" | "no answer";
type Asking = Pick<AdmitSelf, "get" | "derive">;

/**
 * Pi Roam's own word for it. A person: who may read the session's transcript, and who may send to its agent; "configure" is who may choose, among more, which
 * chat it shows. Exo: its session's
 * agents are a party with a role there, Editor unless someone changes it. "send" is for people only, so what Exo may change goes
 * by "configure", which an agent has from Editor up.
 */
const TICK = { person: { read: "read", edit: "send", configure: "configure" }, worker: { read: "read", edit: "configure", configure: "configure" } } as const;

/** Whose right Pi Roam is asked for: a person's, or Exo's as the worker of this very session. Nobody else has one. */
const mayHave = (session: SessionId, caller: PiRoamPrincipal) =>
  caller.kind === "person" || (caller.kind === "worker" && caller.session === session) ? caller : undefined;

/**
 * What Pi Roam says now, for a call or a save: a yes from before it went silent does not count. Declare it in the factory of the caller's
 * object, whose methods run only once Pi Roam has answered a first time, and read `.value` inside the save.
 */
export function mayLive(self: Asking, session: SessionId, caller: PiRoamPrincipal, want: Want): Watchable<Access> {
  const who = mayHave(session, caller);
  if (who === undefined) return constant("no");
  const held = self.get(SessionAccess, { session, callerKey: callerKey(who) });
  return self.derive([held.answer, held.state], ([answer, state]): Access =>
    state.kind !== "live" ? "no answer" : answer?.ticks.includes(TICK[who.kind][want]) === true ? "yes" : "no",
  );
}

/**
 * Whether a caller is let in to read, for an admission. While Pi Roam's sessions reload, Chord itself keeps the last decision
 * for who is in, lets who comes new wait for the first live answer, and puts a reader out at a real no (chord's
 * host/admission.js, `Decision`): so this asks for the answer alone. Were silence a no here, each reload would close every
 * open page and lose the words not yet saved.
 */
export function letIn(self: Asking, session: SessionId, caller: PiRoamPrincipal): Watchable<boolean> {
  const who = mayHave(session, caller);
  if (who === undefined) return constant(false);
  const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(who) });
  return self.derive([answer], ([given]) => given?.ticks.includes(TICK[who.kind].read) === true);
}

const WHY = "exosurface: Pi Roam does not say now who may do this here";
/** Whether `access` is a yes. Throws `isUnanswered` when there is no answer: a page keeps its words on it, or sends its act again. */
export function isYes(access: Access): boolean {
  if (access === "no answer") throw new ChordError({ code: "unavailable", reason: "busy", message: WHY });
  return access === "yes";
}
export const isUnanswered = (error: unknown): boolean => isChordError(error, "unavailable") && error.message === WHY;
