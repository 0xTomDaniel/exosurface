// What stood on a live surface before a change: a block as it was at a revision, and as it is now. Everything but its words
// is in the operations. The words are kept once a run of typing, as the text was before the run, and once for every
// operation that changes them; nothing is kept for each letter or batch.
import {standing} from './live-moves.ts';
import type {Block, OperationRow} from './live-document.ts';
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
