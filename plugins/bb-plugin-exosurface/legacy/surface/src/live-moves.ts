// Where the blocks of a live surface stand, and how that changes: moving, removing, closing columns, and undo from the
// record each act leaves. The rules of live-document.ts for places; it calls them while it works an operation out.
import type {Block, ChangedBlock, OperationRow, RemovedRow} from './live-document.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author} from '../../../../roam-plugin-exosurface/editor/exo-on-surface.ts';

/** Under `parent` (null is the surface itself), just before its child `before`; null is the last place there. */
interface Place {parent: Ref | null; before: Ref | null}
/** Who acts, the revision they saw, the one this act makes, and the words now in a block's texts, which the host holds. */
interface Acting {by: Author; seen: number; revision: number; words: (ref: Ref, slot: string) => string}

export class Refused extends Error {
  readonly code: 'changed' | 'denied' | 'gone' | 'invalid' | 'kept' | 'moved' | 'place';
  constructor(code: Refused['code'], say: string) { super(`${say} Nothing was changed.`); this.code = code; }
}
const movedSince = (ref: Ref) => new Refused('moved', `The block ${ref} was moved by someone else since.`);
/** Who an author is, whatever they are called now: a person who changes their name is the same author. */
export const authorId = (author: Author): string => author.kind === 'person' ? author.person : author.session;
export const same = (a: Author, b: Author) => a.kind === b.kind && authorId(a) === authorId(b);

/** A part of another block, which it never leaves. */
const isPart = ({type}: Pick<Block, 'type'>) => type === 'item' || type === 'option';
const isColumns = ({type, value}: Block) => type === 'group' && value['as'] === 'columns';
/** Whether a block may stand under `parent`, null being the surface itself. */
export function holds(parent: Block | null, child: Block): boolean {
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
  constructor(order: Ref[], blocks: Map<Ref, Block>, acting: Acting) {
    this.order = order; this.blocks = blocks; this.acting = acting;
  }
  stands(ref: Ref): boolean { return this.order.includes(ref); }
  block(ref: Ref): Block {
    const block = this.blocks.get(ref);
    if (block === undefined) throw new Refused('gone', `The block ${ref} is not on this surface.`);
    return block;
  }
  unkept(refs: Ref[], may: string): void {
    const kept = refs.find(ref => this.block(ref).keep !== null);
    if (kept !== undefined) throw new Refused('kept', `The block ${kept} is kept: ${may}`);
  }
  /** Refuses Exo a place inside a kept block. What follows a kept heading is not in it. */
  mayPutIn(parent: Ref | null): void {
    if (this.acting.by.kind !== 'exo') return;
    for (let at = parent; at !== null; at = this.block(at).parent) this.unkept([at], 'only a person may put a block in it; you may comment on it.');
  }
  children(parent: Ref | null): Ref[] { return this.order.filter(ref => this.block(ref).parent === parent); }
  /** The block and everything beneath it, in reading order. */
  whole(ref: Ref): Ref[] {
    const at = this.order.indexOf(ref);
    return this.order.slice(at, endOf(this.order, this.blocks, at));
  }
  takeUp(ref: Ref): Ref[] {
    const whole = this.whole(ref);
    if (this.acting.by.kind === 'exo') this.unkept(whole, 'only a person may move or remove it; you may comment on it.');
    this.order.splice(this.order.indexOf(ref), whole.length);
    return whole;
  }
  /** Puts down what `takeUp` answered, or a block that is new here. */
  putDown(whole: Ref[], {parent, before}: Place): void {
    const [ref = ''] = whole, block = this.block(ref);
    if (before !== null && (!this.stands(before) || this.block(before).parent !== parent)) throw new Refused('place', `The block ${before} is not in that place, so nothing can go before it there.`);
    if (!holds(parent === null ? null : this.block(parent), block)) throw new Refused('place', `The block ${ref} cannot stand there.`);
    const at = before !== null ? this.order.indexOf(before) : parent !== null ? endOf(this.order, this.blocks, this.order.indexOf(parent)) : this.order.length;
    this.order.splice(at, 0, ...whole);
    if (block.parent !== parent) this.blocks.set(ref, {...block, parent});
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
/** What moves with a block: a heading takes its section, as it stands now. */
function moving(on: Places, ref: Ref): Ref[] {
  const siblings = on.children(on.block(ref).parent), at = siblings.indexOf(ref);
  return siblings.slice(at, sectionEnd(siblings.map(sibling => on.block(sibling)), at));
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
  if (on.acting.by.kind === 'person') on.unkept(on.whole(ref), 'stop keeping it before you remove it.');
  on.drop(ref, 'removed');
}

/** A column that is nothing but its blocks: no title, and not marked as an example. */
const isBare = (on: Places, column: Ref) => on.acting.words(column, '').trim() === '' && on.block(column).value['example'] !== true;

/**
 * Columns as every act leaves them. A bare column with no block goes. When one column is left it takes the columns'
 * place: its blocks alone if it is bare, else the whole of it, so no title or example mark is ever lost.
 */
export function closeColumns(on: Places): void {
  // The last first, so columns inside a column are done before the ones around them.
  for (const columns of on.order.filter(ref => isColumns(on.block(ref))).reverse()) {
    for (const column of on.children(columns)) if (on.children(column).length === 0 && isBare(on, column)) on.drop(column, 'closed');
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
function changedSince({changedBy, at, changedBefore}: Block, revision: number, author: Author): boolean {
  return [{at, by: changedBy}, ...changedBefore === null ? [] : [changedBefore]].some(change => change.at > revision && !same(change.by, author));
}
type Entry = Pick<ChangedBlock, 'ref' | 'how'> & ({place: 'made'; was: null} | {place: 'moved' | 'removed'; was: NonNullable<ChangedBlock['was']>});
/** What `act` can still take back: what it moved and is still here, what it removed, and what it made and is still here. */
function takingBack(on: Places, act: OperationRow, later: readonly OperationRow[]): Entry[] {
  const {by} = on.acting, {author} = act;
  if (!same(by, author) && !(by.kind === 'person' && author.kind === 'exo' && act.changed.some(({place}) => place === 'moved')))
    throw new Refused('denied', `Only ${author.kind === 'exo' ? 'Exo' : 'the person who did that'} can undo it.`);
  const changed = act.changed.map(({ref, place, was, how, slots, fields, keep, priority}): Entry => {
    if (place === 'made') return {ref, place, was: null, how};
    // Of a block that stays, only its place goes back so far; one that was removed comes back whole.
    if (place === null || was === null || (place === 'moved' && (slots.length > 0 || fields.length > 0 || keep || priority)))
      throw new Refused('invalid', `That act also changed what is in the block ${ref}, which cannot be undone yet.`);
    return {ref, place, was, how};
  });
  const here = changed.filter(({ref, place}) => (place === 'removed') !== on.stands(ref));
  if (here.length === 0) throw new Refused('gone', 'Nothing that act changed can be taken back any more.');
  const others = new Set(later.filter(one => !same(one.author, author)).flatMap(one => one.changed.filter(({place}) => place === 'moved').map(({ref}) => ref)));
  const moved = here.find(({ref}) => others.has(ref));
  if (moved !== undefined) throw movedSince(moved.ref);
  return here;
}

/** The acts that still count: an act and the undo that took it back leave every place as it was. */
export function standing(later: readonly OperationRow[]): OperationRow[] {
  const gone = new Set<number>(), here = new Set(later.map(({revision}) => revision));
  // The newest first, so an undo that was itself taken back does not count.
  for (const {revision, undoes} of [...later].reverse()) if (undoes !== null && here.has(undoes) && !gone.has(revision)) gone.add(revision).add(undoes);
  return later.filter(({revision}) => !gone.has(revision));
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
  if (on.stands(before) && on.block(before).parent === parent && (on.moved.has(before) || left === null)) return {parent, before};
  return left === null ? {parent, before: null} : nearest(on, {parent, before: left.from.before}, left.revision, later);
}

/** Takes `act` back. `later` is every operation taken after it, oldest first. */
export function undo(on: Places, act: OperationRow, later: readonly OperationRow[]): void {
  const counting = standing(later), changed = takingBack(on, act, counting), back = changed.filter(one => one.place !== 'made');
  const taken = new Map<Ref, Ref[]>(), returning = new Set(back.map(({ref}) => ref));
  // The deepest first, so a block that goes back by itself is not carried with the one above it.
  for (const ref of [...on.order].reverse()) if (returning.has(ref)) taken.set(ref, on.takeUp(ref));
  for (const {ref, how} of changed.filter(({place}) => place === 'made').reverse()) {
    const made = on.block(ref), [, held] = on.whole(ref);
    const isColumn = made.parent !== null && isColumns(on.block(made.parent));
    // Someone may have put a block in these columns since, or given one a title: closeColumns decides what stays.
    if (isColumns(made) || (isColumn && (held !== undefined || made.at > act.revision))) continue;
    if (held !== undefined) throw new Refused('changed', `The block ${ref} holds ${held} now, which that act did not put there.`);
    if (changedSince(made, act.revision, act.author)) throw new Refused('changed', `The block ${ref} was changed by someone else since.`);
    // What an undo had brought back goes the way it had gone.
    on.drop(ref, isColumn ? 'closed' : how ?? 'undone');
  }
  for (const {ref, place, was, how} of back) {
    if (place !== 'removed') continue;
    const {type, value, slots, keep, priority, parent, author, changedBy, at, changedBefore, moves} = was;
    on.blocks.set(ref, {ref, type, value, slots, keep, priority, parent, author, changedBy, at, changedBefore, moves, typed: 0, other: 0});
    on.back.set(ref, how ?? 'removed');
    taken.set(ref, [ref]);
  }
  // A parent before what stood in it; there, from the last to the first, so the block each stood before is back already.
  for (const parent of new Set(back.map(({was}) => was.parent))) {
    for (const {ref, place, was} of back.filter(one => one.was.parent === parent).reverse()) {
      const near = nearest(on, was, act.revision + 1, counting), around = near.parent === null ? null : on.block(near.parent);
      // Its column is gone and the columns still stand: beside them.
      const beside = around !== null && isColumns(around) && !holds(around, on.block(ref));
      on.putDown(taken.get(ref) ?? [], beside ? {parent: around.parent, before: around.ref} : near);
      if (place === 'moved') on.note(ref);
    }
  }
}
