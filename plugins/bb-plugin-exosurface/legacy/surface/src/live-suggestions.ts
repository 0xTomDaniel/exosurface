// A person and Exo change the same time or amount, or the priority of the same line: the person's stands, whichever of the two comes first, and Exo's is a
// suggestion beside it, for a person to take or let go. The rules of live-document.ts for it. Suggestions are in no row:
// a host holds them, and asks `suggestionsAfter` which ones stand after each operation.
import {exoMayChange, PRIORITY} from './live-keep.ts';
import type {Block, ChangedBlock, OperationRow, Outcome} from './live-document.ts';
import {suggestibleSaid, type Suggestible} from '../../../../roam-plugin-exosurface/editor/surface-page.ts';
import type {FieldValue, NumberValue, Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

/** Exo's `value` for `field` of the block `ref`: "value", an input's time or amount, a cell, or its `PRIORITY`. `at`: the revision it was ruled on. */
export interface Suggestion {ref: Ref; field: string; value: Suggestible; at: number}
type Valued = Pick<Block, 'type' | 'value'>;
type Marked = Pick<Block, 'type' | 'value' | 'priority'>;

/** Under which name `field` is part of a time or an amount, a number and its unit being one; null when it is of neither. */
export function valueNamed({type, value}: Valued, field: string): string | null {
  if (type === 'item') return field.startsWith('cell:') ? field : null;
  return type === 'input' && (value['holds'] === 'time' || value['holds'] === 'number') && ['value', 'unit', 'as'].includes(field) ? 'value' : null;
}
/** The time or amount of that name in a block; null while it has none. No priority is one too. */
export function saidIn({type, value, priority}: Marked, name: string): Suggestible | null {
  if (name === PRIORITY) return {priority};
  if (type === 'item') {
    // Cast: a cell of a checked row.
    const cell = (value['fields'] as Record<string, FieldValue> | undefined)?.[name.slice('cell:'.length)];
    return cell === undefined || 'state' in cell ? null : cell;
  }
  if (valueNamed({type, value}, name) === null || value['value'] === null || value['value'] === '') return null;
  if (typeof value['value'] === 'string') return {time: value['value']};
  const {value: number, unit, as} = value;
  return {number, unit, ...as !== undefined && {as}} as NumberValue;
}
/** Whether both say the same, however it is spelled: "9:30" is "09:30", and "$7.00" is 7 with the unit "$". */
export function saysSame(one: Suggestible | null, two: Suggestible | null): boolean {
  if (one === null || two === null) return one === two;
  if ('priority' in one && 'priority' in two) return one.priority === two.priority;
  if ('number' in one && 'number' in two) return one.number === two.number && one.unit === two.unit;
  if ('time' in one && 'time' in two) return one.time.replace(/^\d:/, '0$&') === two.time.replace(/^\d:/, '0$&');
  return 'words' in one && 'words' in two && one.words === two.words;
}

/** A line that turns into another keeps its priority, and no value. */
const turns = (one: ChangedBlock, name: string) => one.turned === true && name !== PRIORITY;
const changes = (one: ChangedBlock, block: Valued, name: string) => turns(one, name) || (name === PRIORITY ? one.priority : one.fields.some(field => valueNamed(block, field) === name));
/** Who changed that value of `block` last after revision `since`, and what was there at `since`; null when nobody did. `later` has every operation after it, the oldest first. */
export function changedValue(block: Block, name: string, since: number, later: readonly OperationRow[]): {by: OperationRow['author']; was: Marked} | null {
  const its = later.filter(({revision}) => revision > since).flatMap(({author, changed}) => changed.flatMap(one => one.ref === block.ref && one.was !== null && changes(one, block, name) ? [{by: author, was: one.was}] : []));
  const [first] = its, last = its.at(-1);
  return first === undefined || last === undefined ? null : {by: last.by, was: first.was};
}

const told = (value: Suggestible) => 'priority' in value && value.priority === null ? `"${suggestibleSaid(value)}"` : suggestibleSaid(value);
/** What Exo is told of its values that stand beside a person's. `others`: where a person changed what it asked for too, and nothing of it is a suggestion. `isAll`: it asked for nothing else. */
export function standsBeside(suggests: readonly Suggestion[], others: ReadonlySet<Ref>, isAll: boolean): string {
  return [...suggests.map(({ref, value}) => `The block ${ref} was changed by someone else since, and theirs stands. Your ${told(value)} stands beside it as a suggestion they can take or let go: do not set it again unless a person asks for it.`),
    ...[...others].map(ref => `The block ${ref} was changed by someone else since.`),
    ...isAll ? [] : ['You may send your other changes again without it.']].join(' ');
}

/** Whether a suggestion that stood is still one after `outcome`; one of a later revision is as it was. */
function stays({ref, field, at}: Suggestion, outcome: Outcome): boolean {
  if (!outcome.ok || outcome.save === null || outcome.revision <= at) return true;
  const {operation, blocks} = outcome.save, one = operation.changed.find(changed => changed.ref === ref), now = blocks.find(block => block.ref === ref);
  return one === undefined || (now !== undefined && !changes(one, now, field) && exoMayChange(now, field));
}
/** The same of a value that Exo has to be told of: a person's further change leaves it one, unless that is Exo's value. */
function isStillLost({ref, field, value, at}: Suggestion, outcome: Outcome): boolean {
  if (!outcome.ok || outcome.save === null || outcome.revision <= at) return true;
  const {operation: {author, changed}, blocks} = outcome.save, one = changed.find(change => change.ref === ref), now = blocks.find(block => block.ref === ref);
  return one === undefined || (now !== undefined && !turns(one, field) && (!changes(one, now, field) || (author.kind === 'person' && !saysSame(value, saidIn(now, field)))));
}
/** `standing` with those that `outcome` adds, one a value, the newest: the very same list when nothing of them changed. */
function after(standing: readonly Suggestion[], outcome: Outcome, later: readonly Outcome[], isLeft: typeof stays): readonly Suggestion[] {
  const isOf = (one: Suggestion) => (other: Suggestion) => one.ref === other.ref && one.field === other.field;
  const fresh = (outcome.suggests ?? []).filter(one => later.every(next => isLeft(one, next)) && !standing.filter(isOf(one)).some(({at}) => at > one.at));
  const left = standing.filter(one => !fresh.some(isOf(one)) && isLeft(one, outcome));
  return fresh.length === 0 && left.length === standing.length ? standing : [...left, ...fresh];
}
/** The suggestions that stand after `outcome`, `standing` being those before it. `later`: what was ruled already of what came after it, if it is late. */
export function suggestionsAfter(standing: readonly Suggestion[], outcome: Outcome, later: readonly Outcome[] = []): readonly Suggestion[] {
  return after(standing, outcome, later, stays);
}
/**
 * Exo's values that a person's took the place of although it was told that they were in, after `outcome`: one a value, until its own
 * next change of it, or until it has its value after all. `standing` and `later` as in `suggestionsAfter`.
 */
export function overruledAfter(standing: readonly Suggestion[], outcome: Outcome, later: readonly Outcome[] = []): readonly Suggestion[] {
  return outcome.ok ? after(standing, outcome, later, isStillLost) : standing;
}
/** One of them as Exo reads of it, from its block now: its own value, the one that stands, null for none, and whether its own is still `beside` that, among the `suggested`. */
export interface Overruled {ref: Ref; exos: string; now: string | null; beside: boolean}
export function overruledIn(block: Block, {ref, field, value}: Suggestion, suggested: readonly Suggestion[]): Overruled {
  const now = saidIn(block, field);
  return {ref, exos: told(value), now: now === null ? null : told(now), beside: suggested.some(one => one.ref === ref && one.field === field && saysSame(one.value, value))};
}
