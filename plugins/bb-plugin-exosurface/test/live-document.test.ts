// The live surface document at its own interface, with no host: a surface and an operation in; refused with a reason, or the
// rows to save. `Host` below keeps those rows and the words the plainest way there is.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {apply, authorId, changes, exoMayChange, finish, readHead, readSurface, recent, typed, type Block, type Edit, type Operation, type Shown} from '../legacy/surface/src/live-document.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const exo = {kind: 'exo', session: 's1'} as const;
const keyOf = (author: Author, id: string) => JSON.stringify([author.kind, authorId(author), id]);
const TIME = '2026-12-26T18:00:00.000Z';
const line = (ref: string, before: string | null = null, parent: string | null = null, as = 'plain') => ({do: 'insert', block: {ref, type: 'text', text: true, value: {as}}, words: {'': ''}, parent, before}) as Edit;
type Accepted = Extract<ReturnType<typeof apply>, {ok: true}>;
type Operations = NonNullable<Accepted['save']>['operation'];
type Refused = Extract<ReturnType<typeof apply>, {ok: false}>;

/** Rows as JSON text, as a store keeps them. */
class Host {
  head: string | undefined;
  order = '[]';
  blocks = new Map<string, string>();
  removed = new Map<string, string>();
  operations = new Map<string, string>();
  versions = new Map<string, string>();
  words = new Map<string, string>();
  made = 0;
  read() {
    const read = readSurface({head: this.head === undefined ? undefined : JSON.parse(this.head), order: JSON.parse(this.order), blocks: [...this.blocks.values()].map(row => JSON.parse(row) as unknown)});
    assert.ok(read.ok, 'readable');
    return read.surface;
  }
  wordsOf = (ref: string, slot: string) => this.words.get(`${ref} ${slot}`) ?? '';
  before(author: Author, id: string) { const row = this.operations.get(keyOf(author, id)); return row === undefined ? null : JSON.parse(row) as Operations; }
  put(operation: Operations) { this.operations.set(keyOf(operation.author, operation.id), JSON.stringify(operation)); }
  rows() {
    const parsed = (rows: Map<string, string>) => [...rows.values()].map(row => JSON.parse(row) as unknown);
    return {head: this.head === undefined ? undefined : JSON.parse(this.head) as unknown, order: JSON.parse(this.order) as unknown, blocks: parsed(this.blocks), removed: parsed(this.removed)};
  }
  /** What a page is told as it follows, from the few rows a store finds by its indexes. */
  live() {
    const {blocks} = this.read(), head = readHead(this.rows().head), at = ({typed: words, other}: Block) => Math.max(words, other);
    const byChange = [...blocks.values()].sort((one, two) => at(two) - at(one));
    assert.ok(head.ok);
    return {revision: head.revision, other: head.other, ...recent(byChange.slice(0, 33))};
  }
  /** Every row is given, so what did not change is left out by the module. */
  changes(since: number) {
    const {order, ...rows} = this.rows(), head = readHead(rows.head);
    assert.ok(head.ok);
    const answer = changes(head.ordered > since ? {...rows, order} : rows, since, this.wordsOf);
    assert.ok(answer.ok);
    return answer;
  }
  textsOf({ref, slots}: Pick<Block, 'ref' | 'slots'>) { return Object.fromEntries(slots.map(slot => [slot, this.wordsOf(ref, slot)])); }
  take(operation: Pick<Operation, 'id' | 'author' | 'edits'> & Partial<Operation>) {
    const outcome = apply(this.read(), {time: TIME, seen: this.read().revision, ...operation.author.kind === 'exo' ? {round: 12} : {}, ...operation}, {before: this.before(operation.author, operation.id), used: ref => this.removed.has(ref), removed: () => null, cut: null, ...this.undone(operation.edits)}, this.wordsOf);
    if (!outcome.ok || outcome.save === null) return outcome;
    const {save} = outcome;
    this.head = JSON.stringify(save.head);
    if (save.order !== null) this.order = JSON.stringify(save.order);
    for (const ref of save.back) this.removed.delete(ref);
    for (const {ref, slot, text} of save.words) this.words.set(`${ref} ${slot}`, text);
    for (const edit of operation.edits) if (edit.do === 'text') this.words.set(`${edit.ref} ${edit.slot ?? ''}`, this.wordsOf(edit.ref, edit.slot ?? '').replace(edit.old, () => edit.new));
    for (const {ref} of save.removed) this.blocks.delete(ref);
    for (const row of save.removed) this.removed.set(row.ref, JSON.stringify(row));
    for (const row of save.blocks) this.blocks.set(row.ref, JSON.stringify(row));
    this.put(save.operation);
    return outcome;
  }
  /** The act an undo takes back, and every one after it. */
  undone(edits: readonly Edit[]) {
    const rows = [...this.operations.values()].map(row => JSON.parse(row) as Operations), act = rows.find(({id}) => edits.some(edit => edit.do === 'undo' && edit.operation === id)) ?? null;
    return {act, later: act === null ? [] : rows.filter(({revision}) => revision > act.revision)};
  }
  act(author: Author, ...edits: Edit[]) { return this.take({id: `op${String(++this.made)}`, author, edits}); }
  type(author: Author, ref: string, slot = '') {
    const {blocks} = this.read(), head = readHead(this.rows().head);
    assert.ok(head.ok);
    const outcome = typed(head, blocks.get(ref), author, {ref, slot});
    if (outcome.ok) { this.head = JSON.stringify(outcome.head); this.blocks.set(ref, JSON.stringify(outcome.block)); }
    return outcome;
  }
  finish(author: Author, id: string) {
    const surface = this.read(), outcome = finish(surface, {id, author, time: TIME, surface: 's1'}, {before: this.before(author, id), at: [...this.operations.values()].map(row => JSON.parse(row) as Operations).filter(({revision}) => revision === surface.revision)}, this.wordsOf);
    if (outcome.ok && outcome.save !== null) {
      this.put(outcome.save.operation);
      if (outcome.save.version !== null) this.versions.set(outcome.save.version.id, JSON.stringify(outcome.save.version));
    }
    return outcome;
  }
  all() { return structuredClone([this.head, this.order, this.blocks, this.removed, this.operations, this.versions]); }
}
const surface = (as = 'plain') => {
  const host = new Host();
  assert.ok(host.act(ann, line('a', null, null, as), line('b')).ok);
  host.words.set('a ', 'Pack bags').set('b ', 'Book taxi');
  return host;
};
/** Asserts a refusal with `code` that left everything exactly as it was, and answers what the author is told. */
const refused = (host: Host, code: Refused['code'], doing: () => {ok: boolean}) => {
  const before = host.all(), outcome = doing() as Refused | {ok: true};
  assert.ok(!outcome.ok, 'refused');
  assert.deepEqual([outcome.code, outcome.revision], [code, host.read().revision]);
  assert.deepEqual(host.all(), before, 'a refusal changes nothing');
  return outcome.say;
};

void test('rule: an operation is taken whole and advances the working revision once; the same operation again changes nothing', () => {
  const host = surface();
  assert.deepEqual([host.read().revision, host.read().order], [1, ['a', 'b']]);
  const operation = {id: 'same', author: exo, edits: [{do: 'text', ref: 'a', old: 'Pack', new: 'Fill'}, line('c', 'b')] satisfies Edit[]};
  const first = host.take(operation);
  assert.deepEqual([first.ok, first.revision, first.ok && first.repeated], [true, 2, false]);
  const after = host.all();
  assert.deepEqual(host.take(operation), {ok: true, revision: 2, repeated: true, save: null});
  assert.deepEqual(host.all(), after);
  assert.deepEqual(host.read().order, ['a', 'c', 'b']);
  assert.ok(host.take({...operation, author: ann, edits: [line('d')]}).ok, "another author's id is another operation");
  refused(host, 'gone', () => host.act(ann, line('e'), {do: 'text', ref: 'nowhere', old: 'x', new: 'y'}));
  assert.ok(host.act(ann, {do: 'remove', ref: 'a'}).ok);
  refused(host, 'invalid', () => host.act(ann, line('a')));
});

void test("acceptance-keep: Exo's change, removal and unkeeping of a line a person keeps are refused; the person still types", () => {
  const host = surface();
  assert.ok(host.act(ann, {do: 'keep', ref: 'a', keep: 'words'}).ok);
  assert.match(refused(host, 'kept', () => host.act(exo, {do: 'text', ref: 'a', old: 'Pack', new: 'Fill'})), /kept/);
  refused(host, 'kept', () => host.act(exo, line('c'), {do: 'remove', ref: 'a'}));
  refused(host, 'kept', () => host.act(exo, {do: 'keep', ref: 'a', keep: null}));
  refused(host, 'kept', () => host.act(ann, {do: 'remove', ref: 'a'}));
  const {revision} = host.read();
  assert.ok(host.type(ann, 'a').ok);
  assert.deepEqual([host.read().revision, host.read().blocks.get('a')?.keep], [revision + 1, {what: 'words', by: ann}]);
  assert.ok(host.act(exo, {do: 'keep', ref: 'b', keep: 'words'}).ok);
  assert.ok(host.act(exo, {do: 'keep', ref: 'b', keep: null}).ok, 'Exo lifts its own');
});

void test("rule: Exo's operation names its round, a whole number; a person's has none", () => {
  const host = surface(), edits = [line('c')];
  for (const round of [-1, 1.5, NaN, 2 ** 53, '4', null] as number[]) assert.match(refused(host, 'invalid', () => host.take({id: 'x', author: exo, edits, round})), /round/);
  const without = {id: 'x', author: exo, time: TIME, seen: 1, edits};
  assert.match(refused(host, 'invalid', () => apply(host.read(), without, {before: null, used: () => false, removed: () => null, cut: null, act: null, later: []}, host.wordsOf)), /round/);
  assert.match(refused(host, 'invalid', () => host.take({id: 'x', author: ann, edits, round: 4})), /round/);
  assert.ok(host.take({id: 'x', author: exo, edits, round: 0}).ok);
  assert.ok(host.act(ann, line('d')).ok);
  assert.deepEqual([host.before(exo, 'x')?.round, host.before(ann, `op${String(host.made)}`)?.round], [0, null]);
});

void test('rule: a person who changes their name is the same author: their operations are known, and so is their Keep', () => {
  const host = surface(), renamed: Author = {...ann, name: 'Anna'}, edits: Edit[] = [{do: 'keep', ref: 'a', keep: 'words'}];
  assert.ok(host.take({id: 'mine', author: ann, edits}).ok);
  assert.deepEqual(host.take({id: 'mine', author: renamed, edits}), {ok: true, revision: 2, repeated: true, save: null});
  assert.ok(host.take({id: 'mine', author: {kind: 'person', person: 'p2', name: 'Ann'}, edits: [line('c')]}).ok, 'another person of the same name is another author');
  const exoKept = host.act(exo, {do: 'keep', ref: 'b', keep: 'words'});
  assert.ok(exoKept.ok);
  refused(host, 'kept', () => host.act({...exo, session: 's2'}, {do: 'keep', ref: 'b', keep: null}));
});

void test('rule: typing needs a person, a block that is still there and a text it has', () => {
  const host = surface();
  refused(host, 'invalid', () => host.type(ann, 'a', 'title'));
  assert.match(refused(host, 'denied', () => host.type(exo, 'a')), /Exo changes words by operations/);
  assert.ok(host.act(exo, {do: 'remove', ref: 'a'}).ok);
  refused(host, 'gone', () => host.type(ann, 'a'));
});

void test('rule: a value edit changes the one field it names, and one function rules Keep', () => {
  const host = surface('callout');
  assert.ok(host.act(ann, {do: 'value', ref: 'a', field: 'tone', value: 'note'}).ok);
  assert.ok(host.act(exo, {do: 'value', ref: 'a', field: 'tone', value: 'good'}, {do: 'value', ref: 'a', field: 'titled', value: true}).ok);
  assert.deepEqual(host.read().blocks.get('a')?.value, {as: 'callout', tone: 'good', titled: true});
  assert.ok(host.type(ann, 'a', 'title').ok);
  assert.ok(host.act(ann, {do: 'keep', ref: 'a', keep: 'value'}).ok);
  assert.equal(exoMayChange(host.read().blocks.get('a'), 'tone'), false);
  refused(host, 'kept', () => host.act(exo, {do: 'value', ref: 'a', field: 'tone', value: 'note'}));
  for (const field of ['__proto__', 'a b', '']) refused(host, 'invalid', () => host.act(ann, {do: 'value', ref: 'a', field, value: 1}));
});

void test('rule: blocks are a tree in reading order; a removal takes what is beneath, unless some of it is kept', () => {
  const host = surface('bullet');
  assert.ok(host.act(ann, line('a1', null, 'a', 'bullet'), line('a2', null, 'a'), line('a11', null, 'a1'), line('a0', 'a1', 'a')).ok);
  assert.deepEqual(host.read().order, ['a', 'a0', 'a1', 'a11', 'a2', 'b']);
  assert.deepEqual(['a', 'a11'].map(ref => host.read().blocks.get(ref)?.parent), [null, 'a1']);
  refused(host, 'place', () => host.act(ann, line('c', 'a1', 'b')));
  refused(host, 'gone', () => host.act(ann, line('c', null, 'nowhere')));
  assert.ok(host.act(ann, {do: 'keep', ref: 'a11', keep: 'words'}).ok);
  refused(host, 'kept', () => host.act(ann, {do: 'remove', ref: 'a'}));
  assert.ok(host.act(ann, {do: 'keep', ref: 'a11', keep: null}, {do: 'remove', ref: 'a'}).ok);
  assert.deepEqual([host.read().order, [...host.removed.keys()].sort()], [['b'], ['a', 'a0', 'a1', 'a11', 'a2']]);
});

void test('rule: an operation is kept with what every block it changed was before, and a removed block with its words and place', () => {
  const host = surface('bullet');
  assert.ok(host.act(ann, line('a1', null, 'a'), {do: 'value', ref: 'b', field: 'as', value: 'caption'}, line('d')).ok);
  host.words.set('a1 ', 'Socks');
  const taken = host.take({id: 'act', author: exo, seen: 2, round: 4, cause: 'c1', edits: [
    {do: 'text', ref: 'b', old: 'taxi', new: 'train'}, {do: 'text', ref: 'b', old: 'train', new: 'bus'}, {do: 'value', ref: 'b', field: 'as', value: 'plain'}, {do: 'keep', ref: 'b', keep: 'words'},
    line('c', 'b'), {do: 'remove', ref: 'a'}, {do: 'value', ref: 'd', field: 'as', value: 'caption'},
  ]});
  assert.ok(taken.ok);
  const was = (words: string | null, value: object, parent: string | null, before: string | null, at: number) => ({type: 'text', value, slots: [''], words: words === null ? {} : {'': words}, keep: null, priority: null, parent, before, author: ann, changedBy: ann, at, changedBefore: null, moves: []});
  const untouched = {how: null, slots: [], fields: [], keep: false, priority: false};
  assert.deepEqual(host.read().blocks.get('c')?.moves, []);
  assert.deepEqual(host.before(exo, 'act'), {author: exo, id: 'act', time: TIME, seen: 2, revision: 3, undoes: null, version: null, round: 4, cause: 'c1', changed: [
    {ref: 'a', was: was('Pack bags', {as: 'bullet'}, null, 'b', 1), place: 'removed', ...untouched, how: 'removed'},
    {ref: 'a1', was: was('Socks', {as: 'plain'}, 'a', null, 2), place: 'removed', ...untouched, how: 'removed'},
    {ref: 'b', was: was('Book taxi', {as: 'caption'}, null, 'd', 2), place: null, how: null, slots: [''], fields: ['as'], keep: true, priority: false, left: {'': 'Book bus'}},
    {ref: 'd', was: was(null, {as: 'plain'}, null, null, 2), place: null, ...untouched, fields: ['as']},
    {ref: 'c', was: null, place: 'made', ...untouched, left: {'': ''}},
  ]});
  assert.deepEqual(JSON.parse(host.removed.get('a1') ?? ''), {
    ref: 'a1', how: 'removed', was: was('Socks', {as: 'plain'}, 'a', null, 2), author: ann, by: exo, time: TIME, revision: 3, cause: 'c1', operation: 'act', root: 'a',
  });
  refused(host, 'invalid', () => host.act(ann, line('e'), {do: 'remove', ref: 'e'}));
});

void test('rule: a finished change records one complete A2UI 1.0 version, which later edits never touch', () => {
  const host = surface();
  assert.ok(host.act(ann, {do: 'keep', ref: 'a', keep: 'words'}).ok);
  const first = host.finish(ann, 'done');
  assert.ok(first.ok && first.version !== null);
  const recorded = host.versions.get(first.version);
  assert.deepEqual(JSON.parse(recorded ?? ''), {
    id: first.version, revision: 2, author: ann, time: TIME,
    messages: [
      {version: '1.0', createSurface: {surfaceId: 's1', catalogId: 'urn:exosurface:catalog:exo-visual:v1'}},
      {version: '1.0', updateComponents: {surfaceId: 's1', components: [
        {id: 'block_a', component: 'Text', text: {'@path': '/a/text'}},
        {id: 'block_b', component: 'Text', text: {'@path': '/b/text'}},
        {id: 'root', component: 'Column', children: ['block_a', 'block_b']},
      ]}},
      {version: '1.0', updateDataModel: {surfaceId: 's1', path: '/', value: {a: {text: 'Pack bags'}, b: {text: 'Book taxi'}}}},
    ],
  });
  assert.equal(host.before(ann, 'done')?.version, first.version);
  assert.deepEqual(host.finish(ann, 'done'), {ok: true, revision: 2, repeated: true, version: first.version, save: null});
  const unchanged = host.finish(ann, 'nothing-new');
  assert.ok(unchanged.ok);
  assert.deepEqual([unchanged.version, host.versions.size], [first.version, 1], 'nothing changed since: no new version');
  assert.ok(host.type(ann, 'a').ok);
  const second = host.finish(ann, 'more');
  assert.ok(second.ok && second.version !== null && second.version !== first.version);
  assert.deepEqual([host.versions.size, host.versions.get(first.version)], [2, recorded]);
});

void test('rule: another author who finishes at a revision that has a version gets one of their own; the same author again does not', () => {
  const host = surface(), named = (outcome: ReturnType<Host['finish']>) => outcome.ok ? outcome.version : outcome.say;
  const [anns, exos] = [named(host.finish(ann, 'done')), named(host.finish(exo, 'done'))];
  assert.notEqual(exos, anns);
  assert.deepEqual([named(host.finish(ann, 'again')), named(host.finish(exo, 'again')), host.versions.size], [anns, exos, 2]);
  const [one, other] = [...host.versions.values()].map(row => JSON.parse(row) as {messages: unknown; author: Author});
  assert.deepEqual([other?.messages, one?.author, other?.author], [one?.messages, ann, exo]);
});

void test('rule: a change finished before its surface could have a version is answered without one, as it was', () => {
  const host = surface();
  assert.ok(host.finish(ann, 'done').ok);
  const old = host.before(ann, 'done');
  assert.ok(old);
  host.put({...old, version: null});
  assert.deepEqual(host.finish(ann, 'done'), {ok: true, revision: 1, repeated: true, version: null, save: null});
  const next = host.finish(ann, 'next');
  assert.ok(next.ok && next.version !== null);
});

void test("rule: a version holds a surface past BB's bounds: 200 lines and 100 KB", () => {
  const host = new Host();
  assert.ok(host.act(exo, ...Array.from({length: 200}, (_, n) => line(`l${String(n)}`))).ok);
  host.wordsOf = () => 'w'.repeat(512);
  const outcome = host.finish(exo, 'big');
  assert.ok(outcome.ok && outcome.version !== null && (host.versions.get(outcome.version)?.length ?? 0) > 100_000);
});

/** The lines a page shows, each with its words: what it must share with a fresh read. */
const drawn = (blocks: Iterable<Pick<Shown, 'ref' | 'type' | 'value' | 'slots' | 'parent' | 'keep' | 'words'>>) =>
  [...blocks].map(({ref, type, value, slots, parent, keep, words}) => ({ref, type, value, slots, parent, keep, words}));
/** A page that opened a surface before anything was on it and holds what the calls gave it, asleep in between. */
class Follower {
  revision = 0;
  order: string[] = [];
  blocks = new Map<string, Shown>();
  /** The lines whose text it has open: that text gives their words. */
  readonly open: ReadonlySet<string>;
  spared = 0;
  constructor(...open: string[]) { this.open = new Set(open); }
  wake(host: Host): void {
    const {revision, other, recent: last, since} = host.live(), mine = this.revision;
    if (other <= mine && since <= mine && last.every(one => Math.max(one.typed, one.other) <= mine || this.open.has(one.ref))) this.spared += revision > mine ? 1 : 0;
    else {
      const news = host.changes(mine);
      for (const ref of news.gone) this.blocks.delete(ref);
      for (const block of news.blocks) this.blocks.set(block.ref, block);
      this.order = news.order ?? this.order;
    }
    this.revision = revision;
  }
  shown(host: Host) {
    return drawn(this.order.map(ref => {
      const block = this.blocks.get(ref);
      assert.ok(block, `${ref} is in the order it holds`);
      return this.open.has(ref) ? {...block, words: host.textsOf(block)} : block;
    }));
  }
}

void test('rule: a page that only follows, asleep for part of a random run, holds the blocks, order and words of a fresh read', () => {
  const bob: Author = {kind: 'person', person: 'p2', name: 'Bob'};
  let spared = 0, undone = 0;
  for (let seed = 1; seed <= 40; seed++) {
    let state = seed;
    const upTo = (end: number) => {
      state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0;
      return (state >>> 8) % end;
    };
    const host = new Host(), pages = [new Follower('l0', 'l1', 'l2'), new Follower('l0'), new Follower()], [awake, dozing] = pages;
    assert.ok(awake && dozing);
    assert.ok(host.act(exo, ...Array.from({length: 40}, (_, n) => line(`l${String(n)}`, null, null, n % 5 === 0 ? 'bullet' : 'plain'))).ok);
    for (let turn = 0; turn < 120; turn++) {
      const {order} = host.read(), author = [ann, bob, exo][upTo(3)] ?? ann, ref = order[upTo(upTo(2) === 0 ? 3 : order.length)] ?? '', other = order[upTo(order.length)] ?? '';
      const what = upTo(12), last = `op${String(host.made - upTo(3))}`;
      if (what < 6) { if (author.kind === 'person' && host.type(author, ref).ok) host.words.set(`${ref} `, `typed ${String(turn)}`); }
      else if (what === 6) host.act(author, {do: 'text', ref, old: host.wordsOf(ref, ''), new: `changed ${String(turn)}`});
      else if (what === 7) host.act(author, line(`n${String(turn)}`, null, upTo(2) === 0 ? other : null, 'bullet'));
      else if (what === 8) host.act(author, {do: 'move', ref, parent: null, before: other});
      else if (what === 9) host.act(author, {do: 'remove', ref});
      else if (what === 10) undone += host.act(author, {do: 'undo', operation: last}).ok ? 1 : 0;
      else host.act(author, {do: 'value', ref, field: 'as', value: 'caption'}, {do: 'keep', ref: other, keep: upTo(2) === 0 ? 'words' : null});
      if (upTo(6) === 0) dozing.wake(host);
      const fresh = host.read(), now = drawn(fresh.order.map(at => { const block = fresh.blocks.get(at); assert.ok(block); return {...block, words: host.textsOf(block)}; }));
      const looking: Follower[] = turn === 119 ? pages : [awake];
      for (const page of looking) page.wake(host);
      for (const page of looking) assert.deepEqual([page.revision, page.shown(host)], [fresh.revision, now], `seed ${String(seed)}, turn ${String(turn)}`);
    }
    spared += awake.spared;
  }
  assert.ok(spared > 100 && undone > 30, `${String(spared)} wakes fetched nothing, ${String(undone)} undos were taken`);
});

void test('rule: a row says when its words and when the rest of it last changed; what changed since any revision follows from the rows', () => {
  const host = surface(), said = (ref: string) => { const {typed: words, other} = host.read().blocks.get(ref) ?? {}; return [words, other]; };
  assert.deepEqual([said('a'), said('b')], [[1, 1], [1, 1]]);
  assert.ok(host.type(ann, 'a').ok);
  assert.deepEqual(said('a'), [2, 1]);
  assert.ok(host.act(exo, {do: 'text', ref: 'b', old: 'taxi', new: 'bus'}).ok);
  assert.deepEqual(said('b'), [3, 3], "an operation's change of words is both");
  assert.ok(host.act(ann, {do: 'keep', ref: 'a', keep: 'value'}).ok);
  assert.equal(host.changes(3).order, null, 'a Keep leaves the order as it was');
  assert.ok(host.act(ann, {do: 'move', ref: 'b', parent: null, before: 'a'}).ok);
  assert.deepEqual([said('a'), said('b')], [[2, 4], [3, 5]]);
  assert.ok(host.act(ann, {do: 'insert', block: {ref: 'c', type: 'group', text: false, value: {as: 'divider'}}, words: {}, parent: null, before: null}).ok);
  assert.deepEqual(said('c'), [0, 6], 'no words, so they never changed');
  assert.ok(host.type(ann, 'b').ok);
  assert.deepEqual(host.live(), {revision: 7, other: 6, since: 0, recent: [{ref: 'b', typed: 7, other: 5}, {ref: 'c', typed: 0, other: 6}, {ref: 'a', typed: 2, other: 4}]});
  const since = (revision: number) => { const {order, blocks, gone} = host.changes(revision); return [order, blocks.map(({ref, words}) => [ref, words]).sort(), gone]; };
  assert.deepEqual(since(6), [null, [['b', {'': 'Book bus'}]], []]);
  assert.deepEqual(since(7), [null, [], []]);
  assert.ok(host.act(ann, {do: 'remove', ref: 'b'}).ok);
  assert.deepEqual([since(7), host.live().other], [[['a', 'c'], [], ['b']], 8]);
  assert.ok(host.act(ann, {do: 'undo', operation: `op${String(host.made)}`}).ok);
  assert.deepEqual([said('b'), since(8)], [[9, 9], [['b', 'a', 'c'], [['b', {'': 'Book bus'}]], []]], 'a block put back has changed');
  assert.deepEqual(since(7), since(8), 'also for a page that slept through its removal');
});

void test('rule: the blocks changed last are at most 32, and it says from which revision on they are all', () => {
  const host = new Host(), lines = (from: number, to: number) => Array.from({length: to - from}, (_, n) => line(`l${String(from + n)}`));
  assert.deepEqual(host.live(), {revision: 0, other: 0, recent: [], since: 0});
  assert.ok(host.act(ann, ...lines(0, 32)).ok);
  assert.deepEqual([host.live().recent.length, host.live().since], [32, 0]);
  assert.ok(host.act(ann, ...lines(32, 40)).ok);
  assert.deepEqual([host.live().recent.length, host.live().since], [32, 1]);
  assert.ok(host.act(ann, {do: 'keep', ref: 'l0', keep: 'words'}).ok);
  for (let n = 1; n <= 33; n++) assert.ok(host.type(ann, `l${String(n)}`).ok);
  const {other, recent: last, since} = host.live();
  assert.deepEqual([other, since, last.length, last[0], last.at(-1)?.ref], [3, 4, 32, {ref: 'l33', typed: 36, other: 2}, 'l2'], 'the newest operation counts though its block is not among them');
});

void test('rule: what changed is not guessed from saved rows that cannot be read', () => {
  const host = surface(), rows = host.rows();
  for (const [broken, why] of [
    [{...rows, head: {}}, /format/], [{...rows, order: 'none'}, /order/], [{...rows, blocks: [{ref: 'a'}]}, /block a/], [{...rows, removed: [{ref: 'x'}]}, /removed/],
  ] as const) {
    const answer = changes(broken, 0, host.wordsOf);
    assert.ok(!answer.ok, JSON.stringify(broken));
    assert.match(answer.reason, why);
  }
});

void test('rule: nothing saved yet is an empty surface at revision 0; saved work that cannot be read is an error with a reason', () => {
  const nothing = readSurface({head: undefined, order: [], blocks: []});
  assert.ok(nothing.ok);
  assert.deepEqual([nothing.surface.revision, nothing.surface.order, nothing.surface.blocks.size], [0, [], 0]);
  const host = surface(), head = JSON.parse(host.head ?? '') as object, blocks = [...host.blocks.values()].map(row => JSON.parse(row) as object);
  const saved = {head, order: ['a', 'b'], blocks};
  assert.ok(readSurface(saved).ok);
  for (const [broken, why] of [
    [{...saved, head: {}}, /format/], [{...saved, head: null}, /format/], [{...saved, head: {...head, format: 9}}, /format/], [{...saved, head: {...head, revision: -1}}, /revision/], [{...saved, head: {...head, ordered: undefined}}, /last changed/],
    [{...saved, head: undefined}, /format/], [{...saved, order: ['a', 'lost']}, /lost/], [{...saved, order: ['a', 'a']}, /order/], [{...saved, order: ['a']}, /b/],
    [{...saved, blocks: [blocks[0], {...blocks[1], slots: 'none'}]}, /b/], [{...saved, blocks: [blocks[0], {...blocks[1], typed: undefined}]}, /b/], [{...saved, blocks: [blocks[0], {...blocks[1], other: undefined}]}, /b/], [{...saved, blocks: [blocks[0], {...blocks[1], added: null}]}, /b/], [{...saved, blocks: [blocks[0], {...blocks[1], added: {why: 7}}]}, /b/], [{...saved, blocks: [blocks[0], {...blocks[1], parent: 'c'}]}, /under/],
  ] as const) {
    const answer = readSurface(broken);
    assert.ok(!answer.ok, JSON.stringify(broken));
    assert.match(answer.reason, why);
  }
});

const bob: Author = {kind: 'person', person: 'p2', name: 'Bob'};
const FIVE = {a: 'Pack the bags', b: 'Book the train', c: 'Lock the door', d: 'Leave the keys', e: 'Go home now'};
const five = () => {
  const host = new Host();
  assert.ok(host.act(ann, ...Object.keys(FIVE).map(ref => line(ref))).ok);
  for (const [ref, words] of Object.entries(FIVE)) host.words.set(`${ref} `, words);
  return host;
};
/** Mid-B to mid-D taken out, as one edit. */
const takenOut = {do: 'join', ref: 'd', into: 'b', without: {into: 'the train', ref: 'Leave '}, between: ['c']} as const satisfies Edit;
const lines = (host: Host) => host.read().order.map(ref => host.wordsOf(ref, ''));

void test('acceptance-drag-words-delete, -undo: a join leaves out the words named at its two ends and takes the blocks between with it, as one act for a person and for Exo; one undo brings all back, another takes them out again', () => {
  for (const who of [ann, exo]) {
    const host = five(), {revision} = host.read(), after = ['Pack the bags', 'Book the keys', 'Go home now'];
    const done = host.take({id: 'out', author: who, edits: [takenOut]});
    assert.ok(done.ok && done.save);
    assert.deepEqual([lines(host), host.read().revision], [after, revision + 1]);
    assert.deepEqual(done.save.removed.map(({ref, how, into}) => [ref, how, into]), [['c', 'removed', undefined], ['d', 'joined', 'b']]);
    assert.ok(host.take({id: 'back', author: who, edits: [{do: 'undo', operation: 'out'}]}).ok);
    assert.deepEqual([host.read().order, lines(host)], [Object.keys(FIVE), Object.values(FIVE)]);
    assert.ok(host.take({id: 'again', author: who, edits: [{do: 'undo', operation: 'back'}]}).ok);
    assert.deepEqual(lines(host), after);
  }
});

void test('acceptance-drag-words-delete: what another typed beside the words left out stays; typed among them, or in a block between, the whole act is refused', () => {
  const beside = five();
  assert.ok(beside.type(bob, 'b').ok);
  beside.words.set('b ', 'Now: Book the train').set('d ', 'Leave the keys here');
  assert.ok(beside.act(ann, takenOut).ok);
  assert.deepEqual(lines(beside), ['Pack the bags', 'Now: Book the keys here', 'Go home now']);
  for (const [ref, words] of [['b', 'Book the train!'], ['d', 'Leaving the keys'], ['c', 'Lock the doors']] as const) {
    const host = five(), {revision} = host.read();
    assert.ok(host.type(bob, ref).ok);
    host.words.set(`${ref} `, words);
    assert.match(refused(host, 'changed', () => host.take({id: 'out', author: ann, seen: revision, edits: [takenOut]})), new RegExp(`The block ${ref} was changed by someone else since`));
  }
});

void test('acceptance-drag-words-kept: with either line or a block between kept, or a block between that holds a kept one, the whole act is refused and the reason is said', () => {
  for (const kept of ['b', 'c', 'd', 'in']) for (const who of [ann, exo]) {
    const host = five();
    assert.ok(host.act(ann, line('box', 'd', null, 'bullet'), line('in', null, 'box'), {do: 'keep', ref: kept, keep: 'words'}).ok);
    assert.match(refused(host, 'kept', () => host.act(who, {...takenOut, between: ['c', 'box']})), new RegExp(`The block ${kept} is kept`));
  }
});

const BULLET = {type: 'text', text: true, value: {as: 'bullet'}} as const;
void test('acceptance-drag-words-kept: with a kept block in either of the two lines the whole act is refused; a join that leaves out nothing is as before', () => {
  for (const holder of ['b', 'd']) for (const who of [ann, exo]) {
    const host = five();
    assert.ok(host.act(ann, {do: 'turn', ref: holder, block: BULLET}, line('in', null, holder), {do: 'keep', ref: 'in', keep: 'words'}).ok);
    const before = lines(host);
    const joined = {do: 'join', ref: 'd', into: 'b'} as const;
    for (const edit of [takenOut, {...joined, without: takenOut.without}, {...joined, between: ['c']}]) assert.match(refused(host, 'kept', () => host.act(who, edit)), /The block in is kept/);
    assert.deepEqual(lines(host), before);
  }
  const plain = five();
  assert.ok(plain.act(ann, {do: 'turn', ref: 'd', block: BULLET}, line('in', null, 'd'), {do: 'keep', ref: 'in', keep: 'words'}).ok);
  assert.ok(plain.act(ann, {do: 'join', ref: 'd', into: 'c'}).ok);
});

void test('rule: a host that knows no words yet is asked at once for those of every block that a join takes with it', () => {
  const host = five(), asked = new Set<string>();
  assert.ok(host.act(ann, line('box', 'd', null, 'bullet'), line('in', null, 'box')).ok);
  const outcome = apply(host.read(), {id: 'out', author: ann, time: TIME, seen: host.read().revision, edits: [{...takenOut, between: ['c', 'box']}]}, {before: null, used: () => false, removed: () => null, cut: null, act: null, later: []}, (ref, slot) => { asked.add(`${ref} ${slot}`); return ''; });
  assert.equal(outcome.ok, false);
  assert.deepEqual([...asked].sort(), ['b ', 'box ', 'c ', 'd ', 'in ']);
});

void test('rule: a block that a join takes with it stands between the two lines and holds neither', () => {
  const host = five();
  assert.ok(host.act(ann, line('box', 'd', null, 'bullet'), {do: 'move', ref: 'd', parent: 'box', before: null}).ok);
  for (const between of [['a'], ['e'], ['box'], ['b'], ['d']]) refused(host, 'place', () => host.act(ann, {...takenOut, between}));
  refused(host, 'gone', () => host.act(ann, {...takenOut, between: ['nowhere']}));
});
