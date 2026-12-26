// A person's act on its way to Exo. The row is saved in the transaction that keeps the act's page changes, before the session
// is asked for a turn, so what was asked and by whom never depends on the turn's outcome. This file alone makes the row,
// whatever store the pages are in.
import {
  type Context,
  EpochMs,
  epochNow,
  eq,
  forbidden,
  json,
  nullable,
  obj,
  opt,
  PersonId,
  SessionId,
  type Static,
  type StoreSelf,
  str,
  type Tx,
  uuidv7,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { Pressed } from "../roam-page-code/built/pages.js";
import type { CauseId, CauseState } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

const members = {
  session: SessionId,
  /** The person's act, the same when it is delivered again; Pi Roam takes one input per session and cause. */
  cause: str<CauseId>(),
  kind: str<CauseState["kind"]>(),
  /** The work this act started: what Exo changes for it can name it. */
  operation: str(),
  person: PersonId,
  /** The person's name as signed in at the act. */
  name: str(),
  /** The block it is about, for a press the button; null: the whole surface. */
  ref: nullable(str()),
  /** The page `ref` is on, while a ref names a block only within its page. */
  page: opt(str()),
  /** The comment thread the act belongs to; none for a press. */
  thread: opt(str()),
  /** What Exo reads. */
  text: str(),
  savedAt: EpochMs,
  /** When Pi Roam accepted the input for the session, not when Exo began on it; none while that is not known. */
  acceptedAt: opt(EpochMs),
};

export const Dispatch = obj(members);
export type Dispatch = Static<typeof Dispatch>;

/** One row per act of a session. */
const Dispatches = surfacesPlugin.table("dispatches", {
  version: 1,
  columns: { ...members, ref: json(members.ref, { version: 1 }) }, // A plain column holds no null.
  key: ["session", "cause"],
});

type Act = Pick<Dispatch, "session" | "cause" | "kind" | "person" | "name">;
type Asked = Pick<Dispatch, "ref" | "page" | "thread" | "text">;

/** The rows, for the store that keeps the pages: it calls these in its own transaction. */
export function dispatchesOf(self: Pick<StoreSelf, "table">) {
  const rows = self.table(Dispatches);
  return {
    /**
     * Keeps the act's row, once. `ask` makes the act's page changes in the same transaction and says what Exo is asked; an
     * act already kept answers its row and `ask` is not called. Another person's act under the same cause is refused.
     */
    keep: async (tx: Tx, { session, cause, kind, person, name }: Act, ask: () => Promise<Asked>): Promise<Dispatch> => {
      const known = await tx.get(rows, { session, cause });
      if (known) {
        if (known.person !== person) throw forbidden("exosurface: this act is another person's");
        return known;
      }
      const row: Dispatch = { session, cause, kind, operation: uuidv7(), person, name, ...(await ask()), savedAt: epochNow() };
      tx.put(rows, row);
      return row;
    },
    accepted: (tx: Tx, key: Pick<Dispatch, "session" | "cause">): void => {
      tx.update(rows, key, { acceptedAt: epochNow() });
    },
    /** Deletes every row of a session that is removed for good. Again, or with nothing there, it changes nothing. */
    forget: (tx: Tx, session: SessionId): void => {
      tx.deleteWhere(rows, (row) => eq(row.session, session));
    },
  };
}

/** What Exo reads of a press: the person's words for it, then the button, its action and the values it offers as data. */
export const pressText = ({ text, page, button, label, action, values }: Pressed): string =>
  `${text}\n<surface-press>${JSON.stringify({ page, button, label, action, values }).replaceAll("<", "\\u003c")}</surface-press>`;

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
