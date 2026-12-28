// A live surface read by section, for Exo: the section a block is in, an index of them all, and search. It takes the blocks
// as a read gives them, in reading order with their words, and keeps nothing. A section is a heading and what moves with
// it (live-moves.ts); what stands before the first heading is the opening content, whose ref is null.
import {headingLevel, sectionEnd} from './live-moves.ts';
import type {Shown} from './live-document.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

/** `group`: kept as one with the others of that name. `open`: a line of it that Exo may write in. */
interface KeepRule {ref: Ref; keep: 'words' | 'value'; by: 'person' | 'exo'; group?: string; open?: 'always' | 'untyped'}
/** `path` is the headings' words, the outermost first, its own last. `keep`: what is kept in it, and around it. */
export interface Section {ref: Ref | null; path: string[]; blocks: Shown[]; keep: KeepRule[]}
/** `level` is the heading's, 0 for the opening content, which has a row when there is any. */
export interface IndexRow {ref: Ref | null; path: string[]; level: number}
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

const EXCERPT = 160;
/** About 160 letters of `text` around the `length` ones at `at`; "…" stands where it goes on. */
function excerptOf(text: string, at: number, length: number): string {
  const isInside = (place: number) => /^[\uDC00-\uDFFF]/.test(text.slice(place, place + 1));
  let from = Math.max(0, Math.min(at - Math.floor((EXCERPT - length) / 2), text.length - EXCERPT));
  if (length > EXCERPT) from = at;
  let to = Math.min(text.length, from + EXCERPT);
  if (isInside(from)) from--;
  if (isInside(to)) to++;
  return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`;
}
/** Every text and value that has `words` in it, upper and lower case alike, in reading order: one match each. */
export function search(blocks: readonly Shown[], words: string): Match[] {
  const sections = new Sections(blocks), sought = new RegExp(words.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), 'iu');
  return blocks.flatMap((block): Match[] => {
    const {ref, slots} = block, section = sections.homeOf(ref) ?? null;
    const texts: {slot?: string; text: string}[] = [...slots.map(slot => ({slot, text: block.words[slot] ?? ''})), ...valuesOf(block).map(text => ({text}))];
    return texts.flatMap(({text, ...slot}) => {
      const found = sought.exec(text);
      return found === null ? [] : [{ref, ...slot, section, path: sections.path(section), excerpt: excerptOf(text, found.index, found[0].length)}];
    });
  });
}
