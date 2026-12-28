// A live surface read by section, at the module's own interface: the blocks as a read gives them in, a section, the index
// or matches out. Each surface is drawn as an outline, two spaces a level: `ref kind: its words`, and `!` for a kept block.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {apply, readSurface, type Block, type Shown} from '../legacy/surface/src/live-document.ts';
import {contextOf, search, sectionOf} from '../legacy/surface/src/live-sections.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const heading = (level: number) => ({type: 'text', value: {as: 'heading', level}});
const KINDS: Record<string, Pick<Block, 'type' | 'value'>> = {
  line: {type: 'text', value: {as: 'plain'}}, h1: heading(1), h2: heading(2), h3: heading(3),
  card: {type: 'group', value: {as: 'card'}}, example: {type: 'group', value: {as: 'card', example: true}},
  toggle: {type: 'group', value: {as: 'toggle', open: false, summarized: true}},
  columns: {type: 'group', value: {as: 'columns'}}, stack: {type: 'group', value: {as: 'stack'}},
};
function surface(outline: string): Shown[] {
  const above: string[] = [];
  return outline.split('\n').filter(row => row.trim() !== '').map(line => {
    const depth = line.search(/\S/) / 2, [, ref = '', kind = '', kept, words = ''] = /^\s*(\S+) (\w+)(!?)(?:: (.*))?$/.exec(line) ?? [], body = KINDS[kind];
    assert.ok(body, line);
    above.length = depth;
    const parent = above.at(-1) ?? null;
    above.push(ref);
    return {ref, ...structuredClone(body), parent, slots: [''], words: {'': words}, keep: kept === '!' ? {what: 'words', by: ann} : null,
      priority: null, author: ann, changedBy: ann, at: 1, changedBefore: null, moves: [], typed: 1, other: 1};
  });
}
const refs = (blocks: readonly Pick<Shown, 'ref'>[] | undefined) => blocks?.map(({ref}) => ref).join(' ');
/** The section a block is in, `ref | its blocks`. */
const around = (blocks: Shown[], ref: string) => { const {section} = contextOf(blocks, ref); return section && `${String(section.ref)} | ${String(refs(section.blocks))}`; };

const TRIP = surface(`
intro line: Lisbon in May
budget h1: Budget
total line!: 2,000 in all
flights h2: Flights
fare line: about 400
food h2: Food
meals line: ginjinha
days h1: Itinerary
first line: Belem by tram`);

void test('rule: a block brings its innermost section whole, its Keep rules, and an index of every section with no other section\'s words', () => {
  const {section, index} = contextOf(TRIP, 'total');
  assert.deepEqual([section?.ref, section?.path, refs(section?.blocks), section?.keep],
    ['budget', ['Budget'], 'budget total flights fare food meals', [{ref: 'total', keep: 'words', by: 'person'}]]);
  assert.deepEqual(index, [
    {ref: null, path: [], level: 0}, {ref: 'budget', path: ['Budget'], level: 1}, {ref: 'flights', path: ['Budget', 'Flights'], level: 2},
    {ref: 'food', path: ['Budget', 'Food'], level: 2}, {ref: 'days', path: ['Itinerary'], level: 1},
  ]);
  assert.doesNotMatch(JSON.stringify(contextOf(TRIP, 'total')), /Belem/);
  assert.equal(around(TRIP, 'fare'), 'flights | flights fare');
  assert.deepEqual(contextOf(TRIP, 'food').section?.path, ['Budget', 'Food']);
  assert.deepEqual([contextOf(TRIP).section, contextOf(TRIP, 'gone'), sectionOf(TRIP, 'gone')], [null, {section: null, index}, null]);
});

void test('rule: the opening content, a surface without headings and an empty one', () => {
  assert.deepEqual([around(TRIP, 'intro'), sectionOf(TRIP, null)?.path], ['null | intro', []]);
  const flat = surface('a line: one\nb line: two');
  assert.deepEqual([around(flat, 'b'), contextOf(flat).index], ['null | a b', [{ref: null, path: [], level: 0}]]);
  const headed = surface('h h1: First\na line');
  assert.deepEqual([refs(sectionOf(headed, null)?.blocks), contextOf(headed).index.map(({ref}) => ref)], ['', ['h']]);
  assert.deepEqual([contextOf([], 'a'), sectionOf([], null)], [{section: null, index: []}, {ref: null, path: [], blocks: [], keep: []}]);
});

void test('rule: headings of the same words are told apart by ref, and one in a card or a column has a section of its own there', () => {
  const page = surface(`
north h1: Notes
box card!
  before line
  inner h2: Notes
  after line
side columns
  left stack
    deep h3: Prices
    price line
  right stack
    other line
south h1: Notes
last line`);
  assert.deepEqual(contextOf(page).index, [
    {ref: 'north', path: ['Notes'], level: 1}, {ref: 'inner', path: ['Notes', 'Notes'], level: 2},
    {ref: 'deep', path: ['Notes', 'Prices'], level: 3}, {ref: 'south', path: ['Notes'], level: 1},
  ]);
  assert.deepEqual(['after', 'before', 'price', 'other', 'last'].map(ref => contextOf(page, ref).section?.ref), ['inner', 'north', 'deep', 'north', 'south']);
  assert.equal(around(page, 'after'), 'inner | inner after');
  assert.deepEqual(sectionOf(page, 'inner')?.keep, [{ref: 'box', keep: 'words', by: 'person'}], 'what is kept around it');
});

void test('rule: a heading in an example is no section, and what stands there belongs to the section outside it', () => {
  const page = surface(`
real h1: Real
how example
  fake h1: Fake
  row card
    below h2: Below
    sample line: 12
after line`);
  assert.deepEqual(contextOf(page).index.map(({ref}) => ref), ['real']);
  for (const ref of ['fake', 'below', 'sample', 'after']) assert.equal(around(page, ref), 'real | real how fake row below sample after');
  assert.deepEqual(search(page, '12'), [{ref: 'sample', slot: '', section: 'real', path: ['Real'], excerpt: '12'}]);
});

void test('rule: a section read by its heading holds exactly the blocks that move with the heading', () => {
  const page = surface(`
a h2: A
b line
c h3: C
box card
  d h1: D
  e line
  f h2: F
  g line
h h2: H
i h1: I
j card
  k line
l h3: L`);
  const read = readSurface({head: {format: 1, revision: 1, other: 1, ordered: 1}, order: page.map(({ref}) => ref), blocks: page});
  assert.ok(read.ok);
  const headings = contextOf(page).index.flatMap(({ref}) => ref ?? []);
  assert.deepEqual(headings, ['a', 'c', 'd', 'f', 'h', 'i', 'l']);
  for (const ref of headings) {
    const moved = apply(read.surface, {id: 'm', author: ann, time: '2026-12-26T18:00:00.000Z', seen: 1, edits: [{do: 'move', ref, parent: null, before: null}]},
      {before: null, used: () => false, removed: () => null, cut: null, act: null, later: []}, () => '');
    assert.ok(moved.ok);
    const order = moved.save?.order ?? page.map(one => one.ref);
    assert.equal(refs(sectionOf(page, ref)?.blocks), order.slice(order.indexOf(ref)).join(' '), ref);
  }
});

void test('rule: search finds words in every text and in what a value shows, once a text, with the ref and the section', () => {
  const page = surface(`
costs h1: Costs in May
note line: nothing here
more toggle: Folded`);
  const [first, second, third] = page;
  assert.ok(first && second && third);
  const rows: Shown[] = [
    {...second, ref: 'tip', value: {as: 'callout', titled: true}, slots: ['', 'title'], words: {'': 'Bring cash', title: 'MAY rain'}},
    {...second, ref: 'table', type: 'items', value: {show: 'table', fields: []}, slots: ['', 'names'], words: {'': '', names: 'What'}},
    {...second, ref: 'row', parent: 'table', type: 'item', slots: ['', 'cell:who'], words: {'': 'Ferry', 'cell:who': 'Maya'},
      value: {fields: {when: {time: '14 May'}, cost: {number: 80, unit: '$'}, sum: {number: 1200, unit: 'kg', as: '1,200 kg'}, state: {state: 'blocked'}}}},
    {...second, ref: 'start', type: 'input', value: {holds: 'time', value: '09:30'}, words: {'': 'Start'}},
    {...second, ref: 'seats', type: 'input', value: {holds: 'number', value: 2, unit: 'kg'}, words: {'': 'Bags'}},
  ];
  const all = [first, second, ...rows, {...third, slots: ['', 'summary'], words: {'': '', summary: 'open until may'}}];
  const found = (words: string) => search(all, words).map(({ref, slot, excerpt}) => `${ref} ${slot ?? '-'}: ${excerpt}`);
  assert.deepEqual(found('may'), ['costs : Costs in May', 'tip title: MAY rain', 'row cell:who: Maya', 'row -: 14 May', 'more summary: open until may']);
  assert.deepEqual([found('$80'), found('1,200 KG'), found('blocked'), found('09:30'), found('2 kg')], [['row -: $80'], ['row -: 1,200 kg'], ['row -: blocked'], ['start -: 09:30'], ['seats -: 2 kg']]);
  assert.deepEqual(search(all, 'Maya'), [{ref: 'row', slot: 'cell:who', section: 'costs', path: ['Costs in May'], excerpt: 'Maya'}]);
  assert.deepEqual([found('titled'), found('.*'), found('nowhere')], [[], [], []], 'names of settings are not on the surface');
});

void test('rule: an excerpt is about 160 letters around the first place, says where it was cut, and splits no letter', () => {
  const long = `${'\u{1F600}'.repeat(200)}needle ${'z'.repeat(300)} needle`, [line] = surface(`a line: ${long}`);
  assert.ok(line);
  const [match, ...more] = search([line], 'NEEDLE');
  assert.equal(more.length, 0);
  assert.match(match?.excerpt ?? '', /^….*needle z+…$/u);
  assert.ok(match && !/\p{Cs}/u.test(match.excerpt) && match.excerpt.length > 150 && match.excerpt.length < 170, String(match?.excerpt.length));
  assert.equal(search(surface('a line: İstanbul and Ağrı by bus'), 'BY')[0]?.excerpt, 'İstanbul and Ağrı by bus');
});
