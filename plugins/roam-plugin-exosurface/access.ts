// The one access check of a session's surface: may this caller read, or edit, this session now. It asks what Pi Roam itself
// lets the caller do with the session's agent, live, so access withdrawn while a surface is open is gone at once. Every read
// and every write asks here.
import {
  type AdmitSelf,
  constant,
  forbidden,
  type PiRoamPrincipal,
  type SessionId,
  until,
  type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

export type Want = "read" | "edit";

/** Pi Roam's own word for it: who may read the session's transcript, and who may send to its agent. */
const TICK = { read: "read", edit: "send" } as const;

export function may(
  self: Pick<AdmitSelf, "get" | "derive">,
  session: SessionId,
  caller: PiRoamPrincipal,
  want: Want,
): Watchable<boolean> {
  switch (caller.kind) {
    case "server":
      return constant(true);
    case "worker":
      return constant(caller.session === session);
    case "person": {
      const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(caller) });
      return self.derive([answer], ([given]) => given?.ticks.includes(TICK[want]) === true);
    }
  }
}

/** Refuses unless the answer of `may` is yes now. */
export async function assertMay(allowed: Watchable<boolean>, context: Parameters<typeof until>[2]): Promise<void> {
  if (!(await until(allowed, () => true, context)))
    throw forbidden("exosurface: no access to this surface", { message: messages.message("noAccess") });
}
