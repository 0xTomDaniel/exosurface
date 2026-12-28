// Keep, undo, put back, priority, split and join in the live surface document, at its own interface: edits by ref in;
// accepted, or refused with a reason; the rows and the words out.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {BlockBody, Ref} from '../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {apply, authorId, readSurface, typed, type Block, type Edit, type Head, type OperationRow, type RemovedRow} from '../legacy/surface/src/live-document.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const bob: Author = {kind: 'person', person: 'p2', name: 'Bob'};
const exo: Author = {kind: 'exo', session: 's1'};
type Words = Record<string, string>;
const json = <T>(row: T): T => JSON.parse(JSON.stringify(row)) as T;

type Mark = Extract<Edit, {do: 'split'}>['at'];
/** A mark shaped as Pi Roam's text anchor. Here its `start` is what the second part starts with; only this host reads it. */
const anchor = (start: string): Mark => ({lineage: 'line-1', start: [start, 0], end: [start, 1]});
const startOf = (mark: Mark): string => (mark as {start: [string, number]}).start[0];

/** A host that keeps rows as JSON, so every act follows a restart, and the words of live blocks only. */
class Desk {
  head: Head = {format: 1, revision: 0, other: 0, ordered: 0};
  get revision(): number { return this.head.revision; }
  order: Ref[] = [];
  blocks: Record<Ref, Block> = {};
  words: Record<Ref, Words> = {};
  acts: OperationRow[] = [];
  removed: Record<Ref, RemovedRow> = {};
  try(author: Author, edits: Edit[], seen = this.revision) {
    const read = readSurface({head: this.revision === 0 ? undefined : this.head, order: this.order, blocks: Object.values(this.blocks)});
    assert.ok(read.ok, read.ok ? '' : read.reason);
    const [first] = edits, act = first?.do === 'undo' ? this.acts.find(({id, author: by}) => id === first.operation && (authorId(by) === authorId(author) || by.kind === 'exo')) ?? null
      : first?.do === 'putBack' ? this.acts.find(({id}) => id === this.removed[first.ref]?.operation) ?? null : null;
    const operation = {id: `op${String(this.revision + 1)}`, author, time: '2026-12-26T18:00:00.000Z', seen, edits, ...author.kind === 'exo' ? {round: 12} : {}};
    const known = {before: null, used: (ref: Ref) => Object.hasOwn(this.removed, ref), removed: (ref: Ref) => json(this.removed[ref] ?? null), cut: this.cut(first), act, later: act === null ? [] : this.acts.filter(({revision}) => revision > act.revision)};
    // As Pi Roam's host does: a run with no words says which texts to fetch; the one that counts may ask for no other.
    const asked = new Set<string>();
    apply(read.surface, operation, known, (ref, slot) => { asked.add(`${ref} ${slot}`); return ''; });
    const outcome = apply(read.surface, operation, known, (ref, slot) => { assert.ok(asked.has(`${ref} ${slot}`), `${ref} ${slot} was asked for before`); return this.words[ref]?.[slot] ?? ''; });
    if (!outcome.ok) return outcome;
    const {save} = outcome;
    assert.ok(save);
    this.head = json(save.head);
    this.order = json(save.order ?? this.order);
    for (const row of save.removed) this.removed[row.ref] = json(row);
    for (const ref of save.back) Reflect.deleteProperty(this.removed, ref);
    for (const {ref} of save.removed) { Reflect.deleteProperty(this.blocks, ref); Reflect.deleteProperty(this.words, ref); }
    for (const row of save.blocks) this.blocks[row.ref] = json(row);
    for (const {ref, slot, text} of save.words) (this.words[ref] ??= {})[slot] = text;
    for (const edit of edits) if (edit.do === 'text' && edit.old !== '') (this.words[edit.ref] ??= {})[edit.slot ?? ''] = (this.words[edit.ref]?.[edit.slot ?? ''] ?? '').replace(edit.old, () => edit.new);
    this.acts.push(json(save.operation));
    return outcome;
  }
  /** The words around the mark of a split, found in the text as it is in this save. */
  cut(edit: Edit | undefined) {
    if (edit?.do !== 'split') return null;
    const now = this.words[edit.ref]?.[''] ?? '', at = edit.at === null ? now.length : now.indexOf(startOf(edit.at));
    return at < 0 ? null : {before: now.slice(0, at), after: now.slice(at)};
  }
  /** Takes the edits as one act and answers its revision. */
  act(author: Author, ...edits: Edit[]): number {
    const outcome = this.try(author, edits);
    assert.ok(outcome.ok, outcome.ok ? '' : outcome.say);
    return this.revision;
  }
  type(author: Author, ref: Ref, text: string, slot = ''): void {
    const outcome = typed(this.head, this.blocks[ref], author, {ref, slot});
    assert.ok(outcome.ok);
    this.head = json(outcome.head);
    this.blocks[ref] = json(outcome.block);
    (this.words[ref] ??= {})[slot] = text;
  }
  /** Asserts a refusal with `code` that left everything as it was, and answers what the author is told. */
  refused(code: string, author: Author, edits: Edit[], seen?: number): string {
    const before = structuredClone(this), outcome = this.try(author, edits, seen);
    assert.ok(!outcome.ok, `refused: ${JSON.stringify(edits)}`);
    assert.equal(outcome.code, code, outcome.say);
    assert.deepEqual(structuredClone(this), before, 'a refusal changes nothing');
    return outcome.say;
  }
  undo(author: Author, act: number): number { return this.act(author, undoing(act)); }
  held(ref: Ref): Block {
    const block = this.blocks[ref];
    assert.ok(block, ref);
    return block;
  }
}
const insert = (ref: Ref, body: BlockBody, words: Words | string = '', parent: Ref | null = null, before: Ref | null = null): Edit =>
  ({do: 'insert', block: {ref, ...body}, words: typeof words === 'string' ? {'': words} : words, parent, before});
const value = (ref: Ref, field: string, to: unknown) => ({do: 'value', ref, field, value: to}) as Edit;
const drop = (ref: Ref, field: string): Edit => ({do: 'value', ref, field});
const text = (ref: Ref, old: string, now: string, slot = ''): Edit => ({do: 'text', ref, slot, old, new: now});
const keep = (ref: Ref, what: 'words' | 'value' | null = 'words'): Edit => ({do: 'keep', ref, keep: what});
/** Keeps `ref` and the blocks beside it as one group. */
const together = (ref: Ref, ...others: Ref[]): Edit => ({do: 'keep', ref, keep: 'words', with: others});
const move = (ref: Ref, before: Ref | null, parent: Ref | null = null): Edit => ({do: 'move', ref, parent, before});
const remove = (ref: Ref): Edit => ({do: 'remove', ref});
type Value<T extends BlockBody['type']> = Extract<BlockBody, {type: T}>['value'];
const line = (as: 'plain' | 'bullet' | 'caption' = 'plain'): BlockBody => ({type: 'text', text: true, value: {as}});
const heading: BlockBody = {type: 'text', text: true, value: {as: 'heading', level: 1}};
const input = (held: Value<'input'>): BlockBody => ({type: 'input', text: true, value: held});
const option: BlockBody = {type: 'option', text: true, value: {sends: 'yes'}};
const card: BlockBody = {type: 'group', text: true, value: {as: 'card'}};
const table: BlockBody = {type: 'items', text: true, value: {show: 'table', fields: [{id: 'w', holds: 'words'}, {id: 't', holds: 'time'}, {id: 's', holds: 'state'}, {id: 'n', holds: 'number'}, {id: 'g', holds: 'goal'}]}};
const HEADS = {'': 'Trip', names: 'What', 'field:w': 'Note', 'field:t': 'When', 'field:s': 'State', 'field:n': 'Cost', 'field:g': 'Goal'};
const row: BlockBody = {type: 'item', text: true, value: {fields: {t: {time: '9:00'}, s: {state: 'next'}, n: {number: 5, unit: '$'}, g: {number: 9, unit: '$'}}}};

/** One of every kind that holds a value, each a block of its own. */
const every = () => {
  const desk = new Desk();
  desk.act(ann, insert('l', line(), 'Pack bags'), insert('h', heading, 'Dinner'), insert('u', line(), 'Soup'),
    insert('time', input({holds: 'time', value: '14:00'}), 'Leave'), insert('sum', input({holds: 'number', value: 20, unit: '$'}), 'Taxi'), insert('tick', input({holds: 'check', value: false}), 'Milk'),
    insert('pick', input({holds: 'choice', many: false, picked: []}), 'Which'), insert('o1', option, 'Yes', 'pick'), insert('typed', input({holds: 'words'}), {'': 'Name', value: 'Ann'}),
    insert('i', table, HEADS), insert('r', row, {'': 'Bus', 'cell:w': 'red'}, 'i'),
    insert('c', {type: 'text', text: true, value: {as: 'callout', tone: 'note'}}, 'Mind'), insert('g', {type: 'group', text: true, value: {as: 'toggle', open: true}}, 'More'), insert('g1', line(), 'inside', 'g'),
    insert('b', {type: 'button', text: true, value: {action: 'go', sends: ['tick'], look: 'default'}}, 'Go'));
  return desk;
};

void test('acceptance-keep-refused: Exo may not change the words of a kept line, move it or remove it, and is told what is kept and what it may still do', () => {
  const desk = every();
  desk.act(ann, keep('l'), keep('time'), keep('h'), keep('r'));
  for (const edit of [text('l', 'Pack', 'Fill'), move('l', null), remove('l')])
    assert.match(desk.refused('kept', exo, [edit]), /The block l is kept: only a person may change its words, move it or remove it.*You may still comment on it/);
  assert.match(desk.refused('kept', exo, [text('time', 'Leave', 'Go')]), /You may still change its time/);
  assert.match(desk.refused('kept', exo, [remove('h')]), /You may still change the blocks under it/);
  assert.match(desk.refused('kept', exo, [text('r', 'Bus', 'Van')]), /You may still change its times, numbers and states/);
});

void test('rule: Keep on the words leaves Exo a time, an amount, a tick, a pick and a state, in inputs and in rows, and the lines under a heading; nothing else', () => {
  const desk = every(), refs = Object.keys(desk.blocks).filter(ref => !['u', 'g1', 'o1'].includes(ref));
  desk.act(ann, ...refs.map(ref => keep(ref)));
  desk.act(exo, value('time', 'value', '15:00'), value('sum', 'value', 25), value('sum', 'unit', '€'), value('sum', 'as', '25,-'), value('tick', 'value', true), value('pick', 'picked', ['o1']),
    value('r', 'cell:t', {time: '10:00'}), value('r', 'cell:s', {state: 'done'}), value('r', 'cell:n', {number: 6, unit: '$', as: '$6.00'}), drop('r', 'cell:g'), text('u', 'Soup', 'Stew'));
  const typing = desk.act(exo, text('typed', 'Ann', 'Bob', 'value'));
  assert.deepEqual(desk.words['typed'], {'': 'Name', value: 'Bob'}, 'what is typed in an input is its value');
  desk.undo(exo, typing);
  assert.match(desk.refused('kept', exo, [text('typed', 'Name', 'Who')]), /You may still change the words typed in it/);
  desk.act(exo, value('r', 'cell:n', {number: 7, unit: '$', as: '$6.00'}));
  assert.deepEqual(desk.held('sum').value, {holds: 'number', value: 25, unit: '€', as: '25,-'});
  assert.deepEqual(desk.held('r').value, {fields: {t: {time: '10:00'}, s: {state: 'done'}, n: {number: 7, unit: '$'}}});
  assert.deepEqual([desk.words['u'], ...refs.map(ref => desk.held(ref).keep?.what)], [{'': 'Stew'}, ...refs.map(() => 'words')], 'all stay kept');
  for (const edit of [
    value('l', 'as', 'bullet'), value('h', 'level', 2), value('c', 'tone', 'good'), value('c', 'titled', true), value('g', 'open', false), value('g', 'example', true), value('g', 'summarized', true),
    value('i', 'show', 'timeline'), value('i', 'fields', []), value('i', 'max', 5), value('i', 'highlight', 'n'), value('r', 'tone', 'risk'), value('b', 'action', 'stop'), value('b', 'sends', []), value('b', 'look', 'primary'),
    value('time', 'holds', 'words'), value('sum', 'slider', {min: 0, max: 50}), value('pick', 'many', true), value('pick', 'chips', true), value('typed', 'long', true), text('typed', 'Name', 'Who'), text('r', 'red', 'blue', 'cell:w'),
  ]) desk.refused('kept', exo, [edit]);
  desk.act(ann, text('time', 'Leave', 'Depart'), value('h', 'level', 2), value('sum', 'value', 30), move('time', null));
  assert.deepEqual([desk.held('time').keep, desk.held('h').keep], [{what: 'words', by: ann}, {what: 'words', by: ann}], 'and stay kept when a person changes them');
});

void test('acceptance-keep-locked: of a block kept with its value Exo may change nothing, nor of what is in it, and is told its value is kept too', () => {
  const desk = every();
  desk.act(ann, ...['sum', 'r', 'g', 'pick', 'typed'].map(ref => keep(ref, 'value')));
  assert.match(desk.refused('kept', exo, [value('sum', 'value', 25)]), /The block sum is kept with its value: only a person may change anything in it.*You may still comment on it/);
  desk.refused('kept', exo, [value('r', 'cell:t', {time: '10:00'})]);
  for (const edit of [text('g1', 'inside', 'outside'), value('g1', 'as', 'bullet'), keep('g1'), move('g1', null), remove('g1'), insert('n', line(), '', 'g')]) assert.match(desk.refused('kept', exo, [edit]), /The block g is kept with its value/);
  desk.refused('kept', exo, [value('o1', 'sends', 'no')]);
  desk.refused('kept', exo, [text('typed', 'Ann', 'Bob', 'value')]);
  desk.act(ann, value('sum', 'value', 25), text('g1', 'inside', 'outside'));
  assert.equal(desk.held('sum').keep?.what, 'value');
});

void test('rule: Exo takes nothing out of a kept block, as it puts nothing in', () => {
  const desk = every();
  desk.act(ann, insert('k', card), insert('k1', line(), 'in', 'k'), keep('k'), keep('i'), keep('pick'));
  for (const edit of [move('k1', null), remove('k1'), remove('r'), remove('o1')]) desk.refused('kept', exo, [edit]);
  desk.act(exo, text('k1', 'in', 'within'), value('r', 'cell:t', {time: '10:00'}));
});

void test("acceptance-keep-exo-lift: Exo may not lift a person's keep and is told a person kept it; a person lifts Exo's, and is told to before a removal", () => {
  const desk = every();
  desk.act(ann, keep('l'));
  for (const what of [null, 'value'] as const) assert.match(desk.refused('kept', exo, [keep('l', what)]), /a person kept it/);
  desk.act(exo, keep('u'), keep('u', 'value'), keep('u', null), keep('u'));
  assert.match(desk.refused('kept', exo, [remove('u')]), /stop keeping it/);
  desk.act(bob, text('u', 'Soup', 'Stew'));
  assert.deepEqual(desk.held('u').keep, {what: 'words', by: exo});
  assert.match(desk.refused('kept', bob, [remove('u')]), /The block u is kept: stop keeping it before you remove it/);
  desk.act(bob, keep('u', null), remove('u'));
  assert.equal(authorId(desk.held('l').author), 'p1');
});

void test('rule: a block that someone else changed since its author last saw it is not removed, nor what it is in; the author is told it changed', () => {
  const desk = every(), seen = desk.revision;
  desk.type(ann, 'l', 'Pack bags and socks');
  assert.match(desk.refused('changed', exo, [remove('l')], seen), /The block l was changed by someone else since/);
  desk.act(bob, text('g1', 'inside', 'in here'), value('r', 'cell:s', {state: 'done'}));
  assert.match(desk.refused('changed', exo, [remove('g')], seen), /The block g1 /);
  desk.refused('changed', exo, [remove('i')], seen);
  desk.refused('changed', ann, [remove('g')], seen);
  desk.act(exo, text('u', 'Soup', 'Stew'));
  assert.ok(desk.try(exo, [remove('u')], seen).ok, 'its own change is none');
  assert.ok(desk.try(bob, [remove('g')], seen).ok);
  desk.act(exo, remove('l'));
  const late = desk.revision;
  desk.act(ann, insert('k', card), insert('k1', line(), 'in', 'k'));
  const empty = desk.revision;
  desk.act(bob, move('c', null, 'k'));
  desk.refused('gone', exo, [remove('l')], late);
  assert.match(desk.refused('changed', ann, [remove('k')], empty), /The block c /, 'nor is one that was moved into it since');
});

void test("rule: Exo's change of a value or a priority in a block that a person changed since Exo read it is refused; the person's stays, and Exo is told it changed", () => {
  const desk = every(), seen = desk.revision;
  desk.act(ann, value('sum', 'value', 30));
  assert.match(desk.refused('changed', exo, [value('sum', 'value', 25)], seen), /The block sum was changed by someone else since/);
  desk.type(ann, 'r', 'Bus 12');
  desk.refused('changed', exo, [value('r', 'cell:t', {time: '10:00'})], seen);
  desk.act(bob, value('r', 'cell:n', {number: 6, unit: '$'}));
  desk.refused('changed', exo, [value('i', 'fields', [{id: 'w', holds: 'words'}])], seen);
  assert.ok(desk.try(bob, [value('sum', 'value', 40)], seen).ok, 'between two people the later change stands');
  assert.ok(desk.try(exo, [value('time', 'value', '15:00')], seen).ok);
  assert.ok(desk.try(exo, [value('time', 'value', '16:00')], seen).ok, 'its own change is none');
  desk.act(exo, value('sum', 'value', 25));
  assert.equal(desk.held('sum').value['value'], 25);
});
const putBack = (ref: Ref): Edit => ({do: 'putBack', ref});
const split = (ref: Ref, at: string | null, made: Ref): Edit => ({do: 'split', ref, at: at === null ? null : anchor(at), made});
const join = (ref: Ref, into: Ref): Edit => ({do: 'join', ref, into});
const undoing = (act: number): Edit => ({do: 'undo', operation: `op${String(act)}`});
const priority = (ref: Ref, to: Block['priority']): Edit => ({do: 'priority', ref, priority: to});

void test('rule: priority is set beside a block and moves nothing; Exo may set it while only the words are kept, and not over a person who changed the block since', () => {
  const desk = every(), {order} = desk, seen = desk.revision;
  desk.act(ann, priority('l', 'high'), priority('r', 'low'), keep('l'));
  assert.deepEqual([desk.order, desk.held('l').priority, desk.held('r').priority, desk.held('u').priority], [order, 'high', 'low', null]);
  assert.deepEqual(desk.acts.at(-1)?.changed.map(({ref, place, priority: changed, keep: kept}) => [ref, place, changed, kept]), [['l', null, true, true], ['r', null, true, false]]);
  desk.refused('changed', exo, [priority('r', 'high')], seen);
  desk.act(exo, priority('l', null));
  assert.deepEqual([desk.held('l').priority, desk.held('l').keep], [null, {what: 'words', by: ann}]);
  desk.act(ann, keep('l', 'value'));
  desk.refused('kept', exo, [priority('l', 'low')]);
  desk.act(bob, priority('l', 'medium'));
  assert.deepEqual([desk.order, desk.held('l').priority], [order, 'medium']);
});

void test('rule: undo of a value gives back that value and leaves what another person changed in the block; it is refused when they changed the same value', () => {
  const desk = every();
  desk.act(ann, value('sum', 'value', 1200), value('sum', 'as', '$1,200'), value('time', 'value', '15:00'));
  const changed = desk.act(ann, value('sum', 'value', 25), value('r', 'cell:t', {time: '10:00'}));
  assert.deepEqual(desk.held('sum').value, {holds: 'number', value: 25, unit: '$'});
  desk.act(bob, value('sum', 'slider', {min: 0, max: 2000}), value('r', 'cell:n', {number: 6, unit: '$'}), priority('sum', 'high'));
  desk.type(bob, 'sum', 'Taxi home');
  const undone = desk.undo(ann, changed);
  assert.deepEqual(desk.held('sum').value, {holds: 'number', value: 1200, unit: '$', as: '$1,200', slider: {min: 0, max: 2000}});
  assert.deepEqual([desk.held('sum').priority, desk.words['sum']?.[''], desk.held('r').value['fields']], ['high', 'Taxi home', {t: {time: '9:00'}, s: {state: 'next'}, n: {number: 6, unit: '$'}, g: {number: 9, unit: '$'}}]);
  desk.undo(ann, undone);
  assert.deepEqual([desk.held('sum').value['value'], desk.held('sum').value['as']], [25, undefined], 'undoing an undo is redo');
  const again = desk.act(ann, value('time', 'value', '16:00'), value('tick', 'value', true));
  desk.act(bob, value('time', 'value', '17:00'));
  assert.match(desk.refused('changed', ann, [undoing(again)]), /The block time was changed by someone else since/);
  const spelled = desk.act(ann, value('sum', 'value', 1500), value('sum', 'as', '$1,500')), other = desk.act(ann, value('sum', 'value', 9));
  desk.act(bob, value('sum', 'unit', 'kg'));
  desk.undo(ann, other);
  assert.deepEqual([desk.held('sum').value['value'], desk.held('sum').value['as']], [1500, undefined], 'a spelling does not come back beside another unit');
  desk.undo(ann, spelled);
});

void test('rule: undo of Keep and of priority gives back what was, unless someone else changed that since; what Exo did, a person may undo, and Exo may not undo past Keep', () => {
  const desk = every();
  desk.act(bob, keep('l', 'value'), priority('l', 'low'));
  const lifted = desk.act(ann, keep('l', null), priority('l', 'high'));
  desk.act(bob, value('l', 'as', 'caption'));
  desk.undo(ann, lifted);
  assert.deepEqual([desk.held('l').keep, desk.held('l').priority, desk.held('l').value], [{what: 'value', by: bob}, 'low', {as: 'caption'}]);
  const kept = desk.act(exo, keep('u'), value('time', 'value', '15:00'), text('time', 'Leave', 'Go'));
  desk.act(ann, keep('time'));
  desk.refused('kept', exo, [undoing(kept)]);
  desk.act(ann, keep('time', null));
  desk.undo(ann, kept);
  assert.deepEqual([desk.held('u').keep, desk.held('time').value['value'], desk.words['time']], [null, '14:00', {'': 'Leave'}]);
  const again = desk.act(ann, keep('u'));
  desk.act(bob, keep('u', 'value'));
  desk.refused('changed', ann, [undoing(again)]);
  const made = desk.act(ann, insert('n', line()));
  desk.act(ann, keep('n'));
  assert.match(desk.refused('kept', ann, [undoing(made)]), /The block n is kept: stop keeping it/);
});

void test("rule: Change back: undo of words Exo changed gives the words before, and is refused once anyone typed in that text, never in another", () => {
  const desk = every();
  const first = desk.act(exo, text('r', 'Bus', 'Night bus'), text('r', 'red', 'blue', 'cell:w')), second = desk.act(exo, text('r', 'Night bus', 'Van'));
  desk.refused('changed', ann, [undoing(first)]);
  desk.type(bob, 'i', 'Trip to Rome');
  const back = desk.undo(ann, second);
  assert.deepEqual(desk.words['r'], {'': 'Night bus', 'cell:w': 'blue'});
  desk.undo(ann, first);
  assert.deepEqual(desk.words['r'], {'': 'Bus', 'cell:w': 'red'});
  assert.ok(back > second);
  for (const who of [ann, bob]) {
    const changed = desk.act(exo, text('l', 'Pack', 'Fill'), move('l', null));
    desk.type(who, 'l', 'Fill bags now');
    assert.match(desk.refused('changed', ann, [undoing(changed)]), /The block l was changed/, 'whole or not at all: it does not go back to its place either');
    desk.type(who, 'l', 'Fill bags');
    desk.undo(ann, changed);
    assert.deepEqual([desk.words['l'], desk.order[0]], [{'': 'Pack bags'}, 'l']);
  }
});

void test('rule: undo gives back the texts and cells a change of a value took, and is refused when it would take what someone put in since', () => {
  const desk = every(), fields = table.value.fields;
  desk.act(ann, {do: 'value', ref: 'c', field: 'titled', value: true, words: [{slot: 'title', text: 'Note'}]});
  const untitled = desk.act(ann, drop('c', 'titled')), fewer = desk.act(ann, value('i', 'fields', fields.slice(1, 3)));
  assert.deepEqual([desk.held('r').slots, desk.held('r').value], [[''], {fields: {t: {time: '9:00'}, s: {state: 'next'}}}]);
  desk.act(bob, value('r', 'cell:t', {time: '10:00'}));
  desk.undo(ann, fewer);
  desk.undo(ann, untitled);
  assert.deepEqual(desk.held('r').value, {fields: {t: {time: '10:00'}, s: {state: 'next'}, n: {number: 5, unit: '$'}, g: {number: 9, unit: '$'}}});
  assert.deepEqual([desk.words['r']?.['cell:w'], desk.words['i'], desk.words['c']], ['red', HEADS, {'': 'Mind', title: 'Note'}]);
  const more = desk.act(ann, value('i', 'fields', [...fields, {id: 'x', holds: 'number'}, {id: 'y', holds: 'words'}])), filled = desk.act(bob, value('r', 'cell:x', {number: 1, unit: ''}));
  assert.match(desk.refused('changed', ann, [undoing(more)]), /The block r was changed/);
  desk.undo(bob, filled);
  desk.type(bob, 'r', 'here', 'cell:y');
  desk.refused('changed', ann, [undoing(more)]);
  desk.type(bob, 'r', '', 'cell:y');
  desk.act(bob, insert('q', {type: 'item', text: true, value: {fields: {}}}, {'': 'Walk', 'cell:w': '', 'cell:y': 'new'}, 'i'));
  desk.refused('changed', ann, [undoing(more)]);
  desk.type(bob, 'q', '', 'cell:y');
  desk.undo(ann, more);
  assert.deepEqual([desk.held('i').value['fields'], desk.held('r').slots], [fields, ['', 'cell:w']]);
});

/** The outline on one line: `a(b c) d`. */
const shown = (desk: Desk, parent: Ref | null = null): string => desk.order.filter(ref => desk.held(ref).parent === parent)
  .map(ref => { const inside = shown(desk, ref); return inside === '' ? ref : `${ref}(${inside})`; }).join(' ');

void test('rule: put back returns a removed block and what it held, with refs, words, values and place, whoever removed it, and nothing else of that act', () => {
  const desk = every();
  desk.act(ann, insert('m', line('bullet'), 'Pack', null, 'u'), insert('m1', line('bullet'), 'Socks', 'm'), insert('m2', line(), 'Two', 'm1'), priority('m1', 'high'));
  const before = shown(desk), rows = ['m', 'm1', 'm2'].map(ref => desk.held(ref));
  desk.act(exo, remove('m'), remove('l'), text('u', 'Soup', 'Stew'));
  desk.type(bob, 'u', 'Stew and bread');
  assert.match(desk.refused('gone', ann, [putBack('m1')]), /The block m1 was removed with m/);
  const back = desk.act(ann, putBack('m'));
  assert.deepEqual([shown(desk), desk.words['m1'], desk.words['u'], Object.keys(desk.removed)], [before.replace('l ', ''), {'': 'Socks'}, {'': 'Stew and bread'}, ['l']]);
  assert.deepEqual(['m', 'm1', 'm2'].map(ref => desk.held(ref)), rows.map(row => ({...row, typed: back, other: back})), 'as they were');
  desk.undo(ann, back);
  assert.deepEqual([desk.removed['m1']?.how, desk.removed['m1']?.root], ['removed', 'm']);
  desk.act(bob, putBack('m'));
  assert.equal(shown(desk), before.replace('l ', ''), 'also after its putting back was undone');
  desk.act(bob, putBack('l'));
  assert.equal(shown(desk), before);
  desk.refused('invalid', ann, [putBack('l')]);
  desk.refused('gone', ann, [putBack('never')]);
  desk.refused('invalid', ann, [putBack('l'), move('u', null)]);
});

const stack: BlockBody = {type: 'group', text: true, value: {as: 'stack'}}, columns: BlockBody = {type: 'group', text: false, value: {as: 'columns'}};

void test('rule: a block goes back as near its old place as there is when that place is gone, and Exo puts none into a kept block', () => {
  const desk = new Desk();
  desk.act(ann, insert('x', line()), insert('k', columns, {}), insert('k1', stack, '', 'k'), insert('a', line(), 'A', 'k1'), insert('b', line(), 'B', 'k1'), insert('k2', stack, '', 'k'), insert('c', line(), 'C', 'k2'), insert('y', line()));
  desk.act(ann, remove('c'));
  assert.equal(shown(desk), 'x a b y', 'its columns closed with its removal');
  desk.act(ann, putBack('c'));
  assert.equal(shown(desk), 'x a b c y');
  assert.deepEqual(Object.values(desk.removed).map(({how}) => how), ['closed', 'closed', 'closed']);
  desk.refused('gone', ann, [putBack('k')]);
  desk.act(ann, remove('a'));
  desk.act(bob, move('b', null), insert('n', line(), '', null, 'c'));
  desk.act(ann, putBack('a'));
  assert.equal(shown(desk), 'x n a c y b');
  desk.act(ann, insert('m', card), insert('m1', line(), '', 'm'), insert('i', table, HEADS), insert('r', row, {'': 'Bus', 'cell:w': 'red'}, 'i'));
  desk.act(exo, remove('m1'), remove('r'));
  desk.act(ann, keep('m'), remove('i'));
  assert.match(desk.refused('kept', exo, [putBack('m1')]), /The block m is kept/);
  assert.match(desk.refused('place', ann, [putBack('r')]), /The block r cannot stand there/);
  desk.act(ann, putBack('m1'));
  assert.equal(shown(desk), 'x n a c y b m(m1)');
  desk.act(ann, insert('j', columns, {}), insert('j1', stack, '', 'j'), insert('d', line(), 'D', 'j1'), insert('j2', stack, '', 'j'), insert('e', line(), 'E', 'j2'));
  desk.undo(ann, desk.undo(ann, desk.act(ann, remove('j'))));
  assert.deepEqual(['j', 'j1', 'd'].map(ref => [desk.removed[ref]?.how, desk.removed[ref]?.root]), [['removed', 'j'], ['removed', 'j'], ['removed', 'j']], 'a removal done again is one entry again');
  desk.act(ann, putBack('j'));
  assert.equal(shown(desk), 'x n a c y b m(m1) j(j1(d) j2(e))');
});

void test('rule: a split is one operation: the first part keeps its ref, Keep and what it holds; the second is of its kind, right after, not kept; what others type stays', () => {
  const desk = every();
  desk.act(ann, insert('m', line('bullet'), 'Pack bags', null, 'u'), insert('m1', line(), 'Two', 'm'), keep('m'), priority('m', 'high'));
  desk.type(bob, 'm', 'Pack all bags');
  const outcome = desk.try(ann, [split('m', 'bags', 'n')], 1);
  assert.ok(outcome.ok && outcome.save);
  assert.deepEqual([outcome.save.words], [[{ref: 'n', slot: '', text: 'bags'}, {ref: 'm', slot: '', text: 'Pack all '}]]);
  assert.match(shown(desk), /m\(m1\) n u/);
  assert.deepEqual([desk.words['m'], desk.words['n'], desk.held('n').value], [{'': 'Pack all '}, {'': 'bags'}, {as: 'bullet'}]);
  assert.deepEqual([desk.held('m').keep?.what, desk.held('m').priority, desk.held('n').keep, desk.held('n').priority], ['words', 'high', null, null]);
  assert.deepEqual(desk.acts.at(-1)?.changed.map(({ref, place, left}) => [ref, place, left]), [['m', null, {'': 'Pack all '}], ['n', 'made', {'': 'bags'}]]);
  const end = desk.try(ann, [split('m', null, 'n2')]);
  assert.ok(end.ok && end.save);
  assert.deepEqual([end.save.words, desk.words['m']], [[{ref: 'n2', slot: '', text: ''}], {'': 'Pack all '}]);
  assert.match(desk.refused('changed', ann, [split('n', 'gone', 'x')]), /The block n was changed/);
  desk.refused('kept', exo, [split('m', 'all', 'x')]);
  desk.refused('invalid', ann, [split('n', 'ags', 'u')]);
  desk.refused('invalid', ann, [split('n', 'ags', 'x'), move('u', null)]);
  for (const ref of ['r', 'i', 'g', 'o1', 'b']) desk.refused('invalid', ann, [split(ref, null, 'x')]);
  desk.act(ann, split('h', 'ner', 'h1'));
  desk.act(ann, split('tick', 'lk', 'tick1'));
  desk.act(exo, split('time', 've', 'time1'));
  assert.deepEqual([desk.held('h1').value, desk.held('tick1').value, desk.held('time1').value, desk.held('time').value['value']], [{as: 'plain'}, {holds: 'check', value: false}, {as: 'plain'}, '14:00']);
});

void test('rule: a line split off a ticked to-do is not ticked, and one split off a callout is a plain line; the first part stays what it was', () => {
  const desk = every();
  desk.act(ann, value('tick', 'value', true), value('c', 'titled', true));
  desk.act(ann, split('tick', 'lk', 'tick1'));
  desk.act(ann, split('c', 'nd', 'c1'));
  assert.deepEqual(['tick', 'tick1', 'c', 'c1'].map(ref => desk.held(ref).value), [{holds: 'check', value: true}, {holds: 'check', value: false}, {as: 'callout', tone: 'note', titled: true}, {as: 'plain'}]);
});

void test('rule: a join is one operation: the words go to the end of the other line, what the line held stays where it was, and it is not a removed block', () => {
  const desk = every();
  desk.act(ann, insert('m', line('bullet'), 'bags', null, 'u'), insert('m1', line(), 'Two', 'm'), insert('m2', line(), 'Three', 'm'));
  desk.type(bob, 'm', 'all bags');
  desk.type(bob, 'h', 'Dinner, ');
  const outcome = desk.try(ann, [join('m', 'h')], 1);
  assert.ok(outcome.ok && outcome.save);
  assert.deepEqual(outcome.save.words, [{ref: 'h', slot: '', text: 'Dinner, all bags'}]);
  assert.deepEqual([outcome.save.removed.map(({ref, how, into}) => [ref, how, into]), desk.words['h']], [[['m', 'joined', 'h']], {'': 'Dinner, all bags'}]);
  assert.match(shown(desk), /^l h m1 m2 u /);
  assert.match(desk.refused('gone', ann, [putBack('m')]), /joined to another/);
  desk.act(ann, split('l', 'bags', 'l1'));
  desk.act(ann, join('l1', 'l'));
  assert.deepEqual(desk.words['l'], {'': 'Pack bags'}, 'split and joined it is whole again');
  desk.act(ann, keep('u'), value('tick', 'value', true), value('c', 'titled', true));
  assert.match(desk.refused('kept', ann, [join('u', 'm2')]), /The block u is kept: stop keeping it before you join it/);
  desk.refused('kept', exo, [join('u', 'm2')]);
  desk.refused('kept', exo, [join('m2', 'u')]);
  desk.act(bob, join('m2', 'u'));
  assert.deepEqual([desk.words['u'], desk.held('u').keep?.what], [{'': 'SoupThree'}, 'words'], 'a person joins a line to a kept one, which stays kept');
  for (const ref of ['tick', 'c', 'r', 'time', 'g']) desk.refused('invalid', ann, [join(ref, 'l')]);
  for (const into of ['r', 'g', 'o1']) desk.refused('invalid', ann, [join('m1', into)]);
  desk.act(ann, insert('p', line('bullet'), 'a'), insert('p1', line('bullet'), 'b', 'p'), insert('p2', line(), 'c', 'p1'), insert('p3', line(), 'd', 'p'));
  desk.refused('place', ann, [join('p', 'p2')]);
  desk.refused('place', ann, [join('p', 'p')]);
  desk.act(ann, join('p1', 'p'));
  assert.match(shown(desk), /p\(p2 p3\)$/);
  desk.act(ann, insert('k', columns, {}), insert('k1', stack, '', 'k'), insert('a', line(), 'A', 'k1'), insert('k2', stack, '', 'k'), insert('d', line(), 'D', 'k2'));
  const closing = desk.act(ann, join('d', 'a'));
  assert.match(shown(desk), / a$/, 'a column left empty closes');
  desk.undo(ann, closing);
  assert.match(shown(desk), / k\(k1\(a\) k2\(d\)\)$/);
});

void test('rule: a split and a join are undone and done again from their record, and refused once anyone typed in either line since', () => {
  const desk = every();
  desk.act(ann, insert('m', line('bullet'), 'Pack bags', null, 'u'), insert('m1', line(), 'Two', 'm'));
  const people: Author[] = [ann, bob], before = shown(desk), acts: Edit[] = [split('m', 'bags', 'n'), join('m', 'l')];
  for (const edit of acts) {
    const words = structuredClone(desk.words), act = desk.act(ann, edit), done = structuredClone([desk.words, shown(desk)]);
    const lines = edit.do === 'split' ? ['m', 'n'] : ['l'];
    for (const who of people) for (const ref of lines) {
      if (who === bob && ref === 'n') continue;
      const now = desk.words[ref]?.[''] ?? '';
      desk.type(who, ref, `${now}, more`);
      assert.match(desk.refused('changed', ann, [undoing(act)]), new RegExp(`The block ${ref} was changed`));
      desk.type(who, ref, now);
    }
    const undone = desk.undo(ann, act);
    assert.deepEqual([desk.words, shown(desk)], [words, before]);
    const now = desk.words['m']?.[''] ?? '';
    desk.type(ann, 'm', `${now}, more`);
    desk.refused('changed', ann, [undoing(undone)]);
    desk.type(ann, 'm', now);
    const again = desk.undo(ann, undone);
    assert.deepEqual([desk.words, shown(desk)], done);
    if (edit.do === 'join') assert.deepEqual([desk.removed['m']?.how, desk.removed['m']?.into], ['joined', 'l']);
    desk.undo(ann, again);
    assert.deepEqual([desk.words, shown(desk)], [words, before]);
  }
  const last = desk.act(ann, split('u', 'up', 'v'));
  desk.type(bob, 'v', 'up and bread');
  assert.match(desk.refused('changed', ann, [undoing(last)]), /The block v was changed/);
});

void test('rule: undo takes a new line away when its words are those it started with, whoever typed in it and took it back, and never with a word more', () => {
  const desk = every(), {order} = desk;
  for (const edits of [[insert('n', line(), 'New')], [split('l', 'bags', 'n')]]) {
    const words = structuredClone(desk.words), made = desk.act(ann, ...edits), began = desk.words['n']?.[''] ?? '';
    for (const who of [bob, ann]) {
      desk.type(who, 'n', `${began} here`);
      assert.match(desk.refused('changed', ann, [undoing(made)]), /The block n was changed/);
      desk.type(who, 'n', began);
    }
    desk.undo(ann, made);
    assert.deepEqual([desk.words, desk.order], [words, order]);
    desk.removed = {};
  }
  for (const edit of [value('n', 'as', 'bullet'), keep('n'), priority('n', 'high')]) {
    const made = desk.act(ann, insert('n', line(), 'New'));
    desk.act(bob, edit);
    assert.match(desk.refused(edit.do === 'keep' ? 'kept' : 'changed', ann, [undoing(made)]), /The block n /);
    desk.act(bob, keep('n', null), remove('n'));
    desk.removed = {};
  }
});

void test('rule: Exo moved a line out of a block and removed another from it; once a person keeps that block, Exo may undo neither and a person may undo both', () => {
  const desk = every();
  desk.act(ann, insert('k', card), insert('k1', line(), 'one', 'k'), insert('k2', line(), 'two', 'k'));
  const before = shown(desk), moved = desk.act(exo, move('k1', null)), removed = desk.act(exo, remove('k2'));
  desk.act(ann, keep('k'));
  for (const act of [moved, removed]) assert.match(desk.refused('kept', exo, [undoing(act)]), /The block k is kept/);
  desk.undo(ann, removed);
  desk.undo(bob, moved);
  assert.equal(shown(desk), before);
});

type Body = Extract<Edit, {do: 'turn'}>['block'];
const turnTo = (ref: Ref, block: Body, words?: Words): Edit => ({do: 'turn', ref, block, ...words === undefined ? {} : {words}});
const callout: BlockBody = {type: 'text', text: true, value: {as: 'callout', tone: 'note', titled: true}}, divider: BlockBody = {type: 'group', text: false, value: {as: 'divider'}};
const check: BlockBody = input({holds: 'check', value: false});
/** Every kind a line can be, with the words of the texts it has beside its main ones. */
const KINDS: [BlockBody, Words][] = [[line(), {}], [line('caption'), {}], [line('bullet'), {}], [heading, {}], [{type: 'text', text: true, value: {as: 'callout'}}, {}], [callout, {title: 'Mind'}],
  [check, {}], [input({holds: 'words'}), {value: 'typed in'}], [input({holds: 'time', value: '14:00'}), {}], [input({holds: 'number', value: 1200, unit: '$', as: '$1,200'}), {}], [input({holds: 'choice', many: false, picked: []}), {}]];

void test('rule: a line turns into every kind of text and input from every other, and back by undo; its ref, place, maker, Keep, priority and main words stay', () => {
  for (const [from, had] of KINDS) for (const [to, gets] of KINDS) {
    const desk = new Desk(), {order, ...what} = {order: ['a', 'l', 'z'], ...to};
    desk.act(bob, insert('a', line()), insert('l', from, {'': 'Lunch', ...had}), insert('z', line()));
    desk.act(ann, keep('l'), priority('l', 'high'));
    const before = desk.held('l'), words = structuredClone(desk.words['l']);
    // A text that both kinds have goes on, words and all.
    const added = Object.fromEntries(Object.entries(gets).filter(([slot]) => !Object.hasOwn(had, slot)));
    const outcome = desk.try(ann, [turnTo('l', to, added)]);
    assert.ok(outcome.ok && outcome.save, outcome.ok ? '' : outcome.say);
    assert.ok(outcome.save.words.every(({slot}) => slot !== ''), 'its main text is not touched');
    const {type, value: held, author, keep: kept, priority: high, parent, slots} = desk.held('l');
    assert.deepEqual([{type, text: true, value: held}, author, kept, high, parent, desk.order], [what, bob, before.keep, 'high', null, order]);
    assert.deepEqual(Object.fromEntries(slots.map(slot => [slot, desk.words['l']?.[slot]])), {'': 'Lunch', ...gets});
    const turned = structuredClone(desk.held('l')), act = desk.revision;
    desk.type(bob, 'l', 'Late lunch');
    const undone = desk.undo(ann, act), back = desk.held('l');
    assert.deepEqual([back.type, back.value, back.slots], [before.type, before.value, before.slots]);
    assert.deepEqual(Object.fromEntries(back.slots.map(slot => [slot, desk.words['l']?.[slot]])), {...words, '': 'Late lunch'});
    desk.undo(ann, undone);
    assert.deepEqual([desk.held('l').type, desk.held('l').value, desk.held('l').slots, desk.words['l']?.['']], [turned.type, turned.value, turned.slots, 'Late lunch']);
  }
});

void test('rule: a line turns together with a change of its words, and undo brings back both, while the words are as the act left them', () => {
  const desk = new Desk();
  desk.act(ann, insert('l', line(), '14:00 Lunch'), insert('b', line(), '- '));
  const timed = desk.act(ann, text('l', '14:00 ', ''), turnTo('l', input({holds: 'time', value: '14:00'})));
  assert.deepEqual([desk.held('l').value, desk.words['l']], [{holds: 'time', value: '14:00'}, {'': 'Lunch'}]);
  desk.undo(ann, timed);
  assert.deepEqual([desk.held('l').value, desk.words['l']], [{as: 'plain'}, {'': '14:00 Lunch'}]);
  const bullet = desk.act(ann, turnTo('b', line('bullet')), text('b', '- ', ''));
  for (const [who, words] of [[ann, 'milk'], [bob, 'bread']] as const) {
    desk.type(who, 'b', words);
    assert.match(desk.refused('changed', ann, [undoing(bullet)]), /The block b was changed/);
    desk.type(who, 'b', '');
  }
  desk.undo(ann, bullet);
  assert.deepEqual([desk.held('b').value, desk.words['b']], [{as: 'plain'}, {'': '- '}]);
});

void test('rule: a plain line with no words, judged after the changes of its words, becomes a divider; with a word someone typed it does not', () => {
  const desk = new Desk();
  desk.act(ann, insert('l', line(), '---'), insert('b', line('bullet'), ''));
  desk.type(bob, 'l', '--- wait');
  assert.match(desk.refused('changed', ann, [text('l', '---', ''), turnTo('l', divider)]), /The block l /);
  desk.type(bob, 'l', '---');
  const ruled = desk.act(ann, text('l', '---', ''), turnTo('l', divider));
  assert.deepEqual([desk.held('l').type, desk.held('l').value, desk.held('l').slots], ['group', {as: 'divider'}, []]);
  const back = desk.undo(ann, ruled);
  assert.deepEqual([desk.held('l').value, desk.words['l']], [{as: 'plain'}, {'': '---'}]);
  desk.type(bob, 'l', '--- wait');
  desk.refused('changed', ann, [undoing(back)]);
  desk.refused('invalid', ann, [turnTo('b', divider)]);
});

void test('rule: a line does not turn into what it cannot be, nor over Keep, nor over what someone changed since; each refusal names it', () => {
  const desk = every(), seen = desk.revision;
  desk.act(ann, insert('m', line('bullet'), 'Pack'), insert('m1', line(), 'Socks', 'm'));
  const refusedAs = (code: string, who: Author, edit: Edit, at?: number) => { assert.ok('ref' in edit); assert.match(desk.refused(code, who, [edit], at), new RegExp(`The block (${edit.ref}|m1|o1) `)); };
  for (const ref of ['r', 'i', 'g', 'o1', 'b']) refusedAs('invalid', ann, turnTo(ref, line()));
  for (const to of [card, option, table, stack, divider, {...line(), text: false}, {...heading, value: {as: 'heading'}}, input({holds: 'time', value: 'noon'}), input({holds: 'choice', many: false, picked: ['o1']})] as Body[]) refusedAs('invalid', ann, turnTo(to === divider ? 'h' : 'l', to));
  refusedAs('invalid', ann, turnTo('l', callout, {summary: 'x'}));
  refusedAs('invalid', ann, turnTo('l', line('bullet'), {'': 'x'}));
  refusedAs('place', ann, turnTo('m', heading));
  refusedAs('place', ann, turnTo('pick', line()));
  refusedAs('gone', ann, turnTo('never', line()));
  desk.act(ann, keep('l'), keep('g', 'value'));
  refusedAs('kept', exo, turnTo('l', heading));
  assert.match(desk.refused('kept', exo, [turnTo('g1', heading)]), /The block g is kept/);
  desk.type(ann, 'u', 'Soup, hot');
  refusedAs('changed', exo, turnTo('u', heading), seen);
  const byExo = desk.act(exo, turnTo('u', check));
  desk.act(ann, keep('u'));
  desk.refused('kept', exo, [undoing(byExo)]);
  desk.act(bob, value('u', 'value', true));
  assert.match(desk.refused('changed', ann, [undoing(byExo)]), /The block u was changed/);
  const amount = desk.act(ann, value('sum', 'value', 25));
  desk.act(bob, turnTo('sum', line()));
  assert.match(desk.refused('changed', ann, [undoing(amount)]), /The block sum was changed/);
  const own = desk.act(ann, value('time', 'value', '15:00'));
  desk.act(ann, turnTo('time', line()));
  desk.refused('changed', ann, [undoing(own)]);
});

void test('rule: a line that was inserted, split off or put back stays when someone else turned it into another kind since; with that turn taken back, undo works', () => {
  for (const [ref, edits] of [['n', [insert('n', line(), 'New')]], ['n', [split('l', 'bags', 'n')]], ['u', [putBack('u')]]] as const) {
    const desk = every();
    if (ref === 'u') desk.act(ann, remove('u'));
    const before = shown(desk), made = desk.act(ann, ...edits), turned = desk.act(bob, turnTo(ref, input({holds: 'time', value: '14:00'})));
    assert.match(desk.refused('changed', ann, [undoing(made)]), new RegExp(`The block ${ref} was changed`));
    assert.deepEqual(desk.held(ref).value, {holds: 'time', value: '14:00'});
    desk.undo(bob, turned);
    desk.undo(ann, made);
    assert.equal(shown(desk), before);
  }
});

void test('rule: an empty line takes its first words, also from Exo in a kept group, which stays kept; one with words, or kept itself, does not', () => {
  const desk = every();
  desk.act(ann, insert('k', card), insert('open', line(), '', 'k'), insert('full', line(), 'in', 'k'), insert('shut', line(), '', 'k'), keep('k'), keep('shut'));
  const before = structuredClone(desk.words), filled = desk.act(exo, text('open', '', 'Bus at nine'));
  assert.deepEqual([desk.words['open'], desk.held('k').keep?.what, desk.held('open').changedBy], [{'': 'Bus at nine'}, 'words', exo]);
  assert.match(desk.refused('changed', exo, [text('open', '', 'Again')]), /The block open was changed/);
  desk.refused('changed', ann, [text('full', '', 'Mine')]);
  assert.match(desk.refused('kept', exo, [text('shut', '', 'Mine')]), /The block shut is kept/);
  for (const edits of [[text('open', 'Bus at nine', ''), text('open', '', 'Mine')], [text('shut', '', 'one'), text('shut', 'one', 'two')], [text('shut', '', '')], [text('full', '', '')]])
    desk.refused('invalid', ann, edits);
  desk.undo(exo, filled);
  assert.deepEqual(desk.words, before);
  desk.type(ann, 'open', 'Tram');
  desk.refused('changed', exo, [text('open', '', 'Bus')]);
  desk.type(ann, 'open', '');
  desk.act(exo, text('open', '', 'Bus'));
  assert.deepEqual([desk.words['open'], desk.held('open').changedBy], [{'': 'Bus'}, exo]);
  desk.type(ann, 'open', '');
  desk.act(ann, keep('k', 'value'));
  assert.match(desk.refused('kept', exo, [text('open', '', 'Bus')]), /The block k is kept with its value/);
});

/** Lines a, b (empty), c, a card with one line, and z, of which b, c and the card are a group that Ann keeps. */
const grouped = () => {
  const desk = new Desk();
  desk.act(ann, ...['a', 'b', 'c'].map(ref => insert(ref, line(), ref === 'b' ? '' : ref.toUpperCase())), insert('k', card, 'Hotel'), insert('k1', line(), 'Two nights', 'k'), insert('z', line(), 'Z'));
  desk.act(ann, together('b', 'c', 'k'));
  return desk;
};
/** The refs kept as one with `ref`, in reading order. */
const groupOf = (desk: Desk, ref: Ref): string => {
  const id = desk.held(ref).keep?.group;
  return id === undefined ? '' : desk.order.filter(one => desk.held(one).keep?.group === id).join(' ');
};

void test('acceptance-keep-several: blocks beside one another are kept as one, with what stands in them; Stop keeping on any of them ends it for all, each in one act and one undo', () => {
  const desk = grouped();
  assert.equal(groupOf(desk, 'c'), 'b c k k1');
  for (const [edits, code] of [[[together('a', 'z')], 'place'], [[together('a')], 'invalid'], [[together('a', 'a')], 'invalid'], [[together('a', 'none')], 'gone']] as const)
    desk.refused(code, ann, [...edits]);
  for (const ref of ['b', 'k1']) assert.match(desk.refused('kept', exo, [remove(ref)]), /group/);
  const lifted = desk.act(bob, keep('k1', null));
  assert.deepEqual(desk.order.map(ref => desk.held(ref).keep), desk.order.map(() => null));
  for (const [ref, other] of [['a', 'c'], ['c', 'k1']] as const) desk.refused('place', ann, [together(ref, other)]);
  desk.undo(bob, lifted);
  assert.equal(groupOf(desk, 'b'), 'b c k k1');
  desk.undo(bob, desk.revision);
  assert.equal(groupOf(desk, 'b'), '');
});

void test("rule: a person's Keep takes over a group of Exo's and takes in the whole of one chosen in part; what was locked stays locked; Exo gets nothing a person kept into its own", () => {
  const desk = grouped();
  assert.match(desk.refused('kept', exo, [together('a', 'b')]), /a person kept it/);
  desk.act(ann, keep('z', 'value'));
  desk.refused('kept', exo, [together('a', 'b', 'c', 'k', 'z')]);
  desk.act(bob, together('k', 'z'));
  assert.equal(groupOf(desk, 'z'), 'b c k k1 z');
  assert.deepEqual(['b', 'z'].map(ref => [desk.held(ref).keep?.what, desk.held(ref).keep?.by]), [['words', bob], ['value', bob]]);
  desk.act(bob, keep('c', null));
  desk.act(exo, together('a', 'b'));
  desk.act(ann, keep('a', 'value'));
  assert.deepEqual(['a', 'b'].map(ref => [desk.held(ref).keep?.what, desk.held(ref).keep?.by]), [['value', ann], ['words', ann]], 'one of them locked, the whole of it is hers');
  assert.match(desk.refused('kept', exo, [keep('b', null)]), /a person kept it/);
});

void test('rule: what a person puts between the blocks of a group or in one, or makes there by Enter, is kept with it; Exo may put nothing there', () => {
  const desk = grouped();
  for (const edit of [insert('n', line(), 'New', null, 'c'), move('a', 'c'), insert('n', line(), 'New', 'k')]) desk.refused('kept', exo, [edit]);
  desk.act(bob, insert('n', line(), 'New', null, 'c'), move('z', 'c'), insert('k2', line(), 'Breakfast', 'k'));
  assert.equal(groupOf(desk, 'b'), 'b n z c k k1 k2');
  assert.deepEqual(desk.held('n').keep?.by, ann, 'the one who keeps the group stays the same');
  desk.act(bob, keep('k', null), move('k', 'a'), together('b', 'n', 'z', 'c'));
  desk.act(bob, split('c', null, 'after'));
  assert.equal(groupOf(desk, 'b'), 'b n z c after', 'Enter in its last line');
  desk.act(ann, insert('last', line()), together('after', 'last'));
  assert.deepEqual(desk.held('last').keep, {...desk.held('b').keep, open: 'untyped'}, 'a new line after the last, as the page makes it; the group is still his who kept it');
  desk.act(exo, insert('end', line(), 'End'), insert('top', line(), 'Top', null, 'b'));
  assert.equal(groupOf(desk, 'b'), 'b n z c after last', 'before it and after it is outside');
});

void test('rule: a group moves as one, in order, without the lines under a heading that ends it; a section that ends inside a group takes it whole', () => {
  const desk = new Desk();
  desk.act(ann, insert('h', heading, 'Day'), insert('a', line(), 'A'), insert('h2', heading, 'Next'), insert('b', line(), 'B'), insert('z', line(), 'Z'));
  desk.act(ann, together('a', 'h2'));
  const moved = desk.act(bob, move('h2', 'z'));
  assert.deepEqual(desk.order, ['h', 'b', 'a', 'h2', 'z']);
  desk.undo(bob, moved);
  assert.deepEqual([desk.order.join(' '), groupOf(desk, 'a')], ['h a h2 b z', 'a h2']);
  desk.act(bob, move('h', null));
  assert.deepEqual([desk.order.join(' '), groupOf(desk, 'a')], ['b z h a h2', 'a h2']);
  desk.refused('place', bob, [move('a', 'h2')]);
});

void test('rule: a block taken out of one in a group stays kept, by itself; none of a group is removed or joined away, and the reason is said', () => {
  const desk = grouped();
  for (const edit of [remove('b'), remove('k1'), join('c', 'a')]) assert.match(desk.refused('kept', bob, [edit]), /is kept: stop keeping it before you/);
  desk.act(bob, move('k1', null));
  assert.deepEqual([desk.held('k1').keep, groupOf(desk, 'b')], [{what: 'words', by: ann}, 'b c k']);
});

void test('acceptance-keep-fill: Exo writes in a line of a kept group that was empty when it was kept, more than once, and nowhere else in it; the group stays', () => {
  const desk = grouped();
  const filled = desk.act(exo, text('b', '', 'Dinner at Lola'));
  desk.act(exo, text('b', 'Lola', 'Ramiro'));
  assert.equal(desk.words['b']?.[''], 'Dinner at Ramiro');
  for (const edit of [text('c', 'C', 'X'), remove('b'), move('b', null), turnTo('b', heading), split('b', null, 'n'), text('k1', 'Two', 'Three')]) desk.refused('kept', exo, [edit]);
  assert.equal(groupOf(desk, 'b'), 'b c k k1');
  desk.undo(exo, desk.revision);
  desk.undo(exo, filled);
  assert.equal(desk.words['b'][''], '');
  desk.act(ann, text('c', 'C', ''));
  desk.refused('kept', exo, [text('c', '', 'X')]);
  desk.act(ann, keep('b', 'value'));
  desk.refused('kept', exo, [text('b', '', 'X')]);
});

void test('rule: a line that came into a kept group without words is Exo\'s to fill, and its own fill to correct, until a person types in it; one that was empty when the group was kept stays open', () => {
  const desk = grouped();
  desk.act(ann, split('k1', null, 'k2'));
  desk.act(bob, insert('n', line(), '', null, 'c'), insert('m', line(), 'With words', null, 'c'));
  desk.refused('kept', exo, [text('m', 'With', 'No')]);
  for (const ref of ['b', 'k2', 'n']) {
    desk.act(exo, text(ref, '', 'Breakfast'));
    desk.act(exo, text(ref, 'Breakfast', 'Brunch'));
  }
  assert.deepEqual(['b', 'k2', 'n', 'm', 'c'].map(ref => desk.held(ref).keep?.open), ['always', 'untyped', 'untyped', undefined, undefined]);
  for (const ref of ['b', 'k2']) desk.type(ann, ref, 'Brunch at ten');
  const said = desk.act(ann, text('n', 'Brunch', 'Lunch'));
  for (const ref of ['k2', 'n']) desk.refused('kept', exo, [text(ref, 'unch', 'x')]);
  desk.act(exo, text('b', 'ten', 'nine'));
  assert.equal(groupOf(desk, 'n'), 'b n m c k k1 k2');
  desk.undo(ann, said);
  desk.act(exo, text('n', 'Brunch', 'Supper'));
});

void test('rule: once the act that made a group is undone, what joined the group since is not kept either; undone again, the group is back', () => {
  const desk = grouped(), made = desk.revision;
  desk.act(bob, insert('n', line(), 'New', null, 'c'));
  const undone = desk.undo(ann, made);
  assert.deepEqual(desk.order.map(ref => desk.held(ref).keep), desk.order.map(() => null));
  desk.undo(ann, undone);
  assert.equal(groupOf(desk, 'c'), 'b n c k k1');
  const larger = desk.act(ann, together('a', 'b'));
  desk.act(bob, insert('m', line(), 'More', null, 'c'));
  desk.undo(ann, larger);
  assert.deepEqual([desk.held('a').keep, groupOf(desk, 'c')], [null, 'b n m c k k1'], 'one block fewer is still the group');
});

void test('rule: a block that an undo or a put back returns is not kept when its group was lifted meanwhile; a group that comes back whole is kept again', () => {
  const desk = grouped(), made = desk.act(bob, split('c', null, 'n')), undone = desk.undo(bob, made);
  const whole = grouped(), again = whole.undo(ann, whole.act(ann, insert('x', line(), 'X'), insert('y', line(), 'Y'), together('x', 'y')));
  whole.undo(ann, again);
  assert.equal(groupOf(whole, 'x'), 'x y');
  const kept = grouped(), late = kept.undo(bob, kept.act(bob, split('c', null, 'n')));
  kept.undo(bob, late);
  assert.equal(groupOf(kept, 'n'), 'b c n k k1', 'the group is still there');
  desk.act(ann, keep('c', null));
  desk.undo(bob, undone);
  assert.equal(desk.held('n').keep, null);
  desk.act(bob, remove('n'));

  const other = new Desk();
  other.act(ann, ...['a', 'x', 'b'].map(ref => insert(ref, line(), ref)));
  other.act(ann, remove('x'));
  other.act(ann, together('a', 'b'));
  const back = other.act(ann, putBack('x'));
  assert.equal(groupOf(other, 'x'), 'a x b');
  other.undo(ann, back);
  other.act(ann, keep('a', null));
  other.act(ann, putBack('x'));
  assert.deepEqual([other.order.join(' '), other.held('x').keep], ['a x b', null]);
});

void test('rule: any run of these edits taken back newest first leaves the surface, its words, values, Keep and priorities as they were', () => {
  for (let seed = 1; seed <= 150; seed++) {
    let state = seed;
    const pick = <T>(from: readonly T[]): T => {
      state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0;
      const one = from[(state >>> 8) % from.length];
      assert.ok(one !== undefined);
      return one;
    };
    const desk = every(), fields = table.value.fields;
    desk.act(ann, insert('m', line('bullet'), 'Pack all bags'), insert('m1', line('bullet'), 'Socks', 'm'), insert('m2', line(), 'Two pairs', 'm1'),
      insert('k', columns, {}), insert('k1', stack, '', 'k'), insert('a', line(), 'Left', 'k1'), insert('k2', stack, '', 'k'), insert('d', line('caption'), 'Right', 'k2'));
    const now = () => structuredClone([desk.order, desk.order.map(ref => { const {type, value: held, slots, keep: kept, priority: high, parent} = desk.held(ref); return {ref, type, held, words: slots.map(slot => [slot, desk.words[ref]?.[slot]]).sort(), kept, high, parent}; })]);
    const began = now(), first = desk.acts.length;
    let taken = 0;
    for (let turn = 0; turn < 25; turn++) {
      const ref = pick(desk.order), other = pick(desk.order), {parent} = desk.held(other), main = desk.words[ref]?.[''] ?? '', gone = Object.keys(desk.removed);
      const outcome = desk.try(ann, pick<() => Edit[]>([
        () => [split(ref, main.length > 2 ? main.slice(2) : null, `n${String(turn)}`)], () => [join(ref, other)], () => [join(ref, desk.order[desk.order.indexOf(ref) - 1] ?? other)],
        () => [remove(ref)], () => [move(ref, other, parent)], () => [keep(ref, pick(['words', 'value', null])), priority(ref, pick(['high', 'low', null]))],
        () => { const beside = desk.order.filter(one => desk.held(one).parent === desk.held(ref).parent); return [together(ref, ...beside.slice(beside.indexOf(ref) + 1).slice(0, pick([1, 2, 3])))]; },
        () => gone.length === 0 ? [] : [putBack(pick(gone))], () => main === '' ? [] : [text(ref, main, `${main}!`), move(ref, null)],
        () => [value('i', 'fields', pick([fields.slice(1), fields.slice(0, 2), [...fields, {id: `f${String(turn)}`, holds: 'words'}]]))],
        () => [value('r', 'cell:n', {number: turn, unit: '$'}), value('sum', 'value', turn)], () => [value('c', 'titled', true), text('c', main, main)],
        () => { const [to, gets] = pick(KINDS); return [turnTo(ref, to, desk.held(ref).slots.some(slot => slot !== '') ? {} : gets)]; }, () => main === '' ? [turnTo(ref, divider)] : [text(ref, main, ''), turnTo(ref, divider)], () => [drop('c', 'titled')],
      ])());
      if (outcome.ok) taken++;
      for (const id of new Set(desk.order.flatMap(one => desk.held(one).keep?.group ?? []))) {
        const its = (one: Ref | null) => one !== null && desk.held(one).keep?.group === id, tops = desk.order.filter(one => its(one) && !its(desk.held(one).parent));
        const [top = ''] = tops, beside = desk.order.filter(one => desk.held(one).parent === desk.held(top).parent), from = beside.indexOf(top);
        assert.deepEqual(beside.slice(from, from + tops.length), tops, 'a group is blocks beside one another');
        assert.ok(desk.order.every(one => !its(desk.held(one).parent) || its(one)), 'and all that stands in them');
      }
    }
    assert.ok(taken > 4, 'enough of them are taken to mean something');
    for (const {revision} of desk.acts.slice(first).reverse()) desk.undo(ann, revision);
    assert.deepEqual(now(), began, `seed ${String(seed)}`);
  }
});
