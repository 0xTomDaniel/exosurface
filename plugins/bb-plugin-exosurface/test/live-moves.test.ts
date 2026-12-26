// Moving and undo in the live surface document: edits by ref in; accepted, or refused with a reason; where every block
// then stands out. Each surface below is drawn as an outline, two spaces for each level: `ref` or `ref kind`.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Author} from '../legacy/surface/src/live-document.ts';
import {rearrange, type Act, type Arrangement, type PlaceEdit, type Standing} from '../legacy/surface/src/live-moves.ts';

const ann: Author = {kind: 'person', id: 'ann'};
const bob: Author = {kind: 'person', id: 'bob'};
const exo: Author = {kind: 'exo', id: 's1'};
const KINDS: Record<string, Pick<Standing, 'type' | 'value'>> = {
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
const block = (ref: string, kind = 'line'): Omit<Standing, 'parent'> => {
  const body = KINDS[kind];
  assert.ok(body, kind);
  return {ref, ...structuredClone(body), keep: null, at: 0, moves: []};
};

/** A surface as its people see it: what stands where, its revision, and the acts taken, each kept as saved JSON. */
class Page {
  at: Arrangement = {order: [], blocks: {}, removed: {}};
  revision = 0;
  /** The words in each block's main text; for a column, its title. */
  readonly words = new Map<string, string>();
  readonly acts: Act[] = [];
  constructor(outline: string) {
    const above: string[] = [];
    for (const line of outline.split('\n').filter(row => row.trim() !== '')) {
      const depth = line.search(/\S/) / 2, [ref = '', kind] = line.trim().split(' ');
      above.length = depth;
      this.at.order.push(ref);
      this.at.blocks[ref] = {...block(ref, kind), parent: above.at(-1) ?? null};
      above.push(ref);
    }
  }
  try(author: Author, edits: PlaceEdit[], seen = this.revision) {
    const before = structuredClone(this.at);
    const outcome = rearrange(this.at, {by: author, seen, revision: this.revision + 1, words: (ref, slot) => slot === '' ? this.words.get(ref) ?? '' : ''}, edits);
    assert.deepEqual(this.at, before, 'what it is given is never changed');
    if (!outcome.ok) return outcome;
    this.revision++;
    const [first] = edits, undoes = first?.do === 'undo' ? first.act.revision : null;
    this.at = JSON.parse(JSON.stringify(outcome.at)) as Arrangement;
this.acts.push(JSON.parse(JSON.stringify({author, revision: this.revision, undoes, changed: outcome.changed})) as Act);
    return outcome;
  }
  /** Takes the edits as one act and answers its revision, which names it for an undo. */
  act(author: Author, ...edits: PlaceEdit[]): number {
    const outcome = this.try(author, edits);
    assert.ok(outcome.ok, outcome.ok ? '' : outcome.say);
    return this.revision;
  }
  type(ref: string, words: string): void {
    const typed = this.at.blocks[ref];
    assert.ok(typed);
    typed.at = ++this.revision;
    this.words.set(ref, words);
  }
  /** Asserts a refusal with `code` that left the surface as it was, and answers what the author is told. */
  refused(code: string, author: Author, edits: PlaceEdit[], seen?: number): string {
    const {shown, revision} = this, outcome = this.try(author, edits, seen);
    assert.ok(!outcome.ok, `refused, not ${this.shown}`);
    assert.equal(outcome.code, code, outcome.say);
    assert.deepEqual([this.shown, this.revision], [shown, revision]);
    return outcome.say;
  }
  undoing(act: number): PlaceEdit {
    const taken = this.acts.find(({revision}) => revision === act);
    assert.ok(taken);
    return {do: 'undo', act: taken, later: this.acts.filter(({revision}) => revision > act)};
  }
  undo(author: Author, act: number) { return this.act(author, this.undoing(act)); }
  /** The outline, on one line: `a(b c) d`. */
  get shown(): string {
    const under = (parent: string | null): string => this.at.order.filter(ref => this.at.blocks[ref]?.parent === parent)
      .map(ref => { const inside = under(ref); return inside === '' ? ref : `${ref}(${inside})`; }).join(' ');
    return under(null);
  }
}
const remove = (ref: string): PlaceEdit => ({do: 'remove', ref});
const insert = (ref: string, kind: string, before: string | null, parent: string | null = null): PlaceEdit => {
  const {type, value} = block(ref, kind);
  return {do: 'insert', block: {ref, type, value}, parent, before};
};
/** What the screen sends to put `ref` beside `target`, at its right edge. */
const beside = (ref: string, target: string, name: string): PlaceEdit[] => [
  insert(name, 'columns', target), insert(`${name}1`, 'stack', null, name), insert(`${name}2`, 'stack', null, name),
  move(target, null, `${name}1`), move(ref, null, `${name}2`),
];
const move = (ref: string, before: string | null, parent: string | null = null): PlaceEdit => ({do: 'move', ref, parent, before});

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
  page.refused('denied', bob, [page.undoing(byAnn)]);
  page.refused('invalid', ann, [move('a', null), page.undoing(byAnn)]);
  page.refused('denied', exo, [page.undoing(byAnn)]);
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
  assert.deepEqual(page.acts.at(-1)?.changed.map(({ref, place}) => `${ref} ${place}`), ['k removed', 'k1 removed', 'b moved', 'c moved', 'k2 removed', 'd moved']);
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

void test('acceptance-columns-close: a column with a title or an example mark stays when its last block leaves', () => {
  const page = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\n  k3 example\n    c\nd');
  page.words.set('k1', 'To pack');
  const titled = page.act(ann, move('a', null)), marked = page.act(ann, move('c', null));
  assert.equal(page.shown, 'k(k1 k2(b) k3) d a c');
  page.undo(ann, marked);
  page.undo(ann, titled);
  assert.equal(page.shown, 'k(k1(a) k2(b) k3(c)) d');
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
  page.type('j2', 'After');
  page.undo(ann, again);
  assert.equal(page.shown, 'j2 a b c');
});

void test('rule: an act names the columns and stacks that closed apart from what was removed, and their refs stay used', () => {
  const page = new Page('k columns\n  k1 stack\n    a\n  k2 stack\n    b\nc');
  const removed = page.try(ann, [remove('b')]);
  assert.ok(removed.ok);
  assert.deepEqual([removed.closed.sort(), Object.keys(page.at.removed).sort()], [['k', 'k1', 'k2'], ['b', 'k', 'k1', 'k2']]);
  page.refused('invalid', ann, [insert('k', 'line', null)]);
  const empty = page.try(ann, [insert('z', 'columns', null), insert('z1', 'stack', null, 'z')]);
  assert.ok(empty.ok);
  assert.deepEqual(empty.closed.sort(), ['z', 'z1']);
  page.act(ann, ...beside('c', 'a', 'j'));
  const whole = page.try(ann, [remove('j')]);
  assert.ok(whole.ok);
  assert.deepEqual(whole.closed, [], 'columns someone removed did not close');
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
      page.words.set(`${name}1`, pick(['', '', 'Title']));
      const edits = pick<() => PlaceEdit[]>([
        () => [move(ref, before, parent)], () => [move(ref, before, parent)], () => [remove(ref)],
        () => [insert(name, pick(['line', 'h2', 'bullet']), before, parent)],
        () => [insert(name, 'columns', before, parent), insert(`${name}1`, 'stack', null, name), insert(`${name}2`, 'stack', null, name), move(ref, null, `${name}1`), move(pick(order), null, `${name}2`)],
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
      alone.words.set(`${name}1`, pick(['', '', 'Title']));
      alone.try(ann, pick<() => PlaceEdit[]>([() => [move(pick(order), before, parent)], () => [remove(pick(order))], () => [insert(name, 'bullet', before, parent)], () => beside(pick(order), pick(order), name)])());
    }
    for (const {revision} of [...alone.acts].reverse()) alone.undo(ann, revision);
    assert.equal(alone.shown, began, `seed ${String(seed)}`);
  }
});
