// #319 (spec pages-and-activity P9, acceptance-page-markdown): a page Exo draws with **bold** and *em* in the text of every
// block, as the scripted model draws it (test/mock-bb.ts, answers.json "call: <JSON>"). Shared by test/page-markdown.test.ts,
// demo/surfaces page-markdown and the before/after captures.
export const ASK = 'Plan the hall repair';
export const PAGE = 'Repair plan';
const SNAPSHOT = [
  `- region ${JSON.stringify(PAGE)} [ref=repair]:`,
  `  - heading ${JSON.stringify(PAGE)} [level=1] [ref=title]`,
  '  - table "**Materials** under the *cap*" [ref=costs]:',
  '    - row [header]: **Item** | *Cost*',
  '    - row: **Paint** | *$40* a tin',
  '  - list [timeline] [ref=steps]:',
  '    - listitem "**Prep** the walls" [when=*Thu* AM] [state=done]: scrape *loose* paint',
  '    - listitem "*Paint*" [when=**Fri**] [state=next]: two **coats**',
  '  - figure "**Spend** by *week*" [chart=bar] [ref=spend]:',
  '    - row: **Week 1** | 120 | *paint*',
  '    - row: *Week 2* | 80',
  '  - figure "*Volunteers* per day" [chart=line] [ref=crew]:',
  '    - row: **Mon** | 3',
  '    - row: *Tue* | 5',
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
