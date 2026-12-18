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
