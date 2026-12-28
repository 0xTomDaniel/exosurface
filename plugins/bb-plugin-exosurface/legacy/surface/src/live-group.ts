// A kept group: blocks beside one another that are kept as one, with all that stands in them. It is no block of its own, so
// that a heading in it keeps its section: each of its blocks names it in its Keep. Which blocks those are is ruled again at
// the end of every act. The rules of live-document.ts for it.
import {Refused, type Places} from './live-moves.ts';
import type {Block, ChangedBlock} from './live-document.ts';
import type {Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

export const groupOf = (block: Pick<Block, 'keep'> | null | undefined): string | undefined => block?.keep?.group;

/** The blocks of the group `id` that stand in no other of it, in reading order. */
export function topsOf(on: Places, id: string): Ref[] {
  return on.order.filter(ref => {
    const {keep, parent} = on.block(ref);
    return keep?.group === id && (parent === null || groupOf(on.block(parent)) !== id);
  });
}

/** What `refs` make as one group: they, and the whole of each group that one of them is in. */
export function together(on: Places, refs: readonly Ref[]): Ref[] {
  const chosen = new Set(refs.flatMap(ref => { const id = groupOf(on.block(ref)); return [ref, ...id === undefined ? [] : topsOf(on, id)]; }));
  const isIn = (ref: Ref | null): boolean => ref !== null && (chosen.has(ref) || isIn(on.block(ref).parent));
  const tops = on.order.filter(ref => chosen.has(ref) && !isIn(on.block(ref).parent)), [first = '', second] = tops;
  if (second === undefined) throw new Refused('invalid', 'A group is two blocks or more, beside one another.');
  const siblings = on.children(on.block(first).parent), at = siblings.indexOf(first);
  const other = tops.find((ref, n) => siblings[at + n] !== ref);
  if (other !== undefined) throw new Refused('place', `The block ${other} is not beside the others, so they cannot be kept as one.`);
  return tops;
}

/**
 * The blocks that are in another group than their Keep says, each with the one it is in, undefined for none. What this act
 * put (`came`) in a block of a group, or between two of them, is in it. What stands apart from most of its group is not.
 */
export function regrouped(on: Places, came: (ref: Ref) => boolean): Map<Ref, string | undefined> {
  const now = new Map<Ref, string | undefined>();
  const around = (ref: Ref) => now.get(on.block(ref).parent ?? '');
  // A block comes after the one it stands in.
  for (const ref of on.order) now.set(ref, around(ref) ?? groupOf(on.block(ref)));
  for (const id of new Set(now.values())) {
    if (id === undefined) continue;
    const runs: {tops: Ref[]; between: Ref[]}[] = [];
    for (const ref of on.order) {
      if (now.get(ref) !== id || around(ref) === id) continue;
      const run = runs.at(-1), last = run?.tops.at(-1), siblings = on.children(on.block(ref).parent);
      const between = last !== undefined && siblings.includes(last) ? siblings.slice(siblings.indexOf(last) + 1, siblings.indexOf(ref)) : null;
      if (run !== undefined && between?.every(came)) { run.tops.push(ref); run.between.push(...between); } else runs.push({tops: [ref], between: []});
    }
    const stayed = ({tops}: {tops: Ref[]}) => tops.filter(ref => !on.moved.has(ref)).length;
    const [main, ...apart] = runs.sort((one, two) => two.tops.length - one.tops.length || stayed(two) - stayed(one));
    for (const ref of main?.between ?? []) for (const held of on.whole(ref)) now.set(held, id);
    for (const ref of apart.flatMap(({tops}) => tops)) for (const held of on.whole(ref)) if (now.get(held) === id) now.set(held, undefined);
  }
  return new Map([...now].filter(([ref, id]) => id !== groupOf(on.block(ref))));
}

/**
 * The blocks an undo or a put back returned with the Keep of a group that ended while they were away: only they have it, and
 * by `over`, the acts it went back over, another block was in it. One that comes back whole, as a copy done again, has not ended.
 */
export function endedGroups(on: Places, over: readonly {changed: readonly ChangedBlock[]}[]): Ref[] {
  const its = (id: string) => on.order.filter(ref => groupOf(on.block(ref)) === id), back = [...on.back.keys()];
  return [...new Set(back.flatMap(ref => groupOf(on.block(ref)) ?? []))].flatMap(id => {
    const isAlone = its(id).every(ref => on.back.has(ref)), hadOthers = over.some(({changed}) => changed.some(one => groupOf(one.was) === id && !on.back.has(one.ref)));
    return isAlone && hadOthers ? its(id) : [];
  });
}

/** Whether every one of `refs` came into the group `id` in one of the acts `later`. */
export function allJoined(refs: readonly Ref[], id: string, later: readonly {changed: readonly ChangedBlock[]}[]): boolean {
  return refs.every(ref => later.some(({changed}) => changed.some(one => one.ref === ref && (one.place === 'made' || (one.keep && groupOf(one.was) !== id)))));
}
