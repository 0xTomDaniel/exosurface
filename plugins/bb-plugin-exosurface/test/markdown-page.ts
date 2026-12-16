// #319 (spec pages-and-activity P9, acceptance-page-markdown): a page Exo draws with **bold** and *em* in the text of every
// block, as the scripted model draws it (test/mock-bb.ts, answers.json "call: <JSON>"), and what the person must read on it.
// Shared by test/page-markdown.test.ts, demo/surfaces page-markdown and the before/after captures.
export const ASK = 'Plan the hall repair';
export const PAGE = 'Repair plan';
const SNAPSHOT = [
  `- region ${JSON.stringify(PAGE)} [ref=repair]:`,
  `  - heading ${JSON.stringify(PAGE)} [level=1] [ref=title]`,
  '  - table "**Materials** under the *cap*" [ref=costs]:',
  '    - row [header]: **Item** | *Cost*',
  '    - row: **Paint** | *$40* a tin',
  // A line Markdown would read as a link reference definition, were it a block: inline text keeps every word.
  '    - row: [SKU]: **Paint** | [SKU]: 12345',
  '  - list [timeline] [ref=steps]:',
  '    - listitem "**Prep** the walls" [when=*Thu* AM] [state=done]: scrape *loose* paint',
  '    - listitem "*Paint*" [when=**Fri**] [state=next]: two **coats**',
  '  - figure "**Spend** by *week*" [chart=bar] [unit=**kg**] [ref=spend]:',
  '    - row: **Week 1** | 120 | *paint*',
  '    - row: *Week 2* | 80',
  '  - figure "*Volunteers* per day" [chart=line] [unit=*pts*] [ref=crew]:',
  '    - row: **Mon** | 3',
  '    - row: ![**Tue**](tue.png) | 5',
  '  - list "**Order** of *work*" [flow] [ref=order]:',
  '    - listitem "**Scrape**" [ref=a] [to=b]: *loose* bits',
  '    - listitem "*Prime*" [ref=b]: **one** coat',
  '  - meter "**Paint** left" [progress=0.5] [ref=left]: *3* tins',
  '    - /detail: **two** coats each',
  '  - note "**Heads** up" [tone=caution] [ref=heads]: *Wear* masks',
  '  - group "**Extras**" [collapsible] [ref=extras]:',
  '    - /summary: *optional*',
  '    - text: more',
].join('\n');
/** The scripted model's answer to ASK: one update_exosurface call drawing the page. */
export const ANSWERS = { [ASK]: `call: ${JSON.stringify({ baseRevision: 0, snapshot: SNAPSHOT })}` };

/** Each block part the person reads, [block, part, selector, per element its formatted runs as <tag>words</tag>]. The
 *  acceptance's parts first: table caption, headers and cells, timeline labels, figure captions. */
export const FORMATTED: [string, string, string, string[][]][] = [
  ['table', 'caption', '.exo-table caption', [['<strong>Materials</strong>', '<em>cap</em>']]],
  ['table', 'headers', '.exo-table thead th', [['<strong>Item</strong>'], ['<em>Cost</em>']]],
  ['table', 'cells', '.exo-table tbody :is(th,td)', [['<strong>Paint</strong>'], ['<em>$40</em>'], ['<strong>Paint</strong>'], []]],
  ['timeline', 'labels', '.exo-tl-label', [['<strong>Prep</strong>'], ['<em>Paint</em>']]],
  ['figure', 'captions', '.exo-chart figcaption', [['<strong>Spend</strong>', '<em>week</em>'], ['<em>Volunteers</em>']]],
  ['timeline', 'when', '.exo-tl-when', [['<em>Thu</em>'], ['<strong>Fri</strong>']]],
  ['timeline', 'details', '.exo-tl-detail', [['<em>loose</em>'], ['<strong>coats</strong>']]],
  ['bar chart', 'labels', '.exo-bar-label', [['<strong>Week 1</strong>'], ['<em>Week 2</em>']]],
  ['bar chart', 'values', '.exo-bar-value', [['<strong>kg</strong>', '<em>paint</em>'], ['<strong>kg</strong>']]],
  ['flow', 'caption', '.exo-flow figcaption', [['<strong>Order</strong>', '<em>work</em>']]],
  ['flow', 'node labels', '.exo-node-label', [['<strong>Scrape</strong>'], ['<em>Prime</em>']]],
  ['flow', 'node details', '.exo-node-detail', [['<em>loose</em>'], ['<strong>one</strong>']]],
  ['meter', 'label', '.exo-metric-label', [['<strong>Paint</strong>']]],
  ['meter', 'value', '.exo-metric-value', [['<em>3</em>']]],
  ['meter', 'detail', '.exo-metric-detail', [['<strong>two</strong>']]],
  ['note', 'title', '.exo-callout-title', [['<strong>Heads</strong>']]],
  ['note', 'text', '.exo-callout-body', [['<em>Wear</em>']]],
  ['disclosure', 'title', '.exo-disclosure-title', [['<strong>Extras</strong>']]],
  ['disclosure', 'summary', '.exo-disclosure-summary', [['<em>optional</em>']]],
];
/** The table's body cells as the person reads them: every word kept. */
export const CELL_WORDS = ['Paint', '$40 a tin', '[SKU]: Paint', '[SKU]: 12345'];
/** The bar values as read: number and unit, then the note. */
export const BAR_WORDS = ['120 kgpaint', '80 kg'];
/** The line chart's SVG text (values with their unit, then axis labels): words only, no markup possible there. */
export const SVG_WORDS = ['3 pts', 'Mon', '5 pts', 'Tue'];
/** The charts' labels read aloud instead of the drawing (bar chart, line chart). */
export const SUMMARIES = ['Spend by week: Week 1 120 kg, Week 2 80 kg', 'Volunteers per day: Mon 3 pts, Tue 5 pts'];
