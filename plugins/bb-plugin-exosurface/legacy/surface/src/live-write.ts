// A surface, or some of its sections, written back as a whole: which edits of the live document make what was read into what
// is written. It compares three states: the surface as it was read, as it is now, and as it is written. What is written as it
// was read is left alone, whatever became of it since. It rules on nothing that Keep protects or that someone changed: such an
// edit goes to the document, which refuses it, and with it the whole operation. It says no itself only to what cannot be read
// as a surface.
import {z} from 'zod/v4';
import {isSame, type ChangedState} from './live-before.ts';
import {slotsOf} from './live-blocks.ts';
import {headingLevel, Refused, same, sectionEnd} from './live-moves.ts';
import type {Block, Edit, OperationRow, Shown} from './live-document.ts';
import type {BlockBody, Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author} from '../../../../roam-plugin-exosurface/editor/exo-on-surface.ts';

type State = Omit<NonNullable<ChangedState['now']>, 'priority' | 'keep'>;
/** A block as it is written. Without a `parent` it stands where its section does. `priority` is the one it was read with, none for a new one. */
export interface WrittenBlock extends Omit<State, 'parent'> {ref: Ref; parent?: Ref | null | undefined; priority?: Block['priority'] | undefined}
/** A section by its heading's ref, null for what stands before the first heading: all its blocks in reading order. One it had that is not among them is to go. */
export interface WrittenSection {ref: Ref | null; blocks: readonly WrittenBlock[]}
/**
 * A surface now, and what became of it after revision `since`, when it was read: `later` has every operation after it, the
 * oldest first, and `changed` each block that is not as it was, by its words, its value or its place.
 */
export interface SinceRead {since: number; revision: number; blocks: readonly Shown[]; later: readonly OperationRow[]; changed: readonly ChangedState[]}
/**
 * A text someone was typing in while it was read, by the sum of its words then: those in the middle of a run of typing are saved
 * nowhere (live-before.ts), so of what is written only this says whether it is as it was read.
 */
export interface MidTyping {ref: Ref; slot: string; sum: string}
/** One part of a section as a read gave it. `cut`: only a piece of that block is in it. */
interface PartGiven {revision: number; section: {ref: Ref | null; blocks: readonly {ref: Ref; cut?: unknown}[]}}
/** A part as it is written back: of which read it says it is, and its mark. */
export interface PartBack {revision: number; section: Ref | null; mark: string}
/**
 * What a part says of itself, for when it is written back: the revision, the section, the first block it gave, how many and
 * the sum of their refs in order, whether one of them was cut, and what was being typed in.
 */
const MARK = z.tuple([z.int().min(0), z.string().nullable(), z.string().nullable(), z.int().min(0), z.string(), z.boolean(), z.array(z.tuple([z.string(), z.string(), z.string()]))]);
const sumOfRefs = (refs: readonly Ref[]) => sumOf(refs.join('\n'));
/** That as one string, given out with the part and handed back with it. The part's blocks are in reading order; `typing` is of the whole surface. */
export function partMark({revision, section: {ref: section, blocks}}: PartGiven, typing: readonly MidTyping[]): string {
  const refs = blocks.map(({ref}) => ref), its = new Set(refs);
  const mark: z.infer<typeof MARK> = [revision, section, refs[0] ?? null, refs.length, sumOfRefs(refs), blocks.some(({cut}) => cut !== undefined), typing.flatMap(({ref, slot, sum}) => its.has(ref) ? [[ref, slot, sum]] : [])];
  return JSON.stringify(mark);
}
/** What `part` says of itself. Throws for one that does not say it as `partMark` does, or says it of another read. */
function partRead(part: PartBack): {first: Ref | null; count: number; sum: string; isCut: boolean; typing: MidTyping[]} {
  let mark: unknown = null;
  try { mark = JSON.parse(part.mark); } catch { /* Refused below. */ }
  const read = MARK.safeParse(mark);
  if (!read.success) throw new Unclear(`The \`asRead\` given for ${sectionSaid(part.section)} is none that a read gave: give each answer back as it came.`);
  const [revision, section, first, count, sum, isCut, typing] = read.data;
  if (revision !== part.revision || section !== part.section) throw new Unclear(`The \`asRead\` given for ${sectionSaid(part.section)} is of another read. Give each answer back as it came, or read it again.`);
  return {first, count, sum, isCut, typing: typing.map(([ref, slot, its]) => ({ref, slot, sum: its}))};
}
const sectionSaid = (ref: Ref | null) => ref === null ? 'what stands before the first heading' : `the section ${ref}`;
/** A short sum of a text's words (cyrb53): the same words have the same one. */
export function sumOf(words: string): string {
  let [one, two] = [0xdeadbeef, 0x41c6ce57];
  for (let n = 0; n < words.length; n++) {
    one = Math.imul(one ^ words.charCodeAt(n), 2_654_435_761);
    two = Math.imul(two ^ words.charCodeAt(n), 1_597_334_677);
  }
  one = Math.imul(one ^ (one >>> 16), 2_246_822_507) ^ Math.imul(two ^ (two >>> 13), 3_266_489_909);
  two = Math.imul(two ^ (two >>> 16), 2_246_822_507) ^ Math.imul(one ^ (one >>> 13), 3_266_489_909);
  return (4_294_967_296 * (2_097_151 & two) + (one >>> 0)).toString(36);
}
/** `edits` are for one operation whose `seen` is `since`, on the surface at `revision`; none when nothing is different. */
export type Written = {ok: true; edits: Edit[]} | {ok: false; reason: string};

class Unclear extends Error {}

/** Blocks under blocks, each list in reading order; null is the surface itself. */
export class Tree {
  readonly #under = new Map<Ref | null, Ref[]>();
  readonly #parent = new Map<Ref, Ref | null>();
  static of(blocks: readonly {ref: Ref; parent: Ref | null}[]): Tree {
    const tree = new Tree();
    for (const {ref, parent} of blocks) tree.put([ref], parent, null);
    return tree;
  }
  copy(): Tree {
    const tree = new Tree();
    for (const [parent, refs] of this.#under) tree.set(parent, refs);
    return tree;
  }
  has(ref: Ref): boolean { return this.#parent.has(ref); }
  /** Undefined for a block that is not there. */
  parent(ref: Ref): Ref | null | undefined { return this.#parent.get(ref); }
  under(parent: Ref | null): readonly Ref[] { return this.#under.get(parent) ?? []; }
  set(parent: Ref | null, refs: readonly Ref[]): void {
    this.#under.set(parent, [...refs]);
    for (const ref of refs) this.#parent.set(ref, parent);
  }
  put(refs: readonly Ref[], parent: Ref | null, before: Ref | null): void {
    const its = this.#under.get(parent) ?? [], at = before === null ? -1 : its.indexOf(before);
    its.splice(at < 0 ? its.length : at, 0, ...refs);
    this.#under.set(parent, its);
    for (const ref of refs) this.#parent.set(ref, parent);
  }
  /** Takes `refs` off; what stands under them stays under them. */
  take(refs: ReadonlySet<Ref>): void {
    for (const parent of new Set([...refs].map(ref => this.#parent.get(ref)))) if (parent !== undefined) this.#under.set(parent, this.under(parent).filter(ref => !refs.has(ref)));
    for (const ref of refs) this.#parent.delete(ref);
  }
  whole(ref: Ref): Ref[] { return [ref, ...this.under(ref).flatMap(child => this.whole(child))]; }
  /** Whether every block is reached from the surface, once. */
  isWhole(): boolean {
    const seen = new Set<Ref>(), next = [...this.under(null)];
    for (let ref = next.pop(); ref !== undefined; ref = next.pop()) {
      if (seen.has(ref)) return false;
      seen.add(ref);
      next.push(...this.under(ref));
    }
    return seen.size === this.#parent.size;
  }
  /** Whether `ref` stands in one of `refs`, however deep. */
  isIn(refs: ReadonlySet<Ref>, ref: Ref): boolean {
    for (let above = this.#parent.get(ref); above !== undefined && above !== null; above = this.#parent.get(above)) if (refs.has(above)) return true;
    return false;
  }
}

/** The places at the read: each later operation taken off again, the newest first. */
function placesRead({blocks, later}: SinceRead): Tree {
  const tree = Tree.of(blocks);
  for (const {changed} of [...later].reverse()) {
    const went = changed.filter(({place}) => place !== null);
    tree.take(new Set(went.map(({ref}) => ref)));
    // They are in the order they stood in, so from the last on the block each stood before is back already.
    for (const {ref, was} of went.reverse()) if (was !== null) tree.put([ref], was.parent, was.before);
  }
  return tree;
}

/** All that is compared: `read`, `now` and `written` by ref, and the three trees. `gone`: what was read in the sections and is not written. */
interface Compared {
  read: ReadonlyMap<Ref, State>; now: ReadonlyMap<Ref, Shown>; written: ReadonlyMap<Ref, State>;
  readTree: Tree; nowTree: Tree; writtenTree: Tree;
  gone: ReadonlySet<Ref>; since: number;
  /** For each block that moves with its kept group, all that move with it. None for Exo, which moves nothing kept. */
  groups: ReadonlyMap<Ref, readonly Ref[]>;
}

function compared(on: SinceRead, sections: readonly WrittenSection[], parts: readonly PartBack[]): Compared {
  const readTree = placesRead(on), now = new Map(on.blocks.map(block => [block.ref, block])), before = new Map(on.changed.map(state => [state.ref, state.before]));
  const read = new Map<Ref, State>();
  for (const ref of readTree.under(null).flatMap(top => readTree.whole(top))) {
    const state = before.get(ref) ?? now.get(ref);
    if (state !== undefined) read.set(ref, state);
  }
  const level = (ref: Ref) => { const state = read.get(ref); return state === undefined ? null : headingLevel(state); };
  const written = new Map<Ref, State>(), scope = new Set<Ref>(), given = new Set<Ref>(), typing: MidTyping[] = [], tops: {parent: Ref | null; first: Ref | undefined; refs: Ref[]}[] = [], elsewhere: {ref: Ref; parent: Ref | null}[] = [];
  for (const {ref: section, blocks} of sections) {
    const parent = section === null ? null : readTree.parent(section);
    if (parent === undefined || (section !== null && level(section) === null)) throw new Unclear(`The section ${String(section)} was not on the surface when it was read.`);
    const siblings = readTree.under(parent), headed = siblings.findIndex(ref => level(ref) !== null), at = section === null ? 0 : siblings.indexOf(section);
    const end = section !== null ? sectionEnd(siblings.map(ref => read.get(ref) ?? {type: '', value: {}}), at) : headed < 0 ? siblings.length : headed;
    const its = siblings.slice(at, end), refs: Ref[] = [];
    if (its.some(ref => scope.has(ref)) || readTree.isIn(scope, section ?? '')) throw new Unclear(`The section ${String(section)} is part of another one that is written too. Give each once.`);
    const order = its.flatMap(top => readTree.whole(top));
    for (const ref of order) {
      if (scope.has(ref)) throw new Unclear(`The block ${ref} is in two of the sections. Give each once.`);
      scope.add(ref);
    }
    for (const part of parts) if (part.section === section) {
      const {first, count, sum, isCut, typing: typed} = partRead(part), from = first === null ? 0 : order.indexOf(first), refs = order.slice(from, from + count);
      if (isCut) throw new Unclear(`You read only a piece of a block in ${sectionSaid(section)}, so it cannot be written back as a whole. Use change, value, move or remove for what is different there.`);
      // Read while others changed the surface, a part may have what was not there at its revision, or lack what was.
      if (from < 0 || sumOfRefs(refs) !== sum) throw new Unclear(`What you read of ${sectionSaid(section)} is not as it was at revision ${String(on.since)}: read it again.`);
      for (const ref of refs) given.add(ref);
      typing.push(...typed);
    }
    for (const {ref, type, value, words, ...block} of blocks) {
      const stated: Ref | null = block.parent === undefined ? parent : block.parent;
      if (written.has(ref)) throw new Unclear(`The block ${ref} is written twice. A new block needs a new ref.`);
      if (now.has(ref) && !read.has(ref)) throw new Unclear(`The block ${ref} came onto the surface after it was read.`);
      written.set(ref, {type, value, words, parent: stated});
      if (stated === parent) refs.push(ref); else elsewhere.push({ref, parent: stated});
    }
    tops.push({parent, first: siblings[at], refs});
  }
  for (const ref of written.keys()) if (read.has(ref) && !given.has(ref))
    throw new Unclear(scope.has(ref) ? `The block ${ref} is written, but nothing shows that you read it. Read its section to the end and give back every part whole.` : `The block ${ref} stands in another section: move it, or write both sections.`);
  for (const {ref, slot, sum} of typing) {
    const state = read.get(ref), said = written.get(ref)?.words[slot], is = now.get(ref)?.words[slot];
    if (state === undefined || said === undefined || said === is) continue;
    const words = [is, said].find(text => text !== undefined && sumOf(text) === sum);
    if (words === undefined) throw new Unclear(`The block ${ref} was changed by someone else since.`);
    read.set(ref, {...state, words: {...state.words, [slot]: words}});
  }
  const writtenTree = readTree.copy(), gone = new Set([...scope].filter(ref => !written.has(ref)));
  const unread = [...gone].find(ref => !given.has(ref));
  if (unread !== undefined) throw new Unclear(`The block ${unread} of that section is not written, and nothing shows that you read it, so it is not taken as removed. Read the section to its end and give back every part whole.`);
  // Each section's place among its siblings, before anything is taken off.
  const starts = new Map<Ref, Ref[]>(), lists = new Map<Ref | null, Ref[]>();
  for (const {first, refs} of tops) if (first !== undefined) starts.set(first, [...starts.get(first) ?? [], ...refs]);
  for (const parent of new Set(tops.map(top => top.parent))) lists.set(parent, readTree.under(parent).flatMap(ref => [...starts.get(ref) ?? [], ...scope.has(ref) || written.has(ref) ? [] : [ref]]));
  for (const {parent, first, refs} of tops) if (first === undefined) lists.set(parent, refs);
  writtenTree.take(new Set([...scope, ...written.keys()]));
  for (const [parent, refs] of lists) writtenTree.set(parent, refs);
  for (const {ref, parent} of elsewhere) {
    if (parent === null || !written.has(parent)) throw new Unclear(`The block ${ref} is written under ${parent ?? 'nothing'}, which is not ${parent === null || (read.has(parent) && !gone.has(parent)) ? 'where its section is, nor in what you write' : 'there'}.`);
    writtenTree.put([ref], parent, null);
  }
  const reached = new Set(writtenTree.under(null).flatMap(top => writtenTree.whole(top))), lost = [...written.keys()].find(ref => !reached.has(ref));
  if (lost !== undefined) throw new Unclear(`The block ${lost} is written inside itself.`);
  return {read, now, written, readTree, nowTree: Tree.of(on.blocks), writtenTree, gone, since: on.since, groups: new Map()};
}

// What a block is and says.

const isRecord = (value: unknown): value is State['value'] => typeof value === 'object' && value !== null && !Array.isArray(value);
const cellsOf = ({type, value}: State) => type === 'item' && isRecord(value['fields']) ? value['fields'] : null;
/** A block's value by the fields an edit names: an item's cells one by one. */
function fieldsOf(state: State): Map<string, State['value'][string]> {
  const cells = cellsOf(state);
  return new Map([...Object.entries(state.value).filter(([field]) => cells === null || field !== 'fields'), ...Object.entries(cells ?? {}).map(([id, cell]) => [`cell:${id}`, cell] as const)]);
}
const saysSame = (one: State, two: State) => one.type === two.type && isSame(one.value, two.value) && isSame(one.words, two.words);
type ValueEdit = Extract<Edit, {do: 'value'}> & {words?: {ref?: Ref; slot: string; text: string}[]};

/** The texts a block written so has, or null when it fits no kind: the document says why. */
function slotsWritten({written, read}: Compared, ref: Ref, state: State): string[] | null {
  const above = state.parent === null ? undefined : written.get(state.parent) ?? read.get(state.parent);
  try { return slotsOf({ref, ...state} as unknown as Block, above === undefined ? null : {ref: state.parent, ...above} as unknown as Block); } catch (error) {
    if (error instanceof Refused) return null;
    throw error;
  }
}
/** Throws when a block is written with a text or a cell it does not have, or without one it has. */
function checkWhole(all: Compared, ref: Ref, state: State, was: State, slots: readonly string[]): void {
  const extra = Object.keys(state.words).find(slot => !slots.includes(slot)), missing = slots.find(slot => state.words[slot] === undefined && was.words[slot] !== undefined);
  if (extra !== undefined) throw new Unclear(`The block ${ref} is written with a text ${JSON.stringify(extra)}, which it does not have as it is written.`);
  if (missing !== undefined) throw new Unclear(`The block ${ref} is written without its text ${JSON.stringify(missing)}. An empty one is "".`);
  const items = all.written.get(state.parent ?? ''), fields = items?.value['fields'];
  const cell = Array.isArray(fields) ? Object.keys(cellsOf(state) ?? {}).find(id => !fields.some(field => isRecord(field) && field['id'] === id)) : undefined;
  if (cell !== undefined) throw new Unclear(`The block ${ref} is written with a value for ${JSON.stringify(cell)}, which is no field of its items.`);
}

/** The edits of what blocks are and say: `values` go before any block is moved, so that each fits where it goes; `texts` after. */
function contentEdits(all: Compared): {values: Edit[]; texts: Edit[]} {
  const {read, now, written} = all, values: Edit[] = [], texts: Edit[] = [], byField = new Map<Ref, ValueEdit>();
  // An items block stands before its rows, so its own edit is there when a row's new text goes with it.
  for (const ref of all.writtenTree.under(null).flatMap(top => all.writtenTree.whole(top))) {
    const state = written.get(ref), was = read.get(ref), is = now.get(ref);
    if (state === undefined || was === undefined) continue;
    const items = state.type === 'item' && state.parent !== null ? byField.get(state.parent) : undefined;
    if (saysSame(state, was) && items === undefined) continue;
    const slots = slotsWritten(all, ref, state);
    if (slots !== null) checkWhole(all, ref, state, was, slots);
    if (saysSame(state, was) || (is !== undefined && saysSame(state, is))) continue;
    /** A change with no meaning of its own: the document takes none of a block that someone changed since it was read. */
    const unseen: Edit = {do: 'priority', ref, priority: is?.priority ?? null};
    if (is !== undefined && is.type !== was.type) { texts.push(unseen); continue; }
    const added = (slots ?? []).filter(slot => was.words[slot] === undefined && (state.words[slot] ?? '') !== '').map(slot => ({slot, text: state.words[slot] ?? ''}));
    if (state.type !== was.type) {
      values.push({do: 'turn', ref, block: {type: state.type, text: state.words[''] !== undefined, value: state.value} as BlockBody, words: Object.fromEntries(added.map(({slot, text}) => [slot, text]))});
    } else {
      const [old, at, to] = [was, is ?? was, state].map(fieldsOf), its: ValueEdit[] = [];
      for (const field of new Set([...old?.keys() ?? [], ...to?.keys() ?? []])) {
        const value = to?.get(field);
        if (isSame(value, old?.get(field)) || (is !== undefined && isSame(value, at?.get(field)))) continue;
        const edit: ValueEdit = {do: 'value', ref, field, ...value === undefined ? {} : {value}};
        its.push(edit);
        if (field === 'fields' && state.type === 'items') byField.set(ref, edit);
      }
      const [first] = its, holder = items ?? first;
      if (holder !== undefined && added.length > 0) holder.words = [...holder.words ?? [], ...added.map(given => holder === items ? {ref, ...given} : given)];
      else for (const {slot, text} of added) if (is?.words[slot] !== text) texts.push(is?.words[slot] === undefined ? {do: 'text', ref, slot, old: '', new: text} : unseen);
      values.push(...its);
    }
    for (const [slot, old] of Object.entries(was.words)) {
      // Only a line that becomes a divider loses its main words, and only by an edit that takes them away.
      const text = state.words[slot] ?? (slot === '' ? '' : old), said = is?.words[slot];
      if (text === old || said === text) continue;
      if (is === undefined || said === undefined || said === old) texts.push(...letterEdits(old, text).map((edit): Edit => ({do: 'text', ref, ...slot === '' ? {} : {slot}, ...edit})));
      else texts.push(unseen);
    }
  }
  return {values, texts};
}

// Which letters of a text change.

/** So many pairs of words are compared at most; a longer change is one edit. */
const PAIRS = 1_000_000;
/** The stretches in which two texts differ, by whole words, each as its place in both. */
function stretches(old: string, now: string): {from: number; to: number; text: string}[] {
  const words = (text: string): readonly string[] => text.match(/[\p{L}\p{N}\p{M}]+|\s+|[^]/gu) ?? [], one = words(old), two = words(now);
  let start = 0, end = 0;
  while (start < one.length && start < two.length && one[start] === two[start]) start++;
  while (end < one.length - start && end < two.length - start && one[one.length - 1 - end] === two[two.length - 1 - end]) end++;
  const a = one.slice(start, one.length - end), b = two.slice(start, two.length - end), offset = one.slice(0, start).join('').length;
  if (a.length * b.length > PAIRS) return [{from: offset, to: offset + a.join('').length, text: b.join('')}];
  const wide = b.length + 1, common = new Uint32Array((a.length + 1) * wide), at = (n: number, m: number) => common[n * wide + m] ?? 0;
  for (let n = a.length - 1; n >= 0; n--) for (let m = b.length - 1; m >= 0; m--) common[n * wide + m] = a[n] === b[m] ? at(n + 1, m + 1) + 1 : Math.max(at(n + 1, m), at(n, m + 1));
  const found: {from: number; to: number; text: string}[] = [];
  let n = 0, m = 0, place = offset, kept = '';
  while (n < a.length || m < b.length) {
    const [left, right] = [a[n], b[m]];
    if (left !== undefined && left === right) { kept += left; place += left.length; n++; m++; continue; }
    let last = found.at(-1);
    // Two changes with next to nothing between them are one.
    if (last !== undefined && kept.trim().length < 3) { last.text += kept; last.to = place; } else found.push(last = {from: place, to: place, text: ''});
    kept = '';
    if (left !== undefined && (right === undefined || at(n + 1, m) >= at(n, m + 1))) { place += left.length; last.to = place; n++; } else { last.text += right ?? ''; m++; }
  }
  return found;
}
const isInsideLetter = (text: string, at: number) => /^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(text.slice(Math.max(0, at - 1), at + 1)) && at > 0;
/** The exact replacements, one after the other, that make `old` into `now`: each only the letters that change, and as many around them as make it the only such place. */
function letterEdits(old: string, now: string): {old: string; new: string}[] {
  if (old === '') return [{old, new: now}];
  const edits: {old: string; new: string}[] = [];
  let text = old, moved = 0;
  for (const stretch of stretches(old, now)) {
    let from = stretch.from + moved, to = stretch.to + moved, put = stretch.text;
    while (from < to && put !== '' && text[from] === put[0]) { from++; put = put.slice(1); }
    while (from < to && put !== '' && text[to - 1] === put.at(-1)) { to--; put = put.slice(0, -1); }
    for (let around = to > from ? 0 : 1; ; around = around * 2 || 1) {
      let first = Math.max(0, from - around), last = Math.min(text.length, to + around);
      if (isInsideLetter(text, first)) first--;
      if (isInsideLetter(text, last)) last++;
      const piece = text.slice(first, last);
      if (piece === '' || text.indexOf(piece) !== text.lastIndexOf(piece)) continue;
      edits.push({old: piece, new: text.slice(first, from) + put + text.slice(to, last)});
      break;
    }
    text = text.slice(0, from) + put + text.slice(to);
    moved = text.length - old.length;
  }
  return edits;
}

// Where blocks stand.

/** Of `refs`, those that can stay while the others move: in order at the read too, and together of the most weight. */
function staying(refs: readonly Ref[], order: readonly Ref[], weight: (ref: Ref) => number): Set<Ref> {
  const at = new Map(order.map((ref, n) => [ref, n + 1])), best: {sum: number; ref: Ref; from: number}[] = [], tops = new Int32Array(order.length + 1).fill(-1);
  const sum = (n: number) => best[n]?.sum ?? 0;
  for (const ref of refs) {
    const place = at.get(ref);
    if (place === undefined) continue;
    let from = -1;
    for (let n = place - 1; n > 0; n -= n & -n) if (sum(tops[n] ?? -1) > sum(from)) from = tops[n] ?? -1;
    best.push({sum: sum(from) + weight(ref), ref, from});
    for (let n = place; n < tops.length; n += n & -n) if (sum(best.length - 1) > sum(tops[n] ?? -1)) tops[n] = best.length - 1;
  }
  let last = best.reduce((top, {sum: its}, n) => its > sum(top) ? n : top, -1);
  const stay = new Set<Ref>();
  for (let one = best[last]; one !== undefined; one = best[last]) { stay.add(one.ref); last = one.from; }
  return stay;
}

/** More than all the edits there can be: what the document is sure to refuse is planned only where there is no other way. */
const REFUSED = 1e9;
/** What a block weighs that is to stay rather than move, `isHeaded` when it stands in a section: which of them moves is the fewest edits depends on whether sections move or lines. */
const WEIGHTS: readonly ((isHeading: boolean, isHeaded: boolean) => number)[] = [
  isHeading => isHeading ? 1.001 : 1,
  isHeading => isHeading ? 1_000 : 1,
  (isHeading, isHeaded) => isHeaded && !isHeading ? 0.001 : 1,
];

/** The edits that bring every block where it is written, by one way to weigh them, and what they cost. */
function placeEdits(all: Compared, held: ReadonlySet<Ref>, weigh: (typeof WEIGHTS)[number]): {edits: Edit[]; cost: number; tree: Tree} {
  const {read, now, written, readTree, nowTree, writtenTree, gone, since, groups} = all, tree = nowTree.copy(), edits: Edit[] = [];
  let cost = 0;
  /** What a block is once the values are changed. */
  const kind = (ref: Ref) => {
    const state = written.get(ref), was = read.get(ref);
    return (state !== undefined && (was === undefined || !isSame(state.value, was.value)) ? state : now.get(ref)) ?? {type: '', value: {}};
  };
  const isHeading = (ref: Ref) => headingLevel(kind(ref)) !== null;
  const isMovedSince = (ref: Ref) => nowTree.parent(ref) !== readTree.parent(ref) || (now.get(ref)?.moves.some(({at}) => at > since) ?? false);
  /** The block with what the document moves along with it. */
  const moving = (ref: Ref): readonly Ref[] => {
    const parent = tree.parent(ref);
    const group = groups.get(ref);
    if (group !== undefined) return group;
    if (parent === undefined || !isHeading(ref)) return [ref];
    const siblings = tree.under(parent), at = siblings.indexOf(ref), section = siblings.slice(at, at + sectionEnd(siblings.slice(at).map(kind), 0));
    return [...new Set([...section, ...groups.get(section.at(-1) ?? ref) ?? []])];
  };
  const move = (ref: Ref, parent: Ref | null, before: Ref | null) => {
    const its = moving(ref);
    edits.push({do: 'move', ref, parent, before});
    cost += its.some(one => held.has(one)) || !tree.has(ref) ? REFUSED : 1;
    if (!tree.has(ref)) return;
    tree.take(new Set(its));
    tree.put(its, parent, before);
  };
  const settle = (parent: Ref | null): void => {
    const refs = writtenTree.under(parent), order = readTree.under(parent), firstHeading = order.findIndex(isHeading);
    const headed = new Set(firstHeading < 0 ? [] : order.slice(firstHeading + 1)), places = new Map(refs.map((ref, n) => [ref, n]));
    const stay = staying(refs, order, ref => held.has(ref) || isMovedSince(ref) ? REFUSED : weigh(isHeading(ref), headed.has(ref)));
    // Before which block each goes: the next one that stays. One that someone moved or removed since shows no place.
    const next: (Ref | null)[] = [];
    let anchor: Ref | null = null;
    for (const ref of [...refs].reverse()) {
      next.unshift(anchor);
      if (stay.has(ref) && !isMovedSince(ref)) anchor = ref;
    }
    let last: Ref | null = null;
    for (const [n, ref] of refs.entries()) {
      const before = next[n] ?? null, state = written.get(ref);
      const isThere = () => {
        const its = tree.under(parent), at = its.indexOf(ref);
        return at >= 0 && (last === null || its.indexOf(last) < at) && (before === null || at < its.indexOf(before));
      };
      if (stay.has(ref) && (isMovedSince(ref) || !tree.has(ref))) continue;
      if (state !== undefined && !read.has(ref)) {
        edits.push({do: 'insert', block: {ref, type: state.type, text: state.words[''] !== undefined, value: state.value} as {ref: Ref} & BlockBody, words: state.words, parent, before});
        cost++;
        tree.put([ref], parent, before);
      } else if (!stay.has(ref) && !isThere()) {
        const from = tree.parent(ref);
        // What a heading would take along and is to stay goes before it first.
        const stays = (one: Ref) => one !== ref && writtenTree.parent(one) === from && (from !== parent || stay.has(one) || (places.get(one) ?? n) < n);
        for (let left = moving(ref).find(stays); left !== undefined && from !== undefined; left = moving(ref).find(stays)) move(left, from, ref);
        if (!isThere()) move(ref, parent, before);
      }
      if (tree.has(ref)) last = ref;
    }
    for (const ref of refs) settle(ref);
  };
  settle(null);
  for (const ref of gone) if (tree.has(ref) && !tree.isIn(gone, ref)) {
    edits.push({do: 'remove', ref});
    cost++;
  }
  return {edits, cost, tree};
}

/** The same by the way to weigh them that costs least. */
function leastPlaces(all: Compared, held: ReadonlySet<Ref>): ReturnType<typeof placeEdits> {
  let places = {edits: [] as Edit[], cost: Infinity, tree: all.nowTree};
  for (const weigh of WEIGHTS) {
    const found = placeEdits(all, held, weigh);
    if (found.cost < places.cost) places = found;
    if (places.cost <= 1) break;
  }
  return places;
}

/** Under which heading each block of `parent` stands, null for none: the nearest one before it, and of a higher level when it is one itself. */
function headingsOf(tree: Tree, parent: Ref | null, level: (ref: Ref) => number | null): Map<Ref, Ref | null> {
  const homes = new Map<Ref, Ref | null>(), above: {ref: Ref; level: number}[] = [];
  for (const ref of tree.under(parent)) {
    const its = level(ref);
    if (its !== null) while ((above.at(-1)?.level ?? 0) >= its) above.pop();
    homes.set(ref, above.at(-1)?.ref ?? null);
    if (its !== null) above.push({ref, level: its});
  }
  return homes;
}
/** A block that `edits` put into another section than it is written in, because someone moved what stands around it since; undefined for none. */
function astray({read, now, written, writtenTree}: Compared, {edits, tree}: {edits: readonly Edit[]; tree: Tree}): Ref | undefined {
  const levelNow = (ref: Ref) => { const state = written.get(ref), was = read.get(ref), is = now.get(ref) ?? state; return is === undefined ? null : headingLevel(state !== undefined && (was === undefined || !isSame(state.value, was.value)) ? state : is); };
  const levelWritten = (ref: Ref) => { const state = written.get(ref) ?? read.get(ref); return state === undefined ? null : headingLevel(state); };
  const homes = new Map<Ref | null, {is: Map<Ref, Ref | null>; wanted: Map<Ref, Ref | null>}>();
  for (const edit of edits) {
    const ref = edit.do === 'insert' ? edit.block.ref : edit.do === 'move' ? edit.ref : null, parent = ref === null ? undefined : writtenTree.parent(ref);
    // One that is gone is refused by the document.
    if (ref === null || parent === undefined || !tree.has(ref)) continue;
    if (tree.parent(ref) !== parent) return ref;
    const its = homes.get(parent) ?? {is: headingsOf(tree, parent, levelNow), wanted: headingsOf(writtenTree, parent, levelWritten)};
    homes.set(parent, its);
    if (its.is.get(ref) !== its.wanted.get(ref)) return ref;
  }
  return undefined;
}

/**
 * Refuses a block written with a priority it neither has now nor had since the oldest read: no edit here sets one. Parts may be read at
 * different revisions, so one Exo sets back to what it was before a person's change passes too, and that change stays.
 */
function checkPriorities({blocks, later}: SinceRead, sections: readonly WrittenSection[]): void {
  const had = new Map(blocks.map(({ref, priority}) => [ref, new Set([priority])]));
  for (const {changed} of later) for (const {ref, was} of changed) had.set(ref, (had.get(ref) ?? new Set()).add(was?.priority ?? null));
  for (const {ref, priority = null} of sections.flatMap(section => section.blocks)) if (!(had.get(ref) ?? new Set([null])).has(priority))
    throw new Unclear(`The block ${ref} is written with another priority than it was read with. A priority is set with mark: write the block with the one you read, or without one when it is new.`);
}

/** The edits that make the surface as it was read into the one with `sections` as they are written by `by`, on the surface as it is now. `parts`: every part that was read of them, with its `partMark`. */
export function writeEdits(on: SinceRead, sections: readonly WrittenSection[], by: Author, parts: readonly PartBack[]): Written {
  const again = (why: string): Written => ({ok: false, reason: `${why} Nothing was changed.`});
  if (on.revision < on.since) return again(`There is no revision ${String(on.since)} of this surface yet.`);
  if (on.later.some(({author, changed}) => changed.length > 0 && same(author, by))) return again('You changed the surface yourself since you read it: read it again before you write it.');
  try {
    const all = compared(on, sections, parts);
    checkPriorities(on, sections);
    const {values, texts} = contentEdits(all), held = new Set<Ref>();
    for (const {ref, keep} of on.blocks) if (keep !== null) for (let above: Ref | null | undefined = ref; above !== undefined && above !== null; above = all.nowTree.parent(above)) held.add(above);
    const places = leastPlaces(all, held), stray = astray(all, places);
    if (stray !== undefined) throw new Unclear(`Someone moved what stands around the block ${stray} since you read it, so its place is not clear: read it again.`);
    return {ok: true, edits: [...values, ...places.edits, ...texts]};
  } catch (error) {
    if (error instanceof Unclear) return again(error.message);
    throw error;
  }
}

/**
 * The edits that make the surface `blocks` at `revision` into `tree`, for a person, who may change and move what is kept: a block of `written` as
 * it is there, any other as it is now. What stands in no place of `tree` is removed. `groups` as in `Compared`.
 */
export function editsTo({revision, blocks}: Pick<SinceRead, 'revision' | 'blocks'>, written: ReadonlyMap<Ref, State>, tree: Tree, groups: Compared['groups']): Written {
  const now = new Map(blocks.map(block => [block.ref, block])), nowTree = Tree.of(blocks);
  const all: Compared = {read: now, now, written, readTree: nowTree, nowTree, writtenTree: tree, gone: new Set([...now.keys()].filter(ref => !tree.has(ref))), since: revision, groups};
  try {
    const {values, texts} = contentEdits(all);
    return {ok: true, edits: [...values, ...leastPlaces(all, new Set()).edits, ...texts]};
  } catch (error) {
    if (error instanceof Unclear) return {ok: false, reason: `${error.message} Nothing was changed.`};
    throw error;
  }
}
