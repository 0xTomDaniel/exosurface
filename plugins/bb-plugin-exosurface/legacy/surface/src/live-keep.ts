// What Keep holds against Exo, by block type, and how Exo is told. The rules of live-document.ts for a kept block; a
// person is only kept from removing one. The table names every field of blocks.ts: one that is there and not here, or
// here and not there, does not compile.
import type {Block} from './live-document.ts';
import type {BlockBody} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

/** The name that a block's priority has among its values. */
export const PRIORITY = 'priority';
type FieldOf<Value> = Value extends unknown ? keyof Value : never;
type Table = {readonly [Type in BlockBody['type']]: Readonly<Record<FieldOf<Extract<BlockBody, {type: Type}>['value']>, boolean>>};
/**
 * Whether Exo may still change a field once the block's words are kept: a time, an amount, a tick, a pick or a state. All
 * else is held: it is words, says what the block is, or gives it or takes from it a text or a field.
 */
const OPEN_UNDER_KEEP: Table = {
  text: {as: false, level: false, tone: false, titled: false},
  group: {as: false, example: false, open: false, summarized: false},
  items: {show: false, fields: false, max: false, highlight: false},
  // An item's `fields` are its cells: times, states and numbers. The words in a cell are a text, which is held.
  item: {fields: true, tone: false},
  // A number's unit and its own spelling are part of the amount, as they are in a cell.
  input: {holds: false, value: true, unit: true, as: true, picked: true, long: false, slider: false, many: false, chips: false},
  option: {sends: false},
  button: {action: false, sends: false, look: false},
  diagram: {},
};
/** Whether Keep lets Exo change `field` of `block`'s value, or its priority under that name; `cell:<field>` is a cell of an item. */
export function exoMayChange(block: Pick<Block, 'type' | 'keep'> | undefined, field: string): boolean {
  if (block === undefined) return false;
  if (block.keep === null) return true;
  if (field === PRIORITY) return block.keep.what !== 'value';
  const open = new Map(Object.entries(OPEN_UNDER_KEEP)).get(block.type) ?? {};
  return block.keep.what === 'words' && new Map(Object.entries(open)).get(field.startsWith('cell:') ? 'fields' : field) === true;
}

/** Whether Keep lets Exo change the words in the text `slot`: those typed in an input, which are its value, and those of an open line. */
export function exoMayWrite({type, keep}: Pick<Block, 'type' | 'keep'>, slot: string): boolean {
  return keep === null || (keep.open !== undefined && slot === '') || (keep.what === 'words' && type === 'input' && slot === 'value');
}

/** What is still open in a block whose words are kept; null when that is nothing. */
function openIn({type, value}: Pick<Block, 'type' | 'value'>): string | null {
  if (type === 'item') return 'its times, numbers and states';
  if (type === 'text') return value['as'] === 'heading' ? 'the blocks under it' : null;
  if (type !== 'input') return null;
  switch (value['holds']) {
    case 'check': return 'its tick';
    case 'time': return 'its time';
    case 'number': return 'its number';
    case 'choice': return 'what is picked';
    case 'words': return 'the words typed in it';
    default: return null;
  }
}
/** What Exo is told of a kept block that it tried to change: what is protected, and what it may still do. */
export function keptFromExo(block: Pick<Block, 'ref' | 'type' | 'value' | 'keep'>): string {
  const open = openIn(block), its = block.keep?.by.kind === 'exo' ? ' Exo kept it, so you may also stop keeping it.' : '';
  const group = block.keep?.group === undefined ? '' : ' in a group';
  if (block.keep?.open) return `The block ${block.ref} is an open line in a kept group: you may change its words${open === null ? '' : ` and ${open}`}, and comment on it. Only a person may do more with it, or move it or remove it.${its}`;
  return block.keep?.what === 'value'
    ? `The block ${block.ref} is kept${group} with its value: only a person may change anything in it, move it or remove it. You may still comment on it.${its}`
    : `The block ${block.ref} is kept${group}: only a person may change its words, move it or remove it, or change what it holds. You may still ${open === null ? '' : `change ${open}, and `}comment on it.${its}`;
}
