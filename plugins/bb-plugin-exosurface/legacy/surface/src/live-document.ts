// The live surface document (docs/adr/0008-one-live-page.md): the only authority for live work on a surface in Pi Roam.
// It rules on every change of the blocks, their order, Keep, the working revision and the versions, and says which rows to
// save. Its host reads and saves them, in one commit with the words. No host, store or screen is imported here.
//
// THE SAVED FORM is the types marked "Row" below, each in a row of its own as plain JSON, so that one typed batch writes
// the same few rows however large the surface and its past are. It may gain fields; none may change or go.
//
// A block's words are not in it. The host keeps each as a shared text, named by ref and slot ('' is the block's main
// words). A block's type and value are opaque: refs, Keep, the revision and operations never read them. Five places
// know types: live-keep.ts (what Keep leaves open), surface-page.ts (how a block is written into a version),
// live-blocks.ts (what fits a kind and which texts it has), live-moves.ts (where a block may stand, what a move takes
// with it, when columns close, and undo) and live-sections.ts (what Exo reads by section, and what a value shows).
import {checkBlock, isName, isOnlyWords, secondPart, slotsOf, withoutStale} from './live-blocks.ts';
import {isSame} from './live-before.ts';
import {allJoined, endedGroups, groupOf, regrouped, together} from './live-group.ts';
import {exoMayChange, exoMayWrite, keptFromExo, PRIORITY} from './live-keep.ts';
import {authorId, changedMeanwhile, changedSince, closeColumns, endOf, goneAgain, goneBefore, holdsNewWork, join, move, Places, putBack, Refused, remove, same, takeRound, undo} from './live-moves.ts';
import type {Entry, Own} from './live-moves.ts';
import {changedValue, overruledAfter, overruledIn, saidIn, saysSame, standsBeside, suggestionsAfter, valueNamed, type Overruled, type Suggestion} from './live-suggestions.ts';
import {messagesOfVersion} from './live-version.ts';
import type {BlockBody, Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author, CauseId} from '../../../../roam-plugin-exosurface/editor/exo-on-surface.ts';

type Json = null | boolean | number | string | Json[] | {[key: string]: Json};
interface Content {type: string; value: Record<string, Json>; /** The texts it has: '' its main words, `cell:<field>` and the like its others. */ slots: string[]}
/**
 * `group` names the blocks that are kept as one with it, by a name made here and read nowhere else (live-group.ts). `open`: a line
 * that Exo may write in and do nothing else with, also once it has words. 'always': it had none when its group was kept.
 * 'untyped': it came into the group later without any, and is open until a person writes in it.
 */
export interface Keep {what: 'words' | 'value'; by: Author; group?: string; open?: 'always' | 'untyped'}
interface Beside {keep: Keep | null; priority: 'high' | 'medium' | 'low' | null; /** The block it sits under; null at the top. */ parent: Ref | null; /** Exo put it here and no person has changed its words, value or kind since; `why` in Exo's words, when it gave some. Never there on a block from before there were reasons. */ added?: {why?: string}}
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
export interface RemovedRow {ref: Ref; how: 'removed' | 'joined' | 'closed' | 'undone'; was: Was; author: Author; by: Author; time: string; revision: number; cause: CauseId | null; operation: string; root: Ref; /** The line a joined one's words went to. */ into?: Ref}
/**
 * One block an operation changed: as it was before, null for one it made, and what of it changed, so that taking the act
 * back leaves alone what someone else changed since. `slots` and `fields` name the texts and fields it changed, a cell
 * of an item as `cell:<field>`. `left` holds, whole, each text it changed as the act left it, and every text of a block it
 * made, so that taking the act back never throws away what was typed since.
 * `turned`: it became another kind, so all of its value is what changed.
 * `how` is how a removed one went, and for one that an undo brought back (place 'made') how it had gone; else null.
 */
export interface ChangedBlock {ref: Ref; was: Was | null; place: 'made' | 'moved' | 'removed' | null; how: RemovedRow['how'] | null; slots: string[]; fields: string[]; keep: boolean; priority: boolean; left?: Record<string, string>; turned?: true}
/**
 * Row, one an operation taken, by its author's kind and `authorId`, and its id. `seen` is the revision its author saw.
 * `changed` has each block once, in the reading order before the act, then those it made in the order after it.
 */
export interface OperationRow {author: Author; id: string; time: string; seen: number; revision: number; /** The revision of the act this one took back. */ undoes: number | null; /** Of an undo of Exo's rounds instead: the revisions of the acts it took back, and the only blocks it did so for. */ undid?: {acts: number[]; refs: Ref[]}; version: string | null; /** Exo's run it was part of; null for a person's. */ round: number | null; cause: CauseId | null; /** Why, in Exo's words, for the blocks it changed, moved or removed: those it made have it themselves (`added`). */ why?: string; changed: ChangedBlock[]}
/** Row, one a version: written once. The complete surface as an A2UI 1.0 snapshot in Exo's catalog; keeps are not in it. */
interface VersionRow {id: string; revision: number; author: Author; time: string; messages: object[]}

/** A surface in memory, as `readSurface` answers it. */
export interface Surface {revision: number; ordered: number; order: Ref[]; blocks: ReadonlyMap<Ref, Block>}
export type Edit =
  /**
   * Exact words, once in the text now. The host changes them; this module rules whether the author may. Empty `old` gives
   * a text without words its first ones, the operation's only edit of it: `Save.words` has them.
   */
  | {do: 'text'; ref: Ref; slot?: string; old: string; new: string}
  /**
   * Sets one field of a block's value, or takes it away when there is no `value`. An item's cells are fields of their own,
   * `cell:<field>`, so that two people may change two of them at once. The value need only fit its kind when
   * the operation ends. `words` are for the texts this gives the block, or for an items block its rows (`ref`), that they
   * did not have; one that is not named starts empty. `seen`: a person began to write it on that revision, before the
   * operation's own, and by it alone is ruled whether Exo changed the value meanwhile.
   */
  | {do: 'value'; ref: Ref; field: string; value?: Json; seen?: number; words?: readonly {ref?: Ref; slot: string; text: string}[]}
  /**
   * Turns a line, any text or input, into another text or input, or a plain one that ends without words into a divider. Its
   * ref, place, Keep, priority and main words stay. `words` are the first ones of texts the new kind adds, by slot; one that
   * is not named starts empty.
   */
  | {do: 'turn'; ref: Ref; block: BlockBody; words?: Readonly<Record<string, string>>}
  /**
   * Puts a new block under `parent`, before its child `before`; null is the last place there. `words` has the starting
   * words of each text it has, by slot, '' for an empty one. What it holds are inserts of their own, after it.
   */
  | {do: 'insert'; block: {ref: Ref} & BlockBody; words: Readonly<Record<string, string>>; parent: Ref | null; before: Ref | null}
  /** Moves the block with all it holds, and a heading with its section, to a place named as for an insert. */
  | {do: 'move'; ref: Ref; parent: Ref | null; before: Ref | null}
  /** Removes the block and everything beneath it. */
  | {do: 'remove'; ref: Ref}
  /**
   * Puts a removed block back, with its ref, its words and what it held, where it stood or as near as there is. The only
   * edit of its operation.
   */
  | {do: 'putBack'; ref: Ref}
  /**
   * Has a block as a version has it, where no other edit can: one that is gone, however it went, stands again under its ref at `place`,
   * as an insert names one, with the Keep and priority it went with; and a divider, which has no `place` here, is the line it was. What it
   * held are edits of their own, after it. `words` for a text that it does not have there now are left out. For the server alone, never from a page or Exo.
   */
  | {do: 'bringBack'; block: {ref: Ref} & BlockBody; words: Readonly<Record<string, string>>; place: {parent: Ref | null; before: Ref | null} | null}
  /**
   * Splits a line at a character of its main words. The block keeps those before it, its Keep and what it holds; `made`
   * is a new block right after it with the rest. `at` is the host's own mark of that character, never read here; null is
   * the end. The only edit of its operation, as a join is.
   */
  | {do: 'split'; ref: Ref; at: Json; made: Ref}
  /**
   * Puts the words of `ref` at the end of `into`; `ref` goes, and what it held stays where it was. `without`: the words left out
   * where the two meet, those that `into` ends with and those that `ref` begins with; refused when they do not stand there any
   * more. `between`: blocks that stand between the two and are removed with it, each with all it holds. With one of these neither
   * line may be kept or hold a kept block.
   */
  | {do: 'join'; ref: Ref; into: Ref; without?: {into: string; ref: string}; between?: readonly Ref[]}
  /** Takes back the operation of that id, `known.act`. The only edit of its operation. Undoing an undo is redo. */
  | {do: 'undo'; operation: string}
  /**
   * Takes back what Exo did to the blocks `refs` in `rounds`: all of them, or none when one is refused. A move, a value, a
   * text, a priority or a Keep that someone else changed after Exo's last act on it stays, and the rest of that block goes back.
   * Refused is a block with nothing else of Exo's left, one where Exo wrote over what someone had changed between two of its
   * acts, and one changed since that those rounds made, or that anyone turned into another kind. With `cause`, only what they
   * did for it: what they did for another is someone else's then. The only edit of its operation; it is undone as any other. `comments` is the host's to take back
   * with them: only with some may there be no `refs`.
   */
  | {do: 'undo'; operation?: never; rounds: readonly number[]; refs: readonly Ref[]; cause?: CauseId; comments?: readonly string[]}
  /**
   * Keeps the block's words, or them with its value; null stops keeping it, and all its group. A person may lift any Keep,
   * Exo its own. `with` keeps it as one group with those, which stand beside it.
   */
  | {do: 'keep'; ref: Ref; keep: Keep['what'] | null; with?: readonly Ref[]}
  /** Sets the block's priority, which moves nothing. Keep on the words leaves it open to Exo. `seen`: a person began to choose it on that revision, as for a value. */
  | {do: 'priority'; ref: Ref; priority: Block['priority']; seen?: number};
/** All of `edits` or none. The author's side makes `id` and sends the same one on every retry; the host gives `time`. */
export interface Operation {id: string; author: Author; time: string; seen: number; /** Exo's always, a person's never: the id of the first transcript entry of Exo's run, which names it within the session. */ round?: number; cause?: CauseId; /** Why, in a few words of Exo's. */ why?: string | undefined; /** It makes the surface as a version has it: what stands empty after it stood so then. */ asWas?: true; edits: readonly Edit[]}
export interface Refusal {ok: false; code: Refused['code']; say: string; revision: number; /** Exo's values that stand beside a person's now, by this very refusal. */ suggests?: Suggestion[]}
/**
 * What an accepted operation saves: all of it in one commit, or none. `order` is null when it stays as it is;
 * `back` names the blocks an undo brought back, whose removed rows go. `words` are the texts it leaves other than its text
 * edits do, each as it then reads, over any the host still has by that name. People may be typing in one, so the host
 * changes only the letters that differ, in the save whose words this was ruled on.
 */
interface Save {words: {ref: Ref; slot: string; text: string}[]; head: Head; order: Ref[] | null; blocks: Block[]; removed: RemovedRow[]; back: Ref[]; operation: OperationRow}
/** `save` is null when the operation was taken before. */
export type Outcome = {ok: true; revision: number; repeated: boolean; save: Save | null; /** Exo's values that this person's took the place of unseen. */ suggests?: Suggestion[]} | Refusal;
/** `version` is null only for a change finished before every kind of block had its form in a version. */
export type Finished = {ok: true; revision: number; repeated: boolean; version: string | null; save: {operation: OperationRow; version: VersionRow | null} | null} | Refusal;
type Words = (ref: Ref, slot: string) => string;

export {authorId, exoMayChange, goneBefore, overruledAfter, overruledIn, suggestionsAfter, type Overruled, type Suggestion};

const gone = (ref: Ref) => new Refused('gone', `The block ${ref} is not on this surface.`);
const kept = (block: Block) => new Refused('kept', keptFromExo(block));
function needText(block: Block, slot: string) {
  if (!block.slots.includes(slot)) throw new Refused('invalid', `The block ${block.ref} has no text ${JSON.stringify(slot)}.`);
}
function decided<T>(revision: number, decide: () => T): T | Refusal {
  try { return decide(); } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return {ok: false, code: error.code, say: error.message, revision, ...error.suggests === undefined ? {} : {suggests: error.suggests}};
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
  /** The texts of blocks that are new or back, and those a change of a value adds, as they start. */
  readonly #texts = new Map<Ref, Map<string, string>>();
  /** The texts this operation changes, as it leaves them so far. */
  readonly #left = new Map<Ref, Map<string, string>>();
  /** Those among them that no text edit of the operation makes so. */
  readonly #rewritten: {ref: Ref; slot: string}[] = [];
  /** For an undo, the texts that what it takes back changed, by block. */
  #undone: Map<Ref, readonly string[]> | null = null;
  /** For an undo of Exo's rounds, what the operation's row says of it. */
  undid: OperationRow['undid'];
  /**
   * The first refusal that rests on words. It waits for the end, so that a host may first run an operation with no words
   * to learn which ones it asks for.
   */
  #refusal: Refused | null = null;
  /** For an undo or a put back, the acts it goes back over: the one it takes back, or that removed the block, and every later one. */
  #over: readonly OperationRow[] = [];
  /** For an undo, the rows of blocks that go again as they had gone before. */
  #again: ReturnType<typeof goneAgain> = new Map();
  /** The line that a joined one's words went to. */
  #into: Ref | null = null;
  /** The value each new block came with. */
  readonly #made = new Map<Ref, Block['value']>();
  /** The blocks this act took into a group, or no longer keeps with their value, and how a line among them without words is open. */
  readonly #grouped = new Map<Ref, NonNullable<Keep['open']>>();
  /** The times and amounts where this operation and someone else's change meet: what stood there before both, and for Exo's operation the block with what it asked for. */
  readonly #met = new Map<string, {ref: Ref; name: string; was: Pick<Block, 'type' | 'value' | 'priority'>; asked: Block | null}>();
  /** How many edits of Exo's went there and not in. */
  #besides = 0;
  /** Words given with a change of a value, for texts it adds, and the block changed. */
  readonly #given: {of: Ref; ref: Ref; slot: string; text: string}[] = [];
  constructor(surface: Surface, operation: Operation, used: (ref: Ref) => boolean, words: Words) {
    this.#surface = surface; this.#operation = operation; this.#used = used;
    this.#words = (ref, slot) => this.#texts.get(ref)?.get(slot) ?? words(ref, slot);
    this.order = [...surface.order];
    this.blocks = new Map(surface.blocks);
    this.#places = new Places(this.order, this.blocks, {by: operation.author, seen: operation.seen, revision: surface.revision + 1, words: (ref, slot) => this.#now(ref, slot)});
  }
  /** Ends the operation: closes columns, and answers what is saved of it besides the order and the blocks. */
  end(): Pick<Save, 'removed' | 'back' | 'words'> & {changed: ChangedBlock[]; suggests: Suggestion[]} {
    // Only a person empties a titled column. Exo's marks could not bring it back whole, and an undo and a version make the surface as it was.
    const empties = this.#operation.author.kind === 'person' && this.#undone === null && this.#operation.asWas !== true;
    closeColumns(this.#places, new Set(empties ? [...this.#surface.blocks.values()].map(({parent}) => parent) : []));
    this.#settle();
    this.#regroup();
    if (this.#refusal !== null) throw this.#refusal;
    const suggests = this.#suggested();
    const {moved, gone, back} = this.#places, {author, id, time, cause} = this.#operation, {revision, order, blocks} = this.#surface;
    for (const ref of moved) if (blocks.has(ref)) this.#note(ref).place = 'moved';
    for (const [ref, how] of back) this.#note(ref).how = how;
    const removed = [...gone].map(([ref, {block, how, root}]): RemovedRow => {
      const noted = this.#note(ref), again = this.#again.get(ref);
      noted.place = 'removed';
      noted.how = again?.how ?? how;
      // Columns this operation made may have closed in it too: they were as it made them.
      const was = noted.was ?? wasOf(block, null);
      was.words = Object.fromEntries(was.slots.map(slot => [slot, this.#words(ref, slot)]));
      if (again !== undefined) return {...again, revision: revision + 1};
      return {ref, how, was, author: block.author, by: author, time, revision: revision + 1, cause: cause ?? null, operation: id, root, ...how === 'joined' && this.#into !== null ? {into: this.#into} : {}};
    });
    for (const [ref, noted] of this.#changed) {
      const slots = this.blocks.get(ref)?.slots ?? [], left = noted.place === 'made' ? slots : noted.slots.filter(slot => slots.includes(slot));
      if (left.length > 0) noted.left = Object.fromEntries(left.map(slot => [slot, this.#now(ref, slot)]));
    }
    const changed = [...order, ...this.order.filter(ref => !blocks.has(ref))].flatMap(ref => this.#changed.get(ref) ?? []);
    const words = [...this.#texts].flatMap(([ref, texts]) => this.blocks.has(ref) ? [...texts.keys()].map(slot => ({ref, slot, text: this.#now(ref, slot)})) : []);
    for (const {ref, slot} of this.#rewritten)
      if (this.blocks.get(ref)?.slots.includes(slot) && !words.some(one => one.ref === ref && one.slot === slot)) words.push({ref, slot, text: this.#now(ref, slot)});
    return {changed, removed, back: [...back.keys()], words, suggests};
  }

  /** Rules who is in which kept group now, and which of its lines are open. */
  #regroup(): void {
    const {moved, back} = this.#places, byExo = this.#operation.author.kind === 'exo';
    const keeps = new Map([...this.blocks.values()].flatMap(({keep}) => keep?.group === undefined ? [] : [[keep.group, {group: keep.group, by: keep.by}]]));
    if (keeps.size === 0) return;
    for (const ref of endedGroups(this.#places, this.#over)) this.#put(this.at(ref), {keep: null}, {keep: true});
    for (const [ref, id] of regrouped(this.#places, one => !this.#surface.blocks.has(one) || moved.has(one) || back.has(one))) {
      const {keep} = this.at(ref), its = keeps.get(id ?? '');
      if (its !== undefined) {
        if (byExo) throw new Refused('kept', `The block ${ref} would stand in a kept group: only a person may put one there.`);
        this.#keepIn(ref, its.group, its.by, 'untyped');
      } else if (keep !== null) this.#put(this.at(ref), {keep: {what: keep.what, by: keep.by}}, {keep: true});
    }
    for (const [ref, open] of this.#grouped) {
      const block = this.blocks.get(ref);
      if (block?.keep?.group === undefined || block.keep.what === 'value' || block.keep.open || !block.slots.includes('') || secondPart(block) === null) continue;
      if (this.#now(ref, '') === '') this.#put(block, {keep: {...block.keep, open}}, {keep: true});
    }
  }
  /** Takes a block into the group `group` that `by` keeps. One kept with its value stays so. */
  #keepIn(ref: Ref, group: string, by: Author, open: NonNullable<Keep['open']>, asked: Keep['what'] = 'words'): void {
    const block = this.at(ref), {keep} = block, what = keep?.what === 'value' ? 'value' : asked;
    if (keep?.group !== group) this.#grouped.set(ref, open);
    else if (keep.what === what && same(keep.by, by)) return;
    this.#put(block, {keep: {what, by, group, ...what === 'words' && keep?.open ? {open: keep.open} : {}}}, {keep: true});
  }
  /** Brings the blocks this operation made or changed the value of up to date with those values, and checks them. */
  #settle(): void {
    const touched = new Set(this.#made.keys());
    for (const {ref, fields, turned} of this.#changed.values()) {
      if ((fields.length === 0 && !turned) || !this.blocks.has(ref)) continue;
      touched.add(ref);
      if (this.at(ref).type === 'items' && fields.includes('fields')) for (const row of this.#places.children(ref)) touched.add(row);
    }
    const here = [...touched].filter(ref => this.blocks.has(ref));
    for (const ref of here) this.#refresh(ref, this.#made.has(ref) ? 'made' : 'changed');
    // A row that an undo brings back may have been away while the fields of its items changed.
    for (const ref of this.#places.back.keys()) if (this.blocks.get(ref)?.type === 'item') this.#refresh(ref, 'back');
    const [unused] = this.#given;
    if (unused !== undefined) throw new Refused('invalid', `The block ${unused.ref} gets no new text ${JSON.stringify(unused.slot)} by that change of ${unused.of}.`);
    for (const ref of here) checkBlock(this.#places, ref, {made: this.#made.has(ref), fields: this.#changed.get(ref)?.fields ?? [], turned: this.#changed.get(ref)?.turned ?? false});
  }
  /** Takes from a block what its value or its fields no longer have, and gives it the texts they now have. */
  #refresh(ref: Ref, how: 'made' | 'changed' | 'back'): void {
    const block = this.at(ref), parent = block.parent === null ? null : this.at(block.parent);
    // Nothing of the kind it was is left behind in the value of another.
    const was = this.#changed.get(ref)?.turned ? undefined : this.#made.get(ref) ?? this.#surface.blocks.get(ref)?.value;
    const {value, fields} = withoutStale(block, {was: was ?? block.value, how}, parent);
    const slots = slotsOf({...block, value}, parent), dropped = block.slots.filter(slot => !slots.includes(slot));
    const added = slots.filter(slot => !block.slots.includes(slot)).map(slot => {
      const at = this.#given.findIndex(given => given.ref === ref && given.slot === slot);
      return {slot, text: at < 0 ? '' : this.#given.splice(at, 1)[0]?.text ?? ''};
    });
    const loses = block.type === 'item' && fields.some(field => !Object.hasOwn(cellsOf(value), cellOf(field)));
    this.#onlyWhatTheActAdded(ref, loses, dropped);
    if (this.#operation.author.kind === 'exo' && block.keep !== null && (loses || dropped.length > 0 || added.some(({text}) => text !== ''))) throw kept(block);
    if (loses || dropped.length > 0) this.#exoHasSeen(ref);
    for (const field of fields) this.#put(this.at(ref), {value}, {field});
    for (const slot of dropped) {
      // A line's main words are nobody's to throw away: it is a divider only without any.
      if (slot === '' && this.#undone === null && this.#now(ref, '') !== '') this.#refusal ??= changedMeanwhile(ref);
      this.#put(this.at(ref), {}, {slot});
      this.#texts.get(ref)?.delete(slot);
    }
    for (const {slot, text} of added) {
      this.#put(this.at(ref), {}, {slot});
      this.#texts.set(ref, (this.#texts.get(ref) ?? new Map<string, string>()).set(slot, text));
    }
    if (dropped.length + added.length > 0) this.blocks.set(ref, {...this.at(ref), slots});
  }

  /** The Keep of a block as a person's words in its text `slot` leave it, to be noted with them. */
  #writtenIn(ref: Ref, slot: string): void {
    const block = this.at(ref), keep = this.#operation.author.kind === 'person' ? shut(block, slot) : block.keep;
    if (keep !== block.keep) this.#put(block, {keep}, {keep: true});
  }
  /** A text as this operation leaves it so far. */
  #now(ref: Ref, slot: string): string { return this.#left.get(ref)?.get(slot) ?? this.#words(ref, slot); }
  #leave(ref: Ref, slot: string, text: string): void {
    this.#left.set(ref, (this.#left.get(ref) ?? new Map<string, string>()).set(slot, text));
  }
  #rewrite(ref: Ref, slot: string, text: string): void {
    if (text !== this.#words(ref, slot)) this.#rewritten.push({ref, slot});
    this.#leave(ref, slot, text);
  }
  /** Takes `act` back whole: places first, then what else it changed in each block, unless someone changed that since. */
  #undo(act: OperationRow, later: readonly OperationRow[], own: Own): void {
    const made = new Map(act.changed.map(({ref}) => [ref, this.blocks.get(ref)?.slots ?? []]));
    const {changed, counting} = undo(this.#places, act, later, own);
    const groups = new Set(changed.flatMap(({ref, keep}) => keep ? groupOf(this.blocks.get(ref)) ?? [] : []));
    this.#undone ??= new Map();
    for (const {ref, slots} of changed) this.#undone.set(ref, [...this.#undone.get(ref) ?? [], ...slots]);
    for (const entry of changed) {
      if (entry.place === 'removed') this.#bringWords(entry.ref, entry.was);
      // One the act made goes only with the words it was made with, whoever typed since. Columns may stay.
      if (entry.place === 'made' && !this.blocks.has(entry.ref))
        for (const slot of made.get(entry.ref) ?? []) if (this.#now(entry.ref, slot) !== (entry.left?.[slot] ?? '')) this.#refusal ??= holdsNewWork(entry.ref);
      if (entry.how === 'joined') this.#into = changed.find(({ref, slots}) => ref !== entry.ref && slots.length > 0)?.ref ?? null;
      if (entry.place === 'moved' || entry.place === null) this.#giveBack(entry, entry.was, counting.flatMap(one => one.changed.filter(({ref}) => ref === entry.ref).map(it => ({...it, own: own(one)}))));
    }
    this.#places.allHeld();
    // A group that act made is gone with it, also for what came into it since.
    for (const id of groups) {
      const left = this.order.filter(ref => groupOf(this.at(ref)) === id);
      if (allJoined(left, id, counting)) for (const ref of left) this.#put(this.at(ref), {keep: null}, {keep: true});
    }
  }
  /** Takes back what Exo's rounds did to some blocks: act by act, the newest first, so each finds the words it left itself or refuses. */
  #undoRounds(asked: {rounds: readonly number[]; refs: readonly Ref[]; cause?: CauseId; comments?: readonly string[]}, {later, removed}: Known): void {
    if (this.#operation.author.kind !== 'person') throw new Refused('denied', "Only a person takes back what Exo's rounds did.");
    if (asked.refs.length === 0 && !asked.comments?.length) throw new Refused('invalid', 'Say what to take back.');
    const {refs, steps} = takeRound(this.#places, asked, later, removed);
    for (const {act, later: after} of steps) {
      // What someone put back, or took away, between two of the acts is not the earlier one's any more.
      const here = act.changed.filter(({ref, place}) => (place === 'removed') !== this.#places.stands(ref));
      // A priority or a Keep that someone else set since is theirs, and holds up nothing else.
      const isTheirs = (ref: Ref, mark: 'priority' | 'keep') => after.some(one => one.changed.some(it => it.ref === ref && it[mark]));
      const changed = here.map(one => one.place === null || one.place === 'moved' ? {...one, keep: one.keep && !isTheirs(one.ref, 'keep'), priority: one.priority && !isTheirs(one.ref, 'priority')} : one);
      if (changed.length > 0) this.#undo({...act, changed}, after, () => false);
    }
    this.undid = {acts: steps.map(({act}) => act.revision).reverse(), refs: [...refs]};
  }
  /** A block that comes back has its words from the record: its host may have let its texts go. */
  #bringWords(ref: Ref, {words}: Was): void { this.#texts.set(ref, new Map(Object.entries(words))); }
  #giveBack({ref, slots, fields, keep, priority, left, turned}: Entry, was: Was, since: readonly (ChangedBlock & {own: boolean})[]): void {
    const block = this.at(ref);
    if (this.#operation.author.kind === 'exo') {
      this.#places.mayChangeIn(block.parent);
      if (slots.some(slot => !exoMayWrite(block, slot)) || fields.some(field => !exoMayChange(block, field)) || (priority && block.keep?.what === 'value') || (turned && block.keep !== null)) throw kept(block);
      if (keep) this.#mayKeep(block);
    }
    // A field of the kind it was then has no place in the one it is now, whoever turned it.
    if (!turned && fields.length > 0 && since.some(one => one.turned)) throw holdsNewWork(ref);
    if (since.some(one => !one.own && ((turned === true && (one.turned ?? one.fields.length > 0)) || (keep && one.keep) || (priority && one.priority) || one.fields.some(field => fields.includes(field))))) throw changedMeanwhile(ref);
    let {value} = turned ? was : block;
    if (!turned) for (const field of fields) value = withCell(block.type, value, field, block.type === 'item' && field !== 'tone' ? ownOf(cellsOf(was.value), cellOf(field)) : ownOf(was.value, field));
    // A spelling comes back only with the number and the unit it was of.
    if (!turned && block.type === 'input') ({value} = withoutStale({...block, value}, {was: was.value, how: 'changed'}, null));
    for (const field of fields) this.#put(this.at(ref), {value}, {field});
    if (turned) this.#put(this.at(ref), {type: was.type, value}, {turned});
    if (keep) this.#put(this.at(ref), {keep: was.keep}, {keep});
    if (priority) this.#put(this.at(ref), {priority: was.priority}, {priority});
    for (const slot of slots) {
      const before = was.words[slot];
      if (!block.slots.includes(slot)) {
        // One that a later act of the same rounds took away, and is to be as before this one.
        const at = this.#given.findIndex(one => one.ref === ref && one.slot === slot);
        if (at >= 0 && this.#given.splice(at, 1)[0]?.text !== left?.[slot]) this.#refusal ??= holdsNewWork(ref);
        // The act took this text away with a field that comes back now.
        if (before !== undefined) this.#given.push({of: ref, ref, slot, text: before});
        continue;
      }
      if (this.#now(ref, slot) !== left?.[slot]) this.#refusal ??= holdsNewWork(ref);
      // One the act added goes again with its field.
      if (before === undefined) continue;
      this.#put(this.at(ref), {}, {slot});
      this.#rewrite(ref, slot, before);
    }
  }
  #keep(block: Block, {keep: what, with: others}: Extract<Edit, {do: 'keep'}>): void {
    const {author: by} = this.#operation, id = groupOf(block);
    if (others !== undefined) {
      if (what === null) throw new Refused('invalid', 'Stop keeping one block of a group, and none of it is kept.');
      const all = together(this.#places, [block.ref, ...others]).flatMap(ref => this.#places.whole(ref));
      for (const ref of all) this.#mayKeep(this.at(ref));
      // One group that grows is still that group, so taking this back leaves it as it was.
      const [group, second] = new Set(all.flatMap(ref => groupOf(this.at(ref)) ?? [])), made = `${String(this.#surface.revision + 1)}-${block.ref}`;
      const isNew = (ref: Ref) => !this.#surface.blocks.has(ref), kept = second === undefined ? all.map(ref => this.at(ref).keep).find(keep => keep?.group !== undefined) : undefined;
      // New lines beside the last or the first of a group that stays as it is: it is still the one's who kept it.
      if (kept != null && group !== undefined && all.every(ref => groupOf(this.at(ref)) === group || isNew(ref)) && all.some(isNew)) {
        for (const ref of all) if (isNew(ref)) this.#keepIn(ref, group, kept.by, 'untyped', what);
        return;
      }
      for (const ref of all) this.#keepIn(ref, second === undefined ? group ?? made : made, by, 'always', what);
      // Kept again as it was, it is still an act of its own that can be undone.
      this.#put(this.at(block.ref), {}, {keep: true});
      return;
    }
    for (const one of id === undefined ? [block] : this.order.map(ref => this.at(ref)).filter(it => groupOf(it) === id)) {
      this.#mayKeep(one);
      if (what === null || one.keep === null) this.#put(one, {keep: what && {what, by}}, {keep: true});
      else if (one.ref !== block.ref) { if (!same(one.keep.by, by)) this.#put(one, {keep: {...one.keep, by}}, {keep: true}); }
      else {
        const {open, ...keep} = one.keep;
        if (what === 'words' && keep.what === 'value') this.#grouped.set(one.ref, 'always');
        this.#put(one, {keep: {...keep, what, by, ...open && what === 'words' ? {open} : {}}}, {keep: true});
      }
    }
  }
  #mayKeep({ref, keep}: Block): void {
    const {author} = this.#operation;
    if (author.kind === 'exo' && keep !== null && !same(keep.by, author)) throw new Refused('kept', `The block ${ref} is kept: ${keep.by.kind === 'person' ? 'a person' : 'another session of Exo'} kept it, so only a person may change that. You may still comment on it.`);
  }
  /** Refuses an undo that would take from a block what was put in it since the act: a cell, or words in a text. */
  #onlyWhatTheActAdded(ref: Ref, losesCell: boolean, dropped: readonly string[]): void {
    if (this.#undone === null || this.#places.back.has(ref)) return;
    if (losesCell) throw holdsNewWork(ref);
    const its = this.#undone.get(ref) ?? [];
    if (dropped.some(slot => !its.includes(slot) && this.#words(ref, slot) !== '')) this.#refusal ??= holdsNewWork(ref);
  }

  at(ref: Ref): Block {
    const block = this.blocks.get(ref);
    if (block === undefined) throw gone(ref);
    return block;
  }
  /** `block` changed as `next` says, its state before the operation noted. */
  #put(block: Block, next: Partial<Block>, what: Partial<Pick<ChangedBlock, 'keep' | 'priority' | 'turned'>> & {slot?: string; field?: string}) {
    const noted = this.#note(block.ref);
    noted.keep ||= what.keep ?? false;
    noted.priority ||= what.priority ?? false;
    if (what.turned) noted.turned = true;
    if (what.slot !== undefined && !noted.slots.includes(what.slot)) {
      noted.slots.push(what.slot);
      // A text it did not have before has no words to put back.
      if (noted.was?.slots.includes(what.slot)) noted.was.words[what.slot] = this.#words(block.ref, what.slot);
    }
    if (what.field !== undefined && !noted.fields.includes(what.field)) noted.fields.push(what.field);
    const isTheirs = this.#operation.author.kind === 'person' && this.#undone === null && (what.slot !== undefined || what.field !== undefined || what.turned === true);
    this.blocks.set(block.ref, {...isTheirs ? theirs(block) : block, ...next, ...changedNow(block, this.#operation.author, this.#surface.revision + 1)});
  }
  /** Refuses Exo a change of a value in a block that someone else changed since Exo last saw it. Two people's both go in. */
  #exoHasSeen(ref: Ref): void {
    const {author, seen} = this.#operation;
    if (author.kind === 'exo' && changedSince(this.at(ref), seen, author)) throw changedMeanwhile(ref);
  }
  /**
   * Notes a time, an amount or a priority, by its `name`, that someone else changed since the author saw it, a person since
   * `began`: a person whose value stands over Exo's, or Exo, whose own does not go in then. True: it does not. `asks`: a block with what the edit gives it.
   */
  #meets(block: Block, name: string | null, began: number | undefined, asks: (from: Block) => Block, later: readonly OperationRow[]): boolean {
    const {author, seen} = this.#operation, {ref} = block, key = `${ref} ${String(name)}`, byExo = author.kind === 'exo';
    const there = this.#surface.blocks.get(ref), other = name === null || there === undefined ? null : changedValue(there, name, byExo ? seen : Math.min(seen, began ?? seen), later);
    if (name === null || other === null || other.by.kind === author.kind) return false;
    const {was, asked} = this.#met.get(key) ?? {was: other.was, asked: null};
    this.#met.set(key, {ref, name, was, asked: byExo ? asks(asked ?? (name === PRIORITY ? block : {...block, value: was.value})) : null});
    if (byExo) this.#besides++;
    return byExo;
  }
  /** Exo's values that are suggestions now: over this person's operation. Exo's own is refused by them. */
  #suggested(): Suggestion[] {
    const {edits} = this.#operation, {revision, blocks} = this.#surface, suggests: Suggestion[] = [], others = new Set<Ref>();
    for (const {ref, name, was, asked} of this.#met.values()) {
      const there = blocks.get(ref), now = this.blocks.get(ref);
      if (there === undefined || now === undefined) continue;
      let exos: Pick<Block, 'type' | 'value' | 'priority'> = asked ?? there;
      if (asked !== null && name !== PRIORITY) {
        exos = {...exos, value: asked.type === 'input' ? withoutStale(asked, {was: was.value, how: 'changed'}, null).value : asked.value};
        // What is no value for that block is refused as that. The operation ends here, so nothing sees the block so.
        this.blocks.set(ref, {...now, ...exos});
        checkBlock(this.#places, ref, {made: false, fields: [name], turned: false});
      }
      const value = saidIn(exos, name);
      if (value !== null && (name === PRIORITY || now.type === there.type) && exoMayChange(now, name) && !saysSame(value, saidIn(was, name)) && !saysSame(value, saidIn(asked === null ? now : there, name)))
        suggests.push({ref, field: name, value, at: asked === null ? revision + 1 : revision});
      else if (asked !== null) others.add(ref);
    }
    const [other] = others;
    if (suggests.length === 0 && other !== undefined) throw changedMeanwhile(other);
    if (this.#besides > 0) throw new Refused('changed', standsBeside(suggests, others, this.#besides === edits.length), suggests);
    return suggests;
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

  run(edit: Edit, known: Known): void {
    const {author, edits} = this.#operation, byExo = author.kind === 'exo', {act, later} = known;
    if (edit.do === 'undo' || edit.do === 'putBack') this.#over = [...act === null ? [] : [act], ...later];
    if (edits.length > 1 && ALONE.has(edit.do)) throw new Refused('invalid', `An edit that is a ${edit.do} is an operation of its own.`);
    if (edit.do === 'insert') { this.#insert(edit); return; }
    if (edit.do === 'bringBack') { this.#bringBack(edit, known); return; }
    if (edit.do === 'undo') {
      if ('rounds' in edit) { this.#undoRounds(edit, known); return; }
      if (act === null) throw new Refused('gone', `There is no act ${edit.operation} to undo.`);
      this.#undo(act, later, one => same(one.author, act.author));
      if (known.went !== undefined) this.#again = goneAgain(act, known.went, this.#places, known.removed);
      return;
    }
    if (edit.do === 'putBack') {
      for (const {ref, was} of putBack(this.#places, edit.ref, known)) this.#bringWords(ref, was);
      return;
    }
    if (edit.do === 'split') { this.#split(edit, known.cut); return; }
    if (edit.do === 'join') { this.#join(edit); return; }
    const block = this.at(edit.ref);
    if (byExo) this.#places.mayChangeIn(block.parent);
    switch (edit.do) {
      case 'text':
        needText(block, edit.slot ?? '');
        if (byExo && !exoMayWrite(block, edit.slot ?? '')) throw kept(block);
        if (edit.old === '') this.#fill(block, edit.slot ?? '', edit.new);
        else {
          this.#put(block, {}, {slot: edit.slot ?? ''});
          this.#leave(edit.ref, edit.slot ?? '', this.#now(edit.ref, edit.slot ?? '').replace(edit.old, () => edit.new));
        }
        this.#writtenIn(edit.ref, edit.slot ?? '');
        break;
      case 'value':
        if (block.type === 'item' ? edit.field !== 'tone' && !isName(cellOf(edit.field)) : !isName(edit.field))
          throw new Refused('invalid', `The block ${edit.ref} has no field ${JSON.stringify(edit.field)} to change${block.type === 'item' ? '; its cells change one at a time, as "cell:<field>"' : ''}.`);
        if (byExo && !exoMayChange(block, edit.field)) throw kept(block);
        if (this.#meets(block, valueNamed(block, edit.field), edit.seen, from => ({...from, value: withCell(block.type, from.value, edit.field, edit.value)}), later)) break;
        this.#exoHasSeen(edit.ref);
        this.#put(block, {value: withCell(block.type, block.value, edit.field, edit.value)}, {field: edit.field});
        for (const {ref = edit.ref, slot, text} of edit.words ?? []) this.#given.push({of: edit.ref, ref, slot, text});
        break;
      case 'turn': {
        if (byExo && block.keep !== null) throw kept(block);
        this.#exoHasSeen(edit.ref);
        const {type, text} = edit.block, value = edit.block.value as Block['value'], isLine = (kind: string) => kind === 'text' || kind === 'input';
        const isDivider = type === 'group' && value['as'] === 'divider' && block.type === 'text' && block.value['as'] === 'plain';
        if (!isLine(block.type) || !(isLine(type) || isDivider)) throw new Refused('invalid', `The block ${edit.ref} cannot turn from a ${block.type} into a ${type}.`);
        if (text !== slotsOf({...block, type, value}, null).includes('')) throw new Refused('invalid', `The block ${edit.ref} is not said to have the words it has as a ${type}.`);
        this.#put(block, {type, value}, {turned: true});
        for (const [slot, first] of Object.entries(edit.words ?? {})) this.#given.push({of: edit.ref, ref: edit.ref, slot, text: first});
        break;
      }
      case 'keep':
        this.#keep(block, edit);
        break;
      case 'priority':
        if (byExo && !exoMayChange(block, PRIORITY)) throw kept(block);
        if (this.#meets(block, PRIORITY, edit.seen, from => ({...from, priority: edit.priority}), later)) break;
        this.#exoHasSeen(edit.ref);
        this.#put(block, {priority: edit.priority}, {priority: true});
        break;
      case 'move': move(this.#places, edit.ref, edit); break;
      case 'remove': {
        const made = this.#places.whole(edit.ref).find(ref => !this.#surface.blocks.has(ref));
        if (made !== undefined) throw new Refused('invalid', `The block ${made} is new in this operation, which cannot remove it too.`);
        remove(this.#places, edit.ref);
      }
    }
  }
  /** Gives a text its first words, if it has none in the save that rules on this. */
  #fill(block: Block, slot: string, first: string): void {
    const {ref} = block, its = this.#operation.edits.filter(edit => edit.do === 'text' && edit.ref === ref && (edit.slot ?? '') === slot);
    if (its.length > 1) throw new Refused('invalid', `The first words of a text are one edit: give the block ${ref} all of them there.`);
    if (first === '') throw new Refused('invalid', `The edit gives the block ${ref} no words: name the old ones to take away, or the first ones to give.`);
    this.#put(block, {}, {slot});
    if (this.#now(ref, slot) !== '') this.#refusal ??= changedMeanwhile(ref);
    this.#rewrite(ref, slot, first);
  }
  #split({ref, made}: Extract<Edit, {do: 'split'}>, cut: Known['cut']): void {
    const block = this.at(ref), second = secondPart(block), siblings = this.#places.children(block.parent);
    if (second === null) throw new Refused('invalid', `The block ${ref} is no line that can be split.`);
    this.#mayChangeWords(block);
    if (cut === null) this.#refusal ??= changedMeanwhile(ref);
    const {before, after} = cut ?? {before: '', after: ''};
    this.#put(block, {}, {slot: ''});
    this.#rewrite(ref, '', before);
    const {keep} = block;
    this.#insert({do: 'insert', block: {ref: made, ...second}, words: {'': after}, parent: block.parent, before: siblings[siblings.indexOf(ref) + 1] ?? null});
    // After the last one of a group too: whoever goes on writing there is still in it.
    if (keep?.group !== undefined) this.#keepIn(made, keep.group, keep.by, 'untyped');
  }
  #join({ref, into, without, between = []}: Extract<Edit, {do: 'join'}>): void {
    const block = this.at(ref), other = this.at(into);
    if (!isOnlyWords(block)) throw new Refused('invalid', `The block ${ref} is more than a line of words, so joining it to another would lose the rest.`);
    if (secondPart(other) === null) throw new Refused('invalid', `The block ${into} is no line that another can be joined to.`);
    this.#mayChangeWords(other);
    if (without !== undefined || between.length > 0) this.#places.unkept([into, ref].flatMap(one => this.#places.whole(one)), 'join it to another');
    this.#removeBetween(between, into, ref);
    const [first, last] = [this.#words(into, ''), this.#words(ref, '')], {into: end, ref: start} = without ?? {into: '', ref: ''};
    if (!first.endsWith(end) || !last.startsWith(start)) this.#refusal ??= changedMeanwhile(first.endsWith(end) ? ref : into);
    const text = first.slice(0, first.length - end.length) + last.slice(start.length);
    join(this.#places, ref, into);
    this.#into = into;
    this.#put(this.at(into), {}, {slot: ''});
    this.#rewrite(into, '', text);
    this.#writtenIn(into, '');
  }
  #removeBetween(refs: readonly Ref[], first: Ref, last: Ref): void {
    for (const ref of refs) {
      this.at(ref);
      const {order} = this.#places, whole = this.#places.whole(ref), at = order.indexOf(ref), end = at + whole.length;
      if (at <= order.indexOf(first) || end > order.indexOf(last)) throw new Refused('place', `The block ${ref} does not stand between ${first} and ${last}.`);
      // Asked for before a refusal that rests on words ends the act: a host that learns here which words it needs learns all at once.
      for (const one of whole) for (const slot of this.at(one).slots) this.#words(one, slot);
      remove(this.#places, ref);
    }
  }
  #mayChangeWords(block: Block): void {
    if (this.#operation.author.kind !== 'exo') return;
    this.#places.mayChangeIn(block.parent);
    if (block.keep !== null) throw kept(block);
  }
  #bringBack({block: {ref, type, value: its}, words, place}: Extract<Edit, {do: 'bringBack'}>, {removed, later}: Known): void {
    if (this.#operation.author.kind !== 'person') throw new Refused('denied', 'Only a person brings back what a version has.');
    const value = its as Block['value'];
    if (place === null) {
      const block = this.at(ref);
      if (block.type !== 'group' || block.value['as'] !== 'divider' || (type !== 'text' && type !== 'input')) throw new Refused('invalid', `The block ${ref} is no divider that can be a line again.`);
      this.#put(block, {type, value}, {turned: true});
      for (const [slot, text] of Object.entries(words)) this.#given.push({of: ref, ref, slot, text});
      return;
    }
    if (this.blocks.has(ref)) throw new Refused('invalid', `The block ${ref} is on this surface already.`);
    const row = removed(ref);
    if (row === null) throw new Refused('gone', `No block ${ref} was ever taken from this surface.`);
    const {keep, priority, added, author, changedBy, at, changedBefore, moves} = row.was;
    const block: Block = {ref, type, value, slots: [], parent: place.parent, keep, priority, author, changedBy, at, changedBefore, moves, typed: 0, other: 0};
    const slots = slotsOf(block, place.parent === null ? null : this.at(place.parent)), texts = Object.fromEntries(slots.map(slot => [slot, words[slot] ?? '']));
    const isAsItWent = type === row.was.type && isSame(value, row.was.value) && isSame(texts, row.was.words);
    this.blocks.set(ref, {...block, slots, ...isAsItWent ? added && {added} : changedNow(block, this.#operation.author, this.#surface.revision + 1)});
    this.#places.back.set(ref, row.how);
    this.#places.putDown([ref], place);
    this.#texts.set(ref, new Map(Object.entries(texts)));
    // Whether the group it was kept in has ended is seen in the acts since it went.
    if (keep?.group !== undefined && this.#over.length === 0) this.#over = later;
  }
  #insert({block: {ref, type, text, value}, words, parent, before}: Extract<Edit, {do: 'insert'}>) {
    if (!isName(ref)) throw new Refused('invalid', `The block ${ref} needs a plain name as its ref.`);
    if (this.blocks.has(ref) || this.#surface.blocks.has(ref) || this.#used(ref))
      throw new Refused('invalid', `The ref ${ref} was used already on this surface; a new block needs a new one.`);
    const {author} = this.#operation, why = whyOf(this.#operation), above = parent === null ? null : this.at(parent);
    this.#places.mayPutIn(parent);
    const block: Block = {ref, type, value: value as Block['value'], slots: [], parent, priority: null, keep: null, author, changedBy: author, at: this.#surface.revision + 1, changedBefore: null, moves: [], typed: 0, other: 0, ...author.kind === 'exo' && {added: {...why !== null && {why}}}};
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
/** The Keep of a block once a person wrote in its text `slot`: a line that was open until then is kept as the others are. */
function shut({keep}: Block, slot: string): Keep | null {
  if (keep?.open !== 'untyped' || slot !== '') return keep;
  const {what, by, group} = keep;
  return {what, by, ...group !== undefined && {group}};
}
const wasOf = ({type, value, slots, keep, priority, parent, added, author, changedBy, at, changedBefore, moves}: Block, before: Ref | null): Was =>
  ({type, value, slots, words: {}, keep, priority, parent, ...added && {added}, before, author, changedBy, at, changedBefore, moves});
/** A block whose contents a person changed: no longer what Exo added. */
function theirs(block: Block): Block {
  const {added, ...rest} = block;
  return added === undefined ? block : rest;
}
/** The most letters of a reason: it stands in one line beside a mark. */
const WHY = 100;
/** The reason an operation gives, in one line; null when it gives none. */
function whyOf({why = ''}: Operation): string | null {
  const said = why.trim().replaceAll(/\s+/g, ' ');
  if (said.length > WHY) throw new Refused('invalid', `\`why\` has ${String(said.length)} letters and takes at most ${String(WHY)}: say it in fewer words, or leave it out.`);
  return said === '' ? null : said;
}
/** The edits that are an operation of their own. */
const ALONE = new Set<Edit['do']>(['undo', 'putBack', 'split', 'join']);
/** A field may have the name of something every object has. */
const ownOf = (value: Block['value'], field: string): Json | undefined => Object.hasOwn(value, field) ? value[field] : undefined;
const cellsOf = (value: Block['value']) => (value['fields'] ?? {}) as Block['value'];
/** `value` of a block of that type with one field or, of an item, one cell set or taken away. */
const withCell = (type: string, value: Block['value'], field: string, to: Json | undefined): Block['value'] =>
  type === 'item' && field !== 'tone' ? {...value, fields: withField(cellsOf(value), cellOf(field), to)} : withField(value, field, to);
/** What a block notes when `by` changes it. */
const changedNow = (block: Block, by: Author, at: number): Pick<Block, 'changedBy' | 'at' | 'changedBefore'> =>
  ({changedBy: by, at, changedBefore: same(block.changedBy, by) ? block.changedBefore : {at: block.at, by: block.changedBy}});

/** What the host has saved already that bears on an operation. */
interface Known {
  /** The row of the same author and id. */
  before: OperationRow | null;
  /** Whether a removed block had this ref. */
  used: (ref: Ref) => boolean;
  /** The row of a block that is gone from the surface; null for any other. For an undo with `went`, those too that a line joined then leads to. */
  removed: (ref: Ref) => RemovedRow | null;
  /**
   * For an undo, the act it takes back: the author's own of that id, else for a person Exo's. For a put back, the act that
   * removed the block, as its removed row names it: `operation`, of `by`. Null when there is none.
   */
  act: OperationRow | null;
  /** For an undo of an act that brought blocks back, the operation in which each had gone: `goneBefore` of live-moves.ts. Else left out. */
  went?: ReadonlyMap<Ref, OperationRow>;
  /**
   * For a split, the words of the text before and after its mark, as they are in this save. Null for any other edit, and
   * when the mark has no place in the text any more.
   */
  cut: {before: string; after: string} | null;
  /**
   * Every operation row after `act`, oldest first; for an undo of Exo's rounds, every one from the first act of those on. For changes of values, every
   * one after the first revision that the operation or one of its edits saw. For blocks brought back that went kept in a group, every one
   * from the first of their going on. Else empty.
   */
  later: readonly OperationRow[];
}
/**
 * Takes `operation` whole, once, or refuses it. `words` is asked for each text it changes, each text of a block
 * it removes, and the title of a column that may close, as the text is in this same save.
 * To learn which it will ask for, a host may first run it with '' for each: a refusal of that run counts only when it
 * asked for none, since an undo compares words. The run that counts asks for no other text.
 */
export function apply(surface: Surface, operation: Operation, known: Known, words: Words): Outcome {
  if (known.before !== null) return {ok: true, revision: known.before.revision, repeated: true, save: null};
  return decided(surface.revision, () => {
    if (operation.author.kind === 'person' && operation.round !== undefined) throw new Refused('invalid', "A person's operation has no round.");
    if (operation.author.kind === 'exo' && !(Number.isSafeInteger(operation.round) && Number(operation.round) >= 0)) throw new Refused('invalid', "An operation of Exo's needs its round, a whole number of 0 or more.");
    const why = whyOf(operation);
    if (operation.edits.length === 0) throw new Refused('invalid', 'An operation needs an edit.');
    const working = new Working(surface, operation, known.used, words), {id, author, time, seen, round, cause} = operation;
    for (const edit of operation.edits) working.run(edit, known);
    const {changed, removed, back, words: whole, suggests} = working.end(), revision = surface.revision + 1, {order, blocks} = working;
    const reworded = new Set(changed.filter(({ref, place, slots}) => slots.length > 0 || (place === 'made' && blocks.get(ref)?.slots.length)).map(({ref}) => ref));
    const isOrdered = order.length === surface.order.length && order.every((ref, n) => ref === surface.order[n]);
    const undoes = operation.edits.some(edit => edit.do === 'undo') ? known.act?.revision ?? null : null;
    return {ok: true, revision, repeated: false, ...suggests.length > 0 && {suggests}, save: {
      head: {format: 1, revision, other: revision, ordered: isOrdered ? surface.ordered : revision},
      order: isOrdered ? null : order,
      blocks: [...blocks.values()].filter(block => surface.blocks.get(block.ref) !== block).map(block => ({...block, typed: reworded.has(block.ref) ? revision : block.typed, other: revision})),
      removed,
      back,
      words: whole,
      operation: {author, id, time, seen, revision, undoes, ...working.undid === undefined ? {} : {undid: working.undid}, version: null, round: round ?? null, cause: cause ?? null, ...why !== null && changed.some(({place}) => place !== 'made') && {why}, changed},
    }};
  });
}

/**
 * Takes one accepted batch of a person's typing in `block`'s text `slot`, and saves two rows. An 'untyped' line of a kept group is
 * shut by it, and no operation says so: an undo of an older act may open the line again with a person's words in it.
 * The host's text knows a repeated batch, so it asks once for each. */
export function typed({revision, other, ordered}: Omit<Head, 'format'>, block: Block | undefined, author: Author, {ref, slot}: {ref: Ref; slot: string}): {ok: true; head: Head; block: Block} | Refusal {
  return decided(revision, () => {
    // Typing has no round and no record, so nothing of it could be undone.
    if (author.kind === 'exo') throw new Refused('denied', 'Exo changes words by operations, not by typing.');
    if (block === undefined) throw gone(ref);
    needText(block, slot);
    return {ok: true, head: {format: 1, revision: revision + 1, other, ordered}, block: {...theirs(block), keep: shut(block, slot), ...changedNow(block, author, revision + 1), typed: revision + 1}};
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

/**
 * The id under which the end of Exo's round is recorded, `changed` being the revision the round last changed the surface in.
 * So one call sent again finds its version, and a round that went on after its end gets another for what it did since.
 */
export const endOfRound = (round: number, changed: number) => `end of round ${String(round)} at ${String(changed)}`;
/** The round that such an id is of, and the revision it last changed the surface in; null for any other id. */
export function roundEnded(id: string): {round: number; changed: number} | null {
  const [, round, changed] = /^end of round (\d+) at (\d+)$/.exec(id) ?? [];
  return round === undefined || changed === undefined ? null : {round: Number(round), changed: Number(changed)};
}
/**
 * Records the finished change `done.id`: one version of the surface now, or the one its author has at this revision, since
 * they changed nothing after it. Another author's is not theirs, however alike, nor is another round's when this `endsRound`.
 * `at` is every operation row of this revision.
 */
export function finish(surface: Surface, done: {id: string; author: Author; time: string; surface: string; endsRound?: boolean}, known: {before: OperationRow | null; at: readonly OperationRow[]}, words: Words): Finished {
  const {revision} = surface, {id, author, time} = done;
  if (known.before !== null) return {ok: true, revision: known.before.revision, repeated: true, version: known.before.version, save: null};
  return decided(revision, () => {
    const answer = (version: string, row: VersionRow | null): Finished =>
      ({ok: true, revision, repeated: false, version, save: {operation: {author, id, time, seen: revision, revision, undoes: null, version, round: null, cause: null, changed: []}, version: row}});
    const recorded = known.at.flatMap(row => row.version === null ? [] : [{version: row.version, by: row.author}]), own = done.endsRound ? undefined : recorded.find(({by}) => same(by, author));
    if (own !== undefined) return answer(own.version, null);
    const others = new Set(recorded.map(({version}) => version)).size;
    // To everyone else the id is opaque.
    const name = others === 0 ? `v${String(revision)}` : `v${String(revision)}-${String(others + 1)}`;
    try { return answer(name, {id: name, revision, author, time, messages: messagesOfVersion(surface, done.surface, words)}); }
    catch (error) { throw new Refused('invalid', error instanceof Error ? error.message : String(error)); }
  });
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isAdded = (added: unknown) => added === undefined || (isRecord(added) && (added['why'] === undefined || typeof added['why'] === 'string'));
const isBlock = (row: unknown): row is Block => isRecord(row) && typeof row['ref'] === 'string' && typeof row['type'] === 'string' && isRecord(row['value'])
  && Array.isArray(row['slots']) && row['slots'].every(slot => typeof slot === 'string') && (row['parent'] === null || typeof row['parent'] === 'string')
  && (row['keep'] === null || isRecord(row['keep'])) && isAdded(row['added']) && isRecord(row['author']) && isRecord(row['changedBy']) && Array.isArray(row['moves'])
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
