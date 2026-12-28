// A person and Exo change the same time or amount: the person's stands, whichever of the two comes first, and Exo's is a
// suggestion beside it, for a person to take or let go. The rules of live-document.ts for it. Suggestions are in no row:
// a host holds them, and asks `suggestionsAfter` which ones stand after each operation.
import {exoMayChange} from './live-keep.ts';
import type {Block, ChangedBlock, OperationRow, Outcome} from './live-document.ts';
import {shown} from '../../../../roam-plugin-exosurface/editor/surface-page.ts';
import type {FieldValue, NumberValue, Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

/** A time, an amount with its unit, or the words that stand for an amount in a cell. */
type Said = Exclude<FieldValue, {state: unknown}>;
/** Exo's `value` for `field` of the block `ref`: "value", an input's time or amount, or a cell. `at`: the revision it was ruled on. */
export interface Suggestion {ref: Ref; field: string; value: Said; at: number}
type Valued = Pick<Block, 'type' | 'value'>;

/** Under which name `field` is part of a time or an amount, a number and its unit being one; null when it is of neither. */
export function valueNamed({type, value}: Valued, field: string): string | null {
  if (type === 'item') return field.startsWith('cell:') ? field : null;
  return type === 'input' && (value['holds'] === 'time' || value['holds'] === 'number') && ['value', 'unit', 'as'].includes(field) ? 'value' : null;
}
/** The time or amount of that name in a block; null while it has none. */
export function saidIn({type, value}: Valued, name: string): Said | null {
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
export function saysSame(one: Said | null, two: Said | null): boolean {
  if (one === null || two === null) return one === two;
  if ('number' in one && 'number' in two) return one.number === two.number && one.unit === two.unit;
  if ('time' in one && 'time' in two) return one.time.replace(/^\d:/, '0$&') === two.time.replace(/^\d:/, '0$&');
  return 'words' in one && 'words' in two && one.words === two.words;
}

const changes = (one: ChangedBlock, block: Valued, name: string) => one.turned === true || one.fields.some(field => valueNamed(block, field) === name);
/** Who changed that value of `block` last after revision `since`, and what was there at `since`; null when nobody did. `later` has every operation after it, the oldest first. */
export function changedValue(block: Block, name: string, since: number, later: readonly OperationRow[]): {by: OperationRow['author']; was: Valued} | null {
  const its = later.filter(({revision}) => revision > since).flatMap(({author, changed}) => changed.flatMap(one => one.ref === block.ref && one.was !== null && changes(one, block, name) ? [{by: author, was: one.was}] : []));
  const [first] = its, last = its.at(-1);
  return first === undefined || last === undefined ? null : {by: last.by, was: first.was};
}

/** What Exo is told of its values that stand beside a person's. `isAll`: it asked for nothing else. */
export function standsBeside(suggests: readonly Suggestion[], isAll: boolean): string {
  return [...suggests.map(({ref, value}) => `The block ${ref} was changed by someone else since, and theirs stands. Your ${shown(value)} stands beside it as a suggestion they can take or let go: do not set it again unless a person asks for it.`),
    ...isAll ? [] : ['You may send your other changes again without it.']].join(' ');
}

/** The suggestions that stand after `outcome`, `standing` being those before it: the very same list when nothing of them changed. One a value, the newest. */
export function suggestionsAfter(standing: readonly Suggestion[], outcome: Outcome): readonly Suggestion[] {
  const fresh = outcome.suggests ?? [], save = outcome.ok ? outcome.save : null;
  const stays = ({ref, field, at}: Suggestion): boolean => {
    if (fresh.some(one => one.ref === ref && one.field === field)) return false;
    const one = save === null || outcome.revision <= at ? undefined : save.operation.changed.find(changed => changed.ref === ref), now = save?.blocks.find(block => block.ref === ref);
    return one === undefined || (now !== undefined && !changes(one, now, field) && exoMayChange(now, field));
  };
  const left = standing.filter(stays);
  return fresh.length === 0 && left.length === standing.length ? standing : [...left, ...fresh];
}

/**
 * Exo's values that a person's took the place of although it was told that they were in, after `outcome`: one a value, until its own
 * next change of it, or until it has its value after all. `standing` are those before it: the very same list when nothing changed.
 */
export function overruledAfter(standing: readonly Suggestion[], outcome: Outcome): readonly Suggestion[] {
  if (!outcome.ok || outcome.save === null) return standing;
  const {suggests: fresh = [], save: {operation: {author, changed}, blocks}} = outcome;
  const left = standing.filter(({ref, field, value}) => {
    if (fresh.some(one => one.ref === ref && one.field === field)) return false;
    const one = changed.find(change => change.ref === ref), now = blocks.find(block => block.ref === ref);
    return one === undefined || (now !== undefined && one.turned !== true && (!changes(one, now, field) || (author.kind === 'person' && !saysSame(value, saidIn(now, field)))));
  });
  return fresh.length === 0 && left.length === standing.length ? standing : [...left, ...fresh];
}
/** One of them as Exo reads of it, from its block now: its own value, the one that stands, null for none, and whether its own is still `beside` that, among the `suggested`. */
export interface Overruled {ref: Ref; exos: string; now: string | null; beside: boolean}
export function overruledIn(block: Block, {ref, field, value}: Suggestion, suggested: readonly Suggestion[]): Overruled {
  const now = saidIn(block, field);
  return {ref, exos: shown(value), now: now === null ? null : shown(now), beside: suggested.some(one => one.ref === ref && one.field === field && saysSame(one.value, value))};
}
