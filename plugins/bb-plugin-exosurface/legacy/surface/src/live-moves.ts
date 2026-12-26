// Where the blocks of a live surface stand, and how that changes: moving, and undo from the record each act leaves.
// Pure rules for live-document.ts: a surface and one act's edits in; the surface after it and what changed, or a refusal.
// The surface given is never changed.
import type {Author, Block, Ref} from './live-document.ts';

/** Under `parent` (null is the surface itself), just before its child `next`; null is the last place there. */
interface Place {parent: Ref | null; next: Ref | null}
/** A block as these rules see it. */
export interface Standing extends Pick<Block, 'ref' | 'type' | 'value' | 'keep'> {
  parent: Ref | null;
  /** The working revision of its last change, typing included. */
  at: number;
  /** Its newest move, then the newest by any other author: enough to know whether anyone else moved it since what an author saw. */
  moves: {at: number; by: Author}[];
}
export interface Arrangement {
  /** Reading order: a block, then everything beneath it, then its next sibling. */
  order: Ref[];
  blocks: Record<Ref, Standing>;
  removed: Record<Ref, Standing>;
}
/** A block whose own place an act changed, and its state before. What stands beneath a moved block keeps its place there. */
type Changed =
  | {ref: Ref; place: 'moved'; before: Omit<Standing, 'ref'> & Place}
  | {ref: Ref; place: 'removed'; before: Omit<Standing, 'ref'> & Place}
  | {ref: Ref; place: 'made'; before: null};
/** One act as it is saved. `changed` is in the reading order from before the act, then the blocks it made. */
export interface Act {
  author: Author;
  revision: number;
  /** The revision of the act this one took back, or null. */
  undoes: number | null;
  changed: Changed[];
}
export type PlaceEdit =
  | {do: 'move'; ref: Ref; parent: Ref | null; before: Ref | null}
  | {do: 'insert'; block: Pick<Standing, 'ref' | 'type' | 'value'>; parent: Ref | null; before: Ref | null}
  /** Removes the block and everything beneath it. */
  | {do: 'remove'; ref: Ref}
  /** The only edit of its act. `later`: every act taken after `act`, oldest first. */
  | {do: 'undo'; act: Act; later: readonly Act[]};
/** Who acts, the revision they saw, the one this act makes, and the words now in a block's texts, which the host holds. */
interface Acting {by: Author; seen: number; revision: number; words: (ref: Ref, slot: string) => string}
export type Rearranged =
  /** `closed`: the columns and stacks that went because they closed, not because someone removed them; also any this act made. */
  | {ok: true; at: Arrangement; changed: Changed[]; closed: Ref[]}
  | {ok: false; code: Refused['code']; say: string};

class Refused extends Error {
  readonly code: 'changed' | 'denied' | 'gone' | 'invalid' | 'kept' | 'moved' | 'place';
  constructor(code: Refused['code'], say: string) { super(`${say} Nothing was changed.`); this.code = code; }
}
const movedSince = (ref: Ref) => new Refused('moved', `The block ${ref} was moved by someone else since.`);
const same = (a: Author, b: Author) => a.kind === b.kind && a.id === b.id;

/** A part of another block, which it never leaves. */
const isPart = ({type}: Standing) => type === 'item' || type === 'option';
const isColumns = ({type, value}: Standing) => type === 'group' && value['as'] === 'columns';
/** Whether a block may stand under `parent`, null being the surface itself. */
function holds(parent: Standing | null, child: Standing): boolean {
  if (parent?.type === 'items') return child.type === 'item';
  if (parent?.type === 'input') return parent.value['holds'] === 'choice' && child.type === 'option';
  const as = child.type === 'group' ? child.value['as'] : null, within = parent?.value['as'];
  if (parent?.type === 'group' && within === 'columns') return as === 'stack';
  if (parent?.type === 'group' && within === 'tabs') return as === 'tab';
  if (isPart(child) || as === 'tab') return false;
  return parent === null || parent.type === 'option' || (parent.type === 'group' && within !== 'divider') || (parent.type === 'text' && within === 'bullet');
}

/** The surface while an act changes it. A block taken up is in `blocks` but not in `order` until it is put down. */
class Working {
  readonly at: Arrangement;
  readonly acting: Acting;
  /** The blocks whose own place changed. */
  readonly moved = new Set<Ref>();
  readonly closed: Ref[] = [];
  constructor(at: Arrangement, acting: Acting) {
    this.at = JSON.parse(JSON.stringify(at)) as Arrangement;
    this.acting = acting;
  }
  stands(ref: Ref): boolean { return this.at.order.includes(ref); }
  block(ref: Ref): Standing {
    const block = Object.hasOwn(this.at.blocks, ref) ? this.at.blocks[ref] : undefined;
    if (block === undefined) throw new Refused('gone', `The block ${ref} is not on this surface.`);
    return block;
  }
  unkept(refs: Ref[], may: string): void {
    const kept = refs.find(ref => this.block(ref).keep !== null);
    if (kept !== undefined) throw new Refused('kept', `The block ${kept} is kept: ${may}`);
  }
  children(parent: Ref | null): Ref[] { return this.at.order.filter(ref => this.block(ref).parent === parent); }
  next(ref: Ref): Ref | null {
    const siblings = this.children(this.block(ref).parent);
    return siblings[siblings.indexOf(ref) + 1] ?? null;
  }
  /** The block and everything beneath it, in reading order. */
  whole(ref: Ref): Ref[] {
    const within = new Set<Ref | null>([ref]), start = this.at.order.indexOf(ref) + 1;
    for (const below of this.at.order.slice(start)) {
      if (!within.has(this.block(below).parent)) break;
      within.add(below);
    }
    return this.at.order.slice(start - 1, start - 1 + within.size);
  }
  takeUp(ref: Ref): Ref[] {
    const whole = this.whole(ref);
    if (this.acting.by.kind === 'exo') this.unkept(whole, 'only a person may move or remove it; you may comment on it.');
    this.at.order.splice(this.at.order.indexOf(ref), whole.length);
    return whole;
  }
  /** Puts down what `takeUp` answered, or a block that is new here. */
  putDown(whole: Ref[], {parent, next}: Place): void {
    const [ref = ''] = whole, block = this.block(ref);
    if (next !== null && !this.children(parent).includes(next)) throw new Refused('place', `The block ${next} is not in that place, so nothing can go before it there.`);
    if (!holds(parent === null ? null : this.block(parent), block)) throw new Refused('place', `The block ${ref} cannot stand there.`);
    const last = parent === null ? undefined : this.whole(parent).at(-1);
    const index = next !== null ? this.at.order.indexOf(next) : last !== undefined ? this.at.order.indexOf(last) + 1 : this.at.order.length;
    this.at.order.splice(index, 0, ...whole);
    block.parent = parent;
  }
  /** Notes that the one acting moved the block. */
  note(ref: Ref): void {
    const {by, revision} = this.acting, block = this.block(ref);
    block.moves = [{at: revision, by: {...by}}, ...block.moves.filter(move => !same(move.by, by)).slice(0, 1)];
    this.moved.add(ref);
  }
  close(ref: Ref): void {
    this.closed.push(...this.whole(ref));
    this.remove(ref);
  }
  remove(ref: Ref): void {
    for (const gone of this.takeUp(ref)) {
      this.at.removed[gone] = this.block(gone);
      Reflect.deleteProperty(this.at.blocks, gone);
    }
  }
}

/** The level of a heading, or null for any other block. */
function headingLevel({type, value}: Standing): number | null {
  return type === 'text' && value['as'] === 'heading' ? Number(value['level']) : null;
}
/** What moves with a block: a heading takes its section, as it stands now. */
function moving(on: Working, ref: Ref): Ref[] {
  const block = on.block(ref), level = headingLevel(block);
  if (level === null) return [ref];
  const siblings = on.children(block.parent), rest = siblings.slice(siblings.indexOf(ref) + 1);
  const end = rest.findIndex(sibling => (headingLevel(on.block(sibling)) ?? Infinity) <= level);
  return [ref, ...end < 0 ? rest : rest.slice(0, end)];
}

function move(on: Working, edit: Extract<PlaceEdit, {do: 'move'}>): void {
  const {ref, parent, before} = edit;
  if (on.block(ref).moves.some(({at, by}) => at > on.acting.seen && !same(by, on.acting.by))) throw movedSince(ref);
  if (parent !== null) on.block(parent);
  if (isPart(on.block(ref)) && on.block(ref).parent !== parent) throw new Refused('place', `The block ${ref} is part of ${String(on.block(ref).parent)} and cannot leave it.`);
  const taken = moving(on, ref).map(root => on.takeUp(root));
  if ([parent, before].some(place => place !== null && taken.flat().includes(place))) throw new Refused('place', `The block ${ref} cannot go inside or before itself.`);
  for (const whole of taken) {
    on.putDown(whole, {parent, next: before});
    on.note(whole[0] ?? '');
  }
}

function insert(on: Working, {block: {ref, type, value}, parent, before}: Extract<PlaceEdit, {do: 'insert'}>): void {
  if (Object.hasOwn(on.at.blocks, ref) || Object.hasOwn(on.at.removed, ref)) throw new Refused('invalid', `The ref ${ref} was used already on this surface; a new block needs a new one.`);
  if (parent !== null) on.block(parent);
  on.at.blocks[ref] = {ref, type, value, keep: null, parent, at: on.acting.revision, moves: []};
  on.putDown([ref], {parent, next: before});
}

/** A column that is nothing but its blocks: no title, and not marked as an example. */
const isBare = (on: Working, column: Ref) => on.acting.words(column, '').trim() === '' && on.block(column).value['example'] !== true;

/**
 * Columns as every act leaves them. A bare column with no block goes. When one column is left it takes the columns'
 * place: its blocks alone if it is bare, else the whole of it, so no title or example mark is ever lost.
 */
function closeColumns(on: Working): void {
  // The last first, so columns inside a column are done before the ones around them.
  for (const columns of on.at.order.filter(ref => isColumns(on.block(ref))).reverse()) {
    for (const column of on.children(columns)) if (on.children(column).length === 0 && isBare(on, column)) on.close(column);
    const [column, second] = on.children(columns);
    if (second !== undefined) continue;
    for (const ref of column === undefined ? [] : isBare(on, column) ? on.children(column) : [column]) {
      on.putDown(on.takeUp(ref), {parent: on.block(columns).parent, next: columns});
      on.note(ref);
    }
    on.close(columns);
  }
}

/** What `act` can still take back: what it moved and is still here, what it removed, and what it made and is still here. */
function takingBack(on: Working, act: Act, later: readonly Act[]) {
  const {by} = on.acting, {author, changed} = act;
  if (!same(by, author) && !(by.kind === 'person' && author.kind === 'exo' && changed.some(({place}) => place === 'moved')))
    throw new Refused('denied', `Only ${author.kind === 'exo' ? 'Exo' : 'the person who did that'} can undo it.`);
  const here = changed.filter(({ref, place}) => (place === 'removed') !== on.stands(ref));
  if (here.length === 0) throw new Refused('gone', 'Nothing that act changed can be taken back any more.');
  const others = later.filter(one => !same(one.author, author)).flatMap(one => one.changed.filter(({place}) => place === 'moved'));
  const moved = here.find(({ref}) => others.some(one => one.ref === ref));
  if (moved !== undefined) throw movedSince(moved.ref);
  return here;
}

/** The acts that still count: an act and the undo that took it back leave every place as it was. */
function standing(later: readonly Act[]): Act[] {
  const gone = new Set<number>(), here = new Set(later.map(({revision}) => revision));
  // The newest first, so an undo that was itself taken back does not count.
  for (const {revision, undoes} of [...later].reverse()) if (undoes !== null && here.has(undoes) && !gone.has(revision)) gone.add(revision).add(undoes);
  return later.filter(({revision}) => !gone.has(revision));
}

/** The first act from `revision` on that changed `ref`, and where the block stood until then. */
function leaving(ref: Ref, revision: number, later: readonly Act[]): {revision: number; from: Place} | null {
  for (const act of later) {
    const from = act.revision >= revision ? act.changed.find(changed => changed.ref === ref)?.before : undefined;
    if (from) return {revision: act.revision, from};
  }
  return null;
}

/**
 * Where a block goes back to. `place` is where it stood just before the act of `revision`; where a block that
 * names it has left from then on, the place that block left is followed instead.
 */
function nearest(on: Working, place: Place, revision: number, later: readonly Act[]): Place {
  const {parent, next} = place;
  if (parent !== null && !on.stands(parent)) {
    const left = leaving(parent, revision, later);
    const around = left === null ? {parent: null, next: null} : nearest(on, left.from, left.revision, later);
    // A closed column: its other blocks took the columns' place.
    return next !== null && on.stands(next) && on.block(next).parent === around.parent ? {parent: around.parent, next} : around;
  }
  if (next === null) return place;
  const left = leaving(next, revision, later);
  if (on.stands(next) && on.block(next).parent === parent && (on.moved.has(next) || left === null)) return place;
  return left === null ? {parent, next: null} : nearest(on, {parent, next: left.from.next}, left.revision, later);
}

function undo(on: Working, {act, later}: Extract<PlaceEdit, {do: 'undo'}>): void {
  const counting = standing(later), changed = takingBack(on, act, counting), back = changed.filter(one => one.place !== 'made');
  const taken = new Map<Ref, Ref[]>(), returning = new Set(back.map(({ref}) => ref));
  // The deepest first, so a block that goes back by itself is not carried with the one above it.
  for (const ref of [...on.at.order].reverse()) if (returning.has(ref)) taken.set(ref, on.takeUp(ref));
  for (const {ref} of changed.filter(({place}) => place === 'made').reverse()) {
    const made = on.block(ref), [, held] = on.whole(ref);
    // Someone may have put a block in these columns since, or given one a title: closeColumns decides what stays.
    const isColumn = made.parent !== null && isColumns(on.block(made.parent));
    if (isColumns(made) || (isColumn && (held !== undefined || made.at > act.revision))) continue;
    if (held !== undefined) throw new Refused('changed', `The block ${ref} holds ${held} now, which that act did not put there.`);
    if (isColumn) on.close(ref);
    else on.remove(ref);
  }
  for (const {ref, place, before} of back) {
    if (place !== 'removed') continue;
    const {type, value, keep, parent, at, moves} = before;
    on.at.blocks[ref] = {ref, type, value, keep, parent, at, moves};
    Reflect.deleteProperty(on.at.removed, ref);
    taken.set(ref, [ref]);
  }
  // A parent before what stood in it; there, from the last to the first, so the block each stood before is back already.
  for (const parent of new Set(back.map(({before}) => before.parent))) {
    for (const {ref, place, before} of back.filter(one => one.before.parent === parent).reverse()) {
      const near = nearest(on, before, act.revision + 1, counting), around = near.parent === null ? null : on.block(near.parent);
      // Its column is gone and the columns still stand: beside them.
      const beside = around !== null && isColumns(around) && !holds(around, on.block(ref));
      on.putDown(taken.get(ref) ?? [], beside ? {parent: around.parent, next: around.ref} : near);
      if (place === 'moved') on.note(ref);
    }
  }
}

/** What the act changed, in the reading order from before it. */
function changes(was: Working, on: Working): Changed[] {
  const before = new Set(was.at.order), after = new Set(on.at.order);
  const changed = was.at.order.filter(ref => on.moved.has(ref) || !after.has(ref)).map((ref): Changed => {
    const {type, value, keep, parent, at, moves} = was.block(ref);
    return {ref, place: after.has(ref) ? 'moved' : 'removed', before: {type, value, keep, parent, at, moves, next: was.next(ref)}};
  });
  return [...changed, ...on.at.order.filter(ref => !before.has(ref)).map((ref): Changed => ({ref, place: 'made', before: null}))];
}

/** Takes the edits as one act: all of them, or none. */
export function rearrange(at: Arrangement, acting: Acting, edits: readonly PlaceEdit[]): Rearranged {
  const on = new Working(at, acting);
  try {
    if (edits.length > 1 && edits.some(edit => edit.do === 'undo')) throw new Refused('invalid', 'An undo is an act of its own.');
    for (const edit of edits) {
      if (edit.do === 'move') move(on, edit);
      else if (edit.do === 'undo') undo(on, edit);
      else if (edit.do === 'insert') insert(on, edit);
      else {
        on.block(edit.ref);
        if (acting.by.kind === 'person') on.unkept(on.whole(edit.ref), 'stop keeping it before you remove it.');
        on.remove(edit.ref);
      }
    }
    closeColumns(on);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return {ok: false, code: error.code, say: error.message};
  }
  return {ok: true, at: on.at, changed: changes(new Working(at, acting), on), closed: on.closed};
}
