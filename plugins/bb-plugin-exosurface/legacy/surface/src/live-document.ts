// The live surface document (docs/adr/0008-one-live-page.md): the only authority for live work on a surface in Pi Roam.
// It holds the blocks by stable ref, their order, Keep, the working revision, the operations taken and which versions
// were recorded. It decides; its host saves. No host, store or screen is imported here.
//
// A block's words are not here. The host keeps each as a shared text, named by ref and slot ('' is the block's main
// words), and saves a change of words in one commit with the change this module makes. So every function works on the
// document it is given, in place: a refusal leaves it exactly as it was.
//
// A block's type and value are opaque: refs, order, Keep, the revision and versions never read them. Two places know
// types: `exoMayChange` (what Keep leaves open) and `COMPONENTS` (how a type is written into a version).
import {checkPageMessages} from '../../../src/page-schema.ts';
import {A2UI_VERSION} from '../../../src/page-messages.ts';
import {EXO_CATALOG} from './exo-catalog.ts';

export type Ref = string;
/** Who acts, as the host authenticated them; never taken from what they send. */
export interface Author {kind: 'person' | 'exo'; id: string}
type Json = null | boolean | number | string | Json[] | {[key: string]: Json};
/** What a new block starts as. `slots` names the texts it has: '' its main words, any other a cell or an input's words. */
interface NewBlock {ref: Ref; type: string; value: Record<string, Json>; slots: string[]}
export interface Block extends NewBlock {
  /** The block it sits under; null at the top. */
  parent: Ref | null;
  keep: {what: 'words' | 'value'; by: Author} | null;
  author: Author;
  changedBy: Author;
  /** The working revision of its last change. */
  at: number;
}
/** What one edit changed, and from what: enough to reverse it. Removed blocks themselves are in `removed`. */
type Changed =
  | {did: 'text'; ref: Ref; slot: string; old: string; new: string}
  /** `was` is null when the field was not there. */
  | {did: 'value'; ref: Ref; field: string; was: {value: Json} | null}
  | {did: 'keep'; ref: Ref; was: Block['keep']}
  | {did: 'insert'; ref: Ref}
  /** `refs[0]` stood under `parent`, before its sibling `before`; the others beneath it, in reading order. */
  | {did: 'remove'; refs: Ref[]; parent: Ref | null; before: Ref | null};
/** One saved document: plain JSON, so a host can store it as it is. */
export interface LiveDocument {
  format: 1;
  /** Advances once per accepted operation, live typing included; 0 is a surface nothing was written on. */
  revision: number;
  /** Reading order: a block, then everything beneath it, then its next sibling. */
  order: Ref[];
  blocks: Record<Ref, Block>;
  /** Removed blocks. Their refs are never used again. */
  removed: Record<Ref, Block>;
  /** Every operation taken, by author and id, so a repeat is known however late it comes. */
  taken: Record<string, {revision: number; version: string | null; changed: Changed[]}>;
  versions: {id: string; revision: number}[];
}
export type Edit =
  /** Exact words, once in the text now. The host changes them; this module rules whether the author may. */
  | {do: 'text'; ref: Ref; slot?: string; old: string; new: string}
  | {do: 'value'; ref: Ref; field: string; value: Json}
  /** Puts the block under `parent`, before its child `before`; null is the last place there. */
  | {do: 'insert'; block: NewBlock; parent: Ref | null; before: Ref | null}
  /** Removes the block and everything beneath it. */
  | {do: 'remove'; ref: Ref}
  | {do: 'keep'; ref: Ref; keep: 'words' | 'value' | null};
/** All of `edits` or none. The author's side makes `id` and sends the same one on every retry. */
export interface Operation {id: string; author: Author; edits: readonly Edit[]}
interface Refusal {ok: false; code: 'kept' | 'gone' | 'place' | 'invalid'; say: string; revision: number}
interface Taken {ok: true; revision: number; repeated: boolean}
export type Outcome = Taken | Refusal;
/** One immutable complete version: an A2UI 1.0 snapshot in Exo's catalog. Keeps are beside the document, never in it. */
interface Version {id: string; revision: number; messages: object[]}
/** `version` is null when this call recorded none: a repeat, or nothing changed since the version `id`. */
export type Finished = (Taken & {id: string; version: Version | null}) | Refusal;

export const emptyDocument = (): LiveDocument => ({format: 1, revision: 0, order: [], blocks: {}, removed: {}, taken: {}, versions: []});

class Refused extends Error {
  readonly code: Refusal['code'];
  constructor(code: Refusal['code'], say: string) { super(say); this.code = code; }
}
/** A name safe as an object key and as an A2UI component id ('root' is the page's own). */
const NAME = /^[a-zA-Z0-9_-]{1,80}$/;
const RESERVED = new Set(['root', '__proto__', 'constructor', 'prototype']);
const isName = (name: string) => NAME.test(name) && !RESERVED.has(name);
const own = <T>(record: Record<string, T>, key: string): T | undefined => Object.hasOwn(record, key) ? record[key] : undefined;
/** A copy that shares nothing with what a host may take back. */
const copied = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const same = (a: Author, b: Author) => a.kind === b.kind && a.id === b.id;

/** The fields of a type that Exo may still change once its words are kept. Text has none. */
const OPEN_UNDER_KEEP: Record<string, readonly string[]> = {};
/** Whether Keep lets Exo change `field` of `block`'s value. The one rule that reads a type for Keep. */
export function exoMayChange(block: Pick<Block, 'type' | 'keep'> | undefined, field: string): boolean {
  if (block === undefined) return false;
  if (block.keep === null) return true;
  return block.keep.what === 'words' && (own(OPEN_UNDER_KEEP, block.type) ?? []).includes(field);
}

function blockAt(document: LiveDocument, ref: Ref): Block {
  const block = own(document.blocks, ref);
  if (block === undefined) throw new Refused('gone', `The block ${ref} is not on this surface. Nothing was changed.`);
  return block;
}
const kept = (ref: Ref, may: string) => new Refused('kept', `The block ${ref} is kept: ${may} Nothing was changed.`);
function textAt(block: Block, slot: string) {
  if (!block.slots.includes(slot)) throw new Refused('invalid', `The block ${block.ref} has no text ${JSON.stringify(slot)}. Nothing was changed.`);
}

/** Where what is beneath the block at `at` ends in the reading order. */
function endOf(document: LiveDocument, at: number): number {
  const within = new Set<Ref | null>([document.order[at] ?? null]);
  let end = at + 1;
  for (; end < document.order.length; end++) {
    const ref = document.order[end] ?? '';
    if (!within.has(blockAt(document, ref).parent)) break;
    within.add(ref);
  }
  return end;
}

function change(document: LiveDocument, author: Author, edit: Edit, revision: number): Changed {
  if (edit.do === 'insert') {
    const {ref, type, value, slots} = edit.block;
    if (!isName(ref) || !Object.keys(value).every(isName) || new Set(slots).size !== slots.length || !slots.every(slot => slot === '' || isName(slot)))
      throw new Refused('invalid', `A new block's ref, fields and texts need plain names. Nothing was changed.`);
    if (own(document.blocks, ref) !== undefined || own(document.removed, ref) !== undefined)
      throw new Refused('invalid', `The ref ${ref} was used already on this surface; a new block needs a new one. Nothing was changed.`);
    const {parent, before} = edit;
    if (parent !== null) blockAt(document, parent);
    if (before !== null && own(document.blocks, before)?.parent !== parent)
      throw new Refused('place', `The block ${before} is not in that place, so nothing can go before it there. Nothing was changed.`);
    const at = before !== null ? document.order.indexOf(before) : parent !== null ? endOf(document, document.order.indexOf(parent)) : document.order.length;
    document.order.splice(at, 0, ref);
    document.blocks[ref] = {ref, type, value, slots, parent, keep: null, author: {...author}, changedBy: {...author}, at: revision};
    return {did: 'insert', ref};
  }
  const block = blockAt(document, edit.ref), byExo = author.kind === 'exo';
  let did: Changed;
  switch (edit.do) {
    case 'text':
      textAt(block, edit.slot ?? '');
      if (byExo && block.keep !== null) throw kept(edit.ref, 'only a person may change its words; you may comment on it.');
      did = {did: 'text', ref: edit.ref, slot: edit.slot ?? '', old: edit.old, new: edit.new};
      break;
    case 'value': {
      if (!isName(edit.field)) throw new Refused('invalid', `${JSON.stringify(edit.field)} is no field name. Nothing was changed.`);
      if (byExo && !exoMayChange(block, edit.field)) throw kept(edit.ref, `only a person may change its ${edit.field}; you may comment on it.`);
      const was = own(block.value, edit.field);
      did = {did: 'value', ref: edit.ref, field: edit.field, was: was === undefined ? null : {value: copied(was)}};
      block.value[edit.field] = edit.value;
      break;
    }
    case 'remove': {
      const at = document.order.indexOf(edit.ref), end = endOf(document, at), refs = document.order.slice(at, end);
      const held = refs.find(ref => blockAt(document, ref).keep !== null);
      if (held !== undefined) throw kept(held, byExo ? 'you may not remove it; you may comment on it.' : 'stop keeping it before you remove it.');
      const next = document.order[end];
      did = {did: 'remove', refs, parent: block.parent, before: next !== undefined && blockAt(document, next).parent === block.parent ? next : null};
      for (const ref of refs) {
        document.removed[ref] = {...copied(blockAt(document, ref)), changedBy: {...author}, at: revision};
        Reflect.deleteProperty(document.blocks, ref);
      }
      document.order.splice(at, refs.length);
      return did;
    }
    case 'keep':
      if (byExo && block.keep !== null && !same(block.keep.by, author)) throw kept(edit.ref, 'a person kept it, so only a person may change that.');
      did = {did: 'keep', ref: edit.ref, was: copied(block.keep)};
      block.keep = edit.keep === null ? null : {what: edit.keep, by: {...author}};
  }
  block.changedBy = {...author};
  block.at = revision;
  return did;
}

const receiptOf = (author: Author, id: string) => JSON.stringify([author.kind, author.id, id]);
function decided<T>(document: LiveDocument, decide: () => T): T | Refusal {
  try { return decide(); } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return {ok: false, code: error.code, say: error.message, revision: document.revision};
  }
}

/** Takes `operation` whole, once, or refuses it. */
export function apply(document: LiveDocument, operation: Operation): Outcome {
  const receipt = receiptOf(operation.author, operation.id), before = own(document.taken, receipt);
  if (before !== undefined) return {ok: true, revision: before.revision, repeated: true};
  return decided(document, () => {
    if (operation.edits.length === 0) throw new Refused('invalid', 'An operation needs an edit. Nothing was changed.');
    const revision = document.revision + 1;
    const run = (on: LiveDocument) => operation.edits.map(edit => change(on, operation.author, edit, revision));
    // On a copy first: a refusal of the last edit must not leave the first one behind.
    run(copied(document));
    const changed = run(document);
    document.revision = revision;
    document.taken[receipt] = {revision, version: null, changed};
    return {ok: true, revision, repeated: false};
  });
}

/** Takes one accepted batch of a person's typing. The host's text knows a repeated batch, so it calls this once for each. */
export function typed(document: LiveDocument, author: Author, ref: Ref, slot: string): Outcome {
  return decided(document, () => {
    change(document, author, {do: 'text', ref, slot, old: '', new: ''}, document.revision + 1);
    return {ok: true, revision: ++document.revision, repeated: false};
  });
}

/** How each type is written into a version, from its block and its words by slot. */
const COMPONENTS: Record<string, (block: Block, words: (slot: string) => string) => object> = {
  text: (block, words) => ({id: block.ref, component: 'Text', text: words('')}),
};

/** Records the finished change `done.id`: one version of the surface now, or none when nothing changed since the last. */
export function finish(document: LiveDocument, done: {id: string; author: Author; surface: string}, words: (ref: Ref, slot: string) => string): Finished {
  const receipt = receiptOf(done.author, done.id), before = own(document.taken, receipt), {revision} = document;
  if (before !== undefined && before.version !== null) return {ok: true, revision: before.revision, repeated: true, id: before.version, version: null};
  return decided(document, () => {
    if (before !== undefined) throw new Refused('invalid', `The id ${done.id} was used for another act. Nothing was recorded.`);
    const last = document.versions.at(-1);
    if (last?.revision === revision) {
      document.taken[receipt] = {revision, version: last.id, changed: []};
      return {ok: true, revision, repeated: false, id: last.id, version: null};
    }
    const components = document.order.map(ref => {
      const block = blockAt(document, ref), component = own(COMPONENTS, block.type);
      if (component === undefined) throw new Refused('invalid', `A version cannot hold a block of type ${block.type} yet (${ref}). Nothing was recorded.`);
      if (block.parent !== null) throw new Refused('invalid', `A version cannot hold a block beneath a ${blockAt(document, block.parent).type} yet (${ref}). Nothing was recorded.`);
      return component(block, slot => words(ref, slot));
    });
    const messages = [
      {version: A2UI_VERSION, createSurface: {surfaceId: done.surface, catalogId: EXO_CATALOG}},
      {version: A2UI_VERSION, updateComponents: {surfaceId: done.surface, components: [{id: 'root', component: 'Column', children: [...document.order]}, ...components]}},
      {version: A2UI_VERSION, updateDataModel: {surfaceId: done.surface, path: '/', value: {}}},
    ];
    try { checkPageMessages(messages); } catch (error) { throw new Refused('invalid', error instanceof Error ? error.message : String(error)); }
    const id = `v${String(document.versions.length + 1)}`;
    document.versions.push({id, revision});
    document.taken[receipt] = {revision, version: id, changed: []};
    return {ok: true, revision, repeated: false, id, version: {id, revision, messages}};
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
/** What is wrong with a stored document, or null. */
function wrong(raw: unknown): string | null {
  if (!isRecord(raw) || raw['format'] !== 1) return 'its format is not one this version reads';
  const {revision, order, blocks, removed, taken, versions} = raw;
  if (!isCount(revision)) return 'its revision is no whole number';
  if (!isRecord(blocks) || !isRecord(removed) || !isRecord(taken) || !Array.isArray(versions)) return 'a part of it is missing';
  if (!Array.isArray(order) || new Set(order).size !== order.length) return 'its order names a block twice or is missing';
  for (const ref of order) if (typeof ref !== 'string' || !Object.hasOwn(blocks, ref)) return `its order names ${String(ref)}, which it does not hold`;
  for (const [ref, block] of [...Object.entries(blocks), ...Object.entries(removed)])
    if (!isRecord(block) || block['ref'] !== ref || typeof block['type'] !== 'string' || !isRecord(block['value']) || !Array.isArray(block['slots']) || !(block['keep'] === null || isRecord(block['keep']))) return `the block ${ref} is not whole`;
  // Every block follows its parent, so walking up from one always ends.
  const seen = new Set<unknown>([null]);
  for (const ref of order as Ref[]) {
    const block = blocks[ref];
    if (!isRecord(block) || !seen.has(block['parent'])) return `its order puts ${ref} before the block it is under`;
    seen.add(ref);
  }
  const lost = Object.keys(blocks).find(ref => !seen.has(ref));
  if (lost !== undefined) return `the block ${lost} has no place in its order`;
  for (const version of versions) if (!isRecord(version) || typeof version['id'] !== 'string' || !isCount(version['revision'])) return 'its list of versions is not whole';
  return null;
}
/** A saved document read back. `undefined` is nothing saved yet: an empty surface. Anything else that is not whole is an error. */
export function readDocument(raw: unknown): {ok: true; document: LiveDocument} | {ok: false; reason: string} {
  if (raw === undefined) return {ok: true, document: emptyDocument()};
  const reason = wrong(raw);
  return reason === null ? {ok: true, document: raw as LiveDocument} : {ok: false, reason: `This surface's saved work cannot be read: ${reason}.`};
}
