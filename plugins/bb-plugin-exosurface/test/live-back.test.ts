// An old version brought back, whole or one block of it, at the document module's own interface: the version as it is stored and
// the surface now in, the edits out, and the surface, its rows and its undo once the document took them as one operation.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {BlockBody, Ref} from '../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {anySurface, randomOf} from '../../roam-plugin-exosurface/test/any-surface.ts';
import {backEdits, type VersionBlock} from '../legacy/surface/src/live-back.ts';
import {latestRound, removedBlocks, roundBlocks} from '../legacy/surface/src/live-before.ts';
import {apply, finish, readSurface, suggestionsAfter, type Block, type Edit, type OperationRow, type RemovedRow, type Shown, type Suggestion} from '../legacy/surface/src/live-document.ts';
import {goneBefore} from '../legacy/surface/src/live-moves.ts';
import {savedIn} from '../legacy/surface/src/live-sections.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const exo: Author = {kind: 'exo', session: 's1'};
const json = <T>(row: T): T => JSON.parse(JSON.stringify(row)) as T;

/** By name, and a name may be one of an object's own. */
const named = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** Keeps the rows as JSON, so that every act follows a restart. */
class Desk {
  head = {format: 1 as const, revision: 0, other: 0, ordered: 0};
  order: Ref[] = [];
  blocks = named<Block>();
  words = named<string>();
  removed = named<RemovedRow>();
  acts: OperationRow[] = [];
  /** Exo's suggestions that stand. */
  standing: readonly Suggestion[] = [];
  #surface() {
    const read = readSurface({head: this.head.revision === 0 ? undefined : this.head, order: this.order, blocks: Object.values(this.blocks)});
    assert.ok(read.ok);
    return read.surface;
  }
  /** `seen`: the revision the author made the edits on. */
  take(author: Author, edits: readonly Edit[], seen = this.head.revision) {
    const [first] = edits, gone = (ref: Ref) => json(this.removed[ref] ?? null);
    const act = first?.do === 'undo' && 'operation' in first ? this.acts.find(({id}) => id === first.operation) ?? null : first?.do === 'putBack' ? this.acts.find(({id}) => id === this.removed[first.ref]?.operation) ?? null : null;
    const since = first?.do === 'undo' && 'rounds' in first ? 0 : act?.revision ?? Math.min(seen, ...edits.flatMap(edit => edit.do === 'bringBack' ? this.acts.find(({id}) => id === this.removed[edit.block.ref]?.operation)?.revision ?? [] : []).map(revision => revision - 1));
    const past = act === null || first?.do !== 'undo' ? null : goneBefore(act);
    if (act !== null && past !== null) this.acts.filter(({revision}) => revision < act.revision).reverse().some(past.isLast);
    const known = {before: null, ...past !== null && {went: past.went}, used: (ref: Ref) => gone(ref) !== null, removed: gone, cut: null, act, later: this.acts.filter(({revision}) => revision > since)};
    const outcome = apply(this.#surface(), {id: `op${String(this.head.revision + 1)}`, author, time: '2026-12-28T10:00:00.000Z', seen, edits, ...author.kind === 'exo' ? {round: 1, why: 'So it is complete'} : {}}, known, (ref, slot) => this.words[`${ref} ${slot}`] ?? '');
    this.standing = suggestionsAfter(this.standing, outcome);
    if (!outcome.ok) return outcome;
    const {save} = outcome;
    assert.ok(save);
    for (const {ref, slot, text} of save.words) this.words[`${ref} ${slot}`] = text;
    for (const edit of edits) if (edit.do === 'text' && edit.old !== '') {
      const key = `${edit.ref} ${edit.slot ?? ''}`, text = this.words[key] ?? '';
      assert.equal(text.indexOf(edit.old), text.lastIndexOf(edit.old), 'exact words are there once');
      assert.ok(text.includes(edit.old));
      this.words[key] = text.replace(edit.old, () => edit.new);
    }
    this.head = json(save.head);
    this.order = json(save.order ?? this.order);
    for (const row of save.removed) { this.removed[row.ref] = json(row); Reflect.deleteProperty(this.blocks, row.ref); }
    for (const ref of save.back) Reflect.deleteProperty(this.removed, ref);
    for (const block of save.blocks) this.blocks[block.ref] = json(block);
    this.acts.push(json(save.operation));
    return outcome;
  }
  act(...edits: Edit[]): string { return this.by(ann, ...edits); }
  by(author: Author, ...edits: Edit[]): string {
    const outcome = this.take(author, edits);
    assert.ok(outcome.ok, outcome.ok ? '' : outcome.say);
    return this.acts.at(-1)?.id ?? '';
  }
  shown(): Shown[] {
    return this.order.flatMap(ref => this.blocks[ref] ?? []).map(block => ({...block, words: Object.fromEntries(block.slots.map(slot => [slot, this.words[`${block.ref} ${slot}`] ?? '']))}));
  }
  /** What a version holds of the surface. */
  holds() { return this.shown().map(({ref, type, value, words, parent}) => ({ref, type, value, words, parent})); }
  /** The version of now, as it is read back from its row. */
  version(): readonly VersionBlock[] {
    const blocks = this.drawn();
    assert.ok(blocks);
    return blocks;
  }
  /** The same, or null for one that this plugin's own limits let no version be made of. */
  drawn(): readonly VersionBlock[] | null {
    const made = finish(this.#surface(), {id: 'v', author: ann, time: 'now', surface: 's'}, {before: null, at: []}, (ref, slot) => this.words[`${ref} ${slot}`] ?? '');
    if (!made.ok) return null;
    const read = savedIn(json(made.save?.version));
    assert.ok(read);
    return read.blocks;
  }
  edits(version: readonly VersionBlock[], ref?: Ref) { return backEdits({revision: this.head.revision, blocks: this.shown()}, version, ref); }
  /** Brings it back as one act, and answers its id. */
  back(version: readonly VersionBlock[], ref?: Ref): string {
    const told = this.edits(version, ref);
    assert.ok(told.ok, told.ok ? '' : told.reason);
    return this.act(...told.edits);
  }
  undo(operation: string): string { return this.act({do: 'undo', operation}); }
  /** All that stands, with Keep and priority, and what the Removed list has. */
  state() { return {blocks: this.shown().map(({ref, type, value, words, parent, keep, priority}) => ({ref, type, value, words, parent, keep, priority})), removed: removedBlocks(Object.values(this.removed), this.acts).map(({ref, words}): [Ref, Record<string, string>] => [ref, words]).sort(([one], [two]) => one < two ? -1 : 1)}; }
  outline(): string { return this.shown().map(({ref, parent}) => parent === null ? ref : `${parent}/${ref}`).join(' '); }
}

const line = (as: 'plain' | 'bullet' = 'plain'): BlockBody => ({type: 'text', text: true, value: {as}});
const heading: BlockBody = {type: 'text', text: true, value: {as: 'heading', level: 1}};
const group = (as: 'card' | 'stack'): BlockBody => ({type: 'group', text: true, value: {as}});
const columns: BlockBody = {type: 'group', text: false, value: {as: 'columns'}};
const divider: BlockBody = {type: 'group', text: false, value: {as: 'divider'}};
const put = (ref: Ref, body: BlockBody, words: Record<string, string>, parent: Ref | null = null, before: Ref | null = null): Edit => ({do: 'insert', block: {ref, ...body}, words, parent, before});
const say = (ref: Ref, text: string, parent: Ref | null = null, before: Ref | null = null) => put(ref, line(), {'': text}, parent, before);
const table = (ref: Ref): Edit[] => [
  put(ref, {type: 'items', text: true, value: {show: 'table', fields: [{id: 'who', holds: 'words'}, {id: 'cost', holds: 'number'}]}}, {'': 'Costs', names: 'What', 'field:who': 'Who', 'field:cost': 'Cost'}),
  ...['Flights', 'Taxi'].map((name, n) => put(`${ref}${String(n + 1)}`, {type: 'item', text: true, value: {fields: {cost: {number: n + 1, unit: '$'}}}}, {'': name, 'cell:who': 'Ann'}, ref)),
];
function deskOf(...edits: Edit[]): Desk {
  const desk = new Desk();
  desk.act(...edits);
  return desk;
}
/** One act that brings back; then its undo leaves all as it was, and the undo of that brings it back again. */
function undone(desk: Desk, bring: () => string): void {
  const before = desk.state(), id = bring(), after = desk.state(), undo = desk.undo(id);
  assert.deepEqual(desk.state(), before);
  const redo = desk.undo(undo);
  assert.deepEqual(desk.state(), after);
  desk.undo(redo);
  assert.deepEqual(desk.state(), before);
  desk.undo(desk.acts.at(-1)?.id ?? '');
}

void test('shared-page#acceptance-versions: words, values, order and columns are as in the version, what was added since is removed, and one undo takes it back', () => {
  const desk = deskOf(put('h', heading, {'': 'Trip'}), say('a', 'Pack bags'), say('b', 'Book taxi'), put('k', columns, {}), put('k1', group('stack'), {'': ''}, 'k'), say('c', 'Left', 'k1'), put('k2', group('stack'), {'': ''}, 'k'), say('d', 'Right', 'k2'), ...table('t'));
  const version = desk.version(), was = desk.holds();
  desk.act({do: 'text', ref: 'a', old: 'bags', new: 'boxes'}, {do: 'value', ref: 't1', field: 'cell:cost', value: {number: 9, unit: '$'}});
  desk.act({do: 'move', ref: 'd', parent: null, before: 'h'});
  assert.ok(!desk.order.includes('k'), 'the columns closed');
  desk.act({do: 'remove', ref: 'b'}, {do: 'remove', ref: 't2'}, say('new', 'Added'));
  desk.act({do: 'join', ref: 'c', into: 'a'});
  undone(desk, () => desk.back(version));
  assert.deepEqual(desk.holds(), was);
  assert.deepEqual([desk.removed['new']?.how, desk.removed['b']], ['removed', undefined]);
});

void test('rule: a block kept since stays with its Keep, with what it holds and what it stands in; one added and not kept goes to Removed; a kept group stays one', () => {
  const desk = deskOf(say('a', 'One'), say('b', 'Two'), say('c', 'Three'));
  const version = desk.version();
  desk.act(put('box', group('card'), {'': 'Tickets'}, null, 'b'), say('tram', 'Tram', 'box'), say('bus', 'Bus', 'box'), say('new', 'New'), put('list', line('bullet'), {'': 'List'}), say('held', 'Held', 'list'));
  desk.act({do: 'keep', ref: 'tram', keep: 'words'});
  desk.act({do: 'keep', ref: 'list', keep: 'words'});
  undone(desk, () => desk.back(version));
  assert.equal(desk.outline(), 'a box box/tram b c list list/held');
  assert.deepEqual([desk.blocks['tram']?.keep, desk.removed['bus']?.how, desk.removed['new']?.how], [{what: 'words', by: ann}, 'removed', 'removed']);
  const grouped = deskOf(say('a', 'One'), say('b', 'Two'), say('c', 'Three'), say('d', 'Four'));
  const before = grouped.version();
  grouped.act({do: 'move', ref: 'a', parent: null, before: 'd'});
  grouped.act({do: 'keep', ref: 'a', keep: 'words', with: ['d']});
  grouped.act({do: 'text', ref: 'd', old: 'Four', new: 'Five'});
  const keep = [grouped.blocks['a']?.keep, grouped.blocks['d']?.keep];
  undone(grouped, () => grouped.back(before));
  assert.equal(grouped.outline(), 'a d b c');
  assert.deepEqual([grouped.blocks['a']?.keep, grouped.blocks['d']?.keep, grouped.words['d ']], [...keep, 'Four']);
});

void test('rule: one block is brought back as it was, where it stands or at its old place under its own ref, with its Keep and priority; every other stays', () => {
  const desk = deskOf(say('a', 'One'), put('box', group('card'), {'': 'Tickets'}), say('tram', 'Tram', 'box'), say('bus', 'Bus', 'box'), say('b', 'Two'), ...table('t'));
  desk.act({do: 'priority', ref: 'box', priority: 'high'});
  const version = desk.version();
  desk.act({do: 'text', ref: 'a', old: 'One', new: 'First'}, {do: 'text', ref: 'b', old: 'Two', new: 'Second'}, {do: 'text', ref: 'bus', old: 'Bus', new: 'Coach'}, {do: 'move', ref: 'tram', parent: null, before: null});
  undone(desk, () => desk.back(version, 'a'));
  assert.deepEqual([desk.words['a '], desk.words['b ']], ['One', 'Second']);
  desk.act({do: 'remove', ref: 'box'});
  undone(desk, () => desk.back(version, 'box'));
  assert.equal(desk.outline(), 'a box box/bus b t t/t1 t/t2 tram');
  assert.deepEqual([desk.words['bus '], desk.blocks['box']?.priority], ['Bus', 'high']);
  desk.act({do: 'join', ref: 'b', into: 'a'});
  undone(desk, () => desk.back(version, 'b'));
  assert.equal(desk.outline(), 'a box box/bus b t t/t1 t/t2 tram');
  assert.deepEqual([desk.words['b '], desk.words['a ']], ['Two', 'OneSecond']);
  // A column of the table is gone since: the row has only what fits the table now.
  desk.act({do: 'remove', ref: 't1'}, {do: 'value', ref: 't', field: 'fields', value: [{id: 'cost', holds: 'number'}]});
  const {blocks} = desk.state(), row = desk.back(version, 't1');
  assert.deepEqual(desk.shown().find(({ref}) => ref === 't1')?.words, {'': 'Flights'});
  desk.undo(row);
  assert.deepEqual(desk.state().blocks, blocks);
  desk.act({do: 'remove', ref: 't'});
  const [part, none] = [desk.edits(version, 't1'), desk.edits(version, 'nowhere')];
  assert.match(part.ok ? '' : part.reason, /t1 is a part of t, which is not there now.*Nothing was changed/);
  assert.match(none.ok ? '' : none.reason, /The version has no block nowhere\. Nothing was changed/);
});

void test('rule: a block whose making was undone, and a line that became a divider or was one, are as in the version again', () => {
  const desk = deskOf(say('a', 'One'), put('d', divider, {}));
  const made = desk.act(say('b', 'Two')), version = desk.version(), was = desk.holds();
  desk.undo(made);
  desk.act({do: 'text', ref: 'a', old: 'One', new: ''});
  desk.act({do: 'turn', ref: 'a', block: divider}, {do: 'remove', ref: 'd'});
  undone(desk, () => desk.back(version));
  assert.deepEqual(desk.holds(), was);
  const other = deskOf(say('a', 'One'), say('x', ''));
  other.act({do: 'turn', ref: 'x', block: divider});
  const ruled = other.version(), then = other.holds();
  other.undo('op2');
  other.act({do: 'turn', ref: 'x', block: heading}, {do: 'text', ref: 'x', old: '', new: 'Words'});
  undone(other, () => other.back(ruled));
  assert.deepEqual(other.holds(), then);
});

void test('rule: Removed is after an undo as it was before: with the words a block went with, and each removal an entry of its own; so is it after a redo and its undo', () => {
  const desk = deskOf(say('a', 'One'), say('b', 'Two'), put('l', line('bullet'), {'': 'List'}), say('in', 'Inside', 'l'));
  const version = desk.version();
  desk.act({do: 'text', ref: 'a', old: 'One', new: 'Written since'});
  desk.act({do: 'remove', ref: 'a'});
  desk.act({do: 'remove', ref: 'in'});
  desk.act({do: 'turn', ref: 'l', block: heading});
  desk.act({do: 'remove', ref: 'l'});
  const removed = [['a', {'': 'Written since'}], ['in', {'': 'Inside'}], ['l', {'': 'List'}]];
  assert.deepEqual(desk.state().removed, removed);
  undone(desk, () => desk.back(version));
  desk.undo(desk.acts.at(-1)?.id ?? '');
  assert.deepEqual(desk.state().removed, removed);
  desk.act({do: 'putBack', ref: 'a'});
  assert.equal(desk.words['a '], 'Written since');
});

void test('rule: a line of Exo\'s that comes back as it went is marked as added by Exo again, with its reason; one that comes back with other words is the person\'s', () => {
  const desk = deskOf(say('a', 'One'));
  desk.by(exo, say('b', 'Two'), say('c', 'Three'));
  const version = desk.version();
  desk.by(exo, {do: 'text', ref: 'c', old: 'Three', new: 'Third'});
  desk.act({do: 'remove', ref: 'b'}, {do: 'remove', ref: 'c'});
  undone(desk, () => desk.back(version));
  assert.deepEqual([desk.blocks['b']?.added, desk.blocks['c']?.added, desk.words['c ']], [{why: 'So it is complete'}, undefined, 'Three']);
  desk.undo(desk.acts.at(-1)?.id ?? '');
  desk.act({do: 'putBack', ref: 'c'});
  assert.deepEqual([desk.blocks['c']?.added, desk.words['c ']], [{why: 'So it is complete'}, 'Third']);
});

void test('rule: what went inside a block that comes back without it, as an older version has it, is in Removed by itself and can be put back; after an undo it is inside again, and after a redo by itself', () => {
  const desk = deskOf(put('box', group('card'), {'': 'Tickets'}), say('a', 'One'));
  const version = desk.version();
  desk.act(put('list', line('bullet'), {'': 'List'}, 'box'), say('in', 'Inside', 'list'), say('tram', 'Tram', 'box'));
  desk.act({do: 'remove', ref: 'box'});
  const listed = () => removedBlocks(Object.values(desk.removed), desk.acts).map(({ref, held}) => [ref, held.map(one => one.ref)]).sort(([one], [two]) => String(one) < String(two) ? -1 : 1);
  const whole = [['box', ['list', 'in', 'tram']]], apart = [['list', ['in']], ['tram', []]];
  assert.deepEqual(listed(), whole);
  const back = desk.back(version);
  assert.deepEqual(listed(), apart);
  const undo = desk.undo(back);
  assert.deepEqual(listed(), whole);
  desk.undo(undo);
  assert.deepEqual(listed(), apart);
  const inside = desk.take(ann, [{do: 'putBack', ref: 'in'}]);
  assert.ok(!inside.ok && inside.code === 'gone');
  desk.act({do: 'putBack', ref: 'list'});
  desk.act({do: 'putBack', ref: 'tram'});
  assert.equal(desk.outline(), 'box box/list list/in box/tram a');
  // Put back whole after an undo, as if nothing had come between; and removed again without them, they stay by themselves.
  const other = deskOf(put('box', group('card'), {'': 'Tickets'}), say('a', 'One')), old = other.version();
  other.act(say('tram', 'Tram', 'box'));
  other.act({do: 'remove', ref: 'box'});
  other.undo(other.back(old));
  other.act({do: 'putBack', ref: 'box'});
  assert.equal(other.outline(), 'box box/tram a');
  other.act({do: 'remove', ref: 'box'});
  other.back(old);
  other.act({do: 'remove', ref: 'box'});
  assert.deepEqual(removedBlocks(Object.values(other.removed), other.acts).map(({ref}) => ref).sort(), ['box', 'tram']);
});

void test('rule: a row that stands in another table than in the version is brought back with what the table it is in has a place for', () => {
  // The document lets no row leave its table: two surfaces that both have the row stand for one where it did.
  const costs = put('u', {type: 'items', text: true, value: {show: 'table', fields: [{id: 'cost', holds: 'number'}, {id: 'when', holds: 'time'}]}}, {'': 'Other', names: 'What', 'field:cost': 'Cost', 'field:when': 'When'});
  const version = deskOf(...table('t')).version(), desk = deskOf(put('t', heading, {'': 'Costs'}), costs, put('t1', {type: 'item', text: true, value: {fields: {cost: {number: 9, unit: '$'}, when: {time: '9:00'}}}}, {'': 'Train'}, 'u'));
  undone(desk, () => desk.back(version, 't1'));
  const row = desk.shown().find(({ref}) => ref === 't1');
  assert.deepEqual([row?.parent, row?.words, row?.value], ['u', {'': 'Flights'}, {fields: {cost: {number: 1, unit: '$'}, when: {time: '9:00'}}}]);
});

void test('rule: what Exo did in a round is still taken back after one of its blocks was brought back, but for that block', () => {
  const desk = deskOf(say('a', 'One'), say('b', 'Two'));
  const version = desk.version();
  desk.by(exo, {do: 'text', ref: 'a', old: 'One', new: 'Exo'}, {do: 'remove', ref: 'b'});
  desk.back(version, 'b');
  const took = desk.take(ann, [{do: 'undo', rounds: [1], refs: ['b']}]);
  assert.ok(!took.ok && took.code === 'gone');
  desk.act({do: 'undo', rounds: [1], refs: ['a']});
  assert.deepEqual(desk.shown().map(({ref, words}) => [ref, words['']]), [['a', 'One'], ['b', 'Two']]);
});

const at = (value: string): Edit => ({do: 'value', ref: 'at', field: 'value', value}), cost = (number: number): Edit => ({do: 'value', ref: 't1', field: 'cell:cost', value: {number, unit: '$'}});
const tag = (ref: Ref, priority: 'high' | 'low' | null): Edit => ({do: 'priority', ref, priority});
const timed = () => deskOf(put('at', {type: 'input', text: true, value: {holds: 'time', value: '09:00'}}, {'': 'Museum'}), say('a', 'One'), ...table('t'));

void test('rule: a time and an amount of Exo\'s that a version took the place of are no part of its round any more, its priority still is; after an undo of the version all of it is, and after a redo not', () => {
  const desk = timed(), version = desk.version();
  desk.by(exo, at('10:00'), cost(7), tag('a', 'high'));
  const told = () => {
    const latest = latestRound(desk.acts);
    assert.ok(latest);
    return roundBlocks({...desk.head, order: desk.order, blocks: new Map(Object.entries(desk.blocks))}, latest, ref => desk.removed[ref], () => () => ({last: undefined, earlier: []})).map(({ref}) => ref);
  };
  assert.deepEqual(told(), ['at', 'a', 't1']);
  const undo = desk.undo(desk.back(version));
  assert.deepEqual(told(), ['at', 'a', 't1']);
  desk.undo(undo);
  assert.deepEqual([told(), desk.blocks['at']?.value['value'], desk.blocks['a']?.priority], [['a'], '09:00', 'high']);
  desk.act({do: 'undo', rounds: [1], refs: told()});
  assert.deepEqual([told(), desk.blocks['a']?.priority, desk.edits(version)], [[], null, {ok: true, edits: []}]);
});

void test('rule: a version brought back is to Exo\'s suggestions what the same change by hand is: that of a time it sets ends, that of a time it leaves and of a priority stays, and a line it takes away has none', () => {
  const beside = () => {
    const desk = timed(), older = desk.version();
    desk.act(say('new', 'New'));
    const seen = desk.head.revision;
    desk.act(at('10:15'), tag('at', 'high'), tag('new', 'high'));
    const latest = desk.version();
    desk.act({do: 'text', ref: 'a', old: 'One', new: 'Two'});
    for (const edit of [at('09:30'), tag('at', 'low'), tag('new', 'low')]) assert.ok(!desk.take(exo, [edit], seen).ok);
    return {desk, older, latest, has: () => desk.standing.map(({ref, field}) => `${ref} ${field}`)};
  };
  const all = ['at value', 'at priority', 'new priority'];
  const one = beside();
  assert.deepEqual(one.has(), all);
  one.desk.back(one.latest);
  assert.deepEqual(one.has(), all, 'the time and the lines are as in that version');
  one.desk.back(one.older);
  assert.deepEqual([one.has(), one.desk.blocks['at']?.value['value'], one.desk.blocks['at']?.priority], [['at priority'], '09:00', 'high']);
  const hand = beside();
  hand.desk.act(at('09:00'), {do: 'remove', ref: 'new'});
  assert.deepEqual(hand.has(), one.has());
});

void test('rule: Exo\'s time from before a version was brought back does not go in over it, and is a suggestion beside it', () => {
  const desk = timed(), version = desk.version();
  desk.act(at('10:15'), cost(5));
  const seen = desk.head.revision;
  desk.back(version);
  assert.ok(!desk.take(exo, [at('09:30'), cost(7)], seen).ok);
  assert.deepEqual([desk.blocks['at']?.value['value'], desk.standing.map(({field, value}) => [field, value])], ['09:00', [['value', {time: '09:30'}], ['cell:cost', {number: 7, unit: '$'}]]]);
});

void test('rule: only a person brings back, only a block that went, and what was brought back is nothing to bring back again', () => {
  const desk = deskOf(say('a', 'One'), say('b', 'Two'));
  const version = desk.version();
  desk.by(exo, {do: 'remove', ref: 'a'});
  const told = desk.edits(version);
  assert.ok(told.ok);
  const refused = desk.take(exo, told.edits);
  assert.ok(!refused.ok && refused.code === 'denied');
  const back = (ref: Ref): Edit => ({do: 'bringBack', block: {ref, ...line()}, words: {'': 'x'}, place: {parent: null, before: null}});
  for (const [ref, code] of [['b', 'invalid'], ['never', 'gone']] as const) { const no = desk.take(ann, [back(ref)]); assert.ok(!no.ok && no.code === code); }
  desk.act(...told.edits);
  assert.deepEqual(desk.edits(version), {ok: true, edits: []});
});

void test('rule: from any surface to any earlier version of it: it reads as that version, and undo and redo are exact', () => {
  let done = 0;
  for (let seed = 1; done < 40; seed++) {
    const random = randomOf(seed), desk = new Desk(), one = <T>(of: readonly T[]) => of[random(of.length)];
    desk.act(...anySurface(random, 18) as Edit[]);
    const version = desk.drawn(), was = desk.holds();
    if (version === null) continue;
    done++;
    for (let n = 0; n < 12; n++) {
      const at = one(desk.shown()), to = one(desk.shown()), last = one(desk.acts);
      if (at === undefined || to === undefined || last === undefined) break;
      const edits: Edit[][] = [
        [{do: 'remove', ref: at.ref}], [{do: 'move', ref: at.ref, parent: to.parent, before: to.ref}], [{do: 'move', ref: at.ref, parent: null, before: null}], [{do: 'move', ref: at.ref, parent: to.ref, before: null}],
        [say(`n${String(n)}`, 'New', to.parent, to.ref)], [{do: 'join', ref: at.ref, into: to.ref}], [{do: 'turn', ref: at.ref, block: heading}], [{do: 'turn', ref: at.ref, block: line()}],
        at.words[''] ? [{do: 'text', ref: at.ref, old: at.words[''], new: 'Other words'}] : [{do: 'text', ref: at.ref, old: '', new: 'First words'}], [{do: 'undo', operation: last.id}],
      ];
      // What the document refuses is simply not done.
      if (last.id !== 'op1' || random(10) !== 9) desk.take(ann, one(edits.slice(0, last.id === 'op1' ? 9 : 10)) ?? []);
    }
    const told = desk.edits(version);
    assert.ok(told.ok, `seed ${String(seed)}`);
    if (told.edits.length > 0) undone(desk, () => desk.back(version));
    assert.deepEqual(desk.holds(), was, `seed ${String(seed)}`);
  }
});
