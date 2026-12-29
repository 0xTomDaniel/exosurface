// What people finished on a surface, as Exo is told of it: which blocks changed, and each as Exo last knew it and as it is now.
// Kept for that is one revision a block, never words: the earlier ones are the live document's. This file alone makes the rows,
// in the store that keeps the surface.
import { isDeepStrictEqual } from "node:util";
import { eq, int, SessionId, str } from "@earendil-works/pi-roam/v1";
import type { ChangedState } from "../roam-page-code/built/live-before.js";
import { withData } from "./act-data.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerTx } from "./server-host.ts";
import type { NotTaken, RowsSelf, Since, TakenBack } from "./surface-store.ts";

/** One row per block Exo knows: the revision of its own last change of it, or of the last act that told it, whichever is later. And one under `BACK`. */
const Known = surfacesPlugin.table("known", { version: 1, columns: { session: SessionId, ref: str(), revision: int() }, key: ["session", "ref"] });

/** In place of a block's ref, which is never empty: up to which revision Exo was told what people took back of its own, or wrote over it unseen. */
const BACK = "";

/** The rows, for the store that keeps the surface. */
export function knownOf(self: Pick<RowsSelf, "table">) {
  const rows = self.table(Known);
  return {
    /** From which revision each of `refs` is told; 0: Exo never knew it, so it is new. */
    since: (tx: ServerTx, session: SessionId, refs: readonly string[]): Promise<Since[]> =>
      Promise.all(refs.map(async (ref) => ({ ref, since: (await tx.get(rows, { session, ref }))?.revision ?? 0 }))),
    /** Exo knows each of `refs` as it is at `revision`. */
    know: (tx: ServerTx, session: SessionId, refs: readonly string[], revision: number): void => {
      for (const ref of new Set(refs)) tx.put(rows, { session, ref, revision });
    },
    /** After which revision what people took back, or wrote over unseen, is told; 0: Exo was told of none yet. Not after what it changed itself since: that told it of none. */
    backAfter: async (tx: ServerTx, session: SessionId): Promise<number> => (await tx.get(rows, { session, ref: BACK }))?.revision ?? 0,
    /** Exo was told all that was taken back, or lost, up to `revision`. */
    toldBack: async (tx: ServerTx, session: SessionId, revision: number): Promise<void> => {
      const told = await tx.get(rows, { session, ref: BACK });
      tx.put(rows, { session, ref: BACK, revision: Math.max(revision, told?.revision ?? 0) });
    },
    /** Deletes every row of a session that is removed for good. */
    forget: (tx: ServerTx, session: SessionId): void => {
      tx.deleteWhere(rows, (row) => eq(row.session, session));
    },
  };
}

type State = NonNullable<ChangedState["now"]>;
/** A priority or a Keep that is not there is null. */
type Told = Partial<Omit<State, "priority" | "keep"> & { readonly [K in "priority" | "keep"]: State[K] | null }>;
interface Change {
  /** None for blocks removed, moved, or taken back, together: they are `refs`. */
  readonly ref?: string;
  readonly refs?: readonly string[];
  readonly number?: number;
  readonly type?: string;
  readonly how: string;
  /** Of what was taken back: the act Exo had done it for, and who took it back when it is not the one whose act tells it. */
  readonly act?: string;
  readonly by?: string;
  /** Of a value of its own that a person's took the place of: all there is to say. */
  readonly say?: string;
  /** Only what is not as it was. */
  readonly before?: Told;
  /** All its words, and of the rest what is not as it was. */
  readonly now?: Told;
}

const same = (one: unknown, other: unknown) => isDeepStrictEqual(one, other);
/** A line without a word, now and as Exo knew it: making or moving one is no change. One that was emptied is. */
const isBlank = ({ before, now }: ChangedState) =>
  now?.type === "text" && [before, now].every((state) => state === null || Object.values(state.words).every((words) => words === ""));
/** A moved heading takes its section along. */
const movedOf = ({ type, value }: State) => (type === "text" && value["as"] === "heading" ? "moved, with its section" : "moved");

/** One block's change, of what was taken back its Keep too; undefined when it is as Exo knew it, or never was there. */
function changeOf(changed: ChangedState, isBack = false): Change | undefined {
  const { ref, before, now, moved } = changed;
  if (isBlank(changed)) return undefined;
  if (now === null) return before === null ? undefined : { ref, type: before.type, how: "removed", before: { words: before.words } };
  const { type, value, words, parent, priority, keep } = now;
  if (before === null) return { ref, type, how: "new", now: { value, words, parent, ...(priority !== undefined && { priority }) } };
  const reworded = Object.fromEntries(Object.entries(before.words).filter(([slot, old]) => words[slot] !== old));
  const parts = {
    ...(before.type !== type && { type: before.type }),
    ...(!same(before.value, value) && { value: before.value }),
    ...((Object.keys(reworded).length > 0 || !same(Object.keys(before.words).sort(), Object.keys(words).sort())) && { words: reworded }),
    ...(before.priority !== priority && { priority: before.priority ?? null }),
    ...(isBack && before.keep !== keep && { keep: before.keep ?? null }),
  };
  const isChanged = Object.keys(parts).length > 0;
  if (!isChanged && !moved) return undefined;
  const was = { ...parts, ...(moved && before.parent !== parent && { parent: before.parent }) };
  return {
    ref, type,
    how: [...(isChanged ? ["changed"] : []), ...(moved ? [movedOf(now)] : [])].join(" and "),
    ...(Object.keys(was).length > 0 && { before: was }),
    now: { ...("value" in was && { value }), words, ...("parent" in was && { parent }), ...("priority" in was && { priority: priority ?? null }), ...("keep" in was && { keep: keep ?? null }) },
  };
}

/** How many letters of changes an act tells with their words; the blocks past it are told by their refs, to be read there. */
const WHOLE = 20_000;

/** What was taken back in one act, as one change: `before` is what Exo had made. */
function backOf({ by, cause, blocks }: TakenBack, teller: string): readonly Change[] {
  const its = blocks.flatMap((block) => changeOf(block, true) ?? []);
  const refs = its.flatMap(({ ref }) => ref ?? []);
  const [one] = its;
  if (one === undefined) return [];
  const whose = { ...(cause !== null && { act: cause }), ...(by.person !== teller && { by: by.name }) };
  return [{ ...(its.length === 1 ? one : { number: refs.length, refs }), how: "taken back", ...whose }];
}

/** What Exo is told of a value it set while a person was writing theirs. */
function notTaken({ ref, words, exos, now, beside }: NotTaken): Change {
  const stands = now === null ? "a person left it empty" : `the person's ${now} stands`;
  return { ref, how: "not taken", say: `Your ${exos} for ${words === "" ? `the block ${ref}` : words} was not taken: ${stands}. ${beside ? "Yours stands beside it as a suggestion; do" : "Do"} not set it again unless a person asks for it.` };
}

/**
 * The changes among `blocks` that Exo does not know, in their order, several that only moved as one where the first of them is; then those removed: several of them are one; and last
 * what was taken `back` of its own, told by an act of the person `teller`, and its values that were `overruled`. `refs` are only those of `blocks`.
 */
export function changesOf(blocks: readonly ChangedState[], back: readonly TakenBack[] = [], teller = "", overruled: readonly NotTaken[] = []): { readonly refs: readonly string[]; readonly changes: readonly Change[] } {
  const all = blocks.flatMap((block) => {
    const change = changeOf(block);
    return change === undefined ? [] : [{ ref: block.ref, change, gone: block.now === null, only: block.now !== null && change.how === movedOf(block.now) }];
  });
  const moved = all.filter(({ only }) => only);
  const how = moved.every(({ change }) => change.how === "moved") ? "moved" : "moved, each heading with its section";
  const asOne: Change = { how, number: moved.length, refs: moved.map(({ ref }) => ref) };
  const stay = all.flatMap((one) => (one.gone ? [] : moved.length < 2 || !one.only ? [one.change] : one === moved[0] ? [asOne] : []));
  const gone = all.filter(({ gone }) => gone);
  const together: Change[] = gone.length > 1 ? [{ how: "removed", number: gone.length, refs: gone.map(({ ref }) => ref) }] : gone.map(({ change }) => change);
  let left = WHOLE;
  const changes = [...stay, ...together, ...back.flatMap((one) => backOf(one, teller)), ...overruled.map(notTaken)].map((change) => {
    left -= JSON.stringify(change).length;
    if (left >= 0) return change;
    return Object.fromEntries(Object.entries(change).filter(([part]) => part !== "before" && part !== "now")) as unknown as Change;
  });
  return { refs: all.map(({ ref }) => ref), changes };
}

/** What Exo reads of an act with what was finished before it; `version`: the one those changes were recorded in. */
export const withChanges = (words: string, changes: readonly Change[], version: string | null): string =>
  withData(words, "surface-changes", { ...(version !== null && { version }), changes });
