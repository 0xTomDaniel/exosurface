// What stood on a live surface before a change: a block as it was at a revision, and as it is now. Everything but its words
// is in the operations. The words are kept once a run of typing, as the text was before the run, and once for every
// operation that changes them; nothing is kept for each letter or batch.
// And the list of the blocks someone removed, from the rows their removal left.
import {standing} from './live-moves.ts';
import type {Block, OperationRow, RemovedRow} from './live-document.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

/** Typing goes on as one run while less than this passes between two batches in a text. */
const PAUSE_MS = 2_000;

/** What a text's row says of its last change. `typed`: it was typing, not an operation. */
export interface Rewording {revision: number; time: number; typed: boolean}
/** Row, one where a run of typing began or an operation changed the words: a text as it was from revision `after` until this one. */
export interface EarlierWords {revision: number; after: number; words: string}

/**
 * The row to keep beside a change of a text whose own row, before it, is `last`; null within a run of typing, and for the
 * first words a text ever had: before those it was empty.
 */
export function earlierWords(last: (Rewording & {words: string}) | undefined, change: Rewording): EarlierWords | null {
  if (last === undefined) return null;
  const since = change.time - last.time;
  return change.typed && last.typed && since >= 0 && since < PAUSE_MS ? null : {revision: change.revision, after: last.revision, words: last.words};
}
/** A text at revision `since`; where someone was typing then, as it was before they began. `earlier` has all its rows, the oldest first. */
function wordsAt(since: number, last: (Rewording & {words: string}) | undefined, earlier: readonly EarlierWords[]): string {
  if (last === undefined || last.revision <= since) return last?.words ?? '';
  const next = earlier.find(({revision}) => revision > since);
  return next !== undefined && since >= next.after ? next.words : earlier.filter(({revision}) => revision <= since).at(-1)?.words ?? '';
}

interface State {type: string; value: Block['value']; words: Record<string, string>; parent: Ref | null}
/** `before`: null when it was not there yet. `now`: null when it is gone. `moved`: the block itself was, and not back by undo. */
export interface ChangedState {ref: Ref; before: State | null; now: State | null; moved: boolean}
/** What is saved of one block's texts, by slot. */
export type TextRows = (slot: string) => {last: (Rewording & {words: string}) | undefined; earlier: readonly EarlierWords[]};

/** The block `ref` at revision `since` and now. `later` is every operation after `since`, the oldest first. */
export function changedSince(ref: Ref, since: number, block: Block | undefined, later: readonly OperationRow[], texts: TextRows): ChangedState {
  const state = ({type, value, slots, parent}: Pick<Block, 'type' | 'value' | 'slots' | 'parent'>, words: (slot: string) => string): State =>
    ({type, value, words: Object.fromEntries(slots.map(slot => [slot, words(slot)])), parent});
  const of = (acts: readonly OperationRow[]) => acts.flatMap(({changed}) => changed.filter(one => one.ref === ref));
  // The first change after `since` has the block as it was until then; one that nothing changed is as now.
  const [first] = of(later), was = first === undefined ? block : first.was;
  const before = was == null ? null : state(was, slot => { const {last, earlier} = texts(slot); return wordsAt(since, last, earlier); });
  const now = block === undefined ? null : state(block, slot => texts(slot).last?.words ?? '');
  return {ref, before, now, moved: before !== null && now !== null && of(standing(later)).some(({place}) => place === 'moved')};
}

type Went = RemovedRow['was'];
/** What went inside a removed block, with its words then. */
export interface HeldBlock {ref: Ref; type: string; parent: Ref | null; words: Went['words']}
/**
 * A block someone removed: as it was when it went, with its words then, where it stood, who removed it, when and why.
 * `held` is all that went inside it, in reading order; what someone had removed before on its own is an entry of its own.
 */
export interface RemovedBlock {ref: Ref; block: Omit<Went, 'words' | 'parent' | 'before'>; words: Went['words']; held: HeldBlock[]; place: Pick<Went, 'parent' | 'before'>; by: RemovedRow['by']; when: string; cause: RemovedRow['cause']}
/**
 * The blocks someone removed, the newest first: no joined line, closed column or what an undo took away. `acts` has the
 * operations that removed a block with others inside it.
 */
export function removedBlocks(rows: readonly RemovedRow[], acts: readonly OperationRow[]): RemovedBlock[] {
  const roots: RemovedRow[] = [], inside = new Map<Ref, RemovedRow[]>();
  for (const row of rows) {
    if (row.how !== 'removed') continue;
    if (row.root === row.ref) roots.push(row);
    else inside.set(row.root, [...inside.get(row.root) ?? [], row]);
  }
  // An operation has its blocks in reading order, the rows are in none.
  const orders = new Map(acts.map(({revision, changed}) => [revision, changed.map(({ref}) => ref)]));
  return roots.sort((one, two) => two.revision - one.revision).map(({ref, revision, was: {words, parent, before, ...block}, by, time, cause}) => {
    const order = orders.get(revision) ?? [], held = (inside.get(ref) ?? []).sort((one, two) => order.indexOf(one.ref) - order.indexOf(two.ref));
    return {ref, block, words, held: held.map(({ref: its, was}) => ({ref: its, type: was.type, parent: was.parent, words: was.words})), place: {parent, before}, by, when: time, cause};
  });
}
