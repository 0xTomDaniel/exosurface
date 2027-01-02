// A live surface read by section, for Exo: the section a block is in, an index of them all, and search. It takes the blocks
// as a read gives them, in reading order with their words, and keeps nothing. A section is a heading and what moves with
// it (live-moves.ts); what stands before the first heading is the opening content, whose ref is null.
// What is read for Exo comes in parts: each fits a budget of letters and says where to go on (`Part`). A kept version is read
// so too, from the messages it is stored as.
// The translation is written for Pi Roam's server and page, whose project has this library; this one's stops at ES2022.
/// <reference lib="es2024.collection" />
import {createHash} from 'node:crypto';
import {z} from 'zod/v4';
import {headingLevel, sectionEnd} from './live-moves.ts';
import type {Shown as LiveBlock} from './live-document.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';
import {blocksOf, type SurfacePage} from '../../../../roam-plugin-exosurface/editor/surface-page.ts';
import {excerptOf, soughtIn} from '../../../../roam-plugin-exosurface/excerpt.ts';

/** What reading takes of a block: a version has no more of one. */
type Shown = Pick<LiveBlock, 'ref' | 'type' | 'value' | 'parent' | 'slots' | 'words' | 'keep' | 'priority' | 'typed' | 'other'>;

/** `group`: kept as one with the others of that name. `open`: a line of it that Exo may write in. */
interface KeepRule {ref: Ref; keep: 'words' | 'value'; by: 'person' | 'exo'; group?: string; open?: 'always' | 'untyped'}
/** `path` is the headings' words, the outermost first, its own last. `keep`: what is kept in it, and around it. */
export interface Section {ref: Ref | null; path: string[]; blocks: Shown[]; keep: KeepRule[]}
/** `level` is the heading's, 0 for the opening content, which has a row when there is any. */
export interface IndexRow {ref: Ref | null; path: string[]; level: number; /** The newest change that `startPart` was given of someone in it, not in a section inside it. */ changed?: {by: string; at: string}}
/** A change by someone else on the block `ref`, `at` as it is to be read. `was`: where it stood, for one that is gone or went elsewhere. */
export interface OthersChange {ref: Ref; was?: {parent: Ref | null; before: Ref | null}; by: string; at: string}
/** A text with the words in it. No `slot`: they are in what the block's value shows. */
export interface Match {ref: Ref; slot?: string; section: Ref | null; path: string[]; excerpt: string}

const isExample = ({value}: Shown) => value['example'] === true;

/** Where every block of a surface belongs. A heading inside an example is none. */
class Sections {
  readonly #blocks: ReadonlyMap<Ref, Shown>;
  readonly #under = new Map<Ref | null, Shown[]>();
  /** The innermost section of each block; a heading's is its own. */
  readonly #home = new Map<Ref, Ref | null>();
  /** Of each heading that makes a section, the one around it. */
  readonly #outer = new Map<Ref, Ref | null>();
  constructor(blocks: readonly Shown[]) {
    this.#blocks = new Map(blocks.map(block => [block.ref, block]));
    for (const block of blocks) {
      const siblings = this.#under.get(block.parent);
      if (siblings === undefined) this.#under.set(block.parent, [block]); else siblings.push(block);
    }
    this.#place(null, null, false);
  }
  #children(parent: Ref | null): Shown[] { return this.#under.get(parent) ?? []; }
  #place(parent: Ref | null, around: Ref | null, inExample: boolean): void {
    const siblings = this.#children(parent);
    for (const {ref} of siblings) this.#home.set(ref, around);
    // An inner heading comes after the one it is under, so the last to claim a block is its innermost.
    if (!inExample) for (const [at, block] of siblings.entries()) {
      if (headingLevel(block) === null) continue;
      this.#outer.set(block.ref, this.homeOf(block.ref) ?? null);
      for (const {ref} of siblings.slice(at, sectionEnd(siblings, at))) this.#home.set(ref, block.ref);
    }
    for (const block of siblings) this.#place(block.ref, this.homeOf(block.ref) ?? null, inExample || isExample(block));
  }
  #whole(block: Shown): Shown[] { return [block, ...this.#children(block.ref).flatMap(child => this.#whole(child))]; }
  /** Undefined for a block that is not there. */
  homeOf(ref: Ref): Ref | null | undefined { return this.#home.get(ref); }
  /** The section of the place under `parent` just before its child `before`, null for its end; undefined when either is gone. */
  homeAt({parent, before}: {parent: Ref | null; before: Ref | null}): Ref | null | undefined {
    const siblings = this.#children(parent), at = before === null ? siblings.length : siblings.findIndex(({ref}) => ref === before);
    if (at === -1 || (parent !== null && !this.#blocks.has(parent))) return undefined;
    const last = siblings[at - 1];
    return last !== undefined ? this.homeOf(last.ref) : parent === null ? null : this.homeOf(parent);
  }
  path(section: Ref | null): string[] {
    const path: string[] = [];
    for (let at = section; at !== null; at = this.#outer.get(at) ?? null) path.unshift(this.#blocks.get(at)?.words[''] ?? '');
    return path;
  }
  section(ref: Ref | null): Section {
    const heading = ref === null ? undefined : this.#blocks.get(ref), siblings = this.#children(heading?.parent ?? null);
    const at = heading === undefined ? 0 : siblings.indexOf(heading);
    const own = heading === undefined ? siblings.filter(block => this.homeOf(block.ref) === null) : siblings.slice(at, sectionEnd(siblings, at));
    const blocks = own.flatMap(block => this.#whole(block)), holding: Shown[] = [];
    for (let above = heading?.parent ?? null; above !== null; above = holding[0]?.parent ?? null) {
      const block = this.#blocks.get(above);
      if (block === undefined) break;
      holding.unshift(block);
    }
    const keep = [...holding, ...blocks].flatMap(block => {
      if (block.keep === null) return [];
      const {what, by, ...group} = block.keep;
      return [{ref: block.ref, keep: what, by: by.kind, ...group}];
    });
    return {ref, path: this.path(ref), blocks, keep};
  }
  index(): IndexRow[] {
    const opening = this.#children(null).some(({ref}) => this.homeOf(ref) === null);
    const headings = [...this.#blocks.values()].filter(({ref}) => this.#outer.has(ref));
    return [...opening ? [{ref: null, path: [], level: 0}] : [], ...headings.map(block => ({ref: block.ref, path: this.path(block.ref), level: headingLevel(block) ?? 0}))];
  }
}

/** What a turn of Exo's starts with: the section `ref` is in, null without one or when that block is gone, and every section there is. */
export function contextOf(blocks: readonly Shown[], ref?: Ref): {section: Section | null; index: IndexRow[]} {
  const sections = new Sections(blocks), home = ref === undefined ? undefined : sections.homeOf(ref);
  return {section: home === undefined ? null : sections.section(home), index: sections.index()};
}
/** The section `ref` is in, a heading's own, or for null the opening content; null when that block is not there. */
export function sectionOf(blocks: readonly Shown[], ref: Ref | null): Section | null {
  const sections = new Sections(blocks), home = ref === null ? null : sections.homeOf(ref);
  return home === undefined ? null : sections.section(home);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** A cell or an input's value as it is read: a time, a state, words, or a number as it was spelled, else with its unit. */
function spelled(cell: unknown): string[] {
  if (!isRecord(cell)) return [];
  const {time, state, words, number, unit, as} = cell, said = as ?? words ?? time ?? state;
  if (typeof said === 'string') return [said];
  if (typeof number !== 'number') return [];
  const of = typeof unit === 'string' ? unit : '';
  return [of === '$' ? `$${String(number)}` : `${String(number)}${of === '' || of.startsWith('%') ? '' : ' '}${of}`];
}
/** What a block shows beside its texts. */
function valuesOf({type, value}: Shown): string[] {
  if (type === 'item') return isRecord(value['fields']) ? Object.values(value['fields']).flatMap(spelled) : [];
  if (type !== 'input') return [];
  return spelled(value['holds'] === 'time' ? {time: value['value']} : value['holds'] === 'number' ? {...value, number: value['value']} : null);
}

/** Every text and value that has `words` in it, upper and lower case alike, in reading order: one match each. */
export function search(blocks: readonly Shown[], words: string): Match[] {
  const sections = new Sections(blocks), sought = soughtIn(words);
  return blocks.flatMap((block): Match[] => {
    const {ref, slots} = block, section = sections.homeOf(ref) ?? null;
    const texts: {slot?: string; text: string}[] = [...slots.map(slot => ({slot, text: block.words[slot] ?? ''})), ...valuesOf(block).map(text => ({text}))];
    return texts.flatMap(({text, ...slot}) => {
      const found = sought.exec(text);
      return found === null ? [] : [{ref, ...slot, section, path: sections.path(section), excerpt: excerptOf(text, found.index, found[0].length)}];
    });
  });
}

/** The letters of `value` as Exo gets it: JSON, in which a turn writes "<" as an escape (dispatch.ts). */
const written = (value: unknown): number => JSON.stringify(value).replaceAll('<', '\\u003c').length;

/** The fewest letters a part can be asked for: what goes with one block and a piece of its words fits. */
export const LEAST = 4_000;
/** Letters of a part that are left for what stands around its rows: the revision, the section's ref and `next`. */
const FRAME = 700;
/** A block's value with more letters than this is cut with its words when the block is. */
const LONG_VALUE = 1_000;

/** A surface as one save, or one version, has it. */
export interface Saved {revision: number; blocks: readonly Shown[]; /** Which version of which surface it is; none for the surface as it is now. */ version?: {surface: string; id: string}}
/** How much to read, and where to go on: the `next` of the part before. */
export interface Place {letters: number; after?: string | undefined}
/**
 * `next` is null when nothing is left. `revision` is that of the read's first part, in each part, and `changed` says that the
 * surface has changed since: so a change made with it is refused where someone else was at a block meanwhile, read or not.
 */
type Part<Rows> = ({ok: true; revision: number; next: string | null; changed?: true} & Rows) | {ok: false; reason: string};
/**
 * A block as Exo reads it. With `cut` it is one piece: `words` has the letters `from` to `to` of all its texts one after the
 * other, each text counted one longer than it is, and the pieces joined text by text are the block. A long value then
 * comes first, as the JSON it is written in, in `valueText`.
 */
export interface BlockRead {ref: Ref; type: string; value?: Shown['value']; valueText?: string; parent: Ref | null; /** None is not said. */ priority?: NonNullable<Shown['priority']>; words: Record<string, string>; cut?: {from: number; to: number; of: number}}
/** One part of a section. `keep`: the rules of its blocks, and of the nearest kept blocks around them. */
export interface SectionPart {ref: Ref | null; path: string[]; keep: KeepRule[]; blocks: BlockRead[]}

/** What is read, in order: the rows of one block after another. `name` tells one such read from every other. `sizeOf`: how much there is to give of a block, letters or rows. */
interface Run<Row> {name: string; order: readonly Shown[]; rows: readonly Row[]; sizeOf: (block: Shown) => number}
/** `more`: how many of the block's rows are given with this one, 0 for all. */
interface RowOf {ref: Ref | null; more: number}
const count = z.number().int().min(0);
/** The read's name, the revision of its first part and of its latest, the last block given, null for none, and how much of it when not all. */
const CursorFields = z.tuple([z.string(), count, count, z.string().nullable(), count]);
interface Cursor {name: string; first: number; seen: number; last: Ref | null; given: number}

const nextOf = ({name, first, seen, last, given}: Cursor) => Buffer.from(JSON.stringify([name, first, seen, last, given])).toString('base64url');
/** Null for what `nextOf` did not write. */
function cursorOf(next: string): Cursor | null {
  let read: unknown;
  try { read = JSON.parse(Buffer.from(next, 'base64url').toString()); } catch { return null; }
  const fields = CursorFields.safeParse(read);
  if (!fields.success) return null;
  const [name, first, seen, last, given] = fields.data, cursor = {name, first, seen, last, given};
  return nextOf(cursor) === next ? cursor : null;
}
const ANEW = 'Read again without `after`.';
const OTHER_READ = {ok: false, reason: `This \`after\` belongs to another read. ${ANEW}`} as const;

/** The rows of `run` that are left after the cursor, and how much of the first one's block is given; or why reading cannot go on. */
function leftOf<Row extends RowOf>({order, rows, sizeOf}: Run<Row>, cursor: Cursor, {revision, blocks}: Saved): {ok: true; rows: readonly Row[]; given: number} | {ok: false; reason: string} {
  if (cursor.first > cursor.seen || cursor.seen > revision) return OTHER_READ;
  if (cursor.last === null) return cursor.given === 0 ? {ok: true, rows, given: 0} : OTHER_READ;
  const at = new Map(order.map(({ref}, n) => [ref, n])), here = at.get(cursor.last), last = order[here ?? -1];
  if (here === undefined || last === undefined) {
    const isThere = blocks.some(({ref}) => ref === cursor.last);
    return {ok: false, reason: `The block ${cursor.last}, the last one you were given, ${isThere ? 'is no longer in what you read' : 'is gone'}. ${ANEW}`};
  }
  // Of a block that changed since, what was given is no longer a piece of it: it begins again.
  const given = Math.max(last.typed, last.other) > cursor.seen ? 0 : cursor.given;
  if (given > 0 && given >= sizeOf(last)) return OTHER_READ;
  const isLeft = ({ref}: Row) => { const place = ref === null ? -1 : at.get(ref) ?? -1; return place > here || (place === here && cursor.given > 0); };
  return {ok: true, rows: rows.filter(isLeft), given};
}

/**
 * Where the longest piece of `text` from `from` on ends that is written in `room` letters. Never inside a letter of two
 * units: JSON writes half of one longer than all of it, so where the half fits the whole does.
 */
function endWithin(text: string, from: number, room: number): number {
  let end = from, over = Math.min(text.length, from + Math.max(0, room)) + 1;
  while (over - end > 1) {
    const half = Math.floor((end + over) / 2);
    if (written(text.slice(from, half)) - 2 <= room) end = half; else over = half;
  }
  return end;
}

/** The texts of a block one after the other as its pieces give them, a long value first, and their letters, each text counted one longer. */
function textsOf({value, words}: Shown): {isLong: boolean; texts: {slot: string | null; text: string}[]; of: number} {
  const isLong = written(value) > LONG_VALUE;
  const texts = [...isLong ? [{slot: null, text: JSON.stringify(value)}] : [], ...Object.entries(words).map(([slot, text]) => ({slot, text}))];
  return {isLong, texts, of: texts.reduce((sum, {text}) => sum + text.length + 1, 0)};
}
const priorityOf = ({priority}: Shown): Pick<BlockRead, 'priority'> => priority === null ? {} : {priority};
const readOf = (block: Shown): BlockRead => { const {ref, type, value, parent, words} = block; return {ref, type, value, parent, ...priorityOf(block), words}; };
/** The piece of a block from `from` on that is written in `room` letters. */
function pieceOf(block: Shown, from: number, room: number): BlockRead & {cut: {from: number; to: number; of: number}} {
  const {ref, type, value, parent} = block, {isLong, texts, of} = textsOf(block);
  const piece = {ref, type, ...isLong ? {} : {value}, parent, ...priorityOf(block), words: {} as Record<string, string>, cut: {from, to: from, of}};
  let left = room - written({...piece, cut: {from: of, to: of, of}}), start = 0;
  for (const {slot, text} of texts) {
    const at = piece.cut.to - start;
    start += text.length + 1;
    if (at > text.length) continue;
    left -= written(slot ?? 'valueText') + 4;
    const end = endWithin(text, at, left), given = text.slice(at, end);
    if (left < 0 || (end === at && at < text.length)) break;
    if (slot === null) Object.assign(piece, {valueText: given}); else piece.words[slot] = given;
    left -= written(given) - 2;
    piece.cut.to += given.length;
    if (end < text.length) break;
    piece.cut.to++;
  }
  return piece;
}

/** `path` in `room` letters: a long heading is shortened, and of a deep path the middle left out, each with "…" in its place. */
function pathWithin(path: readonly string[], room: number): string[] {
  for (const most of [160, 80, 40, 20]) {
    const short = path.map(words => {
      const isInside = /^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(words.slice(most - 1, most + 1));
      return words.length > most ? `${words.slice(0, isInside ? most - 1 : most)}…` : words;
    });
    for (const one of [short, [...short.slice(0, 1), '…', ...short.slice(-1)]]) if (written(one) <= room) return one;
  }
  return ['…'];
}

/** The rules of Keep that hold for a block: its own, and of each kind the nearest one around it, the outermost first. */
function rulesOn(blocks: ReadonlyMap<Ref, Shown>, block: Shown): KeepRule[] {
  const nearest = new Map<string, KeepRule>();
  for (let at: Shown | undefined = block; at !== undefined; at = at.parent === null ? undefined : blocks.get(at.parent)) {
    if (at.keep === null) continue;
    const {what, by: {kind}, ...group} = at.keep, name = at === block ? '' : `${what} ${kind}`;
    if (!nearest.has(name)) nearest.set(name, {ref: at.ref, keep: what, by: kind, ...group});
  }
  return [...nearest.values()].reverse();
}

/** One part as it is filled, in `room` letters of the budget's `letters`. */
class Filling {
  readonly #saved: Saved;
  readonly #blocks: ReadonlyMap<Ref, Shown>;
  /** The letters a part with the whole budget has more than this one. */
  readonly #beyond: number;
  #left: number;
  #isEmpty = true;
  #cursor: Cursor | null;
  /** The revision of the read's first part. */
  readonly revision: number;
  next: string | null = null;
  constructor(saved: Saved, {letters, after}: Place, room = letters) {
    if (Math.min(letters, room) < LEAST) throw new RangeError(`A part has at least ${String(LEAST)} letters.`);
    this.#saved = saved;
    this.#blocks = new Map(saved.blocks.map(block => [block.ref, block]));
    this.#beyond = letters - room;
    this.#left = room - FRAME;
    this.#cursor = after === undefined ? null : cursorOf(after) ?? {name: '', first: 0, seen: 0, last: null, given: 0};
    this.revision = this.#cursor?.first ?? saved.revision;
  }
  /** Whether reading goes on in one of `runs`, by name. */
  goesOnIn(...names: string[]): boolean { return this.#cursor === null || names.some(name => this.#cursor?.name === this.#nameOf(name)); }
  /** A read of a version is another read than the same one of the surface now, of another version or of another surface. */
  #nameOf(name: string): string {
    const {version} = this.#saved;
    return version === undefined ? name : `version ${version.surface} ${version.id} ${name}`;
  }
  /** Takes letters for something that is there whatever else is. */
  spend(value: unknown): void { this.#left -= written(value); }
  get left(): number { return this.#left; }
  get changed(): {changed?: true} { return this.revision === this.#saved.revision ? {} : {changed: true}; }
  /** Puts in the rows of `run` that have room, after those of the runs before it. Answers why not when reading cannot go on. */
  take<Row extends RowOf>(run: Run<Row>, put: (row: Row) => void): string | null {
    return this.#fill(run, (row, given) => {
      if (row.more > 0 && row.more <= given) return row.more;
      const cost = written(row) + 1;
      if (cost > this.#left) return null;
      this.#left -= cost;
      this.#isEmpty = false;
      put(row);
      return row.more;
    });
  }
  /** As `take`, for blocks with their rules of Keep: one that no part could hold is cut inside. Ends before the first block of `until`, as if that had no room. */
  takeBlocks(name: string, blocks: readonly Shown[], into: {blocks: BlockRead[]; keep: KeepRule[]}, until?: ReadonlySet<Ref | null>): string | null {
    const known = new Set<Ref>();
    return this.#fill({name, order: blocks, rows: blocks.map(block => ({ref: block.ref, more: 0, block})), sizeOf: block => textsOf(block).of}, ({block}, given) => {
      if (until?.has(block.ref) === true) return null;
      const rules = rulesOn(this.#blocks, block).filter(rule => !known.has(rule.ref)), ruled = rules.reduce((sum, rule) => sum + written(rule) + 1, 0);
      const whole = readOf(block), cost = written(whole) + 1, room = this.#left - ruled;
      const isCut = given > 0 || (this.#isEmpty && cost > room + this.#beyond);
      if (!isCut && cost > room) return null;
      const read = isCut ? pieceOf(block, given, room - 1) : whole;
      this.#isEmpty = false;
      into.blocks.push(read);
      into.keep.push(...rules);
      for (const rule of rules) known.add(rule.ref);
      this.#left -= ruled + written(read) + 1;
      return read.cut === undefined || read.cut.to === read.cut.of ? 0 : read.cut.to;
    });
  }
  /** `use` puts in one row, of whose block so much is given, and answers how much then is, 0 for all, or null when it has no room. */
  #fill<Row extends RowOf>(run: Run<Row>, use: (row: Row, given: number) => number | null): string | null {
    const cursor = this.#cursor, name = this.#nameOf(run.name);
    if (this.next !== null || (cursor !== null && cursor.name !== name)) return null;
    this.#cursor = null;
    const left = cursor === null ? {ok: true as const, rows: run.rows, given: 0} : leftOf(run, cursor, this.#saved);
    if (!left.ok) return left.reason;
    let last: Pick<Cursor, 'last' | 'given'> = {last: cursor?.last ?? null, given: cursor?.given ?? 0}, {given} = left;
    const first = left.rows[0]?.ref;
    for (const row of left.rows) {
      if (row.ref !== first) given = 0;
      const now = use(row, given);
      if (now !== null) last = {last: row.ref, given: now};
      if (now === null || (now > 0 && row.more === 0)) {
        this.next = nextOf({name, first: this.revision, seen: this.#saved.revision, ...last});
        return null;
      }
    }
    return null;
  }
}

const sectionName = (ref: Ref | null) => ref === null ? 'opening' : `section ${ref}`;
const INDEX = 'index';
/** Deep and long paths take an eighth of a part at most. */
const pathRoom = (letters: number) => Math.floor(letters / 8);
const indexRun = (blocks: readonly Shown[], letters: number): Run<IndexRow & RowOf> =>
  ({name: INDEX, order: blocks, rows: new Sections(blocks).index().map(({ref, path, level}) => ({ref, path: pathWithin(path, pathRoom(letters)), level, more: 0})), sizeOf: () => 0});
const rowOf = ({ref, path, level, changed}: IndexRow): IndexRow => ({ref, path, level, ...changed && {changed}});

/** A part of `section` in `room` letters, from the block `from` on when it is one of its blocks: that one is cut when it has no room whole, for the part is given for its sake. `name`: the read's. */
function partOf(saved: Saved, {ref, path, blocks}: Omit<Section, 'keep'>, place: Place, {room = place.letters, from, until, name = sectionName(ref)}: {room?: number; from?: Ref | undefined; until?: ReadonlySet<Ref | null>; name?: string} = {}): {filling: Filling; section: SectionPart; reason: string | null} {
  const filling = new Filling(saved, from === undefined ? place : {...place, letters: room}, room), section: SectionPart = {ref, path: pathWithin(path, pathRoom(room)), keep: [], blocks: []};
  filling.spend(section.path);
  const start = place.after === undefined && from !== undefined ? Math.max(0, blocks.findIndex(block => block.ref === from)) : 0;
  return {filling, section, reason: filling.goesOnIn(name) ? filling.takeBlocks(name, blocks.slice(start), section, until) : OTHER_READ.reason};
}
/**
 * One part of a section: with `ref` a heading's own, any other block's innermost, or for null the opening content; with
 * `from` the section that block is in, from that block on.
 */
export function sectionPart(saved: Saved, of: {ref: Ref | null} | {from: Ref}, place: Place): Part<{section: SectionPart}> {
  const asked = 'from' in of ? of.from : of.ref, whole = sectionOf(saved.blocks, asked);
  if (whole === null) return {ok: false, reason: `The block ${String(asked)} is not ${saved.version === undefined ? 'on this surface' : 'in this version'}.`};
  const {filling, section, reason} = partOf(saved, whole, place, 'from' in of ? {from: of.from} : {});
  return reason === null ? {ok: true, revision: filling.revision, section, next: filling.next, ...filling.changed} : {ok: false, reason};
}
/** What of a stored version its blocks are read from: the messages `messagesOfVersion` (live-version.ts) made. */
const VersionRow = z.object({revision: count, messages: z.tuple([
  z.unknown(),
  z.object({updateComponents: z.object({components: z.array(z.looseObject({id: z.string(), component: z.string()}))})}),
  z.object({updateDataModel: z.object({value: z.record(z.string(), z.record(z.string(), z.unknown()))})}),
])});
/** The blocks of a stored version, in reading order with their words; null when it is not whole. */
export function savedIn(row: unknown): Saved | null {
  if (!VersionRow.safeParse(row).success) return null;
  // As stored, not as parsed: the parser leaves out names it takes for an object's own, and a ref may be one.
  const {revision, messages: [, {updateComponents: {components}}, {updateDataModel: {value: data}}]} = row as {revision: number; messages: [unknown, {updateComponents: Pick<SurfacePage, 'components'>}, {updateDataModel: {value: SurfacePage['data']}}]};
  let read: ReturnType<typeof blocksOf>;
  try { read = blocksOf({components, data}); } catch { return null; }
  const words = new Map<Ref, [string, string][]>();
  for (const [name, text] of read.words) {
    const end = name.indexOf(' '), ref = name.slice(0, end), slot = name.slice(end + 1), texts = words.get(ref);
    if (texts === undefined) words.set(ref, [[slot, text]]); else texts.push([slot, text]);
  }
  return {revision, blocks: read.blocks.map(({ref, type, value, parent}) => {
    const texts = words.get(ref) ?? [];
    return {ref, type, value: {...value} as Shown['value'], parent, slots: texts.map(([slot]) => slot), words: Object.fromEntries(texts), keep: null, priority: null, typed: 0, other: 0};
  })};
}
// Not strict: each reads the part it needs of a larger row.
const MadeRow = z.object({
  author: z.discriminatedUnion('kind', [z.object({kind: z.literal('person'), person: z.string().min(1), name: z.string()}), z.object({kind: z.literal('exo'), session: z.string().min(1)})]),
  time: z.iso.datetime(),
});
const ActRow = MadeRow.extend({id: z.string(), version: z.string().nullish(), round: z.number().int().nullish(), cause: z.string().nullish()});
/** Who made a stored version, and when; null when its row does not say both. */
export const madeIn = (row: unknown) => MadeRow.safeParse(row).data ?? null;
/** The same of a stored operation, with its version, its round and its cause. */
export const actIn = (row: unknown) => ActRow.safeParse(row).data ?? null;
/**
 * One part of the version `id` of `surface`, stored as `row`: of all its blocks, or as `sectionPart` of the section `ref` or
 * `from` names in it. It is never `changed`, and its `next` goes on in this version of this surface alone.
 */
export function versionPart({surface, id, row}: {surface: string; id: string; row: unknown}, {ref, from}: {ref?: Ref | undefined; from?: Ref | undefined}, place: Place): Part<{version: string; section: SectionPart}> {
  const stored = savedIn(row);
  if (stored === null) return {ok: false, reason: `The version ${id} cannot be read: what is stored of it is not whole.`};
  const saved: Saved = {...stored, version: {surface, id}};
  if (from !== undefined || ref !== undefined) {
    const told = sectionPart(saved, from !== undefined ? {from} : {ref: ref ?? null}, place);
    return told.ok ? {...told, version: id} : told;
  }
  const {filling, section, reason} = partOf(saved, {ref: null, path: [], blocks: [...saved.blocks]}, place, {name: 'whole'});
  return reason === null ? {ok: true, revision: filling.revision, version: id, section, next: filling.next} : {ok: false, reason};
}
/** One part of the index of all sections and, after its last row, of the opening content. */
export function indexPart(saved: Saved, place: Place): Part<{section: SectionPart; index: IndexRow[]}> {
  const filling = new Filling(saved, place), index: IndexRow[] = [], section: SectionPart = {ref: null, path: [], keep: [], blocks: []}, opening = sectionName(null);
  if (!filling.goesOnIn(INDEX, opening)) return OTHER_READ;
  const reason = filling.take(indexRun(saved.blocks, place.letters), row => { index.push(rowOf(row)); }) ?? filling.takeBlocks(opening, sectionOf(saved.blocks, null)?.blocks ?? [], section);
  return reason === null ? {ok: true, revision: filling.revision, section, index, next: filling.next, ...filling.changed} : {ok: false, reason};
}
/** One part of what `search` finds. */
export function searchPart(saved: Saved, words: string, place: Place): Part<{matches: Match[]}> {
  const filling = new Filling(saved, place), matches: Match[] = [], name = `words ${createHash('sha256').update(words).digest('base64url').slice(0, 16)}`;
  if (!filling.goesOnIn(name)) return OTHER_READ;
  const found = search(saved.blocks, words);
  const rows = found.map((match, at) => {
    const isLast = found[at + 1]?.ref !== match.ref, nth = at - found.findIndex(({ref}) => ref === match.ref) + 1;
    return {...match, path: pathWithin(match.path, pathRoom(place.letters)), more: isLast ? 0 : nth};
  });
  const reason = filling.take({name, order: saved.blocks, rows, sizeOf: block => found.filter(({ref}) => ref === block.ref).length}, ({ref, slot, section, path, excerpt}) => { matches.push({ref, ...slot === undefined ? {} : {slot}, section, path, excerpt}); });
  return reason === null ? {ok: true, revision: filling.revision, matches, next: filling.next, ...filling.changed} : {ok: false, reason};
}

/** The newest of `others`, the oldest first, in each section: where the block is now, and where one that went stood. */
function marksOf(sections: Sections, others: readonly OthersChange[]): ReadonlyMap<Ref | null, {by: string; at: string}> {
  const marks = new Map<Ref | null, {by: string; at: string}>(), went = new Map(others.flatMap(({ref, was}) => was === undefined ? [] : [[ref, was]]));
  for (const {ref, was, by, at} of others) {
    const homes = [sections.homeOf(ref)];
    if (was !== undefined) {
      // What came after it may have gone too, by now or with it.
      let place = was;
      const seen = new Set<Ref>([ref]);
      while (place.before !== null && sections.homeAt(place) === undefined && !seen.has(place.before)) {
        seen.add(place.before);
        const next = went.get(place.before);
        if (next === undefined) break;
        place = next;
      }
      homes.push(sections.homeAt(place));
    }
    for (const home of homes) if (home !== undefined) marks.set(home, {by, at});
  }
  return marks;
}

/**
 * The blocks whose sections a turn about the blocks `about` is given once it has changed `changed`, those of its last change: where
 * it works, the last of them outside the sections it is about, if any is, and these sections beside it. `first`: where it
 * works, unless that is one of these sections itself.
 */
export function workedIn(blocks: readonly Shown[], about: readonly Ref[], changed: readonly Ref[]): {refs: readonly Ref[]; first: Ref | undefined} {
  const sections = new Sections(blocks), there = changed.filter(ref => sections.homeOf(ref) !== undefined);
  const homes = new Set(about.map(ref => sections.homeOf(ref))), within = new Set([...homes].flatMap(home => home === undefined ? [] : sections.section(home).blocks.map(({ref}) => ref)));
  const last = there.filter(ref => !within.has(ref)).at(-1) ?? there.at(-1);
  return last === undefined ? {refs: about, first: last} : {refs: [last, ...about], first: homes.has(sections.homeOf(last)) ? undefined : last};
}
/** The part of a section a turn starts with. `from`: it starts at this block, as the section's first part would not reach it. */
type StartSection = SectionPart & {from?: Ref; next: string | null};
/** `refs`: those it is there for. `until`: the sections inside it that stand by themselves. */
interface Asked {section: Section; refs: readonly Ref[]; until: ReadonlySet<Ref | null>}
/** What a turn starts with. Each section has its own `next`; the one beside `index` goes on with the index. `sectionsLeft`: how many more there was no room for. */
export interface Start {revision: number; sections: StartSection[]; sectionsLeft?: number; index: IndexRow[]; next: string | null}
/**
 * The start of a turn about the blocks `refs`, in `letters`: the section of each that is there, each block once, in reading
 * order, and the index of all sections; whole when they fit together. Else the index has a quarter at least, and the
 * sections share the rest, a small one whole before a large one. Of each section the first of `refs` in it is there, and when
 * not all sections have room, those of the first `refs` are. Then the section of `first` has its room before the others, and leaves
 * each of them the least a section gets, or all of it where it takes less; and a section inside another
 * one stands by itself, and the outer one ends before it. `others`: what others changed, the oldest first, for the index to say.
 */
export function startPart(saved: Saved, refs: readonly Ref[], letters: number, others: readonly OthersChange[] = [], first?: Ref): Start {
  const {blocks, revision} = saved, sections = new Sections(blocks), homes = new Set(refs.map(ref => sections.homeOf(ref)));
  const all = sections.index().flatMap(({ref}) => homes.has(ref) ? [sections.section(ref)] : []);
  // A section inside another one of them is there already.
  const around = all.filter(({ref}) => !all.some(other => other.ref !== ref && other.blocks.some(block => block.ref === ref)));
  const marks = marksOf(sections, others), plain = indexRun(blocks, letters);
  const run = {...plain, rows: plain.rows.map(row => { const changed = marks.get(row.ref); return changed === undefined ? row : {...row, changed}; })};
  const indexIn = (room: number) => {
    const filling = new Filling(saved, {letters}, room), index: IndexRow[] = [];
    filling.take(run, row => { index.push(rowOf(row)); });
    return {index, next: filling.next, used: room - filling.left};
  };
  const isIn = (ref: Ref, within: readonly {ref: Ref}[]) => within.some(block => block.ref === ref);
  const given = ({section, refs: [from], until}: Asked, room: number): {part: StartSection; used: number} => {
    const {filling, section: part} = partOf(saved, section, {letters}, {room, until});
    if (from === undefined || isIn(from, part.blocks)) return {part: {...part, next: filling.next}, used: room - filling.left};
    const there = partOf(saved, section, {letters}, {room, from, until});
    return {part: {...there.section, from, next: there.filling.next}, used: room - there.filling.left};
  };
  const quarter = Math.max(LEAST, Math.floor(letters / 4)), least = indexIn(quarter);
  let left = letters - (least.next === null ? least.used : quarter);
  const home = first === undefined ? undefined : sections.homeOf(first), own = all.find(({ref}) => ref === home);
  /** Each of these by itself: one ends where another inside it begins, and is there for none of the blocks in that. */
  const asked = (ones: readonly Section[]) => ones.map(section => {
    const inner = ones.filter(({ref}) => ref !== section.ref && section.blocks.some(block => block.ref === ref));
    const own = refs.filter(ref => isIn(ref, section.blocks) && !inner.some(({blocks}) => isIn(ref, blocks)));
    const one = {section, refs: own, until: new Set(inner.map(({ref}) => ref))};
    return {...one, ...given(one, letters)};
  });
  const isNested = own !== undefined && around.length < all.length, together = asked(around);
  const isAll = together.every(({part}) => part.next === null && !(isNested && part.from !== undefined)) && together.reduce((sum, {used}) => sum + used, 0) <= left;
  const about = isAll || !isNested ? together : asked(all);
  const place = ({refs: [one]}: Asked) => one === undefined ? refs.length : refs.indexOf(one), isFirst = ({section}: Asked) => section === own;
  const leastOf = ({used}: {used: number}) => Math.min(LEAST, used), inTurn = [...about].sort((one, two) => place(one) - place(two));
  const withRoom = (taken: typeof about, one: typeof about[number]) => [...taken, one].reduce((sum, each) => sum + leastOf(each), 0) <= left ? [...taken, one] : taken;
  const some = isAll ? about : own === undefined ? inTurn.slice(0, Math.floor(left / LEAST)) : inTurn.reduce(withRoom, []);
  const parts = new Map<Section, StartSection>(), kept = some.filter(one => !isFirst(one)).reduce((sum, one) => sum + leastOf(one), 0);
  for (const [n, one] of [...some].sort((one, two) => Number(isFirst(two)) - Number(isFirst(one)) || one.used - two.used).entries()) {
    const share = isFirst(one) ? left - kept : Math.floor(left / (some.length - n)), {part, used} = one.used <= share ? one : given(one, share);
    parts.set(one.section, part);
    left -= used;
  }
  const {index, next} = least.next === null ? least : indexIn(quarter + left);
  return {revision, sections: about.flatMap(({section}) => parts.get(section) ?? []), ...some.length < about.length ? {sectionsLeft: about.length - some.length} : {}, index, next};
}
