// The live surface document (docs/adr/0008-one-live-page.md): the only authority for live work on a surface in Pi Roam.
// It rules on every change of the blocks, their order, Keep, the working revision and the versions, and says which rows to
// save. Its host reads and saves them, in one commit with the words. No host, store or screen is imported here.
//
// THE SAVED FORM is the types marked "Row" below, each in a row of its own as plain JSON, so that one typed batch writes
// the same few rows however large the surface and its past are. It may gain fields; none may change or go.
//
// A block's words are not in it. The host keeps each as a shared text, named by ref and slot ('' is the block's main
// words). A block's type and value are opaque: refs, order, Keep, the revision and operations never read them. Two places
// know types: `exoMayChange` (what Keep leaves open) and `componentOf` (how a block is written into a version).
import {checkPageMessages} from '../../../src/page-schema.ts';
import {A2UI_VERSION} from '../../../src/page-messages.ts';
import {EXO_CATALOG} from './exo-catalog.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author, CauseId} from '../../../../roam-plugin-exosurface/editor/exo-on-surface.ts';

type Json = null | boolean | number | string | Json[] | {[key: string]: Json};
interface Content {type: string; value: Record<string, Json>; /** The texts it has: '' its main words, `cell:<field>` and the like its others. */ slots: string[]}
interface Beside {keep: {what: 'words' | 'value'; by: Author} | null; priority: 'high' | 'medium' | 'low' | null; /** The block it sits under; null at the top. */ parent: Ref | null}

/** Row, one a surface: its working revision, +1 for each accepted operation and typed batch. */
export interface Head {format: 1; revision: number}
/** Row, one a live block. The order is a row of its own: every ref in reading order, a block before what is beneath it. */
export interface Block extends Content, Beside {ref: Ref; author: Author; changedBy: Author; /** The revision of its last change. */ at: number; /** Its newest move and the newest by a different author: at most two, newest first. */ moves: {at: number; by: Author}[]}
/** A block as it stood before a change: enough to put it back. `before` is the sibling that came after it. */
interface Was extends Content, Beside {words: Record<string, string>; before: Ref | null; changedBy: Author; at: number}
/**
 * Row, one a block that is gone; its ref is never used again. `how` says why: someone removed it, its line was joined to
 * another, or its group closed by itself. Only a 'removed' one is for a list of removed blocks. `root` is the block whose
 * removal took it, `operation` the act, `by` and `time` who and when.
 */
interface RemovedRow {ref: Ref; how: 'removed' | 'joined' | 'closed'; was: Was; author: Author; by: Author; time: string; revision: number; cause: CauseId | null; operation: string; root: Ref}
/**
 * One block an operation changed: as it was before, null for one it made, and what of it changed, so that taking the act
 * back leaves alone what someone else changed since. `slots` and `fields` name the texts and fields it changed.
 */
interface ChangedBlock {ref: Ref; was: Was | null; place: 'made' | 'moved' | 'removed' | null; slots: string[]; fields: string[]; keep: boolean; priority: boolean}
/**
 * Row, one an operation taken, by its author's kind and `authorId`, and its id. `seen` is the revision its author saw.
 * `changed` has each block once, in the reading order before the act, then those it made in the order after it.
 */
export interface OperationRow {author: Author; id: string; time: string; seen: number; revision: number; /** The revision of the act this one took back. */ undoes: number | null; version: string | null; round: string | null; cause: CauseId | null; changed: ChangedBlock[]}
/** Row, one a version: written once. The complete surface as an A2UI 1.0 snapshot in Exo's catalog; keeps are not in it. */
interface VersionRow {id: string; revision: number; author: Author; time: string; messages: object[]}

/** A surface in memory, as `readSurface` answers it. */
export interface Surface {revision: number; order: Ref[]; blocks: ReadonlyMap<Ref, Block>}
export type Edit =
  /** Exact words, once in the text now. The host changes them; this module rules whether the author may. */
  | {do: 'text'; ref: Ref; slot?: string; old: string; new: string}
  | {do: 'value'; ref: Ref; field: string; value: Json}
  /** Puts the block under `parent`, before its child `before`; null is the last place there. */
  | {do: 'insert'; block: {ref: Ref} & Content; parent: Ref | null; before: Ref | null}
  /** Removes the block and everything beneath it. */
  | {do: 'remove'; ref: Ref}
  | {do: 'keep'; ref: Ref; keep: 'words' | 'value' | null};
/** All of `edits` or none. The author's side makes `id` and sends the same one on every retry; the host gives `time`. */
export interface Operation {id: string; author: Author; time: string; seen: number; undoes?: number; round?: string; cause?: CauseId; edits: readonly Edit[]}
export interface Refusal {ok: false; code: 'kept' | 'gone' | 'place' | 'invalid'; say: string; revision: number}
/** What an accepted operation saves: all of it in one commit, or none. `order` is null when it stays as it is. */
interface Save {head: Head; order: Ref[] | null; blocks: Block[]; removed: RemovedRow[]; operation: OperationRow}
/** `save` is null when the operation was taken before. */
export type Outcome = {ok: true; revision: number; repeated: boolean; save: Save | null} | Refusal;
/** `version` is null when the surface holds something whose final form cannot be written yet. */
export type Finished = {ok: true; revision: number; repeated: boolean; version: string | null; save: {operation: OperationRow; version: VersionRow | null} | null} | Refusal;
type Words = (ref: Ref, slot: string) => string;

class Refused extends Error {
  readonly code: Refusal['code'];
  constructor(code: Refusal['code'], say: string) { super(say); this.code = code; }
}
/** Names safe as an object key and as an A2UI component id ('root' is the page's own); a slot may have a prefix. */
const NAME = /^[a-zA-Z0-9_-]{1,80}$/, SLOT = /^(?:[a-zA-Z0-9_-]{1,80}(?::[a-zA-Z0-9_-]{1,80})?)?$/;
const RESERVED = new Set(['root', '__proto__', 'constructor', 'prototype']);
const isName = (name: string) => NAME.test(name) && !RESERVED.has(name);
const isSlot = (slot: string) => SLOT.test(slot) && !RESERVED.has(slot);
const own = <T>(record: Record<string, T>, key: string): T | undefined => Object.hasOwn(record, key) ? record[key] : undefined;
/** Who an author is, whatever they are called now: a person who changes their name is the same author. */
export const authorId = (author: Author): string => author.kind === 'person' ? author.person : author.session;
const same = (a: Author, b: Author) => a.kind === b.kind && authorId(a) === authorId(b);

/** The fields of a type that Exo may still change once its words are kept. Text has none. */
const OPEN_UNDER_KEEP: Record<string, readonly string[]> = {};
/** Whether Keep lets Exo change `field` of `block`'s value. The one rule that reads a type for Keep. */
export function exoMayChange(block: Pick<Block, 'type' | 'keep'> | undefined, field: string): boolean {
  if (block === undefined) return false;
  if (block.keep === null) return true;
  return block.keep.what === 'words' && (own(OPEN_UNDER_KEEP, block.type) ?? []).includes(field);
}

const gone = (ref: Ref) => new Refused('gone', `The block ${ref} is not on this surface. Nothing was changed.`);
const kept = (ref: Ref, may: string) => new Refused('kept', `The block ${ref} is kept: ${may} Nothing was changed.`);
function needText(block: Block, slot: string) {
  if (!block.slots.includes(slot)) throw new Refused('invalid', `The block ${block.ref} has no text ${JSON.stringify(slot)}. Nothing was changed.`);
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
  readonly removed: RemovedRow[] = [];
  readonly #surface: Surface;
  readonly #operation: Operation;
  readonly #used: (ref: Ref) => boolean;
  readonly #words: Words;
  readonly #changed = new Map<Ref, ChangedBlock>();
  constructor(surface: Surface, operation: Operation, used: (ref: Ref) => boolean, words: Words) {
    this.#surface = surface; this.#operation = operation; this.#used = used; this.#words = words;
    this.order = [...surface.order];
    this.blocks = new Map(surface.blocks);
  }
  get changed(): ChangedBlock[] {
    return [...this.#surface.order, ...this.order.filter(ref => !this.#surface.blocks.has(ref))].flatMap(ref => this.#changed.get(ref) ?? []);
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
    if (what.slot !== undefined && !noted.slots.includes(what.slot)) noted.slots.push(what.slot);
    if (what.field !== undefined && !noted.fields.includes(what.field)) noted.fields.push(what.field);
    this.blocks.set(block.ref, {...block, ...next, changedBy: this.#operation.author, at: this.#surface.revision + 1});
  }
  #note(ref: Ref): ChangedBlock {
    const noted = this.#changed.get(ref);
    if (noted !== undefined) return noted;
    const block = this.#surface.blocks.get(ref);
    let was: Was | null = null;
    if (block !== undefined) {
      const {type, value, slots, keep, priority, parent, changedBy, at} = block, {order, blocks} = this.#surface;
      const next = order[endOf(order, blocks, order.indexOf(ref))];
      was = {type, value, slots, words: Object.fromEntries(slots.map(slot => [slot, this.#words(ref, slot)])), keep, priority, parent, before: next !== undefined && blocks.get(next)?.parent === parent ? next : null, changedBy, at};
    }
    const entry: ChangedBlock = {ref, was, place: was === null ? 'made' : null, slots: [], fields: [], keep: false, priority: false};
    this.#changed.set(ref, entry);
    return entry;
  }

  run(edit: Edit): void {
    const {author} = this.#operation, byExo = author.kind === 'exo';
    if (edit.do === 'insert') { this.#insert(edit); return; }
    const block = this.at(edit.ref);
    switch (edit.do) {
      case 'text':
        needText(block, edit.slot ?? '');
        if (byExo && block.keep !== null) throw kept(edit.ref, 'only a person may change its words; you may comment on it.');
        this.#put(block, {}, {slot: edit.slot ?? ''});
        break;
      case 'value':
        if (!isName(edit.field)) throw new Refused('invalid', `${JSON.stringify(edit.field)} is no field name. Nothing was changed.`);
        if (byExo && !exoMayChange(block, edit.field)) throw kept(edit.ref, `only a person may change its ${edit.field}; you may comment on it.`);
        this.#put(block, {value: {...block.value, [edit.field]: edit.value}}, {field: edit.field});
        break;
      case 'keep':
        if (byExo && block.keep !== null && !same(block.keep.by, author)) throw kept(edit.ref, 'a person kept it, so only a person may change that.');
        this.#put(block, {keep: edit.keep === null ? null : {what: edit.keep, by: author}}, {keep: true});
        break;
      case 'remove': this.#remove(edit.ref);
    }
  }
  #insert({block: {ref, type, value, slots}, parent, before}: Extract<Edit, {do: 'insert'}>) {
    if (!isName(ref) || !Object.keys(value).every(isName) || new Set(slots).size !== slots.length || !slots.every(isSlot))
      throw new Refused('invalid', `A new block's ref, fields and texts need plain names. Nothing was changed.`);
    if (this.blocks.has(ref) || this.#surface.blocks.has(ref) || this.#used(ref))
      throw new Refused('invalid', `The ref ${ref} was used already on this surface; a new block needs a new one. Nothing was changed.`);
    if (parent !== null) this.at(parent);
    if (before !== null && this.blocks.get(before)?.parent !== parent)
      throw new Refused('place', `The block ${before} is not in that place, so nothing can go before it there. Nothing was changed.`);
    const at = before !== null ? this.order.indexOf(before) : parent !== null ? endOf(this.order, this.blocks, this.order.indexOf(parent)) : this.order.length;
    const {author} = this.#operation;
    this.order.splice(at, 0, ref);
    this.blocks.set(ref, {ref, type, value, slots, parent, priority: null, keep: null, author, changedBy: author, at: this.#surface.revision + 1, moves: []});
    this.#note(ref);
  }
  #remove(root: Ref) {
    const {author, id, time, cause} = this.#operation, at = this.order.indexOf(root), refs = this.order.slice(at, endOf(this.order, this.blocks, at));
    const held = refs.find(ref => this.at(ref).keep !== null);
    if (held !== undefined) throw kept(held, author.kind === 'exo' ? 'you may not remove it; you may comment on it.' : 'stop keeping it before you remove it.');
    for (const ref of refs) {
      const noted = this.#note(ref), {was} = noted;
      noted.place = 'removed';
      if (was === null) throw new Refused('invalid', `The block ${ref} is new in this operation, which cannot remove it too. Nothing was changed.`);
      this.removed.push({ref, how: 'removed', was, author: this.at(ref).author, by: author, time, revision: this.#surface.revision + 1, cause: cause ?? null, operation: id, root});
      this.blocks.delete(ref);
    }
    this.order.splice(at, refs.length);
  }
}
/** Where what is beneath the block at `at` ends in the reading order. */
function endOf(order: readonly Ref[], blocks: ReadonlyMap<Ref, Block>, at: number): number {
  const within = new Set<Ref | null | undefined>([order[at]]);
  let end = at + 1;
  for (let ref = order[end]; ref !== undefined && within.has(blocks.get(ref)?.parent); ref = order[++end]) within.add(ref);
  return end;
}

/**
 * Takes `operation` whole, once, or refuses it. `known.before` is the row of the same author and id, `known.used` whether
 * a removed block had a ref. `words` is asked for each text of every block it changes, as the text is in this same save.
 */
export function apply(surface: Surface, operation: Operation, known: {before: OperationRow | null; used: (ref: Ref) => boolean}, words: Words): Outcome {
  if (known.before !== null) return {ok: true, revision: known.before.revision, repeated: true, save: null};
  return decided(surface.revision, () => {
    if (operation.edits.length === 0) throw new Refused('invalid', 'An operation needs an edit. Nothing was changed.');
    const working = new Working(surface, operation, known.used, words), {id, author, time, seen, undoes, round, cause} = operation;
    for (const edit of operation.edits) working.run(edit);
    const revision = surface.revision + 1, {order, blocks, removed, changed} = working;
    return {ok: true, revision, repeated: false, save: {
      head: {format: 1, revision},
      order: order.length === surface.order.length && order.every((ref, n) => ref === surface.order[n]) ? null : order,
      blocks: [...blocks.values()].filter(block => surface.blocks.get(block.ref) !== block),
      removed,
      operation: {author, id, time, seen, revision, undoes: undoes ?? null, version: null, round: round ?? null, cause: cause ?? null, changed},
    }};
  });
}

/** Takes one accepted batch of typing in `block`'s text `slot`, and saves two rows. The host's text knows a repeated batch, so it asks once for each. */
export function typed(revision: number, block: Block | undefined, author: Author, {ref, slot}: {ref: Ref; slot: string}): {ok: true; head: Head; block: Block} | Refusal {
  return decided(revision, () => {
    if (block === undefined) throw gone(ref);
    needText(block, slot);
    if (author.kind === 'exo' && block.keep !== null) throw kept(ref, 'only a person may change its words; you may comment on it.');
    return {ok: true, head: {format: 1, revision: revision + 1}, block: {...block, changedBy: author, at: revision + 1}};
  });
}

/** How a block is written into a version; undefined while its kind has no final form yet. Plain text at the top has one. */
function componentOf({ref, type, value, slots, parent}: Block, words: Words): object | undefined {
  const plain = type === 'text' && value['as'] === 'plain' && Object.keys(value).length === 1 && slots.join() === '' && parent === null;
  return plain ? {id: ref, component: 'Text', text: words(ref, '')} : undefined;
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
    const components = order.map(ref => { const block = blocks.get(ref); return block && componentOf(block, words); });
    if (components.includes(undefined)) return answer(null, null);
    const messages = [
      {version: A2UI_VERSION, createSurface: {surfaceId: done.surface, catalogId: EXO_CATALOG}},
      {version: A2UI_VERSION, updateComponents: {surfaceId: done.surface, components: [{id: 'root', component: 'Column', children: [...order]}, ...components.flatMap(component => component ?? [])]}},
      {version: A2UI_VERSION, updateDataModel: {surfaceId: done.surface, path: '/', value: {}}},
    ];
    try { checkPageMessages(messages); } catch (error) { throw new Refused('invalid', error instanceof Error ? error.message : String(error)); }
    return answer(name, {id: name, revision, author, time, messages});
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBlock = (row: unknown): row is Block => isRecord(row) && typeof row['ref'] === 'string' && typeof row['type'] === 'string' && isRecord(row['value'])
  && Array.isArray(row['slots']) && row['slots'].every(slot => typeof slot === 'string') && (row['parent'] === null || typeof row['parent'] === 'string')
  && (row['keep'] === null || isRecord(row['keep'])) && isRecord(row['author']) && isRecord(row['changedBy']) && Array.isArray(row['moves']);
type Read<T> = T | {ok: false; reason: string};
const unreadable = (reason: string) => ({ok: false as const, reason: `This surface's saved work cannot be read: ${reason}.`});
/** The working revision in a saved head row; undefined is no row, a surface nothing was written on. */
function readHead(head: unknown): Read<{ok: true; revision: number}> {
  if (head === undefined) return {ok: true, revision: 0};
  if (!isRecord(head) || head['format'] !== 1) return unreadable('its format is not one this version reads');
  const {revision} = head;
  return typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0 ? {ok: true, revision} : unreadable('its revision is no whole number');
}
function readBlock(row: unknown): Read<{ok: true; block: Block}> {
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
  return {ok: true, surface: {revision: head.revision, order: refs, blocks}};
}
