// What stood on a live surface before a change, at the module's own interface: the rows a host saves in, a block at a
// revision and now out. Checked against a plain record of every state the surface was ever in.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import type {InputBlock} from '../../roam-plugin-exosurface/editor/blocks.ts';
import {changedSince, earlierWords, latestRound, readsOn, removedBlocks, roundBlocks, type EarlierWords, type Rewording} from '../legacy/surface/src/live-before.ts';
import {apply, readSurface, typed, type Block, type Edit, type OperationRow, type RemovedRow} from '../legacy/surface/src/live-document.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const bob: Author = {kind: 'person', person: 'p2', name: 'Bob'};
const exo: Author = {kind: 'exo', session: 's1'};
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
  /** Takes the edits, or answers why not. An operation of Exo's is of the round and cause in `as`. */
  try(author: Author, edits: Edit[], as: {round?: number; cause?: string} = {}): string | null {
    const read = readSurface({head: this.head.revision === 0 ? undefined : this.head, order: this.order, blocks: Object.values(this.blocks)});
    assert.ok(read.ok);
    const [first] = edits, rounds = first?.do === 'undo' && 'rounds' in first ? first.rounds : null, by = first?.do === 'undo' && 'operation' in first ? first.operation : first?.do === 'putBack' ? this.gone.get(first.ref)?.operation : undefined, act = this.acts.find(({id}) => id === by) ?? null;
    const outcome = apply(read.surface, {id: `op${String(this.head.revision + 1)}`, author, time: 'now', seen: this.head.revision, edits, ...as},
      {before: null, used: ref => this.gone.has(ref), removed: ref => this.gone.get(ref) ?? null, cut: null, act, later: this.acts.filter(({revision}) => revision >= (rounds === null ? (act?.revision ?? 0) + 1 : this.#firstOf(rounds)))}, (ref, slot) => this.words(ref, slot));
    if (!outcome.ok) return outcome.say;
    const {save} = outcome;
    assert.ok(save);
    this.head = save.head;
    if (save.order !== null) this.order = save.order;
    for (const row of save.removed) { this.gone.set(row.ref, structuredClone(row)); Reflect.deleteProperty(this.blocks, row.ref); }
    for (const ref of save.back) this.gone.delete(ref);
    for (const block of save.blocks) this.blocks[block.ref] = structuredClone(block);
    const texts = new Map(save.words.map(({ref, slot, text}) => [`${ref} ${slot}`, {ref, slot, text}]));
    // First words are in `save.words` already.
    for (const edit of edits) if (edit.do === 'text' && edit.old !== '') {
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
  #firstOf(rounds: readonly number[]) { return this.acts.find(({round}) => round !== null && rounds.includes(round))?.revision ?? Infinity; }
  /** An act of Exo's in `round`, for `cause`. */
  exo(round: number, cause: string | null, ...edits: Edit[]): string {
    assert.equal(this.try(exo, edits, {round, ...cause === null ? {} : {cause}}), null);
    return `op${String(this.head.revision)}`;
  }
  /** What the page is told of Exo's latest round, or of all it did for `cause`. */
  round(cause?: string) {
    const read = readSurface({head: this.head, order: this.order, blocks: Object.values(this.blocks)}), latest = latestRound(this.acts, cause);
    assert.ok(read.ok);
    return latest && {rounds: latest.rounds, blocks: roundBlocks(read.surface, latest, ref => this.gone.get(ref), ref => slot => ({last: this.texts.get(`${ref} ${slot}`), earlier: this.earlier.get(`${ref} ${slot}`) ?? []}))};
  }
  /** All that Exo did for `cause`: the rounds it did it in, and the blocks in short, as `did` has them. */
  response(cause: string) {
    const read = readSurface({head: this.head, order: this.order, blocks: Object.values(this.blocks)}), its = latestRound(this.acts, cause);
    assert.ok(read.ok);
    const blocks = its === null ? [] : roundBlocks(read.surface, its, ref => this.gone.get(ref), ref => slot => ({last: this.texts.get(`${ref} ${slot}`), earlier: this.earlier.get(`${ref} ${slot}`) ?? []}));
    return {rounds: its?.rounds ?? [], did: Object.fromEntries(blocks.map(({ref, before, after}) => [ref, [before?.words[''] ?? null, after?.words[''] ?? null]]))};
  }
  /** Takes back all that Exo did for `cause`. */
  unanswer(author: Author, cause: string): string | null {
    const {rounds, did} = this.response(cause);
    return this.try(author, [{do: 'undo', rounds, refs: Object.keys(did), cause}]);
  }
  /** The latest round's blocks in short: what each said before and after, and what else was done. */
  did() {
    return Object.fromEntries((this.round()?.blocks ?? []).map(({ref, before, after, moved, place: at}) =>
      [ref, [before?.words[''] ?? null, after?.words[''] ?? null, ...moved ? ['moved'] : [], ...at === null ? [] : [`${String(at.parent)}/${String(at.before)}`]]]));
  }
  /** Takes back what the latest round did to `refs`; without any, to all it is told of. */
  back(author: Author, ...refs: string[]): string | null {
    const {rounds, blocks} = this.round() ?? {rounds: [], blocks: []};
    return this.try(author, [{do: 'undo', rounds, refs: refs.length > 0 ? refs : blocks.map(({ref}) => ref)}]);
  }
  /** Every block with its words, in reading order. */
  get shown() { return this.order.map(ref => [ref, this.record[this.head.revision]?.[ref]]); }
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

void test('rule: a removal and a return end a run of typing: typed, removed, put back and typed again within two seconds, the words are those from just before the removal or from after the return', () => {
  for (const back of [{do: 'putBack', ref: 'a'}, {do: 'undo', operation: 'op4'}] satisfies Edit[]) {
    const host = new Host();
    host.act(ann, line('a', 'one'), line('b', 'two'));
    host.type('a', 'one,');
    host.type('a', 'one, two');
    host.act(ann, {do: 'remove', ref: 'a'});
    host.act(ann, back);
    host.type('a', 'one, two,');
    host.type('a', 'one, two, three');
    const now = 'one, two, three';
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(since => host.told('a', since)),
      [['one', now], ['one', now], ['one, two', now], [undefined, now], ['one, two', now], ['one, two', now], [now, now]], back.do);
  }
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

const anyRun = (seed: number) => {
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
      // The batches of the run that `since` stands in, when it goes on after it: each less than two seconds after the last, no operation
      // on its words between, nor its removal or return.
      const batches = host.typing.get(`${ref} `) ?? [], next = batches.findIndex(({revision}) => revision > since), changes = host.acts.filter(({changed}) => changed.some(one => one.ref === ref && (one.slots.includes('') || one.place === 'removed' || one.place === 'made'))).map(({revision}) => revision);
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
  assert.ok(looked > 1_000 && inside > 20, `seed ${String(seed)}: ${String(looked)} looks, ${String(inside)} inside typing`);
};
// The first three have a line typed in, removed, put back and typed in again within two seconds. Another seed by hand: SEED=n.
void test('rule: any run of operations and typing is told as it was: exactly where nobody was typing, else from before that typing', t => {
  const byHand = process.env['SEED'], seeds = byHand === undefined ? [388_076_514, 126_717, 1_267_053, 1, 2, 3] : [Number(byHand)];
  t.diagnostic(`seeds ${seeds.join(', ')}`);
  for (const seed of seeds) anyRun(seed);
});

void test('rule: a reason saved as anything but words is none', () => {
  const host = new Host();
  assert.equal(host.act(ann, line('a', 'one')), 'op1');
  host.exo(2, null, {do: 'text', ref: 'a', old: 'one', new: '1'});
  for (const [saved, why] of [['Shorter', 'Shorter'], [7, undefined], [{}, undefined], [null, undefined]] as const) {
    Object.assign(host.acts[1] ?? {}, {why: saved});
    assert.deepEqual(host.round()?.blocks.map(one => [one.ref, one.why]), [['a', why]]);
  }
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

const text = (ref: string, old: string, now: string): Edit => ({do: 'text', ref, old, new: now});
const take = (ref: string): Edit => ({do: 'remove', ref});
/** Three lines and a card with one in it. */
const day = () => {
  const host = new Host();
  host.act(ann, line('a', 'one'), line('b', 'two'), line('c', 'three'), card('box'), line('in', 'inside', 'box'));
  return host;
};

void test('rule: the latest round is the newest one of Exo\'s that changed the surface, with every round of the same cause; one without a cause stands alone', () => {
  const host = day();
  assert.equal(host.round(), null);
  host.exo(1, 'ask', text('a', 'one', '1'));
  host.exo(5, 'ask', text('b', 'two', '2'));
  host.act(ann, text('c', 'three', '3'));
  assert.deepEqual([host.round()?.rounds, host.did()], [[1, 5], {a: ['one', '1'], b: ['two', '2']}]);
  host.exo(9, null, text('c', '3', 'III'));
  assert.deepEqual([host.round()?.rounds, host.did()], [[9], {c: ['3', 'III']}]);
  host.exo(12, null, text('a', '1', 'I'));
  assert.deepEqual(host.round()?.rounds, [12]);
  host.exo(12, null, line('new', 'more'));
  assert.deepEqual(host.did(), {a: ['1', 'I'], new: [null, 'more']}, 'the same round goes on');
});

void test('rule: a round shares each cause its operations name, also with one that has others after it, and what those others did is not told as its own', () => {
  const host = day();
  host.exo(1, 'ask', text('a', 'one', '1'));
  host.exo(3, 'mail', text('b', 'two', '2'));
  host.exo(5, 'other', text('c', 'three', '3'));
  host.exo(7, 'call', line('new', 'more'));
  host.exo(7, 'ask', line('last', 'most'));
  assert.deepEqual([host.round()?.rounds, host.did()], [[1, 7], {a: ['one', '1'], new: [null, 'more'], last: [null, 'most']}]);
  host.exo(7, 'mail', text('last', 'most', 'all'));
  assert.deepEqual([host.round()?.rounds, Object.keys(host.did())], [[1, 3, 7], ['a', 'b', 'new', 'last']]);
  host.exo(9, 'call', text('new', 'more', 'less'));
  assert.deepEqual(host.round()?.rounds, [7, 9], 'what round 7 alone shares with another is not of round 9');
  assert.equal(host.back(ann), null);
  assert.deepEqual([host.words('a', ''), host.words('b', ''), host.words('c', ''), host.order.includes('last')], ['1', '2', '3', false]);
});

void test('rule: all that Exo did for one cause is one response, in whichever rounds, and goes back whole while the others stay, also under later rounds', () => {
  const host = day();
  host.exo(1, 'lunch', text('a', 'one', 'uno'));
  host.exo(1, 'tram', text('b', 'two', 'due'), line('new', 'more'));
  host.exo(1, null, line('own', 'by itself'));
  host.exo(3, 'lunch', take('box'));
  host.exo(5, 'other', text('c', 'three', 'tre'));
  assert.deepEqual(host.response('lunch'), {rounds: [1, 3], did: {a: ['one', 'uno'], box: ['', null]}});
  assert.deepEqual(host.response('tram'), {rounds: [1], did: {b: ['two', 'due'], new: [null, 'more']}});
  assert.deepEqual(host.response('never'), {rounds: [], did: {}});
  assert.equal(host.unanswer(ann, 'lunch'), null);
  assert.deepEqual([host.order.join(' '), host.words('a', ''), host.words('b', ''), host.words('c', '')], ['a b c box in new own', 'one', 'due', 'tre']);
  assert.deepEqual([host.response('lunch').did, host.response('tram').did], [{}, {b: ['two', 'due'], new: [null, 'more']}]);
  const id = `op${String(host.head.revision)}`;
  host.act(ann, {do: 'undo', operation: id});
  assert.deepEqual(host.response('lunch').did, {a: ['one', 'uno'], box: ['', null]}, 'one undo brings all of it back');
});

void test('rule: each response has the reasons given for its own cause; the round has the last act\'s, and the one before once that is taken back', () => {
  const host = day(), why = (cause?: string) => Object.fromEntries((host.round(cause)?.blocks ?? []).map(one => [one.ref, [one.why, one.whyMoved]]));
  const because = (reason: string) => { Object.assign(host.acts.at(-1) ?? {}, {why: reason}); };
  host.exo(1, 'lunch', text('a', 'one', 'uno'));
  because('In Italian');
  host.exo(1, 'tram', text('a', 'uno', 'eins'));
  host.exo(1, 'tram', take('c'));
  because('It rains');
  assert.deepEqual([why('lunch'), why('tram'), why()], [{a: ['In Italian', undefined]}, {a: [undefined, undefined], c: ['It rains', undefined]}, {a: [undefined, undefined], c: ['It rains', undefined]}]);
  assert.equal(host.unanswer(ann, 'tram'), null);
  assert.deepEqual([why('lunch'), why('tram'), why()], [{a: ['In Italian', undefined]}, {}, {a: ['In Italian', undefined]}]);
});

void test('rule: a response is taken back all or none: not when a person, or Exo for another cause, changed one of its blocks since', () => {
  const host = day();
  host.exo(1, 'lunch', text('a', 'one', 'uno'), text('b', 'two', 'due'));
  host.exo(1, 'tram', text('b', 'due', 'zwei'));
  assert.match(host.unanswer(ann, 'lunch') ?? '', /b was changed since/);
  assert.equal(host.words('a', ''), 'uno');
  assert.equal(host.unanswer(ann, 'tram'), null);
  host.type('a', 'uno, due');
  assert.match(host.unanswer(ann, 'lunch') ?? '', /a was changed since/);
  assert.deepEqual([host.words('a', ''), host.words('b', '')], ['uno, due', 'due']);
});

void test('rule: of a long past a host reads back no further than the rounds asked for, and those that share a cause also with others between', () => {
  const act = (revision: number, round: number | null, cause: string | null = null): OperationRow => ({author: round === null ? ann : exo, id: String(revision), time: 'now', seen: 0, revision, undoes: null, version: null, round, cause, changed: []});
  const past = Array.from({length: 10_000}, (_, at) => at % 3 === 0 ? act(at + 1, null) : act(at + 1, at, `c${String(at)}`));
  const read = (acts: readonly OperationRow[], rounds?: readonly number[]) => {
    const on = readsOn(rounds), back = [...acts].reverse(), stop = back.findIndex(one => !on(one));
    return (stop < 0 ? back : back.slice(0, stop + 1)).reverse();
  };
  const acts = [...past, act(10_001, 20_000), act(10_002, 20_000, 'ask'), ...past.slice(0, 100).map((one, at) => ({...one, revision: 10_003 + at})), act(10_103, 20_200, 'ask'), act(10_104, null)];
  const latest = read(acts);
  assert.deepEqual(latestRound(latest)?.rounds, [20_000, 20_200]);
  assert.deepEqual(latestRound(latest), latestRound(acts), 'the same as from the whole past');
  assert.ok(latest.length < 1_000, String(latest.length));
  assert.equal(read(acts, [5_000]).some(({round}) => round === 5_000), true, 'one asked for by name is found however old');
  assert.ok(read(acts, [20_000]).length < 1_000);
});

void test('rule: a round is told as each block was before its first act on it and as its last one left it, with where a removed one would stand', () => {
  const host = day();
  host.exo(1, 'ask', text('a', 'one', 'uno'), take('b'), place('c', 'a'), line('new', 'more'));
  host.type('new', 'more and more');
  host.exo(1, 'ask', text('a', 'uno', 'eins'), take('box'));
  host.type('a', 'eins, zwei');
  assert.deepEqual(host.did(), {c: ['three', 'three', 'moved'], a: ['one', 'eins'], new: [null, 'more'], b: ['two', null, 'null/new'], box: ['', null, 'null/new']});
  host.act(ann, {do: 'putBack', ref: 'box'});
  host.act(ann, take('new'), place('c', null));
  assert.deepEqual(host.did(), {a: ['one', 'eins'], b: ['two', null, 'null/null']}, 'put back, removed again and moved by a person: no more Exo\'s doing');
  host.act(ann, take('box'));
  assert.deepEqual(Object.keys(host.did()), ['a', 'b'], 'it is Ann who removed the box now');
  assert.match(host.back(ann, 'box') ?? '', /Exo did nothing to the block box then, or someone removed it/);
  host.act(ann, {do: 'putBack', ref: 'b'});
  assert.deepEqual(host.order, ['a', 'c', 'b'], 'a removed block is told to stand where putting it back sets it');
});

void test('rule: a line that Exo moved and a person moved again since is not told as moved by Exo, whatever Exo did to it after; one that Exo then moved once more is', () => {
  const host = day(), did = () => (host.round()?.blocks ?? []).map(({ref, moved, after}) => [ref, moved, after?.priority]);
  host.exo(1, 'ask', place('a', null));
  host.act(ann, place('a', 'c'));
  host.exo(1, 'ask', {do: 'priority', ref: 'a', priority: 'high'});
  assert.deepEqual(did(), [['a', false, 'high']]);
  host.exo(1, 'ask', place('a', null));
  assert.deepEqual(did(), [['a', true, 'high']]);
});

void test('rule: when Exo keeps, ranks or moves a line after a person changed its contents, the round is told with the contents Exo itself left, so theirs are not its change, and they stay when it is taken back', () => {
  const time = (value: string, seen?: number): Edit => ({do: 'value', ref: 'at', field: 'value', value, ...seen === undefined ? {} : {seen}});
  const words = (state: Told | undefined) => [state?.words[''], (state?.value as {value?: unknown} | undefined)?.value].join(' ');
  /** What the round is told to have found in the line and left there, and whether it moved it. */
  const did = (host: Host) => (host.round()?.blocks ?? []).map(({before, after, moved}) => [words(before), words(after), moved]);
  const start = () => {
    const host = day();
    host.act(ann, {do: 'insert', block: {ref: 'at', type: 'input', text: true, value: {holds: 'time', value: '09:00'}}, words: {'': 'Museum'}, parent: null, before: null});
    return host;
  };
  for (const edit of [{do: 'keep', ref: 'at', keep: 'words'}, {do: 'priority', ref: 'at', priority: 'high'}, place('at', 'a')] satisfies Edit[]) {
    const isMove = edit.do === 'move';
    for (const hers of ['value', 'words'] as const) {
      const host = start(), seen = host.head.revision;
      host.exo(1, 'ask', hers === 'value' ? time('10:00') : text('at', 'Museum', 'The museum'));
      if (hers === 'value') host.act(ann, time('11:00', seen)); else host.type('at', 'My museum');
      host.exo(1, 'ask', edit);
      assert.deepEqual(did(host), [['Museum 09:00', hers === 'value' ? 'Museum 10:00' : 'The museum 09:00', isMove]], `${hers}, ${edit.do}`);
      assert.equal(host.back(ann, 'at'), null);
      const at = host.blocks['at'];
      assert.deepEqual([host.order.at(-1), at?.keep, at?.priority, at?.value['value'], host.words('at', '')], ['at', null, null, ...hers === 'value' ? ['11:00', 'Museum'] : ['09:00', 'My museum']]);
    }
    const host = start();
    host.exo(1, 'ask', edit);
    host.act(ann, time('11:00'));
    host.exo(1, 'ask', {do: 'priority', ref: 'at', priority: 'low'});
    assert.deepEqual(did(host), [['Museum 09:00', 'Museum 09:00', isMove]], `only ${edit.do}`);
    host.exo(1, 'ask', time('12:00'));
    assert.deepEqual(did(host), [['Museum 09:00', 'Museum 12:00', isMove]], 'changed after the person did');
  }
});

void test('rule: of a line that Exo changed in several ways, what a person changed again stays theirs and the rest goes back; so in a whole round too, and with one undo it is all there again, with a redo gone again', () => {
  const high: Edit = {do: 'priority', ref: 'a', priority: 'high'};
  const type = (host: Host) => { host.type('a', 'mine'); }, moves = (host: Host) => host.act(ann, place('a', 'c'));
  for (const [first, hers, then, left] of [
    [text('a', 'one', 'uno'), type, place('a', null), 'a mine,b two,c three,box ,in inside'],
    [text('a', 'one', 'uno'), type, high, 'a mine,b two,c three,box ,in inside'],
    [place('a', null), moves, high, 'b two,a one,c three,box ,in inside'],
    [place('a', null), moves, text('a', 'one', 'uno'), 'b two,a one,c three,box ,in inside'],
  ] as const) for (const isWhole of [false, true]) {
    const host = day(), now = () => host.order.map(ref => `${ref} ${host.words(ref, '')}`).join();
    host.exo(1, 'ask', first, text('b', 'two', 'due'));
    hers(host);
    host.exo(1, 'ask', then);
    const {shown} = host, undoLast = () => host.act(bob, {do: 'undo', operation: `op${String(host.head.revision)}`});
    assert.equal(host.back(bob, ...isWhole ? [] : ['a']), null, left);
    const without = [host.shown, host.did()];
    assert.deepEqual([now(), host.blocks['a']?.priority, Object.keys(host.did())], [isWhole ? left : left.replace('two', 'due'), null, isWhole ? [] : ['b']]);
    undoLast();
    assert.deepEqual(host.shown, shown);
    undoLast();
    assert.deepEqual([host.shown, host.did()], without, 'redo');
  }
});

void test('rule: what Exo made and took away, or changed and put back in its round, is no change', () => {
  const host = day();
  host.exo(1, 'ask', line('new', 'more'), text('b', 'two', '2'));
  const act = host.exo(1, 'ask', text('a', 'one', '1'), place('c', 'a'));
  host.exo(1, 'ask', {do: 'undo', operation: act});
  host.exo(1, 'ask', take('new'));
  host.exo(1, 'ask', text('b', '2', 'two'));
  assert.deepEqual(host.did(), {});
});

void test('rule: a time that Exo sets on a line is told with the label a person gave it before that, not with an older one of Exo\'s; one it made itself is told as it left it', () => {
  const time = (value: string): Edit => ({do: 'value', ref: 'at', field: 'value', value});
  const did = (host: Host) => host.round()?.blocks.map(({before, after}) => [before, after].map(one => one && [one.words[''], one.value['value']]));
  const at: Edit = {do: 'insert', block: {ref: 'at', type: 'input', text: true, value: {holds: 'time', value: '09:00'}}, words: {'': 'Museum'}, parent: null, before: null};
  const host = day();
  host.act(ann, at);
  host.exo(1, 'ask', text('at', 'Museum', 'The museum'));
  host.type('at', 'My museum');
  host.exo(1, 'ask', time('10:00'));
  assert.deepEqual(did(host), [[['My museum', '09:00'], ['My museum', '10:00']]]);
  host.type('at', 'Our museum', '', 5_000);
  assert.deepEqual(did(host), [[['My museum', '09:00'], ['My museum', '10:00']]], 'what she types after it is not Exo\'s');
  const made = day();
  made.exo(1, 'ask', at);
  made.type('at', 'My museum');
  made.exo(1, 'ask', time('10:00'));
  assert.deepEqual(did(made), [[null, ['Museum', '10:00']]]);
});

void test('rule: a response counts and takes back only what still stands of it: a line whose time, amount, cell or priority is all that Exo changed and that someone else set since is none of it', () => {
  const at = (ref: string, field: string, value: Extract<Edit, {do: 'value'}>['value'], seen?: number): Edit => ({do: 'value', ref, field, ...value === undefined ? {} : {value}, ...seen === undefined ? {} : {seen}});
  const input = (ref: string, value: InputBlock['value']): Edit => ({do: 'insert', block: {ref, type: 'input', text: true, value}, words: {'': ref}, parent: null, before: null});
  const start = () => {
    const host = day();
    host.act(ann, input('time', {holds: 'time', value: '09:00'}), input('cost', {holds: 'number', value: 200, unit: '$', as: '$200.00'}),
      {do: 'insert', block: {ref: 'plan', type: 'items', text: true, value: {show: 'timeline', fields: [{id: 'at', holds: 'time'}, {id: 'is', holds: 'state'}]}}, words: {'': '', names: '', 'field:at': '', 'field:is': ''}, parent: null, before: null},
      {do: 'insert', block: {ref: 'step', type: 'item', text: true, value: {fields: {at: {time: '09:00'}}}}, words: {'': 'step'}, parent: 'plan', before: null});
    return host;
  };
  const high: Edit = {do: 'priority', ref: 'a', priority: 'high'}, low: Edit = {do: 'priority', ref: 'a', priority: 'low'};
  for (const [ref, its, hers] of [
    ['time', at('time', 'value', '10:00'), (seen: number) => at('time', 'value', '11:00', seen)], ['cost', at('cost', 'value', 180), (seen: number) => at('cost', 'value', 240, seen)],
    ['step', at('step', 'cell:at', {time: '10:00'}), (seen: number) => at('step', 'cell:at', {time: '11:00'}, seen)], ['a', low, (seen: number) => ({...high, seen})],
  ] as const) {
    const host = start(), seen = host.head.revision, refs = () => [host.did(), host.response('lunch').did].map(did => Object.keys(did));
    host.exo(1, 'lunch', its);
    assert.deepEqual(refs(), [[ref], [ref]]);
    const act = host.act(ann, hers(seen));
    assert.deepEqual(refs(), [[], []], `nothing of it stands: ${ref}`);
    host.act(ann, {do: 'undo', operation: act});
    assert.deepEqual(refs(), [[ref], [ref]], 'and it stands again once theirs is undone');
  }
  const host = start(), seen = host.head.revision;
  host.exo(1, 'lunch', at('time', 'value', '10:00'), at('step', 'cell:at', {time: '10:00'}), at('step', 'cell:is', {state: 'next'}), text('b', 'two', 'due'));
  host.act(ann, at('time', 'value', '11:00', seen), at('step', 'cell:at', {time: '11:00'}, seen));
  assert.deepEqual(Object.keys(host.response('lunch').did), ['b', 'step'], 'what else it did to a line still counts');
  assert.equal(host.unanswer(ann, 'lunch'), null);
  assert.deepEqual([host.words('b', ''), host.blocks['time']?.value['value'], host.blocks['step']?.value['fields']], ['two', '11:00', {at: {time: '11:00'}}]);
});

void test('rule: a person takes back one block of a round, all its acts on it and nothing else, and takes that back again', () => {
  const host = day();
  host.exo(1, 'ask', text('a', 'one', 'uno'), text('b', 'two', 'due'), place('a', null));
  host.act(bob, text('c', 'three', 'tre'));
  host.exo(5, 'ask', text('a', 'uno', 'eins'));
  const {shown} = host, told = host.round();
  assert.equal(host.back(ann, 'a'), null);
  assert.deepEqual([host.order, host.words('a', ''), host.words('b', ''), host.words('c', '')], [['a', 'b', 'c', 'box', 'in'], 'one', 'due', 'tre']);
  assert.deepEqual(host.did(), {b: ['two', 'due']});
  host.act(ann, {do: 'undo', operation: `op${String(host.head.revision)}`});
  assert.deepEqual([host.shown, host.round()], [shown, told], 'the round\'s work is back');
});

void test('rule: a round\'s removal comes back whole, and a heading\'s section with it', () => {
  const host = day();
  host.exo(1, 'ask', take('box'), take('b'));
  assert.match(host.back(ann, 'in') ?? '', /in was removed with box/);
  assert.equal(host.back(ann, 'box'), null);
  assert.deepEqual(host.order, ['a', 'c', 'box', 'in']);
  assert.equal(host.back(ann, 'b'), null);
  assert.deepEqual(host.order, ['a', 'b', 'c', 'box', 'in']);
  host.act(ann, {do: 'insert', block: {ref: 'h', type: 'text', text: true, value: {as: 'heading', level: 1}}, words: {'': 'H'}, parent: null, before: 'b'});
  host.exo(2, 'more', place('h', 'a'));
  assert.deepEqual([host.order, Object.keys(host.did())], [['h', 'b', 'c', 'box', 'in', 'a'], ['h', 'b', 'c', 'box']]);
  assert.equal(host.back(ann), null);
  assert.deepEqual(host.order, ['a', 'h', 'b', 'c', 'box', 'in']);
});

void test('rule: a person\'s part is never taken back with a round: words typed after it or between its acts, a value set, a move, a line put inside, a Keep', () => {
  const refused = (why: RegExp, ref: string, ...steps: ((host: Host) => unknown)[]) => {
    const host = day();
    for (const step of steps) step(host);
    const {shown} = host;
    assert.match(host.back(bob, ref) ?? 'taken', why);
    assert.deepEqual(host.shown, shown);
  };
  const changes = (host: Host) => host.exo(1, 'ask', text('a', 'one', 'uno'));
  refused(/a was changed since/, 'a', changes, host => { host.type('a', 'uno!'); });
  refused(/a was changed since/, 'a', changes, host => { host.type('a', 'uno, two'); }, host => host.exo(1, 'ask', text('a', 'uno', 'eins')));
  refused(/a was changed since/, 'a', changes, host => { host.type('a', 'uno, two'); }, host => host.exo(1, 'ask', text('a', 'uno, two', 'eins')));
  refused(/a was moved by someone else since/, 'a', host => host.exo(1, 'ask', place('a', null)), host => host.act(ann, place('a', 'c')));
  refused(/new holds mine now/, 'new', host => host.exo(1, 'ask', {...card('new')}), host => host.act(ann, line('mine', 'mine', 'new')));
  refused(/new was changed since/, 'new', host => host.exo(1, 'ask', line('new', 'more')), host => { host.type('new', 'more of mine'); });
  refused(/new is kept/, 'new', host => host.exo(1, 'ask', line('new', 'more')), host => host.act(ann, {do: 'keep', ref: 'new', keep: 'words'}));
  const seats = (value: number): Edit => ({do: 'value', ref: 'seats', field: 'value', value});
  const put: Edit = {do: 'insert', block: {ref: 'seats', type: 'input', text: true, value: {holds: 'number', value: 2, unit: ''}}, words: {'': 'Seats'}, parent: null, before: null};
  refused(/seats was changed by someone else since/, 'seats', host => host.act(ann, put), host => host.exo(1, 'ask', seats(3)), host => host.act(ann, seats(4)), host => host.exo(1, 'ask', seats(5)));
});

void test('rule: the first words Exo gives an empty line go with its round and the line stays; words someone typed on in it stay too', () => {
  for (const empty of [(host: Host) => { host.act(ann, line('new', '')); }, (host: Host) => { host.act(ann, line('new', 'x')); host.type('new', ''); }]) {
    const host = day();
    empty(host);
    const {shown} = host;
    host.exo(1, 'ask', text('new', '', 'Tram 28'));
    const given = host.shown;
    assert.deepEqual(host.did(), {new: ['', 'Tram 28']});
    assert.equal(host.back(ann), null);
    assert.deepEqual([host.shown, host.did()], [shown, {}]);
    host.act(ann, {do: 'undo', operation: `op${String(host.head.revision)}`});
    assert.deepEqual(host.shown, given);
    host.type('new', 'Tram 28 at ten');
    const typedOn = host.shown;
    assert.match(host.back(ann) ?? 'taken', /new was changed since/);
    assert.deepEqual(host.shown, typedOn);
  }
});

void test('rule: what a round wrote in the open line of a kept group is taken back alone, and the group stays, also when it was moved since; a round that kept blocks as one gives that back too', () => {
  const host = new Host(), keeps = () => host.order.map(ref => host.blocks[ref]?.keep?.group !== undefined).join();
  host.act(ann, ...['a', 'b', 'c', 'd', 'e'].map(ref => line(ref, ref === 'b' ? '' : ref)));
  host.act(ann, {do: 'keep', ref: 'a', keep: 'words', with: ['b', 'c']});
  host.exo(1, 'ask', {do: 'text', ref: 'b', old: '', new: 'dinner'});
  host.act(bob, place('a', null));
  assert.deepEqual([host.order.join(' '), host.did()], ['d e a b c', {b: ['', 'dinner']}]);
  assert.equal(host.back(ann), null);
  assert.deepEqual([host.words('b', ''), host.blocks['b']?.keep?.open, keeps()], ['', 'always', 'false,false,true,true,true']);
  host.exo(2, 'more', {do: 'keep', ref: 'd', keep: 'words', with: ['e']}, {do: 'priority', ref: 'd', priority: 'high'}, line('new', 'new'));
  assert.deepEqual(host.did(), {d: ['d', 'd'], e: ['e', 'e'], new: [null, 'new']}, 'what is only kept is told too, with the same words');
  assert.equal(host.back(ann, 'd', 'e', 'new'), null);
  assert.equal(keeps(), 'false,false,true,true,true');
});

void test('rule: a block of a group that Exo ended and removed in one round comes back without that group when it alone is taken back', () => {
  const host = new Host();
  host.act(ann, line('a', 'one'), line('b', 'two'), line('c', 'three'));
  host.exo(1, 'ask', {do: 'keep', ref: 'a', keep: 'words', with: ['b']});
  host.exo(2, 'more', {do: 'keep', ref: 'a', keep: null}, take('b'), text('c', 'three', 'drei'));
  assert.equal(host.back(ann, 'b'), null);
  assert.deepEqual([host.order.join(' '), host.blocks['b']?.keep], ['a b c', null]);
});

void test('rule: refs are taken back all or none, and only as an operation of its own on a round that did something to them', () => {
  const host = day();
  host.exo(1, 'ask', text('a', 'one', 'uno'), text('b', 'two', 'due'));
  host.type('b', 'due e mezzo');
  assert.match(host.back(ann) ?? '', /b was changed since/);
  assert.equal(host.words('a', ''), 'uno');
  assert.match(host.back(ann, 'a', 'c') ?? '', /Exo did nothing to the block c/);
  assert.match(host.try(ann, [{do: 'undo', rounds: [7], refs: ['a']}]) ?? '', /nothing to the block a/);
  assert.match(host.try(ann, [{do: 'undo', rounds: [1], refs: ['a']}, take('c')]) ?? '', /an operation of its own/);
  assert.equal(host.back(ann, 'a'), null);
  assert.match(host.try(ann, [{do: 'undo', rounds: [1], refs: ['a']}]) ?? '', /nothing to the block a/, 'a second time');
});

// Beside a line that the round made and took away again, a block goes back whole but only near its place.
void test('rule: any round taken back whole leaves the surface as before it, and undoing that as after it', () => {
  const byHand = process.env['SEED'];
  let state = 0, taken = 0;
  const random = (below: number) => { state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0; return Math.floor(state / 2 ** 32 * below); };
  for (const seed of byHand === undefined ? Array.from({length: 150}, (_, n) => n + 1) : [Number(byHand)]) {
    state = seed;
    const host = day(), before = host.shown, why = `seed ${String(seed)}`;
    host.type('a', 'one more');
    host.type('a', 'one', '', 5_000);
    let made = 0;
    for (let acts = 1 + random(6); acts > 0; acts--) {
      const {order} = host, ref = order[random(order.length)] ?? 'a', words = host.words(ref, ''), into = random(3) === 0 && ref !== 'box' && host.blocks['box'] !== undefined ? 'box' : null;
      const edit = [text(ref, words, `(${words})`), take(ref), place(ref, null, into), line(`n${String(made++)}`, 'new', into), {do: 'undo', operation: `op${String(host.head.revision)}`} as Edit][random(5)];
      if (edit !== undefined && !(edit.do === 'text' && words === '')) host.try(exo, [edit], {round: 1, cause: 'ask'});
    }
    const after = host.shown, passed = Array.from({length: made}, (_, n) => `n${String(n)}`).some(ref => host.gone.get(ref)?.how === 'removed');
    const as = (shown: typeof after) => passed ? [...shown].sort(([one], [two]) => JSON.stringify(one) < JSON.stringify(two) ? -1 : 1) : shown;
    if ((host.round()?.blocks ?? []).length === 0) { assert.deepEqual(as(after), as(before), why); continue; }
    assert.equal(host.back(ann), null, why);
    assert.deepEqual([as(host.shown), host.did()], [as(before), {}], why);
    host.act(ann, {do: 'undo', operation: `op${String(host.head.revision)}`});
    assert.deepEqual(as(host.shown), as(after), why);
    taken++;
  }
  assert.ok(taken > 50 || byHand !== undefined, String(taken));
});
