// Whether a caller may read or edit a session's surface at this moment, for the checks a save makes itself. No answer from Pi
// Roam's sessions is a no: a yes from before they went silent does not count. `may` (access.ts) takes over once it does the same.
import { constant, type PiRoamPrincipal, type SessionId, type Watchable } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import type { Want } from "./access.ts";
import type { ServerSelf } from "./server-host.ts";

const TICK = { read: "read", edit: "send" } as const;

export function mayLive(self: Pick<ServerSelf, "get" | "derive">, session: SessionId, caller: PiRoamPrincipal, want: Want): Watchable<boolean> {
  if (caller.kind !== "person") return constant(caller.kind === "worker" && caller.session === session);
  const held = self.get(SessionAccess, { session, callerKey: callerKey(caller) });
  return self.derive([held.answer, held.state], ([answer, state]) => state.kind === "live" && answer?.ticks.includes(TICK[want]) === true);
}
