// shared-page#acceptance-person-wins in the live document, at its own interface: a person and Exo change the same time or
// amount, and the person's stands whichever comes first, with Exo's as a suggestion. Operations in; blocks and suggestions out.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {BlockBody, Ref} from '../../roam-plugin-exosurface/editor/blocks.ts';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {apply, overruledAfter, readSurface, suggestionsAfter, type Block, type Edit, type OperationRow, type Suggestion} from '../legacy/surface/src/live-document.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const bob: Author = {kind: 'person', person: 'p2', name: 'Bob'};
const exo: Author = {kind: 'exo', session: 's1'};
const insert = (ref: Ref, body: BlockBody, parent: Ref | null = null, words: Record<string, string> = {'': ''}): Edit => ({do: 'insert', block: {ref, ...body}, words, parent, before: null});
const value = (ref: Ref, field: string, to: Extract<Edit, {do: 'value'}>['value'], seen?: number): Edit => ({do: 'value', ref, field, ...to === undefined ? {} : {value: to}, ...seen === undefined ? {} : {seen}});
const keep = (ref: Ref, to: 'words' | 'value' | null): Edit => ({do: 'keep', ref, keep: to});
const tag = (ref: Ref, priority: Extract<Edit, {do: 'priority'}>['priority']): Edit => ({do: 'priority', ref, priority});

/** A host that keeps rows as JSON, and beside them the suggestions that stand. */
class Desk {
  revision = 0;
  rows: {head: unknown; order: Ref[]; blocks: Record<Ref, Block>} = {head: undefined, order: [], blocks: {}};
  acts: OperationRow[] = [];
  standing: readonly Suggestion[] = [];
  try(author: Author, edits: Edit[], seen = this.revision) {
    const read = readSurface({...this.rows, blocks: Object.values(this.rows.blocks)}), [first] = edits;
    assert.ok(read.ok);
    const act = first?.do === 'undo' ? this.acts.find(({id}) => id === first.operation) ?? null : null;
    const since = act?.revision ?? Math.min(seen, ...edits.map(edit => edit.do === 'value' ? edit.seen ?? seen : seen));
    const outcome = apply(read.surface, {id: `op${String(this.revision + 1)}`, author, time: '2026-12-28T09:00:00.000Z', seen, edits, ...author.kind === 'exo' ? {round: 1} : {}},
      {before: null, used: () => false, removed: () => null, cut: null, act, later: this.acts.filter(({revision}) => revision > since)}, () => '');
    this.standing = suggestionsAfter(this.standing, outcome);
    if (!outcome.ok || outcome.save === null) return outcome;
    const {save} = outcome;
    this.revision = save.head.revision;
    this.rows.head = save.head;
    this.rows.order = save.order ?? this.rows.order;
    for (const {ref} of save.removed) Reflect.deleteProperty(this.rows.blocks, ref);
    for (const row of save.blocks) this.rows.blocks[row.ref] = JSON.parse(JSON.stringify(row)) as Block;
    this.acts.push(JSON.parse(JSON.stringify(save.operation)) as OperationRow);
    return outcome;
  }
  /** Taken; answers its revision. */
  act(author: Author, edits: Edit[], seen?: number): number {
    const outcome = this.try(author, edits, seen);
    assert.ok(outcome.ok, outcome.ok ? '' : outcome.say);
    return outcome.revision;
  }
  /** Refused, with nothing on the surface changed; answers what the author is told. */
  refused(code: string, author: Author, edits: Edit[], seen?: number): string {
    const before = structuredClone(this.rows), outcome = this.try(author, edits, seen);
    assert.ok(!outcome.ok);
    assert.deepEqual([outcome.code, this.rows], [code, before]);
    return outcome.say;
  }
  /** What stands in a block, and every suggestion there is, by block and field. */
  at(ref: Ref) { return this.rows.blocks[ref]?.value; }
  tag(ref: Ref) { return this.rows.blocks[ref]?.priority; }
  suggested() { return Object.fromEntries(this.standing.map(({ref, field, value: said}) => [`${ref} ${field}`, said])); }
}
const day = () => {
  const desk = new Desk();
  desk.act(ann, [
    insert('museum', {type: 'input', text: true, value: {holds: 'time', value: '09:00'}}), insert('trains', {type: 'input', text: true, value: {holds: 'number', value: 200, unit: '$', as: '$200.00'}}),
    insert('bags', {type: 'input', text: true, value: {holds: 'check', value: false}}), insert('line', {type: 'text', text: true, value: {as: 'plain'}}),
    insert('plan', {type: 'items', text: true, value: {show: 'timeline', fields: [{id: 'at', holds: 'time'}, {id: 'cost', holds: 'number'}, {id: 'is', holds: 'state'}]}}, null, {'': '', names: '', 'field:at': '', 'field:cost': '', 'field:is': ''}),
    insert('step', {type: 'item', text: true, value: {fields: {at: {time: '9:00'}, cost: {number: 5, unit: '$'}, is: {state: 'next'}}}}, 'plan'),
  ]);
  return desk;
};

/** Ann and Exo both start from what stood there; whichever comes first, the same must stand after. */
const race = (first: 'person' | 'exo', hers: Edit[], its: Edit[], before: Edit[] = []) => {
  const desk = day();
  if (before.length > 0) desk.act(bob, before);
  const seen = desk.revision;
  if (first === 'person') { desk.act(ann, hers, seen); desk.try(exo, its, seen); } else { desk.act(exo, its, seen); desk.act(ann, hers, seen); }
  return desk;
};

for (const first of ['person', 'exo'] as const) {
  void test(`acceptance-person-wins: a person and Exo change the same time or amount, ${first} first; the person's stands and Exo's is a suggestion`, () => {
    const time = race(first, [value('museum', 'value', '10:15')], [value('museum', 'value', '09:30')]);
    assert.deepEqual([time.at('museum'), time.suggested()], [{holds: 'time', value: '10:15'}, {'museum value': {time: '09:30'}}]);
    const amount = race(first, [value('trains', 'value', 240)], [value('trains', 'value', 180), value('trains', 'unit', '€')]);
    assert.deepEqual([amount.at('trains')?.['value'], amount.suggested()], [240, {'trains value': {number: 180, unit: '€'}}]);
    const cells = race(first, [value('step', 'cell:at', {time: '10:15'}), value('step', 'cell:cost', {number: 8, unit: '$'})], [value('step', 'cell:at', {time: '09:30'}), value('step', 'cell:cost', {number: 7, unit: '$'})]);
    assert.deepEqual([cells.at('step')?.['fields'], cells.suggested()],
      [{at: {time: '10:15'}, cost: {number: 8, unit: '$'}, is: {state: 'next'}}, {'step cell:at': {time: '09:30'}, 'step cell:cost': {number: 7, unit: '$'}}]);
  });
  void test(`acceptance-person-wins: a person and Exo set or take away the priority of the same line, ${first} first; the person's stands and Exo's is a suggestion, beside that of its time too`, () => {
    for (const [was, hers, its] of [[null, 'high', 'low'], ['medium', 'high', null], ['medium', null, 'high']] as const) {
      const desk = race(first, [tag('line', hers)], [tag('line', its)], [tag('line', was)]);
      assert.deepEqual([desk.tag('line'), desk.suggested()], [hers, {'line priority': {priority: its}}]);
    }
    const both = race(first, [tag('museum', 'high'), value('museum', 'value', '10:15')], [tag('museum', 'low'), value('museum', 'value', '09:30')]);
    assert.deepEqual([both.tag('museum'), both.at('museum')?.['value'], both.suggested()], ['high', '10:15', {'museum priority': {priority: 'low'}, 'museum value': {time: '09:30'}}]);
    for (const [was, hers, its] of [[null, 'high', 'high'], ['high', null, null], ['medium', 'high', 'medium']] as const)
      assert.deepEqual(race(first, [tag('line', hers)], [tag('line', its)], [tag('line', was)]).suggested(), {}, JSON.stringify([was, hers, its]));
  });
  void test(`rule: no suggestion where both values are the same, as saved, or where Exo's is empty, no time and no amount; ${first} first`, () => {
    for (const [hers, its] of [
      [value('museum', 'value', '09:30'), value('museum', 'value', '09:30')], [value('trains', 'value', 180), value('trains', 'value', 180)],
      [value('step', 'cell:at', {time: '9:30'}), value('step', 'cell:at', {time: '09:30'})], [value('step', 'cell:cost', {number: 7, unit: '$'}), value('step', 'cell:cost', {number: 7, unit: '$', as: '$7.00'})],
      [value('museum', 'value', '10:15'), value('museum', 'value', '')], [value('step', 'cell:at', {time: '10:15'}), value('step', 'cell:at', undefined)],
      [value('step', 'cell:is', {state: 'done'}), value('step', 'cell:is', {state: 'now'})],
    ] as const) assert.deepEqual(race(first, [hers], [its]).suggested(), {}, JSON.stringify([hers, its]));
  });
}

void test('rule: Exo is told that its value stands as a suggestion; what else it asked for is refused with it, and what no such value can be is refused as that', () => {
  const desk = day(), seen = desk.revision;
  desk.act(ann, [value('museum', 'value', '10:15'), value('bags', 'value', true)]);
  const said = desk.refused('changed', exo, [value('museum', 'value', '09:30')], seen);
  assert.match(said, /^The block museum was changed by someone else since, and theirs stands\. Your 09:30 stands beside it as a suggestion .*do not set it again unless a person asks for it\. Nothing was changed\.$/);
  assert.match(desk.refused('changed', exo, [value('museum', 'value', '09:45'), value('trains', 'value', 1)], seen), /send your other changes again without it/);
  assert.deepEqual(desk.suggested(), {'museum value': {time: '09:45'}}, 'the newest alone');
  desk.refused('invalid', exo, [value('museum', 'value', '25:00')], seen);
  desk.refused('gone', exo, [value('museum', 'value', '09:50'), value('nowhere', 'value', 1)], seen);
  assert.doesNotMatch(desk.refused('changed', exo, [value('bags', 'value', false)], seen), /suggestion/);
  assert.deepEqual(desk.suggested(), {'museum value': {time: '09:45'}});
});

void test("rule: only a change of that very value by a person makes Exo's a suggestion, and between two people the later change stands", () => {
  const desk = day(), seen = desk.revision;
  desk.act(ann, [value('step', 'cell:at', {time: '10:15'})]);
  assert.doesNotMatch(desk.refused('changed', exo, [value('step', 'cell:cost', {number: 7, unit: '$'})], seen), /suggestion/);
  desk.act(bob, [value('step', 'cell:at', {time: '11:00'})], seen);
  assert.deepEqual([desk.at('step')?.['fields'], desk.suggested()], [{at: {time: '11:00'}, cost: {number: 5, unit: '$'}, is: {state: 'next'}}, {}]);
  desk.act(exo, [value('museum', 'value', '09:30')], seen);
  desk.act(ann, [value('museum', 'value', '10:15')]);
  assert.deepEqual(desk.suggested(), {}, "she had seen Exo's");
});

void test("rule: a kept value is refused as ever, without a suggestion, and keeping a value ends the one beside it", () => {
  const desk = day(), seen = desk.revision;
  desk.act(ann, [value('museum', 'value', '10:15')]);
  desk.refused('changed', exo, [value('museum', 'value', '09:30')], seen);
  desk.act(ann, [keep('museum', 'words')]);
  assert.deepEqual(desk.suggested(), {'museum value': {time: '09:30'}}, 'its words alone are kept');
  desk.act(ann, [keep('museum', 'value')]);
  assert.deepEqual(desk.suggested(), {});
  desk.refused('kept', exo, [value('museum', 'value', '09:30')], seen);
  assert.deepEqual(desk.suggested(), {});
});

void test("rule: Exo is told that its priority stands as a suggestion; where the person changed something else of the line, or keeps its value, it is refused without one", () => {
  const desk = day(), seen = desk.act(bob, [tag('line', 'medium')]);
  desk.act(ann, [tag('line', 'high'), value('bags', 'value', true)]);
  assert.match(desk.refused('changed', exo, [tag('line', 'low')], seen), /^The block line was changed by someone else since, and theirs stands\. Your low priority stands beside it as a suggestion .*do not set it again unless a person asks for it\. Nothing was changed\.$/);
  assert.match(desk.refused('changed', exo, [tag('line', null)], seen), /Your "no priority" stands beside it/);
  assert.doesNotMatch(desk.refused('changed', exo, [tag('bags', 'low')], seen), /suggestion/);
  assert.deepEqual(desk.suggested(), {'line priority': {priority: null}}, 'the newest alone');
  desk.act(ann, [keep('line', 'words')]);
  assert.deepEqual(desk.suggested(), {'line priority': {priority: null}}, 'its words alone are kept');
  desk.act(ann, [keep('line', 'value')]);
  assert.deepEqual(desk.suggested(), {});
  desk.refused('kept', exo, [tag('line', 'low')], seen);
  assert.deepEqual(desk.suggested(), {});
});

void test("rule: where Exo asked for several values at once and the person has set one of them the same, the other is a suggestion all the same, in either order, and Exo is told of both", () => {
  for (const [other, same, hers, its, exos] of [
    ['line', 'bags', [tag('line', 'high'), tag('bags', 'high')], [tag('line', 'low'), tag('bags', 'high')], {'line priority': {priority: 'low'}}],
    ['museum', 'trains', [value('museum', 'value', '10:15'), value('trains', 'value', 180)], [value('museum', 'value', '09:30'), value('trains', 'value', 180)], {'museum value': {time: '09:30'}}],
  ] as const) for (const edits of [[...its], [...its].reverse()]) {
    const desk = day(), seen = desk.revision;
    desk.act(ann, [...hers]);
    const said = desk.refused('changed', exo, edits, seen);
    assert.deepEqual(desk.suggested(), exos);
    assert.match(said, new RegExp(`The block ${other} was changed by someone else since, and theirs stands\\. Your .* stands beside it`));
    assert.match(said, new RegExp(`The block ${same} was changed by someone else since\\.`));
  }
});

void test("rule: a person who turns the line and sets its priority in one act has Exo's beside theirs, for a line keeps its priority when it turns; a value goes with the kind", () => {
  const desk = day(), seen = desk.revision;
  desk.act(exo, [tag('museum', 'low'), value('museum', 'value', '09:30')]);
  desk.act(ann, [tag('museum', 'high'), value('museum', 'value', '10:15'), {do: 'turn', ref: 'museum', block: {type: 'text', text: true, value: {as: 'plain'}}}], seen);
  assert.deepEqual([desk.tag('museum'), desk.suggested()], ['high', {'museum priority': {priority: 'low'}}]);
});

void test("rule: a priority's suggestion ends when anyone sets or takes away the priority again, by undo too, or the line goes; not when the line turns, moves or gets another time", () => {
  const ends: [string, Edit][] = [['taken', tag('museum', 'low')], ['set again', tag('museum', 'medium')], ['undone', {do: 'undo', operation: 'op2'}], ['removed', {do: 'remove', ref: 'museum'}]];
  for (const [how, end] of ends) {
    const desk = race('person', [tag('museum', 'high')], [tag('museum', 'low')]);
    desk.act(bob, [value('museum', 'value', '12:00'), {do: 'move', ref: 'museum', parent: null, before: null}]);
    if (how !== 'undone') desk.act(bob, [{do: 'turn', ref: 'museum', block: {type: 'text', text: true, value: {as: 'plain'}}}]);
    assert.deepEqual(desk.suggested(), {'museum priority': {priority: 'low'}});
    desk.act(ann, [end]);
    assert.deepEqual(desk.suggested(), {}, how);
  }
});

void test('rule: a suggestion ends when anyone changes that value again, by undo too, or the block turns or goes; not by a change of anything else', () => {
  const ends: [string, (desk: Desk) => unknown][] = [
    ['taken', desk => desk.act(bob, [value('museum', 'value', '09:30')])], ['changed again', desk => desk.act(ann, [value('museum', 'value', '12:00')])],
    ['Exo, who saw hers', desk => desk.act(exo, [value('museum', 'value', '09:30')])], ['undone', desk => desk.act(ann, [{do: 'undo', operation: 'op2'}])],
    ['turned', desk => desk.act(ann, [{do: 'turn', ref: 'museum', block: {type: 'text', text: true, value: {as: 'plain'}}}])], ['removed', desk => desk.act(ann, [{do: 'remove', ref: 'museum'}])],
  ];
  for (const [how, end] of ends) {
    const desk = race('person', [value('museum', 'value', '10:15')], [value('museum', 'value', '09:30')]);
    desk.act(bob, [value('trains', 'value', 1), {do: 'priority', ref: 'museum', priority: 'high'}, {do: 'move', ref: 'museum', parent: null, before: null}]);
    assert.deepEqual(desk.suggested(), {'museum value': {time: '09:30'}});
    end(desk);
    assert.deepEqual(desk.suggested(), {}, how);
  }
});

void test('rule: a person who began to write before Exo changed that value is judged by then for it alone; all else in the act by what they saw at its end', () => {
  const desk = day(), began = desk.revision;
  desk.act(exo, [value('museum', 'value', '09:30'), value('trains', 'value', 180), {do: 'move', ref: 'line', parent: null, before: 'museum'}]);
  // Judged by `began` the move would be refused, and the amount would get a suggestion.
  desk.act(ann, [value('museum', 'value', '10:15', began), value('trains', 'value', 240), {do: 'move', ref: 'line', parent: null, before: null}]);
  assert.deepEqual([desk.at('museum')?.['value'], desk.at('trains')?.['value'], desk.rows.order.at(-1), desk.suggested()], ['10:15', 240, 'line', {'museum value': {time: '09:30'}}]);
  assert.equal(desk.acts.at(-1)?.seen, desk.revision - 1);
});

void test('rule: a ruling that comes after a newer one adds nothing to a value that was changed since, and takes nothing newer away', () => {
  const desk = day();
  const from = desk.revision;
  desk.act(ann, [value('museum', 'value', '10:15')]);
  const refused = desk.try(exo, [value('museum', 'value', '09:30')], from);
  assert.equal(refused.suggests?.length, 1);
  const newer = desk.try(bob, [value('museum', 'value', '11:00')]);
  const other = desk.try(ann, [value('trains', 'value', 210)]);
  assert.deepEqual(suggestionsAfter([], refused, [newer]), []);
  assert.deepEqual(suggestionsAfter([], refused, [other]), refused.suggests, 'another value was changed');

  // Exo's was in, and Ann's took its place; then Exo set it again, having seen hers.
  const seen = desk.revision;
  desk.act(exo, [value('museum', 'value', '09:40')]);
  const lost = desk.try(ann, [value('museum', 'value', '10:20', seen)], desk.revision);
  assert.equal(lost.suggests?.length, 1);
  const again = desk.try(exo, [value('museum', 'value', '12:00')]);
  assert.deepEqual([suggestionsAfter([], lost, [again]), overruledAfter([], lost, [again])], [[], []]);
  const latest = desk.try(ann, [value('museum', 'value', '12:30', desk.revision - 1)], desk.revision);
  assert.equal(latest.suggests?.length, 1);
  const standing = latest.suggests ?? [];
  assert.deepEqual([suggestionsAfter(standing, lost, [again, latest]), overruledAfter(standing, lost, [again, latest])], [standing, standing]);
  assert.deepEqual([suggestionsAfter(standing, again, [latest]), overruledAfter(standing, again, [latest])], [standing, standing]);
});
