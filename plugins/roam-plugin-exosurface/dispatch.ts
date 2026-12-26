// A person's press on its way to Exo. The row is saved in the transaction that keeps the press's page changes, before the
// session is asked for a turn, so what was pressed and by whom never depends on the turn's outcome.
import {
  type Context,
  EpochMs,
  opt,
  PersonId,
  SessionId,
  type Static,
  str,
  obj,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { surfacesPlugin } from "./plugin.ts";

const columns = {
  session: SessionId,
  /** The person's act, the same when it is delivered again; Pi Roam takes one input per session and cause. */
  cause: str(),
  /** The work this act started: what Exo changes for it can name it. */
  operation: str(),
  person: PersonId,
  /** The person's name as signed in at the press. */
  name: str(),
  page: str(),
  /** The block pressed: the button's ref on its page. */
  block: str(),
  /** The comment thread the act belongs to; none for a press. */
  thread: opt(str()),
  /** What Exo reads. */
  text: str(),
  savedAt: EpochMs,
  /** When the session took it; none while that is not known. */
  takenAt: opt(EpochMs),
};

export const Dispatch = obj(columns);
export type Dispatch = Static<typeof Dispatch>;

/** One row per act of a session. */
export const Dispatches = surfacesPlugin.table("dispatches", { version: 1, columns, key: ["session", "cause"] });

/** Asks the session for the act's one turn, as the person who made it. Asked again with the same row, it starts no other. */
export async function start(
  { host }: Pick<ServerRuntime, "host">,
  { session, cause, person, name, text }: Dispatch,
  context: Context,
): Promise<void> {
  await host.root(async (root) => {
    const control = await root.get(SessionControl, { session });
    await control.send({ text, author: { kind: "person", person, name }, requestId: cause, whenBusy: "followUp" }, root);
  }, context);
}
