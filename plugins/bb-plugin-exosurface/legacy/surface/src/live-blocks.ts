// Which blocks a live surface may hold: what fits each kind, which texts it has, and which other blocks it may name. The
// rules of live-document.ts for a type and its value; it asks them of every block an operation makes or changes the value
// of. The kinds themselves are blocks.ts: a kind, field or setting that is there and not here does not compile.
import {z} from 'zod/v4';
import {holds, Refused, type Places} from './live-moves.ts';
import type {Block} from './live-document.ts';
import type {BlockBody, Ref} from '../../../../roam-plugin-exosurface/editor/blocks.ts';

/** Names safe as an object key and as an A2UI component id ('root' is the page's own). */
const NAME = /^[a-zA-Z0-9_-]{1,80}$/;
const RESERVED = new Set(['root', '__proto__', 'constructor', 'prototype']);
export const isName = (name: string) => NAME.test(name) && !RESERVED.has(name);

const once = (refs: readonly string[]) => new Set(refs).size === refs.length;
const yes = z.literal(true).optional();
const TEXT = z.strictObject({type: z.literal('text'), value: z.discriminatedUnion('as', [
  z.strictObject({as: z.enum(['plain', 'caption', 'bullet'])}),
  z.strictObject({as: z.literal('heading'), level: z.literal([1, 2, 3, 4, 5])}),
  z.strictObject({as: z.literal('callout'), tone: z.enum(['note', 'decision', 'caution', 'good']).optional(), titled: yes}),
])});
const GROUP = z.strictObject({type: z.literal('group'), value: z.discriminatedUnion('as', [
  z.strictObject({as: z.enum(['columns', 'tabs', 'divider', 'tab'])}),
  z.strictObject({as: z.enum(['stack', 'card']), example: yes}),
  z.strictObject({as: z.literal('toggle'), open: z.boolean(), summarized: yes, example: yes}),
])});
const FIELDS = z.array(z.strictObject({
  // 'names' points out the column of the items' own names, so no field may be called that.
  id: z.string().refine(id => isName(id) && id !== 'names', 'a field needs a plain name as its id, and not "names"'),
  holds: z.enum(['words', 'time', 'state', 'number', 'goal']),
})).refine(fields => once(fields.map(({id}) => id)), 'two fields have one id');
const ITEMS = z.strictObject({type: z.literal('items'), value: z.strictObject({
  show: z.enum(['timeline', 'table', 'bars', 'line', 'fills']), fields: FIELDS, max: z.number().optional(), highlight: z.string().optional(),
}).refine(({fields, highlight}) => highlight === undefined || highlight === 'names' || fields.some(({id}) => id === highlight), 'it points out a field it does not have')});
// An empty cell is no value, so none may be blank: it would read back as nothing.
const said = z.string().min(1), spelled = said.optional();
const ITEM = z.strictObject({type: z.literal('item'), value: z.strictObject({
  fields: z.record(z.string(), z.union([
    z.strictObject({words: said}), z.strictObject({time: said}), z.strictObject({state: z.enum(['done', 'now', 'next', 'later', 'blocked'])}),
    z.strictObject({number: z.number(), unit: z.string(), as: spelled}),
  ])),
  tone: z.enum(['neutral', 'accent', 'good', 'caution', 'risk']).optional(),
})});
const INPUT = z.strictObject({type: z.literal('input'), value: z.discriminatedUnion('holds', [
  z.strictObject({holds: z.literal('check'), value: z.boolean()}),
  z.strictObject({holds: z.literal('words'), long: yes}),
  z.strictObject({holds: z.literal('time'), value: z.string().regex(/^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$/, 'a time is written 14:00, or empty while unset')}),
  z.strictObject({holds: z.literal('number'), value: z.number().nullable(), unit: z.string(), as: spelled, slider: z.strictObject({min: z.number(), max: z.number()}).refine(({min, max}) => min < max, 'its min is not below its max').optional()})
    .refine(({value, as}) => value !== null || as === undefined, 'it spells a number it does not have'),
  z.strictObject({holds: z.literal('choice'), many: z.boolean(), picked: z.array(z.string()).refine(once, 'it picks one option twice'), chips: yes})
    .refine(({many, picked}) => many || picked.length <= 1, 'it picks more than one option'),
])});
const OPTION = z.strictObject({type: z.literal('option'), value: z.strictObject({sends: z.string()})});
const BUTTON = z.strictObject({type: z.literal('button'), value: z.strictObject({action: z.string(), sends: z.array(z.string()).refine(once, 'it sends one input twice'), look: z.enum(['default', 'primary', 'borderless'])})});
const DIAGRAM = z.strictObject({type: z.literal('diagram'), value: z.strictObject({})});
const BODY = z.discriminatedUnion('type', [TEXT, GROUP, ITEMS, ITEM, INPUT, OPTION, BUTTON, DIAGRAM]);
type Checked = z.output<typeof BODY>;
type Whole<T> = T extends object ? {-readonly [K in keyof T]-?: Whole<Exclude<T[K], undefined>>} : T;
type Values<B extends {type: string; value: unknown}> = Whole<{[T in B['type']]: Extract<B, {type: T}>['value']}>;
/** A block as checked. It is `never`, and nothing below compiles, while a kind or a setting here is not as in blocks.ts. */
type Body = [Values<BlockBody>, Values<Checked>] extends [Values<Checked>, Values<BlockBody>] ? Checked : never;
type Field = z.output<typeof FIELDS>[number];

/** What `block` is, when its value fits its kind. */
function bodyOf({ref, type, value}: Pick<Block, 'ref' | 'type' | 'value'>): Body {
  if (type === 'media' || type === 'link') throw new Refused('invalid', `The block ${ref} is a ${type}, which a surface cannot hold yet.`);
  const read = BODY.safeParse({type, value});
  if (read.success) return read.data;
  const [issue] = read.error.issues;
  throw new Refused('invalid', `The block ${ref} does not fit its kind: ${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}.`);
}
/** The fields an item standing under `parent` has. */
function fieldsOf(parent: Block | null): readonly Field[] {
  const body = parent?.type === 'items' ? bodyOf(parent) : undefined;
  return body?.type === 'items' ? body.value.fields : [];
}
/** The slots of the texts a block has, as blocks.ts lists them. `fields` are those of the items block an item is in. */
function placesOf(body: Body, fields: readonly Field[]): string[] {
  switch (body.type) {
    case 'text': return body.value.as === 'callout' && body.value.titled ? ['', 'title'] : [''];
    case 'group':
      if (body.value.as === 'columns' || body.value.as === 'tabs' || body.value.as === 'divider') return [];
      return body.value.as === 'toggle' && body.value.summarized ? ['', 'summary'] : [''];
    case 'items': return ['', 'names', ...body.value.fields.map(({id}) => `field:${id}`)];
    case 'item': return ['', ...fields.filter(field => field.holds === 'words').map(({id}) => `cell:${id}`)];
    case 'input': return body.value.holds === 'words' ? ['', 'value'] : [''];
    case 'option': case 'button': return [''];
    case 'diagram': return ['', 'source'];
  }
}
/** What the second part of a split line is: its own kind where a list or a run goes on, else a plain line. Null: no line. */
export function secondPart(block: Block): Extract<BlockBody, {text: true}> | null {
  const body = bodyOf(block);
  if (body.type === 'input') return body.value.holds === 'check' ? {type: 'input', text: true, value: {holds: 'check', value: false}} : {type: 'text', text: true, value: {as: 'plain'}};
  if (body.type !== 'text') return null;
  return {type: 'text', text: true, value: body.value.as === 'heading' || body.value.as === 'callout' ? {as: 'plain'} : {as: body.value.as}};
}
/** Whether a line is nothing but its main words, and a tick that is not set, so that joining it to another loses nothing. */
export function isOnlyWords(block: Block): boolean {
  const body = bodyOf(block);
  return body.type === 'text' ? !(body.value.as === 'callout' && body.value.titled) : body.type === 'input' && body.value.holds === 'check' && !body.value.value;
}
/** The slots `block` has under `parent`, when its value fits its kind. */
export const slotsOf = (block: Block, parent: Block | null): string[] => placesOf(bodyOf(block), fieldsOf(parent));

/** Which values a cell takes in a field that holds each. Words in a words field are a text of the item, never a value. */
const CELLS: Record<Field['holds'], readonly string[]> = {words: [], time: ['time'], state: ['state'], number: ['number', 'words'], goal: ['number', 'words']};
const fits = (cell: object, held: Field['holds'] | undefined) => held !== undefined && CELLS[held].some(key => Object.hasOwn(cell, key));

/**
 * `block`'s value without what a change left behind, and the names of the fields that differ. `was` is its value before the
 * operation, or the one it was `made` with. A number's own spelling goes when the number or its unit changes and its spelling does not. A cell the item
 * had goes with its field; one of an item that an undo brought 'back' goes too when its field holds something else now.
 */
export function withoutStale(block: Block, {was, how}: {was: Block['value']; how: 'made' | 'changed' | 'back'}, parent: Block | null): {value: Block['value']; fields: string[]} {
  const {as, ...value} = block.value, asIs = {value: block.value, fields: []};
  if (block.type === 'input') return as !== undefined && as === was['as'] && (value['value'] !== was['value'] || value['unit'] !== was['unit']) ? {value, fields: ['as']} : asIs;
  const now = bodyOf(block), before = bodyOf({...block, value: was});
  if (now.type !== 'item' || before.type !== 'item') return asIs;
  const cells = {...block.value['fields'] as Block['value']}, holds = new Map(fieldsOf(parent).map(field => [field.id, field.holds])), changed: string[] = [];
  for (const [id, cell] of Object.entries(now.value.fields)) {
    const old = before.value.fields[id], held = holds.get(id);
    if (old === undefined) continue;
    if (how === 'back' ? !fits(cell, held) : how === 'changed' && held === undefined) Reflect.deleteProperty(cells, id);
    else if ('number' in cell && 'number' in old && cell.as !== undefined && cell.as === old.as && (cell.number !== old.number || cell.unit !== old.unit)) cells[id] = {number: cell.number, unit: cell.unit};
    else continue;
    changed.push(`cell:${id}`);
  }
  return changed.length > 0 ? {value: {...block.value, fields: cells}, fields: changed} : asIs;
}

/**
 * Refuses the block `ref`, which an operation made or changed `fields` of or `turned` into another kind, unless it still fits where it stands, what it
 * holds still fits in it, and all it names is there.
 */
export function checkBlock(on: Places, ref: Ref, {made, fields, turned}: {made: boolean; fields: readonly string[]; turned: boolean}): void {
  const block = on.block(ref), body = bodyOf(block), changed = (field: string) => fields.includes(field);
  if (turned || changed('as') || changed('holds')) {
    const wrong = holds(block.parent === null ? null : on.block(block.parent), block) ? on.children(ref).find(child => !holds(block, on.block(child))) : ref;
    if (wrong !== undefined) throw new Refused('place', `The block ${wrong} cannot stand where it is once ${ref} is changed so.`);
  }
  if (body.type === 'item') {
    const fields = new Map(fieldsOf(block.parent === null ? null : on.block(block.parent)).map(({id, holds}) => [id, holds]));
    // The row as it is saved: a schema's answer leaves out a key such as __proto__.
    for (const id of Object.keys(block.value['fields'] ?? {})) {
      const holds = fields.get(id), cell = body.value.fields[id] ?? {};
      if (holds === undefined) throw new Refused('invalid', `The block ${ref} has a value for ${JSON.stringify(id)}, which is no field of its items.`);
      if (!fits(cell, holds)) throw new Refused('invalid', `The block ${ref} has a value that does not fit its field ${id}, which holds ${holds}.`);
    }
  }
  // One that was there and is gone since does not stop a change of something else.
  if (!made && !turned && !changed('sends') && !changed('picked')) return;
  const named = body.type === 'button' ? body.value.sends : body.type === 'input' && body.value.holds === 'choice' ? body.value.picked : [];
  for (const other of named) {
    const there = on.blocks.get(other);
    if (there === undefined) throw new Refused('gone', `The block ${ref} names ${other}, which is not on this surface.`);
    if (body.type === 'input' && there.parent !== ref) throw new Refused('invalid', `The block ${ref} picks ${other}, which is no option of it.`);
    if (body.type === 'button' && (there.type !== 'input' || inExample(on, there))) throw new Refused('invalid', `The block ${ref} sends ${other}, which is no input, or one in an example.`);
  }
}
function inExample(on: Places, block: Block): boolean {
  return block.value['example'] === true || (block.parent !== null && inExample(on, on.block(block.parent)));
}
