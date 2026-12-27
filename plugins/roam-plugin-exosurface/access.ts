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

type Want = "read" | "edit";
export type Access = "yes" | "no" | "no answer";
type Asking = Pick<AdmitSelf, "get" | "derive">;

/** Pi Roam's own word for it: who may read the session's transcript, and who may send to its agent. */
const TICK = { read: "read", edit: "send" } as const;

const ofItsWorker = (session: SessionId, caller: PiRoamPrincipal) => caller.kind === "worker" && caller.session === session;

/**
 * What Pi Roam says now, for a call or a save: a yes from before it went silent does not count. Declare it in the factory of the caller's
 * object, whose methods run only once Pi Roam has answered a first time, and read `.value` inside the save.
 */
export function mayLive(self: Asking, session: SessionId, caller: PiRoamPrincipal, want: Want): Watchable<Access> {
  if (caller.kind !== "person") return constant(ofItsWorker(session, caller) ? "yes" : "no");
  const held = self.get(SessionAccess, { session, callerKey: callerKey(caller) });
  return self.derive([held.answer, held.state], ([answer, state]): Access =>
    state.kind !== "live" ? "no answer" : answer?.ticks.includes(TICK[want]) === true ? "yes" : "no",
  );
}

/**
 * Whether a caller is let in to read, for an admission. While Pi Roam's sessions reload, Chord itself keeps the last decision
 * for who is in, lets who comes new wait for the first live answer, and puts a reader out at a real no (chord's
 * host/admission.js, `Decision`): so this asks for the answer alone. Were silence a no here, each reload would close every
 * open page and lose the words not yet saved.
 */
export function letIn(self: Asking, session: SessionId, caller: PiRoamPrincipal): Watchable<boolean> {
  if (caller.kind !== "person") return constant(ofItsWorker(session, caller));
  const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(caller) });
  return self.derive([answer], ([given]) => given?.ticks.includes(TICK.read) === true);
}

const WHY = "exosurface: Pi Roam does not say now who may do this here";
/** Whether `access` is a yes. Throws `isUnanswered` when there is no answer: a page keeps its words on it, or sends its act again. */
export function isYes(access: Access): boolean {
  if (access === "no answer") throw new ChordError({ code: "unavailable", reason: "busy", message: WHY });
  return access === "yes";
}
export const isUnanswered = (error: unknown): boolean => isChordError(error, "unavailable") && error.message === WHY;
