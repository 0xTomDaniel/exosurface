// #346 (spec page-messages, acceptance-read-only, -loss-refused): a page stored in A2UI v0.9.1 with a tab whose title follows
// an input (a relationship Exo can read but not write) and a separate paragraph. Shared by test/protected-binding.test.ts and
// demo/surfaces protected-binding. Expected texts: the page as stored, written out by hand.
import { EXO_CATALOG } from '../legacy/surface/src/exo-catalog.ts';

/** Page trip's messages as stored in A2UI v0.9.1: tab 1's title follows the Traveller input's value. */
export const BOUND_V091 = [
  { version: 'v0.9.1', createSurface: { surfaceId: 'trip', catalogId: EXO_CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: 'trip', components: [
    { id: 'root', component: 'Column', children: ['title', 'who', 'tabs', 'intro'] },
    { id: 'title', component: 'Text', text: 'Trip plan', variant: 'h2' },
    { id: 'who', component: 'TextField', label: 'Traveller', value: { path: '/who' }, variant: 'shortText' },
    { id: 'tabs', component: 'Tabs', tabs: [{ title: { path: '/who' }, child: 'plan' }, { title: 'Packing', child: 'pack' }] },
    { id: 'plan', component: 'Text', text: 'Day one in Alfama.' },
    { id: 'pack', component: 'Text', text: 'Pack light.' },
    { id: 'intro', component: 'Text', text: 'Three days in Lisbon.' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: 'trip', path: '/', value: { who: 'Ada' } } },
];
/** What Exo reads of page trip with the Traveller input holding `who` and the paragraph saying `intro`. */
export const boundRead = (who: string, intro: string) => `- region [ref=trip]:
  - heading "Trip plan" [ref=title]
  - textbox "Traveller" [ref=who]: ${who}
  - tablist [ref=tabs]:
    - tab "${who}" [follows=who] [readonly]:
      - text [ref=plan]: Day one in Alfama.
    - tab "Packing":
      - text [ref=pack]: Pack light.
  - text [ref=intro]: ${intro}`;
/** Exo's edit of only the paragraph. */
export const PARAGRAPH_EDIT = { surface: 'trip', ref: 'intro', op: 'replace', lines: '- text [ref=intro]: Four days in Lisbon.' } as const;
/** Exo's rewrite of the tabs with the first title written as its current value: it would silently drop what it follows. */
export const LOSSY_TABS = { surface: 'trip', ref: 'tabs', op: 'replace', lines: '- tablist [ref=tabs]:\n  - tab "Ada":\n    - text [ref=plan]: Day one in Alfama.\n  - tab "Packing":\n    - text [ref=pack]: Pack light.' } as const;
/** What Exo is told when it submits LOSSY_TABS: the block, the tab and the relationship it would lose. */
export const REFUSED = /Page trip: tab "Ada" \(tab 1 of block tabs\) has a title that follows input who, a read-only relationship Exo cannot write\. This change would replace it with its current value, so nothing was changed\./;
/** Page card as stored in A2UI v0.9.1 (surface page history only: the owner store holds plain strings there): the Traveller
 *  input's value determines a paragraph, a checkbox label, an option label and a button label. */
export const LABELS_V091 = [
  { version: 'v0.9.1', createSurface: { surfaceId: 'card', catalogId: EXO_CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: 'card', components: [
    { id: 'root', component: 'Column', children: ['title', 'who', 'greet', 'ok', 'pick', 'go'] },
    { id: 'title', component: 'Text', text: 'Booking', variant: 'h2' },
    { id: 'who', component: 'TextField', label: 'Traveller', value: { path: '/who' }, variant: 'shortText' },
    { id: 'greet', component: 'Text', text: { path: '/who' } },
    { id: 'ok', component: 'CheckBox', label: { path: '/who' }, value: { path: '/ok' } },
    { id: 'pick', component: 'ChoicePicker', label: 'Who goes', options: [{ label: { path: '/who' }, value: 'me' }, { label: 'Someone else', value: 'other' }], value: { path: '/pick' }, variant: 'mutuallyExclusive', displayStyle: 'checkbox' },
    { id: 'go', component: 'Button', child: 'golabel', variant: 'primary', action: { event: { name: 'book', context: {} } } },
    { id: 'golabel', component: 'Text', text: { path: '/who' } }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: 'card', path: '/', value: { who: 'Ada', ok: false, pick: ['me'] } } },
];
/** What Exo reads of page card with the Traveller input holding `who`, and `more` lines after the button. */
export const labelsRead = (who: string, more = '') => `- region [ref=card]:
  - heading "Booking" [ref=title]
  - textbox "Traveller" [ref=who]: ${who}
  - text [ref=greet] [follows=who] [readonly]: ${who}
  - checkbox "${who}" [ref=ok] [follows=who] [readonly]
  - radiogroup "Who goes" [ref=pick]:
    - radio "${who}" [checked] [value=me] [follows=who] [readonly]
    - radio "Someone else" [value=other]
  - button "${who}" [ref=go] [action=book] [primary] [follows=who] [readonly]${more}`;
/** Exo's edit after the button, unrelated to what the input determines. */
export const NOTE_EDIT = { surface: 'card', ref: 'go', op: 'insertAfter', lines: '- text [ref=note]: Bring passports.' } as const;
/** Page odd as stored in A2UI v0.9.1: a paragraph whose text binding carries more than its path, which the snapshot format
 *  cannot show, and a paragraph beside it. */
export const UNREADABLE_V091 = [
  { version: 'v0.9.1', createSurface: { surfaceId: 'odd', catalogId: EXO_CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: 'odd', components: [{ id: 'root', component: 'Column', children: ['t', 'u'] }, { id: 't', component: 'Text', text: { path: '/a', note: 1 } }, { id: 'u', component: 'Text', text: 'Plain.' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: 'odd', path: '/', value: { a: 'A' } } },
];
export const unreadableRead = (u: string) => `# incomplete read of page odd: block t has text the snapshot format cannot show ({"path":"/a","note":1}); read-only, a change that would lose it is refused
- region "Odd" [ref=odd]:
  - text [ref=t] [readonly] [incomplete]
  - text [ref=u]: ${u}`;
