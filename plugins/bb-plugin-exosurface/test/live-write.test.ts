// A surface written back as a whole, at the document module's own interface: what was read and what is written in, the edits
// out, and those taken by the document or refused. `Host` keeps the document's rows and words the plainest way there is.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import {anySurface, randomOf} from '../../roam-plugin-exosurface/test/any-surface.ts';
import {changedSince, earlierWords, type EarlierWords, type Rewording} from '../legacy/surface/src/live-before.ts';
import {apply, readSurface, typed, type Block, type Edit, type OperationRow, type RemovedRow, type Shown} from '../legacy/surface/src/live-document.ts';
import {partMark, sumOf, writeEdits, type MidTyping, type PartBack, type WrittenBlock, type WrittenSection} from '../legacy/surface/src/live-write.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const exo: Author = {kind: 'exo', session: 's1'};
type Value = Block['value'];

class Host {
  head = {format: 1 as const, revision: 0, other: 0, ordered: 0};
  order: string[] = [];
  readonly blocks = new Map<string, Block>();
  readonly gone = new Map<string, RemovedRow>();
  readonly acts: OperationRow[] = [];
  readonly texts = new Map<string, Rewording & {words: string}>();
  readonly earlier = new Map<string, EarlierWords[]>();
  time = 0;
  words = (ref: string, slot: string) => this.texts.get(`${ref} ${slot}`)?.words ?? '';
  #save(ref: string, slot: string, words: string, isTyped: boolean) {
    const key = `${ref} ${slot}`, change = {revision: this.head.revision, time: this.time, typed: isTyped}, kept = earlierWords(this.texts.get(key), change);
    if (kept !== null) this.earlier.set(key, [...this.earlier.get(key) ?? [], kept]);
    this.texts.set(key, {...change, words});
  }
  /** Takes the edits as one operation, or answers why not. */
  take(author: Author, edits: readonly Edit[], seen = this.head.revision): string | null {
    const read = readSurface({head: this.head.revision === 0 ? undefined : this.head, order: this.order, blocks: [...this.blocks.values()]});
    assert.ok(read.ok);
    const by = edits[0]?.do === 'putBack' ? this.gone.get(edits[0].ref)?.operation : undefined, act = this.acts.find(({id}) => id === by) ?? null;
    const outcome = apply(read.surface, {id: `op${String(this.head.revision + 1)}`, author, time: 'now', seen, edits, ...author.kind === 'exo' ? {round: 1} : {}},
      {before: null, used: ref => this.gone.has(ref), removed: ref => this.gone.get(ref) ?? null, cut: null, act, later: this.acts.filter(({revision}) => revision > (act?.revision ?? Infinity))}, this.words);
    if (!outcome.ok) return outcome.say;
    const texts = new Map((outcome.save?.words ?? []).map(({ref, slot, text}) => [`${ref} ${slot}`, {ref, slot, text}]));
    for (const edit of edits) if (edit.do === 'text' && edit.old !== '') {
      const slot = edit.slot ?? '', key = `${edit.ref} ${slot}`, text = texts.get(key)?.text ?? this.words(edit.ref, slot);
      // As Pi Roam's text does it: exact words, there once.
      if (text.split(edit.old).length !== 2 || text.indexOf(edit.old) !== text.lastIndexOf(edit.old)) return `not once in the text: ${edit.old}`;
      assert.doesNotMatch(edit.old + edit.new, /\p{Cs}/u, 'no half letters');
      texts.set(key, {ref: edit.ref, slot, text: text.replace(edit.old, () => edit.new)});
    }
    const {save} = outcome;
    assert.ok(save);
    this.head = save.head;
    this.order = save.order ?? this.order;
    for (const row of save.removed) { this.gone.set(row.ref, structuredClone(row)); this.blocks.delete(row.ref); }
    for (const ref of save.back) this.gone.delete(ref);
    for (const block of save.blocks) this.blocks.set(block.ref, structuredClone(block));
    for (const {ref, slot, text} of texts.values()) if (text !== '' || this.texts.has(`${ref} ${slot}`)) this.#save(ref, slot, text, false);
    this.acts.push(structuredClone(save.operation));
    return null;
  }
  act(...edits: Edit[]) { assert.equal(this.take(ann, edits), null); }
  type(ref: string, words: string, slot = '', after = 100) {
    this.time += after;
    const outcome = typed(this.head, this.blocks.get(ref), ann, {ref, slot});
    assert.ok(outcome.ok);
    this.head = outcome.head;
    this.blocks.set(ref, outcome.block);
    this.#save(ref, slot, words, true);
  }
  shown(): Shown[] {
    return this.order.flatMap(ref => this.blocks.get(ref) ?? []).map(block => ({...block, words: Object.fromEntries(block.slots.map(slot => [slot, this.words(block.ref, slot)]))}));
  }
  /** The surface as it is read: what is written back, and what the read says of itself. */
  read() {
    const blocks = structuredClone(this.shown().map(({ref, type, value, words, parent}): WrittenBlock & {parent: string | null} => ({ref, type, value, words, parent})));
    const typing = [...this.texts].flatMap(([key, {typed: isTyped, time, words}]): MidTyping[] => {
      const [ref = '', slot = ''] = key.split(' ');
      return isTyped && this.time - time < 2_000 ? [{ref, slot, sum: sumOf(words)}] : [];
    });
    return {since: this.head.revision, blocks, parts: sections(blocks).map(one => partOf(this.head.revision, one, typing))};
  }
  edits(since: number, sections: readonly WrittenSection[], parts: readonly PartBack[]) {
    const later = this.acts.filter(({revision}) => revision > since), blocks = this.shown();
    const refs = new Set([...blocks.flatMap(({ref, typed: words, other}) => Math.max(words, other) > since ? [ref] : []), ...later.flatMap(({changed}) => changed.map(({ref}) => ref))]);
    const changed = [...refs].map(ref => changedSince(ref, since, this.blocks.get(ref), later, slot => ({last: this.texts.get(`${ref} ${slot}`), earlier: this.earlier.get(`${ref} ${slot}`) ?? []})));
    return writeEdits({since, revision: this.head.revision, blocks, later, changed}, sections, exo, parts);
  }
  /** Exo writes `sections` back; answers the edits it came to, or why it was refused. */
  write(since: number, sections: readonly WrittenSection[], parts: readonly PartBack[]): Edit[] | string {
    const told = this.edits(since, sections, parts);
    if (!told.ok) return told.reason;
    return (told.edits.length === 0 ? null : this.take(exo, told.edits, since)) ?? told.edits;
  }
  state() { return structuredClone([this.head, this.order, this.blocks, this.gone, this.acts, this.texts]); }
}

/** One part of a read as it is handed back; `cut`: the block of it that was given in pieces. */
const partOf = (revision: number, {ref, blocks}: WrittenSection, typing: readonly MidTyping[] = [], cut?: string): PartBack =>
  ({revision, section: ref, mark: partMark({revision, section: {ref, blocks: blocks.map(one => one.ref === cut ? {ref: one.ref, cut: true} : {ref: one.ref})}}, typing)});
const body = (as: string, more: object = {}) => ({type: 'text', value: {as, ...more} as Value});
const heading = (level = 1) => body('heading', {level});
const block = (ref: string, words: string, {type, value} = body('plain'), parent: string | null = null): WrittenBlock & {parent: string | null} => ({ref, type, value, words: {'': words}, parent});
const inserted = ({ref, type, value, words, parent = null}: WrittenBlock) => ({do: 'insert', block: {ref, type, text: '' in words, value}, words, parent, before: null}) as Edit;
/** A surface of these blocks, and Exo's read of it. */
function surfaceOf(...blocks: WrittenBlock[]) {
  const host = new Host();
  host.act(...blocks.map(inserted));
  return host;
}
const sections = (blocks: readonly WrittenBlock[]): WrittenSection[] => {
  // As Exo reads a whole surface: what stands before the first heading, then each heading of the top that no other one holds.
  const all: {ref: string | null; blocks: WrittenBlock[]; level: number}[] = [{ref: null, blocks: [], level: 0}];
  for (const one of blocks) {
    const level = one.parent == null && one.type === 'text' && one.value['as'] === 'heading' ? Number(one.value['level']) : null, last = all.at(-1);
    if (level !== null && (last?.ref === null || level <= (last?.level ?? 0))) all.push({ref: one.ref, blocks: [one], level}); else last?.blocks.push(one);
  }
  return all.map(({ref, blocks: its}) => ({ref, blocks: its}));
};
/** What is written, in the sections it was read in: one new or moved goes with the block before it. */
function inSections(read: readonly WrittenBlock[], written: readonly WrittenBlock[]): WrittenSection[] {
  const were = sections(read), home = new Map(were.flatMap(({ref, blocks}) => blocks.map(one => [one.ref, ref]))), heads = new Set(were.map(({ref}) => ref));
  const now = new Map<string | null, WrittenBlock[]>(were.map(({ref}) => [ref, []]));
  let at: string | null = null;
  // Sections keep their order here only when their headings do: else the whole is written where the first of them is.
  const order = written.flatMap(({ref}) => heads.has(ref) ? [ref] : []), isInOrder = order.join() === were.flatMap(({ref}) => ref !== null && order.includes(ref) ? [ref] : []).join();
  for (const one of written) {
    if (isInOrder && heads.has(one.ref) && one.parent == null) at = home.get(one.ref) ?? null;
    now.get(at)?.push(one);
  }
  return [...now].map(([ref, blocks]) => ({ref, blocks}));
}
const brief = (edits: Edit[] | string) => typeof edits === 'string' ? edits : edits.map(edit => {
  if (edit.do === 'move') return `move ${edit.ref} to ${String(edit.parent)}/${String(edit.before)}`;
  if (edit.do === 'insert') return `insert ${edit.block.ref} at ${String(edit.parent)}/${String(edit.before)}`;
  if (edit.do === 'text') return `${edit.ref}: ${edit.old} > ${edit.new}`;
  return edit.do === 'value' ? `${edit.ref}.${edit.field} = ${JSON.stringify(edit.value)}` : `${edit.do} ${'ref' in edit ? edit.ref : ''}`;
});
/** Why it was refused; what it came to, where it was not. */
const answer = (told: Edit[] | string) => typeof told === 'string' ? told : JSON.stringify(told);
const trip = () => surfaceOf(
  block('intro', 'Lisbon in May'), block('mon', 'Monday', heading()), block('museum', 'The museum at ten'), block('lunch', 'Lunch'), block('walk', 'Walk'),
  block('tue', 'Tuesday', heading()), block('castle', 'Castle'), block('fado', 'Fado'));
/** What `write` comes to when `change` was made to what was read. */
function rewritten(host: Host, change: (blocks: Map<string, WrittenBlock & {parent: string | null}>) => string[]) {
  const {since, blocks, parts} = host.read(), by = new Map(blocks.map(one => [one.ref, one])), order = change(by);
  const written = order.map(ref => { const one = by.get(ref); assert.ok(one, ref); return one; });
  const edits = host.write(since, inSections(blocks, written), parts);
  if (typeof edits !== 'string') assert.deepEqual(host.read().blocks.map(({ref, words}) => [ref, words]), written.map(({ref, words}) => [ref, words]));
  return brief(edits);
}

void test('rule: the same back is no edit at all, and what is different is the fewest edits: a move, the letters that changed, a new block, a removal', () => {
  const all = ['intro', 'mon', 'museum', 'lunch', 'walk', 'tue', 'castle', 'fado'];
  assert.deepEqual(rewritten(trip(), () => all), []);
  assert.deepEqual(rewritten(trip(), () => ['intro', 'mon', 'lunch', 'walk', 'tue', 'castle', 'museum', 'fado']), ['move museum to null/fado']);
  assert.deepEqual(rewritten(trip(), () => ['intro', 'mon', 'walk', 'museum', 'lunch', 'tue', 'castle', 'fado']), ['move walk to null/museum']);
  assert.deepEqual(rewritten(trip(), () => ['intro', 'tue', 'castle', 'fado', 'mon', 'museum', 'lunch', 'walk']), ['move tue to null/mon'], 'a heading takes its section');
  assert.deepEqual(rewritten(trip(), () => ['intro', 'mon', 'castle', 'fado', 'museum', 'lunch', 'walk', 'tue']), ['move castle to null/museum', 'move fado to null/museum'], 'and what it took along is not to go');
  assert.deepEqual(rewritten(trip(), by => {
    by.set('new', block('new', 'Tram'));
    by.set('museum', block('museum', 'The castle museum at eleven'));
    return ['intro', 'mon', 'museum', 'new', 'lunch', 'walk', 'tue', 'castle'];
  }), ['insert new at null/lunch', 'remove fado', 'museum:  m >  castle m', 'museum:  te >  eleve']);
});

void test('rule: a kept block stays where others change around it; one that would change, move or go refuses the whole', () => {
  const kept = () => { const host = trip(); host.act({do: 'keep', ref: 'museum', keep: 'words'}); return host; };
  assert.deepEqual(rewritten(kept(), () => ['intro', 'mon', 'lunch', 'museum', 'walk', 'tue', 'castle', 'fado']), ['move lunch to null/museum']);
  assert.deepEqual(rewritten(kept(), () => ['intro', 'mon', 'lunch', 'walk', 'museum', 'tue', 'castle', 'fado']), ['move lunch to null/museum', 'move walk to null/museum']);
  const without = ['intro', 'mon', 'lunch', 'walk', 'tue', 'castle', 'fado'];
  for (const change of [() => without, () => ['museum', ...without], (by: Map<string, WrittenBlock & {parent: string | null}>) => { by.set('museum', block('museum', 'Other words')); by.set('fado', block('fado', 'Fado at nine')); return ['intro', 'mon', 'museum', 'lunch', 'walk', 'tue', 'castle', 'fado']; }]) {
    const host = kept(), before = host.state();
    assert.match(String(rewritten(host, change)), /museum is kept: only a person may.*Nothing was changed/);
    assert.deepEqual(host.state(), before);
  }
});

void test('rule: what is kept as one stays whole: other words in it, a block added to it, taken from it or moved in, out or within refuses the whole; its open line and what stands around it Exo may still write', () => {
  const card = {type: 'group', value: {as: 'card'} as Value};
  const kept = () => {
    const host = surfaceOf(block('mon', 'Monday', heading()), block('museum', 'The museum at ten'), block('lunch', 'Lunch'), block('box', 'Tickets', card), block('tram', 'Tram', undefined, 'box'), block('blank', ''), block('walk', 'Walk'), block('fado', 'Fado'));
    host.act({do: 'keep', ref: 'museum', keep: 'words', with: ['lunch', 'box', 'blank']});
    return host;
  };
  const all = ['mon', 'museum', 'lunch', 'box', 'tram', 'blank', 'walk', 'fado'], without = (...refs: string[]) => all.filter(ref => !refs.includes(ref));
  type Change = (blocks: Map<string, WrittenBlock & {parent: string | null}>) => string[];
  const within = (ref: string, words: string, parent: string | null, order: string[], as = body('plain')): Change => by => { by.set(ref, block(ref, words, as, parent)); return order; };
  const changes: Record<string, Change> = {
    'other words': within('lunch', 'Late lunch', null, all), 'other words further in': within('tram', 'Bus', 'box', all), 'another kind': within('lunch', 'Lunch', null, all, body('bullet')),
    'a new block between two': within('new', 'New', null, ['mon', 'museum', 'new', 'lunch', 'box', 'tram', 'blank', 'walk', 'fado']), 'a new block further in': within('new', 'New', 'box', ['mon', 'museum', 'lunch', 'box', 'tram', 'new', 'blank', 'walk', 'fado']),
    'one gone': () => without('lunch'), 'one gone further in': () => without('tram'), 'all gone': () => without('museum', 'lunch', 'box', 'tram', 'blank'), 'its section gone': () => [],
    'one moved out': () => ['mon', 'museum', 'box', 'tram', 'blank', 'walk', 'lunch', 'fado'], 'one moved within': () => ['mon', 'lunch', 'museum', 'box', 'tram', 'blank', 'walk', 'fado'], 'one moved further in': within('lunch', 'Lunch', 'box', ['mon', 'museum', 'box', 'tram', 'lunch', 'blank', 'walk', 'fado']),
    'another moved between two': () => ['mon', 'museum', 'walk', 'lunch', 'box', 'tram', 'blank', 'fado'], 'another moved further in': within('walk', 'Walk', 'box', ['mon', 'museum', 'lunch', 'box', 'tram', 'walk', 'blank', 'fado']),
  };
  for (const [what, change] of Object.entries(changes)) {
    const host = kept(), before = host.state();
    // What is taken without it goes with it.
    const told = rewritten(host, by => { by.set('fado', block('fado', 'Fado at nine')); return change(by); });
    assert.match(String(told), /in a(?: kept)? group.*only a person may.*Nothing was changed/is, what);
    assert.deepEqual(host.state(), before, what);
  }
  assert.deepEqual(rewritten(kept(), () => all), []);
  assert.deepEqual(rewritten(kept(), within('blank', 'Tea', null, all)), ['blank:  > Tea']);
  assert.deepEqual(rewritten(kept(), () => ['mon', 'walk', 'museum', 'lunch', 'box', 'tram', 'blank']), ['move walk to null/museum', 'remove fado']);
});

void test('rule: what someone did since the read stands while Exo gives it back as it read it; a difference in the same block refuses the whole', () => {
  const later = () => {
    const host = trip(), read = host.read();
    host.type('museum', 'The museum at ten sharp');
    host.act({do: 'move', ref: 'walk', parent: null, before: 'intro'}, {do: 'remove', ref: 'fado'}, inserted(block('hers', 'Hers')));
    return {host, read, by: new Map(read.blocks.map(one => [one.ref, one]))};
  };
  const {host, read, by} = later();
  assert.deepEqual(host.write(read.since, sections(read.blocks), read.parts), []);
  by.set('lunch', block('lunch', 'Late lunch'));
  assert.deepEqual(brief(host.write(read.since, sections([...by.values()]), read.parts)), ['lunch: Lu > Late lu']);
  assert.deepEqual(host.read().blocks.map(({ref, words}) => `${ref} ${String(words[''])}`), ['walk Walk', 'intro Lisbon in May', 'mon Monday', 'museum The museum at ten sharp', 'lunch Late lunch', 'tue Tuesday', 'castle Castle', 'hers Hers']);
  assert.match(answer(host.write(read.since, sections(read.blocks), read.parts)), /You changed the surface yourself since.*read it again/);
  for (const [change, why] of [
    [(blocks: typeof by) => blocks.set('museum', block('museum', 'The museum')), /museum was changed by someone else since/],
    [(blocks: typeof by) => blocks.set('fado', block('fado', 'Fado at nine')), /fado is not on this surface/],
    [(blocks: typeof by) => blocks.delete('museum'), /museum was changed by someone else since/],
    [(blocks: typeof by) => { blocks.delete('walk'); blocks.set('walk', block('walk', 'Walk')); }, /walk was moved by someone else since/],
  ] as const) {
    const {host: other, read: {since, parts}, by: blocks} = later(), before = other.state();
    change(blocks);
    assert.match(answer(other.write(since, sections([...blocks.values()]), parts)), why);
    assert.deepEqual(other.state(), before);
  }
});

void test('rule: read in the middle of a run of typing, a line given back is left alone while its person types on; another text for it is refused', () => {
  const host = trip();
  host.type('walk', 'Walk a');
  const {since, blocks, parts} = host.read();
  host.type('walk', 'Walk along the river');
  const reworded = blocks.map(one => one.ref === 'walk' ? block('walk', 'Run') : one), before = host.state();
  assert.deepEqual(host.write(since, sections(blocks), parts), []);
  for (const [written, its] of [[reworded, parts], [blocks, parts.map(part => ({...part, mark: partOf(since, sections(blocks).find(({ref}) => ref === part.section) ?? {ref: null, blocks: []}).mark}))]] as const) assert.match(answer(host.write(since, sections(written), its)), /walk was changed by someone else since\. Nothing was changed/);
  assert.deepEqual(host.state(), before);
});

void test('rule: a section is written alone, and what stands outside it is never taken as removed', () => {
  const host = trip(), {since, blocks} = host.read(), tue = blocks.slice(-3), whole = [partOf(since, {ref: 'tue', blocks: tue})];
  assert.deepEqual(brief(host.write(since, [{ref: 'tue', blocks: [...tue.slice(0, 2), block('new', 'Tram')]}], whole)), ['insert new at null/null', 'remove fado']);
  assert.deepEqual(host.order, ['intro', 'mon', 'museum', 'lunch', 'walk', 'tue', 'castle', 'new']);
});

/** What `write` says to `sections` of the trip, read in these parts after `meanwhile`, at the revision then; it must change nothing. */
function refused(write: (read: ReturnType<Host['read']>, now: number) => {since?: number; sections: WrittenSection[]; parts: PartBack[]}, meanwhile: (host: Host) => void = () => undefined): string {
  const host = trip(), read = host.read();
  meanwhile(host);
  const before = host.state(), {since = read.since, sections: its, parts} = write(read, host.head.revision), told = answer(host.write(since, its, parts));
  assert.deepEqual(host.state(), before);
  assert.match(told, /Nothing was changed\.$/);
  return told;
}
const monday = ({blocks}: {blocks: readonly WrittenBlock[]}) => blocks.slice(1, 5);
void test('rule: only what a part shows as read goes: not what came in between, not the rest of a section, nor what a newer revision, a cut block or another form would let pass', () => {
  const [mon, tue] = [(blocks: readonly WrittenBlock[]) => [{ref: 'mon', blocks}], (blocks: readonly WrittenBlock[]) => [{ref: 'tue', blocks}]];
  const between = (host: Host) => { host.act({...inserted(block('hers', 'Hers')), before: 'lunch'} as Edit); };
  // The mark of the first read, given with the revision a search answered since; and one made of what was read, at that revision.
  assert.match(refused((read, since) => ({since, sections: mon(monday(read)), parts: read.parts.map(part => ({...part, revision: since}))}), between), /`asRead` given for the section mon is of another read/);
  assert.match(refused((read, since) => ({since, sections: mon(monday(read)), parts: [partOf(since, {ref: 'mon', blocks: monday(read)})]}), between), /What you read of the section mon is not as it was at revision 2: read it again/);
  // A read that went on over a changed surface answers the revision of its first part.
  assert.match(refused(read => ({sections: mon(monday(read)), parts: [partOf(read.since, {ref: 'mon', blocks: [...monday(read).slice(0, 2), block('hers', 'Hers'), ...monday(read).slice(2)]})]}), between), /is not as it was at revision 1/);
  for (const parts of [[], [1, 3], [2, 4]]) {
    const given = (read: ReturnType<Host['read']>) => parts.length === 0 ? [] : [partOf(read.since, {ref: 'mon', blocks: monday(read).slice(parts[0] === 1 ? 0 : 1, parts[1])})];
    assert.match(refused(read => ({sections: mon(monday(read)), parts: given(read)})), /The block (mon|walk) is written, but nothing shows that you read it/);
    assert.match(refused(read => ({sections: mon([]), parts: given(read)})), /The block (mon|walk) of that section is not written, and nothing shows that you read it/);
  }
  for (const its of [monday, () => []]) assert.match(refused(read => ({sections: mon(its(read)), parts: [partOf(read.since, {ref: 'mon', blocks: monday(read)}, [], 'lunch')]})), /You read only a piece of a block in the section mon/);
  assert.match(refused(read => ({sections: tue(read.blocks.slice(-3)), parts: read.parts.map(part => ({...part, section: 'tue'}))})), /`asRead` given for the section tue is of another read/);
  const other = (now: unknown[], at: number, value: unknown) => now.map((one, n) => n === at ? value : one);
  const mark = (read: ReturnType<Host['read']>) => JSON.parse(partOf(read.since, {ref: 'mon', blocks: monday(read)}).mark) as unknown[];
  for (const form of [() => '', () => 'x', () => 'null', () => '["mon","walk"]', (now: unknown[]) => JSON.stringify([...now, 1]), (now: unknown[]) => JSON.stringify(other(now, 6, [['walk', '']])), (now: unknown[]) => JSON.stringify(other(now, 3, 1.5)), (now: unknown[]) => JSON.stringify(other(now, 5, 0))])
    assert.match(refused(read => ({sections: mon(monday(read)), parts: [{revision: read.since, section: 'mon', mark: form(mark(read))}]})), /`asRead` given for the section mon is none that a read gave/);
});

void test('rule: a block of a section that is not written is not taken over, whatever is written for it; between two sections written together it may move', () => {
  for (const one of [block('castle', 'Castle'), block('castle', 'Other words')])
    assert.match(refused(read => ({sections: [{ref: 'mon', blocks: [...monday(read), one]}], parts: [partOf(read.since, {ref: 'mon', blocks: monday(read)})]})), /The block castle stands in another section: move it, or write both sections/);
  assert.match(refused(read => ({sections: [{ref: 'mon', blocks: [...monday(read), block('new', 'New', undefined, 'castle')]}], parts: [partOf(read.since, {ref: 'mon', blocks: monday(read)})]})), /new is written under castle, which is not where its section is, nor in what you write/);
  const host = trip(), {since, blocks, parts} = host.read();
  assert.deepEqual(brief(host.write(since, [{ref: 'mon', blocks: [...monday({blocks}), block('castle', 'Castle')]}, {ref: 'tue', blocks: blocks.filter(({ref}) => ref === 'tue' || ref === 'fado')}], parts)), ['move castle to null/tue']);
});

void test('rule: a new block goes into the section it is written in, or the write is refused, when someone moved or took away what stood around it', () => {
  const withNew = (read: ReturnType<Host['read']>) => ({sections: [{ref: 'mon', blocks: [...monday(read), block('new', 'New')]}], parts: [partOf(read.since, {ref: 'mon', blocks: monday(read)})]});
  for (const meanwhile of [
    (host: Host) => { host.act({do: 'move', ref: 'mon', parent: null, before: null}); },
    (host: Host) => { host.act(...['walk', 'lunch', 'museum', 'mon'].map((ref): Edit => ({do: 'remove', ref}))); },
    (host: Host) => { host.act({...inserted(block('noon', 'Noon', heading())), before: 'tue'} as Edit); },
  ]) assert.match(refused(withNew, meanwhile), /Someone moved what stands around the block new since you read it, so its place is not clear: read it again/);
  const host = trip(), read = host.read();
  host.act({do: 'move', ref: 'walk', parent: null, before: 'intro'});
  const {sections: its, parts} = withNew(read);
  assert.deepEqual(brief(host.write(read.since, its, parts)), ['insert new at null/tue'], 'the section is where it was');
});

void test('rule: what cannot be read as a surface is refused in words: a block twice, inside itself, under none, without a text, a section that was none', () => {
  const host = surfaceOf(block('a', 'one', body('bullet')), block('b', 'two', body('bullet')), {...block('c', 'three', body('callout', {titled: true})), words: {'': 'three', title: 'Mind'}});
  const {since, blocks: [a, b, c], parts} = host.read(), before = host.state();
  assert.ok(a && b && c);
  for (const [written, why] of [
    [[a, b, c, a], /a is written twice/], [[{...a, parent: 'b'}, {...b, parent: 'a'}, c], /inside itself/], [[a, {...b, parent: 'nowhere'}, c], /b is written under nowhere, which is not there/],
    [[a, {...c, parent: 'b'}], /c is written under b/], [[a, b, {...c, words: {'': 'four'}}], /c is written without its text "title"/], [[a, {...b, words: {'': 'two', more: 'x'}}, c], /b is written with a text "more"/],
  ] as const) assert.match(answer(host.write(since, [{ref: null, blocks: written}], parts)), why);
  assert.match(answer(host.write(since, [{ref: 'a', blocks: [a]}], [partOf(since, {ref: 'a', blocks: [a]})])), /The section a was not on the surface/);
  assert.match(answer(host.write(since + 1, [{ref: null, blocks: [a, b, c]}], parts)), /no revision/);
  assert.deepEqual(host.state(), before);
});

// Any surface, any change to what was read, any acts of a person meanwhile.

type Written = WrittenBlock & {parent: string | null};
const TEXTS = ['', 'Pack bags', 'Pack the bags', 'bags bags bags', '👩‍👩‍👧 é', 'one\ntwo', ' '];
const LINES: Pick<Block, 'type' | 'value'>[] = [body('plain'), body('caption'), body('bullet'), heading(1), heading(2), heading(3), body('callout'), {type: 'input', value: {holds: 'check', value: true}}, {type: 'input', value: {holds: 'time', value: '09:00'}}];
/** `blocks` with some changes, each block after the one it is under. */
function anyChange(blocks: readonly Written[], random: (below: number) => number, changes: number, name: string): Written[] {
  let now = structuredClone([...blocks]);
  const one = <T>(of: readonly T[]) => of[random(of.length)] as T;
  const inside = (ref: string) => { const refs = new Set([ref]); for (const {ref: its, parent} of now) if (parent !== null && refs.has(parent)) refs.add(its); return refs; };
  const holder = (parent: string | null) => { const above = now.find(({ref}) => ref === parent); return parent === null || (above?.type === 'group' && !['columns', 'tabs', 'divider'].some(as => as === above.value['as'])) || (above?.type === 'text' && above.value['as'] === 'bullet') || above?.type === 'option'; };
  /** Puts `its`, a block and what it holds, under `parent` before some block there. */
  const put = (its: Written[], parent: string | null) => {
    const [first, ...rest] = its, siblings = now.filter(block => block.parent === parent), before = siblings[random(siblings.length + 1)];
    if (first === undefined) return;
    const end = parent === null ? now.length : Math.max(...now.map(({ref}, at) => inside(parent).has(ref) ? at + 1 : 0));
    now.splice(before === undefined ? end : now.indexOf(before), 0, {...first, parent}, ...rest);
  };
  for (let n = 0; n < changes && now.length > 0; n++) {
    const it = one(now), what = random(10), isPart = it.type === 'item' || it.type === 'option' || ['tab', 'stack'].some(as => as === it.value['as']);
    if (what < 3) { const slots = Object.keys(it.words); if (slots.length > 0) it.words[one(slots)] = one(TEXTS); }
    else if (what < 6) {
      const refs = inside(it.ref), its = now.filter(({ref}) => refs.has(ref));
      now = now.filter(({ref}) => !refs.has(ref));
      put(its, isPart ? it.parent : one([null, it.parent, ...now.filter(({ref}) => holder(ref)).map(({ref}) => ref)]));
    } else if (what === 6) { const refs = inside(it.ref); now = now.filter(({ref}) => !refs.has(ref)); }
    else if (what === 7) put([block(`${name}${String(n)}`, one(TEXTS), one(LINES))], one([null, ...now.filter(({ref}) => holder(ref)).map(({ref}) => ref)]));
    else if (it.type === 'text' || (it.type === 'input' && it.value['holds'] !== 'choice')) Object.assign(it, one(LINES), {words: {'': it.words[''] ?? ''}});
    else if (it.type === 'item') {
      const cells = it.value['fields'] as Value, id = one(Object.keys(cells)) as string | undefined;
      if (id !== undefined && random(2) === 0) it.value = {...it.value, fields: Object.fromEntries(Object.entries(cells).filter(([cell]) => cell !== id))}; else it.value = {...it.value, tone: 'risk'};
    } else if (it.type === 'items') {
      const fields = [...it.value['fields'] as {id: string; holds: string}[]];
      if (random(2) === 0 && fields.length < 6) {
        const id = `f${name}${String(n)}`;
        it.value = {...it.value, fields: [...fields, {id, holds: 'words'}]};
        it.words[`field:${id}`] = 'New';
        for (const row of now) if (row.parent === it.ref) row.words[`cell:${id}`] = one(TEXTS);
      } else it.value = {...it.value, show: 'table'};
    } else if (it.type === 'button') it.value = {...it.value, action: 'other', sends: []};
  }
  return now;
}
/** Whether the document closes columns of it: then it does not stand as it is written. So may those a person took something from meanwhile. */
const closes = (blocks: readonly Written[]) => blocks.some(({ref, value}) => {
  const its = blocks.filter(({parent}) => parent === ref);
  return value['as'] === 'columns' && (its.length < 2 || its.some(column => (column.words[''] ?? '').trim() === '' && column.value['example'] !== true && !blocks.some(({parent}) => parent === column.ref)));
});
const under = (blocks: readonly {ref: string; parent?: string | null | undefined}[]) => {
  const lists = new Map<string | null, string[]>();
  for (const {ref, parent = null} of blocks) lists.set(parent, [...lists.get(parent) ?? [], ref]);
  return lists;
};
const says = ({type, value, words}: Pick<Written, 'type' | 'value' | 'words'>) => ({type, value, words});

/** A write no surface may take, whatever it is: with the mark of an older read, with a block of a section that is not written, or of a part that was cut. */
function anyRefused(host: Host, {since, blocks, parts}: ReturnType<Host['read']>, random: (below: number) => number, why: string): void {
  const before = host.state(), its = sections(blocks), filled = its.filter(one => one.blocks.length > 0), one = filled[random(filled.length)], head = host.head.revision;
  const other = blocks.filter(({ref}) => !one?.blocks.some(its => its.ref === ref)), stray = other[random(other.length)], part = parts.find(({section}) => section === one?.ref);
  if (one === undefined || part === undefined) return;
  const say = (told: Edit[] | string, expected: RegExp, what: string) => { assert.match(answer(told), expected, `${why}: ${what}`); assert.deepEqual(host.state(), before, `${why}: ${what} changed something`); };
  if (head > since) say(host.write(head, its, parts.map(part => ({...part, revision: head}))), /is of another read/, 'an old mark at a new revision');
  if (stray !== undefined) say(host.write(since, [{ref: one.ref, blocks: [...one.blocks, {...stray, parent: undefined}]}], [part]), /stands in another section/, 'a block of another section');
  const cut = one.blocks[random(one.blocks.length)]?.ref;
  say(host.write(since, [{ref: one.ref, blocks: random(2) === 0 ? [] : one.blocks}], [partOf(since, one, [], cut)]), /only a piece of a block/, 'a cut part');
}
/** The heading each block of the top stands under, or its parent, as a person sees it. */
const homes = (blocks: readonly Written[]) => new Map(blocks.map((one, at) => {
  const level = one.value['as'] === 'heading' ? Number(one.value['level']) : 9;
  const above = blocks.slice(0, at).filter(({parent, type, value}) => parent === one.parent && type === 'text' && value['as'] === 'heading');
  return [one.ref, `${String(one.parent)} ${String(above.filter(({value}) => Number(value['level']) < level).at(-1)?.ref)}`];
}));

/** `blocks` with a new line at the end of the section `heading`, when it is there. */
function withLast(heading: string | undefined, blocks: readonly Written[]): Written[] {
  const at = blocks.findIndex(({ref}) => ref === heading), level = Number(blocks[at]?.value['level']);
  if (at < 0) return [...blocks];
  const next = blocks.findIndex(({parent, value}, n) => n > at && parent === null && value['as'] === 'heading' && Number(value['level']) <= level), end = next < 0 ? blocks.length : next;
  return [...blocks.slice(0, end), block('last', 'Last'), ...blocks.slice(end)];
}

interface Tally {taken: number; refused: number; exact: number; met: number}
function anyWrite(seed: number, tally: Tally): void {
  const random = randomOf(seed), host = new Host(), why = `seed ${String(seed)}`;
  if (host.take(ann, anySurface(random, 5 + random(40))) !== null) return;
  for (let kept = random(3); kept > 0; kept--) host.take(ann, [{do: 'keep', ref: host.order[random(host.order.length)] ?? '', keep: random(2) === 0 ? 'words' : 'value'}]);
  if (random(3) === 0) { const ref = host.order[random(host.order.length)] ?? '', [slot] = host.blocks.get(ref)?.slots ?? []; if (slot !== undefined) host.type(ref, 'typing', slot); }
  const {since, blocks, parts} = host.read();
  assert.deepEqual(host.write(since, sections(blocks), parts), [], `${why}: the same back`);
  const isMet = random(2) === 0;
  if (isMet) for (let acts = 1 + random(4); acts > 0; acts--) {
    const ref = host.order[random(host.order.length)] ?? '', what = random(6), [slot] = host.blocks.get(ref)?.slots ?? [];
    if (what < 2 && slot !== undefined) host.type(ref, `${host.words(ref, slot)} more`, slot, random(3_000));
    else if (what === 2) host.take(ann, [{do: 'remove', ref}]);
    else if (what === 3) host.take(ann, [{do: 'keep', ref, keep: 'words'}]);
    else if (what === 4) host.take(ann, [inserted(block(`hers${String(acts)}`, 'hers'))]);
    else host.take(ann, [{do: 'move', ref, parent: host.blocks.get(ref)?.parent ?? null, before: null}]);
  }
  // Or they move a section, and Exo writes a new line at the end of it.
  const headings = blocks.filter(one => one.parent === null && one.value['as'] === 'heading'), carried = isMet && random(2) === 0 ? headings[random(headings.length)] : undefined;
  if (carried !== undefined) host.take(ann, [{do: 'move', ref: carried.ref, parent: null, before: [null, ...headings.map(({ref}) => ref)][random(headings.length + 1)] ?? null}]);
  assert.deepEqual(host.write(since, sections(blocks), parts), [], `${why}: the same back after a person's acts`);
  anyRefused(host, {since, blocks, parts}, random, why);
  const written = withLast(carried?.ref, anyChange(blocks, random, carried === undefined ? 1 + random(6) : random(2), 'n')), before = host.state(), was = new Map(host.shown().map(one => [one.ref, one]));
  const met = new Set([...host.acts.filter(({revision}) => revision > since).flatMap(({changed}) => changed.flatMap(({ref, place}) => place === null ? [] : [ref]))]);
  const edits = host.write(since, inSections(blocks, written), parts), now = host.read().blocks;
  if (typeof edits === 'string') { tally.refused++; assert.deepEqual(host.state(), before, `${why}: refused, and nothing changed`); return; }
  tally.taken++;
  // The document closes columns when Exo's change and a person's together leave one of them empty.
  if (closes(written) || [...host.gone.values()].some(({how, revision}) => how === 'closed' && revision === host.head.revision)) return;
  if (!isMet) {
    tally.exact++;
    assert.deepEqual(under(now), new Map([...under(written)].sort(([one], [two]) => [...under(now).keys()].indexOf(one) - [...under(now).keys()].indexOf(two))), `${why}: every block where it is written`);
    assert.deepEqual(new Map(now.map(one => [one.ref, says(one)])), new Map([...now].map(({ref}) => { const it = written.find(one => one.ref === ref); assert.ok(it, why); return [ref, says(it)]; })), `${why}: every block as it is written`);
    return;
  }
  tally.met++;
  const read = new Map(blocks.map(one => [one.ref, one])), stand = new Map(now.map(one => [one.ref, one]));
  for (const it of written) {
    // The empty cell a new column gives a row says nothing: a row the person took away stays away.
    const old = read.get(it.ref), is = stand.get(it.ref), isAsRead = old !== undefined && JSON.stringify(says(old)) === JSON.stringify(says({...it, words: Object.fromEntries(Object.entries(it.words).filter(([slot, text]) => text !== '' || slot in old.words))})), then = was.get(it.ref);
    if (is === undefined) { assert.ok(isAsRead && then === undefined, `${why}: ${it.ref} is gone only by the person`); continue; }
    if (old === undefined || then === undefined) { assert.deepEqual(says(is), says(it), `${why}: ${it.ref} as it is written`); continue; }
    // Text by text: what is written as it was read is as the person left it, all else as it is written.
    const words = Object.fromEntries(Object.entries(it.words).map(([slot, text]) => [slot, text === old.words[slot] ? then.words[slot] : text]));
    const isSameValue = JSON.stringify([old.type, old.value]) === JSON.stringify([it.type, it.value]);
    assert.deepEqual(says(is), {...says(isSameValue ? then : it), words}, `${why}: ${it.ref} as the person left it, but for what is written otherwise`);
  }
  const [homesNow, homesWritten] = [homes(now), homes(written)];
  for (const {ref} of written) if (!read.has(ref)) assert.equal(homesNow.get(ref), homesWritten.get(ref), `${why}: the new ${ref} in the section it is written in`);
  // Among those nobody else moved, the order is the written one.
  const free = (list: readonly string[] | undefined) => (list ?? []).filter(ref => !met.has(ref));
  const [is, wanted] = [under(now), under(written)];
  for (const parent of wanted.keys()) if (parent === null || stand.has(parent)) assert.deepEqual(free(is.get(parent)), free(wanted.get(parent)), `${why}: the order under ${String(parent)}`);
  for (const {ref} of was.values()) if (!read.has(ref)) assert.ok(stand.has(ref), `${why}: ${ref}, made since, is there`);
}
// Another seed by hand: SEED=n.
void test('rule: any change to any surface that was read gives exactly the surface written, or is refused and changes nothing; what a person did meanwhile stands', t => {
  const byHand = process.env['SEED'], seeds = byHand === undefined ? Array.from({length: 200}, (_, n) => n + 1) : [Number(byHand)], tally = {taken: 0, refused: 0, exact: 0, met: 0};
  for (const seed of seeds) anyWrite(seed, tally);
  t.diagnostic(`${String(seeds.length)} seeds: ${JSON.stringify(tally)}`);
  if (byHand === undefined) assert.ok(tally.exact > 50 && tally.met > 30 && tally.refused > 30, JSON.stringify(tally));
});
