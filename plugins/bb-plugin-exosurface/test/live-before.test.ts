// What stood on a live surface before a change, at the module's own interface: the rows a host saves in, a block at a
// revision and now out. Checked against a plain record of every state the surface was ever in.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {changedSince, earlierWords, removedBlocks, type EarlierWords, type Rewording} from '../legacy/surface/src/live-before.ts';
import {apply, readSurface, typed, type Block, type Edit, type OperationRow, type RemovedRow} from '../legacy/surface/src/live-document.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const bob: Author = {kind: 'person', person: 'p2', name: 'Bob'};
type Told = {type: string; value: unknown; words: Record<string, string>; parent: string | null} | null;

/** A surface as a host keeps it, with a clock that is set by hand, and the plain record beside it. */
class Host {
  time = 0;
  head = {format: 1 as const, revision: 0, other: 0, ordered: 0};
  order: string[] = [];
  blocks: Record<string, Block> = {};
  readonly gone = new Map<string, RemovedRow>();
  readonly acts: OperationRow[] = [];
  readonly texts = new Map<string, Rewording & {words: string}>();
  readonly earlier = new Map<string, EarlierWords[]>();
  /** Every state there ever was, by revision, and when each text was typed in, by its key. */
  readonly record: Record<string, Told>[] = [{}];
  readonly typing = new Map<string, {revision: number; time: number}[]>();
  words(ref: string, slot: string) { return this.texts.get(`${ref} ${slot}`)?.words ?? ''; }
  #save(ref: string, slot: string, words: string, isTyped: boolean) {
    const key = `${ref} ${slot}`, change = {revision: this.head.revision, time: this.time, typed: isTyped}, kept = earlierWords(this.texts.get(key), change);
    if (kept !== null) this.earlier.set(key, [...this.earlier.get(key) ?? [], JSON.parse(JSON.stringify(kept)) as EarlierWords]);
    this.texts.set(key, {...change, words});
    if (isTyped) this.typing.set(key, [...this.typing.get(key) ?? [], {revision: change.revision, time: this.time}]);
  }
  #note() {
    this.record[this.head.revision] = Object.fromEntries(Object.values(this.blocks).map(({ref, type, value, slots, parent}) =>
      [ref, structuredClone({type, value, words: Object.fromEntries(slots.map(slot => [slot, this.words(ref, slot)])), parent})]));
  }
  /** Takes the edits, or answers why not. */
  try(author: Author, edits: Edit[]): string | null {
    const read = readSurface({head: this.head.revision === 0 ? undefined : this.head, order: this.order, blocks: Object.values(this.blocks)});
    assert.ok(read.ok);
    const [first] = edits, by = first?.do === 'undo' ? first.operation : first?.do === 'putBack' ? this.gone.get(first.ref)?.operation : undefined, act = this.acts.find(({id}) => id === by) ?? null;
    const outcome = apply(read.surface, {id: `op${String(this.head.revision + 1)}`, author, time: 'now', seen: this.head.revision, edits},
      {before: null, used: ref => this.gone.has(ref), removed: ref => this.gone.get(ref) ?? null, cut: null, act, later: this.acts.filter(({revision}) => revision > (act?.revision ?? 0))}, (ref, slot) => this.words(ref, slot));
    if (!outcome.ok) return outcome.say;
    const {save} = outcome;
    assert.ok(save);
    this.head = save.head;
    if (save.order !== null) this.order = save.order;
    for (const row of save.removed) { this.gone.set(row.ref, structuredClone(row)); Reflect.deleteProperty(this.blocks, row.ref); }
    for (const ref of save.back) this.gone.delete(ref);
    for (const block of save.blocks) this.blocks[block.ref] = structuredClone(block);
    const texts = new Map(save.words.map(({ref, slot, text}) => [`${ref} ${slot}`, {ref, slot, text}]));
    for (const edit of edits) if (edit.do === 'text') {
      const slot = edit.slot ?? '', key = `${edit.ref} ${slot}`;
      texts.set(key, {ref: edit.ref, slot, text: (texts.get(key)?.text ?? this.words(edit.ref, slot)).replace(edit.old, () => edit.new)});
    }
    // As the store does: an empty text that never was is not stored.
    for (const {ref, slot, text} of texts.values()) if (text !== '' || this.texts.has(`${ref} ${slot}`)) this.#save(ref, slot, text, false);
    this.acts.push(structuredClone(save.operation));
    this.#note();
    return null;
  }
  act(author: Author, ...edits: Edit[]): string {
    assert.equal(this.try(author, edits), null);
    return `op${String(this.head.revision)}`;
  }
  type(ref: string, words: string, slot = '', after = 100) {
    this.time += after;
    const outcome = typed(this.head, this.blocks[ref], ann, {ref, slot});
    assert.ok(outcome.ok);
    this.head = outcome.head;
    this.blocks[ref] = outcome.block;
    this.#save(ref, slot, words, true);
    this.#note();
  }
  changed(ref: string, since: number) {
    return changedSince(ref, since, this.blocks[ref], this.acts.filter(({revision}) => revision > since),
      slot => ({last: this.texts.get(`${ref} ${slot}`), earlier: this.earlier.get(`${ref} ${slot}`) ?? []}));
  }
  /** The removed list, its rows in no order. */
  removed() {
    return removedBlocks([...this.gone.values()].sort((one, two) => one.ref < two.ref ? -1 : 1), this.acts)
      .map(({ref, held}) => [ref, held.map(({ref: inside, type, parent, words}) => [inside, type, parent, ...Object.values(words)])]);
  }
  /** The main words of `ref` before and now, as told for `since`. */
  told(ref: string, since: number) { const {before, now} = this.changed(ref, since); return [before?.words[''], now?.words['']]; }
}
const line = (ref: string, text: string, parent: string | null = null): Edit => ({do: 'insert', block: {ref, type: 'text', text: true, value: {as: 'plain'}}, words: {'': text}, parent, before: null});
const card = (ref: string): Edit => ({do: 'insert', block: {ref, type: 'group', text: true, value: {as: 'card'}}, words: {'': ''}, parent: null, before: null});
const place = (ref: string, before: string | null, parent: string | null = null): Edit => ({do: 'move', ref, parent, before});

void test('rule: a line typed in many batches gives the words from before the first and those now; after a pause, the words as they stood in it', () => {
  const host = new Host();
  host.act(ann, line('a', '9:00 museum'));
  for (const words of [':00 museum', '1:00 museum', '10:00 museum']) host.type('a', words);
  assert.deepEqual(host.told('a', 1), ['9:00 museum', '10:00 museum']);
  const paused = host.head.revision;
  host.type('a', '10:00 museu', '', 2_000);
  host.type('a', '10:00 museums');
  assert.deepEqual([host.told('a', paused), host.told('a', 1), host.told('a', host.head.revision)], [['10:00 museum', '10:00 museums'], ['9:00 museum', '10:00 museums'], ['10:00 museums', '10:00 museums']]);
  assert.equal(host.earlier.get('a ')?.length, 2, 'a row for each run, none for a batch in one');
});

void test('rule: with a revision in the middle of someone\'s typing the words are those from before it, also when an operation changed them afterwards', () => {
  const host = new Host();
  host.act(ann, line('a', 'one'));
  host.type('a', 'on');
  host.type('a', 'o');
  const middle = host.head.revision;
  host.type('a', 'other');
  assert.deepEqual(host.told('a', middle), ['one', 'other']);
  const typedOut = host.head.revision;
  host.act(bob, {do: 'text', ref: 'a', old: 'other', new: 'another'});
  assert.deepEqual([host.told('a', middle), host.told('a', typedOut)], [['one', 'another'], ['other', 'another']]);
  host.type('a', 'another one', '', 50);
  assert.deepEqual(host.told('a', typedOut + 1), ['another', 'another one'], 'typing after an operation is a run of its own');
  host.time -= 10_000;
  host.type('a', 'x', '', 0);
  assert.deepEqual(host.told('a', host.head.revision - 1), ['another one', 'x'], 'a clock that went back starts a run');
});

void test('rule: each block is told from its own revision; value, insert, remove, put back and undo give what was there and what is', () => {
  const host = new Host();
  host.act(ann, line('a', 'one'), line('b', 'two'), card('box'));
  const seats: Edit = {do: 'insert', block: {ref: 'seats', type: 'input', text: true, value: {holds: 'number', value: 2, unit: ''}}, words: {'': 'Seats'}, parent: null, before: null};
  host.act(ann, seats);
  host.act(ann, {do: 'value', ref: 'seats', field: 'value', value: 3});
  host.act(ann, {do: 'value', ref: 'seats', field: 'value', value: 4});
  assert.deepEqual([1, 2, 3, 4].map(since => (host.changed('seats', since).before?.value as {value?: unknown} | undefined)?.value), [undefined, 2, 3, 4]);
  assert.equal(host.changed('seats', 1).before, null, 'it was not there yet');
  host.type('b', 'two and more');
  const away = host.act(ann, {do: 'remove', ref: 'b'});
  assert.deepEqual([host.changed('b', 1), host.changed('b', 6)], [
    {ref: 'b', before: {type: 'text', value: {as: 'plain'}, words: {'': 'two'}, parent: null}, now: null, moved: false}, {ref: 'b', before: null, now: null, moved: false}]);
  host.act(ann, {do: 'undo', operation: away});
  assert.deepEqual([host.told('b', 1), host.told('b', 5), host.changed('b', 6).before], [['two', 'two and more'], ['two and more', 'two and more'], null]);
  assert.deepEqual([host.changed('nowhere', 0), host.changed('a', 1).moved], [{ref: 'nowhere', before: null, now: null, moved: false}, false]);
});

void test('rule: a line moved in its parent is moved and else alike; a neighbour, what stands in it, one whose move was undone and one moved before are not', () => {
  const host = new Host();
  host.act(ann, line('a', 'one'), line('b', 'two'), card('box'), line('in', 'inside', 'box'));
  host.act(ann, place('a', null));
  const {before, now, moved} = host.changed('a', 1);
  assert.deepEqual([moved, before], [true, now]);
  assert.deepEqual(['b', 'box', 'in'].map(ref => host.changed(ref, 1).moved), [false, false, false]);
  assert.equal(host.changed('a', 2).moved, false, 'moved before');
  const act = host.act(ann, place('box', 'b'));
  assert.deepEqual(['box', 'in'].map(ref => host.changed(ref, 2).moved), [true, false]);
  const back = host.act(ann, {do: 'undo', operation: act});
  assert.deepEqual([host.changed('box', 2).moved, host.changed('box', 3).moved], [false, true], 'undone; and the undo alone moved it');
  host.act(ann, {do: 'undo', operation: back});
  assert.equal(host.changed('box', 2).moved, true, 'redone');
  host.act(ann, {do: 'insert', block: {ref: 'h', type: 'text', text: true, value: {as: 'heading', level: 1}}, words: {'': 'H'}, parent: null, before: 'a'});
  host.act(ann, place('h', 'b'));
  assert.deepEqual(['h', 'a', 'b'].map(ref => host.changed(ref, 6).moved), [true, true, false], 'a heading takes its section');
});

void test('rule: any run of operations and typing is told as it was: exactly where nobody was typing, else from before that typing', () => {
  const seed = Number(process.env['SEED'] ?? Math.floor(Math.random() * 2 ** 31));
  let state = seed;
  const random = (below: number) => { state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0; return Math.floor(state / 2 ** 32 * below); };
  let looked = 0, inside = 0;
  for (let round = 0; round < 12; round++) {
    const host = new Host();
    host.act(ann, line('a', 'one'), line('b', ''), card('box'), line('c', 'three', 'box'));
    let made = 0;
    while (host.head.revision < 60) {
      host.time += [0, 300, 1_999, 2_000, 5_000][random(5)] ?? 0;
      if (random(12) === 0) host.time -= 3_000;
      const refs = host.order, ref = refs[random(refs.length)] ?? 'a', block = host.blocks[ref], text = host.words(ref, '');
      const what = random(9);
      if (what < 5 && block !== undefined) host.type(ref, random(4) === 0 ? '' : `${text}${String(random(10))}`, '', 0);
      else if (what === 5 && text !== '') host.try(bob, [{do: 'text', ref, old: text, new: `(${text})`}]);
      else if (what === 6) host.try(ann, [random(2) === 0 ? line(`n${String(made++)}`, random(2) === 0 ? '' : 'new') : {do: 'remove', ref}]);
      else if (what === 7) host.try(ann, [place(ref, null, random(3) === 0 && ref !== 'box' && host.blocks['box'] !== undefined ? 'box' : null)]);
      else if (what === 8) host.try(ann, [{do: 'undo', operation: `op${String(1 + random(host.head.revision))}`}]);
      if (host.order.length === 0) host.act(ann, line(`n${String(made++)}`, 'again'));
    }
    const last = host.head.revision;
    for (const ref of new Set(host.record.flatMap(there => Object.keys(there)))) for (let since = 0; since <= last; since++) {
      const said = host.changed(ref, since), was = host.record[since]?.[ref] ?? null, why = `seed ${String(seed)}, round ${String(round)}, ${ref} since ${String(since)}`;
      assert.deepEqual(said.now, host.record[last]?.[ref] ?? null, why);
      looked++;
      if (was === null || said.before === null) { assert.equal(said.before, was, why); continue; }
      // The batches of the run that `since` stands in, when it goes on after it: each less than two seconds after the last, no operation between.
      const batches = host.typing.get(`${ref} `) ?? [], next = batches.findIndex(({revision}) => revision > since), changes = host.acts.filter(({changed}) => changed.some(one => one.ref === ref && one.slots.includes(''))).map(({revision}) => revision);
      let first = next;
      while (first > 0) {
        const [one, two] = [batches[first - 1], batches[first]];
        if (one === undefined || two === undefined || two.time < one.time || two.time - one.time >= 2_000 || changes.some(revision => revision > one.revision && revision < two.revision)) break;
        first--;
      }
      const began = first >= 0 && first < next ? batches[first]?.revision : undefined;
      const words = began === undefined ? was.words : host.record[began - 1]?.[ref]?.words ?? was.words;
      if (began !== undefined) inside++;
      assert.deepEqual(said.before, {...was, words}, why);
    }
  }
  assert.ok(looked > 1_000 && inside > 20, `${String(looked)} looks, ${String(inside)} inside typing`);
});

void test('rule: a removed block is one entry with all that went inside it, in reading order with its words; what was removed before on its own is an entry of its own, also after an undo and a redo', () => {
  const host = new Host();
  const put = (ref: string, type: 'group' | 'items' | 'item' | 'text', value: object, words: Record<string, string>, parent: string | null = null) =>
    ({do: 'insert', block: {ref, type, text: '' in words, value}, words, parent, before: null}) as Edit;
  host.act(ann,
    put('costs', 'items', {show: 'table', fields: [{id: 'price', holds: 'words'}]}, {'': '', names: '', 'field:price': 'Price'}),
    put('z-row', 'item', {fields: {}}, {'': 'Flight', 'cell:price': '400'}, 'costs'), put('a-row', 'item', {fields: {}}, {'': 'Hotel', 'cell:price': '900'}, 'costs'),
    put('days', 'group', {as: 'tabs'}, {}), put('mon', 'group', {as: 'tab'}, {'': 'Monday'}, 'days'), line('tram', 'Tram 28', 'mon'), line('fado', 'Fado', 'mon'),
    put('h', 'text', {as: 'heading', level: 1}, {'': 'Later'}), line('under', 'its section'));
  host.act(ann, {do: 'remove', ref: 'costs'});
  const costs = ['costs', [['z-row', 'item', 'costs', 'Flight', '400'], ['a-row', 'item', 'costs', 'Hotel', '900']]];
  assert.deepEqual(host.removed(), [costs]);
  host.act(ann, {do: 'keep', ref: 'fado', keep: 'words'});
  assert.match(host.try(ann, [{do: 'remove', ref: 'days'}]) ?? '', /fado is kept/);
  host.act(ann, {do: 'keep', ref: 'fado', keep: null});
  host.act(ann, {do: 'remove', ref: 'tram'});
  const act = host.act(ann, {do: 'remove', ref: 'days'});
  const days = ['days', [['mon', 'group', 'days', 'Monday'], ['fado', 'text', 'mon', 'Fado']]];
  assert.deepEqual(host.removed(), [days, ['tram', []], costs]);
  const back = host.act(ann, {do: 'undo', operation: act});
  assert.deepEqual(host.removed(), [['tram', []], costs]);
  host.act(ann, {do: 'undo', operation: back});
  assert.deepEqual(host.removed(), [days, ['tram', []], costs], 'the redo is one entry again');
  host.act(ann, {do: 'remove', ref: 'h'});
  assert.deepEqual([host.removed()[0], host.order], [['h', []], ['under']], 'a heading goes alone, its section stays');
  host.act(ann, {do: 'putBack', ref: 'costs'});
  assert.deepEqual(host.removed().map(([ref]) => ref), ['h', 'days', 'tram']);
});
