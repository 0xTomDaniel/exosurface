// What Exo is doing on a surface, for the live line above its circle: the kind of its latest step, and its own words for it. Kept
// beside its cursor, for the act its turn began with, and told in the report only while that act is under way (report.ts).
// And whether its conversation is being compacted.
import { BACKGROUND_CONTEXT, EpochMs, epochNow, eq, json, obj, opt, queries, query, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import type { CauseId, Step } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerTx } from "./server-host.ts";
import type { RowsSelf } from "./surface-store.ts";

/** Of the turn whose first act is `cause`. */
const Turn = obj({
  cause: str<CauseId>(),
  step: str<Step>(),
  /** Exo's own, and when it said them. */
  words: opt(str()),
  saidAt: opt(EpochMs),
});
type Turn = Static<typeof Turn>;
/** `shortens`: when it was told last that its conversation is being compacted, in a turn or beside one. */
const what = { turn: opt(Turn), shortens: opt(EpochMs) };
/** One row per surface Exo ever worked on for a person. */
const Doings = surfacesPlugin.table("exo-doing", { version: 1, columns: { session: SessionId, shortens: what.shortens, turn: opt(json(Turn, { version: 1 })) }, key: ["session"] });
const What = obj(what);
export type ExoDoing = Static<typeof What>;

/** What the plugin's other objects read live; no row: Exo never worked there. */
export const DOINGS = { exoDoing: queries(What, { of: obj({ session: SessionId }) }) };

/** The row, for the store that keeps the surface. */
export function doingsOf(self: RowsSelf) {
  const rows = self.table(Doings);
  const kept = ({ turn, shortens }: { readonly turn?: Turn; readonly shortens?: EpochMs }): ExoDoing => ({ ...(turn !== undefined && { turn }), ...(shortens !== undefined && { shortens }) });
  /** In a save of its own, which outlives the call that told it. Nothing is saved for no change. */
  const put = (session: SessionId, change: (was: ExoDoing) => ExoDoing): Promise<void> =>
    self.tx(async (tx) => {
      const was = kept((await tx.get(rows, { session })) ?? {});
      const now = change(was);
      if (now !== was) tx.put(rows, { session, ...now });
    }, BACKGROUND_CONTEXT);
  /** Changes what is kept for `cause`; of another act nothing stays. */
  const putTurn = (session: SessionId, cause: CauseId, change: (was: Turn) => Turn): Promise<void> =>
    put(session, ({ turn, ...was }) => ({ ...was, turn: change(turn?.cause === cause ? turn : { cause, step: "other" }) }));
  return {
    live: {
      exoDoing: self.queries(
        rows,
        { map: kept, reads: ["turn", "shortens"] },
        { of: ({ session }: { session: SessionId }) => query(Doings).where((row) => eq(row.session, session)) },
      ),
    },
    /** Exo takes a step of that kind. Its words stay. */
    step: (session: SessionId, { cause, step }: Pick<Turn, "cause" | "step">): Promise<void> => putTurn(session, cause, (was) => ({ ...was, step })),
    /** Exo says what it does. Words that may not be shown take the ones before away: Exo is at something else by now. */
    say: (session: SessionId, { cause, words }: { readonly cause: CauseId; readonly words: string }): Promise<void> => {
      const said = words.trim();
      return putTurn(session, cause, ({ step }) => ({ cause, step, ...(mayShow(said) && { words: said, saidAt: epochNow() }) }));
    },
    shortens: (session: SessionId, now: boolean): Promise<void> => put(session, (was) => (now ? { ...was, shortens: epochNow() } : was.shortens === undefined ? was : kept({ ...(was.turn !== undefined && { turn: was.turn }) }))),
    /** Takes away what is kept for a session that is removed for good. */
    forget: (tx: ServerTx, session: SessionId): void => {
      tx.delete(rows, { session });
    },
  };
}

const LONGEST = 80;
/** What no plain words have, and paths, commands, addresses and keys do. A private name in plain words cannot be told so. */
const NOT_PLAIN: readonly RegExp[] = [
  // More than one line.
  /[\p{C}\p{Zl}\p{Zp}]/u,
  // A path.
  /[/\\~]/u,
  // A sign that commands and code have, and an option of a command.
  /[`$=<>{}[\]|;*^]/u,
  /(?:^|\s)-{1,2}\p{L}/u,
  // An address or the name of a file.
  /@|\p{L}:\d|(?:\d+\.){3}\d|(?:^|\s)\.\p{L}|[\p{L}\p{N}]\.\p{L}{2}/u,
  // A name out of code.
  /[\p{L}\p{N}]_|_[\p{L}\p{N}]/u,
  // What looks like a key.
  /(?=[\p{L}\p{N}-]*\p{L})(?=[\p{L}\p{N}-]*\p{N})[\p{L}\p{N}-]{10}|\d{9}|\p{Lu}{16}|(?=[\p{L}]{16})\p{L}*\p{Ll}\p{Lu}/u,
];
/** The words may stand above the circle. */
function mayShow(words: string): boolean {
  if (words === "" || words.length > LONGEST) return false;
  // A sign in another width, as "\uFF0F", is the same sign.
  const plain = words.normalize("NFKC");
  return !NOT_PLAIN.some((sign) => sign.test(plain));
}
