// An old version of a surface, or one block of it, brought back: which edits of the live document make the surface as it is now into
// that. They are for one operation of a person's, so one undo takes all of it back. A Keep holds: a kept block that the version
// does not have stays where it is, with what it holds and with the blocks it stands in, and a kept group stays together.
// A kept row keeps its columns too: one that the version has not, or has for something else, stays as it is now,
// with all that stands in it, and is empty in a row that comes back. A block brought back alone changes no other: a table then keeps every column it was given since.
// Comments, Keep and priorities are in no version, and no edit made here sets them.
import {groupOf} from './live-group.ts';
import {holds} from './live-moves.ts';
import {editsTo, Tree, type Written} from './live-write.ts';
import type {Block, Edit, Shown} from './live-document.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

/** A block as a version has it (`savedIn` of live-sections.ts). */
export type VersionBlock = Pick<Shown, 'ref' | 'type' | 'value' | 'words' | 'parent'>;
/** The surface as it stands, in reading order. */
interface Now {revision: number; blocks: readonly Shown[]}

const byRef = <T extends {ref: Ref}>(blocks: readonly T[]) => new Map(blocks.map(block => [block.ref, block]));
const refused = (why: string): Written => ({ok: false, reason: `${why} Nothing was changed.`});

/**
 * The edits that bring `version` back, or with `ref` that block of it alone; none when all is as it was. They hold for the
 * surface at `now.revision` and no other. Not ok when the version has no such block, or its place is gone.
 */
export function backEdits(now: Now, version: readonly VersionBlock[], ref?: Ref): Written {
  const written = ref === undefined ? wholeBack(now, version) : oneBack(now, version, ref);
  if (typeof written === 'string') return refused(written);
  if (!written.tree.isWhole()) return refused('Not every block would have a place on the surface.');
  const told = editsTo(now, written.blocks, written.tree, groupsOf(now.blocks));
  return told.ok ? {ok: true, edits: asBroughtBack(told.edits, now, written.blocks)} : told;
}

interface Target {blocks: ReadonlyMap<Ref, VersionBlock>; tree: Tree}

/** For each block of a kept group that stands in no other of it, all of those, in reading order: they move as one. */
function groupsOf(blocks: readonly Shown[]): Map<Ref, readonly Ref[]> {
  const its = byRef(blocks), tops = new Map<string, Ref[]>();
  for (const block of blocks) {
    const id = groupOf(block);
    if (id !== undefined && groupOf(its.get(block.parent ?? '')) !== id) tops.set(id, [...tops.get(id) ?? [], block.ref]);
  }
  return new Map([...tops.values()].flatMap(refs => refs.map(one => [one, refs] as const)));
}

function wholeBack({blocks}: Now, version: readonly VersionBlock[]): Target {
  const old = byRef(version), now = byRef(blocks), tree = Tree.of(version), nowTree = Tree.of(blocks);
  const stays = new Set<Ref>();
  for (const {ref, keep} of blocks) {
    if (keep === null || old.has(ref)) continue;
    for (const held of nowTree.whole(ref)) stays.add(held);
    for (let above = nowTree.parent(ref); above !== undefined && above !== null; above = nowTree.parent(above)) stays.add(above);
  }
  /** Whether a block can stand in `parent` as that is once the version is back. */
  const holdsNow = (parent: Ref, block: VersionBlock) => { const its = old.get(parent) ?? now.get(parent); return its !== undefined && holds(its, block); };
  // In reading order, so that what one stands in has its place already.
  for (const block of blocks) {
    const {ref} = block;
    if (!stays.has(ref) || old.has(ref)) continue;
    let {parent} = block;
    const siblings = nowTree.under(parent), its = tree.under(parent), n = siblings.indexOf(ref);
    const last = siblings.slice(0, n).filter(one => its.includes(one)).at(-1), next = siblings.slice(n + 1).find(one => its.includes(one));
    let before = last !== undefined ? its[its.indexOf(last) + 1] ?? null : next ?? null;
    // What it stood in may be of a kind again that holds no such block: then it stands after that.
    while (parent !== null && !holdsNow(parent, block)) {
      const around: Ref | null = tree.parent(parent) ?? null, there = tree.under(around);
      before = there[there.indexOf(parent) + 1] ?? null;
      parent = around;
    }
    tree.put([ref], parent, before);
  }
  for (const refs of new Set(groupsOf(blocks).values())) {
    // The version may have one of them inside another: they stand where the first that is in none of them does.
    const its = refs.filter(ref => tree.has(ref)), all = new Set(its), first = its.find(ref => !tree.isIn(all, ref)), parent = first === undefined ? undefined : tree.parent(first);
    if (first === undefined || parent === undefined || its.length === 1) continue;
    const siblings = tree.under(parent), before = siblings.slice(siblings.indexOf(first)).find(ref => !all.has(ref)) ?? null;
    tree.take(all);
    tree.put(its, parent, before);
  }
  const written = new Map(old);
  for (const [ref, was] of old) {
    const is = now.get(ref);
    if (was.type !== 'items' || is?.type !== 'items') continue;
    const kept = nowTree.under(ref).flatMap(row => stays.has(row) && !old.has(row) ? now.get(row) ?? [] : []);
    const {table, staying} = withColumns(was, is, id => kept.some(({value, words}) => (words[`cell:${id}`] ?? '') !== '' || Object.hasOwn(cellsOf({value}), id)));
    if (staying.length === 0) continue;
    written.set(ref, table);
    for (const row of version) if (row.parent === ref) {
      const its = inItems(row, old, written), today = now.get(row.ref), cells = {...cellsOf(its)}, words = {...its.words};
      for (const {id, holds: what} of staying) {
        const cell = today && Object.entries(cellsOf(today)).find(([name]) => name === id)?.[1];
        if (cell !== undefined) cells[id] = cell;
        if (what === 'words') words[`cell:${id}`] = today?.words[`cell:${id}`] ?? '';
      }
      written.set(row.ref, {...its, value: {...its.value, fields: cells}, words});
    }
  }
  return {blocks: written, tree};
}

interface Column {id: string; holds: string}
// Cast: the fields of a checked items block.
const columnsOf = ({value}: VersionBlock) => value['fields'] as unknown as readonly Column[];
/** A table as it `was`, with those columns it has now and had not, or had for something else, that are to stay: each behind the one it stands behind now, under its name of now. */
function withColumns(was: VersionBlock, is: VersionBlock, stays: (id: string) => boolean): {table: VersionBlock; staying: Column[]} {
  const here = columnsOf(is), then = new Map(columnsOf(was).map(one => [one.id, one])), staying = here.filter(({id, holds: what}) => then.get(id)?.holds !== what && stays(id));
  const own = new Map(staying.map(one => [one.id, one])), all = columnsOf(was).map(one => own.get(one.id) ?? one);
  for (const column of staying) {
    if (then.has(column.id)) continue;
    const last = here.slice(0, here.indexOf(column)).filter(({id}) => all.some(one => one.id === id)).at(-1);
    all.splice(all.findIndex(({id}) => id === last?.id) + 1, 0, column);
  }
  const names = Object.fromEntries(staying.map(({id}) => [`field:${id}`, is.words[`field:${id}`] ?? '']));
  return {table: {...was, value: {...was.value, fields: all.map(one => ({...one}))}, words: {...was.words, ...names}}, staying};
}

/** Why it cannot be brought back, in words, or how. */
function oneBack({blocks}: Now, version: readonly VersionBlock[], ref: Ref): Target | string {
  const old = byRef(version), now = byRef(blocks), was = old.get(ref), is = now.get(ref), tree = Tree.of(blocks);
  if (was === undefined) return `The version has no block ${ref}.`;
  if (is !== undefined) {
    const its = was.type === 'items' && is.type === 'items' ? withColumns(was, is, () => true).table : inItems(was, old, now, is);
    return {blocks: new Map([[ref, {...its, parent: is.parent}]]), tree};
  }
  const oldTree = Tree.of(version), back = new Map<Ref, VersionBlock>();
  let {parent} = was, beside = ref;
  // What it stood in is gone too: it stands where that did.
  while (parent !== null && !now.has(parent)) {
    beside = parent;
    parent = oldTree.parent(parent) ?? null;
  }
  for (let around = now.get(parent ?? ''); around !== undefined && !holds(around, was); around = now.get(parent ?? '')) {
    beside = around.ref;
    parent = around.parent;
  }
  if (parent === null && !holds(null, was)) return `The block ${ref} is a part of ${String(was.parent)}, which is not there now: bring that one back.`;
  const siblings = oldTree.under(oldTree.parent(beside) ?? null), its = tree.under(parent), n = siblings.indexOf(beside);
  const next = siblings.slice(n + 1).find(one => its.includes(one)), last = siblings.slice(0, Math.max(n, 0)).filter(one => its.includes(one)).at(-1);
  // A block that it was in and that holds it no more: after that one.
  const after = its.includes(beside) ? beside : last;
  const before = next ?? (after === undefined ? null : its[its.indexOf(after) + 1] ?? null);
  /** With what it held that is gone too; what stands elsewhere now stays there. */
  const put = (one: Ref, under: Ref | null, place: Ref | null): void => {
    const block = old.get(one);
    if (block === undefined || now.has(one)) return;
    back.set(one, {...one === ref ? inItems(block, old, now) : block, parent: under});
    tree.put([one], under, place);
    for (const held of oldTree.under(one)) put(held, one, null);
  };
  put(ref, parent, before);
  return {blocks: back, tree};
}

type Cells = Record<string, Block['value'][string]>;
const cellsOf = ({value}: Pick<VersionBlock, 'value'>) => (value['fields'] ?? {}) as Cells;
/**
 * A row or a step as it was, in the table as it is now: only what stands in a field that both have, holding the same. What `is` in
 * the other fields stays. Any other block, and a row whose table comes back with it, is as it was.
 */
function inItems(was: VersionBlock, old: ReadonlyMap<Ref, VersionBlock>, now: ReadonlyMap<Ref, VersionBlock>, is?: Shown): VersionBlock {
  const [table, then] = [now.get(is?.parent ?? was.parent ?? ''), old.get(was.parent ?? '')];
  if (was.type !== 'item' || table === undefined || then === undefined) return was;
  const fields = (of: VersionBlock) => new Map(columnsOf(of).map(({id, holds: what}) => [id, what]));
  const [here, there] = [fields(table), fields(then)], both = (id: string) => here.has(id) && here.get(id) === there.get(id);
  const slotIn = (slot: string) => !slot.startsWith('cell:') || both(slot.slice('cell:'.length));
  const mixed = <T>(mine: Record<string, T>, its: Record<string, T> | undefined, isBack: (name: string) => boolean): Record<string, T> =>
    Object.fromEntries([...Object.entries(its ?? {}).filter(([name]) => !isBack(name)), ...Object.entries(mine).filter(([name]) => isBack(name))]);
  return {...was, value: {...was.value, fields: mixed(cellsOf(was), is && cellsOf(is), both)}, words: mixed(was.words, is?.words, slotIn)};
}

/** `edits` where only a version can say what a block is: one that is gone comes back under its own ref, and a line and a divider become each other. */
function asBroughtBack(edits: Edit[], {blocks}: Now, written: ReadonlyMap<Ref, VersionBlock>): Edit[] {
  const now = byRef(blocks);
  return edits.flatMap((edit): Edit[] => {
    if (edit.do === 'insert') return [{do: 'bringBack', block: edit.block, words: edit.words, place: {parent: edit.parent, before: edit.before}}];
    if (edit.do !== 'turn') return [edit];
    const is = now.get(edit.ref);
    if (is?.type === 'group') return [{do: 'bringBack', block: {ref: edit.ref, ...edit.block}, words: written.get(edit.ref)?.words ?? {}, place: null}];
    // Only a plain line becomes a divider.
    return edit.block.type === 'group' && !(is?.type === 'text' && is.value['as'] === 'plain') ? [{do: 'turn', ref: edit.ref, block: {type: 'text', text: true, value: {as: 'plain'}}}, edit] : [edit];
  });
}
