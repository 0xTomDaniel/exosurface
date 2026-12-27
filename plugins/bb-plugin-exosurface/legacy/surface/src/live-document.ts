// The live surface document (docs/adr/0008-one-live-page.md): the only authority for live work on a surface in Pi Roam.
// It rules on every change of the blocks, their order, Keep, the working revision and the versions, and says which rows to
// save. Its host reads and saves them, in one commit with the words. No host, store or screen is imported here.
//
// THE SAVED FORM is the types marked "Row" below, each in a row of its own as plain JSON, so that one typed batch writes
// the same few rows however large the surface and its past are. It may gain fields; none may change or go.
//
// A block's words are not in it. The host keeps each as a shared text, named by ref and slot ('' is the block's main
// words). A block's type and value are opaque: refs, Keep, the revision and operations never read them. Five places
// know types: `exoMayChange` (what Keep leaves open), `componentOf` (how a block is written into a version),
// live-blocks.ts (what fits a kind and which texts it has), live-moves.ts (where a block may stand, what a move takes
// with it, when columns close, and undo) and live-sections.ts (what Exo reads by section, and what a value shows).
import {checkPageMessages} from '../../../src/page-schema.ts';
import {A2UI_VERSION} from '../../../src/page-messages.ts';
import {EXO_CATALOG} from './exo-catalog.ts';
import {checkBlock, isName, slotsOf, withoutStale} from './live-blocks.ts';
import {authorId, closeColumns, endOf, move, Places, Refused, remove, same, undo} from './live-moves.ts';
import type {BlockBody, Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author, CauseId} from '../../../../roam-plugin-exosurface/editor/exo-on-surface.ts';

type Json = null | boolean | number | string | Json[] | {[key: string]: Json};
interface Content {type: string; value: Record<string, Json>; /** The texts it has: '' its main words, `cell:<field>` and the like its others. */ slots: string[]}
interface Beside {keep: {what: 'words' | 'value'; by: Author} | null; priority: 'high' | 'medium' | 'low' | null; /** The block it sits under; null at the top. */ parent: Ref | null}
interface Changes {author: Author; changedBy: Author; /** The revision of its last change. */ at: number; /** The newest change by someone other than `changedBy`. */ changedBefore: {at: number; by: Author} | null; /** Its newest move and the newest by a different author: at most two, newest first. */ moves: {at: number; by: Author}[]}

/**
 * Row, one a surface: its working revision, +1 for each accepted operation and typed batch. `other` is the newest that
 * was an operation, `ordered` the one the order last changed in; 0 for none.
 */
export interface Head {format: 1; revision: number; other: number; ordered: number}
/** Row, one a live block. The order is a row of its own: every ref in reading order, a block before what is beneath it. */
export interface Block extends Content, Beside, Changes {
  ref: Ref;
  /** The revision its words last changed in, by typing or an operation; 0 when it never had any. */
  typed: number;
  /** The revision an operation last changed it in: its words, value, Keep, priority or place, or made it or brought it back. */
  other: number;
}
/**
 * A block as it stood before a change: enough to put it back. `before` is the sibling that came after it. `words` holds,
 * whole, each text the act changed, and every text of a block it removed. A slot that is missing was not touched, so a
 * block that only moved, or only changed a value, Keep or priority, holds no words here.
 */
interface Was extends Content, Beside, Changes {words: Record<string, string>; before: Ref | null}
/**
 * Row, one a block that is gone; its ref is never used again. `how` says why: someone removed it, its line was joined to
 * another, its group closed by itself, or the act that made it was undone. Only a 'removed' one is for a list of removed
 * blocks. `root` is the block whose removal took it, `operation` the act, `by` and `time` who and when.
 */
export interface RemovedRow {ref: Ref; how: 'removed' | 'joined' | 'closed' | 'undone'; was: Was; author: Author; by: Author; time: string; revision: number; cause: CauseId | null; operation: string; root: Ref}
/**
 * One block an operation changed: as it was before, null for one it made, and what of it changed, so that taking the act
 * back leaves alone what someone else changed since. `slots` and `fields` name the texts and fields it changed, a cell
 * of an item as `cell:<field>`.
 * `how` is how a removed one went, and for one that an undo brought back (place 'made') how it had gone; else null.
 */
export interface ChangedBlock {ref: Ref; was: Was | null; place: 'made' | 'moved' | 'removed' | null; how: RemovedRow['how'] | null; slots: string[]; fields: string[]; keep: boolean; priority: boolean}
/**
 * Row, one an operation taken, by its author's kind and `authorId`, and its id. `seen` is the revision its author saw.
 * `changed` has each block once, in the reading order before the act, then those it made in the order after it.
 */
export interface OperationRow {author: Author; id: string; time: string; seen: number; revision: number; /** The revision of the act this one took back. */ undoes: number | null; version: string | null; /** Exo's run it was part of; null for a person's. */ round: number | null; cause: CauseId | null; changed: ChangedBlock[]}
/** Row, one a version: written once. The complete surface as an A2UI 1.0 snapshot in Exo's catalog; keeps are not in it. */
interface VersionRow {id: string; revision: number; author: Author; time: string; messages: object[]}

/** A surface in memory, as `readSurface` answers it. */
export interface Surface {revision: number; ordered: number; order: Ref[]; blocks: ReadonlyMap<Ref, Block>}
export type Edit =
  /** Exact words, once in the text now. The host changes them; this module rules whether the author may. */
  | {do: 'text'; ref: Ref; slot?: string; old: string; new: string}
  /**
   * Sets one field of a block's value, or takes it away when there is no `value`. An item's cells are fields of their own,
   * `cell:<field>`, so that two people may change two of them at once. The value need only fit its kind when
   * the operation ends. `words` are for the texts this gives the block, or for an items block its rows (`ref`), that they
   * did not have; one that is not named starts empty.
   */
  | {do: 'value'; ref: Ref; field: string; value?: Json; words?: readonly {ref?: Ref; slot: string; text: string}[]}
  /**
   * Puts a new block under `parent`, before its child `before`; null is the last place there. `words` has the starting
   * words of each text it has, by slot, '' for an empty one. What it holds are inserts of their own, after it.
   */
  | {do: 'insert'; block: {ref: Ref} & BlockBody; words: Readonly<Record<string, string>>; parent: Ref | null; before: Ref | null}
  /** Moves the block with all it holds, and a heading with its section, to a place named as for an insert. */
  | {do: 'move'; ref: Ref; parent: Ref | null; before: Ref | null}
  /** Removes the block and everything beneath it. */
  | {do: 'remove'; ref: Ref}
  /** Takes back the operation of that id, `known.act`. The only edit of its operation. Undoing an undo is redo. */
  | {do: 'undo'; operation: string}
  | {do: 'keep'; ref: Ref; keep: 'words' | 'value' | null};
/** All of `edits` or none. The author's side makes `id` and sends the same one on every retry; the host gives `time`. */
export interface Operation {id: string; author: Author; time: string; seen: number; /** Exo's always, a person's never: the id of the first transcript entry of Exo's run, which names it within the session. */ round?: number; cause?: CauseId; edits: readonly Edit[]}
export interface Refusal {ok: false; code: Refused['code']; say: string; revision: number}
/**
 * What an accepted operation saves: all of it in one commit, or none. `order` is null when it stays as it is;
 * `back` names the blocks an undo brought back, whose removed rows go. `words` are whole texts to set, over any the host
 * still has by that name and before the operation's text edits: the starting words of what is new.
 */
interface Save {words: {ref: Ref; slot: string; text: string}[]; head: Head; order: Ref[] | null; blocks: Block[]; removed: RemovedRow[]; back: Ref[]; operation: OperationRow}
/** `save` is null when the operation was taken before. */
export type Outcome = {ok: true; revision: number; repeated: boolean; save: Save | null} | Refusal;
/** `version` is null when the surface holds something whose final form cannot be written yet. */
export type Finished = {ok: true; revision: number; repeated: boolean; version: string | null; save: {operation: OperationRow; version: VersionRow | null} | null} | Refusal;
type Words = (ref: Ref, slot: string) => string;

const own = <T>(record: Record<string, T>, key: string): T | undefined => Object.hasOwn(record, key) ? record[key] : undefined;
export {authorId};

/** The fields of a type that Exo may still change once its words are kept. Text has none. */
const OPEN_UNDER_KEEP: Record<string, readonly string[]> = {};
/** Whether Keep lets Exo change `field` of `block`'s value. The one rule that reads a type for Keep. */
export function exoMayChange(block: Pick<Block, 'type' | 'keep'> | undefined, field: string): boolean {
  if (block === undefined) return false;
  if (block.keep === null) return true;
  return block.keep.what === 'words' && (own(OPEN_UNDER_KEEP, block.type) ?? []).includes(field);
}

const gone = (ref: Ref) => new Refused('gone', `The block ${ref} is not on this surface.`);
const kept = (ref: Ref, may: string) => new Refused('kept', `The block ${ref} is kept: ${may}`);
function needText(block: Block, slot: string) {
  if (!block.slots.includes(slot)) throw new Refused('invalid', `The block ${block.ref} has no text ${JSON.stringify(slot)}.`);
}
function decided<T>(revision: number, decide: () => T): T | Refusal {
  try { return decide(); } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return {ok: false, code: error.code, say: error.message, revision};
  }
}

/** One operation being worked out: the surface as its edits leave it so far. The surface it began on stays as it was. */
class Working {
  readonly order: Ref[];
  readonly blocks: Map<Ref, Block>;
  readonly #places: Places;
  readonly #surface: Surface;
  readonly #operation: Operation;
  readonly #used: (ref: Ref) => boolean;
  readonly #words: Words;
  readonly #changed = new Map<Ref, ChangedBlock>();
  /** The whole texts this operation sets, by ref and slot. */
  readonly #texts = new Map<Ref, Map<string, string>>();
  /** The value each new block came with. */
  readonly #made = new Map<Ref, Block['value']>();
  /** Words given with a change of a value, for texts it adds, and the block changed. */
  readonly #given: {of: Ref; ref: Ref; slot: string; text: string}[] = [];
  constructor(surface: Surface, operation: Operation, used: (ref: Ref) => boolean, words: Words) {
    this.#surface = surface; this.#operation = operation; this.#used = used;
    this.#words = (ref, slot) => this.#texts.get(ref)?.get(slot) ?? words(ref, slot);
    this.order = [...surface.order];
    this.blocks = new Map(surface.blocks);
    this.#places = new Places(this.order, this.blocks, {by: operation.author, seen: operation.seen, revision: surface.revision + 1, words: this.#words});
  }
  /** Ends the operation: closes columns, and answers what is saved of it besides the order and the blocks. */
  end(): Pick<Save, 'removed' | 'back' | 'words'> & {changed: ChangedBlock[]} {
    closeColumns(this.#places);
    this.#settle();
    const {moved, gone, back} = this.#places, {author, id, time, cause} = this.#operation, {revision, order, blocks} = this.#surface;
    for (const ref of moved) if (blocks.has(ref)) this.#note(ref).place = 'moved';
    for (const [ref, how] of back) this.#note(ref).how = how;
    const removed = [...gone].map(([ref, {block, how, root}]): RemovedRow => {
      const noted = this.#note(ref);
      noted.place = 'removed';
      noted.how = how;
      // Columns this operation made may have closed in it too: they were as it made them.
      const was = noted.was ?? wasOf(block, null);
      was.words = Object.fromEntries(was.slots.map(slot => [slot, this.#words(ref, slot)]));
      return {ref, how, was, author: block.author, by: author, time, revision: revision + 1, cause: cause ?? null, operation: id, root};
    });
    const changed = [...order, ...this.order.filter(ref => !blocks.has(ref))].flatMap(ref => this.#changed.get(ref) ?? []);
    const words = [...this.#texts].flatMap(([ref, texts]) => this.blocks.has(ref) ? [...texts].map(([slot, text]) => ({ref, slot, text})) : []);
    return {changed, removed, back: [...back.keys()], words};
  }

  /** Brings the blocks this operation made or changed the value of up to date with those values, and checks them. */
  #settle(): void {
    const touched = new Set(this.#made.keys());
    for (const {ref, fields} of this.#changed.values()) {
      if (fields.length === 0 || !this.blocks.has(ref)) continue;
      touched.add(ref);
      if (this.at(ref).type === 'items' && fields.includes('fields')) for (const row of this.#places.children(ref)) touched.add(row);
    }
    const here = [...touched].filter(ref => this.blocks.has(ref));
    for (const ref of here) this.#refresh(ref, this.#made.has(ref) ? 'made' : 'changed');
    // A row that an undo brings back may have been away while the fields of its items changed.
    for (const ref of this.#places.back.keys()) if (this.blocks.get(ref)?.type === 'item') this.#refresh(ref, 'back');
    const [unused] = this.#given;
    if (unused !== undefined) throw new Refused('invalid', `The block ${unused.ref} gets no new text ${JSON.stringify(unused.slot)} by that change of ${unused.of}.`);
    for (const ref of here) checkBlock(this.#places, ref, {made: this.#made.has(ref), fields: this.#changed.get(ref)?.fields ?? []});
  }
  /** Takes from a block what its value or its fields no longer have, and gives it the texts they now have. */
  #refresh(ref: Ref, how: 'made' | 'changed' | 'back'): void {
    const block = this.at(ref), parent = block.parent === null ? null : this.at(block.parent);
    const {value, fields} = withoutStale(block, {was: this.#made.get(ref) ?? this.#surface.blocks.get(ref)?.value ?? block.value, how}, parent);
    const slots = slotsOf({...block, value}, parent), dropped = block.slots.filter(slot => !slots.includes(slot));
    const added = slots.filter(slot => !block.slots.includes(slot)).map(slot => {
      const at = this.#given.findIndex(given => given.ref === ref && given.slot === slot);
      return {slot, text: at < 0 ? '' : this.#given.splice(at, 1)[0]?.text ?? ''};
    });
    const loses = block.type === 'item' && fields.some(field => !exoMayChange(block, field));
    if (this.#operation.author.kind === 'exo' && (loses || (block.keep !== null && (dropped.length > 0 || added.some(({text}) => text !== '')))))
      throw kept(ref, 'only a person may change its words or values; you may comment on it.');
    for (const field of fields) this.#put(this.at(ref), {value}, {field});
    for (const slot of dropped) {
      this.#put(this.at(ref), {}, {slot});
      this.#texts.get(ref)?.delete(slot);
    }
    for (const {slot, text} of added) {
      this.#put(this.at(ref), {}, {slot});
      this.#texts.set(ref, (this.#texts.get(ref) ?? new Map<string, string>()).set(slot, text));
    }
    if (dropped.length + added.length > 0) this.blocks.set(ref, {...this.at(ref), slots});
  }

  at(ref: Ref): Block {
    const block = this.blocks.get(ref);
    if (block === undefined) throw gone(ref);
    return block;
  }
  /** `block` changed as `next` says, its state before the operation noted. */
  #put(block: Block, next: Partial<Block>, what: Partial<Pick<ChangedBlock, 'keep' | 'priority'>> & {slot?: string; field?: string}) {
    const noted = this.#note(block.ref);
    noted.keep ||= what.keep ?? false;
    noted.priority ||= what.priority ?? false;
    if (what.slot !== undefined && !noted.slots.includes(what.slot)) {
      noted.slots.push(what.slot);
      // A text it did not have before has no words to put back.
      if (noted.was?.slots.includes(what.slot)) noted.was.words[what.slot] = this.#words(block.ref, what.slot);
    }
    if (what.field !== undefined && !noted.fields.includes(what.field)) noted.fields.push(what.field);
    this.blocks.set(block.ref, {...block, ...next, ...changedNow(block, this.#operation.author, this.#surface.revision + 1)});
  }
  #note(ref: Ref): ChangedBlock {
    const noted = this.#changed.get(ref);
    if (noted !== undefined) return noted;
    const block = this.#surface.blocks.get(ref);
    let was: Was | null = null;
    if (block !== undefined) {
      const {order, blocks} = this.#surface, next = order[endOf(order, blocks, order.indexOf(ref))];
      was = wasOf(block, next !== undefined && blocks.get(next)?.parent === block.parent ? next : null);
    }
    const entry: ChangedBlock = {ref, was, place: was === null ? 'made' : null, how: null, slots: [], fields: [], keep: false, priority: false};
    this.#changed.set(ref, entry);
    return entry;
  }

  run(edit: Edit, {act, later}: Pick<Known, 'act' | 'later'>): void {
    const {author} = this.#operation, byExo = author.kind === 'exo';
    if (edit.do === 'insert') { this.#insert(edit); return; }
    if (edit.do === 'undo') {
      if (this.#operation.edits.length > 1) throw new Refused('invalid', 'An undo is an operation of its own.');
      if (act === null) throw new Refused('gone', `There is no act ${edit.operation} to undo.`);
      undo(this.#places, act, later);
      return;
    }
    const block = this.at(edit.ref);
    switch (edit.do) {
      case 'text':
        needText(block, edit.slot ?? '');
        if (byExo && block.keep !== null) throw kept(edit.ref, 'only a person may change its words; you may comment on it.');
        this.#put(block, {}, {slot: edit.slot ?? ''});
        break;
      case 'value':
        if (block.type === 'item' ? edit.field !== 'tone' && !isName(cellOf(edit.field)) : !isName(edit.field))
          throw new Refused('invalid', `The block ${edit.ref} has no field ${JSON.stringify(edit.field)} to change${block.type === 'item' ? '; its cells change one at a time, as "cell:<field>"' : ''}.`);
        if (byExo && !exoMayChange(block, edit.field)) throw kept(edit.ref, `only a person may change its ${edit.field}; you may comment on it.`);
        this.#put(block, {value: block.type === 'item' && edit.field !== 'tone'
          ? {...block.value, fields: withField(block.value['fields'] as Block['value'], cellOf(edit.field), edit.value)}
          : withField(block.value, edit.field, edit.value)}, {field: edit.field});
        for (const {ref = edit.ref, slot, text} of edit.words ?? []) this.#given.push({of: edit.ref, ref, slot, text});
        break;
      case 'keep':
        if (byExo && block.keep !== null && !same(block.keep.by, author)) throw kept(edit.ref, 'a person kept it, so only a person may change that.');
        this.#put(block, {keep: edit.keep === null ? null : {what: edit.keep, by: author}}, {keep: true});
        break;
      case 'move': move(this.#places, edit.ref, edit); break;
      case 'remove': {
        const made = this.#places.whole(edit.ref).find(ref => !this.#surface.blocks.has(ref));
        if (made !== undefined) throw new Refused('invalid', `The block ${made} is new in this operation, which cannot remove it too.`);
        remove(this.#places, edit.ref);
      }
    }
  }
  #insert({block: {ref, type, text, value}, words, parent, before}: Extract<Edit, {do: 'insert'}>) {
    if (!isName(ref)) throw new Refused('invalid', `The block ${ref} needs a plain name as its ref.`);
    if (this.blocks.has(ref) || this.#surface.blocks.has(ref) || this.#used(ref))
      throw new Refused('invalid', `The ref ${ref} was used already on this surface; a new block needs a new one.`);
    const {author} = this.#operation, above = parent === null ? null : this.at(parent);
    this.#places.mayPutIn(parent);
    const block: Block = {ref, type, value: value as Block['value'], slots: [], parent, priority: null, keep: null, author, changedBy: author, at: this.#surface.revision + 1, changedBefore: null, moves: [], typed: 0, other: 0};
    const slots = slotsOf(block, above);
    this.blocks.set(ref, {...block, slots});
    this.#places.putDown([ref], {parent, before});
    const given = new Map(Object.entries(words)), wrong = [...given.keys()].find(slot => !slots.includes(slot)), missing = slots.find(slot => typeof given.get(slot) !== 'string');
    if (wrong !== undefined || text !== slots.includes('')) throw new Refused('invalid', `The block ${ref} has no text ${JSON.stringify(wrong ?? '')}, or it is not said to have one.`);
    if (missing !== undefined) throw new Refused('invalid', `The block ${ref} needs words for its text ${JSON.stringify(missing)}; they may be empty.`);
    this.#texts.set(ref, given);
    this.#made.set(ref, block.value);
    this.#note(ref);
  }
}
/** The field a cell's name is about, or '' for a name that is no cell's. */
const cellOf = (field: string) => field.startsWith('cell:') ? field.slice('cell:'.length) : '';
const withField = (value: Block['value'], field: string, to: Json | undefined): Block['value'] =>
  to === undefined ? Object.fromEntries(Object.entries(value).filter(([name]) => name !== field)) : {...value, [field]: to};
const wasOf = ({type, value, slots, keep, priority, parent, author, changedBy, at, changedBefore, moves}: Block, before: Ref | null): Was =>
  ({type, value, slots, words: {}, keep, priority, parent, before, author, changedBy, at, changedBefore, moves});
/** What a block notes when `by` changes it. */
const changedNow = (block: Block, by: Author, at: number): Pick<Block, 'changedBy' | 'at' | 'changedBefore'> =>
  ({changedBy: by, at, changedBefore: same(block.changedBy, by) ? block.changedBefore : {at: block.at, by: block.changedBy}});

/** What the host has saved already that bears on an operation. */
interface Known {
  /** The row of the same author and id. */
  before: OperationRow | null;
  /** Whether a removed block had this ref. */
  used: (ref: Ref) => boolean;
  /** For an undo, the act it takes back: the author's own of that id, else for a person Exo's. Null when there is none. */
  act: OperationRow | null;
  /** For an undo, every operation row after `act`, oldest first. */
  later: readonly OperationRow[];
}
/**
 * Takes `operation` whole, once, or refuses it. `words` is asked for each text it changes, each text of a block
 * it removes, and the title of a column that may close, as the text is in this same save.
 */
export function apply(surface: Surface, operation: Operation, known: Known, words: Words): Outcome {
  if (known.before !== null) return {ok: true, revision: known.before.revision, repeated: true, save: null};
  return decided(surface.revision, () => {
    if (operation.author.kind === 'person' && operation.round !== undefined) throw new Refused('invalid', "A person's operation has no round.");
    if (operation.author.kind === 'exo' && !(Number.isSafeInteger(operation.round) && Number(operation.round) >= 0)) throw new Refused('invalid', "An operation of Exo's needs its round, a whole number of 0 or more.");
    if (operation.edits.length === 0) throw new Refused('invalid', 'An operation needs an edit.');
    const working = new Working(surface, operation, known.used, words), {id, author, time, seen, round, cause} = operation;
    for (const edit of operation.edits) working.run(edit, known);
    const {changed, removed, back, words: texts} = working.end(), revision = surface.revision + 1, {order, blocks} = working;
    const reworded = new Set(changed.filter(({ref, place, slots}) => slots.length > 0 || (place === 'made' && blocks.get(ref)?.slots.length)).map(({ref}) => ref));
    const isOrdered = order.length === surface.order.length && order.every((ref, n) => ref === surface.order[n]);
    const undoes = operation.edits.some(edit => edit.do === 'undo') ? known.act?.revision ?? null : null;
    return {ok: true, revision, repeated: false, save: {
      head: {format: 1, revision, other: revision, ordered: isOrdered ? surface.ordered : revision},
      order: isOrdered ? null : order,
      blocks: [...blocks.values()].filter(block => surface.blocks.get(block.ref) !== block).map(block => ({...block, typed: reworded.has(block.ref) ? revision : block.typed, other: revision})),
      removed,
      back,
      words: texts,
      operation: {author, id, time, seen, revision, undoes, version: null, round: round ?? null, cause: cause ?? null, changed},
    }};
  });
}

/** Takes one accepted batch of typing in `block`'s text `slot`, and saves two rows. The host's text knows a repeated batch, so it asks once for each. */
export function typed({revision, other, ordered}: Omit<Head, 'format'>, block: Block | undefined, author: Author, {ref, slot}: {ref: Ref; slot: string}): {ok: true; head: Head; block: Block} | Refusal {
  return decided(revision, () => {
    if (block === undefined) throw gone(ref);
    needText(block, slot);
    if (author.kind === 'exo' && block.keep !== null) throw kept(ref, 'only a person may change its words; you may comment on it.');
    return {ok: true, head: {format: 1, revision: revision + 1, other, ordered}, block: {...block, ...changedNow(block, author, revision + 1), typed: revision + 1}};
  });
}

/** When a block changed last. */
type Recent = Pick<Block, 'ref' | 'typed' | 'other'>;
const RECENT = 32;
const newest = ({typed, other}: Recent) => Math.max(typed, other);
/**
 * The blocks changed last, newest first, at most 32; `since` is the revision after which every change of a block that is
 * still there is among them. `blocks` holds at least the 33 changed last, or all there are, in any order.
 */
export function recent(blocks: readonly Recent[]): {recent: Recent[]; since: number} {
  const last = blocks.map(({ref, typed, other}): Recent => ({ref, typed, other})).sort((one, two) => newest(two) - newest(one)), next = last[RECENT];
  return {recent: last.slice(0, RECENT), since: next === undefined ? 0 : newest(next)};
}
/** A block with every text it has, by slot. */
export type Shown = Block & {words: Record<string, string>};
/**
 * Everything that changed after revision `since`, however long ago that was: the order when it changed, else null, the
 * blocks changed, made or brought back, and the refs of those that went. `rows` may leave out any block or removed row
 * not changed after `since`, and the order unless the head's `ordered` is later than that. `words` is asked for the texts of those blocks alone, as they are in this same save.
 */
export function changes(rows: {head: unknown; order?: unknown; blocks: readonly unknown[]; removed: readonly unknown[]}, since: number, words: Words): Read<{ok: true; revision: number; order: Ref[] | null; blocks: Shown[]; gone: Ref[]}> {
  const head = readHead(rows.head), refs = rows.order, blocks: Shown[] = [], gone: Ref[] = [];
  if (!head.ok) return head;
  const moved = head.ordered > since;
  if (moved && !(Array.isArray(refs) && refs.every(ref => typeof ref === 'string'))) return unreadable('its order is not whole');
  for (const row of rows.blocks) {
    const read = readBlock(row);
    if (!read.ok) return read;
    const {block} = read;
    if (newest(block) > since) blocks.push({...block, words: Object.fromEntries(block.slots.map(slot => [slot, words(block.ref, slot)]))});
  }
  for (const row of rows.removed) {
    if (!isRecord(row) || typeof row['ref'] !== 'string' || typeof row['revision'] !== 'number') return unreadable('the row of a removed block is not whole');
    if (row['revision'] > since) gone.push(row['ref']);
  }
  return {ok: true, revision: head.revision, order: moved ? refs as Ref[] : null, blocks, gone};
}

/** How a block is written into a version; undefined while its kind has no final form yet. Plain text at the top has one. */
function componentOf({ref, type, value, slots, parent}: Block): ((words: Words) => object) | undefined {
  const plain = type === 'text' && value['as'] === 'plain' && Object.keys(value).length === 1 && slots.join() === '' && parent === null;
  return plain ? words => ({id: ref, component: 'Text', text: words(ref, '')}) : undefined;
}

/** Records the finished change `done.id`: one version of the surface now, or none when it has one or cannot have one yet. */
export function finish(surface: Surface, done: {id: string; author: Author; time: string; surface: string}, known: {before: OperationRow | null; recorded: (version: string) => boolean}, words: Words): Finished {
  const {revision, order, blocks} = surface, {id, author, time} = done;
  if (known.before !== null) return {ok: true, revision: known.before.revision, repeated: true, version: known.before.version, save: null};
  return decided(revision, () => {
    // A revision has one version at most, so its number names it. To everyone else the id is opaque.
    const name = `v${String(revision)}`;
    const answer = (version: string | null, row: VersionRow | null): Finished =>
      ({ok: true, revision, repeated: false, version, save: {operation: {author, id, time, seen: revision, revision, undoes: null, version, round: null, cause: null, changed: []}, version: row}});
    if (known.recorded(name)) return answer(name, null);
    const components = order.map(ref => { const block = blocks.get(ref); return block && componentOf(block); });
    if (components.includes(undefined)) return answer(null, null);
    const messages = [
      {version: A2UI_VERSION, createSurface: {surfaceId: done.surface, catalogId: EXO_CATALOG}},
      {version: A2UI_VERSION, updateComponents: {surfaceId: done.surface, components: [{id: 'root', component: 'Column', children: [...order]}, ...components.flatMap(component => component?.(words) ?? [])]}},
      {version: A2UI_VERSION, updateDataModel: {surfaceId: done.surface, path: '/', value: {}}},
    ];
    try { checkPageMessages(messages); } catch (error) { throw new Refused('invalid', error instanceof Error ? error.message : String(error)); }
    return answer(name, {id: name, revision, author, time, messages});
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBlock = (row: unknown): row is Block => isRecord(row) && typeof row['ref'] === 'string' && typeof row['type'] === 'string' && isRecord(row['value'])
  && Array.isArray(row['slots']) && row['slots'].every(slot => typeof slot === 'string') && (row['parent'] === null || typeof row['parent'] === 'string')
  && (row['keep'] === null || isRecord(row['keep'])) && isRecord(row['author']) && isRecord(row['changedBy']) && Array.isArray(row['moves'])
  && typeof row['typed'] === 'number' && typeof row['other'] === 'number';
type Read<T> = T | {ok: false; reason: string};
const unreadable = (reason: string) => ({ok: false as const, reason: `This surface's saved work cannot be read: ${reason}.`});
/** The working revision in a saved head row; undefined is no row, a surface nothing was written on. */
export function readHead(head: unknown): Read<{ok: true} & Omit<Head, 'format'>> {
  if (head === undefined) return {ok: true, revision: 0, other: 0, ordered: 0};
  if (!isRecord(head) || head['format'] !== 1) return unreadable('its format is not one this version reads');
  const {revision, other, ordered} = head;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision <= 0) return unreadable('its revision is no whole number');
  return typeof other === 'number' && typeof ordered === 'number' ? {ok: true, revision, other, ordered} : unreadable('it does not say when it last changed');
}
export function readBlock(row: unknown): Read<{ok: true; block: Block}> {
  return isBlock(row) ? {ok: true, block: row} : unreadable(`the block ${isRecord(row) ? String(row['ref']) : 'in one row'} is not whole`);
}
/** The saved rows read back. Nothing saved yet is an empty surface at revision 0; anything else that is not whole is an error. */
export function readSurface(rows: {head: unknown; order: unknown; blocks: readonly unknown[]}): Read<{ok: true; surface: Surface}> {
  const head = readHead(rows.head), {order} = rows, blocks = new Map<Ref, Block>();
  if (!head.ok) return head;
  if (rows.head === undefined && rows.blocks.length > 0) return unreadable('it has blocks but no format');
  for (const row of rows.blocks) {
    const read = readBlock(row);
    if (!read.ok) return read;
    blocks.set(read.block.ref, read.block);
  }
  if (!Array.isArray(order) || new Set(order).size !== order.length) return unreadable('its order names a block twice or is missing');
  const seen = new Set<unknown>([null]), refs: Ref[] = [];
  for (const ref of order as unknown[]) {
    const block = typeof ref === 'string' ? blocks.get(ref) : undefined;
    if (block === undefined) return unreadable(`its order names ${String(ref)}, which it does not hold`);
    // A block follows the one it is under, so walking up from any block ends.
    if (!seen.has(block.parent)) return unreadable(`its order puts ${block.ref} before the block it is under`);
    seen.add(ref); refs.push(block.ref);
  }
  const lost = [...blocks.keys()].find(ref => !seen.has(ref));
  if (lost !== undefined) return unreadable(`the block ${lost} has no place in its order`);
  return {ok: true, surface: {revision: head.revision, ordered: head.ordered, order: refs, blocks}};
}
