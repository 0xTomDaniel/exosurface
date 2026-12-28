// What stood on a live surface before a change: a block as it was at a revision, and as it is now. Everything but its words
// is in the operations. The words are kept once a run of typing, as the text was before the run, and once for every
// operation that changes them; nothing is kept for each letter or batch.
// And the list of the blocks someone removed, from the rows their removal left.
import {actsOf, lastOf, placeBack, rootOf, standing} from './live-moves.ts';
import {valueNamed} from './live-suggestions.ts';
import type {Block, OperationRow, RemovedRow, Surface} from './live-document.ts';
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
/** Whether the next letter would go on the run of typing whose last batch is `last`: then the words as they are at `time` are kept nowhere. */
export const isMidTyping = (last: Rewording, time: number): boolean => last.typed && time - last.time < PAUSE_MS;
/** A text at revision `since`; where someone was typing then, as it was before they began. `earlier` has all its rows, the oldest first. */
function wordsAt(since: number, last: (Rewording & {words: string}) | undefined, earlier: readonly EarlierWords[]): string {
  if (last === undefined || last.revision <= since) return last?.words ?? '';
  const next = earlier.find(({revision}) => revision > since);
  return next !== undefined && since >= next.after ? next.words : earlier.filter(({revision}) => revision <= since).at(-1)?.words ?? '';
}

/** What a block has of these; `keep`: what of it is kept. */
interface Marked {priority?: NonNullable<Block['priority']>; keep?: 'words' | 'value'}
interface State extends Marked {type: string; value: Block['value']; words: Record<string, string>; parent: Ref | null}
const state = ({type, value, slots, parent, priority, keep}: Pick<Block, 'type' | 'value' | 'slots' | 'parent' | 'priority' | 'keep'>, words: (slot: string) => string): State =>
  ({type, value, words: Object.fromEntries(slots.map(slot => [slot, words(slot)])), parent, ...priority !== null && {priority}, ...keep !== null && {keep: keep.what}});
/** `one` with the priority of `first` and the Keep of `second`. */
const marked = ({type, value, words, parent}: State, first: State | null, second: State | null): State =>
  ({type, value, words, parent, ...first?.priority !== undefined && {priority: first.priority}, ...second?.keep !== undefined && {keep: second.keep}});
/** `before`: null when it was not there yet. `now`: null when it is gone. `moved`: the block itself was, and not back by undo. */
export interface ChangedState {ref: Ref; before: State | null; now: State | null; moved: boolean}
/** What is saved of one block's texts, by slot. */
export type TextRows = (slot: string) => {last: (Rewording & {words: string}) | undefined; earlier: readonly EarlierWords[]};

/** The block `ref` at revision `since` and now. `later` is every operation after `since`, the oldest first. */
export function changedSince(ref: Ref, since: number, block: Block | undefined, later: readonly OperationRow[], texts: TextRows): ChangedState {
  const of = (acts: readonly OperationRow[]) => acts.flatMap(({changed}) => changed.filter(one => one.ref === ref));
  // The first change after `since` has the block as it was until then; one that nothing changed is as now.
  const [first] = of(later), was = first === undefined ? block : first.was;
  const before = was == null ? null : state(was, slot => { const {last, earlier} = texts(slot); return wordsAt(since, last, earlier); });
  const now = block === undefined ? null : state(block, slot => texts(slot).last?.words ?? '');
  return {ref, before, now, moved: before !== null && now !== null && of(standing(later)).some(({place}) => place === 'moved')};
}

/**
 * An act of a person's that took back what was done before it: the acts of revisions `over`, for the blocks `refs`; a removal, whose
 * block `ref` it put back; or `added`, which Exo had made and nobody else changed, each with the revision Exo last changed it in.
 */
export type WentBack = {act: OperationRow} & ({how: 'undone'; over: number[]; refs: Ref[]} | {how: 'put back'; ref: Ref} | {how: 'removed'; added: {ref: Ref; at: number}[]});
/** Those among `later` that were not undone since; `later` is every operation after a revision, the oldest first. Whose the act was that they took back is not said here. */
export function wentBack(later: readonly OperationRow[]): WentBack[] {
  const undone = new Set<number>();
  for (const {revision, undoes} of [...later].reverse()) if (undoes !== null && !undone.has(revision)) undone.add(undoes);
  return later.flatMap((act): WentBack[] => {
    const {author, revision, undoes, undid, changed} = act;
    if (author.kind !== 'person' || undone.has(revision)) return [];
    if (undid !== undefined) return [{act, how: 'undone', over: undid.acts, refs: undid.refs}];
    // An undo of one that is among them too left all as it was before both.
    if (undoes !== null) return later.some(one => one.revision === undoes && one.author.kind === 'person') ? [] : [{act, how: 'undone', over: [undoes], refs: changed.map(({ref}) => ref)}];
    // A put back brings a block with all it held, which comes after it, and changes no other. A version brought back may change more: that is a change like any other.
    const isBackAlone = changed.every(({place, slots, fields, turned}) => place === 'made' || (place === null && slots.length + fields.length === 0 && !turned));
    const root = isBackAlone ? changed.find(({place, how}) => place === 'made' && how === 'removed') : undefined;
    if (root !== undefined) return [{act, how: 'put back', ref: root.ref}];
    const gone = new Set(changed.flatMap(({ref, place, how}) => place === 'removed' && how === 'removed' ? [ref] : []));
    const added = changed.flatMap(({ref, was}) => gone.has(ref) && was !== null && !gone.has(was.parent ?? '') && was.author.kind === 'exo' && was.changedBy.kind === 'exo' && was.changedBefore === null ? [{ref, at: was.at}] : []);
    return added.length === 0 ? [] : [{act, how: 'removed', added}];
  });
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
 * The blocks someone removed, the last removed first, also after an undo had them gone again: no joined line, closed column or what an undo took away. `acts` has the
 * operations that removed a block with others inside it.
 */
export function removedBlocks(rows: readonly RemovedRow[], acts: readonly OperationRow[]): RemovedBlock[] {
  const roots: RemovedRow[] = [], gone = new Map(rows.map(row => [row.ref, row])), inside = new Map<Ref, RemovedRow[]>();
  for (const row of rows) {
    if (row.how !== 'removed') continue;
    const root = rootOf(row.ref, ref => gone.get(ref));
    if (root === row.ref) roots.push(row);
    else inside.set(root, [...inside.get(root) ?? [], row]);
  }
  // An operation has its blocks in reading order, the rows are in none. Its revision is not always theirs: an undo may have them gone again.
  const actOf = (by: OperationRow['author'], id: string) => `${by.kind} ${by.kind === 'person' ? by.person : by.session} ${id}`;
  const orders = new Map(acts.map(({author, id, changed}) => [actOf(author, id), changed.map(({ref}) => ref)]));
  return roots.sort((one, two) => one.time === two.time ? two.revision - one.revision : one.time < two.time ? 1 : -1).map(({ref, was: {words, parent, before, ...block}, by, operation, time, cause}) => {
    const order = orders.get(actOf(by, operation)) ?? [], held = (inside.get(ref) ?? []).sort((one, two) => order.indexOf(one.ref) - order.indexOf(two.ref));
    return {ref, block, words, held: held.map(({ref: its, was}) => ({ref: its, type: was.type, parent: was.parent, words: was.words})), place: {parent, before}, by, when: time, cause};
  });
}

/** So many acts of Exo's in a row that are of other rounds end the search for one more of those asked for. */
const PAST = 200;
/**
 * For a host that reads a long past from the newest operation back: answers, for each in turn, whether to read on to have
 * every act of `rounds`, or without them of the latest round and those that share a cause with it.
 */
export function readsOn(rounds?: readonly number[]): (act: OperationRow) => boolean {
  const its = new Set(rounds), missing = new Set(rounds), causes = new Set<string>();
  let latest: number | undefined, past = 0;
  return ({author, round, cause}) => {
    if (author.kind !== 'exo' || round === null) return true;
    if (rounds === undefined) {
      latest ??= round;
      if (round === latest && cause !== null) causes.add(cause);
      if (round === latest || (cause !== null && causes.has(cause))) its.add(round);
    }
    missing.delete(round);
    past = its.has(round) ? 0 : past + 1;
    return past < PAST || missing.size > 0;
  };
}
/** Exo's latest round with every round that shares a cause with it, and every operation from the first act of those on, the oldest first. With `cause`: the rounds that did something for it, and of them that alone. */
export interface LatestRound {rounds: number[]; acts: readonly OperationRow[]; cause?: string}
/**
 * `acts` is every operation, or as many of the newest as `readsOn` asked for, the oldest first. Null when Exo did nothing. The causes are those its
 * operations name, one by one, since those of one round may differ; one that names none joins no round to another.
 * With `cause`, all that Exo did for that one instead, however long ago: its response.
 */
export function latestRound(acts: readonly OperationRow[], cause?: string): LatestRound | null {
  // A recorded version is a row of Exo's too, with no round.
  const did = acts.filter(({author, round}) => author.kind === 'exo' && round !== null), latest = did.at(-1);
  if (latest === undefined) return null;
  if (cause !== undefined) {
    const its = did.filter(act => act.cause === cause), [first] = its;
    return first === undefined ? null : {rounds: [...new Set(its.flatMap(({round}) => round ?? []))], acts: acts.filter(({revision}) => revision >= first.revision), cause};
  }
  const causes = new Set(did.flatMap(({round, cause}) => round === latest.round && cause !== null ? [cause] : []));
  const rounds = [...new Set(did.flatMap(({round, cause}) => round !== null && (round === latest.round || (cause !== null && causes.has(cause))) ? [round] : []))];
  const first = did.find(({round}) => round !== null && rounds.includes(round)) ?? latest;
  return {rounds, acts: acts.filter(({revision}) => revision >= first.revision)};
}
/** The causes that the latest round's operations name, in the order Exo first did something for each. */
export const causesIn = ({rounds, acts}: LatestRound): string[] =>
  [...new Set(acts.flatMap(({author, round, cause}) => author.kind === 'exo' && round !== null && cause !== null && rounds.includes(round) ? [cause] : []))];
/**
 * What Exo's round did to a block. `before`: as it was before the first act on it, null when the round made it. `after`: as
 * the last act on its contents left them, as before when none was: what someone changed before a later Keep, priority or move
 * is theirs, and a text that they changed before that act is in `before` and `after` as it was then. Null when the round removed it; `place` is then where it would stand if it were put back now.
 * `why`: Exo's reason in the act that removed it or was the last to change its contents, `whyMoved` in the one that last
 * moved it: none when that act gave none, whatever an earlier one said. Of one whose contents are as they were, `why` is that
 * of the last act to set its priority or its Keep, whichever is still Exo's. Of one the round made, the block has it (`added`).
 */
export interface RoundBlock {ref: Ref; before: State | null; after: State | null; moved: boolean; why?: string; whyMoved?: string; place: {parent: Ref | null; before: Ref | null} | null}
/** Whether two JSON values are the same, whatever the order of their keys. */
export const isSame = (one: unknown, two: unknown): boolean => typeof one !== 'object' || one === null || typeof two !== 'object' || two === null ? one === two
  : Array.isArray(one) === Array.isArray(two) && Object.keys(one).length === Object.keys(two).length && Object.entries(one).every(([key, its]) => Object.hasOwn(two, key) && isSame(its, (two as Record<string, unknown>)[key]));
/** The values of a block by the names of their fields, a cell's as an edit has it. */
function valuesOf({type, value: {fields, ...rest}}: State): [string, unknown][] {
  if (type !== 'item') return Object.entries({fields, ...rest});
  return [...Object.entries(rest), ...Object.entries((fields ?? {}) as Record<string, unknown>).map(([id, cell]): [string, unknown] => [`cell:${id}`, cell])];
}
/**
 * The blocks that Exo's latest round changed and that are still its doing: in reading order, then those it removed, each of
 * them with what went inside it as one. What it changed and put back is not among them, nor what someone put back, took
 * away or moved since. A priority or a Keep that someone else set since is theirs: `after` has the one from before. So is a
 * time, a tick or a cell: `after` has it as Exo left it, but a block with nothing else of Exo's is not among them. `removed` answers the row of a block that is gone.
 */
export function roundBlocks(surface: Surface, {rounds, acts, cause}: LatestRound, removed: (ref: Ref) => RemovedRow | undefined, texts: (ref: Ref) => TextRows): RoundBlock[] {
  const counting = standing(acts), its = actsOf(rounds, acts, cause), refs = new Set(its.flatMap(({changed}) => changed.map(({ref}) => ref)));
  const told = (ref: Ref): RoundBlock[] => {
    const of = (some: readonly OperationRow[]) => some.flatMap(act => act.changed.flatMap(one => one.ref === ref ? [{...one, act}] : []));
    const block = surface.blocks.get(ref), did = of(its), [first] = did, last = lastOf(ref, block !== undefined, its, counting);
    if (first === undefined || last === null || (block === undefined && (removed(ref) === undefined || rootOf(ref, removed) !== ref))) return [];
    const later = counting.filter(({revision}) => revision > last.act.revision), movedAt = did.filter(({place}) => place === 'moved').at(-1)?.act.revision;
    const at = (slot: string, revision: number) => { const text = texts(ref)(slot); return wordsAt(revision, text.last, text.earlier); };
    const {was} = first, leftBy = (revision: number) => of(counting).find(one => one.act.revision > revision && one.was !== null)?.was ?? block;
    const set = did.filter(({slots, fields, turned, place}) => slots.length + fields.length > 0 || (was === null && place === 'made') || turned).at(-1)?.act;
    const left = leftBy(last.act.revision), held = set && leftBy(set.revision), leftIn = (slot: string) => did.flatMap(one => one.left?.[slot] ?? []).at(-1);
    /** The words that someone else had put in place of Exo's by its last act on the contents. */
    const theirs = (slot: string) => { const own = leftIn(slot), then = set && at(slot, set.revision); return was === null || own === undefined || own === then ? undefined : then; };
    const before = was === null ? null : state(was, slot => theirs(slot) ?? was.words[slot] ?? at(slot, first.act.revision - 1));
    const contents = set === undefined || held === undefined ? before : state(held, slot => theirs(slot) ?? leftIn(slot) ?? at(slot, set.revision));
    const own = new Set(its.map(({revision}) => revision));
    const isTheirs = (mark: 'priority' | 'keep') => {
      const marking = did.filter(one => one[mark]).at(-1)?.act.revision;
      return marking === undefined || of(counting).some(one => one[mark] && one.act.revision > marking && !own.has(one.act.revision));
    };
    const stood = left === undefined ? null : state(left, () => '');
    const after = block === undefined || stood === null || contents === null ? null
      : marked({...contents, parent: stood.parent}, isTheirs('priority') ? before : stood, isTheirs('keep') ? before : stood);
    const moved = before !== null && after !== null && movedAt !== undefined && !of(counting).some(({place, act}) => place === 'moved' && act.revision > movedAt);
    /** A number and its unit are one. */
    const named = (field: string) => (contents && valueNamed(contents, field)) ?? field;
    const lost = new Set(did.flatMap(({fields}) => fields.map(named)).filter(name => {
      const setsIt = ({fields}: {fields: readonly string[]}) => fields.some(field => named(field) === name), last = did.filter(setsIt).at(-1)?.act.revision ?? 0;
      return of(counting).some(one => setsIt(one) && one.act.revision > last && !own.has(one.act.revision));
    }));
    const standingIn = (one: State | null) => one && {...one, parent: null, value: Object.fromEntries(valuesOf(one).filter(([field]) => !lost.has(named(field))))};
    if (!moved && isSame(standingIn(before), standingIn(after))) return [];
    const place = after === null && last.one.was !== null ? placeBack(surface, last.act, last.one.was, later) : null;
    // The rows are as they were saved: a reason may be anything.
    const said = (act: OperationRow | undefined) => typeof act?.why === 'string' ? act.why : undefined;
    const inside = (one: State | null) => one && {type: one.type, value: one.value, words: one.words}, isAsBefore = isSame(inside(before), inside(after));
    const why = before === null ? undefined : said(after === null ? last.act : isAsBefore ? did.filter(one => (['priority', 'keep'] as const).some(mark => one[mark] && before[mark] !== after[mark])).at(-1)?.act : set);
    const whyMoved = moved ? said(did.filter(one => one.place === 'moved').at(-1)?.act) : undefined;
    return [{ref, before, after, moved, place, ...why !== undefined && {why}, ...whyMoved !== undefined && {whyMoved}}];
  };
  return [...surface.order.filter(ref => refs.has(ref)), ...[...refs].filter(ref => !surface.blocks.has(ref))].flatMap(told);
}
