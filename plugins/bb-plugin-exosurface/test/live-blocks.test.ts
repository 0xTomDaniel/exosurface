// Which blocks the live surface document takes, at its own interface: an insert or a change of a value in; the rows and the
// words to save out, or a refusal that names the block. What each kind is, is blocks.ts; the values below are typed by it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import type {BlockBody, Ref} from '../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {apply, readSurface, type Edit, type OperationRow} from '../legacy/surface/src/live-document.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const exo: Author = {kind: 'exo', session: 's1'};
type Words = Record<string, string>;
const insert = (ref: Ref, body: BlockBody, words: Words, parent: Ref | null = null, before: Ref | null = null): Edit => ({do: 'insert', block: {ref, ...body}, words, parent, before});
const value = (ref: Ref, field: string, to: unknown, words: {ref?: Ref; slot: string; text: string}[] = []) => ({do: 'value', ref, field, value: to, words}) as Edit;
const drop = (ref: Ref, field: string): Edit => ({do: 'value', ref, field});
const keep = (ref: Ref): Edit => ({do: 'keep', ref, keep: 'words'});

/** A surface kept as saved JSON, with its words, so that every read is a read after a restart. */
class Sheet {
  revision = 0;
  order = '[]';
  readonly rows = new Map<Ref, string>();
  readonly words = new Map<Ref, Words>();
  /** What the last operation changed, by ref. */
  changed = new Map<Ref, OperationRow['changed'][number]>();
  /** The rows of the operations, oldest first, for an undo. */
  readonly acts: OperationRow[] = [];
  /** The revision each author last saw; the newest when it is not given. */
  seen: number | undefined;
  try(author: Author, ...edits: Edit[]) {
    const act = this.acts.find(({id}) => edits.some(edit => edit.do === 'undo' && edit.operation === id)) ?? null;
    const read = readSurface({head: this.revision === 0 ? undefined : {format: 1, revision: this.revision, other: 0, ordered: 0}, order: JSON.parse(this.order), blocks: [...this.rows.values()].map(row => JSON.parse(row) as unknown)});
    assert.ok(read.ok, read.ok ? '' : read.reason);
    const outcome = apply(read.surface, {id: `op${String(this.revision)}`, author, time: '2026-12-26T18:00:00.000Z', seen: this.seen ?? this.revision, edits, ...author.kind === 'exo' ? {round: 12} : {}},
      {before: null, used: () => false, removed: () => null, cut: null, act, later: act === null ? [] : this.acts.filter(({revision}) => revision > act.revision)}, (ref, slot) => this.words.get(ref)?.[slot] ?? '');
    if (!outcome.ok) return outcome;
    assert.ok(outcome.save);
    const {head, order, blocks, removed, words, operation} = outcome.save;
    this.acts.push(structuredClone(operation));
    this.changed = new Map(operation.changed.map(one => [one.ref, one]));
    this.revision = head.revision;
    if (order !== null) this.order = JSON.stringify(order);
    for (const row of blocks) this.rows.set(row.ref, JSON.stringify(row));
    for (const {ref} of removed) this.rows.delete(ref);
    for (const {ref, slot, text} of words) this.words.set(ref, {...this.words.get(ref), [slot]: text});
    return outcome;
  }
  act(author: Author, ...edits: Edit[]): this {
    const outcome = this.try(author, ...edits);
    assert.ok(outcome.ok, outcome.ok ? '' : outcome.say);
    return this;
  }
  /** Asserts a refusal with `code` that names `ref` and left everything as it was. */
  refused(code: string, ref: Ref, author: Author, ...edits: Edit[]): void {
    const before = structuredClone(this), outcome = this.try(author, ...edits);
    assert.ok(!outcome.ok, `refused: ${JSON.stringify(edits)}`);
    assert.equal(outcome.code, code, outcome.say);
    assert.ok(outcome.say.includes(`The block ${ref} `), outcome.say);
    assert.deepEqual(structuredClone(this), before, 'a refusal changes nothing');
  }
  /** A block as it reads back: what it is, its words and who made it. */
  block(ref: Ref) {
    const {type, value: held, slots, parent, author} = JSON.parse(this.rows.get(ref) ?? '{}') as Record<string, unknown>;
    return {type, value: held, slots, parent, author, words: this.words.get(ref)};
  }
}
/** Asserts that `wrong`, which the types already rule out, is refused as the value of a block of `body`'s kind. */
const unfit = (sheet: Sheet, body: BlockBody, words: Words, parent: Ref | null, ...wrong: unknown[]) => {
  for (const held of wrong) sheet.refused('invalid', 'n', exo, insert('n', {...body, value: held} as BlockBody, words, parent));
};
const line: BlockBody = {type: 'text', text: true, value: {as: 'plain'}};

void test('rule: a text block goes in with its words, its value as given; one that does not fit is refused by name', () => {
  const sheet = new Sheet(), titled: BlockBody = {type: 'text', text: true, value: {as: 'callout', tone: 'caution', titled: true}};
  sheet.act(exo, insert('a', titled, {'': 'Bring cash', title: 'Mind'}), insert('b', {type: 'text', text: true, value: {as: 'heading', level: 5}}, {'': ''}));
  assert.deepEqual(sheet.block('a'), {type: 'text', value: titled.value, slots: ['', 'title'], parent: null, author: exo, words: {'': 'Bring cash', title: 'Mind'}});
  assert.deepEqual(sheet.block('b'), {type: 'text', value: {as: 'heading', level: 5}, slots: [''], parent: null, author: exo, words: {'': ''}});
  assert.ok(![...sheet.rows.values()].some(row => row.includes('Bring cash')), 'the rows hold no words');
  unfit(sheet, line, {'': ''}, null, {}, null, {as: 'heading'}, {as: 'heading', level: 6}, {as: 'plain', tone: 'note'}, {as: 'callout', titled: false}, {as: 'toggle'});
  for (const words of [{}, {'': 'x', title: 'y'}, {'': 1}, {'': 'x', ['__proto__']: 'y'}]) sheet.refused('invalid', 'n', ann, insert('n', line, words as Words));
  sheet.refused('invalid', 'n', ann, insert('n', titled, {'': 'no title'}));
  sheet.refused('invalid', 'n', ann, {do: 'insert', block: {ref: 'n', ...line, text: false} as unknown as {ref: Ref} & BlockBody, words: {}, parent: null, before: null});
});

const group = (held: Extract<BlockBody, {type: 'group'; text: true}>['value']) => ({type: 'group', text: true, value: held}) as BlockBody;
const COLUMNS: BlockBody = {type: 'group', text: false, value: {as: 'columns'}}, TABS: BlockBody = {type: 'group', text: false, value: {as: 'tabs'}};

void test('rule: groups go in with what they hold, as one operation; each holds only what its kind may', () => {
  const sheet = new Sheet(), stack = group({as: 'stack'}), toggle = group({as: 'toggle', open: false, summarized: true, example: true});
  sheet.act(ann, insert('k', COLUMNS, {}), insert('k1', stack, {'': ''}, 'k'), insert('l1', line, {'': 'left'}, 'k1'), insert('k2', stack, {'': 'Right'}, 'k'),
    insert('t', TABS, {}), insert('t1', group({as: 'tab'}), {'': 'One'}, 't'), insert('g', toggle, {'': 'More', summary: 'in short'}, 't1'), insert('d', {type: 'group', text: false, value: {as: 'divider'}}, {}));
  assert.deepEqual([sheet.revision, sheet.order], [1, '["k","k1","l1","k2","t","t1","g","d"]'], 'a new column with a title stays, though it holds nothing');
  assert.deepEqual(sheet.block('g'), {type: 'group', value: toggle.value, slots: ['', 'summary'], parent: 't1', author: ann, words: {'': 'More', summary: 'in short'}});
  assert.deepEqual([sheet.block('k').slots, sheet.block('t1').slots], [[], ['']]);
  unfit(sheet, stack, {'': ''}, null, {as: 'card', example: false}, {as: 'toggle'}, {as: 'tab', example: true}, {as: 'stack', open: true}, {as: 'row'});
  for (const [body, words, parent] of [[line, {'': ''}, 'k'], [stack, {'': ''}, 't'], [group({as: 'tab'}), {'': ''}, null], [line, {'': ''}, 'd'], [line, {'': ''}, 'a1']] as const) {
    if (parent === 'a1') sheet.act(ann, insert('a1', line, {'': ''}));
    sheet.refused('place', 'n', exo, insert('n', body, words, parent));
  }
});

const TABLE = {type: 'items', text: true, value: {show: 'table', max: 40, highlight: 'names', fields: [
  {id: 'w', holds: 'words'}, {id: 't', holds: 'time'}, {id: 's', holds: 'state'}, {id: 'n', holds: 'number'}, {id: 'g', holds: 'goal'},
]}} as const satisfies BlockBody;
const HEADS = {'': 'Packing', names: 'What', 'field:w': 'Note', 'field:t': 'When', 'field:s': 'State', 'field:n': 'Weight', 'field:g': 'Goal'};
const item = (fields: Extract<BlockBody, {type: 'item'}>['value']['fields'], tone?: 'risk') => ({type: 'item', text: true, value: tone ? {fields, tone} : {fields}}) as const satisfies BlockBody;

void test('rule: a table goes in with its rows as one operation; one row that is not valid refuses all of it', () => {
  const sheet = new Sheet();
  const full = item({t: {time: '14:00'}, s: {state: 'now'}, n: {number: 1200.5, unit: '$', as: '$1,200.50'}, g: {words: 'about 400 pages'}}, 'risk');
  const table = [insert('i', TABLE, HEADS), insert('r1', full, {'': 'Bag', 'cell:w': 'blue'}, 'i'), insert('r2', item({}), {'': '', 'cell:w': ''}, 'i')];
  const row = {'': 'x', 'cell:w': ''};
  for (const wrong of [
    {w: {words: 'x'}}, {t: {words: 'x'}}, {t: {time: ''}}, {s: {state: 'soon'}}, {s: {time: '9:00'}}, {n: {number: 1}}, {n: {number: '1', unit: ''}}, {n: {number: Infinity, unit: ''}},
    {n: {words: ''}}, {n: {number: 1, unit: '', as: ''}}, {g: {state: 'now'}}, {other: {time: '9:00'}}, {n: {number: 1, unit: '', words: 'one'}}, JSON.parse('{"__proto__": {"time": "9:00"}}'),
  ] as never[]) sheet.refused('invalid', 'r3', exo, ...table, insert('r3', item(wrong), row, 'i'));
  sheet.refused('invalid', 'r3', exo, ...table, insert('r3', item({}), {'': 'x'}, 'i'));
  sheet.refused('invalid', 'r3', exo, ...table, insert('r3', item({}), {...row, 'cell:n': '20'}, 'i'));
  sheet.act(exo, ...table, insert('r3', item({n: {number: -2, unit: ''}}), row, 'i'));
  assert.equal(sheet.revision, 1);
  assert.deepEqual(sheet.block('i'), {type: 'items', value: TABLE.value, slots: Object.keys(HEADS), parent: null, author: exo, words: HEADS});
  assert.deepEqual(sheet.block('r1'), {type: 'item', value: full.value, slots: ['', 'cell:w'], parent: 'i', author: exo, words: {'': 'Bag', 'cell:w': 'blue'}});
  sheet.refused('place', 'n', ann, insert('n', item({}), {'': ''}));
  sheet.refused('place', 'n', ann, insert('n', line, {'': ''}, 'i'));
});

void test("rule: an items block's fields have ids of their own, none of them 'names', and it points out one it has", () => {
  const sheet = new Sheet(), words = {'': '', names: '', 'field:a': ''}, fields = [{id: 'a', holds: 'words'}];
  unfit(sheet, TABLE, words, null, {show: 'table'}, {show: 'pie', fields}, {show: 'table', fields: [{id: 'names', holds: 'words'}]}, {show: 'table', fields: [...fields, ...fields]},
    {show: 'table', fields: [{id: '__proto__', holds: 'words'}]}, {show: 'table', fields: [{id: 'a b', holds: 'words'}]}, {show: 'table', fields: [{id: 'a', holds: 'link'}]}, {show: 'table', fields, highlight: 'b'}, {show: 'table', fields, max: NaN});
});

const input = (held: Extract<BlockBody, {type: 'input'}>['value']): BlockBody => ({type: 'input', text: true, value: held});
const option: BlockBody = {type: 'option', text: true, value: {sends: 'yes'}};

void test('rule: every input goes in, a choice with its options and what they hold, its picks among them', () => {
  const sheet = new Sheet(), choice = input({holds: 'choice', many: true, picked: ['o1', 'o2'], chips: true}), L = {'': 'Label'};
  const plain = [{holds: 'check', value: false}, {holds: 'time', value: ''}, {holds: 'time', value: '14:00'}, {holds: 'number', value: null, unit: 'kg'}, {holds: 'number', value: 7.5, unit: '', as: '7.50', slider: {min: 0, max: 10}}] as const;
  sheet.act(exo, insert('w', input({holds: 'words', long: true}), {...L, value: 'typed'}), insert('c', choice, L), insert('o1', option, L, 'c'), insert('l', line, L, 'o1'), insert('o2', option, L, 'c'), ...plain.map((held, n) => insert(`p${String(n)}`, input(held), L)));
  assert.deepEqual(sheet.block('w'), {type: 'input', value: {holds: 'words', long: true}, slots: ['', 'value'], parent: null, author: exo, words: {'': 'Label', value: 'typed'}});
  assert.deepEqual([sheet.block('c').value, sheet.block('o1'), sheet.block('l').parent], [choice.value, {type: 'option', value: {sends: 'yes'}, slots: [''], parent: 'c', author: exo, words: L}, 'o1']);
  assert.deepEqual(plain.map((_, n) => sheet.block(`p${String(n)}`).value), plain);
  unfit(sheet, input({holds: 'check', value: true}), L, null, {holds: 'check', value: 'yes'}, {holds: 'time', value: '25:00'}, {holds: 'time', value: 'soon'}, {holds: 'number', value: 1}, {holds: 'number', value: null, unit: '', as: 'none'},
    {holds: 'number', value: 1, unit: '', slider: {min: 5, max: 5}}, {holds: 'words', value: 'x'}, {holds: 'choice', many: false}, {holds: 'choice', many: true, picked: ['o1', 'o1']}, {holds: 'choice', many: false, picked: ['o1', 'o2']});
  const one = (...picked: Ref[]) => insert('n', input({holds: 'choice', many: false, picked}), L);
  for (const ref of ['nowhere', 'o1', 'l']) sheet.refused(ref === 'nowhere' ? 'gone' : 'invalid', 'n', ann, one(ref), insert('n1', option, L, 'n'));
  sheet.refused('place', 'n', ann, insert('n', option, L));
  sheet.refused('place', 'n', ann, insert('n', line, L, 'c'));
  sheet.refused('place', 'n', ann, insert('n', option, L, 'w'));
});

void test('rule: a button goes in when each input it sends is there and in no example, also one the same operation adds later', () => {
  const sheet = new Sheet(), L = {'': 'Go'}, button = (...sends: Ref[]): BlockBody => ({type: 'button', text: true, value: {action: 'book', sends, look: 'primary'}});
  const check = input({holds: 'check', value: true});
  sheet.act(ann, insert('b', button('i1', 'i2'), L), insert('i1', check, L), insert('i2', check, L), insert('x', group({as: 'card', example: true}), L), insert('x1', group({as: 'stack'}), L, 'x'), insert('i3', check, L, 'x1'));
  assert.deepEqual(sheet.block('b'), {type: 'button', value: {action: 'book', sends: ['i1', 'i2'], look: 'primary'}, slots: [''], parent: null, author: ann, words: L});
  sheet.refused('gone', 'n', exo, insert('n', button('i1', 'nowhere'), L));
  sheet.refused('invalid', 'n', exo, insert('n', button('b'), L));
  sheet.refused('invalid', 'n', exo, insert('n', button('i3'), L));
  unfit(sheet, button(), L, null, {action: 'book', sends: ['i1', 'i1'], look: 'primary'}, {action: 'book', sends: [], look: 'loud'}, {sends: [], look: 'default'});
});

void test('rule: a diagram goes in with its source; media and links are refused for now', () => {
  const sheet = new Sheet(), diagram: BlockBody = {type: 'diagram', text: true, value: {}}, words = {'': 'Trip', source: 'graph LR; a-->b'};
  sheet.act(exo, insert('m', diagram, words));
  assert.deepEqual(sheet.block('m'), {type: 'diagram', value: {}, slots: ['', 'source'], parent: null, author: exo, words});
  unfit(sheet, diagram, words, null, {source: 'graph'});
  for (const type of ['media', 'link', 'poem']) sheet.refused('invalid', 'n', ann, {do: 'insert', block: {ref: 'n', type, text: true, value: {}} as unknown as {ref: Ref} & BlockBody, words: {'': ''}, parent: null, before: null});
});

void test('rule: Exo puts nothing into a kept block, however deep, by an insert or a move; under a kept heading it may', () => {
  const sheet = new Sheet(), L = {'': ''}, heading: BlockBody = {type: 'text', text: true, value: {as: 'heading', level: 1}};
  sheet.act(ann, insert('h', heading, L), insert('g', group({as: 'card'}), L), insert('g1', group({as: 'stack'}), L, 'g'), insert('l', line, L), keep('h'), keep('g'));
  sheet.act(exo, insert('u', line, {'': 'Soup'}, null, 'g'));
  assert.equal(sheet.order, '["h","u","g","g1","l"]');
  const move = (parent: Ref): Edit => ({do: 'move', ref: 'l', parent, before: null});
  for (const parent of ['g', 'g1']) for (const edit of [insert('n', line, L, parent), move(parent)]) sheet.refused('kept', 'g', exo, edit);
  sheet.act(ann, insert('n', line, L, 'g1'), move('g'));
});

void test('rule: a later change of a value fits as a whole at the end of the operation, and may take a field away', () => {
  const sheet = new Sheet(), L = {'': 'x'};
  sheet.act(ann, insert('a', line, L), insert('b', {type: 'text', text: true, value: {as: 'bullet'}}, L), insert('b1', line, L, 'b'), insert('c', input({holds: 'choice', many: false, picked: ['o']}), L), insert('o', option, L, 'c'));
  sheet.act(exo, value('a', 'as', 'heading'), value('a', 'level', 2));
  assert.deepEqual(sheet.block('a').value, {as: 'heading', level: 2});
  sheet.refused('invalid', 'a', exo, value('a', 'as', 'plain'));
  sheet.refused('invalid', 'a', exo, value('a', 'level', 9));
  sheet.act(exo, drop('a', 'level'), value('a', 'as', 'plain'));
  assert.deepEqual([sheet.block('a').value, sheet.changed.get('a')?.fields], [{as: 'plain'}, ['level', 'as']]);
  sheet.refused('place', 'b1', ann, value('b', 'as', 'plain'));
  sheet.refused('gone', 'c', ann, value('c', 'picked', ['nowhere']));
  sheet.act(ann, value('c', 'picked', []));
});

void test("rule: a number's own spelling goes when the number or its unit changes and no new one is given, in an input and in a row", () => {
  const sheet = new Sheet(), L = {'': ''}, one = {type: 'items', text: true, value: {show: 'table', fields: [{id: 'n', holds: 'number'}, {id: 'm', holds: 'number'}]}} as const;
  const held = (number: number, as: string) => ({number, unit: '$', as});
  sheet.act(ann, insert('p', input({holds: 'number', value: 1200, unit: '$', as: '$1,200'}), L), insert('i', one, {'': '', names: '', 'field:n': '', 'field:m': ''}), insert('r', item({n: held(1200, '$1,200'), m: held(5, '5.00')}), L, 'i'));
  sheet.act(ann, value('p', 'value', 1200), value('p', 'slider', {min: 0, max: 2000}));
  assert.equal((sheet.block('p').value as {as?: string}).as, '$1,200');
  sheet.act(exo, value('p', 'value', 1500), value('p', 'as', '$1,500'));
  assert.equal((sheet.block('p').value as {as?: string}).as, '$1,500');
  sheet.act(ann, value('p', 'value', null));
  assert.deepEqual(sheet.block('p').value, {holds: 'number', value: null, unit: '$', slider: {min: 0, max: 2000}});
  sheet.act(exo, value('p', 'value', 1500), value('p', 'as', '$1,500'));
  sheet.act(ann, value('p', 'unit', 'kg'));
  assert.deepEqual(sheet.block('p').value, {holds: 'number', value: 1500, unit: 'kg', slider: {min: 0, max: 2000}});
  sheet.act(exo, value('r', 'cell:n', held(30, '$1,200')), value('r', 'cell:m', held(6, '6.0')));
  assert.deepEqual(sheet.block('r').value, {fields: {n: {number: 30, unit: '$'}, m: held(6, '6.0')}});
  sheet.act(exo, value('r', 'cell:m', {number: 6, unit: 'kg', as: '6.0'}));
  assert.deepEqual(sheet.block('r').value, {fields: {n: {number: 30, unit: '$'}, m: {number: 6, unit: 'kg'}}});
});

void test('rule: a value change that adds a text takes its words along, one that drops a text records them; a table does so in its rows', () => {
  const sheet = new Sheet(), L = {'': 'x'}, fields = [{id: 'w', holds: 'words'}, {id: 'n', holds: 'number'}], added = {id: 'z', holds: 'words'};
  const table = {type: 'items', text: true, value: {show: 'table', fields: [{id: 'w', holds: 'words'}, {id: 'n', holds: 'number'}]}} as const;
  sheet.act(ann, insert('a', {type: 'text', text: true, value: {as: 'callout'}}, L), insert('i', table, {'': '', names: '', 'field:w': 'Note', 'field:n': 'Kilos'}),
    ...['r', 's'].map(ref => insert(ref, item({n: {number: 1, unit: 'kg'}}), {'': ref, 'cell:w': `${ref} note`}, 'i')));
  sheet.act(exo, value('a', 'titled', true, [{slot: 'title', text: 'Mind'}]));
  assert.deepEqual([sheet.block('a').slots, sheet.block('a').words], [['', 'title'], {'': 'x', title: 'Mind'}]);
  sheet.act(ann, drop('a', 'titled'));
  assert.deepEqual([sheet.block('a').slots, sheet.block('a').words, sheet.changed.get('a')?.was?.words], [[''], {'': 'x', title: 'Mind'}, {title: 'Mind'}], 'the text stays stored');
  sheet.act(ann, value('a', 'titled', true));
  assert.equal(sheet.block('a').words?.['title'], '', 'a new text starts empty, whatever was there before');

  sheet.act(exo, value('i', 'fields', [...fields, added], [{slot: 'field:z', text: 'Where'}, {ref: 's', slot: 'cell:z', text: 'attic'}]));
  assert.deepEqual([sheet.block('i').words?.['field:z'], sheet.block('r').words?.['cell:z'], sheet.block('s').words?.['cell:z'], sheet.block('s').slots], ['Where', '', 'attic', ['', 'cell:w', 'cell:z']]);
  for (const words of [[{slot: 'field:w', text: 'not new'}], [{slot: 'title', text: 'x'}]]) sheet.refused('invalid', 'i', ann, value('i', 'fields', [...fields, added], words));
  sheet.refused('invalid', 'a', ann, value('i', 'fields', [...fields, added], [{ref: 'a', slot: 'title', text: 'x'}]));
  sheet.refused('invalid', 'i', exo, value('i', 'fields', [...fields, added, {id: 'names', holds: 'words'}]));
  sheet.refused('invalid', 'r', exo, value('i', 'fields', [{id: 'w', holds: 'words'}, {id: 'n', holds: 'time'}, added]));

  sheet.act(ann, keep('r'));
  sheet.act(exo, value('i', 'fields', [...fields, added, {id: 'y', holds: 'words'}]));
  sheet.refused('kept', 'r', exo, value('i', 'fields', [...fields, added, {id: 'y', holds: 'words'}, {id: 'v', holds: 'words'}], [{ref: 'r', slot: 'cell:v', text: 'mine'}]));
  sheet.refused('kept', 'r', exo, value('i', 'fields', fields.slice(0, 1)));
  sheet.refused('kept', 'r', exo, value('i', 'fields', fields.slice(1)));
  sheet.act(ann, value('i', 'fields', []));
  assert.deepEqual([sheet.block('i').slots, sheet.block('s').slots, sheet.block('s').value, sheet.block('r').value], [['', 'names'], [''], {fields: {}}, {fields: {}}]);
  const was = sheet.changed.get('s')?.was;
  assert.deepEqual([was?.words, was?.value, sheet.changed.get('i')?.was?.words], [{'cell:w': 's note', 'cell:z': 'attic', 'cell:y': ''}, {fields: {n: {number: 1, unit: 'kg'}}}, {'field:w': 'Note', 'field:n': 'Kilos', 'field:z': 'Where', 'field:y': ''}]);
});

void test('rule: a row changes one cell at a time, so two people in different cells of it both keep their change', () => {
  const sheet = new Sheet(), bob: Author = {kind: 'person', person: 'p2', name: 'Bob'}, row = {'': 'Bag', 'cell:w': ''};
  sheet.act(ann, insert('i', TABLE, HEADS), insert('r', item({t: {time: '9:00'}, s: {state: 'next'}}, 'risk'), row, 'i'), insert('q', item({}), row, 'i'));
  sheet.seen = sheet.revision;
  sheet.act(ann, value('r', 'cell:t', {time: '14:00'}));
  sheet.act(bob, value('r', 'cell:n', {number: 20, unit: 'kg'}));
  assert.deepEqual([sheet.block('r').value, sheet.changed.get('r')?.fields], [{fields: {t: {time: '14:00'}, s: {state: 'next'}, n: {number: 20, unit: 'kg'}}, tone: 'risk'}, ['cell:n']]);
  sheet.seen = undefined;
  sheet.act(exo, drop('r', 'cell:s'));
  assert.deepEqual([sheet.block('r').value, sheet.changed.get('r')?.fields], [{fields: {t: {time: '14:00'}, n: {number: 20, unit: 'kg'}}, tone: 'risk'}, ['cell:s']]);
  for (const edit of [value('r', 'fields', {}), drop('r', 'fields'), value('r', 'cell:t', {state: 'now'}), value('r', 'cell:w', {words: 'x'}), value('r', 'cell:other', {time: '9:00'}), value('r', 'cell:__proto__', {time: '9:00'}), value('r', 'cell:', {time: '9:00'})])
    sheet.refused('invalid', 'r', ann, edit);
  sheet.refused('invalid', 'i', ann, value('i', 'cell:t', {time: '9:00'}));
  sheet.act(ann, value('i', 'fields', [{id: 'w', holds: 'words'}, {id: 't', holds: 'time'}]), drop('i', 'highlight'));
  assert.deepEqual([sheet.changed.get('r')?.fields, sheet.changed.get('q')], [['cell:n'], undefined], 'a row that loses nothing is not changed');
});

void test("rule: a removed row that is put back has the fields its table has now, and only cells that fit them", () => {
  const sheet = new Sheet(), one = [{id: 'w', holds: 'words'}, {id: 'n', holds: 'number'}, {id: 't', holds: 'time'}, {id: 's', holds: 'state'}] as const;
  sheet.act(ann, insert('i', {type: 'items', text: true, value: {show: 'table', fields: one}}, {'': '', names: '', 'field:w': '', 'field:n': '', 'field:t': '', 'field:s': ''}), insert('r', item({n: {number: 1, unit: ''}, t: {time: '9:00'}, s: {state: 'now'}}), {'': 'r', 'cell:w': 'old'}, 'i'));
  sheet.act(ann, {do: 'remove', ref: 'r'});
  sheet.act(ann, value('i', 'fields', [{id: 'z', holds: 'words'}, {id: 't', holds: 'state'}, {id: 's', holds: 'state'}]));
  sheet.act(ann, {do: 'undo', operation: 'op1'});
  assert.deepEqual([sheet.block('r').value, sheet.block('r').slots, sheet.block('r').words?.['cell:z']], [{fields: {s: {state: 'now'}}}, ['', 'cell:z'], '']);
  assert.deepEqual(sheet.acts[1]?.changed.find(({ref}) => ref === 'r')?.was?.value, {fields: {n: {number: 1, unit: ''}, t: {time: '9:00'}, s: {state: 'now'}}}, 'the removal keeps what the row had');
  sheet.act(ann, value('r', 'cell:t', {state: 'next'}));
});

void test('rule: the texts a block takes are those blocks.ts lists for its kind, each of them and no other', () => {
  const source = readFileSync(new URL('../../roam-plugin-exosurface/editor/blocks.ts', import.meta.url), 'utf8');
  const listed = [...source.matchAll(/^\/\/ {3}(\S.*?) {2,}"(.*?)" +\S/gm)].map(([, on = '', slot = '']) => ({on, slot}));
  // Every kind with the rows of that list it stands in; `f` is a field of words.
  const items: BlockBody = {type: 'items', text: true, value: {show: 'table', fields: [{id: 'f', holds: 'words'}]}};
  const kinds: [on: string[], body: BlockBody, parent?: Ref][] = [
    [['text'], line], [['text', 'text, callout'], {type: 'text', text: true, value: {as: 'callout', titled: true}}],
    ...[group({as: 'stack'}), group({as: 'card'})].map((body): [string[], BlockBody] => [['group: stack, card, tab, toggle'], body]), [['group: stack, card, tab, toggle'], group({as: 'tab'}), 'tabs'],
    [['group: stack, card, tab, toggle', 'group: toggle'], group({as: 'toggle', open: true, summarized: true})], [[], TABS], [[], {type: 'group', text: false, value: {as: 'divider'}}],
    [['items'], items], [['item'], item({}), 'items'], [['input'], input({holds: 'check', value: true})], [['input', 'input that holds words'], input({holds: 'words'})],
    [['option, button'], option, 'choice'], [['option, button'], {type: 'button', text: true, value: {action: 'go', sends: [], look: 'default'}}], [['diagram'], {type: 'diagram', text: true, value: {}}],
  ];
  assert.deepEqual([...new Set(listed.map(({on}) => on))].sort(), [...new Set(kinds.flatMap(([on]) => on))].sort());
  for (const [on, body, parent] of kinds) {
    const slots = listed.filter(row => on.includes(row.on)).map(({slot}) => slot.replace('<FieldId>', 'f')), words = Object.fromEntries(slots.map(slot => [slot, `the ${slot}`]));
    const sheet = new Sheet().act(ann, insert('tabs', TABS, {}), insert('items', items, {'': '', names: '', 'field:f': ''}), insert('choice', input({holds: 'choice', many: true, picked: []}), {'': ''}));
    for (const slot of slots) sheet.refused('invalid', 'n', exo, insert('n', body, Object.fromEntries(Object.entries(words).filter(([one]) => one !== slot)), parent));
    sheet.refused('invalid', 'n', exo, insert('n', body, {...words, other: ''}, parent));
    assert.deepEqual(sheet.act(exo, insert('n', body, words, parent)).block('n').words ?? {}, words);
  }
});
