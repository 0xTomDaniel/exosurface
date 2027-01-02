// A live surface read in parts, at the module's own interface: a surface, a ref or words and a budget in, one part and where
// to go on out. Put together, the parts are checked against the surface itself.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {Author} from '../../roam-plugin-exosurface/editor/exo-on-surface.ts';
import type {Shown} from '../legacy/surface/src/live-document.ts';
import {contextOf, indexPart, search, searchPart, sectionOf, sectionPart, startPart, workedIn, type SectionPart} from '../legacy/surface/src/live-sections.ts';

const ann: Author = {kind: 'person', person: 'p1', name: 'Ann'};
const block = (ref: string, words: Record<string, string>, more: Partial<Shown> = {}): Shown =>
  ({ref, type: 'text', value: {as: 'plain'}, parent: null, slots: Object.keys(words), words, keep: null, priority: null, author: ann, changedBy: ann,
    at: 1, changedBefore: null, moves: [], typed: 1, other: 1, ...more});
const line = (ref: string, text: string, more: Partial<Shown> = {}) => block(ref, {'': text}, more);
const heading = (ref: string, text: string, level = 1, more: Partial<Shown> = {}) => line(ref, text, {value: {as: 'heading', level}, ...more});
/** The letters of an answer as a turn writes it. */
const letters = (answer: unknown) => JSON.stringify(answer).replaceAll('<', '\\u003c').length;
const LEAST = 4_000;

type Told = {ok: true; next: string | null; changed?: true} | {ok: false; reason: string};
/** Every part of a read, each within `budget`; `between` runs before each one that goes on. */
function parts<T extends Told>(budget: () => number, read: (place: {letters: number; after?: string}) => T, between: () => void = () => undefined): Extract<T, {ok: true}>[] {
  const all: Extract<T, {ok: true}>[] = [];
  for (let after: string | null | undefined; after !== null;) {
    const room = budget(), part = read({letters: room, ...after === undefined ? {} : {after}});
    assert.ok(part.ok, JSON.stringify(part));
    assert.ok(letters(part) <= room, `${String(letters(part))} letters in ${String(room)}`);
    all.push(part as Extract<T, {ok: true}>);
    after = part.next;
    assert.ok(all.length < 5_000, 'it comes to an end');
    if (after !== null) between();
  }
  return all;
}
/** The blocks of parts put together, the pieces of one joined text by text. A block that began again counts from there. */
function joined(all: readonly {section: SectionPart}[]) {
  const whole: {ref: string; value: unknown; words: Record<string, string>}[] = [];
  let open: {valueText: string; value: unknown; words: Record<string, string>; to: number} | null = null;
  for (const {section: {blocks}} of all) for (const {ref, value, valueText, words, cut} of blocks) {
    if (cut === undefined) { assert.equal(open, null); whole.push({ref, value, words}); continue; }
    if (cut.from === 0) open = {valueText: '', value, words: {}, to: 0};
    assert.ok(open !== null && open.to === cut.from, `${ref} goes on where it stopped`);
    open.valueText += valueText ?? '';
    for (const [slot, text] of Object.entries(words)) {
      assert.doesNotMatch(text, /\p{Cs}/u, 'cut between letters');
      open.words[slot] = (open.words[slot] ?? '') + text;
    }
    open.to = cut.to;
    if (cut.to === cut.of) { whole.push({ref, value: open.valueText === '' ? open.value : JSON.parse(open.valueText), words: open.words}); open = null; }
  }
  assert.equal(open, null, 'no block stays half');
  return whole;
}
const asRead = (blocks: readonly Shown[]) => blocks.map(({ref, value, words}) => ({ref, value, words}));

void test('rule: a section that fits comes in one part, whole, with what is kept in and around it', () => {
  const blocks = [heading('h', 'Budget'), line('box', '', {type: 'group', value: {as: 'card'}, keep: {what: 'words', by: ann}}), line('in', 'Tram', {parent: 'box'})];
  assert.deepEqual(sectionPart({revision: 7, blocks}, {ref: 'in'}, {letters: LEAST}), {ok: true, revision: 7, next: null, section: {
    ref: 'h', path: ['Budget'], keep: [{ref: 'box', keep: 'words', by: 'person'}],
    blocks: blocks.map(({ref, type, value, parent, words}) => ({ref, type, value, parent, words}))}});
  const kept = {what: 'words' as const, by: ann, group: '4-one'}, group = [heading('h', 'Budget'), line('one', 'Tram', {keep: kept}), line('two', '', {keep: {...kept, open: 'always'}})];
  const read = sectionPart({revision: 7, blocks: group}, {ref: 'h'}, {letters: LEAST}), rule = {keep: 'words', by: 'person', group: '4-one'};
  assert.deepEqual(read.ok && read.section.keep, [{ref: 'one', ...rule}, {ref: 'two', ...rule, open: 'always'}], 'and what is kept as one, with its open lines');
});

void test("rule: a turn about a line in a titled column has that section with the columns whole, and a title takes its room like any words", () => {
  const column = (ref: string, title: string) => line(ref, title, {type: 'group', value: {as: 'stack'}, parent: 'set'});
  const blocksWith = (title: string) => [heading('h', 'Saturday'), block('set', {}, {type: 'group', value: {as: 'columns'}}), column('left', title), line('p', 'Water the plants', {parent: 'left'}),
    column('right', 'Evening'), line('r', 'Take the lamp', {parent: 'right'}), heading('h2', 'Sunday'), line('s', 'Rest')];
  const start = startPart({revision: 3, blocks: blocksWith('Morning')}, ['p'], 16_000), [section] = start.sections;
  assert.deepEqual([start.sections.length, section?.next, section?.blocks.map(({ref, words}) => [ref, words['']])],
    [1, null, [['h', 'Saturday'], ['set', undefined], ['left', 'Morning'], ['p', 'Water the plants'], ['right', 'Evening'], ['r', 'Take the lamp']]]);
  const long = startPart({revision: 3, blocks: blocksWith('Morning '.repeat(2_000))}, ['p'], 16_000);
  assert.ok(letters(long) <= 16_000, String(letters(long)));
  assert.ok(long.sections[0]?.blocks.some(({ref}) => ref === 'p'), 'the line it is about is there');
});

void test('rule: a block larger than the budget is cut inside, says so, and is whole again when its pieces are joined; its neighbours are not cut', () => {
  const long = '\u{1F600}"<\n'.repeat(6_000), names = Array.from({length: 900}, (_, n) => `input-${String(n)}`);
  const blocks = [heading('h', 'Budget'), line('a', 'x'.repeat(2_000)), block('long', {'': long, title: '', value: 'end'}), line('b', 'after'),
    line('go', 'Send', {type: 'button', value: {action: 'send', sends: names, look: 'default'}}), line('c', 'last')];
  const all = parts(() => LEAST, place => sectionPart({revision: 1, blocks}, {ref: 'h'}, place));
  assert.deepEqual(joined(all), asRead(blocks));
  assert.deepEqual([...new Set(all.flatMap(({section}) => section.blocks.flatMap(({ref, cut}) => cut === undefined ? [] : [ref])))], ['long', 'go']);
});

void test('rule: on a changed surface reading goes on after the last block and says so; with that block gone, or in another section, it says to read anew', () => {
  const blocks = [heading('h', 'Budget'), ...Array.from({length: 40}, (_, n) => line(`l${String(n)}`, 'word '.repeat(50))), heading('days', 'Itinerary'), line('tram', 'Belem')];
  const first = sectionPart({revision: 1, blocks}, {ref: 'h'}, {letters: LEAST});
  assert.ok(first.ok && first.next !== null && first.changed === undefined);
  const last = first.section.blocks.at(-1)?.ref ?? '', at = blocks.findIndex(({ref}) => ref === last), go = {letters: LEAST, after: first.next};
  const on = sectionPart({revision: 5, blocks: blocks.map((one, n) => n === at + 1 ? line('new', 'new', {typed: 5}) : one)}, {ref: 'h'}, go);
  assert.ok(on.ok);
  assert.deepEqual([on.revision, on.changed, on.section.blocks[0]?.ref], [1, true, 'new'], 'nothing counts as read later than the first part');
  const refused = (now: Shown[], ref = 'h') => { const told = sectionPart({revision: 6, blocks: now}, {ref}, go); return told.ok ? 'read' : told.reason; };
  assert.match(refused(blocks.filter((_, n) => n !== at)), new RegExp(`${last}.* is gone.*without \`after\``));
  assert.match(refused([...blocks.filter((_, n) => n !== at), line(last, 'moved')]), new RegExp(`${last}.* no longer .*without \`after\``));
  assert.match(refused(blocks, 'days'), /another read.*without `after`/);
  for (const after of ['', 'no such place', 'W10', btoa('{"a":1}')]) assert.match(JSON.stringify(sectionPart({revision: 1, blocks}, {ref: 'h'}, {letters: LEAST, after})), /another read/);
  const top = heading('h', 'Budget'), long = [top, line('long', 'a'.repeat(15_000))], piece = sectionPart({revision: 1, blocks: long}, {ref: 'h'}, {letters: LEAST});
  assert.ok(piece.ok && piece.next !== null);
  const begun = sectionPart({revision: 1, blocks: long}, {ref: 'h'}, {letters: LEAST, after: piece.next});
  assert.ok(begun.ok && begun.next !== null && begun.section.blocks[0]?.cut?.from === 0);
  const typed = {revision: 2, blocks: [top, line('long', 'c'.repeat(15_000), {typed: 2})]};
  const late = parts(() => LEAST, place => sectionPart(typed, {ref: 'h'}, {...place, after: place.after ?? piece.next ?? ''}));
  assert.deepEqual([joined(late), new Set(late.map(({revision, changed}) => `${String(revision)} ${String(changed)}`))], [asRead(typed.blocks.slice(1)), new Set(['1 true'])], 'a block changed before its first piece is read to its end');
  const half = sectionPart({revision: 1, blocks: long}, {ref: 'h'}, {letters: LEAST, after: begun.next});
  assert.ok(half.ok && half.next !== null && (half.section.blocks[0]?.cut?.from ?? 0) > 0);
  const again = sectionPart({revision: 2, blocks: [top, line('long', 'b'.repeat(15_000), {typed: 2})]}, {ref: 'h'}, {letters: LEAST, after: half.next});
  assert.ok(again.ok);
  assert.deepEqual([again.changed, again.section.blocks[0]?.cut?.from, again.section.blocks[0]?.words['']?.[0]], [true, 0, 'b'], 'a block changed between its pieces begins again');
});

void test('rule: the matches of a search come in parts, each once and in order, also several in one block with the cut between them', () => {
  const blocks = Array.from({length: 60}, (_, n) => block(`b${String(n)}`, {'': `May ${'x'.repeat(n)}`, title: 'in may', summary: 'May', value: 'maybe'})), place = {letters: LEAST};
  const all = parts(() => LEAST, on => searchPart({revision: 1, blocks}, 'may', on)), given = all.flatMap(({matches}) => matches);
  assert.deepEqual(given, search(blocks, 'may'));
  assert.ok(all.some(({matches}, n) => matches.at(-1)?.ref === all[n + 1]?.matches[0]?.ref), 'a cut between two matches of one block');
  assert.match(JSON.stringify(searchPart({revision: 1, blocks}, 'june', {...place, after: all[0]?.next ?? ''})), /another read/);
});

void test('rule: a read from a block starts there, within its section', () => {
  const blocks = [heading('h', 'Budget'), ...Array.from({length: 200}, (_, n) => line(`l${String(n)}`, 'word '.repeat(20))), heading('days', 'Itinerary')];
  const all = parts(() => LEAST, place => sectionPart({revision: 1, blocks}, {from: 'l150'}, place));
  assert.deepEqual([all[0]?.section.ref, joined(all).map(({ref}) => ref)], ['h', blocks.slice(151, 201).map(({ref}) => ref)]);
});

void test('rule: a turn starts within its budget: whole sections and the index when they fit together, else the first part of each with where to go on', () => {
  const row = (name: string, count: number) => [heading(name, name), ...Array.from({length: count}, (_, n) => line(`${name}-${String(n)}`, 'word '.repeat(20)))];
  const small = {revision: 3, blocks: [...row('a', 60), ...row('b', 5), ...row('c', 5)]};
  const whole = startPart(small, ['a-1', 'b-2', 'a-3', 'gone'], 18_000);
  assert.deepEqual([whole.sections.map(({ref, blocks, next}) => [ref, blocks.length, next]), whole.index, whole.next], [[['a', 61, null], ['b', 6, null]], contextOf(small.blocks).index, null]);
  const large = {revision: 3, blocks: [...row('a', 900), ...row('b', 5), ...Array.from({length: 900}, (_, n) => heading(`h${String(n)}`, `Day ${String(n)}`))]};
  const start = startPart(large, ['b-1', 'a-7'], 18_000), [a, b] = start.sections;
  assert.ok(letters(start) <= 18_000 && letters(start) > 15_000, String(letters(start)));
  assert.ok(a && b && a.next !== null && start.next !== null);
  assert.deepEqual([b.blocks.length, b.next], [6, null], 'the small one is whole');
  const rest = parts(() => 18_000, place => sectionPart(large, {ref: 'a'}, {...place, after: place.after ?? a.next ?? ''}));
  assert.deepEqual(joined([{section: a}, ...rest]).map(({ref}) => ref), sectionOf(large.blocks, 'a')?.blocks.map(({ref}) => ref));
  const rows = parts(() => 18_000, place => indexPart(large, {...place, after: place.after ?? start.next ?? ''}));
  assert.deepEqual([...start.index, ...rows.flatMap(({index}) => index)], contextOf(large.blocks).index);
  const many = {revision: 3, blocks: Array.from({length: 30}, (_, n) => row(`s${String(n)}`, 60)).flat()};
  const crowded = startPart(many, Array.from({length: 30}, (_, n) => `s${String(n)}`), 18_000);
  assert.ok(letters(crowded) <= 18_000);
  assert.equal(crowded.sections.length + (crowded.sectionsLeft ?? 0), 30, 'sections without room are counted');
});

void test('rule: a turn starts with the block it is about: a part that would not reach it starts there and says so, and its section is the last to be left out', () => {
  const row = (name: string) => [heading(name, name), ...Array.from({length: 300}, (_, n) => line(`${name}-${String(n)}`, 'word '.repeat(20)))];
  const blocks = [...row('a'), ...row('b'), ...row('c'), ...row('d'), ...row('e')].map(one => one.ref === 'a-250' ? {...one, keep: {what: 'words' as const, by: ann}} : one), saved = {revision: 3, blocks};
  const start = startPart(saved, ['a-250', 'a-2'], 18_000), [a] = start.sections;
  assert.ok(a && letters(start) <= 18_000);
  assert.deepEqual([a.ref, a.path, a.from, a.blocks[0]?.ref, a.keep], ['a', ['a'], 'a-250', 'a-250', [{ref: 'a-250', keep: 'words', by: 'person'}]]);
  const {next} = a, rest = next === null ? [] : parts(() => 18_000, place => sectionPart(saved, {ref: 'a'}, {...place, after: place.after ?? next}));
  assert.deepEqual(joined([{section: a}, ...rest]).map(({ref}) => ref), blocks.slice(251, 301).map(({ref}) => ref));
  assert.equal(startPart(saved, ['a-2', 'a-250'], 18_000).sections[0]?.from, undefined, 'the first of several, which is there');
  const crowded = startPart(saved, ['e-200', 'a-1', 'b-1', 'c-1', 'd-1'], 18_000);
  assert.ok((crowded.sectionsLeft ?? 0) > 0 && letters(crowded) <= 18_000);
  assert.deepEqual([crowded.sections.at(-1)?.ref, crowded.sections.at(-1)?.blocks[0]?.ref], ['e', 'e-200']);
});

void test('rule: a turn starts with a piece of the block it is about when that is larger than its section\'s share, and goes on after that piece', () => {
  const row = (name: string) => [heading(name, name), ...Array.from({length: 300}, (_, n) => line(`${name}-${String(n)}`, 'word '.repeat(n === 250 ? 2_000 : 20)))];
  const blocks = [...row('a'), ...row('b'), ...row('c')], saved = {revision: 3, blocks}, start = startPart(saved, ['b-250', 'a-1', 'c-1'], 18_000), b = start.sections[1];
  assert.ok(b && letters(start) <= 18_000);
  const [first] = b.blocks;
  assert.deepEqual([b.from, b.blocks.length, first?.ref, first?.cut?.from], ['b-250', 1, 'b-250', 0]);
  assert.ok((first?.words['']?.length ?? 0) > 1_000, 'as much of it as there is room for');
  const {next} = b;
  assert.ok(next !== null);
  const rest = parts(() => 18_000, place => sectionPart(saved, {ref: 'b'}, {...place, after: place.after ?? next}));
  assert.deepEqual(joined([{section: b}, ...rest]), asRead(blocks.slice(552, 602)));
});

void test('rule: whatever `after` holds, it is refused, or reading gets further with every part and ends', () => {
  const blocks = [line('open', 'may '.repeat(3_000)), heading('h', 'Budget'), ...Array.from({length: 40}, (_, n) => block(`l${String(n)}`, {'': `may ${'x'.repeat(60)}`, title: 'may', summary: 'in may'})), line('long', 'may '.repeat(3_000)), heading('days', 'Itinerary')];
  const saved = {revision: 9, blocks: blocks.map((one, n) => n % 7 === 0 ? {...one, typed: 5} : one)};
  const reads = {section: (place: {letters: number; after?: string}) => sectionPart(saved, {ref: 'h'}, place), index: (place: {letters: number; after?: string}) => indexPart(saved, place), search: (place: {letters: number; after?: string}) => searchPart(saved, 'may', place)};
  const apart = (next: string) => JSON.parse(Buffer.from(next, 'base64url').toString()) as unknown[], together = (fields: unknown) => Buffer.from(JSON.stringify(fields)).toString('base64url');
  const others = [-1, 0, 0.5, 1, 7, 10, 4_000, 12_001, 2 ** 53, null, true, '', 'l3', 'long', 'open', 'gone', []];
  let accepted = 0;
  for (const [name, read] of Object.entries(reads)) {
    const nexts = parts<Told>(() => LEAST, read).flatMap(({next}) => next === null ? [] : [next]);
    assert.ok(nexts.length > 1, name);
    const isRefused = (after: string) => { const told: Told = read({letters: LEAST, after}); return !told.ok && told.reason.includes('without `after`'); };
    for (const next of nexts) {
      const fields = apart(next);
      assert.equal(together(fields), next);
      for (const given of [-1, 0.5, 1e9, '1', null]) assert.ok(isRefused(together([...fields.slice(0, -1), given])), `${name}: ${String(given)} given of a block`);
      for (const bad of [together([...fields, 0]), together(fields.slice(0, -1)), together({fields}), `${next}=`, `${next} `]) assert.ok(isRefused(bad), `${name}: ${bad}`);
      for (const at of fields.keys()) for (const other of others) {
        const after = together(fields.map((field, n) => n === at ? other : field));
        if (isRefused(after)) continue;
        accepted++;
        parts<Told>(() => LEAST, place => read({...place, after: place.after ?? after}));
      }
    }
  }
  assert.ok(accepted > 100, String(accepted));
});

const anyRun = (seed: number) => {
  let state = seed, made = 0, revision = 1;
  const random = (below: number) => { state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0; return Math.floor(state / 2 ** 32 * below); };
  const words = (most: number) => Array.from({length: random(most)}, () => ['may ', 'x', '<', '"', '\n', '\u{1F600}', 'é', 'tram ', 'Белен ', '電車'][random(10)] ?? '').join('');
  const text = () => words([4, 30, 300, 30, 4, 9_000][random(6)] ?? 4);
  const keep = () => random(8) === 0 ? {what: random(2) === 0 ? 'words' : 'value', by: ann, ...random(2) === 0 ? {group: `1-${'x'.repeat(80)}`, open: 'untyped'} : {}} as Shown['keep'] : null;
  const fresh = (parent: string | null) => {
    const ref = `r${String(made++)}`, more = {parent, keep: keep(), typed: revision};
    if (random(4) === 0) return heading(ref, text(), 1 + random(5), more);
    if (random(4) === 0) return block(ref, {'': text(), title: text(), summary: ''}, {...more, type: 'group', value: {as: 'card'}});
    return line(ref, text(), more);
  };
  const tree = (parent: string | null, depth: number): Shown[] => Array.from({length: 1 + random(depth === 0 ? 25 : 5)}, () => fresh(parent))
    .flatMap(one => [one, ...one.type === 'group' && depth < 6 ? tree(one.ref, depth + 1) : []]);
  let blocks = tree(null, 0), typed = 0;
  const budget = () => LEAST + random(20_000), why = `seed ${String(seed)}`;
  /** Someone types in a block that is wholly given, or not given yet; `half` is the one in between. */
  const typing = (half: () => string | undefined) => () => {
    if (random(3) !== 0) return;
    const at = random(blocks.length), one = blocks[at];
    if (one === undefined || one.ref === half() || one.value['as'] === 'heading') return;
    revision++; typed++;
    blocks = blocks.map((other, n) => n === at ? {...one, typed: revision, words: {...one.words, '': `${one.words[''] ?? ''}more`}} : other);
  };
  /** The surface's own revision at each part of a read. */
  let stood: number[] = [];
  const check = (all: readonly {revision: number; changed?: true}[]) => {
    assert.deepEqual(all.map(part => [part.revision, part.changed === true]), stood.map(now => [stood[0], now !== stood[0]]), why);
    stood = [];
  };
  for (const {ref} of contextOf(blocks).index) {
    let last: SectionPart | undefined;
    const seen = new Map<string, unknown>(), all = parts(budget, place => {
      const part = sectionPart({revision, blocks}, {ref}, place);
      stood.push(revision);
      if (part.ok) { last = part.section; const now = asRead(blocks); for (const {ref: given} of part.section.blocks) seen.set(given, now.find(one => one.ref === given)); }
      return part;
    }, typing(() => last?.blocks.at(-1)?.cut === undefined ? undefined : last.blocks.at(-1)?.ref));
    check(all);
    assert.deepEqual(joined(all), sectionOf(blocks, ref)?.blocks.map(one => seen.get(one.ref)), `${why}, section ${String(ref)}`);
    const kept = new Set(all.flatMap(({section}) => section.keep.map(rule => rule.ref)));
    for (const {ref: one, keep: rule} of sectionOf(blocks, ref)?.blocks ?? []) assert.equal(kept.has(one), rule !== null, why);
  }
  const index = parts(budget, place => { stood.push(revision); return indexPart({revision, blocks}, place); }, typing(() => undefined));
  check(index);
  const rows = (of: readonly {ref: string | null; level: number}[]) => of.map(({ref, level}) => [ref, level]);
  assert.deepEqual(rows(index.flatMap(part => part.index)), rows(contextOf(blocks).index), why);
  assert.doesNotMatch(index.flatMap(part => part.index).flatMap(({path}) => path).join(' '), /\p{Cs}/u, `${why}, a heading is shortened between letters`);
  assert.deepEqual(joined(index).map(({ref}) => ref), sectionOf(blocks, null)?.blocks.map(({ref}) => ref), `${why}, the opening content after the index`);
  const matches = parts(budget, place => searchPart({revision, blocks}, 'MAY', place));
  const plain = ({ref, slot, section, excerpt}: {ref: string; slot?: string; section: string | null; excerpt: string}) => [ref, slot, section, excerpt];
  assert.deepEqual(matches.flatMap(part => part.matches).map(plain), search(blocks, 'MAY').map(plain), why);
  return {typed, cut: matches.length};
};
// Another seed by hand: SEED=n.
void test('rule: parts put together are the whole, once and in order, for any surface and any budget, also while someone types between two', t => {
  const byHand = process.env['SEED'], seeds = byHand === undefined ? Array.from({length: 40}, (_, n) => n + 1) : [Number(byHand)];
  t.diagnostic(`seeds ${seeds.join(', ')}`);
  const runs = seeds.map(anyRun);
  assert.ok(byHand !== undefined || (runs.some(({cut}) => cut > 1) && runs.reduce((sum, {typed}) => sum + typed, 0) > 20), 'something was typed and something was cut');
});

void test('rule: the index of a start names the newest change of others in each section: where a block is now, where it stood, and in the innermost alone', () => {
  const blocks = [line('top', 'Hello'), heading('a', 'Rome'), line('a-1', 'Tram'), heading('b', 'Food', 2), line('b-1', 'Rice'), heading('c', 'Days'), line('c-1', 'Monday')];
  const at = (n: number) => `day ${String(n)}`;
  const changedIn = (others: Parameters<typeof startPart>[3]) => Object.fromEntries(startPart({revision: 9, blocks}, ['a-1'], 18_000, others).index.flatMap(({ref, changed}) => changed ? [[String(ref), `${changed.by} ${changed.at}`]] : []));
  assert.deepEqual(changedIn([]), {});
  assert.deepEqual(changedIn([{ref: 'b-1', by: 'Ann', at: at(1)}, {ref: 'b', by: 'Tom', at: at(2)}, {ref: 'top', by: 'Ann', at: at(3)}]), {b: 'Tom day 2', null: 'Ann day 3'});
  assert.deepEqual(changedIn([{ref: 'c-1', was: {parent: null, before: 'b'}, by: 'Ann', at: at(1)}]), {a: 'Ann day 1', c: 'Ann day 1'}, 'one that went to another section');
  assert.deepEqual(changedIn([{ref: 'x', was: {parent: null, before: 'y'}, by: 'Ann', at: at(1)}, {ref: 'y', was: {parent: null, before: null}, by: 'Ann', at: at(2)}]), {c: 'Ann day 2'}, 'two at the end, both gone');
  assert.deepEqual(changedIn([{ref: 'x', was: {parent: 'gone', before: null}, by: 'Ann', at: at(1)}]), {}, 'a place that is gone');
});

void test('rule: a turn has all sections it is about, and where it last changed something outside of them, each once', () => {
  const blocks = [line('top', 'Hello'), heading('a', 'Rome'), line('a-1', 'Tram'), heading('b', 'Food', 2), line('b-1', 'Rice'), heading('c', 'Days'), line('c-1', 'Monday'), heading('d', 'Notes'), line('d-1', 'Visa')];
  const inView = (about: string[], changed: string[]) => startPart({revision: 9, blocks}, workedIn(blocks, about, changed).refs, 18_000).sections.map(({ref}) => ref);
  assert.deepEqual(inView(['a-1'], ['c-1']), ['a', 'c']);
  assert.deepEqual(inView(['a-1'], ['b-1']), ['a'], 'a section inside it is there with it');
  assert.deepEqual(inView(['a-1', 'c-1'], ['b-1']), ['a', 'c'], 'of several too');
  assert.deepEqual(inView(['a-1', 'c-1'], ['top']), [null, 'a', 'c']);
  assert.deepEqual(inView(['a-1', 'c-1'], ['d-1', 'c-1']), ['a', 'c', 'd'], 'one change, in and outside of them');
  assert.deepEqual(inView(['a-1', 'c-1'], ['gone']), ['a', 'c'], 'what it removed is in none');
  assert.deepEqual(inView([], ['d-1']), ['d'], 'about the whole surface');
});

/** Lines of a page, each of a hundred letters or so, under a heading of that name. */
const section = (name: string, level: number, count: number, more: Partial<Shown> = {}) => [heading(name, name, level, more), ...Array.from({length: count}, (_, n) => line(`${name}-${String(n)}`, 'word '.repeat(20), more))];
/** What the view has in Pi Roam (`starting` in its exo-form.ts). */
const ROOM = 17_200;

void test('rule: a turn in which Exo has changed nothing starts as it did before its sections were kept beside where Exo works', () => {
  // Each with the sections left out, and of each section given its first and last block: as written by the code before that change.
  const pages: readonly (readonly [string, readonly (readonly [string, number, number])[], readonly string[], number, readonly (readonly string[])[]])[] = [
    ['all fit', [['a', 1, 5], ['b', 2, 5], ['c', 1, 5]], ['a-1', 'c-2'], 0,
      [['a', 'a', 'b-4'], ['c', 'c', 'c-4']]],
    ['one long, her line near its start', [['a', 1, 160], ['b', 1, 3]], ['a-2'], 0,
      [['a', 'a', 'a-84']]],
    ['one long, her line at its end', [['a', 1, 160], ['b', 1, 3]], ['a-159'], 0,
      [['a', 'a-159', 'a-159']]],
    ['six small and a long one, her line at its end', [['a', 1, 1], ['b', 1, 1], ['c', 1, 1], ['d', 1, 1], ['e', 1, 1], ['f', 1, 1], ['long', 1, 160]], ['a-0', 'b-0', 'c-0', 'd-0', 'e-0', 'f-0', 'long-159'], 0,
      [['a', 'a', 'a-0'], ['b', 'b', 'b-0'], ['c', 'c', 'c-0'], ['d', 'd', 'd-0'], ['e', 'e', 'e-0'], ['f', 'f', 'f-0'], ['long', 'long-159', 'long-159']]],
    ['the same, the long one first', [['a', 1, 1], ['b', 1, 1], ['c', 1, 1], ['d', 1, 1], ['e', 1, 1], ['f', 1, 1], ['long', 1, 160]], ['long-159', 'a-0', 'b-0', 'c-0', 'd-0', 'e-0', 'f-0'], 0,
      [['a', 'a', 'a-0'], ['b', 'b', 'b-0'], ['c', 'c', 'c-0'], ['d', 'd', 'd-0'], ['e', 'e', 'e-0'], ['f', 'f', 'f-0'], ['long', 'long-159', 'long-159']]],
    ['four long ones', [['a', 1, 90], ['b', 1, 90], ['c', 1, 90], ['d', 1, 90]], ['d-80', 'b-3', 'a-1', 'c-2'], 0,
      [['a', 'a', 'a-20'], ['b', 'b', 'b-19'], ['c', 'c', 'c-20'], ['d', 'd-80', 'd-89']]],
    ['two small and two long', [['a', 1, 2], ['b', 1, 160], ['c', 1, 160], ['d', 1, 2]], ['b-1', 'c-150', 'a-0', 'd-0'], 0,
      [['a', 'a', 'a-1'], ['b', 'b', 'b-57'], ['c', 'c-150', 'c-159'], ['d', 'd', 'd-1']]],
    ['one inside the other, too long', [['a', 1, 60], ['b', 2, 120]], ['b-100', 'a-1'], 0,
      [['a', 'b-100', 'b-119']]],
    ['one inside the other, her first line behind it', [['a', 1, 100], ['b', 2, 20], ['c', 2, 20]], ['c-19', 'a-1'], 0,
      [['a', 'c-19', 'c-19']]],
    ['six long ones, more than there is room for', [['a', 1, 90], ['b', 1, 90], ['c', 1, 90], ['d', 1, 90], ['e', 1, 90], ['f', 1, 90]], ['f-1', 'b-3', 'a-1', 'c-2', 'd-1', 'e-1'], 2,
      [['a', 'a', 'a-17'], ['b', 'b', 'b-17'], ['c', 'c', 'c-17'], ['f', 'f', 'f-16']]],
    ['about the opening content', [['a', 1, 160]], ['top', 'a-150'], 0,
      [['opening', 'top', 'top'], ['a', 'a-150', 'a-159']]],
  ];
  for (const [what, rows, about, left, wanted] of pages) {
    const blocks = [line('top', 'Hello'), ...rows.flatMap(one => section(...one))], {refs, first} = workedIn(blocks, about, []);
    const start = startPart({revision: 3, blocks}, refs, ROOM, [], first);
    assert.deepEqual([start.sectionsLeft ?? 0, start.sections.map(one => [one.ref ?? 'opening', one.blocks[0]?.ref, one.blocks.at(-1)?.ref])], [left, wanted], what);
  }
});

void test('rule: her section stands by itself beside the one Exo works in, when that is around it, behind it in it, or beside it in a third', () => {
  const shownOf = (blocks: readonly Shown[], about: string[], changed: string) => {
    const {refs, first} = workedIn(blocks, about, [changed]), start = startPart({revision: 3, blocks}, refs, ROOM, [], first), given = start.sections.flatMap(one => one.blocks.map(({ref}) => ref));
    assert.ok(letters(start) <= ROOM, String(letters(start)));
    assert.equal(new Set(given).size, given.length, 'nothing twice');
    for (const ref of [...about, changed]) assert.ok(given.includes(ref), `${ref} is there`);
    return start.sections.map(({ref}) => ref);
  };
  const page = [heading('title', 'Trip'), line('intro', 'An intro'), ...section('a', 2, 120), ...section('hers', 2, 3), ...section('last', 2, 40)];
  assert.deepEqual(shownOf(page, ['hers-1'], 'intro'), ['title', 'hers'], 'Exo changes the intro');
  assert.deepEqual(shownOf(page, ['hers-1'], 'title'), ['title', 'hers'], 'or the title');
  assert.deepEqual(shownOf(page, ['hers-1'], 'a-60'), ['a', 'hers'], 'both in a third, hers behind');
  assert.deepEqual(shownOf(page, ['a-60'], 'hers-1'), ['a', 'hers'], 'and before');
  assert.deepEqual(shownOf(page, ['hers-1', 'last-30', 'a-1'], 'intro'), ['title', 'a', 'hers', 'last'], 'several of hers in it');
  // Behind a card the outer section goes on.
  const card = {parent: 'card'}, carded = [heading('title', 'Trip'), ...section('hers', 2, 130, card), line('tail', 'And home')];
  carded.splice(1, 0, line('card', '', {type: 'group', value: {as: 'card'}}));
  assert.deepEqual(shownOf(carded, ['hers-100'], 'tail'), ['title', 'hers'], 'Exo changes a line behind hers');
  assert.deepEqual(shownOf(carded, ['tail'], 'hers-100'), ['title', 'hers'], 'and hers is the one behind');
});

void test('rule: on any page, while Exo works outside her sections, its last change is there and a line of each of hers, or it is said how many had no room', () => {
  let seed = 11;
  const upTo = (most: number) => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * most); };
  const pick = <T>(all: readonly T[]): T => { const one = all[upTo(all.length)]; assert.ok(one !== undefined); return one; };
  let many = 0;
  for (let n = 0; n < 2_000; n++) {
    const blocks = Array.from({length: 1 + upTo(7)}, (_, at) => {
      const inCard = upTo(4) === 0 ? {parent: `card-${String(at)}`} : {};
      return [...inCard.parent === undefined ? [] : [line(inCard.parent, '', {type: 'group', value: {as: 'card'}})], ...section(`s${String(at)}`, 1 + upTo(3), pick([0, 1, 5, 30, 90, 160]), inCard), ...upTo(3) === 0 ? [line(`t${String(at)}`, 'And on')] : []];
    }).flat();
    const all = blocks.map(({ref}) => ref), about = Array.from({length: 1 + upTo(5)}, () => pick(all)), changed = pick(all), {refs, first} = workedIn(blocks, about, [changed]);
    if (first === undefined) continue;
    many++;
    const start = startPart({revision: 3, blocks}, refs, ROOM, [], first), given = start.sections.flatMap(one => one.blocks.map(({ref}) => ref)), why = `page ${String(n)}, about ${about.join(' ')}, changed ${changed}`;
    assert.ok(letters(start) <= ROOM && new Set(given).size === given.length, why);
    assert.ok(given.includes(changed), `${why}: where Exo works`);
    const homes = Map.groupBy(about, ref => contextOf(blocks, ref).section?.ref), missing = [...homes.values()].filter(own => !own.some(ref => given.includes(ref)));
    assert.ok(missing.length <= (start.sectionsLeft ?? 0), `${why}: not there ${missing.join(' ')}`);
  }
  assert.ok(many > 400, String(many));
});

void test('rule: at the limit the section a turn works in has its room first, and each one it is about the least a section gets, with its line', () => {
  const lineOf = (name: string, n: number) => line(`${name}-${String(n)}`, 'word '.repeat(20)), each = letters(startPart({revision: 3, blocks: [lineOf('exo', 10)]}, ['exo-10'], 18_000).sections[0]?.blocks[0]) + 1;
  /** A section of about `size` letters as it is read. */
  const row = (name: string, size: number) => [heading(name, name), ...Array.from({length: Math.round(size / each)}, (_, n) => lineOf(name, n))];
  // What a section's room holds beside its frame.
  const least = 4_000 - 1_000, lastOf = `exo-${String(row('exo', 8_000).length - 2)}`;
  const startOf = (sizes: Readonly<Record<string, number>>, about: string[], changed: string) => {
    const blocks = Object.entries(sizes).flatMap(([name, size]) => row(name, size)), saved = {revision: 3, blocks}, {refs, first} = workedIn(blocks, about, [changed]), start = startPart(saved, refs, 18_000, [], first);
    assert.ok(letters(start) <= 18_000, String(letters(start)));
    return (name: string) => {
      const one = start.sections.find(({ref}) => ref === name), all = row(name, sizes[name] ?? 0).map(({ref}) => ref);
      assert.ok(one, name);
      const {next} = one, has = one.blocks.map(({ref}) => ref), rest = next === null ? [] : parts(() => 18_000, place => sectionPart(saved, {ref: name}, {...place, after: place.after ?? next}));
      assert.deepEqual([...has, ...joined(rest).map(({ref}) => ref)], all.slice(all.indexOf(has[0] ?? '')), `${name} goes on where it is cut`);
      return {has, letters: letters(one), isWhole: has.length === all.length};
    };
  };
  for (const changed of [lastOf, 'exo-20']) {
    const section = startOf({hers: 8_000, exo: 8_000}, ['hers-35'], changed);
    assert.ok(section('exo').isWhole, `where Exo works, after ${changed}`);
    assert.ok(section('hers').has.includes('hers-35') && !section('hers').isWhole);
  }
  const large = startOf({hers: 14_000, exo: 14_000}, ['hers-3'], 'exo-20'), [hers, exo] = [large('hers'), large('exo')];
  assert.ok(hers.has.includes('hers-3') && hers.letters > least, String(hers.letters));
  assert.ok(exo.has.includes('exo-20') && exo.letters > 2 * hers.letters, String(exo.letters));
  const three = startOf({one: 14_000, two: 14_000, exo: 14_000}, ['one-3', 'two-3'], 'exo-3');
  for (const name of ['one', 'two']) assert.ok(three(name).has.includes(`${name}-3`) && three(name).letters > least, name);
  assert.ok(three('exo').letters > 1.5 * three('one').letters, String(three('exo').letters));
});

void test('rule: a section a turn works in inside the one it is about: both whole, once, while they fit; else it has its room as alone, and the other keeps its line', () => {
  const lineOf = (name: string, n: number) => line(`${name}-${String(n)}`, 'word '.repeat(20)), each = letters(startPart({revision: 3, blocks: [lineOf('exo', 10)]}, ['exo-10'], 18_000).sections[0]?.blocks[0]) + 1;
  // What the view has in Pi Roam (`starting` in its exo-form.ts).
  const room = 17_200;
  const row = (name: string, size: number, level: number) => [heading(name, name, level), ...Array.from({length: Math.round(size / each)}, (_, n) => lineOf(name, n))];
  const shownOf = (blocks: ReturnType<typeof row>, about: string[], changed: string) => {
    const {refs, first} = workedIn(blocks, about, [changed]), start = startPart({revision: 3, blocks}, refs, room, [], first), given = start.sections.flatMap(one => one.blocks.map(({ref}) => ref));
    assert.ok(letters(start) <= room, String(letters(start)));
    assert.equal(new Set(given).size, given.length, 'nothing twice');
    return {given, start};
  };
  const exos = (given: readonly string[]) => given.filter(ref => ref.startsWith('exo')).length;
  for (const [hers, size] of [[10_000, 4_000], [14_000, 4_000], [14_000, 8_000], [14_000, 11_400], [300, 12_000], [4_000, 11_400]] as const) {
    const inner = row('exo', size, 2), blocks = [...row('hers', hers, 1), ...inner, ...row('later', 1_000, 2), heading('next', 'Next', 1)];
    for (const changed of [inner.at(-1)?.ref ?? '', inner[Math.floor(inner.length / 2)]?.ref ?? '']) {
      const why = `${String(hers)} with ${String(size)} inside, after ${changed}`, {given, start} = shownOf(blocks, ['hers-0'], changed);
      assert.ok(given.includes('hers-0'), why);
      assert.equal(exos(given), inner.length, why);
      if (hers + size <= 14_000) assert.deepEqual([start.sections.length, start.sections[0]?.next, given.length], [1, null, blocks.length - 1], why);
      else {
        const [one] = start.sections, next = one?.next;
        assert.deepEqual(start.sections.map(({ref}) => ref), ['hers', 'exo'], why);
        assert.ok(one && typeof next === 'string', `${why}: how to read on`);
        const rest = parts(() => room, place => sectionPart({revision: 3, blocks}, {ref: 'hers'}, {...place, after: place.after ?? next}));
        assert.deepEqual([...one.blocks.map(({ref}) => ref), ...joined(rest).map(({ref}) => ref)], blocks.slice(0, -1).map(({ref}) => ref), why);
      }
    }
  }
  // Her line far into her own, and the innermost of several.
  const inner = row('exo', 4_000, 3), deep = [...row('hers', 14_000, 1), ...row('between', 3_000, 2), ...inner];
  const {given} = shownOf(deep, ['hers-70'], 'exo-3');
  assert.ok(given.includes('hers-70') && exos(given) === inner.length, 'her line, and all of the innermost');
});

void test('rule: a start with marks keeps to its letters, and its index goes on', () => {
  const blocks = Array.from({length: 400}, (_, n) => heading(`s${String(n)}`, `Section ${String(n)}`));
  const start = startPart({revision: 9, blocks}, ['s0'], 18_000, blocks.map(({ref}) => ({ref, by: 'Ann', at: 'Tue 2026-12-29 10:01 -08:00'})));
  assert.ok(letters(start) <= 18_000);
  assert.ok(start.next !== null && start.index.length > 0 && start.index.every(({changed}) => changed?.by === 'Ann'));
});
