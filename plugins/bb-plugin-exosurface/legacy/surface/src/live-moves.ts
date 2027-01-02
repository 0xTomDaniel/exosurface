// Where the blocks of a live surface stand, and how that changes: moving, removing, closing columns, and undo from the
// record each act leaves. The rules of live-document.ts for places; it calls them while it works an operation out.
import {groupOf, topsOf} from './live-group.ts';
import {keptFromExo} from './live-keep.ts';
import type {Block, ChangedBlock, OperationRow, RemovedRow, Surface} from './live-document.ts';
import type {Suggestion} from './live-suggestions.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author} from '../../../../roam-plugin-exosurface/editor/exo-on-surface.ts';

/** Under `parent` (null is the surface itself), just before its child `before`; null is the last place there. */
interface Place {parent: Ref | null; before: Ref | null}
/** Who acts, the revision they saw, the one this act makes, and the words now in a block's texts, which the host holds. */
interface Acting {by: Author; seen: number; revision: number; words: (ref: Ref, slot: string) => string}

export class Refused extends Error {
  readonly code: 'changed' | 'denied' | 'gone' | 'invalid' | 'kept' | 'moved' | 'place';
  /** Exo's values that stand beside a person's by this refusal. */
  readonly suggests: Suggestion[] | undefined;
  constructor(code: Refused['code'], say: string, suggests?: Suggestion[]) { super(`${say} Nothing was changed.`); this.code = code; this.suggests = suggests; }
}
const movedSince = (ref: Ref) => new Refused('moved', `The block ${ref} was moved by someone else since.`);
export const changedMeanwhile = (ref: Ref) => new Refused('changed', `The block ${ref} was changed by someone else since.`);
/** The same when it may be the author's own words that would be lost. */
export const holdsNewWork = (ref: Ref) => new Refused('changed', `The block ${ref} was changed since, and undoing that act would throw the change away.`);
/** Who an author is, whatever they are called now: a person who changes their name is the same author. */
const cannotStand = (ref: Ref) => new Refused('place', `The block ${ref} cannot stand there.`);
export const authorId = (author: Author): string => author.kind === 'person' ? author.person : author.session;
export const same = (a: Author, b: Author) => a.kind === b.kind && authorId(a) === authorId(b);

/** A part of another block, which it never leaves. */
const isPart = ({type}: Pick<Block, 'type'>) => type === 'item' || type === 'option';
const isColumns = ({type, value}: Block) => type === 'group' && value['as'] === 'columns';
/** Whether a block may stand under `parent`, null being the surface itself. */
export function holds(parent: Pick<Block, 'type' | 'value'> | null, child: Pick<Block, 'type' | 'value'>): boolean {
  if (parent?.type === 'items') return child.type === 'item';
  if (parent?.type === 'input') return parent.value['holds'] === 'choice' && child.type === 'option';
  const as = child.type === 'group' ? child.value['as'] : null, within = parent?.value['as'];
  if (parent?.type === 'group' && within === 'columns') return as === 'stack';
  if (parent?.type === 'group' && within === 'tabs') return as === 'tab';
  if (isPart(child) || as === 'tab') return false;
  return parent === null || parent.type === 'option' || (parent.type === 'group' && within !== 'divider') || (parent.type === 'text' && within === 'bullet');
}

/**
 * The places on a surface while an act changes them: `order` and `blocks` are the caller's own copies, changed here; a
 * block itself is replaced, never changed. A block taken up is in `blocks` but not in `order` until it is put down.
 */
export class Places {
  readonly order: Ref[];
  readonly blocks: Map<Ref, Block>;
  readonly acting: Acting;
  /** The blocks whose own place changed; what stands beneath a moved block keeps its place there. */
  readonly moved = new Set<Ref>();
  /** The blocks that went, how, and with which one. */
  readonly gone = new Map<Ref, {block: Block; how: RemovedRow['how']; root: Ref}>();
  /** The blocks an undo brought back, and how each had gone. */
  readonly back = new Map<Ref, RemovedRow['how']>();
  /** While an undo has put places back and not yet what the blocks are: those that what they stand in cannot hold as it is now. Else null. */
  unheld: Set<Ref> | null = null;
  constructor(order: Ref[], blocks: Map<Ref, Block>, acting: Acting) {
    this.order = order; this.blocks = blocks; this.acting = acting;
  }
  stands(ref: Ref): boolean { return this.order.includes(ref); }
  block(ref: Ref): Block {
    const block = this.blocks.get(ref);
    if (block === undefined) throw new Refused('gone', `The block ${ref} is not on this surface.`);
    return block;
  }
  /** Refuses the one acting when one of `refs` is kept: Exo any change that Keep holds against it, a person a removal. */
  unkept(refs: Ref[], before = 'remove it'): void {
    const kept = refs.map(ref => this.block(ref)).find(({keep}) => keep !== null);
    if (kept !== undefined) throw new Refused('kept', this.acting.by.kind === 'exo' ? keptFromExo(kept) : `The block ${kept.ref} is kept: stop keeping it before you ${before}.`);
  }
  /** Refuses Exo a place inside a kept block, to put a block in or take one from. What follows a kept heading is not in it. */
  mayPutIn(parent: Ref | null): void {
    if (this.acting.by.kind === 'exo') this.unkept(this.#around(parent));
  }
  /** Refuses Exo any change of what is under `parent` when that is in a block kept with its value. */
  mayChangeIn(parent: Ref | null): void {
    if (this.acting.by.kind === 'exo') this.unkept(this.#around(parent).filter(ref => this.block(ref).keep?.what === 'value'));
  }
  #around(parent: Ref | null): Ref[] { return parent === null ? [] : [parent, ...this.#around(this.block(parent).parent)]; }
  children(parent: Ref | null): Ref[] { return this.order.filter(ref => this.block(ref).parent === parent); }
  /** The block and everything beneath it, in reading order. */
  whole(ref: Ref): Ref[] {
    const at = this.order.indexOf(ref);
    return this.order.slice(at, endOf(this.order, this.blocks, at));
  }
  takeUp(ref: Ref): Ref[] {
    const whole = this.whole(ref);
    if (this.acting.by.kind === 'exo') this.unkept([...whole, ...this.#around(this.block(ref).parent)]);
    this.order.splice(this.order.indexOf(ref), whole.length);
    return whole;
  }
  /** Puts down what `takeUp` answered, or a block that is new here. */
  putDown(whole: Ref[], {parent, before}: Place): void {
    const [ref = ''] = whole, block = this.block(ref);
    if (before !== null && (!this.stands(before) || this.block(before).parent !== parent)) throw new Refused('place', `The block ${before} is not in that place, so nothing can go before it there.`);
    if (!this.#isHeld(block, parent)) { if (this.unheld === null) throw cannotStand(ref); this.unheld.add(ref); }
    const at = before !== null ? this.order.indexOf(before) : parent !== null ? endOf(this.order, this.blocks, this.order.indexOf(parent)) : this.order.length;
    this.order.splice(at, 0, ...whole);
    if (block.parent !== parent) this.blocks.set(ref, {...block, parent});
  }
  #isHeld(block: Block, parent: Ref | null): boolean { return holds(parent === null ? null : this.block(parent), block); }
  /** Ends what `unheld` is for. */
  allHeld(): void {
    const wrong = [...this.unheld ?? []].find(ref => this.stands(ref) && !this.#isHeld(this.block(ref), this.block(ref).parent));
    this.unheld = null;
    if (wrong !== undefined) throw cannotStand(wrong);
  }
  /** Notes that the one acting moved the block. */
  note(ref: Ref): void {
    const {by, revision} = this.acting, block = this.block(ref);
    this.blocks.set(ref, {...block, moves: [{at: revision, by}, ...block.moves.filter(move => !same(move.by, by)).slice(0, 1)]});
    this.moved.add(ref);
  }
  /** Takes the block and everything beneath it off the surface. */
  drop(root: Ref, how: RemovedRow['how']): void {
    for (const ref of this.takeUp(root)) {
      // One that this act brought back only stays gone, as it was.
      if (!this.back.delete(ref)) this.gone.set(ref, {block: this.block(ref), how, root});
      this.blocks.delete(ref);
      this.moved.delete(ref);
    }
  }
}
/** Where what is beneath the block at `at` ends in the reading order. */
export function endOf(order: readonly Ref[], blocks: ReadonlyMap<Ref, Block>, at: number): number {
  const within = new Set<Ref | null | undefined>([order[at]]);
  let end = at + 1;
  for (let ref = order[end]; ref !== undefined && within.has(blocks.get(ref)?.parent); ref = order[++end]) within.add(ref);
  return end;
}

/** The level of a heading, or null for any other block. */
export function headingLevel({type, value}: Pick<Block, 'type' | 'value'>): number | null {
  return type === 'text' && value['as'] === 'heading' ? Number(value['level']) : null;
}
/** Where among `siblings` the section of the heading at `at` ends: at the next one of its level or a higher one. */
export function sectionEnd(siblings: readonly Pick<Block, 'type' | 'value'>[], at: number): number {
  const heading = siblings[at], level = heading === undefined ? null : headingLevel(heading);
  let end = at + 1;
  for (let next = siblings[end]; level !== null && next !== undefined && (headingLevel(next) ?? Infinity) > level; next = siblings[++end]);
  return end;
}
/** What moves with a block: its kept group, else a heading's section, as it stands now, with the whole of a group it ends in. */
export function moving(on: Places, ref: Ref): Ref[] {
  const siblings = on.children(on.block(ref).parent), at = siblings.indexOf(ref);
  const groupAt = (one: Ref) => { const id = groupOf(on.block(one)), tops = id === undefined ? [] : topsOf(on, id); return tops.includes(one) ? tops : []; };
  const group = groupAt(ref), section = siblings.slice(at, sectionEnd(siblings.map(sibling => on.block(sibling)), at));
  return group.length > 0 ? group : [...new Set([...section, ...groupAt(section.at(-1) ?? ref)])];
}

/** Moves a block, or a heading's section, as one. */
export function move(on: Places, ref: Ref, {parent, before}: Place): void {
  if (on.block(ref).moves.some(({at, by}) => at > on.acting.seen && !same(by, on.acting.by))) throw movedSince(ref);
  if (parent !== null) on.block(parent);
  on.mayPutIn(parent);
  if (isPart(on.block(ref)) && on.block(ref).parent !== parent) throw new Refused('place', `The block ${ref} is part of ${String(on.block(ref).parent)} and cannot leave it.`);
  const taken = moving(on, ref).map(root => on.takeUp(root));
  if ([parent, before].some(place => place !== null && taken.flat().includes(place))) throw new Refused('place', `The block ${ref} cannot go inside or before itself.`);
  for (const whole of taken) {
    on.putDown(whole, {parent, before});
    on.note(whole[0] ?? '');
  }
}

export function remove(on: Places, ref: Ref): void {
  on.block(ref);
  const {by, seen} = on.acting, whole = on.whole(ref);
  on.unkept(whole);
  const changed = whole.find(one => changedSince(on.block(one), seen, by) || on.block(one).moves.some(move => move.at > seen && !same(move.by, by)));
  if (changed !== undefined) throw changedMeanwhile(changed);
  on.drop(ref, 'removed');
}

/** Takes away the line `ref`, whose words go to `into`. What it held stays where it stood. */
export function join(on: Places, ref: Ref, into: Ref): void {
  if (on.whole(ref).includes(into)) throw new Refused('place', `The block ${ref} cannot be joined to itself or to what it holds.`);
  on.unkept([ref], 'join it to another');
  for (const child of on.children(ref)) {
    on.putDown(on.takeUp(child), {parent: on.block(ref).parent, before: ref});
    on.note(child);
  }
  on.drop(ref, 'joined');
}

/** A column that is nothing but its blocks: no title, and not marked as an example. */
const isBare = (on: Places, column: Ref) => on.acting.words(column, '').trim() === '' && on.block(column).value['example'] !== true;

/**
 * Columns as every act leaves them. A bare column with no block goes, and with its title one that a person's act took the last
 * block from: `held` has what held a block before that act, and nothing for any other act. That one stays where it is an example or kept, and where one
 * column alone would be left that is not bare (#870). When one column is left it takes the columns' place: its blocks alone
 * if it is bare, else the whole of it, so no title or example mark is lost.
 */
export function closeColumns(on: Places, held: ReadonlySet<Ref | null>): void {
  // The last first, so columns inside a column are done before the ones around them.
  for (const columns of on.order.filter(ref => isColumns(on.block(ref))).reverse()) {
    const empty = on.children(columns).filter(column => on.children(column).length === 0);
    for (const column of empty) if (isBare(on, column)) on.drop(column, 'closed');
    const emptied = empty.filter(column => on.stands(column) && held.has(column) && on.block(column).value['example'] !== true && on.block(column).keep === null);
    const [alone, other] = on.children(columns).filter(column => !emptied.includes(column));
    if (alone === undefined || other !== undefined || isBare(on, alone)) for (const column of emptied) on.drop(column, 'closed');
    const [column, second] = on.children(columns);
    if (second !== undefined) continue;
    for (const ref of column === undefined ? [] : isBare(on, column) ? on.children(column) : [column]) {
      on.putDown(on.takeUp(ref), {parent: on.block(columns).parent, before: columns});
      on.note(ref);
    }
    on.drop(columns, 'closed');
  }
}

/** Whether anyone but `author` changed the block after `revision`, typing included. */
export function changedSince({changedBy, at, changedBefore}: Pick<Block, 'changedBy' | 'at' | 'changedBefore'>, revision: number, author: Author): boolean {
  return [{at, by: changedBy}, ...changedBefore === null ? [] : [changedBefore]].some(change => change.at > revision && !same(change.by, author));
}
type Whole = NonNullable<ChangedBlock['was']>;
/** One block an undo takes back: one the act made goes, any other becomes what it was. */
export type Entry = ChangedBlock & ({place: 'made'; was: null} | {place: 'moved' | 'removed' | null; was: Whole});
/** Whether a later act that still counts is the undone one's author's own, which undo passes over. */
export type Own = (later: OperationRow) => boolean;
/** What `act` can still take back: what it moved or changed and is still here, what it removed, and what it made and is still here. */
function takingBack(on: Places, act: OperationRow, later: readonly OperationRow[], own: Own): Entry[] {
  const {by} = on.acting, {author} = act;
  if (!same(by, author) && !(by.kind === 'person' && author.kind === 'exo'))
    throw new Refused('denied', `Only ${author.kind === 'exo' ? 'Exo' : 'the person who did that'} can undo it.`);
  const changed = act.changed.map((one): Entry => {
    const {place, was} = one;
    if (place === 'made') return {...one, place, was: null};
    if (was === null) throw new Refused('invalid', `What the block ${one.ref} was before that act is not known.`);
    return {...one, place, was};
  });
  const here = changed.filter(({ref, place}) => (place === 'removed') !== on.stands(ref));
  // An act that took back comments alone changed no block: what it took back is its host's.
  const isOfComments = changed.length === 0 && (act.undid !== undefined || act.undoes !== null);
  if (here.length === 0 && !isOfComments) throw new Refused('gone', 'Nothing that act changed can be taken back any more.');
  const others = new Set(later.filter(one => !own(one)).flatMap(one => one.changed.filter(({place}) => place === 'moved').map(({ref}) => ref)));
  const moved = here.find(({ref, place}) => place !== null && others.has(ref));
  if (moved !== undefined) throw movedSince(moved.ref);
  return here;
}

/** `act` without what it did to `refs`. */
const without = (act: OperationRow, refs: ReadonlySet<Ref>): OperationRow => ({...act, changed: act.changed.filter(({ref}) => !refs.has(ref))});
/**
 * The acts that still count: an act and the undo that took it back leave every place as it was. Of acts that an undo took
 * back for some blocks alone, what they did to the others counts. Asked from between two of those acts on, both the later
 * one and that undo count: a block may then be said to have moved that stands where it stood. A round is asked from its first.
 */
export function standing(later: readonly OperationRow[]): OperationRow[] {
  const gone = new Set<number>(), here = new Set(later.map(({revision}) => revision)), taken = new Map<number, Set<Ref>>();
  // The newest first, so an undo that was itself taken back does not count.
  for (const {revision, undoes, undid} of [...later].reverse()) {
    if (gone.has(revision)) continue;
    if (undoes !== null && here.has(undoes)) gone.add(revision).add(undoes);
    if (!undid?.acts.every(act => here.has(act))) continue;
    gone.add(revision);
    for (const act of undid.acts) taken.set(act, new Set([...taken.get(act) ?? [], ...undid.refs]));
  }
  return later.flatMap(act => {
    const refs = taken.get(act.revision), left = refs === undefined ? act : without(act, refs);
    return gone.has(act.revision) || (refs !== undefined && left.changed.length === 0) ? [] : [left];
  });
}

/** Exo's acts of `rounds` among `later`, every act from the first of them on: what of them still counts. With `cause`, those alone that name it. */
export const actsOf = (rounds: readonly number[], later: readonly OperationRow[], cause?: string): OperationRow[] =>
  standing(later).filter(act => act.author.kind === 'exo' && act.round !== null && rounds.includes(act.round) && (cause === undefined || act.cause === cause));
/**
 * The last thing `its` acts did to the block `ref`, when that is still their doing: null when someone removed it or put it
 * back since. `counting` is every act that counts, theirs too; `stands`, whether the block is on the surface.
 */
export function lastOf(ref: Ref, stands: boolean, its: readonly OperationRow[], counting: readonly OperationRow[]): {act: OperationRow; one: ChangedBlock} | null {
  const did = (act: OperationRow) => act.changed.find(one => one.ref === ref), act = its.filter(did).at(-1), one = act && did(act);
  if (act === undefined || one === undefined || stands !== (one.place !== 'removed')) return null;
  return counting.some(later => later.revision > act.revision && ['made', 'removed'].includes(did(later)?.place ?? '')) ? null : {act, one};
}

/**
 * Of what `acts` of Exo's did to the block `ref`, one entry an act, what is still Exo's: not a move, a value or a text that someone
 * else changed after the last of them that did. All of it when nothing else is left, or when one of them made, removed or turned the
 * block: that goes back whole or is refused.
 */
function stillTheirs(on: Places, ref: Ref, acts: readonly OperationRow[], counting: readonly OperationRow[]): (one: ChangedBlock) => ChangedBlock {
  const of = (some: readonly OperationRow[]) => some.flatMap(({revision, changed}) => changed.filter(one => one.ref === ref).map(one => ({...one, revision})));
  const did = of(acts), others = of(counting.filter(({revision}) => !acts.some(act => act.revision === revision)));
  const all = (one: ChangedBlock) => one, block = on.stands(ref) ? on.block(ref) : null;
  if (block === null || did.some(({place}) => place === 'made' || place === 'removed') || [...did, ...others].some(({turned}) => turned)) return all;
  const isLost = (has: (one: ChangedBlock) => boolean) => {
    const last = did.filter(has).at(-1)?.revision;
    return last !== undefined && others.some(one => one.revision > last && has(one));
  };
  // The fields of an input are one value: a number with its unit.
  const isField = (field: string) => ({fields}: ChangedBlock) => block.type === 'input' ? fields.length > 0 : fields.includes(field);
  const isMoved = ({place}: ChangedBlock) => place === 'moved';
  // Typing leaves no act, so a text is held against what the last act left in it.
  const isReworded = (slot: string) => block.slots.includes(slot) && on.acting.words(ref, slot) !== did.flatMap(({left}) => left?.[slot] ?? []).at(-1);
  const place = isLost(isMoved), slots = new Set(did.flatMap(one => one.slots).filter(isReworded)), fields = new Set(did.flatMap(one => one.fields).filter(field => isLost(isField(field))));
  const still = (one: ChangedBlock) => ({...one, place: place ? null : one.place, slots: one.slots.filter(slot => !slots.has(slot)), fields: one.fields.filter(field => !fields.has(field))});
  const isLeft = did.map(still).some(one => isMoved(one) || one.slots.length + one.fields.length > 0) || (['keep', 'priority'] as const).some(mark => did.some(one => one[mark]) && !isLost(one => one[mark]));
  return isLeft ? still : all;
}
/** What a round's undo takes back, one act after another, the newest first; `later` is what counts after each. */
export interface TakenRound {refs: Set<Ref>; steps: {act: OperationRow; later: OperationRow[]}[]}
/**
 * How to take back all that `rounds` did to `refs`, with `cause` only what they did for it, and to what goes or comes with them: what else they changed inside a
 * block they made, and what they removed with one. What someone else changed again on a block stays theirs. `later` is every operation from the first of those rounds on.
 */
export function takeRound(on: Places, {rounds, refs, cause}: {rounds: readonly number[]; refs: readonly Ref[]; cause?: string}, later: readonly OperationRow[], removed: (ref: Ref) => RemovedRow | null): TakenRound {
  const acts = actsOf(rounds, later, cause), counting = standing(later), all = new Set(refs), touched = new Set(acts.flatMap(({changed}) => changed.map(({ref}) => ref)));
  const made = new Set(acts.flatMap(({changed}) => changed.flatMap(({ref, place}) => place === 'made' ? [ref] : [])));
  for (const ref of refs) {
    if (lastOf(ref, on.stands(ref), acts, counting) === null) throw new Refused('gone', `Nothing is left to take back: Exo did nothing to the block ${ref} then, or someone removed it or put it back since.`);
    if (on.stands(ref)) {
      for (const held of made.has(ref) ? on.whole(ref) : []) if (touched.has(held)) all.add(held);
      continue;
    }
    const root = rootOf(ref, removed);
    if (!refs.includes(root)) throw new Refused('gone', `The block ${ref} was removed with ${root}, and comes back with it.`);
    for (const held of touched) if (!on.stands(held) && removed(held) !== null && rootOf(held, removed) === ref) all.add(held);
  }
  const still = new Map([...all].map(ref => [ref, stillTheirs(on, ref, acts, counting)]));
  return {refs: all, steps: [...acts].reverse().map(act => ({
    act: {...act, changed: act.changed.flatMap(one => still.get(one.ref)?.(one) ?? [])},
    later: counting.filter(({revision}) => revision > act.revision).map(one => acts.some(({revision}) => revision === one.revision) ? without(one, all) : one),
  })).filter(({act}) => act.changed.length > 0)};
}

/** The first act from `revision` on that moved or removed `ref`, and where the block stood until then. */
function leaving(ref: Ref, revision: number, later: readonly OperationRow[]): {revision: number; from: Place} | null {
  for (const act of later) {
    const from = act.revision >= revision ? act.changed.find(changed => changed.ref === ref && changed.place !== null)?.was : undefined;
    if (from) return {revision: act.revision, from};
  }
  return null;
}

/**
 * Where a block goes back to. `place` is where it stood just before the act of `revision`; where a block that
 * names it has left from then on, the place that block left is followed instead.
 */
function nearest(on: Places, {parent, before}: Place, revision: number, later: readonly OperationRow[]): Place {
  if (parent !== null && !on.stands(parent)) {
    const left = leaving(parent, revision, later);
    const around = left === null ? {parent: null, before: null} : nearest(on, left.from, left.revision, later);
    // A closed column: its other blocks took the columns' place.
    return before !== null && on.stands(before) && on.block(before).parent === around.parent ? {parent: around.parent, before} : around;
  }
  if (before === null) return {parent, before};
  const left = leaving(before, revision, later);
  if (on.stands(before) && on.block(before).parent === parent && (on.moved.has(before) || on.back.has(before) || left === null)) return {parent, before};
  return left === null ? {parent, before: null} : nearest(on, {parent, before: left.from.before}, left.revision, later);
}

/**
 * Takes the places of `act` back. `later` is every operation taken after it, oldest first. Answers all it takes back, for
 * what else changed in those blocks, and the later acts that still count. `on.allHeld` is the caller's, once those are as they were too.
 */
export function undo(on: Places, act: OperationRow, later: readonly OperationRow[], own: Own): {changed: Entry[]; counting: OperationRow[]} {
  on.unheld = new Set();
  const counting = standing(later), changed = takingBack(on, act, counting, own);
  const back = changed.flatMap(({ref, place, was, how}) => place === 'moved' || place === 'removed' ? [{ref, place, was, how}] : []);
  const taken = new Map<Ref, Ref[]>(), returning = new Set(back.map(({ref}) => ref)), going = new Map(changed.flatMap(({ref, place, how}) => place === 'made' ? [[ref, how]] : []));
  // The deepest first, so a block that goes back by itself, or goes, is not carried with the one above it.
  for (const ref of [...on.order].reverse()) {
    if (returning.has(ref)) taken.set(ref, on.takeUp(ref));
    const how = going.get(ref);
    if (how === undefined) continue;
    // Columns that came back in it and hold nothing are closed again, and go with it.
    const made = on.block(ref), held = on.whole(ref).slice(1).find(one => !(going.get(one) === 'closed' && isColumns(on.block(one))));
    const isColumn = made.parent !== null && isColumns(on.block(made.parent));
    // Someone may have put a block in these columns since, or given one a title: closeColumns decides what stays.
    if ((isColumns(made) && (how !== 'removed' || held !== undefined)) || (isColumn && (held !== undefined || made.at > act.revision))) continue;
    if (held !== undefined) throw new Refused('changed', `The block ${ref} holds ${held} now, which that act did not put there.`);
    const since = counting.flatMap(one => one.changed.filter(entry => entry.ref === ref).map(entry => ({...entry, own: own(one)})));
    // Undo is no way around Keep: one that is kept since is not removed by it.
    if (since.some(({keep}) => keep)) on.unkept([ref]);
    // Its words are the caller's to compare, whoever changed them.
    if (since.some(({own: isOwn, fields, keep, priority, turned}) => !isOwn && (fields.length > 0 || keep || priority || turned))) throw changedMeanwhile(ref);
    // What an undo had brought back goes the way it had gone.
    on.drop(ref, how ?? (isColumn ? 'closed' : 'undone'));
  }
  // A removal done again is one entry again: what stood in a block that went the same way went with it.
  // Going so, the deepest is first in `gone`, so from its end each block comes after the one it stood in.
  for (const [ref, went] of [...on.gone].reverse()) {
    const above = on.gone.get(went.block.parent ?? '');
    if (went.how === 'removed' && above?.how === 'removed') on.gone.set(ref, {...went, root: above.root});
  }
  settleBack(on, back, taken, {revision: act.revision + 1, later: counting});
  return {changed, counting};
}

/**
 * The block that the gone `ref` comes back with: the root its row names, while that is gone by the same act. A version may have brought that
 * one back without it: then the outermost of those around it that are still gone so, or itself.
 */
export function rootOf(ref: Ref, removed: (ref: Ref) => RemovedRow | null | undefined): Ref {
  const row = removed(ref);
  if (row == null) return ref;
  const isWith = (other: RemovedRow | null | undefined): other is RemovedRow => other?.how === row.how && other.root === row.root && other.operation === row.operation && same(other.by, row.by);
  if (isWith(removed(row.root))) return row.root;
  let top = row;
  for (let above = removed(row.was.parent ?? ''); isWith(above); above = removed(above.was.parent ?? '')) top = above;
  return top.ref;
}

/** What `act` brought back, by a version, by a put back or by an undo: each block goes again when that is undone. */
const cameBack = ({changed}: OperationRow): Ref[] => changed.flatMap(({ref, place, how}) => place === 'made' && how !== null ? [ref] : []);
/**
 * For a host that undoes `act` and reads the operations before it, the newest first: `isLast` takes each in turn and says when no more are
 * needed; `went` has for each block that `act` brought back the operation in which it had gone.
 */
export function goneBefore(act: OperationRow): {went: ReadonlyMap<Ref, OperationRow>; isLast: (earlier: OperationRow) => boolean} {
  const went = new Map<Ref, OperationRow>(), missing = new Map(cameBack(act).map(ref => [ref, act.revision]));
  return {went, isLast: earlier => {
    for (const [ref, before] of missing) {
      const one = earlier.changed.find(it => it.ref === ref);
      if (one?.place === 'made' && one.how === null) missing.delete(ref);
      if (one?.place !== 'removed' || earlier.revision >= before) continue;
      went.set(ref, earlier);
      // An undo that took it away again left it gone as it was before the act undone, unless that act had made it.
      if (earlier.undoes === null) missing.delete(ref); else missing.set(ref, earlier.undoes);
    }
    return missing.size === 0;
  }};
}
/**
 * The rows of what goes again, as those before they came back were: Removed is as it was then, with what someone wrote there, and the
 * comments of a joined line are at the other one. Refuses a line that would be joined to one whose own words are in it now: neither would stand.
 */
export function goneAgain(act: OperationRow, went: ReadonlyMap<Ref, OperationRow>, on: Places, removed: (ref: Ref) => RemovedRow | null): Map<Ref, Omit<RemovedRow, 'revision'>> {
  const rows = new Map<Ref, Omit<RemovedRow, 'revision'>>();
  const back = new Set(cameBack(act));
  for (const ref of back) {
    const from = went.get(ref), one = from?.changed.find(it => it.ref === ref);
    if (from === undefined || one?.was == null || one.how === null || !on.gone.has(ref)) continue;
    const {was, how} = one, {id: operation, author: by, time, cause} = from;
    const above = (at: Ref): Ref => {
      const it = from.changed.find(({ref: its}) => its === at), up = it?.was?.parent;
      return up != null && from.changed.some(({ref: its, place, how: way}) => its === up && place === 'removed' && way === 'removed') ? above(up) : at;
    };
    const into = how === 'joined' ? from.changed.find(({ref: its, slots}) => its !== ref && slots.length > 0)?.ref : undefined;
    rows.set(ref, {ref, how, was, author: was.author, by, time, cause, operation, root: how === 'removed' ? above(ref) : ref, ...into === undefined ? {} : {into}});
  }
  for (const ref of rows.keys()) {
    const passed = new Set<Ref>();
    for (let at: Ref | undefined = ref; at !== undefined && !on.stands(at); at = (rows.get(at) ?? removed(at))?.into) {
      if (passed.has(at)) throw new Refused('changed', `The line ${ref} was joined to another, whose words were joined to it since.`);
      passed.add(at);
    }
  }
  return rows;
}

/** Where a block that was as `was` before the act of `revision` goes back to. */
function landing(on: Places, was: Whole, revision: number, later: readonly OperationRow[]): Place {
  const near = nearest(on, was, revision, later), around = near.parent === null ? null : on.block(near.parent);
  // Its column is gone and the columns still stand: beside them.
  return around !== null && isColumns(around) && !holds(around, was) ? {parent: around.parent, before: around.ref} : near;
}
/** Where a block that `act` removed would stand if it were put back now. `later` is what counts after it, oldest first. */
export function placeBack({order, blocks}: Pick<Surface, 'order' | 'blocks'>, act: OperationRow, was: Whole, later: readonly OperationRow[]): Place {
  const {parent, before} = landing(new Places([...order], new Map(blocks), {by: act.author, seen: 0, revision: 0, words: () => ''}), was, act.revision, [act, ...later]);
  return {parent, before};
}

/** Puts back what an act removed, and returns what it moved, `taken` up already: each as near as it can to where it stood. */
function settleBack(on: Places, back: readonly (Pick<ChangedBlock, 'ref' | 'how'> & {place: 'moved' | 'removed'; was: Whole})[], taken: Map<Ref, Ref[]>, {revision, later}: {revision: number; later: readonly OperationRow[]}): void {
  for (const {ref, place, was, how} of back) {
    if (place !== 'removed') continue;
    const {type, value, slots, keep, priority, parent, added, author, changedBy, at, changedBefore, moves} = was;
    on.blocks.set(ref, {ref, type, value, slots, keep, priority, parent, ...added && {added}, author, changedBy, at, changedBefore, moves, typed: 0, other: 0});
    on.back.set(ref, how ?? 'removed');
    taken.set(ref, [ref]);
  }
  // A parent before what stood in it; there, from the last to the first, so the block each stood before is back already.
  for (const parent of new Set(back.map(({was}) => was.parent))) {
    for (const {ref, place, was} of back.filter(one => one.was.parent === parent).reverse()) {
      const to = landing(on, was, revision, later);
      on.mayPutIn(to.parent);
      on.putDown(taken.get(ref) ?? [], to);
      if (place === 'moved') on.note(ref);
    }
  }
}

/**
 * Puts back the removed block `root` with what went with it, and nothing else `act` did, the act that removed it. `later`
 * is every operation after it, oldest first. Answers what came back.
 */
export function putBack(on: Places, root: Ref, {act, later, removed}: {act: OperationRow | null; later: readonly OperationRow[]; removed: (ref: Ref) => RemovedRow | null}): {ref: Ref; was: Whole}[] {
  if (on.stands(root)) throw new Refused('invalid', `The block ${root} is on this surface already.`);
  const row = removed(root);
  if (row === null) throw new Refused('gone', `No block ${root} was removed from this surface.`);
  if (row.how !== 'removed') throw new Refused('gone', `The block ${root} was not removed: ${row.how === 'joined' ? 'its line was joined to another' : row.how === 'closed' ? 'it closed when it was no longer needed' : 'the act that made it was undone'}.`);
  const its = rootOf(root, removed);
  if (its !== root) throw new Refused('gone', `The block ${root} was removed with ${its}, and comes back with it.`);
  if (act === null) throw new Refused('gone', `The act that removed ${root} is not known.`);
  const back = act.changed.flatMap(one => one.place === 'removed' && one.was !== null && removed(one.ref)?.operation === act.id && rootOf(one.ref, removed) === root ? [{...one, place: one.place, was: one.was}] : []);
  // From the act itself on: what else left in it, such as the column the block stood in, stays away.
  settleBack(on, back, new Map(), {revision: act.revision, later: [act, ...standing(later)]});
  return back;
}
