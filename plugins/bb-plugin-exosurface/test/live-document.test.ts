// The live surface document at its own interface, with no host: operations by ref in; accepted, repeated or refused with a
// reason; the resulting surface and its immutable versions out. The words live with the host, so `Surface` below keeps
// them the plainest way there is.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emptyDocument, exoMayChange, readDocument, type Author, type Edit, type LiveDocument, type Outcome} from '../legacy/surface/src/live-document.ts';
import {apply, finish, typed} from '../legacy/surface/src/live-document.ts';

const ann: Author = {kind: 'person', id: 'ann'};
const exo: Author = {kind: 'exo', id: 's1'};
const words = new Map([['a', 'Pack bags'], ['b', 'Book taxi']]);
const read = (ref: string, slot: string) => words.get(slot === '' ? ref : `${ref}/${slot}`) ?? '';
const text = (ref: string, before: string | null = null, parent: string | null = null): Edit => ({do: 'insert', block: {ref, type: 'text', value: {}, slots: ['']}, parent, before});
let made = 0;
const act = (document: LiveDocument, author: Author, ...edits: Edit[]) => apply(document, {id: `op${String(++made)}`, author, edits});
const surface = () => {
  const document = emptyDocument();
  assert.equal(act(document, ann, text('a'), text('b')).ok, true);
  return document;
};
/** Asserts a refusal with `code` that left the document exactly as it was, and answers what the author is told. */
const refused = (document: LiveDocument, code: string, doing: () => Outcome) => {
  const before = structuredClone(document);
  const outcome = doing();
  assert.ok(!outcome.ok, 'refused');
  assert.equal(outcome.code, code);
  assert.equal(outcome.revision, before.revision);
  assert.deepEqual(document, before, 'a refusal changes nothing');
  return outcome.say;
};

void test('rule: an operation is taken whole and advances the working revision once; the same operation again changes nothing', () => {
  const document = surface();
  assert.deepEqual([document.revision, document.order], [1, ['a', 'b']]);
  const operation = {id: 'same', author: exo, edits: [{do: 'text', ref: 'a', old: 'Pack', new: 'Fill'}, text('c', 'b')] satisfies Edit[]};
  assert.deepEqual(apply(document, operation), {ok: true, revision: 2, repeated: false});
  const after = structuredClone(document);
  assert.deepEqual(apply(document, operation), {ok: true, revision: 2, repeated: true});
  assert.deepEqual(document, after);
  assert.deepEqual(document.order, ['a', 'c', 'b']);
  assert.equal(apply(document, {...operation, author: ann, edits: [text('d')]}).ok, true, "another author's id is another operation");
  refused(document, 'gone', () => act(document, ann, text('e'), {do: 'text', ref: 'nowhere', old: 'x', new: 'y'}));
  refused(document, 'invalid', () => act(document, ann, {do: 'remove', ref: 'a'}, text('a')));
});

void test("acceptance-keep: Exo's change, removal and unkeeping of a line a person keeps are refused; the person still types", () => {
  const document = surface();
  assert.ok(act(document, ann, {do: 'keep', ref: 'a', keep: 'words'}).ok);
  assert.match(refused(document, 'kept', () => act(document, exo, {do: 'text', ref: 'a', old: 'Pack', new: 'Fill'})), /kept/);
  refused(document, 'kept', () => act(document, exo, text('c'), {do: 'remove', ref: 'a'}));
  refused(document, 'kept', () => act(document, exo, {do: 'keep', ref: 'a', keep: null}));
  refused(document, 'kept', () => act(document, ann, {do: 'remove', ref: 'a'}));
  const {revision} = document;
  assert.deepEqual(typed(document, ann, 'a', ''), {ok: true, revision: revision + 1, repeated: false});
  assert.equal(document.blocks['a']?.keep?.what, 'words');
  assert.ok(act(document, exo, {do: 'keep', ref: 'b', keep: 'words'}).ok);
  assert.ok(act(document, exo, {do: 'keep', ref: 'b', keep: null}).ok, 'Exo lifts its own');
});

void test('rule: typing needs a block that is still there and a text it has', () => {
  const document = surface();
  refused(document, 'invalid', () => typed(document, ann, 'a', 'cell'));
  assert.ok(act(document, exo, {do: 'remove', ref: 'a'}).ok);
  refused(document, 'gone', () => typed(document, ann, 'a', ''));
});

void test('rule: type and value stay opaque; a value edit changes the one field it names, and one function rules Keep', () => {
  const document = surface();
  assert.ok(act(document, ann, {do: 'insert', parent: null, before: null, block: {ref: 'x', type: 'not-known-here', value: {f: {deep: [1]}, g: 'was'}, slots: ['', 'r1']}}).ok);
  assert.ok(act(document, exo, {do: 'value', ref: 'x', field: 'g', value: 2}).ok);
  assert.ok(act(document, ann, {do: 'value', ref: 'x', field: 'h', value: null}).ok);
  assert.deepEqual(document.blocks['x']?.value, {f: {deep: [1]}, g: 2, h: null});
  assert.ok(typed(document, ann, 'x', 'r1').ok);
  assert.ok(act(document, ann, {do: 'keep', ref: 'x', keep: 'value'}).ok);
  assert.equal(exoMayChange(document.blocks['x'], 'g'), false);
  refused(document, 'kept', () => act(document, exo, {do: 'value', ref: 'x', field: 'g', value: 3}));
  assert.match(refused(document, 'invalid', () => finish(document, {id: 'v', author: ann, surface: 's1'}, read)), /not-known-here/);
  refused(document, 'invalid', () => act(document, ann, {do: 'value', ref: 'x', field: '__proto__', value: 1}));
});

void test('rule: blocks are a tree in reading order; a removal takes what is beneath, unless some of it is kept', () => {
  const document = surface();
  assert.ok(act(document, ann, text('a1', null, 'a'), text('a2', null, 'a'), text('a11', null, 'a1'), text('a0', 'a1', 'a')).ok);
  assert.deepEqual(document.order, ['a', 'a0', 'a1', 'a11', 'a2', 'b']);
  assert.deepEqual(['a', 'a11'].map(ref => document.blocks[ref]?.parent), [null, 'a1']);
  refused(document, 'place', () => act(document, ann, text('c', 'a1', 'b')));
  refused(document, 'gone', () => act(document, ann, text('c', null, 'nowhere')));
  assert.ok(act(document, ann, {do: 'keep', ref: 'a11', keep: 'words'}).ok);
  refused(document, 'kept', () => act(document, ann, {do: 'remove', ref: 'a'}));
  assert.ok(act(document, ann, {do: 'keep', ref: 'a11', keep: null}, {do: 'remove', ref: 'a'}).ok);
  assert.deepEqual([document.order, Object.keys(document.removed).sort()], [['b'], ['a', 'a0', 'a1', 'a11', 'a2']]);
});

void test('rule: an accepted act is kept with what it changed, and from what, so that act alone can be reversed', () => {
  const document = surface();
  assert.ok(act(document, ann, text('a1', null, 'a'), {do: 'value', ref: 'b', field: 'tone', value: 'calm'}).ok);
  const operation = {id: 'act', author: exo, edits: [
    {do: 'text', ref: 'b', old: 'taxi', new: 'train'}, {do: 'value', ref: 'b', field: 'tone', value: 'loud'},
    {do: 'value', ref: 'b', field: 'size', value: 1}, {do: 'keep', ref: 'b', keep: 'words'}, {do: 'remove', ref: 'a'}, text('c', 'b'),
  ] satisfies Edit[]};
  assert.ok(apply(document, operation).ok);
  assert.deepEqual(Object.values(document.taken).at(-1), {revision: 3, version: null, changed: [
    {did: 'text', ref: 'b', slot: '', old: 'taxi', new: 'train'},
    {did: 'value', ref: 'b', field: 'tone', was: {value: 'calm'}},
    {did: 'value', ref: 'b', field: 'size', was: null},
    {did: 'keep', ref: 'b', was: null},
    {did: 'remove', refs: ['a', 'a1'], parent: null, before: 'b'},
    {did: 'insert', ref: 'c'},
  ]});
});

void test('rule: a finished change records one complete A2UI 1.0 version, which later edits never touch', () => {
  const document = surface();
  assert.ok(act(document, ann, {do: 'keep', ref: 'a', keep: 'words'}).ok);
  const first = finish(document, {id: 'done', author: ann, surface: 's1'}, read);
  assert.ok(first.ok);
  assert.deepEqual(first.version, {
    id: 'v1',
    revision: 2,
    messages: [
      {version: '1.0', createSurface: {surfaceId: 's1', catalogId: 'urn:exosurface:catalog:exo-visual:v1'}},
      {version: '1.0', updateComponents: {surfaceId: 's1', components: [
        {id: 'root', component: 'Column', children: ['a', 'b']},
        {id: 'a', component: 'Text', text: 'Pack bags'},
        {id: 'b', component: 'Text', text: 'Book taxi'},
      ]}},
      {version: '1.0', updateDataModel: {surfaceId: 's1', path: '/', value: {}}},
    ],
  });
  const kept = structuredClone(first.version);
  const again = finish(document, {id: 'done', author: ann, surface: 's1'}, read);
  assert.deepEqual(again, {ok: true, revision: 2, repeated: true, id: 'v1', version: null});
  assert.deepEqual(finish(document, {id: 'unchanged', author: ann, surface: 's1'}, read), {ok: true, revision: 2, repeated: false, id: 'v1', version: null}, 'nothing changed since: no new version');
  assert.ok(typed(document, ann, 'a', '').ok);
  assert.deepEqual(first.version, kept);
  const second = finish(document, {id: 'more', author: ann, surface: 's1'}, read);
  assert.ok(second.ok);
  assert.deepEqual([second.id, document.versions], ['v2', [{id: 'v1', revision: 2}, {id: 'v2', revision: 3}]]);
});

void test("rule: a version holds a surface past BB's bounds: 200 lines and 100 KB", () => {
  const document = emptyDocument();
  assert.ok(act(document, exo, ...Array.from({length: 200}, (_, n) => text(`l${String(n)}`))).ok);
  const outcome = finish(document, {id: 'big', author: exo, surface: 's1'}, () => 'w'.repeat(512));
  assert.ok(outcome.ok && JSON.stringify(outcome.version).length > 100_000);
});

void test('rule: nothing saved yet is an empty surface at revision 0; saved work that cannot be read is an error with a reason', () => {
  assert.deepEqual(readDocument(undefined), {ok: true, document: emptyDocument()});
  assert.equal(emptyDocument().revision, 0);
  const saved = surface();
  const stored: unknown = JSON.parse(JSON.stringify(saved));
  assert.deepEqual(readDocument(stored), {ok: true, document: saved});
  for (const [broken, why] of [
    [{}, /format/], [null, /format/], [{...saved, format: 9}, /format/], [{...saved, order: ['a', 'lost']}, /lost/],
    [{...saved, order: ['a', 'a']}, /order/], [{...saved, order: ['a']}, /b/], [{...saved, revision: -1}, /revision/],
  ] as const) {
    const answer = readDocument(broken);
    assert.ok(!answer.ok, JSON.stringify(broken));
    assert.match(answer.reason, why);
  }
});
