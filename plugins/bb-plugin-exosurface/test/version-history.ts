// #343 (spec page-messages, acceptance-read-earlier-version, -read-edited-version, -version-identity): a page history mixing
// A2UI 1.0 and v0.9.1. Exo draws page "trip" (revision 1, 1.0); two later versions of it are stored in A2UI v0.9.1, as
// session entries written before A2UI 1.0: Exo's redraw adding a meter, a table and a filled-in text field (revision 2), and
// the person's edit of that field (revision 3). Shared by test/version-read.test.ts and demo/surfaces version-read.
import { EXO_CATALOG } from '../legacy/surface/src/exo-catalog.ts';

export const TRIP = '- region "Trip plan" [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - text [ref=intro]: Three days in **Lisbon**.';
/** The person's value typed into the v0.9.1 page's text field (revision 3). */
const TYPED = 'Ada  Lovelace';
const commit = (source: string, delta: object, timestamp: string) => ({ type: 'custom', customType: 'exosurface-composition-commit', timestamp, data: { source, delta } });
/** The two page changes stored in A2UI v0.9.1 (session entries, revisions 2 and 3), as their journal holds them. */
export const STORED_V091 = [
  commit('generic-observer', { baseRevision: 1, revision: 2, messages: [
    { version: 'v0.9.1', deleteSurface: { surfaceId: 'trip' } },
    { version: 'v0.9.1', createSurface: { surfaceId: 'trip', catalogId: EXO_CATALOG } },
    { version: 'v0.9.1', updateComponents: { surfaceId: 'trip', components: [
      { id: 'root', component: 'Column', children: ['title', 'intro', 'budget', 'stops', 'who'] },
      { id: 'title', component: 'Text', text: 'Trip plan', variant: 'h2' },
      { id: 'intro', component: 'Text', text: 'Three days in **Lisbon**.' },
      { id: 'budget', component: 'Metric', label: 'Budget', value: '€900', tone: 'good' },
      { id: 'stops', component: 'Table', caption: 'Stops', columns: ['Day', 'Place'], rows: [{ cells: ['1', 'Alfama'] }, { cells: ['2', 'Belém'] }] },
      { id: 'who', component: 'TextField', label: 'Traveller', value: { path: '/who' }, variant: 'shortText' }] } },
    { version: 'v0.9.1', updateDataModel: { surfaceId: 'trip', path: '/', value: { who: 'Ada' } } }] }, '2026-03-02T09:00:00.000Z'),
  commit('canvas-edit', { baseRevision: 2, revision: 3, messages: [
    { version: 'v0.9.1', updateDataModel: { surfaceId: 'trip', path: '/who', value: TYPED } }] }, '2026-03-02T09:05:00.000Z'),
];
/** Page trip as it was at revision 3 (the person's edit of the v0.9.1 page), as Exo reads it: written out by hand. */
export const TRIP_AT_3 = `- region [ref=trip]:
  - heading "Trip plan" [ref=title]
  - text [ref=intro]: Three days in **Lisbon**.
  - meter "Budget" [ref=budget] [tone=good]: €900
  - table "Stops" [ref=stops]:
    - row [header]: Day | Place
    - row: 1 | Alfama
    - row: 2 | Belém
  - textbox "Traveller" [ref=who]: ${TYPED}`;
/** Page garden drawn, then edited twice: the drawing, each edit, and the page as the first edit left it, written out by hand. */
export const GARDEN = '- region "Garden" [ref=garden]:\n  - heading "Garden" [ref=title]\n  - text [ref=step]: Dig the beds.';
export const GARDEN_EDITS = [
  { page: 'garden', ref: 'step', op: 'replace', lines: '- text [ref=step]: Plant **tomatoes**.' },
  { page: 'garden', ref: 'step', op: 'insertAfter', lines: '- note "Water" [ref=water] [tone=caution]: Every morning.' },
] as const;
export const GARDEN_AFTER_FIRST_EDIT = '- region [ref=garden]:\n  - heading "Garden" [ref=title]\n  - text [ref=step]: Plant **tomatoes**.';
/** The owner page store's current pages as written in A2UI v0.9.1 (current-pages.json at revision 3): page trip as at its
 *  version 3 above, and an unrelated page notes. */
export const OWNER_V091 = JSON.stringify({ schema: 'exosurface-pages/0', revision: 3, receipts: [], snapshot: { revision: 3, messages: [
  { version: 'v0.9.1', createSurface: { surfaceId: 'trip', catalogId: EXO_CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: 'trip', components: [
    { id: 'root', component: 'Column', children: ['title', 'intro', 'budget', 'stops', 'who'] },
    { id: 'title', component: 'Text', text: 'Trip plan', variant: 'h2' },
    { id: 'intro', component: 'Text', text: 'Three days in **Lisbon**.' },
    { id: 'budget', component: 'Metric', label: 'Budget', value: '€900', tone: 'good' },
    { id: 'stops', component: 'Table', caption: 'Stops', columns: ['Day', 'Place'], rows: [{ cells: ['1', 'Alfama'] }, { cells: ['2', 'Belém'] }] },
    { id: 'who', component: 'TextField', label: 'Traveller', value: { path: '/who' }, variant: 'shortText' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: 'trip', path: '/', value: { who: TYPED } } },
  { version: 'v0.9.1', createSurface: { surfaceId: 'notes', catalogId: EXO_CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: 'notes', components: [{ id: 'root', component: 'Column', children: ['n'] }, { id: 'n', component: 'Text', text: 'Pack light.' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: 'notes', path: '/', value: {} } }] } }, null, 2) + '\n';
