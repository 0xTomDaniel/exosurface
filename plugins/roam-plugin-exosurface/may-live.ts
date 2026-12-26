// Whether a caller may read or edit a session's surface at this moment, for the checks a save makes itself. Pi Roam's
// sessions say yes or no, or nothing while they start or reload. Nothing is not a no: what a person typed is then neither
// saved nor given up, but waits (surface-text.ts). A yes from before they went silent does not count for a write.
import { ChordError, constant, isChordError, type PiRoamPrincipal, type SessionId, type Watchable } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import type { Want } from "./access.ts";
import type { ServerSelf } from "./server-host.ts";

export type Access = "yes" | "no" | "no answer";
type Asking = Pick<ServerSelf, "get" | "derive">;

const TICK = { read: "read", edit: "send" } as const;

export function mayLive(self: Asking, session: SessionId, caller: PiRoamPrincipal, want: Want): Watchable<Access> {
  if (caller.kind !== "person") return constant(caller.kind === "worker" && caller.session === session ? "yes" : "no");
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
  if (caller.kind !== "person") return constant(caller.kind === "worker" && caller.session === session);
  const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(caller) });
  return self.derive([answer], ([given]) => given?.ticks.includes(TICK.read) === true);
}

const WHY = "exosurface: Pi Roam does not say now who may write here";
/** Whether `access` is a yes. Throws `isUnanswered` when there is no answer: an error a page's text keeps its words on. */
export function isYes(access: Access): boolean {
  if (access === "no answer") throw new ChordError({ code: "unavailable", reason: "busy", message: WHY });
  return access === "yes";
}
export const isUnanswered = (error: unknown): boolean => isChordError(error, "unavailable") && error.message === WHY;
