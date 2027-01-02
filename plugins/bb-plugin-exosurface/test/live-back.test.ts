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
  take(author: Author, edits: readonly Edit[], seen = this.head.revision, as: {asWas?: true} = {}) {
    const [first] = edits, gone = (ref: Ref) => json(this.removed[ref] ?? null);
    const act = first?.do === 'undo' && 'operation' in first ? this.acts.find(({id}) => id === first.operation) ?? null : first?.do === 'putBack' ? this.acts.find(({id}) => id === this.removed[first.ref]?.operation) ?? null : null;
    const since = first?.do === 'undo' && 'rounds' in first ? 0 : act?.revision ?? Math.min(seen, ...edits.flatMap(edit => edit.do === 'bringBack' ? this.acts.find(({id}) => id === this.removed[edit.block.ref]?.operation)?.revision ?? [] : []).map(revision => revision - 1));
    const past = act === null || first?.do !== 'undo' ? null : goneBefore(act);
    if (act !== null && past !== null) this.acts.filter(({revision}) => revision < act.revision).reverse().some(past.isLast);
    const known = {before: null, ...past !== null && {went: past.went}, used: (ref: Ref) => gone(ref) !== null, removed: gone, cut: null, act, later: this.acts.filter(({revision}) => revision > since)};
    const outcome = apply(this.#surface(), {id: `op${String(this.head.revision + 1)}`, author, time: new Date(Date.UTC(2026, 11, 28, 10, this.head.revision)).toISOString(), seen, edits, ...as, ...author.kind === 'exo' ? {round: 1, why: 'So it is complete'} : {}}, known, (ref, slot) => this.words[`${ref} ${slot}`] ?? '');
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
    const outcome = this.take(ann, told.edits, this.head.revision, {asWas: true});
    assert.ok(outcome.ok, outcome.ok ? '' : outcome.say);
    return this.acts.at(-1)?.id ?? '';
  }
  undo(operation: string): string { return this.act({do: 'undo', operation}); }
  /** All that stands, with Keep and priority, what the Removed list has, the newest first, and the line that has the words and comments of each joined one. */
  state() { return {blocks: this.shown().map(({ref, type, value, words, parent, keep, priority}) => ({ref, type, value, words, parent, keep, priority})), removed: removedBlocks(Object.values(this.removed).sort((one, two) => one.ref < two.ref ? -1 : 1), this.acts).map(({ref, words}): [Ref, Record<string, string>] => [ref, words]), joined: Object.values(this.removed).flatMap(({ref, into}) => into === undefined ? [] : [[ref, into]]).sort()}; }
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
  const removed = [['l', {'': 'List'}], ['in', {'': 'Inside'}], ['a', {'': 'Written since'}]];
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

const NOTE = {id: 'note', holds: 'words'}, WHO = {id: 'who', holds: 'words'}, COST = {id: 'cost', holds: 'number'};
const fields = (...value: {id: string; holds: string}[]): Edit => ({do: 'value', ref: 't', field: 'fields', value});
/** The table's columns, and what a row says and holds. */
const ruled = (desk: Desk, row: Ref) => {
  const its = desk.shown().find(({ref}) => ref === row);
  return [(desk.blocks['t']?.value['fields'] as unknown as {id: string}[]).map(({id}) => id), its?.words, its?.value['fields']];
};

void test('rule: a table brought back alone keeps the columns added since and has those that went again: no row loses a word or a value', () => {
  const desk = deskOf(...table('t'));
  const version = desk.version();
  desk.act(fields(WHO, NOTE, COST, {id: 'left', holds: 'number'}));
  desk.act({do: 'text', ref: 't', old: 'Costs', new: 'Prices'}, {do: 'text', ref: 't', slot: 'field:note', old: '', new: 'Note'}, {do: 'text', ref: 't1', slot: 'cell:note', old: '', new: 'By the window'}, {do: 'value', ref: 't1', field: 'cell:left', value: {number: 3, unit: ''}});
  undone(desk, () => desk.back(version, 't'));
  assert.deepEqual(ruled(desk, 't1'), [['who', 'note', 'cost', 'left'], {'': 'Flights', 'cell:who': 'Ann', 'cell:note': 'By the window'}, {cost: {number: 1, unit: '$'}, left: {number: 3, unit: ''}}]);
  assert.deepEqual([desk.words['t '], desk.words['t field:note']], ['Costs', 'Note']);
  desk.act(fields(NOTE, COST));
  undone(desk, () => desk.back(version, 't'));
  assert.deepEqual([...ruled(desk, 't1').slice(0, 2), desk.words['t field:who']], [['note', 'who', 'cost'], {'': 'Flights', 'cell:who': '', 'cell:note': 'By the window'}, 'Who']);
  // A column that holds something else since stays as it is, with what stands in it.
  desk.act(fields({id: 'who', holds: 'number'}, NOTE, COST));
  desk.act({do: 'value', ref: 't1', field: 'cell:who', value: {number: 2, unit: ''}});
  assert.deepEqual(desk.edits(version, 't'), {ok: true, edits: []});
});

void test('rule: a row kept since keeps its words and values when a whole version comes back: a column of its table stays for it, with all that stands in it; one that no kept row has anything in goes', () => {
  const desk = deskOf(...table('t'));
  const version = desk.version(), row: Edit = put('mine', {type: 'item', text: true, value: {fields: {left: {number: 4, unit: ''}}}}, {'': 'Tram', 'cell:who': '', 'cell:note': 'Line 28', 'cell:more': ''}, 't');
  desk.act(fields(WHO, NOTE, COST, {id: 'left', holds: 'number'}, {id: 'more', holds: 'words'}));
  desk.act(row, {do: 'text', ref: 't1', slot: 'cell:note', old: '', new: 'By the window'}, {do: 'text', ref: 't1', slot: 'cell:more', old: '', new: 'More'});
  desk.act({do: 'keep', ref: 'mine', keep: 'words'});
  undone(desk, () => desk.back(version));
  assert.deepEqual(ruled(desk, 'mine'), [['who', 'note', 'cost', 'left'], {'': 'Tram', 'cell:who': '', 'cell:note': 'Line 28'}, {left: {number: 4, unit: ''}}]);
  assert.deepEqual(ruled(desk, 't1').slice(1), [{'': 'Flights', 'cell:who': 'Ann', 'cell:note': 'By the window'}, {cost: {number: 1, unit: '$'}}]);
  assert.deepEqual(desk.edits(version), {ok: true, edits: []}, 'all is as it was but what is kept');
});

void test('rule: a column that holds something else since, and stays for a kept row, stays with all it holds: no row loses the cell it has now, and one that is gone comes back empty in it', () => {
  for (const parent of [null, 'box']) {
    const [head, ...rows] = table('t'), desk = deskOf(put('box', group('card'), {'': 'Box'}), ...head?.do === 'insert' ? [{...head, parent}] : [], ...rows);
    const version = desk.version(), who = (number: number) => ({who: {number, unit: ''}});
    desk.act(fields({id: 'who', holds: 'number'}, COST));
    desk.act({do: 'value', ref: 't1', field: 'cell:who', value: who(8).who}, {do: 'value', ref: 't1', field: 'cell:cost', value: {number: 9, unit: '$'}}, {do: 'remove', ref: 't2'}, put('mine', {type: 'item', text: true, value: {fields: who(3)}}, {'': 'Tram'}, 't'));
    desk.act({do: 'keep', ref: 'mine', keep: 'words'});
    undone(desk, () => desk.back(version));
    assert.deepEqual(['t1', 't2', 'mine'].map(ref => ruled(desk, ref).slice(1)), [[{'': 'Flights'}, {...who(8), cost: {number: 1, unit: '$'}}], [{'': 'Taxi'}, {cost: {number: 2, unit: '$'}}], [{'': 'Tram'}, who(3)]]);
  }
});

void test('rule: a kept group stays one where a version had one of its blocks in another: none ends in itself, and each has its words again', () => {
  const desk = deskOf(put('b', group('card'), {'': 'Box'}), say('a', 'One', 'b'), say('c', 'Two'));
  const version = desk.version();
  desk.act({do: 'move', ref: 'a', parent: null, before: 'b'});
  desk.act({do: 'keep', ref: 'a', keep: 'words', with: ['b']});
  desk.act({do: 'text', ref: 'a', old: 'One', new: 'First'}, {do: 'text', ref: 'c', old: 'Two', new: 'Second'});
  undone(desk, () => desk.back(version));
  assert.equal(desk.outline(), 'a b c');
  assert.deepEqual(['a ', 'b ', 'c '].map(key => desk.words[key]), ['One', 'Box', 'Two']);
});

void test('rule: a version whose blocks stand in each other is refused in words', () => {
  const desk = deskOf(say('c', 'Two'));
  const box = (ref: Ref, parent: Ref) => ({ref, type: 'group', value: {as: 'card'}, words: {'': 'Box'}, parent});
  const told = desk.edits([...desk.version(), box('a', 'b'), box('b', 'a')]);
  assert.match(told.ok ? '' : told.reason, /Nothing was changed/);
});

void test('rule: a joined line brought back alone is at the other line again after an undo, and so are its comments', () => {
  const desk = deskOf(say('a', 'One'), say('b', 'Two'));
  const version = desk.version();
  desk.act({do: 'join', ref: 'b', into: 'a'});
  undone(desk, () => desk.back(version, 'b'));
  desk.undo(desk.acts.at(-1)?.id ?? '');
  assert.deepEqual(desk.state().joined, [['b', 'a']]);
});

void test('rule: an undo that would join two lines into each other, straight or by a third, is refused in words and changes nothing', () => {
  for (const between of [false, true]) {
    const desk = deskOf(say('a', 'One'), say('b', 'Two'), say('c', ''));
    const version = desk.version();
    desk.act({do: 'join', ref: 'b', into: 'a'});
    desk.act({do: 'text', ref: 'a', old: 'OneTwo', new: ''});
    if (between) desk.act({do: 'join', ref: 'a', into: 'c'});
    const back = desk.back(version, 'b');
    desk.act({do: 'join', ref: between ? 'c' : 'a', into: 'b'});
    const before = desk.state(), told = desk.take(ann, [{do: 'undo', operation: back}]);
    assert.match(told.ok ? '' : told.say, /joined.*Nothing was changed/);
    assert.deepEqual(desk.state(), before);
  }
});

void test('rule: Removed has its order again after an undo, also around what did not come back', () => {
  const desk = deskOf(say('a', 'One'), say('b', 'Two'), say('c', 'Three'));
  const version = desk.version();
  desk.act(say('new', 'New'));
  for (const ref of ['b', 'new', 'a', 'c']) desk.act({do: 'remove', ref});
  const order = () => desk.state().removed.map(([ref]) => ref);
  undone(desk, () => desk.back(version));
  desk.undo(desk.acts.at(-1)?.id ?? '');
  assert.deepEqual(order(), ['c', 'a', 'new', 'b']);
  undone(desk, () => desk.back(version, 'b'));
  desk.undo(desk.acts.at(-1)?.id ?? '');
  assert.deepEqual(order(), ['c', 'a', 'new', 'b']);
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

/** What a block says and holds, without what is empty: a table's rows get an empty cell with each new column. */
const said = ({words, value}: Shown) => JSON.stringify([Object.entries(words).filter(([, text]) => text !== '').sort(), Object.entries((value['fields'] ?? value) as Record<string, unknown>).sort()]);
/** Each joined line leads to one that stands or is itself in Removed, so its comments have a place. */
function placed(desk: Desk, why: string): void {
  for (const {ref} of Object.values(desk.removed)) {
    const seen = new Set<Ref>();
    for (let at: Ref | undefined = ref; at !== undefined;) {
      const row: RemovedRow | undefined = desk.removed[at];
      assert.ok(!seen.has(at) && (row !== undefined || desk.order.includes(at)), why);
      seen.add(at);
      assert.ok(row?.how !== 'joined' || row.into, why);
      at = row?.how === 'joined' ? row.into : undefined;
    }
  }
}
type Held = Pick<Shown, 'type' | 'value' | 'words'>;
type Placed = Held & Pick<Shown, 'ref' | 'parent'>;
interface Column {id: string; holds: string}
const columnsIn = (table: Held | undefined) => (table?.type === 'items' ? table.value['fields'] : []) as unknown as Column[];
const cellsIn = (row: Held | undefined) => (row?.value['fields'] ?? {}) as Shown['value'];
/** Whether a row that is kept since, and that the version has not, has something in the column `id` of `table`. */
const isKeptIn = (now: readonly Shown[], had: ReadonlySet<Ref>, table: Ref, id: string) =>
  now.some(row => row.parent === table && row.keep !== null && !had.has(row.ref) && (Object.hasOwn(cellsIn(row), id) || (row.words[`cell:${id}`] ?? '') !== ''));
/**
 * What holds of any table and its rows once a whole version is back, `was` in it, `then` just before and `now`: each column is the version's, or
 * is as it was just before since a kept row has something in it. The version's have its names and cells, in its order; the others those of just before.
 */
function columnsHold(table: Ref, was: ReadonlyMap<Ref, Placed>, then: ReadonlyMap<Ref, Shown>, now: ReadonlyMap<Ref, Shown>, at: string): void {
  const [old, today, all] = [was, then, now].map(blocks => columnsIn(blocks.get(table))) as [Column[], Column[], Column[]], had = new Set(was.keys());
  const ids = all.map(({id}) => id), kindIn = (columns: readonly Column[], id: string) => columns.find(one => one.id === id)?.holds;
  assert.equal(new Set(ids).size, ids.length, `${at}: no column twice`);
  assert.deepEqual(ids.filter(id => kindIn(old, id) !== undefined), old.map(({id}) => id), `${at}: every column of the version, in its order`);
  const rows = [...was.values()].filter(({parent, type}) => parent === table && type === 'item');
  for (const {id, holds} of all) {
    const isOld = kindIn(old, id) === holds, why = `${at}: column ${id}`, its = isOld ? was : then;
    assert.ok(isOld || (kindIn(today, id) === holds && isKeptIn([...then.values()], had, table, id)), `${why} is the version's or stays for a kept row`);
    assert.equal(now.get(table)?.words[`field:${id}`], its.get(table)?.words[`field:${id}`], `${why}: its name`);
    for (const {ref} of rows) {
      const [is, from] = [now.get(ref), its.get(ref)];
      assert.deepEqual([cellsIn(is)[id], is?.words[`cell:${id}`] ?? ''], [cellsIn(from)[id], from?.words[`cell:${id}`] ?? ''], `${why}: ${ref}`);
    }
  }
}
/** A block without its columns, or its cells in them. */
const besideColumns = ({type, value, words}: Held) => type !== 'items' && type !== 'item' ? {type, value, words}
  : {type, value: {...value, fields: null}, words: Object.fromEntries(Object.entries(words).filter(([slot]) => !/^(?:cell|field):/.test(slot)))};

void test('rule: a whole version comes back around the columns that a kept row has something in: a new one and one that holds something else since stay, one that went is there again, and a new one that no kept row uses goes', () => {
  const DAY = {id: 'day', holds: 'words'} as const, SEAT = {id: 'seat', holds: 'words'} as const, SPARE = {id: 'spare', holds: 'words'} as const, PAID = {id: 'cost', holds: 'words'} as const;
  const row = (ref: Ref, words: Record<string, string>, cells: Record<string, {number: number; unit: string}> = {}): Edit => put(ref, {type: 'item', text: true, value: {fields: cells}}, words, 't');
  const desk = deskOf(
    put('t', {type: 'items', text: true, value: {show: 'table', fields: [{id: 'who', holds: 'words'}, {id: 'cost', holds: 'number'}, DAY]}}, {'': 'Costs', names: 'What', 'field:who': 'Who', 'field:cost': 'Cost', 'field:day': 'Day'}),
    row('taxi', {'': 'Taxi', 'cell:who': 'Ann', 'cell:day': 'Monday'}, {cost: {number: 2, unit: '$'}}),
    row('boat', {'': 'Boat', 'cell:who': 'Bob', 'cell:day': 'Friday'}, {cost: {number: 7, unit: '$'}}),
  );
  const version = desk.version();
  desk.act(fields(WHO));
  desk.act(fields(SEAT, PAID, WHO, SPARE));
  desk.act(...[['seat', '', 'Seat'], ['cost', '', 'Paid by'], ['spare', '', 'Spare']].map(([id = '', old = '', now = '']): Edit => ({do: 'text', ref: 't', slot: `field:${id}`, old, new: now})));
  desk.act({do: 'text', ref: 'taxi', slot: 'cell:who', old: 'Ann', new: 'Cat'}, {do: 'text', ref: 'taxi', slot: 'cell:cost', old: '', new: 'By card'}, {do: 'text', ref: 'taxi', slot: 'cell:spare', old: '', new: 'Nothing'}, {do: 'remove', ref: 'boat'});
  desk.act(row('tram', {'': 'Tram', 'cell:seat': '12A', 'cell:cost': 'In cash', 'cell:who': 'Dan', 'cell:spare': ''}), {do: 'keep', ref: 'tram', keep: 'words'});
  undone(desk, () => desk.back(version));
  assert.deepEqual(desk.holds(), [
    {ref: 't', type: 'items', parent: null, value: {show: 'table', fields: [SEAT, WHO, PAID, DAY]}, words: {'': 'Costs', names: 'What', 'field:seat': 'Seat', 'field:who': 'Who', 'field:cost': 'Paid by', 'field:day': 'Day'}},
    {ref: 'taxi', type: 'item', parent: 't', value: {fields: {}}, words: {'': 'Taxi', 'cell:seat': '', 'cell:who': 'Ann', 'cell:cost': 'By card', 'cell:day': 'Monday'}},
    {ref: 'tram', type: 'item', parent: 't', value: {fields: {}}, words: {'': 'Tram', 'cell:seat': '12A', 'cell:who': 'Dan', 'cell:cost': 'In cash', 'cell:day': ''}},
    {ref: 'boat', type: 'item', parent: 't', value: {fields: {}}, words: {'': 'Boat', 'cell:seat': '', 'cell:who': 'Bob', 'cell:cost': '', 'cell:day': 'Friday'}},
  ]);
});
void test('rule: from any surface with kept rows, groups, joins and columns that came and went, a version or one block of it comes back without a lost block, a lost kept word or a comment with no place, and undo and redo are exact', () => {
  let whole = 0, alone = 0, apart = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const random = randomOf(seed), desk = new Desk(), one = <T>(of: readonly T[]) => of[random(of.length)];
    desk.act(...anySurface(random, 10) as Edit[], ...table('t'), say('a', 'One'), say('b', 'Two'), put('box', group('card'), {'': 'Box'}), say('in', 'Inside', 'box'));
    const version = desk.drawn(), was = desk.holds();
    if (version === null) continue;
    for (let n = 0; n < 16; n++) {
      const [at, to, last, id] = [one(desk.shown()), one(desk.shown()), one(desk.acts), `n${String(n)}`];
      if (at === undefined || to === undefined || last === undefined) break;
      const beside = desk.shown().filter(({parent}) => parent === at.parent), rows = desk.shown().filter(({type}) => type === 'items'), its = one(rows), lines = desk.shown().filter(({type}) => type === 'text');
      const [slot, text] = one(Object.entries(at.words)) ?? ['', ''], columns = (its?.value['fields'] ?? []) as unknown as {id: string; holds: string}[];
      const row = its && put(id, {type: 'item', text: true, value: {fields: {}}}, {'': 'Row', ...Object.fromEntries(columns.flatMap(({id: name, holds}) => holds === 'words' ? [[`cell:${name}`, 'Said']] : []))}, its.ref);
      const some: Edit[][] = [
        [{do: 'remove', ref: at.ref}], [{do: 'move', ref: at.ref, parent: to.parent, before: to.ref}], [{do: 'move', ref: at.ref, parent: to.ref, before: null}],
        [say(id, 'New', to.parent, to.ref), ...random(2) === 0 ? [{do: 'keep', ref: id, keep: 'words'} as const] : []],
        [{do: 'join', ref: one(lines)?.ref ?? '', into: one(lines)?.ref ?? ''}],
        [{do: 'keep', ref: at.ref, keep: 'words', with: [one(beside)?.ref ?? '']}], [{do: 'keep', ref: at.ref, keep: random(3) === 0 ? null : 'words'}],
        text === '' ? [{do: 'text', ref: at.ref, slot, old: '', new: 'First words'}] : [{do: 'text', ref: at.ref, slot, old: text, new: 'Other words'}],
        its ? [{do: 'value', ref: its.ref, field: 'fields', value: [...columns, {id, holds: random(3) === 0 ? 'number' : 'words'}]}] : [],
        its ? [{do: 'value', ref: its.ref, field: 'fields', value: columns.filter(column => column !== one(columns))}] : [],
        its ? [{do: 'value', ref: its.ref, field: 'fields', value: columns.map(column => random(2) === 0 ? column : {...column, holds: 'words'})}] : [],
        row ? [row, ...random(2) === 0 ? [{do: 'keep', ref: id, keep: 'words'} as const] : []] : [],
        [{do: 'undo', operation: last.id}],
      ];
      const edits = one(some) ?? [];
      // What the document refuses is simply not done.
      if (edits.length > 0 && !(edits[0]?.do === 'undo' && last.id === 'op1')) desk.take(ann, edits);
    }
    const ref = one(version)?.ref ?? '';
    for (const only of [ref, 't', undefined]) {
      const why = `seed ${String(seed)}, ${only ?? 'whole'}`, before = desk.shown(), told = desk.edits(version, only), had = new Set(version.map(block => block.ref));
      if (only === undefined) assert.ok(told.ok, why);
      if (!told.ok) {
        // The one reason there is: a row or a step alone, without what it is a part of.
        const parent: Ref | null = version.find(block => block.ref === only)?.parent ?? null;
        assert.ok(parent !== null && !desk.order.includes(parent) && told.reason.includes('is a part of'), `${why}: ${told.reason}`);
        apart++;
        continue;
      }
      if (only !== undefined && told.edits.length === 0) continue;
      if (only !== undefined) assert.ok(desk.take(ann, told.edits).ok, why);
      // Columns whose blocks all stand elsewhere close again at once: nothing came back.
      if (only !== undefined && desk.acts.at(-1)?.changed.length === 0) continue;
      if (only !== undefined) desk.undo(desk.acts.at(-1)?.id ?? '');
      if (told.edits.length > 0) {
        undone(desk, () => desk.back(version, only));
        if (only === undefined) whole++; else alone++;
      }
      placed(desk, why);
      const after = new Map(desk.shown().map(block => [block.ref, block]));
      for (const block of before) {
        if (only === undefined ? block.keep === null || had.has(block.ref) : block.ref === only) continue;
        const now = after.get(block.ref);
        assert.ok(now, `${why}: ${block.ref} is there`);
        assert.equal(said(now), said(block), `${why}: ${block.ref}`);
      }
      if (only === undefined) for (const block of was) {
        const now = after.get(block.ref), at = `${why}: ${block.ref}`, {value} = block;
        // Columns that a kept group left with one column close, as after every act.
        if (now === undefined && block.type === 'group' && (value['as'] === 'columns' || value['as'] === 'stack') && desk.removed[block.ref]?.how === 'closed' && before.some(({keep}) => keep?.group !== undefined)) continue;
        assert.ok(now, `${at} is there`);
        assert.deepEqual(besideColumns(now), besideColumns(block), at);
        if (block.type === 'items') columnsHold(block.ref, new Map(was.map(one => [one.ref, one])), new Map(before.map(one => [one.ref, one])), after, at);
      }
      if (only !== undefined && random(2) === 0) desk.undo(desk.acts.at(-1)?.id ?? '');
    }
  }
  assert.ok(whole > 100 && alone > 60, `${String(whole)} whole, ${String(alone)} alone`);
  assert.ok(apart <= 5, `${String(apart)} refused`);
});

void test('acceptance-version-back: a version where a titled column holds nothing comes back with that column, though what it holds now goes', () => {
  for (const others of [['Evening', 'Night'], ['Evening'], ['']]) {
    const desk = deskOf(put('k', columns, {}), put('k0', group('stack'), {'': 'Morning'}, 'k'), say('p', 'Water', 'k0'), ...others.flatMap((title, n) => [put(`k${String(n + 1)}`, group('stack'), {'': title}, 'k'), say(`r${String(n)}`, 'Lamp', `k${String(n + 1)}`)]));
    desk.by(exo, {do: 'remove', ref: 'p'});
    const version = desk.version(), was = desk.holds();
    desk.act(say('fish', 'Feed the fish', 'k0'));
    desk.back(version);
    assert.deepEqual(desk.holds(), was);
  }
});
