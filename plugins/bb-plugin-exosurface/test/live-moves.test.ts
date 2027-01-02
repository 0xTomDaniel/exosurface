// Moving and undo in the live surface document, at its own interface: operations by ref in; accepted, or refused with a
// reason; where every block then stands out. Each surface below is drawn as an outline, two spaces for each level: `ref`
// or `ref kind`.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {apply, authorId, finish, readSurface, typed, type Block, type Edit, type OperationRow, type RemovedRow} from '../legacy/surface/src/live-document.ts';
import {checkPageMessages} from '../src/page-schema.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const bob: Author = {kind: 'person', person: 'p2', name: 'Bob'};
const exo: Author = {kind: 'exo', session: 's1'};
const KINDS: Record<string, Pick<Block, 'type' | 'value'>> = {
  line: {type: 'text', value: {as: 'plain'}},
  h1: {type: 'text', value: {as: 'heading', level: 1}},
  h2: {type: 'text', value: {as: 'heading', level: 2}},
  bullet: {type: 'text', value: {as: 'bullet'}},
  columns: {type: 'group', value: {as: 'columns'}},
  stack: {type: 'group', value: {as: 'stack'}},
  example: {type: 'group', value: {as: 'stack', example: true}},
  items: {type: 'items', value: {show: 'timeline', fields: []}},
  item: {type: 'item', value: {fields: {}}},
};
const block = (ref: string, kind = 'line') => {
  const body = KINDS[kind];
  assert.ok(body, kind);
  return {ref, ...structuredClone(body), slots: kind === 'columns' ? [] : ['']};
};
const saved = <T>(row: T): T => JSON.parse(JSON.stringify(row)) as T;

/** A surface as a host keeps it: rows as saved JSON, and the words. */
class Page {
  at: {order: string[]; blocks: Record<string, Block>; removed: Record<string, RemovedRow>} = {order: [], blocks: {}, removed: {}};
  revision = 1;
  /** The revision the order last changed in. */
  ordered = 0;
  readonly acts: OperationRow[] = [];
  /** The words in each block's main text; for a column, its title. */
  readonly words = new Map<string, string>();
  /** The blocks whose words the last act asked for. */
  asked: string[] = [];
  constructor(outline: string) {
    const above: string[] = [];
    for (const line of outline.split('\n').filter(row => row.trim() !== '')) {
      const depth = line.search(/\S/) / 2, [ref = '', kind] = line.trim().split(' ');
      above.length = depth;
      this.at.order.push(ref);
      this.at.blocks[ref] = {...block(ref, kind), parent: above.at(-1) ?? null, keep: null, priority: null, author: ann, changedBy: ann, at: 0, changedBefore: null, moves: [], typed: 0, other: 0};
      above.push(ref);
    }
  }
  get surface() {
    const read = readSurface({head: {format: 1, revision: this.revision, other: 0, ordered: this.ordered}, order: this.at.order, blocks: Object.values(this.at.blocks)});
    assert.ok(read.ok, read.ok ? '' : read.reason);
    return read.surface;
  }
  /** An operation of Exo's is of the round and cause in `as`. */
  try(author: Author, edits: Edit[], seen = this.revision, as: {round: number; cause?: string} = {round: 12}) {
    const [first] = edits, asked = first?.do === 'undo' ? first.operation : null, rounds = first?.do === 'undo' && 'rounds' in first ? first.rounds : [];
    const began = this.acts.find(({round}) => round !== null && rounds.includes(round))?.revision ?? Infinity;
    const called = (who: string) => this.acts.find(row => row.id === asked && `${row.author.kind} ${authorId(row.author)}` === who);
    const act = called(`${author.kind} ${authorId(author)}`) ?? (author.kind === 'person' ? called('exo s1') : undefined) ?? null;
    this.asked = [];
    const {surface} = this, before = structuredClone(surface);
    const outcome = apply(surface, {id: `op${String(this.revision + 1)}`, author, time: '2026-12-26T18:00:00.000Z', seen, edits, ...author.kind === 'exo' ? as : {}},
      {before: null, used: ref => Object.hasOwn(this.at.removed, ref), removed: ref => this.at.removed[ref] ?? null, cut: null, act, later: this.acts.filter(({revision}) => act === null ? revision >= began : revision > act.revision)}, (ref, slot) => { this.asked.push(ref); return slot === '' ? this.words.get(ref) ?? '' : ''; });
    assert.deepEqual(surface, before, 'the surface it is given is never changed');
    if (!outcome.ok) return outcome;
    const {save} = outcome;
    assert.ok(save);
    this.revision = save.head.revision;
    this.ordered = save.head.ordered;
    if (save.order !== null) this.at.order = save.order;
    for (const row of save.removed) { this.at.removed[row.ref] = saved(row); Reflect.deleteProperty(this.at.blocks, row.ref); }
    for (const ref of save.back) Reflect.deleteProperty(this.at.removed, ref);
    for (const {ref, slot, text} of save.words) if (slot === '') this.words.set(ref, text);
    for (const row of save.blocks) this.at.blocks[row.ref] = saved(row);
    this.acts.push(saved(save.operation));
    return {...outcome, save};
  }
  /** Takes the edits as one act and answers its revision, which names it for an undo. */
  act(author: Author, ...edits: Edit[]): number {
    const outcome = this.try(author, edits);
    assert.ok(outcome.ok, outcome.ok ? '' : outcome.say);
    return this.revision;
  }
  type(author: Author, ref: string, words: string): void {
    const outcome = typed({revision: this.revision, other: 0, ordered: 0}, this.at.blocks[ref], author, {ref, slot: ''});
    assert.ok(outcome.ok);
    this.revision = outcome.head.revision;
    this.at.blocks[ref] = saved(outcome.block);
    this.words.set(ref, words);
  }
  /** Asserts a refusal with `code` that left the surface as it was, and answers what the author is told. */
  refused(code: string, author: Author, edits: Edit[], seen?: number): string {
    const {shown, revision} = this, outcome = this.try(author, edits, seen);
    assert.ok(!outcome.ok, `refused, not ${this.shown}`);
    assert.equal(outcome.code, code, outcome.say);
    assert.deepEqual([this.shown, this.revision, outcome.revision], [shown, revision, revision]);
    assert.ok(!('save' in outcome), 'nothing is given to save: no block, no operation, no version');
    return outcome.say;
  }
  undoing(act: number): Edit { return {do: 'undo', operation: `op${String(act)}`}; }
  undo(author: Author, act: number) { return this.act(author, this.undoing(act)); }
  /** The removed rows, `ref how`. */
  get went(): string[] { return Object.values(this.at.removed).map(({ref, how}) => `${ref} ${how}`).sort(); }
  /** The outline, on one line: `a(b c) d`. */
  get shown(): string {
    const under = (parent: string | null): string => this.at.order.filter(ref => this.at.blocks[ref]?.parent === parent)
      .map(ref => { const inside = under(ref); return inside === '' ? ref : `${ref}(${inside})`; }).join(' ');
    return under(null);
  }
}
const remove = (ref: string): Edit => ({do: 'remove', ref});
const insert = (ref: string, kind: string, before: string | null, parent: string | null = null, title = ''): Edit => {
  const {slots, ...body} = block(ref, kind);
  return {do: 'insert', block: {...body, text: slots.length > 0}, words: slots.length > 0 ? {'': title} : {}, parent, before} as Edit;
};
/** What the screen sends to put `ref` beside `target`, at its right edge. */
const beside = (ref: string, target: string, name: string, title = ''): Edit[] => [
  insert(name, 'columns', target), insert(`${name}1`, 'stack', null, name, title), insert(`${name}2`, 'stack', null, name),
  move(target, null, `${name}1`), move(ref, null, `${name}2`),
];
const move = (ref: string, before: string | null, parent: string | null = null): Edit => ({do: 'move', ref, parent, before});

void test('acceptance-drag: a line moved between two others, then undone and redone, keeps its ref', () => {
  const page = new Page('a\nb\nc\nd');
  const moved = page.act(ann, move('d', 'b'));
  assert.equal(page.shown, 'a d b c');
  const undone = page.undo(ann, moved);
  assert.equal(page.shown, 'a b c d');
  const redone = page.undo(ann, undone);
  assert.equal(page.shown, 'a d b c');
  page.undo(ann, redone);
  assert.equal(page.shown, 'a b c d');
});

void test('acceptance-conflicting-move: a move made before someone else moved the block is refused with a reason, and nothing changes', () => {
  const page = new Page('a\nb\nc\nd');
  const seen = page.revision;
  const first = page.act(ann, move('d', 'b'));
  assert.match(page.refused('moved', bob, [move('d', 'a')], seen), /d was moved by someone else/);
  assert.ok(page.try(bob, [move('c', 'b')], seen).ok, 'a move of another block to the same gap is taken');
  assert.equal(page.shown, 'a d c b', 'in the order they were accepted');
  assert.ok(page.try(ann, [move('d', null)], seen).ok, 'their own move is no conflict');
  assert.equal(page.shown, 'a c b d');
  page.act(bob, move('d', 'a'));
  page.act(ann, move('d', null));
  page.refused('moved', ann, [move('d', 'a')], first);
  page.refused('moved', ann, [page.undoing(first)]);
});

void test('acceptance-conflicting-move: a cycle, a missing neighbor, a missing parent and a missing block are refused, with every other edit of the act', () => {
  const page = new Page('a bullet\n  a1 bullet\n    a2 bullet\nb bullet\nc');
  page.refused('place', ann, [move('a', null, 'a2')]);
  page.refused('place', ann, [move('a', null, 'a')]);
  page.refused('place', ann, [move('a', 'a')]);
  page.refused('place', ann, [move('c', 'a1', 'b')]);
  page.refused('place', ann, [move('c', 'nowhere')]);
  page.refused('gone', ann, [move('c', null, 'nowhere')]);
  page.refused('gone', ann, [move('b', null), move('__proto__', null)]);
  page.act(ann, move('a1', null, 'b'));
  assert.equal(page.shown, 'a b(a1(a2)) c');
});

void test('acceptance-section: a heading with three lines under it moves below another section as one act; undo returns exactly those four', () => {
  const page = new Page('trip h1\nt1\nt2\nt3\ncost h1\nc1\nplain\nnotes h1');
  const moved = page.act(ann, move('trip', 'notes'));
  assert.equal(page.shown, 'cost c1 plain trip t1 t2 t3 notes');
  assert.deepEqual(page.acts.at(-1)?.changed.map(({ref}) => ref), ['trip', 't1', 't2', 't3']);
  page.act(bob, move('plain', 'notes'));
  assert.equal(page.shown, 'cost c1 trip t1 t2 t3 plain notes', 'a plain line came to stand under the moved heading');
  const undone = page.undo(ann, moved);
  assert.equal(page.shown, 'trip t1 t2 t3 cost c1 plain notes', 'and stays where it is');
  page.undo(ann, undone);
  assert.equal(page.shown, 'cost c1 trip t1 t2 t3 plain notes');
});

void test('acceptance-section: a section ends at the next heading of its level or higher in the same place, and never goes inside itself', () => {
  const page = new Page('one h1\nsub h2\ns1 bullet\n  s11\nsub2 h2\ntwo h1\nx');
  page.refused('place', ann, [move('one', 'sub2')]);
  page.refused('place', ann, [move('one', null, 's1')]);
  page.act(ann, move('sub', null));
  assert.equal(page.shown, 'one sub2 two x sub s1(s11)');
  page.act(ann, move('one', null));
  assert.equal(page.shown, 'two x sub s1(s11) one sub2');
});

void test('rule: when the old neighbor is gone or elsewhere, undo returns a block to where that neighbor stood', () => {
  const page = new Page('a\nb\nc\nd\ne\nf');
  const moved = page.act(ann, move('b', null));
  page.act(bob, move('c', 'f'));
  page.act(bob, move('d', 'a'));
  assert.equal(page.shown, 'd a e c f b');
  page.undo(ann, moved);
  assert.equal(page.shown, 'd a b e c f');
});

void test('rule: a person takes back their acts one by one, newest first, and every block stands exactly where it stood', () => {
  const page = new Page('a\nb\nc\nd'), before = page.shown;
  const first = page.act(ann, move('a', 'c')), second = page.act(ann, move('b', null)), third = page.act(ann, move('c', 'a'));
  for (const act of [third, second, first]) page.undo(ann, act);
  assert.equal(page.shown, before);
});

void test("rule: a person takes back their own act or Exo's move, Exo only its own; someone else's move since stops it", () => {
  const page = new Page('a\nb\nc');
  const byExo = page.act(exo, move('c', 'a')), byAnn = page.act(ann, move('b', 'a'));
  page.refused('gone', bob, [page.undoing(byAnn)]);
  page.refused('invalid', ann, [move('a', null), page.undoing(byAnn)]);
  page.refused('gone', exo, [page.undoing(byAnn)]);
  page.undo(ann, byAnn);
  page.undo(bob, byExo);
  assert.equal(page.shown, 'a b c');
  const one = page.act(exo, move('a', 'c')), two = page.act(exo, move('a', null));
  page.undo(ann, two);
  page.undo(ann, one);
  assert.equal(page.shown, 'a b c', "Exo's moves of one block are taken back one by one");
  const again = page.act(exo, move('c', 'a'));
  page.act(ann, move('c', 'b'));
  page.refused('moved', ann, [page.undoing(again)]);
});

void test('rule: undo puts back what the act removed, never a block removed since', () => {
  const page = new Page('a bullet\n  a1\n  a2\nb h1\nb1\nb2\nc');
  const removed = page.act(ann, remove('a'));
  assert.equal(page.shown, 'b b1 b2 c');
  assert.deepEqual(Object.keys(page.at.removed).sort(), ['a', 'a1', 'a2']);
  const back = page.undo(ann, removed);
  assert.equal(page.shown, 'a(a1 a2) b b1 b2 c');
  assert.deepEqual(page.at.removed, {});
  page.undo(ann, back);
  assert.equal(page.shown, 'b b1 b2 c');
  const moved = page.act(ann, move('b', null));
  page.act(bob, remove('b1'));
  page.undo(ann, moved);
  assert.equal(page.shown, 'b b2 c');
  const last = page.act(ann, move('c', 'b'));
  page.act(bob, remove('c'));
  page.refused('gone', ann, [page.undoing(last)]);
});

void test('acceptance-item: the second of four steps moves below the third with its ref; a row and a bullet do the same, and no step or row leaves its Items', () => {
  const page = new Page('plan items\n  p1 item\n  p2 item\n  p3 item\n  p4 item\ncosts items\n  r1 item\n  r2 item\n  r3 item\nl1 bullet\n  l11 bullet\nl2 bullet\nl3 bullet\nx');
  const step = page.act(ann, move('p2', 'p4', 'plan')), row = page.act(ann, move('r2', null, 'costs')), bullet = page.act(ann, move('l1', 'l3'));
  assert.equal(page.shown, 'plan(p1 p3 p2 p4) costs(r1 r3 r2) l2 l1(l11) l3 x');
  const under = page.act(ann, move('l2', null, 'l1'));
  assert.equal(page.shown, 'plan(p1 p3 p2 p4) costs(r1 r3 r2) l1(l11 l2) l3 x');
  for (const act of [under, bullet, row, step]) page.undo(ann, act);
  assert.equal(page.shown, 'plan(p1 p2 p3 p4) costs(r1 r2 r3) l1(l11) l2 l3 x');
  page.refused('place', ann, [move('p2', 'x')]);
  page.refused('place', ann, [move('p2', 'r2', 'costs')]);
  page.refused('place', ann, [move('p2', null, 'l1')]);
  page.refused('place', ann, [move('x', 'p2', 'plan')]);
  page.refused('place', ann, [move('l1', null, 'x')]);
});

void test('acceptance-columns: a block put beside another makes two columns; blocks move into, between and out of them, each undone in one step', () => {
  const page = new Page('a\nb\nc\nd\ne');
  const made = page.act(ann, ...beside('d', 'b', 'k')), shown = [page.shown];
  assert.equal(page.shown, 'a k(k1(b) k2(d)) c e');
  const into = page.act(ann, move('c', 'd', 'k2'));
  assert.equal(shown[1] = page.shown, 'a k(k1(b) k2(c d)) e');
  const between = page.act(ann, move('c', null, 'k1'));
  assert.equal(shown[2] = page.shown, 'a k(k1(b c) k2(d)) e');
  const out = page.act(ann, move('b', 'a'));
  assert.equal(page.shown, 'b a k(k1(c) k2(d)) e');
  const undone = [];
  for (const act of [out, between, into]) {
    undone.push(page.undo(ann, act));
    assert.equal(page.shown, shown.pop());
  }
  undone.push(page.undo(ann, made));
  assert.equal(page.shown, 'a b c d e', 'the columns the act made are gone');
  for (const act of undone.reverse()) page.undo(ann, act);
  assert.equal(page.shown, 'b a k(k1(c) k2(d)) e', 'and redo brings them back with their refs');
});

void test('acceptance-columns: a heading put beside a block takes its section into the column; undo and redo as one step', () => {
  const page = new Page('a\nh h1\nl1\nl2\nn h1'), before = page.shown;
  const made = page.act(ann, ...beside('h', 'a', 'k'));
  assert.equal(page.shown, 'k(k1(a) k2(h l1 l2)) n');
  const undone = page.undo(ann, made);
  assert.equal(page.shown, before);
  page.undo(ann, undone);
  assert.equal(page.shown, 'k(k1(a) k2(h l1 l2)) n');
});

void test('acceptance-columns: undo of a drag keeps the columns while they hold what someone else put there', () => {
  const page = new Page('a\nb\nc\nd');
  const made = page.act(ann, ...beside('b', 'a', 'k'));
  page.act(bob, move('c', null, 'k1'), move('d', null, 'k2'));
  page.undo(ann, made);
  assert.equal(page.shown, 'k(k1(c) k2(d)) a b');
});

void test('rule: only stacks stand in columns, and a new block goes to a real place with a ref never used', () => {
  const page = new Page('a\nb\nc');
  page.act(ann, ...beside('b', 'a', 'k'));
  page.refused('place', ann, [move('c', null, 'k')]);
  page.refused('place', ann, [insert('n', 'item', null)]);
  page.refused('place', ann, [insert('n', 'line', 'a')]);
  page.refused('gone', ann, [insert('n', 'line', null, 'nowhere')]);
  page.refused('invalid', ann, [insert('c', 'line', null)]);
  page.act(ann, remove('c'));
  page.refused('invalid', ann, [insert('c', 'line', null)]);
  const third = page.act(ann, insert('k3', 'stack', 'k1', 'k'), insert('n', 'line', null, 'k3'));
  assert.equal(page.shown, 'k(k3(n) k1(a) k2(b))');
  page.act(bob, insert('m', 'bullet', null), insert('m1', 'line', null, 'm'));
  const made = page.revision;
  page.act(ann, move('m1', null));
  page.refused('moved', bob, [page.undoing(made)]);
  page.undo(ann, third);
  assert.equal(page.shown, 'k(k1(a) k2(b)) m m1');
});

void test('rule: undo of a new block is refused while it holds what the act did not put there', () => {
  const page = new Page('a');
  const made = page.act(ann, insert('m', 'bullet', null));
  page.act(bob, insert('n', 'line', null, 'm'));
  assert.match(page.refused('changed', ann, [page.undoing(made)]), /n/);
});

void test("acceptance-columns-close: the last block leaving a column returns the other column's blocks to full width in the same act; undo restores the columns with their refs", () => {
  const page = new Page('a\nk columns\n  k1 stack\n    b bullet\n      b1\n    c\n  k2 stack\n    d\ne');
  const out = page.act(ann, move('d', null));
  assert.equal(page.shown, 'a b(b1) c e d');
  assert.deepEqual(page.acts.at(-1)?.changed.map(({ref, place}) => `${ref} ${String(place)}`), ['k removed', 'k1 removed', 'b moved', 'c moved', 'k2 removed', 'd moved']);
  const undone = page.undo(ann, out);
  assert.equal(page.shown, 'a k(k1(b(b1) c) k2(d)) e');
  page.undo(ann, undone);
  assert.equal(page.shown, 'a b(b1) c e d');
});

void test('acceptance-columns-close: a removal and Exo close columns too, also columns inside a column', () => {
  const page = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    j columns\n      j1 stack\n        b\n      j2 stack\n        c\nd');
  const inner = page.act(exo, remove('c'));
  assert.equal(page.shown, 'k(k1(a) k2(b)) d');
  const outer = page.act(ann, remove('b'));
  assert.equal(page.shown, 'a d');
  page.undo(ann, outer);
  page.undo(exo, inner);
  assert.equal(page.shown, 'k(k1(a) k2(j(j1(b) j2(c)))) d');
  page.act(ann, insert('z', 'columns', null), insert('z1', 'stack', null, 'z'));
  assert.equal(page.shown, 'k(k1(a) k2(j(j1(b) j2(c)))) d', 'columns with nothing in them do not stay');
});

void test('acceptance-columns-close: a block whose column has closed since goes back beside its old neighbors', () => {
  const page = new Page('x\nk columns\n  k1 stack\n    a\n    b\n    c\n  k2 stack\n    d\ny');
  const out = page.act(ann, move('b', null));
  page.act(bob, remove('d'));
  assert.equal(page.shown, 'x a c y b');
  page.undo(ann, out);
  assert.equal(page.shown, 'x a b c y');
});

void test("acceptance-columns-close: a titled column closes with its title when a person's act takes its last block, and one undo brings column, title and block back; an example stays", () => {
  for (const [who, leaves] of [[ann, remove('a')], [ann, move('a', null)], [ann, move('a', null, 'k2')]] as const) {
    const page = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\n  k3 example\n    c\nd'), began = page.shown;
    page.words.set('k1', 'To pack').set('k2', 'To do');
    const out = page.act(who, leaves), closed = page.shown;
    assert.ok(!page.at.order.includes('k1') && page.at.order.includes('k2'), closed);
    page.words.delete('k1');
    const back = page.undo(who, out);
    assert.deepEqual([page.shown, page.words.get('k1')], [began, 'To pack']);
    page.undo(who, back);
    assert.equal(page.shown, closed, 'redo');
  }
  const page = new Page('k columns\n  k1 stack\n    a\n  k3 example\n    c\nd');
  const marked = page.act(ann, move('c', null));
  assert.equal(page.shown, 'k(k1(a) k3) d c');
  page.undo(ann, marked);
  assert.equal(page.shown, 'k(k1(a) k3(c)) d');
  const both = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\nd');
  both.words.set('k1', 'To pack').set('k2', 'To do');
  both.act(ann, remove('a'));
  assert.equal(both.shown, 'k(k1 k2(b)) d', 'it stays where the other one would be left alone with its title');
  both.act(ann, remove('b'));
  assert.equal(both.shown, 'k(k1 k2) d');
  for (const edits of [[remove('a'), remove('b')], [remove('b'), remove('a')]]) {
    const all = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\nd');
    all.words.set('k1', 'To pack').set('k2', 'To do');
    const out = all.act(ann, ...edits);
    assert.equal(all.shown, 'd', 'emptied by one act nobody is left alone');
    all.words.clear();
    const back = all.undo(ann, out);
    assert.deepEqual([all.shown, all.words.get('k1'), all.words.get('k2')], ['k(k1(a) k2(b)) d', 'To pack', 'To do']);
    all.undo(ann, back);
    assert.equal(all.shown, 'd');
  }
  const beside = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\nd');
  beside.words.set('k1', 'To pack');
  const out = beside.act(ann, remove('a'));
  assert.equal(beside.shown, 'b d');
  beside.undo(ann, out);
  assert.deepEqual([beside.shown, beside.words.get('k1')], ['k(k1(a) k2(b)) d', 'To pack']);
});

void test("acceptance-columns-close: an act of Exo's closes no titled column, whether it removes the last block or moves it out, and its undo brings the block back under the title", () => {
  for (const leaves of [remove('a'), move('a', null)]) {
    const page = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\nd'), began = page.shown;
    page.words.set('k1', 'To pack');
    const out = page.act(exo, leaves);
    assert.equal(page.shown, leaves.do === 'remove' ? 'k(k1 k2(b)) d' : 'k(k1 k2(b)) d a');
    page.undo(ann, out);
    assert.equal(page.shown, began);
  }
});

void test('acceptance-columns-close: a titled column that holds nothing stays until a person empties it: one Exo makes to fill next, one that was empty before, one that an undo empties again, and one that is kept', () => {
  const page = new Page('k columns\n  k1 stack\n    a\n  k2 stack\nd');
  page.words.set('k1', 'To pack').set('k2', 'Later');
  page.act(exo, insert('k3', 'stack', null, 'k', 'New'));
  page.act(ann, move('d', 'a', 'k1'));
  assert.equal(page.shown, 'k(k1(d a) k2 k3)');
  const filled = page.act(exo, insert('n', 'line', null, 'k3'));
  page.undo(exo, filled);
  assert.equal(page.shown, 'k(k1(d a) k2 k3)');
  page.act(ann, {do: 'keep', ref: 'k1', keep: 'words'});
  page.act(ann, remove('d'), remove('a'));
  assert.equal(page.shown, 'k(k1 k2 k3)');
});

void test("acceptance-columns-close: the one column left takes the columns' place whole when it has a title or an example mark", () => {
  for (const [kind, title] of [['stack', 'To pack'], ['example', '']] as const) {
    const page = new Page(`k columns\n  k1 ${kind}\n    a\n    b\n  k2 stack\n    c\nd`), began = page.shown;
    page.words.set('k1', title);
    const out = page.act(ann, move('c', null));
    assert.equal(page.shown, 'k1(a b) d c');
    assert.deepEqual(page.at.blocks['k1']?.value, KINDS[kind]?.value);
    const undone = page.undo(ann, out);
    assert.equal(page.shown, began);
    page.undo(ann, undone);
    assert.equal(page.shown, 'k1(a b) d c');
  }
});

void test('acceptance-columns-close: only a column with no title and no mark is unwrapped; a blank title is none', () => {
  const page = new Page('k columns\n  k1 stack\n    a\n    b\n  k2 stack\n    c\nd');
  page.words.set('k1', ' ');
  page.act(ann, move('c', null));
  assert.equal(page.shown, 'a b d c');
});

void test('acceptance-columns: undo removes a titled column the act made, but not one that was given its title since', () => {
  const page = new Page('a\nb\nc');
  page.words.set('k1', 'Before');
  const made = page.act(ann, ...beside('b', 'a', 'k'));
  page.undo(ann, made);
  assert.equal(page.shown, 'a b c');
  const again = page.act(ann, ...beside('b', 'a', 'j'));
  page.type(ann, 'j2', 'After');
  page.undo(ann, again);
  assert.equal(page.shown, 'j2 a b c');
});

void test('rule: a removed row says how a block went: removed, closed with its columns, or undone; its ref stays used', () => {
  const page = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\nc');
  const removal = page.act(ann, remove('b'));
  assert.deepEqual(page.went, ['b removed', 'k closed', 'k1 closed', 'k2 closed']);
  page.refused('invalid', ann, [insert('k', 'line', null)]);
  const back = page.undo(ann, removal);
  assert.equal(page.went.length, 0);
  page.undo(ann, back);
  assert.deepEqual(page.went, ['b removed', 'k closed', 'k1 closed', 'k2 closed'], 'redo of a removal is a removal');
  page.act(ann, insert('z', 'columns', null), insert('z1', 'stack', null, 'z'));
  assert.deepEqual(page.went.slice(-2), ['z closed', 'z1 closed']);
  const made = page.act(ann, insert('n', 'line', null)), undone = page.undo(ann, made);
  assert.ok(page.went.includes('n undone'));
  page.undo(ann, page.undo(ann, undone));
  assert.ok(page.went.includes('n undone'));
  page.act(ann, ...beside('c', 'a', 'j'));
  page.act(ann, remove('j'));
  assert.ok(['j removed', 'j1 removed', 'c removed'].every(row => page.went.includes(row)), 'columns someone removed did not close');
});

void test('rule: undo of a new block is refused while words were added to it, whoever typed them', () => {
  const page = new Page('a');
  const made = page.act(ann, insert('m', 'line', null));
  page.type(ann, 'm', 'Mine');
  assert.match(page.refused('changed', ann, [page.undoing(made)]), /m was changed since/);
  page.type(bob, 'm', '');
  page.undo(ann, page.undo(ann, page.undo(ann, made)));
  assert.equal(page.shown, 'a');
});

void test('rule: a block an undo brings back is as it was, its moves too, so a move made before is still refused', () => {
  const page = new Page('a\nb\nc');
  const seen = page.revision;
  page.act(bob, move('c', 'a'));
  page.act(ann, {do: 'keep', ref: 'c', keep: 'words'}, {do: 'keep', ref: 'c', keep: null}, {do: 'value', ref: 'c', field: 'as', value: 'caption'});
  const was = structuredClone(page.at.blocks['c']);
  page.undo(ann, page.act(ann, remove('c')));
  assert.deepEqual(page.at.blocks['c'], {...was, typed: page.revision, other: page.revision}, "only its return is new");
  page.refused('moved', ann, [move('c', null)], seen);
});

void test('rule: undo brings back the priority a block had, of a removed block and of a changed one', () => {
  const page = new Page('a\nb'), held = () => page.at.blocks['b']?.priority;
  page.act(ann, {do: 'priority', ref: 'b', priority: 'high'});
  page.undo(ann, page.act(ann, remove('b')));
  assert.equal(held(), 'high');
  const changed = page.act(ann, move('b', 'a'), {do: 'priority', ref: 'b', priority: 'low'});
  assert.equal(held(), 'low');
  page.undo(ann, changed);
  assert.deepEqual([page.shown, held()], ['a b', 'high']);
});

void test('rule: an act that moved a block and put a new one in it is undone whole, and nothing beside it goes', () => {
  const page = new Page('a\nk stack\n  b\nc');
  const act = page.act(ann, move('k', 'a'), insert('new', 'line', null, 'k'));
  assert.equal(page.shown, 'k(b new) a c');
  page.undo(ann, act);
  assert.equal(page.shown, 'a k(b) c');
});

void test('rule: an act that moved a block and changed its value is undone whole', () => {
  const page = new Page('a\nb');
  const act = page.act(ann, move('b', 'a'), {do: 'value', ref: 'b', field: 'as', value: 'caption'});
  page.undo(ann, act);
  assert.deepEqual([page.shown, page.at.blocks['b']?.value], ['a b', {as: 'plain'}]);
  page.refused('gone', ann, [{do: 'undo', operation: 'never'}]);
});

void test('rule: a block whose column is gone from columns that still stand goes back beside those columns; a row whose Items are gone does not go back', () => {
  const page = new Page('x\nk columns\n  k1 stack\n    a\n  k2 stack\n    b\n  k3 stack\n    c\nt items\n  t1 item\n  t2 item\ny');
  const out = page.act(ann, move('a', null)), row = page.act(ann, remove('t1'));
  assert.equal(page.shown, 'x k(k2(b) k3(c)) t(t2) y a');
  page.act(ann, insert('k4', 'stack', null, 'k'), move('b', null, 'k4'));
  page.undo(ann, out);
  assert.equal(page.shown, 'x k(k1(a) k3(c) k4(b)) t(t2) y', 'its own act closed the column, so undo brings it back');
  const again = page.act(ann, insert('d', 'line', null, 'k3')), away = page.act(ann, move('d', null));
  page.act(bob, remove('k3'));
  page.undo(ann, away);
  assert.equal(page.shown, 'x d k(k1(a) k4(b)) t(t2) y');
  page.undo(ann, again);
  page.act(bob, remove('t'));
  assert.match(page.refused('place', ann, [page.undoing(row)]), /t1/);
});

void test('rule: moving a section and undoing it asks for the words of none of its blocks; a column that may close is asked for its title alone', () => {
  const page = new Page(['h h1', ...Array.from({length: 199}, (_, n) => `l${String(n)}`), 'k columns', '  k1 stack', '    a', '  k2 stack', '    b', 'next h1'].join('\n'));
  const moved = page.act(ann, move('h', null));
  assert.equal(page.acts.at(-1)?.changed.length, 201);
  assert.deepEqual(page.asked, []);
  assert.ok(page.acts.at(-1)?.changed.every(({was}) => was !== null && Object.keys(was.words).length === 0));
  page.undo(ann, moved);
  assert.deepEqual(page.asked, []);
  page.act(ann, move('b', null));
  assert.deepEqual([...new Set(page.asked)].sort(), ['k1', 'k2']);
});

/** Takes back what Exo did to `b` in its round 13. */
const takeRound: Edit = {do: 'undo', rounds: [13], refs: ['b']};
/**
 * The rows of a surface with a joined line, a priority, a Keep, a version and a line that turned, as a host has them, and
 * `later`: those of the same surface once Exo changed words for a cause and a person took that round back.
 */
const everyRow = () => {
  const page = new Page('a\nb\nc');
  for (const [ref, text] of [['a', 'one'], ['b', 'two '], ['c', 'three']] as const) page.words.set(ref, text);
  page.act(ann, {do: 'join', ref: 'c', into: 'b'});
  page.act(exo, {do: 'priority', ref: 'a', priority: 'high'});
  const done = finish(page.surface, {id: 'done', author: ann, time: '2026-12-26T18:00:00.000Z', surface: 's1'}, {before: null, at: []}, ref => page.words.get(ref) ?? '');
  assert.ok(done.ok && done.save?.version);
  page.acts.push(saved(done.save.operation));
  page.act(ann, {do: 'keep', ref: 'a', keep: 'words'});
  page.type(bob, 'a', 'one more');
  const rowsAfter = (last: ReturnType<Page['try']>) => {
    assert.ok(last.ok, last.ok ? '' : last.say);
    return saved({head: last.save.head, order: page.at.order, blocks: Object.values(page.at.blocks), removed: Object.values(page.at.removed), operations: page.acts});
  };
  const now = rowsAfter(page.try(ann, [{do: 'turn', ref: 'a', block: {type: 'text', text: true, value: {as: 'bullet'}}}]));
  const byExo = page.try(exo, [{do: 'text', ref: 'b', old: 'three', new: '3'}], page.revision, {round: 13, cause: 'c1'});
  assert.ok(byExo.ok, byExo.ok ? '' : byExo.say);
  page.words.set('b', 'two 3');
  return {...now, versions: saved([done.save.version]), later: rowsAfter(page.try(ann, [takeRound]))};
};

void test('rule: the saved form only gains fields: the rows of an earlier day, the head and a version among them, are still written whole, still read, and still undone', () => {
  const page = new Page('x\na\nk columns\n  k1 stack\n    b\n  k2 stack\n    c\nd');
  page.words.set('c', 'Socks');
  page.act(ann, {do: 'keep', ref: 'd', keep: 'words'}, {do: 'value', ref: 'a', field: 'as', value: 'caption'}, {do: 'text', ref: 'a', old: 'x', new: 'y'});
  page.act(exo, move('x', null));
  page.type(bob, 'b', 'Shoes');
  page.act(ann, remove('c'));
  page.undo(ann, page.act(ann, insert('n', 'line', null)));
  const {whole, ...rows} = JSON.parse(readFileSync(new URL('fixtures/live-document-rows.json', import.meta.url), 'utf8')) as Pick<Page, 'revision' | 'at' | 'acts'> & {whole: ReturnType<typeof everyRow>};
  assert.partialDeepStrictEqual({revision: page.revision, at: page.at, acts: page.acts}, rows);
  const old = new Page('');
  old.revision = rows.revision;
  old.at = rows.at;
  old.acts.push(...rows.acts);
  const removal = rows.acts.find(({changed}) => changed.some(({ref, place}) => ref === 'c' && place === 'removed'));
  assert.ok(removal);
  assert.equal(old.shown, 'a b d x');
  old.undo(ann, removal.revision);
  assert.equal(old.shown, 'a k(k1(b) k2(c)) d x');
  old.undo(ann, rows.acts.find(({author}) => author.kind === 'exo')?.revision ?? 0);
  assert.equal(old.shown, 'x a k(k1(b) k2(c)) d');

  // A version's messages are A2UI 1.0, whichever components say it: those of an earlier day are still that.
  const {versions: [version], ...now} = everyRow(), {versions: [was], ...before} = whole;
  assert.ok(version && was);
  assert.partialDeepStrictEqual(now, before);
  assert.partialDeepStrictEqual(version, {...was, messages: []});
  checkPageMessages(was.messages);
  const read = readSurface(whole);
  assert.ok(read.ok, read.ok ? '' : read.reason);
  const {revision, ordered, order, blocks} = read.surface;
  assert.deepEqual({revision, ordered, order, blocks: [...blocks.values()]}, {revision: 6, ordered: 2, order: ['a', 'b'], blocks: whole.blocks});
  const asSaved = ({head, order, blocks, removed, operations}: typeof whole.later) => {
    const page = new Page('');
    page.revision = head.revision;
    page.ordered = head.ordered;
    page.at = {order, blocks: Object.fromEntries(blocks.map(row => [row.ref, row])), removed: Object.fromEntries(removed.map(row => [row.ref, row]))};
    page.acts.push(...operations);
    return page;
  };
  const joined = asSaved(whole);
  joined.words.set('b', 'two three');
  joined.undo(ann, 2);
  assert.deepEqual([joined.shown, joined.words.get('b'), joined.words.get('c')], ['a b c', 'two ', 'three']);

  const taken = asSaved(whole.later);
  taken.words.set('b', 'two three');
  assert.match(taken.refused('gone', ann, [takeRound]), /nothing to the block b/, 'that round is taken back already');
  taken.undo(ann, 8);
  assert.equal(taken.words.get('b'), 'two 3', "Exo's words are back");
  taken.act(ann, takeRound);
  assert.equal(taken.words.get('b'), 'two three');
});

const keeping = (page: Page, ...refs: string[]) => {
  for (const ref of refs) {
    const held = page.at.blocks[ref];
    assert.ok(held);
    held.keep = {what: 'words', by: ann};
  }
};

void test('rule: Keep stops every move, undo and closing of columns by Exo that would take a kept block with it, and none by a person', () => {
  const page = new Page('h h1\nl\nm bullet\n  m1\nk columns\n  k1 stack\n    a\n  k2 stack\n    b\ny h1');
  const moved = page.act(exo, move('y', 'h'));
  keeping(page, 'l', 'm1', 'a', 'y');
  for (const ref of ['l', 'h', 'm', 'b']) assert.match(page.refused('kept', exo, [move(ref, null)]), /kept/);
  page.refused('kept', exo, [remove('b')]);
  page.refused('kept', exo, [page.undoing(moved)]);
  page.refused('kept', ann, [remove('m')]);
  page.act(ann, move('l', null));
  page.act(ann, move('b', null));
  page.undo(ann, moved);
  assert.equal(page.shown, 'h m(m1) a l b y');
});

void test('rule: any run of moves, inserts, removals and undos leaves one whole surface; taken back newest first, it is the surface it began as', () => {
  for (let seed = 1; seed <= 150; seed++) {
    let state = seed;
    const pick = <T>(from: readonly T[]): T => {
      state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0;
      const one = from[(state >>> 8) % from.length];
      assert.ok(one !== undefined);
      return one;
    };
    const page = new Page('a h1\nb\nc bullet\n  c1 bullet\n  c2\nk columns\n  k1 stack\n    d h2\n    e\n  k2 stack\n    f\nt items\n  t1 item\n  t2 item\n  t3 item\ng h1\nh');
    const began = page.shown;
    for (let turn = 0; turn < 40; turn++) {
      const {order, blocks, removed} = page.at, who = pick([ann, bob, exo]), known = [...Object.keys(blocks), ...Object.keys(removed)];
      if (order.length === 0) break;
      const ref = pick(order), parent = pick([null, null, ...order]), before = pick([null, ...order.filter(one => blocks[one]?.parent === parent)]);
      const name = `n${String(turn)}`;
      const title = pick(['', '', 'Title']);
      const edits = pick<() => Edit[]>([
        () => [move(ref, before, parent)], () => [move(ref, before, parent)], () => [remove(ref)],
        () => [insert(name, pick(['line', 'h2', 'bullet']), before, parent)],
        () => [insert(name, 'columns', before, parent), insert(`${name}1`, 'stack', null, name, title), insert(`${name}2`, 'stack', null, name), move(ref, null, `${name}1`), move(pick(order), null, `${name}2`)],
        () => page.acts.length === 0 ? [] : [page.undoing(pick(page.acts).revision)],
      ])();
      page.try(who, edits, pick([0, page.revision]));
      const now = page.at, whole = [...Object.keys(now.blocks), ...Object.keys(now.removed)];
      assert.equal(new Set(now.order).size, now.order.length);
      assert.deepEqual([...now.order].sort(), Object.keys(now.blocks).sort(), `seed ${String(seed)} turn ${String(turn)}`);
      assert.ok(known.every(one => whole.includes(one)) && new Set(whole).size === whole.length, 'no ref is lost or doubled');
      const above: string[] = [];
      for (const one of now.order) {
        const under = now.blocks[one]?.parent ?? null;
        while (above.length > 0 && above.at(-1) !== under) above.pop();
        assert.equal(above.at(-1) ?? null, under, 'a block stands right after its parent and what is beneath its earlier siblings');
        above.push(one);
        if (now.blocks[one]?.value['as'] !== 'columns') continue;
        const columns = now.order.filter(stack => now.blocks[stack]?.parent === one);
        assert.ok(columns.length >= 2 && columns.every(stack => (page.words.get(stack) ?? '') !== '' || now.order.some(held => now.blocks[held]?.parent === stack)), 'two columns or more, none empty but a titled one');
      }
    }
    // One person alone, from the start: every act taken back, newest first.
    const alone = new Page('a h1\nb\nc bullet\n  c1 bullet\n  c2\nk columns\n  k1 stack\n    d h2\n    e\n  k2 stack\n    f\nt items\n  t1 item\n  t2 item\n  t3 item\ng h1\nh');
    for (let turn = 0; turn < 12; turn++) {
      const {order, blocks} = alone.at;
      if (order.length === 0) break;
      const parent = pick([null, null, ...order]), before = pick([null, ...order.filter(one => blocks[one]?.parent === parent)]);
      const name = `n${String(turn)}`;
      const title = pick(['', '', 'Title']);
      alone.try(ann, pick<() => Edit[]>([() => [move(pick(order), before, parent)], () => [remove(pick(order))], () => [insert(name, 'bullet', before, parent)], () => beside(pick(order), pick(order), name, title)])());
    }
    for (const {revision} of [...alone.acts].reverse()) alone.undo(ann, revision);
    assert.equal(alone.shown, began, `seed ${String(seed)}`);
  }
});
